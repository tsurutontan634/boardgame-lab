import { describe, expect, it } from 'vitest';
import {
  MAX_ROUNDS,
  allChosen,
  choiceOptions,
  createGame,
  describeRules,
  resolveChoices,
  submitChoice,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { nextRandom } from '../src/engine/rng';
import { sampleVillage } from '../src/games/sample-village';

const PASS: Choice = { type: 'pass' };

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 10, effects: [], ...extra };
}

/** テスト用の小さな定義。場には毎ラウンド1枚だけ出る。 */
function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'test',
    name: 'テスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [card('a')],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 1 }, { type: 'resolve' }, { type: 'choose' }],
    end: { rounds: 3 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

/** 全員が同じ選択をして1ラウンド進める。 */
function everyone(def: GameDef, state: GameState, choice: Choice): GameState {
  let s = state;
  for (let i = 0; i < s.players.length; i++) s = submitChoice(def, s, i, choice);
  return resolveChoices(def, s);
}

const TAKE: Choice = { type: 'take', fieldIndex: 0 };

describe('ゲームの開始', () => {
  it('場を公開して、全員の選択を待つ', () => {
    const s = createGame(sampleVillage, ['A', 'B', 'C'], 1);
    expect(s.round).toBe(1);
    expect(s.field).toHaveLength(3);
    expect(s.awaiting).toBe('choices');
    expect(s.players.map((p) => p.counters)).toEqual([
      { coin: 2, point: 0 },
      { coin: 2, point: 0 },
      { coin: 2, point: 0 },
    ]);
  });

  it('同じ seed なら同じ展開になる', () => {
    const a = createGame(sampleVillage, ['A', 'B'], 42);
    const b = createGame(sampleVillage, ['A', 'B'], 42);
    expect(a).toEqual(b);
    const seeds = [1, 2, 3, 4, 5].map((seed) => createGame(sampleVillage, ['A', 'B'], seed).deck.join(','));
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });
});

describe('全員同時の選択', () => {
  it('コストを払えないカードは選べない', () => {
    const def = makeDef({ cards: [card('a', { cost: { counter: 'coin', amount: 2 } })] });
    const s = createGame(def, ['A'], 1);
    const options = choiceOptions(def, s, 0);
    expect(options[0].legal).toBe(false);
    expect(options[0].reason).toBe('コインが2足りない');
    expect(options[1]).toMatchObject({ choice: PASS, legal: true });
    expect(() => submitChoice(def, s, 0, TAKE)).toThrow();
  });

  it('全員がそろうまで進まない', () => {
    const def = makeDef();
    let s = createGame(def, ['A', 'B'], 1);
    s = submitChoice(def, s, 0, TAKE);
    expect(allChosen(s)).toBe(false);
    expect(() => resolveChoices(def, s)).toThrow();
    expect(s.round).toBe(1);
  });

  it('同じカードを複数人が選べる', () => {
    const def = makeDef();
    const s = everyone(def, createGame(def, ['A', 'B', 'C'], 1), TAKE);
    expect(s.players.map((p) => p.tableau.map((c) => c.cardId))).toEqual([['a'], ['a'], ['a']]);
  });

  it('パスの報酬とコストの支払い', () => {
    const def = makeDef({
      counters: [
        { id: 'coin', name: 'コイン', initial: 3 },
        { id: 'point', name: '得点', initial: 0 },
      ],
      cards: [card('a', { cost: { counter: 'coin', amount: 2 } })],
      phases: [{ type: 'reveal', count: 1 }, { type: 'choose', pass: { counter: 'coin', amount: 1 } }],
    });
    let s = createGame(def, ['A', 'B'], 1);
    s = submitChoice(def, s, 0, TAKE);
    s = submitChoice(def, s, 1, PASS);
    s = resolveChoices(def, s);
    expect(s.players[0].counters.coin).toBe(1);
    expect(s.players[1].counters.coin).toBe(4);
  });
});

describe('効果のタイミング', () => {
  const income = card('a', {
    effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 1 } } }],
  });

  it('公開→処理→選ぶ の順なら、選んだカードは次のラウンドから効く', () => {
    const def = makeDef({ cards: [income] });
    let s = everyone(def, createGame(def, ['A'], 1), TAKE);
    // 2ラウンド目の処理で、1ラウンド目に選んだ1枚が効く
    expect(s.round).toBe(2);
    expect(s.players[0].counters.coin).toBe(1);
    s = everyone(def, s, TAKE);
    // 3ラウンド目の処理で、2枚が効く
    expect(s.players[0].counters.coin).toBe(3);
  });

  it('公開→選ぶ→処理 の順なら、選んだラウンドのうちに効く', () => {
    const def = makeDef({
      cards: [income],
      phases: [{ type: 'reveal', count: 1 }, { type: 'choose' }, { type: 'resolve' }],
    });
    const s = everyone(def, createGame(def, ['A'], 1), TAKE);
    expect(s.round).toBe(2);
    expect(s.players[0].counters.coin).toBe(1);
  });

  it('「次に1回だけ」は1回しか効かない', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'onceNext', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 2 } } }],
        }),
      ],
      end: { rounds: 4 },
    });
    let s = everyone(def, createGame(def, ['A'], 1), TAKE);
    expect(s.players[0].counters.point).toBe(2);
    s = everyone(def, s, PASS);
    s = everyone(def, s, PASS);
    expect(s.players[0].counters.point).toBe(2);
  });

  it('「選んだとき」はその場で効く', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 3 } } }],
        }),
      ],
      phases: [{ type: 'reveal', count: 1 }, { type: 'choose' }],
    });
    let s = createGame(def, ['A'], 1);
    s = submitChoice(def, s, 0, TAKE);
    s = resolveChoices(def, s);
    expect(s.players[0].counters.coin).toBe(3);
  });

  it('交換は払えるときだけ起きる', () => {
    const def = makeDef({
      counters: [
        { id: 'coin', name: 'コイン', initial: 3 },
        { id: 'point', name: '得点', initial: 0 },
      ],
      cards: [
        card('a', {
          effects: [
            { when: 'everyRound', action: { type: 'convert', from: 'coin', fromAmount: 2, to: 'point', toAmount: 5 } },
          ],
        }),
      ],
      end: { rounds: 4 },
    });
    let s = everyone(def, createGame(def, ['A'], 1), TAKE);
    expect(s.players[0].counters).toEqual({ coin: 1, point: 5 });
    s = everyone(def, s, PASS);
    // コインが1しかないので交換できない
    expect(s.players[0].counters).toEqual({ coin: 1, point: 5 });
  });

  it('数値は0より小さくならない', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: -5 } } }],
        }),
      ],
    });
    const s = everyone(def, createGame(def, ['A'], 1), TAKE);
    expect(s.players[0].counters.coin).toBe(0);
  });
});

describe('ゲームの終了', () => {
  it('決めたラウンド数で終わり、順位がつく', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'perOwnCard', value: 2 } } }],
        }),
      ],
      end: { rounds: 2 },
    });
    let s = createGame(def, ['A', 'B', 'C'], 1);
    // 1ラウンド目：AとBが取る、Cはパス
    s = submitChoice(def, s, 0, TAKE);
    s = submitChoice(def, s, 1, TAKE);
    s = submitChoice(def, s, 2, PASS);
    s = resolveChoices(def, s);
    // 2ラウンド目：Aだけ取る
    s = submitChoice(def, s, 0, TAKE);
    s = submitChoice(def, s, 1, PASS);
    s = submitChoice(def, s, 2, PASS);
    s = resolveChoices(def, s);

    expect(s.status).toBe('ended');
    expect(s.endReason).toBe('2ラウンドが終わった');
    // A: 2枚×2点×2枚ぶん = 8、B: 1枚×2点 = 2、C: 0
    expect(s.players.map((p) => p.counters.point)).toEqual([8, 2, 0]);
    expect(s.ranking!.map((r) => [r.player, r.rank])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
  });

  it('同点は同じ順位になる', () => {
    const def = makeDef({ end: { rounds: 1 } });
    const s = everyone(def, createGame(def, ['A', 'B'], 1), PASS);
    expect(s.ranking!.map((r) => r.rank)).toEqual([1, 1]);
  });

  it('数値が届いたら終わる', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 5 } } }],
        }),
      ],
      end: { goals: [{ counter: 'point', value: 10 }] },
    });
    let s = everyone(def, createGame(def, ['A'], 1), TAKE);
    expect(s.status).toBe('playing');
    s = everyone(def, s, TAKE);
    expect(s.status).toBe('ended');
    expect(s.round).toBe(2);
  });

  it('山札が尽きたら終了する設定', () => {
    const def = makeDef({ cards: [card('a', { copies: 2 })], deck: { whenEmpty: 'end' }, end: { rounds: 10 } });
    let s = everyone(def, createGame(def, ['A'], 1), PASS);
    s = everyone(def, s, PASS);
    expect(s.status).toBe('ended');
    expect(s.endReason).toBe('山札が尽きた');
    // 2枚を使い切ったラウンドの終わりに、次に出すカードがないので、そこで終わる
    expect(s.round).toBe(2);
  });

  it('山札が尽きたら切り直す設定', () => {
    const def = makeDef({ cards: [card('a', { copies: 2 })], end: { rounds: 5 } });
    let s = createGame(def, ['A'], 1);
    for (let i = 0; i < 5; i++) s = everyone(def, s, PASS);
    expect(s.status).toBe('ended');
    expect(s.endReason).toBe('5ラウンドが終わった');
    expect(s.log.some((l) => l.text.includes('切り直した'))).toBe(true);
  });

  it('終了条件に届かない定義でも止まる', () => {
    const def = makeDef({
      phases: [{ type: 'resolve' }],
      end: { goals: [{ counter: 'point', value: 1 }] },
    });
    const s = createGame(def, ['A'], 1);
    expect(s.status).toBe('ended');
    expect(s.round).toBe(MAX_ROUNDS);
  });
});

describe('定義チェック', () => {
  it('サンプルゲームには指摘がない', () => {
    expect(validateDef(sampleVillage)).toEqual([]);
  });

  it('終了条件がないとエラーになる', () => {
    const issues = validateDef(makeDef({ end: {} }));
    expect(issues).toContainEqual(expect.objectContaining({ level: 'error', where: 'end' }));
  });

  it('定義されていない数値を使うとエラーになる', () => {
    const def = makeDef({
      cards: [
        card('a', {
          effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'gem', amount: { type: 'fixed', value: 1 } } }],
        }),
      ],
    });
    expect(validateDef(def)).toContainEqual(expect.objectContaining({ level: 'error', where: 'cards.a' }));
  });

  it('山札が先に尽きる食い違いを指摘する', () => {
    const def = makeDef({ cards: [card('a', { copies: 4 })], deck: { whenEmpty: 'end' }, end: { rounds: 10 } });
    const issue = validateDef(def).find((i) => i.where === 'deck');
    expect(issue?.message).toContain('4ラウンドで終了');
  });

  it('コストを払う手段がないことを指摘する', () => {
    const def = makeDef({ cards: [card('a', { cost: { counter: 'coin', amount: 1 } })] });
    expect(validateDef(def).some((i) => i.message.includes('得る手段がありません'))).toBe(true);
  });

  it('場を公開する前に選ぶ順番を指摘する', () => {
    const def = makeDef({ phases: [{ type: 'choose' }, { type: 'reveal', count: 1 }] });
    expect(validateDef(def).some((i) => i.message.includes('場が空のまま'))).toBe(true);
  });
});

describe('ルール文の生成', () => {
  it('定義からルール文ができる', () => {
    const text = describeRules(sampleVillage)
      .flatMap((s) => [s.heading, ...s.lines])
      .join('\n');
    expect(text).toContain('人数：2人以上（上限なし）。');
    expect(text).toContain('カード36枚（10種類）');
    expect(text).toContain('共通の山札から3枚めくって');
    expect(text).toContain('10ラウンドを終えたら終了する。');
    expect(text).toContain('得点が最も多い人の勝ち。同点ならコインが多い人。');
  });
});

describe('サンプルゲームの通しプレイ', () => {
  /** 選べるものからランダムに選んで最後まで遊ぶ。 */
  function playRandom(players: number, seed: number): GameState {
    const names = Array.from({ length: players }, (_, i) => `P${i + 1}`);
    let s = createGame(sampleVillage, names, seed);
    let rng = seed ^ 0x5bd1e995;
    let guard = 0;
    while (s.status === 'playing') {
      if (++guard > 100) throw new Error('終わらない');
      for (let i = 0; i < players; i++) {
        const legal = choiceOptions(sampleVillage, s, i).filter((o) => o.legal);
        const r = nextRandom(rng);
        rng = r.state;
        s = submitChoice(sampleVillage, s, i, legal[Math.floor(r.value * legal.length)].choice);
      }
      s = resolveChoices(sampleVillage, s);
    }
    return s;
  }

  it('どの seed でも10ラウンドで終わり、数値がマイナスにならない', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = playRandom(4, seed);
      expect(s.round).toBe(10);
      expect(s.ranking).toHaveLength(4);
      for (const p of s.players) {
        expect(p.counters.coin).toBeGreaterThanOrEqual(0);
        expect(p.counters.point).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('200人でも最後まで進む', () => {
    const s = playRandom(200, 7);
    expect(s.status).toBe('ended');
    expect(s.ranking).toHaveLength(200);
  });
});
