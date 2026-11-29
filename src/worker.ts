// MERCADIA Worker: a small API, WebSocket routing to room Durable Objects, static assets.
import { healthResponse, type HealthEnv } from './health';
import { isRoomCode, makeRoomCode } from './shared/room';

export { MercadiaRoom } from './room-do';

export interface Env extends HealthEnv {
  ASSETS: Fetcher;
  GAME_ROOMS: DurableObjectNamespace;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

function secureRandom(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

const roomStub = (env: Env, code: string): DurableObjectStub => env.GAME_ROOMS.get(env.GAME_ROOMS.idFromName(code));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/health') return healthResponse(request, env);

    if (path === '/api/rooms') {
      if (request.method !== 'POST') return json({ ok: false, error: 'Use POST to create a room' }, 405);
      for (let attempt = 0; attempt < 6; attempt++) {
        const code = makeRoomCode(secureRandom);
        const res = await roomStub(env, code).fetch(`https://room/init?code=${code}`, { method: 'POST' });
        if (res.status === 409) continue; // code in use, draw again
        if (!res.ok) return json({ ok: false, error: 'Could not open a room' }, 500);
        return json({ code, wsPath: `/ws/rooms/${code}`, joinUrl: `${url.origin}/?room=${code}` }, 201);
      }
      return json({ ok: false, error: 'Could not find a free room code' }, 503);
    }

    const api = path.match(/^\/api\/rooms\/([A-Za-z]{4})$/);
    if (api) {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET' }, 405);
      const code = api[1].toUpperCase();
      return roomStub(env, code).fetch('https://room/summary');
    }

    const exportApi = path.match(/^\/api\/rooms\/([A-Za-z]{4})\/export$/);
    if (exportApi) {
      if (request.method !== 'GET') return json({ ok: false, error: 'Use GET' }, 405);
      return roomStub(env, exportApi[1].toUpperCase()).fetch('https://room/export');
    }

    const ws = path.match(/^\/ws\/rooms\/([A-Za-z]{4})$/);
    if (ws) {
      const code = ws[1].toUpperCase();
      if (!isRoomCode(code)) return json({ ok: false, error: 'Bad room code' }, 400);
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
        return json({ ok: false, error: 'Expected a WebSocket upgrade' }, 426);
      return roomStub(env, code).fetch(request);
    }

    if (path.startsWith('/api/') || path.startsWith('/ws/')) return json({ ok: false, error: 'Not found' }, 404);

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
