// ゲーム定義のチェック。ゲームを動かす前に、ルールの穴や食い違いを見つける。
// ここにあるのは定義を読むだけで分かる指摘。実際に何百回も回して分かる指摘
// （強すぎる選び方、選ばれないカードなど）は、自動プレイの側で扱う。

import { endsWhenDeckEmpty, revealCount, usesEffectPile, usesManual } from './engine';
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
    if (c.max !== undefined) {
      if (c.max < 1) error(`counters.${c.id}`, `「${c.name}」の上限は1以上にしてください。`);
      else if (c.initial > c.max) error(`counters.${c.id}`, `「${c.name}」の最初の数が上限より大きくなっています。`);
    }
    if (c.sumOf) {
      for (const part of c.sumOf) {
        const target = def.counters.find((x) => x.id === part);
        if (!target) error(`counters.${c.id}`, `「${c.name}」は合計の数値ですが、合計に入れる数値「${part}」がありません。`);
        else if (target.sumOf) error(`counters.${c.id}`, `「${c.name}」の合計に、別の合計の数値「${target.name}」は入れられません。`);
        else if (target.id === c.id) error(`counters.${c.id}`, `「${c.name}」の合計に、自分自身は入れられません。`);
      }
    }
  }
  // 合計の数値は、カードの効果やパスでは動かない
  const sums = new Set(def.counters.filter((c) => c.sumOf).map((c) => c.id));
  if (sums.size > 0) {
    for (const card of [...def.cards, ...(def.specials ?? [])]) {
      for (const e of card.effects) {
        const a = e.action;
        const hit = (a.type === 'gain' && sums.has(a.counter)) || (a.type === 'convert' && (sums.has(a.from) || sums.has(a.to)));
        if (hit) warning(`cards.${card.id}`, `「${card.name}」の効果が合計の数値を動かそうとしています。合計の数値は、合計に入れた数値が動いたときだけ動きます。`);
      }
    }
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

  // --- 特殊カード ---
  const specials = def.specials ?? [];
  const hasSpecialPhase = def.phases.some((p) => p.type === 'special');
  const cardIds = new Set(def.cards.map((c) => c.id));
  findDuplicates(specials.map((c) => c.id)).forEach((id) =>
    error(`specials.${id}`, `特殊カード「${id}」が2回定義されています。`),
  );
  for (const card of specials) {
    const where = `specials.${card.id}`;
    if (cardIds.has(card.id)) error(where, `特殊カード「${card.id}」が、ふつうのカードと同じ番号になっています。`);
    if (card.name.trim() === '') warning(where, '名前が空の特殊カードがあります。');
    if (card.copies < 0) error(where, `特殊カード「${card.name}」の枚数がマイナスです。`);
    if (card.copies > LIMITS.copies) error(where, `特殊カード「${card.name}」の枚数は${LIMITS.copies}枚までにしてください。`);
    if (card.cost) {
      checkCounter(where, card.cost.counter);
      if (card.cost.amount < 0) error(where, `特殊カード「${card.name}」のコストがマイナスです。`);
    }
    if (card.effects.length === 0) warning(where, `特殊カード「${card.name}」には効果がありません。`);
    for (const effect of card.effects) {
      checkAction(where, card.name, effect.action);
      if (effect.when === 'onReveal') {
        warning(where, `特殊カード「${card.name}」の「効果の山から出たとき」の効果は出ません（特殊カードは効果の山に入りません）。`);
      }
    }
  }
  const specialTotal = specials.reduce((sum, c) => sum + Math.max(0, c.copies), 0);
  if (hasSpecialPhase && specialTotal === 0) {
    warning('specials', '特殊カードを表にするフェーズがありますが、特殊カードが1枚もありません。');
  }
  if (!hasSpecialPhase && specialTotal > 0) {
    warning('specials', '特殊カードがありますが、特殊カードを表にするフェーズがありません。特殊カードは出ません。');
  }

  // --- 拡張枠 ---
  for (const card of [...def.cards, ...specials]) {
    const where = `${cardIds.has(card.id) ? 'cards' : 'specials'}.${card.id}`;
    for (const effect of card.effects) {
      if (effect.when === 'onAcquire') continue;
      if (effect.action.type === 'slot') {
        warning(where, `「${card.name}」の「拡張枠を増やす」が「選んだとき」以外になっています。効果が出るたびに枠が1つずつ増えます。`);
      } else if (effect.action.type === 'extraPick') {
        warning(where, `「${card.name}」の「もう1枚選べる」が「選んだとき」以外になっています。効果が出るたびに、次のラウンドに選べる数が増えます。`);
      }
    }
  }

  // --- 条件と「効果の山をめくるたび」 ---
  const hasTrigger = def.phases.some((p) => p.type === 'trigger');
  for (const card of [...def.cards, ...specials]) {
    const where = `${cardIds.has(card.id) ? 'cards' : 'specials'}.${card.id}`;
    for (const effect of card.effects) {
      if (effect.when === 'onTrigger' && !hasTrigger) {
        warning(where, `「${card.name}」に「効果の山をめくるたび」の効果がありますが、効果の山をめくるフェーズがありません。効果は出ません。`);
      }
      const cond = effect.if;
      if (!cond) continue;
      if (cond.measure === 'color' && !cond.color) error(where, `「${card.name}」の条件で、数える色が決まっていません。`);
      if (cond.value < 0) error(where, `「${card.name}」の条件の数がマイナスです。`);
      if (!hasTrigger) {
        warning(where, `「${card.name}」の条件は効果の山のカードを数えますが、効果の山をめくるフェーズがありません。場はいつも空です。`);
      }
    }
  }

  function checkAction(where: string, cardName: string, action: Action) {
    if (action.type === 'extraPick') {
      if (!def.phases.some((p) => p.type === 'choose')) {
        warning(where, `「${cardName}」はもう1枚選べるようにしますが、全員が選ぶフェーズがありません。`);
      }
    } else if (action.type === 'slot') {
      if (!def.phases.some((p) => p.type === 'trigger')) {
        warning(where, `「${cardName}」は効果の山の拡張枠を増やしますが、効果の山をめくるフェーズがありません。`);
      }
    } else if (action.type === 'manual') {
      if (action.text.trim() === '') error(where, `「${cardName}」の、文章で書く効果が空です。`);
      if (action.text.length > LIMITS.manualText) {
        error(where, `「${cardName}」の、文章で書く効果は${LIMITS.manualText}文字までにしてください。`);
      }
    } else if (action.type === 'gain') {
      checkCounter(where, action.counter);
      checkAmount(where, cardName, action.amount);
    } else if (action.type === 'gainEach' || action.type === 'gainLowest') {
      if (action.counters.length === 0) error(where, `「${cardName}」の効果で、増やす数値が1つも選ばれていません。`);
      for (const c of action.counters) checkCounter(where, c);
      if (action.value < 0) error(where, `「${cardName}」の効果の量がマイナスです。`);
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

  const twoPiles = usesEffectPile(def);
  const hasOnReveal = def.cards.some((c) => c.effects.some((e) => e.when === 'onReveal'));

  def.phases.forEach((phase, i) => {
    const where = `phases.${i}`;
    if (phase.type === 'reveal' || phase.type === 'trigger') {
      if (phase.count < 1) error(where, 'めくる枚数は1枚以上にしてください。');
      if (phase.count > LIMITS.reveal) error(where, `最初にめくる枚数は${LIMITS.reveal}枚までにしてください。`);
      const grow = phase.grow ?? 0;
      if (grow < 0) error(where, 'めくる枚数を増やす数がマイナスです。');
      if (grow > LIMITS.reveal) error(where, `1ラウンドごとに増やす枚数は${LIMITS.reveal}枚までにしてください。`);
      if (phase.max !== undefined) {
        if (phase.max < phase.count) error(where, 'めくる枚数の上限が、最初にめくる枚数より小さくなっています。');
        if (phase.max > LIMITS.revealMax) error(where, `めくる枚数の上限は${LIMITS.revealMax}枚までにしてください。`);
      }
    }
    if (phase.type === 'reveal' && totalCards > 0 && phase.count > totalCards) {
      warning(where, `一度にめくる枚数（${phase.count}枚）が、山札の総数（${totalCards}枚）より多くなっています。`);
    }
    if (phase.type === 'choose' && phase.pass) checkCounter(where, phase.pass.counter);
    if (phase.type === 'reveal' && phase.preview && i !== firstReveal) {
      warning(where, '次のラウンドのカードを先に見せられるのは、最初の「場を公開する」だけです。ここの設定は使われません。');
    }
  });

  // --- 効果の山 ---
  if (twoPiles && !hasOnReveal) {
    warning('phases', '効果の山をめくるフェーズがありますが、「効果の山から出たとき」の効果を持つカードがありません。めくっても何も起きません。');
  }
  if (!twoPiles && hasOnReveal) {
    warning('phases', '「効果の山から出たとき」の効果を持つカードがありますが、効果の山をめくるフェーズがありません。この効果は一度も出ません。');
  }
  if (twoPiles && def.deck.whenEmpty === 'reshuffle') {
    warning('deck', '効果の山を使うゲームでは、場のカードが効果の山へ行くので、選ぶ山を切り直せません。「山札がなくなったとき」を選び直してください（このままだと、尽きたあとは場に何も出ないまま続きます）。');
  }

  if (firstChoose === -1) {
    warning('phases', 'プレイヤーが選ぶフェーズがありません。誰が遊んでも同じ結果になります。');
  } else if (firstReveal === -1) {
    warning(
      'phases',
      twoPiles
        ? '場を公開するフェーズがないので、パスしか選べず、効果の山にもカードが入りません。'
        : '場を公開するフェーズがないので、パスしか選べません。',
    );
  } else if (firstChoose < firstReveal) {
    warning('phases', '場を公開する前に選ぶ順番になっています。1ラウンド目は場が空のまま選ぶことになります。');
  }

  const needsResolve = [...def.cards, ...specials].some((c) =>
    c.effects.some((e) => e.when === 'everyRound' || e.when === 'onceNext'),
  );
  if (needsResolve && !hasResolve) {
    warning('phases', '「毎ラウンド」「次に1回だけ」の効果を持つカードがありますが、効果を処理するフェーズがありません。');
  }

  // --- 終了条件 ---
  const { rounds } = def.end;
  const goals = def.end.goals ?? [];
  // 山札がなくなったら終わる設定も、終わり方の1つ（切り直さないので、いつか必ず尽きる）
  const endsByDeck = endsWhenDeckEmpty(def);
  if (rounds === undefined && goals.length === 0 && !endsByDeck) {
    error('end', '終了条件がありません。ゲームが終わりません。');
  }
  if (rounds !== undefined && rounds < 1) error('end', '終了するラウンド数は1以上にしてください。');
  if (rounds !== undefined && rounds > LIMITS.rounds) error('end', `終了するラウンド数は${LIMITS.rounds}までにしてください。`);
  if (goals.length > LIMITS.goals) error('end', `「誰かの数値が目標に届いたら終わる」は${LIMITS.goals}つまでにしてください。`);
  const lowest = new Map<string, number>();
  for (const goal of goals) {
    checkCounter('end', goal.counter);
    if (goal.value < 1) error('end', `終わりにする目標（${counterLabel(goal.counter)}）は1以上にしてください。`);
    if (goal.value > LIMITS.amount) error('end', `終わりにする目標（${counterLabel(goal.counter)}）は${LIMITS.amount}までにしてください。`);
    if (lowest.has(goal.counter)) {
      const small = Math.min(lowest.get(goal.counter)!, goal.value);
      warning('end', `「${counterLabel(goal.counter)}」の目標が2つあります。小さいほう（${small}）に先に届くので、大きいほうは使われません。`);
    }
    lowest.set(goal.counter, Math.min(lowest.get(goal.counter) ?? Infinity, goal.value));
  }
  if (goals.length > 0 && rounds === undefined && !endsByDeck) {
    const what = goals.map((g) => `${counterLabel(g.counter)}が${g.value}`).join('、');
    warning('end', `誰も目標（${what}）に届かない場合、ゲームが終わりません。ラウンド数の上限も決めておくと安全です。`);
  }

  // --- 山札の枚数とラウンド数の食い違い ---
  // 切り直さない山札は、めくるたびに減っていく。決めたラウンド数まで足りるかを数える。
  const reveals = def.phases.filter((p) => p.type === 'reveal');
  const refills = def.deck.whenEmpty === 'reshuffle' && !twoPiles;
  if (!refills && reveals.length > 0 && totalCards > 0 && rounds !== undefined && rounds >= 1 && rounds <= LIMITS.rounds) {
    let left = totalCards;
    let playable = 0;
    for (let r = 1; r <= rounds; r++) {
      const need = reveals.reduce((sum, p) => sum + revealCount(p, r), 0);
      if (need > left) break;
      left -= need;
      playable++;
    }
    if (playable < rounds) {
      const pile = twoPiles ? '選ぶ山' : '山札';
      warning(
        'deck',
        def.deck.whenEmpty === 'end'
          ? `${pile}（${totalCards}枚）が先に尽きるため、${rounds}ラウンドに届かず${playable}ラウンドで終了します。`
          : `${pile}（${totalCards}枚）は${playable + 1}ラウンド目で足りなくなります。そのあとは、場に出るカードが減ったまま続きます。`,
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
  for (const card of [...def.cards, ...specials]) {
    for (const effect of card.effects) {
      const a = effect.action;
      if (a.type === 'gain' && a.amount.value > 0) sources.add(a.counter);
      if (a.type === 'convert' && a.toAmount > 0) sources.add(a.to);
    }
  }
  const costCounters = new Set(
    [...def.cards, ...specials].filter((c) => c.cost && c.cost.amount > 0).map((c) => c.cost!.counter),
  );
  // 文章で書いた効果があるゲームでは、手で数値を増やせるので、この指摘は出さない
  const byHand = usesManual(def);
  for (const id of costCounters) {
    if (!byHand && counterIds.has(id) && !sources.has(id)) {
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
