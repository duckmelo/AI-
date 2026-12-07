import { createFootballRenderer } from './football-renderer.js';

const FIELD = Object.freeze({ width: 68, length: 104, goalWidth: 13 });
const arcadeRules = Object.freeze({ tackleReach: 3, tackleRecovery: 0.82, shotWindow: 2.4, lateralDistance: 1.3 });
const goalY = FIELD.length / 2;
const goalHeight = 3.9;
const halfWidth = FIELD.width / 2;
const teamRoles = { home: ['林岬', '闻桥', '乔汐'], away: ['顾浪', '唐砾', '许湛'] };
const paceByDifficulty = { easy: 0.9, normal: 1, hard: 1.13 };
const byId = id => document.getElementById(`match-${id}`);
const canvas = byId('canvas');
const title = byId('title');
const label = byId('label');
const restart = byId('restart');
const scoreboard = byId('scoreboard');
const scoreText = byId('score');
const clock = byId('clock');
const cinematic = byId('cinematic');
const cinematicLabel = byId('cinematic-label');
const arcadeHud = byId('arcade-hud');
const tackleStatus = byId('tackle-status');
const passStatus = byId('pass-status');
const specialStatus = byId('special-status');
const overlay = byId('overlay');
const overlayTitle = byId('overlay-title');
const overlayText = byId('overlay-text');
const start = byId('start');
const footer = byId('footer');
const status = byId('status');
const guide = byId('guide');
const touchPanel = byId('touch');
const touch = matchMedia('(pointer: coarse)');
const curveButton = touchPanel.querySelector('[data-action="curve"]');
const passButton = touchPanel.querySelector('[data-action="pass"]');
const tackleButton = touchPanel.querySelector('[data-action="tackle"]');
const url = new URL(location.href);
const projectId = url.searchParams.get('project');
const keys = new Set();
const directionPointers = new Map();
const sprintPointers = new Set();
const movement = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
const keyboardActions = { Space: 'shot', KeyJ: 'shot', KeyK: 'pass', KeyE: 'curve', KeyQ: 'switch' };

const buildId = url.searchParams.get('build');
let manifest;
let renderer;
let match;
let lastFrame = 0;
let lastReport = -Infinity;

function clamp(value, low, high) {
  return Math.max(low, Math.min(value, high));
}

function blend(from, to, ratio) {
  return from + (to - from) * ratio;
}

function otherTeam(side) {
  return side === 'home' ? 'away' : 'home';
}

function attackDirection(side) {
  return side === 'home' ? 1 : -1;
}

function matchTeamName(side) {
  return side === 'home' ? manifest.homeName : manifest.awayName;
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function distance(from, to) {
  return Math.hypot(from.x - to.x, from.y - to.y);
}

function selectedPlayer() {
  return match.players.find(player => player.id === match.selectedId);
}

function possessor() {
  return match.players.find(player => player.id === match.ball.ownerId);
}

function closest(players, target) {
  return players.reduce((nearest, player) => !nearest || distance(player, target) < distance(nearest, target) ? player : nearest, null);
}

function outsidePenalty(player) {
  return attackDirection(player.side) * player.y < goalY - 16.5 || Math.abs(player.x) > 20;
}

function sidePlayers(side, role) {
  return match.players.filter(player => player.side === side && (!role || player.role === role));
}

function createPlayer(side, index) {
  return {
    id: `${side}-${index}`,
    side,
    name: teamRoles[side][index],
    role: index === 0 ? 'keeper' : 'field',
    x: 0, y: 0, z: 0, facing: Math.PI / 2 * attackDirection(side),
    vx: 0, vy: 0, speed: 0,
    selected: false,
    index,
  };
}

function footBall(player) {
  return {
    x: clamp(player.x + Math.cos(player.facing) * 1.08, -halfWidth + 0.35, halfWidth - 0.35),
    y: clamp(player.y + Math.sin(player.facing) * 1.08, -goalY + 0.35, goalY - 0.35),
    z: 0.33,
  };
}

function choosePlayer(player) {
  match.selectedId = player.id;
  for (const candidate of match.players) candidate.selected = candidate === player;
}

function giveBall(player, protectionSeconds = 0.62, retainControl = false) {
  Object.assign(match.ball, footBall(player), { ownerId: player.id, flight: null });
  match.lastControlAt = match.elapsed;
  match.protectedUntil = match.elapsed + protectionSeconds;
  if (match.arcade && match.arcade.window?.playerId !== player.id) match.arcade.window = null;
  if (!retainControl && player.side === 'home' && player.role === 'field') choosePlayer(player);
}

function positionPlayers(side, possessionGrace = 1.05) {
  for (const player of match.players) {
    const direction = attackDirection(player.side);
    player.x = player.role === 'keeper' ? 0 : player.index === 1 ? -14 * direction : 13 * direction;
    player.y = player.role === 'keeper' ? -direction * (goalY - 2.6) : direction * (player.index === 1 ? 12 : 4);
    player.facing = Math.PI / 2 * direction;
    player.vx = player.vy = player.speed = 0;
  }
  const opener = sidePlayers(side, 'field')[0];
  const pressingTeam = sidePlayers(otherTeam(side), 'field');
  if (side === 'home') {
    // Open the short match with a genuine shooting chance outside the penalty area.
    opener.y = 16;
    pressingTeam[0].x = -19;
    pressingTeam[0].y = 30;
    if (pressingTeam[1]) pressingTeam[1].y = 25;
    if (match.arcade && match.phase === 'ready') {
      opener.x = -10;
      opener.y = 12;
      const support = sidePlayers('home', 'field')[1];
      if (support) { support.x = 11; support.y = 7; }
      pressingTeam[0].y = 32;
      if (pressingTeam[1]) pressingTeam[1].y = 30;
    }
  } else {
    opener.y = -14;
    pressingTeam[0].x = 15;
    pressingTeam[0].y = -25;
    if (pressingTeam[1]) pressingTeam[1].y = -12;
  }
  choosePlayer(closest(sidePlayers('home', 'field'), opener));
  giveBall(opener, possessionGrace);
  match.trail.length = 0;
  match.hint = '';
  if (match.arcade) Object.assign(match.arcade, { request: null, window: null });
}

function restartMatch() {
  const players = ['home', 'away'].flatMap(side => Array.from(
    { length: manifest.playersPerTeam }, (_, index) => createPlayer(side, index),
  ));
  match = {
    field: FIELD,
    players,
    ball: { x: 0, y: 0, z: 0.33, ownerId: null, flight: null },
    score: { home: 0, away: 0 },
    phase: 'ready',
    remaining: manifest.durationSeconds,
    elapsed: 0,
    realElapsed: 0,
    trail: [],
    camera: { x: 0, y: 0, zoom: 1, cinematic: 0, progress: 0, goalY, curve: 1 },
    hint: '',
    hintUntil: 0,
    goalPause: 0,
    selectedId: '',
    lastControlAt: 0,
    protectedUntil: 0,
    arcade: manifest.playStyle === 'classic-arcade' ? {
      request: null, window: null,
      tackleUntil: 0, lastTackle: null, tackles: 0, returnPasses: 0, curveShots: 0,
    } : null,
  };
  clearInputs();
  positionPlayers('home', 2.4);
  match.camera.x = match.ball.x * 0.7;
  match.camera.y = match.ball.y * 0.65;
  setMatchPhase('ready');
}

function telemetry(force = false) {
  if (window.parent === window) return;
  const now = performance.now();
  if (!force && now - lastReport < 275) return;
  lastReport = now;
  const phase = match?.phase ?? 'error';
  const state = phase === 'goal' ? 'playing' : phase === 'draw' ? 'lost' : phase;
  window.parent.postMessage({
    type: 'workbench-play-state',
    buildId,
    state,
    result: ['won', 'lost', 'draw'].includes(phase) ? phase : null,
    position: match ? { column: Math.round(match.ball.x), row: Math.round(match.ball.y) } : null,
    objective: match ? { kind: 'football', current: match.score.home, target: manifest.scoreTarget } : null,
    secondsRemaining: match ? Math.ceil(match.remaining) : null,
    score: match ? { ...match.score } : null,
    ...(match?.arcade && { arcade: arcadeSnapshot(selectedPlayer(), possessor()) }),
  }, location.origin);
}

function setMatchPhase(phase) {
  match.phase = phase;
  const open = phase !== 'playing';
  overlay.hidden = !open;
  start.hidden = !['ready', 'won', 'lost', 'draw'].includes(phase);
  touchPanel.hidden = phase !== 'playing';
  if (phase === 'ready') {
    const finish = manifest.scoreTarget ? `率先攻入 ${manifest.scoreTarget} 球，或在终场时领先。` : '终场时进球更多的一方获胜。';
    setText(overlayTitle, '准备开始');
    const opening = match.arcade
      ? '开场可先传球再要回传，接球后在禁区外横移，等必杀提示亮起。'
      : touch.matches ? '开场持球，点「弧线」试一次禁区外射门。' : '开场持球，按 E 试一次禁区外弧线射门。';
    setText(overlayText, `${matchTeamName('home')}对阵${matchTeamName('away')}。${finish}${opening}`);
    setText(start, '开始比赛');
  } else if (phase === 'goal') {
    setText(overlayTitle, `${matchTeamName(match.scoredBy)}进球`);
    setText(overlayText, `${match.score.home} : ${match.score.away}`);
  } else if (['won', 'lost', 'draw'].includes(phase)) {
    setText(overlayTitle, { won: '比赛胜利', lost: '比赛失利', draw: '比赛平局' }[phase]);
    setText(overlayText, `${matchTeamName('home')} ${match.score.home} : ${match.score.away} ${matchTeamName('away')}`);
    setText(start, '再踢一场');
  }
  syncHud();
  telemetry(true);
}

function beginMatch() {
  if (match.phase === 'ready') setMatchPhase('playing');
}

function notice(message, seconds = 1.6) {
  match.hint = message;
  match.hintUntil = match.realElapsed + seconds;
}

function arcadeSnapshot(player, holder) {
  const { arcade, ball, camera } = match;
  const window = arcade.window;
  const pass = ball.flight;
  const elapsed = match.elapsed;
  const windowLeft = window?.playerId === player.id && holder === player ? Math.max(0, window.expiresAt - elapsed) : 0;
  const specialState = windowLeft > 0 ? !outsidePenalty(player) ? 'inside-box' : window.lateral ? 'ready' : 'lateral'
    : window && holder === player ? 'expired' : 'waiting';
  const passState = pass?.returnForId === player.id ? 'returning'
    : arcade.request?.actorId === player.id ? 'requested'
      : holder === player ? 'on-ball' : holder?.side === 'home' || pass?.retainedPlayerId === player.id ? 'requestable' : 'unavailable';
  return {
    possession: holder === player ? 'you' : holder?.side === 'home' ? 'teammate' : holder ? 'opponent' : 'loose',
    ballDistance: Math.round(distance(player, holder || ball) * 10) / 10,
    passState, returnPasses: arcade.returnPasses,
    specialState, specialRemainingMs: Math.ceil(windowLeft * 1000), curveShots: arcade.curveShots,
    lastTackle: arcade.lastTackle, tackles: arcade.tackles,
    tackleCooldownMs: Math.max(0, Math.ceil((arcade.tackleUntil - elapsed) * 1000)),
    camera: pass?.kind === 'curve' ? 'follow' : camera.cinematic > 0.05 ? 'return' : 'play',
  };
}

function syncArcadeHud(snapshot) {
  arcadeHud.hidden = match.phase !== 'playing';
  if (arcadeHud.hidden) return;
  const { tackleCooldownMs, possession, ballDistance, lastTackle, passState, specialState, specialRemainingMs } = snapshot;
  const inRange = possession === 'opponent' && ballDistance <= arcadeRules.tackleReach;
  const tackleKey = touch.matches ? '抢断' : 'F 抢断';
  tackleStatus.dataset.state = tackleCooldownMs && lastTackle || (inRange ? 'ready' : 'idle');
  setText(tackleStatus, tackleCooldownMs
    ? `${lastTackle === 'success' ? '抢断成功' : '抢断未中'} · ${(tackleCooldownMs / 1000).toFixed(1)} 秒`
    : inRange ? `${tackleKey}可用` : `${tackleKey} · 靠近对手`);
  tackleButton.classList.toggle('is-available', inRange && !tackleCooldownMs);
  tackleButton.classList.toggle('is-cooling', Boolean(tackleCooldownMs));

  const passKey = touch.matches ? '' : 'K ';
  passStatus.dataset.state = passState === 'requestable' ? 'ready' : 'idle';
  setText(passStatus, {
    'on-ball': `${passKey}传球`, requestable: `${passKey}要回传`, requested: '已要球 · 等待回传', returning: '回传来球 · 准备接球', unavailable: '队友持球时可要回传',
  }[passState]);
  setText(passButton, passState === 'on-ball' ? '传球' : '要回传');

  const time = specialRemainingMs ? ` · ${(specialRemainingMs / 1000).toFixed(1)} 秒` : '';
  specialStatus.dataset.state = specialState === 'ready' ? 'ready' : 'idle';
  setText(specialStatus, {
    ready: `${touch.matches ? '弧线' : 'E 必杀'}可用${time}`, lateral: `已接回传 · 横移${time}`, 'inside-box': `带球移到禁区外${time}`,
    expired: '时机已过 · 重新要回传', waiting: '必杀 · 回传后横移',
  }[specialState]);
}

function syncHud() {
  const remaining = Math.ceil(match.remaining);
  const clockMinutes = Math.floor(remaining / 60);
  const clockSeconds = String(remaining % 60).padStart(2, '0');
  setText(scoreText, `${match.score.home} : ${match.score.away}`);
  setText(clock, `${clockMinutes}:${clockSeconds}`);
  const player = selectedPlayer();
  const holder = possessor();
  const arcade = match.arcade && arcadeSnapshot(player, holder);
  const arcAvailable = arcade ? arcade.specialState === 'ready' : holder === player && outsidePenalty(player);
  if (arcade) syncArcadeHud(arcade);
  curveButton.classList.toggle('is-available', arcAvailable);
  cinematic.hidden = match.ball.flight?.kind !== 'curve';
  if (match.phase === 'ready') setText(status, `你操控${matchTeamName('home')}，开场持球。`);
  else if (match.phase === 'goal') setText(status, `${matchTeamName(match.scoredBy)}攻入一球。`);
  else if (match.phase === 'draw') setText(status, '终场平局。');
  else if (match.phase === 'won') setText(status, `${matchTeamName('home')}获胜。`);
  else if (match.phase === 'lost') setText(status, `${matchTeamName('away')}获胜。`);
  else if (match.hint && match.realElapsed < match.hintUntil) setText(status, match.hint);
  else if (arcAvailable) setText(status, `${player.name}持球 · ${manifest.powerShotLabel}可用`);
  else if (holder === player) setText(status, `${player.name}持球`);
  else if (holder?.side === 'away') setText(status, `${matchTeamName('away')}控球 · ${arcade && !touch.matches ? '靠近后按 F 抢断' : '靠近抢断'}`);
  else if (holder?.side === 'home') setText(status, `${holder.name}持球${arcade ? ` · ${touch.matches ? '点「要回传」' : '按 K 要回传'}` : ''}`);
  else setText(status, `${player.name} · 追球`);
}

function scoreGoal(side) {
  match.score[side]++;
  match.ball.flight = null;
  match.scoredBy = side;
  match.goalPause = 1.22;
  clearInputs();
  setMatchPhase('goal');
}

function endMatch() {
  const { home, away } = match.score;
  clearInputs();
  setMatchPhase(home === away ? 'draw' : home > away ? 'won' : 'lost');
}

function inputVector() {
  const held = new Set(directionPointers.values());
  for (const key of keys) if (Object.hasOwn(movement, key)) held.add(movement[key]);
  const x = Number(held.has('right')) - Number(held.has('left'));
  const y = Number(held.has('up')) - Number(held.has('down'));
  return { x, y, sprint: sprintPointers.size > 0 || keys.has('ShiftLeft') || keys.has('ShiftRight') };
}

function steer(player, x, y, maxSpeed, dt) {
  const length = Math.max(1, Math.hypot(x, y));
  const easing = 1 - Math.exp(-dt * 16);
  player.vx = blend(player.vx, maxSpeed * x / length, easing);
  player.vy = blend(player.vy, maxSpeed * y / length, easing);
  player.x = clamp(player.x + player.vx * dt, -halfWidth + 1, halfWidth - 1);
  player.y = clamp(player.y + player.vy * dt, -goalY + 0.9, goalY - 0.9);
  player.speed = Math.hypot(player.vx, player.vy);
  if (player.speed > 0.65) player.facing = Math.atan2(player.vy, player.vx);
}

function moveToward(player, point, speed, dt) {
  const dx = point.x - player.x;
  const dy = point.y - player.y;
  const length = Math.hypot(dx, dy);
  const intensity = Math.min(1, length / 2.5);
  steer(player, dx / (length || 1) * intensity, dy / (length || 1) * intensity, speed, dt);
}

function launchFlight(player, destination, kind, { arc, bend, speed }) {
  const origin = { ...footBall(player) };
  const span = distance(origin, destination);
  player.facing = Math.atan2(destination.y - origin.y, destination.x - origin.x);
  const flight = {
    kind, from: origin, to: destination, side: player.side, shooter: player.id,
    arc, bend, duration: Math.max(0.32, span / speed), elapsed: 0,
  };
  Object.assign(match.ball, origin, { ownerId: null, flight });
  if (match.arcade?.window?.playerId === player.id) match.arcade.window = null;
  match.trail = [origin];
  return flight;
}

function shoot(player, curve, aim = 0) {
  const direction = attackDirection(player.side);
  let aimedPost = aim || (player.x <= 0 ? 1 : -1);
  if (!curve && !aim && Math.abs(player.x) < 3) aimedPost = player.index === 1 ? 1 : -1;
  const endX = aimedPost * (curve ? 6.15 : 4.65);
  const curveSide = player.x < 0 ? -1 : player.x > 0 ? 1 : -aimedPost;
  const bend = curve ? curveSide * blend(5.5, 15, manifest.curveStrength) : 0;
  launchFlight(player, { x: endX, y: direction * (goalY + 3.1), z: 0.42 }, curve ? 'curve' : 'shot', {
    arc: curve ? 4.1 : 1.7,
    bend,
    speed: curve ? 47 : player.side === 'home' ? 37 : 29,
  });
  if (curve) {
    if (match.arcade && player.side === 'home') match.arcade.curveShots++;
    match.camera.goalY = direction * goalY;
    match.camera.curve = curveSide;
    notice(manifest.powerShotLabel, 2.7);
  }
}

function passBall(player, target = null, mode = '') {
  const teammates = sidePlayers(player.side).filter(other => other !== player);
  const teammate = target || closest(teammates.filter(other => other.role === 'field'), player) || teammates[0];
  if (!teammate) return;
  const flight = launchFlight(player, { x: teammate.x + teammate.vx * 0.12, y: teammate.y + teammate.vy * 0.12, z: 0.33 }, 'pass', {
    arc: 0.48, bend: 0, speed: mode ? 34 : 29,
  });
  if (mode) flight.receiverId = teammate.id;
  if (mode === 'teammate') flight.retainedPlayerId = player.id;
  if (mode === 'return') flight.returnForId = teammate.id;
  if (player.side === 'home') notice(mode === 'return' ? `${player.name}回传 · 准备接球` : `传向${teammate.name}`);
}

function requestReturn(actor, holder) {
  const arcade = match.arcade;
  const flight = match.ball.flight;
  if (flight?.returnForId === actor.id || arcade.request?.actorId === actor.id) return;
  const passerId = holder && holder.side === 'home' ? holder.id :
    flight?.retainedPlayerId === actor.id ? flight.receiverId : null;
  if (!passerId) { notice('先传给队友，或等队友控球后再要回传'); return; }
  arcade.request = { actorId: actor.id, passerId, expiresAt: match.elapsed + 2.6 };
  notice('已要回传 · 留在可接球的位置');
}

function updateArcade() {
  const { arcade, ball, elapsed } = match;
  const actor = selectedPlayer();
  const window = arcade.window;
  if (window && ball.ownerId === actor.id && window.playerId === actor.id && elapsed < window.expiresAt &&
      outsidePenalty(actor) && Math.abs(actor.x - window.startX) >= arcadeRules.lateralDistance) window.lateral = true;
  const request = arcade.request;
  if (!request) return;
  const passer = possessor();
  if (elapsed >= request.expiresAt || actor.id !== request.actorId || passer?.side === 'away') {
    arcade.request = null;
    notice('回传未接通 · 队友控球后可再要球');
    return;
  }
  if (passer?.id !== request.passerId || elapsed - match.lastControlAt < 0.16) return;
  arcade.request = null;
  passBall(passer, actor, 'return');
}

function receiveFlight(player, flight) {
  const retained = Boolean(flight.retainedPlayerId === match.selectedId && flight.receiverId === player.id);
  const receivedReturn = flight.returnForId === player.id && player.id === match.selectedId;
  giveBall(player, player.role === 'keeper' ? 1 : receivedReturn ? 0.88 : 0.52, retained);
  if (receivedReturn) {
    match.arcade.returnPasses++;
    match.arcade.window = { playerId: player.id, startX: player.x, expiresAt: match.elapsed + arcadeRules.shotWindow, lateral: false };
    notice('已接回传 · 在禁区外横移争取必杀时机');
  } else if (flight.returnForId && player.side === 'away') {
    notice('回传被截 · 重新夺回球权');
  }
}

function goalkeeperMovement(player, dt, difficulty) {
  const direction = attackDirection(player.side);
  const ownLine = -direction * goalY;
  const ball = match.ball;
  const active = ball.y * -direction > goalY - 25;
  const center = active ? clamp(ball.x * 0.83, -4.8, 4.8) : clamp(ball.x * 0.16, -2.1, 2.1);
  moveToward(player, { x: center, y: ownLine + direction * (active ? 4 : 2.65) }, 6.1 * difficulty, dt);
  if (ball.ownerId === player.id && match.elapsed - match.lastControlAt >= 0.53) passBall(player);
}

function updatePlayers(dt) {
  const human = selectedPlayer();
  const input = inputVector();
  const ball = match.ball;
  const holder = possessor();
  const opposition = sidePlayers('away', 'field');
  const presser = closest(opposition, holder || ball);
  const difficulty = paceByDifficulty[manifest.difficulty];
  const humanSpeed = input.sprint ? 16 : 11.4;
  steer(human, input.x, input.y, humanSpeed * (holder === human ? 0.92 : 1), dt);

  for (const player of match.players) {
    if (player === human) continue;
    if (player.role === 'keeper') {
      goalkeeperMovement(player, dt, player.side === 'away' ? difficulty : 1);
    } else if (player.side === 'away') {
      if (holder === player) {
        const flank = player.x >= 0 ? 6.5 : -6.5;
        moveToward(player, { x: flank, y: -39 }, 9.5 * difficulty, dt);
        if (player.y < -27 && match.elapsed - match.lastControlAt > 0.65) shoot(player, false, Math.sign(-player.x));
      } else if (presser === player && (holder?.side !== 'away' || !holder)) {
        const target = holder || ball;
        moveToward(player, target, 8.9 * difficulty, dt);
      } else {
        moveToward(player, { x: player.index === 1 ? -12 : 12, y: clamp(ball.y * 0.57 + 12, -28, 37) }, 7.2 * difficulty, dt);
      }
    } else if (holder === player) {
      moveToward(player, { x: player.x * 0.55, y: 25 }, 7, dt);
    } else {
      const flank = human.x < 0 ? 12 : -12;
      moveToward(player, { x: flank, y: clamp(ball.y * 0.56 + 3, -34, 37) }, 7.2, dt);
    }
  }
}

function tackle(holder) {
  if (match.elapsed < match.protectedUntil) return;
  const opponent = closest(sidePlayers(otherTeam(holder.side)), holder);
  if (!opponent || distance(opponent, holder) > (opponent.side === 'home' ? 1.7 : 1.42)) return;
  if (match.arcade && opponent.side === 'home') return;
  if (opponent.role !== 'keeper' && opponent.speed < 0.6) return;
  giveBall(opponent);
  if (opponent.side === 'home') notice(`${opponent.name}抢下球`);
}

function activeTackle(actor, holder) {
  const { arcade, elapsed } = match;
  if (elapsed < arcade.tackleUntil) {
    notice(`抢断冷却 · ${(arcade.tackleUntil - elapsed).toFixed(1)} 秒`);
    return;
  }
  if (holder?.side === 'home') { notice('本队持球 · 可传球或要回传'); return; }
  arcade.tackleUntil = elapsed + arcadeRules.tackleRecovery;
  if (!holder || distance(actor, holder) > arcadeRules.tackleReach) {
    arcade.lastTackle = 'miss';
    notice('抢断未中 · 靠近对方持球队员');
    return;
  }
  arcade.lastTackle = 'success';
  arcade.tackles++;
  actor.facing = Math.atan2(holder.y - actor.y, holder.x - actor.x);
  giveBall(actor, 0.96);
  notice(`${actor.name}抢断成功 · 本队持球`);
}

function intercept(flight, previous) {
  if (flight.elapsed < 0.095) return false;
  const ball = match.ball;
  // Check the traveled segment, so a frame crossing a player still permits a save.
  const dx = ball.x - previous.x;
  const dy = ball.y - previous.y;
  const denominator = dx * dx + dy * dy || 1;
  for (const player of match.players) {
    if (player.id === flight.shooter || (flight.kind !== 'pass' && player.side === flight.side)) continue;
    if (flight.receiverId && player.side === flight.side && player.id !== flight.receiverId) continue;
    const projection = clamp(((player.x - previous.x) * dx + (player.y - previous.y) * dy) / denominator, 0, 1);
    const height = blend(previous.z, ball.z, projection);
    const keeper = player.role === 'keeper';
    const maximumHeight = keeper ? 2.02 : 1.17;
    const reach = keeper ? 1.68 : 1.2;
    if (height > maximumHeight || distance(player, { x: previous.x + dx * projection, y: previous.y + dy * projection }) > reach) continue;
    receiveFlight(player, flight);
    if (keeper && flight.kind !== 'pass') notice(`${player.name}扑出射门`);
    return true;
  }
  return false;
}

function restartAfterOut(concedingSide) {
  const goalkeeper = sidePlayers(concedingSide, 'keeper')[0];
  giveBall(goalkeeper, 1.08);
  notice('球门球，门将发球');
}

function resolveGoalLine(flight, previous) {
  const ball = match.ball;
  const direction = attackDirection(flight.side);
  const line = goalY * direction;
  if (ball.y * direction < goalY) return false;
  const fraction = clamp((line - previous.y) / (ball.y - previous.y || 1), 0, 1);
  const crossingX = blend(previous.x, ball.x, fraction);
  const crossingZ = blend(previous.z, ball.z, fraction);
  if (Math.abs(crossingX) <= FIELD.goalWidth / 2 && crossingZ <= goalHeight && flight.kind !== 'pass') {
    ball.x = crossingX;
    ball.y = line + direction * 1.1;
    ball.z = crossingZ;
    scoreGoal(flight.side);
  } else {
    restartAfterOut(otherTeam(flight.side));
  }
  return true;
}

function updateBall(dt) {
  const ball = match.ball;
  const holder = possessor();
  if (holder) {
    Object.assign(ball, footBall(holder));
    tackle(holder);
    return;
  }
  const flight = ball.flight;
  if (!flight) {
    const nearest = closest(match.players, ball);
    if (distance(nearest, ball) < 1.48) giveBall(nearest);
    return;
  }

  const previous = { x: ball.x, y: ball.y, z: ball.z };
  const receiver = flight.receiverId && match.players.find(player => player.id === flight.receiverId);
  if (receiver) {
    const follow = 1 - Math.exp(-dt * 16);
    flight.to.x = blend(flight.to.x, receiver.x, follow);
    flight.to.y = blend(flight.to.y, receiver.y, follow);
  }
  flight.elapsed += dt;
  const t = clamp(flight.elapsed / flight.duration, 0, 1);
  const arc = Math.sin(t * Math.PI);
  ball.x = blend(flight.from.x, flight.to.x, t) + arc * flight.bend;
  ball.y = blend(flight.from.y, flight.to.y, t);
  ball.z = blend(flight.from.z, flight.to.z, t) + arc * flight.arc;
  if (flight.kind === 'curve') {
    match.trail.push({ x: ball.x, y: ball.y, z: ball.z });
    if (match.trail.length > 38) match.trail.shift();
  }
  if (intercept(flight, previous) || resolveGoalLine(flight, previous)) return;
  if (t >= 1) {
    if (receiver && distance(receiver, ball) <= 1.75) receiveFlight(receiver, flight);
    else {
      Object.assign(ball, { z: 0.33, flight: null });
      if (flight.returnForId) notice('回传未接稳 · 靠近落点争取球权');
    }
  }
}

function clearInputs() {
  keys.clear();
  directionPointers.clear();
  sprintPointers.clear();
  for (const target of touchPanel.querySelectorAll('.is-held')) target.classList.remove('is-held');
}

function act(kind) {
  if (!match) return;
  if (match.phase === 'ready') beginMatch();
  if (match.phase !== 'playing') return;
  const actor = selectedPlayer();
  const holder = possessor();
  if (kind === 'tackle' && match.arcade) {
    activeTackle(actor, holder);
    return;
  }
  if (kind === 'switch') {
    if (holder?.side === 'home' && holder.role === 'field' && (!match.arcade || holder === actor)) return;
    const other = sidePlayers('home', 'field').find(player => player !== actor);
    if (other) choosePlayer(other);
    return;
  }
  if (holder !== actor) {
    if (kind === 'pass' && match.arcade) {
      requestReturn(actor, holder);
      return;
    }
    if (!match.ball.flight) notice('靠近球或抢断后再出脚');
    return;
  }
  if (kind === 'pass') passBall(actor, null, match.arcade ? 'teammate' : '');
  else if (kind === 'shot') shoot(actor, false, inputVector().x);
  else if (kind === 'curve') {
    if (match.arcade) {
      const { specialState } = arcadeSnapshot(actor, holder);
      if (specialState === 'ready') shoot(actor, true, inputVector().x || Math.sign(actor.x - match.arcade.window.startX));
      else if (specialState === 'inside-box') notice(`${manifest.powerShotLabel}需要在禁区外使用`);
      else if (specialState === 'lateral') notice('已接回传 · 先横移再发动必杀');
      else if (specialState === 'expired') notice('必杀时机已过 · 重新接回传后再试');
      else notice('传给队友后要回传 · 接球后横移可发动必杀');
    } else if (outsidePenalty(actor)) shoot(actor, true, inputVector().x);
    else notice(`${manifest.powerShotLabel}需要在禁区外使用`);
  }
}

function configureInputs() {
  restart.addEventListener('click', () => { restartMatch(); canvas.focus({ preventScroll: true }); });
  start.addEventListener('click', () => {
    if (match.phase !== 'ready') restartMatch();
    beginMatch();
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener('pointerdown', () => canvas.focus({ preventScroll: true }));
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const { code } = event;
    if (!match) return;
    if (code === 'KeyR' && !event.repeat) {
      event.preventDefault();
      restartMatch();
      return;
    }
    if (Object.hasOwn(movement, code) || code === 'ShiftLeft' || code === 'ShiftRight') {
      event.preventDefault();
      beginMatch();
      keys.add(code);
    } else if (code === 'KeyF' && match.arcade) {
      event.preventDefault();
      if (!event.repeat) act('tackle');
    } else if (Object.hasOwn(keyboardActions, code) && !(code === 'Space' && event.target.closest?.('button'))) {
      event.preventDefault();
      if (!event.repeat) act(keyboardActions[code]);
    }
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', clearInputs);

  for (const button of touchPanel.querySelectorAll('button')) {
    const { move, action } = button.dataset;
    button.addEventListener('pointerdown', event => {
      if (match?.phase !== 'playing') return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      button.classList.add('is-held');
      if (move) directionPointers.set(event.pointerId, move);
      else if (action === 'sprint') sprintPointers.add(event.pointerId);
      else act(action);
    });
    const release = event => {
      directionPointers.delete(event.pointerId);
      sprintPointers.delete(event.pointerId);
      button.classList.remove('is-held');
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
  }
}

function updateGuide() {
  guide.textContent = manifest.playStyle === 'classic-arcade'
    ? touch.matches ? '传球后点「要回传」。接球后在禁区外横移，按亮起的「弧线」起脚。' :
      '方向键 / WASD 移动 · Shift 冲刺 · F 抢断 · K 传球 / 要回传 · J / 空格 射门 · E 必杀 · Q 换人'
    : touch.matches ? '方向键移动，点「弧线」在禁区外起脚。' :
      '方向键 / WASD 移动 · Shift 冲刺 · K 传球 · J / 空格射门 · E 弧线 · Q 切换队员';
}

function tick(now) {
  const realDt = clamp((now - (lastFrame || now)) / 1000, 0, 0.16);
  lastFrame = now;
  const camera = match.camera;
  match.realElapsed += realDt;
  const flight = match.ball.flight;
  const curved = flight?.kind === 'curve';
  const arcade = match.arcade;
  const cameraEase = 1 - Math.exp(-realDt * (arcade ? (curved ? 5.2 : 5.8) : (curved ? 9.5 : 4.8)));
  camera.cinematic = blend(camera.cinematic, curved ? (arcade ? 0.83 : 1) : 0, cameraEase);
  camera.progress = curved ? clamp(flight.elapsed / flight.duration, 0, 1) : blend(camera.progress, 0, cameraEase);

  if (match.phase === 'playing') {
    let simulationBudget = realDt * blend(1, arcade ? 0.48 : 0.31, camera.cinematic);
    while (simulationBudget > 0 && match.phase === 'playing') {
      const dt = Math.min(simulationBudget, 0.025);
      simulationBudget -= dt;
      match.elapsed += dt;
      match.remaining = Math.max(0, match.remaining - dt);
      updatePlayers(dt);
      updateBall(dt);
      if (arcade && match.phase === 'playing') updateArcade();
      if (match.phase === 'playing' && match.remaining <= 0) endMatch();
    }
  } else if (match.phase === 'goal') {
    match.goalPause -= realDt;
    if (match.goalPause <= 0) {
      const reachedTarget = manifest.scoreTarget > 0 && match.score[match.scoredBy] >= manifest.scoreTarget;
      if (reachedTarget || match.remaining <= 0) endMatch();
      else {
        positionPlayers(otherTeam(match.scoredBy));
        setMatchPhase('playing');
      }
    }
  }

  const player = selectedPlayer();
  const ballFocus = blend(arcade ? 0.46 : 0.56, 0.98, camera.cinematic);
  const followEase = 1 - Math.exp(-realDt * (arcade ? 4.8 : 6));
  const aimX = blend(player.x, match.ball.x, ballFocus);
  const aimY = blend(player.y, match.ball.y, ballFocus);
  camera.x = blend(camera.x, arcade ? clamp(aimX, -24, 24) : aimX, followEase);
  camera.y = blend(camera.y, arcade ? clamp(aimY, -40, 40) : aimY, followEase);
  camera.zoom = arcade ? blend(0.93, 1.32, camera.cinematic) : blend(1, 1.48, camera.cinematic);
  if (camera.cinematic < 0.04 && !curved) match.trail.length = 0;

  renderer.render({
    field: FIELD,
    players: match.players,
    ball: match.ball,
    camera,
    clockSeconds: match.remaining,
    phase: match.phase,
    effects: { trail: match.trail, powerShot: camera.cinematic > 0.07, curled: curved },
  });
  syncHud();
  telemetry();
  requestAnimationFrame(tick);
}

async function loadMatch() {
  const validId = /^[\w-]+$/;
  if (!projectId || !buildId || !validId.test(projectId) || !validId.test(buildId)) {
    throw new Error('缺少比赛版本。请从工作台打开。');
  }
  const path = `/api/projects/${encodeURIComponent(projectId)}/builds/${encodeURIComponent(buildId)}`;
  const response = await fetch(path, { cache: 'no-store' });
  if (!response.ok) throw new Error('找不到这场比赛。请回到工作台重新打开。');
  const { build } = await response.json();
  if (!build?.manifest || build.id !== buildId || build.engine !== 'webgl-football') {
    throw new Error('比赛版本数据无法读取。');
  }
  manifest = build.manifest;
  const classicArcade = manifest.playStyle === 'classic-arcade';
  tackleButton.hidden = !classicArcade;
  touchPanel.classList.toggle('has-arcade-actions', classicArcade);
  if (classicArcade) setText(cinematicLabel, '回传接球后的禁区外必杀');
  renderer = createFootballRenderer(canvas, {
    homeColor: manifest.homeColor,
    awayColor: manifest.awayColor,
    fieldColor: manifest.fieldColor,
    accentColor: manifest.accentColor,
  });
  document.title = `${manifest.title} · 3D 足球试玩`;
  setText(title, manifest.title);
  setText(label, `3D 足球试玩${build.label ? ` · ${build.label}` : ''}`);
  setText(byId('home-name'), manifest.homeName);
  setText(byId('away-name'), manifest.awayName);
  setText(byId('special-name'), manifest.powerShotLabel);
  setText(curveButton, '弧线');
  curveButton.setAttribute('aria-label', manifest.powerShotLabel);
  touch.addEventListener('change', updateGuide);
  updateGuide();
  configureInputs();
  restart.disabled = false;
  scoreboard.hidden = false;
  canvas.hidden = false;
  footer.hidden = false;
  restartMatch();
  window.addEventListener('pagehide', event => { if (!event.persisted) renderer.dispose?.(); });
  requestAnimationFrame(tick);
}

loadMatch().catch(error => {
  setText(title, '无法打开比赛');
  setText(overlayTitle, '试玩加载失败');
  setText(overlayText, error.message || '请返回工作台后重试。');
  telemetry(true);
});
