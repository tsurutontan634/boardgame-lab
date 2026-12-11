import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  BOTS,
  DEFAULT_STACK,
  applyChoicesInPlace,
  botChoose,
  createGame,
  describePhase,
  describeRules,
  findInsights,
  parseGameDef,
  resolveChoices,
  revealCount,
  simulate,
  submitChoice,
  triggerTimes,
  upgradeState,
  usesEffectPile,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
  type StackRule,
} from '../src/engine';
import { nextRandom } from '../src/engine/rng';
import { games } from '../src/games';
import { sampleTwoPiles } from '../src/games/sample-two-piles';
import { sampleVillage } from '../src/games/sample-village';
import { DEFAULT_SETTINGS } from '../src/online/protocol';
import { createRoom, join, sharedView, start } from '../src/online/room';
import { EditorPage } from '../src/ui/editor/EditorPage';
import { EffectRow, Piles } from '../src/ui/table/parts';

const PASS: Choice = { type: 'pass' };
const TAKE: Choice = { type: 'take', fieldIndex: 0 };

const onReveal = (value: number) =>
  ({ when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value } } }) as const;

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 20, effects: [onReveal(1)], ...extra };
}

/** カードは「a」だけ。毎ラウンド、効果の山から2枚めくり、場に2枚出す。 */
function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'two',
    name: 'ふたつの山のテスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [card('a')],
    deck: { whenEmpty: 'continue' },
    phases: [{ type: 'trigger', count: 2 }, { type: 'reveal', count: 2 }, { type: 'choose' }, { type: 'clear' }],
    end: { rounds: 5 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

/** 1人ずつ決めた選択で1ラウンド進める。 */
function play(def: GameDef, state: GameState, choices: Choice[]): GameState {
  let s = state;
  choices.forEach((choice, i) => (s = submitChoice(def, s, i, choice)));
  return resolveChoices(def, s);
}

const points = (s: GameState) => s.players.map((p) => p.counters.point);

/** どの山にあるかを問わず、カードの総数。 */
const cardTotal = (s: GameState) =>
  s.deck.length +
  s.field.length +
  s.upcoming.length +
  s.discard.length +
  s.effectDeck.length +
  s.effectField.length +
  s.effectDiscard.length;

describe('効果の山のあるゲームの進み方', () => {
  it('1ラウンド目は、効果の山が空なので何も起きず、選ぶ山から場が出る', () => {
    const def = makeDef();
    const s = createGame(def, ['A', 'B'], 1);
    expect(usesEffectPile(def)).toBe(true);
    expect(s.effectField).toEqual([]);
    expect(s.field).toHaveLength(2);
    expect(s.deck).toHaveLength(18);
    expect(s.awaiting).toBe('choices');
    expect(s.log.some((l) => l.text === '効果の山には、まだめくれるカードがない')).toBe(true);
  });

  it('場に出たカードは、選ばれても選ばれなくても、効果の山の捨て札へ行く', () => {
    const def = makeDef({ phases: [{ type: 'trigger', count: 2 }, { type: 'reveal', count: 3 }, { type: 'choose' }, { type: 'clear' }] });
    let s = createGame(def, ['A', 'B'], 1);
    s = play(def, s, [TAKE, PASS]);
    // 選んだ人には記録が残り、カードそのものは山を回る
    expect(s.players[0].tableau.map((c) => c.cardId)).toEqual(['a']);
    expect(s.players[1].tableau).toEqual([]);
    expect(s.discard).toEqual([]);
    // 2ラウンド目：1ラウンド目の3枚が効果の山になり、そこから2枚めくられた
    expect(s.round).toBe(2);
    expect(s.effectField).toHaveLength(2);
    expect(s.effectDeck).toHaveLength(1);
    expect(s.log.some((l) => l.text === '効果の山が尽きたので、効果の山の捨て札を切り直した')).toBe(true);
    expect(cardTotal(s)).toBe(20);
  });

  it('めくられたカードの効果は、そのカードを選んでいた人だけが得る', () => {
    const def = makeDef({ phases: [{ type: 'trigger', count: 1 }, { type: 'reveal', count: 2 }, { type: 'choose' }, { type: 'clear' }] });
    let s = createGame(def, ['A', 'B'], 1);
    s = play(def, s, [TAKE, PASS]);
    expect(points(s)).toEqual([1, 0]);
  });

  it('「効果の山から出たとき」以外の効果は、効果の山から出ても起きない', () => {
    const def = makeDef({
      cards: [card('a', { effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 5 } } }] })],
    });
    let s = createGame(def, ['A'], 1);
    s = play(def, s, [TAKE]);
    expect(points(s)).toEqual([5]);
    s = play(def, s, [PASS]);
    expect(points(s)).toEqual([5]);
  });

  it('カードの総数は、最後まで変わらない', () => {
    let s = createGame(sampleTwoPiles, ['A', 'B', 'C'], 7);
    const total = cardTotal(s);
    expect(total).toBe(36);
    let rng = 99;
    while (s.status === 'playing') {
      const choices = s.players.map(() => {
        const next = nextRandom(rng);
        rng = next.state;
        return { type: 'take', fieldIndex: Math.floor(next.value * s.field.length) } as Choice;
      });
      s = play(sampleTwoPiles, s, choices);
      expect(cardTotal(s)).toBe(total);
      expect(s.discard).toEqual([]);
    }
    // 誰かが目標に届くか、選ぶ山がなくなる12ラウンド目までに終わる
    expect(s.round).toBeLessThanOrEqual(12);
  });
});

describe('同じカードを何度も選んだときの効果の回数', () => {
  it('triggerTimes：1枚出たとき', () => {
    // 選んでいない人には出ない
    for (const rule of ['single', 'match', 'multiply'] as StackRule[]) expect(triggerTimes(rule, 0, 1)).toBe(0);
    // 2回選んでいる人に、1枚目が出た
    expect(triggerTimes('single', 2, 1)).toBe(1);
    expect(triggerTimes('match', 2, 1)).toBe(1);
    expect(triggerTimes('multiply', 2, 1)).toBe(2);
  });

  it('triggerTimes：同じカードの2枚目が出たとき', () => {
    // 1回しか選んでいない人
    expect(triggerTimes('single', 1, 2)).toBe(1);
    expect(triggerTimes('match', 1, 2)).toBe(0);
    expect(triggerTimes('multiply', 1, 2)).toBe(1);
    // 2回選んでいる人
    expect(triggerTimes('match', 2, 2)).toBe(1);
  });

  /**
   * A は2回、B は1回、C は一度も選ばない。
   * 2ラウンド目と3ラウンド目に、効果の山から同じカードが2枚ずつ出る。
   */
  function pointsAfter(stack: StackRule | undefined): number[] {
    const def = makeDef({
      phases: [
        stack ? { type: 'trigger', count: 2, stack } : { type: 'trigger', count: 2 },
        { type: 'reveal', count: 2 },
        { type: 'choose' },
        { type: 'clear' },
      ],
    });
    let s = createGame(def, ['A', 'B', 'C'], 1);
    s = play(def, s, [TAKE, TAKE, PASS]);
    s = play(def, s, [TAKE, PASS, PASS]);
    expect(s.round).toBe(3);
    expect(s.effectField).toEqual(['a', 'a']);
    return points(s);
  }

  it('自分が選んだ回数まで（match）：2枚出たら、2回選んだ人は2回、1回の人は1回', () => {
    expect(pointsAfter('match')).toEqual([3, 2, 0]);
  });

  it('出た1枚につき1回（single）：選んだ回数は関係ない', () => {
    expect(pointsAfter('single')).toEqual([4, 4, 0]);
  });

  it('選んだ回数ぶん（multiply）：2回選んだ人は、1枚につき2回', () => {
    expect(pointsAfter('multiply')).toEqual([6, 4, 0]);
  });

  it('決めていなければ match と同じ', () => {
    expect(DEFAULT_STACK).toBe('match');
    expect(pointsAfter(undefined)).toEqual(pointsAfter('match'));
  });
});

describe('めくる枚数が増えていく', () => {
  it('ラウンドごとに増え、上限で止まる', () => {
    const grow = { count: 1, grow: 1 };
    expect([1, 2, 3, 10].map((r) => revealCount(grow, r))).toEqual([1, 2, 3, 10]);
    expect([1, 2, 3, 10].map((r) => revealCount({ ...grow, max: 3 }, r))).toEqual([1, 2, 3, 3]);
    expect([1, 2, 5].map((r) => revealCount({ count: 2, grow: 3 }, r))).toEqual([2, 5, 14]);
    expect(revealCount({ count: 3 }, 9)).toBe(3);
    // 上限を決めていなくても、40枚で止める
    expect(revealCount({ count: 12, grow: 12 }, 50)).toBe(40);
  });

  it('場に出る枚数も増やせる', () => {
    const def = makeDef({
      deck: { whenEmpty: 'reshuffle' },
      phases: [{ type: 'reveal', count: 1, grow: 1, max: 3 }, { type: 'choose' }],
    });
    let s = createGame(def, ['A'], 1);
    const sizes = [s.field.length];
    for (let i = 0; i < 4; i++) {
      s = play(def, s, [PASS]);
      sizes.push(s.field.length);
    }
    expect(sizes).toEqual([1, 2, 3, 3, 3]);
  });

  it('効果の山からめくる枚数が増える', () => {
    const def = makeDef({
      phases: [{ type: 'trigger', count: 1, grow: 1 }, { type: 'reveal', count: 4 }, { type: 'choose' }, { type: 'clear' }],
    });
    let s = createGame(def, ['A'], 1);
    const sizes = [s.effectField.length];
    for (let i = 0; i < 3; i++) {
      s = play(def, s, [PASS]);
      sizes.push(s.effectField.length);
    }
    expect(sizes).toEqual([0, 2, 3, 4]);
  });
});

describe('山がなくなったとき', () => {
  it('切り直さずに続ける：出せるぶんだけ出し、場が空なら全員パスで進む', () => {
    const def = makeDef({
      cards: [card('a', { copies: 3, effects: [] })],
      deck: { whenEmpty: 'continue' },
      phases: [{ type: 'reveal', count: 2 }, { type: 'choose', pass: { counter: 'coin', amount: 1 } }],
      end: { rounds: 5 },
    });
    let s = createGame(def, ['A', 'B'], 1);
    expect(s.field).toHaveLength(2);
    s = play(def, s, [PASS, PASS]);
    // 2ラウンド目：残りは1枚だけ
    expect(s.round).toBe(2);
    expect(s.field).toHaveLength(1);
    s = play(def, s, [PASS, PASS]);
    // 3〜5ラウンド目は場が空。誰も操作しなくても、パスしたことになって最後まで進む
    expect(s.status).toBe('ended');
    expect(s.round).toBe(5);
    expect(s.players.map((p) => p.counters.coin)).toEqual([5, 5]);
    expect(s.log.filter((l) => l.text.startsWith('場にカードがないので、全員パス'))).toHaveLength(3);
    expect(s.log.some((l) => l.text.includes('切り直した'))).toBe(false);
  });

  it('選ぶ山が尽きたら終了する設定', () => {
    const def = makeDef({ cards: [card('a', { copies: 5 })], deck: { whenEmpty: 'end' } });
    let s = createGame(def, ['A'], 1);
    s = play(def, s, [PASS]);
    s = play(def, s, [PASS]);
    expect(s.status).toBe('ended');
    expect(s.endReason).toBe('選ぶ山が尽きた');
    expect(s.endCode).toBe('deck');
  });

  it('選ぶ山が尽きても、効果の山は回り続ける', () => {
    const def = makeDef({ cards: [card('a', { copies: 2 })], end: { rounds: 4 } });
    let s = createGame(def, ['A'], 1);
    s = play(def, s, [TAKE]);
    // 2ラウンド目からは場が空なので、自動で最後まで進む。効果は 2〜4 ラウンド目に2枚ずつ出る
    expect(s.status).toBe('ended');
    expect(points(s)).toEqual([3]);
  });

  it('効果の山を使わないゲームでは、片づけたカードはふつうの捨て札へ行く', () => {
    const def = makeDef({
      cards: [card('a', { effects: [] })],
      deck: { whenEmpty: 'reshuffle' },
      phases: [{ type: 'reveal', count: 2 }, { type: 'choose' }, { type: 'clear' }],
    });
    let s = createGame(def, ['A'], 1);
    s = play(def, s, [PASS]);
    expect(s.discard).toHaveLength(2);
    expect(s.effectDiscard).toEqual([]);
  });
});

describe('前の形で保存された途中のゲーム', () => {
  it('upgradeState は、足りない山を空で補う', () => {
    const s = createGame(sampleVillage, ['A', 'B'], 3);
    const old = JSON.parse(JSON.stringify(s)) as Record<string, unknown>;
    delete old.effectDeck;
    delete old.effectField;
    delete old.effectDiscard;
    const upgraded = upgradeState(old as unknown as GameState);
    expect(upgraded.effectDeck).toEqual([]);
    expect(upgraded.effectField).toEqual([]);
    expect(upgraded.effectDiscard).toEqual([]);
    // 補ったあとは、そのまま続きを遊べる
    const next = play(sampleVillage, upgraded, [PASS, PASS]);
    expect(next.round).toBe(2);
  });
});

describe('定義の読み込みとチェック', () => {
  it('見本「ふたつの山」には指摘がなく、読み直しても同じ', () => {
    expect(validateDef(sampleTwoPiles)).toEqual([]);
    const parsed = parseGameDef(JSON.parse(JSON.stringify(sampleTwoPiles)));
    expect(parsed).toEqual({ ok: true, def: sampleTwoPiles });
    expect(games.map((g) => g.id)).toContain('sample-two-piles');
  });

  it('知らない重ね方や山の設定は読まない', () => {
    const bad = JSON.parse(JSON.stringify(sampleTwoPiles));
    bad.phases[0].stack = 'triple';
    expect(parseGameDef(bad).ok).toBe(false);
    const badDeck = JSON.parse(JSON.stringify(sampleTwoPiles));
    badDeck.deck.whenEmpty = 'burn';
    expect(parseGameDef(badDeck).ok).toBe(false);
  });

  it('効果の山をめくるのに、出たときの効果がなければ注意する', () => {
    const issues = validateDef(makeDef({ cards: [card('a', { effects: [] })] }));
    expect(issues.some((i) => i.level === 'warning' && i.message.includes('めくっても何も起きません'))).toBe(true);
  });

  it('出たときの効果があるのに、効果の山をめくらなければ注意する', () => {
    const issues = validateDef(makeDef({ deck: { whenEmpty: 'reshuffle' }, phases: [{ type: 'reveal', count: 2 }, { type: 'choose' }] }));
    expect(issues.some((i) => i.level === 'warning' && i.message.includes('この効果は一度も出ません'))).toBe(true);
  });

  it('効果の山を使うゲームで「切り直す」のままなら注意する', () => {
    const issues = validateDef(makeDef({ deck: { whenEmpty: 'reshuffle' } }));
    expect(issues.some((i) => i.where === 'deck' && i.message.includes('選ぶ山を切り直せません'))).toBe(true);
  });

  it('選ぶ山が足りなくなるラウンドを指摘する（増えていく枚数も数える）', () => {
    // 1+2+3+4 = 10枚で4ラウンドぶん。5ラウンド目に足りなくなる
    const def = makeDef({
      cards: [card('a', { copies: 12 })],
      phases: [{ type: 'trigger', count: 1 }, { type: 'reveal', count: 1, grow: 1 }, { type: 'choose' }, { type: 'clear' }],
      end: { rounds: 6 },
    });
    const issues = validateDef(def);
    expect(issues.some((i) => i.where === 'deck' && i.message.includes('選ぶ山（12枚）は5ラウンド目で足りなくなります'))).toBe(true);
    expect(validateDef({ ...def, end: { rounds: 4 } }).some((i) => i.where === 'deck')).toBe(false);
  });

  it('めくる枚数の決め方がおかしければエラーにする', () => {
    const errors = (phase: GameDef['phases'][number]) =>
      validateDef(makeDef({ phases: [phase, { type: 'reveal', count: 2 }, { type: 'choose' }, { type: 'clear' }] })).filter(
        (i) => i.level === 'error',
      );
    expect(errors({ type: 'trigger', count: 0 })).not.toEqual([]);
    expect(errors({ type: 'trigger', count: 3, grow: 1, max: 2 })).not.toEqual([]);
    expect(errors({ type: 'trigger', count: 1, grow: 1, max: 41 })).not.toEqual([]);
    expect(errors({ type: 'trigger', count: 1, grow: 1, max: 40 })).toEqual([]);
  });
});

describe('ルール文', () => {
  it('ふたつの山のことばで書く', () => {
    const text = describeRules(sampleTwoPiles)
      .flatMap((s) => s.lines)
      .join('\n');
    expect(text).toContain('全員共通の「選ぶ山」にする');
    expect(text).toContain('効果の山からラウンドの数と同じ枚数');
    // 見本は、次のラウンドに出るカードも先に見せる
    expect(text).toContain('選ぶ山から3枚めくって並べる');
    expect(text).toContain('次のラウンドに出すカードを選ぶ山からめくり、場のうしろに見せておく');
    expect(text).toContain('終わり方（終了フラグ）は3つ');
    expect(text).toContain('すべて効果の山の捨て札に置く');
    expect(text).toContain('効果の山が尽きたら、効果の山の捨て札を切り直して');
    expect(text).toContain('場にカードが1枚もないときは、全員がパスしたものとして先へ進む');
  });

  it('重ね方ごとに説明が変わる', () => {
    const def = makeDef();
    const texts = (['single', 'match', 'multiply'] as StackRule[]).map((stack) => describePhase(def, { type: 'trigger', count: 1, stack }));
    expect(new Set(texts).size).toBe(3);
    expect(texts[1]).toContain('自分が選んだ回数まで');
  });

  it('効果の山を使わないゲームの文は、前と変わらない', () => {
    const text = describeRules(sampleVillage)
      .flatMap((s) => s.lines)
      .join('\n');
    expect(text).toContain('共通の山札から3枚めくって場に並べる');
    expect(text).not.toContain('効果の山');
    expect(text).not.toContain('選ぶ山');
  });
});

describe('ボットと自動テスト', () => {
  it('どのボットでも、見本を最後まで遊べる', () => {
    for (const bot of BOTS) {
      const s = createGame(sampleTwoPiles, ['A', 'B', 'C'], 11);
      let rng = 5;
      while (s.status === 'playing') {
        const choices: Choice[] = [];
        for (let i = 0; i < s.players.length; i++) {
          const picked = botChoose(sampleTwoPiles, s, i, bot.kind, rng);
          choices.push(picked.choice);
          rng = picked.rng;
        }
        applyChoicesInPlace(sampleTwoPiles, s, choices);
      }
      // 誰かが目標に届くか、選ぶ山（36枚）がなくなる12ラウンド目までに終わる
      expect(s.round).toBeLessThanOrEqual(12);
      expect(['counter', 'deck']).toContain(s.endCode);
      for (const p of s.players) for (const v of Object.values(p.counters)) expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it('同じ seed なら同じ結果になり、得点の幅についての所見が出る', () => {
    const options = { players: 4, games: 120, seed: 3 };
    const a = simulate(sampleTwoPiles, options);
    const b = simulate(sampleTwoPiles, options);
    expect(a).toEqual(b);
    expect(a.endCodes.limit).toBe(0);
    // 見本の終わり方は3つ：得点の目標、コインの目標、選ぶ山がなくなる
    expect(a.endCodes.counter + a.endCodes.deck).toBe(a.games);
    expect(a.endGoals).toHaveLength(2);
    expect(a.endGoals[0] + a.endGoals[1]).toBe(a.endCodes.counter);
    const codes = findInsights(sampleTwoPiles, a).map((f) => f.code);
    expect(codes.some((c) => c === 'spread' || c === 'spread-wide' || c === 'spread-narrow')).toBe(true);
  });

  it('誰が遊んでも同じ得点になるゲームは、幅がせまいと指摘する', () => {
    // 取っても3点、パスしても3点
    const def = makeDef({
      cards: [card('a', { effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 3 } } }] })],
      deck: { whenEmpty: 'reshuffle' },
      phases: [{ type: 'reveal', count: 2 }, { type: 'choose', pass: { counter: 'point', amount: 3 } }],
      end: { rounds: 6 },
    });
    const report = simulate(def, { players: 4, games: 120, seed: 1 });
    const codes = findInsights(def, report).map((f) => f.code);
    expect(codes).toContain('spread-narrow');
  });
});

describe('部屋と画面', () => {
  it('部屋の全員に、効果の山の様子が届く', () => {
    const room = createRoom({
      code: 'ABCDE',
      def: sampleTwoPiles,
      settings: DEFAULT_SETTINGS,
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays: true,
      now: 1000,
    });
    const ctx = { now: 1000, online: new Set(['m1']) };
    const guest = join(room, ctx, 'key-guest', 'はな', true);
    if (!guest.ok) throw new Error(guest.error);
    ctx.online.add(guest.memberId);
    expect(start(room, ctx, 'm1', 1).ok).toBe(true);
    expect(sharedView(room, ctx).game?.effect).toEqual({ field: [], deck: 0, discard: 0 });

    const village = createRoom({
      code: 'ABCDF',
      def: sampleVillage,
      settings: DEFAULT_SETTINGS,
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays: true,
      now: 1000,
    });
    const other = join(village, ctx, 'key-guest', 'はな', true);
    if (!other.ok) throw new Error(other.error);
    expect(start(village, ctx, 'm1', 1).ok).toBe(true);
    expect(sharedView(village, ctx).game?.effect).toBeNull();
  });

  it('山は「選ぶ山」「効果の山」「効果の捨て札」と表示する', () => {
    const html = renderToStaticMarkup(
      createElement(Piles, { def: sampleTwoPiles, deck: 30, discard: 0, effect: { deck: 4, discard: 2 } }),
    );
    for (const label of ['選ぶ山', '効果の山', '効果の捨て札']) expect(html).toContain(label);
    const plain = renderToStaticMarkup(createElement(Piles, { def: sampleVillage, deck: 30, discard: 3, effect: null }));
    expect(plain).not.toContain('効果の山');
  });

  it('出たカードごとに、自分に効果が出たかどうかを示す', () => {
    const tableau = [
      { uid: 1, cardId: 'field', acquiredRound: 1, onceDone: false },
      { uid: 2, cardId: 'field', acquiredRound: 2, onceDone: false },
    ];
    const html = renderToStaticMarkup(
      createElement(EffectRow, { def: sampleTwoPiles, cards: ['field', 'field', 'market'], tableau, who: 'あなた' }),
    );
    // 同じカードはまとめて1枚で示し、何回効果が出たかを添える
    expect(html.match(/あなたに効果/g)).toHaveLength(1);
    expect(html).toContain('あなたに効果 ×2');
    expect(html).toContain('選んでいない');
    const empty = renderToStaticMarkup(createElement(EffectRow, { def: sampleTwoPiles, cards: [] }));
    expect(empty).toContain('effect-row-empty');
  });

  it('エディタに、効果の山のブロックと重ね方の選択が出る', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def: sampleTwoPiles }));
    expect(html).toContain('効果の山をめくる');
    expect(html).toContain('場を片づける');
    expect(html).toContain('同じカードを何度も選んだ人は');
    expect(html).toContain('ラウンドが進むごとに、めくる枚数を増やす');
    expect(html).toContain('選ぶ山がなくなったとき');
    expect(html).not.toContain('捨て札を切り直して、新しい山札にする');
    expect(html).toContain('指摘はありません');
  });
});
