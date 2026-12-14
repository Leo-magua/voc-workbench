import json
import time
from datetime import date, datetime, timedelta, timezone

from .auth import load_effective_definitions, visible_rule_ids
from .source import DEMO_END, SLOT, json_text
from .store import get_meta, load_definitions, put_meta, transaction, window

ZONE = timezone(timedelta(hours=8))
PAGE_SIZE = 30
MATCH_FIELDS = ('all', 'title', 'text', 'tags', 'channel')


def get_denoise_mode(db):
    mode = get_meta(db, 'home_denoise_mode')
    return 'raw' if mode == 'raw' else 'denoised'


def collection_bounds(db):
    first, latest = db.execute('SELECT MIN(start), MAX(start) FROM windows').fetchone()
    origin = get_meta(db, 'origin')
    start = min(int(origin), first) if origin is not None and first is not None else (
        int(origin) if origin is not None else first)
    end = DEMO_END if get_meta(db, 'mode') == 'demo' else int(time.time()) // SLOT * SLOT
    return start, end, latest


def capture_day(db, day):
    day = date.fromisoformat(day)
    start = int(datetime(day.year, day.month, day.day, tzinfo=ZONE).timestamp())
    end = start + 86400
    origin, closed, latest = collection_bounds(db)
    records = db.execute('''
        SELECT start, coverage, error, pulled - duplicates AS count FROM windows WHERE start>=? AND start<?
    ''', (start, end)).fetchall()
    by_start = {row['start']: dict(row) for row in records}
    labeled_by_start = dict(db.execute('''
        SELECT start, count(*) FROM cases
        WHERE start>=? AND start<? AND labels!='[]'
        GROUP BY start
    ''', (start, end)).fetchall())
    requests = db.execute('''
        SELECT r.start, r.status FROM workbench_requests r
        WHERE r.kind='backfill' AND r.start>=? AND r.start<?
          AND r.id=(SELECT MAX(id) FROM workbench_requests WHERE kind='backfill' AND start=r.start)
    ''', (start, end))
    requested = dict(requests)
    if origin is not None:
        for slot in range(max(start, origin), min(end, closed), SLOT):
            by_start.setdefault(slot, {'start': slot, 'coverage': 'missing', 'count': None})
    for row in by_start.values():
        row['end'] = row['start'] + SLOT
        row['request_status'] = requested.get(row['start'])
        row['labeled'] = labeled_by_start.get(row['start'], 0)
        if row.pop('error', None):
            row['coverage'] = 'error'
    windows = sorted(by_start.values(), key=lambda row: -row['start'])
    active_dates = [
        datetime.fromtimestamp(row[0], ZONE).date().isoformat()
        for row in db.execute('SELECT DISTINCT (start + 28800) / 86400 * 86400 - 28800 FROM windows ORDER BY 1 DESC LIMIT 60')
    ]
    stats = {
        'totalWindows': len(windows),
        'coveredWindows': sum(1 for row in windows if row['coverage'] == 'covered'),
        'missingWindows': sum(1 for row in windows if row['coverage'] == 'missing'),
        'partialWindows': sum(1 for row in windows if row['coverage'] == 'partial'),
        'errorWindows': sum(1 for row in windows if row['coverage'] == 'error'),
        'totalRecords': sum(row['count'] or 0 for row in windows),
        'labeledRecords': sum(row.get('labeled', 0) for row in windows),
        'queuedBackfills': sum(1 for row in windows if row.get('request_status') in ('queued', 'running')),
    }
    return {
        'windows': windows,
        'latestDate': datetime.fromtimestamp(latest, ZONE).date().isoformat() if latest is not None else None,
        'earliestDate': datetime.fromtimestamp(origin, ZONE).date().isoformat() if origin is not None else None,
        'activeDates': active_dates,
        'stats': stats,
    }


def _visible_label_sql(allowed_ids):
    """Build SQL predicate and params matching cases that have at least one label visible to viewer."""
    if allowed_ids is None:
        return "labels!='[]'", ()
    if not allowed_ids:
        return '0', ()
    allowed_json = json_text(sorted(allowed_ids))
    predicate = (
        "(labels!='[]' AND EXISTS ("
        "SELECT 1 FROM json_each(cases.labels) AS jl "
        "WHERE json_extract(jl.value, '$.id') IN (SELECT value FROM json_each(?))"
        "))"
    )
    return predicate, (allowed_json,)


def heatmap(db, end_date=None, days=7, denoise_mode=None, viewer=None):
    mode = denoise_mode if denoise_mode in ('denoised', 'raw') else get_denoise_mode(db)
    allowed_ids = visible_rule_ids(db, viewer)
    label_pred, label_params = _visible_label_sql(allowed_ids)
    origin, closed, latest = collection_bounds(db)
    latest_iso = datetime.fromtimestamp(latest, ZONE).date().isoformat() if latest is not None else None
    earliest_iso = datetime.fromtimestamp(origin, ZONE).date().isoformat() if origin is not None else None
    active_dates = [
        datetime.fromtimestamp(row[0], ZONE).date().isoformat()
        for row in db.execute('SELECT DISTINCT (start + 28800) / 86400 * 86400 - 28800 FROM windows ORDER BY 1 DESC LIMIT 60')
    ]
    anchor_iso = end_date if end_date else (latest_iso or earliest_iso or datetime.now(ZONE).date().isoformat())
    anchor = date.fromisoformat(anchor_iso)
    days = max(1, min(30, int(days)))
    first_day = anchor - timedelta(days=days - 1)
    range_start = int(datetime(first_day.year, first_day.month, first_day.day, tzinfo=ZONE).timestamp())
    range_end = int(datetime(anchor.year, anchor.month, anchor.day, tzinfo=ZONE).timestamp()) + 86400

    records = db.execute('''
        SELECT start, coverage, error, pulled - duplicates AS count
        FROM windows WHERE start>=? AND start<?
    ''', (range_start, range_end)).fetchall()
    by_start = {row['start']: dict(row) for row in records}
    case_agg = {
        row['start']: dict(row)
        for row in db.execute(f'''
            SELECT start,
                   count(*) AS total_cases,
                   sum(CASE WHEN noise=1 THEN 1 ELSE 0 END) AS noise_cases,
                   sum(CASE WHEN {label_pred} THEN 1 ELSE 0 END) AS raw_labeled,
                   sum(CASE WHEN noise=0 AND {label_pred} THEN 1 ELSE 0 END) AS clean_labeled
            FROM cases
            WHERE start>=? AND start<?
            GROUP BY start
        ''', (*label_params, *label_params, range_start, range_end)).fetchall()
    }
    requested = dict(db.execute('''
        SELECT r.start, r.status FROM workbench_requests r
        WHERE r.kind='backfill' AND r.start>=? AND r.start<?
          AND r.id=(SELECT MAX(id) FROM workbench_requests WHERE kind='backfill' AND start=r.start)
    ''', (range_start, range_end)).fetchall())

    if origin is not None and closed is not None:
        for slot in range(max(range_start, origin), min(range_end, closed), SLOT):
            by_start.setdefault(slot, {'start': slot, 'coverage': 'missing', 'count': None})

    for row in by_start.values():
        row['end'] = row['start'] + SLOT
        row['request_status'] = requested.get(row['start'])
        agg = case_agg.get(row['start'], {})
        raw_count = row['count']
        noise_count = agg.get('noise_cases') or 0
        clean_count = max(0, (raw_count or 0) - noise_count) if raw_count is not None else None
        row['rawCount'] = raw_count
        row['noiseCount'] = noise_count
        row['cleanCount'] = clean_count
        row['count'] = clean_count if mode == 'denoised' else raw_count
        row['labeled'] = (agg.get('clean_labeled') or 0) if mode == 'denoised' else (agg.get('raw_labeled') or 0)
        if row.pop('error', None):
            row['coverage'] = 'error'

    matrix = []
    labeled_start = None
    default_start = None
    fallback_start = None
    for offset in range(days):
        current_day = anchor - timedelta(days=offset)
        d_start = int(datetime(current_day.year, current_day.month, current_day.day, tzinfo=ZONE).timestamp())
        d_end = d_start + 86400
        day_slots = [
            by_start[slot] for slot in sorted(by_start)
            if d_start <= slot < d_end
        ]
        for item in reversed(day_slots):
            if fallback_start is None and item['coverage'] != 'missing':
                fallback_start = item['start']
            if default_start is None and (item['count'] or 0) > 0:
                default_start = item['start']
            if labeled_start is None and (item.get('labeled') or 0) > 0:
                labeled_start = item['start']
        matrix.append({
            'date': current_day.isoformat(),
            'totalCount': sum(item['count'] or 0 for item in day_slots),
            'rawTotalCount': sum(item['rawCount'] or 0 for item in day_slots),
            'noiseCount': sum(item.get('noiseCount', 0) for item in day_slots),
            'labeledCount': sum(item.get('labeled', 0) for item in day_slots),
            'coveredCount': sum(1 for item in day_slots if item['coverage'] == 'covered'),
            'missingCount': sum(1 for item in day_slots if item['coverage'] != 'covered'),
            'slots': day_slots,
        })

    if labeled_start is not None:
        default_start = labeled_start
    if default_start is None:
        default_start = fallback_start
    if default_start is None and latest is not None:
        default_start = latest

    raw_total_cases = db.execute('SELECT count(*) FROM cases').fetchone()[0]
    noise_total_cases = db.execute('SELECT count(*) FROM cases WHERE noise=1').fetchone()[0]
    clean_total_cases = max(0, raw_total_cases - noise_total_cases)
    raw_labeled_cases = db.execute(
        f'SELECT count(*) FROM cases WHERE {label_pred}', label_params
    ).fetchone()[0]
    clean_labeled_cases = db.execute(
        f'SELECT count(*) FROM cases WHERE noise=0 AND {label_pred}', label_params
    ).fetchone()[0]
    rules_count = db.execute('SELECT count(*) FROM workbench_denoise_rules').fetchone()[0]

    total_expected = max(0, (closed - origin) // SLOT) if origin is not None and closed is not None and closed > origin else 0
    covered_total = db.execute(
        "SELECT count(*) FROM windows WHERE coverage='covered' AND error IS NULL AND start>=? AND start<?",
        (origin or 0, closed or 0),
    ).fetchone()[0] if total_expected else 0
    queued_requests = db.execute(
        "SELECT count(*) FROM workbench_requests WHERE status IN ('queued','running')"
    ).fetchone()[0]
    if viewer and viewer.get('role') != 'admin':
        push_counts = dict(db.execute(
            '''SELECT status, count(*) FROM workbench_push_log p
               WHERE NOT EXISTS (SELECT 1 FROM workbench_push_targets t WHERE t.push_id = p.id)
                  OR EXISTS (SELECT 1 FROM workbench_push_targets t WHERE t.push_id = p.id AND t.employee_id = ?)
               GROUP BY status''',
            (viewer['employee_id'],),
        ).fetchall())
    else:
        push_counts = dict(db.execute(
            'SELECT status, count(*) FROM workbench_push_log GROUP BY status'
        ).fetchall())

    return {
        'endDate': anchor.isoformat(),
        'days': days,
        'homeDenoiseMode': mode,
        'latestDate': latest_iso,
        'earliestDate': earliest_iso,
        'activeDates': active_dates,
        'defaultStart': default_start,
        'summary': {
            'totalCases': clean_total_cases if mode == 'denoised' else raw_total_cases,
            'rawTotalCases': raw_total_cases,
            'noiseCases': noise_total_cases,
            'cleanTotalCases': clean_total_cases,
            'rulesCount': rules_count,
            'labeledCases': clean_labeled_cases if mode == 'denoised' else raw_labeled_cases,
            'rawLabeledCases': raw_labeled_cases,
            'cleanLabeledCases': clean_labeled_cases,
            'totalWindows': total_expected,
            'coveredWindows': covered_total,
            'missingWindows': max(0, total_expected - covered_total),
            'queuedRequests': queued_requests,
            'pushSuccess': push_counts.get('success', 0),
            'pushFailed': push_counts.get('failed', 0),
        },
        'matrix': matrix,
    }


def batch_index(db, stored, include_noise=True, viewer=None):
    effective = load_effective_definitions(db, include_disabled=True)
    stored_defs = json.loads(stored['definitions']) if stored['definitions'] else None
    names = {}
    scopes = {}
    if stored_defs:
        for rule in stored_defs.get('rules', []):
            names[rule['id']] = rule['label']
            scopes[rule['id']] = rule.get('scope', 'common')
    for rule in effective['rules']:
        names[rule['id']] = rule['label']
        scopes[rule['id']] = rule.get('scope', 'common')

    allowed_ids = visible_rule_ids(db, viewer)
    entries = []
    clause = '' if include_noise else ' AND noise=0'
    for row in db.execute(f'SELECT id,tags,labels,noise FROM cases WHERE start=?{clause} ORDER BY id', (stored['start'],)):
        tags = json.loads(row['tags'])
        raw_labels = json.loads(row['labels'])
        if allowed_ids is not None:
            raw_labels = [lb for lb in raw_labels if lb.get('id') in allowed_ids]
        labels = [label.get('name') or names.get(label['id'], label['id']) for label in raw_labels]
        label_meta = [
            {
                'id': label['id'],
                'name': label.get('name') or names.get(label['id'], label['id']),
                'scope': scopes.get(label['id'], 'common'),
            }
            for label in raw_labels
        ]
        entries.append({
            'id': row['id'], 'tags': tags, 'labels': labels,
            'labelMeta': label_meta, 'noise': bool(row['noise']),
        })
    return entries


def by_tag(entries, tag):
    return [row for row in entries if not tag or tag in row['tags'] or tag in row['labels']]


def filter_entries(db, start, entries, tag='', query='', status=''):
    rows = by_tag(entries, tag)
    if status == 'labeled':
        rows = [row for row in rows if row['labels']]
    elif status == 'unlabeled':
        rows = [row for row in rows if not row['labels']]
    elif status == 'noise':
        rows = [row for row in rows if row.get('noise')]
    keyword = (query or '').strip().casefold()
    if keyword and rows:
        texts = {
            item['id']: f"{item['id']}\n{item['title']}\n{item['text']}\n{item['channel']}".casefold()
            for item in db.execute('SELECT id,title,text,channel FROM cases WHERE start=?', (start,))
        }
        rows = [
            row for row in rows
            if keyword in texts.get(row['id'], '')
            or any(keyword in label.casefold() for label in row['tags'] + row['labels'])
        ]
    return rows


def page_bounds(total, page, page_size=PAGE_SIZE):
    page = min(page, max(0, (total - 1) // page_size))
    return page, page * page_size


def record_details(db, rows):
    if not rows:
        return rows
    ids = json_text([row['id'] for row in rows])
    details = {row['id']: dict(row) for row in db.execute('''
        SELECT id,title,text,channel,noise FROM cases WHERE id IN (SELECT value FROM json_each(?))
    ''', (ids,))}
    statuses = {rid: {} for rid in details}
    for item in db.execute('''
        SELECT jc.case_id,a.engine,a.status,MAX(a.id) FROM job_cases jc
          JOIN attempts a ON a.job_id=jc.job_id
        WHERE jc.case_id IN (SELECT value FROM json_each(?)) AND a.engine IN ('api','hermes')
        GROUP BY jc.case_id,a.engine
    ''', (ids,)):
        engine = 'python' if item['engine'] == 'api' else 'hermes'
        statuses[item['case_id']][engine] = {'status': {'error': 'failed', 'interrupted': 'failed'}.get(
            item['status'], item['status']), 'api': item['engine'] == 'api'}
    for item in db.execute('''
        SELECT case_id,engine,status FROM workbench_processing WHERE case_id IN (SELECT value FROM json_each(?))
    ''', (ids,)):
        statuses[item['case_id']][item['engine']] = {'status': item['status']}
    noise_rules = {rid: [] for rid in details}
    for item in db.execute('''
        SELECT DISTINCT m.case_id, r.query
        FROM workbench_noise_marks m
        JOIN workbench_denoise_rules r ON r.id = m.rule_id
        WHERE m.case_id IN (SELECT value FROM json_each(?))
        ORDER BY r.id
    ''', (ids,)):
        noise_rules[item['case_id']].append(item['query'])
    return [{
        **row,
        **details[row['id']],
        'noise': bool(details[row['id']]['noise']),
        'noiseRules': noise_rules.get(row['id'], []),
        'processing': statuses[row['id']],
    } for row in rows]


def capture_batch(db, start, tag='', page=0, query='', status='', denoise_mode=None, viewer=None):
    stored = window(db, start)
    if not stored:
        raise ValueError('这个窗口还没有抓取记录。')
    mode = denoise_mode if denoise_mode in ('denoised', 'raw') else get_denoise_mode(db)
    all_entries = batch_index(db, stored, include_noise=True, viewer=viewer)
    raw_count = len(all_entries)
    noise_count = sum(1 for row in all_entries if row.get('noise'))
    entries = [row for row in all_entries if not row.get('noise')] if mode == 'denoised' else all_entries
    matching = filter_entries(db, start, entries, tag, query, status)
    page, offset = page_bounds(len(matching), page)
    previous = db.execute('''
        SELECT id,status,json_array_length(case_ids) AS count FROM workbench_requests
          WHERE kind='reprocess' AND start=? ORDER BY id DESC LIMIT 1
    ''', (start,)).fetchone()
    label_counts, source_counts = {}, {}
    labeled_count = 0
    for row in entries:
        if row['labels']:
            labeled_count += 1
        for lb in set(row['labels']):
            label_counts[lb] = label_counts.get(lb, 0) + 1
        for tg in set(row['tags']):
            source_counts[tg] = source_counts.get(tg, 0) + 1
    tag_summary = (
        [{'name': name, 'count': n, 'kind': 'label'} for name, n in sorted(label_counts.items(), key=lambda x: (-x[1], x[0]))] +
        [{'name': name, 'count': n, 'kind': 'tag'} for name, n in sorted(source_counts.items(), key=lambda x: (-x[1], x[0])) if name not in label_counts]
    )
    return {
        'start': start, 'end': start + SLOT, 'tag': tag, 'query': query, 'status': status,
        'homeDenoiseMode': mode,
        'total': len(matching), 'count': len(entries),
        'rawCount': raw_count, 'noiseCount': noise_count,
        'labeledCount': labeled_count, 'unlabeledCount': len(entries) - labeled_count,
        'page': page, 'pageSize': PAGE_SIZE,
        'tags': sorted({label for row in entries for label in row['tags'] + row['labels']}),
        'tagSummary': tag_summary,
        'rows': record_details(db, matching[offset:offset + PAGE_SIZE]),
        'request': dict(previous) if previous else None,
    }


def push_log(db, page=0, kind='', status='', viewer=None):
    is_restricted = bool(viewer and viewer.get('role') != 'admin')
    scope_clause = (
        '(NOT EXISTS (SELECT 1 FROM workbench_push_targets t WHERE t.push_id = workbench_push_log.id)'
        ' OR EXISTS (SELECT 1 FROM workbench_push_targets t WHERE t.push_id = workbench_push_log.id AND t.employee_id = ?))'
    )
    base_clauses, base_params = [], []
    if is_restricted:
        base_clauses.append(scope_clause)
        base_params.append(viewer['employee_id'])

    clauses, params = list(base_clauses), list(base_params)
    if kind in ('quarter_hour', 'weekly'):
        clauses.append('kind=?')
        params.append(kind)
    if status in ('success', 'failed'):
        clauses.append('status=?')
        params.append(status)
    where = (' WHERE ' + ' AND '.join(clauses)) if clauses else ''
    base_where = (' WHERE ' + ' AND '.join(base_clauses)) if base_clauses else ''
    total = db.execute('SELECT count(*) FROM workbench_push_log' + where, params).fetchone()[0]
    page, offset = page_bounds(total, page)
    rows = db.execute(f'''
        SELECT id,kind,period_start,period_end,written_at,status FROM workbench_push_log{where}
        ORDER BY written_at DESC,id DESC LIMIT ? OFFSET ?
    ''', (*params, PAGE_SIZE, offset)).fetchall()

    row_ids = [r['id'] for r in rows]
    target_map = {}
    if row_ids:
        for t in db.execute(
            '''SELECT t.push_id, t.employee_id, u.name
               FROM workbench_push_targets t
               LEFT JOIN workbench_users u ON u.employee_id = t.employee_id
               WHERE t.push_id IN (SELECT value FROM json_each(?))
               ORDER BY t.employee_id''',
            (json_text(row_ids),),
        ).fetchall():
            target_map.setdefault(t['push_id'], []).append({
                'employeeId': t['employee_id'],
                'name': t['name'] or t['employee_id'],
            })

    out_rows = []
    for row in rows:
        item = dict(row)
        targets = target_map.get(row['id'], [])
        if is_restricted:
            item['audience'] = 'personal' if targets else 'common'
        else:
            item['audience'] = 'personal' if targets else 'common'
            item['targets'] = targets
        out_rows.append(item)

    by_status = dict(db.execute(
        'SELECT status, count(*) FROM workbench_push_log' + base_where + ' GROUP BY status',
        base_params,
    ).fetchall())
    by_kind = dict(db.execute(
        'SELECT kind, count(*) FROM workbench_push_log' + base_where + ' GROUP BY kind',
        base_params,
    ).fetchall())
    return {
        'rows': out_rows,
        'total': total,
        'page': page,
        'pageSize': PAGE_SIZE,
        'stats': {
            'totalAll': sum(by_status.values()),
            'success': by_status.get('success', 0),
            'failed': by_status.get('failed', 0),
            'quarter_hour': by_kind.get('quarter_hour', 0),
            'weekly': by_kind.get('weekly', 0),
        },
    }


def question_definitions(db=None, viewer=None):
    is_admin = viewer is None or viewer.get('role') == 'admin'
    config = load_effective_definitions(db, include_disabled=is_admin) if db is not None else load_definitions()
    allowed_ids = visible_rule_ids(db, viewer, config) if (db is not None and not is_admin) else None
    user_names = {}
    users_list = []
    if db is not None and is_admin:
        for row in db.execute(
            "SELECT employee_id, name, role, active FROM workbench_users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, employee_id"
        ).fetchall():
            user_names[row['employee_id']] = row['name'] or row['employee_id']
            users_list.append({
                'employeeId': row['employee_id'],
                'name': row['name'] or row['employee_id'],
                'role': row['role'],
                'active': bool(row['active']),
            })

    rules = []
    for rule in config['rules']:
        if allowed_ids is not None and rule['id'] not in allowed_ids:
            continue
        scope = rule.get('scope', 'common')
        item = {
            'id': rule['id'],
            'label': rule['label'],
            'description': rule['description'],
            'source_tags': rule.get('source_tags', []),
            'clues': rule.get('clues', []),
            'scope': scope,
            'enabled': bool(rule.get('enabled', True)),
            'origin': rule.get('origin', 'base'),
        }
        if 'owner' in rule:
            item['owner'] = rule['owner']
        if 'group' in rule:
            item['group'] = rule['group']
        common = rule.get('common') or config.get('common')
        if isinstance(common, dict) and common:
            item['common'] = common
        if is_admin:
            v_ids = list(rule.get('visible_to', [])) if scope == 'custom' else []
            item['visibleTo'] = v_ids
            item['visibleUsers'] = [
                {'employeeId': emp, 'name': user_names.get(emp, emp)}
                for emp in v_ids
            ]
        rules.append(item)

    result = {
        'version': config.get('version', ''),
        'fingerprint': config.get('fingerprint', ''),
        'canManage': bool(db is not None and is_admin),
        'rules': rules,
    }
    if db is not None and is_admin:
        result['users'] = users_list
    return result


def id_set(ids):
    if not isinstance(ids, list) or any(not isinstance(item, str) or not item for item in ids):
        raise ValueError('请选择有效的 VOC 记录。')
    return set(ids)


def requested_cases(db, stored, data):
    all_entries = batch_index(db, stored, include_noise=True)
    if data.get('all') is True:
        tag = data.get('tag', '')
        query = data.get('query', '')
        status = data.get('status', '')
        mode = data.get('denoise_mode') if data.get('denoise_mode') in ('denoised', 'raw') else get_denoise_mode(db)
        if not isinstance(tag, str) or not isinstance(query, str) or not isinstance(status, str):
            raise ValueError('请选择有效的筛选条件。')
        entries = [row for row in all_entries if not row.get('noise')] if mode == 'denoised' else all_entries
        excluded = id_set(data.get('excluded', []))
        filtered = filter_entries(db, stored['start'], entries, tag, query, status)
        selected = [row['id'] for row in filtered if row['id'] not in excluded]
        if len(selected) != data.get('count'):
            raise ValueError('筛选结果已变化，请刷新后重选。')
    else:
        ids = id_set(data.get('ids'))
        selected = [row['id'] for row in all_entries if row['id'] in ids]
        if len(selected) != len(ids):
            raise ValueError('所选记录不属于这个抓取窗口。')
    if not selected:
        raise ValueError('请至少选择一条 VOC。')
    return selected


def queue_request(db, data):
    if not isinstance(data, dict):
        raise ValueError('任务需要是 JSON 对象。')
    kind, start = data.get('kind'), data.get('start')
    if kind not in ('backfill', 'reprocess') or type(start) is not int or start < 0 or start % SLOT:
        raise ValueError('请选择有效的任务和时间窗口。')
    with transaction(db):
        stored = window(db, start)
        if kind == 'backfill':
            origin, closed, _ = collection_bounds(db)
            if origin is None or not origin <= start < closed or (stored and stored['coverage'] == 'covered'):
                raise ValueError('请选择尚未抓取完整的已结束窗口。')
            ids = []
        else:
            if not stored:
                raise ValueError('这个窗口还没有抓取记录。')
            ids = requested_cases(db, stored, data)
        serialized = json_text(ids)
        active = db.execute('''
            SELECT id,status FROM workbench_requests WHERE kind=? AND start=? AND case_ids=?
              AND status IN ('queued','running') ORDER BY id DESC LIMIT 1
        ''', (kind, start, serialized)).fetchone()
        if active:
            return {**dict(active), 'count': len(ids)}
        task = db.execute('INSERT INTO workbench_requests(kind,start,case_ids,created_at) VALUES (?,?,?,?)',
                          (kind, start, serialized, int(time.time()))).lastrowid
        return {'id': task, 'status': 'queued', 'count': len(ids)}


def match_case_for_rule(row, query_str, match_field='all'):
    raw_query = (query_str or '').strip().casefold()
    if not raw_query:
        return False
    tags = json.loads(row['tags']) if isinstance(row['tags'], str) else (row['tags'] or [])
    if match_field == 'title':
        haystack = (row['title'] or '').casefold()
    elif match_field == 'text':
        haystack = f"{row['title'] or ''}\n{row['text'] or ''}".casefold()
    elif match_field == 'tags':
        haystack = '\n'.join(tags).casefold()
    elif match_field == 'channel':
        haystack = (row['channel'] or '').casefold()
    else:
        haystack = f"{row['title'] or ''}\n{row['text'] or ''}\n{row['channel'] or ''}\n{' '.join(tags)}".casefold()

    branches = [branch.strip() for branch in raw_query.split('|') if branch.strip()]
    for branch in branches:
        tokens = [tok for tok in branch.split() if tok]
        if tokens and all(tok in haystack for tok in tokens):
            return True
    return False


def sync_noise_flags(db):
    db.execute('''
        UPDATE cases SET noise = CASE
          WHEN EXISTS(SELECT 1 FROM workbench_noise_marks m WHERE m.case_id = cases.id) THEN 1
          ELSE 0
        END
    ''')


def execute_denoise_rule_in_tx(db, rule_id, executed_at=None):
    rule = db.execute('SELECT * FROM workbench_denoise_rules WHERE id=?', (rule_id,)).fetchone()
    if not rule:
        raise ValueError('找不到该去噪标准。')
    now = int(executed_at) if executed_at is not None else int(time.time())
    matched_ids = []
    for row in db.execute('SELECT id,title,text,channel,tags FROM cases ORDER BY id'):
        if match_case_for_rule(row, rule['query'], rule['match_field']):
            matched_ids.append(row['id'])
    run_id = db.execute(
        'INSERT INTO workbench_denoise_runs(rule_id,executed_at,matched_count) VALUES (?,?,?)',
        (rule_id, now, len(matched_ids)),
    ).lastrowid
    if matched_ids:
        db.executemany(
            'INSERT OR REPLACE INTO workbench_noise_marks(run_id,rule_id,case_id,marked_at) VALUES (?,?,?,?)',
            [(run_id, rule_id, cid, now) for cid in matched_ids],
        )
        db.execute(
            'UPDATE cases SET noise=1 WHERE id IN (SELECT value FROM json_each(?))',
            (json_text(matched_ids),),
        )
    return {'runId': run_id, 'ruleId': rule_id, 'executedAt': now, 'matchedCount': len(matched_ids)}


def denoise_overview(db):
    mode = get_denoise_mode(db)
    total_cases = db.execute('SELECT count(*) FROM cases').fetchone()[0]
    noise_cases = db.execute('SELECT count(*) FROM cases WHERE noise=1').fetchone()[0]
    rules_rows = db.execute('SELECT * FROM workbench_denoise_rules ORDER BY id DESC').fetchall()
    runs_rows = db.execute('''
        SELECT r.*,
               (SELECT count(*) FROM workbench_noise_marks m WHERE m.run_id = r.id) AS current_count
        FROM workbench_denoise_runs r
        ORDER BY r.executed_at DESC, r.id DESC
    ''').fetchall()
    active_by_rule = dict(db.execute('''
        SELECT rule_id, count(DISTINCT case_id) FROM workbench_noise_marks GROUP BY rule_id
    ''').fetchall())
    runs_by_rule = {}
    for run in runs_rows:
        runs_by_rule.setdefault(run['rule_id'], []).append({
            'id': run['id'],
            'ruleId': run['rule_id'],
            'executedAt': run['executed_at'],
            'matchedCount': run['matched_count'],
            'currentCount': run['current_count'],
        })
    rules = []
    for row in rules_rows:
        rule_runs = runs_by_rule.get(row['id'], [])
        rules.append({
            'id': row['id'],
            'query': row['query'],
            'matchField': row['match_field'],
            'note': row['note'],
            'createdAt': row['created_at'],
            'activeNoiseCount': active_by_rule.get(row['id'], 0),
            'latestExecutedAt': rule_runs[0]['executedAt'] if rule_runs else row['created_at'],
            'runsCount': len(rule_runs),
            'runs': rule_runs,
        })
    return {
        'homeDenoiseMode': mode,
        'stats': {
            'totalRules': len(rules),
            'totalRuns': len(runs_rows),
            'totalCases': total_cases,
            'noiseCases': noise_cases,
            'cleanCases': max(0, total_cases - noise_cases),
        },
        'rules': rules,
    }


def denoise_run_cases(db, run_id, page=0, page_size=20, query=''):
    run = db.execute('''
        SELECT r.id, r.rule_id, r.executed_at, r.matched_count,
               d.query AS rule_query, d.match_field, d.note
        FROM workbench_denoise_runs r
        JOIN workbench_denoise_rules d ON d.id = r.rule_id
        WHERE r.id = ?
    ''', (run_id,)).fetchone()
    if not run:
        raise ValueError('找不到该去噪记录。')
    page_size = max(5, min(200, int(page_size or 20)))
    config = load_definitions()
    label_names = {rule['id']: rule['label'] for rule in config['rules']}
    keyword = (query or '').strip().casefold()

    rows = db.execute('''
        SELECT c.id, c.start, c.title, c.text, c.channel, c.tags, c.labels, c.noise, m.marked_at
        FROM workbench_noise_marks m
        JOIN cases c ON c.id = m.case_id
        WHERE m.run_id = ?
        ORDER BY c.start DESC, c.id ASC
    ''', (run_id,)).fetchall()

    matched = []
    for row in rows:
        tags = json.loads(row['tags'])
        labels = [item.get('name') or label_names.get(item['id'], item['id']) for item in json.loads(row['labels'])]
        if keyword:
            haystack = f"{row['id']}\n{row['title']}\n{row['text']}\n{row['channel']}\n{' '.join(tags + labels)}".casefold()
            if keyword not in haystack:
                continue
        matched.append({
            'id': row['id'],
            'start': row['start'],
            'end': row['start'] + SLOT,
            'title': row['title'],
            'text': row['text'],
            'channel': row['channel'],
            'tags': tags,
            'labels': labels,
            'noise': bool(row['noise']),
            'markedAt': row['marked_at'],
        })

    total = len(matched)
    page, offset = page_bounds(total, max(0, int(page)), page_size)
    return {
        'run': {
            'id': run['id'],
            'ruleId': run['rule_id'],
            'ruleQuery': run['rule_query'],
            'matchField': run['match_field'],
            'note': run['note'],
            'executedAt': run['executed_at'],
            'matchedCount': run['matched_count'],
        },
        'query': query,
        'total': total,
        'page': page,
        'pageSize': page_size,
        'rows': matched[offset:offset + page_size],
    }


def mutate_denoise(db, data):
    if not isinstance(data, dict):
        raise ValueError('请求体需要是 JSON 对象。')
    action = data.get('action')
    if action == 'create':
        query = (data.get('query') or '').strip()
        if not query or len(query) > 200:
            raise ValueError('请输入有效的去噪关键词或 Query（1–200 字符）。')
        match_field = data.get('matchField') or 'all'
        if match_field not in MATCH_FIELDS:
            raise ValueError('请选择有效的匹配字段范围。')
        note = (data.get('note') or '').strip()[:300]
        now = int(time.time())
        with transaction(db):
            existing = db.execute('SELECT id FROM workbench_denoise_rules WHERE query=?', (query,)).fetchone()
            if existing:
                rule_id = existing['id']
                db.execute(
                    'UPDATE workbench_denoise_rules SET match_field=?, note=? WHERE id=?',
                    (match_field, note, rule_id),
                )
            else:
                rule_id = db.execute(
                    'INSERT INTO workbench_denoise_rules(query,match_field,note,created_at) VALUES (?,?,?,?)',
                    (query, match_field, note, now),
                ).lastrowid
            run_info = execute_denoise_rule_in_tx(db, rule_id, now)
        result = denoise_overview(db)
        result['lastRun'] = run_info
        return result

    if action == 'rerun':
        rule_id = data.get('ruleId')
        if type(rule_id) is not int or rule_id <= 0:
            raise ValueError('请选择有效的去噪标准。')
        with transaction(db):
            run_info = execute_denoise_rule_in_tx(db, rule_id, int(time.time()))
        result = denoise_overview(db)
        result['lastRun'] = run_info
        return result

    if action == 'delete':
        rule_id = data.get('ruleId')
        if type(rule_id) is not int or rule_id <= 0:
            raise ValueError('请选择要删除的去噪标准。')
        with transaction(db):
            rule = db.execute('SELECT * FROM workbench_denoise_rules WHERE id=?', (rule_id,)).fetchone()
            if not rule:
                raise ValueError('找不到要删除的去噪标准。')
            before_noise = db.execute('SELECT count(*) FROM cases WHERE noise=1').fetchone()[0]
            db.execute('DELETE FROM workbench_noise_marks WHERE rule_id=?', (rule_id,))
            db.execute('DELETE FROM workbench_denoise_runs WHERE rule_id=?', (rule_id,))
            db.execute('DELETE FROM workbench_denoise_rules WHERE id=?', (rule_id,))
            sync_noise_flags(db)
            after_noise = db.execute('SELECT count(*) FROM cases WHERE noise=1').fetchone()[0]
        result = denoise_overview(db)
        result['deletedRule'] = {'id': rule_id, 'query': rule['query'], 'clearedCount': max(0, before_noise - after_noise)}
        return result

    if action == 'unmark_case':
        run_id = data.get('runId')
        case_id = data.get('caseId')
        if type(run_id) is not int or not isinstance(case_id, str) or not case_id:
            raise ValueError('请选择有效的去噪记录和 VOC。')
        with transaction(db):
            run = db.execute('SELECT rule_id FROM workbench_denoise_runs WHERE id=?', (run_id,)).fetchone()
            if not run:
                raise ValueError('找不到该去噪记录。')
            db.execute('DELETE FROM workbench_noise_marks WHERE rule_id=? AND case_id=?', (run['rule_id'], case_id))
            sync_noise_flags(db)
        return denoise_overview(db)

    raise ValueError('未知的去噪操作。')


def get_settings(db):
    mode = get_denoise_mode(db)
    total_cases = db.execute('SELECT count(*) FROM cases').fetchone()[0]
    noise_cases = db.execute('SELECT count(*) FROM cases WHERE noise=1').fetchone()[0]
    rules_count = db.execute('SELECT count(*) FROM workbench_denoise_rules').fetchone()[0]
    runs_count = db.execute('SELECT count(*) FROM workbench_denoise_runs').fetchone()[0]
    return {
        'homeDenoiseMode': mode,
        'stats': {
            'totalCases': total_cases,
            'noiseCases': noise_cases,
            'cleanCases': max(0, total_cases - noise_cases),
            'rulesCount': rules_count,
            'runsCount': runs_count,
        },
    }


def update_settings(db, data):
    if not isinstance(data, dict):
        raise ValueError('设置参数需要是 JSON 对象。')
    mode = data.get('homeDenoiseMode')
    if mode not in ('denoised', 'raw'):
        raise ValueError('主页显示模式需为 denoised 或 raw。')
    with transaction(db):
        put_meta(db, 'home_denoise_mode', mode)
    return get_settings(db)
