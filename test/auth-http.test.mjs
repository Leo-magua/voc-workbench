import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));

function startServer(env) {
  return new Promise((resolveStart, rejectStart) => {
    const child = spawn(process.execPath, ['server.mjs'], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      rejectStart(new Error('Server startup timed out: ' + stderr));
    }, 15000);
    child.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      const match = text.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolveStart({ child, baseUrl: `http://127.0.0.1:${match[1]}` });
      }
    });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      rejectStart(new Error(`Server exited early (${code}): ${stderr}`));
    });
  });
}

async function req(baseUrl, path, { method = 'GET', cookie = '', body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.get('set-cookie') || '';
  const data = await res.json();
  return { status: res.status, data, setCookie };
}

function extractCookie(setCookie) {
  return setCookie ? setCookie.split(';')[0] : '';
}

test('HTTP auth gate, RBAC enforcement, and per-user data isolation end-to-end', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'voc-http-auth-'));
  const dbPath = join(dir, 'workbench.sqlite3');
  const dataFile = join(dir, 'state.json');
  const { child, baseUrl } = await startServer({
    PORT: '0',
    PC_VOC_MODE: 'demo',
    PC_VOC_DB: dbPath,
    VOC_DATA_FILE: dataFile,
    PC_VOC_ADMIN_ID: 'admin',
    PC_VOC_ADMIN_PASSCODE: 'admin-test-pass',
  });

  try {
    // 1. Unauthenticated requests are blocked with 401
    const unauthMe = await req(baseUrl, '/api/auth/me');
    assert.equal(unauthMe.status, 200);
    assert.equal(unauthMe.data.authenticated, false);

    const unauthHeatmap = await req(baseUrl, '/api/workbench/heatmap');
    assert.equal(unauthHeatmap.status, 401);
    assert.equal(unauthHeatmap.data.code, 'UNAUTHORIZED');

    // 2. Wrong passcode is rejected
    const badLogin = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { employeeId: 'E1001', passcode: 'wrong' },
    });
    assert.equal(badLogin.status, 400);

    // 3. Login as E1001 (张三) and E1002 (李四)
    const loginA = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { employeeId: 'E1001', passcode: '1001' },
    });
    assert.equal(loginA.status, 200);
    assert.equal(loginA.data.user.employeeId, 'E1001');
    assert.match(loginA.setCookie, /HttpOnly/i);
    const cookieA = extractCookie(loginA.setCookie);

    const loginB = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { employeeId: 'E1002', passcode: '1002' },
    });
    assert.equal(loginB.status, 200);
    const cookieB = extractCookie(loginB.setCookie);

    // 4. Verify RBAC blocks admin-only endpoints for regular users
    for (const adminPath of ['/api/workbench/users', '/api/workbench/denoise', '/api/workbench/settings', '/api/workbench/day?date=2026-11-02']) {
      const forbidden = await req(baseUrl, adminPath, { cookie: cookieA });
      assert.equal(forbidden.status, 403, `Expected 403 for ${adminPath}`);
    }
    const forbiddenPost = await req(baseUrl, '/api/workbench/definitions', {
      method: 'POST',
      cookie: cookieA,
      body: { action: 'delete', id: 'custom_large_file' },
    });
    assert.equal(forbiddenPost.status, 403);

    // 5. Verify E1001 and E1002 see strictly isolated problem definitions and batch labels
    const defsA = await req(baseUrl, '/api/workbench/definitions', { cookie: cookieA });
    const defsB = await req(baseUrl, '/api/workbench/definitions', { cookie: cookieB });
    const idsA = new Set(defsA.data.rules.map((r) => r.id));
    const idsB = new Set(defsB.data.rules.map((r) => r.id));
    assert.equal(idsA.has('custom_large_file'), true);
    assert.equal(idsA.has('custom_attachment_crash'), false);
    assert.equal(idsB.has('custom_attachment_crash'), true);
    assert.equal(idsB.has('custom_large_file'), false);

    const hmA = await req(baseUrl, '/api/workbench/heatmap', { cookie: cookieA });
    assert.equal(hmA.status, 200);
    const start = hmA.data.defaultStart;

    const batchA = await req(baseUrl, `/api/workbench/batch?start=${start}&tag=${encodeURIComponent('大文件加载异常')}`, { cookie: cookieA });
    assert.ok(batchA.data.total > 0, 'E1001 should see own custom label hits');
    const probeA = await req(baseUrl, `/api/workbench/batch?start=${start}&tag=${encodeURIComponent('附件打开异常')}`, { cookie: cookieA });
    assert.equal(probeA.data.total, 0, 'E1001 must NOT see E1002 custom label hits');

    const batchB = await req(baseUrl, `/api/workbench/batch?start=${start}&tag=${encodeURIComponent('附件打开异常')}`, { cookie: cookieB });
    assert.ok(batchB.data.total > 0, 'E1002 should see own custom label hits');
    const probeB = await req(baseUrl, `/api/workbench/batch?start=${start}&tag=${encodeURIComponent('大文件加载异常')}`, { cookie: cookieB });
    assert.equal(probeB.data.total, 0, 'E1002 must NOT see E1001 custom label hits');

    // 6. Verify push isolation
    const pushesA = await req(baseUrl, '/api/workbench/pushes', { cookie: cookieA });
    const pushesB = await req(baseUrl, '/api/workbench/pushes', { cookie: cookieB });
    const pushIdsA = new Set(pushesA.data.rows.map((r) => r.id));
    const pushIdsB = new Set(pushesB.data.rows.map((r) => r.id));
    assert.equal(pushIdsA.has('push-demo-e1001'), true);
    assert.equal(pushIdsA.has('push-demo-e1002'), false);
    assert.equal(pushIdsB.has('push-demo-e1002'), true);
    assert.equal(pushIdsB.has('push-demo-e1001'), false);

    // 7. Admin creates new user E3001 + custom rule assigned to E3001
    const loginAdmin = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { employeeId: 'admin', passcode: 'admin-test-pass' },
    });
    assert.equal(loginAdmin.status, 200);
    const cookieAdmin = extractCookie(loginAdmin.setCookie);

    const createUser = await req(baseUrl, '/api/workbench/users', {
      method: 'POST',
      cookie: cookieAdmin,
      body: { action: 'create', employeeId: 'E3001', name: '王五', passcode: 'pass3001', role: 'user' },
    });
    assert.equal(createUser.status, 200);

    const createDef = await req(baseUrl, '/api/workbench/definitions', {
      method: 'POST',
      cookie: cookieAdmin,
      body: {
        action: 'save',
        id: 'custom_e3001_only',
        label: '王五专属规则',
        scope: 'custom',
        visibleTo: ['E3001'],
        description: '仅王五可见的问题定义',
        source_tags: ['会议音频'],
        clues: ['杂音'],
      },
    });
    assert.equal(createDef.status, 200);

    const loginC = await req(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { employeeId: 'E3001', passcode: 'pass3001' },
    });
    const cookieC = extractCookie(loginC.setCookie);
    const defsC = await req(baseUrl, '/api/workbench/definitions', { cookie: cookieC });
    assert.equal(defsC.data.rules.some((r) => r.id === 'custom_e3001_only'), true);
    const defsA2 = await req(baseUrl, '/api/workbench/definitions', { cookie: cookieA });
    assert.equal(defsA2.data.rules.some((r) => r.id === 'custom_e3001_only'), false);

    // 8. Logout invalidates cookie immediately
    const logoutC = await req(baseUrl, '/api/auth/logout', { method: 'POST', cookie: cookieC, body: {} });
    assert.equal(logoutC.status, 200);
    const afterLogout = await req(baseUrl, '/api/workbench/heatmap', { cookie: cookieC });
    assert.equal(afterLogout.status, 401);
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
