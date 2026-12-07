import {
  beginScratch, cashOutScratch, chooseScratchUpgrade, createScratchRun, finishScratch, nextScratchTicket, scratchRisk,
} from '/scratch-engine.mjs';

const byId = name => document.getElementById(`scratch-${name}`);
const app = byId('app');
const scene = byId('scene');
const art = byId('art');
const prize = byId('prize');
const cash = byId('cash');
const next = byId('next');
const restart = byId('restart');
const query = new URLSearchParams(location.search);
const projectId = query.get('project');
const buildId = query.get('build');
const safeId = /^[\w-]+$/;
const coverWidth = 160;
const coverHeight = 142;
const maskColumns = 32;
const maskRows = 28;
const radius = 17;
const symbolLabels = { bell: '铃铛', coin: '金币', blank: '空格', bomb: '雷' };
const upgradeLabels = { shield: '去雷印章', bonus: '双墨加印', peek: '显影纸' };
const cells = [];
let build;
let run;
let manifest;
let hasArtwork = false;
let pointer = null;
let started = false;

function setText(node, value) {
  if (node.textContent !== value) node.textContent = value;
}

function isOpening(value) {
  return value.stageIndex === 0 && value.completedTickets === 0;
}

function createCell(index) {
  const button = document.createElement('button');
  button.id = `scratch-cell-${index}`;
  button.className = 'scratch-cell';
  button.type = 'button';
  const symbol = document.createElement('span');
  symbol.className = 'scratch-symbol';
  symbol.setAttribute('aria-hidden', 'true');
  const value = document.createElement('span');
  value.className = 'scratch-value';
  symbol.append(value);
  const cover = document.createElement('canvas');
  cover.className = 'scratch-cover';
  cover.width = coverWidth;
  cover.height = coverHeight;
  cover.setAttribute('aria-hidden', 'true');
  button.append(symbol, cover);
  const entry = { button, symbol, value, cover, context: cover.getContext('2d'), mask: new Uint8Array(maskColumns * maskRows), erased: 0, keyboardPasses: 0 };
  button.addEventListener('pointerdown', event => startPaint(index, event));
  button.addEventListener('pointermove', event => movePaint(index, event));
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(event, pausePaint);
  button.addEventListener('click', event => { if (event.detail === 0) keyboardPaint(index); });
  byId('cells').append(button);
  return entry;
}

function paintCoating(cell, index) {
  const context = cell.context;
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = manifest.palette.paper;
  context.fillRect(0, 0, coverWidth, coverHeight);
  for (let row = 0; row < 27; row++) {
    for (let column = 0; column < 31; column++) {
      const shade = (row * 67 + column * 47 + index * 29) % 23;
      context.fillStyle = shade < 3 ? manifest.palette.cobalt : manifest.palette.ink;
      context.globalAlpha = 0.68 + shade / 80;
      context.beginPath();
      context.arc(column * 5.4 + (row % 2) * 2.7 - 1, row * 5.4 + 1, 2.15 + shade / 55, 0, Math.PI * 2);
      context.fill();
    }
  }
  context.globalAlpha = 1;
}

function resetCells() {
  cells.forEach((cell, index) => {
    cell.mask.fill(0);
    cell.erased = 0;
    cell.keyboardPasses = 0;
    paintCoating(cell, index);
  });
}

function postStatus() {
  if (window.parent === window) return;
  const state = !run ? 'error' : ['won', 'lost'].includes(run.phase) ? run.phase : started ? 'playing' : 'ready';
  const stage = run && manifest.stages[run.stageIndex];
  window.parent.postMessage({ type: 'workbench-play-state', buildId, state, position: null,
    objective: run ? { kind: 'scratch', current: run.coins, target: stage.target } : null, secondsRemaining: null }, location.origin);
}

function render() {
  const stage = manifest.stages[run.stageIndex];
  const { ticket } = run;
  const playing = run.phase === 'playing';
  app.dataset.phase = run.phase;
  setText(byId('stage'), `${run.stageIndex + 1} / ${manifest.stages.length}`);
  setText(byId('coins'), `${run.coins} / ${stage.target}`);
  setText(byId('tickets'), String(stage.tickets - run.completedTickets));
  setText(prize, `+${ticket.pending}`);
  prize.setAttribute('aria-label', `待领奖金 ${ticket.pending} 枚`);
  prize.classList.toggle('is-original', hasArtwork && isOpening(run) && ticket.pending === manifest.layout.openingPending);
  const cashAllowed = playing && ticket.lockedIndex === null && ticket.cells.some(item => item.revealed);
  cash.disabled = !cashAllowed;
  cash.title = !playing ? '这张票已结算' : ticket.lockedIndex !== null ? '完成当前格后可以兑奖' : cashAllowed ? `领取本票 ${ticket.pending} 枚金币` : '揭晓一格后可以兑奖';
  next.hidden = run.phase !== 'settled';
  restart.disabled = false;
  const risk = scratchRisk(run);
  setText(byId('risk'), risk.label);
  byId('risk').dataset.risk = risk.probability === null ? '' : risk.probability >= 1 / 3 ? 'high' : 'low';
  const pending = byId('pending');
  pending.hidden = !playing;
  setText(pending, `待领 ${ticket.pending} 枚`);
  const lockedCell = ticket.lockedIndex === null ? null : cells[ticket.lockedIndex];
  const coverage = lockedCell ? lockedCell.erased / lockedCell.mask.length : 0;
  setText(byId('message'), run.message);
  setText(byId('hint'), lockedCell ? `已擦除 ${Math.floor(coverage * 100)}%，到 ${Math.round(manifest.layout.brushThreshold * 100)}% 结算。松手保留进度。`
    : playing ? '按住并拖动擦开涂层。松手暂停。键盘可聚焦格子，再按空格分段刮开。'
    : run.phase === 'settled' ? '本票已结算，可以查看下一张。' : '');

  cells.forEach((cell, index) => {
    const item = ticket.cells[index];
    const locked = ticket.lockedIndex === index;
    const openingIllustration = hasArtwork && isOpening(run) && (index < 3 || !item.revealed && !locked && cell.erased === 0);
    cell.button.classList.toggle('is-original', openingIllustration);
    cell.button.classList.toggle('is-active', locked);
    cell.button.classList.toggle('is-ready', !item.revealed);
    cell.button.disabled = !playing || item.revealed || (ticket.lockedIndex !== null && !locked);
    cell.button.dataset.revealed = String(item.revealed);
    cell.button.dataset.coverage = String(Math.floor(cell.erased / cell.mask.length * 100));
    cell.symbol.dataset.symbol = item.symbol;
    cell.cover.hidden = item.revealed;
    setText(cell.value, item.value ? `+${item.value}` : '');
    const result = item.revealed ? `${symbolLabels[item.symbol]}${item.value ? `，${item.value} 枚` : ''}` : locked ? `正在刮，已擦除 ${Math.floor(coverage * 100)}%` : '未揭晓';
    cell.button.setAttribute('aria-label', `第 ${index + 1} 格，${result}`);
  });
}

function renderUpgrades() {
  const container = byId('upgrades');
  container.hidden = run.upgrades.length === 0;
  container.replaceChildren(...run.upgrades.map(id => {
    const chip = document.createElement('span');
    chip.textContent = upgradeLabels[id] || id;
    return chip;
  }));
}

function showOverlay(focus = true) {
  const overlay = byId('overlay');
  const actions = byId('overlay-actions');
  overlay.hidden = !['upgrade', 'won', 'lost'].includes(run.phase);
  actions.replaceChildren();
  if (overlay.hidden) return;
  const choice = run.phase === 'upgrade';
  setText(byId('overlay-title'), choice ? '选一项局内升级' : run.phase === 'won' ? '全部阶段达标' : '本局结束');
  setText(byId('overlay-body'), run.message);
  for (const item of (choice ? run.choices : [{ label: '重新开始' }])) {
    const button = document.createElement('button');
    button.type = 'button';
    const label = document.createElement('strong');
    label.textContent = item.label;
    button.append(label);
    if (item.description) {
      const description = document.createElement('small');
      description.textContent = item.description;
      button.append(description);
    }
    button.addEventListener('click', choice ? () => update(chooseScratchUpgrade(run, item.id)) : reset);
    actions.append(button);
  }
  if (focus) actions.querySelector('button')?.focus({ preventScroll: true });
}

function update(value, force = false) {
  if (value === run && !force) return;
  const previous = run;
  const fresh = force || !previous || value.stageIndex !== previous.stageIndex || (value.phase === 'playing' && previous.phase !== 'playing');
  run = value;
  if (fresh) resetCells();
  render();
  if (fresh || previous?.phase !== run.phase) {
    showOverlay(!force);
    if (!force && run.phase === 'settled') next.focus({ preventScroll: true });
    if (!force && fresh && run.phase === 'playing') cells.find(cell => !cell.button.disabled)?.button.focus({ preventScroll: true });
  }
  if (fresh || run.upgrades !== previous?.upgrades) renderUpgrades();
  postStatus();
}

function reset() {
  if (!manifest) return;
  stopPointer();
  started = false;
  update(createScratchRun(manifest), true);
}

function stopPointer() {
  if (!pointer) return;
  const active = pointer;
  pointer = null;
  const button = cells[active.index].button;
  if (button.hasPointerCapture(active.id)) button.releasePointerCapture(active.id);
}

function pausePaint(event) {
  if (pointer?.id === event.pointerId) stopPointer();
}

function coordinates(button, event) {
  const rect = button.getBoundingClientRect();
  return { x: (event.clientX - rect.left) * coverWidth / rect.width, y: (event.clientY - rect.top) * coverHeight / rect.height };
}

function startPaint(index, event) {
  if (pointer || cells[index].button.disabled || !run || event.button !== 0) return;
  event.preventDefault();
  started = true;
  update(beginScratch(run, index));
  if (run.ticket.lockedIndex !== index) return;
  const button = cells[index].button;
  button.focus({ preventScroll: true });
  button.setPointerCapture(event.pointerId);
  const point = coordinates(button, event);
  pointer = { index, id: event.pointerId, point };
  erase(index, point, point);
}

function movePaint(index, event) {
  if (pointer?.id !== event.pointerId || pointer.index !== index) return;
  const point = coordinates(cells[index].button, event);
  const before = pointer.point;
  pointer.point = point;
  erase(index, before, point);
}

function stamp(cell, x, y) {
  const context = cell.context;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  const scaledX = coverWidth / maskColumns;
  const scaledY = coverHeight / maskRows;
  const firstRow = Math.max(0, Math.floor((y - radius) / scaledY));
  const lastRow = Math.min(maskRows - 1, Math.floor((y + radius) / scaledY));
  const firstColumn = Math.max(0, Math.floor((x - radius) / scaledX));
  const lastColumn = Math.min(maskColumns - 1, Math.floor((x + radius) / scaledX));
  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      const index = row * maskColumns + column;
      if (!cell.mask[index] && ((column + .5) * scaledX - x) ** 2 + ((row + .5) * scaledY - y) ** 2 <= radius ** 2) {
        cell.mask[index] = 1;
        cell.erased++;
      }
    }
  }
}

function erase(index, from, to) {
  const cell = cells[index];
  if (!run || run.ticket.lockedIndex !== index) return;
  cell.context.globalCompositeOperation = 'destination-out';
  cell.context.fillStyle = '#000';
  const steps = Math.max(1, Math.min(140, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (radius * .36))));
  for (let step = 0; step <= steps; step++) {
    const fraction = step / steps;
    stamp(cell, from.x + (to.x - from.x) * fraction, from.y + (to.y - from.y) * fraction);
  }
  cell.context.globalCompositeOperation = 'source-over';
  if (cell.erased / cell.mask.length >= manifest.layout.brushThreshold) {
    stopPointer();
    update(finishScratch(run, index));
    if (run.phase === 'playing' && document.activeElement === document.body) {
      (cells.find(item => !item.button.disabled)?.button || cash).focus({ preventScroll: true });
    }
  } else {
    render();
  }
}

function keyboardPaint(index) {
  if (!run || pointer || cells[index].button.disabled) return;
  started = true;
  update(beginScratch(run, index));
  if (run.ticket.lockedIndex !== index) return;
  const cell = cells[index];
  const pass = cell.keyboardPasses++;
  const y = (pass % 5 + .45) * coverHeight / 5;
  erase(index, { x: 4, y }, { x: coverWidth - 4, y });
}

cash.addEventListener('click', () => { if (run) { started = true; update(cashOutScratch(run)); } });
next.addEventListener('click', () => { if (run) update(nextScratchTicket(run)); });
restart.addEventListener('click', reset);

async function loadArtwork() {
  const source = build.artReferenceUrl || build.artReference?.url;
  const layout = build.artLayout || build.artReference?.layout;
  if (layout !== 'screenprint-ticket-v1' || !source) return;
  const expected = `/api/projects/${encodeURIComponent(projectId)}/builds/${encodeURIComponent(buildId)}/art-reference`;
  const url = new URL(source, location.origin);
  if (url.origin !== location.origin || url.pathname !== expected) return;
  art.src = url.href;
  try { await art.decode(); } catch { return; }
  hasArtwork = true;
  art.hidden = false;
  const foreground = byId('art-foreground');
  foreground.src = art.src;
  foreground.hidden = false;
  scene.classList.add('has-art');
}

async function load() {
  if (!projectId || !buildId || !safeId.test(projectId) || !safeId.test(buildId)) throw new Error('缺少可玩的版本编号。请从工作台打开。');
  const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/builds/${encodeURIComponent(buildId)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('找不到这个试玩版本。');
  ({ build } = await response.json());
  if (build?.id !== buildId || build.engine !== 'scratch2d' || !build.manifest?.layout || !build.manifest.stages?.length) throw new Error('这个版本的刮票配置无法加载。');
  manifest = build.manifest;
  for (const [key, value] of Object.entries(manifest.palette)) if (/^#[\da-f]{6}$/i.test(value)) app.style.setProperty(`--${key}`, value);
  setText(byId('title'), manifest.title);
  setText(byId('version'), `桌面刮票试玩 · ${build.label || ''}`);
  byId('version').hidden = false;
  for (let index = 0; index < 6; index++) cells.push(createCell(index));
  await loadArtwork();
  reset();
}

load().catch(error => {
  setText(byId('message'), error.message || '这个版本没有加载成功。');
  setText(byId('hint'), '回到工作台重新打开试玩。');
  setText(byId('risk'), '无法试玩');
  postStatus();
});
