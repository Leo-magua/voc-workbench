import json
import os
import time
from subprocess import SubprocessError
from urllib.error import URLError

from .engines import EngineError, execute, normalize
from .source import DEMO_END, DEMO_START, SLOT, get_page, parse_time, utc
from .store import (claim, collection_error, finish, get_meta, load_definitions, put_meta,
                    put_page, transaction, window)

DEMO_PARTIAL = DEMO_START + 4 * SLOT
STATUSES = {
    'new': '待筛选', 'verify_queue': '待标签复核', 'await_scan': '待查漏筛选',
    'rejected': '复核未确认', 'closed_rejected': '复核未通过', 'confirmed': '标签已确认',
    'discover_queue': '待漏识别补提', 'discovered': '已补提',
    'reviewed': '补提未命中', 'skipped': '无线索 · 未送模型',
}
FINAL = ('confirmed', 'discovered', 'closed_rejected', 'reviewed', 'skipped')


def end_time(demo):
    return DEMO_END if demo else int(time.time()) // SLOT * SLOT


def register(db, demo):
    mode = 'demo' if demo else 'live'
    old = get_meta(db, 'mode')
    if old:
        if old != mode:
            raise ValueError('数据库的运行模式与 PC_VOC_MODE 不一致。')
        return
    with transaction(db):
        old = get_meta(db, 'mode')
        if old:
            if old != mode:
                raise ValueError('数据库的运行模式与 PC_VOC_MODE 不一致。')
            return
        since = os.environ.get('PC_VOC_START_AT')
        origin = DEMO_START if demo else parse_time(since) if since else end_time(False) - SLOT
        if origin % SLOT or origin >= end_time(demo):
            raise ValueError('PC_VOC_START_AT 必须是已经结束的 15 分钟窗口起点。')
        put_meta(db, 'mode', mode)
        put_meta(db, 'origin', str(origin))


def collect_window(db, start, demo, max_pages=0):
    committed = 0
    while not max_pages or committed < max_pages:
        old = window(db, start)
        if old and old['coverage'] == 'covered':
            break
        cursor = old['cursor'] if old else None
        try:
            response = get_page(start, cursor, demo)
            committed += int(put_page(db, start, cursor, response))
        except (ValueError, KeyError, TypeError, URLError, OSError) as error:
            collection_error(db, start, cursor, str(error)[:500])
            return {'pages': committed, 'error': str(error)[:500]}
    return {'pages': committed, 'error': None}


def collect_available(db, demo, count=96):
    origin = int(get_meta(db, 'origin'))
    end = end_time(demo)
    covered = {row[0] for row in db.execute("SELECT start FROM windows WHERE coverage='covered'")}
    gaps = [start for start in range(origin, end, SLOT) if start not in covered]
    # Keep the latest closed windows moving even while the machine catches up.
    selected = list(dict.fromkeys(gaps[-4:] + gaps[:max(0, count - 4)]))[:count]
    return [{'start': utc(start), **collect_window(db, start, demo)} for start in selected]


def process(db, engine, demo, max_jobs=0, only_start=None, retry=False):
    done = 0
    while not max_jobs or done < max_jobs:
        work = claim(db, engine, demo, only_start, retry=retry)
        if not work:
            break
        start = time.monotonic()
        raw = None
        try:
            raw = execute(engine, work['request'], work['payload'], demo)
            labels = normalize(engine, raw, work['payload'])
        except KeyboardInterrupt:
            with transaction(db):
                db.execute('UPDATE jobs SET leased_until=0 WHERE id=? AND owner=?', (work['job'], work['owner']))
            raise
        except (EngineError, ValueError, TypeError, KeyError, IndexError, URLError, OSError, SubprocessError) as error:
            if isinstance(error, EngineError) and error.raw is not None:
                raw = error.raw
            message = str(error)
            if isinstance(error, SubprocessError):
                # TimeoutExpired includes the command; avoid repeating it in the UI.
                message = 'Hermes 运行超时或进程调用失败。'
            finish(db, work, None, raw, round((time.monotonic() - start) * 1000), message[:500])
            return {'done': done, 'error': message[:500]}
        if finish(db, work, labels, raw, round((time.monotonic() - start) * 1000)):
            done += 1
    return {'done': done, 'error': None}


def initialize(db, demo):
    from .auth import ensure_default_accounts, seed_demo_custom_definitions
    register(db, demo)
    ensure_default_accounts(db, demo=demo)
    if not demo or get_meta(db, 'seeded'):
        return
    seed_demo_custom_definitions(db)
    for slot in (0, 1, 3, 5):
        result = collect_window(db, DEMO_START + slot * SLOT, True)
        if result['error']:
            raise ValueError(result['error'])
    collect_window(db, DEMO_PARTIAL, True, max_pages=1)
    process(db, 'api', True, only_start=DEMO_START)
    second = DEMO_START + SLOT
    claimed = db.execute('SELECT 1 FROM attempts JOIN jobs ON jobs.id=job_id WHERE jobs.start=?', (second,)).fetchone()
    if not claimed:
        process(db, 'api', True, max_jobs=2, only_start=second)
        incomplete = claim(db, 'api', True, only_start=second)
        if incomplete:
            # A mock interruption that the same lease recovery path will reclaim.
            with transaction(db):
                db.execute('UPDATE jobs SET leased_until=0 WHERE id=? AND owner=?',
                           (incomplete['job'], incomplete['owner']))
    with transaction(db):
        if db.execute('SELECT count(*) FROM workbench_push_log').fetchone()[0] == 0:
            db.executemany('INSERT OR IGNORE INTO workbench_push_log VALUES (?,?,?,?,?,?)', [
                ('push-demo-01', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 42, 'success'),
                ('push-demo-02', 'quarter_hour', DEMO_START + SLOT, DEMO_START + 2 * SLOT, DEMO_START + 2 * SLOT + 55, 'failed'),
                ('push-demo-03', 'quarter_hour', DEMO_START + 3 * SLOT, DEMO_START + 4 * SLOT, DEMO_START + 4 * SLOT + 31, 'success'),
                ('push-demo-week-01', 'weekly', DEMO_START - 6 * 86400, DEMO_START + 86400, DEMO_START + 4 * SLOT + 120, 'success'),
                ('push-demo-e1001', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 48, 'success'),
                ('push-demo-e1002', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 51, 'success'),
            ])
            users = {r['employee_id'] for r in db.execute('SELECT employee_id FROM workbench_users').fetchall()}
            if 'E1001' in users:
                db.execute('INSERT OR IGNORE INTO workbench_push_targets VALUES (?,?)', ('push-demo-e1001', 'E1001'))
            if 'E1002' in users:
                db.execute('INSERT OR IGNORE INTO workbench_push_targets VALUES (?,?)', ('push-demo-e1002', 'E1002'))
        if db.execute('SELECT count(*) FROM workbench_denoise_rules').fetchone()[0] == 0:
            from .workbench import execute_denoise_rule_in_tx
            demo_rules = [
                ('账号咨询', 'all', '过滤日常账号修改、登录用户名等非故障咨询噪声', DEMO_START + 2 * SLOT + 180),
                ('帮助文档', 'all', '过滤常规个人资料说明、文档入口查询等非缺陷提问', DEMO_START + 3 * SLOT + 240),
            ]
            for q_text, m_field, note_text, ts in demo_rules:
                rid = db.execute(
                    'INSERT INTO workbench_denoise_rules(query,match_field,note,created_at) VALUES (?,?,?,?)',
                    (q_text, m_field, note_text, ts),
                ).lastrowid
                execute_denoise_rule_in_tx(db, rid, ts)
        if get_meta(db, 'home_denoise_mode') is None:
            put_meta(db, 'home_denoise_mode', 'denoised')
        put_meta(db, 'seeded', '1')


def counts(db, table, start):
    return {row['status']: row['n'] for row in db.execute(
        f'SELECT status,count(*) AS n FROM {table} WHERE start=? GROUP BY status', (start,))}


def collection_status(row):
    if not row:
        return 'missing'
    return 'error' if row['error'] else row['coverage']


def window_summary(db, start, stored):
    stages = {}
    by_case = counts(db, 'cases', start) if stored else {}
    for stage in ('verify', 'discover'):
        aggregate = {'queued': 0, 'running': 0, 'done': 0, 'error': 0, 'interrupted': 0}
        if stored:
            for item in db.execute("""
                SELECT CASE WHEN status='running' AND leased_until<=? THEN 'interrupted' ELSE status END AS phase,
                       count(*) AS n FROM jobs WHERE start=? AND stage=? GROUP BY phase
            """, (int(time.time()), start, stage)):
                aggregate[item['phase']] = item['n']
        stages[stage] = aggregate
    by_jobs = {status: sum(stage[status] for stage in stages.values()) for status in stages['verify']}
    finished = sum(by_case.get(status, 0) for status in FINAL)
    recorded = sum(by_case.values())
    pending = recorded - finished
    processing = 'waiting'
    if stored and stored['coverage'] == 'covered':
        if by_jobs['running']:
            processing = 'running'
        elif by_jobs['interrupted'] or by_jobs['error']:
            processing = 'resume'
        elif not recorded or (stored['discovery_at'] and not pending):
            processing = 'done'
        elif by_jobs['done']:
            processing = 'partial'
        else:
            processing = 'queued'
    definition = json.loads(stored['definitions']) if stored and stored['definitions'] else None
    return {
        'start': start, 'end': start + SLOT,
        'coverage': collection_status(stored), 'processing': processing,
        'raw': stored['pulled'] if stored else 0,
        'duplicates': stored['duplicates'] if stored else 0,
        'recorded': recorded, 'finished': finished, 'pending': pending,
        'cases': by_case, 'stages': stages,
        'tagged': by_case.get('confirmed', 0), 'discovered': by_case.get('discovered', 0),
        'error': stored['error'] if stored else None,
        'definition': {key: definition[key] for key in ('version', 'fingerprint')} if definition else None,
    }


def overview(db, demo, offset):
    origin, end = int(get_meta(db, 'origin')), end_time(demo)
    total = max(0, (end - origin) // SLOT)
    offset = min(max(0, offset), max(0, (total - 1) // 16))
    until = end - offset * 16 * SLOT
    starts = range(max(origin, until - 16 * SLOT), until, SLOT)
    rows = {row['start']: row for row in db.execute('SELECT * FROM windows WHERE start>=? AND start<?',
                                                  (starts.start, starts.stop))}
    covered = db.execute("SELECT count(*) FROM windows WHERE coverage='covered' AND start>=? AND start<?",
                         (origin, end)).fetchone()[0]
    recorded = db.execute('SELECT count(*) FROM cases').fetchone()[0]
    labels = db.execute("SELECT count(*) FROM cases WHERE status IN ('confirmed','discovered')").fetchone()[0]
    return {'demo': demo, 'start': origin, 'end': end, 'expected': total, 'covered': covered,
            'recorded': recorded, 'labels': labels, 'offset': offset,
            'windows': [window_summary(db, start, rows.get(start)) for start in starts]}


def window_detail(db, start, page, scope):
    stored = window(db, start)
    if not stored:
        return {'window': window_summary(db, start, None), 'rows': [], 'total': 0, 'page': 0, 'tags': []}
    filters = {
        'all': ('1', ()),
        'attention': ("(candidates!='[]' OR status IN ('discovered','discover_queue','reviewed'))", ()),
        'results': ("status IN ('confirmed','discovered')", ()),
        'pending': ("status IN ('new','verify_queue','await_scan','rejected','discover_queue')", ()),
        'skipped': ("status IN ('skipped','closed_rejected','reviewed')", ()),
    }
    where, params = filters[scope]
    total = db.execute(f'SELECT count(*) FROM cases WHERE start=? AND {where}', (start, *params)).fetchone()[0]
    page = min(max(0, page), max(0, (total - 1) // 10))
    rows = db.execute(f"""SELECT id,title,channel,tags,status,candidates,labels
        FROM cases WHERE start=? AND {where} ORDER BY id LIMIT 10 OFFSET ?""",
                      (start, *params, page * 10)).fetchall()
    tags = db.execute("""
        SELECT tag.value AS name,count(*) AS n FROM cases,json_each(cases.tags) AS tag
        WHERE cases.start=? GROUP BY tag.value ORDER BY n DESC,name LIMIT 8
    """, (start,)).fetchall()
    sent = db.execute("""
        SELECT count(DISTINCT job_cases.case_id)
        FROM jobs JOIN job_cases ON jobs.id=job_cases.job_id
        WHERE start=? AND EXISTS(SELECT 1 FROM attempts WHERE attempts.job_id=jobs.id)
    """, (start,)).fetchone()[0]
    config = json.loads(stored['definitions']) if stored['definitions'] else load_definitions()
    rules = {rule['id']: rule['label'] for rule in config['rules']}
    output = []
    for row in rows:
        item = dict(row)
        for key in ('tags', 'candidates', 'labels'):
            item[key] = json.loads(item[key])
        item['status_label'] = STATUSES[item['status']]
        item['labels'] = [dict(label, name=rules[label['id']]) for label in item['labels']]
        output.append(item)
    pages = db.execute('SELECT id,cursor,length(response) AS size FROM pages WHERE start=? ORDER BY id', (start,)).fetchall()
    return {'window': window_summary(db, start, stored), 'rows': output, 'total': total, 'page': page, 'sent': sent,
            'tags': [dict(tag) for tag in tags], 'pages': [dict(item) for item in pages]}


def attempt_public(row):
    return {
        'id': row['id'], 'job_id': row['job_id'], 'engine': row['engine'], 'stage': row['stage'],
        'status': row['phase'], 'duration_ms': row['duration_ms'], 'error': row['error'],
        'request': json.loads(row['input']), 'response': row['output'],
    }


def case_detail(db, event_id):
    row = db.execute('SELECT * FROM cases WHERE id=?', (event_id,)).fetchone()
    if not row:
        raise ValueError('找不到这条 VOC。')
    state = window(db, row['start'])
    config = json.loads(state['definitions']) if state['definitions'] else load_definitions()
    rules = {rule['id']: rule['label'] for rule in config['rules']}
    labels = [dict(label, name=rules[label['id']]) for label in json.loads(row['labels'])]
    attempts = db.execute("""
        SELECT attempts.*,jobs.stage,CASE WHEN attempts.status='running' AND jobs.leased_until<=?
            THEN 'interrupted' ELSE attempts.status END AS phase
        FROM job_cases JOIN jobs ON jobs.id=job_cases.job_id
        JOIN attempts ON attempts.job_id=jobs.id
        WHERE case_id=? ORDER BY attempts.id DESC LIMIT 10
    """, (int(time.time()), event_id)).fetchall()
    return {'id': event_id, 'raw': json.loads(row['raw']), 'stage_status': row['status'],
            'status_label': STATUSES[row['status']], 'labels': labels, 'page_id': row['page_id'],
            'candidates': [rules[name] for name in json.loads(row['candidates'])],
            'attempts': [attempt_public(item) for item in attempts],
            'definition': config['version'] if state['definitions'] else None}


def page_detail(db, page):
    row = db.execute('SELECT response FROM pages WHERE id=?', (page,)).fetchone()
    if not row:
        raise ValueError('找不到这张来源页。')
    return json.loads(row['response'])
