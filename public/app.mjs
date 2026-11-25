import { mountPc } from './pc.mjs';

const icons = {
  logo: '<path d="M3 12h3l2.5-6 3.5 12 3.5-12 2.5 6H21"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  inbox: '<path d="M4 4h16l2 11v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4L4 4Zm-2 11h6l1 2h6l1-2h6"/>',
  version: '<path d="M6 3v12m12-9v3c0 4-3 6-9 6"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="4" r="2"/>',
  fetch: '<path d="M12 3v12m-4-4 4 4 4-4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  cache: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  map: '<rect x="8" y="3" width="8" height="5" rx="1"/><path d="M12 8v5m-7 4v-4h14v4"/><rect x="2" y="17" width="6" height="4" rx="1"/><rect x="16" y="17" width="6" height="4" rx="1"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2"/>',
  loop: '<path d="M20 7v4h-4M4 17v-4h4M5 9a8 8 0 0 1 14-2l1 4m-16 2 1 4a8 8 0 0 0 14-2"/>',
  play: '<path d="m8 5 12 7-12 7V5Z" fill="currentColor" stroke="none"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  code: '<path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16"/>',
  document: '<path d="M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h7m-7 4h7"/>',
  comment: '<path d="M4 4h16v12H9l-5 4V4Zm4 5h8m-8 3h5"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
};
const icon = (name, size = 18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const main = document.querySelector('#main');
const dialog = document.querySelector('#feedback-dialog');
const views = {
  pc: { label: 'PC 数据处理台', icon: 'code' },
  overview: { label: '链路总览', icon: 'grid' },
  processing: { label: '数据处理', icon: 'layers' },
  delivery: { label: '推送与周报', icon: 'inbox' },
  definitions: { label: '定义与回流', icon: 'version' },
};
const getView = () => Object.keys(views).find((key) => location.hash === '#' + key) || 'pc';
const batchName = (id) => '批次 ' + String(id).padStart(2, '0');
const formatTime = (time) => new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(time));
const asClock = (time) => formatTime(time).split(' ').at(-1);

const ui = {
  view: getView(), selected: 'VOC-1018', runId: null, filter: 'all',
  deliveryTab: 'push', recipient: 'all', archivedVersion: null, feedbackContext: null,
};
const records = {
  tag: 'focused', source: '', platform: '', selected: null, checked: new Set(), notes: new Map(),
};
let state;
let draft;
let replay;
let busy = false;
let toastTimer;

const active = () => state.versions.find(({ id }) => id === state.currentVersion);
const cached = (id) => state.cache.find((event) => event.id === id);
const profile = (id) => state.recipients.find((person) => person.id === id);
const rule = (id, config = active().config) => config.rules.find((item) => item.id === id);
const currentRun = () => state.runs.find(({ id }) => id === ui.runId) ?? state.runs.at(-1);
const pill = (label, cls = '') => `<span class="pill ${cls}">${escapeHtml(label)}</span>`;
const versionPill = (id) => pill('v' + id, 'version-pill');
const empty = (text) => `<div class="empty">${escapeHtml(text)}</div>`;

async function api(path, input) {
  const response = await fetch('/api/' + path, input === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '请求失败，请重试。');
  return result;
}

function notify(message, error = false) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 5200);
}

function navigate(view) {
  ui.view = view;
  if (location.hash !== '#' + view) history.pushState(null, '', '#' + view);
  render();
  window.scrollTo(0, 0);
}

function renderChrome() {
  document.querySelector('#sidebar').innerHTML = `
    <a class="brand" href="#pc" data-action="view" data-value="pc">
      <span class="brand-mark">${icon('logo', 22)}</span><span><strong>VOC 工作台</strong><small>情报处理演示</small></span>
    </a>
    <nav class="navigation" aria-label="主要页面">${Object.entries(views).map(([key, view]) => `
      <a href="#${key}" data-action="view" data-value="${key}" ${ui.view === key ? 'aria-current="page"' : ''}>
        ${icon(view.icon)}<span>${view.label}</span>${ui.view === key ? '<i></i>' : ''}
      </a>`).join('')}</nav>
    <div class="sidebar-foot">
      <span class="local-icon">${icon('code', 17)}</span>
      ${ui.view === 'pc' ? '<span><strong>本地处理台</strong><small>SQLite 断点存储</small></span>'
        : '<span><strong>本地演示环境</strong><small>Mock 数据 · 模拟推送</small></span>'}
    </div>`;
  document.querySelector('#topbar').innerHTML = `
    <div class="breadcrumb"><span>工作台</span>${icon('chevron', 12)}<strong>${views[ui.view].label}</strong></div>
    ${ui.view === 'pc' ? '' : `<div class="top-status"><span class="clock-label">${icon('clock', 15)} 模拟时间 ${formatTime(state.clock)}</span>
      <span class="status-chip"><i></i> ${'v' + state.currentVersion} 生效中</span>
    </div>`}`;
}

function heading(title, subtitle, controls = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${controls}</div>`;
}

function runButton() {
  return `<button class="button primary" data-action="run" ${state.cursor >= state.batchCount ? 'disabled' : ''}>
    ${icon('play', 17)}${state.cursor >= state.batchCount ? '全部批次已运行' : '运行下一批'}
  </button>`;
}

function overview() {
  const run = state.runs.at(-1);
  const pending = state.feedback.filter(({ resolvedIn }) => resolvedIn === null).length;
  const stages = [
    ['fetch', '模拟取数', `返回 ${run.pulled} 条`, 'processing'],
    ['cache', '本地缓存', `累计 ${state.cache.length} 条`, 'processing'],
    ['layers', '统一提炼', `采用 v${run.version} 定义`, 'processing'],
    ['map', '个人映射', `${state.recipients.length} 个使用方`, 'definitions'],
    ['send', '推送与周报', `本批 ${run.deliveries.length} 条推送`, 'delivery'],
    ['loop', '反馈回流', `${pending} 条待处理`, 'definitions'],
  ];
  const cards = [
    ['cache', '累计缓存', state.cache.length, '条', `最近一批新增 ${run.eventIds.length} 条`],
    ['layers', '本批已提炼', run.results.filter(({ ruleIds }) => ruleIds.length).length, '条', `使用 v${run.version} 通用定义`],
    ['send', '本批模拟推送', run.deliveries.length, '条', `覆盖 ${new Set(run.deliveries.map(({ recipientId }) => recipientId)).size} 个使用方`],
    ['loop', '定义版本', 'v' + state.currentVersion, '', `${pending} 条待处理反馈`],
  ];
  return heading('VOC 处理工作台', '查看每条 VOC 从原始数据到个人推送的处理过程。', runButton()) + `
    <section class="card flow" aria-label="处理链路">
      <div class="section-head"><h2>处理链路</h2><span class="subtle">${icon('clock', 14)} 每批推进模拟时间 15 分钟</span></div>
      <ol class="flow-grid">${stages.map(([glyph, label, detail, view]) => `
        <li><button class="step" data-action="view" data-value="${view}"><span class="step-icon">${icon(glyph, 18)}</span>
        <span><strong>${label}</strong><small>${detail}</small></span></button></li>`).join('')}</ol>
    </section>
    <div class="stats">${cards.map(([glyph, label, value, unit, detail]) => `
      <div class="card stat"><div class="stat-label">${icon(glyph, 17)}${label}</div>
      <div class="stat-number">${value} <small>${unit}</small></div><p>${detail}</p></div>`).join('')}</div>
    ${processingBody()}
  `;
}

function processingBody() {
  const run = currentRun();
  const rows = run.results.filter(({ ruleIds }) => ui.filter === 'all' || (ui.filter === 'hit' ? ruleIds.length : !ruleIds.length));
  const selected = rows.find(({ eventId }) => eventId === ui.selected) ?? rows[0];
  if (selected) ui.selected = selected.eventId;
  const filters = [
    ['all', '全部', run.eventIds.length],
    ['hit', '已提炼', run.results.filter(({ ruleIds }) => ruleIds.length).length],
    ['miss', '未提炼', run.results.filter(({ ruleIds }) => !ruleIds.length).length],
  ];
  return `<div class="process-grid">
    <section class="card records">
      <div class="section-head records-head"><div><h2>批次处理记录</h2><p>选中样本可查看提炼和分发依据。</p></div>
        <select class="batch-select" aria-label="选择批次" data-field="run">
          ${[...state.runs].reverse().map(({ id, time }) => `<option value="${id}" ${run.id === id ? 'selected' : ''}>${batchName(id)} · ${asClock(time)}</option>`).join('')}
        </select>
      </div>
      <div class="record-meta">${versionPill(run.version)} <span>取数 ${run.pulled} · 去重 ${run.duplicates} · 处理 ${run.eventIds.length} 条</span></div>
      <div class="tabs filter-tabs" aria-label="筛选处理记录">${filters.map(([key, label, count]) => `
        <button data-action="filter" data-value="${key}" aria-pressed="${ui.filter === key}">${label} <span>${count}</span></button>`).join('')}</div>
      ${rows.length ? `<div class="table-scroll"><table class="record-table">
        <thead><tr><th>VOC 原始反馈</th><th>来源</th><th>提炼结果</th><th><span class="sr-only">查看</span></th></tr></thead>
        <tbody>${rows.map((result) => {
          const event = cached(result.eventId);
          return `<tr class="${selected?.eventId === event.id ? 'selected' : ''}" data-action="select" data-value="${event.id}">
            <td><button class="record-link" data-action="select" data-value="${event.id}" aria-pressed="${selected?.eventId === event.id}">${escapeHtml(event.summary)}</button>
            <small>${event.id} · ${event.platform}</small></td>
            <td>${event.source}</td><td><div class="pills">${result.ruleIds.length
              ? result.checks.filter(({ hit }) => hit).map(({ label }) => pill(label, 'tag-green')).join('')
              : pill('未提炼', 'tag-neutral')}</div></td>
            <td>${icon('chevron', 15)}</td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>` : empty('这批没有符合筛选条件的新记录。')}
    </section>
    ${selected ? tracePanel(run, selected) : `<section class="card trace"><div class="section-head"><h2>处理详情</h2></div>${empty('选择其他批次或筛选条件查看处理详情。')}</section>`}
  </div>`;
}

function tracePanel(run, result) {
  const event = cached(result.eventId);
  const deliveries = run.deliveries.filter(({ eventId }) => eventId === event.id);
  const linked = state.feedback.filter(({ runId, eventId }) => runId === run.id && eventId === event.id);
  const version = state.versions.find(({ id }) => id === run.version);
  const checkStatus = (check) => check.hit ? pill('命中', 'tag-green') : check.exclude.length && check.include.length
    ? pill('已排除', 'tag-warn') : pill('未命中', 'tag-neutral');
  return `<section class="card trace" aria-label="处理详情">
    <div class="section-head trace-head"><h2>处理详情</h2>${versionPill(run.version)}</div>
    <div class="trace-body">
      <div class="case-header"><span class="mono">${event.id}</span><span>${event.source} · ${event.platform}</span></div>
      <h3>${escapeHtml(event.summary)}</h3>
      <blockquote>${escapeHtml(event.text)}</blockquote>
      <h4>${icon('layers', 16)} 通用定义判定</h4>
      <ul class="checks">${result.checks.map((check) => `
        <li><div><strong>${escapeHtml(check.label)}</strong><small>${check.include.length ? '命中词 ' + escapeHtml(check.include.join('、')) : '无命中词'}${check.exclude.length
          ? ' · 排除词 ' + escapeHtml(check.exclude.join('、')) : ''}</small></div>${checkStatus(check)}</li>`).join('')}</ul>
      <h4>${icon('map', 16)} 个人映射</h4>
      ${result.ruleIds.length ? `<ul class="mapping-trace">${version.config.mappings.map((mapping) => {
        const matches = result.ruleIds.filter((ruleId) => mapping.ruleIds.includes(ruleId));
        const person = profile(mapping.recipientId);
        const sent = deliveries.filter(({ recipientId }) => recipientId === mapping.recipientId);
        return `<li><strong>${person.name}</strong><span>${sent.length ? '已推送 · ' + sent.map(({ ruleId }) => escapeHtml(rule(ruleId, version.config).label)).join('、')
          : matches.length ? '未推送 · 仅订阅' + mapping.platform : '未推送 · 无订阅分类命中'}</span></li>`;
      }).join('')}</ul>` : '<p class="muted trace-note">没有通用结果可映射。</p>'}
      <div class="expected"><span>Mock 标注</span><strong>${event.expected.length
        ? event.expected.map((id) => escapeHtml(rule(id, version.config).label)).join('、') : '无需提炼'}</strong></div>
      <div class="trace-actions"><button class="button secondary" data-action="feedback" data-value="${event.id}">${icon('comment', 16)}反馈这条结果</button>
        ${linked.length ? `<button class="button text-button" data-action="view" data-value="definitions">${linked.length} 条已关联</button>` : ''}
      </div>
    </div>
  </section>`;
}

function recordTags() {
  const tags = new Map(state.runs.flatMap(({ results }) =>
    results.map(({ eventId, ruleIds }) => [eventId, ruleIds])));
  for (const [id, result] of Object.entries(state.reextracted ?? {})) tags.set(id, result.ruleIds);
  return tags;
}

function filteredRecords(tags) {
  return state.cache.filter(({ id, source, platform }) => {
    const labels = tags.get(id) ?? [];
    const matchesTag = records.tag === 'all'
      || (records.tag === 'focused' && labels.length > 0)
      || (records.tag === 'untagged' && labels.length === 0)
      || labels.includes(records.tag);
    return matchesTag && (!records.source || source === records.source)
      && (!records.platform || platform === records.platform);
  });
}

function recordTagPills(ids) {
  return ids.map((id) => pill(escapeHtml(rule(id).label), 'tag-green')).join('');
}

function rawRecordDetail(event, tags) {
  const id = escapeHtml(event.id);
  const saved = state.recordNotes?.[event.id] ?? '';
  const note = records.notes.get(event.id) ?? saved;
  return `<aside id="raw-record-detail" class="card trace" aria-label="原始反馈" tabindex="-1">
    <div class="section-head"><h2>原始反馈</h2><button class="button text-button" data-action="close-record">关闭</button></div>
    <div class="trace-body">
      <div class="case-header"><span class="mono">${id}</span><span>${escapeHtml(event.source)} · ${escapeHtml(event.platform)}</span></div>
      <h3>${escapeHtml(event.summary)}</h3>
      <blockquote class="record-original">${escapeHtml(event.text)}</blockquote>
      <div class="pills">${recordTagPills(tags) || pill('无标签', 'tag-neutral')}</div>
      <div class="record-note">
        <label for="record-note">我的反馈</label>
        <textarea id="record-note" rows="4" maxlength="500" data-field="record-note" data-id="${id}" placeholder="例如，补充背景或说明标签哪里需要调整">${escapeHtml(note)}</textarea>
        <button class="button secondary" data-action="save-record-note" data-value="${id}">保存反馈</button>
      </div>
    </div>
  </aside>`;
}

function recordsView() {
  const tags = recordTags();
  const rows = filteredRecords(tags);
  const selected = cached(records.selected);
  const options = [
    ['focused', '关注标签', state.cache.filter(({ id }) => tags.get(id)?.length).length],
    ...active().config.rules.map(({ id, label }) =>
      [id, label, state.cache.filter((event) => tags.get(event.id)?.includes(id)).length]),
    ['all', '全量数据', state.cache.length],
    ['untagged', '无标签', state.cache.filter(({ id }) => !tags.get(id)?.length).length],
  ];
  const filters = [['source', '全部来源'], ['platform', '全部平台']].map(([field, label]) =>
    `<select aria-label="${label}" data-field="record-${field}">
      <option value="">${label}</option>
      ${[...new Set(state.cache.map((event) => event[field]))].map((value) =>
        `<option value="${escapeHtml(value)}" ${records[field] === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}
    </select>`).join('');
  return heading('数据处理', '模拟 VOC 数据', runButton()) + `
    <div class="record-browser ${selected ? 'process-grid' : ''}">
      <section class="card records" aria-label="VOC 原始数据">
        <div class="section-head"><h2>原始数据</h2></div>
        <div class="tabs record-tag-filters" aria-label="标签筛选">${options.map(([id, label, count]) =>
          `<button data-action="record-tag" data-value="${id}" aria-pressed="${records.tag === id}">${escapeHtml(label)} <span>${count}</span></button>`).join('')}</div>
        <div class="record-toolbar">
          <div>${filters}<span>${rows.length} 条</span></div>
          <div><span aria-live="polite">已选 ${records.checked.size} 条</span>
            <button class="button secondary" data-action="reextract-records" ${records.checked.size ? '' : 'disabled'}>重新提炼</button></div>
        </div>
        ${rows.length ? `<div class="table-scroll"><table class="record-data-table">
          <thead><tr><th scope="col"><input id="record-check-all" type="checkbox" aria-label="全选当前筛选结果" data-field="record-check-all" ${records.checked.size === rows.length ? 'checked' : ''}></th>
            <th scope="col">原始反馈</th><th scope="col">标签</th></tr></thead>
          <tbody>${rows.map((event) => {
            const id = escapeHtml(event.id);
            const label = escapeHtml(event.summary);
            return `<tr class="${selected?.id === event.id ? 'selected' : ''}">
              <td><input id="record-check-${id}" type="checkbox" aria-label="选择 ${label}" data-field="record-check" value="${id}" ${records.checked.has(event.id) ? 'checked' : ''}></td>
              <td><button class="record-link" data-action="open-record" data-value="${id}" aria-pressed="${selected?.id === event.id}">${label}</button>
                <p class="record-excerpt">${escapeHtml(event.text)}</p>
                <small>${id} · ${escapeHtml(event.source)} · ${escapeHtml(event.platform)}${state.recordNotes?.[event.id] ? ' · 有反馈' : ''}</small></td>
              <td><div class="pills">${recordTagPills(tags.get(event.id) ?? []) || '—'}</div></td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>` : empty('当前筛选没有数据。')}
      </section>${selected ? rawRecordDetail(selected, tags.get(selected.id) ?? []) : ''}
    </div>`;
}

function deliveryView() {
  const push = ui.deliveryTab === 'push';
  const filtered = (items) => items.filter(({ recipientId }) => ui.recipient === 'all' || ui.recipient === recipientId);
  return heading('推送与周报', '查看通用提炼结果经过个人映射后的实际分发。') + `
    <section class="card delivery">
      <div class="section-head"><div class="tabs" aria-label="消费方式">
        <button data-action="delivery-tab" data-value="push" aria-pressed="${push}">${icon('send', 16)} 模拟推送 <span>${state.outbox.length}</span></button>
        <button data-action="delivery-tab" data-value="report" aria-pressed="${!push}">${icon('document', 16)} 每周周报 <span>${state.reports.length}</span></button>
      </div>
      <select aria-label="筛选使用方" data-field="recipient">
        <option value="all">所有使用方</option>
        ${state.recipients.map(({ id, name, team }) => `<option value="${id}" ${id === ui.recipient ? 'selected' : ''}>${name} · ${team}</option>`).join('')}
      </select></div>
      ${push ? pushList(filtered(state.outbox).reverse()) : reportList(filtered(state.reports))}
    </section>`;
}

function messageCard(message) {
  const event = cached(message.eventId);
  const person = profile(message.recipientId);
  const version = state.versions.find(({ id }) => id === message.version);
  return `<div class="message-row">
    <span class="avatar">${person.name[0]}</span>
    <div><div class="message-title"><strong>${escapeHtml(event.summary)}</strong>${pill(rule(message.ruleId, version.config).label, 'tag-green')}</div>
      <p>${person.name} · ${person.team} · ${event.id} · v${message.version}</p></div>
    <span class="message-time">${formatTime(message.time)}</span>
    <button class="button text-button" data-action="trace" data-value="${event.id}" data-run="${message.runId}">处理详情 ${icon('arrow', 15)}</button>
  </div>`;
}

function pushList(items) {
  return items.length ? `<div class="message-list">${items.map(messageCard).join('')}</div>` : empty('该使用方暂无模拟推送。');
}

function reportList(reports) {
  return reports.length ? `<div class="reports">${reports.map((report) => {
    const person = profile(report.recipientId);
    const cases = new Map(report.messages.map((message) => [message.eventId, message]));
    return `<article class="report">
      <div class="report-title"><div><h3>${person.team}周报</h3><p>${person.name} · ${report.week} 起</p></div>${pill(report.caseCount + ' 条案例', 'tag-green')}</div>
      <div class="pills">${report.categories.map(({ ruleId, count }) => {
        const last = report.messages.findLast((message) => message.ruleId === ruleId);
        const version = state.versions.find(({ id }) => id === last.version);
        return pill(rule(ruleId, version.config).label + ' · ' + count, 'tag-neutral');
      }).join('')}</div>
      <ul>${[...cases.values()].map((message) => `<li><button class="record-link" data-action="trace" data-value="${message.eventId}" data-run="${message.runId}">${escapeHtml(cached(message.eventId).summary)}</button><span>v${message.version}</span></li>`).join('')}</ul>
    </article>`;
  }).join('')}</div>` : empty('该使用方暂无周报。');
}

function newDraft(config = active().config, reason = '') {
  draft = { baseVersion: state.currentVersion, config: structuredClone(config), reason, feedbackIds: [] };
  replay = null;
  ui.archivedVersion = null;
}

function definitionsView() {
  if (!draft) newDraft();
  const archived = state.versions.find(({ id }) => id === ui.archivedVersion);
  return heading('定义与回流', '修改通用定义和个人映射，用相同的缓存样本比较结果。') + `
    <div class="definition-grid">
      <div class="definition-main">
        <section class="card editor">
          <div class="section-head"><div><h2>定义草稿</h2><p>以 v${draft.baseVersion} 为基准，发布后在下一批生效。</p></div>
            <button class="button text-button" data-action="fresh">载入当前版本</button></div>
          <div class="editor-body">
            <h3>通用问题定义</h3>
            <p class="muted">关键词以逗号分隔。命中任一包含词且未命中排除词时，该条数据归入此分类。</p>
            <div class="rule-list">${draft.config.rules.map((item, index) => `
              <div class="rule-row">
                <label>分类名称<input value="${escapeHtml(item.label)}" data-field="rule" data-index="${index}" data-key="label"></label>
                <label>包含词<input value="${escapeHtml(item.include.join('，'))}" data-field="rule" data-index="${index}" data-key="include"></label>
                <label>排除词<input value="${escapeHtml(item.exclude.join('，'))}" placeholder="添加排除词" data-field="rule" data-index="${index}" data-key="exclude"></label>
              </div>`).join('')}</div>
            <h3>定制化诉求与个人映射</h3>
            <div class="mapping-editor">${draft.config.mappings.map((mapping, index) => {
              const person = profile(mapping.recipientId);
              return `<div class="mapping-row">
                <div><strong>${person.name} <small>${person.team}</small></strong><p>${person.need}</p></div>
                <select aria-label="${person.name}的订阅终端" data-field="platform" data-index="${index}">
                  ${['全部', '桌面端', '网页端', '移动端'].map((item) =>
                    `<option ${mapping.platform === item ? 'selected' : ''}>${item}</option>`).join('')}
                </select>
                <div class="mapping-options">${draft.config.rules.map(({ id, label }) => `
                  <label><input type="checkbox" data-field="subscription" data-index="${index}" value="${id}"
                    ${mapping.ruleIds.includes(id) ? 'checked' : ''}> <span data-label-for="${id}">${escapeHtml(label)}</span></label>`).join('')}</div>
              </div>`;
            }).join('')}</div>
            <label class="reason">变更说明<input data-field="reason" maxlength="200" value="${escapeHtml(draft.reason)}" placeholder="例如 将回声并入音频异常"></label>
            <div class="editor-actions"><button class="button secondary" data-action="compare">${icon('loop', 16)}用缓存样本回放</button>
              <button class="button primary" data-action="publish" ${replay && draft.reason.trim() ? '' : 'disabled'}>发布新版本 ${icon('arrow', 16)}</button>
            </div>
          </div>
        </section>
        <div id="draft-result">${replay ? replayCard(replay, '草稿回放', '草稿') : ''}</div>
        ${archived?.replay ? replayCard(archived.replay, 'v' + archived.id + ' 发布回放', 'v' + archived.id, archived.config) : ''}
      </div>
      <div class="definition-side">
        <section class="card feedback-list">
          <div class="section-head"><h2>样本反馈</h2>${pill(state.feedback.filter((item) => !item.resolvedIn).length + ' 条待处理')}</div>
          ${state.feedback.length ? `<div class="feedback-items">${[...state.feedback].reverse().map((item) => {
            const linked = draft.feedbackIds.includes(item.id);
            return `<article class="feedback-item"><div class="feedback-meta">${pill(item.kind, 'tag-warn')}${item.resolvedIn ? pill('已关联 v' + item.resolvedIn, 'tag-green') : linked ? pill('已关联草稿', 'tag-green') : ''}</div>
              <h3>${escapeHtml(cached(item.eventId).summary)}</h3><p>${escapeHtml(item.note)}</p>
              <small>${profile(item.recipientId).name} · ${item.eventId} · ${versionPill(item.version)}</small>
              <div class="feedback-actions"><button class="button text-button" data-action="trace" data-value="${item.eventId}" data-run="${item.runId}">查看样本</button>
                ${item.resolvedIn ? '' : `<button class="button text-button" data-action="link-feedback" data-value="${item.id}">${linked ? '取消关联' : '带入草稿'}</button>`}</div>
            </article>`;
          }).join('')}</div>` : `<div class="feedback-start"><p>从样本记录提交漏提、误提或映射反馈。</p><button class="button secondary" data-action="demo-case">试试回声漏提案例 ${icon('arrow', 16)}</button></div>`}
        </section>
        <section class="card history">
          <div class="section-head"><h2>版本历史</h2></div>
          <div class="history-items">${[...state.versions].reverse().map((item) => `
            <article class="history-item"><div>${versionPill(item.id)} ${item.id === state.currentVersion ? pill('生效中', 'tag-green') : ''}</div>
              <p>${escapeHtml(item.reason)}</p><small>${formatTime(item.time)}${item.parent ? ' · 基于 v' + item.parent : ''}</small>
              <div class="feedback-actions">
                ${item.replay ? `<button class="button text-button" data-action="archived" data-value="${item.id}">查看回放</button>` : ''}
                ${item.id !== state.currentVersion ? `<button class="button text-button" data-action="load-version" data-value="${item.id}">载入为草稿</button>` : ''}
              </div>
            </article>`).join('')}</div>
        </section>
      </div>
    </div>`;
}

function replayCard(result, title, candidate, config = result.config) {
  const baseline = state.versions.find(({ id }) => id === result.baseline).config;
  const metrics = [
    ['truePositive', '正确提取'], ['falsePositive', '误提'], ['falseNegative', '漏提'],
  ];
  const labels = (ids, version) => ids.map((id) => escapeHtml(rule(id, version).label)).join('、') || '—';
  const personal = (rows, version) => rows.map(({ recipientId, ruleId }) =>
    profile(recipientId).name + ' · ' + escapeHtml(rule(ruleId, version).label)).join('、') || '无推送';
  const evidence = (sample) => {
    if (!sample.checks) return '';
    const signals = sample.checks.filter(({ include }) => include.length).map(({ include, exclude }) =>
      exclude.length ? '排除词 ' + exclude.join('、') : '命中词 ' + include.join('、'));
    return '<small>' + escapeHtml(signals.join(' · ') || '无命中词') + '</small>';
  };
  const rows = [...result.rows].sort((a, b) => Number(b.changed) - Number(a.changed));
  return `<section class="card replay" data-replay>
    <div class="section-head"><div><h2>${title}</h2><p>同一组 ${rows.length} 条缓存样本 · 变化 ${result.summary.changed} 条 · 按 Mock 标注评估</p></div></div>
    <div class="replay-summary">${metrics.map(([key, label]) => `<div><span>${label}</span><strong>${result.summary.before[key]} ${icon('arrow', 16)} ${result.summary.after[key]}</strong></div>`).join('')}</div>
    <div class="table-scroll"><table class="replay-table">
      <thead><tr><th>样本</th><th>Mock 标注</th><th>v${result.baseline}</th><th>${candidate}</th></tr></thead>
      <tbody>${rows.map(({ eventId, expected, before, after, changed }) => `<tr class="${changed ? 'replay-changed' : ''}">
        <td><strong>${escapeHtml(cached(eventId).summary)}</strong><small>${eventId}${changed ? ' · 结果变化' : ''}</small></td>
        <td>${labels(expected, baseline)}</td>
        <td>${labels(before.actual, baseline)}${changed ? evidence(before) : ''}<small>${personal(before.personal, baseline)}</small></td>
        <td>${labels(after.actual, config)}${changed ? evidence(after) : ''}<small>${personal(after.personal, config)}</small></td>
      </tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

function render() {
  renderChrome();
  if (ui.view === 'pc') {
    main.innerHTML = '<div id="pc-workbench"></div>';
    mountPc(document.querySelector('#pc-workbench'));
    return;
  }
  main.innerHTML = {
    overview, processing: recordsView,
    delivery: deliveryView, definitions: definitionsView,
  }[ui.view]();
  const checkAll = main.querySelector('#record-check-all');
  if (checkAll) checkAll.indeterminate = records.checked.size > 0 && !checkAll.checked;
}

const presets = {
  'VOC-1018': { kind: '漏提', ruleId: 'audio', recipientId: 'audio', note: '会议回声属于音频异常，希望能进入会议体验监控。', field: 'include', terms: ['回声'] },
  'VOC-1020': { kind: '误提', ruleId: 'crash', recipientId: 'quality', note: '用户确认升级后已恢复，仍收到了崩溃闪退推送。', field: 'exclude', terms: ['没有再闪退', '没再闪退'] },
};

function showFeedback(eventId) {
  const run = currentRun();
  const event = cached(eventId);
  const version = state.versions.find(({ id }) => id === run.version);
  const preset = presets[eventId];
  const delivery = run.deliveries.find((item) => item.eventId === eventId);
  ui.feedbackContext = { eventId, runId: run.id };
  const option = (id, label, selected) => `<option value="${id}" ${id === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`;
  dialog.innerHTML = `<form id="feedback-form">
    <div class="section-head"><div><h2>反馈这条结果</h2><p>${event.id} · ${escapeHtml(event.summary)} · v${run.version}</p></div>
      <button type="button" class="icon-button" data-action="close-dialog" aria-label="关闭">${icon('x')}</button></div>
    <div class="dialog-body">
      <label>反馈类型<select name="kind">${['漏提', '误提', '映射调整'].map((kind) => option(kind, kind, preset?.kind ?? (delivery ? '误提' : '漏提'))).join('')}</select></label>
      <label>通用定义<select name="ruleId">${version.config.rules.map(({ id, label }) => option(id, label, preset?.ruleId ?? delivery?.ruleId)).join('')}</select></label>
      <label>使用方<select name="recipientId">${state.recipients.map(({ id, name, team }) => option(id, name + ' · ' + team, preset?.recipientId ?? delivery?.recipientId)).join('')}</select></label>
      <label class="note-field">反馈说明<textarea name="note" required maxlength="300" rows="3" placeholder="描述预期结果和目前的问题">${escapeHtml(preset?.note ?? '')}</textarea></label>
    </div>
    <div class="dialog-actions"><button type="button" class="button secondary" data-action="close-dialog">取消</button>
      <button class="button primary" type="submit">记录反馈</button></div>
  </form>`;
  dialog.showModal();
}

function clearReplay() {
  replay = null;
  const result = document.querySelector('#draft-result');
  if (result) result.replaceChildren();
  syncPublish();
}

function syncPublish() {
  const button = document.querySelector('[data-action="publish"]');
  if (button) button.disabled = !replay || !draft.reason.trim();
}

function linkFeedback(id) {
  const item = state.feedback.find((feedback) => feedback.id === id);
  if (draft.feedbackIds.includes(id)) {
    draft.feedbackIds = draft.feedbackIds.filter((feedbackId) => feedbackId !== id);
  } else {
    draft.feedbackIds.push(id);
    const preset = presets[item.eventId];
    if (preset?.kind === item.kind && preset.ruleId === item.ruleId) {
      const target = draft.config.rules.find(({ id: ruleId }) => ruleId === item.ruleId);
      target[preset.field] = [...new Set([...target[preset.field], ...preset.terms])];
      clearReplay();
    }
    if (!draft.reason.trim()) draft.reason = item.note;
  }
  render();
}

function openTrace(eventId, runId) {
  ui.runId = runId;
  ui.selected = eventId;
  ui.filter = 'all';
  records.tag = 'all';
  records.source = '';
  records.platform = '';
  records.checked.clear();
  records.selected = eventId;
  navigate('processing');
}

function scrollToReplay() {
  document.querySelector('[data-replay]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const actions = {
  view: (value) => navigate(value),
  run: async () => {
    state = await api('run', {});
    const run = state.runs.at(-1);
    ui.runId = run.id;
    ui.selected = run.eventIds[0];
    ui.filter = 'all';
    render();
    notify(`${batchName(run.id)}完成，新增 ${run.eventIds.length} 条，模拟推送 ${run.deliveries.length} 条。`);
  },
  filter: (value) => { ui.filter = value; render(); },
  select: (value) => { ui.selected = value; render(); },
  'record-tag': (value) => {
    records.tag = value;
    records.checked.clear();
    records.selected = null;
    render();
  },
  'open-record': (value) => {
    records.selected = value;
    render();
    const detail = document.getElementById('raw-record-detail');
    detail?.focus({ preventScroll: true });
    detail?.scrollIntoView({ block: 'nearest' });
  },
  'close-record': () => { records.selected = null; render(); },
  'reextract-records': async () => {
    const ids = [...records.checked];
    state = await api('records/reextract', { ids });
    records.checked.clear();
    render();
    notify(`已重新提炼 ${ids.length} 条数据，标签已更新。`);
  },
  'save-record-note': async (id) => {
    const note = records.notes.get(id) ?? state.recordNotes?.[id] ?? '';
    state = await api('records/note', { id, note });
    if (records.notes.get(id) === note) records.notes.delete(id);
    render();
    notify('反馈已保存。');
  },
  'delivery-tab': (value) => { ui.deliveryTab = value; render(); },
  trace: (value, button) => openTrace(value, Number(button.dataset.run)),
  'demo-case': () => { openTrace('VOC-1018', 1); showFeedback('VOC-1018'); },
  feedback: (value) => showFeedback(value),
  'close-dialog': () => dialog.close(),
  'link-feedback': (value) => linkFeedback(Number(value)),
  fresh: () => { newDraft(); render(); },
  'load-version': (value) => {
    const item = state.versions.find(({ id }) => id === Number(value));
    newDraft(item.config, '重新评估 v' + item.id + ' 的定义');
    render();
    notify('已载入为草稿。');
  },
  archived: (value) => {
    ui.archivedVersion = Number(value);
    render();
    document.querySelector('.definition-main > [data-replay]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  compare: async () => {
    const input = JSON.stringify({ baseVersion: draft.baseVersion, config: draft.config });
    const result = await api('compare', JSON.parse(input));
    if (input !== JSON.stringify({ baseVersion: draft.baseVersion, config: draft.config })) {
      notify('草稿已有改动，请重新回放。', true);
      return;
    }
    replay = result;
    ui.archivedVersion = null;
    render();
    scrollToReplay();
  },
  publish: async () => {
    const { fingerprint, sampleIds } = replay;
    state = await api('publish', { ...draft, fingerprint, sampleIds });
    newDraft();
    ui.archivedVersion = state.currentVersion;
    render();
    notify('v' + state.currentVersion + ' 已发布，将用于下一批处理。');
  },
};

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  event.preventDefault();
  const action = actions[button.dataset.action];
  if (busy) return;
  busy = true;
  try {
    await action(button.dataset.value, button);
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy = false;
  }
});

document.addEventListener('input', (event) => {
  const input = event.target;
  const { field, index, key } = input.dataset;
  if (field === 'record-note') records.notes.set(input.dataset.id, input.value);
  if (field === 'reason') {
    draft.reason = input.value;
    syncPublish();
  }
  if (field === 'rule') {
    const item = draft.config.rules[index];
    item[key] = key === 'label' ? input.value : input.value.split(/[,，、\n]/).map((part) => part.trim()).filter(Boolean);
    if (key === 'label') {
      for (const label of document.querySelectorAll(`[data-label-for="${item.id}"]`)) label.textContent = input.value;
    }
    clearReplay();
  }
});

document.addEventListener('change', (event) => {
  const { field, index } = event.target.dataset;
  const { value, checked } = event.target;
  if (field === 'run') {
    ui.runId = Number(value);
    ui.selected = null;
    ui.filter = 'all';
    render();
  } else if (field === 'record-source' || field === 'record-platform') {
    const control = `[data-field="${field}"]`;
    records[field.slice('record-'.length)] = value;
    records.checked.clear();
    records.selected = null;
    render();
    main.querySelector(control)?.focus();
  } else if (field === 'record-check' || field === 'record-check-all') {
    if (field === 'record-check-all') {
      records.checked = new Set(checked ? filteredRecords(recordTags()).map(({ id }) => id) : []);
    } else if (checked) records.checked.add(value);
    else records.checked.delete(value);
    const controlId = event.target.id;
    render();
    document.getElementById(controlId)?.focus();
  } else if (field === 'recipient') {
    ui.recipient = value;
    render();
  } else if (field === 'platform') {
    draft.config.mappings[index].platform = value;
    clearReplay();
  } else if (field === 'subscription') {
    const mapping = draft.config.mappings[index];
    mapping.ruleIds = checked ? [...mapping.ruleIds, value] : mapping.ruleIds.filter((id) => id !== value);
    clearReplay();
  }
});

dialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  busy = true;
  try {
    const input = { ...Object.fromEntries(new FormData(event.target)), ...ui.feedbackContext };
    state = await api('feedback', input);
    dialog.close();
    if (!draft || draft.baseVersion !== state.currentVersion) newDraft();
    ui.view = 'definitions';
    linkFeedback(state.feedback.at(-1).id);
    navigate('definitions');
    notify('反馈已记录，并关联到当前草稿。');
  } catch (error) {
    notify(error.message, true);
  } finally {
    busy = false;
  }
});

window.addEventListener('popstate', () => { ui.view = getView(); render(); });

try {
  state = await api('state');
  render();
} catch (error) {
  main.innerHTML = empty('无法读取本地数据。' + error.message);
}
