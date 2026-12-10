// サイトの玄関。すべてのリクエストはまずここを通る。
//
// いまの役目は「合言葉の入り口」だけ。合言葉（SITE_PASSPHRASE）が設定されていれば、
// 通行証を持たない人には合言葉の画面を出し、持っている人には画面（dist の中身）をそのまま返す。
// オンライン対戦を作る段階で、ここにルームへの取り次ぎを足す。

import {
  COOKIE_NAME,
  clearedCookie,
  issuePass,
  normalizePassphrase,
  passCookie,
  passIsValid,
  passphraseMatches,
  readCookie,
} from './gate';
import { gatePage } from './gate-page';

/** 回数制限の部品（Cloudflare の Rate Limiting）。ここで使う部分だけ。 */
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  /** 画面のファイル（dist の中身）を返す窓口。 */
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** 合言葉。Cloudflare の管理画面で「シークレット」として設定する。未設定なら入り口は開いたまま。 */
  SITE_PASSPHRASE?: string;
  /** 合言葉の入力を、短い時間に何度も試せないようにする。 */
  ENTER_LIMIT?: RateLimiter;
}

const MESSAGES = {
  wrong: '合言葉がちがいます。',
  tooMany: '続けて何度も試されたので、少し待ってからもう一度試してください。',
  needed: '合言葉が必要です。',
} as const;

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  });
}

function html(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      ...NO_STORE,
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      // この画面は自分の中に書いた見た目とスクリプトだけで動く
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

function wantsPage(request: Request): boolean {
  return request.method === 'GET' && (request.headers.get('Accept') ?? '').includes('text/html');
}

/** 送られてきた合言葉を取り出す。画面のスクリプトからは JSON、スクリプトなしのときはフォームで届く。 */
async function readPassphrase(request: Request): Promise<{ value: string; fromForm: boolean }> {
  const type = request.headers.get('Content-Type') ?? '';
  const text = (await request.text()).slice(0, 2000);
  if (type.includes('application/json')) {
    try {
      const data: unknown = JSON.parse(text);
      const value = typeof data === 'object' && data !== null ? (data as { passphrase?: unknown }).passphrase : undefined;
      return { value: typeof value === 'string' ? value : '', fromForm: false };
    } catch {
      return { value: '', fromForm: false };
    }
  }
  return { value: new URLSearchParams(text).get('passphrase') ?? '', fromForm: true };
}

async function enter(request: Request, env: Env, secret: string, now: number): Promise<Response> {
  if (secret === '') return json({ ok: true });

  const { value, fromForm } = await readPassphrase(request);
  const fail = (message: string, status: number) =>
    fromForm ? html(gatePage(message), status) : json({ ok: false, error: message }, status);

  if (env.ENTER_LIMIT) {
    const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const { success } = await env.ENTER_LIMIT.limit({ key: `enter:${visitor}` });
    if (!success) return fail(MESSAGES.tooMany, 429);
  }

  if (value.length === 0 || value.length > 200 || !(await passphraseMatches(value, secret))) {
    return fail(MESSAGES.wrong, 401);
  }

  const cookie = passCookie(await issuePass(secret, now));
  if (fromForm) return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookie, ...NO_STORE } });
  return json({ ok: true }, 200, { 'Set-Cookie': cookie });
}

/** now は秒。テストで時刻を決められるように、引数で受け取る。 */
export async function handle(request: Request, env: Env, now: number): Promise<Response> {
  const url = new URL(request.url);
  const secret = normalizePassphrase(env.SITE_PASSPHRASE ?? '');
  const gateOn = secret !== '';
  const entered = gateOn && (await passIsValid(readCookie(request.headers.get('Cookie'), COOKIE_NAME), secret, now));

  if (url.pathname.startsWith('/api/')) {
    if (url.pathname === '/api/gate' && request.method === 'GET') {
      // 画面が「合言葉で守られているか」を知るための窓口。合言葉そのものは返さない
      return json({ gate: gateOn ? 'on' : 'off', entered });
    }
    if (url.pathname === '/api/enter' && request.method === 'POST') return enter(request, env, secret, now);
    if (url.pathname === '/api/leave' && request.method === 'POST') {
      return json({ ok: true }, 200, { 'Set-Cookie': clearedCookie() });
    }
    if (gateOn && !entered) return json({ error: MESSAGES.needed }, 401);
    return json({ error: 'そのような窓口はありません。' }, 404);
  }

  if (!gateOn || entered) return env.ASSETS.fetch(request);
  if (wantsPage(request)) return html(gatePage(), 401);
  return new Response(MESSAGES.needed, { status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NO_STORE } });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, Date.now() / 1000);
  },
};
