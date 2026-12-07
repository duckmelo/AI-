'use strict';

function createProductionUI(context) {
  const { elements, request, replaceProject, currentProject, selectedConnection, renderWorkspace, selectPhase, openTask } = context;
  const plans = {
    art: {
      title: '确定美术风格', next: 'type',
      fields: [
        { name: 'style', label: '美术风格', required: true, maxLength: 120, placeholder: '例如低饱和、暖光的手绘雨夜' },
        { name: 'palette', label: '主要颜色（3 至 7 个色值）', required: true, placeholder: '例如 #17212b、#ffc878、#7fc5be' },
        { name: 'notes', label: '素材与视觉约定', multiline: true, placeholder: '例如角色轮廓清晰、可交互物有暖色高光' },
      ],
    },
    type: {
      title: '确定游戏类型', next: 'engine', defaults: { perspective: '俯视角', platform: '浏览器' },
      fields: [
        { name: 'genre', label: '游戏类型', required: true, maxLength: 100, placeholder: '例如探索、解谜或冒险' },
        { name: 'perspective', label: '镜头视角', options: [['俯视角', '俯视角 · 2D'], ['三维跟拍', '三维跟拍 · 足球短局']] },
        { name: 'platform', label: '目标平台', options: [['浏览器', '浏览器']] },
        { name: 'notes', label: '内容规模与交付', multiline: true, placeholder: '例如单人单关，键盘操作' },
      ],
    },
    engine: {
      title: '选择引擎', next: 'build', defaults: { id: 'canvas2d' },
      fields: [
        { name: 'id', label: '引擎', options: [['canvas2d', 'Canvas 2D']] },
        { name: 'notes', label: '引擎选择依据', multiline: true, placeholder: '例如直接在浏览器运行，适合单关俯视角玩法' },
      ],
    },
  };
  const titles = { build: '落地制作', versions: '版本管理', tests: '游戏测试', issues: '修改问题' };
  const engineLabels = { canvas2d: 'Canvas 2D', 'webgl-football': 'WebGL 3D 足球', scratch2d: '桌面刮票' };
  const perspectiveOptions = {
    '俯视角': { view: 'overhead', detail: '同时看见角色、附近路径和障碍，适合探索、收集或解谜。' },
    '三维跟拍': { view: 'follow', detail: '镜头跟随球员，保留球门、封堵线路和射门弧线。' },
  };
  const engineScope = {
    canvas2d: '可制作单人俯视短关卡，支持移动、收集、避障、交互和抵达目标。',
    'webgl-football': '可制作三维足球短局，支持跟拍、盘带、传球、普通射门和弧线必杀。',
    scratch2d: '支持在票面按住拖刮、兑奖、风险提示、分阶段目标和局内升级。',
  };
  const assistantDraftFields = { type: ['genre', 'perspective', 'platform', 'notes'], engine: ['id', 'notes'], build: ['request'] };
  const emptyProduction = { art: null, type: null, engine: null, builds: [], tests: [], issues: [] };
  const drafts = new Map();
  const busy = new Map();
  const statuses = new Map();
  const previews = new Map();
  const telemetry = new Map();
  const activities = new Map();
  const reviews = new Map();
  const repairStates = new Map();
  const repairRecordChips = new Map();
  const buildRuns = new Map();
  const openVisualReviews = new Set();
  const handoffDisclosure = new Map();
  const shortcuts = document.createElement('nav');
  shortcuts.className = 'production-shortcuts';
  shortcuts.setAttribute('aria-label', '当前阶段内容');
  shortcuts.hidden = true;
  elements.productionStatus.before(shortcuts);
  const previewHeader = document.createElement('section');
  previewHeader.className = 'production-preview-header';
  previewHeader.tabIndex = -1;
  previewHeader.hidden = true;
  const previewGroup = document.createElement('div');
  previewGroup.className = 'production-preview-group';
  previewGroup.hidden = true;
  elements.productionDetails.after(previewGroup);
  const previewReference = document.createElement('aside');
  previewReference.className = 'production-preview-reference';
  previewReference.hidden = true;
  previewGroup.append(previewHeader, elements.productionPreview, previewReference);
  elements.productionFields.tabIndex = -1;
  const response = document.createElement('section');
  response.className = 'production-response';
  response.id = 'productionResponse';
  response.hidden = true;
  response.tabIndex = -1;
  response.setAttribute('aria-labelledby', 'productionResponseTitle');
  elements.productionStatus.tabIndex = -1;
  elements.productionFields.before(response);
  let shownStage;
  let reviewPoll;
  let repairPoll;
  let repairView;
  let buildPoll;
  let preview = null;
  let previewStatus;

  function production(project) {
    return project.production || emptyProduction;
  }

  function planFor(project, stage) {
    const plan = plans[stage];
    const engineHint = project.productionHint?.engine;
    if (stage === 'type' && engineHint === 'webgl-football') {
      return { ...plan, defaults: { ...plan.defaults, genre: '街机足球', perspective: '三维跟拍' } };
    }
    if (stage === 'engine') {
      const id = engineHint === 'scratch2d' || project.buildPlan?.engine === 'scratch2d' ? 'scratch2d'
        : production(project).type?.perspective === '三维跟拍' ? 'webgl-football' : 'canvas2d';
      const notes = id === 'webgl-football'
        ? '例如在浏览器支持低机位跟拍与带弧线的蓄力射门'
        : '例如直接在浏览器运行，适合单关俯视角玩法';
      return { ...plan, defaults: { id }, fields: [
        { name: 'id', label: '引擎', options: [[id, engineLabels[id]]] },
        { name: 'notes', label: '引擎选择依据', multiline: true, placeholder: notes },
      ] };
    }
    if (stage === 'art' && (production(project).type?.perspective === '三维跟拍' || (!production(project).type && engineHint === 'webgl-football'))) {
      return { ...plan, fields: plan.fields.map((config) => config.name === 'palette'
        ? { ...config, hint: '依次填写球场、主队、客队，可在第四项添加强调色。' }
        : config) };
    }
    return plan;
  }

  function isUnlocked(project, stage) {
    const { art, type, engine, builds } = production(project);
    if (['versions', 'tests', 'issues'].includes(stage)) return Boolean(builds.length);
    if (project.step !== 'done' || project.gameplay?.step !== 'done') return false;
    if (stage === 'art') return true;
    if (!art) return false;
    if (stage === 'type') return true;
    if (!type) return false;
    if (stage === 'engine') return true;
    if (!engine) return false;
    if (stage === 'build') return true;
    return false;
  }

  function defaultStage(project) {
    return ['build', 'engine', 'type', 'art'].find((stage) => isUnlocked(project, stage));
  }

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  }

  function button(label, action, { primary = false, disabled = false } = {}) {
    const node = element('button', `button ${primary ? 'primary' : 'secondary'}`, label);
    node.type = 'button';
    node.disabled = disabled;
    node.addEventListener('click', action);
    return node;
  }

  function draft(project, name, defaults = {}) {
    const key = `${project.id}:${name}`;
    if (!drafts.has(key)) drafts.set(key, { ...defaults });
    return drafts.get(key);
  }

  function form(save) {
    const node = element('form', 'production-form');
    node.addEventListener('submit', (event) => {
      event.preventDefault();
      save();
    });
    return node;
  }

  function formButton(parent, label, disabled) {
    const node = element('button', 'button primary', label);
    node.type = 'submit';
    node.disabled = disabled;
    parent.append(node);
  }

  function field(parent, draftValues, config, disabled) {
    const { name, label, options, multiline, placeholder, required, change } = config;
    const wrapper = element('label', 'production-field');
    const control = element(options ? 'select' : multiline ? 'textarea' : 'input');
    const caption = element('span', '', label);
    caption.id = `production-field-${name}-label`;
    control.setAttribute('aria-labelledby', caption.id);
    const warning = element('small', 'production-field-error');
    warning.id = `production-field-${name}-error`;
    warning.hidden = true;
    warning.setAttribute('role', 'alert');
    control.name = name;
    control.required = Boolean(required);
    control.disabled = disabled;
    if (options) {
      for (const [value, title] of options) control.append(new Option(title, value));
    } else {
      control.maxLength = config.maxLength || 1000;
      control.placeholder = placeholder || '';
      if (multiline) control.rows = config.rows || 3;
    }
    control.value = draftValues[name] || '';
    function showValidation() {
      const invalid = !control.validity.valid;
      warning.hidden = !invalid;
      warning.textContent = invalid ? (control.validity.valueMissing ? `${options ? '请选择' : '请填写'}${label}。` : control.validationMessage) : '';
      control.setAttribute('aria-invalid', String(invalid));
      if (invalid) control.setAttribute('aria-describedby', warning.id);
      else control.removeAttribute('aria-describedby');
    }
    control.addEventListener('invalid', showValidation);
    control.addEventListener(options ? 'change' : 'input', () => {
      draftValues[name] = control.value;
      if (!warning.hidden) showValidation();
      change?.();
    });
    wrapper.append(caption, control);
    if (config.hint) wrapper.append(element('small', 'production-field-hint', config.hint));
    wrapper.append(warning);
    parent.append(wrapper);
    return control;
  }

  function stateChip(label, tone = 'neutral') {
    const chip = element('span', 'production-state-chip', label);
    chip.dataset.tone = tone;
    return chip;
  }

  function item(title, meta, description = '', actions = [], { chips = [], selected = false } = {}) {
    const row = element('article', 'production-row');
    if (selected) {
      row.classList.add('is-selected-record');
      row.setAttribute('aria-current', 'true');
    }
    const text = element('div', 'production-row-text');
    const heading = element('div', 'production-row-heading');
    heading.append(element('h3', '', title), ...chips);
    text.append(heading);
    if (meta) text.append(element('p', 'production-row-meta', meta));
    for (const line of description.split('\n').filter(Boolean)) {
      text.append(element('p', 'production-row-copy', line));
    }
    row.append(text);
    if (actions.length) {
      const controls = element('div', 'production-row-actions');
      controls.append(...actions);
      row.append(controls);
    }
    return row;
  }

  function recordSection(title, count) {
    const section = element('section', 'production-records');
    section.id = 'productionRecords';
    section.tabIndex = -1;
    section.setAttribute('aria-labelledby', 'productionRecordsTitle');
    const heading = element('div', 'production-records-heading');
    const name = element('h2', 'production-section-title', title);
    name.id = 'productionRecordsTitle';
    heading.append(name);
    if (count) heading.append(element('span', 'production-records-count', `${count} 条`));
    section.append(heading);
    elements.productionDetails.append(section);
    return section;
  }

  function records(title, entries, empty, { timeline = false } = {}) {
    const section = recordSection(title, entries.length);
    if (timeline && entries.length) {
      const list = element('ol', 'production-version-timeline');
      for (const entry of entries) {
        const step = element('li');
        step.append(entry);
        list.append(step);
      }
      section.append(list);
    } else {
      const list = element('div', 'production-record-list');
      list.append(...(entries.length ? entries : [element('p', 'production-empty', empty)]));
      section.append(list);
    }
  }

  function buildName(build) {
    return build?.label || (build ? `v${build.number}` : '版本');
  }

  function playUrl(project, build) {
    const path = ({ 'webgl-football': '/football', scratch2d: '/scratch' })[build.engine] || '/play';
    return `${path}?${new URLSearchParams({ project: project.id, build: build.id })}`;
  }

  function dateLabel(value) {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? '' : date.toLocaleString('zh-CN', { hour12: false });
  }

  function isBusy(project) {
    return busy.has(project.id);
  }

  function stageKey(project, stage) {
    return `${project.id}:${stage}`;
  }

  function isShowing(project, stage) {
    return !elements.productionArea.hidden && shownStage === stageKey(project, stage);
  }

  function reveal(element, focus = false, block = 'nearest') {
    if (element.hidden) return;
    if (focus) element.focus({ preventScroll: true });
    element.scrollIntoView({ block });
  }

  async function run(project, stage, action, payload, onSuccess, message) {
    if (isBusy(project) || context.conversationBusy(project)) return;
    const key = stageKey(project, stage);
    busy.set(project.id, { stage, message });
    statuses.delete(key);
    renderWorkspace();
    if (isShowing(project, stage)) reveal(elements.productionStatus);
    try {
      const result = await request(`/api/projects/${encodeURIComponent(project.id)}/production/${action}`, 'POST', payload);
      if (result.project) replaceProject(result.project);
      if (action === 'build' && (result.run || result.project?.buildRun)) recordBuildRun(project, result.run || result.project.buildRun);
      const updated = production(result.project || project);
      const recordId = result.review?.id || (['manual-test', 'auto-test'].includes(action) ? updated.tests[0]?.id :
        action === 'issue' ? updated.issues[0]?.id : payload.testId || payload.issueId);
      if (result.review && result.feedback?.reviewStatus === 'pending') {
        reviews.delete(`${project.id}:${result.review.kind}:${result.review.id}`);
        if (result.review.kind === 'test') delete repairState(project, result.review).plan;
      }
      activities.set(key, { action: action.startsWith('review-') ? 'inspect' : action,
        payload, recordId, feedback: result.feedback, suggested: result.draft });
      onSuccess?.(result);
    } catch (error) {
      statuses.set(key, error.message);
    } finally {
      busy.delete(project.id);
      renderWorkspace();
      const next = plans[stage]?.next;
      const advanced = next && isShowing(project, next) && activities.get(stageKey(project, next))?.stage === stage && action === stage;
      if (isShowing(project, stage) || advanced) {
        const result = action === 'build' ? elements.productionFields.querySelector('#productionBuildFlow') : response;
        reveal(statuses.has(key) ? elements.productionStatus : result || response, true);
      }
    }
  }

  function withAI(project, stage, action, payload, onSuccess, message) {
    const connection = selectedConnection(project);
    run(project, stage, action, { ...payload, ...(connection ? { connectionId: connection.id } : {}) }, onSuccess, message);
  }

  function stageFacts(pairs, className = 'production-stage-facts') {
    const facts = element('dl', className);
    for (const [label, value] of pairs) {
      if (!value) continue;
      const entry = element('div');
      entry.append(element('dt', '', label), element('dd', '', value));
      facts.append(entry);
    }
    return facts;
  }

  function perspectiveField(panel, values, config, disabled) {
    const choices = element('fieldset', 'production-perspective');
    choices.disabled = disabled;
    choices.append(element('legend', 'production-section-title', config.label));
    const grid = element('div', 'production-perspective-grid');
    for (const [value, label] of config.options) {
      const details = perspectiveOptions[value];
      const card = element('label', 'production-perspective-card');
      const radio = element('input');
      radio.type = 'radio';
      radio.name = config.name;
      radio.value = value;
      radio.checked = values[config.name] === value;
      radio.addEventListener('change', () => { if (radio.checked) values[config.name] = value; });
      const visual = element('span', 'production-perspective-visual');
      visual.dataset.view = details.view;
      visual.setAttribute('aria-hidden', 'true');
      visual.append(element('span', 'production-perspective-player'));
      const text = element('span', 'production-perspective-description');
      text.append(element('strong', '', label), element('small', '', details.detail));
      card.append(radio, visual, text);
      grid.append(card);
    }
    choices.append(grid);
    panel.append(choices);
  }

  function enginePanel(project, id) {
    const { type } = production(project);
    const panel = element('section', 'production-engine-panel');
    const heading = element('div', 'production-engine-heading');
    const title = element('h2', '', engineLabels[id] || id);
    const badge = element('span', 'production-engine-mark', id === 'webgl-football' ? '3D' : '2D');
    heading.append(badge, title);
    panel.append(heading, element('p', '', engineScope[id]), stageFacts([
      ['已选视角', type?.perspective], ['目标平台', type?.platform], ['游戏类型', type?.genre],
    ]));
    return panel;
  }

  function renderPlan(project, stage, disabled) {
    const config = planFor(project, stage);
    const saved = production(project)[stage];
    const values = draft(project, stage, { ...config.defaults, ...saved });
    if (Array.isArray(values.palette)) values.palette = values.palette.join('、');
    for (const { name, options } of config.fields) {
      if (options && !options.some(([value]) => value === values[name])) values[name] = config.defaults[name];
    }
    function planInput() {
      const payload = Object.fromEntries(config.fields.map(({ name }) => [name, values[name]?.trim() || '']));
      if ('palette' in payload) payload.palette = payload.palette.split(/[、，,\n]+/).map((color) => color.trim()).filter(Boolean);
      return payload;
    }
    const panel = form(() => {
      run(project, stage, stage, planInput(), ({ project: updated }) => {
        drafts.delete(`${project.id}:${stage}`);
        if (isShowing(project, stage)) {
          activities.set(stageKey(project, config.next), { action: 'handoff', stage });
          selectPhase(updated.id, config.next);
        }
      }, `正在确认${config.fields[0].label}…`);
    });
    if (stage === 'type') {
      const facts = stageFacts([['已定玩法', project.gameplay?.draft?.loop], ['代表性游玩瞬间', project.concept?.moment]], 'production-type-grounding production-stage-facts');
      if (facts.childElementCount) panel.append(facts);
    }
    if (stage === 'engine') panel.append(enginePanel(project, values.id));
    for (const configField of config.fields) {
      if (stage === 'type' && configField.name === 'perspective') perspectiveField(panel, values, configField, disabled);
      else if (stage !== 'engine' || configField.name !== 'id' || configField.options.length > 1) field(panel, values, configField, disabled);
    }
    formButton(panel, saved ? '保存并继续' : '确认并继续', disabled);
    elements.productionFields.append(panel);
    elements.productionActions.append(button('让 AI 根据当前输入起草', () => {
      withAI(project, stage, 'suggest', { stage, input: planInput() }, ({ draft: suggested }) => {
        const merged = { ...values, ...suggested };
        for (const { name, options } of config.fields) {
          if (options && !options.some(([value]) => value === merged[name])) merged[name] = config.defaults[name];
        }
        drafts.set(`${project.id}:${stage}`, merged);
      }, `AI 正在结合已填写的内容起草「${config.title}」…`);
    }, { disabled }));
  }

  function showPreview(project, build, artReference = null) {
    const frame = elements.productionPreview;
    previewGroup.hidden = !build;
    frame.hidden = !build;
    previewHeader.hidden = !build;
    if (!build) return;
    const url = playUrl(project, build);
    if (frame.getAttribute('src') !== url) frame.setAttribute('src', url);
    frame.title = `试玩 ${buildName(build)}`;
    frame.dataset.engine = build.engine || '';
    preview = { projectId: project.id, buildId: build.id };
    const heading = element('div');
    const title = element('div', 'production-row-heading');
    title.append(element('h2', 'production-section-title', `试玩 ${buildName(build)}`));
    const impact = buildImpact(project, build);
    if (impact) title.append(stateChip(impact.changes?.length ? '基于旧规格' : '规格待复核', 'fail'));
    heading.append(title);
    previewStatus = element('p', 'production-preview-status');
    previewStatus.setAttribute('aria-live', 'polite');
    heading.append(previewStatus);
    updatePreviewStatus();
    const link = element('a', 'button secondary', '在新窗口试玩');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    previewHeader.replaceChildren(heading, link);
    const reference = buildReference(artReference, '对照原美术参考');
    previewReference.hidden = !reference;
    previewReference.replaceChildren(...(reference ? [reference] : []));
    previewGroup.classList.toggle('has-reference', Boolean(reference));
  }

  function updatePreviewStatus() {
    const snapshot = telemetry.get(`${preview.projectId}:${preview.buildId}`);
    if (snapshot?.objective?.kind === 'football') {
      const matchStates = { ready: '可以开赛', playing: '比赛进行中', won: '比赛获胜', lost: '比赛失利', draw: '平局', error: '试玩加载失败' };
      const clock = Number.isFinite(snapshot.secondsRemaining) ? `剩余 ${snapshot.secondsRemaining} 秒` : '';
      previewStatus.textContent = [matchStates[snapshot.result || snapshot.state], scoreLabel(snapshot), clock].filter(Boolean).join(' · ');
      return;
    }
    const labels = { ready: '可以试玩', playing: '试玩中', won: '成功通关', lost: '本局失败', error: '试玩加载失败' };
    const position = snapshot?.position;
    const location = Number.isFinite(position?.column) && Number.isFinite(position?.row)
      ? `第 ${position.column + 1} 列、第 ${position.row + 1} 行` : '';
    const stage = snapshot?.objective?.kind === 'scratch' && Number.isFinite(snapshot.objective.stage) ? `阶段 ${snapshot.objective.stage}` : '';
    previewStatus.textContent = [labels[snapshot?.state] || '正在载入试玩…', stage || location].filter(Boolean).join(' · ');
  }

  function scoreLabel(snapshot) {
    const score = snapshot?.score;
    return Number.isInteger(score?.home) && Number.isInteger(score?.away) ? `比分 ${score.home} : ${score.away}` : '';
  }

  function choosePreview(project, buildId) {
    focusWorkflow(project, { phase: 'versions', buildId, action: 'preview' });
  }

  function currentBuildRun(project) {
    const polled = buildRuns.get(project.id);
    const incoming = project.buildRun;
    if (!incoming || !polled) return incoming || polled;
    return incoming.updatedAt >= polled.updatedAt ? incoming : polled;
  }

  function buildRunning(job) {
    return job && ['queued', 'running'].includes(job.status);
  }

  function recordBuildRun(project, job) {
    if (!job?.id) return;
    buildRuns.set(project.id, job);
  }

  function syncBuildPoll(project, stage) {
    const job = currentBuildRun(project);
    if (stage !== 'build' || !buildRunning(job)) {
      clearTimeout(buildPoll?.timer);
      buildPoll = null;
      return;
    }
    const key = `${project.id}:${job.id}`;
    if (buildPoll?.key === key) return;
    clearTimeout(buildPoll?.timer);
    const poll = { key };
    buildPoll = poll;
    async function refresh() {
      if (buildPoll !== poll) return;
      if (!isShowing(project, 'build')) {
        buildPoll = null;
        return;
      }
      try {
        const result = await request(`/api/projects/${encodeURIComponent(project.id)}/production-build`);
        if (buildPoll !== poll) return;
        const latest = result.run || result.project?.buildRun;
        if (latest && JSON.stringify(latest) !== JSON.stringify(currentBuildRun(project))) {
          recordBuildRun(project, latest);
          if (result.project) replaceProject(result.project);
          renderWorkspace();
        }
      } catch {
        // Keep the last confirmed progress visible and retry the local connection.
      } finally {
        if (buildPoll === poll && buildRunning(currentBuildRun(project))) poll.timer = setTimeout(refresh, 850);
      }
    }
    poll.timer = setTimeout(refresh, 420);
  }

  function buildReference(reference, label = '制作参考图') {
    const source = typeof reference === 'string' ? reference : reference?.url || reference?.imageUrl;
    if (!source) return null;
    let url;
    try { url = new URL(source, location.origin); } catch { return null; }
    if (url.origin !== location.origin || !['http:', 'https:'].includes(url.protocol)) return null;
    const figure = element('figure', 'production-art-figure');
    const image = element('img');
    image.src = url.href;
    image.alt = reference.title || label;
    const link = element('a', '', '打开原图');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener';
    const caption = element('figcaption', '');
    caption.append(element('span', '', reference.title ? `${label} · ${reference.title}` : label), link);
    figure.append(image, caption);
    return figure;
  }

  function buildMismatch(project, activeBuild) {
    const fit = project.buildPlan;
    if (fit?.legacyMismatch) return fit.legacyMismatch;
    if (fit?.engine === 'scratch2d' && activeBuild && activeBuild.engine !== fit.engine) {
      return { detail: '这一版采用移动和收集模板。确认的玩法需要在票面拖刮、选择兑奖并推进阶段。' };
    }
    return null;
  }

  function showBuildMismatch(project, activeBuild, mismatch) {
    const notice = element('section', 'production-build-mismatch');
    const name = activeBuild ? `${buildName(activeBuild)} 与确认稿存在关键偏差` : '当前运行方式与确认稿存在关键偏差';
    notice.append(element('h2', 'production-section-title', mismatch.title || name),
      element('p', '', typeof mismatch === 'string' ? mismatch : mismatch.detail || mismatch.reason || mismatch.explanation));
    if (activeBuild) notice.append(button('查看旧版记录', () => choosePreview(project, activeBuild.id)));
    return notice;
  }

  function buildRequirements(requirements) {
    const list = element('ul', 'production-build-requirements');
    for (const item of requirements || []) {
      const row = element('li');
      const heading = element('div', 'production-row-heading');
      const label = typeof item === 'string' ? item : item.label || item.title || item.requirement;
      heading.append(element('strong', '', label));
      if (item.source) heading.append(stateChip(item.source));
      if (item.outcome === 'missing') heading.append(stateChip('当前引擎缺少此能力', 'fail'));
      if (item.outcome === 'review') heading.append(stateChip('待人工核对'));
      if (item.outcome === 'covered') heading.append(stateChip('有对应实现', 'pass'));
      row.append(heading);
      if (item.requirement && item.requirement !== label) row.append(element('p', '', item.requirement));
      if (item.detail && item.detail !== item.requirement) row.append(element('p', 'production-build-requirement-result', item.detail));
      list.append(row);
    }
    return list;
  }

  const buildDocumentTitles = { design: '游戏策划案', art: '美术设计稿', technical: '技术方案' };
  const buildDocumentStatuses = { draft: '草稿', review: '待确认', confirmed: '已确认', outdated: '更新后待复核' };
  const buildDocumentDelivery = { markdown: 'Markdown 全文', snapshot: '结构化稿件' };
  const buildReferenceModes = { image: '图片随制作请求交接', text: '按美术稿文字交接', runtime: '参考图用于试玩运行器', none: '采用已锁定的设计稿' };

  function buildDocumentLink(project, kind, title, revision) {
    const link = element('a', '', title);
    link.href = `/api/projects/${encodeURIComponent(project.id)}/documents/${kind}/download?revision=${encodeURIComponent(revision)}`;
    return link;
  }

  function buildHandoffReceipt(project, build, location, initialOpen = false) {
    const handoff = build.productionTrace?.handoff;
    if (!handoff) return null;
    const key = `${project.id}:${build.id}:${location}`;
    const model = handoff.model;
    const execution = handoff.execution === 'runtime' ? '内置运行器' : model && [model.name || model.provider, model.id || '默认模型'].filter(Boolean).join(' · ');
    const role = [handoff.role?.title, handoff.role?.revision && `技能修订 ${handoff.role.revision}`].filter(Boolean).join(' · ');
    const details = element('details', 'production-build-contract-detail production-build-handoff');
    details.open = handoffDisclosure.get(key) ?? initialOpen;
    details.addEventListener('toggle', () => { handoffDisclosure.set(key, details.open); });
    details.append(element('summary', '', location === 'versions' ? '查看制作交接记录' : '本次实际交接'), stageFacts([
      ['执行方式', execution], ['构建角色', role], ['视觉输入', buildReferenceModes[handoff.referenceMode]],
    ], 'production-stage-facts production-build-detail-facts'));
    const documents = element('ul', 'production-build-documents');
    for (const doc of handoff.documents || []) {
      if (!Object.hasOwn(buildDocumentTitles, doc.kind)) continue;
      const item = element('li', '');
      const title = doc.title || buildDocumentTitles[doc.kind];
      item.append(doc.revisionId ? buildDocumentLink(project, doc.kind, title, doc.revisionId) : element('strong', '', title));
      const info = [doc.revisionNumber != null && `r${doc.revisionNumber}`, buildDocumentStatuses[doc.status], buildDocumentDelivery[doc.delivery]].filter(Boolean);
      if (info.length) item.append(element('span', '', info.join(' · ')));
      documents.append(item);
    }
    if (documents.childElementCount) details.append(documents);
    return details;
  }

  function buildEvidenceList(evidence) {
    const list = element('ul', 'production-build-requirements');
    for (const item of evidence) {
      const row = element('li', '');
      const heading = element('div', 'production-row-heading');
      const configured = item.result === 'configured';
      heading.append(element('strong', '', item.label), stateChip(configured ? '配置已映射' : '待人工核对', configured ? 'accent' : ''));
      row.append(heading);
      if (item.detail) row.append(element('p', '', item.detail));
      if (Array.isArray(item.fields) && item.fields.length) row.append(element('p', 'production-build-requirement-result', `对应配置 ${item.fields.join('、')}`));
      list.append(row);
    }
    return list;
  }

  const buildStepLabels = { pending: '等待', queued: '等待', running: '进行中', done: '完成', passed: '通过', blocked: '受阻', failed: '失败' };
  const buildRunLabels = { queued: '已排队', running: '制作中', ready: '候选已生成', blocked: '制作受阻', failed: '制作失败' };

  function renderBuildRun(job, waiting) {
    const flow = element('section', 'production-build-flow');
    flow.id = 'productionBuildFlow';
    flow.tabIndex = -1;
    const heading = element('div', 'production-row-heading');
    const label = buildRunLabels[job?.status] || (waiting ? '正在提交' : '等待开始');
    const tone = job?.status === 'ready' ? 'pass' : ['blocked', 'failed'].includes(job?.status) ? 'fail' : waiting || buildRunning(job) ? 'accent' : '';
    heading.append(element('h2', 'production-section-title', '制作进度'), stateChip(label, tone));
    heading.setAttribute('aria-live', 'polite');
    flow.append(heading);
    const steps = job?.steps?.length ? job.steps : ['锁定制作依据', '核对引擎能力', '实现可试玩场景', '执行自动检查', '交付试玩版本'].map(label => ({ label }));
    const list = element('ol', 'production-build-steps');
    for (const step of steps) {
      const state = step.status || step.state || 'pending';
      const row = element('li', '');
      row.dataset.state = state;
      row.append(element('strong', '', step.label || step.title), element('span', 'production-build-step-state', buildStepLabels[state] || state));
      if (step.detail) row.append(element('p', '', step.detail));
      list.append(row);
    }
    flow.append(list);
    if (job?.error) flow.append(element('p', 'production-build-error', job.error));
    return flow;
  }

  function buildContract(project, activeBuild, mismatch, withReference) {
    const { art, type, engine } = production(project);
    const fit = project.buildPlan || {};
    const basis = fit.context || fit;
    const confirmedArt = project.artReview?.draft || art;
    const confirmedPlay = project.gameplay?.draft || {};
    const spec = element('section', 'production-build-spec');
    const header = element('div', 'production-row-heading');
    const runnable = fit.compatible !== false && fit.supported !== false;
    header.append(element('h2', 'production-section-title', '制作依据'), stateChip(engineLabels[fit.engine || engine?.id] || fit.engine || engine?.id));
    if (!runnable) header.append(stateChip('需要新的实现能力', 'fail'));
    spec.append(header);
    const profile = element('div', 'production-build-basis');
    const facts = stageFacts([
      ['类型和视角', [type?.genre, type?.perspective].filter(Boolean).join(' · ')],
      ['核心操作', basis.controls || confirmedPlay.controls],
      ['画面基准', basis.artStyle || confirmedArt?.style],
    ], 'production-stage-facts production-build-basis-facts');
    const reference = withReference && buildReference(fit.artReference || basis.artReference);
    if (reference) profile.classList.add('has-reference');
    profile.append(facts, ...(reference ? [reference] : []));
    spec.append(profile);
    if (fit.explanation || fit.reason) spec.append(element('p', 'production-build-explanation', fit.explanation || fit.reason));
    if (!runnable) spec.append(button('查看本地操作', () => elements.localOperationsOpen.click()));
    const details = element('details', 'production-build-contract-detail');
    const expanded = stageFacts([
      ['核心循环', basis.loop || confirmedPlay.loop], ['胜利条件', basis.winCondition || confirmedPlay.winCondition],
      ['失败条件', basis.loseCondition || confirmedPlay.loseCondition], ['镜头与构图', basis.artScene || confirmedArt?.scene],
      ['动作表现', basis.artHighlight || confirmedArt?.highlight], ['美术制作说明', basis.artNotes || confirmedArt?.notes],
      ['色板', (basis.palette || confirmedArt?.palette || []).join(' · ')],
    ], 'production-stage-facts production-build-detail-facts');
    const accepted = fit.requirements?.length ? buildRequirements(fit.requirements) : null;
    details.append(element('summary', '', '查看完整策划、美术与制作要求'), expanded, ...(accepted ? [accepted] : []));
    spec.append(details);
    const revisions = basis.documents || fit.documentRevisionIds;
    if (revisions && typeof revisions === 'object') {
      const links = element('div', 'production-build-source-links');
      for (const [kind, label] of Object.entries(buildDocumentTitles)) {
        const entry = revisions[kind];
        const revision = typeof entry === 'string' ? entry : entry?.id || entry?.revisionId;
        if (!revision) continue;
        links.append(buildDocumentLink(project, kind, label, revision));
      }
      if (links.childElementCount) spec.append(links);
    }
    const impact = !mismatch && activeBuild && renderBuildImpact(project, activeBuild, true);
    if (impact) spec.append(impact);
    return spec;
  }

  function buildCandidateReview(project, build, disabled) {
    const plan = project.buildPlan || {};
    const review = build.visualReview;
    const manual = production(project).tests.find(record => record.buildId === build.id && record.mode === 'manual');
    const checks = build.checks || [];
    const section = element('section', 'production-build-candidate');
    const header = element('div', 'production-row-heading');
    header.append(element('h2', 'production-section-title', `${buildName(build)} 制作候选`), stateChip('可打开试玩', 'accent'));
    section.append(header);
    if (build.summary) section.append(element('p', 'production-build-explanation', build.summary));
    if (build.productionRequest) section.append(stageFacts([['本次核对关注点', build.productionRequest]]));
    const results = element('div', 'production-build-candidate-status');
    results.append(stateChip(checks.length ? `自动规则检查 ${checks.filter(item => item.passed).length}/${checks.length}` : '自动规则待检查', checks.length && checks.every(item => item.passed) ? 'pass' : ''),
      stateChip(manual ? `人工试玩${manual.passed ? '通过' : '未通过'}` : '人工试玩待验收', manual?.passed === true ? 'pass' : manual ? 'fail' : ''),
      stateChip(review?.passed === true ? '画面对稿通过' : review?.passed === false ? '画面对稿未通过' : '画面待对稿', review?.passed === true ? 'pass' : review ? 'fail' : ''));
    section.append(results);
    const buttons = element('div', 'production-row-actions');
    buttons.append(button('打开实际画面与参考图', () => reveal(previewHeader, true, 'start'), { primary: true }),
      button('试玩并登记结果', () => focusWorkflow(project, { phase: 'tests', buildId: build.id, action: 'prepare' })));
    section.append(buttons);
    const receipt = buildHandoffReceipt(project, build, 'build', true);
    if (receipt) section.append(receipt);
    if (build.productionTrace?.requirements?.length) {
      const trace = element('details', 'production-build-contract-detail');
      trace.append(element('summary', '', '查看这一版采用的要求'), buildRequirements(build.productionTrace.requirements));
      section.append(trace);
    }
    if (build.productionTrace?.evidence?.length) {
      const evidence = element('details', 'production-build-contract-detail');
      evidence.append(element('summary', '', '配置对应与待核对事项'), buildEvidenceList(build.productionTrace.evidence));
      section.append(evidence);
    }
    if (checks.length) {
      const checkDetails = element('details', 'production-build-contract-detail');
      checkDetails.append(element('summary', '', '查看规则检查依据'));
      appendProductionChecks(checkDetails, checks, '规则检查结果', 'h3');
      section.append(checkDetails);
    }
    if (build.productionCandidate) section.append(buildVisualReview(project, build, 'build', disabled));
    return section;
  }

  function buildVisualReview(project, build, stage, disabled) {
    const review = build.visualReview;
    const visual = element('details', 'production-build-contract-detail');
    const reviewKey = `${project.id}:${build.id}`;
    visual.open = openVisualReviews.has(reviewKey);
    visual.addEventListener('toggle', () => {
      if (visual.open) openVisualReviews.add(reviewKey);
      else openVisualReviews.delete(reviewKey);
    });
    const criteria = build.artReference?.criteria || build.productionTrace?.visualChecks || (stage === 'build' ? project.buildPlan?.visualChecks : []) || [];
    visual.append(element('summary', '', '核对候选画面并登记结论'));
    if (review?.notes) visual.append(element('p', 'production-build-explanation', `最近的画面对稿意见 · ${review.notes}`));
    if (Array.isArray(criteria) && criteria.length) {
      const list = element('ul', 'production-build-art-criteria');
      list.append(...criteria.map(item => element('li', '', typeof item === 'string' ? item : [...new Set([item.label, item.detail || item.value].filter(Boolean))].join(' · '))));
      visual.append(list);
    }
    const edits = draft(project, `art-review:${build.id}`, { passed: '', notes: '' });
    const reviewForm = form(() => run(project, stage, 'visual-review', {
      buildId: build.id, passed: edits.passed === 'passed', notes: edits.notes?.trim() || '',
    }, () => { edits.passed = ''; edits.notes = ''; }, `正在保存 ${buildName(build)} 的画面对稿…`));
    reviewForm.classList.add('production-build-review-form');
    field(reviewForm, edits, { name: 'passed', label: '画面对稿结果', options: [['', '请选择'], ['passed', '通过'], ['failed', '未通过']], required: true }, disabled);
    field(reviewForm, edits, { name: 'notes', label: '画面对稿依据', multiline: true, maxLength: 1200, required: true,
      placeholder: '记录构图、色板、材质和动作呈现与美术稿的对应项或差异。' }, disabled);
    formButton(reviewForm, '保存画面对稿', disabled);
    visual.append(reviewForm);
    return visual;
  }

  function renderBuild(project, disabled) {
    const { engine, builds, activeBuildId } = production(project);
    const activeBuild = builds.find(({ id }) => id === activeBuildId);
    const fit = project.buildPlan || {};
    const job = currentBuildRun(project);
    const candidate = job?.status === 'ready' && builds.find(({ id }) => id === job.buildId);
    const mismatch = buildMismatch(project, activeBuild);
    const reference = candidate?.artReference || candidate?.productionTrace?.source?.artReference;
    const values = draft(project, 'build');
    const panelDisabled = disabled || buildRunning(job) || fit.compatible === false || fit.supported === false;
    const panel = form(() => withAI(project, 'build', 'build', { trackProgress: true, request: values.request?.trim() || '' }, ({ project: updated, run: started }) => {
      values.request = '';
      const buildId = started?.buildId || (!started && updated?.production?.activeBuildId);
      if (buildId) previews.set(project.id, buildId);
    }, '正在提交制作任务…'));
    const scratch = (fit.engine || engine?.id) === 'scratch2d';
    const placeholder = scratch ? '可写下试玩时要重点核对的刮票动作或画面细节。'
      : engine?.id === 'webgl-football' ? '可选，例如拉开两队球衣配色，保留球门外的大力弧线球。' : '可选，例如开局能看见第一条线索。';
    field(panel, values, { name: 'request', label: scratch ? '本次核对关注点' : '制作补充说明', multiline: true, rows: 2, placeholder }, panelDisabled);
    formButton(panel, buildRunning(job) ? '制作进行中' : mismatch ? '按确认稿制作候选' : activeBuild ? '制作新版本' : '制作首个可玩版本', panelDisabled);
    elements.productionFields.append(renderBuildRun(job, isBusy(project) && !job));
    if (mismatch) elements.productionFields.append(showBuildMismatch(project, activeBuild, mismatch));
    if (candidate) elements.productionFields.append(buildCandidateReview(project, candidate, disabled));
    elements.productionFields.append(buildContract(project, activeBuild, mismatch, !reference), panel);
    if (activeBuild || candidate) {
      elements.productionActions.append(button('查看版本', () => selectPhase(project.id, 'versions')));
    }
    if (candidate) showPreview(project, candidate, reference);
    else if (!mismatch && activeBuild) showPreview(project, activeBuild);
  }

  function buildImpact(project, build) {
    const impact = project.workflowImpact?.builds?.[build.id];
    return impact && (impact.pending || impact.changes?.length) ? impact : null;
  }

  function renderBuildImpact(project, build, open = false) {
    const impact = buildImpact(project, build);
    if (!impact) return null;
    const block = element('details', 'production-version-impact');
    block.open = open;
    const count = impact.changes?.length || 0;
    block.append(element('summary', '', count ? `当前规格与版本有 ${count} 项差异` : '构建后的项目规格待复核'));
    if (count) {
      const list = element('ul', 'production-version-impact-list');
      for (const { label, before, after } of impact.changes) {
        const row = element('li');
        row.append(element('strong', '', label), stageFacts([
          ['构建时规格', impactValue(before)], ['当前规格', impactValue(after)],
        ], 'production-stage-facts production-impact-compare'));
        list.append(row);
      }
      block.append(list);
    }
    if (impact.pending) block.append(element('p', '', '当前项目仍有规格需要复核。'));
    return block;
  }

  function impactValue(value) {
    return Array.isArray(value) && value.length ? value.join('、') : typeof value === 'string' && value.trim() ? value : '未填写';
  }

  function promotionState(project, build) {
    if (build.promotion) return build.promotion;
    const { tests } = production(project);
    const candidate = Boolean(build.issueId);
    const manual = tests.find(test => test.buildId === build.id && test.mode === 'manual' && (!candidate || test.issueId === build.issueId));
    return {
      candidate, canRestore: !candidate || manual?.passed === true, canMarkStable: manual?.passed === true,
      latestManualTestId: manual?.id, latestManualPassed: manual?.passed ?? null,
      restoreBlockedReason: candidate ? '请先提交这个候选的关联人工复测通过结果。' : '',
      stableBlockedReason: candidate ? '请先提交这个候选的关联人工复测通过结果。' : '请先为这个版本登记人工试玩通过。',
    };
  }

  function renderVersions(project, disabled) {
    const { builds, issues, tests, activeBuildId, stableBuildId } = production(project);
    const shownBuild = versionPreview(project);
    const entries = builds.map((build) => {
      const current = build.id === activeBuildId;
      const stable = build.id === stableBuildId;
      const selected = build.id === shownBuild?.id;
      const promotion = promotionState(project, build);
      const buildCandidate = build.productionCandidate && !build.featureTaskId && !promotion.issueId;
      const issue = issues.find(item => item.id === (promotion.issueId || build.issueId) && item.candidateBuildId === build.id);
      const impact = buildImpact(project, build);
      const chips = [current && stateChip('当前制作', 'accent'), stable && stateChip('稳定版', 'pass'),
        promotion.candidate && stateChip(build.featureTaskId ? '任务候选' : buildCandidate ? '制作候选' : '修复候选'), selected && stateChip('预览中'),
        impact && stateChip(impact.changes?.length ? '基于旧规格' : '规格待复核', 'fail')].filter(Boolean);
      const manualRecord = tests.find(test => test.id === promotion.latestManualTestId);
      const wrongSource = Boolean(promotion.sourceTestId && manualRecord && manualRecord.sourceTestId !== promotion.sourceTestId);
      const manual = wrongSource ? null : promotion.latestManualPassed;
      if (promotion.candidate || manual != null) {
        const subject = build.featureTaskId ? '任务验收' : promotion.candidate ? '人工复测' : '人工试玩';
        chips.push(stateChip(wrongSource ? '复测待核对来源' : `${subject}${manual == null ? '未登记' : manual ? '通过' : '未通过'}`,
          wrongSource ? 'fail' : manual == null ? 'neutral' : manual ? 'pass' : 'fail'));
      }
      if (promotion.candidate && manual !== false && promotion.latestBuildManualPassed === false) chips.push(stateChip('最新人工试玩未通过', 'fail'));
      const meta = [engineLabels[build.engine || 'canvas2d'], dateLabel(build.createdAt)].filter(Boolean).join(' · ');
      const source = builds.find(({ id }) => id === build.sourceId);
      const actions = [
        button('试玩', () => choosePreview(project, build.id)),
        button('设为稳定版', () => run(project, 'versions', 'stable', { buildId: build.id }, undefined, `正在把 ${buildName(build)} 设为稳定版…`), { disabled: disabled || stable || !promotion.canMarkStable }),
        button('恢复为当前版本', () => run(project, 'versions', 'restore', { buildId: build.id }, () => { previews.set(project.id, build.id); }, `正在恢复到 ${buildName(build)}…`), { disabled: disabled || current || !promotion.canRestore }),
        button('基于此版建任务', () => openTask({ create: true, baseBuildId: build.id })),
      ];
      if (issue && (!promotion.canRestore || !promotion.canMarkStable)) {
        actions.unshift(button('复测候选', () => focusWorkflow(project, { phase: 'tests', buildId: build.id, issueId: issue.id,
          testId: promotion.sourceTestId || issue.testId || undefined, action: 'retest' }), { primary: true }));
      } else if ((!promotion.candidate || build.featureTaskId || buildCandidate) && !stable && !promotion.canMarkStable) {
        actions.push(button(build.featureTaskId ? '试玩并验收任务' : '登记人工试玩', () => focusWorkflow(project, { phase: 'tests', buildId: build.id, action: 'prepare' })));
      }
      if (buildCandidate) {
        const review = build.visualReview;
        chips.push(stateChip(review?.passed === true ? '画面对稿通过' : review?.passed === false ? '画面对稿未通过' : '画面待对稿', review?.passed === true ? 'pass' : review ? 'fail' : ''));
        if (currentBuildRun(project)?.buildId === build.id) actions.push(button('返回制作对稿', () => selectPhase(project.id, 'build')));
      }
      if (build.featureTaskId) actions.push(button('查看关联任务', () => openTask({ taskId: build.featureTaskId })));
      if (promotion.latestManualTestId) actions.push(button(wrongSource ? '查看关联记录' : promotion.candidate ? '查看复测记录' : '查看试玩记录',
        () => showRecord(project, 'tests', promotion.latestManualTestId)));
      const row = item(buildName(build), meta, [source && `基于 ${buildName(source)}`, build.featureTaskSnapshot?.title, build.summary].filter(Boolean).join('\n'), actions, { chips, selected });
      const blockers = [...new Set([!stable && !promotion.canMarkStable && promotion.stableBlockedReason,
        !current && !promotion.canRestore && promotion.restoreBlockedReason].filter(Boolean))];
      if (blockers.length) row.firstElementChild.append(element('p', 'production-promotion-blocker', blockers.join(' ')));
      const differences = renderBuildImpact(project, build);
      if (differences) row.append(differences);
      const receipt = buildHandoffReceipt(project, build, 'versions');
      if (receipt) row.append(receipt);
      const revisions = build.design?.documentRevisionIds;
      if (!receipt && revisions && Object.keys(revisions).length) {
        const details = element('details', 'production-version-documents');
        details.append(element('summary', '', '构建所用文档'));
        const list = element('ul', '');
        for (const [kind, name] of Object.entries(buildDocumentTitles)) {
          if (!revisions[kind]) continue;
          const entry = element('li', '');
          entry.append(buildDocumentLink(project, kind, name, revisions[kind]));
          list.append(entry);
        }
        details.append(list);
        row.append(details);
      }
      if (selected && buildCandidate && currentBuildRun(project)?.buildId !== build.id) row.append(buildVisualReview(project, build, 'versions', disabled));
      return row;
    });
    records('版本记录', entries, '制作完成后，版本会出现在这里。', { timeline: true });
    showPreview(project, shownBuild, shownBuild?.artReference || shownBuild?.productionTrace?.source?.artReference);
  }

  function versionPreview(project) {
    const { builds, activeBuildId } = production(project);
    return builds.find(({ id }) => id === previews.get(project.id))
      || builds.find(({ id }) => id === activeBuildId) || builds[0];
  }

  function buildOptions(builds) {
    return builds.map((build) => [build.id, buildName(build)]);
  }

  function testTarget(project) {
    const { activeBuildId, builds } = production(project);
    return draft(project, 'test', { buildId: activeBuildId || builds[0]?.id, issueId: '', sourceTestId: '' });
  }

  function testReadiness(build, tests, issue) {
    if (!build) return null;
    const target = test => test.buildId === build.id;
    const automated = tests.find(test => target(test) && test.mode === 'auto');
    const checks = automated?.checks?.length ? automated.checks : build.checks || [];
    const automaticPassed = automated ? automated.passed : checks.length ? checks.every(check => check.passed) : null;
    const retesting = issue?.candidateBuildId === build.id;
    const sourceTestId = build.promotion?.sourceTestId;
    const latest = tests.find(test => target(test) && test.mode === 'manual' && (!retesting || test.issueId === issue.id));
    const wrongSource = Boolean(retesting && latest && sourceTestId && latest.sourceTestId !== sourceTestId);
    const manual = wrongSource ? null : latest;
    const section = element('section', 'production-test-readiness');
    section.setAttribute('aria-label', `${buildName(build)} 的测试状态`);
    const cards = [
      [build.engine === 'scratch2d' ? '自动规则检查' : '自动配置检查', automaticPassed, automaticPassed == null ? '还没有自动检查。'
        : `${automated ? '最近一次自动测试' : '构建时检查'}${checks.length ? ` · ${checks.filter(check => check.passed).length}/${checks.length} 项通过` : ''}`],
      [retesting ? '关联问题的人工复测' : '人工试玩', manual?.passed, manual ? dateLabel(manual.createdAt)
        : wrongSource ? '最近的关联记录没有对照候选的原始失败记录。'
          : retesting ? `还没有针对「${issue.title}」的候选复测。` : '还没有提交人工试玩结果。'],
    ];
    for (const [title, passed, description] of cards) {
      const card = element('div', 'production-test-readiness-card');
      const heading = element('div', 'production-row-heading');
      heading.append(element('h3', '', title), stateChip(passed == null ? '未登记' : passed ? '通过' : '未通过',
        passed == null ? 'neutral' : passed ? 'pass' : 'fail'));
      card.append(heading);
      if (description) card.append(element('p', '', description));
      section.append(card);
    }
    return section;
  }

  function retestEvidence(project, build, issue, sourceTest) {
    if (!issue || issue.candidateBuildId !== build?.id) return null;
    const source = production(project).builds.find(item => item.id === (sourceTest?.buildId || issue.buildId));
    const block = element('section', 'production-retest-evidence');
    block.id = 'productionRetestEvidence';
    block.tabIndex = -1;
    block.append(element('h2', 'production-section-title', '按原条件复测'));
    block.append(element('p', '', `${buildName(source)} → ${buildName(build)} · ${issue.title}`));
    const sourceChecks = sourceTest?.checks?.filter(check => !check.passed).map(check => [check.label, check.detail].filter(Boolean).join(' · '));
    const facts = stageFacts([
      ['复现步骤', issue.steps || '来源记录未填写复现步骤。复测时请一并记录具体操作。'], ['通过标准', issue.expected],
      ['来源测试', sourceTest?.notes || sourceChecks?.join('\n') || issue.actual],
    ], 'production-retest-facts production-stage-facts');
    if (facts.childElementCount) block.append(facts);
    if (sourceTest) block.append(button('查看来源测试', () => focusWorkflow(project, {
      phase: 'tests', testId: sourceTest.id, action: sourceTest.passed ? 'result' : 'repair',
    })));
    return block;
  }

  function renderTests(project, disabled) {
    const { builds, issues, tests } = production(project);
    const values = testTarget(project);
    if (!builds.some(({ id }) => id === values.buildId)) values.buildId = builds[0]?.id;
    const target = builds.find(({ id }) => id === values.buildId);
    const matching = issues.filter(issue => [issue.buildId, issue.candidateBuildId].includes(target?.id) || target?.issueId === issue.id);
    if (!matching.some(({ id }) => id === values.issueId)) values.issueId = '';
    const linkedIssue = matching.find(({ id }) => id === values.issueId);
    const candidateIssue = matching.find(({ candidateBuildId }) => candidateBuildId === target?.id);
    const candidateContext = linkedIssue && linkedIssue.candidateBuildId === target?.id;
    const sourceId = (candidateContext && target.promotion?.sourceTestId) || values.sourceTestId || (candidateContext && linkedIssue.testId);
    const sourceTest = tests.find(test => test.id === sourceId && isRelatedTest(test, target, linkedIssue));
    const manual = draft(project, `manual-test:${values.buildId}:${values.issueId}`, { passed: '', notes: '' });
    const testPayload = () => ({ buildId: values.buildId, ...(linkedIssue && { issueId: linkedIssue.id }),
      ...(sourceTest && { sourceTestId: sourceTest.id }) });
    const panel = form(() => {
      const snapshot = telemetry.get(`${project.id}:${values.buildId}`);
      withAI(project, 'tests', 'manual-test', { ...testPayload(), passed: manual.passed === 'passed', notes: manual.notes || '', ...(snapshot && { telemetry: snapshot }) }, () => {
        manual.passed = '';
        manual.notes = '';
      }, `正在分析 ${buildName(target)} 的试玩结果…`);
    });
    field(panel, values, { name: 'buildId', label: '要测试的版本', options: buildOptions(builds), change: () => {
      values.sourceTestId = '';
      activities.set(stageKey(project, 'tests'), { action: 'target', payload: { buildId: values.buildId } });
      renderWorkspace();
      elements.productionFields.querySelector('[name="buildId"]')?.focus({ preventScroll: true });
    } }, disabled);
    if (matching.length) {
      field(panel, values, { name: 'issueId', label: '关联复测问题', options: [['', '请选择（可选）'], ...matching.map(({ id, title }) => [id, title])],
        hint: candidateIssue ? '选择此候选对应的问题，人工结果才纳入这项复测。' : '', change: () => {
          values.sourceTestId = '';
          renderWorkspace();
          elements.productionFields.querySelector('[name="issueId"]')?.focus({ preventScroll: true });
        } }, disabled);
    }
    if (target?.featureTaskSnapshot) {
      const context = element('section', 'production-retest-evidence');
      context.append(element('h2', 'production-section-title', `验收任务「${target.featureTaskSnapshot.title}」`),
        stageFacts([['通过标准', target.featureTaskSnapshot.acceptance]], 'production-retest-facts production-stage-facts'));
      context.append(button('查看关联任务', () => openTask({ taskId: target.featureTaskId })));
      panel.append(context);
    }
    const readiness = testReadiness(target, tests, candidateIssue);
    if (readiness) panel.append(readiness);
    const automaticCheck = element('section', 'production-test-scope production-auto-check');
    const checkDetails = element('div');
    checkDetails.append(element('h2', 'production-section-title', '自动测试'), element('p', '', ({
      'webgl-football': '检查比赛数据、比分规则和必杀配置。',
      scratch2d: '检查票面数据、兑奖和踩雷结算、阶段推进与升级规则。',
    })[target?.engine] || '检查关卡数据、目标路径和基础规则。'));
    automaticCheck.append(checkDetails, button('运行自动测试', () => {
      withAI(project, 'tests', 'auto-test', testPayload(), undefined, `正在自动检查 ${buildName(target)}…`);
    }, { primary: true, disabled }));
    panel.append(automaticCheck);
    const manualCheck = element('div', 'production-test-manual');
    manualCheck.append(element('h2', 'production-section-title', '人工试玩'), element('p', '', ({
      'webgl-football': '检查操作手感、镜头表现和问题是否复现。',
      scratch2d: '实际体验拖擦、兑奖或继续、踩雷和跨阶段升级，登记观察到的结果。',
    })[target?.engine] || '检查操作手感、引导和问题是否复现。'));
    panel.append(manualCheck);
    const evidence = retestEvidence(project, target, linkedIssue, sourceTest);
    if (evidence) panel.append(evidence);
    field(panel, manual, { name: 'passed', label: '人工测试结果', options: [['', '请选择'], ['passed', '通过'], ['failed', '未通过']], required: true }, disabled);
    field(panel, manual, { name: 'notes', label: '试玩反馈', multiline: true, required: true, maxLength: 1200, placeholder: '记录手感、引导、难度，或与原问题对照后的实际表现。' }, disabled);
    formButton(panel, '提交结果并分析', disabled);
    elements.productionFields.append(panel);
    elements.productionActions.append(button('记录试玩问题', () => openIssueDraft(project, values.buildId)));
    const current = visibleTest(project, activities.get(stageKey(project, 'tests')));
    const entries = tests.map((test) => {
      const issue = issues.find(({ id }) => id === test.issueId);
      const build = builds.find(({ id }) => id === test.buildId);
      const checks = test.checks || [];
      const checkSummary = checks.length ? `${checks.filter(({ passed }) => passed).length}/${checks.length} 项检查通过` : '';
      const line = test.notes?.trim().split(/\r?\n/)[0];
      const note = line?.length > 140 ? `${line.slice(0, 140)}…` : line;
      const chips = [stateChip(test.passed ? '通过' : '未通过', test.passed ? 'pass' : 'fail')];
      const actions = [button(test.passed ? '查看结果' : '查看失败详情', () => showRecord(project, 'tests', test.id))];
      if (!test.passed && build) {
        const state = repairStates.get(`${project.id}:${test.id}`);
        const status = testRepairStatus(test, state);
        const repairChip = stateChip('');
        const repairAction = button('', () => showTestRepair(project, test.id), { primary: true });
        const indicator = { chip: repairChip, action: repairAction };
        paintRepairIndicator(indicator, status);
        chips.push(repairChip);
        repairRecordChips.set(test.id, indicator);
        actions.unshift(repairAction);
      }
      return item(test.mode === 'auto' ? '自动测试' : '人工测试', [buildName(build), issue?.title, checkSummary, dateLabel(test.createdAt)].filter(Boolean).join(' · '), note, actions, {
        chips, selected: current?.id === test.id,
      });
    });
    records('测试记录', entries, '运行自动测试或记录一次人工试玩。');
    showPreview(project, target);
  }

  function issueTarget(project) {
    const { builds, activeBuildId } = production(project);
    return draft(project, 'issue', { buildId: activeBuildId || builds[0]?.id, kind: 'bug' });
  }

  function openIssueDraft(project, buildId, test) {
    const values = issueTarget(project);
    if (!test && values.buildId !== buildId) delete values.testId;
    values.buildId = buildId;
    if (test) {
      values.testId = test.id;
      if (!values.actual || values.actual === values.testPrefill) {
        values.testPrefill = test.notes || (test.checks || []).filter(({ passed }) => !passed)
          .map(({ label, detail }) => [label, detail].filter(Boolean).join(' · ')).join('\n');
        values.actual = values.testPrefill;
      }
    }
    selectPhase(project.id, 'issues');
    const field = elements.productionFields.querySelector('[name="title"]');
    if (field && isShowing(project, 'issues')) reveal(field, true);
  }

  function selectRecord(project, stage, recordId) {
    activities.set(stageKey(project, stage), { action: 'inspect', recordId });
    statuses.delete(stageKey(project, stage));
  }

  function showRecord(project, stage, recordId) {
    focusWorkflow(project, { phase: stage, [stage === 'tests' ? 'testId' : 'issueId']: recordId });
  }

  function showTestRepair(project, testId) {
    focusWorkflow(project, { phase: 'tests', testId, action: 'repair' });
  }

  function focusWorkflow(project, { phase, testId, buildId, issueId, action = 'result' } = {}) {
    if (!['versions', 'tests', 'issues'].includes(phase) || !isUnlocked(project, phase)) return false;
    const { tests, builds, issues } = production(project);
    const test = tests.find(item => item.id === testId);
    const build = builds.find(item => item.id === buildId);
    const issue = issues.find(item => item.id === (issueId || test?.repair?.issueId || test?.issueId || build?.promotion?.issueId || build?.issueId));
    if ((testId && !test) || (buildId && !build) || (issueId && !issue)) return false;

    if (phase === 'versions') {
      if (!build) return false;
      previews.set(project.id, build.id);
      activities.set(stageKey(project, phase), { action: 'preview', payload: { buildId: build.id } });
    } else if (phase === 'issues') {
      if (!issue) return false;
      selectRecord(project, phase, issue.id);
    } else {
      const retest = action === 'retest';
      const target = build || builds.find(item => item.id === (retest ? issue?.candidateBuildId : test?.buildId));
      if (!target || (action === 'repair' && (!test || test.passed || test.buildId !== target.id))) return false;
      if (retest && (!issue || target.id !== issue.candidateBuildId)) return false;
      const linkedIssue = issue && ([issue.buildId, issue.candidateBuildId].includes(target.id) || target.issueId === issue.id) ? issue : null;
      const canonicalSourceId = target.promotion?.sourceTestId;
      const original = tests.find(item => item.id === (canonicalSourceId || linkedIssue?.testId));
      const useOriginal = canonicalSourceId || (test?.mode === 'auto' && test.buildId === target.id);
      const source = retest ? (useOriginal ? original : test || original) : null;
      if (source && !isRelatedTest(source, target, linkedIssue)) return false;
      Object.assign(testTarget(project), { buildId: target.id, issueId: linkedIssue?.id || '', sourceTestId: source?.id || '' });
      const record = source || test;
      if (record) selectRecord(project, phase, record.id);
      else {
        activities.set(stageKey(project, phase), { action: 'target', payload: { buildId: target.id } });
        statuses.delete(stageKey(project, phase));
      }
    }

    if (isShowing(project, phase)) renderWorkspace();
    else selectPhase(project.id, phase);
    if (!isShowing(project, phase)) return false;
    const testForm = elements.productionFields.querySelector('[name="passed"]');
    let target = response;
    if (action === 'repair' && repairView) target = repairView.section;
    else if (action === 'preview') target = previewHeader;
    else if (action === 'retest') target = elements.productionFields.querySelector('#productionRetestEvidence') || testForm;
    else if (action === 'prepare') target = testForm;
    if (target) reveal(target, true, 'start');
    return true;
  }

  function isRelatedTest(test, build, issue) {
    return issue ? test.issueId === issue.id || issue.testId === test.id || test.repair?.issueId === issue.id : test.buildId === build?.id;
  }

  function runFix(project, issue, test) {
    if (!issue || issue.state === 'closed') return;
    const { builds } = production(project);
    const base = builds.find(({ id }) => id === (issue.candidateBuildId || issue.buildId));
    selectPhase(project.id, 'issues');
    withAI(project, 'issues', 'fix', { issueId: issue.id, ...(test && { testId: test.id }) }, ({ project: updated }) => {
      const candidate = updated.production.issues.find(({ id }) => id === issue.id)?.candidateBuildId;
      const values = issueTarget(project);
      if (candidate && !values.title && !values.actual) values.buildId = candidate;
    }, `正在根据 ${buildName(base)} 的「${issue.title}」制作修复候选…`);
  }

  function closeProblem(project, issue) {
    if (!issue || issue.state !== 'candidate') return;
    const candidate = production(project).builds.find(({ id }) => id === issue.candidateBuildId);
    selectPhase(project.id, 'issues');
    run(project, 'issues', 'close-issue', { issueId: issue.id }, undefined, `正在依据 ${buildName(candidate)} 的复测结果关闭「${issue.title}」…`);
  }

  function latestManual(project, issue) {
    const { builds, tests } = production(project);
    const candidate = builds.find(build => build.id === issue.candidateBuildId);
    const sourceId = candidate?.promotion?.sourceTestId;
    const latest = tests.find(test => test.mode === 'manual' && test.issueId === issue.id && test.buildId === issue.candidateBuildId);
    return !sourceId || latest?.sourceTestId === sourceId ? latest : undefined;
  }

  function visibleTest(project, activity) {
    const { tests } = production(project);
    if (activity?.action === 'target') return tests.find(({ buildId }) => buildId === activity.payload.buildId);
    return tests.find(({ id }) => id === activity?.recordId) || tests[0];
  }

  function testResponse(project, activity) {
    const { builds, issues } = production(project);
    const test = visibleTest(project, activity);
    if (!test) return null;
    const build = builds.find(({ id }) => id === test.buildId);
    const issue = issues.find(({ id }) => id === test.issueId);
    const mode = test.mode === 'auto' ? '自动测试' : '人工测试';
    const candidate = issue?.candidateBuildId === test.buildId;
    const checks = test.checks || [];
    const link = { buildId: test.buildId, issueId: issue?.id, testId: test.id };
    let nextSteps = [{ kind: 'play-build', label: '继续试玩该版本', ...link }];
    if (candidate && test.mode === 'manual') {
      if (!test.passed) nextSteps = [{ kind: 'fix', label: '继续修复这个问题', ...link }];
      else if (issue.state === 'candidate') nextSteps = [{ kind: 'close-issue', label: '关闭已通过复测的问题', ...link }];
    } else if (!test.passed) {
      nextSteps = [{ kind: 'report-issue', label: '从这条记录填写问题', ...link }];
    } else if (candidate) {
      nextSteps = [{ kind: 'retest', label: '登记人工复测', ...link }];
    }
    const fallback = {
      source: 'workbench',
      summary: test.mode === 'auto'
        ? `${buildName(build)} 在 ${checks.length} 项自动检查中通过 ${checks.filter((check) => check.passed).length} 项。`
        : `已将你的试玩结论记录到 ${buildName(build)}${issue ? ` 的「${issue.title}」` : ''}。`,
      nextSteps,
    };
    return {
      action: test.mode === 'auto' ? 'auto-test' : 'manual-test',
      title: `${mode}${test.passed ? '通过' : '未通过'}`, outcome: test.passed ? 'pass' : 'fail',
      meta: [buildName(build), issue?.title, dateLabel(test.createdAt)], checks,
      inputs: [['试玩反馈原文', test.notes]], feedback: test.feedback || activity?.feedback || fallback,
      review: { kind: 'test', id: test.id }, nextSteps,
      repairTest: !test.passed && build ? test : null,
    };
  }

  function issueResponse(project, activity) {
    const { builds, issues } = production(project);
    const issue = issues.find(({ id }) => id === activity?.recordId) || issues[0];
    if (!issue) return null;
    const source = builds.find(({ id }) => id === issue.buildId);
    const candidate = builds.find(({ id }) => id === issue.candidateBuildId);
    const closed = issue.state === 'closed';
    const passed = Boolean(latestManual(project, issue)?.passed);
    const link = { buildId: candidate?.id || source?.id, issueId: issue.id };
    const nextSteps = [];
    if (!closed && candidate) nextSteps.push({ kind: 'retest', label: '复测候选', ...link });
    if (!closed && !candidate) nextSteps.push({ kind: 'fix', label: '生成修复候选', ...link });
    if (!closed && passed) nextSteps.push({ kind: 'close-issue', label: '关闭问题', ...link });
    const inspection = activity?.action === 'inspect';
    const action = inspection ? 'issue' : closed ? 'close-issue' : candidate ? 'fix' : 'issue';
    const fallback = {
      source: 'workbench',
      summary: action === 'close-issue' ? `已依据 ${buildName(candidate)} 的人工复测结果关闭「${issue.title}」。`
        : action === 'fix' ? candidate.summary || `已为「${issue.title}」生成 ${buildName(candidate)}。`
          : `已在 ${buildName(source)} 下记录「${issue.title}」。`,
      guidance: candidate && !closed && !passed ? '请按原复现步骤人工试玩候选，登记通过或未通过。' : '',
      nextSteps,
    };
    const direct = activity?.action === action ? activity.feedback : null;
    return {
      action, title: action === 'close-issue' ? '问题已关闭' : action === 'fix' ? '修复候选已就绪' : '问题已记录',
      outcome: action === 'close-issue' ? 'pass' : '',
      meta: [issue.title, `原问题 ${buildName(source)}`, candidate && `候选 ${buildName(candidate)}`],
      inputs: [['预期体验', issue.expected], ['实际表现', issue.actual], ['复现步骤', issue.steps]],
      checks: action === 'fix' ? candidate?.checks : null,
      feedback: direct || (action === 'fix' ? candidate?.feedback : issue.feedback) || fallback,
      review: action === 'issue' ? { kind: 'issue', id: issue.id } : null,
      nextSteps,
    };
  }

  function planFacts(stage, data) {
    if (stage === 'type') return [data.genre, data.perspective, data.platform].filter(Boolean).join(' · ');
    if (stage === 'engine') return engineLabels[data.id] || data.id;
    return data.style;
  }

  function stageResponse(project, stage, activity) {
    if (stage === 'tests') return testResponse(project, activity);
    if (stage === 'issues') return issueResponse(project, activity);
    const data = production(project);
    const action = activity?.action;
    if (action === 'handoff' && data[activity.stage]) {
      const previous = data[activity.stage];
      return {
        action, title: `${plans[activity.stage].title}已确认`, meta: [planFacts(activity.stage, previous)],
        inputs: previous.notes ? [['已确认的说明', previous.notes]] : [],
        feedback: { summary: stage === 'engine' ? '接下来选择和这个类型匹配的浏览器引擎。' : '接下来可补充制作要求，生成可玩版本。' },
      };
    }
    if (plans[stage]) {
      const suggested = action === 'suggest';
      const values = suggested ? activity.suggested : data[stage];
      if (!values) return null;
      return {
        action: suggested ? action : stage,
        title: suggested ? 'AI 草稿已填入表单' : `${plans[stage].title}已确认`, meta: [planFacts(stage, values)],
        inputs: !suggested ? [['已确认的说明', values.notes]] : [],
        feedback: activity?.feedback || {
          source: suggested ? 'ai' : 'workbench',
          summary: suggested ? '可以在下方修改生成内容，再确认继续。' : `可进入「${plans[plans[stage].next]?.title || titles[plans[stage].next]}」。`,
        },
      };
    }
    const buildId = activity?.payload?.buildId || data.activeBuildId;
    const build = data.builds.find(({ id }) => id === buildId);
    if (!build) return null;
    if (stage === 'build') {
      if (project.buildPlan || project.buildRun) return null;
      const feedback = activity?.feedback || build.feedback || { source: 'workbench', summary: build.summary };
      return {
        action: 'build', title: '可玩版本已就绪', meta: [buildName(build), engineLabels[build.engine], dateLabel(build.createdAt)],
        inputs: action === 'build' ? [['制作补充说明原文', activity.payload.request]] : [], checks: build.checks,
        feedback, nextSteps: feedback.nextSteps?.length ? [] : [{ kind: 'start-test', label: '测试这个版本', buildId }],
      };
    }
    if (stage === 'versions' && action) {
      const title = { stable: '稳定版已更新', restore: '当前制作版本已恢复', preview: '已切换试玩版本' }[action];
      if (!title) return null;
      const summary = { stable: `已把 ${buildName(build)} 标记为稳定版。`, restore: `后续从 ${buildName(build)} 继续制作。`, preview: `下方试玩已载入 ${buildName(build)}。` }[action];
      return {
        action, title, meta: [buildName(build)],
        feedback: activity.feedback || { source: 'workbench', summary },
        nextSteps: [{ kind: 'start-test', label: '测试这个版本', buildId }],
      };
    }
    return null;
  }

  function responseAction(project, step, disabled) {
    const data = production(project);
    const issue = data.issues.find(({ id }) => id === step.issueId);
    const test = data.tests.find(({ id }) => id === step.testId);
    const jumpToTest = (intent = 'prepare') => focusWorkflow(project, {
      phase: 'tests', buildId: step.buildId, issueId: step.issueId, testId: intent === 'retest' ? step.testId : undefined,
      action: intent === 'retest' && issue?.candidateBuildId !== step.buildId ? 'prepare' : intent,
    });
    const actions = {
      'report-issue': () => openIssueDraft(project, step.buildId, test),
      'play-build': () => jumpToTest('preview'),
      'start-test': () => jumpToTest(),
      retest: () => jumpToTest('retest'),
      fix: () => runFix(project, issue, test),
      'close-issue': () => closeProblem(project, issue),
      'auto-test': () => run(project, 'tests', 'auto-test', { buildId: step.buildId, issueId: step.issueId }, undefined, `正在检查 ${buildName(data.builds.find(({ id }) => id === step.buildId))}…`),
    };
    if (!actions[step.kind]) return null;
    if (step.kind === 'fix' && (!issue || issue.state === 'closed')) return null;
    if (step.kind === 'close-issue' && (!issue || issue.state !== 'candidate' || step.buildId !== issue.candidateBuildId || !latestManual(project, issue)?.passed)) return null;
    const control = button(step.label, actions[step.kind], { disabled });
    control.dataset.nextKind = step.kind;
    return control;
  }

  function feedbackBody(receipt, feedback, source, body, reviewNotice) {
    source.textContent = feedback.source === 'ai' ? 'AI 分析' : '工作台反馈';
    const reviewStatus = {
      pending: feedback.reviewMode === 'research' ? '工作台正在查找公开资料并对照此版本。' : 'AI 正在结合这个版本和记录补充分析。',
      complete: feedback.reviewMode === 'research' ? '公开资料对照已更新。' : 'AI 分析已更新。',
      unavailable: feedback.reviewNote || 'AI 分析暂时不可用，可以继续处理这条记录。',
    }[feedback.reviewStatus];
    const summary = element('p', 'production-response-summary', feedback.summary);
    summary.dataset.feedbackSummary = '';
    body.replaceChildren(...(feedback.summary ? [summary] : []));
    reviewNotice.textContent = reviewStatus || '';
    reviewNotice.hidden = !reviewStatus;
    if (reviewStatus) reviewNotice.dataset.productionReview = feedback.reviewStatus;
    if (feedback.guidance) body.append(element('p', 'production-response-guidance', feedback.guidance));
    const checkEvidence = new Set((receipt.checks || []).map(({ label, passed, detail }) => `${passed ? '通过' : '未通过'} · ${label}${detail ? ` · ${detail}` : ''}`));
    const hasInputs = receipt.inputs?.some(([, value]) => value);
    const evidence = (feedback.evidence || []).filter((line) => !checkEvidence.has(line) &&
      !(hasInputs && /^(本次记录写到|预期|实际|复现步骤)“/.test(line)));
    if (evidence.length) {
      const list = element('ul', 'production-evidence');
      list.append(...evidence.map((line) => element('li', '', line)));
      body.append(element('h3', 'production-response-label', '判断依据'), list);
    }
    if (receipt.checks?.length) appendProductionChecks(body, receipt.checks);
    if (Array.isArray(feedback.references)) appendFeedbackReferences(body, feedback.references);
  }

  function appendProductionChecks(body, checks, title = '自动检查项目', heading = 'h3') {
    const list = element('ul', 'production-checks');
    for (const { label, passed, detail } of checks) {
      const item = element('li', 'production-check');
      const result = element('span', 'production-check-result', passed ? '通过' : '未通过');
      result.dataset.outcome = passed ? 'pass' : 'fail';
      const description = element('span', '', label);
      if (detail) description.append(element('small', '', detail));
      item.append(result, description);
      list.append(item);
    }
    body.append(element(heading, 'production-response-label', title), list);
  }

  function testEvidence(checks) {
    if (!checks?.length) return null;
    const passed = checks.filter(check => check.passed).length;
    const box = element('div', 'production-test-evidence');
    const count = element('p', 'production-test-evidence-count');
    count.append(element('strong', '', String(passed)), element('span', '', `/ ${checks.length} 项自动检查通过`));
    const meter = element('meter');
    meter.min = 0;
    meter.max = checks.length;
    meter.value = passed;
    meter.setAttribute('aria-label', '通过的自动检查数量');
    box.append(count, meter);
    if (passed < checks.length) box.append(stateChip(`${checks.length - passed} 项未通过`, 'fail'));
    return box;
  }

  function appendFeedbackReferences(body, references) {
    const list = element('ul', 'production-reference-list');
    const seen = new Set();
    for (const reference of references) {
      if (typeof reference?.url !== 'string') continue;
      let url;
      try {
        url = new URL(reference.url);
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' || url.username || url.password || url.origin === location.origin || seen.has(url.href)) continue;
      seen.add(url.href);
      const title = typeof reference.title === 'string' && reference.title.trim();
      const anchor = element('a', '', title || url.hostname);
      anchor.href = url.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      const item = element('li');
      item.append(anchor);
      list.append(item);
    }
    if (!list.childElementCount) return;
    const section = element('section', 'production-feedback-references');
    section.append(element('h3', 'production-response-label', '对照资料'), list);
    body.append(section);
  }

  function cancelReviewPoll() {
    window.clearTimeout(reviewPoll?.timer);
    reviewPoll = null;
  }

  function feedbackKey(project, receipt) {
    return receipt.review ? `${project.id}:${receipt.review.kind}:${receipt.review.id}` : '';
  }

  function watchReview(project, stage, receipt, renderFeedback) {
    const key = feedbackKey(project, receipt);
    if (reviewPoll?.key === key) {
      reviewPoll.renderFeedback = renderFeedback;
      return;
    }
    cancelReviewPoll();
    const { kind, id } = receipt.review;
    const path = `/api/projects/${encodeURIComponent(project.id)}/production-feedback/${kind}/${encodeURIComponent(id)}`;
    const poll = { key, renderFeedback, errors: 0 };
    reviewPoll = poll;
    async function refreshReview() {
      if (reviewPoll !== poll) return;
      if (!isShowing(project, stage)) {
        cancelReviewPoll();
        return;
      }
      try {
        const { feedback, repairPlan } = await request(path);
        if (reviewPoll !== poll) return;
        if (feedback?.reviewStatus && feedback.reviewStatus !== 'pending') {
          reviews.set(key, feedback);
          if (kind === 'test' && repairPlan) repairState(project, receipt.review).plan = repairPlan;
          if (isShowing(project, stage)) poll.renderFeedback(feedback);
          cancelReviewPoll();
          return;
        }
        poll.errors = 0;
      } catch {
        if (reviewPoll !== poll) return;
        poll.errors += 1;
        if (poll.errors >= 4) {
          if (isShowing(project, stage)) poll.renderFeedback({ ...receipt.feedback, reviewStatus: 'unavailable' });
          cancelReviewPoll();
          return;
        }
      }
      poll.timer = window.setTimeout(refreshReview, 1400);
    }
    poll.timer = window.setTimeout(refreshReview, 1000);
  }

  const repairStatusCopy = {
    idle: '待生成', submitting: '正在提交', queued: '已排队', running: '修复进行中', ready: '候选可试玩', failed: '生成失败',
  };

  function testRepairStatus(test, state) {
    if (state?.submitting) return 'submitting';
    if (state?.error) return 'failed';
    return (state?.snapshot || test.repair)?.status || 'idle';
  }

  function paintRepairIndicator({ chip, action }, status) {
    chip.textContent = repairStatusCopy[status] || '';
    chip.dataset.tone = { idle: 'neutral', failed: 'fail', ready: 'pass' }[status] || 'accent';
    action.textContent = status === 'idle' ? '去修复' : '查看修复进度';
  }

  function cancelRepairPoll() {
    window.clearTimeout(repairPoll?.timer);
    repairPoll = null;
  }

  function repairState(project, test) {
    const key = `${project.id}:${test.id}`;
    if (!repairStates.has(key)) repairStates.set(key, {});
    return repairStates.get(key);
  }

  function repairRuntimeLink(project, build, label, kind) {
    const link = element('a', 'button secondary', `${label} ${buildName(build)}`);
    link.href = playUrl(project, build);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.dataset.repairAction = kind;
    return link;
  }

  function appendRepairChanges(body, changes, ready) {
    if (!changes?.length) return;
    const list = element('ul', 'production-repair-changes');
    for (const { label, before, after } of changes) {
      const item = element('li');
      const contrast = element('dl');
      for (const [caption, value] of [['原版', before], [ready ? '候选' : '预定调整', after]]) {
        if (value == null || value === '') continue;
        const cell = element('div');
        cell.append(element('dt', '', caption), element('dd', '', String(value)));
        contrast.append(cell);
      }
      item.append(element('strong', '', label), contrast);
      list.append(item);
    }
    body.append(element('h4', 'production-response-label', ready ? '改动对照' : '计划处理'), list);
  }

  function paintRepair(view) {
    const { test, section, statusLabel, body, disabled } = view;
    const project = currentProject()?.id === view.project.id ? currentProject() : view.project;
    const { builds, issues } = production(project);
    const state = repairState(project, test);
    const repair = state.snapshot || test.repair;
    const status = testRepairStatus(test, state);
    const indicator = repairRecordChips.get(test.id);
    if (indicator) paintRepairIndicator(indicator, status);
    const plan = repair || state.plan || test.repairPlan;
    const source = builds.find(({ id }) => id === (plan?.sourceBuildId || test.buildId));
    const candidate = builds.find(({ id }) => id === repair?.candidateBuildId);
    const issue = issues.find(({ id }) => id === repair?.issueId);
    const currentCandidate = issue && builds.find(({ id }) => id === issue.candidateBuildId);
    const connection = selectedConnection(project);
    const canStart = Boolean(connection || plan?.mode === 'arcade');
    const signature = JSON.stringify([status, plan, state.error, state.pollError, view.feedback?.guidance, view.feedback?.source,
      source?.id, candidate?.id, currentCandidate?.id, disabled, connection?.id]);
    if (view.signature === signature) return;
    view.signature = signature;
    const focused = section.contains(document.activeElement);
    const focusedAction = document.activeElement?.dataset?.repairAction;
    section.dataset.repairStatus = status;
    statusLabel.textContent = repairStatusCopy[status] || '';
    const heading = element('div', 'production-repair-intro');
    heading.append(element('p', '', candidate
      ? `${buildName(source)} → ${buildName(candidate)}。用相同操作比较原版和候选，再提交人工复测结果。`
      : `以 ${buildName(source)} 的这次失败记录为依据。生成后可查看候选和具体改动。`));
    const ready = status === 'ready';
    const controls = element('div', 'production-row-actions production-repair-actions');
    if (status === 'idle' || status === 'failed') {
      const start = button(status === 'failed' ? '重试生成修复候选' : '按反馈生成修复候选', () => startRepair(view), {
        primary: true, disabled: disabled || !canStart || Boolean(plan?.awaitingReview),
      });
      start.dataset.repairAction = 'start';
      controls.append(start);
      if (plan?.awaitingReview) heading.append(element('p', 'production-repair-detail', '正在核对这条反馈要处理的范围。分析完成后可按计划生成候选。'));
      else if (!canStart) heading.append(element('p', 'production-repair-detail', '选择已连接的 AI 后即可生成。'));
    }
    if (ready && candidate) {
      if (source) controls.append(repairRuntimeLink(project, source, '试玩原版', 'play-source'));
      controls.append(repairRuntimeLink(project, candidate, '试玩候选', 'play-candidate'));
      if (currentCandidate) {
        const sameCandidate = currentCandidate.id === candidate.id;
        const retest = responseAction(project, {
          kind: 'retest', label: sameCandidate ? '按原条件复测候选' : `复测当前候选 ${buildName(currentCandidate)}`,
          buildId: currentCandidate.id, issueId: issue.id, testId: test.id,
        }, disabled);
        retest.classList.replace('secondary', 'primary');
        retest.dataset.repairAction = 'retest';
        controls.append(retest);
      }
    }
    if (state.pollError) {
      const refresh = button('刷新修复进度', () => {
        delete state.pollError;
        paintRepair(view);
        watchRepair(view);
      });
      refresh.dataset.repairAction = 'refresh';
      controls.append(refresh);
    }
    if (controls.childElementCount) heading.append(controls);
    body.replaceChildren(heading);
    const error = state.error || repair?.error || (state.pollError && '暂时未能读取进度，可以刷新继续跟踪。');
    if (error) {
      const warning = element('p', 'production-repair-error', error);
      warning.setAttribute('role', 'alert');
      body.append(warning);
    }

    const steps = plan?.steps?.length ? plan.steps : [
      { label: '定位原版与失败反馈', state: 'pending' },
      { label: '生成可试玩候选', state: 'pending' },
      { label: '检查候选并列出改动', state: 'pending' },
    ];
    const timeline = element('ol', 'production-repair-steps');
    for (const [index, step] of steps.entries()) {
      const line = element('li', 'production-repair-step');
      line.dataset.repairStep = String(index);
      line.dataset.stepState = step.state;
      const stepStatus = { pending: '待处理', active: '进行中', done: '已完成', failed: '失败' }[step.state];
      line.append(element('strong', '', step.label), element('span', 'production-repair-step-status', stepStatus));
      if (step.detail) line.append(element('p', 'production-repair-detail', step.detail));
      timeline.append(line);
    }
    body.append(timeline);
    if (!plan && view.feedback?.source === 'ai' && view.feedback.guidance) {
      body.append(element('p', 'production-repair-detail', view.feedback.guidance));
    }
    appendRepairChanges(body, plan?.changes, ready);
    if (ready && plan?.checks?.length) appendProductionChecks(body, plan.checks, '候选版自动检查', 'h4');
    if (focused) {
      const sameControl = [...section.querySelectorAll('[data-repair-action]')].find((control) => control.dataset.repairAction === focusedAction);
      (sameControl || section).focus({ preventScroll: true });
    }
  }

  function refreshVisibleRepair(projectId, testId) {
    const view = repairView;
    if (view?.project.id !== projectId || view.test.id !== testId || !isShowing(view.project, 'tests')) return;
    paintRepair(view);
    watchRepair(view);
  }

  function acceptRepairResult(project, test, result) {
    if (result.repair) repairState(project, test).snapshot = result.repair;
    if (!result.project) return;
    const current = currentProject();
    if (current?.id !== result.project.id || !current.updatedAt || !result.project.updatedAt || current.updatedAt <= result.project.updatedAt) {
      replaceProject(result.project);
    }
    if (!result.repair?.candidateBuildId || !isShowing(project, 'tests')) return;
    const build = production(currentProject()).builds.find(({ id }) => id === result.repair.candidateBuildId);
    const select = elements.productionFields.querySelector('[name="buildId"]');
    if (build && select && ![...select.options].some(({ value }) => value === build.id)) {
      select.add(new Option(buildName(build), build.id));
    }
  }

  function watchRepair(view) {
    const { project, test } = view;
    const key = `${project.id}:${test.id}`;
    const state = repairState(project, test);
    const active = ['queued', 'running'].includes((state.snapshot || test.repair)?.status);
    if (!active || state.pollError) {
      cancelRepairPoll();
      return;
    }
    if (repairPoll?.key === key) return;
    cancelRepairPoll();
    const poll = { key, errors: 0 };
    repairPoll = poll;
    const path = `/api/projects/${encodeURIComponent(project.id)}/production-repair/${encodeURIComponent(test.id)}`;
    async function refresh() {
      if (repairPoll !== poll) return;
      if (!isShowing(project, 'tests') || repairView?.test.id !== test.id) {
        cancelRepairPoll();
        return;
      }
      try {
        const result = await request(path);
        if (repairPoll !== poll) return;
        acceptRepairResult(project, test, result);
        poll.errors = 0;
      } catch {
        if (repairPoll !== poll) return;
        if (++poll.errors >= 4) state.pollError = true;
      }
      refreshVisibleRepair(project.id, test.id);
      if (repairPoll === poll) poll.timer = window.setTimeout(refresh, 1350);
    }
    poll.timer = window.setTimeout(refresh, 800);
  }

  async function startRepair(view) {
    const { test, project } = view;
    const state = repairState(project, test);
    const connection = selectedConnection(project);
    const plan = state.snapshot || test.repair || state.plan || test.repairPlan;
    if (plan?.awaitingReview || (!connection && plan?.mode !== 'arcade') || state.submitting || isBusy(project) || context.conversationBusy(project)) return;
    state.submitting = true;
    delete state.error;
    delete state.pollError;
    refreshVisibleRepair(project.id, test.id);
    const path = `/api/projects/${encodeURIComponent(project.id)}/production/repair-test`;
    try {
      acceptRepairResult(project, test, await request(path, 'POST', { testId: test.id, ...(connection && { connectionId: connection.id }) }));
    } catch (error) {
      state.error = error.message;
    } finally {
      state.submitting = false;
      refreshVisibleRepair(project.id, test.id);
    }
  }

  function repairSection(project, test, feedback, disabled) {
    const section = element('section', 'production-repair');
    section.id = 'productionRepair';
    section.tabIndex = -1;
    section.setAttribute('aria-labelledby', 'productionRepairTitle');
    const heading = element('header', 'production-repair-heading');
    const title = element('h3', '', '按测试反馈修复');
    title.id = 'productionRepairTitle';
    const statusLabel = element('p', 'production-repair-status');
    statusLabel.setAttribute('role', 'status');
    heading.append(title, statusLabel);
    const body = element('div', 'production-repair-body');
    section.append(heading, body);
    repairView = { project, test, feedback, disabled, section, statusLabel, body };
    paintRepair(repairView);
    watchRepair(repairView);
    return section;
  }

  function renderResponse(project, stage, disabled, error) {
    const receipt = error ? null : stageResponse(project, stage, activities.get(stageKey(project, stage)));
    response.hidden = !receipt;
    if (!receipt) {
      cancelReviewPoll();
      cancelRepairPoll();
      repairView = null;
      return;
    }
    response.dataset.action = receipt.action;
    response.dataset.outcome = receipt.outcome || '';
    const header = element('header', 'production-response-header');
    const heading = element('div');
    const title = element('h2', '', receipt.title);
    title.id = 'productionResponseTitle';
    heading.append(title);
    const meta = receipt.meta?.filter(Boolean).join(' · ');
    if (meta) heading.append(element('p', 'production-row-meta', meta));
    const source = element('p', 'production-response-source');
    header.append(heading, source);
    const reviewNotice = element('p', 'production-review-state');
    reviewNotice.setAttribute('role', 'status');
    const body = element('div', 'production-response-body');
    const actions = element('div', 'production-row-actions production-response-actions');
    const feedback = reviews.get(feedbackKey(project, receipt)) || receipt.feedback;
    const repair = receipt.repairTest ? repairSection(project, receipt.repairTest, feedback, disabled) : null;
    if (!repair) {
      cancelRepairPoll();
      repairView = null;
    }
    const evidence = stage === 'tests' ? testEvidence(receipt.checks) : null;
    response.replaceChildren(header, ...(evidence ? [evidence] : []), ...(repair ? [repair] : []), reviewNotice, actions, body);
    const inputs = (receipt.inputs || []).filter(([, value]) => value);
    if (inputs.length) {
      const submitted = element('dl', 'production-submitted');
      for (const [name, value] of inputs) {
        const line = element('div');
        line.append(element('dt', '', name), element('dd', '', value));
        submitted.append(line);
      }
      response.append(submitted);
    }
    let reviewButton;
    if (receipt.review && ['manual-test', 'issue'].includes(receipt.action) && selectedConnection(project)) {
      const { kind, id } = receipt.review;
      reviewButton = button('让 AI 分析这条记录', () => {
        withAI(project, stage, `review-${kind}`, { [`${kind}Id`]: id }, undefined, '正在把原始记录和对应版本交给 AI…');
      }, { disabled });
    }
    const renderFeedback = (value) => {
      feedbackBody(receipt, value, source, body, reviewNotice);
      if (repairView?.section === repair) {
        repairView.feedback = value;
        paintRepair(repairView);
      }
      if (reviewButton) {
        reviewButton.hidden = ['pending', 'complete'].includes(value.reviewStatus);
        reviewButton.textContent = value.reviewStatus === 'unavailable' ? '重试 AI 分析' : '让 AI 分析这条记录';
      }
      const nextSteps = new Map();
      for (const step of [...(value.nextSteps || []), ...(receipt.nextSteps || [])]) {
        if (repair && step.kind === 'fix') continue;
        if (!nextSteps.has(step.kind)) nextSteps.set(step.kind, step);
      }
      const controls = [...nextSteps.values()].map((step) => responseAction(project, step, disabled)).filter(Boolean);
      if (!repair) {
        const priority = ['close-issue', 'fix', 'retest', 'start-test'].find(kind => controls.some(control => control.dataset.nextKind === kind));
        const primary = priority && controls.splice(controls.findIndex(control => control.dataset.nextKind === priority), 1)[0];
        if (primary) {
          primary.classList.replace('secondary', 'primary');
          controls.unshift(primary);
        }
      }
      const focusedKind = actions.contains(document.activeElement) && document.activeElement.dataset.nextKind;
      actions.replaceChildren(...controls, ...(reviewButton ? [reviewButton] : []));
      if (focusedKind) controls.find(control => control.dataset.nextKind === focusedKind)?.focus({ preventScroll: true });
      actions.hidden = !controls.length && (!reviewButton || reviewButton.hidden);
    };
    renderFeedback(feedback);
    if (receipt.review && feedback.reviewStatus === 'pending') watchReview(project, stage, receipt, renderFeedback);
    else cancelReviewPoll();
  }

  function renderIssues(project, disabled) {
    const { builds, issues, tests } = production(project);
    const values = issueTarget(project);
    if (!builds.some(({ id }) => id === values.buildId)) values.buildId = builds[0]?.id;
    const target = builds.find(({ id }) => id === values.buildId);
    const sourceTest = tests.find(({ id, buildId }) => id === values.testId && buildId === target?.id);
    const panel = form(() => {
      const { buildId, title, expected, actual, steps, kind } = values;
      const snapshot = telemetry.get(`${project.id}:${buildId}`);
      withAI(project, 'issues', 'issue', { buildId, title, expected, actual, steps, kind, ...(sourceTest && { testId: sourceTest.id }), ...(snapshot && { telemetry: snapshot }) }, () => {
        for (const field of ['title', 'expected', 'actual', 'steps']) values[field] = '';
        delete values.testId;
        delete values.testPrefill;
      }, `正在整理 ${buildName(target)} 的「${title.trim()}」…`);
    });
    panel.append(element('h2', 'production-section-title', '记录新问题'));
    if (sourceTest) {
      panel.append(element('p', 'production-test-scope', `来自 ${buildName(target)} 的${sourceTest.mode === 'auto' ? '自动测试' : '人工试玩'}记录${sourceTest.passed ? '（通过）' : '（未通过）'}。`));
    }
    for (const config of [
      { name: 'buildId', label: '出现问题的版本', options: buildOptions(builds), change: () => {
        delete values.testId;
        renderWorkspace();
        elements.productionFields.querySelector('[name="buildId"]')?.focus({ preventScroll: true });
      } },
      { name: 'kind', label: '问题类型', options: [['bug', '缺陷'], ['design', '体验调整']] },
      { name: 'title', label: '标题', required: true, maxLength: 100 },
      { name: 'expected', label: '预期体验', multiline: true, required: true, maxLength: 1200 },
      { name: 'actual', label: '实际表现', multiline: true, required: true, maxLength: 1200 },
      { name: 'steps', label: '复现步骤', multiline: true, maxLength: 1200 },
    ]) field(panel, values, config, disabled);
    formButton(panel, '提交问题并分析', disabled);
    elements.productionFields.append(panel);
    const selectedId = activities.get(stageKey(project, 'issues'))?.recordId || issues[0]?.id;
    const entries = issues.map((issue) => {
      const { id, candidateBuildId } = issue;
      const state = ['candidate', 'closed'].includes(issue.state) ? issue.state : 'open';
      const source = builds.find(({ id }) => id === issue.buildId);
      const candidate = builds.find(({ id }) => id === candidateBuildId);
      const originalTest = tests.find(({ id }) => id === issue.testId);
      const passed = Boolean(latestManual(project, issue)?.passed);
      const actions = [button('查看登记反馈', () => showRecord(project, 'issues', id))];
      if (originalTest) actions.push(button('查看来源测试', () => originalTest.passed
        ? showRecord(project, 'tests', originalTest.id) : showTestRepair(project, originalTest.id)));
      if (state !== 'closed') {
        const fix = button(candidate ? '重新生成候选' : '生成修复候选', () => runFix(project, issue), { primary: !candidate, disabled });
        if (candidate) actions.push(fix);
        else actions.unshift(fix);
      }
      if (candidate) {
        const retest = responseAction(project, { kind: 'retest', label: '复测候选', buildId: candidate.id, issueId: id,
          testId: candidate.promotion?.sourceTestId || originalTest?.id }, disabled);
        if (state !== 'closed' && !passed) retest.classList.replace('secondary', 'primary');
        actions.unshift(retest);
      }
      if (state === 'candidate') {
        const close = button('关闭问题', () => closeProblem(project, issue), { primary: passed, disabled: disabled || !passed });
        if (passed) actions.unshift(close);
        else actions.push(close);
      }
      const status = { open: '待修改', candidate: passed ? '复测通过' : '待复测', closed: '已关闭' }[state];
      const tone = state === 'closed' || passed ? 'pass' : state === 'candidate' ? 'accent' : 'fail';
      const meta = [issue.kind === 'bug' ? '缺陷' : '体验调整', buildName(source), candidate && `候选 ${buildName(candidate)}`,
        scoreLabel(issue.telemetry), issue.telemetry?.result === 'draw' && '平局'].filter(Boolean).join(' · ');
      const actual = issue.actual?.trim();
      const summary = actual?.length > 140 ? `${actual.slice(0, 140)}…` : actual;
      return { state, node: item(issue.title, meta, summary, actions, { chips: status ? [stateChip(status, tone)] : [], selected: selectedId === id }) };
    });
    issueBoard(entries);
    showPreview(project, builds.find(({ id }) => id === values.buildId));
  }

  function issueBoard(entries) {
    if (!entries.length) {
      records('问题记录', [], '试玩时发现的问题会在这里跟进。');
      return;
    }
    const section = recordSection('问题记录', entries.length);
    const board = element('div', 'production-issue-board');
    for (const [state, label] of [['open', '待修改'], ['candidate', '候选复测'], ['closed', '已关闭']]) {
      const lane = element('section', 'production-issue-lane');
      lane.dataset.state = state;
      const issues = entries.filter(entry => entry.state === state).map(({ node }) => node);
      const heading = element('div', 'production-issue-lane-heading');
      heading.append(element('h3', '', label), element('span', 'production-records-count', `${issues.length} 项`));
      lane.append(heading, ...issues);
      board.append(lane);
    }
    section.append(board);
  }

  function assistantContext(project, stage) {
    const { builds, activeBuildId, tests, issues } = production(project);
    const activity = activities.get(stageKey(project, stage));
    const contextIds = (buildId, testId, issueId) => ({
      ...(builds.some(({ id }) => id === buildId) && { buildId }),
      ...(tests.some(({ id }) => id === testId) && { testId }),
      ...(issues.some(({ id }) => id === issueId) && { issueId }),
    });
    const fields = assistantDraftFields[stage];
    if (fields) {
      const values = drafts.get(stageKey(project, stage));
      const entries = fields.map(name => [name, typeof values?.[name] === 'string' ? values[name].trim() : ''])
        .filter(([, value]) => value);
      const job = stage === 'build' && currentBuildRun(project);
      return {
        ...(stage === 'build' && contextIds(job?.status === 'ready' ? job.buildId : activeBuildId)),
        ...(entries.length && { input: Object.fromEntries(entries) }),
      };
    }
    if (stage === 'versions') return contextIds(versionPreview(project)?.id);
    if (stage === 'tests') {
      const target = testTarget(project);
      const issue = issues.find(item => item.id === target.issueId && item.candidateBuildId === target.buildId);
      if (issue) {
        const retest = latestManual(project, issue);
        return contextIds(target.buildId, retest?.id, issue.id);
      }
      const test = visibleTest(project, activity);
      return test ? contextIds(test.buildId, test.id, test.issueId) : contextIds(target.buildId, null, target.issueId);
    }
    if (stage === 'issues') {
      const target = issueTarget(project);
      const issue = issues.find(({ id }) => id === activity?.recordId) || (!target.testId && issues[0]);
      if (!issue) return contextIds(target.buildId, target.testId);
      const buildId = issue.candidateBuildId || issue.buildId;
      const test = tests.find(test => test.issueId === issue.id && test.buildId === buildId)
        || tests.find(test => test.id === issue.testId && test.buildId === buildId);
      return contextIds(buildId, test?.id, issue.id);
    }
    return {};
  }

  function renderShortcuts(stage) {
    const fieldLabel = { build: '制作看板', tests: '测试操作', issues: '记录新问题' }[stage];
    const resultLabel = { build: '制作结果', versions: '版本反馈', tests: '测试结果', issues: '问题反馈' }[stage];
    const recordHeading = elements.productionDetails.querySelector('#productionRecords');
    const links = [
      resultLabel && !response.hidden && [resultLabel, response],
      repairView && ['修复进度', repairView.section],
      fieldLabel && elements.productionFields.childElementCount && [fieldLabel, elements.productionFields],
      recordHeading && [recordHeading.querySelector('h2').textContent, recordHeading],
      !previewHeader.hidden && ['试玩', previewHeader],
    ].filter(Boolean);
    shortcuts.hidden = links.length < 2;
    shortcuts.replaceChildren(...links.map(([label, target]) => button(label, () => reveal(target, true, 'start'))));
  }

  function arrangeStage(stage) {
    const { productionFields: fields, productionDetails: details } = elements;
    if (stage === 'build') {
      if (elements.productionStatus.nextElementSibling !== fields) elements.productionStatus.after(fields);
      if (fields.nextElementSibling !== response) fields.after(response);
      if (response.nextElementSibling !== details) response.after(details);
      if (details.nextElementSibling !== previewGroup) details.after(previewGroup);
    } else if (stage === 'issues') {
      if (elements.productionStatus.nextElementSibling !== response) elements.productionStatus.after(response);
      if (details.nextElementSibling !== fields) fields.before(details);
      if (fields.nextElementSibling !== previewGroup) fields.after(previewGroup);
    } else {
      if (elements.productionStatus.nextElementSibling !== response) elements.productionStatus.after(response);
      if (response.nextElementSibling !== fields) response.after(fields);
      if (fields.nextElementSibling !== details) fields.after(details);
      if (details.nextElementSibling !== previewGroup) details.after(previewGroup);
    }
  }

  function render(project, stage) {
    const next = stageKey(project, stage);
    if (shownStage !== next) elements.productionArea.scrollTop = 0;
    shownStage = next;
    elements.productionArea.dataset.stage = stage;
    arrangeStage(stage);
    const error = statuses.get(shownStage);
    const job = busy.get(project.id);
    const status = error || job?.message || '';
    elements.productionStatus.hidden = !status;
    elements.productionStatus.classList.toggle('error-text', Boolean(error));
    elements.productionStatus.textContent = status;
    elements.productionPhaseTitle.textContent = plans[stage]?.title || titles[stage];
    elements.productionConnectionPicker.hidden = !(plans[stage] || stage === 'build' || stage === 'issues' || stage === 'tests');
    for (const list of [elements.productionActions, elements.productionFields, elements.productionDetails]) list.replaceChildren();
    repairRecordChips.clear();
    previewGroup.hidden = true;
    elements.productionPreview.hidden = true;
    previewHeader.hidden = true;
    preview = null;
    const disabled = isBusy(project) || context.conversationBusy(project);
    renderResponse(project, stage, disabled, error);
    if (plans[stage]) renderPlan(project, stage, disabled);
    else if (stage === 'build') renderBuild(project, disabled);
    else if (stage === 'versions') renderVersions(project, disabled);
    else if (stage === 'tests') renderTests(project, disabled);
    else if (stage === 'issues') renderIssues(project, disabled);
    renderShortcuts(stage);
    syncBuildPoll(project, stage);
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== elements.productionPreview.contentWindow) return;
    const data = event.data;
    const project = currentProject();
    if (!preview || data?.type !== 'workbench-play-state' || data.buildId !== preview.buildId || project?.id !== preview.projectId) return;
    if (!['ready', 'playing', 'won', 'lost', 'error'].includes(data.state)) return;
    const { state, result, position, objective, secondsRemaining, score } = data;
    telemetry.set(`${preview.projectId}:${preview.buildId}`, { state, result, position, objective, secondsRemaining, score });
    updatePreviewStatus();
  });

  return {
    defaultStage, isUnlocked, isBusy, render, assistantContext, focusWorkflow,
    selectTestRecord(project, id) {
      if (production(project).tests.some(test => test.id === id)) selectRecord(project, 'tests', id);
    },
  };
}
