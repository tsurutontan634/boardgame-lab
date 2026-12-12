// ゲーム定義から、人が読むルール文とカードの文面を作る。
// 文面は必ず定義から作るので、「書いてあるルール」と「実際の動き」が食い違わない。

import {
  DEFAULT_STACK,
  endsWhenDeckEmpty,
  givesSlot,
  recyclesSpecials,
  specialCards,
  usesEffectPile,
  usesManual,
  usesPreview,
  usesSpecials,
} from './engine';

import type {
  Action,
  CardDef,
  CardEffect,
  CompareOp,
  Condition,
  GameDef,
  Measure,
  PaletteColor,
  PhaseDef,
  StackRule,
  Timing,
  Visibility,
} from './types';

/** 拡張枠を増やすカードが、山に入っているか。 */
function usesSlots(def: GameDef): boolean {
  return [...def.cards, ...specialCards(def)].some((c) => c.copies > 0 && givesSlot(c));
}

/** 「効果の山をめくるたび」の効果を持つカードが、山に入っているか。 */
function usesOnTrigger(def: GameDef): boolean {
  return [...def.cards, ...specialCards(def)].some((c) => c.copies > 0 && c.effects.some((e) => e.when === 'onTrigger'));
}

/** 「もう1枚選べる」カードが、山に入っているか。 */
export function usesExtraPick(def: GameDef): boolean {
  return [...def.cards, ...specialCards(def)].some(
    (c) => c.copies > 0 && c.effects.some((e) => e.action.type === 'extraPick'),
  );
}

const TIMING_LABEL: Record<Timing, string> = {
  onAcquire: '選んだとき',
  everyRound: '毎ラウンド',
  onceNext: '次に1回だけ',
  onReveal: '効果の山から出たとき',
  onTrigger: '効果の山をめくるたび',
  gameEnd: 'ゲーム終了時',
};

const PALETTE_NAME: Record<PaletteColor, string> = {
  red: '赤',
  blue: '青',
  green: '緑',
  yellow: '黄',
  purple: '紫',
  orange: '橙',
  pink: '桃',
  gray: '灰',
  cyan: '水色',
  brown: '茶',
};

/** 色の呼び名。同じ色の数値があれば、その名前（「10色の山」の「水」など）を使う。 */
export function colorName(def: GameDef, color: PaletteColor): string {
  return def.counters.find((c) => c.color === color && !c.sumOf)?.name ?? PALETTE_NAME[color];
}

export const MEASURE_LABEL: Record<Measure, string> = {
  color: 'ある色のカードの枚数',
  colors: '何色あるか',
  singles: '1枚しかない色の数',
  cards: 'カードの枚数',
};

export const OP_LABEL: Record<CompareOp, string> = {
  eq: 'ちょうど',
  gte: '以上',
  lte: '以下',
};

/** 条件の文。「場に赤がちょうど3枚」「場に5色以上」など。 */
export function describeCondition(def: GameDef, cond: Condition): string {
  const n = cond.value;
  const num = (unit: string) => (cond.op === 'eq' ? `ちょうど${n}${unit}` : `${n}${unit}${OP_LABEL[cond.op]}`);
  switch (cond.measure) {
    case 'color': {
      const color = cond.color ? colorName(def, cond.color) : '（色が未設定）';
      if (cond.op === 'eq' && n === 0) return `場に${color}が1枚もない`;
      return `場に${color}が${num('枚')}`;
    }
    case 'colors':
      return `場に${num('色')}ある`;
    case 'singles':
      if (cond.op === 'eq' && n === 0) return '場に1枚しかない色がない（どの色も2枚以上）';
      return `場に1枚しかない色が${num('つ')}`;
    case 'cards':
      return `場のカードが${num('枚')}`;
  }
}

/** 並べた数値の呼び名。label があればそれ、なければ名前を「・」でつなぐ。 */
function counterList(def: GameDef, counters: readonly string[]): string {
  return counters.map((id) => name(def, id)).join('・');
}

export const PHASE_LABEL: Record<PhaseDef['type'], string> = {
  reveal: '場を公開する',
  trigger: '効果の山をめくる',
  resolve: '効果を処理する',
  choose: '全員が同時に選ぶ',
  clear: '場を片づける',
  special: '特殊カードを表にする',
};

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  all: 'ぜんぶ見える',
  scores: '得点だけ見える',
  hidden: '最後まで見えない',
};

export const VISIBILITY_HINT: Record<Visibility, string> = {
  all: 'ほかの人の得点・持ち物・取ったカードを、いつでも見られます。人数が多いときは、上位の人と自分の順位を表示します。',
  scores: '順位表（得点）は見えますが、ほかの人が取ったカードは見えません。',
  hidden: 'ゲーム中は自分の分だけが見えます。終わったときに、結果をまとめて発表します。',
};

export const STACK_LABEL: Record<StackRule, string> = {
  single: '出た1枚につき1回',
  match: '自分が選んだ回数まで',
  multiply: '選んだ回数ぶん、何倍にもなる',
};

/** 同じカードを何度も選んだ人に、効果が何回出るかの説明。 */
export function describeStack(stack: StackRule): string {
  switch (stack) {
    case 'single':
      return '同じカードを何度選んでいても、出た1枚につき効果は1回。';
    case 'match':
      return '同じカードが同時に何枚も出たときは、自分が選んだ回数まで効果を得る（2回選んでいれば2枚ぶんまで）。';
    case 'multiply':
      return '同じカードを2回選んでいれば、出た1枚につき効果は2回（選んだ回数ぶん）。';
  }
}

/** めくる枚数の言い方。増えていく設定なら、増え方も書く。 */
export function describeCount(phase: { count: number; grow?: number; max?: number }): string {
  const grow = phase.grow ?? 0;
  if (grow <= 0) return `${phase.count}枚`;
  const cap = phase.max !== undefined ? `、${phase.max}枚まで` : '';
  if (phase.count === grow && grow === 1) return `ラウンドの数と同じ枚数（1ラウンド目は1枚、2ラウンド目は2枚${cap}）`;
  return `1ラウンド目は${phase.count}枚、そのあと1ラウンドごとに${grow}枚ずつ増やした枚数（${phase.max !== undefined ? `${phase.max}枚まで` : '上限なし'}）`;
}

function name(def: GameDef, counterId: string): string {
  return def.counters.find((c) => c.id === counterId)?.name ?? counterId;
}

function signed(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function timingLabel(timing: Timing): string {
  return TIMING_LABEL[timing];
}

/** 文章で書いた効果に添える目印。サイトは数えず、各自が手で処理する。 */
export const MANUAL_MARK = '手で';

export function describeAction(def: GameDef, action: Action): string {
  if (action.type === 'manual') return `${action.text.trim() || '（文章がまだありません）'}〔${MANUAL_MARK}〕`;
  if (action.type === 'slot') {
    return '自分だけの拡張枠を1つ増やす（ずっと続く。毎ラウンド効果の山を1枚多くめくり、その枠のカードは自分だけが使える）';
  }
  if (action.type === 'extraPick') return action.now ? 'このラウンドに、もう1枚選べる' : '次のラウンドに、もう1枚選べる';
  if (action.type === 'gainEach') {
    return `${action.label ?? counterList(def, action.counters)}を、それぞれ${signed(action.value)}`;
  }
  if (action.type === 'gainLowest') {
    return `${action.label ?? `${counterList(def, action.counters)}のどれか1つ`}${signed(action.value)}（サイトでは、いちばん少ないものに入る）`;
  }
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
  const cond = effect.if ? `${describeCondition(def, effect.if)}なら、` : '';
  return `${TIMING_LABEL[effect.when]}：${cond}${describeAction(def, effect.action)}`;
}

export function describeCost(def: GameDef, card: CardDef): string {
  if (!card.cost || card.cost.amount <= 0) return '無料';
  return `${name(def, card.cost.counter)}${card.cost.amount}`;
}

/** 「3枚」「ラウンドの数と同じ枚数（…）を」のように、「めくる」の前に置ける形にする。 */
function countPhrase(phase: { count: number; grow?: number; max?: number }): string {
  return (phase.grow ?? 0) > 0 ? `${describeCount(phase)}を` : describeCount(phase);
}

export function describePhase(def: GameDef, phase: PhaseDef): string {
  const twoPiles = usesEffectPile(def);
  switch (phase.type) {
    case 'reveal': {
      // 先に見せるのは、流れの中で最初の「場を公開する」だけ
      const preview = phase.preview === true && def.phases.find((p) => p.type === 'reveal') === phase;
      const pile = twoPiles ? '選ぶ山' : '共通の山札';
      const tidy = twoPiles ? '場に残っているカードを効果の山の捨て札に置き、' : '場に残っているカードを捨て札にし、';
      if (!preview) return `${tidy}${pile}から${countPhrase(phase)}めくって場に並べる。`;
      return `${tidy}前のラウンドに見せておいたカードを場に並べる（1ラウンド目は、${pile}から${countPhrase(phase)}めくって並べる）。続けて、次のラウンドに出すカードを${pile}からめくり、場のうしろに見せておく。うしろのカードを選べるのは、次のラウンドから。`;
    }
    case 'trigger': {
      const slots = usesSlots(def)
        ? '拡張枠を持っている人がいれば、持っている数のいちばん多い人に合わせて、拡張枠の数だけ余分にめくって別の枠に置く。別の枠の1枚目は拡張枠を1つ以上、2枚目は2つ以上持っている人だけが効果を得られる。'
        : '';
      const every = usesOnTrigger(def)
        ? 'そのあと、「効果の山をめくるたび」の効果を持っている人は、めくられたカード（と自分の拡張枠のカード）を見て、条件を満たしていれば効果を得る。'
        : '';
      return `前に出ていたカードを効果の山の捨て札に置き、効果の山から${countPhrase(phase)}めくる。${slots}めくられたカードを選んでいた人は、そのカードの「効果の山から出たとき」の効果を得る。${describeStack(phase.stack ?? DEFAULT_STACK)}${every}`;
    }
    case 'special':
      return phase.recycle
        ? '前に表になっていた特殊カードを片づけ（誰も選ばなかったものは、特殊カードの山のいちばん下に戻す）、特殊カードの山から1枚を表にする。山がなくなっていたら、もう出さない。'
        : '前に表になっていた特殊カードをゲームから除き、特殊カードの山から1枚を表にする。山がなくなっていたら、もう出さない。';
    case 'clear': {
      const special = !usesSpecials(def)
        ? ''
        : recyclesSpecials(def)
          ? '表になっていた特殊カードは、選ばれたものはゲームから除き、誰も選ばなかったものは特殊カードの山のいちばん下に戻す。'
          : '表になっていた特殊カードは、ゲームから除く。';
      return twoPiles
        ? `場のカード（選ばれたものも、選ばれなかったものも）と、効果の山から出ていたカードを、すべて効果の山の捨て札に置く。${special}`
        : `場のカードを捨て札に置く。${special}`;
    }
    case 'resolve':
      return '各自、自分の場のカードの「毎ラウンド」と「次に1回だけ」の効果を、置いた順に処理する。';
    case 'choose': {
      const pass = phase.pass
        ? `選ばずにパスしてもよい（パスすると${name(def, phase.pass.counter)}${signed(phase.pass.amount)}）。`
        : '選ばずにパスしてもよい。';
      const pay = def.cards.some((c) => c.cost && c.cost.amount > 0) ? 'コストを払って' : '';
      const take = twoPiles
        ? `場のカードから1枚を選び、${pay}自分が選んだカードとして記録する（カードそのものは場に残る）。`
        : `場のカードから1枚を選び、${pay}自分の場に置く。`;
      const special = usesSpecials(def)
        ? '場のカードの代わりに、表になっている特殊カードを選んでもよい（どちらか1つだけ）。特殊カードを選んだ人は、その特殊カードを持ち、効果を得る。'
        : '';
      const extra = usesExtraPick(def)
        ? '公開したあと、「もう1枚選べる」を使える人は、同じ場（と特殊カード）から、このラウンドに選んだもの以外をもう1枚選んでよい（パスしてもよいが、パスでもらえるものはない）。'
        : '';
      return `${take}${special}${pass}同じカードを複数人が選んでもよい。全員が選び終えたら同時に公開する。${extra}`;
    }
  }
}

/** ほかの人の様子を見せない設計のときだけ、ルール文に一言そえる。 */
function visibilityLines(def: GameDef): string[] {
  switch (def.visibility) {
    case 'scores':
      return ['ゲーム中、ほかの人の得点は見てよいが、取ったカードは見ない（部屋を作るときに変えられる）。'];
    case 'hidden':
      return ['ゲーム中、ほかの人の得点も取ったカードも見ない。終わったときにまとめて発表する（部屋を作るときに変えられる）。'];
    default:
      return [];
  }
}

/**
 * 終わり方（終了フラグ）を、短い言い方で並べる。どれか1つでも当てはまったら終わる。
 * 画面やシートに、箇条書きで見せるときに使う。
 */
export function describeEndFlags(def: GameDef): string[] {
  const flags: string[] = [];
  if (def.end.rounds !== undefined) flags.push(`${def.end.rounds}ラウンドを終えた`);
  for (const goal of def.end.goals ?? []) flags.push(`誰かの${name(def, goal.counter)}が${goal.value}以上になった`);
  if (endsWhenDeckEmpty(def)) flags.push(`${usesEffectPile(def) ? '選ぶ山' : '山札'}がなくなった`);
  return flags;
}

/** ルール文の「ゲームの終了」。終わり方が2つ以上あるときは、番号を付けて並べる。 */
function describeEnd(def: GameDef): string[] {
  const pile = usesEffectPile(def) ? '選ぶ山' : '山札';
  const one: string[] = [];
  const many: string[] = [];
  if (def.end.rounds !== undefined) {
    one.push(`${def.end.rounds}ラウンドを終えたら終了する。`);
    many.push(`${def.end.rounds}ラウンドを終えた。`);
  }
  for (const goal of def.end.goals ?? []) {
    if (def.end.immediate) {
      one.push(`誰かの${name(def, goal.counter)}が${goal.value}以上になったら、その場で終了する。`);
      many.push(`誰かの${name(def, goal.counter)}が${goal.value}以上になった（その場で終了）。`);
    } else {
      one.push(`ラウンドの終わりに、誰かの${name(def, goal.counter)}が${goal.value}以上なら終了する。`);
      many.push(`ラウンドの終わりに、誰かの${name(def, goal.counter)}が${goal.value}以上になっている。`);
    }
  }
  if (endsWhenDeckEmpty(def)) {
    one.push(`ラウンドの終わりに、${pile}が次のラウンドにめくる枚数に足りなければ終了する。`);
    many.push(`ラウンドの終わりに、${pile}が次のラウンドにめくる枚数に足りない。`);
  }
  if (one.length === 0) return ['終了条件が決まっていない。'];
  const lines =
    one.length === 1
      ? one
      : [
          `終わり方（終了フラグ）は${many.length}つ。どれか1つでも当てはまったら、そこでゲームを終了する。`,
          ...many.map((line, i) => `終了フラグ${i + 1}：${line}`),
        ];
  if (def.end.immediate && (def.end.goals?.length ?? 0) > 0) {
    lines.push(
      '「その場で終了」は、手順を1つ終えるたびに確かめる。同時にめくった効果の山のカードや、全員の選択は、全部処理してから確かめる。終了したら、そのあとの手順は行わない。',
    );
  }
  return lines;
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
  const start = def.counters
    .filter((c) => !c.sumOf)
    .map((c) => `${c.name}${c.initial}`)
    .join('、');
  // 上限と合計の説明。同じ上限の数値はまとめる
  const caps = new Map<number, string[]>();
  for (const c of def.counters) if (c.max !== undefined && !c.sumOf) caps.set(c.max, [...(caps.get(c.max) ?? []), c.name]);
  const counterNotes = [
    ...[...caps].map(([max, names]) => `${names.join('・')}は、それぞれ${max}までしか増えない（超えたぶんはもらえない）。`),
    ...def.counters
      .filter((c) => c.sumOf)
      .map((c) => `${c.name}は、${c.sumOf!.map((id) => name(def, id)).join('・')}の合計。`),
  ];

  const twoPiles = usesEffectPile(def);
  const setup: RuleSection = {
    heading: '準備',
    numbered: false,
    lines: [
      `人数：${players}。`,
      twoPiles
        ? `カード${totalCards}枚（${kinds}種類）をよく切って、全員共通の「選ぶ山」にする。「効果の山」は空のまま始める。`
        : `カード${totalCards}枚（${kinds}種類）をよく切って、全員共通の山札にする。`,
      ...(usesSpecials(def)
        ? [
            `特殊カード${specialCards(def).reduce((sum, c) => sum + Math.max(0, c.copies), 0)}枚（${specialCards(def).filter((c) => c.copies > 0).length}種類）をよく切って、「特殊カードの山」にする。`,
          ]
        : []),
      `各プレイヤーは ${start} を持って始める。`,
      ...counterNotes,
    ],
  };

  const round: RuleSection = {
    heading: '1ラウンドの流れ',
    numbered: true,
    lines: def.phases.map((p) => `${PHASE_LABEL[p.type]}：${describePhase(def, p)}`),
  };

  // 効果の山を使うゲームでは、選ぶ山には切り直す捨て札がない
  const whenEmpty = twoPiles && def.deck.whenEmpty === 'reshuffle' ? 'continue' : def.deck.whenEmpty;
  const pileName = twoPiles ? '選ぶ山' : '山札';
  const emptyLine =
    whenEmpty === 'reshuffle'
      ? '捨て札を切り直して、新しい山札にする。'
      : whenEmpty === 'end'
        ? `${pileName}は切り直さない。次のラウンドにめくる枚数に足りなくなったら、ゲームを終了する。`
        : `${pileName}が尽きても切り直さない。出せるぶんだけ出して続ける。`;
  const deck: RuleSection = {
    heading: '山札が尽きたとき',
    numbered: false,
    lines: twoPiles
      ? [emptyLine, '効果の山が尽きたら、効果の山の捨て札を切り直して、新しい効果の山にする。']
      : [emptyLine],
  };

  const endLines = describeEnd(def);
  if ([...def.cards, ...specialCards(def)].some((c) => c.effects.some((e) => e.when === 'gameEnd'))) {
    endLines.push(
      usesSpecials(def)
        ? '終了したら、各自の場のカードと持っている特殊カードの「ゲーム終了時」の効果を処理する。'
        : '終了したら、各自の場のカードの「ゲーム終了時」の効果を処理する。',
    );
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
    {
      heading: '補足',
      numbered: false,
      lines: [
        '数値は0より小さくならない。',
        ...(def.phases.some((p) => p.type === 'choose')
          ? ['場にカードが1枚もないときは、全員がパスしたものとして先へ進む。']
          : []),
        ...(usesPreview(def) && def.end.rounds !== undefined
          ? ['最後のラウンドでは、次のラウンドに出すカードはめくらない。']
          : []),
        ...(usesManual(def)
          ? [`〔${MANUAL_MARK}〕と書かれた効果は、サイトは数えない。効果が出た人が、文章のとおりに自分の数値を動かす。`]
          : []),
        ...visibilityLines(def),
      ],
    },
  ];
}
