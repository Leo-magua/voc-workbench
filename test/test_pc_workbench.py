import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pc_voc.source import DEMO_START, SLOT, utc
from pc_voc.store import connect, put_meta, put_page
from pc_voc.workbench import capture_batch, capture_day, push_log, queue_request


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
