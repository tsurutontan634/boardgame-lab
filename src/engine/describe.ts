// ゲーム定義から、人が読むルール文とカードの文面を作る。
// 文面は必ず定義から作るので、「書いてあるルール」と「実際の動き」が食い違わない。

import type { Action, CardDef, CardEffect, GameDef, PhaseDef, Timing } from './types';

const TIMING_LABEL: Record<Timing, string> = {
  onAcquire: '選んだとき',
  everyRound: '毎ラウンド',
  onceNext: '次の効果処理で一度だけ',
  gameEnd: 'ゲーム終了時',
};

export const PHASE_LABEL: Record<PhaseDef['type'], string> = {
  reveal: '場を公開する',
  resolve: '効果を処理する',
  choose: '全員が同時に選ぶ',
};

function name(def: GameDef, counterId: string): string {
  return def.counters.find((c) => c.id === counterId)?.name ?? counterId;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function timingLabel(timing: Timing): string {
  return TIMING_LABEL[timing];
}

export function describeAction(def: GameDef, action: Action): string {
  if (action.type === 'convert') {
    return `${name(def, action.from)}${action.fromAmount}を払って${name(def, action.to)}${signed(action.toAmount)}`;
  }
  const target = name(def, action.counter);
  const amount = action.amount;
  switch (amount.type) {
    case 'fixed':
      return `${target}${signed(amount.value)}`;
    case 'perOwnCard':
      return `自分の場の${amount.tag ? `「${amount.tag}」` : ''}カード1枚につき${target}${signed(amount.value)}`;
    case 'perCounter':
      return `${name(def, amount.counter)}${amount.per}につき${target}${signed(amount.value)}`;
  }
}

export function describeEffect(def: GameDef, effect: CardEffect): string {
  return `${TIMING_LABEL[effect.when]}：${describeAction(def, effect.action)}`;
}

export function describeCost(def: GameDef, card: CardDef): string {
  if (!card.cost || card.cost.amount <= 0) return '無料';
  return `${name(def, card.cost.counter)}${card.cost.amount}`;
}

export function describePhase(def: GameDef, phase: PhaseDef): string {
  switch (phase.type) {
    case 'reveal':
      return `場に残っているカードを捨て札にし、共通の山札から${phase.count}枚めくって場に並べる。`;
    case 'resolve':
      return '各自、自分の場のカードの「毎ラウンド」と「次の効果処理で一度だけ」の効果を、置いた順に処理する。';
    case 'choose': {
      const pass = phase.pass
        ? `選ばずにパスしてもよい（パスすると${name(def, phase.pass.counter)}${signed(phase.pass.amount)}）。`
        : '選ばずにパスしてもよい。';
      return `場のカードから1枚を選び、コストを払って自分の場に置く。${pass}同じカードを複数人が選んでもよい。全員が選び終えたら同時に公開する。`;
    }
  }
}

export interface RuleSection {
  heading: string;
  /** numbered が true のときは番号つきの手順として表示する。 */
  numbered: boolean;
  lines: string[];
}

export function describeRules(def: GameDef): RuleSection[] {
  const totalCards = def.cards.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
  const kinds = def.cards.filter((c) => c.copies > 0).length;
  const players =
    def.players.max === null
      ? `${def.players.min}人以上（上限なし）`
      : def.players.min === def.players.max
        ? `${def.players.min}人`
        : `${def.players.min}〜${def.players.max}人`;
  const start = def.counters.map((c) => `${c.name}${c.initial}`).join('、');

  const setup: RuleSection = {
    heading: '準備',
    numbered: false,
    lines: [
      `人数：${players}。`,
      `カード${totalCards}枚（${kinds}種類）をよく切って、全員共通の山札にする。`,
      `各プレイヤーは ${start} を持って始める。`,
    ],
  };

  const round: RuleSection = {
    heading: '1ラウンドの流れ',
    numbered: true,
    lines: def.phases.map((p) => `${PHASE_LABEL[p.type]}：${describePhase(def, p)}`),
  };

  const deck: RuleSection = {
    heading: '山札が尽きたとき',
    numbered: false,
    lines: [
      def.deck.whenEmpty === 'reshuffle'
        ? '捨て札を切り直して、新しい山札にする。'
        : 'めくる枚数に足りなくなった時点で、ゲームを終了する。',
    ],
  };

  const endLines: string[] = [];
  if (def.end.rounds !== undefined) endLines.push(`${def.end.rounds}ラウンドを終えたら終了する。`);
  if (def.end.counterReaches) {
    const { counter, value } = def.end.counterReaches;
    endLines.push(`ラウンドの終わりに、誰かの${name(def, counter)}が${value}以上なら終了する。`);
  }
  if (endLines.length === 0) endLines.push('終了条件が決まっていない。');
  if (def.cards.some((c) => c.effects.some((e) => e.when === 'gameEnd'))) {
    endLines.push('終了したら、各自の場のカードの「ゲーム終了時」の効果を処理する。');
  }

  const victoryLine = def.victory.tiebreak
    ? `${name(def, def.victory.counter)}が最も多い人の勝ち。同点なら${name(def, def.victory.tiebreak)}が多い人。`
    : `${name(def, def.victory.counter)}が最も多い人の勝ち。`;

  return [
    setup,
    round,
    deck,
    { heading: 'ゲームの終了', numbered: false, lines: endLines },
    { heading: '勝敗', numbered: false, lines: [victoryLine] },
    { heading: '補足', numbered: false, lines: ['数値は0より小さくならない。'] },
  ];
}
