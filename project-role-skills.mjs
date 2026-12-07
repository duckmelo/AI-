import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const conceptRoles = new Map([
  ['producer', 'concept-producer'],
  ['planner', 'concept-planner'],
  ['explorer', 'concept-explorer'],
]);

const stageRoles = new Map([
  ['gameplay', 'stage-gameplay'],
  ['art', 'stage-art'],
  ['type', 'stage-type'],
  ['engine', 'stage-engine'],
  ['build', 'stage-build'],
  ['versions', 'stage-versions'],
  ['tests', 'stage-tests'],
  ['issues', 'stage-issues'],
]);

async function readSkill(id) {
  const file = new URL(`./skills/${id}/SKILL.md`, import.meta.url);
  const source = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n');
  const parsed = /^---\n([\s\S]+?)\n---\n([\s\S]+)$/.exec(source);
  const body = parsed?.[2].trim();
  const description = /^description: (.+)$/m.exec(parsed?.[1] || '')?.[1].trim();
  const title = /^# (.+)$/m.exec(body || '')?.[1].trim();
  if (!body || !title || !description || !parsed[1].split('\n').includes(`name: ${id}`)) {
    throw new Error(`阶段技能的名称、简介或职责缺失：${id}`);
  }
  return { id, title, description, body };
}

const [shared, ...roles] = await Promise.all([
  'stage-handoff', ...conceptRoles.values(), ...stageRoles.values(),
].map(readSkill));

const skills = new Map(roles.map(({ id, title, description, body }) => {
  const instructions = `${shared.body}\n\n${body}`;
  const revision = createHash('sha256').update(instructions).digest('hex').slice(0, 12);
  return [id, { instructions, role: Object.freeze({ id, title, description, revision }) }];
}));

function resolveRole(stage, mode) {
  const id = stage === 'concept' ? conceptRoles.get(mode) : stageRoles.get(stage);
  if (!id) throw new RangeError(`找不到对应的阶段技能：${stage}${stage === 'concept' ? `/${mode}` : ''}`);
  return skills.get(id);
}

export function stageRoleInstructions(stage, { mode = 'planner' } = {}) {
  return resolveRole(stage, mode).instructions;
}

export function stageRole(stage, { mode = 'planner' } = {}) {
  return resolveRole(stage, mode).role;
}
