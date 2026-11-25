import json
import time
from datetime import date, datetime, timedelta, timezone

from .source import DEMO_END, SLOT, json_text
from .store import get_meta, load_definitions, transaction, window

ZONE = timezone(timedelta(hours=8))
PAGE_SIZE = 30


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
        if row.pop('error', None):
            row['coverage'] = 'error'
    return {'windows': sorted(by_start.values(), key=lambda row: -row['start']),
            'latestDate': datetime.fromtimestamp(latest, ZONE).date().isoformat() if latest is not None else None}


def batch_index(db, stored):
    definitions = json.loads(stored['definitions']) if stored['definitions'] else load_definitions()
    names = {rule['id']: rule['label'] for rule in definitions['rules']}
    entries = []
    for row in db.execute('SELECT id,tags,labels FROM cases WHERE start=? ORDER BY id', (stored['start'],)):
        tags = json.loads(row['tags'])
        labels = [label.get('name') or names.get(label['id'], label['id']) for label in json.loads(row['labels'])]
        entries.append({'id': row['id'], 'tags': tags, 'labels': labels})
    return entries


def by_tag(entries, tag):
    return [row for row in entries if not tag or tag in row['tags'] or tag in row['labels']]


def page_bounds(total, page):
    page = min(page, max(0, (total - 1) // PAGE_SIZE))
    return page, page * PAGE_SIZE


def record_details(db, rows):
    if not rows:
        return rows
    ids = json_text([row['id'] for row in rows])
    details = {row['id']: dict(row) for row in db.execute('''
        SELECT id,title,text,channel FROM cases WHERE id IN (SELECT value FROM json_each(?))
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
    return [{**row, **details[row['id']], 'processing': statuses[row['id']]} for row in rows]


def capture_batch(db, start, tag, page):
    stored = window(db, start)
    if not stored:
        raise ValueError('这个窗口还没有抓取记录。')
    entries = batch_index(db, stored)
    matching = by_tag(entries, tag)
    page, offset = page_bounds(len(matching), page)
    previous = db.execute('''
        SELECT id,status,json_array_length(case_ids) AS count FROM workbench_requests
          WHERE kind='reprocess' AND start=? ORDER BY id DESC LIMIT 1
    ''', (start,)).fetchone()
    return {'start': start, 'end': start + SLOT, 'tag': tag, 'total': len(matching), 'count': len(entries),
            'page': page, 'pageSize': PAGE_SIZE, 'tags': sorted({
                label for row in entries for label in row['tags'] + row['labels']
            }), 'rows': record_details(db, matching[offset:offset + PAGE_SIZE]), 'request': dict(previous) if previous else None}


def push_log(db, page):
    total = db.execute('SELECT count(*) FROM workbench_push_log').fetchone()[0]
    page, offset = page_bounds(total, page)
    rows = db.execute('''
        SELECT kind,period_start,period_end,written_at,status FROM workbench_push_log
        ORDER BY written_at DESC,id DESC LIMIT ? OFFSET ?
    ''', (PAGE_SIZE, offset))
    return {'rows': [dict(row) for row in rows], 'total': total, 'page': page, 'pageSize': PAGE_SIZE}


def question_definitions():
    config = load_definitions()
    return {'rules': [{key: rule[key] for key in ('label', 'description')} for rule in config['rules']]}


def id_set(ids):
    if not isinstance(ids, list) or any(not isinstance(item, str) or not item for item in ids):
        raise ValueError('请选择有效的 VOC 记录。')
    return set(ids)


def requested_cases(db, stored, data):
    entries = batch_index(db, stored)
    if data.get('all') is True:
        tag = data.get('tag', '')
        if not isinstance(tag, str):
            raise ValueError('请选择有效的标签。')
        excluded = id_set(data.get('excluded', []))
        selected = [row['id'] for row in by_tag(entries, tag) if row['id'] not in excluded]
        if len(selected) != data.get('count'):
            raise ValueError('筛选结果已变化，请刷新后重选。')
    else:
        ids = id_set(data.get('ids'))
        selected = [row['id'] for row in entries if row['id'] in ids]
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
