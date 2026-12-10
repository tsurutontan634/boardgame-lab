import { describe, expect, it } from 'vitest';
import {
  COOKIE_NAME,
  PASS_TTL_SECONDS,
  issuePass,
  normalizePassphrase,
  passIsValid,
  passphraseMatches,
  readCookie,
} from '../worker/gate';
import { gatePage } from '../worker/gate-page';
import { handle, type Env } from '../worker/index';

const NOW = 1_800_000_000;
const SITE = 'https://example.test';

/** 画面のファイルを返す窓口の代わり。呼ばれた回数を数える。 */
function fakeEnv(extra: Partial<Env> = {}): Env & { served: number } {
  const env = {
    served: 0,
    ASSETS: {
      fetch: async () => {
        env.served += 1;
        return new Response('<html>サイト本体</html>', { headers: { 'Content-Type': 'text/html' } });
      },
    },
    ...extra,
  };
  return env;
}

function page(path = '/', cookie?: string): Request {
  const headers: Record<string, string> = { Accept: 'text/html,application/xhtml+xml' };
  if (cookie) headers.Cookie = cookie;
  return new Request(SITE + path, { headers });
}

function enterRequest(passphrase: unknown, ip = '203.0.113.5'): Request {
  return new Request(`${SITE}/api/enter`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify({ passphrase }),
  });
}

/** Set-Cookie から、次のリクエストに付ける「名前=値」だけを取り出す。 */
function cookieFrom(res: Response): string {
  return (res.headers.get('Set-Cookie') ?? '').split(';')[0];
}

describe('合言葉と通行証', () => {
  it('全角・半角や前後の空白のちがいは同じ合言葉とみなす', async () => {
    expect(normalizePassphrase('  ねこ２匹　')).toBe('ねこ2匹');
    expect(await passphraseMatches('ねこ２匹 ', 'ねこ2匹')).toBe(true);
    expect(await passphraseMatches('ねこ3匹', 'ねこ2匹')).toBe(false);
    expect(await passphraseMatches('', 'ねこ2匹')).toBe(false);
  });

  it('通行証は、同じ合言葉で期限内のときだけ有効', async () => {
    const pass = await issuePass('ねこ2匹', NOW);
    expect(await passIsValid(pass, 'ねこ2匹', NOW)).toBe(true);
    expect(await passIsValid(pass, 'ねこ2匹', NOW + PASS_TTL_SECONDS - 1)).toBe(true);
    expect(await passIsValid(pass, 'ねこ2匹', NOW + PASS_TTL_SECONDS)).toBe(false);
    // 合言葉を変えたら、前の通行証は使えない
    expect(await passIsValid(pass, 'いぬ3匹', NOW)).toBe(false);
  });

  it('書き換えた通行証や、形のおかしい通行証は通さない', async () => {
    const pass = await issuePass('ねこ2匹', NOW, 60);
    const [version, expires, signature] = pass.split('.');
    const longer = `${version}.${Number(expires) + 99999}.${signature}`;
    expect(await passIsValid(longer, 'ねこ2匹', NOW)).toBe(false);
    expect(await passIsValid(`${version}.${expires}.${signature.slice(0, -2)}xx`, 'ねこ2匹', NOW)).toBe(false);
    for (const bad of [undefined, '', 'v1', 'v1.abc.def', `v2.${expires}.${signature}`, 'a.b.c.d']) {
      expect(await passIsValid(bad, 'ねこ2匹', NOW)).toBe(false);
    }
  });

  it('クッキーを名前で取り出す', () => {
    expect(readCookie(`a=1; ${COOKIE_NAME}=v1.2.3; b=2`, COOKIE_NAME)).toBe('v1.2.3');
    expect(readCookie('a=1', COOKIE_NAME)).toBeUndefined();
    expect(readCookie(null, COOKIE_NAME)).toBeUndefined();
  });

  it('合言葉の画面には、渡した決まり文句だけが入る', () => {
    expect(gatePage()).toContain('合言葉');
    expect(gatePage('合言葉がちがいます。')).toContain('合言葉がちがいます。');
  });
});

describe('玄関：合言葉が設定されていないとき', () => {
  it('いままでどおり誰でも開ける', async () => {
    const env = fakeEnv();
    const res = await handle(page('/'), env, NOW);
    expect(res.status).toBe(200);
    expect(env.served).toBe(1);
  });

  it('空白だけの合言葉は、設定されていない扱いにする', async () => {
    const env = fakeEnv({ SITE_PASSPHRASE: '   ' });
    expect((await handle(page('/'), env, NOW)).status).toBe(200);
  });

  it('守られていないことを画面に伝える', async () => {
    const res = await handle(new Request(`${SITE}/api/gate`), fakeEnv(), NOW);
    expect(await res.json()).toEqual({ gate: 'off', entered: false });
  });
});

describe('玄関：合言葉が設定されているとき', () => {
  const secret = { SITE_PASSPHRASE: 'ねこ2匹' };

  it('通行証がなければ、ページの代わりに合言葉の画面を出す', async () => {
    const env = fakeEnv(secret);
    const res = await handle(page('/'), env, NOW);
    expect(res.status).toBe(401);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toContain('合言葉');
    expect(env.served).toBe(0);
  });

  it('通行証がなければ、画面の部品（スクリプトなど）も返さない', async () => {
    const env = fakeEnv(secret);
    const res = await handle(new Request(`${SITE}/assets/index.js`), env, NOW);
    expect(res.status).toBe(401);
    expect(env.served).toBe(0);
    expect(await res.text()).not.toContain('サイト本体');
  });

  it('合言葉がちがえば入れない。合言葉そのものは返さない', async () => {
    const env = fakeEnv(secret);
    const res = await handle(enterRequest('いぬ3匹'), env, NOW);
    expect(res.status).toBe(401);
    expect(res.headers.get('Set-Cookie')).toBeNull();
    const text = await res.text();
    expect(text).toContain('合言葉がちがいます');
    expect(text).not.toContain('ねこ2匹');
  });

  it('文字でないものや、長すぎるものは断る', async () => {
    const env = fakeEnv(secret);
    expect((await handle(enterRequest(12345), env, NOW)).status).toBe(401);
    expect((await handle(enterRequest('あ'.repeat(500)), env, NOW)).status).toBe(401);
    const broken = new Request(`${SITE}/api/enter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{こわれたデータ',
    });
    expect((await handle(broken, env, NOW)).status).toBe(401);
  });

  it('合言葉が合えば通行証をもらい、それでサイトを開ける', async () => {
    const env = fakeEnv(secret);
    const entered = await handle(enterRequest('ねこ２匹'), env, NOW);
    expect(entered.status).toBe(200);
    const setCookie = entered.headers.get('Set-Cookie') ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');

    const cookie = cookieFrom(entered);
    const res = await handle(page('/', cookie), env, NOW + 60);
    expect(res.status).toBe(200);
    expect(env.served).toBe(1);
    expect(await (await handle(new Request(`${SITE}/api/gate`, { headers: { Cookie: cookie } }), env, NOW)).json()).toEqual({
      gate: 'on',
      entered: true,
    });

    // 期限が切れたら、また合言葉の画面になる
    expect((await handle(page('/', cookie), env, NOW + PASS_TTL_SECONDS + 1)).status).toBe(401);
  });

  it('スクリプトなしのフォームからでも入れる', async () => {
    const env = fakeEnv(secret);
    const form = (passphrase: string) =>
      new Request(`${SITE}/api/enter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ passphrase }).toString(),
      });
    const ok = await handle(form('ねこ2匹'), env, NOW);
    expect(ok.status).toBe(303);
    expect(ok.headers.get('Location')).toBe('/');
    expect(cookieFrom(ok)).toContain(`${COOKIE_NAME}=v1.`);

    const ng = await handle(form('ちがう'), env, NOW);
    expect(ng.status).toBe(401);
    expect(await ng.text()).toContain('合言葉がちがいます');
  });

  it('続けて何度も試すと、しばらく受け付けない', async () => {
    let calls = 0;
    const keys: string[] = [];
    const env = fakeEnv({
      ...secret,
      ENTER_LIMIT: {
        limit: async ({ key }) => {
          keys.push(key);
          calls += 1;
          return { success: calls <= 2 };
        },
      },
    });
    expect((await handle(enterRequest('ちがう'), env, NOW)).status).toBe(401);
    expect((await handle(enterRequest('ちがう'), env, NOW)).status).toBe(401);
    // 制限にかかっているあいだは、正しい合言葉でも入れない
    const blocked = await handle(enterRequest('ねこ2匹'), env, NOW);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Set-Cookie')).toBeNull();
    expect(keys[0]).toBe('enter:203.0.113.5');
  });

  it('「出る」で通行証を捨てる', async () => {
    const res = await handle(new Request(`${SITE}/api/leave`, { method: 'POST' }), fakeEnv(secret), NOW);
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('知らない窓口は、通行証がなければ 401、あれば 404', async () => {
    const env = fakeEnv(secret);
    expect((await handle(new Request(`${SITE}/api/rooms`), env, NOW)).status).toBe(401);
    const cookie = cookieFrom(await handle(enterRequest('ねこ2匹'), env, NOW));
    expect((await handle(new Request(`${SITE}/api/rooms`, { headers: { Cookie: cookie } }), env, NOW)).status).toBe(404);
    expect(env.served).toBe(0);
  });
});
