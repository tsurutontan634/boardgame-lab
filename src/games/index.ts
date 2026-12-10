import type { GameDef } from '../engine';
import { sampleVillage } from './sample-village';

// いまはサンプル1本だけ。エディタを作る段階で、保存したゲームをここに並べる。
export const games: GameDef[] = [sampleVillage];

export function findGame(id: string): GameDef | undefined {
  return games.find((g) => g.id === id);
}
