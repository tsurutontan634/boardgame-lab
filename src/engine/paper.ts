// 紙とペンで遊ぶときに使う文章と、印刷するシートの中身を、ゲーム定義から作る。
// 進行役の画面とシートは、どちらもここで作ったものを並べるだけ。

import {
  describeAction,
  describeCondition,
  describeCost,
  describeEndFlags,
  describeRules,
  timingLabel,
  PHASE_LABEL,
} from './describe';
import {
  DEFAULT_STACK,
  conditionHolds,
  endsWhenDeckEmpty,
  givesSlot,
  revealCount,
  specialCards,
  usesEffectPile,
} from './engine';
import type { Action, CardDef, CounterDef, GameDef, PhaseDef, StackRule } from './types';

function cardOf(def: GameDef, id: string): CardDef {
  return (
    def.cards.find((c) => c.id === id) ??
    def.specials?.find((c) => c.id === id) ?? { id, name: id, copies: 0, effects: [] }
  );
}

// ---------------------------------------------------------------------------
// 進行役の画面
// ---------------------------------------------------------------------------

/** 効果の山から出たカード1種類ぶんの読み上げ。 */
/** 紙で遊ぶときは、どの効果も各自が手で処理する。文章で書いた効果に「手で」の目印は付けない。 */
function paperAction(def: GameDef, action: Action): string {
  if (action.type === 'manual') return action.text.trim();
  // 紙では「好きなもの1つ」は本人が選ぶので、サイトでの選び方は書かない
  if (action.type === 'gainLowest') {
    const names = action.counters.map((id) => def.counters.find((c) => c.id === id)?.name ?? id).join('・');
    return `${action.label ?? `${names}のどれか1つ`}+${action.value}（自分で選ぶ）`;
  }
  return describeAction(def, action);
}

export interface RevealedGroup {
  card: CardDef;
  /** この手順で同じカードが何枚出たか。 */
  count: number;
  /** 印がある人が受け取る効果。出ても何も起きないカードなら空。 */
  effects: string[];
  /** 何回ぶん受け取るかの説明。1枚だけ出て、1回ぶんのときは null。 */
  times: string | null;
}

/** 同じカードが count 枚出たとき、印がある人は何回ぶん受け取るか。 */
export function describeTimes(stack: StackRule, count: number): string | null {
  switch (stack) {
    case 'single':
      return count > 1 ? `${count}枚出たので、印がある人は${count}回ぶん（印の数は関係なし）` : null;
    case 'match':
      return count > 1 ? `${count}枚出たので、印の数だけ（多くても${count}回ぶん）` : null;
    case 'multiply':
      return count > 1 ? `${count}枚出たので、印1つにつき${count}回ぶん` : '印1つにつき1回ぶん';
  }
}

/** 効果の山から出たカードを同じ種類ごとにまとめ、紙の人がすることを文章にする。 */
export function describeRevealed(def: GameDef, cardIds: readonly string[]): RevealedGroup[] {
  const trigger = def.phases.find((p): p is Extract<PhaseDef, { type: 'trigger' }> => p.type === 'trigger');
  const stack = trigger?.stack ?? DEFAULT_STACK;
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const id of cardIds) {
    if (!counts.has(id)) order.push(id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return order.map((id) => {
    const card = cardOf(def, id);
    const count = counts.get(id)!;
    const effects = card.effects.filter((e) => e.when === 'onReveal').map((e) => paperAction(def, e.action));
    return { card, count, effects, times: effects.length > 0 ? describeTimes(stack, count) : null };
  });
}

/**
 * 効果の山をめくったあと、「効果の山をめくるたび」の効果を持つカード（おもに特殊カード）のうち、
 * 場（拡張枠を除く）で条件を満たしているものを、持っている人がすることとして文章にする。
 */
export function describeTriggerSpecials(def: GameDef, cardIds: readonly string[]): string[] {
  const lines: string[] = [];
  const owners = [
    ...specialCards(def).map((card) => ({ card, who: `特殊カード「${card.name}」を持っている人` })),
    ...def.cards.map((card) => ({ card, who: `「${card.name}」に印がある人（印1つにつき）` })),
  ];
  for (const { card, who } of owners) {
    if (card.copies <= 0) continue;
    const effects = card.effects.filter((e) => e.when === 'onTrigger' && conditionHolds(def, cardIds, e.if));
    if (effects.length === 0) continue;
    const reason = effects[0].if ? `（${describeCondition(def, effects[0].if)}）` : '';
    lines.push(`${who}${reason}：${effects.map((e) => paperAction(def, e.action)).join('、')}`);
  }
  return lines;
}

/** ゲームが終わったあと、各自が紙の上ですること。 */
export function describeFinish(def: GameDef): string[] {
  const lines: string[] = [];
  const endCards = def.cards.filter((c) => c.copies > 0 && c.effects.some((e) => e.when === 'gameEnd'));
  for (const card of endCards) {
    const effects = card.effects.filter((e) => e.when === 'gameEnd').map((e) => paperAction(def, e.action));
    lines.push(`「${card.name}」に印がある人：印1つにつき ${effects.join('、')}`);
  }
  const endSpecials = specialCards(def).filter((c) => c.copies > 0 && c.effects.some((e) => e.when === 'gameEnd'));
  for (const card of endSpecials) {
    const effects = card.effects.filter((e) => e.when === 'gameEnd').map((e) => paperAction(def, e.action));
    lines.push(`特殊カード「${card.name}」を持っている人：1枚につき ${effects.join('、')}`);
  }
  const score = def.counters.find((c) => c.id === def.victory.counter)?.name ?? def.victory.counter;
  lines.push(`${score}を数えて、シートの「最後の${score}」に書く。`);
  const tiebreak = def.victory.tiebreak
    ? (def.counters.find((c) => c.id === def.victory.tiebreak)?.name ?? def.victory.tiebreak)
    : null;
  lines.push(tiebreak ? `${score}がいちばん多い人の勝ち。同点なら${tiebreak}が多い人。` : `${score}がいちばん多い人の勝ち。`);
  return lines;
}

// ---------------------------------------------------------------------------
// 印刷するシート
// ---------------------------------------------------------------------------

/** 記録欄の行数の上限。これより長いゲームは、裏や別の紙に続けてもらう。 */
export const SHEET_MAX_ROUNDS = 20;
/** 小さめのシート（A4に2人ぶん）の記録欄の行数の上限。 */
export const SHEET_SMALL_ROUNDS = 12;
/** 印の欄の数の上限。 */
export const SHEET_MAX_MARKS = 8;
/**
 * 特殊カードを1種類ずつ並べるのは、この種類数まで。これより多いゲームは、
 * 持っている特殊カードの名前を書きこむ空欄にする（シートに収まらないため）。
 */
export const SHEET_MAX_SPECIAL_KINDS = 8;
/** 特殊カードの名前を書きこむ空欄の行数。 */
export const SHEET_SPECIAL_BLANK_ROWS = 6;

export interface SheetCard {
  card: CardDef;
  /** 選ぶたびに1つぬる印の欄の数。 */
  marks: number;
  /** コスト。無料なら null。 */
  cost: string | null;
  effects: { when: string; text: string }[];
}

/** 上限がこの数以下の数値は、記録の表の列ではなく、上限ぶんのマスに印を付けていく欄にする。 */
export const SHEET_TRACK_MAX = 30;

export interface Sheet {
  title: string;
  cards: SheetCard[];
  /** ラウンドの記録の表に列を作る数値（マスで数える数値と、合計の数値は入らない）。 */
  counters: CounterDef[];
  /** 上限ぶんのマスに、増えるたびに印を付けていく数値（上限が小さい数値）。 */
  tracks: { counter: CounterDef; boxes: number }[];
  /** 合計の数値（あれば）。最後に、マスの印の数を足して書く。 */
  sums: { counter: CounterDef; parts: string[] }[];
  /** 記録欄のラウンド数。 */
  rounds: number;
  /** 長くても何ラウンドで終わるか（決めたラウンド数か、山札がなくなるまで）。決まらないゲームなら null。 */
  longest: number | null;
  /** 記録欄が足りなくなるかもしれないなら true（長さが決まらないか、記録欄より長い）。 */
  roundsOpen: boolean;
  /** 終わり方（終了フラグ）。どれか1つでも当てはまったら終わる。 */
  endFlags: string[];
  /** 1ラウンドの流れ（短い見出し）。 */
  flow: string[];
  /** ルールの全文。シートの下に小さく載せる。 */
  rules: { heading: string; numbered: boolean; lines: string[] }[];
  /** 勝敗を決める数値の名前。 */
  scoreName: string;
  /** 「選んだカード」の列の見出し。 */
  pickLabel: string;
  /**
   * 特殊カードの欄。使わないゲームでは null。
   * list：種類ごとに並べ、選んだらチェックする / blank：選んだ特殊カードの名前を書きこむ空欄（種類が多いとき）。
   */
  specials: { mode: 'list'; cards: SheetCard[] } | { mode: 'blank'; rows: number } | null;
  /** 拡張枠を増やす特殊カード（やカード）があるか。あれば、拡張枠の数を書く欄を出す。 */
  slots: boolean;
}

function sheetCard(def: GameDef, card: CardDef, marks: number): SheetCard {
  return {
    card,
    marks,
    cost: card.cost && card.cost.amount > 0 ? describeCost(def, card) : null,
    effects: card.effects.map((e) => ({
      when: timingLabel(e.when),
      text: `${e.if ? `${describeCondition(def, e.if)}なら、` : ''}${paperAction(def, e.action)}`,
    })),
  };
}

/**
 * 長くても何ラウンドで終わるか。決めたラウンド数と、山札がなくなるまでのラウンド数の、短いほう。
 * どちらも決まっていなければ null。
 */
export function longestGame(def: GameDef): number | null {
  let longest = def.end.rounds ?? null;
  const reveal = def.phases.find((p): p is Extract<PhaseDef, { type: 'reveal' }> => p.type === 'reveal');
  if (reveal && endsWhenDeckEmpty(def)) {
    let left = def.cards.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
    let played = 0;
    // 1ラウンドに場を公開するフェーズが1つのゲームを数える（いくつもあるゲームは、もっと早く終わる）
    while (played < 500) {
      const need = revealCount(reveal, played + 1);
      if (need <= 0 || need > left) break;
      left -= need;
      played++;
    }
    longest = longest === null ? played : Math.min(longest, played);
  }
  return longest;
}

/** マスに印を付けて数える数値か（上限が小さく、最初の数が0で、合計の数値ではない）。 */
function isTrack(c: CounterDef): boolean {
  return !c.sumOf && c.max !== undefined && c.max <= SHEET_TRACK_MAX && c.initial === 0;
}

/** ゲーム定義から、各自が書き込むシートの中身を作る。 */
export function buildSheet(def: GameDef): Sheet {
  const twoPiles = usesEffectPile(def);
  const cards: SheetCard[] = def.cards
    .filter((c) => c.copies > 0)
    .map((card) =>
      // 効果の山のゲームでは、場に出る回数（＝枚数）より多くは選べない。
      // 山を切り直すゲームでは同じカードが何度も出るので、少ない種類にも3つは用意する。
      sheetCard(def, card, Math.min(SHEET_MAX_MARKS, twoPiles ? card.copies : Math.max(3, card.copies))),
    );

  // 特殊カードは表になるたびにゲームから除くので、選べるのは多くても枚数ぶん
  const specialKinds = specialCards(def).filter((c) => c.copies > 0);
  const specials: Sheet['specials'] =
    specialKinds.length === 0
      ? null
      : specialKinds.length <= SHEET_MAX_SPECIAL_KINDS
        ? { mode: 'list', cards: specialKinds.map((card) => sheetCard(def, card, Math.min(SHEET_MAX_MARKS, card.copies))) }
        : { mode: 'blank', rows: SHEET_SPECIAL_BLANK_ROWS };
  const slots = [...def.cards, ...specialKinds].some((c) => c.copies > 0 && givesSlot(c));

  const longest = longestGame(def);
  const rounds = Math.max(1, Math.min(SHEET_MAX_ROUNDS, longest ?? 12));
  const score = def.counters.find((c) => c.id === def.victory.counter);

  return {
    title: def.name.trim() || '名前のないゲーム',
    cards,
    counters: def.counters.filter((c) => !c.sumOf && !isTrack(c)),
    tracks: def.counters.filter(isTrack).map((counter) => ({ counter, boxes: counter.max! })),
    sums: def.counters
      .filter((c) => c.sumOf)
      .map((counter) => ({
        counter,
        parts: counter.sumOf!.map((id) => def.counters.find((c) => c.id === id)?.name ?? id),
      })),
    rounds,
    longest,
    roundsOpen: longest === null || longest > SHEET_MAX_ROUNDS,
    endFlags: describeEndFlags(def),
    flow: def.phases.map((p) => PHASE_LABEL[p.type]),
    rules: describeRules(def),
    scoreName: score?.name ?? def.victory.counter,
    pickLabel: twoPiles ? '印を付けたカード' : '取ったカード',
    specials,
    slots,
  };
}
