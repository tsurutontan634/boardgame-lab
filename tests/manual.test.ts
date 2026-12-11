import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  ADJUST_MAX,
  LIMITS,
  adjustCounter,
  createGame,
  describeAction,
  describeRevealed,
  describeRules,
  buildSheet,
  findInsights,
  parseGameDef,
  resolveChoices,
  simulate,
  submitChoice,
  usesManual,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { sampleVillage } from '../src/games/sample-village';
import { DEFAULT_SETTINGS, parseClientMessage } from '../src/online/protocol';
import { adjust, choose, createRoom, join, start, youView, type Ctx } from '../src/online/room';
import { GameCard } from '../src/ui/table/GameCard';
import { HandPanel } from '../src/ui/table/parts';

const PASS: Choice = { type: 'pass' };
const TAKE0: Choice = { type: 'take', fieldIndex: 0 };

const manual = (when: CardDef['effects'][number]['when'], text: string) => ({ when, action: { type: 'manual', text } }) as const;

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 30, effects: [manual('onAcquire', 'となりの人と握手したら得点+2')], ...extra };
}

function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'manual',
    name: '手で処理するテスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 2 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [card('a')],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 1 }, { type: 'resolve' }, { type: 'choose' }],
    end: { rounds: 3 },
    victory: { counter: 'point', tiebreak: 'coin' },
    ...overrides,
  };
}

/** 全員が同じ選択をして、1ラウンド進める。 */
function round(def: GameDef, state: GameState, choices: Choice[]): GameState {
  let s = state;
  choices.forEach((c, i) => (s = submitChoice(def, s, i, c)));
  return resolveChoices(def, s);
}

describe('文章で書いた効果（定義）', () => {
  it('読み込める。長すぎる文章は読み込まない', () => {
    const def = makeDef();
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.cards[0].effects[0].action).toEqual({ type: 'manual', text: 'となりの人と握手したら得点+2' });

    const long = makeDef({ cards: [card('a', { effects: [manual('onAcquire', 'あ'.repeat(LIMITS.manualText + 1))] })] });
    expect(parseGameDef(JSON.parse(JSON.stringify(long))).ok).toBe(false);
  });

  it('文章が空なら指摘する。文章があれば指摘しない', () => {
    const empty = makeDef({ cards: [card('a', { effects: [manual('onAcquire', '  ')] })] });
    expect(validateDef(empty).some((i) => i.level === 'error' && i.message.includes('文章で書く効果が空'))).toBe(true);
    expect(validateDef(makeDef()).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('コストに使う数値を得る部品がなくても、手で増やせるので指摘しない', () => {
    const base = {
      counters: [
        { id: 'coin', name: 'コイン', initial: 0 },
        { id: 'point', name: '得点', initial: 0 },
      ],
    };
    const paid = (effects: CardDef['effects']) => makeDef({ ...base, cards: [card('a', { cost: { counter: 'coin', amount: 1 }, effects })] });
    const auto = paid([{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } }]);
    expect(validateDef(auto).some((i) => i.message.includes('得る手段がありません'))).toBe(true);
    expect(validateDef(paid([manual('onAcquire', 'コインを1もらう')])).some((i) => i.message.includes('得る手段がありません'))).toBe(false);
  });

  it('ルール文には、文章と「手で」の目印、補足が入る', () => {
    const def = makeDef();
    expect(usesManual(def)).toBe(true);
    expect(usesManual(sampleVillage)).toBe(false);
    expect(describeAction(def, def.cards[0].effects[0].action)).toBe('となりの人と握手したら得点+2〔手で〕');
    const notes = describeRules(def).find((s) => s.heading === '補足')!.lines;
    expect(notes.some((l) => l.includes('〔手で〕と書かれた効果は、サイトは数えない'))).toBe(true);
    const plain = describeRules(sampleVillage).find((s) => s.heading === '補足')!.lines;
    expect(plain.some((l) => l.includes('手で'))).toBe(false);
  });
});

describe('文章で書いた効果（進行）', () => {
  it('効果が出ても数値は動かず、本人の「やること」に入る', () => {
    const def = makeDef();
    let s = createGame(def, ['A', 'B'], 1);
    s = round(def, s, [TAKE0, PASS]);
    expect(s.players[0].counters).toEqual({ coin: 2, point: 0 });
    expect(s.players[0].todo).toEqual([{ cardId: 'a', text: 'となりの人と握手したら得点+2', times: 1 }]);
    expect(s.players[1].todo ?? []).toEqual([]);
    expect(s.log.some((e) => e.player === 0 && e.text === 'a：となりの人と握手したら得点+2（手で処理する）')).toBe(true);
  });

  it('「やること」は、次に選び終えたところで新しくなる', () => {
    const def = makeDef({ end: { rounds: 5 } });
    let s = createGame(def, ['A'], 1);
    s = round(def, s, [TAKE0]);
    expect(s.players[0].todo).toHaveLength(1);
    s = round(def, s, [PASS]);
    expect(s.players[0].todo).toEqual([]);
  });

  it('同じ効果が何回も出たら、回数にまとめる', () => {
    const def = makeDef({
      cards: [card('a', { effects: [manual('everyRound', '好きな数値を1増やす')] })],
      end: { rounds: 5 },
    });
    let s = createGame(def, ['A'], 1);
    s = round(def, s, [TAKE0]);
    s = round(def, s, [TAKE0]);
    // 2枚持っているので、効果を処理するフェーズで2回出る
    expect(s.players[0].todo).toEqual([{ cardId: 'a', text: '好きな数値を1増やす', times: 2 }]);
  });

  it('効果の山から出たときの効果にも使える', () => {
    const def = makeDef({
      cards: [card('a', { effects: [manual('onReveal', '手を挙げたら得点+1')] })],
      deck: { whenEmpty: 'continue' },
      phases: [{ type: 'trigger', count: 2 }, { type: 'reveal', count: 1 }, { type: 'choose' }, { type: 'clear' }],
      end: { rounds: 4 },
    });
    let s = createGame(def, ['A', 'B'], 1);
    s = round(def, s, [TAKE0, PASS]);
    s = round(def, s, [TAKE0, PASS]);
    // 3ラウンド目：効果の山から「a」が2枚出る。Aは2回選んでいるので2回ぶん、Bは選んでいないので何もない
    expect(s.round).toBe(3);
    expect(s.players[0].todo).toEqual([{ cardId: 'a', text: '手を挙げたら得点+1', times: 2 }]);
    expect(s.players[1].todo ?? []).toEqual([]);
  });

  it('ゲーム終了時の効果は、終わったあとの「やること」に残る', () => {
    const def = makeDef({ cards: [card('a', { effects: [manual('gameEnd', 'いちばん年上なら得点+3')] })], end: { rounds: 1 } });
    const s = round(def, createGame(def, ['A'], 1), [TAKE0]);
    expect(s.status).toBe('ended');
    expect(s.players[0].todo).toEqual([{ cardId: 'a', text: 'いちばん年上なら得点+3', times: 1 }]);
  });
});

describe('数値を手で動かす', () => {
  const def = makeDef();

  it('増やす・減らす。0より小さくはならない', () => {
    const s0 = createGame(def, ['A', 'B'], 1);
    const s1 = adjustCounter(def, s0, 0, 'point', 2);
    expect(s1.players[0].counters.point).toBe(2);
    expect(s0.players[0].counters.point).toBe(0);
    const s2 = adjustCounter(def, s1, 0, 'coin', -5);
    expect(s2.players[0].counters.coin).toBe(0);
    // もう減らせないときは、何も変えない
    expect(adjustCounter(def, s2, 0, 'coin', -1)).toBe(s2);
  });

  it('ない数値、0、大きすぎる量、いない人は受け付けない', () => {
    const s = createGame(def, ['A'], 1);
    expect(adjustCounter(def, s, 0, 'nothing', 1)).toBe(s);
    expect(adjustCounter(def, s, 0, 'point', 0)).toBe(s);
    expect(adjustCounter(def, s, 0, 'point', 1.5)).toBe(s);
    expect(adjustCounter(def, s, 0, 'point', ADJUST_MAX + 1)).toBe(s);
    expect(adjustCounter(def, s, 3, 'point', 1)).toBe(s);
  });

  it('続けて動かしたぶんは、記録を1行にまとめる。差し引き0なら行を消す', () => {
    let s = createGame(def, ['A'], 1);
    const before = s.log.length;
    s = adjustCounter(def, s, 0, 'point', 1);
    s = adjustCounter(def, s, 0, 'point', 1);
    expect(s.log).toHaveLength(before + 1);
    expect(s.log.at(-1)!.text).toBe('手で動かした：得点 +2');
    s = adjustCounter(def, s, 0, 'coin', -1);
    expect(s.log.at(-1)!.text).toBe('手で動かした：コイン -1');
    s = adjustCounter(def, s, 0, 'coin', 1);
    expect(s.log).toHaveLength(before + 1);
  });

  it('ゲームが終わったあとに動かすと、順位を付け直す', () => {
    const one = makeDef({ end: { rounds: 1 } });
    let s = round(one, createGame(one, ['A', 'B'], 1), [PASS, PASS]);
    expect(s.status).toBe('ended');
    expect(s.ranking!.map((r) => r.rank)).toEqual([1, 1]);
    s = adjustCounter(one, s, 1, 'point', 3);
    expect(s.ranking!.map((r) => [r.player, r.rank, r.score])).toEqual([
      [1, 1, 3],
      [0, 2, 0],
    ]);
  });
});

describe('ボットのテスト', () => {
  it('文章で書いた効果は数えず、そのことを伝える。そのカードの強さは言わない', () => {
    const def = makeDef({
      cards: [
        card('a'),
        card('b', { effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } }] }),
      ],
      phases: [{ type: 'reveal', count: 2 }, { type: 'resolve' }, { type: 'choose' }],
      end: { rounds: 6 },
    });
    const findings = findInsights(def, simulate(def, { players: 3, games: 60, seed: 5 }));
    const note = findings.find((f) => f.code === 'manual-effects');
    expect(note?.level).toBe('note');
    expect(note?.detail).toContain('「a」');
    expect(findings.some((f) => f.cardId === 'a' && (f.code === 'card-ignored' || f.code === 'card-must-take'))).toBe(false);
    expect(findInsights(sampleVillage, simulate(sampleVillage, { players: 3, games: 30, seed: 1 })).some((f) => f.code === 'manual-effects')).toBe(false);
  });
});

describe('部屋', () => {
  function open(def: GameDef) {
    const room = createRoom({
      code: 'ABCDE',
      def,
      settings: DEFAULT_SETTINGS,
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays: true,
      now: 1000,
    });
    const online = new Set<string>(['m1']);
    const ctx: Ctx = { now: 1000, online };
    const guest = join(room, ctx, 'key-guest', 'ゲスト', true);
    if (!guest.ok) throw new Error(guest.error);
    online.add(guest.memberId);
    const started = start(room, ctx, 'm1', 1);
    if (!started.ok) throw new Error(started.error);
    return { room, ctx, guestId: guest.memberId };
  }

  it('届いた「数値を動かす」を読む。形がおかしければ捨てる', () => {
    expect(parseClientMessage('{"t":"adjust","counter":"point","delta":-1}')).toEqual({ t: 'adjust', counter: 'point', delta: -1 });
    expect(parseClientMessage('{"t":"adjust","counter":"point","delta":0}')).toBeNull();
    expect(parseClientMessage('{"t":"adjust","counter":"point","delta":1000}')).toBeNull();
    expect(parseClientMessage('{"t":"adjust","counter":5,"delta":1}')).toBeNull();
  });

  it('自分の数値だけを動かせる。やることは本人にだけ届く', () => {
    const { room, ctx, guestId } = open(makeDef());
    choose(room, ctx, 'm1', room.gameNumber, room.game!.round, TAKE0);
    choose(room, ctx, guestId, room.gameNumber, 1, PASS);
    expect(youView(room, 'm1')!.mine!.todo).toEqual([{ cardId: 'a', text: 'となりの人と握手したら得点+2', times: 1 }]);
    expect(youView(room, guestId)!.mine!.todo).toEqual([]);

    const result = adjust(room, ctx, 'm1', 'point', 2);
    expect(result).toMatchObject({ ok: true, broadcast: 'full', save: ['game'] });
    expect(youView(room, 'm1')!.mine!.counters.point).toBe(2);
    expect(youView(room, guestId)!.mine!.counters.point).toBe(0);
    // 動かせなかったときは、保存も全体への連絡もしない
    expect(adjust(room, ctx, guestId, 'point', -1)).toEqual({ ok: true, broadcast: 'self', save: [] });
    expect(adjust(room, ctx, 'nobody', 'point', 1).ok).toBe(false);
  });

  it('文章で書いた効果のないゲームでは、動かせない', () => {
    const auto = makeDef({
      cards: [card('a', { effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } }] })],
    });
    const { room, ctx } = open(auto);
    const result = adjust(room, ctx, 'm1', 'point', 5);
    expect(result.ok).toBe(false);
    expect(room.game!.players[0].counters.point).toBe(0);
  });
});

describe('画面と紙', () => {
  it('カードには、手の印と文章が出る', () => {
    const def = makeDef();
    const html = renderToStaticMarkup(createElement(GameCard, { def, card: def.cards[0] }));
    expect(html).toContain('manual-text');
    expect(html).toContain('となりの人と握手したら得点+2');
  });

  it('やることと、数値を動かすボタンを出す', () => {
    const def = makeDef();
    const html = renderToStaticMarkup(
      createElement(HandPanel, {
        def,
        name: 'A',
        seat: 0,
        counters: { coin: 0, point: 3 },
        todo: [{ cardId: 'a', text: 'となりの人と握手したら得点+2', times: 2 }],
        onAdjust: () => {},
      }),
    );
    expect(html).toContain('手で処理する効果');
    expect(html).toContain('「a」');
    expect(html).toContain('×2');
    expect(html).toContain('aria-label="得点を1増やす"');
    // 0の数値は、これ以上減らせない
    expect(html).toMatch(/aria-label="コインを1減らす"[^>]*disabled/);
    expect(html).not.toMatch(/aria-label="得点を1減らす"[^>]*disabled/);
  });

  it('紙で遊ぶときは、文章だけを出す（どの効果も手で処理するので、目印は付けない）', () => {
    const def = makeDef({
      cards: [card('a', { effects: [manual('onReveal', '手を挙げたら得点+1')] })],
      deck: { whenEmpty: 'continue' },
      phases: [{ type: 'trigger', count: 2 }, { type: 'reveal', count: 1 }, { type: 'choose' }, { type: 'clear' }],
    });
    expect(describeRevealed(def, ['a'])[0].effects).toEqual(['手を挙げたら得点+1']);
    expect(buildSheet(def).cards[0].effects).toEqual([{ when: '効果の山から出たとき', text: '手を挙げたら得点+1' }]);
  });
});
