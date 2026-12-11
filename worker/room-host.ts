// 部屋1つぶんの「入れもの」。届いたメッセージを部屋の中身（src/online/room.ts）に渡し、
// 結果を保存して、つながっている全員に配る。
//
// Cloudflare の Durable Object から呼ばれるが、ここでは Cloudflare の部品を直接は使わず、
// 必要な窓口（保存、つながっている相手の一覧）だけを受け取る。そのぶんテストで丸ごと動かせる。

import { upgradeState } from '../src/engine/engine';
import { parseGameDef, upgradeDef } from '../src/engine/schema';
import type { GameDef, GameState } from '../src/engine/types';
import { validateDef } from '../src/engine/validate';
import {
  ROOM_LIMITS,
  cleanName,
  isMemberKey,
  isRoomCode,
  parseClientMessage,
  parseSettings,
  type ClientMessage,
  type Picks,
  type ServerMessage,
} from '../src/online/protocol';
import {
  adjust,
  choose,
  closeRound,
  countsOf,
  createRoom,
  join,
  memberByKey,
  setPlay,
  sharedView,
  start,
  stop,
  tick,
  updateSettings,
  youView,
  type Broadcast,
  type Ctx,
  type Outcome,
  type Part,
  type RoomState,
} from '../src/online/room';

/** 誰もいなくなってから、部屋を片づけるまでの時間。 */
export const ROOM_TTL_MS = 12 * 60 * 60 * 1000;
/** 1つの部屋に同時につなげる数。同じ人が2つの画面で開くこともあるので、人数より多めにする。 */
export const SOCKET_LIMIT = ROOM_LIMITS.members * 2;

/** つながっている相手1人ぶん。 */
export interface RoomSocket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export interface RoomStorage {
  get(keys: string[]): Promise<Map<string, unknown>>;
  put(entries: Record<string, unknown>): Promise<void>;
  deleteAll(): Promise<void>;
  getAlarm(): Promise<number | null>;
  setAlarm(time: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface RoomContext {
  storage: RoomStorage;
  getWebSockets(): RoomSocket[];
}

/** 相手ごとに覚えておくこと。keyHash は端末の合い札の印、memberId は部屋での番号。 */
interface Attachment {
  keyHash: string | null;
  memberId: string | null;
}

type Meta = Omit<RoomState, 'def' | 'game' | 'choices' | 'before' | 'picks'>;
interface GamePart {
  game: GameState | null;
  before: Record<string, number>[] | null;
  picks: Picks | null;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** 端末の合い札そのものは持たず、印だけを持つ。 */
export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bgl-member:${key}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] & 0x7fffffff;
}

function attachmentOf(ws: RoomSocket): Attachment {
  const value = ws.deserializeAttachment() as Partial<Attachment> | null;
  return { keyHash: value?.keyHash ?? null, memberId: value?.memberId ?? null };
}

export class RoomHost {
  private room: RoomState | null = null;
  private alarmAt: number | null = null;

  constructor(
    private readonly ctx: RoomContext,
    private readonly clock: () => number = Date.now,
  ) {}

  /** 保存してあった部屋を読み込む。Durable Object が起きるたびに、最初に一度だけ呼ぶ。 */
  async load(): Promise<void> {
    const stored = await this.ctx.storage.get(['meta', 'def', 'game', 'choices']);
    const meta = stored.get('meta') as Meta | undefined;
    const def = stored.get('def') as GameDef | undefined;
    this.alarmAt = await this.ctx.storage.getAlarm();
    if (!meta || !def) return;
    const part = stored.get('game') as GamePart | undefined;
    this.room = {
      ...meta,
      def: upgradeDef(def),
      // 前の版のサイトで始めたゲームも、続きから遊べるようにする
      game: part?.game ? upgradeState(part.game) : null,
      before: part?.before ?? null,
      picks: part?.picks ?? null,
      choices: (stored.get('choices') as RoomState['choices'] | undefined) ?? [],
    };
  }

  get exists(): boolean {
    return this.room !== null;
  }

  /** 新しくつなげる余地があるか。 */
  get hasRoomForSocket(): boolean {
    return this.ctx.getWebSockets().length < SOCKET_LIMIT;
  }

  // -------------------------------------------------------------------------
  // 玄関（worker/index.ts）から取り次がれるリクエスト
  // -------------------------------------------------------------------------

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/create' && request.method === 'POST') return this.create(request, url);
    if (url.pathname === '/info' && request.method === 'GET') {
      if (!this.room) return json({ error: 'この部屋は見つかりません。' }, 404);
      const ctx = this.context();
      return json({ code: this.room.code, phase: this.room.phase, gameName: this.room.def.name, counts: countsOf(this.room, ctx) });
    }
    return json({ error: 'そのような窓口はありません。' }, 404);
  }

  private async create(request: Request, url: URL): Promise<Response> {
    // 同じ番号の部屋がもうあれば、玄関が別の番号でやり直す
    if (this.room) return json({ error: 'その番号の部屋はもうあります。' }, 409);
    const code = url.searchParams.get('code');
    if (!isRoomCode(code)) return json({ error: '部屋番号の形が正しくありません。' }, 400);

    const text = await request.text();
    if (text.length > ROOM_LIMITS.defChars) {
      return json({ error: 'ゲームのデータが大きすぎます。カードの画像を減らしてから、もう一度試してください。' }, 413);
    }
    let body: Record<string, unknown>;
    try {
      const data: unknown = JSON.parse(text);
      if (typeof data !== 'object' || data === null) throw new Error('not an object');
      body = data as Record<string, unknown>;
    } catch {
      return json({ error: '送られてきた内容を読み取れませんでした。' }, 400);
    }

    const parsed = parseGameDef(body.def);
    if (!parsed.ok) return json({ error: `ゲームのデータを読み取れませんでした。${parsed.error}` }, 400);
    if (validateDef(parsed.def).some((issue) => issue.level === 'error')) {
      return json({ error: 'このゲームには、まだ直すところが残っています。編集画面の指摘を直してから部屋を作ってください。' }, 400);
    }
    const settings = parseSettings(body.settings);
    const name = cleanName(body.name);
    if (!settings || name === null || !isMemberKey(body.key) || typeof body.plays !== 'boolean') {
      return json({ error: '部屋の設定か名前が正しくありません。' }, 400);
    }

    const now = this.clock();
    this.room = createRoom({
      code,
      def: parsed.def,
      settings,
      hostKeyHash: await hashKey(body.key),
      hostName: name,
      hostPlays: body.plays,
      now,
    });
    await this.ctx.storage.put({ def: this.room.def });
    await this.save(['meta', 'game', 'choices']);
    await this.schedule(now);
    return json({ code }, 201);
  }

  // -------------------------------------------------------------------------
  // つながっている相手とのやり取り
  // -------------------------------------------------------------------------

  /** 新しくつながった相手に、まだ名乗っていない印を付ける。 */
  welcome(ws: RoomSocket): void {
    ws.serializeAttachment({ keyHash: null, memberId: null } satisfies Attachment);
  }

  async onMessage(ws: RoomSocket, raw: unknown): Promise<void> {
    const room = this.room;
    if (!room) {
      this.send(ws, { t: 'gone' });
      ws.close(1000, 'gone');
      return;
    }
    const message = typeof raw === 'string' ? parseClientMessage(raw) : null;
    if (!message) {
      this.send(ws, { t: 'error', text: '読み取れないメッセージが届きました。' });
      return;
    }

    const now = this.clock();
    if (message.t === 'hello') {
      await this.hello(ws, room, message);
      return;
    }

    const who = attachmentOf(ws);
    if (who.keyHash === null) {
      this.send(ws, { t: 'error', text: 'つなぎ直してください。' });
      return;
    }

    let outcome: Outcome;
    if (message.t === 'join') {
      const joined = join(room, { now, online: this.online() }, who.keyHash, message.name, message.play);
      if (joined.ok) {
        who.memberId = joined.memberId;
        ws.serializeAttachment(who);
      }
      outcome = joined;
    } else if (who.memberId === null) {
      outcome = { ok: false, error: '先に名前を入れて部屋に入ってください。' };
    } else {
      outcome = this.apply(room, { now, online: this.online() }, who.memberId, message);
    }

    if (!outcome.ok) {
      this.send(ws, { t: 'error', text: outcome.error });
      // 画面が先走って変わっていることがあるので、いまの様子を送り直す
      this.deliver('self', ws);
      return;
    }
    await this.save(outcome.save);
    if (outcome.notice) this.send(ws, { t: 'notice', text: outcome.notice });
    this.deliver(outcome.broadcast, ws);
    await this.schedule(now);
  }

  private apply(room: RoomState, ctx: Ctx, memberId: string, message: Exclude<ClientMessage, { t: 'hello' | 'join' }>): Outcome {
    switch (message.t) {
      case 'play':
        return setPlay(room, ctx, memberId, message.play);
      case 'settings':
        return updateSettings(room, ctx, memberId, message.settings);
      case 'start':
        return start(room, ctx, memberId, randomSeed());
      case 'stop':
        return stop(room, ctx, memberId);
      case 'choose':
        return choose(room, ctx, memberId, message.game, message.round, message.choice);
      case 'close':
        return closeRound(room, ctx, memberId, message.game, message.round);
      case 'adjust':
        return adjust(room, ctx, memberId, message.counter, message.delta);
    }
  }

  private async hello(ws: RoomSocket, room: RoomState, message: Extract<ClientMessage, { t: 'hello' }>): Promise<void> {
    const keyHash = await hashKey(message.key);
    const member = memberByKey(room, keyHash);
    ws.serializeAttachment({ keyHash, memberId: member?.id ?? null } satisfies Attachment);
    if (!message.hasDef) this.send(ws, { t: 'def', def: room.def });
    // 部屋にいる人が戻ってきたら、ほかの人にも「つながった」ことを知らせる
    this.deliver(member ? this.presenceBroadcast(room) : 'self', ws);
  }

  /** 相手との接続が切れた。 */
  onClose(ws: RoomSocket): void {
    const room = this.room;
    if (!room) return;
    const who = attachmentOf(ws);
    if (who.memberId === null) return;
    // 同じ人の別の画面がまだつながっていれば、何も変わらない
    const stillOnline = this.ctx.getWebSockets().some((other) => other !== ws && attachmentOf(other).memberId === who.memberId);
    if (!stillOnline) this.deliver(this.presenceBroadcast(room), null, ws);
  }

  /** 目覚まし。制限時間の締め切りと、使われなくなった部屋の片づけに使う。 */
  async onAlarm(): Promise<void> {
    this.alarmAt = null;
    const room = this.room;
    if (!room) return;
    const now = this.clock();
    const outcome = tick(room, { now, online: this.online() });
    if (outcome?.ok) {
      await this.save(outcome.save);
      this.deliver(outcome.broadcast, null);
    }

    const idle = now - room.lastActive >= ROOM_TTL_MS;
    if (idle && this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    // まだ誰かがつながっているなら、片づけるのは先に延ばす
    if (idle) room.lastActive = now - ROOM_TTL_MS + 60 * 60 * 1000;
    await this.schedule(now);
  }

  // -------------------------------------------------------------------------
  // 内部の道具
  // -------------------------------------------------------------------------

  private online(except?: RoomSocket): Set<string> {
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const id = attachmentOf(ws).memberId;
      if (id !== null) online.add(id);
    }
    return online;
  }

  private context(except?: RoomSocket): Ctx {
    return { now: this.clock(), online: this.online(except) };
  }

  /** 誰かがつながった・切れたことを、どこまで配るか。人数が多い部屋では人数だけにする。 */
  private presenceBroadcast(room: RoomState): Broadcast {
    return room.members.length <= ROOM_LIMITS.people ? 'full' : 'light';
  }

  private send(ws: RoomSocket, message: ServerMessage | string): void {
    try {
      ws.send(typeof message === 'string' ? message : JSON.stringify(message));
    } catch {
      // 切れかけの相手には送れないことがある。切れたことは onClose で扱う
    }
  }

  /**
   * いまの様子を配る。actor は操作した本人、gone は切れたばかりの相手（数えない）。
   * 全員に共通する部分は一度だけ文字にして、相手ごとの部分をつなげて送る。
   */
  private deliver(broadcast: Broadcast, actor: RoomSocket | null, gone?: RoomSocket): void {
    const room = this.room;
    if (!room || broadcast === 'none') return;
    const ctx = this.context(gone);
    const sharedJson = JSON.stringify(sharedView(room, ctx));
    const stateFor = (ws: RoomSocket): string =>
      `{"t":"state","shared":${sharedJson},"you":${JSON.stringify(youView(room, attachmentOf(ws).memberId))}}`;

    if (broadcast === 'self') {
      if (actor) this.send(actor, stateFor(actor));
      return;
    }
    const light =
      broadcast === 'light'
        ? JSON.stringify({ t: 'counts', counts: countsOf(room, ctx), hostOnline: ctx.online.has(room.hostId) } satisfies ServerMessage)
        : null;
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === gone) continue;
      this.send(ws, light !== null && ws !== actor ? light : stateFor(ws));
    }
  }

  private async save(parts: readonly Part[]): Promise<void> {
    const room = this.room;
    if (!room || parts.length === 0) return;
    const entries: Record<string, unknown> = {};
    if (parts.includes('meta')) {
      const { def: _def, game: _game, choices: _choices, before: _before, picks: _picks, ...meta } = room;
      entries.meta = meta satisfies Meta;
    }
    if (parts.includes('game')) entries.game = { game: room.game, before: room.before, picks: room.picks } satisfies GamePart;
    if (parts.includes('choices')) entries.choices = room.choices;
    await this.ctx.storage.put(entries);
  }

  /** 次に起きる時刻を決める。締め切りがあればその時刻、なければ部屋を片づける時刻。 */
  private async schedule(now: number): Promise<void> {
    const room = this.room;
    if (!room) return;
    // 片づけの時刻は多少ずれてもよい。先の時刻に目覚ましがあれば、そのままにする
    if (room.deadline === null && this.alarmAt !== null && this.alarmAt > now) return;
    const want = room.deadline ?? room.lastActive + ROOM_TTL_MS;
    if (this.alarmAt === want) return;
    await this.ctx.storage.setAlarm(want);
    this.alarmAt = want;
  }
}
