import { useMemo } from 'react';
import { validateDef, type GameDef } from '../engine';
import { GamePage } from './GamePage';
import { Home } from './Home';
import { SoloPlay } from './SoloPlay';
import { TestPage } from './TestPage';
import { EditorPage } from './editor/EditorPage';
import { CreateRoomPage } from './online/CreateRoomPage';
import { PaperHost } from './paper/PaperHost';
import { SheetPage } from './paper/SheetPage';
import { RoomPage } from './online/RoomPage';
import { routeToHash, useRoute } from './route';
import { leaveSite, useGate } from './useGate';
import { useGame } from './useLibrary';

// 定義が書き換わったら（別のタブで編集したときなど）、遊びやテストを最初からやり直す。
// そのための「何番目の版か」を、定義そのものに結び付けて数える。
const versions = new WeakMap<GameDef, number>();
let nextVersion = 1;
function versionOf(def: GameDef): number {
  let version = versions.get(def);
  if (version === undefined) {
    version = nextVersion++;
    versions.set(def, version);
  }
  return version;
}

export function App() {
  const route = useRoute();
  // 一覧とオンライン対戦の部屋は、手元のゲームを開かない
  const gameId = 'gameId' in route ? route.gameId : undefined;
  const { def, mine } = useGame(gameId);
  const gate = useGate();
  const playable = useMemo(() => (def ? !validateDef(def).some((i) => i.level === 'error') : false), [def]);

  // 開けない画面を指しているときは、ゲームのページを出す
  // （サンプルの編集、エラーが残っているゲームの一人回しやテスト、部屋づくり、紙で遊ぶ画面）
  const needsPlayable =
    route.screen === 'play' || route.screen === 'test' || route.screen === 'host' || route.screen === 'paper' || route.screen === 'sheet';
  const screen = (route.screen === 'edit' && !mine) || (needsPlayable && !playable) ? 'game' : route.screen;

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href={routeToHash({ screen: 'home' })}>
          <span className="brand-mark" aria-hidden="true" />
          ボードゲーム工房
        </a>
        <span className="topbar-side">
          <span className="topbar-note">内々の実験用</span>
          {gate === 'on' && (
            <button type="button" className="topbar-leave" title="合言葉の画面に戻ります" onClick={() => void leaveSite()}>
              出る
            </button>
          )}
        </span>
      </header>

      <main className="main">
        {route.screen === 'home' && <Home />}
        {route.screen === 'room' && <RoomPage key={route.code} code={route.code} />}
        {gameId !== undefined && !def && (
          <div className="stack">
            <h1>ゲームが見つかりません</h1>
            <p>このブラウザに保存されていないか、削除されたゲームです。</p>
            <p>
              <a href={routeToHash({ screen: 'home' })}>ゲーム一覧へ戻る</a>
            </p>
          </div>
        )}
        {def && screen === 'game' && <GamePage key={def.id} def={def} mine={mine} />}
        {def && screen === 'edit' && <EditorPage key={def.id} def={def} />}
        {def && screen === 'host' && <CreateRoomPage key={def.id} def={def} />}
        {def && screen === 'test' && <TestPage key={`${def.id}/${versionOf(def)}`} def={def} editable={mine} />}
        {def && screen === 'sheet' && <SheetPage key={`${def.id}/${versionOf(def)}`} def={def} />}
        {def && screen === 'paper' && route.screen === 'paper' && (
          // 山の並びや定義が変わったら、最初から進め直す
          <PaperHost key={`${def.id}/${route.seed}/${versionOf(def)}`} def={def} seed={route.seed} steps={route.steps} />
        )}
        {def && screen === 'play' && route.screen === 'play' && (
          // 人数や山札の並び、定義が変わったら、遊びの状態を作り直す
          <SoloPlay
            key={`${def.id}/${route.players}/${route.seed}/${versionOf(def)}`}
            def={def}
            players={route.players}
            seed={route.seed}
            editable={mine}
          />
        )}
      </main>
    </div>
  );
}
