// 見本「ふたつの山」をボットに遊ばせて、長さ・終わり方・得点の幅を出す。
// 使い方：npx tsx tools/sim-sample.ts [ゲーム数]
import { sampleTwoPiles } from '../src/games/sample-two-piles';
import { findInsights, mean, simulate, validateDef } from '../src/engine';

const games = Number(process.argv[2]) || 300;
console.log('定義チェック:', JSON.stringify(validateDef(sampleTwoPiles)));
for (const players of [1, 2, 4, 8]) {
  const r = simulate(sampleTwoPiles, { players, games, seed: 11 });
  console.log(
    `${players}人 × ${games}ゲーム | ラウンド ${r.rounds.min}〜${r.rounds.max}（平均${mean(r.rounds).toFixed(1)}）`,
    `| 1位の平均 ${mean(r.winnerScore).toFixed(1)} | 終わり方 ${JSON.stringify(r.endCodes)} 目標ごと ${JSON.stringify(r.endGoals)}`,
  );
  for (const f of findInsights(sampleTwoPiles, r)) console.log(`   [${f.level}] ${f.title}：${f.detail}`);
}
