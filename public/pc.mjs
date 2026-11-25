const html = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const num = (number) => new Intl.NumberFormat('zh-CN').format(number);
const time = (timestamp, includeDay = false) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  ...(includeDay ? { month: '2-digit', day: '2-digit' } : {}),
}).format(timestamp * 1000);
const coverageLabels = { covered: '已覆盖', missing: '缺口', partial: '分页待续', error: '采集失败' };
const processLabels = { done: '已完成', resume: '可续跑', running: '处理中', partial: '部分完成', queued: '待处理', waiting: '等待采集' };
const stageLabels = { verify: '标签复核', discover: '漏识别补提' };
const attemptLabels = { running: '处理中', done: '已完成', error: '失败', interrupted: '中断' };
const engines = { api: 'Python API', hermes: 'Hermes 非交互' };
const scopeLabels = { all: '全部数据', attention: '候选与补提', results: '有结果', pending: '待处理', skipped: '未入结果' };
const tabs = { result: '处理结果', raw: '原始数据', input: '模型输入', output: '模型输出' };
const text = (tag, cls, value) => `<${tag} class="${cls}">${html(value)}</${tag}>`;
const chip = (value, type = 'neutral') => text('span', 'pc-chip ' + type, value);
const button = (label, action, value = '', style = 'secondary', disabled = false) =>
  `<button class="button ${style}" data-pc="${action}" data-value="${html(value)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const code = (value) => `<pre class="pc-json">${html(typeof value === 'string' ? value : JSON.stringify(value, null, 2))}</pre>`;

let container;
let timer;
let serial = 0;
let summary;
let detail;
let trace;
let sourcePage;
let scope = 'all';
let offset = 0;
let page = 0;
let selectedWindow;
let selectedCase;
let attemptId;
let tab = 'result';
let engine = 'api';
let notice = '';
let failed = false;
const workersStarting = new Set();

async function request(name, query, body) {
  const url = '/api/pc/' + name + (query ? '?' + new URLSearchParams(query) : '');
  const response = await fetch(url, body ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '本地处理台请求失败。');
  return data;
}

async function refresh(force = false, background = false) {
  if (!container?.isConnected) return;
  const current = ++serial;
  try {
    const next = await request('state', { offset });
    if (current !== serial || !container?.isConnected) return;
    if (!force && JSON.stringify(next) === JSON.stringify(summary)) return;
    offset = next.offset;
    const selected = next.windows.find(({ start }) => start === selectedWindow) ?? next.windows[0];
    if (selected?.start !== selectedWindow) {
      selectedWindow = selected?.start;
      selectedCase = undefined;
      page = 0;
    }
    const more = selected
      ? await request('window', { start: selected.start, scope, page })
      : null;
    if (current !== serial || !container?.isConnected) return;
    const chosen = more?.rows.find(({ id }) => id === selectedCase) ?? more?.rows[0];
    if (chosen?.id !== selectedCase) {
      selectedCase = chosen?.id;
      attemptId = undefined;
      sourcePage = undefined;
    }
    const incoming = chosen ? await request('case', { id: chosen.id }) : null;
    if (current !== serial || !container?.isConnected) return;
    summary = next;
    detail = more;
    if (detail) page = detail.page;
    trace = incoming;
    render();
  } catch (error) {
    if (current !== serial || !container?.isConnected) return;
    if (background && summary) return;
    notice = error.message;
    failed = true;
    render();
  }
}

function topActions() {
  const running = summary.workers.process.running || workersStarting.has('process');
  const collecting = summary.workers.collect.running || workersStarting.has('collect');
  return `<div class="pc-actions">
    ${button(collecting ? '正在补拉…' : '扫描并补拉', 'collect', '', 'secondary', collecting)}
    <select aria-label="处理方式" data-pc-field="engine">${Object.entries(engines).map(([id, label]) =>
      `<option value="${id}" ${engine === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
    ${button(running ? '正在处理…' : '处理待办', 'process', '', 'primary', running)}
  </div>`;
}

function timeline() {
  const newCount = [...summary.windows].reverse().find((window) => window.coverage === 'covered' && window.recorded);
  const stats = [
    ['窗口覆盖', `${num(summary.covered)} / ${num(summary.expected)}`, `缺口或未拉完 ${num(summary.expected - summary.covered)} 个`],
    ['原始数据已落盘', num(summary.recorded), newCount ? `本页最近有数据的窗口 +${num(newCount.recorded)}` : '按来源 ID 去重'],
    ['已经打上问题标签', num(summary.labels), '含来源标签复核和漏识别补提'],
  ];
  return `<section class="card pc-coverage">
    <div class="section-head"><div><h2>15 分钟覆盖记录</h2><p>${time(summary.start, true)} 至 ${time(summary.end, true)} · UTC+8</p></div>
      <div class="pc-pager">${button('更早', 'offset', offset + 1, 'text-button', (offset + 1) * 16 >= summary.expected)}
        ${button('较新', 'offset', offset - 1, 'text-button', offset === 0)}</div>
    </div>
    <div class="pc-stats">${stats.map(([label, value, description]) => `<div>
      <span>${label}</span><strong>${value}</strong><small>${description}</small></div>`).join('')}</div>
    <div class="pc-slots">${summary.windows.map((slot) => {
      const state = slot.coverage === 'covered' && !slot.recorded ? '空窗 · 已覆盖' : coverageLabels[slot.coverage];
      const marker = slot.coverage === 'covered' ? slot.processing : slot.coverage;
      return `<button class="pc-slot ${marker}" data-pc="window" data-value="${slot.start}" aria-pressed="${slot.start === selectedWindow}" title="${time(slot.start, true)}–${time(slot.end)}">
        <span class="pc-slot-time">${time(slot.start)}–${time(slot.end)} <i></i></span>
        <strong>${slot.coverage === 'missing' ? '—' : num(slot.recorded)}</strong>
        <small>${state}${slot.coverage === 'covered' && slot.recorded ? ' · ' + processLabels[slot.processing] : ''}</small>
      </button>`;
    }).join('')}</div>
  </section>`;
}

function stageCards(window) {
  return `<div class="pc-stages">${Object.entries(stageLabels).map(([id, label], index) => {
    const jobs = window.stages[id];
    const total = Object.values(jobs).reduce((sum, n) => sum + n, 0);
    const completed = jobs.done;
    const caption = total ? `任务 ${completed} / ${total} 完成${jobs.error + jobs.interrupted ? ' · ' + (jobs.error + jobs.interrupted) + ' 待续' : ''}`
      : id === 'verify' ? '等待按来源标签筛选' : '等待第一层处理或没有候选';
    const hits = id === 'verify' ? window.tagged : window.discovered;
    return `<div class="pc-stage">
      <div><span class="pc-stage-num">第 ${index + 1} 层</span><strong>${label}</strong><span class="pc-stage-total">${num(hits)} 条命中</span></div>
      <progress aria-label="${label}任务进度" max="${total || 1}" value="${completed}"></progress><small>${caption}</small>
    </div>`;
  }).join('')}</div>`;
}

function windowStatusLine(window) {
  if (window.error) return window.error;
  if (window.coverage === 'missing') return '这个窗口还没有来源响应，补拉后才可处理。';
  if (window.coverage === 'partial') return '已落盘的数据在下方可查。补拉将从保存的分页游标继续。';
  if (!window.recorded) return '来源返回 0 条，这个时间段已确认覆盖。';
  const notSent = window.cases.skipped || 0;
  return `新增 ${num(window.recorded)} 条 · 来源返回 ${num(window.raw)} 条 · 去重 ${num(window.duplicates)} 条 · 送模样本 ${num(detail.sent || 0)} 条 · 无线索 ${num(notSent)} 条`;
}

function windowSection() {
  if (!detail) return '';
  const { window, rows, tags, total, pages = [] } = detail;
  const hasGap = window.coverage !== 'covered';
  const running = summary.workers.process.running || workersStarting.has('process');
  const collecting = summary.workers.collect.running || workersStarting.has('collect');
  return `<section class="card pc-window">
    <div class="section-head"><div><h2>${time(window.start, true)}–${time(window.end)} ${chip(coverageLabels[window.coverage], hasGap ? 'warn' : 'green')}${chip(processLabels[window.processing], window.processing === 'resume' ? 'warn' : 'neutral')}</h2>
      <p>${html(windowStatusLine(window))}</p></div>
      ${hasGap ? button('补拉此窗口', 'collect', window.start, 'secondary', collecting)
        : window.pending ? button('仅处理此窗', 'process', window.start, 'secondary', running) : ''}
    </div>
    ${!hasGap && window.recorded ? stageCards(window) : ''}
    <div class="pc-table-tools">
      <select aria-label="样本筛选" data-pc-field="scope">${Object.entries(scopeLabels).map(([id, label]) =>
        `<option value="${id}" ${scope === id ? 'selected' : ''}>${label}</option>`).join('')}</select>
      <span>${num(total)} 条</span>
      ${pages.length ? `<button class="button text-button" data-pc="source-first" data-value="${pages[0].id}">来源响应 · ${pages.length} 页</button>` : ''}
    </div>
    ${tags.length ? `<div class="pc-source-tags"><span>来源标签</span>${tags.slice(0, 6).map(({ name, n }) => chip(name + ' ' + num(n))).join('')}</div>` : ''}
    ${rows.length ? `<div class="table-scroll"><table class="pc-table"><thead><tr><th>原始反馈</th><th>来源标签</th><th>处理结果</th></tr></thead><tbody>
      ${rows.map((row) => `<tr class="${row.id === selectedCase ? 'selected' : ''}" data-pc="case" data-value="${html(row.id)}">
        <td><button class="record-link" data-pc="case" data-value="${html(row.id)}">${html(row.title)}</button><small>${html(row.id)} · ${html(row.channel)}</small></td>
        <td><div class="pills">${row.tags.length ? row.tags.map((tag) => chip(tag)).join('') : '—'}</div></td>
        <td><div class="pills">${row.labels.length ? row.labels.map((tag) => chip(tag.name, row.status === 'discovered' ? 'blue' : 'green')).join('')
          : chip(row.status_label, row.status === 'reviewed' ? 'warn' : 'neutral')}</div></td>
      </tr>`).join('')}</tbody></table></div>` : '<div class="empty">当前筛选没有记录。</div>'}
    ${total > 10 ? `<div class="pc-table-pager"><span>第 ${page + 1} / ${Math.ceil(total / 10)} 页</span>
      ${button('上一页', 'page', page - 1, 'text-button', page === 0)}
      ${button('下一页', 'page', page + 1, 'text-button', (page + 1) * 10 >= total)}</div>` : ''}
  </section>`;
}

function traceBody() {
  if (tab === 'raw') {
    const pages = detail.pages || [];
    return `<p class="muted">来源返回的单条记录，保留原字段和标签结构。</p>${code(trace.raw)}
      <div class="pc-source-pages"><label>打开完整来源页<select aria-label="来源分页" data-pc-field="source">
        ${pages.map(({ id }, index) => `<option value="${id}" ${(sourcePage?.id ?? trace.page_id) === id ? 'selected' : ''}>来源页 ${index + 1}${trace.page_id === id ? ' · 当前记录' : ''}</option>`).join('')}</select></label>
        ${button(sourcePage ? '关闭 JSON' : '读取完整页', 'source', sourcePage?.id ?? trace.page_id, 'text-button')}</div>
      ${sourcePage ? code(sourcePage.value) : ''}`;
  }
  if (tab === 'result') {
    return `<div class="pc-trace-status">${chip(trace.status_label, trace.labels.length ? 'green' : 'neutral')}
        ${chip(trace.definition || '定义待分配')}</div>
      <blockquote>${html(trace.raw.body)}</blockquote>
      <p class="muted">来源标签 ${trace.raw.tags.length ? trace.raw.tags.map((value) => html(typeof value === 'string' ? value : value.name)).join('、') : '无'}</p>
      <p class="muted">第一层候选 ${trace.candidates.length ? trace.candidates.map(html).join('、') : '无'}</p>
      <h4>整理后的问题标签</h4>
      ${trace.labels.length ? `<ul class="pc-evidence">${trace.labels.map((label) =>
        `<li>${chip(label.name, trace.stage_status === 'discovered' ? 'blue' : 'green')}<span>${html(label.evidence)}</span></li>`).join('')}</ul>`
        : '<p class="muted">当前没有已确认标签。</p>'}
      ${trace.attempts.length ? `<h4>模型调用</h4><ul class="pc-evidence">${trace.attempts.map((attempt) =>
        `<li><button class="record-link" data-pc="attempt-input" data-value="${attempt.id}">${stageLabels[attempt.stage]} · ${engines[attempt.engine]}</button>
          ${chip(attemptLabels[attempt.status], attempt.status === 'done' ? 'green' : 'warn')}</li>`).join('')}</ul>` : ''}
    `;
  }
  const attempt = trace.attempts.find(({ id }) => id === attemptId) ?? trace.attempts[0];
  if (!attempt) return '<div class="empty">此记录还没有模型调用。输入和输出会在实际送模后显示。</div>';
  const shown = tab === 'input' ? modelInput(attempt.request) : attempt.response === null
    ? '<p class="muted">此尝试尚未保存模型响应。</p>' : code(attempt.response);
  return `<div class="pc-attempt"><label>调用记录<select aria-label="调用记录" data-pc-field="attempt">
      ${trace.attempts.map((item) => `<option value="${item.id}" ${item.id === attempt.id ? 'selected' : ''}>${stageLabels[item.stage]} · ${engines[item.engine]} · ${attemptLabels[item.status]} #${item.id}</option>`).join('')}
    </select></label>
    ${chip(attemptLabels[attempt.status], attempt.status === 'done' ? 'green' : 'warn')}
    ${!summary.demo && attempt.duration_ms !== null ? chip(attempt.duration_ms + ' ms') : ''}
    </div>
    ${attempt.error ? `<p class="pc-error">${html(attempt.error)}</p>` : ''}
    <p class="muted">${tab === 'input' ? '这次小批的实际请求内容。样本 ID 可在请求中定位。' : '接口原始响应或 Hermes 标准输出。'}</p>
    ${shown}`;
}

function modelInput(input) {
  const content = input.transport === 'chat_completions'
    ? input.body.messages.find((message) => message.role === 'user')?.content
    : input.stdin.split('\n\n').at(-1);
  try {
    return `${code(JSON.parse(content))}
      <details class="pc-request-details"><summary>查看完整请求及提示词</summary>${code(input)}</details>`;
  } catch {
    return code(input);
  }
}

function tracePanel() {
  return `<aside class="card pc-trace">
    <div class="section-head"><div><h2>样本追踪</h2><p>${trace ? html(trace.id) : '从左侧选择记录'}</p></div></div>
    ${trace ? `<div class="tabs pc-trace-tabs" aria-label="追踪内容">${Object.entries(tabs).map(([id, label]) =>
      `<button data-pc="tab" data-value="${id}" aria-pressed="${tab === id}">${label}</button>`).join('')}</div>
      <div class="pc-trace-body"><h3>${html(trace.raw.title)}</h3>${traceBody()}</div>`
      : sourcePage ? `<div class="pc-trace-body"><h3>完整来源页</h3>${code(sourcePage.value)}
          ${button('关闭 JSON', 'source', sourcePage.id, 'text-button')}</div>`
      : '<div class="empty">所选窗口还没有可查看的样本。</div>'}
  </aside>`;
}

function workerNotice() {
  const process = summary.workers.process.result;
  const collection = summary.workers.collect.result;
  if (process?.error) return `处理暂停 · ${process.error}`;
  if (collection?.error) return `采集暂停 · ${collection.error}`;
  if (Array.isArray(collection)) {
    const errors = collection.filter(({ error }) => error);
    if (errors.length) return `${errors.length} 个来源窗口拉取失败，选中窗口可查看原因。`;
  }
  return '';
}

function render() {
  if (!container?.isConnected) return;
  if (!summary) {
    container.innerHTML = notice
      ? `<div class="card empty">${html(notice)} ${button('重试', 'refresh')}</div>`
      : '<div class="loading">正在读取 PC 处理台…</div>';
    return;
  }
  const error = workerNotice();
  const mode = summary.demo ? chip('Mock 数据 · 两种模型回执均模拟', 'green') : chip('PC 来源数据', 'green');
  container.innerHTML = `<div class="page-heading pc-heading"><div>
    <div class="pc-mode">${mode}</div><h1>PC 数据处理台</h1>
    <p>独立采集、分层提炼，逐条核对来源、送模内容和最终标签。</p>
    </div>${topActions()}</div>
    ${notice || error ? `<p class="pc-notice ${failed || error ? 'pc-error' : ''}" role="status">${html(error || notice)}</p>` : ''}
    ${timeline()}<div class="pc-process-grid">${windowSection()}${tracePanel()}</div>`;
}

async function click(event) {
  const element = event.target.closest('[data-pc]');
  if (!element || element.disabled) return;
  const action = element.dataset.pc;
  const value = element.dataset.value;
  if (action === 'collect' || action === 'process') {
    workersStarting.add(action);
    notice = '';
    render();
    try {
      await request(action, null, { ...(value ? { window: Number(value) } : {}),
        ...(action === 'process' ? { engine } : {}) });
      notice = action === 'collect' ? '采集已启动，处理队列可独立运行。' : '处理已启动，将从待办和可续跑任务继续。';
      failed = false;
    } catch (error) {
      notice = error.message;
      failed = true;
    } finally {
      workersStarting.delete(action);
      await refresh(true);
    }
  } else if (action === 'window' || action === 'offset' || action === 'page' || action === 'refresh') {
    if (action === 'window') { selectedWindow = Number(value); page = 0; selectedCase = undefined; sourcePage = undefined; }
    if (action === 'offset') { offset = Number(value); sourcePage = undefined; }
    if (action === 'page') { page = Number(value); selectedCase = undefined; }
    await refresh(true);
  } else if (action === 'case') {
    selectedCase = value;
    attemptId = undefined;
    sourcePage = undefined;
    tab = 'result';
    await refresh(true);
  } else if (action === 'tab' || action === 'attempt-input') {
    if (action === 'attempt-input') attemptId = Number(value);
    tab = action === 'tab' ? value : 'input';
    render();
  } else if (action === 'source' || action === 'source-first') {
    if (sourcePage && action === 'source') {
      sourcePage = undefined;
      render();
    } else {
      await showPage(Number(value));
    }
  }
}

async function showPage(id) {
  try {
    const data = await request('page', { id });
    sourcePage = { id, value: data };
    tab = 'raw';
    render();
  } catch (error) {
    notice = error.message;
    failed = true;
    render();
  }
}

export function mountPc(target) {
  container = target;
  container.onclick = (event) => { void click(event); };
  container.onchange = (event) => {
    const field = event.target.dataset.pcField;
    const value = event.target.value;
    if (field === 'engine') engine = value;
    if (field === 'attempt') { attemptId = Number(value); render(); }
    if (field === 'scope') { scope = value; page = 0; void refresh(true); }
    if (field === 'source') void showPage(Number(value));
  };
  render();
  clearInterval(timer);
  void refresh(true);
  timer = setInterval(() => {
    if (!target.isConnected) { clearInterval(timer); return; }
    if (!workersStarting.size) void refresh(false, true);
  }, 3500);
}
