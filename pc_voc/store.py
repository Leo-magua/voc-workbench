import hashlib
import json
import os
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from .engines import TIMEOUTS, prepare
from .source import SLOT, json_text, source_item

DEFAULT_DB = Path(__file__).resolve().parent.parent / '.demo' / 'pc-voc.sqlite3'
DEFAULT_DEFINITIONS = Path(__file__).with_name('definitions.json')
VERIFY = 'verify'
DISCOVER = 'discover'

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS windows (
  start INTEGER PRIMARY KEY, coverage TEXT NOT NULL, cursor TEXT,
  pulled INTEGER NOT NULL DEFAULT 0, duplicates INTEGER NOT NULL DEFAULT 0,
  error TEXT, definitions TEXT, indexed_at INTEGER, discovery_at INTEGER
);
CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY, start INTEGER NOT NULL REFERENCES windows(start),
  cursor TEXT NOT NULL, response TEXT NOT NULL, UNIQUE(start, cursor)
);
CREATE TABLE IF NOT EXISTS cases (
  id TEXT PRIMARY KEY, start INTEGER NOT NULL REFERENCES windows(start),
  page_id INTEGER NOT NULL REFERENCES pages(id), title TEXT NOT NULL, text TEXT NOT NULL,
  channel TEXT NOT NULL, tags TEXT NOT NULL, raw TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new', candidates TEXT NOT NULL DEFAULT '[]',
  labels TEXT NOT NULL DEFAULT '[]', noise INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS cases_window ON cases(start, status, id);
CREATE INDEX IF NOT EXISTS cases_noise ON cases(noise, start);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY, start INTEGER NOT NULL REFERENCES windows(start),
  stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
  owner TEXT, leased_until INTEGER, ready_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS jobs_window ON jobs(start, stage, status);
CREATE TABLE IF NOT EXISTS job_cases (
  job_id INTEGER NOT NULL REFERENCES jobs(id), case_id TEXT NOT NULL REFERENCES cases(id),
  PRIMARY KEY(job_id, case_id)
);
CREATE INDEX IF NOT EXISTS job_cases_case ON job_cases(case_id);
CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id),
  engine TEXT NOT NULL, status TEXT NOT NULL, started INTEGER NOT NULL,
  duration_ms INTEGER, input TEXT NOT NULL, output TEXT, error TEXT
);
CREATE INDEX IF NOT EXISTS attempts_job ON attempts(job_id);
CREATE TABLE IF NOT EXISTS workbench_requests (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('backfill','reprocess')),
  start INTEGER NOT NULL, case_ids TEXT NOT NULL, created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','done','failed'))
);
CREATE INDEX IF NOT EXISTS workbench_requests_window ON workbench_requests(kind, start, id);
CREATE TABLE IF NOT EXISTS workbench_processing (
  case_id TEXT NOT NULL REFERENCES cases(id),
  engine TEXT NOT NULL CHECK(engine IN ('python','hermes')),
  status TEXT NOT NULL CHECK(status IN ('pending','running','done','failed','not_selected')),
  PRIMARY KEY(case_id, engine)
);
CREATE TABLE IF NOT EXISTS workbench_push_log (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('quarter_hour','weekly')),
  period_start INTEGER NOT NULL, period_end INTEGER NOT NULL CHECK(period_end > period_start),
  written_at INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('success','failed'))
);
CREATE INDEX IF NOT EXISTS workbench_push_log_time ON workbench_push_log(written_at, id);
CREATE TABLE IF NOT EXISTS workbench_denoise_rules (
  id INTEGER PRIMARY KEY,
  query TEXT NOT NULL UNIQUE,
  match_field TEXT NOT NULL DEFAULT 'all' CHECK(match_field IN ('all','title','text','tags','channel')),
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_denoise_runs (
  id INTEGER PRIMARY KEY,
  rule_id INTEGER NOT NULL REFERENCES workbench_denoise_rules(id) ON DELETE CASCADE,
  executed_at INTEGER NOT NULL,
  matched_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS workbench_denoise_runs_rule ON workbench_denoise_runs(rule_id, executed_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS workbench_noise_marks (
  run_id INTEGER NOT NULL REFERENCES workbench_denoise_runs(id) ON DELETE CASCADE,
  rule_id INTEGER NOT NULL REFERENCES workbench_denoise_rules(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  marked_at INTEGER NOT NULL,
  PRIMARY KEY(run_id, case_id)
);
CREATE INDEX IF NOT EXISTS workbench_noise_marks_case ON workbench_noise_marks(case_id);
CREATE INDEX IF NOT EXISTS workbench_noise_marks_rule ON workbench_noise_marks(rule_id, case_id);
CREATE TABLE IF NOT EXISTS workbench_users (
  employee_id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
  passcode_hash TEXT NOT NULL,
  passcode_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_sessions (
  token_hash TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES workbench_users(employee_id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS workbench_sessions_emp ON workbench_sessions(employee_id);
CREATE TABLE IF NOT EXISTS workbench_definitions (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'common' CHECK(scope IN ('common','custom')),
  owner TEXT NOT NULL DEFAULT '',
  group_name TEXT NOT NULL DEFAULT '',
  source_tags TEXT NOT NULL DEFAULT '[]',
  clues TEXT NOT NULL DEFAULT '[]',
  common_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  origin TEXT NOT NULL DEFAULT 'manual' CHECK(origin IN ('base','manual','import')),
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workbench_definition_access (
  rule_id TEXT NOT NULL REFERENCES workbench_definitions(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES workbench_users(employee_id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(rule_id, employee_id)
);
CREATE INDEX IF NOT EXISTS workbench_def_access_emp ON workbench_definition_access(employee_id, rule_id);
CREATE TABLE IF NOT EXISTS workbench_push_targets (
  push_id TEXT NOT NULL REFERENCES workbench_push_log(id) ON DELETE CASCADE,
  employee_id TEXT NOT NULL REFERENCES workbench_users(employee_id) ON DELETE CASCADE,
  PRIMARY KEY(push_id, employee_id)
);
CREATE INDEX IF NOT EXISTS workbench_push_targets_emp ON workbench_push_targets(employee_id, push_id);
"""


@contextmanager
def transaction(db):
    db.execute('BEGIN IMMEDIATE')
    try:
        yield
        db.commit()
    except BaseException:
        db.rollback()
        raise


def connect():
    default = DEFAULT_DB.with_name('pc-voc-live.sqlite3') if os.environ.get('PC_VOC_MODE') == 'live' else DEFAULT_DB
    path = Path(os.environ.get('PC_VOC_DB', default))
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=20, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    db.execute('PRAGMA journal_mode=WAL')
    cols = {row['name'] for row in db.execute("PRAGMA table_info(cases)").fetchall()}
    if cols and 'noise' not in cols:
        db.execute('ALTER TABLE cases ADD COLUMN noise INTEGER NOT NULL DEFAULT 0')
    db.executescript(SCHEMA)
    return db


def get_meta(db, key):
    row = db.execute('SELECT value FROM meta WHERE key=?', (key,)).fetchone()
    return row['value'] if row else None


def put_meta(db, key, value):
    db.execute('INSERT OR REPLACE INTO meta VALUES (?,?)', (key, value))


def window(db, start):
    return db.execute('SELECT * FROM windows WHERE start=?', (start,)).fetchone()


def put_page(db, start, cursor, response):
    if not isinstance(response, dict) or not isinstance(response.get('items'), list) or 'next_cursor' not in response:
        raise ValueError('来源响应需要 items 数组及 next_cursor。')
    _next = response['next_cursor']
    if _next is not None and (not isinstance(_next, str) or not _next or _next == cursor):
        raise ValueError('来源分页游标没有向前推进。')
    items = [source_item(item, start) for item in response['items']]
    with transaction(db):
        old = window(db, start)
        if old and (old['coverage'] == 'covered' or old['cursor'] != cursor):
            return False
        if old is None and cursor is not None:
            raise ValueError('第一张来源页的游标应为空。')
        if _next is not None and db.execute(
                'SELECT 1 FROM pages WHERE start=? AND cursor=?', (start, _next)).fetchone():
            raise ValueError('来源返回了已处理过的分页游标。')
        total = response.get('total')
        if _next is None and type(total) is int and total >= 0:
            previous = old['pulled'] if old else 0
            if previous + len(items) != total:
                raise ValueError(f'来源声明 {total} 条，实际返回 {previous + len(items)} 条，窗口尚未覆盖。')
        db.execute("INSERT OR IGNORE INTO windows(start,coverage) VALUES (?,'partial')", (start,))
        page = db.execute('INSERT INTO pages(start,cursor,response) VALUES (?,?,?)',
                          (start, cursor or '', json_text(response))).lastrowid
        inserted = 0
        for event_id, title, body, channel, tags, raw in items:
            inserted += db.execute(
                'INSERT OR IGNORE INTO cases(id,start,page_id,title,text,channel,tags,raw) VALUES (?,?,?,?,?,?,?,?)',
                (event_id, start, page, title, body, channel, tags, raw)
            ).rowcount
        db.execute('UPDATE windows SET coverage=?,cursor=?,pulled=pulled+?,duplicates=duplicates+?,error=NULL WHERE start=?',
                   ('partial' if _next else 'covered', _next, len(items), len(items) - inserted, start))
    return True


def collection_error(db, start, cursor, error):
    with transaction(db):
        old = window(db, start)
        if old and (old['coverage'] == 'covered' or old['cursor'] != cursor):
            return
        db.execute("INSERT OR IGNORE INTO windows(start,coverage) VALUES (?,'partial')", (start,))
        db.execute('UPDATE windows SET error=? WHERE start=?', (error, start))


def load_definitions():
    env = os.environ.get('PC_VOC_DEFINITIONS')
    if env:
        path = Path(env)
    else:
        live = DEFAULT_DEFINITIONS.with_name('definitions_live.json')
        path = live if os.environ.get('PC_VOC_MODE') == 'live' and live.exists() else DEFAULT_DEFINITIONS
    config = json.loads(path.read_text(encoding='utf-8'))
    rules = config['rules']
    if not isinstance(config['version'], str) or not config['version'].strip() or not rules:
        raise ValueError('问题定义需要 version 和非空 rules。')
    ids = set()
    for rule in rules:
        for name in ('id', 'label', 'description'):
            if not isinstance(rule[name], str) or not rule[name].strip():
                raise ValueError(f'问题定义的 {name} 应为非空字符串。')
        for name in ('source_tags', 'clues'):
            if not isinstance(rule[name], list) or any(not isinstance(value, str) or not value.strip() for value in rule[name]):
                raise ValueError(f'问题定义的 {name} 应为字符串列表。')
        if rule['id'] in ids:
            raise ValueError('通用问题定义 ID 重复。')
        ids.add(rule['id'])
    config['fingerprint'] = hashlib.sha256(json_text(config).encode('utf-8')).hexdigest()[:12]
    return config


def enqueue(db, start, stage, event_ids):
    size = max(1, min(40, int(os.environ.get('PC_VOC_JOB_SIZE', '20'))))
    for offset in range(0, len(event_ids), size):
        chunk = event_ids[offset:offset + size]
        job = db.execute('INSERT INTO jobs(start,stage) VALUES (?,?)', (start, stage)).lastrowid
        db.executemany('INSERT INTO job_cases VALUES (?,?)', [(job, event) for event in chunk])


def plan_verification(db, start, config):
    matched = []
    # 来源标签是复合词（如「会议音频整体感受」），source_tags 是信号词（如「会议音频」），
    # 用子串匹配（source_tag in 来源标签），避免精确匹配漏掉复合标签。
    tag_rules, source_tags = {}, []
    for rule in config['rules']:
        for tag in rule['source_tags']:
            key = tag.strip().casefold()
            if key not in tag_rules:
                tag_rules[key] = set()
                source_tags.append(key)
            tag_rules[key].add(rule['id'])
    for row in db.execute('SELECT id,tags FROM cases WHERE start=? ORDER BY id', (start,)).fetchall():
        candidates = set()
        for tag in json.loads(row['tags']):
            cased = tag.strip().casefold()
            for key in source_tags:
                if key in cased:
                    candidates.update(tag_rules[key])
        allowed = [rule['id'] for rule in config['rules'] if rule['id'] in candidates]
        status = 'verify_queue' if allowed else 'await_scan'
        db.execute('UPDATE cases SET candidates=?,status=? WHERE id=?', (json_text(allowed), status, row['id']))
        if allowed:
            matched.append(row['id'])
    enqueue(db, start, VERIFY, matched)
    db.execute('UPDATE windows SET definitions=?, indexed_at=? WHERE start=?',
               (json_text(config), int(time.time()), start))


def plan_discovery(db, start, config):
    clues = [clue.casefold() for rule in config['rules'] for clue in rule['clues']]
    matches = []
    for row in db.execute("SELECT id,title,text,status FROM cases WHERE start=? AND status IN ('await_scan','rejected') ORDER BY id",
                          (start,)).fetchall():
        text = (row['title'] + '\n' + row['text']).casefold()
        if any(clue in text for clue in clues):
            status = 'discover_queue'
            matches.append(row['id'])
        else:
            status = 'closed_rejected' if row['status'] == 'rejected' else 'skipped'
        db.execute('UPDATE cases SET status=? WHERE id=?', (status, row['id']))
    enqueue(db, start, DISCOVER, matches)
    db.execute('UPDATE windows SET discovery_at=? WHERE start=?', (int(time.time()), start))


def advance_plans(db, only_start=None):
    from .auth import load_effective_definitions
    constraints = ' AND start=?' if only_start is not None else ''
    params = (only_start,) if only_start is not None else ()
    for row in db.execute("SELECT start FROM windows WHERE coverage='covered' AND indexed_at IS NULL" +
                          constraints, params).fetchall():
        plan_verification(db, row['start'], load_effective_definitions(db))
    for row in db.execute("""
        SELECT start,definitions FROM windows WHERE indexed_at IS NOT NULL AND discovery_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM jobs WHERE jobs.start=windows.start AND stage='verify' AND status!='done')
    """ + constraints, params).fetchall():
        plan_discovery(db, row['start'], json.loads(row['definitions']))


def claim(db, engine, demo, only_start=None, retry=False):
    now = int(time.time())
    with transaction(db):
        advance_plans(db, only_start)
        clause = ' AND start=?' if only_start is not None else ''
        args = (now, int(retry), now) + ((only_start,) if only_start is not None else ())
        job = db.execute("""
            SELECT * FROM jobs WHERE (
              status='queued' OR (status='error' AND (ready_at<=? OR ?))
              OR (status='running' AND leased_until<=?)
            )
        """ + clause + ' ORDER BY start,id LIMIT 1', args).fetchone()
        if not job:
            return None
        if job['status'] == 'running':
            db.execute("UPDATE attempts SET status='interrupted',error='租约已过期，处理续跑' WHERE job_id=? AND status='running'",
                       (job['id'],))
        config = json.loads(window(db, job['start'])['definitions'])
        records = db.execute(
            'SELECT cases.* FROM job_cases JOIN cases ON cases.id=case_id WHERE job_id=? ORDER BY cases.id',
            (job['id'],)
        ).fetchall()
        rules = config['rules']
        all_ids = [rule['id'] for rule in rules]
        definitions = []
        for rule in rules:
            item = {key: rule[key] for key in ('id', 'label', 'description', 'clues')}
            common = rule.get('common') or config.get('common')
            if isinstance(common, dict) and common:
                item['common'] = common
            definitions.append(item)
        payload = {
            'stage': job['stage'], 'definition_version': config['version'],
            'definition_fingerprint': config['fingerprint'], 'window_start': job['start'],
            'definitions': definitions,
            'items': [
                {'id': row['id'], 'title': row['title'][:300], 'text': row['text'][:1400],
                 'source_tags': json.loads(row['tags']),
                 'allowed_labels': json.loads(row['candidates']) if job['stage'] == VERIFY else all_ids}
                for row in records
            ],
        }
        request = prepare(engine, payload, demo)
        token = uuid4().hex
        db.execute("UPDATE jobs SET status='running',owner=?,leased_until=? WHERE id=?",
                   (token, now + TIMEOUTS[engine] * 2 + 30, job['id']))
        attempt = db.execute(
            "INSERT INTO attempts(job_id,engine,status,started,input) VALUES (?,?,'running',?,?)",
            (job['id'], engine, now, json_text(request)),
        ).lastrowid
        return {'job': job['id'], 'stage': job['stage'], 'owner': token, 'attempt': attempt,
                'request': request, 'payload': payload}


def finish(db, work, labels, raw, duration, error=None):
    with transaction(db):
        job = db.execute('SELECT * FROM jobs WHERE id=?', (work['job'],)).fetchone()
        if job['owner'] != work['owner']:
            return False
        status = 'error' if error else 'done'
        db.execute('UPDATE attempts SET status=?,output=?,error=?,duration_ms=? WHERE id=?',
                   (status, raw, error, duration, work['attempt']))
        retry_at = 0
        if error:
            attempts = db.execute('SELECT count(*) FROM attempts WHERE job_id=?', (job['id'],)).fetchone()[0]
            retry_at = int(time.time()) + min(900, 15 * 2 ** min(attempts, 6))
        db.execute('UPDATE jobs SET status=?,owner=NULL,leased_until=NULL,ready_at=? WHERE id=?',
                   (status, retry_at, job['id']))
        if error:
            return True
        for event, found in labels.items():
            if work['stage'] == VERIFY:
                case_status = 'confirmed' if found else 'rejected'
            else:
                case_status = 'discovered' if found else 'reviewed'
            db.execute('UPDATE cases SET status=?,labels=? WHERE id=?', (case_status, json_text(found), event))
        return True
