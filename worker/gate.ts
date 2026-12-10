// 合言葉の入り口。サイト全体を、合言葉を知っている人だけが開けるようにする。
//
// 合言葉そのものはこのリポジトリには置かない（リポジトリは公開されているため）。
// Cloudflare の管理画面で、Worker の「シークレット」として SITE_PASSPHRASE を設定する。
// 設定されていないあいだは入り口を閉じず、いままでどおり誰でも開ける。
//
// 合言葉が合うと、30日間有効な「通行証」をクッキーに入れる。通行証は合言葉から作った鍵で
// 署名してあるので、合言葉を変えると、それまでの通行証はすべて使えなくなる。

export const COOKIE_NAME = 'bgl_pass';
/** 通行証の有効期間（秒）。30日。 */
export const PASS_TTL_SECONDS = 60 * 60 * 24 * 30;

const encoder = new TextEncoder();

/** 全角・半角のちがいや前後の空白で弾かれないように、合言葉をそろえる。 */
export function normalizePassphrase(input: string): string {
  return input.normalize('NFKC').trim();
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(keyBytes: BufferSource, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

/** 長さや中身から、どこまで合っていたかが時間で漏れないように比べる。 */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 入力された合言葉が、設定してある合言葉と同じか。 */
export async function passphraseMatches(input: string, secret: string): Promise<boolean> {
  // そのまま比べず、毎回ちがう鍵で変換した結果どうしを比べる
  const key = crypto.getRandomValues(new Uint8Array(32));
  const [a, b] = await Promise.all([hmac(key, normalizePassphrase(input)), hmac(key, normalizePassphrase(secret))]);
  return sameBytes(a, b);
}

async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.digest('SHA-256', encoder.encode(`bgl-pass-key:${normalizePassphrase(secret)}`));
  return toBase64Url(await hmac(key, body));
}

/** 通行証を作る。now は秒。 */
export async function issuePass(secret: string, now: number, ttl: number = PASS_TTL_SECONDS): Promise<string> {
  const body = `v1.${Math.floor(now) + ttl}`;
  return `${body}.${await sign(secret, body)}`;
}

/** 通行証が本物で、期限内か。 */
export async function passIsValid(pass: string | undefined, secret: string, now: number): Promise<boolean> {
  if (!pass) return false;
  const parts = pass.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const expires = Number(parts[1]);
  if (!Number.isSafeInteger(expires) || expires <= now) return false;
  const expected = await sign(secret, `v1.${parts[1]}`);
  return sameBytes(encoder.encode(parts[2]), encoder.encode(expected));
}

/** Cookie ヘッダーから、名前で値を取り出す。 */
export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

export function passCookie(pass: string, maxAge: number = PASS_TTL_SECONDS): string {
  return `${COOKIE_NAME}=${pass}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearedCookie(): string {
  return `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
