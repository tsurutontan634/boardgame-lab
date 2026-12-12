import type { CardDef, CounterDef, GameDef, PaletteColor } from '../engine';

// 紙とペンで遊ぶことを前提にした、10色の点を集めるゲーム（友達の案、2026-12-12）。
//
// - 書いたもの・手に入れたものを消さない：払う・変換する・減らす効果はない。コインもコストもない
// - 10色あり、1色20点まで（最大200点）。10色の合計点で勝敗を決める
// - 場から選んだカードは、あとで効果の山から同じカードが出たときに、はじめてその色の点になる（1枚につき1点）。
//   同じカードを2回選んでいたら、効果の山から2枚出たときに2点（1枚を2回は数えない）
// - 効果の山からは、ラウンド数と同じ枚数をめくる。場には毎ラウンド3枚
// - 選ぶ山に「宝石」（すぐにその色+3）と「包み」（すぐに2色を+1ずつ）も入れる
// - 特殊カードの山あり。いまは「拡張枠」「次のラウンドにもう1枚」だけ（条件つきの効果は相談中）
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

/** 卓の色（table.css の --pc-*）と同じ色。宝石の絵に使う。 */
const HEX: Record<PaletteColor, string> = {
  red: '#d8483b',
  blue: '#2e7dd1',
  green: '#3c9a4f',
  yellow: '#e3b021',
  purple: '#8458c4',
  orange: '#e7812f',
  pink: '#dd6597',
  gray: '#6d7784',
  cyan: '#2aa7b8',
  brown: '#8a5a34',
};

/** その色の、カットの入った宝石の絵（SVG を data URI にしたもの）。 */
function gemImage(color: PaletteColor): string {
  const c = HEX[color];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
    `<path d="M6.5 3.5h11l4 5.5-9.5 12.5L2.5 9z" fill="${c}"/>` +
    `<path d="M6.5 3.5h11l4 5.5h-19z" fill="#fff" fill-opacity=".35"/>` +
    `<path d="M12 21.5 8.2 9h7.6z" fill="#000" fill-opacity=".12"/>` +
    `<path d="M8.6 5.2h3.2l-1.6 3.8H6.3z" fill="#fff" fill-opacity=".8"/>` +
    `<path d="M2.5 9h19M8.2 9 12 21.5 15.8 9M6.5 3.5 8.2 9l3.8-5.5L15.8 9l1.7-5.5" fill="none" stroke="#000" stroke-opacity=".3" stroke-width=".6" stroke-linejoin="round"/>` +
    `</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// 宝石：選んだとき、すぐにその色+3（各色1枚＝10枚）
const gems: CardDef[] = COLORS.map((c) => ({
  id: `gem-${c.id}`,
  icon: '💎',
  image: gemImage(c.palette),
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
    icon: '🎁',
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

// 特殊カード：いまはしくみの確認用に2種類だけ。条件つきの効果（レリック風）は、友達と中身を決めてから足す
const specials: CardDef[] = [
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
