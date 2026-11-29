// GET/HEAD /api/health — Misty Step Observability-by-Default contract.
// `environment` and `release` come from Worker vars, but only ever as allowlisted / strictly validated values:
// a raw env string (a token, a credential-bearing URL, anything else) is never reflected in the response.
import { VERSION } from './shared/constants';

export const SERVICE = 'mercadia';

/** Worker vars the health route reads. All optional; unset or invalid values fall back safely. */
export interface HealthEnv {
  APP_ENV?: string;
  ENVIRONMENT?: string;
  RELEASE?: string;
  GIT_SHA?: string;
  COMMIT_SHA?: string;
}

export type PublicEnvironment = 'production' | 'preview' | 'staging' | 'development' | 'test' | 'local';

const ENVIRONMENTS: Readonly<Record<string, PublicEnvironment>> = {
  production: 'production',
  prod: 'production',
  preview: 'preview',
  staging: 'staging',
  development: 'development',
  dev: 'development',
  test: 'test',
  local: 'local',
};

const SHA = /^[0-9a-fA-F]{7,40}$/;
const SEMVER = /^v?[0-9]+\.[0-9]+\.[0-9]+([+-][0-9A-Za-z.-]+)?$/;
const MAX_SEMVER_LENGTH = 64;

const present = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** The first configured environment label, mapped onto the public allowlist; anything else is "development". */
export function publicEnvironment(env: HealthEnv): PublicEnvironment {
  const raw = [env.APP_ENV, env.ENVIRONMENT].find(present);
  if (raw === undefined) return 'development';
  const key = raw.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ENVIRONMENTS, key) ? ENVIRONMENTS[key] : 'development';
}

/** A Git SHA (lowercased) or clean semver, else null. Never returns any other input. */
export function validRelease(value: unknown): string | null {
  if (!present(value)) return null;
  const v = value.trim();
  if (SHA.test(v)) return v.toLowerCase();
  if (v.length <= MAX_SEMVER_LENGTH && SEMVER.test(v)) return v;
  return null;
}

/** The first configured release that validates, falling back to the package version. */
export function publicRelease(env: HealthEnv): string {
  for (const candidate of [env.RELEASE, env.GIT_SHA, env.COMMIT_SHA]) {
    const release = validRelease(candidate);
    if (release !== null) return release;
  }
  return VERSION;
}

export interface HealthBody {
  status: 'ok';
  ok: true;
  service: typeof SERVICE;
  game: typeof SERVICE;
  version: string;
  environment: PublicEnvironment;
  release: string;
}

export function healthBody(env: HealthEnv): HealthBody {
  return {
    status: 'ok',
    ok: true,
    service: SERVICE,
    game: SERVICE,
    version: VERSION,
    environment: publicEnvironment(env),
    release: publicRelease(env),
  };
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

/** 200 JSON for GET, the same headers with an empty body for HEAD, 405 JSON for any other method. */
export function healthResponse(request: Request, env: HealthEnv): Response {
  if (request.method === 'GET') return new Response(JSON.stringify(healthBody(env)), { status: 200, headers: HEADERS });
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers: HEADERS });
  return new Response(JSON.stringify({ ok: false, error: 'Use GET or HEAD' }), {
    status: 405,
    headers: { ...HEADERS, allow: 'GET, HEAD' },
  });
}
