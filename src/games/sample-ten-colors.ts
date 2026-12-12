import type { CardDef, CounterDef, GameDef, PaletteColor } from '../engine';

// 紙とペンで遊ぶことを前提にした、10色の点を集めるゲーム（友達の案、2026-12-12）。
//
// - 書いたもの・手に入れたものを消さない：払う・変換する・減らす効果はない。コインもコストもない
// - 10色あり、1色20点まで（最大200点）。10色の合計点で勝敗を決める
// - 場から選んだカードは、あとで効果の山から同じカードが出たときに、はじめてその色の点になる（1枚につき1点）。
//   同じカードを2回選んでいたら、効果の山から2枚出たときに2点（1枚を2回は数えない）
// - 効果の山からは、ラウンド数と同じ枚数をめくる。場には毎ラウンド3枚
// - 選ぶ山に「宝石」（すぐにその色+3）と「包み」（すぐに2色を+1ずつ）も入れる
// - 特殊カードの山あり。レリック風の条件つき効果（毎ラウンド、効果の山から出たカードを見て確かめる）と、
//   拡張枠（ずっと、自分だけの枠に1枚多くめくる）、欲ばり（次のラウンドにもう1枚）。誰も選ばなかったものは山の下に戻る
// - 終わり方：誰かが10色すべて20点になった（＝合計200点）／選ぶ山がなくなった
//
// カードの枚数と特殊カードの中身・数値は仮のもの。バランスは調整していない。

interface Color {
  id: string;
  name: string;
  palette: PaletteColor;
  card: string;
  icon: string;
}

const COLORS: Color[] = [
  { id: 'red', name: '赤', palette: 'red', card: 'りんご', icon: 'art:apple' },
  { id: 'blue', name: '青', palette: 'blue', card: 'さかな', icon: 'art:fish' },
  { id: 'green', name: '緑', palette: 'green', card: 'クローバー', icon: 'art:clover' },
  { id: 'yellow', name: '黄', palette: 'yellow', card: 'レモン', icon: 'art:lemon' },
  { id: 'purple', name: '紫', palette: 'purple', card: 'ぶどう', icon: 'art:grapes' },
  { id: 'orange', name: '橙', palette: 'orange', card: 'みかん', icon: 'art:orange' },
  { id: 'pink', name: '桃', palette: 'pink', card: 'さくら', icon: 'art:sakura' },
  { id: 'gray', name: '灰', palette: 'gray', card: 'いし', icon: 'art:stone' },
  { id: 'cyan', name: '水', palette: 'cyan', card: 'しずく', icon: 'art:drop' },
  { id: 'brown', name: '茶', palette: 'brown', card: 'くり', icon: 'art:chestnut' },
];

/** 1色の点の上限。 */
const MAX_PER_COLOR = 20;

const counters: CounterDef[] = [
  ...COLORS.map((c) => ({ id: c.id, name: c.name, initial: 0, max: MAX_PER_COLOR, color: c.palette, token: 'gem' as const })),
  { id: 'total', name: '合計', initial: 0, token: 'star', sumOf: COLORS.map((c) => c.id) },
];

const gain = (counter: string, value: number) =>
  ({ type: 'gain', counter, amount: { type: 'fixed', value } }) as const;

// 選ぶ山は60枚（1ラウンドに3枚なので、ちょうど20ラウンド）。どのカードも色を1つ持ち、
// 効果の山から出たとき、選んでいた人がその色の点を1点もらう。

// ふつうのカード：各色1種類×4枚＝40枚
const plain: CardDef[] = COLORS.map((c) => ({
  id: c.id,
  icon: c.icon,
  color: c.palette,
  name: c.card,
  tags: [c.name],
  copies: 4,
  effects: [{ when: 'onReveal', action: gain(c.id, 1) }],
}));

// 宝石：選んだとき、すぐにその色+3（各色1枚＝10枚）。絵の宝石は、カードの色で塗られる
const gems: CardDef[] = COLORS.map((c) => ({
  id: `gem-${c.id}`,
  icon: 'art:gem',
  color: c.palette,
  name: `${c.name}の宝石`,
  tags: [c.name],
  copies: 1,
  effects: [
    { when: 'onAcquire', action: gain(c.id, 3) },
    { when: 'onReveal', action: gain(c.id, 1) },
  ],
}));

// 包み：選んだとき、すぐに2色を1点ずつ（となりあう2色の組で5種類×2枚＝10枚）。色は1つ目の色
const pairs: CardDef[] = [0, 2, 4, 6, 8].map((i) => {
  const a = COLORS[i];
  const b = COLORS[i + 1];
  return {
    id: `pair-${a.id}-${b.id}`,
    icon: 'art:gift',
    color: a.palette,
    name: `${a.name}と${b.name}の包み`,
    tags: [a.name],
    copies: 2,
    effects: [
      { when: 'onAcquire', action: gain(a.id, 1) },
      { when: 'onAcquire', action: gain(b.id, 1) },
      { when: 'onReveal', action: gain(a.id, 1) },
    ],
  };
});

const cards: CardDef[] = [...plain, ...gems, ...pairs];

const ALL = COLORS.map((c) => c.id);
const allColors = (value: number) => ({ type: 'gainEach', counters: ALL, value, label: '全色' }) as const;
const anyColor = (value: number) => ({ type: 'gainLowest', counters: ALL, value, label: '好きな色' }) as const;

// 特殊カード（レリック風）。一度持てばずっと効く。毎ラウンド効果の山をめくったあと、
// 場（効果の山から出たカード。自分の拡張枠のカードも含む）を見て、条件を満たしていればそのたびに効果が出る。
// 誰も選ばなかった特殊カードは、山の下に戻る（なくならない）。
// 最初の3枚は友達の例。ほかは仮に作ったもので、中身も数もバランスは調整していない。
const specials: CardDef[] = [
  {
    id: 'red-three',
    icon: 'art:apple',
    color: 'red',
    name: '三つ子のりんご',
    copies: 1,
    effects: [{ when: 'onTrigger', if: { measure: 'color', color: 'red', op: 'eq', value: 3 }, action: allColors(1) }],
  },
  {
    id: 'busy-market',
    icon: 'art:cart',
    color: 'yellow',
    name: 'にぎやかな市',
    copies: 1,
    effects: [{ when: 'onTrigger', if: { measure: 'colors', op: 'gte', value: 5 }, action: { type: 'extraPick', now: true } }],
  },
  {
    id: 'pair-bells',
    icon: 'art:friends',
    color: 'pink',
    name: 'なかよしの鈴',
    copies: 1,
    effects: [{ when: 'onTrigger', if: { measure: 'singles', op: 'eq', value: 0 }, action: anyColor(2) }],
  },
  {
    id: 'rainbow',
    icon: 'art:sparkle',
    color: 'purple',
    name: '虹のかけら',
    copies: 1,
    // 場のカードはラウンドごとに増えるので、「〇色以上」は後半いつも満たしてしまう。ちょうど5色の、中盤だけ効く形に
    effects: [{ when: 'onTrigger', if: { measure: 'colors', op: 'eq', value: 5 }, action: allColors(1) }],
  },
  {
    id: 'blue-spring',
    icon: 'art:drop',
    color: 'blue',
    name: '青い泉',
    copies: 1,
    effects: [{ when: 'onTrigger', if: { measure: 'color', color: 'blue', op: 'gte', value: 2 }, action: gain('blue', 2) }],
  },
  {
    id: 'quiet-lake',
    icon: 'art:wave',
    color: 'cyan',
    name: 'しずかな湖',
    copies: 1,
    // 序盤だけ効く
    effects: [{ when: 'onTrigger', if: { measure: 'colors', op: 'lte', value: 4 }, action: anyColor(2) }],
  },
  {
    id: 'treasure',
    icon: 'art:crown',
    color: 'yellow',
    name: '大きな宝箱',
    copies: 1,
    // 終盤だけ効く
    effects: [{ when: 'onTrigger', if: { measure: 'cards', op: 'gte', value: 15 }, action: anyColor(2) }],
  },
  {
    id: 'stone-statue',
    icon: 'art:monument',
    color: 'gray',
    name: '灰色の石像',
    copies: 1,
    effects: [{ when: 'onTrigger', if: { measure: 'color', color: 'gray', op: 'eq', value: 0 }, action: gain('gray', 1) }],
  },
  {
    id: 'twin-moon',
    icon: 'art:moon',
    color: 'purple',
    name: 'ふたつの月',
    copies: 1,
    effects: [
      { when: 'onTrigger', if: { measure: 'color', color: 'purple', op: 'eq', value: 2 }, action: gain('purple', 1) },
      { when: 'onTrigger', if: { measure: 'color', color: 'purple', op: 'eq', value: 2 }, action: gain('pink', 1) },
    ],
  },
  {
    id: 'expand',
    icon: 'art:window',
    color: 'orange',
    name: '拡張枠',
    copies: 2,
    effects: [{ when: 'onAcquire', action: { type: 'slot' } }],
  },
  {
    id: 'greedy',
    icon: 'art:hand',
    color: 'green',
    name: '欲ばり',
    copies: 1,
    effects: [{ when: 'onAcquire', action: { type: 'extraPick' } }],
  },
];

export const sampleTenColors: GameDef = {
  schema: 1,
  id: 'sample-ten-colors',
  name: '10色の山（仮）',
  summary:
    '紙とペンで遊ぶ、10色の点を集めるゲーム。場から選んだカードは、あとで効果の山から同じカードが出たときに、はじめてその色の点になる。1色20点まで、10色で最大200点。',
  players: { min: 1, max: null },
  counters,
  cards,
  specials,
  deck: { whenEmpty: 'end' },
  phases: [
    // 効果の山から、ラウンド数と同じ枚数をめくる
    { type: 'trigger', count: 1, grow: 1, stack: 'match' },
    { type: 'reveal', count: 3 },
    // 誰も選ばなかった特殊カードは山の下に戻すので、特殊カードの山がなくなりにくい
    { type: 'special', recycle: true },
    { type: 'choose' },
    { type: 'clear' },
  ],
  end: { goals: [{ counter: 'total', value: COLORS.length * MAX_PER_COLOR }] },
  victory: { counter: 'total' },
};
