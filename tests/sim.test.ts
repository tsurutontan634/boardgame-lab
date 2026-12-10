import { describe, expect, it } from 'vitest';
import {
  BOTS,
  applyChoicesInPlace,
  botChoose,
  cloneState,
  createGame,
  findInsights,
  isLegalChoice,
  projectedCounters,
  resolveChoices,
  simulate,
  submitChoice,
  type CardDef,
  type Choice,
  type Finding,
  type GameDef,
  type GameState,
  type Observer,
} from '../src/engine';
import { nextRandom, shuffle } from '../src/engine/rng';
import { sampleVillage } from '../src/games/sample-village';

function card(id: string, extra: Partial<CardDef> = {}): CardDef {
  return { id, name: id, copies: 10, effects: [], ...extra };
}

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
    phases: [{ type: 'reveal', count: 2 }, { type: 'resolve' }, { type: 'choose' }],
    end: { rounds: 6 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

const gainPoint = (value: number) =>
  ({ type: 'gain', counter: 'point', amount: { type: 'fixed', value } }) as const;

/** でたらめに、でも毎回同じ選択をする。 */
function randomChoices(def: GameDef, s: GameState, rng: number): { choices: Choice[]; rng: number } {
  const choices: Choice[] = [];
  let r = rng;
  for (let i = 0; i < s.players.length; i++) {
    const options: Choice[] = [{ type: 'pass' }];
    s.field.forEach((_, fieldIndex) => {
      const choice: Choice = { type: 'take', fieldIndex };
      if (isLegalChoice(def, s, i, choice)) options.push(choice);
    });
    const draw = nextRandom(r);
    r = draw.state;
    choices.push(options[Math.floor(draw.value * options.length)]);
  }
  return { choices, rng: r };
}

function codes(findings: Finding[]): string[] {
  return findings.map((f) => (f.cardId ? `${f.code}:${f.cardId}` : f.code));
}

describe('自動プレイ用の入口', () => {
  it('写しを書き換えても、元の状態は変わらない', () => {
    let s = createGame(sampleVillage, ['A', 'B'], 5);
    s = submitChoice(sampleVillage, s, 0, { type: 'pass' });
    const copy = cloneState(s);
    expect(copy).toEqual(s);

    copy.players[0].counters.coin = 99;
    copy.players[0].choice = null;
    copy.field.pop();
    copy.deck.pop();
    copy.log.push({ round: 1, text: 'x' });
    expect(s.players[0].counters.coin).toBe(2);
    expect(s.players[0].choice).toEqual({ type: 'pass' });
    expect(s.field).toHaveLength(3);
    expect(s.deck).toHaveLength(33);
    expect(s.log.some((e) => e.text === 'x')).toBe(false);
  });

  it('直接書き換えて進めても、1人ずつ選んで進めたときと同じ結果になる', () => {
    let a = createGame(sampleVillage, ['A', 'B', 'C'], 77);
    const b = createGame(sampleVillage, ['A', 'B', 'C'], 77);
    let rng = 1;
    while (a.status === 'playing') {
      const picked = randomChoices(sampleVillage, a, rng);
      rng = picked.rng;
      picked.choices.forEach((choice, i) => (a = submitChoice(sampleVillage, a, i, choice)));
      a = resolveChoices(sampleVillage, a);
      applyChoicesInPlace(sampleVillage, b, picked.choices);
      expect(b).toEqual(a);
    }
    expect(a.endCode).toBe('rounds');
  });

  it('できない選択が1つでもあれば、何も進めない', () => {
    const def = makeDef({ cards: [card('a', { cost: { counter: 'coin', amount: 5 } })] });
    const s = createGame(def, ['A', 'B'], 1, { quiet: true });
    const before = cloneState(s);
    expect(() => applyChoicesInPlace(def, s, [{ type: 'pass' }, { type: 'take', fieldIndex: 0 }])).toThrow();
    expect(() => applyChoicesInPlace(def, s, [{ type: 'pass' }])).toThrow();
    expect(s).toEqual(before);
  });

  it('quiet のときは記録を残さない', () => {
    const s = createGame(sampleVillage, ['A', 'B'], 3, { quiet: true });
    while (s.status === 'playing') applyChoicesInPlace(sampleVillage, s, [{ type: 'pass' }, { type: 'pass' }]);
    expect(s.log).toEqual([]);
    expect(s.ranking).not.toBeNull();
  });

  it('「いま終わったら何点か」は、ゲーム終了時の効果を先取りして数える', () => {
    const def = makeDef({
      cards: [card('monument', { effects: [{ when: 'gameEnd', action: gainPoint(7) }] })],
      end: { rounds: 3 },
    });
    const s = createGame(def, ['A', 'B'], 1, { quiet: true });
    applyChoicesInPlace(def, s, [{ type: 'take', fieldIndex: 0 }, { type: 'pass' }]);

    expect(s.players[0].counters.point).toBe(0);
    expect(projectedCounters(def, s, 0).point).toBe(7);
    expect(projectedCounters(def, s, 1).point).toBe(0);
    expect(s.players[0].counters.point).toBe(0); // 状態は変えない

    while (s.status === 'playing') applyChoicesInPlace(def, s, [{ type: 'pass' }, { type: 'pass' }]);
    expect(s.players[0].counters.point).toBe(7);
    expect(projectedCounters(def, s, 0).point).toBe(7); // 終わったあとは二重に数えない
  });

  it('効果で動いた数値を、カードごとに受け取れる', () => {
    const produced: Record<string, number> = {};
    let attempts = 0;
    let fizzles = 0;
    const observer: Observer = {
      attempt(_player, _cardId, did) {
        attempts++;
        if (!did) fizzles++;
      },
      change(_player, cardId, counter, delta) {
        const key = `${cardId}/${counter}`;
        produced[key] = (produced[key] ?? 0) + delta;
      },
    };
    const def = makeDef({
      phases: [{ type: 'reveal', count: 1 }, { type: 'resolve' }, { type: 'choose' }],
      cards: [
        card('trade', {
          effects: [{ when: 'everyRound', action: { type: 'convert', from: 'coin', fromAmount: 2, to: 'point', toAmount: 3 } }],
        }),
      ],
      counters: [
        { id: 'coin', name: 'コイン', initial: 4 },
        { id: 'point', name: '得点', initial: 0 },
      ],
      end: { rounds: 5 },
    });
    const s = createGame(def, ['A'], 1, { quiet: true });
    applyChoicesInPlace(def, s, [{ type: 'take', fieldIndex: 0 }], observer);
    while (s.status === 'playing') applyChoicesInPlace(def, s, [{ type: 'pass' }], observer);

    // 2〜5ラウンドの4回のうち、コインが足りるのは最初の2回だけ
    expect(attempts).toBe(4);
    expect(fizzles).toBe(2);
    expect(produced).toEqual({ 'trade/coin': -4, 'trade/point': 6 });
    expect(s.players[0].counters).toEqual({ coin: 0, point: 6 });
  });
});

describe('ボット', () => {
  it('どの種類も、最後までルールどおりに選ぶ', () => {
    for (const { kind } of BOTS) {
      const s = createGame(sampleVillage, ['A', 'B', 'C'], 11, { quiet: true });
      let rng = 99;
      while (s.status === 'playing') {
        const choices: Choice[] = [];
        for (let i = 0; i < 3; i++) {
          const decision = botChoose(sampleVillage, s, i, kind, rng);
          rng = decision.rng;
          expect(isLegalChoice(sampleVillage, s, i, decision.choice)).toBe(true);
          choices.push(decision.choice);
        }
        applyChoicesInPlace(sampleVillage, s, choices);
      }
      expect(s.endCode).toBe('rounds');
    }
  });

  it('じっくり型は山札の並び順を見ない（並びを変えても同じ選択をする）', () => {
    const s = createGame(sampleVillage, ['A', 'B'], 21, { quiet: true });
    // 数ラウンド進めて、選択肢に差が出る状況にする
    let rng = 5;
    for (let i = 0; i < 3; i++) {
      const picked = randomChoices(sampleVillage, s, rng);
      rng = picked.rng;
      applyChoicesInPlace(sampleVillage, s, picked.choices);
    }
    const reordered = cloneState(s);
    reordered.deck = shuffle(reordered.deck, 12345).items;
    expect(reordered.deck).not.toEqual(s.deck);

    for (let botRng = 1; botRng <= 5; botRng++) {
      const a = botChoose(sampleVillage, s, 0, 'smart', botRng);
      const b = botChoose(sampleVillage, reordered, 0, 'smart', botRng);
      expect(b).toEqual(a);
    }
  });

  it('じっくり型は、選ぶ前の状態を書き換えない', () => {
    const s = createGame(sampleVillage, ['A', 'B'], 8, { quiet: true });
    const before = cloneState(s);
    botChoose(sampleVillage, s, 0, 'smart', 3);
    expect(s).toEqual(before);
  });

  it('高いもの好き型は、買える中でいちばん高いカードを選ぶ', () => {
    const def = makeDef({
      phases: [{ type: 'reveal', count: 3 }, { type: 'choose' }],
      counters: [
        { id: 'coin', name: 'コイン', initial: 3 },
        { id: 'point', name: '得点', initial: 0 },
      ],
      cards: [
        card('cheap', { copies: 1, cost: { counter: 'coin', amount: 1 } }),
        card('mid', { copies: 1, cost: { counter: 'coin', amount: 3 } }),
        card('dear', { copies: 1, cost: { counter: 'coin', amount: 9 } }),
      ],
    });
    const s = createGame(def, ['A'], 4, { quiet: true });
    const { choice } = botChoose(def, s, 0, 'spender', 1);
    expect(choice.type).toBe('take');
    expect(s.field[(choice as { fieldIndex: number }).fieldIndex]).toBe('mid');
  });
});

describe('自動テストの集計', () => {
  const report = simulate(sampleVillage, { players: 4, games: 90, seed: 2024 });

  it('同じ番号なら同じ結果、違う番号なら違う結果になる', () => {
    expect(simulate(sampleVillage, { players: 4, games: 90, seed: 2024 })).toEqual(report);
    expect(simulate(sampleVillage, { players: 4, games: 90, seed: 2025 })).not.toEqual(report);
  });

  it('数え方のつじつまが合っている', () => {
    expect(report.games).toBe(90);
    expect(report.rounds).toMatchObject({ n: 90, min: 10, max: 10 });
    expect(report.endCodes).toEqual({ rounds: 90, counter: 0, deck: 0, limit: 0 });
    expect(report.decisions).toBe(90 * 4 * 10);

    const kinds = Object.values(report.kinds);
    expect(kinds.reduce((sum, k) => sum + k.seats, 0)).toBe(360);
    expect(kinds.reduce((sum, k) => sum + k.wins, 0)).toBeCloseTo(90, 6);
    expect(kinds.reduce((sum, k) => sum + k.decisions, 0)).toBe(report.decisions);
    // 3種類を席にずらしながら割り当てるので、どの種類も同じ回数だけ座る
    expect(kinds.map((k) => k.seats)).toEqual([120, 120, 120]);

    expect(report.winnerScore.n).toBe(90);
    expect(report.allScore.n).toBe(360);
    expect(report.winnerScore.min).toBeGreaterThanOrEqual(report.lastScore.min);

    let taken = 0;
    let points = 0;
    for (const stat of Object.values(report.cards)) {
      expect(stat.affordable).toBeLessThanOrEqual(stat.seen);
      expect(stat.taken).toBeLessThanOrEqual(stat.affordable);
      expect(stat.smartTaken).toBeLessThanOrEqual(stat.smartAffordable);
      expect(stat.smartOwners).toBeLessThanOrEqual(stat.owners);
      expect(stat.fizzles).toBeLessThanOrEqual(stat.attempts);
      taken += stat.taken;
      points += stat.produced.point ?? 0;
    }
    const passes = kinds.reduce((sum, k) => sum + k.passes, 0);
    expect(taken + passes).toBe(report.decisions);
    // このゲームの得点はカードの効果でしか増えないので、効果の合計と全員の得点の合計が一致する
    expect(points).toBe(report.allScore.sum);
  });

  it('じっくり型は、気まぐれ型よりずっとよく勝つ', () => {
    const rate = (kind: 'smart' | 'random') => report.kinds[kind].wins / report.kinds[kind].seats;
    expect(rate('smart')).toBeGreaterThan(rate('random') * 3);
  });

  it('パスだけを続けたときの得点を出す', () => {
    expect(report.passOnlyScore).toBe(0);
    const def = makeDef({ phases: [{ type: 'reveal', count: 1 }, { type: 'choose', pass: { counter: 'point', amount: 2 } }] });
    expect(simulate(def, { players: 2, games: 1, seed: 1 }).passOnlyScore).toBe(12);
  });

  it('途中まで進めて、進み具合と途中の集計を読める', async () => {
    const { createSimulation } = await import('../src/engine');
    const sim = createSimulation(sampleVillage, { players: 3, games: 5, seed: 1 });
    expect(sim.total).toBe(5);
    expect(sim.step(0)).toBe(false);
    expect(sim.done).toBe(1);
    expect(sim.report().games).toBe(1);
    while (!sim.step(0)) {
      // 1ゲームずつ進む
    }
    expect(sim.done).toBe(5);
    expect(sim.report().games).toBe(5);
  });
});

describe('気づいたこと', () => {
  it('サンプルゲーム：最後まで進み、選び方で差がつき、大きな問題はない', () => {
    const report = simulate(sampleVillage, { players: 4, games: 90, seed: 2024 });
    const findings = findInsights(sampleVillage, report);
    expect(codes(findings)).toContain('ends-ok');
    expect(codes(findings)).toContain('skill-matters');
    expect(codes(findings)).toContain('late-picks');
    expect(findings.filter((f) => f.level === 'problem')).toEqual([]);
    // 重い順に並ぶ
    const order = ['problem', 'caution', 'note', 'good'];
    const levels = findings.map((f) => order.indexOf(f.level));
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('高すぎて買えないカードを見つける', () => {
    const def = makeDef({
      cards: [
        card('ok', { effects: [{ when: 'onAcquire', action: gainPoint(1) }] }),
        card('dear', { cost: { counter: 'coin', amount: 50 }, effects: [{ when: 'onAcquire', action: gainPoint(9) }] }),
      ],
    });
    const findings = findInsights(def, simulate(def, { players: 3, games: 40, seed: 1 }));
    expect(codes(findings)).toContain('card-unaffordable:dear');
    expect(findings[0].level).toBe('problem');
  });

  it('終わらないゲームを見つける', () => {
    const def = makeDef({ end: { counterReaches: { counter: 'point', value: 5 } } });
    const report = simulate(def, { players: 2, games: 3, seed: 1, roster: ['random'] });
    expect(report.endCodes.limit).toBe(3);
    expect(codes(findInsights(def, report))).toContain('never-ends');
  });

  it('パスだけで点が取れてしまう定義を見つける', () => {
    const def = makeDef({
      cards: [card('a', { effects: [{ when: 'onAcquire', action: gainPoint(1) }] })],
      phases: [{ type: 'reveal', count: 1 }, { type: 'choose', pass: { counter: 'point', amount: 1 } }],
    });
    expect(codes(findInsights(def, simulate(def, { players: 3, games: 40, seed: 1 })))).toContain('pass-only');
  });

  it('出たら必ず選ばれるカードと、まったく選ばれないカードを見つける', () => {
    const def = makeDef({
      cards: [
        card('strong', { effects: [{ when: 'onAcquire', action: gainPoint(10) }] }),
        card('junk', { cost: { counter: 'coin', amount: 1 } }),
      ],
      counters: [
        { id: 'coin', name: 'コイン', initial: 3 },
        { id: 'point', name: '得点', initial: 0 },
      ],
      phases: [{ type: 'reveal', count: 2 }, { type: 'choose', pass: { counter: 'coin', amount: 1 } }],
      victory: { counter: 'point', tiebreak: 'coin' },
    });
    const found = codes(findInsights(def, simulate(def, { players: 3, games: 60, seed: 3 })));
    expect(found).toContain('card-must-take:strong');
    expect(found).toContain('card-ignored:junk');
    expect(found).not.toContain('cards-ok');
  });

  it('買えるものがない場面が多い定義を見つける', () => {
    const def = makeDef({
      cards: [card('a', { cost: { counter: 'coin', amount: 4 }, effects: [{ when: 'onAcquire', action: gainPoint(3) }] })],
      phases: [{ type: 'reveal', count: 1 }, { type: 'choose', pass: { counter: 'coin', amount: 1 } }],
      end: { rounds: 8 },
    });
    expect(codes(findInsights(def, simulate(def, { players: 3, games: 40, seed: 1 })))).toContain('stuck');
  });

  it('同点1位がよく出る定義を見つける', () => {
    // カードが1種類しかなく、全員が同じものを取るしかない
    const def = makeDef({ cards: [card('a', { effects: [{ when: 'onAcquire', action: gainPoint(1) }] })] });
    const report = simulate(def, { players: 3, games: 40, seed: 1, roster: ['spender'] });
    expect(report.tiedGames).toBe(40);
    expect(codes(findInsights(def, report))).toContain('ties');
  });

  it('回数が少ないときは、目安だと伝える', () => {
    const findings = findInsights(sampleVillage, simulate(sampleVillage, { players: 3, games: 5, seed: 1 }));
    expect(codes(findings)).toContain('small-sample');
    expect(codes(findings)).not.toContain('skill-matters');
  });
});
