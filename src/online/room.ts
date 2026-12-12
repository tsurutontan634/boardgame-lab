// 部屋の中身。誰がいて、いまゲームがどこまで進んでいるかを持ち、
// 「入る」「始める」「選ぶ」「締め切る」を受けて進める。
//
// ここは通信にも保存にも触れない。Cloudflare 側（worker/room-object.ts）が、
// 届いたメッセージをここの関数に渡し、結果を保存して全員に配る。
// そのぶん、テストでは部屋をそのまま動かして確かめられる。

import {
  addPlayersInPlace,
  adjustCounter,
  applyChoicesInPlace,
  chosenCardId,
  createGame,
  isLegalChoice,
  usesEffectPile,
  usesPreview,
  usesManual,
  usesSpecials,
} from '../engine/engine';
import type { CardInstance, Choice, GameDef, GameState } from '../engine/types';
import {
  ROOM_LIMITS,
  type BoardEntry,
  type Counts,
  type LogLine,
  type Mine,
  type OwnedCard,
  type Picks,
  type RoomPhase,
  type RoomSettings,
  type SeatView,
  type Shared,
  type SharedGame,
  type You,
} from './protocol';

export interface Member {
  id: string;
  /** 端末の合い札から作った印。同じ端末が戻ってきたら同じ人として扱う。 */
  keyHash: string;
  name: string;
  /** 参加するつもりか（false は見るだけ）。 */
  play: boolean;
  /** いまのゲームでの席。席についていなければ null。 */
  seat: number | null;
}

export interface RoomState {
  code: string;
  def: GameDef;
  settings: RoomSettings;
  hostId: string;
  phase: RoomPhase;
  members: Member[];
  nextMemberNo: number;
  game: GameState | null;
  /** この部屋で何回目のゲームか。 */
  gameNumber: number;
  /** 席ごとの、いまの選択。全員そろうか締め切られるまで、ほかの人には見せない。 */
  choices: (Choice | null)[];
  /** 席ごとの、直前の処理の前の数値。 */
  before: Record<string, number>[] | null;
  picks: Picks | null;
  deadline: number | null;
  createdAt: number;
  lastActive: number;
}

/** 部屋を動かすときに外から渡すもの。now はミリ秒、online はいまつながっている人。 */
export interface Ctx {
  now: number;
  online: ReadonlySet<string>;
}

/**
 * 変更をどこまで配るか。
 * full: 全員にいまの様子を送る / light: 全員には人数だけ、本人にはいまの様子 /
 * self: 本人にだけ / none: 何も送らない
 */
export type Broadcast = 'full' | 'light' | 'self' | 'none';

/** 保存し直す部分。meta: 人と設定 / game: ゲームの状態 / choices: いまの選択 */
export type Part = 'meta' | 'game' | 'choices';

export type Outcome =
  | { ok: true; broadcast: Broadcast; save: Part[]; notice?: string }
  | { ok: false; error: string };

const fail = (error: string): Outcome => ({ ok: false, error });

// ---------------------------------------------------------------------------
// 部屋を作る・入る
// ---------------------------------------------------------------------------

export interface CreateInput {
  code: string;
  def: GameDef;
  settings: RoomSettings;
  hostKeyHash: string;
  hostName: string;
  /** 進行役も参加するか。 */
  hostPlays: boolean;
  now: number;
}

export function createRoom(input: CreateInput): RoomState {
  const host: Member = { id: 'm1', keyHash: input.hostKeyHash, name: input.hostName, play: input.hostPlays, seat: null };
  return {
    code: input.code,
    def: input.def,
    settings: input.settings,
    hostId: host.id,
    phase: 'lobby',
    members: [host],
    nextMemberNo: 2,
    game: null,
    gameNumber: 0,
    choices: [],
    before: null,
    picks: null,
    deadline: null,
    createdAt: input.now,
    lastActive: input.now,
  };
}

export function findMember(room: RoomState, id: string | null): Member | undefined {
  return id === null ? undefined : room.members.find((m) => m.id === id);
}

export function memberByKey(room: RoomState, keyHash: string): Member | undefined {
  return room.members.find((m) => m.keyHash === keyHash);
}

/** 参加できる人数の上限。 */
export function maxPlayers(room: RoomState): number {
  return Math.min(room.def.players.max ?? ROOM_LIMITS.players, ROOM_LIMITS.players);
}

function wantingToPlay(room: RoomState): number {
  return room.members.filter((m) => m.play).length;
}

/** 同じ名前の人がいたら、後ろに番号を付けて見分けられるようにする。 */
function uniqueName(room: RoomState, name: string, selfId: string | null): string {
  const taken = new Set(room.members.filter((m) => m.id !== selfId).map((m) => m.name));
  if (!taken.has(name)) return name;
  for (let n = 2; n < 1000; n++) {
    const suffix = String(n);
    const candidate = [...name].slice(0, ROOM_LIMITS.nameLength - suffix.length).join('') + suffix;
    if (!taken.has(candidate)) return candidate;
  }
  return name;
}

function peopleBroadcast(room: RoomState): Broadcast {
  return room.members.length <= ROOM_LIMITS.people ? 'full' : 'light';
}

export type JoinOutcome = (Outcome & { ok: true; memberId: string }) | { ok: false; error: string };

/** 名前を入れて部屋に入る。すでに入っている人なら、名前と「参加する／見るだけ」を変える。 */
export function join(room: RoomState, ctx: Ctx, keyHash: string, name: string, play: boolean): JoinOutcome {
  room.lastActive = ctx.now;
  const existing = memberByKey(room, keyHash);
  if (existing) {
    // 席についているあいだは、名前はゲームの中の名前のままにする
    if (existing.seat === null) existing.name = uniqueName(room, name, existing.id);
    const changed = setPlay(room, ctx, existing.id, play);
    const notice = changed.ok ? changed.notice : changed.error;
    return { ok: true, memberId: existing.id, broadcast: peopleBroadcast(room), save: ['meta'], notice };
  }

  if (room.members.length >= ROOM_LIMITS.members) return { ok: false, error: 'この部屋はいっぱいです。' };

  let notice: string | undefined;
  let willPlay = play;
  if (willPlay && wantingToPlay(room) >= maxPlayers(room)) {
    willPlay = false;
    notice = `このゲームに参加できるのは${maxPlayers(room)}人までなので、見るだけで入りました。`;
  }
  const member: Member = {
    id: `m${room.nextMemberNo++}`,
    keyHash,
    name: uniqueName(room, name, null),
    play: willPlay,
    seat: null,
  };
  room.members.push(member);
  return { ok: true, memberId: member.id, broadcast: peopleBroadcast(room), save: ['meta'], notice };
}

/** 「参加する／見るだけ」を切り替える。 */
export function setPlay(room: RoomState, ctx: Ctx, memberId: string, play: boolean): Outcome {
  const member = findMember(room, memberId);
  if (!member) return fail('先に名前を入れて部屋に入ってください。');
  room.lastActive = ctx.now;
  if (member.play === play) return { ok: true, broadcast: 'self', save: [] };
  if (!play && member.seat !== null && room.phase === 'playing') {
    return fail('ゲームの途中では、見るだけに変えられません。');
  }
  if (play && wantingToPlay(room) >= maxPlayers(room)) {
    return fail(`このゲームに参加できるのは${maxPlayers(room)}人までです。`);
  }
  member.play = play;
  return { ok: true, broadcast: peopleBroadcast(room), save: ['meta'] };
}

// ---------------------------------------------------------------------------
// 進行役の操作
// ---------------------------------------------------------------------------

export function updateSettings(room: RoomState, ctx: Ctx, memberId: string, settings: RoomSettings): Outcome {
  if (memberId !== room.hostId) return fail('部屋の設定を変えられるのは進行役だけです。');
  if (room.phase === 'playing') return fail('ゲームの途中では設定を変えられません。');
  room.lastActive = ctx.now;
  room.settings = settings;
  return { ok: true, broadcast: 'full', save: ['meta'] };
}

/** ゲームを始める。終わったあとに呼ぶと、同じ部屋でもう一度始める。 */
export function start(room: RoomState, ctx: Ctx, memberId: string, seed: number): Outcome {
  if (memberId !== room.hostId) return fail('ゲームを始められるのは進行役だけです。');
  if (room.phase === 'playing') return fail('もうゲームが始まっています。');

  // 席につくのは、参加するつもりで、いまつながっている人
  const players = room.members.filter((m) => m.play && ctx.online.has(m.id)).slice(0, maxPlayers(room));
  const min = Math.max(1, room.def.players.min);
  if (players.length < min) {
    return fail(`このゲームは${min}人から遊べます。いま参加できるのは${players.length}人です。`);
  }

  const game = createGame(
    room.def,
    players.map((m) => m.name),
    seed,
  );
  for (const m of room.members) m.seat = null;
  players.forEach((m, seat) => (m.seat = seat));

  room.lastActive = ctx.now;
  room.game = game;
  room.gameNumber++;
  room.before = null;
  room.picks = null;
  settle(room, ctx);
  return { ok: true, broadcast: 'full', save: ['meta', 'game', 'choices'] };
}

/** ゲームをやめて、待合室にもどる。 */
export function stop(room: RoomState, ctx: Ctx, memberId: string): Outcome {
  if (memberId !== room.hostId) return fail('ゲームをやめられるのは進行役だけです。');
  if (room.phase === 'lobby') return { ok: true, broadcast: 'self', save: [] };
  room.lastActive = ctx.now;
  room.phase = 'lobby';
  room.game = null;
  room.choices = [];
  room.before = null;
  room.picks = null;
  room.deadline = null;
  for (const m of room.members) m.seat = null;
  return { ok: true, broadcast: 'full', save: ['meta', 'game', 'choices'] };
}

/** 締め切れるのは進行役。進行役がつながっていないあいだは、席についている人なら誰でも締め切れる。 */
export function canClose(room: RoomState, ctx: Ctx, memberId: string): boolean {
  if (memberId === room.hostId) return true;
  const member = findMember(room, memberId);
  return !ctx.online.has(room.hostId) && member !== undefined && member.seat !== null;
}

/** 選んでいない人を「パス」にして、ラウンドを進める。 */
export function closeRound(room: RoomState, ctx: Ctx, memberId: string, gameNumber: number, round: number): Outcome {
  if (!isCurrent(room, gameNumber, round)) return { ok: true, broadcast: 'self', save: [] };
  if (!canClose(room, ctx, memberId)) return fail('締め切れるのは進行役だけです。');
  room.lastActive = ctx.now;
  forceAdvance(room, ctx);
  return { ok: true, broadcast: 'full', save: ['meta', 'game', 'choices'] };
}

/** 制限時間が過ぎていたら締め切る。何も起きなければ null。 */
export function tick(room: RoomState, ctx: Ctx): Outcome | null {
  if (room.phase !== 'playing' || room.deadline === null || ctx.now < room.deadline) return null;
  forceAdvance(room, ctx);
  return { ok: true, broadcast: 'full', save: ['meta', 'game', 'choices'] };
}

// ---------------------------------------------------------------------------
// 選ぶ
// ---------------------------------------------------------------------------

function isCurrent(room: RoomState, gameNumber: number, round: number): boolean {
  return room.phase === 'playing' && room.game !== null && room.gameNumber === gameNumber && room.game.round === round;
}

/** カードを選ぶ（choice が null なら選び直すために取り消す）。全員が選び終えたら、その場で進む。 */
export function choose(
  room: RoomState,
  ctx: Ctx,
  memberId: string,
  gameNumber: number,
  round: number,
  choice: Choice | null,
): Outcome {
  const member = findMember(room, memberId);
  if (!member) return fail('先に名前を入れて部屋に入ってください。');
  // 前のラウンドの画面から届いた選択は、何もせずにいまの様子を送り返す
  if (!isCurrent(room, gameNumber, round)) return { ok: true, broadcast: 'self', save: [] };
  if (member.seat === null) return fail('このゲームでは、まだ席についていません。');
  const game = room.game!;
  // 「もう1枚」の最中は、選ぶ番でない人の選択（パス）は動かさない
  if (game.extraPick && !game.extraPick.includes(member.seat)) return { ok: true, broadcast: 'self', save: [] };
  if (choice !== null && !isLegalChoice(room.def, game, member.seat, choice)) return fail('その選択はできません。');

  room.lastActive = ctx.now;
  room.choices[member.seat] = choice;
  if (room.choices.every((c) => c !== null)) {
    advance(room, ctx);
    return { ok: true, broadcast: 'full', save: ['meta', 'game', 'choices'] };
  }
  return {
    ok: true,
    broadcast: game.players.length <= ROOM_LIMITS.smallTable ? 'full' : 'light',
    save: ['choices'],
  };
}

/**
 * 自分の数値を手で動かす（文章で書いた効果を処理するとき）。
 * 文章で書いた効果のあるゲームでだけ使える。ゲームが終わったあとも動かせる（最後の効果を処理するため）。
 */
export function adjust(room: RoomState, ctx: Ctx, memberId: string, counter: string, delta: number): Outcome {
  const member = findMember(room, memberId);
  if (!member) return fail('先に名前を入れて部屋に入ってください。');
  const game = room.game;
  if (!game || member.seat === null || !game.players[member.seat]) return fail('このゲームでは、まだ席についていません。');
  if (!usesManual(room.def)) return fail('このゲームでは、数値を手で動かせません。');

  const next = adjustCounter(room.def, game, member.seat, counter, delta);
  if (next === game) return { ok: true, broadcast: 'self', save: [] };
  room.game = next;
  room.lastActive = ctx.now;
  // 人数が多い部屋では、動かすたびに全員へ送ると重い。途中は本人にだけ送り、順位表は次に進んだときにそろう。
  // 終わったあとは最終順位が変わるので、全員に送る
  const everyone = next.status === 'ended' || next.players.length <= ROOM_LIMITS.smallTable;
  return { ok: true, broadcast: everyone ? 'full' : 'self', save: ['game'] };
}

function forceAdvance(room: RoomState, ctx: Ctx): void {
  room.choices = room.choices.map((c) => c ?? { type: 'pass' });
  advance(room, ctx);
}

/** 全員の選択を処理して、次に選ぶところまで進める。 */
function advance(room: RoomState, ctx: Ctx): void {
  const game = room.game!;
  const choices = room.choices as Choice[];

  if (game.extraPick) {
    // 「もう1枚」で選ばれたぶんは、さっきの「みんなが選んだもの」に足す
    const picks = room.picks;
    if (picks && picks.round === game.round) {
      for (const seat of game.extraPick) {
        const cardId = chosenCardId(game, choices[seat]);
        const entry = cardId === null ? undefined : picks.cards.find((c) => c.cardId === cardId);
        if (entry) entry.count++;
      }
    }
    game.log = [];
    applyChoicesInPlace(room.def, game, choices);
    settle(room, ctx);
    return;
  }

  const counts = new Map<string, number>();
  let pass = 0;
  for (const choice of choices) {
    const cardId = chosenCardId(game, choice);
    if (cardId === null) pass++;
    else counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
  }
  room.picks = {
    round: game.round,
    // 場に同じカードが2枚出ていても、1つにまとめて数える。表になっていた特殊カードも並べる
    cards: [...new Set([...game.field, ...game.specialField])].map((cardId) => ({
      cardId,
      count: counts.get(cardId) ?? 0,
    })),
    pass,
  };

  room.before = game.players.map((p) => ({ ...p.counters }));
  // 記録は「直前に起きたこと」だけを持つ。人数が多いと、ためておくには大きくなりすぎる
  game.log = [];
  applyChoicesInPlace(room.def, game, choices);
  settle(room, ctx);
}

/** ゲームが進んだあとの後始末。終わっていれば結果へ、続くなら次の選択の用意をする。 */
function settle(room: RoomState, ctx: Ctx): void {
  const game = room.game!;
  if (game.status === 'ended') {
    room.phase = 'ended';
    room.choices = [];
    room.deadline = null;
    return;
  }
  room.phase = 'playing';

  // 途中から来た人を席につける
  if (room.settings.lateJoin) {
    const free = maxPlayers(room) - game.players.length;
    const late = room.members.filter((m) => m.play && m.seat === null && ctx.online.has(m.id)).slice(0, Math.max(0, free));
    if (late.length > 0) {
      const first = game.players.length;
      addPlayersInPlace(
        room.def,
        game,
        late.map((m) => m.name),
      );
      late.forEach((m, i) => (m.seat = first + i));
      if (room.before) for (const m of late) room.before[m.seat!] = { ...game.players[m.seat!].counters };
    }
  }

  // 「もう1枚」の最中は、選べる人だけを待つ。ほかの人にはパスを入れておく（処理では無視される）
  const extra = game.extraPick;
  room.choices = game.players.map((_, seat) => (extra && !extra.includes(seat) ? { type: 'pass' } : null));
  room.deadline = room.settings.timeLimit > 0 ? ctx.now + room.settings.timeLimit * 1000 : null;
}

// ---------------------------------------------------------------------------
// 各自の画面に送る内容
// ---------------------------------------------------------------------------

export function countsOf(room: RoomState, ctx: Ctx): Counts {
  return {
    members: room.members.length,
    players: wantingToPlay(room),
    online: room.members.filter((m) => ctx.online.has(m.id)).length,
    seats: room.game ? room.game.players.length : 0,
    chosen: room.choices.filter((c) => c !== null).length,
  };
}

interface Standing {
  seat: number;
  rank: number;
  score: number;
  tiebreak: number | null;
}

/** いまの順位（上から順）。終わっていれば、エンジンが出した最終順位をそのまま使う。 */
function standings(def: GameDef, game: GameState): Standing[] {
  if (game.ranking) return game.ranking.map((r) => ({ seat: r.player, rank: r.rank, score: r.score, tiebreak: r.tiebreak }));
  const { counter, tiebreak } = def.victory;
  const order = game.players.map((p, seat) => ({
    seat,
    score: p.counters[counter] ?? 0,
    tiebreak: tiebreak ? (p.counters[tiebreak] ?? 0) : null,
  }));
  order.sort((a, b) => b.score - a.score || (b.tiebreak ?? 0) - (a.tiebreak ?? 0) || a.seat - b.seat);
  const result: Standing[] = [];
  order.forEach((entry, i) => {
    const prev = result[i - 1];
    const tied = prev && prev.score === entry.score && prev.tiebreak === entry.tiebreak;
    result.push({ ...entry, rank: tied ? prev.rank : i + 1 });
  });
  return result;
}

function owned(instances: readonly CardInstance[]): OwnedCard[] {
  return instances.map((c) => ({ cardId: c.cardId, acquiredRound: c.acquiredRound }));
}

function toLine(entry: { round: number; player?: number; text: string }): LogLine {
  return entry.player === undefined
    ? { round: entry.round, text: entry.text }
    : { round: entry.round, seat: entry.player, text: entry.text };
}

function sharedGame(room: RoomState, ctx: Ctx): SharedGame | null {
  const game = room.game;
  if (!game) return null;
  const ended = game.status === 'ended';
  const small = game.players.length <= ROOM_LIMITS.smallTable;
  // ゲームが終わったら、設定にかかわらず結果を全員に見せる
  const open = ended || room.settings.visibility === 'all';
  const showScores = ended || room.settings.visibility !== 'hidden';

  let table: SeatView[] | null = null;
  if (small) {
    const seatOnline = new Map<number, boolean>();
    for (const m of room.members) if (m.seat !== null) seatOnline.set(m.seat, ctx.online.has(m.id));
    table = game.players.map((p, seat) => {
      const view: SeatView = {
        seat,
        name: p.name,
        chosen: room.choices[seat] != null,
        online: seatOnline.get(seat) ?? false,
      };
      if (open) {
        view.counters = { ...p.counters };
        if (room.before?.[seat]) view.before = room.before[seat];
        view.tableau = p.tableau.map((c) => ({ cardId: c.cardId, acquiredRound: c.acquiredRound }));
        if (p.specials && p.specials.length > 0) view.specials = owned(p.specials);
        if (p.slots) view.slots = p.slots;
      }
      return view;
    });
  }

  let board: BoardEntry[] | null = null;
  let boardRest = 0;
  if (showScores) {
    const all = standings(room.def, game);
    const top = small ? all : all.slice(0, ROOM_LIMITS.boardTop);
    board = top.map((s) => ({ ...s, name: game.players[s.seat].name }));
    boardRest = all.length - top.length;
  }

  return {
    number: room.gameNumber,
    status: game.status,
    round: game.round,
    phaseIndex: game.phaseIndex,
    field: game.field.slice(),
    ...(usesPreview(room.def) ? { upcoming: game.upcoming.slice() } : null),
    deck: game.deck.length,
    discard: game.discard.length,
    effect: usesEffectPile(room.def)
      ? {
          field: game.effectField.slice(),
          deck: game.effectDeck.length,
          discard: game.effectDiscard.length,
          ...(game.effectExtra.length > 0 ? { extra: game.effectExtra.slice() } : null),
        }
      : null,
    ...(usesSpecials(room.def) ? { special: { field: game.specialField.slice(), deck: game.specialDeck.length } } : null),
    ...(game.extraPick ? { extraPick: game.extraPick.map((seat) => game.players[seat]?.name ?? '') } : null),
    deadline: room.deadline,
    table,
    board,
    boardRest,
    picks: showScores ? room.picks : null,
    log: game.log.filter((e) => e.player === undefined || (small && open)).map(toLine),
    endReason: game.endReason,
  };
}

/** 全員に同じものを送る部分。 */
export function sharedView(room: RoomState, ctx: Ctx): Shared {
  return {
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    gameName: room.def.name,
    hostId: room.hostId,
    hostOnline: ctx.online.has(room.hostId),
    counts: countsOf(room, ctx),
    people: room.members.slice(0, ROOM_LIMITS.people).map((m) => ({
      id: m.id,
      name: m.name,
      play: m.play,
      online: ctx.online.has(m.id),
      host: m.id === room.hostId,
    })),
    now: ctx.now,
    game: sharedGame(room, ctx),
  };
}

/** その人だけに送る部分。部屋に入っていない人は null。 */
export function youView(room: RoomState, memberId: string | null): You | null {
  const member = findMember(room, memberId);
  if (!member) return null;
  const game = room.game;

  let mine: Mine | null = null;
  if (game && member.seat !== null && game.players[member.seat]) {
    const seat = member.seat;
    const p = game.players[seat];
    const showRank = game.status === 'ended' || room.settings.visibility !== 'hidden';
    const standing = showRank ? standings(room.def, game).find((s) => s.seat === seat) : undefined;
    mine = {
      seat,
      counters: { ...p.counters },
      before: room.before?.[seat] ?? null,
      tableau: p.tableau.map((c) => ({ cardId: c.cardId, acquiredRound: c.acquiredRound })),
      ...(usesSpecials(room.def) ? { specials: owned(p.specials ?? []), slots: p.slots ?? 0 } : null),
      ...(p.extraPicks || p.extraPicksNext ? { extraPicks: { usable: p.extraPicks ?? 0, next: p.extraPicksNext ?? 0 } } : null),
      ...(game.extraPick
        ? { extraPick: { picking: game.extraPick.includes(seat), taken: (p.taken ?? []).map((c) => ({ ...c })) } }
        : null),
      choice: room.choices[seat] ?? null,
      rank: standing ? { rank: standing.rank, of: game.players.length } : null,
      log: game.log.filter((e) => e.player === seat).map(toLine),
      todo: p.todo ? p.todo.map((t) => ({ ...t })) : [],
    };
  }

  const waiting = member.play && member.seat === null && room.phase === 'playing';
  return {
    id: member.id,
    name: member.name,
    play: member.play,
    host: member.id === room.hostId,
    waitingFor: waiting ? (room.settings.lateJoin ? 'round' : 'game') : null,
    mine,
  };
}
