const fields = {
  title: { type: 'string' },
  durationSeconds: { type: 'integer' },
  playersPerTeam: { type: 'integer' },
  homeName: { type: 'string' },
  awayName: { type: 'string' },
  homeColor: { type: 'string' },
  awayColor: { type: 'string' },
  fieldColor: { type: 'string' },
  accentColor: { type: 'string' },
  difficulty: { type: 'string', enum: ['easy', 'normal', 'hard'] },
  scoreTarget: { type: 'integer' },
  powerShotLabel: { type: 'string' },
  curveStrength: { type: 'number' },
};
export const footballSchema = {
  type: 'object', additionalProperties: false, required: Object.keys(fields), properties: fields,
};

function label(value, labelName, limit) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`请提供${labelName}`);
  return Array.from(value.trim()).slice(0, limit).join('');
}

function validate(condition, message) {
  if (!condition) throw new Error(message);
}

export function normalizeFootball(value) {
  validate(value && typeof value === 'object' && !Array.isArray(value), '缺少完整的足球比赛配置');
  const { durationSeconds, playersPerTeam, difficulty, scoreTarget, curveStrength, playStyle } = value;
  validate(Number.isInteger(durationSeconds) && durationSeconds >= 30 && durationSeconds <= 180, '比赛时长须为 30 到 180 秒');
  validate(playersPerTeam === 2 || playersPerTeam === 3, '每队须有 2 或 3 人，含门将');
  validate(['easy', 'normal', 'hard'].includes(difficulty), '请选择有效的对手难度');
  validate(Number.isInteger(scoreTarget) && scoreTarget >= 0 && scoreTarget <= 5, '提前获胜球数须为 0 到 5');
  validate(Number.isFinite(curveStrength) && curveStrength >= 0.2 && curveStrength <= 1, '弧线强度须为 0.2 到 1');
  validate(playStyle === undefined || playStyle === 'classic-arcade', '足球比赛使用了不支持的操作规则');
  if (playStyle === 'classic-arcade') {
    validate(playersPerTeam === 3 && durationSeconds === 90, '街机候选使用 3 对 3 和 90 秒赛制');
  }
  const colors = {};
  for (const key of ['homeColor', 'awayColor', 'fieldColor', 'accentColor']) {
    validate(typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key]), '球场与球队需要使用六位十六进制颜色');
    colors[key] = value[key].toLowerCase();
  }
  validate(colors.homeColor !== colors.awayColor, '主队与客队需要不同的颜色');
  return {
    title: label(value.title, '比赛标题', 80),
    durationSeconds,
    playersPerTeam,
    homeName: label(value.homeName, '原创主队名称', 22),
    awayName: label(value.awayName, '原创客队名称', 22),
    ...colors,
    difficulty,
    scoreTarget,
    powerShotLabel: label(value.powerShotLabel, '原创必杀名称', 20),
    curveStrength,
    ...(playStyle !== undefined && { playStyle }),
  };
}

export function runFootballChecks(value) {
  try {
    const config = normalizeFootball(value);
    return [
      { label: '比赛配置', passed: true, detail: `${config.playersPerTeam} 对 ${config.playersPerTeam} · ${config.durationSeconds} 秒` },
      { label: '双方识别', passed: true, detail: `${config.homeName}与${config.awayName}使用不同配色。` },
      { label: '终场规则', passed: true, detail: config.scoreTarget ? `有一方先入 ${config.scoreTarget} 球或时间到时结算。` : '时间到时按比分结算。' },
      { label: '禁区外必杀', passed: true, detail: config.playStyle === 'classic-arcade'
        ? `配置了「${config.powerShotLabel}」的回传接球、横移和禁区外时机条件。`
        : `配置了「${config.powerShotLabel}」与弧线强度，跟拍与进球表现可在试玩中检查。` },
      ...(config.playStyle === 'classic-arcade' ? [{
        label: '街机操作规则', passed: true, detail: '已启用主动抢断、要回传与必杀跟拍。抢断命中、回传和镜头复位需要实际试玩。',
      }] : []),
    ];
  } catch (error) {
    return [{ label: '比赛配置', passed: false, detail: error.message }];
  }
}

export function supportsFootballProduction(project) {
  const { summary, moment, scope } = project.concept || {};
  const projectIdea = [summary, moment, scope].filter(Boolean).join(' ') ||
    project.messages?.filter(message => message.role === 'user').map(message => message.text).join(' ') || '';
  return /(足球|射门.*球门|球门.*射门)/.test(projectIdea) && /(3\s*d|三维|立体)/i.test(projectIdea);
}
