import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createGame,
  describeRules,
  parseGameDef,
  resolveChoices,
  submitChoice,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { EditorPage } from '../src/ui/editor/EditorPage';

// 「届いたらその場で終わる」（end.immediate）

const TAKE: Choice = { type: 'take', fieldIndex: 0 };

function play(def: GameDef, state: GameState, choices: Choice[]): GameState {
  let s = state;
  choices.forEach((choice, i) => (s = submitChoice(def, s, i, choice)));
  return resolveChoices(def, s);
}

/** 選ぶとコイン+5。毎ラウンドの終わりに、選んだカード1枚ごとに得点+1。ゲーム終了時に得点+10。 */
function chooseDef(immediate: boolean): GameDef {
  return {
    schema: 1,
    id: 'imm',
    name: 'その場で終わる',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [
      {
        id: 'a',
        name: 'a',
        copies: 30,
        effects: [
          { when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 5 } } },
          { when: 'everyRound', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } },
          { when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 10 } } },
        ],
      },
    ],
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 3 }, { type: 'choose' }, { type: 'resolve' }],
    end: { goals: [{ counter: 'coin', value: 5 }], ...(immediate ? { immediate: true } : {}) },
    victory: { counter: 'point' },
  };
}

describe('届いたらその場で終わる', () => {
  it('選んで届いたら、そのあとの手順（毎ラウンドの効果）は行わずに終わる', () => {
    const def = chooseDef(true);
    const s = play(def, createGame(def, ['A', 'B'], 1), [TAKE, { type: 'pass' }]);
    expect(s.status).toBe('ended');
    expect(s.endCode).toBe('counter');
    expect(s.endReason).toContain('その場で終了');
    // 毎ラウンドの効果（+1）は出ない。ゲーム終了時の効果（+10）は出る
    expect(s.players[0].counters).toEqual({ coin: 5, point: 10 });
  });

  it('ふだんは、ラウンドの終わりまで進めてから終わる', () => {
    const def = chooseDef(false);
    const s = play(def, createGame(def, ['A', 'B'], 1), [TAKE, { type: 'pass' }]);
    expect(s.status).toBe('ended');
    expect(s.players[0].counters).toEqual({ coin: 5, point: 11 });
  });

  it('全員の選択は、全部処理してから確かめる（同じ選択で何人届いても全員の分が入る）', () => {
    const def = chooseDef(true);
    const s = play(def, createGame(def, ['A', 'B', 'C'], 1), [TAKE, TAKE, { type: 'pass' }]);
    expect(s.status).toBe('ended');
    expect(s.players.map((p) => p.counters.coin)).toEqual([5, 5, 0]);
    expect(s.players.map((p) => p.tableau.length)).toEqual([1, 1, 0]);
  });

  it('同時にめくった効果の山のカードは、全部処理してから確かめる', () => {
    // 効果の山から2枚 → 場 → 選ぶ → 片づける。カード a は「効果の山から出たとき コイン+3」
    const def: GameDef = {
      ...chooseDef(true),
      cards: [
        {
          id: 'a',
          name: 'a',
          copies: 30,
          effects: [{ when: 'onReveal', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 3 } } }],
        },
      ],
      deck: { whenEmpty: 'continue' },
      phases: [
        { type: 'trigger', count: 2, stack: 'single' },
        { type: 'reveal', count: 3 },
        { type: 'choose' },
        { type: 'clear' },
      ],
    };
    let s = createGame(def, ['A'], 1);
    // 1ラウンド目：効果の山は空。a を選ぶ。片づけた場の3枚が効果の山の捨て札へ行く
    s = play(def, s, [TAKE]);
    // 2ラウンド目の効果の山：a が2枚。1枚目で3、2枚目で6。3で止めずに、2枚とも処理してから、選ぶ前に終わる
    expect(s.status).toBe('ended');
    expect(s.round).toBe(2);
    expect(s.effectField).toEqual(['a', 'a']);
    expect(s.players[0].counters.coin).toBe(6);
  });

  it('エディタで切り替えられる', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def: chooseDef(true) }));
    expect(html).toMatch(/checked=""\/>ラウンドの終わりを待たずに、届いた時点で終わる/);
    expect(html).toContain('以上になったら、その場で終了');
  });

  it('ルール文とシートの読み込みに入る', () => {
    const def = chooseDef(true);
    const text = describeRules(def)
      .flatMap((sec) => sec.lines)
      .join('\n');
    expect(text).toContain('コインが5以上になったら、その場で終了する。');
    expect(text).toContain('全部処理してから確かめる');

    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.end.immediate).toBe(true);
    const plain = parseGameDef(JSON.parse(JSON.stringify(chooseDef(false))));
    expect(plain.ok && 'immediate' in plain.def.end).toBe(false);
  });
});
