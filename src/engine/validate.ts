// ゲーム定義のチェック。ゲームを動かす前に、ルールの穴や食い違いを見つける。
// ここにあるのは定義を読むだけで分かる指摘。実際に何百回も回して分かる指摘
// （強すぎる選び方、選ばれないカードなど）は、自動プレイの側で扱う。

import { LIMITS } from './schema';
import type { Action, Amount, GameDef, Issue } from './types';

export function validateDef(def: GameDef): Issue[] {
  const issues: Issue[] = [];
  const error = (where: string, message: string) => issues.push({ level: 'error', where, message });
  const warning = (where: string, message: string) => issues.push({ level: 'warning', where, message });

  const counterIds = new Set(def.counters.map((c) => c.id));
  const counterLabel = (id: string) => def.counters.find((c) => c.id === id)?.name ?? id;
  const checkCounter = (where: string, id: string) => {
    if (!counterIds.has(id)) error(where, `数値「${id}」が定義されていません。`);
  };

  // --- 名前 ---
  if (def.name.trim() === '') warning('name', 'ゲームの名前が空です。');

  // --- 人数 ---
  if (def.players.min < 1) error('players', '最少人数は1人以上にしてください。');
  if (def.players.min > LIMITS.players || (def.players.max ?? 0) > LIMITS.players) {
    error('players', `人数は${LIMITS.players}人までにしてください。`);
  }
  if (def.players.max !== null && def.players.max < def.players.min) {
    error('players', '最多人数が最少人数より小さくなっています。');
  }

  // --- 数値 ---
  if (def.counters.length === 0) error('counters', '数値（コインや得点など）が1つもありません。');
  findDuplicates(def.counters.map((c) => c.id)).forEach((id) =>
    error(`counters.${id}`, `数値「${id}」が2回定義されています。`),
  );

  // --- カード ---
  findDuplicates(def.cards.map((c) => c.id)).forEach((id) =>
    error(`cards.${id}`, `カード「${id}」が2回定義されています。`),
  );
  const totalCards = def.cards.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
  if (totalCards === 0) error('cards', '山札に入るカードが1枚もありません。');

  findDuplicates(def.counters.map((c) => c.name.trim()).filter((n) => n !== '')).forEach((n) =>
    warning('counters', `「${n}」という名前の数値が2つあります。区別できる名前にしてください。`),
  );

  for (const c of def.counters) {
    if (c.name.trim() === '') warning(`counters.${c.id}`, '名前が空の数値があります。');
    if (c.initial < 0) error(`counters.${c.id}`, `「${c.name}」の最初の数がマイナスです。`);
    if (c.initial > LIMITS.amount) error(`counters.${c.id}`, `「${c.name}」の最初の数は${LIMITS.amount}までにしてください。`);
  }

  for (const card of def.cards) {
    const where = `cards.${card.id}`;
    if (card.name.trim() === '') warning(where, '名前が空のカードがあります。');
    if (card.copies < 0) error(where, `「${card.name}」の枚数がマイナスです。`);
    if (card.copies > LIMITS.copies) error(where, `「${card.name}」の枚数は${LIMITS.copies}枚までにしてください。`);
    if (card.copies === 0) warning(where, `「${card.name}」は0枚なので、山札に入りません。`);
    if (card.cost) {
      checkCounter(where, card.cost.counter);
      if (card.cost.amount < 0) error(where, `「${card.name}」のコストがマイナスです。`);
    }
    if (card.effects.length === 0) warning(where, `「${card.name}」には効果がありません。`);
    for (const effect of card.effects) checkAction(where, card.name, effect.action);
  }

  function checkAction(where: string, cardName: string, action: Action) {
    if (action.type === 'gain') {
      checkCounter(where, action.counter);
      checkAmount(where, cardName, action.amount);
    } else {
      checkCounter(where, action.from);
      checkCounter(where, action.to);
      if (action.fromAmount < 0 || action.toAmount < 0) {
        error(where, `「${cardName}」の交換の数がマイナスです。`);
      }
    }
  }

  function checkAmount(where: string, cardName: string, amount: Amount) {
    if (amount.type === 'perCounter') {
      checkCounter(where, amount.counter);
      if (amount.per < 1) error(where, `「${cardName}」の「〜につき」の数は1以上にしてください。`);
    }
    if (amount.type === 'perOwnCard' && amount.tag) {
      const used = def.cards.some((c) => c.tags?.includes(amount.tag!));
      if (!used) warning(where, `「${cardName}」が数えるタグ「${amount.tag}」を持つカードがありません。`);
    }
  }

  // --- フェーズ ---
  if (def.phases.length === 0) error('phases', 'ラウンドの中にフェーズが1つもありません。');
  const firstReveal = def.phases.findIndex((p) => p.type === 'reveal');
  const firstChoose = def.phases.findIndex((p) => p.type === 'choose');
  const hasResolve = def.phases.some((p) => p.type === 'resolve');

  def.phases.forEach((phase, i) => {
    const where = `phases.${i}`;
    if (phase.type === 'reveal') {
      if (phase.count < 1) error(where, 'めくる枚数は1枚以上にしてください。');
      if (phase.count > LIMITS.reveal) error(where, `一度にめくる枚数は${LIMITS.reveal}枚までにしてください。`);
      if (totalCards > 0 && phase.count > totalCards) {
        warning(where, `一度にめくる枚数（${phase.count}枚）が、山札の総数（${totalCards}枚）より多くなっています。`);
      }
    }
    if (phase.type === 'choose' && phase.pass) checkCounter(where, phase.pass.counter);
  });

  if (firstChoose === -1) {
    warning('phases', 'プレイヤーが選ぶフェーズがありません。誰が遊んでも同じ結果になります。');
  } else if (firstReveal === -1) {
    warning('phases', '場を公開するフェーズがないので、パスしか選べません。');
  } else if (firstChoose < firstReveal) {
    warning('phases', '場を公開する前に選ぶ順番になっています。1ラウンド目は場が空のまま選ぶことになります。');
  }

  const needsResolve = def.cards.some((c) => c.effects.some((e) => e.when === 'everyRound' || e.when === 'onceNext'));
  if (needsResolve && !hasResolve) {
    warning('phases', '「毎ラウンド」「次に1回だけ」の効果を持つカードがありますが、効果を処理するフェーズがありません。');
  }

  // --- 終了条件 ---
  const { rounds, counterReaches } = def.end;
  if (rounds === undefined && !counterReaches) {
    error('end', '終了条件がありません。ゲームが終わりません。');
  }
  if (rounds !== undefined && rounds < 1) error('end', '終了するラウンド数は1以上にしてください。');
  if (rounds !== undefined && rounds > LIMITS.rounds) error('end', `終了するラウンド数は${LIMITS.rounds}までにしてください。`);
  if (counterReaches) {
    checkCounter('end', counterReaches.counter);
    if (rounds === undefined) {
      warning(
        'end',
        `誰の${counterLabel(counterReaches.counter)}も${counterReaches.value}に届かない場合、ゲームが終わりません。ラウンド数の上限も決めておくと安全です。`,
      );
    }
  }

  // --- 山札の枚数とラウンド数の食い違い ---
  const revealPerRound = def.phases.reduce((sum, p) => sum + (p.type === 'reveal' ? Math.max(0, p.count) : 0), 0);
  if (def.deck.whenEmpty === 'end' && revealPerRound > 0 && totalCards > 0) {
    const playable = Math.floor(totalCards / revealPerRound);
    if (rounds !== undefined && playable < rounds) {
      warning(
        'deck',
        `山札（${totalCards}枚）が先に尽きるため、${rounds}ラウンドに届かず${playable}ラウンドで終了します。`,
      );
    }
  }

  // --- 勝敗 ---
  checkCounter('victory', def.victory.counter);
  if (def.victory.tiebreak) checkCounter('victory', def.victory.tiebreak);

  // --- コストに使う数値を得る手段があるか ---
  const sources = new Set<string>();
  for (const c of def.counters) if (c.initial > 0) sources.add(c.id);
  for (const phase of def.phases) {
    if (phase.type === 'choose' && phase.pass && phase.pass.amount > 0) sources.add(phase.pass.counter);
  }
  for (const card of def.cards) {
    for (const effect of card.effects) {
      const a = effect.action;
      if (a.type === 'gain' && a.amount.value > 0) sources.add(a.counter);
      if (a.type === 'convert' && a.toAmount > 0) sources.add(a.to);
    }
  }
  const costCounters = new Set(def.cards.filter((c) => c.cost && c.cost.amount > 0).map((c) => c.cost!.counter));
  for (const id of costCounters) {
    if (counterIds.has(id) && !sources.has(id)) {
      warning('cards', `コストに使う「${counterLabel(id)}」を得る手段がありません。コストのあるカードを誰も選べません。`);
    }
  }

  return issues;
}

function findDuplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) dup.add(id);
    seen.add(id);
  }
  return [...dup];
}
