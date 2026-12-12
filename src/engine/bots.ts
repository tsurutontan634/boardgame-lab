// ボット（自動で選ぶプレイヤー）。
//
// どのボットもゲーム定義の中身を決め打ちしていない。定義を読んで動くエンジンを
// そのまま使って選ぶので、カードやルールを変えても同じボットでテストできる。

import { applyChoicesInPlace, chosenCardId, cloneState, getCard, isLegalChoice, projectedCounters } from './engine';
import { nextRandom, shuffle } from './rng';
import type { Choice, GameDef, GameState } from './types';

export type BotKind = 'smart' | 'random' | 'spender';

export interface BotInfo {
  kind: BotKind;
  name: string;
  /** どう選ぶかの一言。 */
  blurb: string;
}

export const BOTS: BotInfo[] = [
  { kind: 'smart', name: 'じっくり型', blurb: '先の展開を何通りも試して、いちばん得点が伸びそうなものを選ぶ。' },
  { kind: 'random', name: '気まぐれ型', blurb: '選べるものの中から、でたらめに選ぶ。' },
  { kind: 'spender', name: '高いもの好き型', blurb: '買える中でいちばん高いカードを選ぶ。買えなければパスする。' },
];

export function botInfo(kind: BotKind): BotInfo {
  return BOTS.find((b) => b.kind === kind)!;
}

/** ボットの選択と、進んだ乱数状態。乱数はゲームの山札とは別に持つ。 */
export interface BotDecision {
  choice: Choice;
  rng: number;
}

export function botChoose(def: GameDef, state: GameState, player: number, kind: BotKind, rng: number): BotDecision {
  switch (kind) {
    case 'random':
      return chooseRandom(def, state, player, rng);
    case 'spender':
      return chooseSpender(def, state, player, rng);
    case 'smart':
      return chooseSmart(def, state, player, rng);
  }
}

const PASS: Choice = { type: 'pass' };

/** いま選べるもの（買えるカード、表になっている特殊カード、パス）。 */
function legalChoices(def: GameDef, s: GameState, player: number): Choice[] {
  const out: Choice[] = [];
  for (let fieldIndex = 0; fieldIndex < s.field.length; fieldIndex++) {
    const choice: Choice = { type: 'take', fieldIndex };
    if (isLegalChoice(def, s, player, choice)) out.push(choice);
  }
  for (let index = 0; index < s.specialField.length; index++) {
    const choice: Choice = { type: 'special', index };
    if (isLegalChoice(def, s, player, choice)) out.push(choice);
  }
  out.push(PASS);
  return out;
}

function pick<T>(items: readonly T[], rng: number): { item: T; rng: number } {
  const r = nextRandom(rng);
  return { item: items[Math.floor(r.value * items.length)], rng: r.state };
}

// ---------------------------------------------------------------------------
// 気まぐれ型
// ---------------------------------------------------------------------------

function chooseRandom(def: GameDef, s: GameState, player: number, rng: number): BotDecision {
  const picked = pick(legalChoices(def, s, player), rng);
  return { choice: picked.item, rng: picked.rng };
}

// ---------------------------------------------------------------------------
// 高いもの好き型
// ---------------------------------------------------------------------------

function chooseSpender(def: GameDef, s: GameState, player: number, rng: number): BotDecision {
  let best: Choice[] = [];
  let bestCost = -1;
  for (const choice of legalChoices(def, s, player)) {
    const cardId = chosenCardId(s, choice);
    if (cardId === null) continue;
    const cost = getCard(def, cardId).cost?.amount ?? 0;
    if (cost > bestCost) {
      best = [choice];
      bestCost = cost;
    } else if (cost === bestCost) {
      best.push(choice);
    }
  }
  if (best.length === 0) return { choice: PASS, rng };
  const picked = pick(best, rng);
  return { choice: picked.item, rng: picked.rng };
}

// ---------------------------------------------------------------------------
// じっくり型
// ---------------------------------------------------------------------------

/** 選択肢1つにつき、先の展開を試す回数。 */
const ROLLOUTS = 16;
/** ラウンド数が決まっていないゲームで、何ラウンド先まで試すか。 */
const HORIZON_OPEN = 12;
/** ラウンド数が決まっているゲームでも、これより先は試さない。 */
const HORIZON_MAX = 30;

// 選択肢ごとに「それを選んだあと、でたらめに最後まで遊んだら何点になるか」を
// 何通りも試し、平均がいちばん高いものを選ぶ。
//
// - 山札の並びは本当は見えないので、試すたびに切り直す（先のカードをのぞき見しない）。
// - 他の人の選択は自分に影響しないルールなので、自分ひとりの卓にして試す。
//   プレイヤー同士が影響し合う部品を足したときは、ここを見直す。
function chooseSmart(def: GameDef, s: GameState, player: number, rng: number): BotDecision {
  // 同じカードが場に2枚あるときは、片方だけ調べる
  const seen = new Set<string>();
  const options = legalChoices(def, s, player).filter((choice) => {
    if (choice.type !== 'take') return true;
    const cardId = s.field[choice.fieldIndex];
    if (seen.has(cardId)) return false;
    seen.add(cardId);
    return true;
  });
  if (options.length === 1) return { choice: options[0], rng };

  const base = cloneState({ ...s, players: [s.players[player]], log: [], quiet: true });
  // 先読みでは自分ひとりの卓にするので、「もう1枚」の最中なら選ぶ人を自分（0番）に読み替える
  if (s.extraPick) base.extraPick = [0];
  // 山札は「何が残っているか」だけを使う。並び順は捨てる。効果の山と特殊カードの山も同じ。
  base.deck.sort();
  base.effectDeck.sort();
  base.specialDeck.sort();
  const horizon =
    def.end.rounds !== undefined
      ? Math.max(1, Math.min(HORIZON_MAX, def.end.rounds - s.round + 1))
      : HORIZON_OPEN;

  const totals = options.map(() => 0);
  let r = rng;
  for (let k = 0; k < ROLLOUTS; k++) {
    const draw = nextRandom(r);
    r = draw.state;
    // どの選択肢も同じ並びの山札で試す。運の差ではなく、選択の差を比べるため。
    const seed = (draw.value * 4294967296) | 0;
    for (let i = 0; i < options.length; i++) totals[i] += rollout(def, base, options[i], seed, horizon);
  }

  let best = 0;
  for (let i = 1; i < options.length; i++) if (totals[i] > totals[best]) best = i;
  return { choice: options[best], rng: r };
}

/** first を選んだあと、でたらめに horizon ラウンド先まで遊んだときの得点の見込み。 */
function rollout(def: GameDef, base: GameState, first: Choice, seed: number, horizon: number): number {
  const sim = cloneState(base);
  const shuffled = shuffle(sim.deck, seed);
  sim.deck = shuffled.items;
  const effect = shuffle(sim.effectDeck, shuffled.state);
  sim.effectDeck = effect.items;
  sim.rng = effect.state;
  if (sim.specialDeck.length > 0) {
    const special = shuffle(sim.specialDeck, sim.rng);
    sim.specialDeck = special.items;
    sim.rng = special.state;
  }
  let r = seed ^ 0x2545f491;

  applyChoicesInPlace(def, sim, [first]);
  for (let rounds = 1; sim.status === 'playing' && rounds < horizon; rounds++) {
    const picked = pick(legalChoices(def, sim, 0), r);
    r = picked.rng;
    applyChoicesInPlace(def, sim, [picked.item]);
  }

  const counters = projectedCounters(def, sim, 0);
  const score = counters[def.victory.counter] ?? 0;
  const tiebreak = def.victory.tiebreak ? (counters[def.victory.tiebreak] ?? 0) : 0;
  return score + tiebreak * 0.001;
}
