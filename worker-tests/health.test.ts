// GET/HEAD /api/health through the real Worker entry (`src/worker.ts`), per the Observability-by-Default contract.
// `cloudflare:workers` is stubbed only so the Durable Object module imports; the health route never touches it.
import { describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({ DurableObject: class {} }));

import { VERSION } from '../src/shared/constants';
import { publicEnvironment, publicRelease, validRelease } from '../src/health';
import worker, { type Env } from '../src/worker';

const assets = vi.fn(async () => new Response('<!doctype html><html></html>', { headers: { 'content-type': 'text/html' } }));
const makeEnv = (vars: Partial<Env> = {}): Env =>
  ({ ASSETS: { fetch: assets }, GAME_ROOMS: {}, ...vars }) as unknown as Env;

const call = (method: string, vars: Partial<Env> = {}, path = '/api/health') =>
  worker.fetch(new Request(`https://mercadia.test${path}`, { method }), makeEnv(vars));

const expectContractHeaders = (res: Response) => {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toMatch(/^application\/json\b/);
  expect(res.headers.get('cache-control')).toBe('no-store');
};

const CREDENTIAL_URL = 'https://deploy-bot:ghp_SuperSecretToken123@github.com/misty-step/mercadia.git#abc1234';
const TOKEN_LIKE = 'a8F3kQ9zX2mN7pL4vR6tY1wEu5'; // plain alphanumeric, token-shaped (not hex, so never a SHA)

describe('/api/health', () => {
  it('GET returns 200 JSON, no-store, status ok, environment and release (and keeps existing fields)', async () => {
    const res = await call('GET', { ENVIRONMENT: 'production', GIT_SHA: 'ABCDEF1234567890ABCDEF1234567890ABCDEF12' });
    expectContractHeaders(res);
    expect(await res.json()).toEqual({
      status: 'ok',
      ok: true,
      service: 'mercadia',
      game: 'mercadia',
      version: VERSION,
      environment: 'production',
      release: 'abcdef1234567890abcdef1234567890abcdef12',
    });
    expect(assets).not.toHaveBeenCalled();
  });

  it('HEAD returns the same status and headers with an empty body', async () => {
    const res = await call('HEAD', { ENVIRONMENT: 'production', GIT_SHA: 'abc1234' });
    expectContractHeaders(res);
    expect(res.body).toBeNull();
    expect(await res.text()).toBe('');
  });

  it('falls back to development + package version when no vars are set', async () => {
    const res = await call('GET');
    expectContractHeaders(res);
    const body = await res.json();
    expect(body).toMatchObject({ status: 'ok', environment: 'development', release: VERSION });
  });

  it('rejects other methods with 405 JSON, never an HTML fallback', async () => {
    const res = await call('POST');
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, HEAD');
    expect(res.headers.get('content-type')).toMatch(/^application\/json\b/);
    expect(assets).not.toHaveBeenCalled();
  });

  it.each(['GET', 'HEAD'])('%s never reflects a credential-bearing URL release or a token-like environment', async (method) => {
    const vars = { APP_ENV: TOKEN_LIKE, ENVIRONMENT: TOKEN_LIKE, RELEASE: CREDENTIAL_URL, GIT_SHA: CREDENTIAL_URL, COMMIT_SHA: TOKEN_LIKE };
    const res = await call(method, vars);
    expectContractHeaders(res);
    const raw = await res.text();
    const headers = JSON.stringify([...res.headers]);
    for (const needle of [CREDENTIAL_URL, TOKEN_LIKE, 'ghp_SuperSecretToken123', 'deploy-bot', 'github.com', 'a8F3kQ9z']) {
      expect(raw).not.toContain(needle);
      expect(headers).not.toContain(needle);
    }
    if (method === 'GET') expect(JSON.parse(raw)).toMatchObject({ status: 'ok', environment: 'development', release: VERSION });
    else expect(raw).toBe('');
  });
});

describe('health helpers', () => {
  it.each([
    [{ ENVIRONMENT: 'production' }, 'production'],
    [{ ENVIRONMENT: 'prod' }, 'production'],
    [{ ENVIRONMENT: ' PROD ' }, 'production'],
    [{ ENVIRONMENT: 'dev' }, 'development'],
    [{ ENVIRONMENT: 'preview' }, 'preview'],
    [{ ENVIRONMENT: 'staging' }, 'staging'],
    [{ ENVIRONMENT: 'test' }, 'test'],
    [{ ENVIRONMENT: 'local' }, 'local'],
    [{ APP_ENV: 'staging', ENVIRONMENT: 'production' }, 'staging'],
    [{ APP_ENV: '', ENVIRONMENT: 'preview' }, 'preview'],
    [{ ENVIRONMENT: TOKEN_LIKE }, 'development'],
    [{ ENVIRONMENT: 'constructor' }, 'development'],
    [{ ENVIRONMENT: '__proto__' }, 'development'],
    [{ ENVIRONMENT: 'production; rm -rf /' }, 'development'],
    [{}, 'development'],
  ] as const)('publicEnvironment(%j) = %s', (env, expected) => {
    expect(publicEnvironment(env)).toBe(expected);
  });

  it.each([
    ['abc1234', 'abc1234'],
    ['ABCDEF0', 'abcdef0'],
    ['  d422fd8  ', 'd422fd8'],
    ['3.0.0', '3.0.0'],
    ['v3.1.4', 'v3.1.4'],
    ['1.2.3-rc.1', '1.2.3-rc.1'],
    ['1.2.3+build.5', '1.2.3+build.5'],
    ['abc123', null], // too short for a SHA
    ['a'.repeat(41), null], // too long for a SHA
    ['g123456', null],
    ['1.2', null],
    ['1.2.3 ', '1.2.3'],
    ['1.2.3\nX-Injected: yes', null],
    [CREDENTIAL_URL, null],
    ['https://example.com/v1.2.3', null],
    [TOKEN_LIKE, null],
    [`1.2.3-${'a'.repeat(80)}`, null],
    ['', null],
    [undefined, null],
  ])('validRelease(%j) = %j', (value, expected) => {
    expect(validRelease(value)).toBe(expected);
  });

  it('publicRelease prefers RELEASE, then GIT_SHA, then COMMIT_SHA, skipping invalid ones', () => {
    expect(publicRelease({ RELEASE: 'v3.0.1', GIT_SHA: 'abc1234' })).toBe('v3.0.1');
    expect(publicRelease({ RELEASE: CREDENTIAL_URL, GIT_SHA: 'ABC1234' })).toBe('abc1234');
    expect(publicRelease({ RELEASE: TOKEN_LIKE, COMMIT_SHA: 'def5678' })).toBe('def5678');
    expect(publicRelease({ RELEASE: CREDENTIAL_URL })).toBe(VERSION);
  });
});
