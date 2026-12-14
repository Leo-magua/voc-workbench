const pages = {
  overview: { label: '数据总览', icon: 'heatmap', subtitle: '多日时段热力分布与 VOC 明细联动' },
  captures: { label: '抓取日志', icon: 'capture', subtitle: '15 分钟窗口采集监控与缺口补拉', adminOnly: true },
  denoise: { label: '数据去噪', icon: 'filter', subtitle: '去噪标准管理、标记时间记录与 VOC 样本验证', adminOnly: true },
  pushes: { label: '推送记录', icon: 'send', subtitle: '15 分钟推送与每周周报飞书回执' },
  definitions: { label: '问题定义', icon: 'book', subtitle: '目标问题标签、线索词与判定口径' },
  users: { label: '账号与权限', icon: 'users', subtitle: '工号口令维护、角色控制与专属问题定义分配', adminOnly: true },
  settings: { label: '系统设置', icon: 'settings', subtitle: '主页去噪显示与原始内容显示模式切换', adminOnly: true },
};

const coverageLabels = { covered: '抓取完成', missing: '漏抓', partial: '未抓完整', error: '抓取失败' };
const taskLabels = { queued: '待执行', running: '执行中', done: '已完成', failed: '执行失败' };
const processingLabels = { pending: '待处理', running: '处理中', done: '已处理', failed: '处理失败', not_selected: '未选入' };
const matchFieldLabels = {
  all: '全部字段（标题+正文+标签+渠道）',
  text: '标题与正文',
  title: '仅标题',
  tags: '仅平台标签',
  channel: '仅来源渠道',
};
const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const formatNumber = new Intl.NumberFormat('zh-CN');

const icons = {
  logo: '<path d="M3 12h3.2l2.3-6 3.5 12 3.5-12 2.3 6H21"/>',
  heatmap: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  capture: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  filter: '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5Z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  refresh: '<path d="M20 7v4h-4M4 17v-4h4M5 9a8 8 0 0 1 14-2l1 4m-16 2 1 4a8 8 0 0 0 14-2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  tag: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z"/><line x1="7" y1="7" x2="7.01" y2="7"/>',
  sparkle: '<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  expand: '<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
};

const icon = (name, size = 16) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.layers}</svg>`;

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const localTime = (seconds) => new Date((seconds + 8 * 3600) * 1000).toISOString();
const localDate = (seconds = Date.now() / 1000) => localTime(seconds).slice(0, 10);
const clock = (seconds) => localTime(seconds).slice(11, 16);
const clockSeconds = (seconds) => localTime(seconds).slice(11, 19);
const dateTime = (seconds) => `${localDate(seconds)} ${clock(seconds)}`;
const dateTimeSeconds = (seconds) => `${localDate(seconds)} ${clockSeconds(seconds)}`;
const windowTime = (start, end) => `${clock(start)}–${clock(end)}`;
const count = (value) => formatNumber.format(value ?? 0);
const compactCount = (value) => {
  if (value === null || value === undefined) return '—';
  if (value >= 10000) return (value / 1000).toFixed(1) + 'k';
  if (value >= 1000) return (value / 1000).toFixed(1) + 'k';
  return String(value);
};
const dayStartSeconds = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d, -8, 0, 0) / 1000);
};
const shiftDate = (isoDate, deltaDays) => {
  const sec = dayStartSeconds(isoDate) + deltaDays * 86400;
  return localDate(sec);
};
const formatWeekday = (isoDate) => {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return weekdays[dt.getUTCDay()];
};

const dateHref = (date) => '#captures/' + date;
const batchHref = (start) => '#captures/batch/' + start;
const overviewSlotHref = (start) => '#overview/' + start;
const empty = (message, sub = '') => `
  <div class="empty wb-empty">
    <span class="wb-empty-icon">${icon('layers', 24)}</span>
    <strong>${escape(message)}</strong>
    ${sub ? `<p>${escape(sub)}</p>` : ''}
  </div>`;
const pill = (label, kind = '') => `<span class="pill ${kind}">${escape(label)}</span>`;

function readRoute() {
  const raw = location.hash.slice(1);
  const [page, segment, third] = raw.split('/');
  if (page === 'pushes' || page === 'definitions' || page === 'denoise' || page === 'settings' || page === 'users') {
    return { page };
  }
  if (page === 'captures') {
    if (segment === 'batch' && /^\d{1,12}$/.test(third || '')) {
      return { page: 'batch', start: Number(third), day: localDate(Number(third)) };
    }
    const day = /^\d{4}-\d{2}-\d{2}$/.test(segment || '') ? segment : '';
    return { page: 'captures', day };
  }
  if (page === 'overview' && /^\d{1,12}$/.test(segment || '')) {
    return { page: 'overview', start: Number(segment) };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(segment || '') && !page) {
    return { page: 'overview', date: segment };
  }
  return { page: 'overview' };
}

let unauthorizedHandler = null;

async function authApi(path, body) {
  const response = await fetch('/api/auth/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '身份验证失败。');
  return data;
}

async function api(path, query, body) {
  const filteredQuery = query
    ? Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''))
    : undefined;
  const url = '/api/workbench/' + path + (filteredQuery && Object.keys(filteredQuery).length ? '?' + new URLSearchParams(filteredQuery) : '');
  const response = await fetch(url, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (response.status === 401) {
    unauthorizedHandler?.(data.error || '登录状态已失效，请重新登录。');
    throw new Error(data.error || '请先登录。');
  }
  if (!response.ok) throw new Error(data.error || '读取工作台失败。');
  return data;
}

function processingBadge(receipt) {
  if (!receipt || !receipt.status) return `<span class="wb-proc-badge proc-none">未记录</span>`;
  const status = receipt.status;
  const label = (processingLabels[status] || '未记录') + (receipt.api ? ' · API' : '');
  const cls = {
    done: 'proc-done',
    running: 'proc-running',
    pending: 'proc-pending',
    failed: 'proc-failed',
    not_selected: 'proc-muted',
  }[status] || 'proc-none';
  return `<span class="wb-proc-badge ${cls}"><i></i>${escape(label)}</span>`;
}

function coverageBadge(coverage) {
  const cls = {
    covered: 'tag-green',
    missing: 'tag-warn',
    partial: 'tag-blue',
    error: 'tag-danger',
  }[coverage] || 'tag-neutral';
  return pill(coverageLabels[coverage] || coverage, cls);
}

function pager(data, actionName = 'page') {
  if (!data) return '';
  const pagesCount = Math.ceil(data.total / data.pageSize);
  if (pagesCount < 2) return '';
  return `<div class="wb-pager">
    <span class="wb-pager-info">共 <strong>${count(data.total)}</strong> 条 · 第 ${data.page + 1} / ${pagesCount} 页</span>
    <div class="wb-pager-btns">
      <button class="button secondary wb-btn-sm" data-action="${actionName}" data-page="0" ${data.page === 0 ? 'disabled' : ''}>首页</button>
      <button class="button secondary wb-btn-sm" data-action="${actionName}" data-page="${data.page - 1}" ${data.page === 0 ? 'disabled' : ''}>${icon('chevronLeft', 14)} 上一页</button>
      <button class="button secondary wb-btn-sm" data-action="${actionName}" data-page="${data.page + 1}" ${data.page + 1 >= pagesCount ? 'disabled' : ''}>下一页 ${icon('chevronRight', 14)}</button>
      <button class="button secondary wb-btn-sm" data-action="${actionName}" data-page="${pagesCount - 1}" ${data.page + 1 >= pagesCount ? 'disabled' : ''}>末页</button>
    </div>
  </div>`;
}

function heatLevel(val, maxVal, coverage) {
  if (coverage === 'missing') return 'hm-missing';
  if (coverage === 'error') return 'hm-error';
  if (!val || val <= 0) return coverage === 'partial' ? 'hm-partial hm-level-0' : 'hm-level-0';
  const ratio = maxVal > 0 ? val / maxVal : 0;
  let lvl = 'hm-level-1';
  if (ratio >= 0.75) lvl = 'hm-level-4';
  else if (ratio >= 0.45) lvl = 'hm-level-3';
  else if (ratio >= 0.18) lvl = 'hm-level-2';
  return (coverage === 'partial' ? 'hm-partial ' : '') + lvl;
}

function renderBatchTableSection(view, data, selectedSlotInfo, siblingSlots = []) {
  const isAdmin = view.user?.role === 'admin';
  const hasBatch = Boolean(data);
  const slotStart = selectedSlotInfo?.start ?? data?.start;
  const slotEnd = selectedSlotInfo?.end ?? (slotStart ? slotStart + 900 : null);
  const slotDate = slotStart ? localDate(slotStart) : '';
  const slotCoverage = selectedSlotInfo?.coverage ?? (hasBatch ? 'covered' : 'missing');
  const slotReqStatus = selectedSlotInfo?.request_status;
  const requested = ['queued', 'running'].includes(slotReqStatus);

  const siblingNav = siblingSlots.length > 1 ? `
    <div class="wb-subslots" role="group" aria-label="同小时 15 分钟窗口切换">
      <span class="wb-subslots-label">${icon('clock', 14)} 当前小时细分窗口：</span>
      ${siblingSlots.map((s) => {
        const isCurrent = s.start === slotStart;
        const covClass = s.coverage === 'covered' ? 'is-covered' : s.coverage === 'missing' ? 'is-missing' : 'is-warn';
        return `<button type="button" class="wb-subslot-pill ${covClass} ${isCurrent ? 'is-active' : ''}"
          data-action="select-slot" data-start="${s.start}" aria-pressed="${isCurrent}">
          <span class="mono">${escape(windowTime(s.start, s.end))}</span>
          <strong>${s.coverage === 'missing' ? '漏抓' : count(s.count ?? 0) + ' 条'}</strong>
        </button>`;
      }).join('')}
    </div>` : '';

  if (!hasBatch) {
    if (!slotStart) {
      return `<section class="card wb-detail-card" aria-label="本批 VOC">
        ${empty('请在上方热力图中点击任意数据块', '选中热力图中的时间块后，这里会联动显示该窗口的 VOC 原始记录、识别结果与 AI 处理状态。')}
      </section>`;
    }
    return `<section class="card wb-detail-card" id="wb-detail-panel" aria-label="本批 VOC">
      <div class="wb-slot-banner is-gap">
        <div class="wb-slot-banner-info">
          <div class="wb-slot-title">
            <span class="wb-slot-badge">${icon('clock', 15)} ${escape(slotDate)} · ${escape(windowTime(slotStart, slotEnd))}</span>
            ${coverageBadge(slotCoverage)}
            ${slotReqStatus ? pill('补拉' + taskLabels[slotReqStatus], 'tag-blue') : ''}
          </div>
          <p class="wb-slot-desc">该 15 分钟时间窗口尚未完成采集（状态：${escape(coverageLabels[slotCoverage] || slotCoverage)}），暂时没有可展示的 VOC 记录。</p>
        </div>
        ${isAdmin ? `<div class="wb-slot-banner-actions">
          ${!requested ? `<button class="button primary" data-action="backfill" data-start="${slotStart}" aria-label="生成 ${escape(windowTime(slotStart, slotEnd))} 补拉任务">${icon('capture', 15)} 生成补拉任务</button>` : ''}
          <a class="button secondary" href="${dateHref(slotDate)}">查看当日抓取日志</a>
        </div>` : ''}
      </div>
      ${siblingNav}
      ${empty('该时间段暂无已入库的 VOC 数据', isAdmin ? '你可以点击上方「生成补拉任务」加入采集队列，或在热力图中点击其他有颜色的数据块查看明细。' : '请在热力图中点击其他有颜色的数据块查看明细。')}
    </section>`;
  }

  const isDenoised = data.homeDenoiseMode === 'denoised';
  const topTags = (data.tagSummary || []).slice(0, 10);
  const statusTabs = [
    ['', '全部记录', data.count],
    ['labeled', '已识别问题', data.labeledCount ?? 0],
    ['unlabeled', '未命中问题', data.unlabeledCount ?? Math.max(0, data.count - (data.labeledCount ?? 0))],
    ...(!isDenoised && data.noiseCount ? [['noise', '已标为噪声', data.noiseCount]] : []),
  ];

  const rowsHtml = data.rows.length ? `<div class="table-scroll"><table class="wb-table wb-records">
    <thead>
      <tr>
        ${isAdmin ? '<th scope="col" class="wb-col-check"><span class="sr-only">选择</span></th>' : ''}
        <th scope="col" class="wb-col-voc">原始 VOC 反馈</th>
        <th scope="col" class="wb-col-tags">平台标签</th>
        <th scope="col" class="wb-col-labels">AI 识别结果</th>
        <th scope="col" class="wb-col-engine">Python</th>
        <th scope="col" class="wb-col-engine">Hermes</th>
      </tr>
    </thead>
    <tbody>${data.rows.map((row) => {
      const hasLabels = row.labels && row.labels.length > 0;
      const openAttr = view.expandAll ? 'open' : '';
      const labelItems = row.labelMeta?.length
        ? row.labelMeta
        : (row.labels || []).map((name) => ({ name, scope: 'common' }));
      return `<tr class="${hasLabels ? 'wb-row-hit' : ''} ${row.noise ? 'wb-row-noise' : ''}">
        ${isAdmin ? `<td class="wb-col-check"><input type="checkbox" data-record="${escape(row.id)}" aria-label="选择 ${escape(row.id)}"></td>` : ''}
        <td class="wb-col-voc">
          <details class="wb-record" ${openAttr}>
            <summary>
              <span class="wb-record-title">${escape(row.title || '无标题')}</span>
              ${!view.expandAll && row.text ? `<span class="wb-record-snippet">${escape(row.text.slice(0, 72))}${row.text.length > 72 ? '…' : ''}</span>` : ''}
            </summary>
            <div class="wb-original">${escape(row.text || '无原文')}</div>
          </details>
          <div class="wb-record-meta">
            <span class="mono wb-id-chip">${escape(row.id)}</span>
            ${row.channel ? `<span class="wb-channel-chip">${escape(row.channel)}</span>` : ''}
            ${row.noise ? `<span class="pill tag-warn" title="命中去噪标准：${escape((row.noiseRules || []).join('、'))}">噪声${row.noiseRules?.length ? ' · ' + escape(row.noiseRules[0]) : ''}</span>` : ''}
          </div>
        </td>
        <td class="wb-col-tags"><div class="pills">${row.tags.map((tag) =>
          `<button type="button" class="pill tag-clickable ${view.tag === tag ? 'tag-active' : ''}" data-action="quick-tag" data-tag="${escape(tag)}" title="按标签「${escape(tag)}」筛选">${escape(tag)}</button>`
        ).join('') || '<span class="wb-dash">—</span>'}</div></td>
        <td class="wb-col-labels"><div class="pills">${labelItems.map((lb) => {
          const isCustom = lb.scope === 'custom';
          const cls = isCustom ? 'tag-custom' : 'tag-green';
          const prefix = isCustom ? '专属 · ' : '';
          return `<button type="button" class="pill ${cls} tag-clickable ${view.tag === lb.name ? 'tag-active' : ''}" data-action="quick-tag" data-tag="${escape(lb.name)}" title="${isCustom ? '个人专属问题定义命中 · ' : '平台通用问题定义命中 · '}点击按「${escape(lb.name)}」筛选">${icon('sparkle', 12)} ${prefix}${escape(lb.name)}</button>`;
        }).join('') || '<span class="wb-muted-text">未命中</span>'}</div></td>
        <td class="wb-col-engine">${processingBadge(row.processing.python)}</td>
        <td class="wb-col-engine">${processingBadge(row.processing.hermes)}</td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>` : empty('当前筛选条件下没有匹配的 VOC 记录', '请尝试切换标签、状态或清空搜索关键词。');

  return `<section class="card wb-detail-card" id="wb-detail-panel" aria-label="本批 VOC">
    <div class="wb-slot-banner">
      <div class="wb-slot-banner-info">
        <div class="wb-slot-title">
          <span class="wb-slot-badge">${icon('clock', 15)} ${escape(slotDate)} · ${escape(windowTime(data.start, data.end))}</span>
          ${coverageBadge(slotCoverage)}
          <span class="wb-slot-metric">${isDenoised ? '去噪后有效' : '原始全量'} <strong>${count(data.count)}</strong> 条</span>
          ${data.noiseCount ? `<span class="wb-slot-metric">${isDenoised ? `已过滤噪声 <strong>${count(data.noiseCount)}</strong> 条` : `含已标记噪声 <strong>${count(data.noiseCount)}</strong> 条`}</span>` : ''}
          <span class="wb-slot-metric wb-metric-green">命中问题 <strong>${count(data.labeledCount ?? 0)}</strong> 条</span>
        </div>
        <p class="wb-slot-desc">${isAdmin
          ? '点击表格中的标题可展开完整反馈原文，点击任意标签胶囊可快速过滤同类反馈。'
          : '仅展示您有权限查看的通用及专属问题识别结果；点击标题可展开反馈原文。'}</p>
      </div>
      <div class="wb-slot-banner-actions">
        ${isAdmin && slotCoverage !== 'covered' && !requested
          ? `<button class="button secondary" data-action="backfill" data-start="${data.start}" aria-label="生成 ${escape(windowTime(data.start, data.end))} 补拉任务">${icon('capture', 15)} 生成补拉任务</button>`
          : ''}
        ${isAdmin ? `<a class="button secondary wb-btn-sm" href="#settings">${icon('settings', 14)} ${isDenoised ? '当前：去噪视图' : '当前：原始视图'}</a>` : ''}
        <button class="button secondary" data-action="toggle-expand">${icon('expand', 14)} ${view.expandAll ? '收起全部原文' : '展开全部原文'}</button>
        <button class="button secondary" data-action="refresh">${icon('refresh', 14)} 刷新结果</button>
      </div>
    </div>
    ${siblingNav}
    <div class="wb-batch-filter-bar">
      <div class="tabs wb-status-tabs" role="tablist" aria-label="识别状态筛选">
        ${statusTabs.map(([st, label, num]) => `
          <button type="button" data-action="batch-status" data-status="${st}" aria-pressed="${(view.status || '') === st}">
            ${escape(label)} <span>${count(num)}</span>
          </button>`).join('')}
      </div>
      <div class="wb-search-wrap">
        <span class="wb-search-icon">${icon('search', 15)}</span>
        <input id="batch-search" type="search" value="${escape(view.query || '')}" placeholder="搜索标题、正文、ID 或渠道…" aria-label="搜索 VOC">
        ${view.query ? `<button type="button" class="wb-search-clear" data-action="clear-search" aria-label="清空搜索">×</button>` : ''}
      </div>
    </div>
    ${topTags.length ? `
    <div class="wb-quick-tags" aria-label="高频标签快捷筛选">
      <span class="wb-quick-tags-label">${icon('tag', 13)} 快捷标签：</span>
      <button type="button" class="wb-qtag ${!view.tag ? 'is-active' : ''}" data-action="quick-tag" data-tag="">全部 (${count(data.count)})</button>
      ${topTags.map((t) => `
        <button type="button" class="wb-qtag ${t.kind === 'label' ? 'is-label' : ''} ${view.tag === t.name ? 'is-active' : ''}"
          data-action="quick-tag" data-tag="${escape(t.name)}">
          ${escape(t.name)} <span>${count(t.count)}</span>
        </button>`).join('')}
    </div>` : ''}
    <div class="wb-batch-tools">
      <div class="wb-tools">
        <label for="batch-tag">按标签筛选</label>
        <select id="batch-tag">
          <option value="">全部标签</option>
          ${data.tags.map((tag) => `<option value="${escape(tag)}" ${view.tag === tag ? 'selected' : ''}>${escape(tag)}</option>`).join('')}
        </select>
        <span class="wb-filter-summary">当前匹配 <strong>${count(data.total)}</strong> 条</span>
        ${view.tag || view.query || view.status ? `<button type="button" class="button text-button wb-btn-sm" data-action="reset-filters">重置筛选</button>` : ''}
      </div>
      ${isAdmin ? `<div class="wb-tools">
        <span id="selection-count" class="wb-selection-pill" aria-live="polite">已选 0 条</span>
        <button class="button text-button" data-action="select-all" ${!data.total ? 'disabled' : ''}>全选筛选结果</button>
        <button class="button text-button" data-action="clear" disabled>清空</button>
        <button class="button primary" data-action="reprocess" disabled>${icon('sparkle', 15)} 交给 AI 重新处理</button>
      </div>` : ''}
    </div>
    ${isAdmin && data.request ? `<div class="wb-request" role="status">
      <span class="wb-request-dot ${data.request.status}"></span>
      重新处理任务 <strong>#${data.request.id}</strong> · 共 ${count(data.request.count)} 条记录 · 状态：<strong>${escape(taskLabels[data.request.status] || data.request.status)}</strong>
    </div>` : ''}
    ${rowsHtml}
    ${pager(data)}
  </section>`;
}

function overviewView(view) {
  const hm = view.heatmap;
  const summary = hm.summary || {};
  const isDenoised = hm.homeDenoiseMode === 'denoised';
  const hitRate = summary.totalCases ? ((summary.labeledCases / summary.totalCases) * 100).toFixed(1) + '%' : '0.0%';
  const covRate = summary.totalWindows ? Math.round((summary.coveredWindows / summary.totalWindows) * 100) + '%' : '—';

  const kpis = [
    {
      icon: 'layers',
      label: isDenoised ? '去噪后有效 VOC' : '原始全量 VOC',
      value: count(summary.totalCases),
      unit: '条',
      desc: isDenoised
        ? `已过滤 ${count(summary.noiseCases ?? 0)} 条噪声（原始共 ${count(summary.rawTotalCases ?? summary.totalCases)} 条）`
        : `当前展示全量数据（含已标记噪声 ${count(summary.noiseCases ?? 0)} 条）`,
      tone: 'green',
    },
    {
      icon: 'sparkle',
      label: '已识别问题反馈',
      value: count(summary.labeledCases),
      unit: '条',
      desc: `问题检出率 ${hitRate} · 窗口覆盖率 ${covRate}`,
      tone: 'emerald',
    },
    {
      icon: 'filter',
      label: '已标记噪声数据',
      value: count(summary.noiseCases ?? 0),
      unit: '条',
      desc: `共 ${count(summary.rulesCount ?? 0)} 条去噪标准 · 当前主页：${isDenoised ? '去噪后显示' : '原始内容显示'}`,
      tone: 'blue',
    },
    {
      icon: 'capture',
      label: '待补拉 / 缺口窗口',
      value: count(summary.missingWindows),
      unit: '个',
      desc: summary.missingWindows > 0 ? `队列中 ${count(summary.queuedRequests)} 个任务 · 飞书推送 ${count(summary.pushSuccess)} 次` : `全部覆盖 · 飞书成功推送 ${count(summary.pushSuccess)} 次`,
      tone: summary.missingWindows > 0 ? 'amber' : 'neutral',
    },
  ];

  // Determine active days and hours for the heatmap
  const allDays = hm.matrix || [];
  const rowsToShow = view.hmActiveDaysOnly
    ? allDays.filter((d) => d.slots.length > 0)
    : allDays;
  const displayDays = rowsToShow.length ? rowsToShow : allDays;

  // Determine hour range: either full 0..23 or active hours range with padding
  let minHour = 0;
  let maxHour = 23;
  if (view.hmHourScope === 'active') {
    let foundMin = 24;
    let foundMax = -1;
    for (const dayRow of displayDays) {
      const dStart = dayStartSeconds(dayRow.date);
      for (const s of dayRow.slots) {
        const h = Math.floor((s.start - dStart) / 3600);
        if (h >= 0 && h < 24) {
          if (h < foundMin) foundMin = h;
          if (h > foundMax) foundMax = h;
        }
      }
    }
    if (foundMax >= foundMin) {
      minHour = Math.max(0, foundMin - 1);
      maxHour = Math.min(23, foundMax + 1);
      if (maxHour - minHour < 5) {
        minHour = Math.max(0, minHour - 1);
        maxHour = Math.min(23, minHour + 5);
      }
    }
  }

  const metricKey = view.hmMetric === 'labeled' ? 'labeled' : 'count';
  const granularity = view.hmGranularity || 'slot'; // 'slot' (15-min) or 'hour' (60-min)

  // Compute max value for color scaling and find selected slot metadata
  let maxCellValue = 1;
  let selectedSlotInfo = null;
  let siblingSlots = [];

  for (const dayRow of allDays) {
    const dStart = dayStartSeconds(dayRow.date);
    for (const s of dayRow.slots) {
      if (s.start === view.selectedStart) {
        selectedSlotInfo = s;
        const selectedHour = Math.floor((s.start - dStart) / 3600);
        siblingSlots = dayRow.slots.filter((item) => Math.floor((item.start - dStart) / 3600) === selectedHour);
      }
    }
  }

  // Build columns for heatmap
  const columns = [];
  if (granularity === 'hour') {
    for (let h = minHour; h <= maxHour; h++) {
      columns.push({
        key: h,
        label: `${String(h).padStart(2, '0')}:00`,
        subLabel: `${String(h).padStart(2, '0')}时`,
        hour: h,
      });
    }
  } else {
    // 15-min slot columns within [minHour, maxHour]
    // To keep horizontal view clean if range is wide, collect all active 15-min offsets or full range
    const activeQuarterOffsets = new Set();
    for (const dayRow of displayDays) {
      const dStart = dayStartSeconds(dayRow.date);
      for (const s of dayRow.slots) {
        const idx = Math.floor((s.start - dStart) / 900);
        if (idx >= 0 && idx < 96) activeQuarterOffsets.add(idx);
      }
    }
    if (view.hmHourScope === 'active' && activeQuarterOffsets.size > 0 && activeQuarterOffsets.size <= 24) {
      const sortedIdx = [...activeQuarterOffsets].sort((a, b) => a - b);
      const firstIdx = Math.max(0, sortedIdx[0] - 1);
      const lastIdx = Math.min(95, sortedIdx[sortedIdx.length - 1] + 1);
      for (let idx = firstIdx; idx <= lastIdx; idx++) {
        const h = Math.floor(idx / 4);
        const m = (idx % 4) * 15;
        columns.push({
          key: idx,
          label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
          idx,
        });
      }
    } else {
      for (let h = minHour; h <= maxHour; h++) {
        for (let q = 0; q < 4; q++) {
          const idx = h * 4 + q;
          const m = q * 15;
          columns.push({
            key: idx,
            label: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
            idx,
          });
        }
      }
    }
  }

  // Calculate maxCellValue across rendered grid
  for (const dayRow of displayDays) {
    const dStart = dayStartSeconds(dayRow.date);
    if (granularity === 'hour') {
      for (const col of columns) {
        const hSlots = dayRow.slots.filter((s) => Math.floor((s.start - dStart) / 3600) === col.hour);
        const sumVal = hSlots.reduce((acc, s) => acc + (s[metricKey] || 0), 0);
        if (sumVal > maxCellValue) maxCellValue = sumVal;
      }
    } else {
      for (const s of dayRow.slots) {
        const val = s[metricKey] || 0;
        if (val > maxCellValue) maxCellValue = val;
      }
    }
  }

  const heatmapTableHtml = displayDays.length && columns.length ? `
    <div class="wb-heatmap-scroll">
      <table class="wb-heatmap-table" role="grid" aria-label="VOC 时段热力图">
        <thead>
          <tr>
            <th scope="col" class="wb-hm-corner">日期 / 时段</th>
            <th scope="col" class="wb-hm-day-sum">当日汇总</th>
            ${columns.map((col) => `<th scope="col" class="wb-hm-col-head"><span class="mono">${escape(col.label)}</span></th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${displayDays.map((dayRow) => {
            const dStart = dayStartSeconds(dayRow.date);
            const slotMap = new Map(dayRow.slots.map((s) => [Math.floor((s.start - dStart) / 900), s]));
            return `<tr>
              <th scope="row" class="wb-hm-date-cell">
                <div class="wb-hm-date-main">
                  <strong>${escape(dayRow.date.slice(5))}</strong>
                  <small>${escape(formatWeekday(dayRow.date))}</small>
                </div>
              </th>
              <td class="wb-hm-sum-cell">
                <span class="wb-hm-sum-num">${count(dayRow.totalCount)}</span>
                ${dayRow.labeledCount ? `<small class="wb-hm-sum-hit">命中 ${count(dayRow.labeledCount)}</small>` : `<small class="wb-hm-sum-muted">${dayRow.slots.length ? '0 命中' : '无记录'}</small>`}
              </td>
              ${columns.map((col) => {
                if (granularity === 'hour') {
                  const hSlots = [];
                  for (let q = 0; q < 4; q++) {
                    const s = slotMap.get(col.hour * 4 + q);
                    if (s) hSlots.push(s);
                  }
                  if (!hSlots.length) {
                    return `<td class="wb-hm-td"><span class="wb-hm-empty-slot" title="${escape(dayRow.date)} ${escape(col.label)} · 未在采集范围"></span></td>`;
                  }
                  const totalVal = hSlots.reduce((acc, s) => acc + (s[metricKey] || 0), 0);
                  const rawCount = hSlots.reduce((acc, s) => acc + (s.count || 0), 0);
                  const rawLabeled = hSlots.reduce((acc, s) => acc + (s.labeled || 0), 0);
                  const hasMissing = hSlots.some((s) => s.coverage === 'missing');
                  const hasError = hSlots.some((s) => s.coverage === 'error');
                  const hasPartial = hSlots.some((s) => s.coverage === 'partial');
                  const aggCoverage = hasError ? 'error' : hasPartial ? 'partial' : (hSlots.every((s) => s.coverage === 'missing') ? 'missing' : 'covered');
                  const isSelected = hSlots.some((s) => s.start === view.selectedStart);
                  const targetSlot = hSlots.find((s) => (s.count || 0) > 0) || hSlots.find((s) => s.coverage !== 'missing') || hSlots[0];
                  const cls = heatLevel(totalVal, maxCellValue, aggCoverage);
                  const tooltip = `${dayRow.date} ${String(col.hour).padStart(2, '0')}:00–${String(col.hour + 1).padStart(2, '0')}:00\n新增 VOC：${count(rawCount)} 条\n命中问题：${count(rawLabeled)} 条\n包含 ${hSlots.length} 个 15 分钟窗口${hasMissing ? '（含漏抓窗口）' : ''}`;
                  return `<td class="wb-hm-td">
                    <button type="button" class="wb-hm-cell ${cls} ${isSelected ? 'is-selected' : ''}"
                      data-action="select-slot" data-start="${targetSlot.start}"
                      aria-pressed="${isSelected}"
                      aria-label="${escape(dayRow.date)} ${escape(col.label)}，新增 ${count(rawCount)} 条，点击查看明细"
                      title="${escape(tooltip)}">
                      <span class="wb-hm-val">${aggCoverage === 'missing' ? '漏抓' : compactCount(totalVal)}</span>
                      <span class="wb-hm-minis">${[0, 1, 2, 3].map((q) => {
                        const sub = slotMap.get(col.hour * 4 + q);
                        if (!sub) return '<i class="mini-none"></i>';
                        return `<i class="mini-${sub.coverage}"></i>`;
                      }).join('')}</span>
                    </button>
                  </td>`;
                } else {
                  const s = slotMap.get(col.idx);
                  if (!s) {
                    return `<td class="wb-hm-td"><span class="wb-hm-empty-slot" title="${escape(dayRow.date)} ${escape(col.label)} · 未在采集范围"></span></td>`;
                  }
                  const val = s[metricKey] || 0;
                  const isSelected = s.start === view.selectedStart;
                  const cls = heatLevel(val, maxCellValue, s.coverage);
                  const range = windowTime(s.start, s.end);
                  const tooltip = `${dayRow.date} ${range}\n状态：${coverageLabels[s.coverage] || s.coverage}\n新增 VOC：${s.coverage === 'missing' ? '—' : count(s.count) + ' 条'}\n识别问题：${count(s.labeled || 0)} 条`;
                  return `<td class="wb-hm-td">
                    <button type="button" class="wb-hm-cell ${cls} ${isSelected ? 'is-selected' : ''}"
                      data-action="select-slot" data-start="${s.start}"
                      aria-pressed="${isSelected}"
                      aria-label="${escape(dayRow.date)} ${escape(range)}，${s.coverage === 'missing' ? '漏抓' : '新增 ' + count(s.count) + ' 条'}，点击查看明细"
                      title="${escape(tooltip)}">
                      <span class="wb-hm-val">${s.coverage === 'missing' ? '漏抓' : compactCount(val)}</span>
                      ${s.coverage === 'partial' ? '<span class="wb-hm-badge">未完</span>' : s.labeled > 0 && metricKey === 'count' ? `<span class="wb-hm-sub">${compactCount(s.labeled)} 命中</span>` : ''}
                    </button>
                  </td>`;
                }
              }).join('')}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>` : empty('所选日期范围内暂无采集窗口记录', hm.latestDate ? `最近有数据的日期为 ${hm.latestDate}，可点击右上角「跳至最新数据日」查看。` : '');

  const isAdmin = view.user?.role === 'admin';
  return `
    <div class="page-heading wb-heading">
      <div>
        <h1>VOC 数据总览与热力看板</h1>
        <p>${isAdmin
          ? '通过热力图直观洞察各日期与 15 分钟窗口的数据密度，点击任一数据块即可在下方联动查看具体 VOC 明细。'
          : '已按您的账号权限隔离识别结果：仅展示平台通用问题定义及分配给您的个人专属问题定义命中结果。'}</p>
      </div>
      <div class="wb-heading-actions">
        ${isAdmin ? `
          <a class="button secondary" href="#denoise">${icon('filter', 15)} 去噪标准 (${count(summary.rulesCount ?? 0)})</a>
          <a class="button secondary" href="#settings">${icon('settings', 15)} ${isDenoised ? '去噪显示中' : '原始显示中'}</a>
          <a class="button secondary" href="#captures">${icon('capture', 15)} 抓取日志</a>
        ` : `
          <a class="button secondary" href="#definitions">${icon('book', 15)} 查看我的问题定义</a>
        `}
        <button class="button secondary" data-action="refresh">${icon('refresh', 15)} 刷新看板</button>
      </div>
    </div>

    <div class="wb-kpi-grid" aria-label="核心统计指标">
      ${kpis.map((item) => `
        <div class="card wb-kpi-card tone-${item.tone}">
          <div class="wb-kpi-top">
            <span class="wb-kpi-label">${escape(item.label)}</span>
            <span class="wb-kpi-icon">${icon(item.icon, 18)}</span>
          </div>
          <div class="wb-kpi-value"><strong>${item.value}</strong> <small>${escape(item.unit)}</small></div>
          <p class="wb-kpi-desc">${escape(item.desc)}</p>
        </div>
      `).join('')}
    </div>

    <section class="card wb-heatmap-card" aria-label="VOC 时段热力图">
      <div class="wb-heatmap-header">
        <div>
          <h2>多日 × 时段 VOC 热力图</h2>
          <p>当前展示截至 <strong>${escape(hm.endDate)}</strong> 的 ${hm.days} 天窗口分布（UTC+8） · 点击色块联动下方列表</p>
        </div>
        <div class="wb-heatmap-controls">
          <div class="wb-seg-group" role="group" aria-label="热力图时间粒度">
            <button type="button" class="wb-seg-btn ${granularity === 'slot' ? 'is-active' : ''}" data-action="hm-granularity" data-value="slot">15 分钟块</button>
            <button type="button" class="wb-seg-btn ${granularity === 'hour' ? 'is-active' : ''}" data-action="hm-granularity" data-value="hour">按小时聚合</button>
          </div>
          <div class="wb-seg-group" role="group" aria-label="热力图时段范围">
            <button type="button" class="wb-seg-btn ${view.hmHourScope === 'active' ? 'is-active' : ''}" data-action="hm-hour-scope" data-value="active">聚焦活跃时段</button>
            <button type="button" class="wb-seg-btn ${view.hmHourScope === 'all' ? 'is-active' : ''}" data-action="hm-hour-scope" data-value="all">全天 24h</button>
          </div>
          <div class="wb-seg-group" role="group" aria-label="热力图色彩指标">
            <button type="button" class="wb-seg-btn ${metricKey === 'count' ? 'is-active' : ''}" data-action="hm-metric" data-value="count">新增条数</button>
            <button type="button" class="wb-seg-btn ${metricKey === 'labeled' ? 'is-active' : ''}" data-action="hm-metric" data-value="labeled">命中问题数</button>
          </div>
          <div class="wb-seg-group" role="group" aria-label="日期范围">
            <button type="button" class="wb-seg-btn ${!view.hmActiveDaysOnly && view.hmDays === 7 ? 'is-active' : ''}" data-action="hm-days" data-days="7">近 7 天</button>
            <button type="button" class="wb-seg-btn ${!view.hmActiveDaysOnly && view.hmDays === 14 ? 'is-active' : ''}" data-action="hm-days" data-days="14">近 14 天</button>
            <button type="button" class="wb-seg-btn ${view.hmActiveDaysOnly ? 'is-active' : ''}" data-action="hm-active-days">仅看有数据日</button>
          </div>
          <div class="wb-date-nav">
            <button type="button" class="button secondary wb-btn-sm" data-action="hm-shift-date" data-delta="-1" title="往前一天">${icon('chevronLeft', 14)}</button>
            <input id="hm-end-date" type="date" value="${escape(hm.endDate)}" max="${localDate()}" aria-label="热力图截止日期">
            <button type="button" class="button secondary wb-btn-sm" data-action="hm-shift-date" data-delta="1" title="往后一天">${icon('chevronRight', 14)}</button>
            ${hm.latestDate && hm.latestDate !== hm.endDate ? `<button type="button" class="button secondary wb-btn-sm" data-action="hm-jump-date" data-date="${escape(hm.latestDate)}">最新数据日 (${escape(hm.latestDate.slice(5))})</button>` : ''}
          </div>
        </div>
      </div>

      ${heatmapTableHtml}

      <div class="wb-heatmap-footer">
        <div class="wb-hm-legend" aria-label="热力图图例">
          <span>数据密度：</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-level-0"></i> 0 条</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-level-1"></i> 较少</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-level-2"></i> 中等</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-level-3"></i> 较多</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-level-4"></i> 密集</span>
          <span class="wb-legend-sep">|</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-partial"></i> 未抓完整</span>
          <span class="wb-legend-item"><i class="wb-legend-box hm-missing"></i> 漏抓缺口</span>
        </div>
        <div class="wb-hm-tip">
          提示：点击任意色块可在下方直接加载对应时段的 VOC 数据；漏抓窗口支持直接在下方一键发起补拉。
        </div>
      </div>
    </section>

    ${renderBatchTableSection(view, view.data, selectedSlotInfo, siblingSlots)}
  `;
}

function capturesView(view) {
  const { windows, latestDate, activeDates = [], stats = {} } = view.data;
  const filter = view.captureFilter || 'all';
  const filteredWindows = windows.filter((row) => {
    if (filter === 'covered') return row.coverage === 'covered';
    if (filter === 'gap') return row.coverage !== 'covered';
    if (filter === 'queued') return ['queued', 'running'].includes(row.request_status);
    return true;
  });

  const maxCount = Math.max(1, ...windows.map((w) => w.count || 0));
  const unrequestedGaps = windows.filter((w) => w.coverage !== 'covered' && !['queued', 'running'].includes(w.request_status));

  const kpis = [
    ['当日监控窗口', count(stats.totalWindows ?? windows.length), '个', `抓取完成 ${count(stats.coveredWindows ?? 0)} 个`],
    ['当日新增 VOC', count(stats.totalRecords ?? 0), '条', `识别目标问题 ${count(stats.labeledRecords ?? 0)} 条`],
    ['漏抓与未完窗口', count((stats.missingWindows ?? 0) + (stats.partialWindows ?? 0) + (stats.errorWindows ?? 0)), '个', stats.missingWindows ? `其中漏抓 ${count(stats.missingWindows)} 个` : '无漏抓缺口'],
    ['排队中补拉任务', count(stats.queuedBackfills ?? 0), '个', unrequestedGaps.length ? `尚有 ${count(unrequestedGaps.length)} 个缺口可补拉` : '所有缺口均已处理或入队'],
  ];

  const filterTabs = [
    ['all', '全部窗口', windows.length],
    ['covered', '抓取完成', windows.filter((w) => w.coverage === 'covered').length],
    ['gap', '漏抓 / 异常', windows.filter((w) => w.coverage !== 'covered').length],
    ['queued', '补拉队列中', windows.filter((w) => ['queued', 'running'].includes(w.request_status)).length],
  ];

  const content = filteredWindows.length ? `<div class="table-scroll"><table class="wb-table wb-captures">
    <thead>
      <tr>
        <th scope="col">时间窗口 (UTC+8)</th>
        <th scope="col">新增条数</th>
        <th scope="col">识别问题数</th>
        <th scope="col">抓取状态</th>
        <th scope="col">操作</th>
      </tr>
    </thead>
    <tbody>${filteredWindows.map((row) => {
      const covered = row.coverage === 'covered';
      const hasCapture = row.coverage !== 'missing';
      const requested = ['queued', 'running'].includes(row.request_status);
      const range = escape(windowTime(row.start, row.end));
      const pct = hasCapture && row.count ? Math.max(4, Math.round((row.count / maxCount) * 100)) : 0;
      return `<tr class="${!covered ? 'wb-row-gap' : ''}">
        <th scope="row">
          <div class="wb-win-cell">
            <span class="wb-win-dot cov-${row.coverage}"></span>
            ${hasCapture ? `<a class="wb-link mono" href="${batchHref(row.start)}">${range}</a>` : `<span class="mono">${range}</span>`}
          </div>
        </th>
        <td>
          ${hasCapture ? `<div class="wb-vol-cell">
            <strong class="mono">${count(row.count)}</strong>
            <div class="wb-vol-bar"><i style="width:${pct}%"></i></div>
          </div>` : '<span class="wb-dash">—</span>'}
        </td>
        <td>
          ${hasCapture ? (row.labeled ? `<span class="pill tag-green">${count(row.labeled)} 条</span>` : '<span class="wb-muted-text">0 条</span>') : '<span class="wb-dash">—</span>'}
        </td>
        <td>
          <div class="pills">
            ${coverageBadge(row.coverage)}
            ${row.request_status ? pill('补拉' + taskLabels[row.request_status], 'tag-blue') : ''}
          </div>
        </td>
        <td class="wb-row-actions">
          ${hasCapture ? `<a class="button text-button" href="${batchHref(row.start)}" aria-label="查看 ${range} 抓取详情">查看详情</a>` : ''}
          ${hasCapture ? `<a class="button text-button" href="${overviewSlotHref(row.start)}">在看板打开</a>` : ''}
          ${!covered ? (requested ? pill('补拉' + taskLabels[row.request_status]) :
            `<button class="button secondary" data-action="backfill" data-start="${row.start}" aria-label="生成 ${range} 补拉任务">生成补拉任务</button>`) : ''}
        </td>
      </tr>`;
    }).join('')}</tbody></table></div>` : empty(windows.length ? '当前状态筛选下没有窗口记录' : '所选日期没有抓取记录。', latestDate && latestDate !== view.day ? `最近有记录的日期为 ${latestDate}，可点击上方按钮快速切换。` : '');

  return `<div class="page-heading wb-heading">
      <div>
        <h1>${pages.captures.label}</h1>
        <p>按日期查看每 15 分钟时间窗口的抓取覆盖度、新增条数与补拉队列状态。</p>
      </div>
      <div class="wb-tools">
        <label for="capture-date">抓取日期 <span>UTC+8</span></label>
        <button type="button" class="button secondary wb-btn-sm" data-action="capture-shift-date" data-delta="-1" title="前一天">${icon('chevronLeft', 14)} 前一天</button>
        <input id="capture-date" type="date" value="${escape(view.day)}" max="${localDate()}">
        <button type="button" class="button secondary wb-btn-sm" data-action="capture-shift-date" data-delta="1" ${view.day >= localDate() ? 'disabled' : ''} title="后一天">后一天 ${icon('chevronRight', 14)}</button>
        ${latestDate && latestDate !== view.day ? `<a class="button secondary" href="${dateHref(latestDate)}">最近有记录的日期 (${escape(latestDate)})</a>` : ''}
        ${activeDates.length > 1 ? `
          <select id="capture-active-dates" aria-label="快速跳转有数据的日期">
            <option value="">历史有数据日期 (${activeDates.length})</option>
            ${activeDates.map((d) => `<option value="${escape(d)}" ${d === view.day ? 'selected' : ''}>${escape(d)} (${escape(formatWeekday(d))})</option>`).join('')}
          </select>` : ''}
      </div>
    </div>

    <div class="wb-kpi-grid wb-kpi-compact">
      ${kpis.map(([label, val, unit, desc]) => `
        <div class="card wb-kpi-card">
          <div class="wb-kpi-top"><span class="wb-kpi-label">${escape(label)}</span></div>
          <div class="wb-kpi-value"><strong>${val}</strong> <small>${escape(unit)}</small></div>
          <p class="wb-kpi-desc">${escape(desc)}</p>
        </div>
      `).join('')}
    </div>

    <section class="card" aria-label="抓取记录">
      <div class="wb-batch-tools wb-capture-toolbar">
        <div class="tabs wb-status-tabs" role="tablist" aria-label="抓取状态筛选">
          ${filterTabs.map(([id, label, num]) => `
            <button type="button" data-action="capture-filter" data-filter="${id}" aria-pressed="${filter === id}">
              ${escape(label)} <span>${count(num)}</span>
            </button>`).join('')}
        </div>
        <div class="wb-tools">
          ${unrequestedGaps.length > 1 ? `
            <button type="button" class="button primary" data-action="backfill-all">
              ${icon('capture', 15)} 批量生成当日补拉任务 (${count(unrequestedGaps.length)})
            </button>` : ''}
          <button type="button" class="button secondary" data-action="refresh">${icon('refresh', 14)} 刷新日志</button>
        </div>
      </div>
      ${content}
    </section>`;
}

function batchView(view) {
  const data = view.data;
  return `<div class="wb-back-bar">
      <a class="wb-back wb-link" href="${dateHref(view.day)}">← 返回抓取日志 (${escape(view.day)})</a>
      <a class="wb-back wb-link" href="${overviewSlotHref(data.start)}">在首页热力图看板中定位 →</a>
    </div>
    <div class="page-heading wb-heading">
      <div>
        <h1>抓取详情</h1>
        <p>${escape(`${view.day} · ${windowTime(data.start, data.end)} · ${count(data.count)} 条新增`)}</p>
      </div>
    </div>
    ${renderBatchTableSection(view, data, { start: data.start, end: data.end, coverage: 'covered' }, [])}`;
}

function pushView(view) {
  const { data } = view;
  const isAdmin = view.user?.role === 'admin';
  const stats = data.stats || {
    totalAll: data.total,
    success: data.rows.filter((r) => r.status === 'success').length,
    failed: data.rows.filter((r) => r.status === 'failed').length,
    quarter_hour: data.rows.filter((r) => r.kind === 'quarter_hour').length,
    weekly: data.rows.filter((r) => r.kind === 'weekly').length,
  };
  const successRate = stats.totalAll ? Math.round((stats.success / stats.totalAll) * 100) + '%' : '—';

  const content = data.rows.length ? `<div class="table-scroll"><table class="wb-table wb-pushes">
    <thead>
      <tr>
        <th scope="col">推送类型</th>
        <th scope="col">分发范围</th>
        <th scope="col">所属周期</th>
        <th scope="col">写入时间 (UTC+8)</th>
        <th scope="col">写入结果</th>
        <th scope="col">关联数据</th>
      </tr>
    </thead>
    <tbody>${data.rows.map((row) => {
      const weekly = row.kind === 'weekly';
      const period = weekly
        ? `${localDate(row.period_start)} 至 ${localDate(row.period_end - 1)}`
        : `${localDate(row.period_start)} ${windowTime(row.period_start, row.period_end)}`;
      const audienceCell = row.audience === 'personal'
        ? (isAdmin && row.targets?.length
          ? `<div class="pills">${row.targets.map((t) => pill(`专属 → ${t.name} (${t.employeeId})`, 'tag-custom')).join('')}</div>`
          : pill('个人专属推送', 'tag-custom'))
        : pill('全员通用推送', 'tag-neutral');
      return `<tr>
        <th scope="row">
          <span class="wb-push-kind ${weekly ? 'is-weekly' : 'is-quarter'}">
            ${icon(weekly ? 'book' : 'send', 14)}
            ${weekly ? '每周周报' : '15 分钟推送'}
          </span>
        </th>
        <td>${audienceCell}</td>
        <td class="mono">${escape(period)}</td>
        <td class="mono">${escape(dateTime(row.written_at))}</td>
        <td>${row.status === 'success' ? pill('已写入飞书', 'tag-green') : pill('写入失败', 'tag-warn')}</td>
        <td>${!weekly
          ? `<a class="button text-button wb-btn-sm" href="${overviewSlotHref(row.period_start)}">查看该窗口数据</a>`
          : (isAdmin ? `<a class="button text-button wb-btn-sm" href="${dateHref(localDate(row.period_start))}">查看周期日志</a>` : `<a class="button text-button wb-btn-sm" href="#overview">前往总览</a>`)}</td>
      </tr>`;
    }).join('')}</tbody></table></div>` : empty('暂无飞书写入记录。', '执行端完成 15 分钟快报或周报发送并收到飞书回执后，会自动在此处记录。');

  return `<div class="page-heading wb-heading">
      <div>
        <h1>${pages.pushes.label}</h1>
        <p>${isAdmin
          ? '跟踪 15 分钟周期推送与每周汇总周报的飞书写入回执，可查看全员通用与按工号隔离分发记录。'
          : '仅展示全员通用推送以及定向分发给您本人的飞书推送回执。'}</p>
      </div>
      <button class="button secondary" data-action="refresh">${icon('refresh', 14)} 刷新记录</button>
    </div>

    <div class="wb-kpi-grid wb-kpi-compact">
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">累计推送记录</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.totalAll)}</strong> <small>条</small></div>
        <p class="wb-kpi-desc">您可见的飞书回执持久化记录总数</p>
      </div>
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">15 分钟实时推送</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.quarter_hour)}</strong> <small>次</small></div>
        <p class="wb-kpi-desc">按 15 分钟抓取窗口触发</p>
      </div>
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">每周周报汇总</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.weekly)}</strong> <small>次</small></div>
        <p class="wb-kpi-desc">按自然周生成汇总报告</p>
      </div>
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">写入成功率</span></div>
        <div class="wb-kpi-value"><strong>${successRate}</strong> <small>${stats.failed ? `(${count(stats.failed)} 失败)` : ''}</small></div>
        <p class="wb-kpi-desc">成功 ${count(stats.success)} 次 · 失败 ${count(stats.failed)} 次</p>
      </div>
    </div>

    <section class="card" aria-label="飞书写入记录">
      <div class="wb-batch-tools">
        <div class="tabs wb-status-tabs" role="tablist" aria-label="推送类型筛选">
          <button type="button" data-action="push-kind" data-kind="" aria-pressed="${!view.pushKind}">全部类型 <span>${count(stats.totalAll)}</span></button>
          <button type="button" data-action="push-kind" data-kind="quarter_hour" aria-pressed="${view.pushKind === 'quarter_hour'}">15 分钟推送 <span>${count(stats.quarter_hour)}</span></button>
          <button type="button" data-action="push-kind" data-kind="weekly" aria-pressed="${view.pushKind === 'weekly'}">每周周报 <span>${count(stats.weekly)}</span></button>
        </div>
        <div class="wb-tools">
          <label for="push-status-select">写入状态</label>
          <select id="push-status-select">
            <option value="" ${!view.pushStatus ? 'selected' : ''}>全部状态</option>
            <option value="success" ${view.pushStatus === 'success' ? 'selected' : ''}>已写入飞书</option>
            <option value="failed" ${view.pushStatus === 'failed' ? 'selected' : ''}>写入失败</option>
          </select>
        </div>
      </div>
      ${content}
      ${pager(data)}
    </section>`;
}

function definitionsView(view) {
  const { data } = view;
  const canManage = Boolean(data.canManage);
  const allRules = data.rules || [];
  const allUsers = data.users || [];
  const groups = [...new Set(allRules.map((r) => r.group).filter(Boolean))];
  const keyword = (view.defQuery || '').trim().toLowerCase();
  const groupFilter = view.defGroup || '';
  const scopeFilter = view.defScope || '';

  const commonCount = allRules.filter((r) => (r.scope || 'common') === 'common').length;
  const customCount = allRules.filter((r) => r.scope === 'custom').length;

  const filteredRules = allRules.filter((rule) => {
    if (scopeFilter && (rule.scope || 'common') !== scopeFilter) return false;
    if (groupFilter && rule.group !== groupFilter) return false;
    if (!keyword) return true;
    const haystack = [
      rule.id, rule.label, rule.description, rule.owner, rule.group,
      ...(rule.source_tags || []), ...(rule.clues || []),
      ...(rule.visibleTo || []),
      ...((rule.visibleUsers || []).map((u) => u.name)),
    ].filter(Boolean).join('\n').toLowerCase();
    return haystack.includes(keyword);
  });

  const draft = view.defDraft || {
    editing: false, id: '', label: '', scope: 'custom', owner: '', group: '',
    description: '', sourceTags: '', clues: '', hit: '', exclude: '', evidence: '',
    visibleTo: [], enabled: true,
  };

  const editorCard = canManage ? `
    <section class="card wb-admin-form-card" aria-label="新增或编辑标准化问题定义">
      <div class="section-head">
        <div>
          <h2>${draft.editing ? `编辑问题定义 · ${escape(draft.id)}` : '新增标准化问题定义（通用 / 个人专属）'}</h2>
          <p>平台侧可将业务方诉求翻译为统一标准规则纳入模型处理池；选择「个人专属」并勾选工号后，处理结果仅分发给对应人员。</p>
        </div>
        ${draft.editing ? pill('编辑模式', 'tag-blue') : pill('统一处理 · 隔离分发', 'tag-green')}
      </div>
      <form id="wb-def-form" class="wb-admin-form">
        <div class="wb-form-grid-4">
          <label class="wb-form-field">
            <span>规则 ID <em>*</em></span>
            <input id="def-in-id" type="text" value="${escape(draft.id)}" ${draft.editing ? 'readonly' : ''} placeholder="如 custom_voice_lag" required>
          </label>
          <label class="wb-form-field">
            <span>问题标签名称 <em>*</em></span>
            <input id="def-in-label" type="text" value="${escape(draft.label)}" placeholder="如 语音延迟" required>
          </label>
          <label class="wb-form-field">
            <span>分发范围 <em>*</em></span>
            <select id="def-in-scope">
              <option value="custom" ${draft.scope === 'custom' ? 'selected' : ''}>个人专属（仅所选工号可见）</option>
              <option value="common" ${draft.scope === 'common' ? 'selected' : ''}>平台通用（所有登录账号可见）</option>
            </select>
          </label>
          <label class="wb-form-field">
            <span>状态</span>
            <select id="def-in-enabled">
              <option value="1" ${draft.enabled !== false ? 'selected' : ''}>启用（参与统一处理）</option>
              <option value="0" ${draft.enabled === false ? 'selected' : ''}>停用（暂不参与处理）</option>
            </select>
          </label>
        </div>

        ${draft.scope === 'custom' ? `
          <div class="wb-picker-box">
            <div class="wb-picker-title">分配可见工号（仅以下勾选成员及平台管理员可见该定义与识别结果）</div>
            <div class="wb-picker-grid">
              ${allUsers.filter((u) => u.role !== 'admin').length ? allUsers.filter((u) => u.role !== 'admin').map((u) => `
                <label class="wb-picker-item">
                  <input type="checkbox" name="def-visible-to" value="${escape(u.employeeId)}" ${(draft.visibleTo || []).includes(u.employeeId) ? 'checked' : ''}>
                  <span>${escape(u.name)}</span>
                  <small class="mono">${escape(u.employeeId)}</small>
                </label>`).join('') : '<span class="wb-muted-text">暂无普通成员账号，请先在「账号与权限」页面录入工号。</span>'}
            </div>
          </div>` : ''}

        <div class="wb-form-grid-2">
          <label class="wb-form-field">
            <span>问题定义描述 <em>*</em></span>
            <textarea id="def-in-desc" placeholder="明确描述该问题的现象边界，便于模型准确识别…" required>${escape(draft.description)}</textarea>
          </label>
          <div class="wb-form-grid-2">
            <label class="wb-form-field">
              <span>负责人</span>
              <input id="def-in-owner" type="text" value="${escape(draft.owner)}" placeholder="如 张三">
            </label>
            <label class="wb-form-field">
              <span>业务分组</span>
              <input id="def-in-group" type="text" value="${escape(draft.group)}" placeholder="如 大文件专项">
            </label>
            <label class="wb-form-field">
              <span>来源信号标签（逗号分隔）</span>
              <input id="def-in-source-tags" type="text" value="${escape(draft.sourceTags)}" placeholder="如 性能卡顿, 会议音频">
            </label>
            <label class="wb-form-field">
              <span>二层文本线索词（逗号分隔）</span>
              <input id="def-in-clues" type="text" value="${escape(draft.clues)}" placeholder="如 大文件, 附件">
            </label>
          </div>
        </div>

        <div class="wb-form-grid-3">
          <label class="wb-form-field">
            <span>判定口径 · 命中（选填）</span>
            <input id="def-in-hit" type="text" value="${escape(draft.hit)}" placeholder="明确命中的条件说明">
          </label>
          <label class="wb-form-field">
            <span>判定口径 · 排除（选填）</span>
            <input id="def-in-exclude" type="text" value="${escape(draft.exclude)}" placeholder="需排除的非问题场景">
          </label>
          <label class="wb-form-field">
            <span>判定口径 · 硬证据（选填）</span>
            <input id="def-in-evidence" type="text" value="${escape(draft.evidence)}" placeholder="模型提取证据的要求">
          </label>
        </div>

        <div class="wb-form-actions">
          <button type="submit" class="button primary">${icon('check', 15)} ${draft.editing ? '保存修改' : '保存并加入统一处理标准池'}</button>
          ${draft.editing ? `<button type="button" class="button secondary" data-action="cancel-def-edit">取消编辑</button>` : ''}
        </div>
      </form>
      <details class="wb-import-details">
        <summary>批量导入问题定义 JSON（支持同时导入通用与个人专属规则）</summary>
        <div class="wb-import-body">
          <textarea id="def-import-json" placeholder='[{"id":"custom_demo","label":"示例专属问题","scope":"custom","visibleTo":["E1001"],"description":"问题描述","source_tags":["性能卡顿"],"clues":["关键词"]}]'></textarea>
          <div class="wb-form-actions">
            <button type="button" class="button secondary wb-btn-sm" data-action="import-defs">执行 JSON 批量导入</button>
          </div>
        </div>
      </details>
    </section>` : '';

  const content = filteredRules.length ? `<div class="table-scroll"><table class="wb-table wb-definitions">
    <thead>
      <tr>
        <th scope="col">目标标签与可见范围</th>
        <th scope="col">定义与判定口径</th>
        <th scope="col">来源信号标签与预筛线索</th>
        ${canManage ? '<th scope="col">管理</th>' : ''}
      </tr>
    </thead>
    <tbody>${filteredRules.map((rule) => {
      const isCustom = rule.scope === 'custom';
      const scopeBadge = isCustom
        ? (canManage
          ? (rule.visibleUsers?.length
            ? rule.visibleUsers.map((u) => pill(`专属 · ${u.name} (${u.employeeId})`, 'tag-custom')).join('')
            : pill('专属 · 未分配人员', 'tag-warn'))
          : pill('我的专属定义', 'tag-custom'))
        : pill('平台通用', 'tag-green');
      return `<tr class="${rule.enabled === false ? 'wb-def-disabled' : ''}">
        <th scope="row">
          <div class="wb-def-title">
            <strong>${escape(rule.label)}</strong>
            ${rule.id ? `<span class="mono wb-id-chip">${escape(rule.id)}</span>` : ''}
            ${rule.enabled === false ? pill('已停用', 'tag-warn') : ''}
          </div>
          <div class="pills wb-def-badges">
            ${scopeBadge}
            ${rule.group ? pill(rule.group, 'tag-neutral') : ''}
            ${rule.owner ? pill('负责人 · ' + rule.owner, 'tag-neutral') : ''}
          </div>
        </th>
        <td>
          <div class="wb-def-desc">${escape(rule.description)}</div>
          ${rule.common ? `<details class="wb-def-common">
            <summary>查看通用判定口径（命中 / 排除 / 硬证据）</summary>
            <div class="wb-def-common-body">
              ${Object.entries(rule.common).map(([k, v]) => `<div class="wb-def-criterion"><strong>${escape(k)}：</strong><span>${escape(v)}</span></div>`).join('')}
            </div>
          </details>` : ''}
        </td>
        <td class="wb-def-clues-col">
          ${rule.source_tags?.length ? `<div class="wb-def-tag-group"><small>来源标签匹配：</small><div class="pills">${rule.source_tags.map((t) => pill(t, 'tag-blue')).join('')}</div></div>` : ''}
          ${rule.clues?.length ? `<div class="wb-def-tag-group"><small>二层文本线索：</small><div class="pills">${rule.clues.map((c) => pill(c, 'tag-neutral')).join('')}</div></div>` : ''}
        </td>
        ${canManage ? `<td>
          <div class="wb-inline-actions">
            <button type="button" class="button secondary wb-btn-sm" data-action="edit-def" data-id="${escape(rule.id)}">${icon('edit', 13)} 编辑</button>
            ${rule.origin !== 'base' ? `<button type="button" class="button secondary wb-btn-sm wb-btn-danger" data-action="delete-def" data-id="${escape(rule.id)}" data-label="${escape(rule.label)}">${icon('trash', 13)} 删除</button>` : ''}
          </div>
        </td>` : ''}
      </tr>`;
    }).join('')}</tbody></table></div>` : empty('没有匹配的问题定义。', '请尝试清空搜索关键词或切换范围/分组筛选。');

  return `<div class="page-heading wb-heading">
      <div>
        <h1>${pages.definitions.label}</h1>
        <p>${canManage
          ? `统一维护平台通用问题定义与个人专属问题定义（当前共 ${count(allRules.length)} 条：通用 ${count(commonCount)} 条，专属 ${count(customCount)} 条）。`
          : `当前为您生效 ${count(allRules.length)} 条问题定义（平台通用 ${count(commonCount)} 条 · 我的专属 ${count(customCount)} 条），他人专属定义已自动隔离。`}</p>
      </div>
      <div class="wb-tools">
        ${data.version ? pill(`版本 ${data.version}`, 'version-pill') : ''}
        ${data.fingerprint ? pill(`指纹 ${data.fingerprint}`, 'tag-neutral') : ''}
      </div>
    </div>

    ${editorCard}

    <section class="card" aria-label="目标标签定义">
      <div class="wb-batch-tools">
        <div class="wb-tools">
          <div class="tabs wb-status-tabs" role="tablist" aria-label="定义范围筛选">
            <button type="button" data-action="def-scope" data-scope="" aria-pressed="${!scopeFilter}">全部 (${count(allRules.length)})</button>
            <button type="button" data-action="def-scope" data-scope="common" aria-pressed="${scopeFilter === 'common'}">平台通用 (${count(commonCount)})</button>
            <button type="button" data-action="def-scope" data-scope="custom" aria-pressed="${scopeFilter === 'custom'}">${canManage ? '个人专属' : '我的专属'} (${count(customCount)})</button>
          </div>
          ${groups.length ? `<div class="tabs wb-status-tabs" role="tablist" aria-label="定义分组筛选">
            <button type="button" data-action="def-group" data-group="" aria-pressed="${!groupFilter}">全部分组</button>
            ${groups.map((g) => `<button type="button" data-action="def-group" data-group="${escape(g)}" aria-pressed="${groupFilter === g}">${escape(g)}</button>`).join('')}
          </div>` : ''}
        </div>
        <div class="wb-search-wrap">
          <span class="wb-search-icon">${icon('search', 15)}</span>
          <input id="def-search" type="search" value="${escape(view.defQuery || '')}" placeholder="搜索标签名、定义、负责人或工号…" aria-label="搜索问题定义">
          ${view.defQuery ? `<button type="button" class="wb-search-clear" data-action="clear-def-search" aria-label="清空搜索">×</button>` : ''}
        </div>
      </div>
      ${content}
    </section>`;
}

function usersView(view) {
  const { data } = view;
  const users = data.users || [];
  const stats = data.stats || { total: users.length, admins: 0, members: 0, active: 0 };
  const draft = view.userDraft || {
    editing: false, employeeId: '', name: '', role: 'user', passcode: '', note: '', active: true,
  };

  const rowsHtml = users.length ? `<div class="table-scroll"><table class="wb-table">
    <thead>
      <tr>
        <th scope="col">工号</th>
        <th scope="col">姓名与业务说明</th>
        <th scope="col">角色</th>
        <th scope="col">已分配专属问题定义</th>
        <th scope="col">状态</th>
        <th scope="col">管理操作</th>
      </tr>
    </thead>
    <tbody>${users.map((u) => {
      const isSelf = u.employeeId === view.user?.employeeId;
      return `<tr class="${u.active ? '' : 'wb-def-disabled'}">
        <th scope="row"><span class="mono wb-id-chip">${escape(u.employeeId)}</span>${isSelf ? ' ' + pill('当前登录', 'tag-blue') : ''}</th>
        <td>
          <strong>${escape(u.name)}</strong>
          ${u.note ? `<div class="wb-muted-text" style="margin-top:3px;font-size:12px;">${escape(u.note)}</div>` : ''}
        </td>
        <td>${u.role === 'admin' ? pill('平台管理员', 'tag-green') : pill('普通成员', 'tag-neutral')}</td>
        <td>${u.role === 'admin'
          ? '<span class="wb-muted-text">全量可见（通用 + 全部专属）</span>'
          : (u.customRules?.length
            ? `<div class="pills">${u.customRules.map((r) => pill(r.label, 'tag-custom')).join('')}</div>`
            : '<span class="wb-muted-text">仅通用问题定义</span>')}</td>
        <td>${u.active ? pill('已启用', 'tag-green') : pill('已停用', 'tag-warn')}</td>
        <td>
          <div class="wb-inline-actions">
            <button type="button" class="button secondary wb-btn-sm" data-action="edit-user" data-emp="${escape(u.employeeId)}">${icon('edit', 13)} 编辑 / 改口令</button>
            ${!isSelf ? `<button type="button" class="button secondary wb-btn-sm" data-action="toggle-user-active" data-emp="${escape(u.employeeId)}">${u.active ? '停用' : '启用'}</button>` : ''}
            ${!isSelf ? `<button type="button" class="button secondary wb-btn-sm wb-btn-danger" data-action="delete-user" data-emp="${escape(u.employeeId)}">${icon('trash', 13)} 删除</button>` : ''}
          </div>
        </td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>` : empty('暂无账号记录', '请通过上方表单录入工号与访问口令。');

  return `
    <div class="page-heading wb-heading">
      <div>
        <h1>账号与访问权限管理</h1>
        <p>录入收集好的成员工号与个人口令（口令以 PBKDF2 加盐哈希安全存储），并在「问题定义」页为不同成员分配专属问题定义。</p>
      </div>
      <div class="wb-heading-actions">
        <a class="button secondary" href="#definitions">${icon('book', 15)} 分配专属问题定义 →</a>
        <button class="button secondary" data-action="refresh">${icon('refresh', 14)} 刷新列表</button>
      </div>
    </div>

    <div class="wb-kpi-grid wb-kpi-compact">
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">已录入工号</span><span class="wb-kpi-icon">${icon('users', 18)}</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.total)}</strong> <small>人</small></div>
        <p class="wb-kpi-desc">已登记可登录工作台的账号总数</p>
      </div>
      <div class="card wb-kpi-card tone-blue">
        <div class="wb-kpi-top"><span class="wb-kpi-label">普通业务成员</span><span class="wb-kpi-icon">${icon('lock', 18)}</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.members)}</strong> <small>人</small></div>
        <p class="wb-kpi-desc">按权限隔离查看通用及个人专属结果</p>
      </div>
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">平台管理员</span><span class="wb-kpi-icon">${icon('shield', 18)}</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.admins)}</strong> <small>人</small></div>
        <p class="wb-kpi-desc">负责账号维护、定义标准化与数据处理</p>
      </div>
      <div class="card wb-kpi-card">
        <div class="wb-kpi-top"><span class="wb-kpi-label">当前启用中</span><span class="wb-kpi-icon">${icon('check', 18)}</span></div>
        <div class="wb-kpi-value"><strong>${count(stats.active)}</strong> <small>人</small></div>
        <p class="wb-kpi-desc">停用或重置口令会立即踢出旧会话</p>
      </div>
    </div>

    <section class="card wb-admin-form-card" aria-label="录入或编辑账号">
      <div class="section-head">
        <div>
          <h2>${draft.editing ? `编辑工号 · ${escape(draft.employeeId)}` : '录入新工号与访问口令'}</h2>
          <p>${draft.editing ? '修改姓名、角色或留空口令以保留原口令；填写新口令将立即重置并使该账号旧会话失效。' : '输入从成员收集到的工号和口令（至少 4 位），保存后即可使用该工号和口令登录。'}</p>
        </div>
        ${draft.editing ? pill('编辑模式', 'tag-blue') : pill('口令加盐加密存储', 'tag-green')}
      </div>
      <form id="wb-user-form" class="wb-admin-form">
        <div class="wb-form-grid-4">
          <label class="wb-form-field">
            <span>工号 <em>*</em></span>
            <input id="user-in-emp" type="text" value="${escape(draft.employeeId)}" ${draft.editing ? 'readonly' : ''} placeholder="如 E1003" required>
          </label>
          <label class="wb-form-field">
            <span>姓名 / 显示名</span>
            <input id="user-in-name" type="text" value="${escape(draft.name)}" placeholder="如 王五">
          </label>
          <label class="wb-form-field">
            <span>访问口令 ${draft.editing ? '（留空不修改）' : '<em>*</em>'}</span>
            <input id="user-in-passcode" type="text" value="${escape(draft.passcode)}" placeholder="${draft.editing ? '如需重置请输入新口令' : '至少 4 位字符'}" ${draft.editing ? '' : 'required'}>
          </label>
          <label class="wb-form-field">
            <span>角色</span>
            <select id="user-in-role">
              <option value="user" ${draft.role !== 'admin' ? 'selected' : ''}>普通成员（数据隔离）</option>
              <option value="admin" ${draft.role === 'admin' ? 'selected' : ''}>平台管理员（全量权限）</option>
            </select>
          </label>
        </div>
        <div class="wb-form-grid-2">
          <label class="wb-form-field">
            <span>业务备注 / 数据诉求说明</span>
            <input id="user-in-note" type="text" value="${escape(draft.note)}" placeholder="如 负责桌面端会议音频，关注特定异常标签">
          </label>
          <div class="wb-form-actions" style="align-self:end;">
            <button type="submit" class="button primary">${icon('check', 15)} ${draft.editing ? '保存账号修改' : '添加账号'}</button>
            ${draft.editing ? `<button type="button" class="button secondary" data-action="cancel-user-edit">取消编辑</button>` : ''}
          </div>
        </div>
      </form>
      <details class="wb-import-details">
        <summary>批量导入收集好的工号与口令（支持每行「工号,姓名,口令,角色,备注」或 JSON 数组）</summary>
        <div class="wb-import-body">
          <textarea id="user-import-text" placeholder="E1003,王五,pass1003,user,会议专项&#10;E1004,赵六,pass1004,user,文档协作"></textarea>
          <div class="wb-form-actions">
            <button type="button" class="button secondary wb-btn-sm" data-action="import-users">执行批量导入</button>
          </div>
        </div>
      </details>
    </section>

    <section class="card" aria-label="账号列表">
      ${rowsHtml}
    </section>`;
}

function denoiseVerifySection(view) {
  const detail = view.denoiseCases;
  if (!detail) {
    return `<section class="card wb-denoise-verify" aria-label="去噪 VOC 数据验证">
      ${empty('请点击上方任意去噪标准下的「去噪记录」查看对应 VOC 数据', '选择某次去噪操作时间记录后，此处将分页展示当时被标记为噪声的 VOC 样本，支持自定义每页条数与验证核对。')}
    </section>`;
  }

  const { run, rows, total, page, pageSize } = detail;
  const pageSizes = [10, 20, 50, 100];
  const rowsHtml = rows.length ? `<div class="table-scroll"><table class="wb-table wb-records wb-denoise-table">
    <thead>
      <tr>
        <th scope="col" class="wb-col-voc">噪声 VOC 原始反馈</th>
        <th scope="col">所属窗口</th>
        <th scope="col">平台标签</th>
        <th scope="col">标记噪声时间 (UTC+8)</th>
        <th scope="col">验证操作</th>
      </tr>
    </thead>
    <tbody>${rows.map((row) => {
      const openAttr = view.expandAll ? 'open' : '';
      return `<tr class="wb-row-noise">
        <td class="wb-col-voc">
          <details class="wb-record" ${openAttr}>
            <summary>
              <span class="wb-record-title">${escape(row.title || '无标题')}</span>
              ${!view.expandAll && row.text ? `<span class="wb-record-snippet">${escape(row.text.slice(0, 76))}${row.text.length > 76 ? '…' : ''}</span>` : ''}
            </summary>
            <div class="wb-original">${escape(row.text || '无原文')}</div>
          </details>
          <div class="wb-record-meta">
            <span class="mono wb-id-chip">${escape(row.id)}</span>
            ${row.channel ? `<span class="wb-channel-chip">${escape(row.channel)}</span>` : ''}
            ${pill('噪声 · ' + run.ruleQuery, 'tag-warn')}
          </div>
        </td>
        <td class="mono"><a class="wb-link" href="${overviewSlotHref(row.start)}">${escape(localDate(row.start))} ${escape(windowTime(row.start, row.end))}</a></td>
        <td><div class="pills">${row.tags.map((t) => pill(t)).join('') || '<span class="wb-dash">—</span>'}</div></td>
        <td class="mono">${escape(dateTimeSeconds(row.markedAt))}</td>
        <td>
          <button type="button" class="button text-button wb-btn-sm" data-action="unmark-noise-case" data-run-id="${run.id}" data-case-id="${escape(row.id)}">移除此条标记</button>
        </td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>` : empty('当前去噪记录下没有匹配的 VOC 样本', view.denoiseCaseQuery ? '请尝试清空验证搜索词。' : '');

  return `<section class="card wb-denoise-verify" id="wb-denoise-verify-panel" aria-label="去噪 VOC 数据验证">
    <div class="wb-slot-banner is-verify">
      <div class="wb-slot-banner-info">
        <div class="wb-slot-title">
          <span class="wb-slot-badge">${icon('filter', 15)} 噪声数据验证 · 关键词「${escape(run.ruleQuery)}」</span>
          ${pill(`去噪记录 #${run.id}`, 'tag-blue')}
          <span class="wb-slot-metric">标记噪声时间：<strong class="mono">${escape(dateTimeSeconds(run.executedAt))}</strong></span>
          <span class="wb-slot-metric">共 <strong>${count(total)}</strong> 条 VOC</span>
        </div>
        <p class="wb-slot-desc">匹配范围：${escape(matchFieldLabels[run.matchField] || run.matchField)}${run.note ? ` · 标准说明：${escape(run.note)}` : ''}。核对无误即可保持标记；若发现误标可单条移除或删除整条关键词标准。</p>
      </div>
      <div class="wb-slot-banner-actions">
        <label class="wb-pagesize-label" for="denoise-page-size">每页显示
          <select id="denoise-page-size" aria-label="设置每页显示 VOC 数量">
            ${pageSizes.map((sz) => `<option value="${sz}" ${pageSize === sz ? 'selected' : ''}>${sz} 条/页</option>`).join('')}
          </select>
        </label>
        <button type="button" class="button secondary wb-btn-sm" data-action="toggle-expand">${icon('expand', 14)} ${view.expandAll ? '收起全部原文' : '展开全部原文'}</button>
      </div>
    </div>
    <div class="wb-batch-filter-bar">
      <div class="wb-tools">
        <span class="wb-filter-summary">正在查看去噪记录 <strong>#${run.id}</strong>（操作时间 <span class="mono">${escape(dateTimeSeconds(run.executedAt))}</span>）标记的噪声 VOC，第 <strong>${page + 1}</strong> / <strong>${Math.max(1, Math.ceil(total / pageSize))}</strong> 页（每页 ${pageSize} 条）</span>
      </div>
      <div class="wb-search-wrap">
        <span class="wb-search-icon">${icon('search', 15)}</span>
        <input id="denoise-case-search" type="search" value="${escape(view.denoiseCaseQuery || '')}" placeholder="在当前噪声记录中搜索验证…" aria-label="搜索验证 VOC">
        ${view.denoiseCaseQuery ? `<button type="button" class="wb-search-clear" data-action="clear-denoise-case-search" aria-label="清空搜索">×</button>` : ''}
      </div>
    </div>
    ${rowsHtml}
    ${pager(detail, 'denoise-page')}
  </section>`;
}

function denoiseView(view) {
  const { data } = view;
  const stats = data.stats || {};
  const rules = data.rules || [];
  const isDenoised = data.homeDenoiseMode === 'denoised';
  const noiseRatio = stats.totalCases ? ((stats.noiseCases / stats.totalCases) * 100).toFixed(1) + '%' : '0.0%';

  const kpis = [
    {
      icon: 'filter',
      label: '生效去噪标准',
      value: count(stats.totalRules ?? rules.length),
      unit: '条规则',
      desc: `累计执行 ${count(stats.totalRuns ?? 0)} 次批量去噪标记操作`,
      tone: 'green',
    },
    {
      icon: 'layers',
      label: '已标记噪声 VOC',
      value: count(stats.noiseCases ?? 0),
      unit: '条',
      desc: `占全库原始数据 ${noiseRatio}（全库共 ${count(stats.totalCases ?? 0)} 条）`,
      tone: 'amber',
    },
    {
      icon: 'sparkle',
      label: '去噪后有效 VOC',
      value: count(stats.cleanCases ?? 0),
      unit: '条',
      desc: '剔除全部已标记噪声后的高价值反馈总量',
      tone: 'emerald',
    },
    {
      icon: 'settings',
      label: '主页当前展示模式',
      value: isDenoised ? '去噪视图' : '原始视图',
      unit: '',
      desc: isDenoised ? '主页热力图与列表已自动隐藏噪声' : '主页当前展示包含噪声的全量原始数据',
      tone: 'blue',
    },
  ];

  const rulesHtml = rules.length ? `<div class="wb-denoise-rules-list">
    ${rules.map((rule) => {
      const expanded = view.expandedRules.has(rule.id);
      const runs = rule.runs || [];
      return `<article class="wb-denoise-rule-card ${expanded ? 'is-expanded' : ''}" data-rule-id="${rule.id}">
        <div class="wb-denoise-rule-head">
          <button type="button" class="wb-denoise-rule-toggle" data-action="toggle-denoise-rule" data-rule-id="${rule.id}" aria-expanded="${expanded}">
            <span class="wb-rule-chevron">${icon(expanded ? 'chevronDown' : 'chevronRight', 16)}</span>
            <span class="wb-rule-keyword">${escape(rule.query)}</span>
            ${pill(matchFieldLabels[rule.matchField] || rule.matchField, 'tag-neutral')}
            ${pill(`已标记 ${count(rule.activeNoiseCount)} 条噪声`, 'tag-warn')}
            ${pill(`${count(runs.length)} 条去噪记录`, 'tag-green')}
          </button>
          <div class="wb-denoise-rule-actions">
            <span class="wb-rule-time">最近标记：<span class="mono">${escape(dateTimeSeconds(rule.latestExecutedAt))}</span></span>
            <button type="button" class="button secondary wb-btn-sm" data-action="rerun-denoise-rule" data-rule-id="${rule.id}">
              ${icon('refresh', 13)} 重新扫描去噪
            </button>
            <button type="button" class="button secondary wb-btn-sm wb-btn-danger" data-action="delete-denoise-rule" data-rule-id="${rule.id}" data-query="${escape(rule.query)}">
              ${icon('trash', 13)} 删除关键词并清除标记
            </button>
          </div>
        </div>
        ${rule.note ? `<p class="wb-denoise-rule-note">去噪标准说明：${escape(rule.note)}</p>` : ''}
        ${expanded ? `
          <div class="wb-denoise-runs-wrap">
            <div class="wb-denoise-runs-title">
              <span>${icon('clock', 14)} 去噪操作记录（点击任意记录可在下方查看并验证对应的 VOC 数据）</span>
            </div>
            ${runs.length ? `<div class="wb-denoise-runs-grid">
              ${runs.map((run) => {
                const isSelectedRun = view.selectedRunId === run.id;
                return `<div class="wb-denoise-run-item ${isSelectedRun ? 'is-active' : ''}">
                  <div class="wb-run-main">
                    <span class="wb-run-badge">去噪记录 #${run.id}</span>
                    <span class="wb-run-ts">标记噪声时间：<strong class="mono">${escape(dateTimeSeconds(run.executedAt))}</strong></span>
                    <span class="wb-run-count">标记噪声 <strong>${count(run.currentCount)}</strong> 条${run.currentCount !== run.matchedCount ? `（初始命中 ${count(run.matchedCount)} 条）` : ''}</span>
                  </div>
                  <button type="button" class="button ${isSelectedRun ? 'primary' : 'secondary'} wb-btn-sm"
                    data-action="select-denoise-run" data-run-id="${run.id}">
                    ${isSelectedRun ? '正在下方验证中' : '查看对应 VOC 数据 →'}
                  </button>
                </div>`;
              }).join('')}
            </div>` : '<p class="wb-muted-text">暂无去噪执行记录。</p>'}
          </div>
        ` : ''}
      </article>`;
    }).join('')}
  </div>` : empty('当前暂无去噪关键词标准', '请在上方输入框中添加去噪关键词（如「权限咨询」「功能建议」），系统会在原数据库中批量标记命中的噪声数据。');

  const quickPresets = ['权限咨询', '功能建议', '界面体验', '账号咨询', '帮助文档'].filter(
    (kw) => !rules.some((r) => r.query === kw)
  );

  return `
    <div class="page-heading wb-heading">
      <div>
        <h1>VOC 数据去噪标准与样本验证</h1>
        <p>按关键词或组合 Query 批量在数据库中标记噪声 VOC；点击关键词可展开历次去噪操作时间记录，点击记录即可分页验证对应 VOC 数据。删除关键词将自动清除原库中的对应噪声标记。</p>
      </div>
      <div class="wb-heading-actions">
        <a class="button secondary" href="#settings">${icon('settings', 15)} 切换主页显示模式 (${isDenoised ? '当前：去噪后' : '当前：原始'})</a>
        <a class="button secondary" href="#overview">${icon('heatmap', 15)} 返回主页热力看板</a>
      </div>
    </div>

    <div class="wb-kpi-grid" aria-label="去噪核心统计">
      ${kpis.map((item) => `
        <div class="card wb-kpi-card tone-${item.tone}">
          <div class="wb-kpi-top">
            <span class="wb-kpi-label">${escape(item.label)}</span>
            <span class="wb-kpi-icon">${icon(item.icon, 18)}</span>
          </div>
          <div class="wb-kpi-value"><strong>${item.value}</strong> ${item.unit ? `<small>${escape(item.unit)}</small>` : ''}</div>
          <p class="wb-kpi-desc">${escape(item.desc)}</p>
        </div>
      `).join('')}
    </div>

    <section class="card wb-denoise-form-card" aria-label="添加批量去噪标准">
      <div class="section-head">
        <div>
          <h2>新增关键词 / Query 批量去噪</h2>
          <p>支持输入单个关键词、空格分隔的组合词（同时包含）或 <code>|</code> 分隔的多关键词（任一命中）。提交后立即在 SQLite 库中标记噪声并记录去噪时间。</p>
        </div>
      </div>
      <form id="wb-denoise-form" class="wb-denoise-form">
        <label class="wb-form-field wb-field-query">
          <span>去噪关键词 / Query <em>*</em></span>
          <input id="denoise-input-query" name="query" type="text" required maxlength="200"
            value="${escape(view.draftDenoiseQuery || '')}"
            placeholder="例如：权限咨询、功能建议 或 注册 个人邮箱">
        </label>
        <label class="wb-form-field wb-field-scope">
          <span>匹配字段范围</span>
          <select id="denoise-input-field" name="matchField">
            ${Object.entries(matchFieldLabels).map(([k, label]) =>
              `<option value="${k}" ${(view.draftDenoiseField || 'all') === k ? 'selected' : ''}>${escape(label)}</option>`
            ).join('')}
          </select>
        </label>
        <label class="wb-form-field wb-field-note">
          <span>去噪标准说明（选填）</span>
          <input id="denoise-input-note" name="note" type="text" maxlength="200"
            value="${escape(view.draftDenoiseNote || '')}"
            placeholder="例如：过滤非故障类的文档权限咨询">
        </label>
        <div class="wb-form-submit">
          <button type="submit" class="button primary">${icon('plus', 15)} 添加标准并批量去噪</button>
        </div>
      </form>
      ${quickPresets.length ? `
        <div class="wb-denoise-presets">
          <span>快捷填入典型噪声词：</span>
          ${quickPresets.map((kw) => `<button type="button" class="wb-qtag" data-action="fill-denoise-preset" data-query="${escape(kw)}">+ ${escape(kw)}</button>`).join('')}
        </div>
      ` : ''}
    </section>

    <section class="card wb-denoise-list-card" aria-label="当前生效的去噪标准">
      <div class="section-head">
        <div>
          <h2>去噪标准与操作记录 (${count(rules.length)})</h2>
          <p>点击任意关键词行展开「去噪记录」（展示标记噪声的操作时间），点击某条去噪记录可在下方分页核对关联的 VOC 数据。删除关键词标准将同步清除原库中的噪声标记。</p>
        </div>
        <button type="button" class="button secondary wb-btn-sm" data-action="refresh">${icon('refresh', 14)} 刷新列表</button>
      </div>
      ${rulesHtml}
    </section>

    ${denoiseVerifySection(view)}
  `;
}

function settingsView(view) {
  const { data } = view;
  const mode = data.homeDenoiseMode || 'raw';
  const isDenoised = mode === 'denoised';
  const stats = data.stats || {};
  const noisePct = stats.totalCases ? ((stats.noiseCases / stats.totalCases) * 100).toFixed(1) + '%' : '0.0%';

  return `
    <div class="page-heading wb-heading">
      <div>
        <h1>${pages.settings.label}</h1>
        <p>配置工作台主页（多日时段热力图及下方数据明细列表）的数据展示口径，切换后立即对主页实际生效。</p>
      </div>
      <div class="wb-heading-actions">
        <a class="button primary" href="#overview">${icon('heatmap', 15)} 前往主页查看生效效果 →</a>
      </div>
    </div>

    <section class="card wb-settings-card" aria-label="主页内容去噪与原始显示切换">
      <div class="section-head">
        <div>
          <h2>主页数据展示模式切换</h2>
          <p>选择主页热力图统计指标、各时段色块数值及下方 VOC 明细列表采用「去噪后内容」还是「原始全量内容」。该配置持久化保存在数据库 <code>meta.home_denoise_mode</code> 中。</p>
        </div>
        ${pill(isDenoised ? '当前生效：去噪后显示' : '当前生效：原始内容显示', isDenoised ? 'tag-green' : 'tag-blue')}
      </div>

      <div class="wb-settings-options" role="radiogroup" aria-label="主页内容显示模式">
        <div class="wb-setting-option ${isDenoised ? 'is-active' : ''}">
          <div class="wb-setting-option-top">
            <div>
              <span class="wb-setting-badge">${isDenoised ? '● 当前生效中' : '○ 可切换'}</span>
              <h3>去噪后内容显示（推荐）</h3>
            </div>
            <span class="wb-kpi-icon">${icon('filter', 20)}</span>
          </div>
          <p class="wb-setting-desc">
            主页热力图、顶部统计卡片以及下方联动 VOC 列表<strong>自动剔除所有已标记为噪声（<code>cases.noise = 1</code>）的记录</strong>，仅呈现有效业务反馈，帮助聚焦真实用户问题。
          </p>
          <div class="wb-setting-metrics">
            <div><span>主页展示 VOC 总量</span><strong>${count(stats.cleanCases ?? 0)} 条</strong></div>
            <div><span>自动过滤噪声量</span><strong>-${count(stats.noiseCases ?? 0)} 条 (${noisePct})</strong></div>
          </div>
          <button type="button" class="button ${isDenoised ? 'primary' : 'secondary'} wb-setting-btn"
            data-action="set-denoise-mode" data-mode="denoised" ${isDenoised ? 'disabled' : ''}>
            ${isDenoised ? '✓ 已开启去噪后显示' : '切换为「去噪后显示」'}
          </button>
        </div>

        <div class="wb-setting-option ${!isDenoised ? 'is-active' : ''}">
          <div class="wb-setting-option-top">
            <div>
              <span class="wb-setting-badge">${!isDenoised ? '● 当前生效中' : '○ 可切换'}</span>
              <h3>原始全量内容显示</h3>
            </div>
            <span class="wb-kpi-icon">${icon('layers', 20)}</span>
          </div>
          <p class="wb-setting-desc">
            主页热力图、顶部统计卡片以及下方联动 VOC 列表<strong>完整保留包含噪声在内的全部原始入库数据</strong>；已被去噪规则命中的记录会在列表中附带「噪声」标签供对照核查。
          </p>
          <div class="wb-setting-metrics">
            <div><span>主页展示 VOC 总量</span><strong>${count(stats.totalCases ?? 0)} 条</strong></div>
            <div><span>含带标噪声记录</span><strong>${count(stats.noiseCases ?? 0)} 条</strong></div>
          </div>
          <button type="button" class="button ${!isDenoised ? 'primary' : 'secondary'} wb-setting-btn"
            data-action="set-denoise-mode" data-mode="raw" ${!isDenoised ? 'disabled' : ''}>
            ${!isDenoised ? '✓ 已开启原始内容显示' : '切换为「原始内容显示」'}
          </button>
        </div>
      </div>

      <div class="wb-settings-foot">
        <div>
          <strong>关联去噪标准状态：</strong>
          当前共配置 <strong>${count(stats.rulesCount ?? 0)}</strong> 条去噪关键词标准，累计执行 <strong>${count(stats.runsCount ?? 0)}</strong> 次标记操作，共标记 <strong>${count(stats.noiseCases ?? 0)}</strong> 条噪声数据。
        </div>
        <div class="wb-tools">
          <a class="button secondary wb-btn-sm" href="#denoise">${icon('filter', 14)} 管理去噪标准与验证样本</a>
          <a class="button secondary wb-btn-sm" href="#overview">${icon('heatmap', 14)} 查看主页实时效果</a>
        </div>
      </div>
    </section>
  `;
}

function parseUsersImportText(raw) {
  const text = (raw || '').trim();
  if (!text) throw new Error('请输入要导入的工号与口令内容。');
  if (text.startsWith('[') || text.startsWith('{')) {
    const parsed = JSON.parse(text);
    const items = Array.isArray(parsed) ? parsed : parsed.users;
    if (!Array.isArray(items) || !items.length) throw new Error('JSON 需包含非空账号数组。');
    return items;
  }
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  const items = [];
  for (const line of lines) {
    const cols = line.split(/[,\t，]+/).map((c) => c.trim());
    if (cols.length < 2) throw new Error(`行格式错误：「${line}」（至少需要工号与口令，或工号,姓名,口令）`);
    if (cols.length === 2) {
      items.push({ employeeId: cols[0], name: cols[0], passcode: cols[1], role: 'user', note: '' });
    } else {
      items.push({
        employeeId: cols[0],
        name: cols[1] || cols[0],
        passcode: cols[2] || '',
        role: cols[3] === 'admin' ? 'admin' : 'user',
        note: cols.slice(4).join(' '),
      });
    }
  }
  return items;
}

function emptyDefDraft() {
  return {
    editing: false, id: '', label: '', scope: 'custom', owner: '', group: '',
    description: '', sourceTags: '', clues: '', hit: '', exclude: '', evidence: '',
    visibleTo: [], enabled: true,
  };
}

function emptyUserDraft() {
  return {
    editing: false, employeeId: '', name: '', role: 'user', passcode: '', note: '', active: true,
  };
}

function startWorkbench() {
  const authGate = document.getElementById('auth-gate');
  const appShell = document.getElementById('app-shell');
  const main = document.getElementById('main');
  const sidebar = document.getElementById('sidebar');
  const topbar = document.getElementById('topbar');
  const toast = document.getElementById('toast');
  const renderers = {
    overview: overviewView,
    captures: capturesView,
    batch: batchView,
    denoise: denoiseView,
    pushes: pushView,
    definitions: definitionsView,
    users: usersView,
    settings: settingsView,
  };
  let authState = { authenticated: false, user: null, demo: false };
  let current;
  let toastTimer;
  let autoRefresh = false;
  let autoTimer;
  let searchDebounce;

  // Persistent UI preferences across route changes
  const prefs = {
    hmDays: 7,
    hmEndDate: '',
    hmGranularity: 'slot', // 'slot' | 'hour'
    hmHourScope: 'active', // 'active' | 'all'
    hmMetric: 'count',     // 'count' | 'labeled'
    hmActiveDaysOnly: false,
    selectedStart: null,
    expandAll: false,
  };

  function notify(message, error = false) {
    clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.toggle('error', error);
    toast.hidden = false;
    toastTimer = setTimeout(() => { toast.hidden = true; }, 5200);
  }

  function showLoginGate(errorMessage = '') {
    clearInterval(autoTimer);
    autoRefresh = false;
    current = null;
    appShell.hidden = true;
    authGate.hidden = false;
    const demoBox = authState.demo ? `
      <div class="auth-demo-box">
        <div class="auth-demo-title">演示模式 · 一键填入体验按工号权限隔离</div>
        <div class="auth-demo-list">
          <button type="button" class="auth-demo-btn" data-demo-emp="admin" data-demo-code="voc-admin-2026">
            <span><strong>admin</strong>（平台管理员）</span>
            <small>全量数据 + 账号/定义管理</small>
          </button>
          <button type="button" class="auth-demo-btn" data-demo-emp="E1001" data-demo-code="1001">
            <span><strong>E1001</strong>（张三）</span>
            <small>通用 + 大文件加载专属</small>
          </button>
          <button type="button" class="auth-demo-btn" data-demo-emp="E1002" data-demo-code="1002">
            <span><strong>E1002</strong>（李四）</span>
            <small>通用 + 附件打开专属</small>
          </button>
        </div>
      </div>` : '';

    authGate.innerHTML = `
      <div class="auth-card">
        <div class="auth-brand">
          <span class="auth-brand-mark" aria-hidden="true">${icon('logo', 22)}</span>
          <div>
            <h1>VOC 处理工作台</h1>
            <p>请使用平台分配的工号与专属口令登录</p>
          </div>
        </div>
        ${errorMessage ? `<div class="auth-error" role="alert">${escape(errorMessage)}</div>` : ''}
        <form id="wb-login-form" class="auth-form">
          <label>
            <span>工号</span>
            <input id="login-emp" name="employeeId" type="text" autocomplete="username" placeholder="请输入工号（如 E1001）" required autofocus>
          </label>
          <label>
            <span>访问口令</span>
            <input id="login-passcode" name="passcode" type="password" autocomplete="current-password" placeholder="请输入您的访问口令" required>
          </label>
          <button type="submit" class="button primary auth-submit" id="login-submit">${icon('lock', 15)} 登录工作台</button>
        </form>
        ${demoBox}
        <p class="auth-hint">登录后，系统仅为您展示平台通用问题定义及分配给您本人的专属问题定义识别结果；不同成员的专属数据严格隔离。如需开通或重置口令，请联系平台管理员。</p>
      </div>`;

    const form = authGate.querySelector('#wb-login-form');
    const empInput = authGate.querySelector('#login-emp');
    const codeInput = authGate.querySelector('#login-passcode');
    const submitBtn = authGate.querySelector('#login-submit');

    for (const btn of authGate.querySelectorAll('[data-demo-emp]')) {
      btn.addEventListener('click', () => {
        empInput.value = btn.dataset.demoEmp || '';
        codeInput.value = btn.dataset.demoCode || '';
        form.requestSubmit();
      });
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const employeeId = empInput.value.trim();
      const passcode = codeInput.value;
      if (!employeeId || !passcode) return;
      submitBtn.disabled = true;
      submitBtn.textContent = '正在验证…';
      try {
        const res = await authApi('login', { employeeId, passcode });
        authState = { authenticated: true, user: res.user, demo: Boolean(res.demo) };
        authGate.hidden = true;
        appShell.hidden = false;
        notify(`欢迎回来，${res.user.name}（${res.user.employeeId}）`);
        navigate();
      } catch (error) {
        showLoginGate(error.message);
        const retryEmp = authGate.querySelector('#login-emp');
        if (retryEmp) {
          retryEmp.value = employeeId;
          authGate.querySelector('#login-passcode')?.focus();
        }
      }
    });
  }

  unauthorizedHandler = (msg) => {
    authState = { ...authState, authenticated: false, user: null };
    showLoginGate(msg);
  };

  function chrome(view) {
    const isAdmin = authState.user?.role === 'admin';
    const activePage = view.page === 'batch' ? 'captures' : view.page;
    const meta = pages[activePage] || pages.overview;
    const visiblePages = Object.entries(pages).filter(([, item]) => isAdmin || !item.adminOnly);

    sidebar.innerHTML = `
      <a class="brand" href="#overview">
        <span class="brand-mark" aria-hidden="true">${icon('logo', 21)}</span>
        <span><strong>VOC 工作台</strong><small>${isAdmin ? '平台管理与分发' : '个人专属数据视图'}</small></span>
      </a>
      <nav class="navigation" aria-label="主要页面">
        ${visiblePages.map(([id, item]) => `
          <a href="#${id}" ${id === activePage ? 'aria-current="page"' : ''}>
            ${icon(item.icon, 18)}
            <span>${escape(item.label)}</span>
            ${id === activePage ? '<i></i>' : ''}
          </a>`).join('')}
      </nav>
      <div class="sidebar-foot">
        <span class="local-icon">${icon('clock', 16)}</span>
        <span>
          <strong>UTC+8 东八区</strong>
          ${isAdmin
            ? '<small><a class="wb-legacy-link" href="/legacy">打开旧版处理台 →</a></small>'
            : `<small>已按工号 ${escape(authState.user?.employeeId || '')} 隔离</small>`}
        </span>
      </div>`;

    topbar.innerHTML = `
      <div class="breadcrumb">
        <span>VOC 工作台</span>
        <span aria-hidden="true">/</span>
        <strong>${escape(meta.label)}</strong>
        ${view.page === 'batch' ? `<span aria-hidden="true">/</span><span>抓取详情 (${escape(view.day)})</span>` : ''}
      </div>
      <div class="top-status">
        <button type="button" class="wb-auto-btn ${autoRefresh ? 'is-on' : ''}" id="wb-auto-refresh" aria-pressed="${autoRefresh}">
          <span class="wb-pulse-dot"></span>
          自动刷新 ${autoRefresh ? '已开启' : '关闭'}
        </button>
        <span class="wb-user-chip" title="当前登录工号：${escape(authState.user?.employeeId || '')}">
          <strong>${escape(authState.user?.name || '')}</strong>
          <small>${escape(authState.user?.employeeId || '')}</small>
          <span class="wb-role-badge ${isAdmin ? 'is-admin' : ''}">${isAdmin ? '管理员' : '成员'}</span>
        </span>
        <button type="button" class="button secondary wb-btn-sm" id="wb-logout-btn">${icon('logout', 13)} 退出</button>
      </div>`;

    topbar.querySelector('#wb-auto-refresh')?.addEventListener('click', () => {
      autoRefresh = !autoRefresh;
      clearInterval(autoTimer);
      if (autoRefresh) {
        autoTimer = setInterval(() => {
          if (current && !current.loading && !current.submitting) {
            void refresh(current, { silent: true });
          }
        }, 10000);
      }
      chrome(current);
    });

    topbar.querySelector('#wb-logout-btn')?.addEventListener('click', async () => {
      try {
        await authApi('logout', {});
      } catch {
        // Ignore network errors on logout and clear local UI state
      }
      authState = { ...authState, authenticated: false, user: null };
      showLoginGate('');
      notify('已退出登录');
    });
  }

  function selectionCount(view) {
    if (!view.data) return 0;
    return view.all ? Math.max(0, view.data.total - view.excluded.size) : view.selected.size;
  }

  function updateSelection(view) {
    if (!view.data) return;
    const n = selectionCount(view);
    const busy = view.loading || view.submitting;
    for (const box of main.querySelectorAll('[data-record]')) {
      box.checked = view.all ? !view.excluded.has(box.dataset.record) : view.selected.has(box.dataset.record);
      box.disabled = busy;
    }
    const countNode = main.querySelector('#selection-count');
    if (countNode) {
      countNode.textContent = `已选 ${count(n)} 条`;
      countNode.classList.toggle('has-selection', n > 0);
    }
    const selectAllBtn = main.querySelector('[data-action="select-all"]');
    const clearBtn = main.querySelector('[data-action="clear"]');
    const reprocessBtn = main.querySelector('[data-action="reprocess"]');
    if (selectAllBtn) selectAllBtn.disabled = !view.data.total || busy;
    if (clearBtn) clearBtn.disabled = !n || busy;
    if (reprocessBtn) reprocessBtn.disabled = !n || busy;
  }

  function clearSelection(view) {
    view.all = false;
    view.selected.clear();
    view.excluded.clear();
  }

  function findSlotInHeatmap(hm, start) {
    if (!hm || !start) return null;
    for (const dayRow of hm.matrix || []) {
      for (const s of dayRow.slots || []) {
        if (s.start === start) return s;
      }
    }
    return null;
  }

  async function refresh(view, { focus, silent = false, batchOnly = false } = {}) {
    const serial = ++view.serial;
    view.loading = true;
    if (!silent) main.setAttribute('aria-busy', 'true');
    if (!view.data && !view.heatmap && !silent) {
      main.innerHTML = '<div class="loading">正在读取 VOC 记录…</div>';
    } else if ((view.page === 'batch' || view.page === 'overview') && view.data && !silent) {
      updateSelection(view);
    }

    try {
      if (view.page === 'overview') {
        if (!batchOnly || !view.heatmap) {
          const hm = await api('heatmap', { date: view.hmEndDate, days: view.hmDays });
          if (current !== view || serial !== view.serial) return;
          view.heatmap = hm;
          view.hmEndDate = hm.endDate;
          prefs.hmEndDate = hm.endDate;
          if (!view.selectedStart || !findSlotInHeatmap(hm, view.selectedStart)) {
            view.selectedStart = view.routeStart || hm.defaultStart || null;
            prefs.selectedStart = view.selectedStart;
          }
        }
        const slotInfo = findSlotInHeatmap(view.heatmap, view.selectedStart);
        if (view.selectedStart && (!slotInfo || slotInfo.coverage !== 'missing')) {
          try {
            const batchData = await api('batch', {
              start: view.selectedStart,
              page: view.offset,
              tag: view.tag,
              query: view.query,
              status: view.status,
            });
            if (current !== view || serial !== view.serial) return;
            view.data = batchData;
            view.offset = batchData.page;
          } catch {
            if (current !== view || serial !== view.serial) return;
            view.data = null;
          }
        } else {
          view.data = null;
        }
      } else if (view.page === 'captures') {
        const requestedDay = view.day || localDate();
        let result = await api('day', { date: requestedDay });
        if (current !== view || serial !== view.serial) return;
        if (!view.explicitDay && !result.windows.length && result.latestDate && result.latestDate !== requestedDay) {
          view.day = result.latestDate;
          result = await api('day', { date: view.day });
          if (current !== view || serial !== view.serial) return;
        } else {
          view.day = requestedDay;
        }
        view.data = result;
      } else if (view.page === 'batch') {
        const result = await api('batch', {
          start: view.start,
          page: view.offset,
          tag: view.tag,
          query: view.query,
          status: view.status,
        });
        if (current !== view || serial !== view.serial) return;
        view.data = result;
        view.offset = result.page;
      } else if (view.page === 'pushes') {
        const result = await api('pushes', {
          page: view.offset,
          kind: view.pushKind,
          status: view.pushStatus,
        });
        if (current !== view || serial !== view.serial) return;
        view.data = result;
        view.offset = result.page;
      } else if (view.page === 'denoise') {
        if (!batchOnly || !view.data) {
          const result = await api('denoise');
          if (current !== view || serial !== view.serial) return;
          view.data = result;
          // Auto-expand first rule and auto-select its latest run if nothing selected yet
          if (!view.initializedDenoise && result.rules?.length) {
            view.initializedDenoise = true;
            const firstRule = result.rules[0];
            view.expandedRules.add(firstRule.id);
            if (firstRule.runs?.length) {
              view.selectedRunId = firstRule.runs[0].id;
            }
          }
          // Verify selectedRunId still exists
          const allRunIds = new Set((result.rules || []).flatMap((r) => (r.runs || []).map((run) => run.id)));
          if (view.selectedRunId && !allRunIds.has(view.selectedRunId)) {
            view.selectedRunId = null;
            view.denoiseCases = null;
          }
        }
        if (view.selectedRunId) {
          const casesData = await api('denoise/cases', {
            runId: view.selectedRunId,
            page: view.denoisePage,
            pageSize: view.denoisePageSize,
            query: view.denoiseCaseQuery,
          });
          if (current !== view || serial !== view.serial) return;
          view.denoiseCases = casesData;
          view.denoisePage = casesData.page;
        } else {
          view.denoiseCases = null;
        }
      } else if (view.page === 'users') {
        const result = await api('users');
        if (current !== view || serial !== view.serial) return;
        view.data = result;
      } else if (view.page === 'settings') {
        const result = await api('settings');
        if (current !== view || serial !== view.serial) return;
        view.data = result;
      } else {
        const result = await api('definitions');
        if (current !== view || serial !== view.serial) return;
        view.data = result;
      }

      view.loading = false;
      main.innerHTML = renderers[view.page](view);
      if ((view.page === 'batch' || view.page === 'overview') && view.data) {
        updateSelection(view);
      }
      if (focus) {
        const el = main.querySelector(focus);
        if (el) {
          el.focus();
          if (el.tagName === 'INPUT' && (el.type === 'search' || el.type === 'text')) {
            const len = el.value.length;
            el.setSelectionRange(len, len);
          }
        }
      }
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
    if (!authState.authenticated || !authState.user) {
      showLoginGate('');
      return;
    }
    let route = readRoute();
    const isAdmin = authState.user.role === 'admin';
    const targetPageKey = route.page === 'batch' ? 'captures' : route.page;
    if (!isAdmin && pages[targetPageKey]?.adminOnly) {
      notify('该页面仅限平台管理员访问，已为您跳转至数据总览。', true);
      location.hash = '#overview';
      route = { page: 'overview' };
    }
    if (route.start && route.page === 'overview') {
      prefs.selectedStart = route.start;
      prefs.hmEndDate = localDate(route.start);
    }
    current = {
      ...route,
      user: authState.user,
      explicitDay: Boolean(route.day),
      day: route.day || localDate(),
      routeStart: route.page === 'overview' ? route.start : null,
      selectedStart: route.page === 'overview' && route.start ? route.start : prefs.selectedStart,
      hmDays: prefs.hmDays,
      hmEndDate: route.date || prefs.hmEndDate,
      hmGranularity: prefs.hmGranularity,
      hmHourScope: prefs.hmHourScope,
      hmMetric: prefs.hmMetric,
      hmActiveDaysOnly: prefs.hmActiveDaysOnly,
      expandAll: prefs.expandAll,
      offset: 0,
      tag: '',
      query: '',
      status: '',
      captureFilter: 'all',
      pushKind: '',
      pushStatus: '',
      defQuery: '',
      defGroup: '',
      defScope: '',
      defDraft: emptyDefDraft(),
      userDraft: emptyUserDraft(),
      expandedRules: new Set(),
      selectedRunId: null,
      denoisePage: 0,
      denoisePageSize: prefs.denoisePageSize || 20,
      denoiseCaseQuery: '',
      draftDenoiseQuery: '',
      draftDenoiseField: 'all',
      draftDenoiseNote: '',
      initializedDenoise: false,
      all: false,
      selected: new Set(),
      excluded: new Set(),
      serial: 0,
    };
    chrome(current);
    window.scrollTo(0, 0);
    void refresh(current);
  }

  async function submit(view, button, payload) {
    if (view.submitting) return;
    view.submitting = true;
    if (button) button.disabled = true;
    if ((view.page === 'batch' || view.page === 'overview') && view.data) updateSelection(view);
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
      if (current === view && (view.page === 'batch' || view.page === 'overview') && view.data) updateSelection(view);
      if (button?.isConnected) button.disabled = false;
    }
  }

  async function submitBatchBackfill(view, button) {
    const windows = view.data?.windows || [];
    const gaps = windows.filter((w) => w.coverage !== 'covered' && !['queued', 'running'].includes(w.request_status));
    if (!gaps.length || view.submitting) return;
    view.submitting = true;
    if (button) button.disabled = true;
    try {
      let created = 0;
      for (const gap of gaps) {
        await api('requests', null, { kind: 'backfill', start: gap.start });
        created++;
      }
      if (current !== view) return;
      notify(`已批量生成 ${count(created)} 个窗口的补拉任务`);
      await refresh(view);
    } catch (error) {
      if (current === view) notify(error.message, true);
    } finally {
      view.submitting = false;
      if (button?.isConnected) button.disabled = false;
    }
  }

  function syncDefDraftFromDom(view) {
    if (!view || view.page !== 'definitions') return;
    const d = view.defDraft || emptyDefDraft();
    const val = (sel) => main.querySelector(sel)?.value ?? '';
    if (main.querySelector('#def-in-id')) {
      d.id = val('#def-in-id').trim();
      d.label = val('#def-in-label').trim();
      d.scope = val('#def-in-scope') || 'custom';
      d.enabled = val('#def-in-enabled') !== '0';
      d.description = val('#def-in-desc').trim();
      d.owner = val('#def-in-owner').trim();
      d.group = val('#def-in-group').trim();
      d.sourceTags = val('#def-in-source-tags').trim();
      d.clues = val('#def-in-clues').trim();
      d.hit = val('#def-in-hit').trim();
      d.exclude = val('#def-in-exclude').trim();
      d.evidence = val('#def-in-evidence').trim();
      const boxes = [...main.querySelectorAll('input[name="def-visible-to"]')];
      if (boxes.length) {
        d.visibleTo = boxes.filter((b) => b.checked).map((b) => b.value);
      }
    }
    view.defDraft = d;
  }

  main.addEventListener('input', (event) => {
    const input = event.target;
    if (input.id === 'batch-search') {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        if (!current) return;
        current.query = input.value;
        current.offset = 0;
        clearSelection(current);
        void refresh(current, { focus: '#batch-search', batchOnly: true });
      }, 240);
    }
    if (input.id === 'def-search') {
      if (!current || current.page !== 'definitions' || !current.data) return;
      syncDefDraftFromDom(current);
      current.defQuery = input.value;
      main.innerHTML = definitionsView(current);
      const el = main.querySelector('#def-search');
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    }
    if (input.id === 'denoise-input-query') current.draftDenoiseQuery = input.value;
    if (input.id === 'denoise-input-note') current.draftDenoiseNote = input.value;
    if (input.id === 'denoise-case-search') {
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        if (!current || current.page !== 'denoise') return;
        current.denoiseCaseQuery = input.value;
        current.denoisePage = 0;
        void refresh(current, { focus: '#denoise-case-search', batchOnly: true });
      }, 240);
    }
  });

  main.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!current || current.loading || current.submitting) return;
    const view = current;

    if (form.id === 'wb-denoise-form') {
      event.preventDefault();
      const query = (view.draftDenoiseQuery || main.querySelector('#denoise-input-query')?.value || '').trim();
      const matchField = view.draftDenoiseField || main.querySelector('#denoise-input-field')?.value || 'all';
      const note = (view.draftDenoiseNote || main.querySelector('#denoise-input-note')?.value || '').trim();
      if (!query) return;
      view.submitting = true;
      try {
        const result = await api('denoise', null, { action: 'create', query, matchField, note });
        if (current !== view) return;
        view.data = result;
        view.draftDenoiseQuery = '';
        view.draftDenoiseNote = '';
        if (result.lastRun) {
          view.expandedRules.add(result.lastRun.ruleId);
          view.selectedRunId = result.lastRun.runId;
          view.denoisePage = 0;
          notify(`去噪标准「${query}」已执行，本次标记 ${count(result.lastRun.matchedCount)} 条噪声数据`);
        }
        await refresh(view, { batchOnly: true });
      } catch (error) {
        if (current === view) notify(error.message, true);
      } finally {
        view.submitting = false;
      }
      return;
    }

    if (form.id === 'wb-user-form') {
      event.preventDefault();
      const employeeId = (main.querySelector('#user-in-emp')?.value || '').trim();
      const name = (main.querySelector('#user-in-name')?.value || '').trim();
      const passcode = main.querySelector('#user-in-passcode')?.value || '';
      const role = main.querySelector('#user-in-role')?.value || 'user';
      const note = (main.querySelector('#user-in-note')?.value || '').trim();
      const editing = Boolean(view.userDraft?.editing);
      view.submitting = true;
      try {
        const payload = {
          action: editing ? 'update' : 'create',
          employeeId,
          name,
          role,
          note,
          active: view.userDraft?.active !== false,
        };
        if (passcode.trim()) payload.passcode = passcode;
        const result = await api('users', null, payload);
        if (current !== view) return;
        view.data = result;
        view.userDraft = emptyUserDraft();
        main.innerHTML = usersView(view);
        notify(editing ? `已更新账号「${employeeId}」` : `已录入新账号「${employeeId}」`);
      } catch (error) {
        if (current === view) notify(error.message, true);
      } finally {
        view.submitting = false;
      }
      return;
    }

    if (form.id === 'wb-def-form') {
      event.preventDefault();
      syncDefDraftFromDom(view);
      const d = view.defDraft;
      const common = {};
      if (d.hit) common['命中'] = d.hit;
      if (d.exclude) common['排除'] = d.exclude;
      if (d.evidence) common['硬证据'] = d.evidence;
      view.submitting = true;
      try {
        const result = await api('definitions', null, {
          action: 'save',
          id: d.id,
          label: d.label,
          scope: d.scope,
          enabled: d.enabled,
          description: d.description,
          owner: d.owner,
          group: d.group,
          source_tags: d.sourceTags,
          clues: d.clues,
          common,
          visibleTo: d.scope === 'custom' ? d.visibleTo : [],
        });
        if (current !== view) return;
        view.data = result;
        const wasEdit = d.editing;
        view.defDraft = emptyDefDraft();
        main.innerHTML = definitionsView(view);
        notify(wasEdit ? `已更新问题定义「${d.label}」` : `已保存标准化问题定义「${d.label}」并加入统一处理池`);
      } catch (error) {
        if (current === view) notify(error.message, true);
      } finally {
        view.submitting = false;
      }
    }
  });

  main.addEventListener('change', (event) => {
    const input = event.target;
    if (input.id === 'def-in-scope' && current?.page === 'definitions') {
      syncDefDraftFromDom(current);
      current.defDraft.scope = input.value;
      main.innerHTML = definitionsView(current);
      return;
    }
    if (input.id === 'denoise-input-field') {
      current.draftDenoiseField = input.value;
    }
    if (input.id === 'denoise-page-size') {
      const sz = Number(input.value) || 20;
      current.denoisePageSize = sz;
      prefs.denoisePageSize = sz;
      current.denoisePage = 0;
      void refresh(current, { focus: '#denoise-page-size', batchOnly: true });
    }
    if (input.id === 'capture-date' && input.value && input.checkValidity()) {
      location.hash = dateHref(input.value);
    }
    if (input.id === 'capture-active-dates' && input.value) {
      location.hash = dateHref(input.value);
    }
    if (input.id === 'hm-end-date' && input.value && input.checkValidity()) {
      current.hmEndDate = input.value;
      prefs.hmEndDate = input.value;
      current.selectedStart = null;
      void refresh(current);
    }
    if (input.id === 'batch-tag') {
      current.tag = input.value;
      current.offset = 0;
      clearSelection(current);
      updateSelection(current);
      void refresh(current, { focus: '#batch-tag', batchOnly: true });
    }
    if (input.id === 'push-status-select') {
      current.pushStatus = input.value;
      current.offset = 0;
      void refresh(current, { focus: '#push-status-select' });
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
    if (action === 'toggle-expand') {
      view.expandAll = !view.expandAll;
      prefs.expandAll = view.expandAll;
      main.innerHTML = renderers[view.page](view);
      if (view.data) updateSelection(view);
    }
    if (action === 'select-slot') {
      const nextStart = Number(button.dataset.start);
      view.selectedStart = nextStart;
      prefs.selectedStart = nextStart;
      view.offset = 0;
      clearSelection(view);
      void refresh(view, { batchOnly: true });
    }
    if (action === 'hm-granularity') {
      view.hmGranularity = button.dataset.value;
      prefs.hmGranularity = view.hmGranularity;
      main.innerHTML = renderers[view.page](view);
      if (view.data) updateSelection(view);
    }
    if (action === 'hm-hour-scope') {
      view.hmHourScope = button.dataset.value;
      prefs.hmHourScope = view.hmHourScope;
      main.innerHTML = renderers[view.page](view);
      if (view.data) updateSelection(view);
    }
    if (action === 'hm-metric') {
      view.hmMetric = button.dataset.value;
      prefs.hmMetric = view.hmMetric;
      main.innerHTML = renderers[view.page](view);
      if (view.data) updateSelection(view);
    }
    if (action === 'hm-days') {
      view.hmDays = Number(button.dataset.days);
      view.hmActiveDaysOnly = false;
      prefs.hmDays = view.hmDays;
      prefs.hmActiveDaysOnly = false;
      void refresh(view);
    }
    if (action === 'hm-active-days') {
      view.hmActiveDaysOnly = !view.hmActiveDaysOnly;
      prefs.hmActiveDaysOnly = view.hmActiveDaysOnly;
      main.innerHTML = renderers[view.page](view);
      if (view.data) updateSelection(view);
    }
    if (action === 'hm-shift-date') {
      const delta = Number(button.dataset.delta);
      const nextDate = shiftDate(view.hmEndDate || localDate(), delta);
      view.hmEndDate = nextDate;
      prefs.hmEndDate = nextDate;
      view.selectedStart = null;
      void refresh(view);
    }
    if (action === 'hm-jump-date') {
      view.hmEndDate = button.dataset.date;
      prefs.hmEndDate = view.hmEndDate;
      view.selectedStart = null;
      void refresh(view);
    }
    if (action === 'capture-shift-date') {
      const delta = Number(button.dataset.delta);
      location.hash = dateHref(shiftDate(view.day, delta));
    }
    if (action === 'capture-filter') {
      view.captureFilter = button.dataset.filter;
      main.innerHTML = capturesView(view);
    }
    if (action === 'backfill-all') {
      void submitBatchBackfill(view, button);
    }
    if (action === 'quick-tag') {
      const clickedTag = button.dataset.tag || '';
      view.tag = view.tag === clickedTag && clickedTag !== '' ? '' : clickedTag;
      view.offset = 0;
      clearSelection(view);
      void refresh(view, { batchOnly: true });
    }
    if (action === 'batch-status') {
      view.status = button.dataset.status || '';
      view.offset = 0;
      clearSelection(view);
      void refresh(view, { batchOnly: true });
    }
    if (action === 'clear-search') {
      view.query = '';
      view.offset = 0;
      clearSelection(view);
      void refresh(view, { focus: '#batch-search', batchOnly: true });
    }
    if (action === 'reset-filters') {
      view.tag = '';
      view.query = '';
      view.status = '';
      view.offset = 0;
      clearSelection(view);
      void refresh(view, { batchOnly: true });
    }
    if (action === 'push-kind') {
      view.pushKind = button.dataset.kind || '';
      view.offset = 0;
      void refresh(view);
    }
    if (action === 'def-scope') {
      syncDefDraftFromDom(view);
      view.defScope = button.dataset.scope || '';
      main.innerHTML = definitionsView(view);
    }
    if (action === 'def-group') {
      syncDefDraftFromDom(view);
      view.defGroup = button.dataset.group || '';
      main.innerHTML = definitionsView(view);
    }
    if (action === 'clear-def-search') {
      syncDefDraftFromDom(view);
      view.defQuery = '';
      main.innerHTML = definitionsView(view);
      main.querySelector('#def-search')?.focus();
    }
    if (action === 'edit-def') {
      const ruleId = button.dataset.id;
      const rule = (view.data?.rules || []).find((r) => r.id === ruleId);
      if (rule) {
        view.defDraft = {
          editing: true,
          id: rule.id,
          label: rule.label || '',
          scope: rule.scope || 'common',
          owner: rule.owner || '',
          group: rule.group || '',
          description: rule.description || '',
          sourceTags: (rule.source_tags || []).join(', '),
          clues: (rule.clues || []).join(', '),
          hit: rule.common?.['命中'] || '',
          exclude: rule.common?.['排除'] || '',
          evidence: rule.common?.['硬证据'] || '',
          visibleTo: [...(rule.visibleTo || [])],
          enabled: rule.enabled !== false,
        };
        main.innerHTML = definitionsView(view);
        main.querySelector('#def-in-label')?.focus();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    if (action === 'cancel-def-edit') {
      view.defDraft = emptyDefDraft();
      main.innerHTML = definitionsView(view);
    }
    if (action === 'delete-def') {
      const ruleId = button.dataset.id;
      const label = button.dataset.label || ruleId;
      view.submitting = true;
      button.disabled = true;
      api('definitions', null, { action: 'delete', id: ruleId }).then((res) => {
        if (current !== view) return;
        view.data = res;
        if (view.defDraft?.id === ruleId) view.defDraft = emptyDefDraft();
        main.innerHTML = definitionsView(view);
        notify(`已删除自定义问题定义「${label}」`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'import-defs') {
      const raw = (main.querySelector('#def-import-json')?.value || '').trim();
      if (!raw) {
        notify('请输入要导入的问题定义 JSON。', true);
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        notify('JSON 格式不正确，请检查语法。', true);
        return;
      }
      const rules = Array.isArray(parsed) ? parsed : parsed.rules;
      if (!Array.isArray(rules) || !rules.length) {
        notify('JSON 需为规则数组或包含 rules 数组的对象。', true);
        return;
      }
      view.submitting = true;
      button.disabled = true;
      api('definitions', null, { action: 'import', rules }).then((res) => {
        if (current !== view) return;
        view.data = res;
        main.innerHTML = definitionsView(view);
        notify(`已批量导入 ${count(res.imported ?? rules.length)} 条标准化问题定义`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'edit-user') {
      const emp = button.dataset.emp;
      const userObj = (view.data?.users || []).find((u) => u.employeeId === emp);
      if (userObj) {
        view.userDraft = {
          editing: true,
          employeeId: userObj.employeeId,
          name: userObj.name || '',
          role: userObj.role || 'user',
          passcode: '',
          note: userObj.note || '',
          active: userObj.active !== false,
        };
        main.innerHTML = usersView(view);
        main.querySelector('#user-in-name')?.focus();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    if (action === 'cancel-user-edit') {
      view.userDraft = emptyUserDraft();
      main.innerHTML = usersView(view);
    }
    if (action === 'toggle-user-active') {
      const emp = button.dataset.emp;
      view.submitting = true;
      button.disabled = true;
      api('users', null, { action: 'toggle_active', employeeId: emp }).then((res) => {
        if (current !== view) return;
        view.data = res;
        main.innerHTML = usersView(view);
        notify(`已切换工号「${emp}」的启停状态`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'delete-user') {
      const emp = button.dataset.emp;
      view.submitting = true;
      button.disabled = true;
      api('users', null, { action: 'delete', employeeId: emp }).then((res) => {
        if (current !== view) return;
        view.data = res;
        if (view.userDraft?.employeeId === emp) view.userDraft = emptyUserDraft();
        main.innerHTML = usersView(view);
        notify(`已删除工号「${emp}」及其专属可见授权`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'import-users') {
      const raw = main.querySelector('#user-import-text')?.value || '';
      let items;
      try {
        items = parseUsersImportText(raw);
      } catch (err) {
        notify(err.message, true);
        return;
      }
      view.submitting = true;
      button.disabled = true;
      api('users', null, { action: 'import', users: items }).then((res) => {
        if (current !== view) return;
        view.data = res;
        main.innerHTML = usersView(view);
        notify(`已批量导入 ${count(res.imported ?? items.length)} 个账号`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'fill-denoise-preset') {
      view.draftDenoiseQuery = button.dataset.query || '';
      main.innerHTML = denoiseView(view);
      main.querySelector('#denoise-input-query')?.focus();
    }
    if (action === 'toggle-denoise-rule') {
      const ruleId = Number(button.dataset.ruleId);
      if (view.expandedRules.has(ruleId)) {
        view.expandedRules.delete(ruleId);
      } else {
        view.expandedRules.add(ruleId);
        const ruleObj = (view.data?.rules || []).find((r) => r.id === ruleId);
        if (ruleObj?.runs?.length && !view.selectedRunId) {
          view.selectedRunId = ruleObj.runs[0].id;
          view.denoisePage = 0;
          void refresh(view, { batchOnly: true });
          return;
        }
      }
      main.innerHTML = denoiseView(view);
    }
    if (action === 'select-denoise-run') {
      const runId = Number(button.dataset.runId);
      view.selectedRunId = runId;
      view.denoisePage = 0;
      void refresh(view, { batchOnly: true });
    }
    if (action === 'denoise-page') {
      view.denoisePage = Number(button.dataset.page);
      void refresh(view, { batchOnly: true });
    }
    if (action === 'clear-denoise-case-search') {
      view.denoiseCaseQuery = '';
      view.denoisePage = 0;
      void refresh(view, { focus: '#denoise-case-search', batchOnly: true });
    }
    if (action === 'rerun-denoise-rule') {
      const ruleId = Number(button.dataset.ruleId);
      view.submitting = true;
      button.disabled = true;
      api('denoise', null, { action: 'rerun', ruleId }).then((res) => {
        if (current !== view) return;
        view.data = res;
        if (res.lastRun) {
          view.expandedRules.add(ruleId);
          view.selectedRunId = res.lastRun.runId;
          view.denoisePage = 0;
          notify(`已重新扫描去噪，新增去噪记录 #${res.lastRun.runId}（标记 ${count(res.lastRun.matchedCount)} 条）`);
        }
        return refresh(view, { batchOnly: true });
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'delete-denoise-rule') {
      const ruleId = Number(button.dataset.ruleId);
      const q = button.dataset.query || '';
      view.submitting = true;
      button.disabled = true;
      api('denoise', null, { action: 'delete', ruleId }).then((res) => {
        if (current !== view) return;
        view.data = res;
        view.expandedRules.delete(ruleId);
        const cleared = res.deletedRule?.clearedCount ?? 0;
        notify(`已删除去噪标准「${q}」，原数据库中 ${count(cleared)} 条 VOC 的噪声标记已同步清除`);
        return refresh(view);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'unmark-noise-case') {
      const runId = Number(button.dataset.runId);
      const caseId = button.dataset.caseId;
      view.submitting = true;
      button.disabled = true;
      api('denoise', null, { action: 'unmark_case', runId, caseId }).then((res) => {
        if (current !== view) return;
        view.data = res;
        notify(`已移除 ${caseId} 的噪声标记`);
        return refresh(view, { batchOnly: true });
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'set-denoise-mode') {
      const mode = button.dataset.mode;
      view.submitting = true;
      button.disabled = true;
      api('settings', null, { homeDenoiseMode: mode }).then((res) => {
        if (current !== view) return;
        view.data = res;
        main.innerHTML = settingsView(view);
        notify(`主页展示已切换为「${mode === 'denoised' ? '去噪后内容显示' : '原始全量内容显示'}」，返回主页即可查看实时效果`);
      }).catch((err) => {
        if (current === view) notify(err.message, true);
      }).finally(() => {
        view.submitting = false;
      });
    }
    if (action === 'page') {
      view.offset = Number(button.dataset.page);
      void refresh(view, { focus: '.wb-pager button:not(:disabled)', batchOnly: view.page === 'overview' });
    }
    if (action === 'backfill') {
      void submit(view, button, { kind: 'backfill', start: Number(button.dataset.start) });
    }
    if (action === 'select-all' || action === 'clear') {
      clearSelection(view);
      view.all = action === 'select-all';
      updateSelection(view);
    }
    if (action === 'reprocess') {
      const targetStart = view.page === 'overview' ? view.selectedStart : view.start;
      const selection = view.all
        ? {
            all: true,
            tag: view.data.tag,
            query: view.data.query || '',
            status: view.data.status || '',
            excluded: [...view.excluded],
            count: selectionCount(view),
          }
        : { ids: [...view.selected] };
      void submit(view, button, { kind: 'reprocess', start: targetStart, ...selection });
    }
  });

  window.addEventListener('hashchange', navigate);

  authApi('me').then((session) => {
    authState = {
      authenticated: Boolean(session.authenticated),
      user: session.user || null,
      demo: Boolean(session.demo),
    };
    if (authState.authenticated && authState.user) {
      authGate.hidden = true;
      appShell.hidden = false;
      navigate();
    } else {
      showLoginGate('');
    }
  }).catch((error) => {
    showLoginGate(error.message || '无法连接服务端进行身份验证。');
  });
}

if (/^\/legacy\/?$/.test(location.pathname)) {
  const me = await authApi('me').catch(() => ({ authenticated: false }));
  if (!me.authenticated || me.user?.role !== 'admin') {
    location.href = '/';
  } else {
    document.getElementById('app-shell')?.removeAttribute('hidden');
    await import('./app.mjs');
  }
} else {
  startWorkbench();
}
