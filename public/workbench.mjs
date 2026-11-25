const pages = { captures: '数据获取队列', pushes: '推送记录', definitions: '问题定义' };
const coverageLabels = { covered: '抓取完成', missing: '漏抓', partial: '未抓完整', error: '抓取失败' };
const taskLabels = { queued: '待执行', running: '执行中', done: '已完成', failed: '执行失败' };
const processingLabels = { pending: '待处理', running: '处理中', done: '已处理', failed: '处理失败', not_selected: '未选入' };
const formatNumber = new Intl.NumberFormat('zh-CN');
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const localTime = (seconds) => new Date((seconds + 8 * 3600) * 1000).toISOString();
const localDate = (seconds = Date.now() / 1000) => localTime(seconds).slice(0, 10);
const clock = (seconds) => localTime(seconds).slice(11, 16);
const dateTime = (seconds) => `${localDate(seconds)} ${clock(seconds)}`;
const windowTime = (start, end) => `${clock(start)}–${clock(end)}`;
const count = (value) => formatNumber.format(value);
const dateHref = (date) => '#captures/' + date;
const batchHref = (start) => '#captures/batch/' + start;
const empty = (message) => `<div class="empty">${escape(message)}</div>`;
const pill = (label, kind = '') => `<span class="pill ${kind}">${escape(label)}</span>`;

function readRoute() {
  const [page, segment, start] = location.hash.slice(1).split('/');
  if (page === 'pushes' || page === 'definitions') return { page };
  if (page === 'captures' && segment === 'batch' && /^\d{1,12}$/.test(start || '')) {
    return { page: 'batch', start: Number(start), day: localDate(Number(start)) };
  }
  const day = /^\d{4}-\d{2}-\d{2}$/.test(segment || '') ? segment : localDate();
  return { page: 'captures', day };
}

async function api(path, query, body) {
  const url = '/api/workbench/' + path + (query ? '?' + new URLSearchParams(query) : '');
  const response = await fetch(url, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '读取工作台失败。');
  return data;
}

function capturesView(view) {
  const { windows, latestDate } = view.data;
  const content = windows.length ? `<div class="table-scroll"><table class="wb-table wb-captures">
    <thead><tr><th scope="col">时间窗口</th><th scope="col">新增条数</th><th scope="col">抓取状态</th><th scope="col">操作</th></tr></thead>
    <tbody>${windows.map((row) => {
      const covered = row.coverage === 'covered';
      const hasCapture = row.coverage !== 'missing';
      const requested = ['queued', 'running'].includes(row.request_status);
      const range = escape(windowTime(row.start, row.end));
      return `<tr><th scope="row">${hasCapture ? `<a class="wb-link" href="${batchHref(row.start)}">${range}</a>` : range}</th>
        <td>${hasCapture ? count(row.count) : '—'}</td>
        <td>${pill(coverageLabels[row.coverage], covered ? 'tag-green' : 'tag-warn')}</td>
        <td class="wb-row-actions">${hasCapture ? `<a class="button text-button" href="${batchHref(row.start)}" aria-label="查看 ${range} 抓取详情">查看详情</a>` : ''}
          ${!covered && (requested ? pill('补拉' + taskLabels[row.request_status]) :
            `<button class="button secondary" data-action="backfill" data-start="${row.start}" aria-label="生成 ${range} 补拉任务">生成补拉任务</button>`)}</td></tr>`;
    }).join('')}</tbody></table></div>` : empty('所选日期没有抓取记录。');
  return `<div class="page-heading wb-heading"><h1>${pages.captures}</h1>
    <div class="wb-tools"><label for="capture-date">抓取日期 <span>UTC+8</span></label>
      <input id="capture-date" type="date" value="${escape(view.day)}" max="${localDate()}">
      ${!windows.length && latestDate && latestDate !== view.day ? `<a class="button secondary" href="${dateHref(latestDate)}">最近有记录的日期</a>` : ''}</div></div>
    <section class="card" aria-label="抓取记录">${content}</section>`;
}

function processingStatus(receipt) {
  if (!receipt) return '未记录';
  const label = processingLabels[receipt.status] || '未记录';
  return escape(label + (receipt.api ? '（API）' : ''));
}

function pager(data) {
  const pages = Math.ceil(data.total / data.pageSize);
  if (pages < 2) return '';
  return `<div class="wb-pager"><span>第 ${data.page + 1} / ${pages} 页</span>
    <button class="button secondary" data-action="page" data-page="${data.page - 1}" ${data.page === 0 ? 'disabled' : ''}>上一页</button>
    <button class="button secondary" data-action="page" data-page="${data.page + 1}" ${data.page + 1 >= pages ? 'disabled' : ''}>下一页</button></div>`;
}

function batchView(view) {
  const data = view.data;
  const content = data.rows.length ? `<div class="table-scroll"><table class="wb-table wb-records">
    <thead><tr><th scope="col"><span class="sr-only">选择</span></th><th scope="col">原始 VOC</th><th scope="col">平台标签</th>
      <th scope="col">识别结果</th><th scope="col">Python</th><th scope="col">Hermes</th></tr></thead>
    <tbody>${data.rows.map((row) => `<tr>
      <td><input type="checkbox" data-record="${escape(row.id)}" aria-label="选择 ${escape(row.id)}"></td>
      <td><details class="wb-record"><summary>${escape(row.title || '无标题')}</summary>
        <div class="wb-original">${escape(row.text || '无原文')}</div></details>
        <small>${escape(row.id)}${row.channel ? ' · ' + escape(row.channel) : ''}</small></td>
      <td><div class="pills">${row.tags.map((tag) => pill(tag)).join('') || '—'}</div></td>
      <td><div class="pills">${row.labels.map((tag) => pill(tag, 'tag-green')).join('') || '—'}</div></td>
      <td>${processingStatus(row.processing.python)}</td><td>${processingStatus(row.processing.hermes)}</td></tr>`).join('')}</tbody>
    </table></div>` : empty('当前筛选没有 VOC 记录。');
  return `<a class="wb-back wb-link" href="${dateHref(view.day)}">← 返回数据获取队列</a>
    <div class="page-heading wb-heading"><div><h1>抓取详情</h1><p>${escape(`${view.day} · ${windowTime(data.start, data.end)} · ${count(data.count)} 条新增`)}</p></div>
      <button class="button secondary" data-action="refresh">刷新结果</button></div>
    <section class="card" aria-label="本批 VOC">
      <div class="wb-batch-tools"><div class="wb-tools"><label for="batch-tag">按标签筛选</label>
        <select id="batch-tag"><option value="">全部标签</option>${data.tags.map((tag) =>
          `<option value="${escape(tag)}" ${view.tag === tag ? 'selected' : ''}>${escape(tag)}</option>`).join('')}</select>
        <span>${count(data.total)} 条</span></div>
        <div class="wb-tools"><span id="selection-count" aria-live="polite"></span>
          <button class="button text-button" data-action="select-all" ${!data.total ? 'disabled' : ''}>全选筛选结果</button>
          <button class="button text-button" data-action="clear">清空</button>
          <button class="button primary" data-action="reprocess" disabled>交给 AI 重新处理</button></div></div>
      ${content}${pager(data)}
      ${data.request ? `<div class="wb-request" role="status">重新处理任务 #${data.request.id} · ${count(data.request.count)} 条 · ${escape(taskLabels[data.request.status])}</div>` : ''}
    </section>`;
}

function pushView({ data }) {
  const content = data.rows.length ? `<div class="table-scroll"><table class="wb-table wb-pushes">
    <thead><tr><th scope="col">类型</th><th scope="col">所属周期</th><th scope="col">写入时间</th><th scope="col">写入结果</th></tr></thead>
    <tbody>${data.rows.map((row) => {
      const weekly = row.kind === 'weekly';
      const period = weekly ? `${localDate(row.period_start)} 至 ${localDate(row.period_end - 1)}`
        : `${localDate(row.period_start)} ${windowTime(row.period_start, row.period_end)}`;
      return `<tr><th scope="row">${weekly ? '每周周报' : '15 分钟推送'}</th><td>${escape(period)}</td>
        <td>${escape(dateTime(row.written_at))}</td><td>${row.status === 'success' ? pill('已写入飞书', 'tag-green') : pill('写入失败', 'tag-warn')}</td></tr>`;
    }).join('')}</tbody></table></div>` : empty('暂无飞书写入记录。');
  return `<div class="page-heading wb-heading"><h1>${pages.pushes}</h1></div>
    <section class="card" aria-label="飞书写入记录">${content}${pager(data)}</section>`;
}

function definitionsView({ data }) {
  const content = data.rules.length ? `<div class="table-scroll"><table class="wb-table wb-definitions">
    <thead><tr><th scope="col">目标标签</th><th scope="col">定义</th></tr></thead>
    <tbody>${data.rules.map(({ label, description }) => `<tr><th scope="row">${escape(label)}</th>
      <td>${escape(description)}</td></tr>`).join('')}</tbody></table></div>` : empty('暂无问题定义。');
  return `<div class="page-heading wb-heading"><h1>${pages.definitions}</h1></div>
    <section class="card" aria-label="目标标签定义">${content}</section>`;
}

function startWorkbench() {
  const main = document.getElementById('main');
  const sidebar = document.getElementById('sidebar');
  const topbar = document.getElementById('topbar');
  const toast = document.getElementById('toast');
  const renderers = { captures: capturesView, batch: batchView, pushes: pushView, definitions: definitionsView };
  let current;
  let toastTimer;

  function notify(message, error = false) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 6000);
  }

  function chrome(view) {
    const page = view.page === 'batch' ? 'captures' : view.page;
    sidebar.innerHTML = `<a class="brand" href="#captures"><span class="brand-mark" aria-hidden="true">V</span><strong>VOC 工作台</strong></a>
      <nav class="navigation" aria-label="主要页面">${Object.entries(pages).map(([id, label]) =>
        `<a href="#${id}" ${id === page ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
    topbar.innerHTML = `<div class="breadcrumb"><span>工作台</span><span aria-hidden="true">/</span>
      <strong>${pages[page]}</strong>${view.page === 'batch' ? '<span aria-hidden="true">/</span>抓取详情' : ''}</div>`;
  }

  function selectionCount(view) {
    return view.all ? Math.max(0, view.data.total - view.excluded.size) : view.selected.size;
  }

  function updateSelection(view) {
    const n = selectionCount(view);
    const busy = view.loading || view.submitting;
    for (const box of main.querySelectorAll('[data-record]')) {
      box.checked = view.all ? !view.excluded.has(box.dataset.record) : view.selected.has(box.dataset.record);
      box.disabled = busy;
    }
    main.querySelector('#selection-count').textContent = `已选 ${count(n)} 条`;
    main.querySelector('[data-action="select-all"]').disabled = !view.data.total || busy;
    main.querySelector('[data-action="clear"]').disabled = !n || busy;
    main.querySelector('[data-action="reprocess"]').disabled = !n || busy;
  }

  function clearSelection(view) {
    view.all = false;
    view.selected.clear();
    view.excluded.clear();
  }

  async function refresh(view, { focus } = {}) {
    const serial = ++view.serial;
    view.loading = true;
    main.setAttribute('aria-busy', 'true');
    if (!view.data) main.innerHTML = '<div class="loading">正在读取 VOC 记录…</div>';
    else if (view.page === 'batch') updateSelection(view);
    try {
      let result;
      if (view.page === 'captures') result = await api('day', { date: view.day });
      else if (view.page === 'batch') result = await api('batch', { start: view.start, page: view.offset, tag: view.tag });
      else if (view.page === 'pushes') result = await api('pushes', { page: view.offset });
      else result = await api('definitions');
      if (current !== view || serial !== view.serial) return;
      view.loading = false;
      view.data = result;
      if (result.page !== undefined) view.offset = result.page;
      main.innerHTML = renderers[view.page](view);
      if (view.page === 'batch') updateSelection(view);
      if (focus) main.querySelector(focus)?.focus();
    } catch (error) {
      if (current !== view || serial !== view.serial) return;
      view.loading = false;
      view.data = null;
      main.innerHTML = `<section class="card wb-load-error"><p role="alert">${escape(error.message)}</p>
        <button class="button secondary" data-action="retry">重新读取</button></section>`;
    } finally {
      if (current === view && serial === view.serial) main.removeAttribute('aria-busy');
    }
  }

  function navigate() {
    current = { ...readRoute(), offset: 0, tag: '', all: false, selected: new Set(), excluded: new Set(), serial: 0 };
    chrome(current);
    window.scrollTo(0, 0);
    void refresh(current);
  }

  async function submit(view, button, payload) {
    if (view.submitting) return;
    view.submitting = true;
    button.disabled = true;
    if (view.page === 'batch') updateSelection(view);
    try {
      const task = await api('requests', null, payload);
      if (current !== view) return;
      if (payload.kind === 'reprocess') clearSelection(view);
      const label = payload.kind === 'reprocess' ? '重新处理' : '补拉';
      notify(`${label}任务 #${task.id} · ${taskLabels[task.status]}`);
      await refresh(view);
    } catch (error) {
      if (current === view) notify(error.message, true);
    } finally {
      view.submitting = false;
      if (current === view && view.page === 'batch' && view.data) updateSelection(view);
      if (view.page === 'captures' && button.isConnected) button.disabled = false;
    }
  }

  main.addEventListener('change', (event) => {
    const input = event.target;
    if (input.id === 'capture-date' && input.value && input.checkValidity()) location.hash = dateHref(input.value);
    if (input.id === 'batch-tag') {
      current.tag = input.value;
      current.offset = 0;
      clearSelection(current);
      updateSelection(current);
      void refresh(current, { focus: '#batch-tag' });
    }
    if (input.dataset.record !== undefined) {
      const set = current.all ? current.excluded : current.selected;
      if (input.checked !== current.all) set.add(input.dataset.record);
      else set.delete(input.dataset.record);
      updateSelection(current);
    }
  });

  main.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button || button.disabled) return;
    const view = current;
    const { action } = button.dataset;
    if (view.loading || view.submitting) return;
    if (action === 'retry') void refresh(view);
    if (action === 'refresh') {
      clearSelection(view);
      void refresh(view, { focus: '[data-action="refresh"]' });
    }
    if (action === 'page') {
      view.offset = Number(button.dataset.page);
      void refresh(view, { focus: '.wb-pager button:not(:disabled)' });
    }
    if (action === 'backfill') void submit(view, button, { kind: 'backfill', start: Number(button.dataset.start) });
    if (action === 'select-all' || action === 'clear') {
      clearSelection(view);
      view.all = action === 'select-all';
      updateSelection(view);
    }
    if (action === 'reprocess') {
      const selection = view.all ? { all: true, tag: view.data.tag, excluded: [...view.excluded], count: selectionCount(view) }
        : { ids: [...view.selected] };
      void submit(view, button, { kind: 'reprocess', start: view.start, ...selection });
    }
  });
  window.addEventListener('hashchange', navigate);
  navigate();
}

if (/^\/legacy\/?$/.test(location.pathname)) await import('./app.mjs');
else startWorkbench();
