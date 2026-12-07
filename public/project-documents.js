'use strict';

function createProjectDocumentsUI({ elements, request, currentProject, viewedPhase, selectedConnection }) {
  const dialog = elements.projectDocumentsDialog;
  const tabs = Array.from(elements.projectDocumentsTabs.querySelectorAll('[data-document-kind]'));
  const reader = elements.projectDocumentsReader;
  const sessions = new Map();
  const localDrafts = new Map();
  const phaseLabels = { concept: '概念', gameplay: '玩法', art: '美术', type: '类型', engine: '引擎',
    build: '制作', versions: '版本', tests: '测试', issues: '修复' };
  const stageDocuments = { concept: 'design', gameplay: 'design', art: 'art', type: 'design', engine: 'technical',
    build: 'technical', versions: 'technical', tests: 'technical', issues: 'technical' };
  const statusLabels = { draft: '草稿', review: '待确认', confirmed: '已确认', outdated: '更新后待复核' };
  const pendingLabels = { load: '正在核对项目文档…', save: '正在保存补充…', confirm: '正在确认当前版本…', suggest: 'AI 正在整理文档补充…' };
  let active;

  function node(tag, className, content) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (content !== undefined) item.textContent = content;
    return item;
  }

  function endpoint(session, kind = '', action = '') {
    return `/api/projects/${encodeURIComponent(session.projectId)}/documents${kind ? `/${kind}` : ''}${action ? `/${action}` : ''}`;
  }

  function draftKey(session, document) {
    return `${session.projectId}:${document.kind}`;
  }

  function currentDocument() {
    return active?.documents.find(document => document.kind === active.kind);
  }

  function savedValue(section) {
    return typeof section.value === 'string' ? section.value : '';
  }

  function localDraft(document) {
    return document && active && localDrafts.get(draftKey(active, document));
  }

  function editSection(document, section, value) {
    const key = draftKey(active, document);
    const draft = localDrafts.get(key) || { baseRevisionId: document.revision?.id, edits: new Map() };
    const original = draft.edits.get(section.id)?.original ?? savedValue(section);
    if (value === savedValue(section)) draft.edits.delete(section.id);
    else draft.edits.set(section.id, { value, original });
    if (draft.edits.size) localDrafts.set(key, draft);
    else localDrafts.delete(key);
  }

  function receiveDocuments(session, result) {
    if (!Array.isArray(result.documents) || !result.documents.every(document => Array.isArray(document.sections))) {
      throw new Error('工作台没有返回文档内容。');
    }
    session.documents = result.documents;
    for (const document of session.documents) {
      const key = draftKey(session, document);
      const draft = localDrafts.get(key);
      if (!draft || draft.baseRevisionId === document.revision?.id) continue;
      for (const section of document.sections) {
        if (draft.edits.get(section.id)?.value === savedValue(section)) draft.edits.delete(section.id);
      }
      if (!draft.edits.size) localDrafts.delete(key);
      else if (Array.from(draft.edits).every(([id, edit]) => {
        const section = document.sections.find(section => section.id === id && section.editable);
        return section && edit.original === savedValue(section);
      })) draft.baseRevisionId = document.revision?.id;
    }
  }

  function dateLabel(time) {
    const date = new Date(time);
    return time && !Number.isNaN(date.valueOf()) ? date.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  }

  function downloadUrl(document, revision) {
    const url = endpoint(active, document.kind, 'download');
    return revision?.id ? `${url}?${new URLSearchParams({ revision: revision.id })}` : url;
  }

  function renderHistory(document) {
    const history = [...(document.history || [])].filter(revision => revision.id !== document.revision?.id)
      .sort((left, right) => right.number - left.number);
    const entries = history.map(revision => {
      const historyRow = node('article', 'project-document-history-item');
      const top = node('div', 'project-document-history-heading');
      top.append(node('strong', '', `修订 ${revision.number}`));
      const time = dateLabel(revision.at);
      if (time) top.append(node('small', '', time));
      historyRow.append(top);
      const changed = (revision.changedSections || []).map(id => document.sections.find(section => section.id === id)?.title || id);
      if (changed.length) historyRow.append(node('p', '', changed.join('、')));
      const download = node('a', 'project-document-history-download', '下载此修订');
      download.href = downloadUrl(document, revision);
      download.download = document.filename?.replace(/\.md$/i, `-r${revision.number}.md`) || '';
      download.setAttribute('aria-label', `下载修订 ${revision.number}`);
      historyRow.append(download);
      return historyRow;
    });
    elements.projectDocumentsHistoryList.replaceChildren(...(entries.length ? entries : [node('p', 'project-document-history-empty', '暂无以前的修订。')]));
  }

  function linkedSource(section) {
    if (typeof section.linked === 'string') return section.linked;
    if (Array.isArray(section.linked)) return section.linked.filter(value => typeof value === 'string').join('\n');
    return section.linked && !section.editable ? savedValue(section) : '';
  }

  function appendLinkedSource(container, source) {
    for (const block of source.split(/\n\s*\n/).filter(Boolean)) {
      const [first, ...rest] = block.split('\n');
      const field = first.match(/^\*\*([^*]+)\*\*(?:\s+(.*))?$/);
      const group = node('div', 'project-document-source-group');
      if (field) group.append(node('strong', '', field[1]));
      const lines = field ? [field[2], ...rest].filter(Boolean) : [first, ...rest];
      if (lines.length && lines.every(line => line.startsWith('- '))) {
        const list = node('ul');
        list.append(...lines.map(line => node('li', '', line.slice(2))));
        group.append(list);
      } else if (lines.length) group.append(node('p', '', lines.join('\n')));
      container.append(group);
    }
  }

  function renderSections(document) {
    const draft = localDraft(document);
    const outline = [];
    const sections = document.sections.map(section => {
      const id = `project-document-section-${section.id}`;
      const block = node('section', 'project-document-section');
      block.id = id;
      block.setAttribute('aria-labelledby', `${id}-title`);
      block.dataset.complete = String(Boolean(section.complete));
      const header = node('header', 'project-document-section-heading');
      const title = node('h4', '', section.title);
      title.id = `${id}-title`;
      title.tabIndex = -1;
      header.append(title);
      if (section.required && !section.complete) header.append(node('span', 'project-document-required', '待补齐'));
      block.append(header);
      const source = linkedSource(section);
      if (source || !section.editable) {
        const context = node('div', 'project-document-source');
        if (source) {
          context.append(node('p', 'project-document-source-title', '阶段来源'));
          appendLinkedSource(context, source);
        } else context.append(node('p', '', savedValue(section) || '暂无可引用的阶段内容。'));
        block.append(context);
      }
      if (section.editable) {
        const label = node('label', 'project-document-edit');
        label.append(node('span', '', source ? '补充说明' : '补充内容'));
        const input = node('textarea');
        input.rows = 3;
        input.dataset.documentSection = section.id;
        input.maxLength = 6000;
        input.value = draft?.edits.get(section.id)?.value ?? savedValue(section);
        input.placeholder = '在这里补充这个章节……';
        input.setAttribute('aria-label', `${section.title}的补充内容`);
        input.addEventListener('input', () => {
          editSection(document, section, input.value);
          active.notice = '';
          updateControls();
        });
        label.append(input);
        const edit = draft?.edits.get(section.id);
        if (edit && draft.baseRevisionId !== document.revision?.id && edit.original !== savedValue(section)) {
          block.append(node('p', 'project-document-current-value', `最新保存的补充\n${savedValue(section) || '空白'}`));
        }
        block.append(label);
      }
      const jump = node('button', 'project-document-outline-link', section.title);
      jump.type = 'button';
      if (section.required && !section.complete) jump.dataset.pending = 'true';
      jump.addEventListener('click', () => {
        title.focus({ preventScroll: true });
        block.scrollIntoView({ block: 'start' });
      });
      outline.push(jump);
      return block;
    });
    elements.projectDocumentsOutline.replaceChildren(...outline);
    elements.projectDocumentsSections.replaceChildren(...sections);
  }

  function renderReadiness(document) {
    const rows = [];
    const missing = document.missing || [];
    const required = document.sections.filter(section => section.required);
    if (required.length) {
      const completed = required.filter(section => section.complete).length;
      rows.push(node('strong', '', `必填章节 ${completed} / ${required.length}`));
    }
    if (missing.length) {
      const list = node('ul');
      list.append(...missing.map(value => node('li', '', value)));
      rows.push(node('p', '', '请补齐这些内容，并确认相应阶段，再核对文档。'), list);
    } else if (document.status === 'outdated') {
      rows.push(node('p', '', '已确认的文档有更新。请核对来源和改动后重新确认。'));
    }
    const currentChanges = document.revision?.changedSections;
    if (currentChanges?.length && document.revision?.number > 1) {
      rows.push(node('p', '', `本次修订 · ${currentChanges.map(id => document.sections.find(section => section.id === id)?.title || id).join('、')}`));
    }
    const draft = localDraft(document);
    if (draft && draft.baseRevisionId !== document.revision?.id) {
      const rebase = node('button', 'button secondary', '在最新修订上保留我的补充');
      rebase.type = 'button';
      rebase.disabled = Boolean(active.pending);
      rebase.addEventListener('click', () => {
        if (active.pending) return;
        draft.baseRevisionId = document.revision?.id;
        for (const section of document.sections) {
          const edit = draft.edits.get(section.id);
          if (edit) edit.original = savedValue(section);
        }
        active.notice = '已保留补充草稿。保存前请核对。';
        render();
      });
      rows.push(node('p', '', '文档更新期间保留了你的补充，请核对最新保存的内容。'), rebase);
    }
    elements.projectDocumentsReadiness.hidden = !rows.length;
    elements.projectDocumentsReadiness.dataset.status = missing.length ? 'missing' : document.status;
    elements.projectDocumentsReadiness.replaceChildren(...rows);
  }

  function updateControls() {
    if (!active || !dialog.open) return;
    const document = currentDocument();
    const draft = localDraft(document);
    const dirty = draft?.edits.size || 0;
    const pending = Boolean(active.pending);
    const conflict = Boolean(draft && draft.baseRevisionId !== document?.revision?.id);
    const status = pendingLabels[active.pending] || active.notice || (dirty ? `${dirty} 个章节的补充待保存` : '');
    elements.projectDocumentsStatus.textContent = status;
    elements.projectDocumentsStatus.hidden = !status;
    elements.projectDocumentsError.textContent = active.error || '';
    elements.projectDocumentsErrorBar.hidden = !active.error;
    elements.projectDocumentsReload.disabled = pending;
    const canWork = Boolean(document?.revision?.id && !pending && !conflict);
    const canConfirm = canWork && ['review', 'outdated'].includes(document.status) && !document.missing?.length;
    const canSuggest = canWork && document.sections.some(section => section.editable &&
      !(draft?.edits.get(section.id)?.value ?? savedValue(section)).trim());
    elements.projectDocumentsSave.disabled = !canWork || !dirty;
    elements.projectDocumentsConfirm.disabled = !canConfirm || Boolean(dirty);
    elements.projectDocumentsSuggest.disabled = !canSuggest || !selectedConnection(currentProject());
    elements.projectDocumentsDownload.textContent = dirty ? '下载已保存 Markdown' : '下载 Markdown';
    for (const tab of tabs) tab.disabled = pending;
    for (const input of elements.projectDocumentsSections.querySelectorAll('textarea')) input.disabled = pending;
  }

  function render() {
    if (!active || !dialog.open) return;
    const document = currentDocument();
    for (const tab of tabs) {
      const selected = tab.dataset.documentKind === active.kind;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected) elements.projectDocumentsBody.setAttribute('aria-labelledby', tab.id);
    }
    elements.projectDocumentsBody.hidden = !document;
    elements.projectDocumentsFooter.hidden = !document;
    elements.projectDocumentsNewTask.hidden = active.kind !== 'design';
    if (document) {
      elements.projectDocumentsBadge.textContent = statusLabels[document.status] || statusLabels.draft;
      elements.projectDocumentsBadge.dataset.status = document.status;
      elements.projectDocumentsRevision.textContent = [document.revision && `修订 ${document.revision.number}`, dateLabel(document.revision?.at)].filter(Boolean).join(' · ');
      elements.projectDocumentsName.textContent = document.title;
      elements.projectDocumentsDescription.textContent = document.description || '';
      elements.projectDocumentsPhase.textContent = phaseLabels[active.phase] ? `当前阶段 · ${phaseLabels[active.phase]}` : '';
      elements.projectDocumentsDownload.href = downloadUrl(document, document.revision);
      elements.projectDocumentsDownload.download = document.filename || '';
      renderReadiness(document);
      renderSections(document);
      renderHistory(document);
    }
    updateControls();
  }

  async function run(action, task) {
    const session = active;
    if (!session || session.pending) return;
    session.pending = action;
    session.notice = '';
    session.error = '';
    updateControls();
    try {
      await task(session);
    } catch (failure) {
      session.error = failure.message || '文档操作未完成，请重试。';
    } finally {
      session.pending = '';
      if (active === session) render();
    }
  }

  function load() {
    return run('load', async session => receiveDocuments(session, await request(endpoint(session))));
  }

  function select(kind) {
    if (!active || active.pending || active.kind === kind) return;
    active.kind = kind;
    active.notice = '';
    active.error = '';
    elements.projectDocumentsHistory.open = false;
    render();
    reader.scrollTop = 0;
    elements.projectDocumentsBody.scrollTop = 0;
  }

  elements.projectDocumentsOpen.addEventListener('click', () => {
    const project = currentProject();
    if (!project || dialog.open) return;
    if (!sessions.has(project.id)) sessions.set(project.id, { projectId: project.id, documents: [] });
    active = sessions.get(project.id);
    active.phase = viewedPhase(project);
    if (!active.pending) active.kind = stageDocuments[active.phase] || 'design';
    elements.projectDocumentsProject.textContent = project.title;
    elements.projectDocumentsHistory.open = false;
    dialog.showModal();
    render();
    if (!active.pending) void load();
  });
  elements.projectDocumentsTabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-document-kind]');
    if (tab) select(tab.dataset.documentKind);
  });
  elements.projectDocumentsTabs.addEventListener('keydown', event => {
    if (!active || active.pending || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = tabs.findIndex(tab => tab.dataset.documentKind === active.kind);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (current + tabs.length + (event.key === 'ArrowLeft' ? -1 : 1)) % tabs.length;
    event.preventDefault();
    select(tabs[next].dataset.documentKind);
    tabs[next].focus();
  });
  elements.projectDocumentsReload.addEventListener('click', load);
  elements.projectDocumentsSave.addEventListener('click', () => {
    const document = currentDocument();
    const draft = localDraft(document);
    if (!document || !draft?.edits.size || draft.baseRevisionId !== document.revision?.id) return;
    void run('save', async session => {
      const sections = Object.fromEntries(Array.from(draft.edits, ([id, edit]) => [id, edit.value]));
      const result = await request(endpoint(session, document.kind), 'POST', { sections, baseRevisionId: draft.baseRevisionId });
      receiveDocuments(session, result);
      localDrafts.delete(draftKey(session, document));
      session.notice = '补充已保存，可以核对当前修订。';
    });
  });
  elements.projectDocumentsConfirm.addEventListener('click', () => {
    const document = currentDocument();
    if (!document || elements.projectDocumentsConfirm.disabled) return;
    void run('confirm', async session => {
      const result = await request(endpoint(session, document.kind, 'confirm'), 'POST', { baseRevisionId: document.revision.id });
      receiveDocuments(session, result);
      session.notice = '当前修订已确认。';
    });
  });
  elements.projectDocumentsSuggest.addEventListener('click', () => {
    const document = currentDocument();
    const project = currentProject();
    const connection = project && selectedConnection(project);
    if (!document || !connection || elements.projectDocumentsSuggest.disabled) return;
    const draft = localDraft(document);
    const targets = document.sections.filter(section => section.editable &&
      !(draft?.edits.get(section.id)?.value ?? savedValue(section)).trim());
    void run('suggest', async session => {
      const result = await request(endpoint(session, document.kind, 'suggest'), 'POST', {
        connectionId: connection.id, baseRevisionId: document.revision.id, sectionIds: targets.map(section => section.id),
      });
      if (!result.sections || typeof result.sections !== 'object') throw new Error('AI 没有返回可核对的补充。');
      let generated = 0;
      for (const section of targets) {
        const value = result.sections[section.id];
        if (typeof value !== 'string' || !value.trim()) continue;
        const key = draftKey(session, document);
        const targetDraft = localDrafts.get(key) || { baseRevisionId: document.revision.id, edits: new Map() };
        targetDraft.edits.set(section.id, { value, original: savedValue(section) });
        localDrafts.set(key, targetDraft);
        generated++;
      }
      session.notice = generated ? `AI 已整理 ${generated} 个章节的补充草稿，请核对后保存。` : 'AI 没有补充这次选中的章节。';
    });
  });
}
