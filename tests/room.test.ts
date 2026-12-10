import { describe, expect, it } from 'vitest';
import type { CardDef, Choice, GameDef } from '../src/engine';
import { sampleVillage } from '../src/games/sample-village';
import {
  DEFAULT_SETTINGS,
  ROOM_LIMITS,
  cleanName,
  isRoomCode,
  normalizeCode,
  parseClientMessage,
  parseSettings,
  settingsFor,
  type RoomSettings,
} from '../src/online/protocol';
import {
  choose,
  closeRound,
  countsOf,
  createRoom,
  join,
  setPlay,
  sharedView,
  start,
  stop,
  tick,
  updateSettings,
  youView,
  type Ctx,
  type RoomState,
} from '../src/online/room';

const PASS: Choice = { type: 'pass' };
const TAKE0: Choice = { type: 'take', fieldIndex: 0 };

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 30, effects: [], ...extra };
}

/** 場に毎ラウンド1枚出て、取ると1点。3ラウンドで終わる。 */
function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'test',
    name: 'テスト',
    summary: '',
    players: { min: 2, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 2 },
      { id: 'vp', name: '得点', initial: 0 },
    ],
    cards: [card('point', { effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'vp', amount: { type: 'fixed', value: 1 } } }] })],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 1 }, { type: 'choose' }],
    end: { rounds: 3 },
    victory: { counter: 'vp' },
    ...overrides,
  };
}

/** 部屋と、つながっている人の集まりをまとめて扱うテスト用の入れもの。 */
class Table {
  room: RoomState;
  online = new Set<string>();
  now = 1_000_000;

  constructor(def: GameDef = makeDef(), settings: Partial<RoomSettings> = {}, hostPlays = true) {
    this.room = createRoom({
      code: 'ABCDE',
      def,
      settings: { ...DEFAULT_SETTINGS, ...settings },
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays,
      now: this.now,
    });
    this.online.add('m1');
  }

  get ctx(): Ctx {
    return { now: this.now, online: this.online };
  }

  /** 名前を入れて入り、つながった状態にする。入れた人の番号を返す。 */
  enter(name: string, play = true): string {
    const result = join(this.room, this.ctx, `key-${name}`, name, play);
    if (!result.ok) throw new Error(result.error);
    this.online.add(result.memberId);
    return result.memberId;
  }

  start(): void {
    const result = start(this.room, this.ctx, 'm1', 1);
    if (!result.ok) throw new Error(result.error);
  }

  pick(memberId: string, choice: Choice | null) {
    return choose(this.room, this.ctx, memberId, this.room.gameNumber, this.room.game!.round, choice);
  }
}

describe('部屋番号と名前', () => {
  it('部屋番号は大文字にそろえ、使えない文字を捨てる', () => {
    expect(normalizeCode(' ab-cd e ')).toBe('ABCDE');
    expect(normalizeCode('ａｂ２３４')).toBe('AB234');
    expect(isRoomCode('ABCDE')).toBe(true);
    expect(isRoomCode('ABCD')).toBe(false);
    expect(isRoomCode('ABCD0')).toBe(false);
  });

  it('名前は前後の空白を取り、長すぎるぶんを切る', () => {
    expect(cleanName('  たろう  ')).toBe('たろう');
    expect(cleanName('あ\u0000い\nう')).toBe('あ い う');
    expect(cleanName('   ')).toBeNull();
    expect(cleanName(12)).toBeNull();
    expect([...cleanName('あ'.repeat(40))!].length).toBe(ROOM_LIMITS.nameLength);
  });
});

describe('届いたメッセージの確認', () => {
  it('決めた形のものだけを受け取る', () => {
    expect(parseClientMessage('{"t":"hello","key":"abcdefghijklmnop","hasDef":true}')).toEqual({
      t: 'hello',
      key: 'abcdefghijklmnop',
      hasDef: true,
    });
    expect(parseClientMessage('{"t":"hello","key":"short"}')).toBeNull();
    expect(parseClientMessage('{"t":"join","name":"  はな ","play":true}')).toEqual({ t: 'join', name: 'はな', play: true });
    expect(parseClientMessage('{"t":"join","name":"","play":true}')).toBeNull();
    expect(parseClientMessage('{"t":"choose","game":1,"round":2,"choice":{"type":"take","fieldIndex":1}}')).toEqual({
      t: 'choose',
      game: 1,
      round: 2,
      choice: { type: 'take', fieldIndex: 1 },
    });
    expect(parseClientMessage('{"t":"choose","game":1,"round":2,"choice":null}')).toEqual({
      t: 'choose',
      game: 1,
      round: 2,
      choice: null,
    });
    expect(parseClientMessage('{"t":"choose","game":1,"round":2,"choice":{"type":"take","fieldIndex":-1}}')).toBeNull();
    expect(parseClientMessage('{"t":"unknown"}')).toBeNull();
    expect(parseClientMessage('not json')).toBeNull();
    expect(parseClientMessage('[1,2]')).toBeNull();
    expect(parseClientMessage(`{"t":"join","name":"${'あ'.repeat(5000)}","play":true}`)).toBeNull();
  });

  it('設定は選べる値だけを受け取る', () => {
    expect(parseSettings({ timeLimit: 60, visibility: 'scores', lateJoin: false })).toEqual({
      timeLimit: 60,
      visibility: 'scores',
      lateJoin: false,
    });
    expect(parseSettings({ timeLimit: 61, visibility: 'scores', lateJoin: false })).toBeNull();
    expect(parseSettings({ timeLimit: 60, visibility: 'x', lateJoin: false })).toBeNull();
    expect(parseSettings({ timeLimit: 60, visibility: 'all' })).toBeNull();
  });
});

describe('部屋に入る', () => {
  it('作った人が進行役になり、入った人が並ぶ', () => {
    const t = new Table();
    const a = t.enter('はな');
    const shared = sharedView(t.room, t.ctx);
    expect(shared.phase).toBe('lobby');
    expect(shared.people.map((p) => p.name)).toEqual(['ホスト', 'はな']);
    expect(shared.people[0].host).toBe(true);
    expect(shared.counts).toMatchObject({ members: 2, players: 2, online: 2 });
    expect(youView(t.room, a)).toMatchObject({ name: 'はな', play: true, host: false, mine: null });
    expect(youView(t.room, null)).toBeNull();
  });

  it('同じ端末が戻ってきたら同じ人として扱う', () => {
    const t = new Table();
    const a = t.enter('はな');
    const again = join(t.room, t.ctx, 'key-はな', 'はなこ', true);
    expect(again.ok && again.memberId).toBe(a);
    expect(t.room.members).toHaveLength(2);
    expect(t.room.members[1].name).toBe('はなこ');
  });

  it('同じ名前の人には番号を付ける', () => {
    const t = new Table();
    t.enter('はな');
    const second = join(t.room, t.ctx, 'key-other', 'はな', true);
    expect(second.ok).toBe(true);
    expect(t.room.members.map((m) => m.name)).toEqual(['ホスト', 'はな', 'はな2']);
  });

  it('参加できる人数を超えたら、見るだけで入る', () => {
    const t = new Table(makeDef({ players: { min: 2, max: 2 } }));
    t.enter('はな');
    const third = join(t.room, t.ctx, 'key-3', 'たろう', true);
    expect(third.ok && third.notice).toContain('2人まで');
    expect(t.room.members[2].play).toBe(false);
    const change = setPlay(t.room, t.ctx, 'm3', true);
    expect(change.ok).toBe(false);
  });

  it('見るだけと参加を切り替えられる', () => {
    const t = new Table();
    const a = t.enter('はな', false);
    expect(countsOf(t.room, t.ctx).players).toBe(1);
    expect(setPlay(t.room, t.ctx, a, true).ok).toBe(true);
    expect(countsOf(t.room, t.ctx).players).toBe(2);
  });
});

describe('ゲームを進める', () => {
  it('進行役だけが始められ、人数が足りないと始まらない', () => {
    const t = new Table();
    const alone = start(t.room, t.ctx, 'm1', 1);
    expect(alone.ok).toBe(false);
    const a = t.enter('はな');
    expect(start(t.room, t.ctx, a, 1).ok).toBe(false);
    t.start();
    expect(t.room.phase).toBe('playing');
    expect(t.room.game!.players.map((p) => p.name)).toEqual(['ホスト', 'はな']);
    expect(t.room.members.map((m) => m.seat)).toEqual([0, 1]);
  });

  it('つながっていない人と、見るだけの人は席につかない', () => {
    const t = new Table();
    const a = t.enter('はな');
    const b = t.enter('たろう');
    t.enter('みるひと', false);
    t.online.delete(b);
    t.start();
    expect(t.room.game!.players.map((p) => p.name)).toEqual(['ホスト', 'はな']);
    expect(youView(t.room, a)!.mine!.seat).toBe(1);
    expect(youView(t.room, b)!.mine).toBeNull();
  });

  it('全員が選び終えると、その場で次のラウンドへ進む', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    const first = t.pick('m1', TAKE0);
    expect(first.ok && first.broadcast).toBe('full');
    expect(t.room.game!.round).toBe(1);
    expect(sharedView(t.room, t.ctx).counts).toMatchObject({ seats: 2, chosen: 1 });
    t.pick(a, PASS);
    expect(t.room.game!.round).toBe(2);
    expect(t.room.choices).toEqual([null, null]);
    expect(youView(t.room, 'm1')!.mine!.counters.vp).toBe(1);
    expect(youView(t.room, 'm1')!.mine!.before!.vp).toBe(0);
    expect(youView(t.room, a)!.mine!.counters.vp).toBe(0);
    expect(sharedView(t.room, t.ctx).game!.picks).toEqual({ round: 1, cards: [{ cardId: 'point', count: 1 }], pass: 1 });
  });

  it('選び直せる。前のラウンドから届いた選択は無視する', () => {
    const t = new Table();
    t.enter('はな');
    t.start();
    t.pick('m1', TAKE0);
    t.pick('m1', null);
    expect(t.room.choices[0]).toBeNull();
    const stale = choose(t.room, t.ctx, 'm1', t.room.gameNumber, 99, TAKE0);
    expect(stale.ok && stale.broadcast).toBe('self');
    expect(t.room.choices[0]).toBeNull();
  });

  it('払えないカードは選べない', () => {
    const def = makeDef({ cards: [card('rich', { cost: { counter: 'coin', amount: 5 } })] });
    const t = new Table(def);
    t.enter('はな');
    t.start();
    expect(t.pick('m1', TAKE0).ok).toBe(false);
    expect(t.pick('m1', { type: 'take', fieldIndex: 7 }).ok).toBe(false);
  });

  it('進行役が締め切ると、選んでいない人はパスになる', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    t.pick('m1', TAKE0);
    expect(closeRound(t.room, t.ctx, a, 1, 1).ok).toBe(false);
    expect(closeRound(t.room, t.ctx, 'm1', 1, 1).ok).toBe(true);
    expect(t.room.game!.round).toBe(2);
    expect(sharedView(t.room, t.ctx).game!.picks!.pass).toBe(1);
  });

  it('進行役がつながっていないあいだは、席についている人が締め切れる', () => {
    const t = new Table();
    const a = t.enter('はな');
    const watcher = t.enter('みるひと', false);
    t.start();
    t.online.delete('m1');
    expect(closeRound(t.room, t.ctx, watcher, 1, 1).ok).toBe(false);
    expect(closeRound(t.room, t.ctx, a, 1, 1).ok).toBe(true);
  });

  it('制限時間が過ぎると自動で締め切る', () => {
    const t = new Table(makeDef(), { timeLimit: 30 });
    t.enter('はな');
    t.start();
    expect(t.room.deadline).toBe(t.now + 30_000);
    t.now += 29_000;
    expect(tick(t.room, t.ctx)).toBeNull();
    t.now += 2_000;
    expect(tick(t.room, t.ctx)?.ok).toBe(true);
    expect(t.room.game!.round).toBe(2);
    expect(t.room.deadline).toBe(t.now + 30_000);
  });

  it('終わると結果が出て、同じ部屋でもう一度遊べる', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    for (let round = 1; round <= 3; round++) {
      t.pick('m1', TAKE0);
      t.pick(a, round === 1 ? TAKE0 : PASS);
    }
    expect(t.room.phase).toBe('ended');
    const game = sharedView(t.room, t.ctx).game!;
    expect(game.status).toBe('ended');
    expect(game.board!.map((b) => [b.name, b.rank, b.score])).toEqual([
      ['ホスト', 1, 3],
      ['はな', 2, 1],
    ]);
    expect(youView(t.room, a)!.mine!.rank).toEqual({ rank: 2, of: 2 });

    t.start();
    expect(t.room.phase).toBe('playing');
    expect(t.room.gameNumber).toBe(2);
    expect(t.room.game!.round).toBe(1);
    expect(youView(t.room, a)!.mine!.counters.vp).toBe(0);
  });

  it('進行役はゲームをやめて待合室にもどせる', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    expect(stop(t.room, t.ctx, a).ok).toBe(false);
    expect(stop(t.room, t.ctx, 'm1').ok).toBe(true);
    expect(t.room.phase).toBe('lobby');
    expect(t.room.game).toBeNull();
    expect(t.room.members.every((m) => m.seat === null)).toBe(true);
  });

  it('設定を変えられるのは進行役だけで、ゲームの途中は変えられない', () => {
    const t = new Table();
    const a = t.enter('はな');
    const next: RoomSettings = { timeLimit: 60, visibility: 'hidden', lateJoin: false };
    expect(updateSettings(t.room, t.ctx, a, next).ok).toBe(false);
    expect(updateSettings(t.room, t.ctx, 'm1', next).ok).toBe(true);
    expect(t.room.settings).toEqual(next);
    t.start();
    expect(updateSettings(t.room, t.ctx, 'm1', DEFAULT_SETTINGS).ok).toBe(false);
  });
});

describe('途中から来た人', () => {
  it('途中参加ありなら、次のラウンドから最初の持ち物で席につく', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    const late = t.enter('おくれ');
    expect(youView(t.room, late)).toMatchObject({ waitingFor: 'round', mine: null });
    expect(t.pick(late, TAKE0).ok).toBe(false);
    t.pick('m1', TAKE0);
    t.pick(a, TAKE0);
    expect(t.room.game!.round).toBe(2);
    expect(t.room.game!.players.map((p) => p.name)).toEqual(['ホスト', 'はな', 'おくれ']);
    const you = youView(t.room, late)!;
    expect(you.waitingFor).toBeNull();
    expect(you.mine).toMatchObject({ seat: 2, counters: { coin: 2, vp: 0 }, tableau: [] });
    expect(t.room.choices).toEqual([null, null, null]);
    expect(t.pick(late, TAKE0).ok).toBe(true);
  });

  it('途中参加なしなら、次のゲームから席につく', () => {
    const t = new Table(makeDef(), { lateJoin: false });
    const a = t.enter('はな');
    t.start();
    const late = t.enter('おくれ');
    expect(youView(t.room, late)!.waitingFor).toBe('game');
    for (let round = 1; round <= 3; round++) {
      t.pick('m1', PASS);
      t.pick(a, PASS);
    }
    expect(t.room.game!.players).toHaveLength(2);
    t.start();
    expect(t.room.game!.players.map((p) => p.name)).toEqual(['ホスト', 'はな', 'おくれ']);
  });

  it('ゲームの途中では、席についた人は見るだけに変えられない', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    expect(setPlay(t.room, t.ctx, a, false).ok).toBe(false);
  });
});

describe('ほかの人に見せる範囲', () => {
  function played(visibility: RoomSettings['visibility']): Table {
    const t = new Table(makeDef(), { visibility });
    const a = t.enter('はな');
    t.start();
    t.pick('m1', TAKE0);
    t.pick(a, PASS);
    return t;
  }

  it('ぜんぶ見える：全員の数値と場、順位表、全員の記録が届く', () => {
    const t = played('all');
    const game = sharedView(t.room, t.ctx).game!;
    expect(game.table![0]).toMatchObject({ name: 'ホスト', counters: { vp: 1 }, tableau: [{ cardId: 'point' }] });
    expect(game.board).toHaveLength(2);
    expect(game.log.some((line) => line.seat === 0)).toBe(true);
    expect(game.picks).not.toBeNull();
  });

  it('得点だけ見える：順位表は届くが、ほかの人の場は届かない', () => {
    const t = played('scores');
    const game = sharedView(t.room, t.ctx).game!;
    expect(game.table![0].counters).toBeUndefined();
    expect(game.table![0].tableau).toBeUndefined();
    expect(game.board!.map((b) => b.score)).toEqual([1, 0]);
    expect(game.log.every((line) => line.seat === undefined)).toBe(true);
    expect(youView(t.room, 'm1')!.mine!.log.length).toBeGreaterThan(0);
  });

  it('最後まで見えない：ゲーム中は順位も届かず、終わると全部届く', () => {
    const t = played('hidden');
    const during = sharedView(t.room, t.ctx).game!;
    expect(during.board).toBeNull();
    expect(during.picks).toBeNull();
    expect(during.table![0].counters).toBeUndefined();
    expect(youView(t.room, 'm1')!.mine!.rank).toBeNull();
    expect(youView(t.room, 'm1')!.mine!.counters.vp).toBe(1);

    closeRound(t.room, t.ctx, 'm1', 1, 2);
    closeRound(t.room, t.ctx, 'm1', 1, 3);
    const after = sharedView(t.room, t.ctx).game!;
    expect(after.status).toBe('ended');
    expect(after.board).toHaveLength(2);
    expect(after.table![0].counters).toBeDefined();
    expect(youView(t.room, 'm1')!.mine!.rank).toEqual({ rank: 1, of: 2 });
  });

  it('自分の選択は自分にだけ届く', () => {
    const t = new Table();
    const a = t.enter('はな');
    t.start();
    t.pick('m1', TAKE0);
    expect(youView(t.room, 'm1')!.mine!.choice).toEqual(TAKE0);
    expect(youView(t.room, a)!.mine!.choice).toBeNull();
    const shared = JSON.stringify(sharedView(t.room, t.ctx));
    expect(shared).not.toContain('fieldIndex');
    expect(shared).not.toContain('key-');
  });
});

describe('大人数', () => {
  function crowd(size: number): Table {
    const t = new Table(sampleVillage);
    for (let i = 2; i <= size; i++) t.enter(`ひと${i}`);
    return t;
  }

  it('200人で最後まで遊べる。全員の場は送らず、順位表は上位だけ', () => {
    const t = crowd(200);
    expect(sharedView(t.room, t.ctx).people).toHaveLength(ROOM_LIMITS.people);
    t.start();
    expect(t.room.game!.players).toHaveLength(200);

    // 1人が選んだだけでは、全員には人数だけを配る
    const one = t.pick('m1', PASS);
    expect(one.ok && one.broadcast).toBe('light');

    let guard = 0;
    while (t.room.phase === 'playing' && guard++ < 100) {
      const game = t.room.game!;
      t.room.members.forEach((m, i) => {
        if (m.seat === null || t.room.phase !== 'playing' || t.room.game!.round !== game.round) return;
        // 人によって選び方を変える。払えなければパス
        const want: Choice = { type: 'take', fieldIndex: i % game.field.length };
        const result = t.pick(m.id, want);
        if (!result.ok) t.pick(m.id, PASS);
      });
    }
    expect(t.room.phase).toBe('ended');

    const game = sharedView(t.room, t.ctx).game!;
    expect(game.table).toBeNull();
    expect(game.board).toHaveLength(ROOM_LIMITS.boardTop);
    expect(game.boardRest).toBe(190);
    expect(game.board![0].rank).toBe(1);
    expect(youView(t.room, 'm200')!.mine!.rank!.of).toBe(200);
    // 全員に配る部分が、人数に比べて小さいままであること
    expect(JSON.stringify(sharedView(t.room, t.ctx)).length).toBeLessThan(20_000);
  });

  it('部屋に入れる人数には上限がある', () => {
    const t = crowd(ROOM_LIMITS.members);
    const over = join(t.room, t.ctx, 'key-over', 'あふれ', false);
    expect(over.ok).toBe(false);
  });
});

describe('見える範囲の最初の設定', () => {
  it('ゲームの設計で決めた値から始まる。決めていなければ「ぜんぶ見える」', () => {
    expect(settingsFor(makeDef()).visibility).toBe('all');
    expect(settingsFor(makeDef({ visibility: 'hidden' })).visibility).toBe('hidden');
  });

  it('時間と途中参加は、渡した設定（前回の部屋の設定）を引き継ぐ', () => {
    const last: RoomSettings = { timeLimit: 60, visibility: 'hidden', lateJoin: false };
    expect(settingsFor(makeDef({ visibility: 'scores' }), last)).toEqual({ timeLimit: 60, visibility: 'scores', lateJoin: false });
    // 設計で決めていないゲームでは、前回の部屋の「見える範囲」は引き継がない
    expect(settingsFor(makeDef(), last).visibility).toBe('all');
  });

  it('部屋では、設計と違う設定に変えて遊べる', () => {
    const t = new Table(makeDef({ visibility: 'hidden' }), settingsFor(makeDef({ visibility: 'hidden' })));
    expect(t.room.settings.visibility).toBe('hidden');
    expect(updateSettings(t.room, t.ctx, 'm1', { ...t.room.settings, visibility: 'all' }).ok).toBe(true);
    expect(t.room.settings.visibility).toBe('all');
  });
});
