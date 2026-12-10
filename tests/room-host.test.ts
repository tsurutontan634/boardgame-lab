import { describe, expect, it } from 'vitest';
import type { GameDef } from '../src/engine';
import { sampleVillage } from '../src/games/sample-village';
import { ROOM_LIMITS, type ClientMessage, type ServerMessage } from '../src/online/protocol';
import { issuePass, passCookie } from '../worker/gate';
import { handle, type Env } from '../worker/index';
import { ROOM_TTL_MS, RoomHost, type RoomContext, type RoomSocket, type RoomStorage } from '../worker/room-host';

// ---------------------------------------------------------------------------
// Cloudflare の部品の代わり
// ---------------------------------------------------------------------------

class FakeStorage implements RoomStorage {
  data = new Map<string, unknown>();
  alarm: number | null = null;
  writes = 0;

  async get(keys: string[]): Promise<Map<string, unknown>> {
    const found = new Map<string, unknown>();
    for (const key of keys) if (this.data.has(key)) found.set(key, structuredClone(this.data.get(key)));
    return found;
  }
  async put(entries: Record<string, unknown>): Promise<void> {
    this.writes += 1;
    for (const [key, value] of Object.entries(entries)) this.data.set(key, structuredClone(value));
  }
  async deleteAll(): Promise<void> {
    this.data.clear();
  }
  async getAlarm(): Promise<number | null> {
    return this.alarm;
  }
  async setAlarm(time: number): Promise<void> {
    this.alarm = time;
  }
  async deleteAlarm(): Promise<void> {
    this.alarm = null;
  }
}

class FakeSocket implements RoomSocket {
  sent: string[] = [];
  closed = false;
  private attachment: unknown = null;

  send(text: string): void {
    if (this.closed) throw new Error('closed');
    this.sent.push(text);
  }
  close(): void {
    this.closed = true;
  }
  serializeAttachment(value: unknown): void {
    this.attachment = structuredClone(value);
  }
  deserializeAttachment(): unknown {
    return this.attachment;
  }

  get messages(): ServerMessage[] {
    return this.sent.map((text) => JSON.parse(text) as ServerMessage);
  }
  /** 最後に届いた「いまの様子」。 */
  get state(): Extract<ServerMessage, { t: 'state' }> {
    const states = this.messages.filter((m) => m.t === 'state');
    if (states.length === 0) throw new Error('まだ様子が届いていません');
    return states[states.length - 1] as Extract<ServerMessage, { t: 'state' }>;
  }
  /** 届いたものの種類を、古い順に。 */
  get kinds(): string[] {
    return this.messages.map((m) => m.t);
  }
  clear(): void {
    this.sent = [];
  }
}

class FakeContext implements RoomContext {
  storage = new FakeStorage();
  sockets: FakeSocket[] = [];
  getWebSockets(): FakeSocket[] {
    return this.sockets.filter((s) => !s.closed);
  }
}

const SETTINGS = { timeLimit: 0, visibility: 'all', lateJoin: true } as const;

/** 部屋を1つ動かすための入れもの。時計は手で進める。 */
class Bench {
  ctx = new FakeContext();
  now = 5_000_000;
  host = new RoomHost(this.ctx, () => this.now);

  async create(body: Record<string, unknown> = {}, code = 'ABCDE'): Promise<Response> {
    return this.host.fetch(
      new Request(`https://room/create?code=${code}`, {
        method: 'POST',
        body: JSON.stringify({ def: sampleVillage, settings: SETTINGS, name: 'ホスト', plays: true, key: keyOf('host'), ...body }),
      }),
    );
  }

  /** つないで名乗る。部屋にいる人なら、そのまま席に戻る。 */
  async connect(who: string, hasDef = false): Promise<FakeSocket> {
    const ws = new FakeSocket();
    this.ctx.sockets.push(ws);
    this.host.welcome(ws);
    await this.say(ws, { t: 'hello', key: keyOf(who), hasDef });
    return ws;
  }

  async say(ws: FakeSocket, message: ClientMessage): Promise<void> {
    await this.host.onMessage(ws, JSON.stringify(message));
  }

  async enter(who: string, play = true): Promise<FakeSocket> {
    const ws = await this.connect(who);
    await this.say(ws, { t: 'join', name: who, play });
    return ws;
  }

  /** 眠っていた部屋が起きたときと同じく、保存してあるものから作り直す。つながりは残っている。 */
  async wake(): Promise<void> {
    this.host = new RoomHost(this.ctx, () => this.now);
    await this.host.load();
  }
}

function keyOf(who: string): string {
  return `key-${who}-0123456789abcdef`.replace(/[^A-Za-z0-9_-]/g, 'x');
}

// ---------------------------------------------------------------------------

describe('部屋を作る', () => {
  it('ゲーム定義を確かめてから部屋を作り、保存する', async () => {
    const b = new Bench();
    expect((await b.host.fetch(new Request('https://room/info'))).status).toBe(404);
    const res = await b.create();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ code: 'ABCDE' });
    expect(b.host.exists).toBe(true);
    expect([...b.ctx.storage.data.keys()].sort()).toEqual(['choices', 'def', 'game', 'meta']);
    expect(b.ctx.storage.alarm).toBe(b.now + ROOM_TTL_MS);

    const info = (await (await b.host.fetch(new Request('https://room/info'))).json()) as { gameName: string; phase: string };
    expect(info).toMatchObject({ gameName: sampleVillage.name, phase: 'lobby' });
  });

  it('同じ番号の部屋があれば 409 を返す', async () => {
    const b = new Bench();
    await b.create();
    expect((await b.create()).status).toBe(409);
  });

  it('読めない定義、エラーの残る定義、おかしな設定や名前は断る', async () => {
    const broken: GameDef = { ...sampleVillage, end: {} };
    for (const body of [{ def: { nothing: true } }, { def: broken }, { settings: { timeLimit: 7 } }, { name: '   ' }, { key: 'x' }, { plays: 'yes' }]) {
      const b = new Bench();
      const res = await b.create(body);
      expect(res.status).toBe(400);
      expect(b.host.exists).toBe(false);
      expect(b.ctx.storage.data.size).toBe(0);
    }
  });

  it('大きすぎる定義と、形のおかしい部屋番号は断る', async () => {
    const b = new Bench();
    expect((await b.create({ padding: 'あ'.repeat(ROOM_LIMITS.defChars) })).status).toBe(413);
    expect((await b.create({}, 'abc')).status).toBe(400);
  });

  it('合い札そのものは保存しない', async () => {
    const b = new Bench();
    await b.create();
    expect(JSON.stringify([...b.ctx.storage.data.values()])).not.toContain(keyOf('host'));
  });
});

describe('つなぐ・入る', () => {
  it('名乗っただけの人には、定義と部屋の様子だけが届く', async () => {
    const b = new Bench();
    await b.create();
    const ws = await b.connect('はな');
    expect(ws.kinds).toEqual(['def', 'state']);
    expect(ws.state.you).toBeNull();
    expect(ws.state.shared.people.map((p) => p.name)).toEqual(['ホスト']);
  });

  it('定義を持っている端末には送り直さない', async () => {
    const b = new Bench();
    await b.create();
    const ws = await b.connect('はな', true);
    expect(ws.kinds).toEqual(['state']);
  });

  it('入ると、先にいた人にも知らせる', async () => {
    const b = new Bench();
    await b.create();
    const host = await b.connect('host');
    expect(host.state.you).toMatchObject({ name: 'ホスト', host: true });
    const hana = await b.enter('はな');
    expect(hana.state.you).toMatchObject({ name: 'はな', play: true });
    expect(host.state.shared.people.map((p) => [p.name, p.online])).toEqual([
      ['ホスト', true],
      ['はな', true],
    ]);
  });

  it('切れると、ほかの人にはつながっていないと伝わる。別の画面が残っていれば変わらない', async () => {
    const b = new Bench();
    await b.create();
    const host = await b.connect('host');
    const first = await b.enter('はな');
    const second = await b.connect('はな');
    host.clear();
    first.close();
    b.host.onClose(first);
    expect(host.sent).toHaveLength(0);
    second.close();
    b.host.onClose(second);
    expect(host.state.shared.people[1]).toMatchObject({ name: 'はな', online: false });
  });

  it('おかしなメッセージや、名乗る前の操作には、エラーを返す', async () => {
    const b = new Bench();
    await b.create();
    const ws = new FakeSocket();
    b.ctx.sockets.push(ws);
    b.host.welcome(ws);
    await b.host.onMessage(ws, 'こんにちは');
    await b.host.onMessage(ws, new ArrayBuffer(4));
    await b.say(ws, { t: 'start' });
    expect(ws.kinds).toEqual(['error', 'error', 'error']);
    await b.say(ws, { t: 'hello', key: keyOf('だれか'), hasDef: true });
    ws.clear();
    await b.say(ws, { t: 'start' });
    expect(ws.kinds).toEqual(['error', 'state']);
  });

  it('部屋がなければ、なくなったと伝えて切る', async () => {
    const b = new Bench();
    const ws = new FakeSocket();
    b.ctx.sockets.push(ws);
    await b.host.onMessage(ws, JSON.stringify({ t: 'hello', key: keyOf('a'), hasDef: false }));
    expect(ws.kinds).toEqual(['gone']);
    expect(ws.closed).toBe(true);
  });
});

describe('遊ぶ', () => {
  async function started(settings: Record<string, unknown> = {}) {
    const b = new Bench();
    await b.create({ settings: { ...SETTINGS, ...settings } });
    const host = await b.connect('host');
    const hana = await b.enter('はな');
    await b.say(host, { t: 'start' });
    return { b, host, hana };
  }

  it('始めると全員の画面がゲームに切り替わり、全員が選ぶと次へ進む', async () => {
    const { b, host, hana } = await started();
    expect(hana.state.shared.phase).toBe('playing');
    expect(hana.state.you!.mine).toMatchObject({ seat: 1, choice: null });
    const game = host.state.shared.game!;

    await b.say(host, { t: 'choose', game: game.number, round: game.round, choice: { type: 'pass' } });
    expect(hana.state.shared.counts.chosen).toBe(1);
    expect(hana.state.you!.mine!.choice).toBeNull();
    expect(host.state.you!.mine!.choice).toEqual({ type: 'pass' });
    await b.say(hana, { t: 'choose', game: game.number, round: game.round, choice: { type: 'pass' } });
    expect(host.state.shared.game!.round).toBe(2);
    expect(hana.state.shared.game!.picks).toMatchObject({ round: 1, pass: 2 });
  });

  it('できない操作には、エラーといまの様子を返す', async () => {
    const { b, hana } = await started();
    hana.clear();
    await b.say(hana, { t: 'close', game: 1, round: 1 });
    expect(hana.kinds).toEqual(['error', 'state']);
    expect(hana.state.shared.game!.round).toBe(1);
  });

  it('眠って起きても、部屋の続きから進められる', async () => {
    const { b, host, hana } = await started();
    await b.say(host, { t: 'choose', game: 1, round: 1, choice: { type: 'pass' } });
    await b.wake();
    host.clear();
    await b.say(hana, { t: 'choose', game: 1, round: 1, choice: { type: 'pass' } });
    expect(host.state.shared.game!.round).toBe(2);
    expect(host.state.shared.people.map((p) => p.online)).toEqual([true, true]);
    expect(host.state.you!.mine!.seat).toBe(0);
  });

  it('制限時間が来たら、目覚ましで締め切る', async () => {
    const { b, host } = await started({ timeLimit: 30 });
    const deadline = host.state.shared.game!.deadline!;
    expect(deadline).toBe(b.now + 30_000);
    expect(b.ctx.storage.alarm).toBe(deadline);

    b.now = deadline + 5;
    await b.host.onAlarm();
    expect(host.state.shared.game!.round).toBe(2);
    expect(host.state.shared.game!.picks!.pass).toBe(2);
    expect(b.ctx.storage.alarm).toBe(b.now + 30_000);
  });

  it('目覚ましが少し早く鳴っても、締め切らずに掛け直す', async () => {
    const { b, host } = await started({ timeLimit: 30 });
    const deadline = host.state.shared.game!.deadline!;
    b.now = deadline - 20;
    b.ctx.storage.alarm = null;
    await b.host.onAlarm();
    expect(host.state.shared.game!.round).toBe(1);
    expect(b.ctx.storage.alarm).toBe(deadline);
  });

  it('選ぶたびに保存するのは選択だけ。ゲーム全体はラウンドが進むときに保存する', async () => {
    const { b, host, hana } = await started();
    const gameBefore = JSON.stringify(b.ctx.storage.data.get('game'));
    await b.say(host, { t: 'choose', game: 1, round: 1, choice: { type: 'pass' } });
    expect(JSON.stringify(b.ctx.storage.data.get('game'))).toBe(gameBefore);
    expect(b.ctx.storage.data.get('choices')).toEqual([{ type: 'pass' }, null]);
    await b.say(hana, { t: 'choose', game: 1, round: 1, choice: { type: 'pass' } });
    expect(JSON.stringify(b.ctx.storage.data.get('game'))).not.toBe(gameBefore);
  });
});

describe('大人数', () => {
  it('人が多い部屋では、出入りや選択のたびに全員へ送るのは人数だけ', async () => {
    const b = new Bench();
    await b.create();
    const host = await b.connect('host');
    const others: FakeSocket[] = [];
    for (let i = 0; i < ROOM_LIMITS.people + 5; i++) others.push(await b.enter(`ひと${i}`));

    host.clear();
    const last = await b.enter('さいご');
    expect(host.kinds).toEqual(['counts']);
    expect(last.state.you).toMatchObject({ name: 'さいご' });

    await b.say(host, { t: 'start' });
    expect(others[0].state.shared.game!.table).toBeNull();
    others[0].clear();
    host.clear();
    await b.say(host, { t: 'choose', game: 1, round: 1, choice: { type: 'pass' } });
    expect(others[0].kinds).toEqual(['counts']);
    expect(host.state.you!.mine!.choice).toEqual({ type: 'pass' });
    const counts = others[0].messages[0] as Extract<ServerMessage, { t: 'counts' }>;
    expect(counts.counts).toMatchObject({ chosen: 1, seats: ROOM_LIMITS.people + 7 });
  });
});

describe('片づけ', () => {
  it('誰もいないまま時間がたつと、部屋を消す', async () => {
    const b = new Bench();
    await b.create();
    b.now += ROOM_TTL_MS + 1;
    await b.host.onAlarm();
    expect(b.host.exists).toBe(false);
    expect(b.ctx.storage.data.size).toBe(0);
    expect(b.ctx.storage.alarm).toBeNull();
  });

  it('誰かがつながっているあいだは消さず、あとでもう一度確かめる', async () => {
    const b = new Bench();
    await b.create();
    await b.connect('host');
    b.now += ROOM_TTL_MS + 1;
    await b.host.onAlarm();
    expect(b.host.exists).toBe(true);
    expect(b.ctx.storage.alarm).toBeGreaterThan(b.now);
  });
});

// ---------------------------------------------------------------------------
// 玄関（worker/index.ts）からの取り次ぎ
// ---------------------------------------------------------------------------

describe('玄関からの取り次ぎ', () => {
  const NOW = 1_800_000_000;
  const SITE = 'https://example.test';

  /** 部屋番号ごとに RoomHost を1つ持つ、Durable Object の代わり。 */
  function fakeRooms() {
    const hosts = new Map<string, RoomHost>();
    const seen: string[] = [];
    return {
      seen,
      hosts,
      namespace: {
        idFromName: (name: string) => name,
        get: (id: unknown) => ({
          fetch: async (request: Request) => {
            const code = id as string;
            seen.push(`${code} ${new URL(request.url).pathname}`);
            let host = hosts.get(code);
            if (!host) {
              host = new RoomHost(new FakeContext());
              hosts.set(code, host);
            }
            return host.fetch(request);
          },
        }),
      },
    };
  }

  function env(extra: Partial<Env> = {}): Env {
    return { ASSETS: { fetch: async () => new Response('site') }, ...extra };
  }

  function createRequest(cookie?: string): Request {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    return new Request(`${SITE}/api/rooms`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ def: sampleVillage, settings: SETTINGS, name: 'ホスト', plays: true, key: keyOf('host') }),
    });
  }

  it('部屋の窓口がない環境では、使えないと伝える', async () => {
    expect((await handle(createRequest(), env(), NOW)).status).toBe(503);
    expect((await handle(new Request(`${SITE}/api/rooms/ABCDE`), env(), NOW)).status).toBe(503);
  });

  it('部屋を作り、番号を返す。その番号で様子をたずねられる', async () => {
    const rooms = fakeRooms();
    const res = await handle(createRequest(), env({ ROOMS: rooms.namespace }), NOW);
    expect(res.status).toBe(201);
    const { code } = (await res.json()) as { code: string };
    expect(code).toMatch(/^[A-Z2-9]{5}$/);

    // 小文字や全角で打っても同じ部屋に届く
    const info = await handle(new Request(`${SITE}/api/rooms/${code.toLowerCase()}`), env({ ROOMS: rooms.namespace }), NOW);
    expect(info.status).toBe(200);
    expect(rooms.seen).toEqual([`${code} /create`, `${code} /info`]);
  });

  it('番号の形がおかしいとき、部屋がないときは 404', async () => {
    const rooms = fakeRooms();
    const e = env({ ROOMS: rooms.namespace });
    expect((await handle(new Request(`${SITE}/api/rooms/abc`), e, NOW)).status).toBe(404);
    expect((await handle(new Request(`${SITE}/api/rooms/ZZZZZ`), e, NOW)).status).toBe(404);
    expect((await handle(new Request(`${SITE}/api/rooms/ab%2Fcd`), e, NOW)).status).toBe(404);
    expect(rooms.seen).toEqual(['ZZZZZ /info']);
  });

  it('部屋につなぐリクエストは、その部屋の /ws へ渡す', async () => {
    const rooms = fakeRooms();
    await handle(new Request(`${SITE}/api/rooms/ABCDE/ws`, { headers: { Upgrade: 'websocket' } }), env({ ROOMS: rooms.namespace }), NOW);
    expect(rooms.seen).toEqual(['ABCDE /ws']);
  });

  it('合言葉がかかっているときは、通った人だけが部屋を使える', async () => {
    const rooms = fakeRooms();
    const e = env({ ROOMS: rooms.namespace, SITE_PASSPHRASE: 'ひみつ' });
    expect((await handle(createRequest(), e, NOW)).status).toBe(401);
    expect((await handle(new Request(`${SITE}/api/rooms/ABCDE`), e, NOW)).status).toBe(401);
    expect((await handle(new Request(`${SITE}/api/rooms/ABCDE/ws`), e, NOW)).status).toBe(401);
    expect(rooms.seen).toEqual([]);

    const cookie = passCookie(await issuePass('ひみつ', NOW)).split(';')[0];
    expect((await handle(createRequest(cookie), e, NOW)).status).toBe(201);
  });

  it('部屋を続けて作りすぎると、少し待ってもらう', async () => {
    const rooms = fakeRooms();
    const e = env({ ROOMS: rooms.namespace, ROOM_LIMIT: { limit: async () => ({ success: false }) } });
    expect((await handle(createRequest(), e, NOW)).status).toBe(429);
    expect(rooms.seen).toEqual([]);
  });
});
