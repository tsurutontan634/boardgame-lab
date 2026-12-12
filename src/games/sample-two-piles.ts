import type { GameDef } from '../engine';

// 山が2つあるゲームの見本。
//
// 「選ぶ山」から毎ラウンド3枚が場に出て、全員が同時に1枚を選ぶ。場に出たカードは、
// 選ばれたかどうかにかかわらず、すべて「効果の山」に加わる。毎ラウンド、効果の山から
// ラウンドの数だけめくり、めくられたカードを選んでいた人に効果が出る。
// ラウンドが進むほどめくる枚数が増えるので、得られるものがふくらんでいく。
//
// 次のラウンドに出る3枚も、場のうしろに先に見せておく。
// 終わり方（終了フラグ）は3つで、どれか1つでも当てはまったら、そのラウンドで終わる：
// 誰かの得点が50に届く / 誰かのコインが20に届く / 選ぶ山がなくなる（12ラウンド）。
// 得点を伸ばすゲームなので、1人でも遊べる。
//
// 新しい部品（効果の山、めくる枚数が増える、場を片づける、先に見せる、終了フラグ）を確かめるための題材で、
// 数値のバランスは調整していない。
export const sampleTwoPiles: GameDef = {
  schema: 1,
  id: 'sample-two-piles',
  name: 'ふたつの山（見本）',
  summary:
    '場に出たカードから毎ラウンド1枚を選ぶ。出たカードはすべて「効果の山」に加わり、そこからめくられるたびに、選んでいた人に効果が出る。めくる枚数は毎ラウンド1枚ずつ増える。終わり方は3つあり、どれか1つで終わる。',
  players: { min: 1, max: null },
  counters: [
    { id: 'coin', name: 'コイン', initial: 0, token: 'coin' },
    { id: 'point', name: '得点', initial: 0, token: 'star' },
  ],
  cards: [
    {
      id: 'field',
      icon: 'art:wheat',
      color: 'green',
      name: '畑',
      copies: 6,
      tags: ['生産'],
      effects: [{ when: 'onReveal', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 1 } } }],
    },
    {
      id: 'orchard',
      icon: 'art:apple',
      color: 'green',
      name: '果樹園',
      copies: 4,
      tags: ['生産'],
      effects: [{ when: 'onReveal', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 2 } } }],
    },
    {
      id: 'market',
      icon: 'art:cart',
      color: 'yellow',
      name: '市',
      copies: 4,
      tags: ['お店'],
      effects: [
        { when: 'onReveal', action: { type: 'convert', from: 'coin', fromAmount: 2, to: 'point', toAmount: 3 } },
      ],
    },
    {
      id: 'festival',
      icon: 'art:lantern',
      color: 'yellow',
      name: '祭り',
      copies: 4,
      tags: ['催し'],
      effects: [{ when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } }],
    },
    {
      id: 'workshop',
      icon: 'art:hammer',
      color: 'blue',
      name: '工房',
      copies: 4,
      tags: ['建物'],
      effects: [{ when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 2 } } }],
    },
    {
      id: 'tower',
      icon: 'art:tower',
      color: 'blue',
      name: '塔',
      copies: 3,
      tags: ['建物'],
      effects: [{ when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 4 } } }],
    },
    {
      id: 'peddler',
      icon: 'art:backpack',
      color: 'red',
      name: '行商人',
      copies: 3,
      tags: ['人物'],
      effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 3 } } }],
    },
    {
      id: 'collector',
      icon: 'art:magnifier',
      color: 'red',
      name: '収集家',
      copies: 3,
      tags: ['人物'],
      effects: [
        { when: 'onReveal', action: { type: 'gain', counter: 'point', amount: { type: 'perOwnCard', value: 1 } } },
      ],
    },
    {
      id: 'vault',
      icon: 'art:lock',
      color: 'purple',
      name: '金庫',
      copies: 3,
      tags: ['建物'],
      effects: [
        {
          when: 'gameEnd',
          action: { type: 'gain', counter: 'point', amount: { type: 'perCounter', counter: 'coin', per: 3, value: 1 } },
        },
      ],
    },
    {
      id: 'storyteller',
      icon: 'art:scroll',
      color: 'purple',
      name: '語り部',
      copies: 2,
      tags: ['人物'],
      effects: [
        {
          when: 'onReveal',
          action: { type: 'gain', counter: 'point', amount: { type: 'perOwnCard', tag: '建物', value: 1 } },
        },
      ],
    },
  ],
  deck: { whenEmpty: 'end' },
  phases: [
    { type: 'trigger', count: 1, grow: 1, stack: 'match' },
    { type: 'reveal', count: 3, preview: true },
    { type: 'choose' },
    { type: 'clear' },
  ],
  end: {
    goals: [
      { counter: 'point', value: 50 },
      { counter: 'coin', value: 20 },
    ],
  },
  victory: { counter: 'point', tiebreak: 'coin' },
};
