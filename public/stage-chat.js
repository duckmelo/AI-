'use strict';

function createStageChatUI({ elements, request, selectedConnection, renderConnectionSelect,
  chooseConnection, contextFor, isArtBusy, acceptReply, renderWorkspace }) {
  const profiles = {
    art: ['美术对话', '项目概念、美术稿与视觉候选', '这个方向怎样让关键动作更容易看清？'],
    type: ['类型对话', '已确认的设计与类型选择', '当前玩法更适合哪种类型和视角？'],
    engine: ['引擎对话', '已选视角、引擎与首版范围', '现有引擎能直接支持核心玩法吗？'],
    build: ['制作对话', '制作要求与当前构建', '首版最应该先验证哪一段游玩？'],
    versions: ['版本对话', '当前版本、稳定版及版本记录', '正在查看的版本有哪些改动？'],
    tests: ['测试对话', '当前版本及关联测试', '这条测试结果说明了什么，下一步怎么验证？'],
    issues: ['修复对话', '当前问题、修复候选与复测记录', '该怎么判断这次修复有没有解决问题？'],
  };
  const compact = window.matchMedia('(max-width: 1140px)');
  const openness = new Map();
  const drafts = new Map();
  const pending = new Map();
  const errors = new Map();
  const selections = new Map();
  const log = elements.stageChatLog;
  const input = elements.stageChatInput;
  const trigger = elements.stageChatOpen;
  const dock = elements.stageChatDock;
  const workSurfaces = [elements.conversationArea, elements.productionArea, elements.visualStylesView];
  const emptyHistory = [];
  let active;
  let drawn;
  const attachmentUI = createChatAttachmentUI({
    composer: elements.stageChatForm, input: elements.stageChatAttachmentInput, trigger: elements.stageChatAttachmentAdd,
    list: elements.stageChatAttachmentList, error: elements.stageChatAttachmentError, request, onChange: render,
  });

  const element = (tag, className, content) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  };

  function history(project, phase) {
    return (phase === 'art' ? project.artReview?.messages : project.stageChats?.[phase]) || emptyHistory;
  }

  function logEntry(message) {
    const article = element('article', `stage-chat-message is-${message.role}`, '');
    const label = message.role === 'user' ? '你' : message.source || 'AI';
    const target = message.visualDirection?.title || message.focus?.label;
    article.append(element('p', 'stage-chat-message-author', target ? `${label} · ${target}` : label));
    if (message.text && !message.imageOnly) article.append(element('p', 'stage-chat-message-text', message.text));
    const images = renderChatImages(message.attachments);
    if (images) article.append(images);
    return article;
  }

  function questionFor(items, scope) {
    const last = items.at(-1);
    if (last?.role !== 'assistant' || !last.id || !last.quickReply?.options?.length) return null;
    const focused = last.focus || {};
    const changed = ['buildId', 'testId', 'issueId'].some(key => focused[key] && scope[key] && focused[key] !== scope[key]);
    const differentDirection = last.visualDirection?.id && scope.visualDirectionId && last.visualDirection.id !== scope.visualDirectionId;
    return changed || differentDirection ? null : last;
  }

  function currentOption(key, question) {
    const selection = selections.get(key);
    return question && question.id === selection?.messageId ? question.quickReply.options.find(option => option.id === selection.optionId) : null;
  }

  function render() {
    if (!active || dock.hidden) return;
    const { project, phase, key } = active;
    const items = history(project, phase);
    const sending = pending.get(key);
    const context = contextFor(project, phase);
    const question = questionFor(items, context.body);
    const option = currentOption(key, question);
    const connection = selectedConnection(project);
    const disabled = Boolean(sending || !connection || (phase === 'art' && isArtBusy(project)));
    const supportsImages = chatImagesSupported(connection);
    attachmentUI.sync({ key, projectId: project.id, disabled, sending: Boolean(sending), supportsImages });
    const imageOnly = attachmentUI.hasReady(key, supportsImages);
    const [title, , example] = profiles[phase];
    elements.stageChatTitle.textContent = title;
    elements.stageChatContext.textContent = context.label || profiles[phase][1];
    renderConnectionSelect(project, elements.stageChatConnection);
    if (input.value !== (drafts.get(key) || '')) input.value = drafts.get(key) || '';
    input.placeholder = option ? '可补充你的理由或条件…' : '就当前阶段向 AI 提问…';
    input.disabled = disabled;
    input.required = !option && !imageOnly;
    elements.stageChatSend.disabled = disabled || attachmentUI.blocked(key, supportsImages) || (!option && !imageOnly && !input.value.trim());
    elements.stageChatForm.setAttribute('aria-busy', String(Boolean(sending)));
    elements.stageChatChoice.hidden = !option;
    elements.stageChatClearChoice.disabled = disabled;
    elements.stageChatChoiceLabel.textContent = option ? `已选 ${option.label}` : '';
    elements.stageChatError.textContent = errors.get(key) || '';
    elements.stageChatError.hidden = !errors.has(key);
    if (drawn?.key !== key || drawn?.items !== items || drawn?.sending !== sending || drawn?.question !== question) {
      const records = items.map(logEntry);
      if (question && !sending) {
        const choices = element('div', 'stage-chat-answers', '');
        choices.append(element('p', '', question.quickReply.question));
        for (const choice of question.quickReply.options) {
          const button = element('button', 'button secondary', choice.label);
          button.type = 'button';
          button.dataset.stageOption = choice.id;
          if (choice.description) button.title = choice.description;
          choices.append(button);
        }
        records.push(choices);
      }
      if (sending) {
        records.push(logEntry({ role: 'user', text: sending.text, focus: sending.focus, attachments: sending.attachments }), logEntry({ role: 'assistant', source: sending.source,
          text: '正在结合这个阶段的项目内容回答…', focus: sending.focus }));
      }
      if (!records.length) {
        const start = element('div', 'stage-chat-start', '');
        start.append(element('p', '', '可以从一个具体问题开始。'));
        const button = element('button', 'button secondary', example);
        button.type = 'button';
        button.dataset.stageExample = example;
        start.append(button);
        records.push(start);
      }
      log.replaceChildren(...records);
      log.scrollTop = log.scrollHeight;
      drawn = { key, items, sending, question };
    }
    for (const button of log.querySelectorAll('[data-stage-option]')) {
      button.disabled = disabled;
      button.setAttribute('aria-pressed', String(button.dataset.stageOption === option?.id));
    }
  }

  function refreshContext() {
    render();
  }

  function sync(project, phase, supported) {
    active = project && supported && profiles[phase] ? { project, phase, key: `${project.id}:${phase}` } : null;
    const visible = Boolean(active && (openness.get(active.key) ?? !compact.matches));
    trigger.hidden = !active;
    trigger.setAttribute('aria-expanded', String(visible));
    dock.hidden = !visible;
    elements.phaseWorkspace.classList.toggle('has-stage-chat', visible);
    for (const surface of workSurfaces) surface.inert = visible && compact.matches;
    if (visible) render();
    else attachmentUI.sync(null);
  }

  function setOpen(open) {
    if (!active) return;
    const { project, phase, key } = active;
    openness.set(key, open);
    sync(project, phase, true);
    if (!open) trigger.focus({ preventScroll: true });
    else (input.disabled ? elements.stageChatClose : input).focus({ preventScroll: true });
  }

  async function send(event) {
    event.preventDefault();
    if (!active || input.disabled) return;
    const { project, phase, key } = active;
    const connection = selectedConnection(project);
    const raw = input.value;
    const text = raw.trim();
    const context = contextFor(project, phase);
    const question = questionFor(history(project, phase), context.body);
    const option = currentOption(key, question);
    const supportsImages = chatImagesSupported(connection);
    if (!connection || attachmentUI.blocked(key, supportsImages) || (!text && !option && !attachmentUI.hasReady(key, supportsImages))) return;
    const body = { connectionId: connection.id, text, ...context.body };
    if (option) body.quickAnswer = { messageId: question.id, optionId: option.id };
    const images = attachmentUI.ids(key);
    if (images.length) body.attachments = images;
    const url = `/api/projects/${encodeURIComponent(project.id)}/${phase === 'art' ? 'art' : `assistant/${phase}`}/messages`;
    errors.delete(key);
    drafts.delete(key);
    selections.delete(key);
    pending.set(key, { text: option ? [`已选 ${option.label}`, text].filter(Boolean).join('\n') : text, source: connection.name, attachments: attachmentUI.summaries(key),
      ...(context.label && { focus: { label: context.label } }) });
    renderWorkspace();
    try {
      const result = await request(url, 'POST', body);
      acceptReply(result.project, phase, body);
      attachmentUI.clear(key);
    } catch (error) {
      drafts.set(key, raw);
      if (body.quickAnswer) selections.set(key, body.quickAnswer);
      errors.set(key, error.message);
    } finally {
      pending.delete(key);
      renderWorkspace();
      if (active?.key === key && !dock.hidden && !input.disabled) input.focus({ preventScroll: true });
    }
  }

  trigger.addEventListener('click', () => setOpen(dock.hidden));
  elements.stageChatClose.addEventListener('click', () => setOpen(false));
  elements.stageChatForm.addEventListener('submit', send);
  elements.stageChatClearChoice.addEventListener('click', () => {
    if (!active) return;
    selections.delete(active.key);
    render();
    input.focus({ preventScroll: true });
  });
  elements.stageChatConnection.addEventListener('change', () => {
    if (active) chooseConnection(active.project, elements.stageChatConnection.value);
  });
  input.addEventListener('input', () => {
    if (!active) return;
    drafts.set(active.key, input.value);
    render();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      if (!elements.stageChatSend.disabled) elements.stageChatForm.requestSubmit();
    }
  });
  log.addEventListener('click', (event) => {
    if (!active || input.disabled) return;
    const starter = event.target.closest('[data-stage-example]');
    if (starter && !input.value.trim()) {
      drafts.set(active.key, starter.dataset.stageExample);
      render();
      input.focus({ preventScroll: true });
    }
    const button = event.target.closest('[data-stage-option]');
    const question = button && questionFor(history(active.project, active.phase), contextFor(active.project, active.phase).body);
    if (question) {
      const optionId = button.dataset.stageOption;
      if (currentOption(active.key, question)?.id === optionId) selections.delete(active.key);
      else selections.set(active.key, { messageId: question.id, optionId });
      render();
    }
  });
  compact.addEventListener('change', () => {
    if (active) sync(active.project, active.phase, true);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && compact.matches && !dock.hidden && !document.querySelector('dialog[open]')) setOpen(false);
  });
  return { sync, refreshContext, open: () => setOpen(true), isPending: (project, phase) => pending.has(`${project.id}:${phase}`) };
}
