'use strict';

function createVisualStylesUI(context) {
  const { elements, request, currentProject, openImageConnections, canApply, conflictsFor, applyCandidate, onSelectionChanged } = context;
  let active = null;
  let timer = null;
  const inputEdits = new Map();
  const imageTypes = new Map([['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp']]);
  const imageLimit = 10 * 1024 * 1024;
  const gallery = elements.visualStylesCards;
  const candidateSection = gallery.closest('.visual-candidates');
  const candidateHeading = candidateSection.querySelector('.visual-candidate-heading');
  const railLayout = window.matchMedia('(max-width: 650px)');
  const viewer = createImageViewer();
  const galleryActions = node('div', 'visual-gallery-actions');
  const compare = toolButton('大图对照', () => openViewer(), 'visual-compare-open');
  const redo = toolButton('重做整组', () => {
    if (redo.dataset.running !== 'true') {
      reveal(elements.visualBriefInput);
      return;
    }
    const progress = active?.generation?.mode === 'single' ? elements.visualFeedbackStatus : elements.visualBriefStatus;
    reveal(progress.hidden ? elements.visualStylesStatus : progress);
  }, 'visual-redo-jump');
  galleryActions.append(elements.visualStylesStatus, compare, redo);
  candidateHeading.append(galleryActions);
  const railControls = node('div', 'visual-rail-controls');
  const railIndex = node('span', 'visual-rail-position');
  railIndex.setAttribute('role', 'status');
  const railPrevious = toolButton('上一张', () => moveRail(-1));
  const railNext = toolButton('下一张', () => moveRail(1));
  for (const button of [railPrevious, railNext]) button.setAttribute('aria-controls', gallery.id);
  railControls.append(railIndex, railPrevious, railNext);
  gallery.after(railControls);
  gallery.addEventListener('scroll', updateRail, { passive: true });
  railLayout.addEventListener('change', updateRail);
  const viewResults = toolButton('查看新候选', () => reveal(candidateHeading), 'visual-results-jump');
  viewResults.hidden = true;
  elements.visualRegenerate.before(viewResults);

  function node(tag, className, value) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (value) element.textContent = value;
    return element;
  }

  function toolButton(text, action, className = '') {
    const button = node('button', `button secondary ${className}`.trim(), text);
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  }

  function reveal(target) {
    if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
  }

  function moveRail(offset) {
    const items = [...gallery.children];
    const index = currentRailIndex();
    const card = items[Math.min(items.length - 1, Math.max(0, index + offset))];
    if (!card) return;
    const left = card.getBoundingClientRect().left - gallery.getBoundingClientRect().left + gallery.scrollLeft;
    gallery.scrollTo({ left, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  function currentRailIndex() {
    const galleryLeft = gallery.getBoundingClientRect().left;
    let nearest = 0;
    let minimum = Infinity;
    for (const [index, card] of [...gallery.children].entries()) {
      const distance = Math.abs(card.getBoundingClientRect().left - galleryLeft);
      if (distance < minimum) [nearest, minimum] = [index, distance];
    }
    return nearest;
  }

  function updateRail() {
    const count = gallery.childElementCount;
    railControls.hidden = count < 2 || !railLayout.matches;
    if (railControls.hidden) return;
    const index = currentRailIndex();
    const position = `第 ${index + 1} 张，共 ${count} 张`;
    if (railIndex.textContent !== position) railIndex.textContent = position;
    railPrevious.disabled = index === 0;
    railNext.disabled = index >= count - 1;
  }

  function chooseDirection(id) {
    if (!active?.visible || !active.state?.options?.some((option) => option.id === id)) return;
    active.directionId = id;
    render();
    onSelectionChanged?.();
    reveal(active.readOnly ? elements.visualBoard : elements.visualFeedbackPanel);
  }

  function safeUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, location.origin);
      if (url.username || url.password) return null;
      return url.origin === location.origin || url.protocol === 'https:' ? url.href : null;
    } catch {
      return null;
    }
  }

  function link(label, href, className) {
    const anchor = node('a', className, label);
    anchor.href = href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  function addImage(card, title, value, { selectable = false } = {}) {
    const url = safeUrl(value);
    if (!url) return;
    const image = node('img', 'visual-card-image');
    image.src = url;
    image.alt = title;
    image.loading = selectable ? 'eager' : 'lazy';
    image.decoding = 'async';
    const figure = selectable ? image : link('', url, 'visual-card-image-link');
    if (!selectable) figure.append(image);
    image.addEventListener('error', () => {
      const notice = node(selectable ? 'span' : 'p', 'visual-image-error', '图片暂时无法显示');
      figure.replaceWith(notice);
    }, { once: true });
    card.append(figure);
  }

  function createImageViewer() {
    const dialog = node('dialog', 'visual-image-viewer');
    const header = node('header', 'visual-viewer-header');
    const title = node('h2');
    title.id = 'visualImageViewerTitle';
    dialog.setAttribute('aria-labelledby', title.id);
    const close = toolButton('关闭', () => dialog.close());
    close.autofocus = true;
    header.append(title, close);
    const content = node('div', 'visual-viewer-content');
    const footer = node('footer', 'visual-viewer-footer');
    const previous = toolButton('上一张', () => stepViewer(-1));
    const position = node('p', 'visual-rail-position');
    position.setAttribute('aria-live', 'polite');
    const next = toolButton('下一张', () => stepViewer(1));
    const original = link('在新标签页查看原图', '#', 'button secondary');
    const select = toolButton('选这个方向', () => selectViewerDirection(viewer.options[viewer.index]));
    select.classList.replace('secondary', 'primary');
    footer.append(previous, position, next, original, select);
    dialog.append(header, content, footer);
    document.body.append(dialog);
    dialog.addEventListener('keydown', (event) => {
      if (viewer.comparing || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      stepViewer(event.key === 'ArrowLeft' ? -1 : 1);
    });
    return { dialog, title, content, footer, previous, position, next, original, select, options: [], index: 0 };
  }

  function openViewer(directionId) {
    if (!active?.visible) return;
    viewer.options = active.state?.options?.filter((option) => safeUrl(option.imageUrl)) || [];
    if (!viewer.options.length) return;
    viewer.comparing = directionId === undefined && viewer.options.length > 1;
    viewer.index = Math.max(0, viewer.options.findIndex((option) => option.id === directionId));
    renderViewer();
    if (!viewer.dialog.open) viewer.dialog.showModal();
  }

  function selectViewerDirection(option) {
    if (!option) return;
    viewer.dialog.close();
    chooseDirection(option.id);
  }

  function stepViewer(offset) {
    const index = viewer.index + offset;
    if (index < 0 || index >= viewer.options.length) return;
    viewer.index = index;
    renderViewer();
  }

  function renderViewer() {
    const { options, index, comparing } = viewer;
    const featured = options[index];
    viewer.title.textContent = comparing ? '大图对照' : featured.title;
    viewer.dialog.classList.toggle('is-comparing', comparing);
    viewer.footer.hidden = comparing;
    viewer.previous.hidden = viewer.next.hidden = viewer.position.hidden = options.length < 2;
    viewer.previous.disabled = index === 0;
    viewer.next.disabled = index >= options.length - 1;
    viewer.position.textContent = `${index + 1} / ${options.length}`;
    viewer.original.href = safeUrl(featured.imageUrl);
    viewer.select.textContent = active.readOnly ? '查看方向细节' : '选这个方向';
    viewer.content.replaceChildren(...(comparing ? options : [featured]).map((option) => {
      const figure = node('figure', 'visual-viewer-image');
      addImage(figure, `${option.title}的方向图`, option.imageUrl, { selectable: true });
      if (comparing) {
        const caption = node('figcaption');
        caption.append(node('strong', '', option.title), toolButton(active.readOnly ? '查看细节' : '选这个方向', () => selectViewerDirection(option)));
        figure.append(caption);
      }
      return figure;
    }));
  }

  function detailList(details) {
    const list = node('dl');
    for (const [label, value] of details) {
      if (!value) continue;
      const row = node('div');
      row.append(node('dt', '', label), node('dd', '', value));
      list.append(row);
    }
    return list;
  }

  function candidateCard(option) {
    const card = node('article', 'visual-card visual-direction-card');
    const button = node('button', 'visual-direction-select');
    button.type = 'button';
    button.dataset.directionId = option.id;
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-controls', 'visualFeedbackPanel visualBoard');
    addImage(button, `${option.title}的主风格图`, option.imageUrl, { selectable: true });
    const body = node('span', 'visual-card-body');
    body.append(node('span', 'visual-direction-title', option.title));
    if (option.rationale) {
      const rationale = node('span', 'visual-direction-rationale');
      rationale.append(
        node('span', 'visual-direction-rationale-label', '怎么回应你的要求'),
        node('span', 'visual-direction-summary', option.rationale),
      );
      body.append(rationale);
    } else if (option.summary) body.append(node('span', 'visual-direction-summary', option.summary));
    const colors = (option.draft?.palette || []).filter((color) => /^#[\da-f]{6}$/i.test(color));
    if (colors.length) {
      const palette = node('span', 'visual-card-palette');
      palette.setAttribute('role', 'img');
      palette.setAttribute('aria-label', `配色 ${colors.join('、')}`);
      for (const color of colors) {
        const swatch = node('span');
        swatch.style.backgroundColor = color;
        swatch.title = color;
        palette.append(swatch);
      }
      body.append(palette);
    }
    body.append(node('span', 'visual-direction-action', active.readOnly ? '查看方向' : '查看与调整'));
    button.append(body);
    button.addEventListener('click', () => chooseDirection(option.id));
    card.append(button);
    if (safeUrl(option.imageUrl)) {
      const preview = toolButton('看大图', () => openViewer(option.id), 'visual-preview-button');
      preview.setAttribute('aria-label', `查看${option.title}的大图`);
      card.append(preview);
    }
    return card;
  }

  function paletteList(palette, roles) {
    const list = node('ul', 'visual-palette');
    for (const [index, color] of (palette || []).entries()) {
      if (!/^#[\da-f]{6}$/i.test(color)) continue;
      const entry = node('li', 'visual-palette-entry');
      const swatch = node('span', 'visual-swatch');
      swatch.style.backgroundColor = color;
      swatch.setAttribute('aria-hidden', 'true');
      entry.append(swatch, node('code', '', color.toUpperCase()));
      if (roles[index]) entry.append(node('span', 'visual-palette-role', roles[index]));
      list.append(entry);
    }
    return list;
  }

  function directionDetails(option, project) {
    const focus = node('div', 'visual-focus');
    const heading = node('header', 'visual-focus-heading');
    heading.append(node('h3', '', option.title));
    const imageUrl = safeUrl(option.imageUrl);
    if (imageUrl) heading.append(link('查看原图', imageUrl, 'button secondary'));
    focus.append(heading);
    const draft = option.draft || {};
    const rationale = option.rationale || draft.highlight || option.summary;
    if (rationale) {
      const rationaleSection = node('section', 'visual-focus-rationale');
      rationaleSection.append(
        node('h4', '', option.rationale ? '怎么回应你的要求' : '原有方向的设计重点'),
        node('p', '', rationale),
      );
      focus.append(rationaleSection);
    }
    const details = node('div', 'visual-focus-details');
    details.append(detailList([['整体风格', draft.style], ['场景设计', draft.scene], ['核心动作表现', option.rationale && draft.highlight], ['制作备注', draft.notes]]));
    const roles = project.productionHint?.engine === 'webgl-football'
      ? ['草皮', '主队', '客队', '特效']
      : [];
    const palette = paletteList(draft.palette, roles);
    if (palette.childElementCount) {
      const group = node('section');
      group.append(node('h4', '', '配色'), palette);
      details.append(group);
    }
    const items = Array.isArray(option.criteria) ? option.criteria : [];
    if (items.length) {
      const section = node('section');
      const checks = node('ul', 'visual-criteria');
      for (const item of items) checks.append(node('li', '', item));
      section.append(node('h4', '', '核对要点'), checks);
      details.append(section);
    }
    const views = Array.isArray(option.views) ? option.views.filter((view) => safeUrl(view?.imageUrl)) : [];
    if (views.length) {
      const section = node('section');
      const grid = node('div', 'visual-views-grid');
      for (const view of views) {
        const card = node('article', 'visual-card visual-view-card');
        addImage(card, view.title || option.title, view.imageUrl);
        const caption = node('div', 'visual-card-body');
        caption.append(node('h4', '', view.title || option.title));
        if (view.note) caption.append(node('p', '', view.note));
        card.append(caption);
        grid.append(card);
      }
      section.append(node('h4', '', '选中方向的补充视角'), grid);
      focus.append(section);
    }
    focus.append(details);
    return focus;
  }

  function referenceCard(reference) {
    const card = node('article', 'visual-card');
    addImage(card, `${reference.title}的官方参考图`, reference.imageUrl);
    const body = node('div', 'visual-card-body');
    body.append(node('h4', '', reference.title));
    if (reference.credit) body.append(node('p', 'visual-credit', reference.credit));
    body.append(detailList([['画面观察', reference.observation], ['在本项目里怎么用', reference.application]]));
    const url = safeUrl(reference.url);
    if (url) body.append(link('查看官方页面', url, 'button secondary'));
    card.append(body);
    return card;
  }

  function userReferenceCard(reference) {
    const row = node('article', 'visual-user-reference');
    const name = reference.name || '上传的参考图';
    addImage(row, name, reference.imageUrl);
    row.append(node('span', 'visual-user-reference-label', name));
    const remove = node('button', 'button secondary', '移除');
    remove.type = 'button';
    remove.setAttribute('aria-label', `移除参考图 ${name}`);
    remove.addEventListener('click', () => removeReference(reference.id));
    row.append(remove);
    return row;
  }

  function editsFor(selection) {
    if (!inputEdits.has(selection.id)) inputEdits.set(selection.id, { brief: undefined, comments: new Map() });
    return inputEdits.get(selection.id);
  }

  function savedBrief(selection) {
    return selection.state?.feedback?.brief || '';
  }

  function savedComment(selection, optionId) {
    return selection.state?.feedback?.comments?.find((item) => item.optionId === optionId)?.text || '';
  }

  function currentChoice(selection) {
    return selection.state?.options?.find(({ id }) => id === selection.directionId);
  }

  function setStatus(element, message = '', error = false) {
    if (element.textContent !== message) element.textContent = message;
    element.hidden = !message;
    element.classList.toggle('error-text', error);
  }

  function drawingProgress(state) {
    const progress = state?.progress;
    if (progress?.step === 'planning') return '正在把你的描述整理成出图方案…';
    if (progress?.step === 'drawing') return `正在出图，已处理 ${progress.completed} / ${progress.total} 张。`;
    return '正在按描述出图…';
  }

  function generationStatus(selection, key) {
    const notice = selection.notices[key];
    if (notice && !(notice.requiresConnection && selection.state?.canGenerate)) return notice;
    const run = selection.generation;
    if (run?.key !== key) return {};
    if (selection.busy?.kind === 'generation') return { message: '正在提交出图…' };
    switch (selection.state?.status) {
      case 'queued': return { message: '已排队，现有图片仍可查看。' };
      case 'generating': return { message: drawingProgress(selection.state) };
      case 'ready': return { message: run.mode === 'single' ? '这张方向图已更新。' : '新一组方向已生成。' };
      case 'partial': return { message: selection.state.error || '已生成部分方向，可查看后重试。', error: true };
      case 'failed': return { message: selection.state.error || '这次出图失败，可以按原描述重试。', error: true };
      default: return {};
    }
  }

  function renderInputs(selection, choice, generationPending) {
    const editable = !selection.readOnly;
    const edits = editsFor(selection);
    const busy = Boolean(selection.busy);
    elements.visualCustomization.hidden = !editable;
    elements.visualFeedbackPanel.hidden = !editable || !choice;
    if (!editable) return;

    const briefValue = edits.brief ?? savedBrief(selection);
    const hasOptions = Boolean(selection.state?.options?.length);
    if (elements.visualBriefInput.value !== briefValue) elements.visualBriefInput.value = briefValue;
    elements.visualBriefInput.required = hasOptions;
    elements.visualRegenerate.hidden = false;
    elements.visualRegenerate.disabled = !selection.state || busy || generationPending;
    elements.visualRegenerate.textContent = generationPending && selection.generation?.mode === 'all'
      ? '正在出图…' : hasOptions ? '按描述生成 3 个新方向' : '生成 3 个方向';
    const briefStatus = generationStatus(selection, 'brief');
    setStatus(elements.visualBriefStatus, briefStatus.message, Boolean(briefStatus.error));
    elements.visualBriefInput.setAttribute('aria-invalid', String(Boolean(briefStatus.invalid)));

    const uploads = selection.state?.feedback?.uploads || [];
    if (selection.renderedUploads !== uploads) {
      const signature = JSON.stringify(uploads);
      if (selection.uploadSignature !== signature) elements.visualUserReferences.replaceChildren(...uploads.map(userReferenceCard));
      selection.renderedUploads = uploads;
      selection.uploadSignature = signature;
    }
    for (const button of elements.visualUserReferences.querySelectorAll('button')) button.disabled = busy;
    const max = selection.state?.feedback?.maxUploads;
    const full = Number.isInteger(max) && uploads.length >= max;
    const uploadStatus = selection.notices.upload;
    const capacity = full ? `已达到 ${max} 张参考图上限，移除后可继续添加。` : '';
    setStatus(elements.visualUploadStatus, uploadStatus?.message || capacity, Boolean(uploadStatus?.error));
    elements.visualReferenceUpload.disabled = busy || full;
    elements.visualReferenceInput.disabled = busy || full;
    if (!choice) return;

    const label = elements['visual-feedback-label'];
    label.textContent = `调整「${choice.title}」`;
    const value = edits.comments.get(choice.id) ?? savedComment(selection, choice.id);
    if (elements.visualFeedbackInput.value !== value) elements.visualFeedbackInput.value = value;
    elements.visualRefine.disabled = busy || generationPending;
    const name = `comment:${choice.id}`;
    elements.visualRefine.textContent = generationPending && selection.generation?.key === name ? '正在重出…' : '按描述重出这张';
    const commentStatus = generationStatus(selection, name);
    setStatus(elements.visualFeedbackStatus, commentStatus.message, Boolean(commentStatus.error));
    elements.visualFeedbackInput.setAttribute('aria-invalid', String(Boolean(commentStatus.invalid)));
  }

  function statusText(state, submitting) {
    const count = state?.options?.length || 0;
    if (submitting || ['queued', 'generating'].includes(state?.status)) {
      const progress = submitting ? '正在提交出图' : state.status === 'queued' ? '出图已排队' : drawingProgress(state).replace(/[。…]$/, '');
      return count ? `${progress} · 可查看 ${count} 个候选` : progress;
    }
    if (count) return `${count} 个方向可比较`;
    switch (state?.status) {
      case 'needs-connection': return '连接 Codex CLI 或图像 API 即可生成候选。';
      case 'failed': return '这次没有生成可查看的风格图。';
      default: return state ? '生成的风格图将在这里显示。' : '正在读取本项目的视觉方向…';
    }
  }

  function providerText(provider) {
    const type = { codex: 'Codex CLI', 'openai-image': 'OpenAI 图像 API' }[provider?.type];
    if (!type) return '';
    const name = provider.name?.trim();
    return `出图工具 · ${name && name !== type ? `${name}（${type}）` : type}`;
  }

  function arrangeGallery(options, selection, pending) {
    const target = options.length ? elements.visualReferenceSection : candidateSection;
    const customization = elements.visualCustomization;
    if (customization.nextElementSibling !== target) {
      const focused = customization.contains(document.activeElement) ? document.activeElement : null;
      target.before(customization);
      focused?.focus({ preventScroll: true });
    }
    compare.hidden = options.filter((option) => safeUrl(option.imageUrl)).length < 2;
    redo.hidden = selection.readOnly || !options.length;
    redo.textContent = pending ? '查看出图进度' : '重做整组';
    redo.dataset.running = String(pending);
    viewResults.hidden = selection.readOnly || !options.length;
    viewResults.textContent = selection.generation?.mode === 'all' && !pending && ['ready', 'partial'].includes(selection.state?.status)
      ? '查看新候选' : '返回候选';
    updateRail();
  }

  function render() {
    const project = currentProject();
    if (!active?.visible || !project) return;
    const { state, error, busy } = active;
    const generating = busy?.kind === 'generation';
    const isPending = generating || ['queued', 'generating'].includes(state?.status);
    const options = state?.options || [];
    const references = state?.references || [];
    elements.visualStylesProject.textContent = project.title;
    const brief = project.concept?.moment || project.concept?.scope || project.concept?.summary || '';
    elements.visualBrief.textContent = brief;
    elements.visualBrief.hidden = !brief;
    const choice = currentChoice(active);
    const jobFormVisible = !active.readOnly && (active.generation?.mode === 'all' ||
      (choice && active.generation?.key === `comment:${choice.id}`));
    const status = statusText(state, generating);
    if (elements.visualStylesStatus.textContent !== status) elements.visualStylesStatus.textContent = status;
    const message = error || (!jobFormVisible && state?.error) || '';
    elements.visualStylesError.textContent = message;
    elements.visualStylesError.hidden = !message;
    setStatus(elements.visualImageProvider, providerText(state?.imageProvider));
    elements.visualConnectImage.hidden = active.readOnly || !state || state.canGenerate || isPending;
    if (!active.hasRendered || active.rendered !== state || active.renderedReadOnly !== active.readOnly) {
      const optionSignature = JSON.stringify([active.readOnly, options]);
      const referenceSignature = JSON.stringify(references);
      if (active.optionSignature !== optionSignature) elements.visualStylesCards.replaceChildren(...options.map(candidateCard));
      if (active.referenceSignature !== referenceSignature) elements.visualReferenceCards.replaceChildren(...references.map(referenceCard));
      elements.visualReferenceSection.hidden = !references.length;
      active.optionSignature = optionSignature;
      active.referenceSignature = referenceSignature;
      active.rendered = state;
      active.renderedReadOnly = active.readOnly;
      active.hasRendered = true;
    }
    for (const button of elements.visualStylesCards.querySelectorAll('[data-direction-id]')) {
      const selected = choice?.id === button.dataset.directionId;
      button.setAttribute('aria-pressed', String(selected));
      button.closest('.visual-direction-card').classList.toggle('is-selected', selected);
      const caption = button.querySelector('.visual-direction-action');
      const action = active.readOnly ? '查看方向' : '查看与调整';
      caption.textContent = selected ? `已选中 · ${action}` : action;
    }
    if (!active.focusRendered || active.focused !== choice) {
      const focusSignature = JSON.stringify(choice) + (project.productionHint?.engine || '');
      if (active.focusSignature !== focusSignature) {
        elements.visualBoard.replaceChildren(...(choice ? [directionDetails(choice, project)] : []));
      }
      active.focused = choice;
      active.focusRendered = true;
      active.focusSignature = focusSignature;
    }
    elements.visualBoard.hidden = !choice;
    const canAdopt = Boolean(choice && canApply(project, choice.draft));
    const conflicts = canAdopt ? conflictsFor(project, choice.draft) : [];
    elements.visualApply.hidden = !choice || active.readOnly;
    elements.visualApply.disabled = !canAdopt;
    elements.visualApply.textContent = conflicts.length ? '替换未保存项并填入美术稿' : '填入美术稿';
    elements.visualApplyNotice.textContent = conflicts.length
      ? `当前美术稿有未保存的${conflicts.join('、')}。应用新方向会替换这些编辑。`
      : choice ? '将选中方向的风格、场景和色板带入美术稿。' : '';
    elements.visualApplyNotice.hidden = active.readOnly || !choice;
    renderInputs(active, choice, isPending);
    arrangeGallery(options, active, isPending);
  }

  function cancelTimer() {
    window.clearTimeout(timer);
    timer = null;
  }

  function schedule() {
    if (timer || !active || active.loading || active.busy || !['queued', 'generating'].includes(active.state?.status)) return;
    timer = window.setTimeout(() => {
      timer = null;
      refresh();
    }, 1700);
  }

  function endpoint(projectId) {
    return `/api/projects/${encodeURIComponent(projectId)}/visual-styles`;
  }

  async function refresh() {
    const selection = active;
    if (!selection) return;
    if (selection.loading || selection.busy) {
      selection.refreshAgain = true;
      return;
    }
    cancelTimer();
    selection.loading = true;
    const revision = selection.revision;
    render();
    try {
      const result = await request(endpoint(selection.id));
      if (active !== selection || revision !== selection.revision) return;
      selection.state = result.visualStyles;
      selection.error = '';
    } catch (error) {
      if (active === selection && revision === selection.revision) selection.error = error.message;
    } finally {
      selection.loading = false;
      if (active === selection) {
        render();
        if (selection.refreshAgain && !selection.busy) {
          selection.refreshAgain = false;
          refresh();
        } else schedule();
      }
    }
  }

  function editableSelection() {
    return active?.visible && !active.readOnly ? active : null;
  }

  async function mutate(kind, key, operation) {
    const selection = active;
    if (!editableSelection() || selection.busy) return;
    cancelTimer();
    selection.busy = { kind, key };
    selection.revision += 1;
    if (key) delete selection.notices[key];
    else selection.error = '';
    render();
    try {
      await operation(selection);
    } catch (error) {
      if (key) selection.notices[key] = { message: error.message, error: true };
      else selection.error = error.message;
    } finally {
      selection.busy = null;
      if (active === selection) {
        render();
        if (selection.refreshAgain && !selection.loading) {
          selection.refreshAgain = false;
          refresh();
        } else schedule();
      }
    }
  }

  function regenerate(mode) {
    const selection = editableSelection();
    if (!selection?.state || selection.busy || ['queued', 'generating'].includes(selection.state.status)) return;
    const single = mode === 'single';
    const choice = single ? currentChoice(selection) : null;
    if (single && !choice) return;
    const key = single ? `comment:${choice.id}` : 'brief';
    const input = single ? elements.visualFeedbackInput : elements.visualBriefInput;
    const value = input.value;
    const description = value.trim();
    if (!description && (single || selection.state.options?.length)) {
      selection.notices[key] = {
        message: single ? '请描述这张图要怎么改。' : '请描述你想看到的新风格。', error: true, invalid: true,
      };
      render();
      input.focus();
      return;
    }
    if (!selection.state.canGenerate) {
      selection.notices[key] = { message: '连接 Codex CLI 或图像 API 后，可按当前描述继续出图。', requiresConnection: true };
      render();
      openImageConnections();
      return;
    }
    const body = single
      ? { regenerate: true, mode, optionId: choice.id, comment: description }
      : { regenerate: true, mode, brief: description };
    selection.generation = { mode, key };
    mutate('generation', key, async (current) => {
      const result = await request(endpoint(current.id), 'POST', body);
      current.state = result.visualStyles;
      const edits = editsFor(current);
      if (single && edits.comments.get(choice.id) === value) edits.comments.delete(choice.id);
      if (!single && edits.brief === value) edits.brief = undefined;
    });
  }

  function imageType(file) {
    const supplied = file.type?.toLowerCase();
    if ([...imageTypes.values()].includes(supplied)) return supplied;
    if (supplied && supplied !== 'application/octet-stream') return '';
    return imageTypes.get(file.name?.split('.').at(-1)?.toLowerCase()) || '';
  }

  function uploadFiles(files) {
    if (!files.length || !editableSelection()) return;
    mutate('upload', 'upload', async (selection) => {
      let added = 0;
      const errors = [];
      for (const [index, file] of files.entries()) {
        const mime = imageType(file);
        const suffix = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1] || 'png';
        const name = file.name || `剪贴板截图.${suffix}`;
        if (!mime || !file.size || file.size > imageLimit) {
          errors.push(`${name} ${!mime ? '仅支持 PNG、JPEG、WebP' : !file.size ? '文件为空' : '超过 10 MiB'}`);
          continue;
        }
        const { maxUploads, uploads = [] } = selection.state?.feedback || {};
        if (Number.isInteger(maxUploads) && uploads.length >= maxUploads) {
          errors.push(`已达到 ${maxUploads} 张参考图上限。`);
          break;
        }
        selection.notices.upload = { message: `正在上传参考图 ${index + 1}/${files.length}…` };
        render();
        try {
          const body = file.type === mime ? file : new Blob([file], { type: mime });
          const result = await request(`${endpoint(selection.id)}/references?name=${encodeURIComponent(name)}`, 'POST', body);
          selection.state = result.visualStyles;
          added += 1;
        } catch (error) {
          errors.push(`${name} ${error.message}`);
        }
      }
      selection.notices.upload = {
        message: [added ? `已添加 ${added} 张参考图。` : '', ...errors].filter(Boolean).join(' '),
        error: errors.length > 0,
      };
    });
  }

  function removeReference(id) {
    mutate('remove', 'upload', async (selection) => {
      const result = await request(`${endpoint(selection.id)}/references/${encodeURIComponent(id)}`, 'DELETE');
      selection.state = result.visualStyles;
      selection.notices.upload = { message: '参考图已移除' };
    });
  }

  function sync(project, { visible = false, readOnly = false } = {}) {
    const eligible = project?.step === 'done';
    elements.openVisualStyles.hidden = !eligible;
    if (!eligible) {
      cancelTimer();
      active = null;
      if (viewer.dialog.open) viewer.dialog.close();
      return;
    }
    const snapshot = project.visualStyles;
    if (!active || active.id !== project.id) {
      cancelTimer();
      active = { id: project.id, state: snapshot, snapshot, revision: 0, notices: {} };
    } else if (snapshot !== active.snapshot) {
      active.snapshot = snapshot;
      if (!active.busy && snapshot && (!active.state?.updatedAt || !snapshot.updatedAt || snapshot.updatedAt >= active.state.updatedAt)) {
        active.state = snapshot;
      }
    }
    const opening = visible && !active.visible;
    active.visible = visible;
    active.readOnly = readOnly;
    if (!visible && viewer.dialog.open) viewer.dialog.close();
    render();
    if (opening) refresh();
    else schedule();
  }

  elements.visualApply.addEventListener('click', () => {
    if (!active?.visible || active.readOnly) return;
    const project = currentProject();
    const option = currentChoice(active);
    if (project?.id === active.id && option && canApply(project, option.draft)) applyCandidate(project.id, option.draft, option.title);
  });
  elements.visualConnectImage.addEventListener('click', openImageConnections);
  function bindGeneration(form, input, button, mode) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      regenerate(mode);
    });
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing) return;
      event.preventDefault();
      if (!button.disabled) form.requestSubmit(button);
    });
  }
  bindGeneration(elements.visualBriefForm, elements.visualBriefInput, elements.visualRegenerate, 'all');
  bindGeneration(elements.visualFeedbackForm, elements.visualFeedbackInput, elements.visualRefine, 'single');
  elements.visualBriefInput.addEventListener('input', () => {
    const selection = editableSelection();
    if (!selection) return;
    const value = elements.visualBriefInput.value;
    const submitting = selection.busy?.kind === 'generation' && selection.busy.key === 'brief';
    editsFor(selection).brief = !submitting && value === savedBrief(selection) ? undefined : value;
    delete selection.notices.brief;
    render();
  });
  elements.visualFeedbackInput.addEventListener('input', () => {
    const selection = editableSelection();
    if (!selection) return;
    const choice = currentChoice(selection);
    if (!choice) return;
    const { comments } = editsFor(selection);
    const value = elements.visualFeedbackInput.value;
    const key = `comment:${choice.id}`;
    const submitting = selection.busy?.kind === 'generation' && selection.busy.key === key;
    if (!submitting && value === savedComment(selection, choice.id)) comments.delete(choice.id);
    else comments.set(choice.id, value);
    delete selection.notices[key];
    render();
  });
  elements.visualReferenceUpload.addEventListener('click', () => elements.visualReferenceInput.click());
  elements.visualReferenceInput.addEventListener('change', () => {
    const files = [...elements.visualReferenceInput.files];
    elements.visualReferenceInput.value = '';
    uploadFiles(files);
  });
  elements.visualDropZone.addEventListener('dragover', (event) => {
    if (!editableSelection() || ![...event.dataTransfer.types].includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = active.busy ? 'none' : 'copy';
    elements.visualDropZone.classList.toggle('is-dragging', !active.busy);
  });
  elements.visualDropZone.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget || !elements.visualDropZone.contains(event.relatedTarget)) {
      elements.visualDropZone.classList.remove('is-dragging');
    }
  });
  elements.visualDropZone.addEventListener('drop', (event) => {
    if (!editableSelection() || !event.dataTransfer.files.length) return;
    event.preventDefault();
    elements.visualDropZone.classList.remove('is-dragging');
    uploadFiles([...event.dataTransfer.files]);
  });
  document.addEventListener('paste', (event) => {
    if (event.defaultPrevented || (event.target instanceof Element && event.target.closest('#chatForm, #stageChatDock')) ||
        !editableSelection() || active.busy || elements.connectionDialog.open || viewer.dialog.open || !event.clipboardData) return;
    let files = [...event.clipboardData.files];
    if (!files.length) {
      files = [...event.clipboardData.items].filter((item) => item.kind === 'file').map((item) => item.getAsFile()).filter(Boolean);
    }
    const images = files.filter((file) => file.type?.startsWith('image/') || imageType(file));
    if (!images.length) return;
    event.preventDefault();
    uploadFiles(images);
  });
  return { sync, refresh, selectedDirection: id => active?.id === id ? currentChoice(active) : null };
}
