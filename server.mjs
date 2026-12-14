import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPcBridge } from './src/pc-bridge.mjs';
import {
  InputError, addFeedback, compareDraft, newWorkspace, publishDraft, reextractRecords,
  runNext, saveRecordNote, snapshot,
} from './src/workspace.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const dataPath = resolve(process.env.VOC_DATA_FILE || resolve(root, '.demo/state.json'));
const port = Number(process.env.PORT || 4173);
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/legacy', ['index.html', 'text/html; charset=utf-8']],
  ['/legacy/', ['index.html', 'text/html; charset=utf-8']],
  ['/lite', ['lite.html', 'text/html; charset=utf-8']],
  ['/lite.css', ['lite.css', 'text/css; charset=utf-8']],
  ['/lite.mjs', ['lite.mjs', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/workbench.mjs', ['workbench.mjs', 'text/javascript; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/pc.mjs', ['pc.mjs', 'text/javascript; charset=utf-8']],
]);

function persist(next) {
  mkdirSync(dirname(dataPath), { recursive: true });
  const temp = dataPath + '.tmp';
  writeFileSync(temp, JSON.stringify(next, null, 2) + '\n');
  renameSync(temp, dataPath);
  return next;
}

function loadState() {
  try {
    return JSON.parse(readFileSync(dataPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return persist(newWorkspace());
  }
}

let state;
const mutations = new Map([
  ['/api/run', runNext],
  ['/api/feedback', addFeedback],
  ['/api/records/reextract', reextractRecords],
  ['/api/records/note', saveRecordNote],
  ['/api/publish', publishDraft],
]);

function send(response, status, body, type = 'application/json; charset=utf-8') {
  response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  response.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

async function readInput(request) {
  if ((request.headers['content-type'] ?? '').split(';')[0] !== 'application/json') {
    throw new InputError('请求需要使用 JSON。', 415);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > 128 * 1024) throw new InputError('请求体过大。', 413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new InputError('请求体需要是 JSON 对象。');
  }
}

const pcRoute = createPcBridge({ root, send, readInput, InputError });

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const path = url.pathname;
    if (path.startsWith('/api/pc/') || path.startsWith('/api/workbench/')) {
      await pcRoute(request, response, url);
    } else if (request.method === 'GET' && assets.has(path)) {
      const [file, type] = assets.get(path);
      send(response, 200, readFileSync(resolve(root, 'public', file)), type);
    } else if (request.method === 'GET' && path === '/api/state') {
      state ??= loadState();
      send(response, 200, snapshot(state));
    } else if (request.method === 'POST' && path === '/api/compare') {
      state ??= loadState();
      const input = await readInput(request);
      send(response, 200, compareDraft(state, input));
    } else if (request.method === 'POST' && mutations.has(path)) {
      state ??= loadState();
      const input = await readInput(request);
      state = persist(mutations.get(path)(state, input));
      send(response, 200, snapshot(state));
    } else {
      send(response, 404, { error: '找不到该页面或接口。' });
    }
  } catch (error) {
    if (!(error instanceof InputError)) console.error(error);
    if (!response.headersSent) {
      send(response, error.status ?? 500, { error: error.status ? error.message : '本地服务处理失败。' });
    }
  }
});

server.listen(port, '127.0.0.1', () => console.log('VOC 工作台  http://127.0.0.1:' + server.address().port));
