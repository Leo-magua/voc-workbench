import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pc_voc.auth import (
    ensure_default_accounts, list_users, load_effective_definitions, login_user,
    logout_session, mutate_definitions, mutate_users, resolve_session,
)
from pc_voc.service import process
from pc_voc.source import DEMO_START, SLOT, utc
from pc_voc.store import connect, put_meta, put_page
from pc_voc.workbench import capture_batch, heatmap, push_log, question_definitions


class AuthAndIsolationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, {
            'PC_VOC_DB': str(Path(temp.name, 'auth.sqlite3')),
            'PC_VOC_MODE': 'demo',
            'PC_VOC_ADMIN_ID': 'admin',
            'PC_VOC_ADMIN_PASSCODE': 'admin-secret',
        })
        env.start()
        self.addCleanup(env.stop)
        self.db = connect()
        self.addCleanup(self.db.close)
        put_meta(self.db, 'origin', str(DEMO_START))
        put_meta(self.db, 'mode', 'demo')
        ensure_default_accounts(self.db, demo=False)

    def test_passcode_auth_sessions_and_revocation(self):
        mutate_users(self.db, {
            'action': 'create',
            'employeeId': 'E2001',
            'name': '测试成员',
            'role': 'user',
            'passcode': 'pass-2001',
            'note': '负责测试模块',
        })
        with self.assertRaisesRegex(ValueError, '工号或口令不正确'):
            login_user(self.db, 'E2001', 'wrong-code')

        session = login_user(self.db, 'E2001', 'pass-2001')
        resolved = resolve_session(self.db, session['token'])
        self.assertIsNotNone(resolved)
        self.assertEqual(resolved['employee_id'], 'E2001')
        self.assertEqual(resolved['role'], 'user')

        # Resetting passcode must revoke existing sessions
        mutate_users(self.db, {'action': 'reset_passcode', 'employeeId': 'E2001', 'passcode': 'new-pass-2001'})
        self.assertIsNone(resolve_session(self.db, session['token']))

        session2 = login_user(self.db, 'E2001', 'new-pass-2001')
        self.assertIsNotNone(resolve_session(self.db, session2['token']))

        # Disabling user revokes session and blocks login
        mutate_users(self.db, {'action': 'toggle_active', 'employeeId': 'E2001'})
        self.assertIsNone(resolve_session(self.db, session2['token']))
        with self.assertRaisesRegex(ValueError, '停用'):
            login_user(self.db, 'E2001', 'new-pass-2001')

        # Cannot disable or delete the last active admin
        with self.assertRaisesRegex(ValueError, '管理员'):
            mutate_users(self.db, {'action': 'toggle_active', 'employeeId': 'admin'}, actor_id='other')

        # Logout revokes session
        admin_sess = login_user(self.db, 'admin', 'admin-secret')
        self.assertIsNotNone(resolve_session(self.db, admin_sess['token']))
        logout_session(self.db, admin_sess['token'])
        self.assertIsNone(resolve_session(self.db, admin_sess['token']))

    def test_unified_processing_and_strict_per_user_isolation(self):
        # Create two distinct business users A and B with non-shared custom problem definitions
        mutate_users(self.db, {
            'action': 'import',
            'users': [
                {'employeeId': 'U_A', 'name': '用户A', 'passcode': 'codeA', 'role': 'user'},
                {'employeeId': 'U_B', 'name': '用户B', 'passcode': 'codeB', 'role': 'user'},
            ],
        })
        self.assertEqual(list_users(self.db)['stats']['members'], 2)

        # Platform translates A's and B's requirements into unified standard rules
        mutate_definitions(self.db, {
            'action': 'save',
            'id': 'custom_alpha',
            'label': 'A专属白板延迟',
            'scope': 'custom',
            'visibleTo': ['U_A'],
            'description': '白板书写延迟',
            'source_tags': ['白板体验'],
            'clues': ['白板延迟'],
        })
        mutate_definitions(self.db, {
            'action': 'save',
            'id': 'custom_beta',
            'label': 'B专属导出乱码',
            'scope': 'custom',
            'visibleTo': ['U_B'],
            'description': '导出 PDF 出现乱码',
            'source_tags': ['文档导出'],
            'clues': ['导出乱码'],
        })

        effective = load_effective_definitions(self.db)
        rule_ids = {r['id'] for r in effective['rules']}
        self.assertIn('audio', rule_ids)
        self.assertIn('custom_alpha', rule_ids)
        self.assertIn('custom_beta', rule_ids)

        # Ingest VOC records covering common + A-only + B-only + both A & B + unlabeled
        put_page(self.db, DEMO_START, None, {
            'items': [
                {'id': 'VOC-COMMON', 'title': '会议回声', 'body': '通话有回声', 'channel': '工单',
                 'created_at': utc(DEMO_START), 'tags': ['会议音频']},
                {'id': 'VOC-ONLY-A', 'title': '白板卡顿', 'body': '画图时白板延迟很严重', 'channel': '工单',
                 'created_at': utc(DEMO_START + 10), 'tags': ['白板体验']},
                {'id': 'VOC-ONLY-B', 'title': '导出失败', 'body': 'PDF导出乱码无法阅读', 'channel': '社区',
                 'created_at': utc(DEMO_START + 20), 'tags': ['文档导出']},
                {'id': 'VOC-BOTH-AB', 'title': '综合反馈', 'body': '白板延迟并且导出乱码', 'channel': '工单',
                 'created_at': utc(DEMO_START + 30), 'tags': ['白板体验', '文档导出']},
                {'id': 'VOC-NONE', 'title': '普通建议', 'body': '希望增加主题颜色', 'channel': '社区',
                 'created_at': utc(DEMO_START + 40), 'tags': ['功能建议']},
            ],
            'next_cursor': None,
            'total': 5,
        })

        # Single unified processing pass classifies all rules at once
        res = process(self.db, 'api', True, only_start=DEMO_START)
        self.assertIsNone(res['error'])

        viewer_admin = {'employee_id': 'admin', 'role': 'admin'}
        viewer_a = {'employee_id': 'U_A', 'role': 'user'}
        viewer_b = {'employee_id': 'U_B', 'role': 'user'}

        # 1. Definitions isolation
        defs_admin = {r['id'] for r in question_definitions(self.db, viewer_admin)['rules']}
        defs_a = {r['id'] for r in question_definitions(self.db, viewer_a)['rules']}
        defs_b = {r['id'] for r in question_definitions(self.db, viewer_b)['rules']}
        self.assertTrue({'audio', 'custom_alpha', 'custom_beta'}.issubset(defs_admin))
        self.assertIn('custom_alpha', defs_a)
        self.assertNotIn('custom_beta', defs_a)
        self.assertIn('custom_beta', defs_b)
        self.assertNotIn('custom_alpha', defs_b)

        # 2. Batch VOC labels & counts isolation (all raw VOC visible, labels strictly isolated)
        batch_admin = capture_batch(self.db, DEMO_START, viewer=viewer_admin)
        batch_a = capture_batch(self.db, DEMO_START, viewer=viewer_a)
        batch_b = capture_batch(self.db, DEMO_START, viewer=viewer_b)

        self.assertEqual(batch_admin['count'], 5)
        self.assertEqual(batch_a['count'], 5)
        self.assertEqual(batch_b['count'], 5)
        self.assertEqual(batch_admin['labeledCount'], 4)  # COMMON, ONLY-A, ONLY-B, BOTH-AB
        self.assertEqual(batch_a['labeledCount'], 3)      # COMMON, ONLY-A, BOTH-AB
        self.assertEqual(batch_b['labeledCount'], 3)      # COMMON, ONLY-B, BOTH-AB

        rows_a = {r['id']: r['labels'] for r in batch_a['rows']}
        rows_b = {r['id']: r['labels'] for r in batch_b['rows']}
        self.assertEqual(rows_a['VOC-ONLY-A'], ['A专属白板延迟'])
        self.assertEqual(rows_a['VOC-ONLY-B'], [])
        self.assertEqual(rows_a['VOC-BOTH-AB'], ['A专属白板延迟'])
        self.assertEqual(rows_b['VOC-ONLY-B'], ['B专属导出乱码'])
        self.assertEqual(rows_b['VOC-ONLY-A'], [])
        self.assertEqual(rows_b['VOC-BOTH-AB'], ['B专属导出乱码'])

        # Probing another user's custom label via ?tag= must return 0 matches
        probe_a = capture_batch(self.db, DEMO_START, tag='B专属导出乱码', viewer=viewer_a)
        self.assertEqual(probe_a['total'], 0)

        # 3. Heatmap labeled counts isolation
        hm_admin = heatmap(self.db, '2026-11-02', days=1, viewer=viewer_admin)
        hm_a = heatmap(self.db, '2026-11-02', days=1, viewer=viewer_a)
        hm_b = heatmap(self.db, '2026-11-02', days=1, viewer=viewer_b)
        self.assertEqual(hm_admin['summary']['totalCases'], 5)
        self.assertEqual(hm_a['summary']['totalCases'], 5)
        self.assertEqual(hm_admin['summary']['labeledCases'], 4)
        self.assertEqual(hm_a['summary']['labeledCases'], 3)
        self.assertEqual(hm_b['summary']['labeledCases'], 3)

        # 4. Push log isolation
        self.db.executemany('INSERT INTO workbench_push_log VALUES (?,?,?,?,?,?)', [
            ('p-common', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 1, 'success'),
            ('p-only-a', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 2, 'success'),
            ('p-only-b', 'quarter_hour', DEMO_START, DEMO_START + SLOT, DEMO_START + SLOT + 3, 'failed'),
        ])
        self.db.executemany('INSERT INTO workbench_push_targets VALUES (?,?)', [
            ('p-only-a', 'U_A'),
            ('p-only-b', 'U_B'),
        ])
        p_admin = push_log(self.db, viewer=viewer_admin)
        p_a = push_log(self.db, viewer=viewer_a)
        p_b = push_log(self.db, viewer=viewer_b)
        self.assertEqual(p_admin['total'], 3)
        self.assertEqual({r['id'] for r in p_a['rows']}, {'p-common', 'p-only-a'})
        self.assertEqual({r['id'] for r in p_b['rows']}, {'p-common', 'p-only-b'})
        self.assertEqual(p_a['stats']['failed'], 0)
        self.assertEqual(p_b['stats']['failed'], 1)


if __name__ == '__main__':
    unittest.main()
