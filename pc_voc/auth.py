import hashlib
import hmac
import json
import os
import re
import secrets
import time
from pathlib import Path

from .source import json_text
from .store import load_definitions, transaction

SESSION_TTL = 7 * 86400
PBKDF2_ITERATIONS = 120_000
VALID_ROLES = ('admin', 'user')
VALID_SCOPES = ('common', 'custom')
RULE_ID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$')
EMP_ID_RE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._@-]{0,63}$')


def _hash_passcode(passcode, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        'sha256', passcode.encode('utf-8'), salt.encode('utf-8'), PBKDF2_ITERATIONS
    ).hex()
    return digest, salt


def _verify_passcode(passcode, expected_hash, salt):
    if not isinstance(passcode, str) or not passcode:
        return False
    actual, _ = _hash_passcode(passcode, salt)
    return hmac.compare_digest(actual, expected_hash)


def _hash_token(token):
    return hashlib.sha256(token.encode('utf-8')).hexdigest()


def normalize_employee_id(value):
    emp = (value or '').strip() if isinstance(value, str) else ''
    if not emp or not EMP_ID_RE.match(emp):
        raise ValueError('工号仅支持字母、数字及 . _ @ -，长度 1–64 字符。')
    return emp


def normalize_passcode(value):
    code = value.strip() if isinstance(value, str) else ''
    if len(code) < 4 or len(code) > 128:
        raise ValueError('口令长度需在 4–128 个字符之间。')
    return code


def public_user(row):
    return {
        'employeeId': row['employee_id'],
        'name': row['name'] or row['employee_id'],
        'role': row['role'],
        'active': bool(row['active']),
        'note': row['note'],
        'createdAt': row['created_at'],
        'updatedAt': row['updated_at'],
    }


def upsert_user_in_tx(db, employee_id, name='', role='user', passcode=None, active=True, note=''):
    emp = normalize_employee_id(employee_id)
    if role not in VALID_ROLES:
        raise ValueError('账号角色仅支持 admin 或 user。')
    clean_name = (name or '').strip()[:80] if isinstance(name, str) else ''
    clean_note = (note or '').strip()[:300] if isinstance(note, str) else ''
    now = int(time.time())
    existing = db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()
    if existing:
        if existing['role'] == 'admin' and (role != 'admin' or not active):
            other_admins = db.execute(
                "SELECT count(*) FROM workbench_users WHERE role='admin' AND active=1 AND employee_id!=?",
                (emp,),
            ).fetchone()[0]
            if other_admins == 0:
                raise ValueError('至少需要保留一个启用状态的管理员账号。')
        if passcode is not None and str(passcode).strip() != '':
            code = normalize_passcode(passcode)
            p_hash, p_salt = _hash_passcode(code)
            db.execute(
                '''UPDATE workbench_users
                   SET name=?, role=?, passcode_hash=?, passcode_salt=?, active=?, note=?, updated_at=?
                   WHERE employee_id=?''',
                (clean_name or existing['name'], role, p_hash, p_salt, int(bool(active)), clean_note, now, emp),
            )
            db.execute('DELETE FROM workbench_sessions WHERE employee_id=?', (emp,))
        else:
            db.execute(
                '''UPDATE workbench_users
                   SET name=?, role=?, active=?, note=?, updated_at=?
                   WHERE employee_id=?''',
                (clean_name or existing['name'], role, int(bool(active)), clean_note, now, emp),
            )
            if not active:
                db.execute('DELETE FROM workbench_sessions WHERE employee_id=?', (emp,))
    else:
        code = normalize_passcode(passcode)
        p_hash, p_salt = _hash_passcode(code)
        db.execute(
            '''INSERT INTO workbench_users(
                 employee_id, name, role, passcode_hash, passcode_salt, active, note, created_at, updated_at
               ) VALUES (?,?,?,?,?,?,?,?,?)''',
            (emp, clean_name or emp, role, p_hash, p_salt, int(bool(active)), clean_note, now, now),
        )
    return db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()


def ensure_default_accounts(db, demo=False):
    with transaction(db):
        total = db.execute('SELECT count(*) FROM workbench_users').fetchone()[0]
        if total == 0:
            admin_id = os.environ.get('PC_VOC_ADMIN_ID', 'admin').strip() or 'admin'
            admin_passcode = os.environ.get('PC_VOC_ADMIN_PASSCODE', 'voc-admin-2026').strip() or 'voc-admin-2026'
            upsert_user_in_tx(
                db, admin_id, name='平台管理员', role='admin',
                passcode=admin_passcode, active=True, note='默认平台侧管理员账号',
            )
            if demo:
                upsert_user_in_tx(
                    db, 'E1001', name='张三（大文件体验）', role='user',
                    passcode='1001', active=True, note='演示账号：拥有通用问题定义 + 大文件加载专属定义',
                )
                upsert_user_in_tx(
                    db, 'E1002', name='李四（附件稳定性）', role='user',
                    passcode='1002', active=True, note='演示账号：拥有通用问题定义 + 附件打开专属定义',
                )
        users_file = os.environ.get('PC_VOC_USERS_FILE')
        if users_file and Path(users_file).exists():
            raw = json.loads(Path(users_file).read_text(encoding='utf-8'))
            items = raw.get('users', raw) if isinstance(raw, dict) else raw
            if isinstance(items, list):
                for entry in items:
                    if isinstance(entry, dict) and entry.get('employeeId'):
                        emp = entry['employeeId']
                        exists = db.execute(
                            'SELECT 1 FROM workbench_users WHERE employee_id=?', (emp,)
                        ).fetchone()
                        if not exists and entry.get('passcode'):
                            upsert_user_in_tx(
                                db, emp,
                                name=entry.get('name', ''),
                                role=entry.get('role', 'user'),
                                passcode=entry.get('passcode'),
                                active=entry.get('active', True),
                                note=entry.get('note', ''),
                            )


def seed_demo_custom_definitions(db):
    """在演示模式下写入两条分属不同工号的专属问题定义，便于验证按人隔离分发。"""
    now = int(time.time())
    with transaction(db):
        if db.execute('SELECT count(*) FROM workbench_definitions').fetchone()[0] > 0:
            return
        users = {
            row['employee_id']
            for row in db.execute('SELECT employee_id FROM workbench_users').fetchall()
        }
        demo_defs = [
            (
                'custom_large_file',
                '大文件加载异常',
                '大文件列表或大体积附件加载缓慢、持续转圈超过可接受时长（仅分配给大文件专项负责人查看）。',
                'custom',
                '张三',
                '大文件专项',
                ['性能卡顿'],
                ['大文件'],
                {'命中': '明确反馈大文件列表或大文件加载转圈、卡顿。', '排除': '普通小文件或常规功能建议。'},
                ['E1001'],
            ),
            (
                'custom_attachment_crash',
                '附件打开异常',
                '点击或预览附件时出现客户端崩溃、闪退等稳定性问题（仅分配给附件专项负责人查看）。',
                'custom',
                '李四',
                '附件专项',
                ['崩溃闪退'],
                ['附件'],
                {'命中': '打开或查看附件触发闪退、崩溃。', '排除': '已确认恢复或与附件无关的崩溃。'},
                ['E1002'],
            ),
        ]
        for rule_id, label, desc, scope, owner, group_name, s_tags, clues, common, visible_to in demo_defs:
            db.execute(
                '''INSERT OR IGNORE INTO workbench_definitions(
                     id, label, description, scope, owner, group_name, source_tags, clues,
                     common_json, enabled, origin, created_by, created_at, updated_at
                   ) VALUES (?,?,?,?,?,?,?,?,?,1,'manual','admin',?,?)''',
                (
                    rule_id, label, desc, scope, owner, group_name,
                    json_text(s_tags), json_text(clues), json_text(common), now, now,
                ),
            )
            for emp in visible_to:
                if emp in users:
                    db.execute(
                        'INSERT OR IGNORE INTO workbench_definition_access(rule_id, employee_id, created_at) VALUES (?,?,?)',
                        (rule_id, emp, now),
                    )


def login_user(db, employee_id, passcode):
    emp = (employee_id or '').strip() if isinstance(employee_id, str) else ''
    if not emp or not isinstance(passcode, str) or not passcode:
        raise ValueError('请输入工号和口令。')
    row = db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()
    if not row or not _verify_passcode(passcode, row['passcode_hash'], row['passcode_salt']):
        raise ValueError('工号或口令不正确。')
    if not row['active']:
        raise ValueError('该工号已被停用，请联系平台管理员。')
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    expires_at = now + SESSION_TTL
    with transaction(db):
        db.execute('DELETE FROM workbench_sessions WHERE expires_at<=?', (now,))
        db.execute(
            '''INSERT INTO workbench_sessions(token_hash, employee_id, created_at, expires_at, last_seen_at)
               VALUES (?,?,?,?,?)''',
            (_hash_token(token), emp, now, expires_at, now),
        )
    return {'token': token, 'expiresAt': expires_at, 'user': public_user(row)}


def logout_session(db, token):
    if not token:
        return {'ok': True}
    with transaction(db):
        db.execute('DELETE FROM workbench_sessions WHERE token_hash=?', (_hash_token(token),))
    return {'ok': True}


def resolve_session(db, token):
    if not token or not isinstance(token, str):
        return None
    now = int(time.time())
    row = db.execute(
        '''SELECT s.token_hash, s.expires_at, u.*
           FROM workbench_sessions s
           JOIN workbench_users u ON u.employee_id = s.employee_id
           WHERE s.token_hash=?''',
        (_hash_token(token),),
    ).fetchone()
    if not row:
        return None
    if row['expires_at'] <= now or not row['active']:
        with transaction(db):
            db.execute('DELETE FROM workbench_sessions WHERE token_hash=?', (row['token_hash'],))
        return None
    return {
        'employee_id': row['employee_id'],
        'name': row['name'] or row['employee_id'],
        'role': row['role'],
        'active': bool(row['active']),
        'user': public_user(row),
    }


def list_users(db):
    rows = db.execute(
        'SELECT * FROM workbench_users ORDER BY CASE role WHEN \'admin\' THEN 0 ELSE 1 END, employee_id ASC'
    ).fetchall()
    access_counts = dict(db.execute(
        '''SELECT a.employee_id, count(DISTINCT a.rule_id)
           FROM workbench_definition_access a
           JOIN workbench_definitions d ON d.id = a.rule_id
           WHERE d.scope='custom' AND d.enabled=1
           GROUP BY a.employee_id'''
    ).fetchall())
    access_rules = {}
    for item in db.execute(
        '''SELECT a.employee_id, d.id, d.label
           FROM workbench_definition_access a
           JOIN workbench_definitions d ON d.id = a.rule_id
           WHERE d.scope='custom' AND d.enabled=1
           ORDER BY d.id'''
    ).fetchall():
        access_rules.setdefault(item['employee_id'], []).append({'id': item['id'], 'label': item['label']})
    users = []
    for row in rows:
        item = public_user(row)
        item['customRuleCount'] = access_counts.get(row['employee_id'], 0)
        item['customRules'] = access_rules.get(row['employee_id'], [])
        users.append(item)
    return {
        'users': users,
        'stats': {
            'total': len(users),
            'admins': sum(1 for u in users if u['role'] == 'admin'),
            'members': sum(1 for u in users if u['role'] == 'user'),
            'active': sum(1 for u in users if u['active']),
        },
    }


def mutate_users(db, data, actor_id='admin'):
    if not isinstance(data, dict):
        raise ValueError('请求体需要是 JSON 对象。')
    action = data.get('action')
    if action in ('create', 'update'):
        emp = data.get('employeeId')
        existing = db.execute(
            'SELECT employee_id FROM workbench_users WHERE employee_id=?', ((emp or '').strip(),)
        ).fetchone()
        if action == 'create' and existing:
            raise ValueError(f'工号「{existing["employee_id"]}」已存在。')
        if action == 'update' and not existing:
            raise ValueError('找不到要编辑的工号。')
        with transaction(db):
            saved = upsert_user_in_tx(
                db,
                emp,
                name=data.get('name', ''),
                role=data.get('role', 'user'),
                passcode=data.get('passcode'),
                active=data.get('active', True),
                note=data.get('note', ''),
            )
        result = list_users(db)
        result['savedUser'] = public_user(saved)
        return result

    if action == 'reset_passcode':
        emp = normalize_employee_id(data.get('employeeId'))
        passcode = normalize_passcode(data.get('passcode'))
        with transaction(db):
            row = db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()
            if not row:
                raise ValueError('找不到该工号。')
            p_hash, p_salt = _hash_passcode(passcode)
            now = int(time.time())
            db.execute(
                'UPDATE workbench_users SET passcode_hash=?, passcode_salt=?, updated_at=? WHERE employee_id=?',
                (p_hash, p_salt, now, emp),
            )
            db.execute('DELETE FROM workbench_sessions WHERE employee_id=?', (emp,))
        return list_users(db)

    if action == 'toggle_active':
        emp = normalize_employee_id(data.get('employeeId'))
        with transaction(db):
            row = db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()
            if not row:
                raise ValueError('找不到该工号。')
            target_active = not bool(row['active'])
            if emp == actor_id and not target_active:
                raise ValueError('不能停用当前正在登录的管理员账号。')
            upsert_user_in_tx(
                db, emp, name=row['name'], role=row['role'],
                passcode=None, active=target_active, note=row['note'],
            )
        return list_users(db)

    if action == 'delete':
        emp = normalize_employee_id(data.get('employeeId'))
        if emp == actor_id:
            raise ValueError('不能删除当前正在登录的管理员账号。')
        with transaction(db):
            row = db.execute('SELECT * FROM workbench_users WHERE employee_id=?', (emp,)).fetchone()
            if not row:
                raise ValueError('找不到要删除的工号。')
            if row['role'] == 'admin':
                other_admins = db.execute(
                    "SELECT count(*) FROM workbench_users WHERE role='admin' AND active=1 AND employee_id!=?",
                    (emp,),
                ).fetchone()[0]
                if other_admins == 0:
                    raise ValueError('至少需要保留一个启用状态的管理员账号。')
            db.execute('DELETE FROM workbench_users WHERE employee_id=?', (emp,))
        return list_users(db)

    if action == 'import':
        items = data.get('users')
        if not isinstance(items, list) or not items:
            raise ValueError('请提供非空的账号列表 users。')
        imported = 0
        with transaction(db):
            for entry in items:
                if not isinstance(entry, dict):
                    raise ValueError('每条账号记录需为对象。')
                upsert_user_in_tx(
                    db,
                    entry.get('employeeId') or entry.get('employee_id'),
                    name=entry.get('name', ''),
                    role=entry.get('role', 'user'),
                    passcode=entry.get('passcode'),
                    active=entry.get('active', True),
                    note=entry.get('note', ''),
                )
                imported += 1
        result = list_users(db)
        result['imported'] = imported
        return result

    raise ValueError('未知的账号管理操作。')


def _clean_string_list(values, field_name):
    if values is None:
        return []
    if isinstance(values, str):
        parts = re.split(r'[,，\n]+', values)
        return [item.strip() for item in parts if item.strip()]
    if not isinstance(values, list):
        raise ValueError(f'{field_name} 需为字符串列表。')
    cleaned = []
    for item in values:
        if not isinstance(item, str):
            raise ValueError(f'{field_name} 的每一项需为字符串。')
        text = item.strip()
        if text and text not in cleaned:
            cleaned.append(text)
    return cleaned


def _clean_common_dict(value):
    if not value:
        return {}
    if not isinstance(value, dict):
        raise ValueError('通用判定口径 common 需为对象。')
    out = {}
    for k, v in value.items():
        if isinstance(k, str) and k.strip() and isinstance(v, str) and v.strip():
            out[k.strip()] = v.strip()
    return out


def load_effective_definitions(db=None, include_disabled=False):
    """合并基础问题定义 JSON 与数据库中的通用/专属问题定义，输出统一处理与展示标准。"""
    base = load_definitions()
    merged = {}
    order = []

    for rule in base['rules']:
        item = {
            'id': rule['id'],
            'label': rule['label'],
            'description': rule['description'],
            'source_tags': list(rule.get('source_tags', [])),
            'clues': list(rule.get('clues', [])),
            'scope': rule.get('scope') if rule.get('scope') in VALID_SCOPES else 'common',
            'visible_to': _clean_string_list(rule.get('visible_to', []), 'visible_to'),
            'enabled': True,
            'origin': 'base',
        }
        if 'owner' in rule and rule['owner']:
            item['owner'] = rule['owner']
        if 'group' in rule and rule['group']:
            item['group'] = rule['group']
        common = rule.get('common') or base.get('common')
        if isinstance(common, dict) and common:
            item['common'] = dict(common)
        merged[item['id']] = item
        order.append(item['id'])

    if db is not None:
        access_map = {}
        for row in db.execute(
            'SELECT rule_id, employee_id FROM workbench_definition_access ORDER BY rule_id, employee_id'
        ).fetchall():
            access_map.setdefault(row['rule_id'], []).append(row['employee_id'])

        for row in db.execute('SELECT * FROM workbench_definitions ORDER BY created_at ASC, id ASC').fetchall():
            if not include_disabled and not row['enabled']:
                if row['id'] in merged:
                    merged.pop(row['id'], None)
                    order = [rid for rid in order if rid != row['id']]
                continue
            item = {
                'id': row['id'],
                'label': row['label'],
                'description': row['description'],
                'source_tags': json.loads(row['source_tags']),
                'clues': json.loads(row['clues']),
                'scope': row['scope'],
                'visible_to': access_map.get(row['id'], []) if row['scope'] == 'custom' else [],
                'enabled': bool(row['enabled']),
                'origin': row['origin'],
                'created_at': row['created_at'],
                'updated_at': row['updated_at'],
            }
            if row['owner']:
                item['owner'] = row['owner']
            if row['group_name']:
                item['group'] = row['group_name']
            common_obj = json.loads(row['common_json']) if row['common_json'] else {}
            if isinstance(common_obj, dict) and common_obj:
                item['common'] = common_obj
            if row['id'] not in merged:
                order.append(row['id'])
            merged[row['id']] = item

    rules = [merged[rid] for rid in order if rid in merged]
    config = {
        'version': base.get('version', 'PC-v1'),
        'rules': rules,
    }
    if base.get('common'):
        config['common'] = base['common']
    digest_payload = {
        'version': config['version'],
        'rules': [
            {
                'id': r['id'],
                'label': r['label'],
                'description': r['description'],
                'source_tags': r['source_tags'],
                'clues': r['clues'],
                'common': r.get('common', {}),
            }
            for r in rules
        ],
    }
    config['fingerprint'] = hashlib.sha256(json_text(digest_payload).encode('utf-8')).hexdigest()[:12]
    return config


def visible_rule_ids(db, viewer, config=None):
    """返回当前用户可见的问题定义 ID 集合；管理员或无 viewer（内部测试）返回 None 表示无限制。"""
    if viewer is None or viewer.get('role') == 'admin':
        return None
    emp = viewer.get('employee_id')
    if not emp:
        return set()
    effective = config if config is not None else load_effective_definitions(db, include_disabled=False)
    allowed = set()
    for rule in effective['rules']:
        scope = rule.get('scope', 'common')
        if scope == 'common':
            allowed.add(rule['id'])
        elif scope == 'custom' and emp in rule.get('visible_to', []):
            allowed.add(rule['id'])
    return allowed


def save_definition_in_tx(db, entry, actor_id='admin'):
    if not isinstance(entry, dict):
        raise ValueError('问题定义记录需为 JSON 对象。')
    rule_id = (entry.get('id') or '').strip()
    if not rule_id or not RULE_ID_RE.match(rule_id):
        raise ValueError('问题定义 ID 仅支持字母、数字、下划线和短横线（1–64 字符）。')
    label = (entry.get('label') or '').strip()
    description = (entry.get('description') or '').strip()
    if not label or not description:
        raise ValueError('标签名称与定义描述均不能为空。')
    scope = entry.get('scope') or 'custom'
    if scope not in VALID_SCOPES:
        raise ValueError('定义范围 scope 仅支持 common（通用）或 custom（专属）。')
    owner = (entry.get('owner') or '').strip()[:80]
    group_name = (entry.get('group') or entry.get('group_name') or '').strip()[:80]
    source_tags = _clean_string_list(entry.get('source_tags') or entry.get('sourceTags') or [], '来源标签')
    clues = _clean_string_list(entry.get('clues') or [], '文本线索')
    common = _clean_common_dict(entry.get('common'))
    enabled = bool(entry.get('enabled', True))
    origin = entry.get('origin') if entry.get('origin') in ('base', 'manual', 'import') else 'manual'
    visible_to = _clean_string_list(
        entry.get('visibleTo') if 'visibleTo' in entry else entry.get('visible_to', []),
        '可见工号',
    )
    if scope == 'custom' and not visible_to:
        raise ValueError('专属问题定义至少需要分配给一位工号。')
    if scope == 'custom':
        existing_emps = {
            row['employee_id']
            for row in db.execute(
                'SELECT employee_id FROM workbench_users WHERE employee_id IN (SELECT value FROM json_each(?))',
                (json_text(visible_to),),
            ).fetchall()
        }
        missing = [emp for emp in visible_to if emp not in existing_emps]
        if missing:
            raise ValueError(f'以下工号尚未录入系统：{", ".join(missing)}')
    now = int(time.time())
    existing = db.execute('SELECT created_at, origin FROM workbench_definitions WHERE id=?', (rule_id,)).fetchone()
    if existing:
        db.execute(
            '''UPDATE workbench_definitions
               SET label=?, description=?, scope=?, owner=?, group_name=?, source_tags=?, clues=?,
                   common_json=?, enabled=?, updated_at=?
               WHERE id=?''',
            (
                label, description, scope, owner, group_name,
                json_text(source_tags), json_text(clues), json_text(common),
                int(enabled), now, rule_id,
            ),
        )
    else:
        db.execute(
            '''INSERT INTO workbench_definitions(
                 id, label, description, scope, owner, group_name, source_tags, clues,
                 common_json, enabled, origin, created_by, created_at, updated_at
               ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (
                rule_id, label, description, scope, owner, group_name,
                json_text(source_tags), json_text(clues), json_text(common),
                int(enabled), origin, actor_id, now, now,
            ),
        )
    db.execute('DELETE FROM workbench_definition_access WHERE rule_id=?', (rule_id,))
    if scope == 'custom':
        db.executemany(
            'INSERT OR IGNORE INTO workbench_definition_access(rule_id, employee_id, created_at) VALUES (?,?,?)',
            [(rule_id, emp, now) for emp in visible_to],
        )
    return rule_id


def mutate_definitions(db, data, actor_id='admin'):
    if not isinstance(data, dict):
        raise ValueError('请求体需要是 JSON 对象。')
    action = data.get('action')
    if action in ('save', 'create', 'update'):
        with transaction(db):
            rule_id = save_definition_in_tx(db, data, actor_id=actor_id)
        return {'savedId': rule_id}

    if action == 'delete':
        rule_id = (data.get('id') or '').strip()
        if not rule_id:
            raise ValueError('请选择要删除的问题定义。')
        with transaction(db):
            row = db.execute('SELECT id FROM workbench_definitions WHERE id=?', (rule_id,)).fetchone()
            if not row:
                raise ValueError('找不到该自定义问题定义（基础配置文件内置规则不可直接删除）。')
            db.execute('DELETE FROM workbench_definitions WHERE id=?', (rule_id,))
        return {'deletedId': rule_id}

    if action == 'import':
        rules = data.get('rules')
        if not isinstance(rules, list) or not rules:
            raise ValueError('请提供非空的规则列表 rules。')
        saved_ids = []
        with transaction(db):
            for entry in rules:
                saved_ids.append(save_definition_in_tx(db, {**entry, 'origin': 'import'}, actor_id=actor_id))
        return {'imported': len(saved_ids), 'savedIds': saved_ids}

    raise ValueError('未知的问题定义操作。')
