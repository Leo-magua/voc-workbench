import argparse
import json
import os
from pathlib import Path
import sys
import time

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
    workbench = commands.add_parser('workbench').add_subparsers(dest='view', required=True)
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


def workbench_query(db, args):
    if args.view == 'request':
        return queue_request(db, json.load(sys.stdin.buffer))
    if args.view == 'denoise-mutate':
        return mutate_denoise(db, json.load(sys.stdin.buffer))
    if args.view == 'settings-mutate':
        return update_settings(db, json.load(sys.stdin.buffer))
    db.execute('BEGIN')
    if args.view == 'heatmap':
        return heatmap(db, args.date or None, args.days)
    if args.view == 'day':
        return capture_day(db, args.date)
    if args.view == 'batch':
        return capture_batch(db, args.start, args.tag, max(0, args.page), args.query, args.status)
    if args.view == 'pushes':
        return push_log(db, max(0, args.page), args.kind, args.status)
    if args.view == 'denoise':
        return denoise_overview(db)
    if args.view == 'denoise-cases':
        return denoise_run_cases(db, args.run_id, max(0, args.page), args.page_size, args.query)
    if args.view == 'settings':
        return get_settings(db)
    return question_definitions()


def main():
    args = arguments()
    mode = os.environ.get('PC_VOC_MODE', 'demo')
    if mode not in ('demo', 'live'):
        raise ValueError('PC_VOC_MODE 应为 demo 或 live。')
    demo = mode == 'demo'
    db = connect()
    try:
        if args.command == 'workbench':
            emit(workbench_query(db, args))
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
