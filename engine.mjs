const objectiveKinds = ['collect', 'reach', 'deliver', 'interact', 'explore'];
const failureKinds = ['none', 'hazard', 'timeout', 'both'];
const paletteFields = ['background', 'ground', 'obstacle', 'player', 'collectible', 'hazard', 'exit'];
const labelFields = ['player', 'collectible', 'hazard', 'exit'];

function objectSchema(properties) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}

function stringFields(keys) {
  return Object.fromEntries(keys.map(key => [key, { type: 'string' }]));
}

export const buildSchema = objectSchema({
  title: { type: 'string' },
  objective: objectSchema({
    kind: { type: 'string', enum: objectiveKinds },
    target: { type: 'integer' },
    timeLimit: { type: 'integer' },
    failure: { type: 'string', enum: failureKinds },
  }),
  palette: objectSchema(stringFields(paletteFields)),
  layout: { type: 'array', items: { type: 'string' } },
  labels: objectSchema(stringFields(labelFields)),
  playerSpeed: { type: 'number' },
  interactionSeconds: { type: 'number' },
});

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function boundedNumber(value, low, high) {
  return typeof value === 'number' && Number.isFinite(value) && value >= low && value <= high;
}

function label(value, limit) {
  requireValue(typeof value === 'string' && value.trim(), '试玩配置缺少名称或元素说明。');
  return Array.from(value.trim()).slice(0, limit).join('');
}

export function normalizeBuild(value) {
  requireValue(record(value), '试玩配置格式无效。');
  const { objective, palette, labels, layout, playerSpeed, interactionSeconds } = value;
  requireValue(record(objective) && objectiveKinds.includes(objective.kind), '试玩配置没有可运行的目标类型。');
  requireValue(failureKinds.includes(objective.failure), '试玩配置没有可运行的失败条件。');
  requireValue(Number.isInteger(objective.target) && boundedNumber(objective.target, 0, 500), '目标数量需要是 0 到 500 的整数。');
  requireValue(Number.isInteger(objective.timeLimit) && boundedNumber(objective.timeLimit, 0, 300), '限时需要是 0 到 300 秒的整数。');
  requireValue(record(palette) && paletteFields.every(key => typeof palette[key] === 'string' && /^#[\da-f]{6}$/i.test(palette[key])), '试玩配色需要使用六位十六进制颜色。');
  requireValue(record(labels), '试玩配置缺少场景元素的名称。');
  requireValue(Array.isArray(layout) && layout.length >= 5 && layout.length <= 24 && layout.every(row => typeof row === 'string'), '地图需包含 5 到 24 行。');
  const rows = layout.map(row => row.trim());
  const width = rows[0].length;
  requireValue(width >= 5 && width <= 32 && rows.every(row => row.length === width), '每行地图需等宽，宽度为 5 到 32 格。');
  requireValue(rows.every(row => /^[#.PCHE]+$/.test(row)), '地图仅支持 #、.、P、C、H、E 六种格子。');
  requireValue(boundedNumber(playerSpeed, 2, 8), '移动速度需要在每秒 2 到 8 格之间。');
  requireValue(boundedNumber(interactionSeconds, 0.25, 8), '互动时长需要在 0.25 到 8 秒之间。');

  return {
    title: label(value.title, 80),
    objective: {
      kind: objective.kind,
      target: objective.target,
      timeLimit: objective.timeLimit,
      failure: objective.failure,
    },
    palette: Object.fromEntries(paletteFields.map(key => [key, palette[key].toLowerCase()])),
    layout: rows,
    labels: Object.fromEntries(labelFields.map(key => [key, label(labels[key], 28)])),
    playerSpeed,
    interactionSeconds,
  };
}

export function hasHazardFailure(objective) {
  return objective.failure === 'hazard' || objective.failure === 'both';
}

export function hasTimeoutFailure(objective) {
  return objective.failure === 'timeout' || objective.failure === 'both';
}

function reachableDistances(layout, start, avoidHazards) {
  const width = layout[0].length;
  const total = width * layout.length;
  const distances = new Int16Array(total).fill(-1);
  const queue = [start];
  distances[start] = 0;
  for (let index = 0; index < queue.length; index++) {
    const cell = queue[index];
    const column = cell % width;
    const neighbors = [cell - width, cell + width];
    if (column > 0) neighbors.push(cell - 1);
    if (column + 1 < width) neighbors.push(cell + 1);
    for (const next of neighbors) {
      if (next < 0 || next >= total || distances[next] !== -1) continue;
      const tile = layout[Math.floor(next / width)][next % width];
      if (tile === '#' || (avoidHazards && tile === 'H')) continue;
      distances[next] = distances[cell] + 1;
      queue.push(next);
    }
  }
  return { distances, reachable: queue };
}

function closestCell(distances, cells) {
  let closest = -1;
  for (const cell of cells) {
    if (distances[cell] >= 0 && (closest < 0 || distances[cell] < distances[closest])) closest = cell;
  }
  return closest;
}

function routeDuration(manifest, start, collectibles, exits, reachable, avoidHazards) {
  const { objective, layout, playerSpeed, interactionSeconds } = manifest;
  let position = start;
  let moves = 0;
  function visit(cells, count) {
    for (let index = 0; index < count; index++) {
      const { distances } = reachableDistances(layout, position, avoidHazards);
      const next = closestCell(distances, cells);
      if (next < 0) return false;
      moves += distances[next];
      position = next;
      cells.delete(next);
    }
    return true;
  }

  if (objective.kind === 'collect' || objective.kind === 'deliver') {
    if (!visit(new Set(collectibles), objective.target)) return Infinity;
  }
  if (['reach', 'interact', 'deliver'].includes(objective.kind) && !visit(new Set(exits), 1)) return Infinity;
  if (objective.kind === 'explore') {
    if (!objective.target) return 0;
    const unexplored = new Set(reachable);
    unexplored.delete(start);
    if (!visit(unexplored, objective.target - 1)) return Infinity;
  }
  return moves / playerSpeed + (objective.kind === 'interact' ? interactionSeconds : 0);
}

export function runBuildChecks(value) {
  let manifest;
  try {
    manifest = normalizeBuild(value);
  } catch (error) {
    return [{ label: '试玩配置', passed: false, detail: error.message }];
  }

  const { layout, objective } = manifest;
  const tiles = [...layout.join('')];
  const positions = tile => tiles.flatMap((item, index) => item === tile ? [index] : []);
  const starts = positions('P');
  const collectibles = positions('C');
  const exits = positions('E');
  const hazardCount = positions('H').length;
  const avoidHazards = hasHazardFailure(objective);
  const timeout = hasTimeoutFailure(objective);
  const goodStart = starts.length === 1;
  const start = starts[0];
  const route = goodStart ? reachableDistances(layout, start, avoidHazards) : null;
  const canMove = Boolean(route && route.reachable.length >= 2);
  const needsItems = objective.kind === 'collect' || objective.kind === 'deliver';
  const needsExit = ['reach', 'deliver', 'interact'].includes(objective.kind);
  const availableItems = route ? collectibles.filter(cell => route.distances[cell] >= 0).length : 0;
  const availableExit = Boolean(route && exits.some(cell => route.distances[cell] >= 0));
  const needsExplore = objective.kind === 'explore' && objective.target > 0;
  const itemsPass = !needsItems || (objective.target > 0 && availableItems >= objective.target);
  const exitPass = !needsExit || availableExit;
  const explorePass = !needsExplore || (route?.reachable.length ?? 0) >= objective.target;
  const objectivePass = canMove && itemsPass && exitPass && explorePass;
  const hazardsPass = !avoidHazards || hazardCount > 0;
  const timerConfigured = timeout === (objective.timeLimit > 0);
  const seconds = timeout && objectivePass && timerConfigured
    ? routeDuration(manifest, start, collectibles, exits, route.reachable, avoidHazards)
    : null;
  const timerPass = timerConfigured && (!timeout || (seconds !== null && seconds < objective.timeLimit));

  let objectiveDetail = '可移动路线通向玩法目标。';
  if (!canMove) objectiveDetail = '先设置一个能够向邻格移动的起点。';
  else if (!itemsPass) objectiveDetail = `可达道具 ${availableItems} 个，目标需设为至少 1 个且不超过可达数量。`;
  else if (!exitPass) objectiveDetail = '从出生点找不到通往目标格的路线。';
  else if (!explorePass) objectiveDetail = `可达 ${route.reachable.length} 格，探索目标为 ${objective.target} 格。`;
  else if (objective.kind === 'explore' && !objective.target) objectiveDetail = `自由探索可到达 ${route.reachable.length} 格。`;

  let timerDetail = '该版本未设置倒计时。';
  if (!timerConfigured) timerDetail = '倒计时与「超时失败」需要同时设置。';
  else if (timeout && seconds === null) timerDetail = '先修正目标可达性，再检查限时。';
  else if (timeout && timerPass) timerDetail = `验证路线约需 ${seconds.toFixed(1)} 秒，限时 ${objective.timeLimit} 秒。`;
  else if (timeout) timerDetail = `验证路线约需 ${seconds.toFixed(1)} 秒，请延长 ${objective.timeLimit} 秒的限时。`;

  return [
    { label: '出生点和移动', passed: canMove, detail: goodStart ? (canMove ? '出生点唯一，且可以移动。' : '出生点至少需要一个可移动的相邻格。') : '地图需要且只能有一个出生点。' },
    { label: '玩法目标可达', passed: objectivePass, detail: objectiveDetail },
    { label: '危险设置', passed: hazardsPass, detail: avoidHazards ? (hazardsPass ? `已放置 ${hazardCount} 个触碰会失败的危险格。` : '已选择危险失败，需要在地图中放置危险格。') : '该版本没有碰到危险就失败的规则。' },
    { label: '倒计时设置', passed: timerPass, detail: timerDetail },
  ];
}
