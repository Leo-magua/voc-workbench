import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pc_voc.source import DEMO_START, SLOT, utc
from pc_voc.store import connect, put_meta, put_page
from pc_voc.workbench import (
    capture_batch, capture_day, denoise_overview, denoise_run_cases,
    get_settings, heatmap, mutate_denoise, push_log, question_definitions,
    queue_request, update_settings,
)


def item(record_id, tags, start=DEMO_START):
    return {'id': record_id, 'title': '反馈', 'body': '反馈原文', 'channel': '工单',
            'created_at': utc(start), 'tags': tags}


class Workbench(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        config = patch.dict(os.environ, {'PC_VOC_DB': str(Path(temp.name, 'workbench.sqlite3')),
                                        'PC_VOC_MODE': 'demo'})
        config.start()
        self.addCleanup(config.stop)
        self.db = connect()
        self.addCleanup(self.db.close)
        put_meta(self.db, 'origin', str(DEMO_START))
        put_meta(self.db, 'mode', 'demo')

    def capture(self, start, items):
        put_page(self.db, start, None, {'items': items, 'next_cursor': None, 'total': len(items)})

    def test_zero_and_missing_windows_retain_distinct_backfill_state(self):
        self.capture(DEMO_START, [item('a', []), item('a', [])])
        self.capture(DEMO_START + SLOT, [])
        missing = DEMO_START + 2 * SLOT
        before = {row['start']: row for row in capture_day(self.db, '2026-11-02')['windows']}
        self.assertEqual(before[DEMO_START]['count'], 1)
        self.assertEqual(before[DEMO_START + SLOT]['coverage'], 'covered')
        self.assertEqual(before[DEMO_START + SLOT]['count'], 0)
        self.assertEqual(before[missing]['coverage'], 'missing')
        self.assertIsNone(before[missing]['count'])
        with self.assertRaises(ValueError):
            queue_request(self.db, {'kind': 'backfill', 'start': DEMO_START + SLOT})
        task = queue_request(self.db, {'kind': 'backfill', 'start': missing})
        self.assertEqual(queue_request(self.db, {'kind': 'backfill', 'start': missing}), task)
        after = {row['start']: row for row in capture_day(self.db, '2026-11-02')['windows']}
        self.assertEqual(after[missing]['request_status'], 'queued')
        self.capture(missing, [])
        recovered = {row['start']: row for row in capture_day(self.db, '2026-11-02')['windows']}
        self.assertEqual(recovered[missing]['coverage'], 'covered')
        self.assertEqual(recovered[missing]['count'], 0)

    def test_reprocess_captures_matching_ids_across_pages_and_checks_window(self):
        ids = [f'VOC-{index:02}' for index in range(35)]
        self.capture(DEMO_START, [item(rid, ['平台标签']) for rid in ids] + [item('other', [])])
        self.capture(DEMO_START + SLOT, [item('elsewhere', [], DEMO_START + SLOT)])
        self.db.execute('UPDATE cases SET labels=? WHERE id=?', ('[{"id":"audio"}]', ids[0]))
        self.db.executemany('INSERT INTO workbench_processing VALUES (?,?,?)',
                            [(ids[0], 'python', 'done'), (ids[0], 'hermes', 'not_selected')])
        recognized = capture_batch(self.db, DEMO_START, '音频异常', 0)
        self.assertEqual(recognized['total'], 1)
        self.assertEqual(recognized['rows'][0]['processing'], {
            'python': {'status': 'done'}, 'hermes': {'status': 'not_selected'},
        })
        first = capture_batch(self.db, DEMO_START, '平台标签', 0)
        self.assertEqual((len(first['rows']), first['total']), (30, 35))
        self.assertEqual(capture_batch(self.db, DEMO_START, '平台标签', 1)['rows'][-1]['id'], ids[-1])
        payload = {'kind': 'reprocess', 'start': DEMO_START, 'all': True, 'tag': '平台标签',
                   'count': 34, 'excluded': [ids[0]]}
        task = queue_request(self.db, payload)
        saved = self.db.execute('SELECT case_ids FROM workbench_requests WHERE id=?', (task['id'],)).fetchone()
        self.assertEqual(json.loads(saved['case_ids']), ids[1:])
        self.assertEqual(task['count'], 34)
        with self.assertRaisesRegex(ValueError, '筛选结果已变化'):
            queue_request(self.db, {**payload, 'count': 35})
        with self.assertRaisesRegex(ValueError, '不属于'):
            queue_request(self.db, {'kind': 'reprocess', 'start': DEMO_START, 'ids': ['elsewhere']})

    def test_push_log_only_reads_persisted_receipts(self):
        self.capture(DEMO_START, [item('a', [])])
        self.assertEqual(push_log(self.db, 0)['rows'], [])
        self.db.executemany('INSERT INTO workbench_push_log VALUES (?,?,?,?,?,?)', [
            ('window', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT, 'failed'),
            ('week', 'weekly', DEMO_START, DEMO_START + 604800, DEMO_START + 604800, 'success'),
        ])
        records = push_log(self.db, 0)['rows']
        self.assertEqual([(row['kind'], row['status']) for row in records],
                         [('weekly', 'success'), ('quarter_hour', 'failed')])
        self.assertEqual(push_log(self.db, 0, kind='weekly')['total'], 1)
        self.assertEqual(push_log(self.db, 0, status='failed')['total'], 1)
        self.assertEqual(push_log(self.db, 0)['stats']['totalAll'], 2)

    def test_heatmap_and_batch_search_filters(self):
        self.capture(DEMO_START, [
            {'id': 'VOC-1', 'title': '会议回声', 'body': '一直有回声', 'channel': '工单',
             'created_at': utc(DEMO_START), 'tags': ['会议音频']},
            {'id': 'VOC-2', 'title': '界面建议', 'body': '希望增加字号设置', 'channel': '社区',
             'created_at': utc(DEMO_START), 'tags': ['界面体验']},
        ])
        self.db.execute('UPDATE cases SET labels=? WHERE id=?', ('[{"id":"audio"}]', 'VOC-1'))
        hm = heatmap(self.db, '2026-11-02', days=7)
        self.assertEqual(hm['endDate'], '2026-11-02')
        self.assertEqual(len(hm['matrix']), 7)
        self.assertEqual(hm['defaultStart'], DEMO_START)
        self.assertEqual(hm['summary']['totalCases'], 2)
        self.assertEqual(hm['summary']['labeledCases'], 1)
        day_row = hm['matrix'][0]
        self.assertEqual(day_row['date'], '2026-11-02')
        self.assertEqual(day_row['totalCount'], 2)
        self.assertEqual(day_row['labeledCount'], 1)

        labeled_only = capture_batch(self.db, DEMO_START, '', 0, query='', status='labeled')
        self.assertEqual(labeled_only['total'], 1)
        self.assertEqual(labeled_only['rows'][0]['id'], 'VOC-1')

        searched = capture_batch(self.db, DEMO_START, '', 0, query='字号', status='')
        self.assertEqual(searched['total'], 1)
        self.assertEqual(searched['rows'][0]['id'], 'VOC-2')

        defs = question_definitions()
        self.assertTrue(defs['version'])
        self.assertGreaterEqual(len(defs['rules']), 4)
        self.assertIn('clues', defs['rules'][0])

    def test_denoise_rules_runs_pagination_cascade_delete_and_home_settings(self):
        noise_items = [
            {'id': f'NOISE-{i:02}', 'title': f'常规账号咨询 #{i}', 'body': '如何修改登录密码与手机号',
             'channel': '工单', 'created_at': utc(DEMO_START), 'tags': ['账号咨询']}
            for i in range(15)
        ]
        clean_items = [
            {'id': 'CLEAN-01', 'title': '通话明显回声', 'body': '会议中有强烈回声',
             'channel': '工单', 'created_at': utc(DEMO_START), 'tags': ['会议音频']},
            {'id': 'CLEAN-02', 'title': '客户端闪退', 'body': '切换屏幕共享时直接崩溃退出',
             'channel': '社区', 'created_at': utc(DEMO_START), 'tags': ['稳定性']},
        ]
        self.capture(DEMO_START, noise_items + clean_items)

        # Create denoise rule for '账号咨询'
        created = mutate_denoise(self.db, {
            'action': 'create',
            'query': '账号咨询',
            'matchField': 'all',
            'note': '常规账号类咨询非产品故障',
        })
        self.assertEqual(created['lastRun']['matchedCount'], 15)
        rule_id = created['lastRun']['ruleId']
        run_id = created['lastRun']['runId']

        # Verify overview has rule and run with executedAt timestamp
        overview = denoise_overview(self.db)
        self.assertEqual(overview['stats']['totalCases'], 17)
        self.assertEqual(overview['stats']['noiseCases'], 15)
        self.assertEqual(overview['stats']['cleanCases'], 2)
        self.assertEqual(len(overview['rules']), 1)
        self.assertEqual(overview['rules'][0]['query'], '账号咨询')
        self.assertEqual(overview['rules'][0]['activeNoiseCount'], 15)
        self.assertEqual(len(overview['rules'][0]['runs']), 1)
        self.assertGreater(overview['rules'][0]['runs'][0]['executedAt'], 0)

        # Verify pagination and custom page_size (page_size=10 -> page 0 has 10, page 1 has 5)
        page0 = denoise_run_cases(self.db, run_id, page=0, page_size=10)
        self.assertEqual(page0['total'], 15)
        self.assertEqual(page0['pageSize'], 10)
        self.assertEqual(len(page0['rows']), 10)

        page1 = denoise_run_cases(self.db, run_id, page=1, page_size=10)
        self.assertEqual(len(page1['rows']), 5)

        # Verify home_denoise_mode='denoised' filters out noise in heatmap and capture_batch
        self.assertEqual(get_settings(self.db)['homeDenoiseMode'], 'denoised')
        hm_denoised = heatmap(self.db, '2026-11-02', days=7)
        self.assertEqual(hm_denoised['summary']['totalCases'], 2)
        self.assertEqual(hm_denoised['summary']['noiseCases'], 15)
        batch_denoised = capture_batch(self.db, DEMO_START, '', 0)
        self.assertEqual(batch_denoised['total'], 2)
        self.assertEqual(batch_denoised['noiseCount'], 15)

        # Toggle settings to 'raw' and verify heatmap and capture_batch show all 17 cases
        updated_settings = update_settings(self.db, {'homeDenoiseMode': 'raw'})
        self.assertEqual(updated_settings['homeDenoiseMode'], 'raw')
        hm_raw = heatmap(self.db, '2026-11-02', days=7)
        self.assertEqual(hm_raw['summary']['totalCases'], 17)
        batch_raw = capture_batch(self.db, DEMO_START, '', 0)
        self.assertEqual(batch_raw['total'], 17)
        noise_rows = [r for r in batch_raw['rows'] if r['noise']]
        self.assertEqual(len(noise_rows), 15)
        self.assertIn('账号咨询', noise_rows[0]['noiseRules'])

        # Switch back to 'denoised'
        update_settings(self.db, {'homeDenoiseMode': 'denoised'})

        # Delete the denoise rule and verify cascade cleanup restores cases.noise = 0 in DB
        deleted = mutate_denoise(self.db, {'action': 'delete', 'ruleId': rule_id})
        self.assertEqual(deleted['deletedRule']['clearedCount'], 15)
        self.assertEqual(deleted['stats']['noiseCases'], 0)
        self.assertEqual(deleted['stats']['cleanCases'], 17)
        db_noise_count = self.db.execute('SELECT COUNT(*) AS c FROM cases WHERE noise = 1').fetchone()['c']
        self.assertEqual(db_noise_count, 0)
        hm_after_delete = heatmap(self.db, '2026-11-02', days=7)
        self.assertEqual(hm_after_delete['summary']['totalCases'], 17)
