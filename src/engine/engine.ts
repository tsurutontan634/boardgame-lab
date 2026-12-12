// ルールエンジン。GameDef を読み、GameState を進める。
//
// 外から呼ぶ関数（createGame / submitChoice / clearChoice / resolveChoices）は
// 元の状態を書き換えず、新しい状態を返す。画面にも乱数以外の環境にも依存しないので、
// ブラウザでもサーバーでも、自動プレイの大量実行でも同じように動く。
//
// 自動プレイは何万ラウンドも回すので、状態を直接書き換えて進める入口
// （applyChoicesInPlace）も用意している。どちらの入口も、中で動くルールは同じ。

import { shuffle } from './rng';
import type {
  Action,
  Amount,
  CardDef,
  CardEffect,
  CardInstance,
  Choice,
  Condition,
  Measure,
  PaletteColor,
  EndCode,
  GameDef,
  GameState,
  PhaseDef,
  PlayerState,
  RankingEntry,
  StackRule,
} from './types';

/** 終了条件に届かない定義でも止まるようにする安全装置。 */
export const MAX_ROUNDS = 500;

/** どんな設定でも、一度にめくるのはこの枚数まで。 */
export const REVEAL_CAP = 40;

/** 効果の山のブロックで、重なり方を決めていないときの扱い。 */
export const DEFAULT_STACK: StackRule = 'match';

// ---------------------------------------------------------------------------
// 定義を引くための小さな関数
// ---------------------------------------------------------------------------

// カードを id で引く表。定義ごとに一度だけ作る。
// 定義は書き換えない前提（内容を変えるときは、新しいオブジェクトを作る）。
const cardIndexes = new WeakMap<GameDef, Map<string, CardDef>>();

export function getCard(def: GameDef, cardId: string): CardDef {
  let index = cardIndexes.get(def);
  if (!index) {
    index = new Map();
    for (const c of def.cards) if (!index.has(c.id)) index.set(c.id, c);
    for (const c of def.specials ?? []) if (!index.has(c.id)) index.set(c.id, c);
    cardIndexes.set(def, index);
  }
  const card = index.get(cardId);
  if (!card) throw new Error(`カード「${cardId}」が定義にありません`);
  return card;
}

export function counterName(def: GameDef, counterId: string): string {
  return def.counters.find((c) => c.id === counterId)?.name ?? counterId;
}

export function currentPhase(def: GameDef, state: GameState): PhaseDef | null {
  return def.phases[state.phaseIndex] ?? null;
}

/**
 * 「効果の山」を使うゲームか。効果の山をめくるフェーズがあれば使う。
 * 使うゲームでは、片づけた場のカードが捨て札ではなく効果の山へ行く。
 */
export function usesEffectPile(def: GameDef): boolean {
  return def.phases.some((p) => p.type === 'trigger');
}

/** 手で処理する効果（文章で書いた効果）のカードがあるか。あるゲームでは、各自が数値を手で動かせる。 */
export function usesManual(def: GameDef): boolean {
  return [...def.cards, ...specialCards(def)].some((c) => c.copies > 0 && c.effects.some((e) => e.action.type === 'manual'));
}

/** 特殊カード（山に入るもの）。特殊カードを表にするフェーズがなければ、特殊カードは使われない。 */
export function specialCards(def: GameDef): CardDef[] {
  return def.phases.some((p) => p.type === 'special') ? (def.specials ?? []) : [];
}

/** 特殊カードの山を使うゲームか。 */
export function usesSpecials(def: GameDef): boolean {
  return specialCards(def).some((c) => c.copies > 0);
}

/** 拡張枠を増やす効果を持つカードか。 */
export function givesSlot(card: CardDef): boolean {
  return card.effects.some((e) => e.action.type === 'slot');
}

/** 場を公開するフェーズのうち、流れの中で最初のもの。なければ null。 */
function firstReveal(def: GameDef): Extract<PhaseDef, { type: 'reveal' }> | null {
  for (const p of def.phases) if (p.type === 'reveal') return p;
  return null;
}

/** 次のラウンドに出るカードを、先に見せておくゲームか。先に見せるのは、最初の「場を公開する」だけ。 */
export function usesPreview(def: GameDef): boolean {
  return firstReveal(def)?.preview === true;
}

/** 山札（選ぶ山）が足りなくなったら終わるゲームか。場を公開するフェーズがなければ、山札は減らない。 */
export function endsWhenDeckEmpty(def: GameDef): boolean {
  return def.deck.whenEmpty === 'end' && firstReveal(def) !== null;
}

/** そのラウンドにめくる枚数。1ラウンド目が count で、1ラウンドごとに grow ずつ増える。 */
export function revealCount(phase: { count: number; grow?: number; max?: number }, round: number): number {
  const wanted = phase.count + (phase.grow ?? 0) * (round - 1);
  const top = Math.min(phase.max ?? REVEAL_CAP, REVEAL_CAP);
  return Math.max(0, Math.min(wanted, top));
}

// ---------------------------------------------------------------------------
// ゲームの開始
// ---------------------------------------------------------------------------

export interface CreateOptions {
  /** 記録（log）を残さない。自動プレイ用。 */
  quiet?: boolean;
}

export function createGame(
  def: GameDef,
  playerNames: string[],
  seed: number,
  options: CreateOptions = {},
): GameState {
  const piles = shufflePiles(def, seed);

  const state: GameState = {
    defId: def.id,
    seed,
    rng: piles.rng,
    round: 1,
    phaseIndex: 0,
    awaiting: null,
    deck: piles.deck,
    field: [],
    upcoming: [],
    upcomingFor: null,
    discard: [],
    effectDeck: [],
    effectField: [],
    effectDiscard: [],
    effectExtra: [],
    specialDeck: piles.specialDeck,
    specialField: [],
    slotsShown: 0,
    players: playerNames.map((name, i) => ({
      id: `p${i + 1}`,
      name,
      counters: startCounters(def),
      tableau: [],
      choice: null,
    })),
    status: 'playing',
    endReason: null,
    endCode: null,
    ranking: null,
    log: [],
    nextUid: 1,
  };
  if (options.quiet) state.quiet = true;
  run(def, state);
  return state;
}

/**
 * 選ぶ山と特殊カードの山を切る。特殊カードを使わないゲームでは、選ぶ山だけを切る
 * （前の版と同じ seed なら同じ並びになるように、乱数の使い方を変えない）。
 */
function shufflePiles(def: GameDef, seed: number): { deck: string[]; specialDeck: string[]; rng: number } {
  const cards: string[] = [];
  for (const card of def.cards) {
    for (let i = 0; i < card.copies; i++) cards.push(card.id);
  }
  const shuffled = shuffle(cards, seed | 0);
  const specials: string[] = [];
  for (const card of specialCards(def)) {
    for (let i = 0; i < card.copies; i++) specials.push(card.id);
  }
  if (specials.length === 0) return { deck: shuffled.items, specialDeck: [], rng: shuffled.state };
  const special = shuffle(specials, shuffled.state);
  return { deck: shuffled.items, specialDeck: special.items, rng: special.state };
}

/**
 * 途中から来た人を席につける。渡した状態を直接書き換える。
 * 最初の持ち物で、場には何も置いていない状態から始まる。全員の選択を待っているあいだだけ呼べる。
 */
export function addPlayersInPlace(def: GameDef, s: GameState, names: readonly string[]): void {
  if (s.status !== 'playing' || s.awaiting !== 'choices') throw new Error('いまは人を足せません');
  for (const name of names) {
    s.players.push({
      id: `p${s.players.length + 1}`,
      name,
      counters: startCounters(def),
      tableau: [],
      choice: null,
    });
  }
}

/**
 * 前の版で保存した状態を、いまの形に合わせる。渡した状態を直接書き換える。
 * 進行中の部屋は、サイトを更新したあとも続きから遊べるようにしたいので、足した項目をここで補う。
 */
export function upgradeState(s: GameState): GameState {
  s.upcoming ??= [];
  s.upcomingFor ??= null;
  s.effectDeck ??= [];
  s.effectField ??= [];
  s.effectDiscard ??= [];
  s.effectExtra ??= [];
  s.specialDeck ??= [];
  s.specialField ??= [];
  s.slotsShown ??= 0;
  return s;
}

/** 状態の写しを作る。写しを書き換えても元は変わらない。 */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    deck: s.deck.slice(),
    field: s.field.slice(),
    upcoming: s.upcoming.slice(),
    discard: s.discard.slice(),
    effectDeck: s.effectDeck.slice(),
    effectField: s.effectField.slice(),
    effectDiscard: s.effectDiscard.slice(),
    effectExtra: s.effectExtra.slice(),
    specialDeck: s.specialDeck.slice(),
    specialField: s.specialField.slice(),
    ...(s.extraPick ? { extraPick: s.extraPick.slice() } : null),
    players: s.players.map(clonePlayer),
    ranking: s.ranking ? s.ranking.map((r) => ({ ...r })) : null,
    // 記録の1行1行は書き換えないので、並びだけ写す
    log: s.log.slice(),
  };
}

function clonePlayer(p: PlayerState): PlayerState {
  return {
    ...p,
    counters: { ...p.counters },
    tableau: p.tableau.map((inst) => ({ ...inst })),
    ...(p.specials ? { specials: p.specials.map((inst) => ({ ...inst })) } : null),
    choice: p.choice ? { ...p.choice } : null,
    ...(p.todo ? { todo: p.todo.map((t) => ({ ...t })) } : null),
    ...(p.taken ? { taken: p.taken.map((t) => ({ ...t })) } : null),
  };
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
  const options = fieldOptions(def, state.field, state.players[player].counters, state.specialField);
  return state.extraPick ? markTaken(options, state.players[player].taken ?? [], state.extraPick.includes(player)) : options;
}

/**
 * 「もう1枚」の最中の選べるもの。さっき選んだものは選べない。「もう1枚」を持っていない人はパスだけ。
 * オンライン対戦の各自の端末でも使う。
 */
export function markTaken(options: ChoiceOption[], taken: readonly Choice[], picking: boolean): ChoiceOption[] {
  return options.map((o) => {
    if (o.choice.type === 'pass' || !o.legal) return o;
    if (!picking) return { ...o, legal: false, reason: '「もう1枚」を持っている人が選んでいます' };
    if (taken.some((t) => sameChoice(t, o.choice))) return { ...o, legal: false, reason: 'このラウンドに選んだカードです' };
    return o;
  });
}

/**
 * 場（と表になっている特殊カード）と手持ちの数値だけから、選べるものを求める。
 * オンライン対戦では、各自の端末にはゲーム全体の状態を送らないので、こちらを使う。
 * 並びは、場のカード → 特殊カード → パス。
 */
export function fieldOptions(
  def: GameDef,
  field: readonly string[],
  counters: Record<string, number>,
  specials: readonly string[] = [],
): ChoiceOption[] {
  const options: ChoiceOption[] = field.map((cardId, fieldIndex) => {
    const card = getCard(def, cardId);
    const reason = cannotAfford(def, counters, card);
    return { choice: { type: 'take', fieldIndex }, card, legal: reason === null, reason };
  });
  specials.forEach((cardId, index) => {
    const card = getCard(def, cardId);
    const reason = cannotAfford(def, counters, card);
    options.push({ choice: { type: 'special', index }, card, legal: reason === null, reason });
  });
  options.push({ choice: { type: 'pass' }, card: null, legal: true, reason: null });
  return options;
}

/** 選んだもののカード。パスなら null。場や特殊カードの並びにないものを指していても null。 */
export function chosenCardId(state: Pick<GameState, 'field' | 'specialField'>, choice: Choice): string | null {
  if (choice.type === 'pass') return null;
  const cardId = choice.type === 'take' ? state.field[choice.fieldIndex] : state.specialField[choice.index];
  return cardId ?? null;
}

export function isLegalChoice(def: GameDef, state: GameState, player: number, choice: Choice): boolean {
  if (state.status !== 'playing' || state.awaiting !== 'choices') return false;
  const p = state.players[player];
  if (!p) return false;
  if (choice.type === 'pass') return true;
  // 「もう1枚」の最中：選べる人だけが、さっき選んだもの以外を選べる
  if (state.extraPick) {
    if (!state.extraPick.includes(player)) return false;
    if (p.taken?.some((t) => sameChoice(t, choice))) return false;
  }
  const cardId = chosenCardId(state, choice);
  if (cardId === null) return false;
  return canAfford(p, getCard(def, cardId));
}

export function sameChoice(a: Choice, b: Choice): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'take' && b.type === 'take') return a.fieldIndex === b.fieldIndex;
  if (a.type === 'special' && b.type === 'special') return a.index === b.index;
  return true;
}

/** 選択を記録する。全員がそろうまでゲームは進まない。 */
export function submitChoice(def: GameDef, state: GameState, player: number, choice: Choice): GameState {
  if (!state.players[player]) throw new Error(`プレイヤー ${player + 1} はいません`);
  if (!isLegalChoice(def, state, player, choice)) throw new Error('その選択はできません');
  const next = cloneState(state);
  next.players[player].choice = { ...choice };
  return next;
}

export function clearChoice(state: GameState, player: number): GameState {
  const next = cloneState(state);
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
  const s = cloneState(state);
  resolveInPlace(def, s, phase);
  return s;
}

// ---------------------------------------------------------------------------
// 自動プレイ用の入口
// ---------------------------------------------------------------------------

/** 自動プレイが集計に使う窓口。カードの効果を処理するたびに呼ばれる。 */
export interface Observer {
  /** カードの効果を1つ処理した。did が false なら、条件を満たさず何も起きなかった。 */
  attempt?(player: number, cardId: string, did: boolean): void;
  /** カードの効果で数値が動いた。 */
  change?(player: number, cardId: string, counter: string, delta: number): void;
}

/**
 * 全員分の選択を渡して1ラウンド進める。渡した状態を直接書き換える。
 * 写しを作らないぶん速いので、自動プレイで使う。
 */
export function applyChoicesInPlace(
  def: GameDef,
  s: GameState,
  choices: readonly Choice[],
  observer?: Observer,
): void {
  const phase = currentPhase(def, s);
  if (s.status !== 'playing' || s.awaiting !== 'choices' || !phase || phase.type !== 'choose') {
    throw new Error('いまは選ぶフェーズではありません');
  }
  if (choices.length !== s.players.length) throw new Error('選択の数が人数と合っていません');
  for (let i = 0; i < choices.length; i++) {
    if (!isLegalChoice(def, s, i, choices[i])) throw new Error('その選択はできません');
  }
  for (let i = 0; i < choices.length; i++) s.players[i].choice = choices[i];
  resolveInPlace(def, s, phase, observer);
}

/**
 * いまゲームが終わったとしたら、そのプレイヤーの数値はいくつになるか。
 * 「ゲーム終了時」の効果を先取りして数える。状態は変えない。
 */
export function projectedCounters(def: GameDef, state: GameState, player: number): Record<string, number> {
  const p = state.players[player];
  if (state.status === 'ended') return { ...p.counters };
  const copy: GameState = { ...state, players: [clonePlayer(p)], log: [], quiet: true };
  applyGameEndEffects(def, copy);
  return copy.players[0].counters;
}

// ---------------------------------------------------------------------------
// 進行（ここから下は状態を直接書き換える内部関数）
// ---------------------------------------------------------------------------

/** 全員の選択（各自の choice）を処理し、次に入力が必要になるところまで進める。 */
function resolveInPlace(
  def: GameDef,
  s: GameState,
  phase: Extract<PhaseDef, { type: 'choose' }>,
  obs?: Observer,
): void {
  // 手で処理する効果の覚え書きは、選び終えたところで新しくする（ここから先に出たぶんを、次に選ぶときに見せる）
  for (const p of s.players) if (p.todo && p.todo.length > 0) p.todo = [];

  const extra = s.extraPick;
  // 互いの選択は影響しない：同じカードを何人が選んでも、各自が自分の場に置く。
  s.players.forEach((p, pi) => {
    const choice = p.choice!;
    // 「もう1枚」の最中は、選べる人の選択だけを処理する。「もう1枚」をパスしても、パスでもらえる数値はない
    if (extra && !extra.includes(pi)) {
      p.choice = null;
      return;
    }
    if (extra && choice.type === 'pass') {
      log(s, pi, () => 'もう1枚：選ばない');
    } else if (choice.type === 'pass') {
      const pass = phase.pass;
      if (pass) {
        const gained = addCounter(def, p, pass.counter, pass.amount);
        log(s, pi, () => `パス：${counterName(def, pass.counter)} ${signed(gained)}`);
      } else {
        log(s, pi, () => 'パス');
      }
    } else {
      const card = getCard(def, chosenCardId(s, choice)!);
      const special = choice.type === 'special';
      const what = special ? `特殊カード「${card.name}」` : `「${card.name}」`;
      const cost = card.cost;
      const more = extra ? 'もう1枚：' : '';
      if (cost && cost.amount > 0) {
        addCounter(def, p, cost.counter, -cost.amount);
        log(s, pi, () => `${more}${what}を選ぶ（${counterName(def, cost.counter)} ${signed(-cost.amount)}）`);
      } else {
        log(s, pi, () => `${more}${what}を選ぶ`);
      }
      (p.taken ??= []).push({ ...choice });
      const instance: CardInstance = {
        uid: s.nextUid++,
        cardId: card.id,
        acquiredRound: s.round,
        onceDone: false,
      };
      if (special) (p.specials ??= []).push(instance);
      else p.tableau.push(instance);
      for (const effect of card.effects) {
        if (effect.when === 'onAcquire') fire(def, s, pi, card, effect, obs);
      }
    }
    p.choice = null;
  });

  // 「もう1枚」を持っている人がいれば、全員の選択を公開したあとで、その人たちだけがもう1枚選ぶ
  delete s.extraPick;
  if (s.field.length > 0 || s.specialField.length > 0) {
    const pickers = s.players.flatMap((p, pi) => ((p.extraPicks ?? 0) > 0 ? [pi] : []));
    if (pickers.length > 0) {
      s.extraPick = pickers;
      s.players.forEach((p, pi) => {
        if (pickers.includes(pi)) p.extraPicks = (p.extraPicks ?? 0) - 1;
        else p.choice = { type: 'pass' };
      });
      log(s, undefined, () => `もう1枚選ぶ：${pickers.map((pi) => s.players[pi].name).join('、')}`);
      return;
    }
  }
  for (const p of s.players) delete p.taken;

  s.awaiting = null;
  s.phaseIndex++;
  run(def, s, obs);
}

/** 入力が必要になるか、ゲームが終わるまで自動のフェーズを進める。 */
function run(def: GameDef, s: GameState, obs?: Observer): void {
  while (s.status === 'playing' && s.awaiting === null) {
    // 「届いたらその場で終わる」ゲームでは、フェーズを1つ終えるたびに目標を見る。
    // フェーズの中（同時にめくった効果の山のカード、全員の選択、毎ラウンドの効果）は、全部処理してから見る。
    if (def.end.immediate && endByGoal(def, s, obs)) return;
    if (s.phaseIndex >= def.phases.length) {
      endOfRound(def, s, obs);
      continue;
    }
    const phase = def.phases[s.phaseIndex];
    switch (phase.type) {
      case 'reveal':
        if (doReveal(def, s, phase, obs)) s.phaseIndex++;
        break;
      case 'trigger':
        doTrigger(def, s, phase, obs);
        s.phaseIndex++;
        break;
      case 'clear':
        clearField(def, s);
        clearEffectField(s);
        clearSpecialField(def, s);
        s.phaseIndex++;
        break;
      case 'special':
        doSpecial(def, s);
        s.phaseIndex++;
        break;
      case 'resolve':
        doResolve(def, s, obs);
        s.phaseIndex++;
        break;
      case 'choose':
        if (s.field.length === 0 && s.specialField.length === 0) {
          // 選べるカードが1枚もないときは、全員がパスしたものとして先へ進む
          passAll(def, s, phase);
          s.phaseIndex++;
        } else {
          s.awaiting = 'choices';
        }
        break;
    }
  }
}

/** 場にカードがないとき：全員がパスしたことにする（パスでもらえる数値はもらえる）。 */
function passAll(def: GameDef, s: GameState, phase: Extract<PhaseDef, { type: 'choose' }>): void {
  const pass = phase.pass;
  if (pass) for (const p of s.players) addCounter(def, p, pass.counter, pass.amount);
  log(s, undefined, () =>
    pass
      ? `場にカードがないので、全員パス（${counterName(def, pass.counter)} ${signed(pass.amount)}）`
      : '場にカードがないので、全員パス',
  );
}

/** 場のカードを片づける。効果の山を使うゲームでは、効果の山の捨て札へ行く。 */
function clearField(def: GameDef, s: GameState): void {
  if (s.field.length === 0) return;
  (usesEffectPile(def) ? s.effectDiscard : s.discard).push(...s.field);
  s.field = [];
}

/** 効果の山から出ていたカード（拡張枠のものも）を、効果の山の捨て札へ片づける。 */
function clearEffectField(s: GameState): void {
  if (s.effectField.length > 0) {
    s.effectDiscard.push(...s.effectField);
    s.effectField = [];
  }
  if (s.effectExtra.length > 0) {
    s.effectDiscard.push(...s.effectExtra);
    s.effectExtra = [];
  }
}

/** 誰も選ばなかった特殊カードを、特殊カードの山の下に戻すゲームか。 */
export function recyclesSpecials(def: GameDef): boolean {
  return def.phases.some((p) => p.type === 'special' && p.recycle === true);
}

/**
 * 表になっていた特殊カードを片づける。選ばれたものはゲームから除く（選んだ人の持ち物は残る）。
 * 戻す設定なら、誰も選ばなかったものは特殊カードの山のいちばん下に戻す。
 * 紙で遊ぶとき（サイトが誰の持ち物も知らないとき）は、誰も選ばなかったものとして扱う。
 */
function clearSpecialField(def: GameDef, s: GameState): void {
  if (s.specialField.length === 0) return;
  const shown = s.specialField;
  s.specialField = [];
  const since = s.specialShownUid ?? 0;
  delete s.specialShownUid;
  const taken = (cardId: string) =>
    s.players.some((p) => (p.specials ?? []).some((inst) => inst.cardId === cardId && inst.uid >= since));
  const back = recyclesSpecials(def) ? shown.filter((id) => !taken(id)) : [];
  const removed = shown.filter((id) => !back.includes(id));
  if (back.length > 0) {
    s.specialDeck.unshift(...back);
    log(s, undefined, () => `誰も選ばなかった特殊カード${cardNames(def, back)}を、特殊カードの山の下に戻した`);
  }
  if (removed.length > 0) log(s, undefined, () => `特殊カード${cardNames(def, removed)}をゲームから除いた`);
}

/** 特殊カードの山から1枚を表にする。山がなくなっていたら、もう出さない。 */
function doSpecial(def: GameDef, s: GameState): void {
  clearSpecialField(def, s);
  const cardId = s.specialDeck.pop();
  if (cardId === undefined) {
    log(s, undefined, () => '特殊カードの山がなくなったので、特殊カードは出ない');
    return;
  }
  s.specialField = [cardId];
  s.specialShownUid = s.nextUid;
  // 紙で遊ぶときに余分にめくる数。山の下に戻ってまた出た拡張枠を数えすぎないよう、山に入っている枚数までにする
  if (givesSlot(getCard(def, cardId))) {
    const total = specialCards(def).reduce((n, c) => n + (givesSlot(c) ? Math.max(0, c.copies) : 0), 0);
    s.slotsShown = Math.min(s.slotsShown + 1, total);
  }
  log(s, undefined, () => `特殊カードを表にする：${cardNames(def, s.specialField)}`);
}

/** 山札から count 枚めくる。足りなければ、設定に従って捨て札を切り直すか、めくれるぶんだけにする。 */
function draw(def: GameDef, s: GameState, count: number): string[] {
  const cards: string[] = [];
  for (let i = 0; i < count; i++) {
    if (s.deck.length === 0) {
      // 切り直さない設定か、切り直す捨て札がなければ、出せるぶんだけで続ける
      if (def.deck.whenEmpty !== 'reshuffle' || s.discard.length === 0) break;
      const shuffled = shuffle(s.discard, s.rng);
      s.deck = shuffled.items;
      s.rng = shuffled.state;
      s.discard = [];
      log(s, undefined, () => '山札が尽きたので、捨て札を切り直した');
    }
    cards.push(s.deck.pop()!);
  }
  return cards;
}

function cardNames(def: GameDef, ids: readonly string[]): string {
  return ids.map((id) => `「${getCard(def, id).name}」`).join(' ');
}

/** 場を公開する。ゲームが終了した場合は false を返す。 */
function doReveal(def: GameDef, s: GameState, phase: Extract<PhaseDef, { type: 'reveal' }>, obs?: Observer): boolean {
  clearField(def, s);

  const count = revealCount(phase, s.round);
  const ends = def.deck.whenEmpty === 'end';
  const pile = usesEffectPile(def) ? '選ぶ山' : '山札';
  const preview = phase.preview === true && firstReveal(def) === phase;
  // 前のラウンドに見せておいたカードがあれば、それがこのラウンドの場になる
  const shown = preview && s.upcomingFor === s.round;

  // 足りるかどうかは、ふつうはラウンドの終わりに確かめて終わらせている。
  // ここで足りなくなるのは、1ラウンド目から足りないときと、1ラウンドに何度も場を公開するとき。
  if (ends && (shown ? s.upcoming.length : s.deck.length) < count) {
    finish(def, s, 'deck', `${pile}が尽きた`, obs);
    return false;
  }
  if (shown) {
    s.field = s.upcoming;
    s.upcoming = [];
  } else {
    s.field = draw(def, s, count);
  }
  log(s, undefined, () => (s.field.length > 0 ? `場を公開：${cardNames(def, s.field)}` : '場に公開できるカードがない'));

  if (preview) {
    s.upcomingFor = s.round + 1;
    const last = def.end.rounds !== undefined && s.round >= def.end.rounds;
    const next = revealCount(phase, s.round + 1);
    if (last) {
      // 決めたラウンド数の最後のラウンドなら、次に出るカードはない
      s.upcoming = [];
    } else if (ends && s.deck.length < next) {
      // 山が足りなくなったら終わるゲームでは、足りないぶんを半端に見せない
      s.upcoming = [];
      log(s, undefined, () => `${pile}が足りないので、次のラウンドに出るカードはない`);
    } else {
      s.upcoming = draw(def, s, next);
      log(s, undefined, () =>
        s.upcoming.length > 0 ? `次のラウンドに出る：${cardNames(def, s.upcoming)}` : '次のラウンドに出せるカードがない',
      );
    }
  }
  return true;
}

/**
 * 効果の山からめくり、めくられたカードを選んでいた人に「効果の山から出たとき」の効果を出す。
 * 効果の山が尽きたら、効果の山の捨て札を切り直す。どちらも空なら、めくれるぶんだけで終える。
 */
function doTrigger(
  def: GameDef,
  s: GameState,
  phase: Extract<PhaseDef, { type: 'trigger' }>,
  obs?: Observer,
): void {
  clearEffectField(s);

  const count = revealCount(phase, s.round);
  for (let i = 0; i < count; i++) {
    const cardId = drawEffect(s);
    if (cardId === null) break;
    s.effectField.push(cardId);
  }
  log(s, undefined, () => {
    const names = cardNames(def, s.effectField);
    return names ? `効果の山から：${names}` : '効果の山には、まだめくれるカードがない';
  });

  // 拡張枠のぶん、余分にめくって別の枠に置く。
  // 卓にプレイヤーがいない（紙で遊ぶ）ときは、これまでに出た拡張枠を誰かが選んでいるものとしてめくる。
  const extra =
    s.players.length > 0 ? Math.max(0, ...s.players.map((p) => p.slots ?? 0)) : s.slotsShown;
  for (let i = 0; i < Math.min(extra, REVEAL_CAP); i++) {
    const cardId = drawEffect(s);
    if (cardId === null) break;
    s.effectExtra.push(cardId);
  }
  if (s.effectExtra.length > 0) log(s, undefined, () => `拡張枠に：${cardNames(def, s.effectExtra)}`);

  const stack = phase.stack ?? DEFAULT_STACK;
  // 同じカードが、このフェーズで何枚目に出たか。拡張枠のカードは、ふつうの枠のあとに出たものとして数える
  // （ふつうの枠と拡張枠は同時にめくったものとして扱い、効果はまとめて出す）。
  const nth = new Map<string, number>();
  const all = [...s.effectField, ...s.effectExtra];
  all.forEach((cardId, i) => {
    const k = (nth.get(cardId) ?? 0) + 1;
    nth.set(cardId, k);
    const card = getCard(def, cardId);
    const effects = card.effects.filter((e) => e.when === 'onReveal');
    if (effects.length === 0) return;
    // 拡張枠の何番目か（ふつうの枠なら 0）。その数以上の拡張枠を持つ人だけが効果を得る
    const slot = i < s.effectField.length ? 0 : i - s.effectField.length + 1;
    s.players.forEach((p, pi) => {
      if ((p.slots ?? 0) < slot) return;
      const times = triggerTimes(stack, countOwned(p, cardId), k);
      for (let t = 0; t < times; t++) {
        for (const effect of effects) fire(def, s, pi, card, effect, obs);
      }
    });
  });

  // 「効果の山をめくるたび」の効果（おもに特殊カード）。めくり終えた場を見て、条件を満たしていれば出る
  s.players.forEach((p, pi) => {
    for (const instance of ownedInstances(p)) {
      const card = getCard(def, instance.cardId);
      for (const effect of card.effects) {
        if (effect.when === 'onTrigger') fire(def, s, pi, card, effect, obs);
      }
    }
  });
}

/** その人から見た「場」：効果の山からめくられて表になっているカードと、その人の拡張枠のカード。 */
export function effectFieldFor(s: Pick<GameState, 'effectField' | 'effectExtra'>, slots: number): string[] {
  return slots > 0 ? [...s.effectField, ...s.effectExtra.slice(0, slots)] : s.effectField.slice();
}

/** 場のカードを、条件の measure で数える。 */
export function measureField(def: GameDef, cards: readonly string[], measure: Measure, color?: PaletteColor): number {
  if (measure === 'cards') return cards.length;
  const byColor = new Map<string, number>();
  for (const id of cards) {
    const c = getCard(def, id).color;
    if (c) byColor.set(c, (byColor.get(c) ?? 0) + 1);
  }
  switch (measure) {
    case 'color':
      return color ? (byColor.get(color) ?? 0) : 0;
    case 'colors':
      return byColor.size;
    case 'singles':
      return [...byColor.values()].filter((n) => n === 1).length;
  }
}

/** 条件を満たしているか。条件がなければ満たしている。 */
export function conditionHolds(def: GameDef, cards: readonly string[], cond: Condition | undefined): boolean {
  if (!cond) return true;
  const n = measureField(def, cards, cond.measure, cond.color);
  switch (cond.op) {
    case 'eq':
      return n === cond.value;
    case 'gte':
      return n >= cond.value;
    case 'lte':
      return n <= cond.value;
  }
}

/** 効果を1つ出す。条件があれば、その人から見た場で確かめて、満たしていないときは何もしない。 */
function fire(def: GameDef, s: GameState, pi: number, card: CardDef, effect: CardEffect, obs?: Observer): void {
  if (effect.if && !conditionHolds(def, effectFieldFor(s, s.players[pi].slots ?? 0), effect.if)) {
    obs?.attempt?.(pi, card.id, false);
    return;
  }
  applyAction(def, s, pi, card, effect.action, obs);
}

/** 効果の山から1枚めくる。尽きていたら捨て札を切り直す。どちらも空なら null。 */
function drawEffect(s: GameState): string | null {
  if (s.effectDeck.length === 0) {
    if (s.effectDiscard.length === 0) return null;
    const shuffled = shuffle(s.effectDiscard, s.rng);
    s.effectDeck = shuffled.items;
    s.rng = shuffled.state;
    s.effectDiscard = [];
    log(s, undefined, () => '効果の山が尽きたので、効果の山の捨て札を切り直した');
  }
  return s.effectDeck.pop()!;
}

/** そのカードを何回選んでいるか。 */
function countOwned(p: PlayerState, cardId: string): number {
  let n = 0;
  for (const instance of p.tableau) if (instance.cardId === cardId) n++;
  return n;
}

/**
 * 同じカードの k 枚目が出たとき、それを owned 回選んでいる人に効果が何回出るか。
 * 選んでいない人には出ない。
 */
export function triggerTimes(stack: StackRule, owned: number, k: number): number {
  if (owned <= 0) return 0;
  switch (stack) {
    case 'single':
      return 1;
    case 'match':
      return owned >= k ? 1 : 0;
    case 'multiply':
      return owned;
  }
}

/** 自分の場のカードと、持っている特殊カード。効果を処理するときは、この順に見る。 */
function ownedInstances(p: PlayerState): CardInstance[] {
  return p.specials && p.specials.length > 0 ? [...p.tableau, ...p.specials] : p.tableau;
}

function doResolve(def: GameDef, s: GameState, obs?: Observer): void {
  s.players.forEach((p, pi) => {
    for (const instance of ownedInstances(p)) {
      const card = getCard(def, instance.cardId);
      for (const effect of card.effects) {
        const fires = effect.when === 'everyRound' || (effect.when === 'onceNext' && !instance.onceDone);
        if (fires) fire(def, s, pi, card, effect, obs);
      }
      instance.onceDone = true;
    }
  });
}

function endOfRound(def: GameDef, s: GameState, obs?: Observer): void {
  const { rounds, goals } = def.end;
  if (rounds !== undefined && s.round >= rounds) {
    finish(def, s, 'rounds', `${rounds}ラウンドが終わった`, obs);
    return;
  }
  // 終了フラグ：誰かがどれか1つでも満たしていたら、このラウンドで終わる（上に書いたものを先に見る）
  if (goals && endByGoal(def, s, obs)) return;
  // 終了フラグ：山札が、次のラウンドの場に出すぶんに足りない
  const reveal = firstReveal(def);
  if (reveal && def.deck.whenEmpty === 'end') {
    const shown = reveal.preview === true && s.upcomingFor === s.round + 1;
    const have = shown ? s.upcoming.length : s.deck.length;
    if (have < revealCount(reveal, s.round + 1)) {
      finish(def, s, 'deck', `${usesEffectPile(def) ? '選ぶ山' : '山札'}が尽きた`, obs);
      return;
    }
  }
  if (s.round >= MAX_ROUNDS) {
    finish(def, s, 'limit', `${MAX_ROUNDS}ラウンドを超えたため打ち切った（終了条件を見直してください）`, obs);
    return;
  }
  s.round++;
  s.phaseIndex = 0;
  // このラウンドにもらった「もう1枚」は、次のラウンドから使える
  for (const p of s.players) {
    if (p.extraPicksNext) {
      p.extraPicks = (p.extraPicks ?? 0) + p.extraPicksNext;
      delete p.extraPicksNext;
    }
  }
}

/**
 * 誰かが目標のどれか1つでも満たしていたら、ゲームを終える（上に書いた目標を先に見る）。終えたら true。
 */
function endByGoal(def: GameDef, s: GameState, obs?: Observer): boolean {
  const goals = def.end.goals ?? [];
  for (let i = 0; i < goals.length; i++) {
    const goal = goals[i];
    const hit = s.players.find((p) => (p.counters[goal.counter] ?? 0) >= goal.value);
    if (hit) {
      s.endGoal = i;
      const when = def.end.immediate ? '（その場で終了）' : '';
      finish(def, s, 'counter', `${hit.name}の${counterName(def, goal.counter)}が${goal.value}に届いた${when}`, obs);
      return true;
    }
  }
  return false;
}

/** 各自の場のカードの「ゲーム終了時」の効果を処理する。 */
function applyGameEndEffects(def: GameDef, s: GameState, obs?: Observer): void {
  s.players.forEach((p, pi) => {
    for (const instance of ownedInstances(p)) {
      const card = getCard(def, instance.cardId);
      for (const effect of card.effects) {
        if (effect.when === 'gameEnd') fire(def, s, pi, card, effect, obs);
      }
    }
  });
}

function finish(def: GameDef, s: GameState, code: EndCode, reason: string, obs?: Observer): void {
  applyGameEndEffects(def, s, obs);

  s.status = 'ended';
  s.awaiting = null;
  s.endReason = reason;
  s.endCode = code;
  s.ranking = rankPlayers(def, s);
  log(s, undefined, () => `ゲーム終了：${reason}`);
}

/** いまの数値で順位を付ける。同じ得点・同じ決め手なら同じ順位。 */
function rankPlayers(def: GameDef, s: GameState): RankingEntry[] {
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
  return ranking;
}

// ---------------------------------------------------------------------------
// 手で処理する効果
// ---------------------------------------------------------------------------

/** 1回に動かせる量の上限。打ちまちがいで大きく動かないようにする。 */
export const ADJUST_MAX = 100;

/**
 * 自分の数値を手で動かす（文章で書いた効果を処理するとき）。0より小さくはならない。
 * ゲームが終わったあとでも動かせて、そのときは順位を付け直す。
 * 動かせなかったときは、渡した状態をそのまま返す。
 */
export function adjustCounter(def: GameDef, state: GameState, player: number, counter: string, delta: number): GameState {
  if (!state.players[player] || !def.counters.some((c) => c.id === counter)) return state;
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > ADJUST_MAX) return state;
  const s = cloneState(state);
  const changed = addCounter(def, s.players[player], counter, delta);
  if (changed === 0) return state;
  if (!s.quiet) {
    // 続けて動かしたぶんは、1行にまとめる
    const last = s.log[s.log.length - 1];
    const merged = last?.adjust && last.player === player && last.round === s.round && last.adjust.counter === counter;
    const total = (merged ? last.adjust!.delta : 0) + changed;
    if (merged) s.log.pop();
    if (total !== 0) {
      s.log.push({
        round: s.round,
        player,
        text: `手で動かした：${counterName(def, counter)} ${signed(total)}`,
        adjust: { counter, delta: total },
      });
    }
  }
  if (s.status === 'ended') s.ranking = rankPlayers(def, s);
  return s;
}

// ---------------------------------------------------------------------------
// 紙で遊ぶとき（進行役の画面）
// ---------------------------------------------------------------------------
//
// 各自は紙のシートに書き込み、サイトは全員に共通の山だけを進める。
// 誰が何を選んだかをサイトは知らないので、プレイヤーのいない卓として扱い、
// 進行役が押すたびに手順を1つずつ進める。

/**
 * 進行役の画面で止まって見せる手順。「場を片づける」は見せるものがないので、止まらずに通る。
 * 「特殊カードを表にする」も止まらずに通り、表になった特殊カードは「選ぶ時間」に場のカードと一緒に見せる。
 */
export function isShownStep(phase: PhaseDef): boolean {
  return phase.type !== 'clear' && phase.type !== 'special';
}

/** プレイヤーのいない卓を用意する。山を切るだけで、まだ何もめくらない。 */
export function createTable(def: GameDef, seed: number): GameState {
  const piles = shufflePiles(def, seed);
  return {
    defId: def.id,
    seed,
    rng: piles.rng,
    round: 1,
    phaseIndex: 0,
    awaiting: null,
    deck: piles.deck,
    field: [],
    upcoming: [],
    upcomingFor: null,
    discard: [],
    effectDeck: [],
    effectField: [],
    effectDiscard: [],
    effectExtra: [],
    specialDeck: piles.specialDeck,
    specialField: [],
    slotsShown: 0,
    players: [],
    status: 'playing',
    endReason: null,
    endCode: null,
    ranking: null,
    log: [],
    nextUid: 1,
  };
}

/** 進行役の画面で、いま見せている手順。 */
export interface TableStep {
  round: number;
  /** 何番目のフェーズか（0始まり）。 */
  phaseIndex: number;
  phase: PhaseDef;
}

export interface TableProgress {
  state: GameState;
  /** いま行った手順。ゲームが終わって見せる手順がなければ null。 */
  step: TableStep | null;
}

/**
 * 次に見せる手順まで進める。見せるもののない手順（場を片づける）や、ラウンドの区切りは、止まらずに通る。
 * 選ぶ・効果を処理するは、各自が紙の上で行うので、サイトは何もしない。
 */
export function stepTable(def: GameDef, state: GameState): TableProgress {
  const s = cloneState(state);
  // 定義がおかしくても固まらないように、通る手順の数に上限を置く
  for (let guard = 0; guard < 10_000 && s.status === 'playing'; guard++) {
    if (s.phaseIndex >= def.phases.length) {
      if (def.phases.length === 0) break;
      endOfRound(def, s);
      continue;
    }
    const phaseIndex = s.phaseIndex;
    const phase = def.phases[phaseIndex];
    const round = s.round;
    switch (phase.type) {
      case 'reveal':
        if (!doReveal(def, s, phase)) return { state: s, step: null };
        break;
      case 'trigger':
        doTrigger(def, s, phase);
        break;
      case 'clear':
        clearField(def, s);
        clearEffectField(s);
        clearSpecialField(def, s);
        break;
      case 'special':
        doSpecial(def, s);
        break;
      case 'resolve':
      case 'choose':
        break;
    }
    s.phaseIndex++;
    if (isShownStep(phase)) return { state: s, step: { round, phaseIndex, phase } };
  }
  return { state: s, step: null };
}

/** 進行役が「ここで終わり」と決めたとき（誰かが目標に届いた、時間切れ、など）。 */
export function endTable(def: GameDef, state: GameState, reason: string): GameState {
  if (state.status === 'ended') return state;
  const s = cloneState(state);
  finish(def, s, 'counter', reason);
  return s;
}

/**
 * はじめから steps 回「次へ」を押したところの様子。
 * 同じ並び番号と回数なら、いつでも同じ結果になるので、画面を開き直しても続きから進められる。
 */
export function replayTable(def: GameDef, seed: number, steps: number): TableProgress {
  let progress: TableProgress = { state: createTable(def, seed), step: null };
  for (let i = 0; i < steps && progress.state.status === 'playing'; i++) {
    progress = stepTable(def, progress.state);
  }
  return progress;
}

// ---------------------------------------------------------------------------
// 効果
// ---------------------------------------------------------------------------

function applyAction(
  def: GameDef,
  s: GameState,
  pi: number,
  card: CardDef,
  action: Action,
  obs?: Observer,
): void {
  const p = s.players[pi];
  if (action.type === 'slot') {
    p.slots = (p.slots ?? 0) + 1;
    obs?.attempt?.(pi, card.id, true);
    log(s, pi, () => `${card.name}：効果の山の拡張枠が${p.slots}つになった`);
    return;
  }
  if (action.type === 'extraPick') {
    if (action.now) p.extraPicks = (p.extraPicks ?? 0) + 1;
    else p.extraPicksNext = (p.extraPicksNext ?? 0) + 1;
    obs?.attempt?.(pi, card.id, true);
    log(s, pi, () => `${card.name}：${action.now ? '次に選ぶとき' : '次のラウンドに'}、もう1枚選べる`);
    return;
  }
  if (action.type === 'gainEach') {
    const parts: string[] = [];
    let any = false;
    for (const counter of action.counters) {
      const changed = addCounter(def, p, counter, action.value);
      if (changed !== 0) {
        any = true;
        obs?.change?.(pi, card.id, counter, changed);
        parts.push(`${counterName(def, counter)} ${signed(changed)}`);
      }
    }
    obs?.attempt?.(pi, card.id, any);
    log(s, pi, () => `${card.name}：${parts.length > 0 ? parts.join('、') : 'どれも上限で、増えない'}`);
    return;
  }
  if (action.type === 'gainLowest') {
    const target = lowestCounter(def, p, action.counters);
    const changed = target === null ? 0 : addCounter(def, p, target, action.value);
    obs?.attempt?.(pi, card.id, changed !== 0);
    if (target === null || changed === 0) {
      log(s, pi, () => `${card.name}：どれも上限で、増えない`);
      return;
    }
    obs?.change?.(pi, card.id, target, changed);
    log(s, pi, () => `${card.name}：${counterName(def, target)} ${signed(changed)}（いちばん少ないものに入れた）`);
    return;
  }
  if (action.type === 'manual') {
    // サイトは数えない。本人の「やること」に足して、画面で見せる
    if (!s.quiet) {
      const todo = (p.todo ??= []);
      const same = todo.find((t) => t.cardId === card.id && t.text === action.text);
      if (same) same.times++;
      else todo.push({ cardId: card.id, text: action.text, times: 1 });
      s.log.push({ round: s.round, player: pi, text: `${card.name}：${action.text}（手で処理する）` });
    }
    return;
  }
  if (action.type === 'gain') {
    const amount = evalAmount(p, def, action.amount);
    const changed = amount === 0 ? 0 : addCounter(def, p, action.counter, amount);
    obs?.attempt?.(pi, card.id, changed !== 0);
    if (amount === 0) return;
    if (changed !== 0) obs?.change?.(pi, card.id, action.counter, changed);
    log(s, pi, () => `${card.name}：${counterName(def, action.counter)} ${signed(changed)}`);
    return;
  }
  const have = p.counters[action.from] ?? 0;
  if (have < action.fromAmount) {
    obs?.attempt?.(pi, card.id, false);
    log(s, pi, () => `${card.name}：${counterName(def, action.from)}が足りず、何も起きない`);
    return;
  }
  addCounter(def, p, action.from, -action.fromAmount);
  addCounter(def, p, action.to, action.toAmount);
  obs?.attempt?.(pi, card.id, true);
  obs?.change?.(pi, card.id, action.from, -action.fromAmount);
  obs?.change?.(pi, card.id, action.to, action.toAmount);
  log(
    s,
    pi,
    () =>
      `${card.name}：${counterName(def, action.from)} ${signed(-action.fromAmount)}、${counterName(def, action.to)} ${signed(action.toAmount)}`,
  );
}

/**
 * 「好きなもの1つ」をサイトが選ぶとき：いちばん少ないもの（同じなら先に並べたもの）。
 * 上限に届いているものは選ばない。どれも上限なら null。
 */
export function lowestCounter(def: GameDef, p: Pick<PlayerState, 'counters'>, counters: readonly string[]): string | null {
  let best: string | null = null;
  let bestValue = Infinity;
  for (const id of counters) {
    const c = def.counters.find((x) => x.id === id);
    const value = p.counters[id] ?? 0;
    if (c?.max !== undefined && value >= c.max) continue;
    if (value < bestValue) {
      best = id;
      bestValue = value;
    }
  }
  return best;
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

/**
 * カウンターを増減する。0より小さくはならず、上限があればそれより大きくならない。実際に変わった量を返す。
 * 合計の数値（sumOf）に入っている数値なら、合計も同じだけ動かす。合計の数値そのものは動かさない。
 */
function addCounter(def: GameDef, p: PlayerState, counter: string, delta: number): number {
  const c = def.counters.find((x) => x.id === counter);
  if (c?.sumOf) return 0;
  const before = p.counters[counter] ?? 0;
  let after = Math.max(0, before + delta);
  if (c?.max !== undefined) after = Math.min(after, Math.max(before, c.max));
  p.counters[counter] = after;
  const changed = after - before;
  if (changed !== 0) {
    for (const total of def.counters) {
      if (total.sumOf?.includes(counter)) p.counters[total.id] = (p.counters[total.id] ?? 0) + changed;
    }
  }
  return changed;
}

/** ゲームを始めるときの各自の数値。合計の数値は、並べた数値の最初の数の合計にする。 */
function startCounters(def: GameDef): Record<string, number> {
  const counters: Record<string, number> = Object.fromEntries(def.counters.map((c) => [c.id, c.initial]));
  for (const c of def.counters) {
    if (c.sumOf) counters[c.id] = c.sumOf.reduce((sum, id) => sum + (counters[id] ?? 0), 0);
  }
  return counters;
}

function canAfford(p: PlayerState, card: CardDef): boolean {
  if (!card.cost || card.cost.amount <= 0) return true;
  return (p.counters[card.cost.counter] ?? 0) >= card.cost.amount;
}

function cannotAfford(def: GameDef, counters: Record<string, number>, card: CardDef): string | null {
  const cost = card.cost;
  if (!cost || cost.amount <= 0) return null;
  const have = counters[cost.counter] ?? 0;
  if (have >= cost.amount) return null;
  return `${counterName(def, cost.counter)}が${cost.amount - have}足りない`;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** 記録を1行足す。文は必要なときだけ作る（quiet のあいだは作らない）。 */
function log(s: GameState, player: number | undefined, text: () => string): void {
  if (s.quiet) return;
  s.log.push(player === undefined ? { round: s.round, text: text() } : { round: s.round, player, text: text() });
}
