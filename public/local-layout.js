'use strict';

function initializeLocalLayout({ elements, currentProject, request, openLocalOperations, onProject }) {
  const dialog = elements.localLayoutDialog;
  const openButton = elements.localLayoutOpen;
  const icons = { directory: 'folder', file: 'draft', link: 'link', other: 'draft' };
  const labels = { 'create-directory': '新建文件夹', 'create-file': '新建文件', rename: '重命名', move: '移动' };
  const itemLabels = { directory: '文件夹', file: '文件', link: '链接', other: '其他' };
  const sizes = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
  let view;
  let dragged;

  dialog.innerHTML = `
    <header class="local-layout-header">
      <div class="local-layout-heading">
        <span class="local-layout-heading-icon"><svg class="icon" aria-hidden="true"><use href="#icon-folder"></use></svg></span>
        <div><h2 id="localLayoutTitle">本地项目</h2><p id="localLayoutProjectTitle"></p></div>
      </div>
      <form method="dialog"><button class="icon-button" type="submit" aria-label="关闭本地项目"><svg class="icon" aria-hidden="true"><use href="#icon-x"></use></svg></button></form>
    </header>
    <div class="local-layout-body">
      <div class="local-layout-root">
        <div class="local-layout-root-main"><span id="localLayoutRootKind">项目目录</span><code id="localLayoutRootPath"></code></div>
        <button id="localLayoutChangeRoot" type="button" class="button secondary" aria-expanded="false">更换目录</button>
      </div>
      <form id="localLayoutBindForm" class="local-layout-bind" hidden>
        <label for="localLayoutBindPath">电脑上的项目文件夹</label>
        <div class="local-layout-bind-controls">
          <input id="localLayoutBindPath" placeholder="例如 D:\\游戏项目\\足球" spellcheck="false" autocomplete="off" required>
          <button id="localLayoutBindSubmit" type="submit" class="button primary">连接此目录</button>
          <button id="localLayoutUseDefault" type="button" class="button secondary">使用工作台目录</button>
        </div>
        <p>连接后的文件列表直接读取电脑目录。调整文件结构时，先预览再写入。</p>
      </form>
      <p id="localLayoutFeedback" class="local-layout-feedback" role="status" aria-live="polite" hidden></p>
      <p id="localLayoutError" class="local-layout-error error-text" role="alert" hidden></p>
      <div id="localLayoutExplorer" class="local-layout-explorer" hidden>
        <nav class="local-layout-tree-panel" aria-label="目录树"><h3>目录</h3><div id="localLayoutTree" class="local-layout-tree"></div></nav>
        <section class="local-layout-list-panel" aria-label="当前目录">
          <header class="local-layout-list-header">
            <nav id="localLayoutCurrentPath" class="local-layout-crumbs" aria-label="当前目录路径"></nav>
            <div class="local-layout-actions">
              <button id="localLayoutNewFolder" type="button" class="button secondary">新建文件夹</button>
              <button id="localLayoutNewFile" type="button" class="button secondary">新建文件</button>
              <button id="localLayoutRefresh" type="button" class="button secondary">刷新</button>
            </div>
          </header>
          <div class="local-layout-list-head" aria-hidden="true"><span>名称</span><span>大小</span></div>
          <ul id="localLayoutEntries" class="local-layout-entries" aria-label="当前目录内容"></ul>
          <p id="localLayoutListingNote" class="local-layout-list-note" hidden></p>
        </section>
        <aside class="local-layout-inspector" aria-label="所选项目">
          <div class="local-layout-item-heading"><h3 id="localLayoutItemName" tabindex="-1"></h3><code id="localLayoutItemPath"></code></div>
          <p id="localLayoutItemMeta" class="local-layout-item-meta"></p>
          <div class="local-layout-actions">
            <button id="localLayoutRename" type="button" class="button secondary">重命名</button>
            <button id="localLayoutMove" type="button" class="button secondary">移动</button>
            <button id="localLayoutAskAI" type="button" class="button secondary" title="将此路径交给已经连接的 AI">交给 AI</button>
          </div>
          <div id="localLayoutFilePreview" class="local-layout-file-preview"></div>
        </aside>
      </div>
      <section id="localLayoutOperation" class="local-layout-operation" aria-labelledby="localLayoutOperationTitle" hidden>
        <header><h3 id="localLayoutOperationTitle" tabindex="-1"></h3><button id="localLayoutCancel" type="button" class="button secondary">取消</button></header>
        <form id="localLayoutOperationForm" class="local-layout-operation-form">
          <p id="localLayoutOperationLocation"></p>
          <div id="localLayoutNameField" class="local-layout-field"><label for="localLayoutOperationName">名称</label><input id="localLayoutOperationName" spellcheck="false" autocomplete="off"></div>
          <div id="localLayoutContentField" class="local-layout-field" hidden><label for="localLayoutOperationContent">初始内容（可选）</label><textarea id="localLayoutOperationContent" rows="2" spellcheck="false"></textarea></div>
          <div id="localLayoutDestinationField" class="local-layout-destination" hidden>
            <nav id="localLayoutDestinationPath" class="local-layout-crumbs" aria-label="移动目标路径"></nav>
            <ul id="localLayoutDestinations" aria-label="可选目标文件夹"></ul>
          </div>
          <div class="local-layout-operation-actions"><button id="localLayoutOperationPreview" type="submit" class="button primary">预览改动</button></div>
        </form>
        <div id="localLayoutConfirm" class="local-layout-confirm" hidden>
          <dl id="localLayoutChanges" class="local-layout-changes"></dl>
          <details id="localLayoutNewFilePreview" class="local-layout-new-file-preview" hidden><summary>查看初始内容</summary><pre id="localLayoutNewFilePreviewText" tabindex="0"></pre></details>
          <div class="local-layout-operation-actions"><button id="localLayoutRevise" type="button" class="button secondary">返回修改</button><button id="localLayoutApprove" type="button" class="button primary">应用到电脑</button></div>
        </div>
      </section>
    </div>`;

  const ui = Object.fromEntries([...dialog.querySelectorAll('[id]')].map(element => [element.id.slice('localLayout'.length), element]));
  const node = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  };

  function icon(name, className = 'icon small') {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', className);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', `#icon-${name}`);
    svg.append(use);
    return svg;
  }

  function rowButton(label, handler, className) {
    const button = node('button', className, label);
    button.type = 'button';
    if (handler) button.addEventListener('click', handler);
    return button;
  }

  const base = state => `/api/projects/${encodeURIComponent(state.id)}/local-layout`;
  const pathQuery = path => `?${new URLSearchParams({ path })}`;
  const parentPath = path => path.split('/').slice(0, -1).join('/');
  const lastPart = path => path.split('/').at(-1);
  const joinPath = (parent, name) => [parent, name].filter(Boolean).join('/');
  const displayPath = path => path || '项目根目录';
  const within = (path, ancestor) => path === ancestor || path.startsWith(`${ancestor}/`);

  function entryTarget() {
    const { listing, selected } = view;
    if (selected) return selected;
    if (!listing?.path) return null;
    return view.cache.get(parentPath(listing.path))?.entries.find(entry => entry.path === listing.path) ||
      { name: lastPart(listing.path), path: listing.path, kind: 'directory' };
  }

  function updateControls() {
    if (!view) return;
    const busy = Boolean(view.pending);
    dialog.setAttribute('aria-busy', String(busy));
    ui.Feedback.textContent = view.pending || view.feedback;
    ui.Feedback.hidden = !ui.Feedback.textContent;
    ui.Feedback.dataset.status = view.pending ? 'loading' : 'success';
    ui.Error.textContent = view.error;
    ui.Error.hidden = !view.error;
    ui.ChangeRoot.disabled = busy || Boolean(view.operation);
    ui.BindPath.disabled = busy;
    ui.BindSubmit.disabled = busy;
    ui.UseDefault.disabled = busy;
    ui.Tree.inert = busy || Boolean(view.operation);
    ui.CurrentPath.inert = ui.Entries.inert = ui.OperationForm.inert = busy;
    ui.CurrentPath.inert ||= Boolean(view.operation);
    ui.Entries.inert ||= Boolean(view.operation);
    for (const button of [ui.NewFolder, ui.NewFile, ui.Refresh, ui.Rename, ui.Move, ui.AskAI]) {
      button.disabled = busy || Boolean(view.operation);
    }
    ui.Cancel.disabled = ui.Approve.disabled = ui.Revise.disabled = busy;
  }

  async function perform(status, work) {
    if (!view || view.pending) return;
    const state = view;
    state.pending = status;
    state.error = '';
    state.feedback = '';
    updateControls();
    try {
      await work(state);
    } catch (error) {
      state.error = error.message;
      if (!state.listing) state.bindOpen = true;
    } finally {
      state.pending = '';
      if (view === state) render();
    }
  }

  async function browse(state, path) {
    const listing = await request(`${base(state)}${pathQuery(path)}`);
    state.cache.set(listing.path, listing);
    return listing;
  }

  function noteListing(state, listing) {
    state.listing = listing;
    const segments = listing.path ? listing.path.split('/') : [];
    for (let i = 0; i <= segments.length; i++) state.expanded.add(segments.slice(0, i).join('/'));
  }

  async function loadAncestors(state, path) {
    const parts = path ? path.split('/') : [];
    const parents = parts.map((_, index) => parts.slice(0, index).join('/'));
    const missing = parents.filter(ancestor => !state.cache.has(ancestor));
    await Promise.allSettled(missing.map(ancestor => browse(state, ancestor)));
  }

  function navigate(path, { clearCache = false, keepSelection = false } = {}) {
    if (view.operation) return;
    perform('正在读取电脑目录…', async state => {
      const listing = await browse(state, path);
      if (clearCache) state.cache = new Map([[listing.path, listing]]);
      noteListing(state, listing);
      await loadAncestors(state, listing.path);
      const previousPath = keepSelection && state.selected?.path;
      state.selected = listing.entries.find(entry => entry.path === previousPath) || null;
      state.file = null;
      if (state.selected?.kind === 'file') state.file = await request(`${base(state)}/file${pathQuery(previousPath)}`);
    });
  }

  function selectEntry(entry) {
    if (view.pending || view.operation) return;
    if (entry.kind === 'directory') return navigate(entry.path);
    view.selected = entry;
    view.file = null;
    view.feedback = view.error = '';
    render();
    const focus = () => {
      if (!dialog.open || view.selected?.path !== entry.path) return;
      if (matchMedia('(max-width: 850px)').matches) return ui.ItemName.focus();
      [...ui.Entries.querySelectorAll('[data-layout-path]')].find(item => item.dataset.layoutPath === entry.path)?.focus();
    };
    if (entry.kind !== 'file') return focus();
    return perform('正在读取文件预览…', async state => {
      state.file = await request(`${base(state)}/file${pathQuery(entry.path)}`);
    }).then(focus);
  }

  function expand(path) {
    if (view.pending || view.operation) return;
    const focus = () => {
      if (dialog.open) [...ui.Tree.querySelectorAll('[data-tree-toggle]')].find(item => item.dataset.treeToggle === path)?.focus();
    };
    if (view.expanded.delete(path)) {
      renderTree();
      return focus();
    }
    if (view.cache.has(path)) {
      view.expanded.add(path);
      renderTree();
      return focus();
    }
    perform('正在展开文件夹…', async state => {
      await browse(state, path);
      state.expanded.add(path);
    }).then(focus);
  }

  function breadcrumbs(container, path, action) {
    const segments = path ? path.split('/') : [];
    const items = ['项目根目录', ...segments];
    const list = node('ol');
    for (let i = 0; i < items.length; i++) {
      const item = node('li');
      const anchor = segments.slice(0, i).join('/');
      if (i === items.length - 1) {
        const current = node('span', '', items[i]);
        current.setAttribute('aria-current', 'location');
        item.append(current);
      } else {
        item.append(rowButton(items[i], () => action(anchor)));
      }
      list.append(item);
    }
    container.replaceChildren(list);
  }

  function bindDrop(button, path) {
    button.addEventListener('dragover', event => {
      if (!dragged || dragged.state !== view || view.pending || view.operation || parentPath(dragged.entry.path) === path || within(path, dragged.entry.path)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      button.dataset.drop = 'true';
    });
    button.addEventListener('dragleave', () => delete button.dataset.drop);
    button.addEventListener('drop', event => {
      delete button.dataset.drop;
      if (!dragged || dragged.state !== view || view.pending || view.operation || parentPath(dragged.entry.path) === path || within(path, dragged.entry.path)) return;
      event.preventDefault();
      const entry = dragged.entry;
      dragged = null;
      startOperation('move', entry, path);
    });
  }

  function treeBranch(name, path) {
    const item = node('li');
    const group = node('div', 'local-layout-tree-row');
    const expanded = view.expanded.has(path);
    const twist = rowButton(expanded ? '▾' : '▸', () => expand(path), 'local-layout-tree-toggle');
    twist.dataset.treeToggle = path;
    twist.setAttribute('aria-label', `${expanded ? '折叠' : '展开'} ${name}`);
    twist.setAttribute('aria-expanded', String(expanded));
    const button = rowButton('', () => navigate(path), 'local-layout-tree-button');
    button.dataset.layoutPath = path;
    if (view.listing.path === path) button.setAttribute('aria-current', 'location');
    button.append(icon('folder'), node('span', '', name));
    bindDrop(button, path);
    group.append(twist, button);
    item.append(group);
    if (expanded) {
      const folders = view.cache.get(path)?.entries.filter(entry => entry.kind === 'directory') || [];
      if (folders.length) {
        const children = node('ul');
        children.append(...folders.map(entry => treeBranch(entry.name, entry.path)));
        item.append(children);
      }
    }
    return item;
  }

  function renderTree() {
    const tree = node('ul');
    tree.append(treeBranch('项目根目录', ''));
    ui.Tree.replaceChildren(tree);
  }

  function byteLabel(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${sizes.format(bytes / 1024)} KB`;
    return `${sizes.format(bytes / (1024 * 1024))} MB`;
  }

  function renderEntries() {
    const { listing, selected } = view;
    ui.Entries.replaceChildren(...listing.entries.map(entry => {
      const item = node('li');
      const button = rowButton('', () => selectEntry(entry), 'local-layout-entry');
      button.dataset.layoutPath = entry.path;
      button.dataset.kind = entry.kind;
      button.title = entry.path;
      if (entry.kind !== 'directory') button.setAttribute('aria-pressed', String(selected?.path === entry.path));
      if (entry.kind === 'file' || entry.kind === 'directory') {
        button.draggable = true;
        button.addEventListener('dragstart', event => {
          if (view.pending || view.operation) return event.preventDefault();
          dragged = { state: view, entry };
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', entry.name);
        });
        button.addEventListener('dragend', () => { dragged = null; });
      }
      const name = node('span', 'local-layout-entry-name');
      name.append(icon(icons[entry.kind] || 'draft'), node('span', '', entry.name));
      const detail = node('span', 'local-layout-entry-detail', entry.kind === 'file' ? byteLabel(entry.size) : (entry.kind === 'directory' ? '' : itemLabels[entry.kind]));
      if (entry.kind === 'directory') {
        detail.append(icon('arrow-right'));
        bindDrop(button, entry.path);
      }
      button.append(name, detail);
      item.append(button);
      return item;
    }));
    const note = listing.truncated ? '此目录只显示部分项目。可以缩小到所需的子目录后继续浏览。' : !listing.entries.length
      ? (listing.exists === false ? '工作台目录还没有文件。新建文件或文件夹后会显示在这里。' : '此文件夹为空。') : '';
    ui.ListingNote.textContent = note;
    ui.ListingNote.hidden = !note;
  }

  function renderInspector() {
    const entry = entryTarget();
    const edit = ['file', 'directory'].includes(entry?.kind);
    ui.ItemName.textContent = entry?.name || '项目根目录';
    ui.ItemPath.textContent = entry?.path || view.listing.root;
    ui.ItemMeta.textContent = entry ? [itemLabels[entry.kind], entry.kind === 'file' && byteLabel(entry.size)].filter(Boolean).join(' · ') : '文件夹';
    ui.Rename.hidden = ui.Move.hidden = !edit;
    ui.AskAI.hidden = typeof openLocalOperations !== 'function' || (entry && !edit);
    const focusPath = aiFocusPath();
    ui.AskAI.textContent = focusPath ? '交给 AI' : '让 AI 制定方案';
    ui.AskAI.title = focusPath ? '将这个文件交给 AI，核对方案后再执行' : '打开项目的 AI 本地操作';
    const { preview } = view.file || {};
    let content;
    if (preview?.kind === 'text') {
      content = node('pre', '', preview.text || '此文件没有内容。');
      content.tabIndex = 0;
      content.setAttribute('aria-label', '文本预览');
    } else if (preview?.kind === 'image' && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(preview.dataUrl)) {
      content = node('img');
      content.src = preview.dataUrl;
      content.alt = entry.name;
    } else if (preview?.reason) {
      content = node('p', '', preview.reason);
    } else if (entry?.kind === 'link') {
      content = node('p', '', '此链接的目标仍由电脑上的文件管理器管理。');
    } else if ((!entry || entry.kind === 'directory') && !view.operation) {
      content = node('p', '', '选择文件可查看内容，打开文件夹可继续浏览目录。');
    }
    ui.FilePreview.replaceChildren(...(content ? [content] : []));
    ui.FilePreview.hidden = !content;
  }

  function aiFocusPath() {
    return view.file?.aiFocusable ? view.file.entry.path : '';
  }

  async function browseDestination(path) {
    if (!view.operation || view.operation.action !== 'move') return;
    perform('正在读取目标文件夹…', async state => {
      state.operation.folder = await browse(state, path);
    });
  }

  function renderOperation() {
    const operation = view.operation;
    ui.Operation.hidden = !operation;
    if (!operation) return;
    const { action, entry, folder, plan } = operation;
    const move = action === 'move';
    const create = action.startsWith('create-');
    ui.OperationTitle.textContent = plan ? `确认${labels[action]}` : labels[action];
    ui.OperationForm.hidden = Boolean(plan);
    ui.Confirm.hidden = !plan;
    ui.NameField.hidden = move;
    ui.OperationName.required = !move;
    ui.ContentField.hidden = action !== 'create-file';
    ui.DestinationField.hidden = !move;
    ui.OperationLocation.textContent = create ? `所在文件夹 ${displayPath(operation.parent)}` : `所选项目 ${entry.path}`;
    ui.OperationPreview.textContent = move ? '预览移动到此处' : '预览改动';
    ui.OperationPreview.disabled = move && (!folder || entry.path === joinPath(folder.path, entry.name) || within(folder.path, entry.path));
    if (move && folder) {
      breadcrumbs(ui.DestinationPath, folder.path, browseDestination);
      const folders = folder.entries.filter(item => item.kind === 'directory' && !within(item.path, entry.path));
      ui.Destinations.replaceChildren(...folders.map(item => {
        const row = node('li');
        const button = rowButton('', () => browseDestination(item.path), 'local-layout-destination-button');
        button.dataset.layoutPath = item.path;
        button.append(icon('folder'), node('span', '', item.name), icon('arrow-right'));
        row.append(button);
        return row;
      }));
      if (!folders.length) ui.Destinations.append(node('li', 'local-layout-destination-empty', '没有可继续打开的文件夹。'));
    }
    if (plan) {
      const changes = [...(plan.path ? [['原位置', plan.path]] : []), ['写入位置', plan.destination]];
      ui.Changes.replaceChildren(...changes.map(([label, value]) => {
        const row = node('div');
        row.append(node('dt', '', label), node('dd', '', value));
        return row;
      }));
      ui.NewFilePreview.hidden = !operation.content;
      ui.NewFilePreviewText.textContent = operation.content || '';
    }
  }

  function render() {
    ui.ProjectTitle.textContent = view.title;
    ui.RootPath.textContent = view.listing?.root || view.boundPath || '正在读取项目目录';
    ui.RootPath.title = ui.RootPath.textContent;
    const bound = view.listing?.bound ?? Boolean(view.boundPath);
    ui.RootKind.textContent = bound ? '已连接的电脑目录' : '工作台目录';
    ui.ChangeRoot.textContent = bound ? '更换目录' : '连接电脑目录';
    ui.UseDefault.hidden = !bound;
    ui.ChangeRoot.setAttribute('aria-expanded', String(view.bindOpen));
    ui.BindForm.hidden = !view.bindOpen;
    ui.Explorer.hidden = !view.listing;
    if (view.listing) {
      renderTree();
      breadcrumbs(ui.CurrentPath, view.listing.path, navigate);
      renderEntries();
      renderInspector();
    }
    renderOperation();
    updateControls();
  }

  function focusOperation() {
    ui.Operation.scrollIntoView({ block: 'nearest' });
    const target = view.operation.action === 'move' ? ui.OperationTitle : ui.OperationName;
    target.focus({ preventScroll: true });
    if (target === ui.OperationName) target.select();
  }

  async function previewOperation(state) {
    const operation = state.operation;
    const { action, entry, parent, folder } = operation;
    const name = action === 'move' ? entry.name : ui.OperationName.value.trim();
    const destination = joinPath(action === 'move' ? folder.path : parent, name);
    const content = action === 'create-file' ? ui.OperationContent.value : '';
    const { plan } = await request(`${base(state)}/plan`, 'POST', {
      action, destination, ...(entry && { path: entry.path }), ...(action === 'create-file' && { content }),
    });
    operation.content = content;
    ui.NewFilePreview.open = false;
    operation.plan = plan;
  }

  function startOperation(action, entry, dropPath) {
    if (view.pending || view.operation) return;
    const move = action === 'move';
    view.feedback = view.error = '';
    view.operation = { action, entry, parent: entry ? parentPath(entry.path) : view.listing.path };
    ui.OperationName.value = action === 'rename' ? entry.name : '';
    ui.OperationContent.value = '';
    render();
    if (dropPath !== undefined) {
      return perform('正在核对移动位置…', async state => {
        state.operation.folder = state.cache.get(dropPath) || await browse(state, dropPath);
        await previewOperation(state);
      }).then(() => {
        if (dialog.open && view.operation?.plan) {
          ui.Operation.scrollIntoView({ block: 'nearest' });
          ui.Approve.focus({ preventScroll: true });
        }
      });
    }
    if (move) browseDestination(parentPath(entry.path));
    focusOperation();
  }

  function bind(path) {
    perform('正在连接电脑目录…', async state => {
      const { project, listing } = await request(`${base(state)}/bind`, 'POST', { path });
      state.cache = new Map([[listing.path, listing]]);
      state.expanded = new Set(['']);
      state.selected = state.file = state.operation = null;
      state.boundPath = project?.localWorkspace?.path;
      state.bindOpen = false;
      noteListing(state, listing);
      state.feedback = `已打开 ${listing.root}`;
      if (project) onProject?.(project);
    }).then(() => {
      if (dialog.open && !view.bindOpen) ui.ChangeRoot.focus();
    });
  }

  function open() {
    const project = currentProject();
    if (!project || dialog.open) return;
    view = { id: project.id, title: project.title, boundPath: project.localWorkspace?.path, pending: '',
      error: '', feedback: '', cache: new Map(), expanded: new Set(['']) };
    dragged = null;
    ui.BindPath.value = view.boundPath || '';
    render();
    dialog.showModal();
    navigate('');
  }

  openButton.addEventListener('click', open);
  ui.ChangeRoot.addEventListener('click', () => {
    view.bindOpen = !view.bindOpen;
    if (view.bindOpen) ui.BindPath.value = view.boundPath || '';
    render();
    if (view.bindOpen) ui.BindPath.focus();
  });
  ui.BindForm.addEventListener('submit', event => {
    event.preventDefault();
    const path = ui.BindPath.value.trim();
    if (path) bind(path);
  });
  ui.UseDefault.addEventListener('click', () => bind(''));
  ui.Refresh.addEventListener('click', () => navigate(view.listing.path, { clearCache: true, keepSelection: true }));
  ui.NewFolder.addEventListener('click', () => startOperation('create-directory'));
  ui.NewFile.addEventListener('click', () => startOperation('create-file'));
  ui.Rename.addEventListener('click', () => startOperation('rename', entryTarget()));
  ui.Move.addEventListener('click', () => startOperation('move', entryTarget()));
  ui.AskAI.addEventListener('click', () => {
    const path = aiFocusPath();
    dialog.close();
    openLocalOperations?.(path);
  });
  ui.Cancel.addEventListener('click', () => {
    view.operation = null;
    view.feedback = view.error = '';
    render();
    ui.NewFolder.focus();
  });
  ui.Revise.addEventListener('click', () => {
    view.operation.plan = null;
    view.error = '';
    render();
    focusOperation();
  });
  ui.OperationForm.addEventListener('submit', event => {
    event.preventDefault();
    perform('正在检查改动…', previewOperation).then(() => {
      if (dialog.open && view.operation?.plan) ui.Approve.focus();
    });
  });
  ui.Approve.addEventListener('click', () => {
    let destination;
    perform('正在修改电脑上的项目…', async state => {
      let result;
      try {
        result = await request(`${base(state)}/apply`, 'POST', { planId: state.operation.plan.id });
      } catch (error) {
        state.operation.plan = null;
        throw error;
      }
      const { change, listing, warning, documentWarning } = result;
      state.operation = null;
      state.selected = state.file = null;
      destination = change.destination;
      state.feedback = [`${labels[change.action]}完成 · ${destination}`, warning, documentWarning].filter(Boolean).join('。');
      if (!listing) return;
      state.cache = new Map([[listing.path, listing]]);
      state.expanded = new Set(['']);
      noteListing(state, listing);
      state.selected = listing.entries.find(entry => entry.path === destination && entry.kind === 'file') || null;
      await loadAncestors(state, listing.path);
      if (state.selected) {
        state.file = await request(`${base(state)}/file${pathQuery(state.selected.path)}`).catch(() => ({
          preview: { kind: 'none', reason: '暂时无法读取预览，请刷新后再打开。' },
        }));
      }
    }).then(() => {
      if (!dialog.open) return;
      if (view.operation && !view.operation.plan) return focusOperation();
      const row = [...ui.Entries.querySelectorAll('[data-layout-path]')].find(item => item.dataset.layoutPath === destination);
      (row || ui.Refresh).focus();
    });
  });
  dialog.addEventListener('cancel', event => {
    if (view?.pending) event.preventDefault();
  });
}
