export const scratchEngineId = 'scratch2d';

const paletteKeys = ['paper', 'vermilion', 'gold', 'ink', 'cobalt', 'mint'];
const colors = ['#f5ecd4', '#d94334', '#e0a52d', '#263257', '#2f52c8', '#8eceb0'];
const upgrades = [
  { id: 'shield', label: '去雷印章', description: '之后每张票少一颗雷，风险提示按剩余雷数更新。' },
  { id: 'bonus', label: '双墨加印', description: '之后每个铃铛或金币格多给 2 枚。' },
  { id: 'peek', label: '显影纸', description: '之后每张票开场额外显影一个安全格，将其奖金计入待兑奖。' },
];

function text(value, limit) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';
}

export function supportsScratchProduction(design) {
  const gameplay = design?.gameplay?.draft || design?.gameplay || {};
  const controls = gameplay.controls || '';
  const loop = gameplay.loop || '';
  return /刮|擦除|涂层/.test(controls) && /拖|按住/.test(controls) && /票|兑奖|收手/.test(loop);
}

export function createScratchManifest(design, title) {
  const art = design?.art || {};
  const palette = Object.fromEntries(paletteKeys.map((key, index) => {
    const choice = art.palette?.[index];
    return [key, /^#[\da-f]{6}$/i.test(choice || '') ? choice : colors[index]];
  }));
  return {
    title: text(title, 64) || '套印彩票台',
    palette,
    layout: { aspect: '16:9', cameraDegrees: 35, openingBells: 3, openingPending: 12, brushThreshold: 0.52 },
    stages: [{ target: 26, tickets: 4, upgradeAfter: 2 }, { target: 35, tickets: 5, upgradeAfter: 2 }],
    art: { style: text(art.style, 120), scene: text(art.scene, 1000), highlight: text(art.highlight, 1000), notes: text(art.notes, 1200) },
  };
}

function random(seed) {
  const next = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return [next, next / 4294967296];
}

function newTicket(run) {
  const [seed, roll] = random(run.seed);
  const opening = run.stageIndex === 0 && run.completedTickets === 0;
  const kind = opening || roll < 0.57 ? 'low' : 'high';
  const bonus = run.upgrades.includes('bonus') ? 2 : 0;
  const bombTotal = (kind === 'low' ? 1 : 2) - Number(run.upgrades.includes('shield'));
  const coins = kind === 'high' ? 10 : 6;
  const lowerCells = Array.from({ length: bombTotal }, () => ({ symbol: 'bomb', value: 0 }));
  lowerCells.push({ symbol: 'coin', value: coins + bonus });
  while (lowerCells.length < (opening ? 3 : 6)) {
    lowerCells.push(lowerCells.length % 3 === 2 ? { symbol: 'blank', value: 0 } : { symbol: 'bell', value: 4 + bonus });
  }
  let cursor = seed;
  for (let index = lowerCells.length - 1; index > 0; index--) {
    const [next, value] = random(cursor);
    cursor = next;
    const other = Math.floor(value * (index + 1));
    [lowerCells[index], lowerCells[other]] = [lowerCells[other], lowerCells[index]];
  }
  const initial = opening ? Array.from({ length: 3 }, () => ({ symbol: 'bell', value: 4, revealed: true })) : [];
  const cells = [...initial, ...lowerCells.map(cell => ({ ...cell, revealed: false }))];
  if (run.upgrades.includes('peek')) {
    const safe = cells.find(cell => !cell.revealed && cell.value > 0);
    if (safe) safe.revealed = true;
  }
  const pending = cells.reduce((total, cell) => total + (cell.revealed ? cell.value : 0), 0);
  return { ...run, seed: cursor, phase: 'playing', ticket: { kind, bombTotal, cells, pending, lockedIndex: null }, choices: [],
    message: pending ? `已有 ${pending} 枚待兑奖。可以收手，也可以继续刮。` : '按住并拖动以刮开一格。' };
}

export function createScratchRun(manifest, seed = Date.now()) {
  return newTicket({ manifest, seed: seed >>> 0, stageIndex: 0, completedTickets: 0, coins: 0, upgrades: [], receipt: null });
}

export function scratchRisk(run) {
  if (run.phase !== 'playing') return { label: '本票已结算', probability: null };
  const known = run.ticket.cells.filter(cell => cell.revealed);
  const remaining = run.ticket.cells.length - known.length;
  const bombs = run.ticket.bombTotal - known.filter(cell => cell.symbol === 'bomb').length;
  const probability = remaining ? bombs / remaining : 0;
  return { label: probability >= 1 / 3 ? '风险偏高' : '风险偏低', probability };
}

export function beginScratch(run, index) {
  if (run.phase !== 'playing' || !Number.isInteger(index) || run.ticket.cells[index]?.revealed !== false || run.ticket.lockedIndex !== null) return run;
  return { ...run, ticket: { ...run.ticket, lockedIndex: index }, message: '可以松手暂停，完成这格后再换格或兑奖。' };
}

function settle(run, amount, reason) {
  const completedTickets = run.completedTickets + 1;
  const coins = run.coins + amount;
  const rules = run.manifest.stages[run.stageIndex];
  const message = reason === 'bomb' ? '刮到雷，这张票结算 0 枚。' : `${reason === 'last' ? '最后一格已刮完，自动兑奖' : '已兑奖'} +${amount} 枚。`;
  const result = { ...run, coins, completedTickets, ticket: { ...run.ticket, pending: 0, lockedIndex: null },
    receipt: { amount, reason, message }, message };
  if (coins >= rules.target) {
    if (run.stageIndex === run.manifest.stages.length - 1) return { ...result, phase: 'won', message: `${message} 所有阶段均已达标。` };
    return { ...newTicket({ ...result, coins: 0, completedTickets: 0, stageIndex: run.stageIndex + 1 }),
      message: `${message} 已进入第 ${run.stageIndex + 2} 阶段，阶段金币从 0 开始。` };
  }
  if (completedTickets >= rules.tickets) return { ...result, phase: 'lost', message: `${message} 票已用完，本阶段还差 ${rules.target - coins} 枚。` };
  const choices = upgrades.filter(upgrade => !run.upgrades.includes(upgrade.id));
  if (completedTickets === rules.upgradeAfter && choices.length) {
    return { ...result, phase: 'upgrade', choices, message: `${message} 选一项升级，从下一张票开始生效。` };
  }
  return { ...result, phase: 'settled' };
}

export function finishScratch(run, index) {
  if (run.phase !== 'playing' || run.ticket.lockedIndex !== index || run.ticket.cells[index]?.revealed !== false) return run;
  const cell = run.ticket.cells[index];
  const cells = run.ticket.cells.map((item, position) => position === index ? { ...item, revealed: true } : item);
  const pending = run.ticket.pending + cell.value;
  const next = { ...run, ticket: { ...run.ticket, lockedIndex: null, cells, pending } };
  if (cell.symbol === 'bomb') return settle(next, 0, 'bomb');
  if (cells.every(item => item.revealed)) return settle(next, pending, 'last');
  return { ...next, message: cell.value ? `揭晓 +${cell.value} 枚，本票待兑奖 ${pending} 枚。` : '刮到了空格。可以继续，也可以兑奖。' };
}

export function cashOutScratch(run) {
  if (run.phase !== 'playing' || run.ticket.lockedIndex !== null || !run.ticket.cells.some(cell => cell.revealed)) return run;
  return settle(run, run.ticket.pending, 'cash');
}

export function nextScratchTicket(run) {
  return run.phase === 'settled' ? newTicket(run) : run;
}

export function chooseScratchUpgrade(run, id) {
  if (run.phase !== 'upgrade' || !run.choices.some(choice => choice.id === id)) return run;
  const next = newTicket({ ...run, upgrades: [...run.upgrades, id] });
  return { ...next, message: `${upgrades.find(upgrade => upgrade.id === id).label}已生效。` };
}

export function runScratchChecks(manifest) {
  const check = (label, passed, detail) => ({ label, passed: Boolean(passed), detail });
  const valid = manifest?.stages?.length >= 2 && manifest.stages.every(stage => Number.isInteger(stage.target) && stage.target > 0 &&
    Number.isInteger(stage.tickets) && Number.isInteger(stage.upgradeAfter) && stage.upgradeAfter > 0 && stage.upgradeAfter < stage.tickets);
  if (!valid) return [check('阶段目标与票数', false, '每个阶段需定义金币目标、有限票数和阶段内升级时机。')];
  const start = createScratchRun(manifest, 13);
  const pending = start.ticket.pending;
  const index = start.ticket.cells.findIndex(cell => !cell.revealed && cell.symbol === 'bomb');
  const locked = beginScratch(start, index);
  const bomb = finishScratch(locked, index);
  const safeIndex = start.ticket.cells.findIndex(cell => !cell.revealed && cell.symbol === 'coin');
  const scratched = finishScratch(beginScratch(start, safeIndex), safeIndex);
  const cash = cashOutScratch(start);
  const rules = manifest.stages[0];
  const enough = cashOutScratch({ ...start, coins: rules.target - 1, completedTickets: rules.upgradeAfter - 1 });
  const insufficient = cashOutScratch({ ...start, completedTickets: rules.tickets - 1, ticket: { ...start.ticket, pending: 0 } });
  const upgrade = cashOutScratch({ ...start, completedTickets: rules.upgradeAfter - 1, ticket: { ...start.ticket, pending: 0 } });
  const enhanced = chooseScratchUpgrade(upgrade, 'shield');
  const plain = nextScratchTicket({ ...upgrade, phase: 'settled' });
  const autoCash = enhanced.ticket.cells.reduce((active, cell, position) =>
    cell.revealed ? active : finishScratch(beginScratch(active, position), position), enhanced);
  const layout = manifest.layout || {};
  return [
    check('开场票面数据', pending === 12 && start.ticket.cells.filter(cell => cell.revealed && cell.symbol === 'bell').length === 3 &&
      start.ticket.cells.length === 6 && layout.aspect === '16:9' && layout.cameraDegrees === 35 && layout.brushThreshold > 0 && layout.brushThreshold < 1,
    '票面为六格，开场三枚已揭晓铃铛与 12 枚待兑奖；16:9 桌面与刮除面积阈值已配置。'),
    check('刮格锁定与风险', cashOutScratch(locked) === locked && beginScratch(locked, safeIndex) === locked &&
      scratchRisk(start).probability === 1 / 3 && scratchRisk(start).probability === scratchRisk(locked).probability &&
      scratchRisk(scratched).probability === 1 / 2,
    '刮格未结算时阻止换格和兑奖；同样的已知信息产生同样的风险。'),
    check('兑奖与踩雷', cash.receipt?.amount === 12 && bomb.receipt?.amount === 0 && bomb.ticket.pending === 0 &&
      autoCash.receipt?.reason === 'last' && autoCash.receipt.amount === enhanced.ticket.cells.reduce((sum, cell) => sum + cell.value, 0),
      '主动兑奖领取待领奖金，最后安全格自动兑奖；踩雷只把当张票结算为 0。'),
    check('阶段进度与失败', enough.stageIndex === 1 && enough.coins === 0 && enough.completedTickets === 0 && insufficient.phase === 'lost',
      '达标立即换阶段并清零金币；票用完仍未达标则结束。'),
    check('升级触发与生效', upgrade.phase === 'upgrade' && enhanced.upgrades.includes('shield') && enhanced.ticket.bombTotal === plain.ticket.bombTotal - 1,
      '阶段未结束时按票数触发选择，去雷印章从下一张实际生效。'),
  ];
}
