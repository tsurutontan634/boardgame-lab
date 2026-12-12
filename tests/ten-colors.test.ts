import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildSheet,
  createGame,
  describeRules,
  parseGameDef,
  resolveChoices,
  simulate,
  submitChoice,
  validateDef,
  type GameDef,
} from '../src/engine';
import { games } from '../src/games';
import { sampleTenColors } from '../src/games/sample-ten-colors';
import { EditorPage } from '../src/ui/editor/EditorPage';
import { SheetPage } from '../src/ui/paper/SheetPage';

/** 赤（上限3）・青（上限なし）と、その合計。カード a を選ぶと赤+2・青+2。 */
function capDef(): GameDef {
  return {
    schema: 1,
    id: 'cap',
    name: '上限と合計',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'red', name: '赤', initial: 0, max: 3 },
      { id: 'blue', name: '青', initial: 1 },
      { id: 'total', name: '合計', initial: 0, sumOf: ['red', 'blue'] },
    ],
    cards: [
      {
        id: 'a',
        name: 'a',
        copies: 30,
        effects: [
          { when: 'onAcquire', action: { type: 'gain', counter: 'red', amount: { type: 'fixed', value: 2 } } },
          { when: 'onAcquire', action: { type: 'gain', counter: 'blue', amount: { type: 'fixed', value: 2 } } },
        ],
      },
    ],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 3 }, { type: 'choose' }],
    end: { rounds: 5 },
    victory: { counter: 'total' },
  };
}

describe('数値の上限と合計', () => {
  it('上限を超えたぶんはもらえず、合計は実際に増えたぶんだけ増える', () => {
    const def = capDef();
    let s = createGame(def, ['A'], 1);
    expect(s.players[0].counters).toEqual({ red: 0, blue: 1, total: 1 });
    s = resolveChoices(def, submitChoice(def, s, 0, { type: 'take', fieldIndex: 0 }));
    expect(s.players[0].counters).toEqual({ red: 2, blue: 3, total: 5 });
    s = resolveChoices(def, submitChoice(def, s, 0, { type: 'take', fieldIndex: 0 }));
    // 赤は3で止まる（+1しか入らない）
    expect(s.players[0].counters).toEqual({ red: 3, blue: 5, total: 8 });
    expect(s.log.some((l) => l.text === 'a：赤 +1')).toBe(true);
  });

  it('読み込み・チェック・ルール文に入る', () => {
    const def = capDef();
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.counters[0].max).toBe(3);
    expect(parsed.ok && parsed.def.counters[2].sumOf).toEqual(['red', 'blue']);
    expect(validateDef(def).filter((i) => i.level === 'error')).toEqual([]);

    const nested: GameDef = {
      ...def,
      counters: [...def.counters, { id: 'x', name: 'x', initial: 0, sumOf: ['total', 'nope'] }],
    };
    const messages = validateDef(nested).map((i) => i.message);
    expect(messages).toContain('「x」の合計に、別の合計の数値「合計」は入れられません。');
    expect(messages).toContain('「x」は合計の数値ですが、合計に入れる数値「nope」がありません。');

    const text = describeRules(def)
      .flatMap((sec) => sec.lines)
      .join('\n');
    expect(text).toContain('各プレイヤーは 赤0、青1 を持って始める。');
    expect(text).toContain('赤は、それぞれ3までしか増えない');
    expect(text).toContain('合計は、赤・青の合計。');
  });

  it('エディタで上限を決められ、合計の数値が分かる', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def: capDef() }));
    expect(html).toContain('上限（0はなし）');
    expect(html).toContain('合計の数値');
    expect(html).toContain('赤＋青');
  });
});

describe('見本「10色の山（仮）」', () => {
  const def = sampleTenColors;

  it('一覧に入っていて、エラーがない。コストも変換もない', () => {
    expect(games.map((g) => g.id)).toContain('sample-ten-colors');
    expect(validateDef(def).filter((i) => i.level === 'error')).toEqual([]);
    const all = [...def.cards, ...(def.specials ?? [])];
    expect(all.some((c) => c.cost)).toBe(false);
    expect(all.some((c) => c.effects.some((e) => e.action.type === 'convert'))).toBe(false);
    expect(def.counters.filter((c) => c.max === 20)).toHaveLength(10);
  });

  it('ボットが最後まで遊べて、選ぶ山60枚で20ラウンドになる', () => {
    expect(def.cards.reduce((n, c) => n + c.copies, 0)).toBe(60);
    const report = simulate(def, { players: 4, games: 6, seed: 5 });
    expect(report.games).toBe(6);
    expect(report.endCodes.limit).toBe(0);
    expect(report.rounds.min).toBe(20);
    expect(report.rounds.max).toBe(20);
  });

  it('シートは10色のマス（各20）になり、記録の表に色の列は作らない', () => {
    const sheet = buildSheet(def);
    expect(sheet.tracks.map((t) => t.boxes)).toEqual(Array(10).fill(20));
    expect(sheet.counters).toEqual([]);
    expect(sheet.sums[0].counter.id).toBe('total');
    // 特殊カードが11種類あるので、一覧ではなく、選んだものの名前を書く空欄にする
    expect(sheet.specials?.mode).toBe('blank');
    expect(sheet.cards).toHaveLength(25);
    const html = renderToStaticMarkup(createElement(SheetPage, { def }));
    expect(html).toContain('点（増えるたびに、左から1つぬる）');
    expect(html).toContain('ラウンドの記録（選んだカードを書く）');
    expect(html).toContain('合計は、赤・青・緑・黄・紫・橙・桃・灰・水・茶のマスの印の数を足したもの。');
  });
});
