// 精简版数据总览：顶部热力图 + 日期切换，下方标签与数据列表。
// 复用现有 /api/workbench/heatmap、batch、requests 接口，不改动原页面。

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const TAG_FOLD = 14;

const view = {
  user: null, demo: false,
  endDate: '', days: 7, gran: null, // gran: null 自动 | 'slot' | 'hour'
  heatmap: null, selected: null,
  tag: '', query: '', page: 0, data: null,
  moreTags: false, openRows: new Set(), serial: 0,
};

const $app = document.getElementById('app');
const $toast = document.getElementById('toast');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => new Intl.NumberFormat('zh-CN').format(v ?? 0);
const compact = (v) => (v >= 10000 ? (v / 10000).toFixed(1) + 'w' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : String(v));
const local = (sec) => new Date((sec + 8 * 3600) * 1000).toISOString();
const dateOf = (sec) => local(sec).slice(0, 10);
const clock = (sec) => local(sec).slice(11, 16);
const dayStart = (iso) => Date.parse(iso + 'T00:00:00+08:00') / 1000;
const weekday = (iso) => WEEKDAYS[new Date(iso + 'T12:00:00+08:00').getDay()];
const shift = (iso, d) => new Date(Date.parse(iso + 'T12:00:00Z') + d * 864e5).toISOString().slice(0, 10);

async function authApi(path, body) {
  const res = await fetch('/api/auth/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || '认证失败');
  return json;
}

async function api(path, query, body) {
  const q = query ? Object.entries(query).filter(([, v]) => v !== '' && v != null) : [];
  const url = '/api/workbench/' + path + (q.length ? '?' + new URLSearchParams(q) : '');
  const res = await fetch(url, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json();
  if (res.status === 401) {
    view.user = null;
    renderLogin(json.error || '请先登录');
    throw new Error(json.error || '请先登录');
  }
  if (!res.ok) throw new Error(json.error || '请求失败');
  return json;
}

function toast(msg) {
  $toast.textContent = msg; $toast.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { $toast.hidden = true; }, 2200);
}

function renderLogin(err = '') {
  $app.innerHTML = `<div style="max-width:380px;margin:72px auto;padding:24px;background:#fff;border:1px solid #e0e6df;border-radius:12px;">
    <h1 style="margin:0 0 6px;font-size:19px;">VOC 轻量工作台登录</h1>
    <p style="margin:0 0 16px;font-size:12.5px;color:#52615a;">请使用工号与访问口令登录后查看您有权限的数据。</p>
    ${err ? `<div style="margin-bottom:12px;padding:8px 10px;border-radius:6px;background:#fdedea;color:#9c2f23;font-size:12.5px;">${esc(err)}</div>` : ''}
    <form id="lite-login" style="display:grid;gap:12px;">
      <label style="display:grid;gap:5px;font-size:12.5px;font-weight:600;">工号
        <input id="lite-emp" type="text" required autofocus placeholder="请输入工号" style="height:38px;padding:0 10px;border:1px solid #cfd9d0;border-radius:7px;">
      </label>
      <label style="display:grid;gap:5px;font-size:12.5px;font-weight:600;">访问口令
        <input id="lite-code" type="password" required placeholder="请输入口令" style="height:38px;padding:0 10px;border:1px solid #cfd9d0;border-radius:7px;">
      </label>
      <button type="submit" style="height:38px;border:0;border-radius:7px;background:#14664a;color:#fff;font-weight:600;cursor:pointer;">登录工作台</button>
    </form>
  </div>`;
  document.getElementById('lite-login')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const employeeId = document.getElementById('lite-emp').value.trim();
    const passcode = document.getElementById('lite-code').value;
    try {
      const res = await authApi('login', { employeeId, passcode });
      view.user = res.user;
      view.demo = Boolean(res.demo);
      load();
    } catch (error) {
      renderLogin(error.message);
    }
  });
}

/* ---------- 热力图 ---------- */

function level(val, max) {
  if (!val) return 'lv0';
  const r = val / max;
  return r >= .75 ? 'lv4' : r >= .45 ? 'lv3' : r >= .18 ? 'lv2' : 'lv1';
}

function allSlots(hm) {
  return (hm.matrix || []).flatMap((d) => d.slots.map((s) => ({ ...s, date: d.date })));
}

function findSlot(hm, start) {
  return allSlots(hm).find((s) => s.start === start) || null;
}

function heatHtml() {
  const hm = view.heatmap;
  const days = hm.matrix || [];
  const slots = allSlots(hm);
  const head = `
    <div class="hm-head">
      <h1>数据总览</h1>
      <button class="nav-btn" data-act="shift" data-d="-1" title="前一天" aria-label="前一天">‹</button>
      <input class="date-in" id="end-date" type="date" value="${esc(hm.endDate)}" aria-label="截止日期">
      <button class="nav-btn" data-act="shift" data-d="1" title="后一天" aria-label="后一天">›</button>
      ${hm.latestDate && hm.latestDate !== hm.endDate
        ? `<button class="text-btn" data-act="jump" data-date="${esc(hm.latestDate)}">跳到最新 ${esc(hm.latestDate.slice(5))}</button>` : ''}
      <span class="hm-spacer"></span>
      ${view.user ? `<span style="font-size:12px;color:#52615a;">${esc(view.user.name)} (${esc(view.user.employeeId)})</span>
        <button class="text-btn" data-act="logout">退出</button>` : ''}
      <div class="seg" role="group" aria-label="天数">
        <button data-act="days" data-v="7" class="${view.days === 7 ? 'is-on' : ''}">7 天</button>
        <button data-act="days" data-v="14" class="${view.days === 14 ? 'is-on' : ''}">14 天</button>
      </div>
      <div class="seg" role="group" aria-label="粒度">
        <button data-act="gran" data-v="slot" class="${gran() === 'slot' ? 'is-on' : ''}">15 分钟</button>
        <button data-act="gran" data-v="hour" class="${gran() === 'hour' ? 'is-on' : ''}">小时</button>
      </div>
    </div>`;

  if (!slots.length) {
    return head + `<div class="hm-card"><div class="hm-empty">这段日期没有采集记录${hm.latestDate ? `，最近有数据的是 ${esc(hm.latestDate)}` : ''}</div></div>`;
  }

  const cols = columns(slots);
  const g = gran();
  let max = 1;
  const cellsByDay = days.map((d) => {
    const ds = dayStart(d.date);
    const byIdx = new Map(d.slots.map((s) => [Math.floor((s.start - ds) / 900), s]));
    const cells = cols.map((c) => {
      const group = g === 'hour'
        ? [0, 1, 2, 3].map((q) => byIdx.get(c.hour * 4 + q)).filter(Boolean)
        : [byIdx.get(c.idx)].filter(Boolean);
      if (!group.length) return null;
      const total = group.reduce((a, s) => a + (s.count || 0), 0);
      max = Math.max(max, total);
      return { group, total, labeled: group.reduce((a, s) => a + (s.labeled || 0), 0) };
    });
    return { d, cells };
  });

  const body = cellsByDay.map(({ d, cells }) => {
    const th = `<th scope="row">${esc(d.date.slice(5))}<small>${weekday(d.date)}</small></th>`;
    if (!d.slots.length) {
      return `<tr class="day-empty">${th}<td colspan="${cols.length}"><div class="cell none"></div></td></tr>`;
    }
    return `<tr>${th}${cells.map((c, i) => {
      if (!c) return '<td><div class="cell none"></div></td>';
      const { group, total, labeled } = c;
      const miss = group.every((s) => s.coverage === 'missing');
      const err = group.some((s) => s.coverage === 'error');
      const part = group.some((s) => s.coverage === 'partial' || s.coverage === 'missing');
      const target = group.find((s) => s.count > 0) || group.find((s) => s.coverage !== 'missing') || group[0];
      const sel = group.some((s) => s.start === view.selected);
      const cls = miss ? 'missing' : err ? 'error' : `${level(total, max)}${part ? ' partial' : ''}`;
      const range = g === 'hour'
        ? `${String(cols[i].hour).padStart(2, '0')}:00–${String(cols[i].hour + 1).padStart(2, '0')}:00`
        : `${clock(target.start)}–${clock(target.end)}`;
      const tip = `${d.date} ${range}\n${miss ? '漏抓' : `${n(total)} 条 · 命中 ${n(labeled)}`}`;
      return `<td><button class="cell ${cls} ${sel ? 'is-sel' : ''}" data-act="slot" data-start="${target.start}"
        title="${esc(tip)}" aria-label="${esc(tip.replace('\n', '，'))}">${miss ? '漏抓' : compact(total)}</button></td>`;
    }).join('')}</tr>`;
  }).join('');

  return head + `
    <div class="hm-card">
      <table class="hm">
        <thead><tr><th></th>${cols.map((c) => `<th scope="col" class="mono">${c.label}</th>`).join('')}</tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>`;
}

function slotSpan(slots) {
  let lo = 95; let hi = 0;
  for (const s of slots) {
    const idx = Math.floor((s.start - dayStart(s.date)) / 900);
    if (idx < lo) lo = idx;
    if (idx > hi) hi = idx;
  }
  return { lo, hi };
}

// 没选粒度时：活跃区间不超过 32 格用 15 分钟，否则自动按小时
function gran() {
  if (view.gran) return view.gran;
  const slots = allSlots(view.heatmap);
  if (!slots.length) return 'slot';
  const { lo, hi } = slotSpan(slots);
  return hi - lo + 3 > 32 ? 'hour' : 'slot';
}

function columns(slots) {
  const { lo, hi } = slotSpan(slots);
  const out = [];
  if (gran() === 'hour') {
    const h0 = Math.max(0, Math.floor(lo / 4) - 1);
    const h1 = Math.min(23, Math.floor(hi / 4) + 1);
    for (let h = h0; h <= h1; h++) out.push({ hour: h, label: String(h).padStart(2, '0') + ':00' });
  } else {
    for (let i = Math.max(0, lo - 1); i <= Math.min(95, hi + 1); i++) {
      out.push({ idx: i, hour: Math.floor(i / 4), label: `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}` });
    }
  }
  return out;
}

/* ---------- 标签 + 列表 ---------- */

function paneHtml() {
  const hm = view.heatmap;
  const info = view.selected ? findSlot(hm, view.selected) : null;
  if (!info) return `<section class="pane"><div class="list"><div class="empty">点击上方热力图中的色块，查看该时段的 VOC</div></div></section>`;

  const day = info.date;
  const ds = dayStart(day);
  const hour = Math.floor((info.start - ds) / 3600);
  const siblings = (hm.matrix.find((d) => d.date === day)?.slots || [])
    .filter((s) => Math.floor((s.start - ds) / 3600) === hour);
  const tabs = siblings.length > 1 ? `<span class="slot-tabs">${siblings.map((s) =>
    `<button class="${s.start === view.selected ? 'is-on' : ''} ${s.coverage === 'missing' ? 'miss' : ''}" data-act="slot" data-start="${s.start}">${clock(s.start)}–${clock(s.end)}</button>`).join('')}</span>` : '';

  const data = view.data;
  const title = `<h2 class="mono">${esc(day.slice(5))} ${clock(info.start)}–${clock(info.end)}</h2>`;

  if (!data) {
    const queued = ['queued', 'running'].includes(info.request_status);
    const isAdmin = view.user?.role === 'admin';
    return `<section class="pane">
      <div class="pane-head">${title}<span class="meta">${info.coverage === 'missing' ? '这个窗口还没抓取' : '暂无数据'}</span>${tabs}</div>
      <div class="list"><div class="gap-box">没有可展示的 VOC
        ${isAdmin && info.coverage === 'missing' ? `<div><button data-act="backfill" data-start="${info.start}" ${queued ? 'disabled' : ''}>${queued ? '补拉任务已在队列中' : '生成补拉任务'}</button></div>` : ''}
      </div></div></section>`;
  }

  const summary = data.tagSummary || [];
  const shown = view.moreTags ? summary : summary.slice(0, TAG_FOLD);
  const chips = `<div class="chips" aria-label="标签筛选">
      <button class="chip ${view.tag ? '' : 'is-on'}" data-act="tag" data-tag="">全部 <small>${n(data.count)}</small></button>
      ${shown.map((t) => `<button class="chip ${t.kind === 'label' ? 'ai' : ''} ${view.tag === t.name ? 'is-on' : ''}" data-act="tag" data-tag="${esc(t.name)}">${esc(t.name)} <small>${n(t.count)}</small></button>`).join('')}
      ${summary.length > TAG_FOLD ? `<button class="text-btn" data-act="more-tags">${view.moreTags ? '收起' : `更多 ${summary.length - TAG_FOLD}`}</button>` : ''}
    </div>`;

  const rows = data.rows.length ? data.rows.map((r) => {
    const open = view.openRows.has(r.id);
    const tagBtn = (t, ai) => `<button class="tag ${ai ? 'ai' : ''} ${view.tag === t ? 'is-on' : ''}" data-act="tag" data-tag="${esc(t)}">${esc(t)}</button>`;
    const tags = [...r.labels.map((t) => tagBtn(t, true)), ...r.tags.filter((t) => !r.labels.includes(t)).map((t) => tagBtn(t, false))].join('');
    return `<article class="row ${open ? 'open' : ''}">
      <div>
        <button class="title" data-act="row" data-id="${esc(r.id)}" aria-expanded="${open}">
          ${esc(r.title || '无标题')}
          ${r.text ? `<span class="snip">${esc(r.text.slice(0, 90))}</span>` : ''}
        </button>
        <div class="full">${esc(r.text || '无原文')}</div>
        <div class="sub mono">${esc(r.id)}${r.channel ? ' · ' + esc(r.channel) : ''}</div>
      </div>
      <div class="tags">${tags || '<span class="no-label">—</span>'}</div>
    </article>`;
  }).join('') : `<div class="empty">没有匹配的记录</div>`;

  const pages = Math.ceil(data.total / data.pageSize);
  const pager = pages > 1 ? `<div class="pager">
      <button data-act="page" data-p="${data.page - 1}" ${data.page === 0 ? 'disabled' : ''}>上一页</button>
      <span>第 ${data.page + 1} / ${pages} 页 · 共 ${n(data.total)} 条</span>
      <button data-act="page" data-p="${data.page + 1}" ${data.page + 1 >= pages ? 'disabled' : ''}>下一页</button>
    </div>` : '';

  return `<section class="pane">
    <div class="pane-head">${title}
      <span class="meta"><b>${n(data.count)}</b> 条 · 命中问题 <b>${n(data.labeledCount ?? 0)}</b>${
        view.tag || view.query ? ` · 当前筛选 <b>${n(data.total)}</b>` : ''}</span>${tabs}</div>
    <div class="filters">${chips}
      <input class="search" id="q" type="search" value="${esc(view.query)}" placeholder="搜索标题、正文、ID" aria-label="搜索">
    </div>
    <div class="list">${rows}</div>${pager}
  </section>`;
}

/* ---------- 渲染与加载 ---------- */

function render() {
  const keep = document.activeElement?.id === 'q' ? document.activeElement.selectionStart : null;
  $app.innerHTML = `<div id="heat">${view.heatmap ? heatHtml() : ''}</div><div id="pane">${view.heatmap ? paneHtml() : ''}</div>`;
  if (keep != null) { const q = document.getElementById('q'); q?.focus(); q?.setSelectionRange(keep, keep); }
}

async function loadBatch(serial) {
  const info = view.selected ? findSlot(view.heatmap, view.selected) : null;
  if (!info || info.coverage === 'missing') { view.data = null; return; }
  try {
    const data = await api('batch', { start: view.selected, page: view.page, tag: view.tag, query: view.query });
    if (serial !== view.serial) return;
    view.data = data; view.page = data.page;
  } catch { if (serial === view.serial) view.data = null; }
}

async function load({ heat = true } = {}) {
  const serial = ++view.serial;
  try {
    if (heat) {
      const hm = await api('heatmap', { date: view.endDate, days: view.days });
      if (serial !== view.serial) return;
      view.heatmap = hm; view.endDate = hm.endDate;
      if (!view.selected || !findSlot(hm, view.selected)) view.selected = hm.defaultStart || null;
    }
    await loadBatch(serial);
    if (serial !== view.serial) return;
    render();
  } catch (e) {
    $app.innerHTML = `<div class="lite-loading">读取失败：${esc(e.message)}</div>`;
  }
}

function select(start) {
  view.selected = start; view.tag = ''; view.query = ''; view.page = 0; view.moreTags = false;
  load({ heat: false });
}

$app.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const { act } = el.dataset;
  if (act === 'slot') return select(Number(el.dataset.start));
  if (act === 'shift') { view.endDate = shift(view.heatmap.endDate, Number(el.dataset.d)); return load(); }
  if (act === 'jump') { view.endDate = el.dataset.date; return load(); }
  if (act === 'days') { view.days = Number(el.dataset.v); return load(); }
  if (act === 'gran') { view.gran = el.dataset.v; return render(); }
  if (act === 'tag') { view.tag = view.tag === el.dataset.tag ? '' : el.dataset.tag; view.page = 0; return load({ heat: false }); }
  if (act === 'page') { view.page = Number(el.dataset.p); return load({ heat: false }); }
  if (act === 'more-tags') { view.moreTags = !view.moreTags; return render(); }
  if (act === 'row') {
    const id = el.dataset.id;
    view.openRows.has(id) ? view.openRows.delete(id) : view.openRows.add(id);
    return render();
  }
  if (act === 'logout') {
    await authApi('logout', {}).catch(() => {});
    view.user = null;
    renderLogin('');
    return;
  }
  if (act === 'backfill') {
    el.disabled = true;
    try { await api('requests', null, { kind: 'backfill', start: Number(el.dataset.start) }); toast('已生成补拉任务'); }
    catch (err) { toast(err.message); }
    return load();
  }
});

$app.addEventListener('change', (e) => {
  if (e.target.id === 'end-date' && e.target.value) { view.endDate = e.target.value; load(); }
});

let timer;
$app.addEventListener('input', (e) => {
  if (e.target.id !== 'q') return;
  clearTimeout(timer);
  timer = setTimeout(() => { view.query = e.target.value.trim(); view.page = 0; load({ heat: false }); }, 300);
});

authApi('me').then((session) => {
  view.demo = Boolean(session.demo);
  if (session.authenticated && session.user) {
    view.user = session.user;
    load();
  } else {
    renderLogin('');
  }
}).catch((err) => renderLogin(err.message));
