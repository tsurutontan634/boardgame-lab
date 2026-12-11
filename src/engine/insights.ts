// 自動テストの集計から、「気づいたこと」を文章にする。
//
// 数字の表を読めなくても、何が起きていて、直すならどこかが分かるようにするのが役目。
// 回数が少ないときに言い切らないよう、どの指摘にも「これだけ数がそろったら言う」という条件を付けている。

import { botInfo } from './bots';
import { describeCost } from './describe';
import { MAX_ROUNDS, endsWhenDeckEmpty, usesEffectPile } from './engine';
import { mean, type CardStat, type SimReport } from './simulate';
import type { GameDef } from './types';

/**
 * problem: 直したほうがよい / caution: 気になる / note: 知っておくとよい / good: よかった
 */
export type FindingLevel = 'problem' | 'caution' | 'note' | 'good';

export interface Finding {
  level: FindingLevel;
  /** 指摘の種類。画面やテストで見分けるための名前。 */
  code: string;
  /** カードについての指摘なら、そのカード。 */
  cardId?: string;
  /** 一言で。 */
  title: string;
  /** 数字を入れた説明。 */
  detail: string;
  /** 直すならどこか。 */
  hint?: string;
}

/** これより少ないゲーム数では、割合についての指摘をしない。 */
const MIN_GAMES = 30;
/** カードについて言うのに必要な、じっくり型が「買えた」場面の数。 */
const MIN_CARD_CHANCES = 40;

const LEVEL_ORDER: FindingLevel[] = ['problem', 'caution', 'note', 'good'];

function pct(ratio: number): string {
  const value = ratio * 100;
  if (value > 0 && value < 1) return '1%未満';
  return `${Math.round(value)}%`;
}

function num(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

/** じっくり型が、買える場面でそのカードを選んだ割合。数が足りなければ null。 */
export function smartPickRate(stat: CardStat): number | null {
  return stat.smartAffordable >= MIN_CARD_CHANCES ? stat.smartTaken / stat.smartAffordable : null;
}

/**
 * じっくり型どうしで比べた、そのカードを持っていた回と持っていなかった回の勝率。
 * どちらかの数が足りなければ null。
 */
export function winRateWith(report: SimReport, stat: CardStat): { withCard: number; without: number } | null {
  const smart = report.kinds.smart;
  const without = smart.seats - stat.smartOwners;
  if (stat.smartOwners < 50 || without < 50) return null;
  return {
    withCard: stat.smartOwnerWins / stat.smartOwners,
    without: (smart.wins - stat.smartOwnerWins) / without,
  };
}

export function findInsights(def: GameDef, report: SimReport): Finding[] {
  const out: Finding[] = [];
  const games = report.games;
  if (games === 0) return out;
  const enough = games >= MIN_GAMES;
  const counterLabel = (id: string) => def.counters.find((c) => c.id === id)?.name ?? id;
  const scoreName = counterLabel(def.victory.counter);

  if (!enough) {
    out.push({
      level: 'note',
      code: 'small-sample',
      title: '回数が少ないので、結果は目安です',
      detail: `${games}ゲームだけ回しました。${MIN_GAMES}ゲーム以上回すと、カードごとの傾向まで見られます。`,
    });
  }

  // --- 文章で書いた効果 ---
  const manual = def.cards.filter((c) => c.copies > 0 && c.effects.some((e) => e.action.type === 'manual'));
  if (manual.length > 0) {
    const names = manual.slice(0, 4).map((c) => `「${c.name}」`).join('');
    out.push({
      level: 'note',
      code: 'manual-effects',
      title: '文章で書いた効果は、テストでは数えていません',
      detail: `${names}${manual.length > 4 ? `など${manual.length}種類` : ''}には、各自が手で処理する効果があります。ボットはその効果を「何も起きない」として遊ぶので、得点やカードの強さは、実際に遊んだときと違って出ます。`,
      hint: '効果が固まったら、部品（数値を増やす・払って得る）に置き換えると、テストで確かめられるようになります。',
    });
  }

  // --- ちゃんと終わるか ---
  const limit = report.endCodes.limit;
  if (limit > 0) {
    out.push({
      level: 'problem',
      code: 'never-ends',
      title: 'ゲームが終わらないことがあります',
      detail: `${games}ゲームのうち${limit}ゲームは、${MAX_ROUNDS}ラウンドたっても終わらず打ち切りました。`,
      hint: '終了条件に「◯ラウンドで終了」を足すと、必ず終わるようになります。',
    });
  } else {
    const { min, max } = report.rounds;
    out.push({
      level: 'good',
      code: 'ends-ok',
      title: 'どのゲームも最後まで進みました',
      detail:
        min === max
          ? `${games}ゲームすべて、${min}ラウンドで終わりました。`
          : `${games}ゲームすべて終わりました。長さは${min}〜${max}ラウンド（平均${num(mean(report.rounds))}ラウンド）でした。`,
    });
  }

  // --- どの終わり方で終わったか ---
  // 終わり方（終了フラグ）が2つ以上あるとき、それぞれが何割のゲームを終わらせたかを見せる。
  const endings: { label: string; count: number }[] = [];
  if (def.end.rounds !== undefined) {
    endings.push({ label: `${def.end.rounds}ラウンドを終えた`, count: report.endCodes.rounds });
  }
  (def.end.goals ?? []).forEach((goal, i) => {
    endings.push({ label: `誰かの${counterLabel(goal.counter)}が${goal.value}以上`, count: report.endGoals[i] ?? 0 });
  });
  if (endsWhenDeckEmpty(def)) {
    endings.push({ label: `${usesEffectPile(def) ? '選ぶ山' : '山札'}がなくなった`, count: report.endCodes.deck });
  }
  if (endings.length >= 2) {
    const unused = enough ? endings.filter((e) => e.count === 0) : [];
    out.push({
      level: unused.length > 0 ? 'caution' : 'note',
      code: 'end-flags',
      title:
        unused.length > 0
          ? `一度も使われなかった終わり方があります（${unused.length}つ）`
          : 'どの終わり方で終わったか',
      detail: endings.map((e) => `「${e.label}」${pct(e.count / games)}`).join('、') + '。',
      ...(unused.length > 0
        ? {
            hint: `${unused.map((e) => `「${e.label}」`).join('')}では、${games}ゲームのうち一度も終わりませんでした。目標の数を下げるか、ほかの終わり方を遅くすると、使われるようになります。`,
          }
        : null),
    });
  }

  // --- 何もしなくても点が取れないか ---
  const winnerAverage = mean(report.winnerScore);
  if (report.passOnlyScore > 0 && report.passOnlyScore >= winnerAverage * 0.7) {
    out.push({
      level: 'problem',
      code: 'pass-only',
      title: '何も選ばなくても点が取れてしまいます',
      detail: `パスだけを続けても${scoreName}が${num(report.passOnlyScore)}になります（1位の平均は${num(winnerAverage)}）。`,
      hint: 'パスでもらえる量を減らすか、カードで得られる量を増やすと、選ぶ意味が出ます。',
    });
  }

  // --- 買えるものがない場面 ---
  if (enough && report.decisions > 0) {
    const stuck = report.stuck / report.decisions;
    if (stuck >= 0.3) {
      out.push({
        level: 'caution',
        code: 'stuck',
        title: '買えるカードがない場面が多いです',
        detail: `選ぶ場面の${pct(stuck)}で、買えるカードが場に1枚もなく、パスするしかありませんでした。`,
        hint: '最初に持つ数を増やす、安いカードを増やす、パスでもらえる量を増やす、のどれかで減らせます。',
      });
    }
  }

  // --- カードごと ---
  let cardTrouble = false;
  for (const card of def.cards) {
    if (card.copies <= 0) continue;
    const stat = report.cards[card.id];
    if (!stat) continue;
    const name = `「${card.name}」`;

    if (stat.seen >= 30 && stat.affordable === 0) {
      cardTrouble = true;
      out.push({
        level: 'problem',
        code: 'card-unaffordable',
        cardId: card.id,
        title: `${name}は一度も買えませんでした`,
        detail: `のべ${stat.seen}回、選ぶ機会がありましたが、コスト（${describeCost(def, card)}）を払える人がいませんでした。`,
        hint: 'コストを下げるか、その数値を増やせるカードを足すと、買えるようになります。',
      });
      continue;
    }
    if (stat.seen >= 100 && stat.affordable / stat.seen < 0.05) {
      cardTrouble = true;
      out.push({
        level: 'caution',
        code: 'card-rarely-affordable',
        cardId: card.id,
        title: `${name}はほとんど買えません`,
        detail: `選ぶ機会のうち、コスト（${describeCost(def, card)}）を払えたのは${pct(stat.affordable / stat.seen)}だけでした。`,
        hint: 'コストを下げると、出番が増えます。',
      });
    }

    // 文章で書いた効果は、ボットには「何も起きない」に見える。選ばれ方や強さは当てにならないので言わない
    if (card.effects.some((e) => e.action.type === 'manual')) continue;

    const pick = smartPickRate(stat);
    if (pick !== null && pick < 0.05) {
      cardTrouble = true;
      out.push({
        level: 'caution',
        code: 'card-ignored',
        cardId: card.id,
        title: `${name}はほとんど選ばれません`,
        detail: `${botInfo('smart').name}は、買える場面${stat.smartAffordable}回のうち${stat.smartTaken}回しか選びませんでした。`,
        hint: 'コストを下げるか、効果を強くすると、選ばれやすくなります。',
      });
    }
    if (pick !== null && pick >= 0.85) {
      cardTrouble = true;
      out.push({
        level: 'caution',
        code: 'card-must-take',
        cardId: card.id,
        title: `${name}は強すぎるかもしれません`,
        detail: `${botInfo('smart').name}は、買える場面の${pct(pick)}でこのカードを選びました。出たら取る一択になっていて、迷う余地がほとんどありません。`,
        hint: 'コストを上げるか、効果を弱くすると、他のカードと比べて迷えるようになります。',
      });
    }

    const rates = winRateWith(report, stat);
    if (rates && rates.withCard - rates.without >= 0.2) {
      out.push({
        level: 'caution',
        code: 'card-wins',
        cardId: card.id,
        title: `${name}を持っている人がよく勝っています`,
        detail: `${botInfo('smart').name}どうしで比べると、持っていた回の勝率は${pct(rates.withCard)}、持っていなかった回は${pct(rates.without)}でした。`,
        hint: '勝ち方がこの1枚に寄っているかもしれません。他の勝ち方も強くすると、遊ぶたびに展開が変わります。',
      });
    }

    if (stat.attempts >= MIN_CARD_CHANCES && stat.fizzles / stat.attempts >= 0.5) {
      out.push({
        level: 'note',
        code: 'card-fizzles',
        cardId: card.id,
        title: `${name}の効果は、よく空振りします`,
        detail: `効果を処理した${stat.attempts}回のうち${pct(stat.fizzles / stat.attempts)}は、条件を満たさず何も起きませんでした。`,
        hint: 'ねらいどおりなら、そのままで大丈夫です。弱すぎると感じたら、条件をゆるくするか、見返りを大きくできます。',
      });
    }
  }
  if (enough && !cardTrouble) {
    out.push({
      level: 'good',
      code: 'cards-ok',
      title: 'どのカードにも出番がありました',
      detail: '買えないカードや、まったく選ばれないカード、出たら必ず選ばれるカードは見つかりませんでした。',
    });
  }

  // --- 選び方で差がつくか ---
  const rate = (kind: 'smart' | 'random' | 'spender') => {
    const stat = report.kinds[kind];
    return stat.seats >= MIN_GAMES ? stat.wins / stat.seats : null;
  };
  const smart = rate('smart');
  const random = rate('random');
  const spender = rate('spender');
  if (smart !== null && random !== null && report.players > 1) {
    const compare = `よく考えて選ぶ「${botInfo('smart').name}」の勝率は${pct(smart)}、でたらめに選ぶ「${botInfo('random').name}」は${pct(random)}でした。`;
    if (smart >= random * 1.5) {
      out.push({ level: 'good', code: 'skill-matters', title: '選び方で差がつきます', detail: compare });
    } else if (smart < random * 1.2) {
      out.push({
        level: 'caution',
        code: 'skill-flat',
        title: '考えて選んでも、あまり差がつきません',
        detail: compare,
        hint: 'カードの強さや使いどころに差をつけると、どれを選ぶか考える楽しさが出ます。',
      });
    }
  }
  if (smart !== null && spender !== null && report.players > 1 && spender >= smart * 1.2) {
    out.push({
      level: 'caution',
      code: 'spender-wins',
      title: '「いちばん高いカードを買う」だけで勝てます',
      detail: `「${botInfo('spender').name}」の勝率は${pct(spender)}で、「${botInfo('smart').name}」の${pct(smart)}を上回りました。`,
      hint: '高いカードが強すぎるか、安いカードに使い道がないのかもしれません。',
    });
  }

  // --- 得点の幅 ---
  if (enough && report.players > 1) {
    const top = mean(report.winnerScore);
    const bottom = mean(report.lastScore);
    const gap = top - bottom;
    if (top > 0) {
      const numbers = `1位の${scoreName}は平均${num(top)}、最下位は平均${num(bottom)}で、差は平均${num(gap)}でした（全体では${report.allScore.min}〜${report.allScore.max}）。`;
      const caveat = 'ボットには、でたらめに選ぶ型も混ざっています。人どうしで遊ぶと、差はこれより小さくなることがあります。';
      if (gap / top < 0.15) {
        out.push({
          level: 'caution',
          code: 'spread-narrow',
          title: `${scoreName}の差がつきにくいです`,
          detail: numbers,
          hint: '差を広げたいときは、カードごとに得られる量の差を大きくするか、「カード1枚につき」のように重なってふくらむ効果を足すと広がります。',
        });
      } else if (gap / top >= 0.5) {
        out.push({ level: 'good', code: 'spread-wide', title: `${scoreName}に幅が出ます`, detail: `${numbers}${caveat}` });
      } else {
        out.push({ level: 'note', code: 'spread', title: `${scoreName}の幅`, detail: `${numbers}${caveat}` });
      }
    }
  }

  // --- 同点 ---
  if (enough && report.players > 1) {
    const tied = report.tiedGames / games;
    if (tied >= 0.1) {
      out.push({
        level: 'note',
        code: 'ties',
        title: '同点1位がよく出ます',
        detail: `${pct(tied)}のゲームで、1位が2人以上になりました。同じカードを同じ順に選んだ人は同じ結果になるので、人数が増えるほど同点は増えます。ボットは人より選び方が似るため、実際より多めに出ている可能性があります。`,
        hint: '上位のグループが分かればよいなら、このままで大丈夫です。1位を1人に決めたいときは、同点のときに比べる数値を足すか、人によって結果が変わる要素を足すと減らせます。',
      });
    }
  }

  // --- 終わる直前に選んだカード ---
  const duds = def.cards.reduce((sum, c) => sum + (report.cards[c.id]?.duds ?? 0), 0);
  // 効果を処理するフェーズがそもそもない場合は、定義チェックの側で指摘している
  if (duds > 0 && def.phases.some((p) => p.type === 'resolve')) {
    out.push({
      level: 'note',
      code: 'late-picks',
      title: '終わる直前に選んだカードは、効果が出ないことがあります',
      detail: `「毎ラウンド」「次に1回だけ」の効果は、選んだあとの「効果を処理する」で起きます。その機会がないままゲームが終わったカードが、合わせて${duds}枚ありました。`,
      hint: '知っていれば駆け引きになります。気になるなら、順番を「公開 → 選ぶ → 効果を処理」にすると、選んだラウンドのうちに効きます。',
    });
  }

  return out.sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level));
}
