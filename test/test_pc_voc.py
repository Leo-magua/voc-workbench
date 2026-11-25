import json
import os
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from pc_voc.engines import execute, normalize, prepare
from pc_voc.service import (case_detail, collect_available, initialize, overview, process,
                            window_detail)
from pc_voc.source import DEMO_START, SLOT, mock_page
from pc_voc.store import claim, connect, finish, put_page


class CoverageAndResume(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.environment = patch.dict(os.environ, {
            'PC_VOC_DB': str(Path(self.directory.name, 'test.sqlite3')),
            'PC_VOC_MODE': 'demo',
        })
        self.environment.start()
        self.addCleanup(self.directory.cleanup)
        self.addCleanup(self.environment.stop)
        self.db = connect()
        self.addCleanup(self.db.close)
        initialize(self.db, True)

    def test_coverage_and_collection_checkpoints(self):
        before = overview(self.db, True, 0)
        self.assertEqual(before['covered'], 4)
        self.assertEqual(before['windows'][2]['coverage'], 'missing')
        self.assertEqual(before['windows'][3]['coverage'], 'covered')
        self.assertEqual(before['windows'][3]['recorded'], 0)
        self.assertEqual(before['windows'][4]['recorded'], 700)
        self.assertEqual(before['windows'][4]['coverage'], 'partial')

        outcomes = collect_available(self.db, True)
        self.assertTrue(all(item['error'] is None for item in outcomes))
        after = overview(self.db, True, 0)
        self.assertEqual(after['covered'], 6)
        self.assertEqual(after['windows'][4]['recorded'], 1480)
        self.assertIsNone(window_detail(self.db, DEMO_START + 2 * SLOT, 0, 'all')['window']['definition'])
        self.assertEqual(collect_available(self.db, True), [])
        # Collection never advances the processing stage.
        self.assertEqual(after['windows'][1]['processing'], 'resume')

    def test_two_layers_continue_with_the_other_engine(self):
        start = DEMO_START + SLOT
        paused = overview(self.db, True, 0)['windows'][1]
        self.assertEqual(paused['processing'], 'resume')
        self.assertEqual(paused['stages']['verify']['done'], 2)
        self.assertEqual(paused['stages']['discover']['queued'], 0)
        done_ids = [row[0] for row in self.db.execute(
            "SELECT id FROM jobs WHERE start=? AND status='done'", (start,))]
        first = case_detail(self.db, 'VOC-02-00001')
        self.assertEqual(first['attempts'][0]['engine'], 'api')
        self.assertIsNotNone(first['attempts'][0]['response'])

        result = process(self.db, 'hermes', True, only_start=start, retry=True)
        self.assertIsNone(result['error'])
        finished = overview(self.db, True, 0)['windows'][1]
        self.assertEqual(finished['processing'], 'done')
        self.assertGreater(finished['tagged'], 0)
        self.assertGreater(finished['discovered'], 0)
        self.assertGreater(finished['cases']['skipped'], 2000)
        for job_id in done_ids:
            self.assertEqual(self.db.execute('SELECT count(*) FROM attempts WHERE job_id=?', (job_id,)).fetchone()[0], 1)
        self.assertEqual(self.db.execute("SELECT count(*) FROM attempts WHERE status='interrupted'").fetchone()[0], 1)

        discovered = case_detail(self.db, 'VOC-02-00003')
        self.assertEqual(discovered['labels'][0]['id'], 'sync')
        self.assertEqual(discovered['attempts'][0]['stage'], 'discover')
        self.assertEqual(discovered['attempts'][0]['engine'], 'hermes')
        self.assertIn('allowed_labels', discovered['attempts'][0]['request']['stdin'])
        checked = case_detail(self.db, 'VOC-02-00002')
        self.assertEqual(checked['labels'], [])
        self.assertEqual([item['stage'] for item in checked['attempts']], ['discover', 'verify'])

    def test_late_worker_cannot_overwrite_recovered_job(self):
        start = DEMO_START + 5 * SLOT
        stale = claim(self.db, 'api', True, only_start=start)
        self.db.execute('UPDATE jobs SET leased_until=0 WHERE id=?', (stale['job'],))
        other = connect()
        self.addCleanup(other.close)
        recovered = claim(other, 'hermes', True, only_start=start)
        self.assertEqual(recovered['job'], stale['job'])
        self.assertFalse(finish(self.db, stale, {}, 'late response', 5))
        self.assertEqual(self.db.execute('SELECT owner FROM jobs WHERE id=?',
                                         (stale['job'],)).fetchone()[0], recovered['owner'])

    def test_incomplete_source_page_is_not_a_covered_window(self):
        missing = DEMO_START + 2 * SLOT
        response = mock_page(missing, None)
        response['next_cursor'] = None
        with self.assertRaisesRegex(ValueError, '尚未覆盖'):
            put_page(self.db, missing, None, response)
        self.assertEqual(overview(self.db, True, 0)['windows'][2]['coverage'], 'missing')

    def test_partial_model_output_stays_pending_and_records_raw_response(self):
        start = DEMO_START + 5 * SLOT
        response = json.dumps({'choices': [{'message': {'content': '{"results":[]}'}}]})
        with patch('pc_voc.service.execute', return_value=response):
            result = process(self.db, 'api', True, only_start=start)
        self.assertIn('未返回全部', result['error'])
        trace = case_detail(self.db, 'VOC-06-00001')
        self.assertEqual(trace['attempts'][0]['response'], response)
        self.assertEqual(trace['attempts'][0]['status'], 'error')
        self.assertEqual(trace['status_label'], '待标签复核')
        self.assertEqual(process(self.db, 'api', True, only_start=start, retry=True)['error'], None)
        self.assertEqual(case_detail(self.db, 'VOC-06-00001')['attempts'][0]['status'], 'done')


class TransportContracts(unittest.TestCase):
    payload = {'stage': 'verify', 'definitions': [], 'items': [
        {'id': 'VOC-demo', 'title': '回声', 'text': '一直有回声', 'allowed_labels': ['audio']},
    ]}
    result = {'results': [{'id': 'VOC-demo', 'labels': [{'id': 'audio', 'evidence': '回声'}]}]}

    def test_python_http_transport(self):
        seen = []
        expected = self.result

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                seen.append(json.loads(self.rfile.read(int(self.headers['content-length']))))
                raw = json.dumps({'choices': [{'message': {'content': json.dumps(expected)}}]}).encode()
                self.send_response(200)
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict(os.environ, {'PC_VOC_API_URL': f'http://127.0.0.1:{server.server_port}/chat/completions',
                                         'PC_VOC_API_MODEL': 'local-stub'}):
                request = prepare('api', self.payload, False)
                raw = execute('api', request, self.payload, False)
            self.assertEqual(seen, [request['body']])
            self.assertEqual(normalize('api', raw, self.payload)['VOC-demo'][0]['evidence'], '回声')
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    @unittest.skipIf(os.name == 'nt', 'The stub launcher uses a Unix shebang')
    def test_hermes_noninteractive_subprocess_transport(self):
        with tempfile.TemporaryDirectory() as directory:
            exe = Path(directory, 'hermes')
            expected = json.dumps(self.result, ensure_ascii=False)
            exe.write_text(
                '#!' + sys.executable + '\n'
                'import json, sys\n'
                'assert sys.argv[1:4] == ["chat", "--query-file", "-"]\n'
                'assert "--quiet" in sys.argv\n'
                'assert json.loads(sys.stdin.read().split("\\n\\n", 1)[1])["items"][0]["title"] == "回声"\n'
                f'print({expected!r})\nprint("session_id: test")\n',
                encoding='utf-8')
            exe.chmod(0o700)
            with patch.dict(os.environ, {'PC_VOC_HERMES_BIN': str(exe)}):
                request = prepare('hermes', self.payload, False)
                raw = execute('hermes', request, self.payload, False)
            self.assertEqual(normalize('hermes', raw, self.payload)['VOC-demo'][0]['id'], 'audio')


if __name__ == '__main__':
    unittest.main()
