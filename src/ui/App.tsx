import { findGame } from '../games';
import { GamePage } from './GamePage';
import { Home } from './Home';
import { SoloPlay } from './SoloPlay';
import { TestPage } from './TestPage';
import { routeToHash, useRoute } from './route';

export function App() {
  const route = useRoute();
  const def = route.screen === 'home' ? undefined : findGame(route.gameId);

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href={routeToHash({ screen: 'home' })}>
          <span className="brand-mark" aria-hidden="true" />
          ボードゲーム工房
        </a>
        <span className="topbar-note">内々の実験用</span>
      </header>

      <main className="main">
        {route.screen === 'home' && <Home />}
        {route.screen !== 'home' && !def && (
          <div className="stack">
            <h1>ゲームが見つかりません</h1>
            <p>
              <a href={routeToHash({ screen: 'home' })}>ゲーム一覧へ戻る</a>
            </p>
          </div>
        )}
        {route.screen === 'game' && def && <GamePage def={def} />}
        {route.screen === 'test' && def && <TestPage key={def.id} def={def} />}
        {route.screen === 'play' && def && (
          // 人数や山札の並びが変わったら、遊びの状態を作り直す
          <SoloPlay key={`${def.id}/${route.players}/${route.seed}`} def={def} players={route.players} seed={route.seed} />
        )}
      </main>
    </div>
  );
}
