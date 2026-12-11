// 終わり方（終了フラグ）を重ねる、次のラウンドに出るカードを先に見せる、1人で遊ぶ、小さめのシート。

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  SHEET_SMALL_ROUNDS,
  applyChoicesInPlace,
  buildSheet,
  createGame,
  createTable,
  describeEndFlags,
  describePhase,
  describeRules,
  endsWhenDeckEmpty,
  findInsights,
  longestGame,
  parseGameDef,
  replayTable,
  resolveChoices,
  simulate,
  stepTable,
  submitChoice,
  upgradeDef,
  upgradeState,
  usesPreview,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { sampleTwoPiles } from '../src/games/sample-two-piles';
import { sampleVillage } from '../src/games/sample-village';
import { DEFAULT_SETTINGS } from '../src/online/protocol';
import { createRoom, sharedView, start, type Ctx } from '../src/online/room';
import { EditorPage } from '../src/ui/editor/EditorPage';
import { PaperHost } from '../src/ui/paper/PaperHost';
import { SheetPage } from '../src/ui/paper/SheetPage';
import { UpcomingRow } from '../src/ui/table/parts';

const PASS: Choice = { type: 'pass' };
const TAKE0: Choice = { type: 'take', fieldIndex: 0 };

const gain = (counter: string, value: number, when: CardDef['effects'][number]['when'] = 'onAcquire') =>
  ({ when, action: { type: 'gain', counter, amount: { type: 'fixed', value } } }) as const;

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 30, effects: [gain('point', 3)], ...extra };
}

function makeDef(overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'flags',
    name: '終わり方のテスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [card('a')],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 2 }, { type: 'choose' }],
    end: { rounds: 20 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

/** 全員が choices のとおりに選んで、1ラウンド進める。 */
function round(def: GameDef, state: GameState, choices: Choice[]): GameState {
  let s = state;
  choices.forEach((c, i) => (s = submitChoice(def, s, i, c)));
  return resolveChoices(def, s);
}

function lines(def: GameDef): string {
  return describeRules(def)
    .flatMap((s) => s.lines)
    .join('\n');
}

// ---------------------------------------------------------------------------

describe('終わり方（終了フラグ）：定義', () => {
  it('目標をいくつも持てる。前の版の形（1つだけ）で保存したものも読める', () => {
    const def = makeDef({ end: { goals: [{ counter: 'point', value: 9 }, { counter: 'coin', value: 5 }] } });
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.end).toEqual({ goals: [{ counter: 'point', value: 9 }, { counter: 'coin', value: 5 }] });

    const old = { ...JSON.parse(JSON.stringify(makeDef())), end: { rounds: 8, counterReaches: { counter: 'point', value: 20 } } };
    const read = parseGameDef(old);
    expect(read.ok && read.def.end).toEqual({ rounds: 8, goals: [{ counter: 'point', value: 20 }] });
  });

  it('進行中の部屋が持っている前の形の定義は、そのまま直して使う', () => {
    const stored = { ...makeDef(), end: { counterReaches: { counter: 'point', value: 6 } } } as unknown as GameDef;
    const def = upgradeDef(stored);
    expect(def.end).toEqual({ goals: [{ counter: 'point', value: 6 }] });
    expect(upgradeDef(def).end).toEqual({ goals: [{ counter: 'point', value: 6 }] });
  });

  it('山札がなくなったら終わる設定だけでも、終わり方として認める', () => {
    const def = makeDef({ deck: { whenEmpty: 'end' }, end: {} });
    expect(endsWhenDeckEmpty(def)).toBe(true);
    expect(validateDef(def)).toEqual([]);
    // 場を公開しないゲームでは山札が減らないので、終わり方にならない
    const still = makeDef({ deck: { whenEmpty: 'end' }, end: {}, phases: [{ type: 'choose' }] });
    expect(endsWhenDeckEmpty(still)).toBe(false);
    expect(validateDef(still).some((i) => i.level === 'error' && i.where === 'end')).toBe(true);
  });

  it('目標のおかしなところを指摘する', () => {
    const messages = (def: GameDef) => validateDef(def).map((i) => `${i.level}:${i.message}`);
    expect(messages(makeDef({ end: { goals: [{ counter: 'nope', value: 5 }] } })).some((m) => m.includes('「nope」が定義されていません'))).toBe(true);
    expect(messages(makeDef({ end: { rounds: 5, goals: [{ counter: 'point', value: 0 }] } })).some((m) => m.startsWith('error') && m.includes('1以上'))).toBe(true);
    const twice = messages(makeDef({ end: { rounds: 5, goals: [{ counter: 'point', value: 30 }, { counter: 'point', value: 10 }] } }));
    expect(twice.some((m) => m.startsWith('warning') && m.includes('小さいほう（10）'))).toBe(true);
    const many = Array.from({ length: LIMITS.goals + 1 }, () => ({ counter: 'point', value: 5 }));
    expect(messages(makeDef({ end: { rounds: 5, goals: many } })).some((m) => m.includes(`${LIMITS.goals}つまで`))).toBe(true);
    // 目標だけで、ラウンド数も山札の終わりもなければ、終わらないかもしれないと知らせる
    const open = messages(makeDef({ end: { goals: [{ counter: 'point', value: 5 }, { counter: 'coin', value: 3 }] } }));
    expect(open.some((m) => m.startsWith('warning') && m.includes('得点が5、コインが3'))).toBe(true);
    expect(messages(makeDef({ deck: { whenEmpty: 'end' }, end: { goals: [{ counter: 'point', value: 5 }] } }))).toEqual([]);
  });

  it('ルール文：終わり方が1つなら前と同じ文、2つ以上なら番号を付けて並べる', () => {
    expect(lines(makeDef({ end: { rounds: 8 } }))).toContain('8ラウンドを終えたら終了する。');
    expect(lines(makeDef({ end: { goals: [{ counter: 'point', value: 20 }] } }))).toContain('ラウンドの終わりに、誰かの得点が20以上なら終了する。');

    const def = makeDef({
      deck: { whenEmpty: 'end' },
      end: { rounds: 9, goals: [{ counter: 'point', value: 20 }, { counter: 'coin', value: 7 }] },
    });
    const text = lines(def);
    expect(text).toContain('終わり方（終了フラグ）は4つ。どれか1つでも当てはまったら');
    expect(text).toContain('終了フラグ1：9ラウンドを終えた。');
    expect(text).toContain('終了フラグ2：ラウンドの終わりに、誰かの得点が20以上になっている。');
    expect(text).toContain('終了フラグ3：ラウンドの終わりに、誰かのコインが7以上になっている。');
    expect(text).toContain('終了フラグ4：ラウンドの終わりに、山札が次のラウンドにめくる枚数に足りない。');
    expect(describeEndFlags(def)).toEqual(['9ラウンドを終えた', '誰かの得点が20以上になった', '誰かのコインが7以上になった', '山札がなくなった']);
    expect(describeEndFlags(sampleVillage)).toEqual(['10ラウンドを終えた']);
  });
});

describe('終わり方（終了フラグ）：進み方', () => {
  const twoGoals = makeDef({
    cards: [card('a', { effects: [gain('point', 3), gain('coin', 1)] })],
    end: { goals: [{ counter: 'point', value: 9 }, { counter: 'coin', value: 2 }] },
  });

  it('誰かがどれか1つでも満たしたラウンドで終わる。どの目標で終わったかを覚える', () => {
    let s = createGame(twoGoals, ['A', 'B'], 1);
    s = round(twoGoals, s, [TAKE0, PASS]);
    expect(s.status).toBe('playing');
    // 2ラウンド目：Aは得点6・コイン2。コインの目標（2番目）に先に届く
    s = round(twoGoals, s, [TAKE0, PASS]);
    expect(s.status).toBe('ended');
    expect(s.round).toBe(2);
    expect(s.endCode).toBe('counter');
    expect(s.endGoal).toBe(1);
    expect(s.endReason).toBe('Aのコインが2に届いた');
  });

  it('同じラウンドにいくつも満たしたら、上に書いた目標を理由にする', () => {
    const def = makeDef({
      cards: [card('a', { effects: [gain('point', 9), gain('coin', 9)] })],
      end: { goals: [{ counter: 'coin', value: 5 }, { counter: 'point', value: 5 }] },
    });
    const s = round(def, createGame(def, ['A'], 1), [TAKE0]);
    expect(s.endGoal).toBe(0);
    expect(s.endReason).toBe('Aのコインが5に届いた');
  });

  it('決めたラウンド数は、目標より先に見る', () => {
    const def = makeDef({ cards: [card('a', { effects: [gain('point', 9)] })], end: { rounds: 1, goals: [{ counter: 'point', value: 5 }] } });
    const s = round(def, createGame(def, ['A'], 1), [TAKE0]);
    expect(s.endCode).toBe('rounds');
    expect(s.endGoal).toBeUndefined();
  });

  it('山札がなくなったら終わる設定：使い切ったラウンドの終わりに終わる', () => {
    // 6枚を2枚ずつ：3ラウンドで使い切る
    const def = makeDef({ cards: [card('a', { copies: 6, effects: [] })], deck: { whenEmpty: 'end' }, end: {} });
    let s = createGame(def, ['A'], 1);
    s = round(def, s, [PASS]);
    s = round(def, s, [PASS]);
    expect(s.status).toBe('playing');
    s = round(def, s, [PASS]);
    expect(s.status).toBe('ended');
    expect(s.round).toBe(3);
    expect(s.endCode).toBe('deck');
    expect(s.endReason).toBe('山札が尽きた');
    expect(longestGame(def)).toBe(3);
  });

  it('1人でも最後まで遊べる（見本「ふたつの山」は1人から）', () => {
    expect(sampleTwoPiles.players.min).toBe(1);
    expect(validateDef(sampleTwoPiles)).toEqual([]);
    const s = createGame(sampleTwoPiles, ['ひとり'], 5);
    while (s.status === 'playing') applyChoicesInPlace(sampleTwoPiles, s, [TAKE0]);
    expect(s.round).toBeLessThanOrEqual(12);
    expect(s.ranking).toEqual([{ player: 0, rank: 1, score: s.players[0].counters.point, tiebreak: s.players[0].counters.coin }]);
  });

  it('自動テスト：どの終わり方で何回終わったかを数え、使われない終わり方を知らせる', () => {
    const report = simulate(sampleTwoPiles, { players: 3, games: 60, seed: 4 });
    expect(report.endGoals).toHaveLength(2);
    expect(report.endGoals[0] + report.endGoals[1]).toBe(report.endCodes.counter);
    const finding = findInsights(sampleTwoPiles, report).find((f) => f.code === 'end-flags');
    expect(finding).toBeDefined();
    expect(finding!.detail).toContain('「誰かの得点が50以上」');
    expect(finding!.detail).toContain('「誰かのコインが20以上」');
    expect(finding!.detail).toContain('「選ぶ山がなくなった」');

    // 届くはずのない目標は「一度も使われなかった」と出る
    const def = makeDef({ end: { rounds: 4, goals: [{ counter: 'point', value: 999 }] } });
    const unused = findInsights(def, simulate(def, { players: 2, games: 40, seed: 1 })).find((f) => f.code === 'end-flags');
    expect(unused?.level).toBe('caution');
    expect(unused?.hint).toContain('「誰かの得点が999以上」');
    // 終わり方が1つだけのゲームには出さない
    const one = simulate(sampleVillage, { players: 3, games: 30, seed: 1 });
    expect(findInsights(sampleVillage, one).some((f) => f.code === 'end-flags')).toBe(false);
  });
});

// ---------------------------------------------------------------------------

describe('次のラウンドに出るカードを、先に見せる', () => {
  // どのカードが出たか分かるように、1枚ずつ別の種類にする
  const kinds = (n: number) => Array.from({ length: n }, (_, i) => card(`k${i + 1}`, { copies: 1, effects: [] }));
  const preview = (extra: Partial<GameDef> = {}) =>
    makeDef({
      cards: kinds(10),
      deck: { whenEmpty: 'continue' },
      phases: [{ type: 'reveal', count: 2, preview: true }, { type: 'choose' }],
      end: { rounds: 20 },
      ...extra,
    });

  it('読み込める。先に見せるのは、最初の「場を公開する」だけ', () => {
    const def = preview();
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.phases[0]).toEqual({ type: 'reveal', count: 2, preview: true });
    expect(usesPreview(def)).toBe(true);
    expect(usesPreview(makeDef())).toBe(false);
    expect(validateDef(def).some((i) => i.message.includes('最初の「場を公開する」だけ'))).toBe(false);

    const second = preview({ phases: [{ type: 'reveal', count: 2 }, { type: 'choose' }, { type: 'reveal', count: 1, preview: true }] });
    expect(usesPreview(second)).toBe(false);
    expect(validateDef(second).some((i) => i.level === 'warning' && i.message.includes('最初の「場を公開する」だけ'))).toBe(true);
  });

  it('1ラウンド目は場と次のぶんをめくり、次のラウンドは見せておいたカードが場になる', () => {
    const def = preview();
    let s = createGame(def, ['A'], 3);
    expect(s.field).toHaveLength(2);
    expect(s.upcoming).toHaveLength(2);
    expect(s.upcomingFor).toBe(2);
    expect(s.deck).toHaveLength(6);
    expect(s.log.some((l) => l.text.startsWith('次のラウンドに出る：'))).toBe(true);

    const shown = s.upcoming.slice();
    s = round(def, s, [PASS]);
    expect(s.round).toBe(2);
    expect(s.field).toEqual(shown);
    expect(s.upcoming).toHaveLength(2);
    expect(s.upcoming).not.toEqual(shown);
    expect(s.deck).toHaveLength(4);
  });

  it('カードはなくならない（山・場・次のぶん・捨て札の合計が変わらない）', () => {
    const def = preview({ deck: { whenEmpty: 'reshuffle' }, end: { rounds: 12 } });
    let s = createGame(def, ['A', 'B'], 9);
    const total = (g: GameState) => g.deck.length + g.field.length + g.upcoming.length + g.discard.length + g.players.reduce((n, p) => n + p.tableau.length * 0, 0);
    while (s.status === 'playing') {
      expect(total(s)).toBe(10);
      expect(s.field).toHaveLength(2);
      s = round(def, s, [TAKE0, PASS]);
    }
    expect(s.endReason).toBe('12ラウンドが終わった');
    expect(s.log.some((l) => l.text.includes('切り直した'))).toBe(true);
  });

  it('決めたラウンド数の最後のラウンドでは、次のぶんをめくらない', () => {
    const def = preview({ end: { rounds: 2 } });
    let s = createGame(def, ['A'], 3);
    expect(s.upcoming).toHaveLength(2);
    s = round(def, s, [PASS]);
    expect(s.round).toBe(2);
    expect(s.upcoming).toEqual([]);
    expect(s.deck).toHaveLength(6);
    expect(lines(def)).toContain('最後のラウンドでは、次のラウンドに出すカードはめくらない。');
  });

  it('山札がなくなったら終わる設定：次に出すカードがなくなったラウンドで終わる', () => {
    // 6枚を2枚ずつ。先に見せても、遊べるのは3ラウンドで変わらない
    const def = preview({ cards: kinds(6), deck: { whenEmpty: 'end' }, end: {} });
    let s = createGame(def, ['A'], 3);
    s = round(def, s, [PASS]);
    s = round(def, s, [PASS]);
    expect(s.status).toBe('playing');
    expect(s.round).toBe(3);
    expect(s.field).toHaveLength(2);
    expect(s.upcoming).toEqual([]);
    expect(s.log.some((l) => l.text === '山札が足りないので、次のラウンドに出るカードはない')).toBe(true);
    s = round(def, s, [PASS]);
    expect(s.status).toBe('ended');
    expect(s.round).toBe(3);
    expect(s.endCode).toBe('deck');
  });

  it('切り直さずに続ける設定：出せるぶんだけ見せて、なくなっても続く', () => {
    const def = preview({ cards: kinds(5), end: { rounds: 4 } });
    let s = createGame(def, ['A'], 3);
    s = round(def, s, [PASS]);
    expect(s.field).toHaveLength(2);
    expect(s.upcoming).toHaveLength(1);
    s = round(def, s, [PASS]);
    expect(s.field).toHaveLength(1);
    expect(s.upcoming).toEqual([]);
    s = round(def, s, [PASS]);
    // 場に何も出ないラウンドは、全員パスとして進む
    expect(s.status).toBe('ended');
    expect(s.endReason).toBe('4ラウンドが終わった');
  });

  it('前の版で始めたゲームの状態にも、足りない項目を補う', () => {
    const old = JSON.parse(JSON.stringify(createGame(makeDef(), ['A'], 1))) as Record<string, unknown>;
    delete old.upcoming;
    delete old.upcomingFor;
    const s = upgradeState(old as unknown as GameState);
    expect(s.upcoming).toEqual([]);
    expect(s.upcomingFor).toBeNull();
  });

  it('紙の進行役の卓でも、次のぶんを見せる', () => {
    const def = preview();
    const first = stepTable(def, createTable(def, 3));
    expect(first.step?.phase.type).toBe('reveal');
    expect(first.state.field).toHaveLength(2);
    expect(first.state.upcoming).toHaveLength(2);
    // 選ぶ→（ラウンドの区切り）→場を公開：見せておいたカードが場になる
    const later = replayTable(def, 3, 3);
    expect(later.step?.round).toBe(2);
    expect(later.state.field).toEqual(first.state.upcoming);
  });

  it('ルール文と手順の説明に、先に見せることを書く', () => {
    const def = preview();
    expect(describePhase(def, def.phases[0])).toContain('次のラウンドに出すカードを共通の山札からめくり、場のうしろに見せておく');
    expect(describePhase(def, { type: 'reveal', count: 2 })).toBe('場に残っているカードを捨て札にし、共通の山札から2枚めくって場に並べる。');
  });

  it('部屋：先に見せるゲームのときだけ、次のぶんを全員に送る', () => {
    const open = (def: GameDef) => {
      const room = createRoom({ code: 'ABCDE', def, settings: DEFAULT_SETTINGS, hostKeyHash: 'key-host', hostName: 'ホスト', hostPlays: true, now: 1000 });
      const ctx: Ctx = { now: 1000, online: new Set(['m1']) };
      // 最少人数が1人のゲームは、進行役ひとりでも始められる
      const started = start(room, ctx, 'm1', 3);
      if (!started.ok) throw new Error(started.error);
      return sharedView(room, ctx).game!;
    };
    const game = open(preview());
    expect(game.field).toHaveLength(2);
    expect(game.upcoming).toHaveLength(2);
    expect(open(makeDef()).upcoming).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------

describe('画面', () => {
  it('次のラウンドに出るカードの段：カードを並べ、ないときは理由を書く', () => {
    const def = sampleTwoPiles;
    const html = renderToStaticMarkup(createElement(UpcomingRow, { def, cards: ['field', 'tower', 'market'], round: 1 }));
    expect(html).toContain('次のラウンドに出るカード');
    expect(html).toContain('いまは選べません');
    expect(html.match(/class="gcard is-sm/g)).toHaveLength(3);
    for (const name of ['畑', '塔', '市']) expect(html).toContain(name);
    expect(renderToStaticMarkup(createElement(UpcomingRow, { def, cards: [], round: 12 }))).toContain('選ぶ山がなくなりました。このラウンドでゲームが終わります。');
    const byRounds = makeDef({ phases: [{ type: 'reveal', count: 2, preview: true }, { type: 'choose' }], end: { rounds: 3 } });
    expect(renderToStaticMarkup(createElement(UpcomingRow, { def: byRounds, cards: [], round: 3 }))).toContain('このラウンドが最後');
    // 先に見せないゲームでは、何も出さない
    expect(renderToStaticMarkup(createElement(UpcomingRow, { def: sampleVillage, cards: [], round: 1 }))).toBe('');
  });

  it('エディタ：終わり方を番号つきで並べ、目標を足したり外したりできる', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def: { ...sampleTwoPiles, id: 'g-flags01' } }));
    expect(html).toContain('ゲームが終わるとき（終了フラグ）');
    expect(html.match(/class="end-flag"/g)).toHaveLength(3);
    expect(html).toContain('誰かの得点が50以上になった');
    expect(html).toContain('aria-label="目標2を外す"');
    expect(html).toContain('＋ 目標を足す');
    expect(html).toContain('次のラウンドに出るカードも、先に見せておく');
    expect(html).toContain('その時点でゲームを終了する（終わり方の1つになる）');
  });

  it('紙の進行役の画面：場を公開するときに次のぶんも見せ、終わり方を下に書く', () => {
    // 2回押すと、1ラウンド目の「場を公開する」
    const html = renderToStaticMarkup(createElement(PaperHost, { def: sampleTwoPiles, seed: 7, steps: 2 }));
    expect(html).toContain('場に 3枚');
    expect(html).toContain('次のラウンドに出るカード');
    expect(html).toContain('終わり方（どれか1つで終わり）：');
    expect(html).toContain('1. 誰かの得点が50以上になった');
    expect(html).toContain('得点が50以上、または コインが20以上になった人は、手を挙げて知らせてください');
  });

  it('シート：小さめは記録欄を12行までにして、終わり方を載せる', () => {
    const long = makeDef({ end: { rounds: 16 } });
    expect(buildSheet(long).rounds).toBe(16);
    const html = renderToStaticMarkup(createElement(SheetPage, { def: long }));
    // 1人ぶんにつき「始」の行と、12ラウンドぶんの行
    expect(html.match(/<tr class="is-start">/g)).toHaveLength(2);
    expect(SHEET_SMALL_ROUNDS).toBe(12);
    expect(html).toContain('ラウンドが足りなくなったら、裏に続けて書く。');
    expect(html).toContain('ルールを別の1枚に付ける');
    expect(html).toContain('ルール（みんなで見る用）');
    // 終わり方が1つだけなら「どれか1つ」とは書かない
    expect(html).toContain('ゲームが終わるとき</span>');
    expect(buildSheet(sampleTwoPiles).endFlags).toHaveLength(3);
  });
});
