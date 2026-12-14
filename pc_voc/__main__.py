import argparse
import json
import os
from pathlib import Path
import sys
import time

from .auth import (
    ensure_default_accounts, list_users, load_effective_definitions, login_user,
    logout_session, mutate_definitions, mutate_users, resolve_session,
)
from .service import (case_detail, collect_available, collect_window, end_time, initialize,
                      overview, page_detail, process, register, window_detail)
from .source import SLOT, json_text, parse_time
from .store import connect, get_meta, put_page
from .workbench import (
    capture_batch, capture_day, denoise_overview, denoise_run_cases,
    get_settings, heatmap, mutate_denoise, push_log, question_definitions,
    queue_request, update_settings,
)


def arguments():
    parser = argparse.ArgumentParser(description='PC VOC 采集、处理与核对工具')
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('init')
    collect = commands.add_parser('collect')
    collect.add_argument('--loop', action='store_true')
    collect.add_argument('--window')
    ingest = commands.add_parser('ingest')
    ingest.add_argument('--window', required=True)
    ingest.add_argument('--cursor')
    ingest.add_argument('--input', type=Path)
    processor = commands.add_parser('process')
    processor.add_argument('--engine', choices=('api', 'hermes'), required=True)
    processor.add_argument('--loop', action='store_true')
    processor.add_argument('--retry-now', action='store_true')
    processor.add_argument('--max-jobs', type=int, default=0)
    processor.add_argument('--window')
    state = commands.add_parser('state')
    state.add_argument('--offset', type=int, default=0)
    detail = commands.add_parser('window')
    detail.add_argument('start', type=int)
    detail.add_argument('--page', type=int, default=0)
    detail.add_argument('--scope', choices=('all', 'attention', 'results', 'pending', 'skipped'), default='all')
    case = commands.add_parser('case')
    case.add_argument('id')
    page = commands.add_parser('page')
    page.add_argument('id', type=int)

    auth = commands.add_parser('auth').add_subparsers(dest='auth_action', required=True)
    auth.add_parser('login')
    auth.add_parser('logout')
    auth.add_parser('session')

    users_cmd = commands.add_parser('users').add_subparsers(dest='users_action', required=True)
    users_cmd.add_parser('list')
    u_upsert = users_cmd.add_parser('upsert')
    u_upsert.add_argument('--employee-id', required=True)
    u_upsert.add_argument('--name', default='')
    u_upsert.add_argument('--role', choices=('admin', 'user'), default='user')
    u_upsert.add_argument('--passcode')
    u_upsert.add_argument('--note', default='')
    u_upsert.add_argument('--inactive', action='store_true')
    u_import = users_cmd.add_parser('import')
    u_import.add_argument('--input', type=Path)

    defs_cmd = commands.add_parser('definitions').add_subparsers(dest='defs_action', required=True)
    defs_cmd.add_parser('export')
    d_import = defs_cmd.add_parser('import')
    d_import.add_argument('--input', type=Path)

    workbench_parser = commands.add_parser('workbench')
    workbench_parser.add_argument('--viewer', default='')
    workbench = workbench_parser.add_subparsers(dest='view', required=True)
    hm = workbench.add_parser('heatmap')
    hm.add_argument('--date', default='')
    hm.add_argument('--days', type=int, default=7)
    workbench.add_parser('day').add_argument('date')
    batch = workbench.add_parser('batch')
    batch.add_argument('start', type=int)
    batch.add_argument('--page', type=int, default=0)
    batch.add_argument('--tag', default='')
    batch.add_argument('--query', default='')
    batch.add_argument('--status', default='')
    pushes = workbench.add_parser('pushes')
    pushes.add_argument('--page', type=int, default=0)
    pushes.add_argument('--kind', default='')
    pushes.add_argument('--status', default='')
    workbench.add_parser('definitions')
    workbench.add_parser('definitions-mutate')
    workbench.add_parser('users')
    workbench.add_parser('users-mutate')
    workbench.add_parser('denoise')
    dc = workbench.add_parser('denoise-cases')
    dc.add_argument('run_id', type=int)
    dc.add_argument('--page', type=int, default=0)
    dc.add_argument('--page-size', type=int, default=20)
    dc.add_argument('--query', default='')
    workbench.add_parser('denoise-mutate')
    workbench.add_parser('settings')
    workbench.add_parser('settings-mutate')
    workbench.add_parser('request')
    return parser.parse_args()


def emit(value):
    sys.stdout.buffer.write((json_text(value) + '\n').encode('utf-8'))
    sys.stdout.buffer.flush()


def check_start(db, start, demo):
    if start % SLOT or not int(get_meta(db, 'origin')) <= start < end_time(demo):
        raise ValueError('请选择已结束且在采集范围内的 15 分钟窗口。')
    return start


def lookup_viewer(db, viewer_id):
    if not viewer_id:
        return None
    row = db.execute(
        'SELECT employee_id, name, role, active FROM workbench_users WHERE employee_id=?',
        (viewer_id,),
    ).fetchone()
    if not row or not row['active']:
        raise ValueError('当前登录账号无效或已停用。')
    return {
        'employee_id': row['employee_id'],
        'name': row['name'] or row['employee_id'],
        'role': row['role'],
        'active': True,
    }


def auth_query(db, args, demo):
    ensure_default_accounts(db, demo=demo)
    payload = json.load(sys.stdin.buffer)
    if args.auth_action == 'login':
        return login_user(db, payload.get('employeeId'), payload.get('passcode'))
    if args.auth_action == 'logout':
        return logout_session(db, payload.get('token'))
    session = resolve_session(db, payload.get('token'))
    if not session:
        return {'authenticated': False, 'user': None}
    return {'authenticated': True, 'user': session['user']}


def users_cli(db, args, demo):
    ensure_default_accounts(db, demo=demo)
    if args.users_action == 'list':
        return list_users(db)
    if args.users_action == 'upsert':
        exists = db.execute(
            'SELECT 1 FROM workbench_users WHERE employee_id=?', (args.employee_id,)
        ).fetchone()
        return mutate_users(db, {
            'action': 'update' if exists else 'create',
            'employeeId': args.employee_id,
            'name': args.name,
            'role': args.role,
            'passcode': args.passcode,
            'active': not args.inactive,
            'note': args.note,
        })
    raw = json.loads(args.input.read_bytes()) if args.input else json.load(sys.stdin.buffer)
    items = raw.get('users', raw) if isinstance(raw, dict) else raw
    return mutate_users(db, {'action': 'import', 'users': items})


def definitions_cli(db, args, demo):
    ensure_default_accounts(db, demo=demo)
    if args.defs_action == 'export':
        return load_effective_definitions(db, include_disabled=False)
    raw = json.loads(args.input.read_bytes()) if args.input else json.load(sys.stdin.buffer)
    rules = raw.get('rules', raw) if isinstance(raw, dict) else raw
    res = mutate_definitions(db, {'action': 'import', 'rules': rules})
    return {**res, **question_definitions(db)}


def workbench_query(db, args, demo):
    ensure_default_accounts(db, demo=demo)
    viewer = lookup_viewer(db, args.viewer)
    actor_id = viewer['employee_id'] if viewer else 'admin'
    if args.view == 'request':
        return queue_request(db, json.load(sys.stdin.buffer))
    if args.view == 'denoise-mutate':
        return mutate_denoise(db, json.load(sys.stdin.buffer))
    if args.view == 'settings-mutate':
        return update_settings(db, json.load(sys.stdin.buffer))
    if args.view == 'users-mutate':
        return mutate_users(db, json.load(sys.stdin.buffer), actor_id=actor_id)
    if args.view == 'definitions-mutate':
        res = mutate_definitions(db, json.load(sys.stdin.buffer), actor_id=actor_id)
        return {**question_definitions(db, viewer=viewer), **res}
    db.execute('BEGIN')
    if args.view == 'heatmap':
        return heatmap(db, args.date or None, args.days, viewer=viewer)
    if args.view == 'day':
        return capture_day(db, args.date)
    if args.view == 'batch':
        return capture_batch(db, args.start, args.tag, max(0, args.page), args.query, args.status, viewer=viewer)
    if args.view == 'pushes':
        return push_log(db, max(0, args.page), args.kind, args.status, viewer=viewer)
    if args.view == 'users':
        return list_users(db)
    if args.view == 'denoise':
        return denoise_overview(db)
    if args.view == 'denoise-cases':
        return denoise_run_cases(db, args.run_id, max(0, args.page), args.page_size, args.query)
    if args.view == 'settings':
        return get_settings(db)
    return question_definitions(db, viewer=viewer)


def main():
    args = arguments()
    mode = os.environ.get('PC_VOC_MODE', 'demo')
    if mode not in ('demo', 'live'):
        raise ValueError('PC_VOC_MODE 应为 demo 或 live。')
    demo = mode == 'demo'
    db = connect()
    try:
        if args.command == 'auth':
            emit(auth_query(db, args, demo))
            return
        if args.command == 'users':
            emit(users_cli(db, args, demo))
            return
        if args.command == 'definitions':
            emit(definitions_cli(db, args, demo))
            return
        if args.command == 'workbench':
            emit(workbench_query(db, args, demo))
            return
        if args.command == 'init':
            initialize(db, demo)
            emit({'ready': True, 'demo': demo})
            return
        register(db, demo)
        if args.command in ('state', 'window', 'case', 'page'):
            db.execute('BEGIN')
        if args.command == 'state':
            emit(overview(db, demo, args.offset))
        elif args.command == 'window':
            emit(window_detail(db, check_start(db, args.start, demo), args.page, args.scope))
        elif args.command == 'case':
            emit(case_detail(db, args.id))
        elif args.command == 'page':
            emit(page_detail(db, args.id))
        elif args.command == 'ingest':
            start = check_start(db, parse_time(args.window), demo)
            content = json.loads(args.input.read_bytes()) if args.input else json.load(sys.stdin.buffer)
            emit({'committed': put_page(db, start, args.cursor, content)})
        elif args.command in ('collect', 'process'):
            start = check_start(db, parse_time(args.window), demo) if args.window else None
            if getattr(args, 'max_jobs', 0) < 0:
                raise ValueError('--max-jobs 不能小于 0。')
            while True:
                if args.command == 'collect':
                    result = collect_available(db, demo) if start is None else [collect_window(db, start, demo)]
                    activity = bool(result)
                else:
                    result = process(db, args.engine, demo, args.max_jobs, start, retry=args.retry_now and not args.loop)
                    activity = result['done'] or result['error']
                if not args.loop or activity:
                    emit(result)
                if not args.loop:
                    return
                time.sleep(30 if args.command == 'collect' else 5)
    finally:
        db.close()


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)
    except (ValueError, OSError, KeyError, TypeError) as error:
        emit({'error': str(error)})
        sys.exit(1)
