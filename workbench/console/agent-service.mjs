// 内置智能体服务：Provider 配置、每工程 SSE 事件、任务循环与工具执行。
import {createAgentConfigStore} from './agent-config.mjs';
import {createAgentEvents, formatSse} from './agent-events.mjs';

const PROJECT_ID = /^[\w-]{1,100}$/;
const KEEPALIVE_MS = 15_000;

function queryLastEventId(req, url) {
  const header = req.headers['last-event-id'];
  const raw = header ?? url.searchParams.get('since');
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function createAgentService({dataDir, env = process.env, fetchImpl = globalThis.fetch} = {}) {
  if (!dataDir) throw Error('缺少智能体数据目录');
  const configStore = createAgentConfigStore({dataDir, env, fetchImpl});
  const events = createAgentEvents({dataDir});

  function validateProject(projectId) {
    if (!PROJECT_ID.test(projectId)) {
      throw Object.assign(Error('工程 ID 无效'), {status: 400});
    }
  }

  async function handleGlobal(req, res, url, body, send) {
    if (url.pathname === '/api/agent/config') {
      if (req.method === 'GET') {
        send(res, 200, configStore.publicView());
        return;
      }
      if (req.method === 'PUT' || req.method === 'POST') {
        send(res, 200, configStore.save(await body(req, 32768)));
        return;
      }
      send(res, 405, {error: '方法不支持'});
      return;
    }
    if (url.pathname === '/api/agent/config/test') {
      if (req.method !== 'POST') {
        send(res, 405, {error: '方法不支持'});
        return;
      }
      const input = await body(req, 32768);
      send(res, 200, await configStore.test(input));
      return;
    }
    send(res, 404, {error: '接口不存在'});
  }

  function serveEvents(req, res, projectId, url) {
    validateProject(projectId);
    const bus = events.bus(projectId);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    const lastId = queryLastEventId(req, url);
    if (lastId !== null) {
      for (const event of bus.since(lastId)) res.write(formatSse(event));
    }
    const subscription = bus.subscribe(event => {
      if (!res.destroyed && !res.writableEnded) res.write(formatSse(event));
    });
    const keepalive = setInterval(() => {
      if (!res.destroyed && !res.writableEnded) res.write(': keepalive\n\n');
    }, KEEPALIVE_MS);
    keepalive.unref?.();
    const cleanup = () => {
      clearInterval(keepalive);
      subscription.unsubscribe();
    };
    res.once('close', cleanup);
    res.once('error', cleanup);
  }

  async function handleProject(req, res, projectId, sub, url, body, send) {
    validateProject(projectId);
    const operation = sub[0];
    if (operation === 'events' && req.method === 'GET') {
      serveEvents(req, res, projectId, url);
      return;
    }
    send(res, 404, {error: '接口不存在'});
  }

  function shutdown() {
    events.close();
  }

  return {handleGlobal, handleProject, shutdown, configStore, events};
}
