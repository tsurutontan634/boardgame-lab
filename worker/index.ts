// サイトの玄関。すべてのリクエストはまずここを通る。
//
// 役目は2つ。
// 1. 合言葉の入り口：合言葉（SITE_PASSPHRASE）が設定されていれば、通行証を持たない人には
//    合言葉の画面を出し、持っている人には画面（dist の中身）をそのまま返す。
// 2. オンライン対戦の部屋への取り次ぎ：部屋を作る、部屋につなぐ、というリクエストを、
//    その部屋を受け持つ Durable Object（entry.ts の Room）へ渡す。
//
// 無料枠では1回あたりに使える計算時間が短いので、ここでは中身を読まずに渡すだけにして、
// ゲーム定義の確認などの重い仕事は部屋の側でする。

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
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_LIMITS, isRoomCode, normalizeCode } from '../src/online/protocol';

/** 回数制限の部品（Cloudflare の Rate Limiting）。ここで使う部分だけ。 */
interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** 部屋（Durable Object）への窓口。ここで使う部分だけ。 */
interface RoomNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

export interface Env {
  /** 画面のファイル（dist の中身）を返す窓口。 */
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** 合言葉。Cloudflare の管理画面で「シークレット」として設定する。未設定なら入り口は開いたまま。 */
  SITE_PASSPHRASE?: string;
  /** 合言葉の入力を、短い時間に何度も試せないようにする。 */
  ENTER_LIMIT?: RateLimiter;
  /** オンライン対戦の部屋。 */
  ROOMS?: RoomNamespace;
  /** 部屋を、短い時間に何個も作れないようにする。 */
  ROOM_LIMIT?: RateLimiter;
}

const MESSAGES = {
  wrong: '合言葉がちがいます。',
  tooMany: '続けて何度も試されたので、少し待ってからもう一度試してください。',
  needed: '合言葉が必要です。',
  noRooms: 'オンライン対戦は、この環境では使えません。',
  noSuchRoom: 'この部屋は見つかりません。番号をもう一度確かめてください。',
  tooManyRooms: '続けて何個も部屋を作ったので、少し待ってからもう一度試してください。',
  tooBig: 'ゲームのデータが大きすぎます。カードの画像を減らしてから、もう一度試してください。',
  busy: 'いま部屋を作れませんでした。もう一度試してください。',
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

function randomCode(): string {
  const picks = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  // 文字の種類（31）で割った余りを使う。かたよりはごくわずかで、番号を当てにくくする用途には足りる
  return [...picks].map((n) => ROOM_CODE_ALPHABET[n % ROOM_CODE_ALPHABET.length]).join('');
}

/** 部屋を作る。中身は読まずに、新しい番号の部屋へそのまま渡す。 */
async function createRoom(request: Request, env: Env): Promise<Response> {
  if (!env.ROOMS) return json({ error: MESSAGES.noRooms }, 503);
  if (env.ROOM_LIMIT) {
    const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    const { success } = await env.ROOM_LIMIT.limit({ key: `room:${visitor}` });
    if (!success) return json({ error: MESSAGES.tooManyRooms }, 429);
  }
  // 日本語は1文字が3バイトほどになるので、バイト数では多めに見ておく。正確な確認は部屋の側でする
  const body = await request.arrayBuffer();
  if (body.byteLength > ROOM_LIMITS.defChars * 4) return json({ error: MESSAGES.tooBig }, 413);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    const response = await room.fetch(
      new Request(`https://room/create?code=${code}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
    );
    // 同じ番号の部屋がもうあったら、別の番号でやり直す
    if (response.status !== 409) return response;
  }
  return json({ error: MESSAGES.busy }, 503);
}

/** 部屋の様子をたずねる、または部屋につなぐ。 */
function forwardToRoom(request: Request, env: Env, rawCode: string, path: 'info' | 'ws'): Promise<Response> | Response {
  if (!env.ROOMS) return json({ error: MESSAGES.noRooms }, 503);
  const code = normalizeCode(rawCode);
  if (!isRoomCode(code)) return json({ error: MESSAGES.noSuchRoom }, 404);
  const room = env.ROOMS.get(env.ROOMS.idFromName(code));
  return room.fetch(new Request(`https://room/${path}`, request));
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

    // ここから下は、合言葉を通った人（または合言葉が未設定のとき）だけが使える
    if (url.pathname === '/api/rooms' && request.method === 'POST') return createRoom(request, env);
    const room = /^\/api\/rooms\/([A-Za-z0-9]{1,12})(\/ws)?$/.exec(url.pathname);
    if (room && request.method === 'GET') {
      return forwardToRoom(request, env, room[1], room[2] ? 'ws' : 'info');
    }
    return json({ error: 'そのような窓口はありません。' }, 404);
  }

  if (!gateOn || entered) return env.ASSETS.fetch(request);
  if (wantsPage(request)) return html(gatePage(), 401);
  return new Response(MESSAGES.needed, { status: 401, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...NO_STORE } });
}
