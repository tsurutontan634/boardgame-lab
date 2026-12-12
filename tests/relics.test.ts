import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CardDialog } from '../src/ui/editor/CardDialog';
import {
  conditionHolds,
  createGame,
  describeEffect,
  describeRules,
  describeTriggerSpecials,
  lowestCounter,
  measureField,
  parseGameDef,
  resolveChoices,
  submitChoice,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { sampleTenColors } from '../src/games/sample-ten-colors';

// 特殊カード（レリック風）：「効果の山をめくるたび」＋条件、全色・好きな色、このラウンドにもう1枚、山に戻す

const PASS: Choice = { type: 'pass' };

const plain = (id: string, color: CardDef['color']): CardDef => ({ id, name: id, color, copies: 10, effects: [] });

const cards: CardDef[] = [plain('r', 'red'), plain('b', 'blue'), plain('y', 'yellow')];

const relic = (over: Partial<CardDef> & Pick<CardDef, 'id' | 'effects'>): CardDef => ({
  name: over.id,
  copies: 1,
  ...over,
});

function makeDef(specials: CardDef[]): GameDef {
  return {
    schema: 1,
    id: 'relic',
    name: 'レリック',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'red', name: '赤', initial: 0, color: 'red', max: 5 },
      { id: 'blue', name: '青', initial: 0, color: 'blue', max: 5 },
      { id: 'yellow', name: '黄', initial: 0, color: 'yellow', max: 5 },
      { id: 'total', name: '合計', initial: 0, sumOf: ['red', 'blue', 'yellow'] },
    ],
    cards,
    specials,
    deck: { whenEmpty: 'reshuffle' },
    phases: [
      { type: 'trigger', count: 4 },
      { type: 'reveal', count: 3 },
      { type: 'special', recycle: true },
      { type: 'choose' },
      { type: 'clear' },
    ],
    end: { rounds: 10 },
    victory: { counter: 'total' },
  };
}

/** 全員の選択を出して、次に選ぶところまで進める。 */
function play(def: GameDef, s: GameState, list: Choice[]): GameState {
  let next = s;
  list.forEach((c, i) => (next = submitChoice(def, next, i, c)));
  return resolveChoices(def, next);
}

/** 持ち物に特殊カードを入れ、次のラウンドに効果の山から出るカードを決め打ちする。 */
function setup(def: GameDef, owned: string[], nextEffect: string[]): GameState {
  const s = createGame(def, ['A', 'B'], 1);
  s.players[0].specials = owned.map((cardId, i) => ({ uid: 9000 + i, cardId, acquiredRound: 0, onceDone: false }));
  // 効果の山は上（配列の後ろ）から引く
  s.effectDeck = nextEffect.slice().reverse();
  s.effectDiscard = [];
  return s;
}

describe('場を数える', () => {
  const def = makeDef([]);

  it('友達の例：1枚しかない色が0のとき', () => {
    // 赤赤青黄：青と黄が1枚ずつなので満たさない
    expect(measureField(def, ['r', 'r', 'b', 'y'], 'singles')).toBe(2);
    expect(conditionHolds(def, ['r', 'r', 'b', 'y'], { measure: 'singles', op: 'eq', value: 0 })).toBe(false);
    // 赤赤青青：1枚しかない色がないので満たす
    expect(conditionHolds(def, ['r', 'r', 'b', 'b'], { measure: 'singles', op: 'eq', value: 0 })).toBe(true);
    // 赤赤赤青：青が1枚なので満たさない
    expect(conditionHolds(def, ['r', 'r', 'r', 'b'], { measure: 'singles', op: 'eq', value: 0 })).toBe(false);
  });

  it('色の枚数、色の数、カードの枚数', () => {
    const field = ['r', 'r', 'r', 'b'];
    expect(conditionHolds(def, field, { measure: 'color', color: 'red', op: 'eq', value: 3 })).toBe(true);
    expect(conditionHolds(def, field, { measure: 'color', color: 'red', op: 'eq', value: 2 })).toBe(false);
    expect(conditionHolds(def, field, { measure: 'colors', op: 'gte', value: 2 })).toBe(true);
    expect(conditionHolds(def, field, { measure: 'colors', op: 'gte', value: 3 })).toBe(false);
    expect(conditionHolds(def, field, { measure: 'cards', op: 'lte', value: 4 })).toBe(true);
    expect(conditionHolds(def, field, undefined)).toBe(true);
  });
});

describe('効果の山をめくるたび', () => {
  const allPlus = relic({
    id: 'three-red',
    effects: [
      {
        when: 'onTrigger',
        if: { measure: 'color', color: 'red', op: 'eq', value: 3 },
        action: { type: 'gainEach', counters: ['red', 'blue', 'yellow'], value: 1, label: '全色' },
      },
    ],
  });
  const def = makeDef([allPlus]);

  it('持っている人だけが、条件を満たしたラウンドに毎回もらう', () => {
    let s = setup(def, ['three-red'], ['r', 'r', 'r', 'b', 'r', 'r', 'b', 'b']);
    s = play(def, s, [PASS, PASS]);
    // 2ラウンド目：赤赤赤青 → 全色+1
    expect(s.players[0].counters).toMatchObject({ red: 1, blue: 1, yellow: 1, total: 3 });
    expect(s.players[1].counters.total).toBe(0);
    s = play(def, s, [PASS, PASS]);
    // 3ラウンド目：赤赤青青 → 赤が2枚なので出ない
    expect(s.players[0].counters.total).toBe(3);
  });

  it('好きな色は、いちばん少ない色に入る（上限に届いた色は除く）', () => {
    const def2 = makeDef([]);
    expect(lowestCounter(def2, { counters: { red: 2, blue: 0, yellow: 0 } }, ['red', 'blue', 'yellow'])).toBe('blue');
    expect(lowestCounter(def2, { counters: { red: 5, blue: 5, yellow: 4 } }, ['red', 'blue'])).toBe(null);
    const any = relic({
      id: 'any',
      effects: [{ when: 'onTrigger', action: { type: 'gainLowest', counters: ['red', 'blue', 'yellow'], value: 2 } }],
    });
    const d = makeDef([any]);
    let s = setup(d, ['any'], ['r', 'b', 'y', 'r']);
    s.players[0].counters = { red: 1, blue: 0, yellow: 3, total: 4 };
    s = play(d, s, [PASS, PASS]);
    expect(s.players[0].counters).toMatchObject({ red: 1, blue: 2, yellow: 3, total: 6 });
  });

  it('条件を満たすと、そのラウンドにもう1枚選べる', () => {
    const market = relic({
      id: 'market',
      effects: [{ when: 'onTrigger', if: { measure: 'colors', op: 'gte', value: 3 }, action: { type: 'extraPick', now: true } }],
    });
    const d = makeDef([market]);
    let s = setup(d, ['market'], ['r', 'b', 'y', 'r']);
    s = play(d, s, [PASS, PASS]);
    // 2ラウンド目の効果の山で3色 → このラウンドの選ぶフェーズで、選び終えたあとにもう1枚
    expect(s.players[0].extraPicks).toBe(1);
    s = play(d, s, [{ type: 'take', fieldIndex: 0 }, PASS]);
    expect(s.extraPick).toEqual([0]);
  });
});

describe('誰も選ばなかった特殊カードは、山の下に戻る', () => {
  const a = relic({ id: 'a', effects: [{ when: 'onTrigger', action: { type: 'gain', counter: 'red', amount: { type: 'fixed', value: 1 } } }] });
  const b = relic({ id: 'b', effects: [{ when: 'onTrigger', action: { type: 'gain', counter: 'blue', amount: { type: 'fixed', value: 1 } } }] });
  const def = makeDef([a, b]);

  it('選ばれなければ戻り、選ばれればゲームから除く', () => {
    let s = createGame(def, ['A', 'B'], 3);
    const first = s.specialField[0];
    expect(s.specialDeck).toHaveLength(1);
    s = play(def, s, [PASS, PASS]);
    // 誰も選ばなかったので、山の下に戻って、もう1枚が表に
    expect(s.specialDeck).toEqual([first]);
    const second = s.specialField[0];
    expect(second).not.toBe(first);
    s = play(def, s, [{ type: 'special', index: 0 }, PASS]);
    // 選ばれた2枚目は除かれ、戻っていた1枚目が表に
    expect(s.players[0].specials?.map((x) => x.cardId)).toEqual([second]);
    expect(s.specialField).toEqual([first]);
    expect(s.specialDeck).toEqual([]);
  });
});

describe('読み込み・チェック・文面', () => {
  it('条件と新しい効果を、保存して読み直しても失わない', () => {
    const parsed = parseGameDef(JSON.parse(JSON.stringify(sampleTenColors)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.def.specials).toEqual(sampleTenColors.specials);
    expect(parsed.def.phases).toEqual(sampleTenColors.phases);
    expect(validateDef(parsed.def).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('カードの文面に条件が入る', () => {
    const red = sampleTenColors.specials!.find((c) => c.id === 'red-three')!;
    expect(describeEffect(sampleTenColors, red.effects[0])).toBe('効果の山をめくるたび：場に赤がちょうど3枚なら、全色を、それぞれ+1');
    const bells = sampleTenColors.specials!.find((c) => c.id === 'pair-bells')!;
    expect(describeEffect(sampleTenColors, bells.effects[0])).toContain('場に1枚しかない色がない');
    const rules = describeRules(sampleTenColors).flatMap((r) => r.lines).join('\n');
    expect(rules).toContain('誰も選ばなかったものは、特殊カードの山のいちばん下に戻す');
    expect(rules).toContain('「効果の山をめくるたび」の効果を持っている人は');
  });

  it('紙で遊ぶとき、条件を満たした特殊カードを読み上げる', () => {
    const field = ['red', 'red', 'red', 'blue'];
    const lines = describeTriggerSpecials(sampleTenColors, field);
    expect(lines.some((l) => l.startsWith('特殊カード「三つ子のりんご」を持っている人'))).toBe(true);
    expect(lines.some((l) => l.includes('三つ子のりんご') && l.includes('全色'))).toBe(true);
  });

  it('エディタで、条件と「全色」「好きな色」を編集できる', () => {
    const red = sampleTenColors.specials!.find((c) => c.id === 'red-three')!;
    const noop = () => {};
    const html = renderToStaticMarkup(
      createElement(CardDialog, {
        def: sampleTenColors,
        card: red,
        special: true,
        canDuplicate: true,
        onChange: noop,
        onDuplicate: noop,
        onDelete: noop,
        onClose: noop,
      }),
    );
    expect(html).toContain('条件をつける');
    expect(html).toContain('ある色のカードの枚数');
    expect(html).toContain('効果の山をめくるたび');
    expect(html).toContain('placeholder="例：全色"');
  });

  it('色の条件で色を決めていなければエラー', () => {
    const bad = makeDef([
      relic({ id: 'x', effects: [{ when: 'onTrigger', if: { measure: 'color', op: 'gte', value: 1 }, action: { type: 'gainEach', counters: [], value: 1 } }] }),
    ]);
    const messages = validateDef(bad).map((i) => i.message);
    expect(messages).toContain('「x」の条件で、数える色が決まっていません。');
    expect(messages).toContain('「x」の効果で、増やす数値が1つも選ばれていません。');
  });
});
