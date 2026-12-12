import type { CardDef, CounterDef, GameDef, PaletteColor } from '../engine';

// 紙とペンで遊ぶことを前提にした、10色の点を集めるゲーム（友達の案、2026-12-12）。
//
// - 書いたもの・手に入れたものを消さない：払う・変換する・減らす効果はない。コインもコストもない
// - 10色あり、1色20点まで（最大200点）。10色の合計点で勝敗を決める
// - 場から選んだカードは、あとで効果の山から同じカードが出たときに、はじめてその色の点になる（1枚につき1点）。
//   同じカードを2回選んでいたら、効果の山から2枚出たときに2点（1枚を2回は数えない）
// - 効果の山からは、ラウンド数と同じ枚数をめくる。場には毎ラウンド3枚
// - 特殊カードの山あり。能力は「すぐにその色の点をもらう」「拡張枠」「次のラウンドにもう1枚」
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
  { id: 'red', name: '赤', palette: 'red', card: 'りんご', icon: '🍎' },
  { id: 'blue', name: '青', palette: 'blue', card: 'さかな', icon: '🐟' },
  { id: 'green', name: '緑', palette: 'green', card: 'クローバー', icon: '🍀' },
  { id: 'yellow', name: '黄', palette: 'yellow', card: 'レモン', icon: '🍋' },
  { id: 'purple', name: '紫', palette: 'purple', card: 'ぶどう', icon: '🍇' },
  { id: 'orange', name: '橙', palette: 'orange', card: 'みかん', icon: '🍊' },
  { id: 'pink', name: '桃', palette: 'pink', card: 'さくら', icon: '🌸' },
  { id: 'gray', name: '灰', palette: 'gray', card: 'いし', icon: '🪨' },
  { id: 'cyan', name: '水', palette: 'cyan', card: 'しずく', icon: '💧' },
  { id: 'brown', name: '茶', palette: 'brown', card: 'くり', icon: '🌰' },
];

/** 1色の点の上限。 */
const MAX_PER_COLOR = 20;

const counters: CounterDef[] = [
  ...COLORS.map((c) => ({ id: c.id, name: c.name, initial: 0, max: MAX_PER_COLOR, color: c.palette })),
  { id: 'total', name: '合計', initial: 0, token: 'star', sumOf: COLORS.map((c) => c.id) },
];

const gain = (counter: string, value: number) =>
  ({ type: 'gain', counter, amount: { type: 'fixed', value } }) as const;

// 選ぶ山：各色1種類×5枚＝50枚。効果の山から出たとき、選んでいた人がその色の点を1点
const cards: CardDef[] = COLORS.map((c) => ({
  id: c.id,
  icon: c.icon,
  color: c.palette,
  name: c.card,
  tags: [c.name],
  copies: 5,
  effects: [{ when: 'onReveal', action: gain(c.id, 1) }],
}));

// 特殊カード：選んだときに、すぐにその色の点をもらう（各色1枚）
const gems: CardDef[] = COLORS.map((c) => ({
  id: `gem-${c.id}`,
  icon: '💎',
  color: c.palette,
  name: `${c.name}の宝石`,
  copies: 1,
  effects: [{ when: 'onAcquire', action: gain(c.id, 3) }],
}));

// 特殊カード：選んだときに、2色を1点ずつ（となりあう2色の組で5種類）
const pairs: CardDef[] = [0, 2, 4, 6, 8].map((i) => {
  const a = COLORS[i];
  const b = COLORS[i + 1];
  return {
    id: `pair-${a.id}-${b.id}`,
    icon: '🎁',
    color: a.palette,
    name: `${a.name}と${b.name}の包み`,
    copies: 1,
    effects: [
      { when: 'onAcquire', action: gain(a.id, 1) },
      { when: 'onAcquire', action: gain(b.id, 1) },
    ],
  };
});

const specials: CardDef[] = [
  ...gems,
  ...pairs,
  {
    id: 'expand',
    icon: '🪟',
    color: 'orange',
    name: '拡張枠',
    copies: 3,
    effects: [{ when: 'onAcquire', action: { type: 'slot' } }],
  },
  {
    id: 'greedy',
    icon: '🖐️',
    color: 'green',
    name: '欲ばり',
    copies: 2,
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
    { type: 'special' },
    { type: 'choose' },
    { type: 'clear' },
  ],
  end: { goals: [{ counter: 'total', value: COLORS.length * MAX_PER_COLOR }] },
  victory: { counter: 'total' },
};
