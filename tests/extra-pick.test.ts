import { describe, expect, it } from 'vitest';
import {
  choiceOptions,
  createGame,
  describeRules,
  isLegalChoice,
  parseGameDef,
  resolveChoices,
  simulate,
  submitChoice,
  validateDef,
  type CardDef,
  type Choice,
  type GameDef,
  type GameState,
} from '../src/engine';
import { sampleThreePiles } from '../src/games/sample-three-piles';
import { DEFAULT_SETTINGS } from '../src/online/protocol';
import { choose, createRoom, join, start, youView } from '../src/online/room';

// 「次のラウンドに、もう1枚選べる」（action: extraPick）

const PASS: Choice = { type: 'pass' };
const take = (fieldIndex: number): Choice => ({ type: 'take', fieldIndex });

const point = (value: number) =>
  ({ when: 'onAcquire', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value } } }) as const;

/** 場に a・b・c の3種類。greedy を選ぶと、次のラウンドにもう1枚。 */
const cards: CardDef[] = [
  { id: 'a', name: 'a', copies: 20, effects: [point(1)] },
  { id: 'b', name: 'b', copies: 20, effects: [point(2)] },
  { id: 'greedy', name: '欲ばり', copies: 20, effects: [{ when: 'onAcquire', action: { type: 'extraPick' } }] },
];

function makeDef(): GameDef {
  return {
    schema: 1,
    id: 'extra',
    name: 'もう1枚',
    summary: '',
    players: { min: 1, max: null },
    counters: [{ id: 'point', name: '得点', initial: 0 }],
    cards,
    deck: { whenEmpty: 'reshuffle' },
    phases: [{ type: 'reveal', count: 4 }, { type: 'choose', pass: { counter: 'point', amount: 5 } }],
    end: { rounds: 5 },
    victory: { counter: 'point' },
  };
}

function choices(def: GameDef, state: GameState, list: Choice[]): GameState {
  let s = state;
  list.forEach((c, i) => (s = submitChoice(def, s, i, c)));
  return resolveChoices(def, s);
}

/** 場に欲ばりが出ている状態を作る（並びを決め打ち）。 */
function withField(def: GameDef, players: string[], field: string[]): GameState {
  const s = createGame(def, players, 1);
  return { ...s, field: field.slice() };
}

describe('もう1枚選べる', () => {
  const def = makeDef();

  it('選んだラウンドには使えず、次のラウンドに、選び終えたあとでもう1枚選ぶ', () => {
    let s = withField(def, ['A', 'B'], ['greedy', 'a', 'b', 'a']);
    s = choices(def, s, [take(0), take(1)]);
    // 1ラウンド目はそのまま終わる
    expect(s.round).toBe(2);
    expect(s.extraPick).toBeUndefined();
    expect(s.players[0].extraPicks).toBe(1);

    s = { ...s, field: ['a', 'b', 'a', 'b'] };
    s = choices(def, s, [take(0), take(1)]);
    // 全員が選んだあと、A だけがもう1枚選ぶ番
    expect(s.round).toBe(2);
    expect(s.awaiting).toBe('choices');
    expect(s.extraPick).toEqual([0]);
    expect(s.players[1].choice).toEqual(PASS);
    expect(s.players[0].choice).toBeNull();

    // さっき選んだ場の1枚目は選べない。B は選べない
    expect(isLegalChoice(def, s, 0, take(0))).toBe(false);
    expect(isLegalChoice(def, s, 0, take(1))).toBe(true);
    expect(isLegalChoice(def, s, 1, take(1))).toBe(false);
    const opts = choiceOptions(def, s, 0);
    expect(opts[0].reason).toBe('このラウンドに選んだカードです');

    // 同じ種類のカード（場の3枚目の a）なら選べる
    s = choices(def, s, [take(2), PASS]);
    expect(s.round).toBe(3);
    expect(s.extraPick).toBeUndefined();
    expect(s.players[0].tableau.map((c) => c.cardId)).toEqual(['greedy', 'a', 'a']);
    expect(s.players[0].counters.point).toBe(2);
    expect(s.players[1].counters.point).toBe(1 + 2);
    expect(s.players[0].extraPicks).toBe(0);
    expect(s.players[0].taken).toBeUndefined();
  });

  it('「もう1枚」をパスしても、パスでもらえる数値はない', () => {
    let s = withField(def, ['A'], ['greedy', 'a', 'b', 'a']);
    s = choices(def, s, [take(0)]);
    s = { ...s, field: ['a', 'b', 'a', 'b'] };
    s = choices(def, s, [PASS]);
    expect(s.players[0].counters.point).toBe(5);
    s = choices(def, s, [PASS]);
    expect(s.players[0].counters.point).toBe(5);
    expect(s.round).toBe(3);
  });

  it('2枚持っていれば、2回もう1枚選べる', () => {
    let s = withField(def, ['A'], ['greedy', 'greedy', 'a', 'b']);
    s = choices(def, s, [take(0)]);
    s = { ...s, field: ['greedy', 'a', 'b', 'a'] };
    s = choices(def, s, [take(0)]); // 2ラウンド目：欲ばりをもう1枚（使えるのは3ラウンド目から）
    s = choices(def, s, [take(1)]); // もう1枚
    expect(s.round).toBe(3);
    expect(s.players[0].extraPicks).toBe(1);
    s = { ...s, field: ['a', 'b', 'a', 'b'] };
    s = choices(def, s, [take(0)]);
    s = choices(def, s, [take(1)]);
    expect(s.round).toBe(4);
  });

  it('文章・読み込み・チェックに入る', () => {
    const text = describeRules(def)
      .flatMap((sec) => sec.lines)
      .join('\n');
    expect(text).toContain('もう1枚選んでよい');
    const parsed = parseGameDef(JSON.parse(JSON.stringify(def)));
    expect(parsed.ok && parsed.def.cards[2].effects[0].action.type).toBe('extraPick');
    expect(validateDef(def).filter((i) => i.level === 'error')).toEqual([]);
    const wrong: GameDef = {
      ...def,
      cards: [...cards.slice(0, 2), { ...cards[2], effects: [{ when: 'everyRound', action: { type: 'extraPick' } }] }],
    };
    expect(validateDef(wrong).some((i) => i.message.includes('「もう1枚選べる」が「選んだとき」以外'))).toBe(true);
  });

  it('ボットが最後まで遊べる（見本にも入っている）', () => {
    expect(simulate(def, { players: 3, games: 5, seed: 2 }).endCodes.limit).toBe(0);
    expect(simulate(sampleThreePiles, { players: 4, games: 5, seed: 3 }).endCodes.limit).toBe(0);
  });

  it('部屋では、選ぶ番の人だけを待つ', () => {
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
    const joined = join(room, ctx, 'key-guest', 'ゲスト', true);
    expect(joined.ok).toBe(true);
    const g = joined.ok ? joined.memberId : '';
    ctx.online.add(g);
    expect(start(room, ctx, 'm1', 4).ok).toBe(true);
    const n = room.gameNumber;
    room.game!.field = ['greedy', 'a', 'b', 'a'];
    choose(room, ctx, 'm1', n, 1, take(0));
    choose(room, ctx, g, n, 1, take(1));
    room.game!.field = ['a', 'b', 'a', 'b'];
    choose(room, ctx, 'm1', n, 2, take(0));
    choose(room, ctx, g, n, 2, take(1));
    // ホストだけがもう1枚。ゲストにはパスが入っていて、取り消せない
    expect(room.game!.extraPick).toEqual([0]);
    expect(room.choices).toEqual([null, PASS]);
    choose(room, ctx, g, n, 2, null);
    expect(room.choices).toEqual([null, PASS]);
    expect(youView(room, 'm1')?.mine?.extraPick).toEqual({ picking: true, taken: [take(0)] });
    expect(youView(room, g)?.mine?.extraPick?.picking).toBe(false);

    choose(room, ctx, 'm1', n, 2, take(2));
    expect(room.game!.round).toBe(3);
    expect(room.game!.extraPick).toBeUndefined();
    expect(room.choices).toEqual([null, null]);
  });
});
