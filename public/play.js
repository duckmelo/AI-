import { hasHazardFailure, hasTimeoutFailure, normalizeBuild } from '/engine.mjs';

const byId = id => document.getElementById(`play-${id}`);
const title = byId('title');
const objectiveText = byId('objective');
const restart = byId('restart');
const canvas = byId('canvas');
const notice = byId('notice');
const footer = byId('footer');
const statusText = byId('status');
const counter = byId('counter');
const clock = byId('clock');
const guide = byId('guide');
const progress = byId('interaction');
const action = byId('action');
const context = canvas.getContext('2d');
const tileSize = 48;
const directions = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const movementKeys = {
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down',
  ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right',
};
const query = new URLSearchParams(location.search);
const projectId = query.get('project');
const buildId = query.get('build');
const activeDirections = new Map();
const activeInteractions = new Set();
const touch = matchMedia('(pointer: coarse)');
let pendingDirection = null;
let manifest;
let game;
let ground;
let scenery;
let notificationAt = -Infinity;
let notificationPending = false;

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function describeObjective() {
  const { objective, labels, interactionSeconds } = manifest;
  switch (objective.kind) {
    case 'collect': return `收集 ${objective.target} 个${labels.collectible}。`;
    case 'deliver': return `收集 ${objective.target} 个${labels.collectible}，然后到达${labels.exit}。`;
    case 'reach': return `移动到${labels.exit}。`;
    case 'interact': return `到达${labels.exit}并持续互动 ${interactionSeconds} 秒。`;
    case 'explore': return objective.target ? `探索 ${objective.target} 个不同的格子。` : '在场景里自由探索。';
  }
}

function counterValue() {
  const { kind } = manifest.objective;
  if (kind === 'explore') return game.visited.size;
  if (kind === 'collect' || kind === 'deliver') return game.collected;
  if (kind === 'interact') return Math.round(game.interactionValue * manifest.interactionSeconds * 10) / 10;
  return game.state === 'won' ? 1 : 0;
}

function secondsRemaining(now) {
  const { objective } = manifest;
  if (!hasTimeoutFailure(objective) || !objective.timeLimit) return null;
  const elapsed = game.startedAt === null ? 0 : ((game.endedAt ?? now) - game.startedAt) / 1000;
  return Math.max(0, Math.ceil(objective.timeLimit - elapsed));
}

function notify(now, force = false, state = game?.state) {
  if (window.parent === window) return;
  if (!force && now - notificationAt < 250) {
    notificationPending = true;
    return;
  }
  notificationAt = now;
  notificationPending = false;
  const objective = manifest?.objective;
  window.parent.postMessage({
    type: 'workbench-play-state',
    buildId,
    state,
    position: game ? { column: game.column, row: game.row } : null,
    objective: game ? {
      kind: objective.kind,
      current: counterValue(),
      target: objective.kind === 'interact' ? manifest.interactionSeconds : objective.target,
    } : null,
    secondsRemaining: game ? secondsRemaining(now) : null,
  }, location.origin);
}

function updateGuide() {
  const { kind } = manifest.objective;
  if (touch.matches) {
    guide.textContent = kind === 'interact' ? '点方向移动，按住互动按钮完成目标。' : '点方向按钮移动。';
  } else {
    guide.textContent = kind === 'interact' ? '点画面获得焦点，方向键 / WASD 移动，按住空格互动。' : '点画面获得焦点，方向键 / WASD 移动。';
  }
}

function updateReadout(now) {
  const { objective, labels } = manifest;
  if (game.state === 'ready') setText(statusText, '准备就绪');
  else if (game.state === 'won') setText(statusText, '目标达成');
  else if (game.state === 'lost') setText(statusText, game.lossReason === 'timeout' ? '时间已到' : `碰到了${labels.hazard}`);
  else if (objective.kind === 'deliver' && game.collected >= objective.target) setText(statusText, `现在前往${labels.exit}`);
  else if (objective.kind === 'interact' && tileAt(game.column, game.row) === 'E') setText(statusText, `可以和${labels.exit}互动`);
  else setText(statusText, '试玩中');

  const countable = ['collect', 'deliver', 'explore'].includes(objective.kind);
  counter.hidden = !countable;
  if (countable) {
    const recorded = counterValue();
    setText(counter, objective.target ? `${recorded} / ${objective.target}` : `已探索 ${recorded} 格`);
  }

  const remaining = secondsRemaining(now);
  clock.hidden = remaining === null;
  if (remaining !== null) {
    const clockText = `剩余 ${remaining} 秒`;
    if (clock.textContent !== clockText) {
      clock.textContent = clockText;
      notificationPending = true;
    }
  }
  progress.hidden = objective.kind !== 'interact' || game.interactionValue <= 0;
  progress.value = game.interactionValue;
}

function tileAt(column, row) {
  return manifest.layout[row]?.[column] ?? '#';
}

function keyAt(column, row) {
  return row * manifest.layout[0].length + column;
}

function resetGame() {
  const spawn = scenery.P[0];
  const now = performance.now();
  const collectedTiles = scenery.C.map(({ column, row }) => keyAt(column, row));
  game = {
    column: spawn.column,
    row: spawn.row,
    fromColumn: spawn.column,
    fromRow: spawn.row,
    movedAt: now,
    nextMoveAt: now,
    state: 'ready',
    startedAt: null,
    endedAt: null,
    lossReason: null,
    remaining: new Set(collectedTiles),
    visited: new Set([keyAt(spawn.column, spawn.row)]),
    collected: 0,
    interactAt: null,
    interactionValue: 0,
  };
  clearInput();
  updateReadout(now);
  notify(now, true);
}

function startIfReady(now) {
  if (game.state !== 'ready') return false;
  game.state = 'playing';
  game.startedAt = now;
  return true;
}

function finish(state, now, lossReason = null) {
  game.state = state;
  game.endedAt = now;
  game.lossReason = lossReason;
  clearInput();
  updateReadout(now);
  notify(now, true);
}

function move(direction, now) {
  const [deltaColumn, deltaRow] = directions[direction];
  const column = game.column + deltaColumn;
  const row = game.row + deltaRow;
  game.nextMoveAt = now + 1000 / manifest.playerSpeed;
  const tile = tileAt(column, row);
  if (tile === '#') return;

  const isFirstMove = startIfReady(now);
  game.fromColumn = game.column;
  game.fromRow = game.row;
  game.column = column;
  game.row = row;
  game.movedAt = now;
  const cell = keyAt(column, row);
  game.visited.add(cell);
  if (game.remaining.delete(cell)) game.collected++;
  const { objective } = manifest;
  if (isFirstMove) notify(now, true);
  if (tile === 'H' && hasHazardFailure(objective)) {
    finish('lost', now, 'hazard');
    return;
  }

  const hasItems = game.collected >= objective.target;
  const complete =
    (objective.kind === 'collect' && hasItems) ||
    (objective.kind === 'deliver' && hasItems && tile === 'E') ||
    (objective.kind === 'reach' && tile === 'E') ||
    (objective.kind === 'explore' && objective.target > 0 && game.visited.size >= objective.target);
  if (complete) finish('won', now);
  else notify(now);
}

function interact(now) {
  const canInteract = manifest.objective.kind === 'interact' && tileAt(game.column, game.row) === 'E' && activeInteractions.size > 0;
  if (!canInteract) {
    if (game.interactionValue > 0) notificationPending = true;
    game.interactAt = null;
    game.interactionValue = 0;
    return;
  }
  if (startIfReady(now)) notify(now, true);
  game.interactAt ??= now;
  game.interactionValue = Math.min(1, (now - game.interactAt) / (1000 * manifest.interactionSeconds));
  if (game.interactionValue >= 1) finish('won', now);
  else notificationPending = true;
}

function pressDirection(id, direction) {
  if (!activeDirections.has(id)) {
    activeDirections.set(id, direction);
    pendingDirection = direction;
  }
}

function clearInput() {
  activeDirections.clear();
  activeInteractions.clear();
  pendingDirection = null;
  for (const button of document.querySelectorAll('.is-held')) button.classList.remove('is-held');
}

function keyboardMovement(event) {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return Object.hasOwn(movementKeys, key) ? movementKeys[key] : null;
}

window.addEventListener('keydown', event => {
  if (!game || event.ctrlKey || event.metaKey || event.altKey) return;
  const direction = keyboardMovement(event);
  if (direction) {
    event.preventDefault();
    pressDirection(event.code, direction);
  } else if (event.code === 'Space' && manifest.objective.kind === 'interact' && !event.target.closest?.('button')) {
    event.preventDefault();
    activeInteractions.add('keyboard');
  }
});
window.addEventListener('keyup', event => {
  activeDirections.delete(event.code);
  if (event.code === 'Space') activeInteractions.delete('keyboard');
});
window.addEventListener('blur', clearInput);
canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
restart.addEventListener('click', () => {
  resetGame();
  canvas.focus({ preventScroll: true });
});

for (const button of document.querySelectorAll('.touch-controls button')) {
  const direction = button.dataset.direction;
  button.addEventListener('pointerdown', event => {
    if (!game) return;
    event.preventDefault();
    if (direction) pressDirection(event.pointerId, direction);
    else activeInteractions.add(event.pointerId);
    button.classList.add('is-held');
    button.setPointerCapture(event.pointerId);
  });
  const release = event => {
    activeDirections.delete(event.pointerId);
    activeInteractions.delete(event.pointerId);
    button.classList.remove('is-held');
  };
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, release);
}

function rounded(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function circle(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, 2 * Math.PI);
}

function drawGround() {
  const { layout, palette } = manifest;
  ground = document.createElement('canvas');
  ground.width = canvas.width;
  ground.height = canvas.height;
  const ctx = ground.getContext('2d');
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, ground.width, ground.height);
  ctx.lineWidth = 1;

  for (let row = 0; row < layout.length; row++) {
    for (let column = 0; column < layout[row].length; column++) {
      const wall = tileAt(column, row) === '#';
      const x = column * tileSize;
      const y = row * tileSize;
      ctx.fillStyle = wall ? palette.obstacle : palette.ground;
      ctx.globalAlpha = wall ? 1 : ((column + row) % 2 ? 0.92 : 0.83);
      ctx.fillRect(x, y, tileSize, tileSize);
      if (wall) {
        rounded(ctx, x + 2, y + 2, tileSize - 4, tileSize - 6, 5);
        ctx.strokeStyle = '#ffffff24';
        ctx.stroke();
        ctx.fillStyle = '#00000026';
        ctx.fillRect(x + 3, y + tileSize - 9, tileSize - 6, 5);
      } else {
        ctx.fillStyle = '#ffffff16';
        const pattern = (row * 23 + column * 31) % 14;
        ctx.fillRect(x + 10 + pattern, y + 12 + pattern, 2, 2);
        ctx.fillStyle = '#00000014';
        ctx.fillRect(x + 1, y + tileSize - 1, tileSize - 1, 1);
      }
    }
  }
  ctx.globalAlpha = 1;
}

function drawCollectible(x, y, time) {
  const lift = Math.sin(time / 380 + (x + y) / 38) * 3;
  context.save();
  context.translate(x, y + lift);
  context.fillStyle = manifest.palette.collectible;
  context.shadowColor = manifest.palette.collectible;
  context.shadowBlur = 13;
  context.beginPath();
  context.moveTo(0, -13);
  context.lineTo(10, 0);
  context.lineTo(0, 13);
  context.lineTo(-10, 0);
  context.closePath();
  context.fill();
  context.shadowBlur = 0;
  context.strokeStyle = '#ffffff99';
  context.stroke();
  context.restore();
}

function drawHazard(x, y) {
  context.save();
  context.translate(x, y);
  rounded(context, -19, -19, 38, 38, 6);
  context.fillStyle = `${manifest.palette.hazard}53`;
  context.fill();
  context.strokeStyle = `${manifest.palette.hazard}af`;
  context.stroke();
  context.beginPath();
  context.moveTo(0, -12);
  context.lineTo(12, 10);
  context.lineTo(-12, 10);
  context.closePath();
  context.fillStyle = manifest.palette.hazard;
  context.fill();
  context.strokeStyle = '#ffffff80';
  context.stroke();
  context.fillStyle = '#19141d';
  context.fillRect(-1.5, -6, 3, 8);
  context.fillRect(-1.5, 5, 3, 3);
  context.restore();
}

function drawExit(x, y, now) {
  const pulse = 0.75 + Math.sin(now / 330) * 0.15;
  context.save();
  context.translate(x, y);
  rounded(context, -15, -15, 30, 30, 7);
  context.fillStyle = `${manifest.palette.exit}65`;
  context.fill();
  context.globalAlpha = pulse;
  context.strokeStyle = manifest.palette.exit;
  context.lineWidth = 3;
  context.stroke();
  context.globalAlpha = 1;
  context.beginPath();
  context.moveTo(-5, 0);
  context.lineTo(4, 0);
  context.moveTo(0, -4);
  context.lineTo(4, 0);
  context.lineTo(0, 4);
  context.strokeStyle = '#ffffffcc';
  context.lineWidth = 2;
  context.stroke();
  context.restore();
}

function drawPlayer(now) {
  const ratio = Math.min((now - game.movedAt) / (850 / manifest.playerSpeed), 1);
  const blend = ratio * (2 - ratio);
  const x = (game.fromColumn + (game.column - game.fromColumn) * blend + 0.5) * tileSize;
  const y = (game.fromRow + (game.row - game.fromRow) * blend + 0.5) * tileSize;
  context.save();
  context.translate(x, y);
  context.beginPath();
  context.ellipse(0, 10, 16, 8, 0, 0, Math.PI * 2);
  context.fillStyle = '#00000045';
  context.fill();
  circle(context, 0, -3, 14);
  context.lineWidth = 2;
  context.fillStyle = manifest.palette.player;
  context.fill();
  context.strokeStyle = '#ffffffcc';
  context.stroke();
  context.fillStyle = '#19141d';
  circle(context, -4.5, -4, 1.8);
  context.fill();
  circle(context, 4.5, -4, 1.8);
  context.fill();
  context.restore();
}

function draw(now) {
  context.drawImage(ground, 0, 0);
  if (manifest.objective.kind === 'explore') {
    context.fillStyle = `${manifest.palette.exit}44`;
    const width = manifest.layout[0].length;
    for (const cell of game.visited) {
      context.fillRect((cell % width) * tileSize + 2, Math.floor(cell / width) * tileSize + 2, tileSize - 4, tileSize - 4);
    }
  }
  for (const tile of scenery.H) drawHazard(tile.x, tile.y);
  for (const tile of scenery.E) drawExit(tile.x, tile.y, now);
  for (const tile of scenery.C) {
    if (game.remaining.has(keyAt(tile.column, tile.row))) drawCollectible(tile.x, tile.y, now);
  }
  drawPlayer(now);
}

function tick(now) {
  if (['ready', 'playing'].includes(game.state)) {
    if (game.state === 'playing' && secondsRemaining(now) === 0) {
      finish('lost', now, 'timeout');
    } else {
      const direction = pendingDirection || [...activeDirections.values()].at(-1);
      if (direction && now >= game.nextMoveAt) {
        pendingDirection = null;
        move(direction, now);
      }
      if (['ready', 'playing'].includes(game.state)) interact(now);
    }
  }
  draw(now);
  updateReadout(now);
  if (notificationPending && now - notificationAt >= 250) notify(now);
  requestAnimationFrame(tick);
}

function buildScenery() {
  scenery = { P: [], C: [], H: [], E: [] };
  for (const [row, line] of manifest.layout.entries()) {
    for (const [column, tile] of [...line].entries()) {
      if (!Object.hasOwn(scenery, tile)) continue;
      scenery[tile].push({ column, row, x: (column + 0.5) * tileSize, y: (row + 0.5) * tileSize });
    }
  }
}

async function openBuild() {
  const safeId = /^[\w-]+$/;
  if (!projectId || !buildId || !safeId.test(projectId) || !safeId.test(buildId)) throw new Error('缺少可玩的版本编号。请从工作台打开。');
  if (!context) throw new Error('当前浏览器无法打开二维游戏场景。');
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/builds/${encodeURIComponent(buildId)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('找不到这个试玩版本。请回到工作台重新选择。');
  const { build } = await response.json();
  if (build?.id !== buildId) throw new Error('打开的版本和请求不一致，请重试。');
  manifest = normalizeBuild(build.manifest);
  buildScenery();
  if (scenery.P.length !== 1) throw new Error('该试玩版本缺少唯一出生点。');
  canvas.width = manifest.layout[0].length * tileSize;
  canvas.height = manifest.layout.length * tileSize;
  drawGround();
  document.title = `${manifest.title} · 试玩预览`;
  title.textContent = manifest.title;
  objectiveText.textContent = [
    describeObjective(),
    hasHazardFailure(manifest.objective) ? `避开${manifest.labels.hazard}。` : '',
  ].join('');
  objectiveText.hidden = false;
  canvas.setAttribute('aria-label', `${manifest.labels.player}的游戏场景`);
  action.hidden = manifest.objective.kind !== 'interact';
  touch.addEventListener('change', updateGuide);
  updateGuide();
  notice.hidden = true;
  canvas.hidden = false;
  footer.hidden = false;
  restart.disabled = false;
  resetGame();
  requestAnimationFrame(tick);
}

openBuild().catch(error => {
  title.textContent = '试玩未加载';
  notice.textContent = error instanceof TypeError ? '无法访问试玩服务，请返回工作台后重试。' : error.message;
  notify(performance.now(), true, 'error');
});
