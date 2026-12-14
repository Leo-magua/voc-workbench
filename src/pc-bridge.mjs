import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const scopes = new Set(['all', 'attention', 'results', 'pending', 'skipped']);
const SESSION_COOKIE = 'voc_session';
const SESSION_MAX_AGE = 7 * 86400;

function parseCookies(header) {
  const map = {};
  if (!header || typeof header !== 'string') return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

function sessionCookieHeader(token, maxAge = SESSION_MAX_AGE) {
  const value = token ? encodeURIComponent(token) : '';
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}

export function createPcBridge({ root, send, readInput, InputError }) {
  const python = process.env.PC_VOC_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const workers = { collect: { running: false }, process: { running: false } };
  let ready;
  let initMeta = { demo: (process.env.PC_VOC_MODE || 'demo') === 'demo' };

  async function command(args, input) {
    try {
      const child = exec(python, ['-m', 'pc_voc', ...args], {
        cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
      });
      if (input !== undefined) {
        child.child.stdin.on('error', (error) => {
          if (error.code !== 'EPIPE') console.error('PC worker stdin', error.code);
        });
        child.child.stdin.end(JSON.stringify(input));
      }
      const { stdout } = await child;
      return JSON.parse(stdout);
    } catch (error) {
      if (error.code === 'ENOENT') throw new InputError('PC 处理台需要 Python 3.9 或更新版本。', 503);
      if (error.stdout) {
        let result;
        try {
          result = JSON.parse(error.stdout);
        } catch {
          result = {};
        }
        if (result.error) throw new InputError(result.error, 400);
      }
      console.error('PC worker error', error.code, error.stderr?.slice(0, 500));
      throw new InputError('PC 工作进程执行失败。', 500);
    }
  }

  async function ensureReady() {
    ready ??= command(['init']).then((meta) => {
      initMeta = meta || initMeta;
      return meta;
    }).catch((error) => { ready = null; throw error; });
    await ready;
  }

  function startWorker(kind, args) {
    if (workers[kind].running) throw new InputError('已有这个类型的后台任务在运行。', 409);
    workers[kind] = { running: true, started: Date.now() };
    command(args).then(
      (result) => { workers[kind] = { ...workers[kind], running: false, result }; },
      (error) => { workers[kind] = { ...workers[kind], running: false, result: { error: error.message } }; },
    );
  }

  function integer(value, name, fallback) {
    if (value === null && fallback !== undefined) return String(fallback);
    if (!(typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)))
        || !Number.isSafeInteger(Number(value)) || Number(value) < 0) {
      throw new InputError(name + '应为有效整数。');
    }
    return String(value);
  }

  function slot(value) {
    const timestamp = Number(integer(value, '窗口'));
    const date = new Date(timestamp * 1000);
    if (timestamp % 900 || Number.isNaN(date.valueOf())) throw new InputError('窗口需对齐 15 分钟。');
    return date.toISOString();
  }

  async function currentSession(request) {
    await ensureReady();
    const cookies = parseCookies(request.headers.cookie);
    const token = cookies[SESSION_COOKIE] || '';
    if (!token) return { authenticated: false, user: null, token: '' };
    const result = await command(['auth', 'session'], { token });
    return { ...result, token };
  }

  async function requireAuth(request, { adminOnly = false } = {}) {
    const session = await currentSession(request);
    if (!session.authenticated || !session.user) {
      const error = new InputError('请先使用工号和口令登录。', 401);
      error.code = 'UNAUTHORIZED';
      throw error;
    }
    if (adminOnly && session.user.role !== 'admin') {
      const error = new InputError('该功能仅限平台管理员访问。', 403);
      error.code = 'FORBIDDEN';
      throw error;
    }
    return session.user;
  }

  async function authRoute(request, response, url) {
    const name = url.pathname.slice('/api/auth/'.length);
    if (request.method === 'GET' && name === 'me') {
      const session = await currentSession(request);
      send(response, 200, {
        authenticated: Boolean(session.authenticated),
        user: session.user || null,
        demo: Boolean(initMeta.demo),
      });
      return;
    }
    if (request.method === 'POST' && name === 'login') {
      await ensureReady();
      const input = await readInput(request);
      const result = await command(['auth', 'login'], input);
      send(
        response,
        200,
        { authenticated: true, user: result.user, demo: Boolean(initMeta.demo) },
        'application/json; charset=utf-8',
        { 'Set-Cookie': sessionCookieHeader(result.token) },
      );
      return;
    }
    if (request.method === 'POST' && name === 'logout') {
      await ensureReady();
      const cookies = parseCookies(request.headers.cookie);
      const token = cookies[SESSION_COOKIE] || '';
      if (token) await command(['auth', 'logout'], { token });
      send(
        response,
        200,
        { authenticated: false, user: null },
        'application/json; charset=utf-8',
        { 'Set-Cookie': sessionCookieHeader('', 0) },
      );
      return;
    }
    throw new InputError('未知的认证接口。', 404);
  }

  async function workbench(request, response, url) {
    const name = url.pathname.slice('/api/workbench/'.length);
    const adminPostNames = new Set(['requests', 'denoise', 'settings', 'users', 'definitions']);
    const adminGetNames = new Set(['day', 'denoise', 'denoise/cases', 'settings', 'users']);

    if (request.method === 'POST') {
      if (!adminPostNames.has(name)) throw new InputError('未知的工作台操作。', 404);
      const user = await requireAuth(request, { adminOnly: true });
      const baseArgs = ['workbench', '--viewer=' + user.employeeId];
      if (name === 'requests') {
        const result = await command([...baseArgs, 'request'], await readInput(request));
        send(response, 202, result);
        return;
      }
      if (name === 'denoise') {
        const result = await command([...baseArgs, 'denoise-mutate'], await readInput(request));
        send(response, 200, result);
        return;
      }
      if (name === 'settings') {
        const result = await command([...baseArgs, 'settings-mutate'], await readInput(request));
        send(response, 200, result);
        return;
      }
      if (name === 'users') {
        const result = await command([...baseArgs, 'users-mutate'], await readInput(request));
        send(response, 200, result);
        return;
      }
      if (name === 'definitions') {
        const result = await command([...baseArgs, 'definitions-mutate'], await readInput(request));
        send(response, 200, result);
        return;
      }
    }
    if (request.method !== 'GET') throw new InputError('未知的工作台操作。', 404);
    const user = await requireAuth(request, { adminOnly: adminGetNames.has(name) });
    const get = (key) => url.searchParams.get(key);
    const args = ['workbench', '--viewer=' + user.employeeId];
    if (name === 'heatmap') {
      args.push('heatmap');
      const date = get('date') || '';
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new InputError('请选择有效日期。');
      if (date) args.push('--date=' + date);
      args.push('--days', integer(get('days'), '天数', 7));
    } else if (name === 'day') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(get('date') || '')) throw new InputError('请选择日期。');
      args.push('day', get('date'));
    } else if (name === 'batch') {
      const tag = get('tag') || '';
      const query = get('query') || '';
      const status = get('status') || '';
      args.push('batch', integer(get('start'), '窗口'), '--tag=' + tag, '--query=' + query, '--status=' + status);
      args.push('--page', integer(get('page'), '页码', 0));
    } else if (name === 'pushes') {
      const kind = get('kind') || '';
      const status = get('status') || '';
      args.push('pushes', '--kind=' + kind, '--status=' + status);
      args.push('--page', integer(get('page'), '页码', 0));
    } else if (name === 'users') {
      args.push('users');
    } else if (name === 'denoise') {
      args.push('denoise');
    } else if (name === 'denoise/cases') {
      const query = get('query') || '';
      args.push(
        'denoise-cases',
        integer(get('runId'), '去噪记录'),
        '--page', integer(get('page'), '页码', 0),
        '--page-size', integer(get('pageSize'), '每页条数', 20),
        '--query=' + query,
      );
    } else if (name === 'settings') {
      args.push('settings');
    } else if (name === 'definitions') {
      args.push('definitions');
    } else {
      throw new InputError('未知的工作台接口。', 404);
    }
    send(response, 200, await command(args));
  }

  async function route(request, response, url) {
    await ensureReady();
    if (url.pathname.startsWith('/api/auth/')) return authRoute(request, response, url);
    if (url.pathname.startsWith('/api/workbench/')) return workbench(request, response, url);
    await requireAuth(request, { adminOnly: true });
    const name = url.pathname.slice('/api/pc/'.length);
    const get = (key) => url.searchParams.get(key);
    if (request.method === 'GET') {
      let result;
      if (name === 'state') {
        result = await command(['state', '--offset', integer(get('offset'), '偏移', 0)]);
        result.workers = workers;
      } else if (name === 'window') {
        const scope = get('scope') || 'all';
        if (!scopes.has(scope)) throw new InputError('无效的样本筛选。');
        result = await command(['window', integer(get('start'), '窗口'), '--scope', scope,
          '--page', integer(get('page'), '页码', 0)]);
      } else if (name === 'case') {
        const id = get('id');
        if (!id || id.length > 250) throw new InputError('请选择有效的 VOC 记录。');
        result = await command(['case', '--', id]);
      } else if (name === 'page') {
        result = await command(['page', integer(get('id'), '来源页')]);
      } else {
        throw new InputError('未知的 PC 工作台接口。', 404);
      }
      send(response, 200, result);
      return;
    }

    if (request.method !== 'POST' || !['collect', 'process'].includes(name)) {
      throw new InputError('未知的 PC 工作台操作。', 404);
    }
    const input = await readInput(request);
    const args = [name];
    if ('window' in input) args.push('--window', slot(input.window));
    if (name === 'process') {
      if (!['api', 'hermes'].includes(input.engine)) throw new InputError('请选择 Python API 或 Hermes。');
      args.push('--engine', input.engine, '--retry-now');
    }
    startWorker(name, args);
    send(response, 202, { started: true });
  }

  route.requireAuth = requireAuth;
  return route;
}
