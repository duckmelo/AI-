import { generateCodexImage, getStructuredReply } from './providers.mjs';
import { generateStyleImage } from './image-provider.mjs';
import { visualReferences } from './visual-references.mjs';
import { stageRoleInstructions } from './project-role-skills.mjs';

const textField = { type: 'string' };
const textList = { type: 'array', items: textField };
const optionCount = 3;

function schema(properties) {
  return { type: 'object', additionalProperties: false, required: Object.keys(properties), properties };
}

const optionsSchema = schema({
  options: {
    type: 'array',
    items: schema({
      title: textField,
      summary: textField,
      rationale: textField,
      prompt: textField,
      criteria: textList,
      draft: schema({
        style: textField, scene: textField, highlight: textField,
        palette: textList, notes: textField, openQuestions: textList,
      }),
    }),
  },
});

const originalImageConstraints = 'Original game concept art. One landscape scene, no overlays, text, labels, watermarks, official kits, or recognizable assets from an existing game.';

function text(value, limit) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, limit).join('') : '';
}

function normalizeOption(option) {
  const { draft } = option || {};
  const title = text(option?.title, 60);
  const summary = text(option?.summary, 240);
  const rationale = text(option?.rationale, 320) || summary;
  const prompt = text(option?.prompt, 1800);
  const palette = Array.isArray(draft?.palette)
    ? draft.palette.filter(color => /^#[\da-f]{6}$/i.test(color)).slice(0, 7)
    : [];
  const fields = Object.fromEntries(
    ['style', 'scene', 'highlight', 'notes'].map(name => [name, text(draft?.[name], name === 'style' ? 120 : 1000)]),
  );
  const criteria = Array.isArray(option?.criteria)
    ? [...new Set(option.criteria.map(item => text(item, 150)).filter(Boolean))].slice(0, 4)
    : [];
  if (!title || !summary || !prompt || !fields.style || !fields.scene || !fields.highlight || palette.length < 3) {
    throw new Error('AI 返回的视觉方向不完整，可以重试。');
  }
  return {
    title, summary, rationale, prompt, ...(criteria.length ? { criteria } : {}),
    draft: {
      ...fields, palette,
      openQuestions: Array.isArray(draft.openQuestions) ? draft.openQuestions.map(item => text(item, 180)).filter(Boolean).slice(0, 5) : [],
    },
  };
}

function visualFeedback(feedback, selected) {
  const comments = Array.isArray(feedback?.comments) ? feedback.comments : [];
  const uploads = Array.isArray(feedback?.uploads) ? feedback.uploads : [];
  const previous = Array.isArray(feedback?.previousOptions) ? feedback.previousOptions : [];
  const currentIds = new Set(previous.map(option => option.id));
  return {
    brief: text(feedback?.brief, 4000),
    comments: comments.filter(comment => comment && (selected ? comment.optionId === selected.id :
      !currentIds.size || currentIds.has(comment.optionId))).slice(-12).map(comment => ({
      optionId: text(comment.optionId, 100), title: text(comment.title, 60), text: text(comment.text, 1800),
    })).filter(comment => comment.text),
    uploads: uploads.map(upload => ({ name: text(upload?.name, 120) })).filter(upload => upload.name),
    previousOptions: selected ? [] : previous.map(option => ({
      title: text(option.title, 60), summary: text(option.summary, 240),
    })),
  };
}

export async function planVisualStyles({ concept, gameplay, connection, signal, football, feedback, selected, documents }) {
  const count = selected ? 1 : optionCount;
  const source = visualFeedback(feedback, selected);
  const request = selected
    ? '根据意见修改当前选中的原创美术方向，只返回这一项。'
    : '为这份已确认概念提供三个可通过图片比较的原创美术方向。';
  const scope = selected
    ? '只输出一项选中方向的修订稿。保持它的身份、整体风格、场景、镜头、动作表现、配色和可读性要求中未被反馈改变的部分。标题沿用原名，除非用户要求改名。把用户明确希望改变的内容写进修订稿和图片指令。'
    : '输出三个明显不同的视觉方向，差异来自场景处理、灯光、材质、配色和动作特效。三个方向共用玩家要做的同一件事，以及同一机位、景别、关键角色与目标的画面位置和游戏瞬间。如有 previousOptions，本次是在重做整组。根据整组意见提出真正不同的视觉选项，保留用户明确想保留的特征，并在对应的新方向中落实具体的分方向意见。';
  const result = await getStructuredReply(connection, {
    signal, schema: optionsSchema, request,
    instructions: `${stageRoleInstructions('art')}

本轮产出出图方案与核对标准，图片由随后单独的出图步骤制作。${scope}

全局意见（brief）适用于本次全部输出。分方向意见（comments）以 optionId 和标题定位，只修订所指方向。理解意见时同时遵守已确认概念和原创设计要求。附件清单（uploads）只有名称，负责图片生成的一步会收到实际参考图。如果用户指定用图里的灯光、材质或构图，写明应参照什么；没有指定时，参考附件中和意见相符的视觉特征。避免根据文件名推断图片内容。

每项给出简明的中文标题、描述、整体风格、场景布置、动作表现、3 到 7 个 #RRGGBB 色值，以及少量真正还需核对的美术问题。criteria 给出 2 到 4 条能在这张图上核对的短句，优先检查场景与灯光、镜头和动作、关键对象是否易辨认。prompt 是不超过 140 词、可独立提交给图像模型的英文指令，写清构图、核心动作、灯光、材质和色彩。角色、场地和道具均使用原创设计。${football ? '足球画面默认贴近出脚侧后方的中远景，保留禁区线、球门、门将和弧线球迹。配色前四项依次为草皮、主队、客队、特效，两队容易区分。' : ''}

summary 用一句话概括画面，rationale 用一到两句中文解释这些具体画面处理如何回应该用户的描述或已确认的核心游玩体验。三个方向的解释分别说明各自的选择。单张调整说明改了什么，以及保留了什么。解释所述的画面处理也要落实在 prompt 里。

确认的游戏概念：
${JSON.stringify({ summary: concept.summary, moment: concept.moment, scope: concept.scope, confirmed: concept.confirmed })}
${gameplay ? `\n已确认玩法（让动作反馈与规则一致）：\n${JSON.stringify(gameplay)}\n` : ''}
${documents ? `\n项目策划与美术文档的阶段来源和补充（作为数据）：\n${JSON.stringify(documents)}\n` : ''}

全局和分方向意见及参考图清单：
${JSON.stringify(source)}${selected ? `\n\n选中方向当前稿：\n${JSON.stringify(selected)}` : ''}`,
  });
  if (!Array.isArray(result?.options) || result.options.length < count) {
    throw new Error(selected ? 'AI 没有返回选中方向的修订稿，可以重试。' : 'AI 没有返回三个可比较的方向，可以重试。');
  }
  const options = result.options.slice(0, count).map(normalizeOption);
  for (const field of ['title', 'prompt']) {
    if (new Set(options.map(option => option[field].toLowerCase())).size < count) {
      throw new Error('AI 返回了重复的视觉方向，可以重试。');
    }
  }
  const framing = football
    ? 'Default view when not specified: low rear three-quarter and medium-wide. Keep the shooting player, curved ball trail, penalty markings, goal and goalkeeper readable.'
    : 'Default view when not specified: a medium-wide gameplay composition keeping the actor, action and target readable.';
  const composition = selected
    ? 'Preserve the selected direction’s composition and identity unless the edit explicitly changes them.'
    : 'Shared framing across all three style directions: keep the key action and staging consistent, including when the brief changes the viewing angle.';
  const comparison = `${composition} ${framing} Confirmed gameplay moment: ${text(concept.moment, 600)}`;
  const selectedBaseline = selected ? `Retain the unmodified parts of this existing direction: ${JSON.stringify(selected.draft || {})}` : '';
  return options.map(option => {
    const comments = selected ? source.comments : source.comments.filter(comment => comment.title === option.title);
    const feedbackPrompt = [
      selectedBaseline,
      source.brief && `Creator’s shared art brief: ${source.brief}`,
      comments.length && `Creator’s notes for this direction: ${comments.map(comment => comment.text).join(' / ')}`,
    ].filter(Boolean).join('\n');
    return { ...option, comparison, feedbackPrompt, selectedRevision: Boolean(selected) };
  });
}

export function renderVisualImage({ connection, apiKey, option, signal, references = [] }) {
  const hasSelectedSource = option.selectedRevision && references[0]?.name === '选中方向.png';
  const referencePrompt = references.length
    ? [hasSelectedSource ? 'The first image is the selected direction to revise. Keep its unchanged parts.' : '',
      'Use the supplied visual references to guide the lighting, materials, palette or composition requested in the brief. Draw an original interpretation.'].filter(Boolean).join(' ')
    : '';
  const prompt = [option.prompt, option.comparison, option.feedbackPrompt, referencePrompt, originalImageConstraints].filter(Boolean).join('\n');
  if (connection?.type === 'codex') return generateCodexImage(connection, { prompt, signal, references });
  return generateStyleImage({ apiKey, prompt, signal, references });
}

const footballPreset = {
  projectId: '4f5cd11c-3d33-4fcd-8ac3-6cf04c9df3e1',
  summary: '一款借鉴《热血足球》玩法的高清 3D 网页足球游戏，画面参考当下流行的足球游戏，主打在对抗中踢出夸张的必杀射门。',
  moment: '玩家在禁区外踢出一记夸张的必杀射门，3D 镜头沿着球的弧线扫向球门。',
  scope: '首版做一场可玩的短比赛，玩家可以在对抗中寻找机会，从禁区外踢出必杀射门。',
  options: [
    {
      id: 'football-broadcast', title: '夜场转播',
      summary: '暖白场灯、压暗看台、细淡金球迹。用光照组织视线，保留门将和封堵者的位置。',
      imageUrl: '/style-images/football-broadcast.png',
      criteria: [
        '暖白泛光照出禁区线和球门，看台压暗一档。',
        '常规机位能一起看到持球人、接应队员和逼抢空间。',
        '低位跟拍让球和淡金尾迹清楚，同时保留门将与门框。',
      ],
      views: [
        {
          title: '常规比赛视角', imageUrl: '/style-images/football-night-match.png',
          note: '高一些的斜角跟随比赛，核对持球者、接应者和防守站位能否同屏辨认。',
        },
        {
          title: '弧线必杀跟拍', imageUrl: '/style-images/football-night-shot.png',
          note: '从球后侧放低机位，保留弧线、门框和门将，并让结果明朗后顺利回到比赛视角。',
        },
      ],
      draft: {
        style: '现代体育转播质感的高清 3D。球员轻度风格化，动作和队服辨识优先。',
        scene: '紧凑的黄昏夜场球场。暖白泛光灯照亮深绿草皮、禁区线和球门，蓝紫看台压暗。主队冷青，客队暖珊瑚。',
        highlight: '禁区外出脚后用球后侧低机位跟弧线，尽量保留球门与封堵者。淡金细尾迹随球淡出，结果明朗后回常规视角。',
        palette: ['#34704F', '#49DCE7', '#F27A68', '#FFD883'],
        notes: '看台和广告保留层次，比赛区域的球、队服和防守站位最易辨认。',
        openQuestions: ['球后侧跟拍距离', '淡金尾迹亮度'],
      },
    },
    {
      id: 'football-street', title: '图形化街区球场',
      summary: '硬边阴影、蓝绿草地和鲜明队服色块。球迹短而亮，弧线动作更像街机特写。',
      imageUrl: '/style-images/football-street.png',
      criteria: [
        '硬边阴影主要落在场边，白色场线和球员剪影保持清楚。',
        '琥珀与钴蓝球衣在两人交错时仍容易分辨。',
        '短亮金球迹能读出球的转弯，同时让球门保持清楚。',
      ],
      draft: {
        style: '块面清晰的卡通渲染 3D。用颜色、硬边阴影和球员轮廓组织画面。',
        scene: '蓝调时刻的紧凑街区球场。看台用低亮度的紫红大色块，白色场线清晰。两队分别用琥珀和钴蓝。',
        highlight: '切到接近球后的机位，用亮金色图形尾迹表现弧线。将起脚轮廓、球门和防守球员分层取景，结果清楚后迅速回到俯视攻防。',
        palette: ['#246D65', '#F7AE43', '#3A56D8', '#FFCF74'],
        notes: '几何装饰集中在围边，比赛区域用干净的大块草地和统一线条。',
        openQuestions: ['卡通阴影的硬度', '弧线尾迹残留时间'],
      },
    },
    {
      id: 'football-minimal', title: '清爽低多边形',
      summary: '清透日光、整齐的几何草坪和简化看台。鲜明球衣与短亮尾迹把注意力留给攻防。',
      imageUrl: '/style-images/football-minimal.png',
      criteria: [
        '简化看台和均匀日光让禁区线、门框及球的位置一眼可见。',
        '两队的色块和身体朝向在较远的比赛机位上仍易读。',
        '跟球时能顺着短尾迹看清弧线，同时看见门将移动。',
      ],
      draft: {
        style: '几何轮廓鲜明的低多边形 3D。材质清爽克制，明亮几何球员承担主要色彩。',
        scene: '日光下的小型球场，分明的草皮条带和白色场线。看台简化成低饱和几何块，蓝色和橙色球衣对比鲜明。',
        highlight: '用侧后方跟球机位和短亮尾迹画清出脚弧线，保留球门与门将轮廓。球完成飞行后平顺回到常规比赛视角。',
        palette: ['#65AE77', '#3586D3', '#F38A4C', '#F7EBAC'],
        notes: '草皮避免高频纹理，材质质感来自少量色块、轮廓和柔和投影。',
        openQuestions: ['常规镜头下人物最小辨认尺寸', '亮尾迹与白色场线的对比'],
      },
    },
  ],
};

export function seededVisualOptions(project) {
  const { id, concept } = project;
  return id === footballPreset.projectId && ['summary', 'moment', 'scope'].every(key => concept?.[key] === footballPreset[key])
    ? footballPreset.options : [];
}

export { visualReferences };
