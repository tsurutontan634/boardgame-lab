import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  addSpecial,
  buildSheet,
  choiceOptions,
  describeFinish,
  newSpecial,
  createGame,
  createTable,
  describeRules,
  parseGameDef,
  replayTable,
  resolveChoices,
  simulate,
  submitChoice,
  upgradeState,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { games } from '../src/games';
import { sampleThreePiles } from '../src/games/sample-three-piles';
import { DEFAULT_SETTINGS } from '../src/online/protocol';
import { EditorPage } from '../src/ui/editor/EditorPage';
import { SheetPage } from '../src/ui/paper/SheetPage';
import { choose, createRoom, sharedView, start, youView } from '../src/online/room';

const PASS: Choice = { type: 'pass' };
const TAKE: Choice = { type: 'take', fieldIndex: 0 };
const SPECIAL: Choice = { type: 'special', index: 0 };

const onReveal = (value: number) =>
  ({ when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value } } }) as const;

/** 選ぶ山のカード。効果の山から出たとき、選んでいた人の得点+1。 */
const plain: CardDef = { id: 'a', name: 'a', copies: 30, effects: [onReveal(1)] };

/** 拡張枠を1つ増やす特殊カード。 */
const slot = (copies = 5): CardDef => ({
  id: 'slot',
  name: '拡張枠',
  copies,
  effects: [{ when: 'onAcquire', action: { type: 'slot' } }],
});

/** 選んだときにコイン+5の特殊カード。 */
const purse = (copies = 5): CardDef => ({
  id: 'purse',
  name: '財布',
  copies,
  effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 5 } } }],
});

/**
 * 効果の山から1枚 → 選ぶ山から3枚 → 特殊カードを1枚表にする → 選ぶ → 片づける。
 * 同じカードを何度選んでも、出た1枚につき効果は1回（single）。
 */
function makeDef(specials: CardDef[], overrides: Partial<GameDef> = {}): GameDef {
  return {
    schema: 1,
    id: 'specials',
    name: '特殊カードのテスト',
    summary: '',
    players: { min: 1, max: null },
    counters: [
      { id: 'coin', name: 'コイン', initial: 0 },
      { id: 'point', name: '得点', initial: 0 },
    ],
    cards: [plain],
    specials,
    deck: { whenEmpty: 'continue' },
    phases: [
      { type: 'trigger', count: 1, stack: 'single' },
      { type: 'reveal', count: 3 },
      { type: 'special' },
      { type: 'choose' },
      { type: 'clear' },
    ],
    end: { rounds: 5 },
    victory: { counter: 'point' },
    ...overrides,
  };
}

function play(def: GameDef, state: GameState, choices: Choice[]): GameState {
  let s = state;
  choices.forEach((choice, i) => (s = submitChoice(def, s, i, choice)));
  return resolveChoices(def, s);
}

describe('特殊カードの山', () => {
  it('毎ラウンド1枚表になり、場の1枚の代わりに選べる', () => {
    const def = makeDef([purse()]);
    const s = createGame(def, ['A', 'B'], 1);
    expect(s.specialField).toEqual(['purse']);
    expect(s.specialDeck).toHaveLength(4);

    const options = choiceOptions(def, s, 0).map((o) => o.choice.type);
    expect(options).toEqual(['take', 'take', 'take', 'special', 'pass']);

    const next = play(def, s, [SPECIAL, TAKE]);
    const [a, b] = next.players;
    // 特殊カードを選んだ人は持ち物になり、選んだときの効果を得る。場のカードは選んでいない
    expect(a.specials?.map((c) => c.cardId)).toEqual(['purse']);
    expect(a.counters.coin).toBe(5);
    expect(a.tableau).toHaveLength(0);
    // 場のカードを選んだ人は、特殊カードを持たない
    expect(b.specials ?? []).toHaveLength(0);
    expect(b.counters.coin).toBe(0);
    expect(b.tableau.map((c) => c.cardId)).toEqual(['a']);
  });

  it('同じ特殊カードを何人でも選べる', () => {
    const def = makeDef([purse()]);
    const next = play(def, createGame(def, ['A', 'B', 'C'], 1), [SPECIAL, SPECIAL, SPECIAL]);
    expect(next.players.map((p) => p.counters.coin)).toEqual([5, 5, 5]);
  });

  it('表にした特殊カードはラウンドの終わりにゲームから除き、山がなくなったらもう出ない', () => {
    const def = makeDef([purse(2)]);
    let s = createGame(def, ['A'], 1);
    expect(s.specialField).toEqual(['purse']);
    s = play(def, s, [PASS]);
    expect(s.specialField).toEqual(['purse']);
    expect(s.specialDeck).toHaveLength(0);
    s = play(def, s, [PASS]);
    // 3ラウンド目：特殊カードの山がなくなったので、もう出ない。場のカードは選べる
    expect(s.round).toBe(3);
    expect(s.specialField).toEqual([]);
    expect(choiceOptions(def, s, 0).map((o) => o.choice.type)).toEqual(['take', 'take', 'take', 'pass']);
    expect(s.log.some((l) => l.text.includes('特殊カードの山がなくなった'))).toBe(true);
  });

  it('毎ラウンドの効果とゲーム終了時の効果は、持っている特殊カードでも出る', () => {
    const def = makeDef(
      [
        {
          id: 'farm',
          name: '農場',
          copies: 5,
          effects: [
            { when: 'everyRound', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 1 } } },
            { when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 10 } } },
          ],
        },
      ],
      {
        phases: [
          { type: 'reveal', count: 3 },
          { type: 'special' },
          { type: 'choose' },
          { type: 'resolve' },
          { type: 'clear' },
        ],
        end: { rounds: 3 },
      },
    );
    let s = createGame(def, ['A'], 1);
    s = play(def, s, [SPECIAL]);
    s = play(def, s, [PASS]);
    s = play(def, s, [PASS]);
    expect(s.status).toBe('ended');
    expect(s.players[0].counters.coin).toBe(3);
    expect(s.players[0].counters.point).toBe(10);
  });

  it('特殊カードを使っても、選ぶ山の並びは変わらない', () => {
    const without = createGame(makeDef([], { specials: undefined }), ['A'], 42);
    const withSpecials = createGame(makeDef([purse()]), ['A'], 42);
    expect(withSpecials.field).toEqual(without.field);
    expect(withSpecials.deck).toEqual(without.deck);
  });

  it('前の版で保存した状態にも、特殊カードの項目を補う', () => {
    const old = createGame(makeDef([], { specials: undefined }), ['A'], 1) as Partial<GameState>;
    delete old.specialDeck;
    delete old.specialField;
    delete old.effectExtra;
    delete old.slotsShown;
    const s = upgradeState(old as GameState);
    expect(s.specialDeck).toEqual([]);
    expect(s.specialField).toEqual([]);
    expect(s.effectExtra).toEqual([]);
    expect(s.slotsShown).toBe(0);
  });
});

describe('拡張枠', () => {
  it('拡張枠を持つ人だけが、別の枠のカードの効果を得る', () => {
    const def = makeDef([slot()]);
    let s = createGame(def, ['A', 'B'], 3);
    // 1ラウンド目：ふたりとも「a」を選ぶ
    s = play(def, s, [TAKE, TAKE]);
    // 2ラウンド目のはじめ：効果の山から1枚。ふたりとも+1。まだ誰も拡張枠を持たないので、別の枠はない
    expect(s.effectField).toEqual(['a']);
    expect(s.effectExtra).toEqual([]);
    expect(s.players.map((p) => p.counters.point)).toEqual([1, 1]);
    // A は拡張枠、B は「a」をもう1枚
    s = play(def, s, [SPECIAL, TAKE]);
    expect(s.players[0].slots).toBe(1);
    // 3ラウンド目のはじめ：ふつうの枠に1枚、別の枠に1枚。B は「a」を持っていても、拡張枠がないので別の枠の効果は得られない
    expect(s.effectField).toEqual(['a']);
    expect(s.effectExtra).toEqual(['a']);
    expect(s.players.map((p) => p.counters.point)).toEqual([3, 2]);
  });

  it('拡張枠を2つ持てば、別の枠も2枚になる', () => {
    const def = makeDef([slot()]);
    let s = createGame(def, ['A', 'B'], 3);
    s = play(def, s, [TAKE, TAKE]);
    s = play(def, s, [SPECIAL, TAKE]);
    s = play(def, s, [SPECIAL, PASS]);
    expect(s.players[0].slots).toBe(2);
    expect(s.effectField).toHaveLength(1);
    expect(s.effectExtra).toHaveLength(2);
    expect(s.log.some((l) => l.text.startsWith('拡張枠に：'))).toBe(true);
  });

  it('別の枠のカードも、片づけると効果の山の捨て札へ行く（カードは減らない）', () => {
    const def = makeDef([slot()]);
    let s = createGame(def, ['A'], 3);
    s = play(def, s, [TAKE]);
    s = play(def, s, [SPECIAL]);
    s = play(def, s, [PASS]);
    const total = s.deck.length + s.field.length + s.effectDeck.length + s.effectField.length + s.effectExtra.length + s.effectDiscard.length;
    expect(total).toBe(30);
  });

  it('紙で遊ぶときは、これまでに出た拡張枠の数だけ余分にめくる', () => {
    const def = makeDef([slot()]);
    let s = createTable(def, 3);
    expect(s.specialDeck).toHaveLength(5);
    // 1ラウンド目：効果の山（空）→ 場 → 選ぶ。特殊カード（拡張枠）は止まらずに表になり、選ぶ時間に見せる
    const first = replayTable(def, 3, 3);
    expect(first.step?.phase.type).toBe('choose');
    expect(first.state.specialField).toEqual(['slot']);
    expect(first.state.slotsShown).toBe(1);
    // 2ラウンド目の効果の山：ふつうの枠1枚と、別の枠1枚
    const second = replayTable(def, 3, 4);
    expect(second.step?.phase.type).toBe('trigger');
    expect(second.state.effectField).toHaveLength(1);
    expect(second.state.effectExtra).toHaveLength(1);
    s = second.state;
    expect(s.players).toHaveLength(0);
  });
});

describe('定義の読み書きとチェック、ルール文', () => {
  it('特殊カードと拡張枠を、ファイルから読み直せる', () => {
    const def = makeDef([slot(), purse()]);
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.def.specials).toEqual(def.specials);
    expect(parsed.def.phases).toEqual(def.phases);
  });

  it('見本のような定義には、エラーが出ない', () => {
    const issues = validateDef(makeDef([slot(), purse()]));
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
  });

  it('ふつうのカードと同じ番号の特殊カードはエラー', () => {
    const issues = validateDef(makeDef([{ ...purse(), id: 'a' }]));
    expect(issues.some((i) => i.level === 'error' && i.where === 'specials.a')).toBe(true);
  });

  it('表にするフェーズがないのに特殊カードがあると、知らせる', () => {
    const def = makeDef([purse()], {
      phases: [{ type: 'trigger', count: 1 }, { type: 'reveal', count: 3 }, { type: 'choose' }, { type: 'clear' }],
    });
    expect(validateDef(def).some((i) => i.where === 'specials' && i.message.includes('表にするフェーズがありません'))).toBe(true);
    // そのときは、特殊カードの山も作らない
    expect(createGame(def, ['A'], 1).specialDeck).toEqual([]);
  });

  it('ルール文に、特殊カードの山と拡張枠の説明が入る', () => {
    const text = describeRules(makeDef([slot()]))
      .flatMap((s) => s.lines)
      .join('\n');
    expect(text).toContain('「特殊カードの山」にする');
    expect(text).toContain('特殊カードを表にする：');
    expect(text).toContain('表になっている特殊カードを選んでもよい');
    expect(text).toContain('拡張枠の数だけ余分にめくって別の枠に置く');
  });
});

describe('見本「みっつの山」', () => {
  it('見本の一覧に入っていて、エラーがない', () => {
    expect(games.map((g) => g.id)).toContain('sample-three-piles');
    expect(validateDef(sampleThreePiles).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('ボットが最後まで遊べる', () => {
    const report = simulate(sampleThreePiles, { players: 4, games: 4, seed: 1 });
    expect(report.games).toBe(4);
    expect(report.endCodes.limit).toBe(0);
  });

  it('シートに特殊カードのチェック欄と、拡張枠の欄が出る', () => {
    const sheet = buildSheet(sampleThreePiles);
    expect(sheet.specials?.mode).toBe('list');
    expect(sheet.slots).toBe(true);
    const html = renderToStaticMarkup(createElement(SheetPage, { def: sampleThreePiles }));
    expect(html).toContain('特殊カード（選んだらチェック）');
    expect(html).toContain('拡張枠');
    expect(html).toContain('記念碑');
  });

  it('特殊カードの種類が多いゲームでは、シートは名前を書きこむ空欄になる', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ ...purse(1), id: `p${i}`, name: `財布${i}` }));
    const sheet = buildSheet(makeDef(many));
    expect(sheet.specials).toEqual({ mode: 'blank', rows: 6 });
  });

  it('紙の「ゲーム終了」に、特殊カードのゲーム終了時の効果が入る', () => {
    expect(describeFinish(sampleThreePiles).join('\n')).toContain('特殊カード「記念碑」を持っている人：1枚につき 得点+6');
  });

  it('エディタに特殊カードの区切りが出て、特殊カードを編集できる', () => {
    const html = renderToStaticMarkup(createElement(EditorPage, { def: sampleThreePiles }));
    expect(html).toContain('特殊カード（なくてもよい）');
    expect(html).toContain('特殊カード「拡張枠」を編集');
  });

  it('特殊カードを足すと、選ぶ前に「特殊カードを表にする」も足す', () => {
    const def = makeDef([], { specials: undefined, phases: [{ type: 'reveal', count: 3 }, { type: 'choose' }] });
    const next = addSpecial(def, newSpecial(def));
    expect(next.phases.map((p) => p.type)).toEqual(['reveal', 'special', 'choose']);
    expect(next.specials?.[0].id).toBe('s1');
    // もうあるときは、流れはそのまま
    expect(addSpecial(next, newSpecial(next)).phases).toHaveLength(3);
  });
});

describe('ボットと部屋', () => {
  it('ボットのテストが特殊カードも選び、選ばれた回数を数える', () => {
    const def = makeDef([slot(), purse()]);
    const report = simulate(def, { players: 3, games: 6, seed: 5 });
    expect(report.games).toBe(6);
    expect(report.cards.slot.seen).toBeGreaterThan(0);
    expect(report.cards.slot.taken + report.cards.purse.taken).toBeGreaterThan(0);
  });

  it('部屋で特殊カードを選べて、全員に特殊カードの様子が届く', () => {
    const def = makeDef([purse()]);
    const room = createRoom({
      code: 'ABCDE',
      def,
      settings: DEFAULT_SETTINGS,
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays: true,
      now: 1000,
    });
    const ctx = { now: 1000, online: new Set(['m1']) };
    expect(start(room, ctx, 'm1', 1).ok).toBe(true);
    expect(sharedView(room, ctx).game?.special).toEqual({ field: ['purse'], deck: 4 });

    expect(choose(room, ctx, 'm1', 1, 1, SPECIAL).ok).toBe(true);
    const mine = youView(room, 'm1')?.mine;
    expect(mine?.specials?.map((c) => c.cardId)).toEqual(['purse']);
    expect(mine?.counters.coin).toBe(5);
    expect(sharedView(room, ctx).game?.picks?.cards).toContainEqual({ cardId: 'purse', count: 1 });
  });

  it('範囲の外の特殊カードは選べない', () => {
    const def = makeDef([purse()]);
    const room = createRoom({
      code: 'ABCDE',
      def,
      settings: DEFAULT_SETTINGS,
      hostKeyHash: 'key-host',
      hostName: 'ホスト',
      hostPlays: true,
      now: 1000,
    });
    const ctx = { now: 1000, online: new Set(['m1']) };
    start(room, ctx, 'm1', 1);
    expect(choose(room, ctx, 'm1', 1, 1, { type: 'special', index: 3 }).ok).toBe(false);
  });
});
