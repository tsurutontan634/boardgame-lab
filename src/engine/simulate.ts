// 自動テスト：ボットに何百回も遊ばせて、結果を数える。
//
// ここは「数える」だけ。数えた結果から何が言えるか（強すぎるカード、
// 終わらないゲームなど）は insights.ts が文章にする。

import { BOTS, botChoose, type BotKind } from './bots';
import {
  applyChoicesInPlace,
  chosenCardId,
  createGame,
  getCard,
  isLegalChoice,
  specialCards,
  type Observer,
} from './engine';
import type { Choice, EndCode, GameDef } from './types';

export interface SimOptions {
  /** 1ゲームの人数。 */
  players: number;
  /** 回すゲームの数。 */
  games: number;
  /** 同じ番号なら、同じ結果になる。 */
  seed: number;
  /** 席に座るボットの種類。席の順にくり返し割り当て、ゲームごとに1つずつずらす。省略すると全種類。 */
  roster?: BotKind[];
}

/** 数の集まりの要約。平均は sum / n。 */
export interface Tally {
  n: number;
  sum: number;
  min: number;
  max: number;
}

export interface KindStat {
  /** 座った回数（ゲーム数 × 席数）。 */
  seats: number;
  /** 勝った回数。同点1位は人数で等分する。 */
  wins: number;
  /** 最終得点。 */
  score: Tally;
  /** 選ぶ機会の数。 */
  decisions: number;
  /** パスした回数。 */
  passes: number;
}

export interface CardStat {
  /** 場に出て、選ぶ機会があった回数（のべ人数）。 */
  seen: number;
  /** そのうち、コストを払えた回数。 */
  affordable: number;
  /** 選ばれた回数。 */
  taken: number;
  /** じっくり型だけで数えた、払えた回数と選んだ回数。 */
  smartAffordable: number;
  smartTaken: number;
  /** ゲーム終了時に1枚以上持っていた人の数（のべ）。 */
  owners: number;
  /** そのうち、勝った人の数（同点1位は等分）。 */
  ownerWins: number;
  /** じっくり型だけで数えた、持っていた人の数と勝った数。同じ腕前どうしで比べるために使う。 */
  smartOwners: number;
  smartOwnerWins: number;
  /** 効果を処理した回数と、そのうち何も起きなかった回数。 */
  attempts: number;
  fizzles: number;
  /** 効果で動いた数値の合計（数値ごと）。 */
  produced: Record<string, number>;
  /** 選ばれたのに、「毎ラウンド」「次に1回だけ」の効果を処理する機会が一度もなかった枚数。 */
  duds: number;
}

export interface SimReport {
  players: number;
  /** 実際に回したゲームの数。 */
  games: number;
  seed: number;
  roster: BotKind[];
  /** 終わるまでのラウンド数。 */
  rounds: Tally;
  /** 終わった理由ごとのゲーム数。 */
  endCodes: Record<EndCode, number>;
  /** 「誰かの数値が目標に届いた」で終わったゲームの数を、目標ごとに（end.goals と同じ並び）。 */
  endGoals: number[];
  /** 1位、最下位、全員の最終得点。 */
  winnerScore: Tally;
  lastScore: Tally;
  allScore: Tally;
  /** 同点1位が出たゲームの数。 */
  tiedGames: number;
  /** 選ぶ機会の数（のべ）と、そのうち買えるカードが1枚もなかった回数。 */
  decisions: number;
  stuck: number;
  kinds: Record<BotKind, KindStat>;
  cards: Record<string, CardStat>;
  /** 最後までパスだけを続けたときの最終得点。 */
  passOnlyScore: number;
}

export interface Simulation {
  /** 回す予定のゲーム数。 */
  readonly total: number;
  /** 回し終えたゲーム数。 */
  readonly done: number;
  /** budgetMs ミリ秒のあいだ（少なくとも1ゲーム）進める。全部終わったら true を返す。 */
  step(budgetMs: number): boolean;
  /** ここまでの集計。途中でも読める。 */
  report(): SimReport;
}

const ALL_KINDS: BotKind[] = BOTS.map((b) => b.kind);

function emptyTally(): Tally {
  return { n: 0, sum: 0, min: Infinity, max: -Infinity };
}

function add(t: Tally, value: number): void {
  t.n++;
  t.sum += value;
  if (value < t.min) t.min = value;
  if (value > t.max) t.max = value;
}

/** 平均。1件もなければ 0。 */
export function mean(t: Tally): number {
  return t.n === 0 ? 0 : t.sum / t.n;
}

function emptyCardStat(): CardStat {
  return {
    seen: 0,
    affordable: 0,
    taken: 0,
    smartAffordable: 0,
    smartTaken: 0,
    owners: 0,
    ownerWins: 0,
    smartOwners: 0,
    smartOwnerWins: 0,
    attempts: 0,
    fizzles: 0,
    produced: {},
    duds: 0,
  };
}

/** ゲームごとに違う、でも seed が同じなら毎回同じになる番号を作る。 */
function mix(seed: number, index: number): number {
  let h = (seed ^ Math.imul(index + 1, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
}

export function createSimulation(def: GameDef, options: SimOptions): Simulation {
  const players = Math.max(1, Math.floor(options.players));
  const total = Math.max(0, Math.floor(options.games));
  const roster = options.roster && options.roster.length > 0 ? options.roster : ALL_KINDS;
  const names = Array.from({ length: players }, (_, i) => `P${i + 1}`);
  const victory = def.victory.counter;

  const report: SimReport = {
    players,
    games: 0,
    seed: options.seed,
    roster,
    rounds: emptyTally(),
    endCodes: { rounds: 0, counter: 0, deck: 0, limit: 0 },
    endGoals: (def.end.goals ?? []).map(() => 0),
    winnerScore: emptyTally(),
    lastScore: emptyTally(),
    allScore: emptyTally(),
    tiedGames: 0,
    decisions: 0,
    stuck: 0,
    kinds: Object.fromEntries(
      ALL_KINDS.map((kind) => [kind, { seats: 0, wins: 0, score: emptyTally(), decisions: 0, passes: 0 }]),
    ) as Record<BotKind, KindStat>,
    // 特殊カードも同じ表で数える（id は重ならない）
    cards: Object.fromEntries([...def.cards, ...specialCards(def)].map((c) => [c.id, emptyCardStat()])),
    passOnlyScore: passOnly(def, options.seed),
  };

  const observer: Observer = {
    attempt(_player, cardId, did) {
      const stat = report.cards[cardId];
      stat.attempts++;
      if (!did) stat.fizzles++;
    },
    change(_player, cardId, counter, delta) {
      const produced = report.cards[cardId].produced;
      produced[counter] = (produced[counter] ?? 0) + delta;
    },
  };

  function playOne(index: number): void {
    const gameSeed = mix(options.seed, index);
    let botRng = mix(gameSeed, 7919);
    const kinds = names.map((_, seat) => roster[(seat + index) % roster.length]);
    const s = createGame(def, names, gameSeed, { quiet: true });

    while (s.status === 'playing') {
      const choices: Choice[] = [];

      for (let seat = 0; seat < players; seat++) {
        const kind = kinds[seat];

        // 「もう1枚」の最中は、選べる人だけが選ぶ。ほかの人はパスを入れておく（集計には入れない）
        if (s.extraPick && !s.extraPick.includes(seat)) {
          choices.push({ type: 'pass' });
          continue;
        }

        // どのカードが目の前に出て、買えたか
        let anyAffordable = false;
        const counted = new Set<string>();
        for (let fieldIndex = 0; fieldIndex < s.field.length; fieldIndex++) {
          const cardId = s.field[fieldIndex];
          const affordable = isLegalChoice(def, s, seat, { type: 'take', fieldIndex });
          if (affordable) anyAffordable = true;
          if (counted.has(cardId)) continue;
          counted.add(cardId);
          const stat = report.cards[cardId];
          stat.seen++;
          if (affordable) {
            stat.affordable++;
            if (kind === 'smart') stat.smartAffordable++;
          }
        }
        for (let index = 0; index < s.specialField.length; index++) {
          const cardId = s.specialField[index];
          const affordable = isLegalChoice(def, s, seat, { type: 'special', index });
          if (affordable) anyAffordable = true;
          if (counted.has(cardId)) continue;
          counted.add(cardId);
          const stat = report.cards[cardId];
          stat.seen++;
          if (affordable) {
            stat.affordable++;
            if (kind === 'smart') stat.smartAffordable++;
          }
        }
        report.decisions++;
        if (!anyAffordable) report.stuck++;

        const decision = botChoose(def, s, seat, kind, botRng);
        botRng = decision.rng;
        choices.push(decision.choice);

        const kindStat = report.kinds[kind];
        kindStat.decisions++;
        const takenId = chosenCardId(s, decision.choice);
        if (takenId !== null) {
          const stat = report.cards[takenId];
          stat.taken++;
          if (kind === 'smart') stat.smartTaken++;
        } else {
          kindStat.passes++;
        }
      }

      applyChoicesInPlace(def, s, choices, observer);
    }

    // --- 終わったゲームを数える ---
    report.games++;
    add(report.rounds, s.round);
    report.endCodes[s.endCode ?? 'limit']++;
    if (s.endCode === 'counter' && s.endGoal !== undefined && s.endGoal < report.endGoals.length) {
      report.endGoals[s.endGoal]++;
    }

    const ranking = s.ranking ?? [];
    const winners = ranking.filter((r) => r.rank === 1).map((r) => r.player);
    const share = winners.length > 0 ? 1 / winners.length : 0;
    if (winners.length > 1) report.tiedGames++;

    let top = -Infinity;
    let bottom = Infinity;
    s.players.forEach((p, seat) => {
      const score = p.counters[victory] ?? 0;
      const won = winners.includes(seat);
      top = Math.max(top, score);
      bottom = Math.min(bottom, score);
      add(report.allScore, score);

      const kindStat = report.kinds[kinds[seat]];
      kindStat.seats++;
      add(kindStat.score, score);
      if (won) kindStat.wins += share;

      const owned = new Set<string>();
      for (const instance of [...p.tableau, ...(p.specials ?? [])]) {
        owned.add(instance.cardId);
        if (!instance.onceDone && hasTimedEffect(def, instance.cardId)) report.cards[instance.cardId].duds++;
      }
      for (const cardId of owned) {
        const stat = report.cards[cardId];
        stat.owners++;
        if (won) stat.ownerWins += share;
        if (kinds[seat] === 'smart') {
          stat.smartOwners++;
          if (won) stat.smartOwnerWins += share;
        }
      }
    });
    add(report.winnerScore, top);
    add(report.lastScore, bottom);
  }

  let done = 0;
  return {
    total,
    get done() {
      return done;
    },
    step(budgetMs: number): boolean {
      const until = Date.now() + budgetMs;
      while (done < total) {
        playOne(done);
        done++;
        if (Date.now() >= until) break;
      }
      return done >= total;
    },
    report: () => report,
  };
}

/** 最後まで一気に回して、集計を返す。 */
export function simulate(def: GameDef, options: SimOptions): SimReport {
  const sim = createSimulation(def, options);
  while (!sim.step(1000)) {
    // 終わるまで続ける
  }
  return sim.report();
}

function hasTimedEffect(def: GameDef, cardId: string): boolean {
  return getCard(def, cardId).effects.some((e) => e.when === 'everyRound' || e.when === 'onceNext');
}

/** 1人で、最後までパスだけを続けたときの最終得点。 */
function passOnly(def: GameDef, seed: number): number {
  const s = createGame(def, ['P1'], seed, { quiet: true });
  const pass: Choice[] = [{ type: 'pass' }];
  while (s.status === 'playing') applyChoicesInPlace(def, s, pass);
  return s.players[0].counters[def.victory.counter] ?? 0;
}
