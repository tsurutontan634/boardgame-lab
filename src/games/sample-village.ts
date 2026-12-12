import type { GameDef } from '../engine';

// サンプルゲーム。共通の山札から毎ラウンド3枚が公開され、
// 全員が同時に1枚を選んで自分の場に置く。選んだカードは次のラウンドから効く。
// エンジンと画面を確かめるための題材で、数値のバランスは調整していない。
export const sampleVillage: GameDef = {
  schema: 1,
  id: 'sample-village',
  name: '小さな村づくり',
  summary:
    '共通の山札から毎ラウンド3枚が公開される。全員が同時に1枚を選んで自分の村に置き、10ラウンド後の得点を競う。',
  players: { min: 2, max: null },
  counters: [
    { id: 'coin', name: 'コイン', initial: 2, token: 'coin' },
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
      effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 1 } } }],
    },
    {
      id: 'market',
      icon: 'art:cart',
      color: 'green',
      name: '市場',
      copies: 4,
      cost: { counter: 'coin', amount: 3 },
      tags: ['生産'],
      effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 2 } } }],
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
      id: 'workshop',
      icon: 'art:hammer',
      color: 'blue',
      name: '工房',
      copies: 4,
      cost: { counter: 'coin', amount: 4 },
      tags: ['建物'],
      effects: [{ when: 'everyRound', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 1 } } }],
    },
    {
      id: 'trading-post',
      icon: 'art:exchange',
      color: 'blue',
      name: '交易所',
      copies: 3,
      cost: { counter: 'coin', amount: 2 },
      tags: ['建物'],
      effects: [
        { when: 'everyRound', action: { type: 'convert', from: 'coin', fromAmount: 2, to: 'point', toAmount: 2 } },
      ],
    },
    {
      id: 'festival',
      icon: 'art:lantern',
      color: 'yellow',
      name: '祭り',
      copies: 4,
      cost: { counter: 'coin', amount: 1 },
      tags: ['催し'],
      effects: [{ when: 'onceNext', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 2 } } }],
    },
    {
      id: 'monument',
      icon: 'art:monument',
      color: 'blue',
      name: '記念碑',
      copies: 3,
      cost: { counter: 'coin', amount: 6 },
      tags: ['建物'],
      effects: [{ when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 7 } } }],
    },
    {
      id: 'collector',
      icon: 'art:magnifier',
      color: 'red',
      name: '収集家',
      copies: 3,
      cost: { counter: 'coin', amount: 3 },
      tags: ['人物'],
      effects: [
        { when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'perOwnCard', value: 1 } } },
      ],
    },
    {
      id: 'vault',
      icon: 'art:lock',
      color: 'blue',
      name: '金庫',
      copies: 3,
      cost: { counter: 'coin', amount: 2 },
      tags: ['建物'],
      effects: [
        {
          when: 'gameEnd',
          action: { type: 'gain', counter: 'point', amount: { type: 'perCounter', counter: 'coin', per: 3, value: 1 } },
        },
      ],
    },
    {
      id: 'guild',
      icon: 'art:friends',
      color: 'red',
      name: '組合',
      copies: 3,
      cost: { counter: 'coin', amount: 3 },
      tags: ['人物'],
      effects: [
        {
          when: 'gameEnd',
          action: { type: 'gain', counter: 'point', amount: { type: 'perOwnCard', tag: '建物', value: 2 } },
        },
      ],
    },
  ],
  deck: { whenEmpty: 'reshuffle' },
  phases: [
    { type: 'reveal', count: 3 },
    { type: 'resolve' },
    { type: 'choose', pass: { counter: 'coin', amount: 1 } },
  ],
  end: { rounds: 10 },
  victory: { counter: 'point', tiebreak: 'coin' },
};
