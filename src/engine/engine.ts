// ルールエンジン。GameDef を読み、GameState を進める。
//
// 外から呼ぶ関数（createGame / submitChoice / clearChoice / resolveChoices）は
// 元の状態を書き換えず、新しい状態を返す。画面にも乱数以外の環境にも依存しないので、
// ブラウザでもサーバーでも、自動プレイの大量実行でも同じように動く。

import { shuffle } from './rng';
import type {
  Action,
  Amount,
  CardDef,
  CardInstance,
  Choice,
  GameDef,
  GameState,
  PhaseDef,
  PlayerState,
  RankingEntry,
} from './types';

/** 終了条件に届かない定義でも止まるようにする安全装置。 */
export const MAX_ROUNDS = 500;

// ---------------------------------------------------------------------------
// 定義を引くための小さな関数
// ---------------------------------------------------------------------------

export function getCard(def: GameDef, cardId: string): CardDef {
  const card = def.cards.find((c) => c.id === cardId);
  if (!card) throw new Error(`カード「${cardId}」が定義にありません`);
  return card;
}

export function counterName(def: GameDef, counterId: string): string {
  return def.counters.find((c) => c.id === counterId)?.name ?? counterId;
}

export function currentPhase(def: GameDef, state: GameState): PhaseDef | null {
  return def.phases[state.phaseIndex] ?? null;
}

// ---------------------------------------------------------------------------
// ゲームの開始
// ---------------------------------------------------------------------------

export function createGame(def: GameDef, playerNames: string[], seed: number): GameState {
  const cards: string[] = [];
  for (const card of def.cards) {
    for (let i = 0; i < card.copies; i++) cards.push(card.id);
  }
  const shuffled = shuffle(cards, seed | 0);

  const state: GameState = {
    defId: def.id,
    seed,
    rng: shuffled.state,
    round: 1,
    phaseIndex: 0,
    awaiting: null,
    deck: shuffled.items,
    field: [],
    discard: [],
    players: playerNames.map((name, i) => ({
      id: `p${i + 1}`,
      name,
      counters: Object.fromEntries(def.counters.map((c) => [c.id, c.initial])),
      tableau: [],
      choice: null,
    })),
    status: 'playing',
    endReason: null,
    ranking: null,
    log: [],
    nextUid: 1,
  };
  run(def, state);
  return state;
}

// ---------------------------------------------------------------------------
// 選択（全員同時）
// ---------------------------------------------------------------------------

export interface ChoiceOption {
  choice: Choice;
  /** パスのときは null。 */
  card: CardDef | null;
  legal: boolean;
  /** 選べない理由。選べるときは null。 */
  reason: string | null;
}

/** そのプレイヤーがいま選べるもの。選べない候補も理由つきで返す。 */
export function choiceOptions(def: GameDef, state: GameState, player: number): ChoiceOption[] {
  if (state.status !== 'playing' || state.awaiting !== 'choices') return [];
  const p = state.players[player];
  const options: ChoiceOption[] = state.field.map((cardId, fieldIndex) => {
    const card = getCard(def, cardId);
    const reason = cannotAfford(def, p, card);
    return { choice: { type: 'take', fieldIndex }, card, legal: reason === null, reason };
  });
  options.push({ choice: { type: 'pass' }, card: null, legal: true, reason: null });
  return options;
}

export function isLegalChoice(def: GameDef, state: GameState, player: number, choice: Choice): boolean {
  return choiceOptions(def, state, player).some((o) => o.legal && sameChoice(o.choice, choice));
}

export function sameChoice(a: Choice, b: Choice): boolean {
  if (a.type === 'pass' || b.type === 'pass') return a.type === b.type;
  return a.fieldIndex === b.fieldIndex;
}

/** 選択を記録する。全員がそろうまでゲームは進まない。 */
export function submitChoice(def: GameDef, state: GameState, player: number, choice: Choice): GameState {
  if (!state.players[player]) throw new Error(`プレイヤー ${player + 1} はいません`);
  if (!isLegalChoice(def, state, player, choice)) throw new Error('その選択はできません');
  const next = structuredClone(state);
  next.players[player].choice = choice;
  return next;
}

export function clearChoice(state: GameState, player: number): GameState {
  const next = structuredClone(state);
  next.players[player].choice = null;
  return next;
}

export function allChosen(state: GameState): boolean {
  return state.awaiting === 'choices' && state.players.every((p) => p.choice !== null);
}

/** 全員の選択を同時に公開して処理し、次に入力が必要になるところまで進める。 */
export function resolveChoices(def: GameDef, state: GameState): GameState {
  if (!allChosen(state)) throw new Error('まだ全員が選び終えていません');
  const phase = currentPhase(def, state);
  if (!phase || phase.type !== 'choose') throw new Error('いまは選ぶフェーズではありません');

  const s = structuredClone(state);
  // 互いの選択は影響しない：同じカードを何人が選んでも、各自が自分の場に置く。
  s.players.forEach((p, pi) => {
    const choice = p.choice!;
    if (choice.type === 'pass') {
      if (phase.pass) {
        const gained = addCounter(p, phase.pass.counter, phase.pass.amount);
        log(s, pi, `パス：${counterName(def, phase.pass.counter)} ${signed(gained)}`);
      } else {
        log(s, pi, 'パス');
      }
    } else {
      const card = getCard(def, s.field[choice.fieldIndex]);
      if (card.cost && card.cost.amount > 0) {
        addCounter(p, card.cost.counter, -card.cost.amount);
        log(s, pi, `「${card.name}」を選ぶ（${counterName(def, card.cost.counter)} ${signed(-card.cost.amount)}）`);
      } else {
        log(s, pi, `「${card.name}」を選ぶ`);
      }
      const instance: CardInstance = {
        uid: s.nextUid++,
        cardId: card.id,
        acquiredRound: s.round,
        onceDone: false,
      };
      p.tableau.push(instance);
      for (const effect of card.effects) {
        if (effect.when === 'onAcquire') applyAction(def, s, pi, card, effect.action);
      }
    }
    p.choice = null;
  });

  s.awaiting = null;
  s.phaseIndex++;
  run(def, s);
  return s;
}

// ---------------------------------------------------------------------------
// 進行（ここから下は状態を直接書き換える内部関数）
// ---------------------------------------------------------------------------

/** 入力が必要になるか、ゲームが終わるまで自動のフェーズを進める。 */
function run(def: GameDef, s: GameState): void {
  while (s.status === 'playing' && s.awaiting === null) {
    if (s.phaseIndex >= def.phases.length) {
      endOfRound(def, s);
      continue;
    }
    const phase = def.phases[s.phaseIndex];
    switch (phase.type) {
      case 'reveal':
        if (doReveal(def, s, phase.count)) s.phaseIndex++;
        break;
      case 'resolve':
        doResolve(def, s);
        s.phaseIndex++;
        break;
      case 'choose':
        s.awaiting = 'choices';
        break;
    }
  }
}

/** 場を公開する。ゲームが終了した場合は false を返す。 */
function doReveal(def: GameDef, s: GameState, count: number): boolean {
  s.discard.push(...s.field);
  s.field = [];

  if (def.deck.whenEmpty === 'end' && s.deck.length < count) {
    finish(def, s, '山札が尽きた');
    return false;
  }

  for (let i = 0; i < count; i++) {
    if (s.deck.length === 0) {
      if (s.discard.length === 0) break; // めくれるカードがもうない
      const shuffled = shuffle(s.discard, s.rng);
      s.deck = shuffled.items;
      s.rng = shuffled.state;
      s.discard = [];
      log(s, undefined, '山札が尽きたので、捨て札を切り直した');
    }
    s.field.push(s.deck.pop()!);
  }

  const names = s.field.map((id) => `「${getCard(def, id).name}」`).join(' ');
  log(s, undefined, names ? `場を公開：${names}` : '場に公開できるカードがない');
  return true;
}

function doResolve(def: GameDef, s: GameState): void {
  s.players.forEach((p, pi) => {
    for (const instance of p.tableau) {
      const card = getCard(def, instance.cardId);
      for (const effect of card.effects) {
        const fires = effect.when === 'everyRound' || (effect.when === 'onceNext' && !instance.onceDone);
        if (fires) applyAction(def, s, pi, card, effect.action);
      }
      instance.onceDone = true;
    }
  });
}

function endOfRound(def: GameDef, s: GameState): void {
  const { rounds, counterReaches } = def.end;
  if (rounds !== undefined && s.round >= rounds) {
    finish(def, s, `${rounds}ラウンドが終わった`);
    return;
  }
  if (counterReaches) {
    const hit = s.players.find((p) => (p.counters[counterReaches.counter] ?? 0) >= counterReaches.value);
    if (hit) {
      finish(def, s, `${hit.name}の${counterName(def, counterReaches.counter)}が${counterReaches.value}に届いた`);
      return;
    }
  }
  if (s.round >= MAX_ROUNDS) {
    finish(def, s, `${MAX_ROUNDS}ラウンドを超えたため打ち切った（終了条件を見直してください）`);
    return;
  }
  s.round++;
  s.phaseIndex = 0;
}

function finish(def: GameDef, s: GameState, reason: string): void {
  s.players.forEach((p, pi) => {
    for (const instance of p.tableau) {
      const card = getCard(def, instance.cardId);
      for (const effect of card.effects) {
        if (effect.when === 'gameEnd') applyAction(def, s, pi, card, effect.action);
      }
    }
  });

  const { counter, tiebreak } = def.victory;
  const order = s.players.map((p, player) => ({
    player,
    score: p.counters[counter] ?? 0,
    tiebreak: tiebreak ? (p.counters[tiebreak] ?? 0) : null,
  }));
  order.sort((a, b) => b.score - a.score || (b.tiebreak ?? 0) - (a.tiebreak ?? 0) || a.player - b.player);

  const ranking: RankingEntry[] = [];
  order.forEach((entry, i) => {
    const prev = ranking[i - 1];
    const tied = prev && prev.score === entry.score && prev.tiebreak === entry.tiebreak;
    ranking.push({ ...entry, rank: tied ? prev.rank : i + 1 });
  });

  s.status = 'ended';
  s.awaiting = null;
  s.endReason = reason;
  s.ranking = ranking;
  log(s, undefined, `ゲーム終了：${reason}`);
}

// ---------------------------------------------------------------------------
// 効果
// ---------------------------------------------------------------------------

function applyAction(def: GameDef, s: GameState, pi: number, card: CardDef, action: Action): void {
  const p = s.players[pi];
  if (action.type === 'gain') {
    const amount = evalAmount(p, def, action.amount);
    if (amount === 0) return;
    const changed = addCounter(p, action.counter, amount);
    log(s, pi, `${card.name}：${counterName(def, action.counter)} ${signed(changed)}`);
    return;
  }
  const have = p.counters[action.from] ?? 0;
  if (have < action.fromAmount) {
    log(s, pi, `${card.name}：${counterName(def, action.from)}が足りず、何も起きない`);
    return;
  }
  addCounter(p, action.from, -action.fromAmount);
  addCounter(p, action.to, action.toAmount);
  log(
    s,
    pi,
    `${card.name}：${counterName(def, action.from)} ${signed(-action.fromAmount)}、${counterName(def, action.to)} ${signed(action.toAmount)}`,
  );
}

function evalAmount(p: PlayerState, def: GameDef, amount: Amount): number {
  switch (amount.type) {
    case 'fixed':
      return amount.value;
    case 'perOwnCard': {
      const tag = amount.tag;
      const count = tag
        ? p.tableau.filter((inst) => getCard(def, inst.cardId).tags?.includes(tag)).length
        : p.tableau.length;
      return count * amount.value;
    }
    case 'perCounter':
      if (amount.per <= 0) return 0;
      return Math.floor((p.counters[amount.counter] ?? 0) / amount.per) * amount.value;
  }
}

/** カウンターを増減する。0より小さくはならない。実際に変わった量を返す。 */
function addCounter(p: PlayerState, counter: string, delta: number): number {
  const before = p.counters[counter] ?? 0;
  const after = Math.max(0, before + delta);
  p.counters[counter] = after;
  return after - before;
}

function cannotAfford(def: GameDef, p: PlayerState, card: CardDef): string | null {
  if (!card.cost || card.cost.amount <= 0) return null;
  const have = p.counters[card.cost.counter] ?? 0;
  if (have >= card.cost.amount) return null;
  return `${counterName(def, card.cost.counter)}が${card.cost.amount - have}足りない`;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function log(s: GameState, player: number | undefined, text: string): void {
  s.log.push(player === undefined ? { round: s.round, text } : { round: s.round, player, text });
}
