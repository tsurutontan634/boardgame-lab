import type { GameDef } from '../engine';
import { sampleTwoPiles } from './sample-two-piles';

// 「ふたつの山（見本）」に、3つ目の山（特殊カードの山）を足した見本。
//
// 毎ラウンド、特殊カードの山から1枚が表になる。各自は、場の1枚か特殊カードのどちらか1つを選ぶ。
// 特殊カードは選んだ人だけが持ち、効果を得る。表になった特殊カードは、ラウンドの終わりにゲームから除く。
// 「拡張枠」を持つ人は、効果の山から余分にめくられる別の枠のカードからも、効果を得られる。
//
// 特殊カードの種類と数値は、しくみを試すための仮のもの。バランスは調整していない。
export const sampleThreePiles: GameDef = {
  ...sampleTwoPiles,
  id: 'sample-three-piles',
  name: 'みっつの山（見本）',
  summary:
    '「ふたつの山」に特殊カードの山を足したもの。毎ラウンド特殊カードが1枚表になり、場のカードの代わりに選べる。拡張枠を持つと、効果の山から余分にめくられる枠の効果も得られる。',
  specials: [
    {
      id: 'expand',
      icon: 'art:window',
      color: 'orange',
      name: '拡張枠',
      copies: 4,
      effects: [{ when: 'onAcquire', action: { type: 'slot' } }],
    },
    {
      id: 'purse',
      icon: 'art:purse',
      color: 'yellow',
      name: '財布',
      copies: 4,
      effects: [{ when: 'onAcquire', action: { type: 'gain', counter: 'coin', amount: { type: 'fixed', value: 4 } } }],
    },
    {
      id: 'monument',
      icon: 'art:monument',
      color: 'purple',
      name: '記念碑',
      copies: 4,
      effects: [{ when: 'gameEnd', action: { type: 'gain', counter: 'point', amount: { type: 'fixed', value: 6 } } }],
    },
    {
      id: 'exchange',
      icon: 'art:scales',
      color: 'blue',
      name: '両替所',
      copies: 4,
      effects: [{ when: 'onAcquire', action: { type: 'convert', from: 'coin', fromAmount: 3, to: 'point', toAmount: 5 } }],
    },
    {
      id: 'greedy',
      icon: 'art:hand',
      color: 'green',
      name: '欲ばり',
      copies: 4,
      effects: [{ when: 'onAcquire', action: { type: 'extraPick' } }],
    },
  ],
  phases: [
    { type: 'trigger', count: 1, grow: 1, stack: 'match' },
    { type: 'reveal', count: 3, preview: true },
    { type: 'special' },
    { type: 'choose' },
    { type: 'clear' },
  ],
};
