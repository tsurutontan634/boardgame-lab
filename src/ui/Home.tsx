import type { GameDef } from '../engine';
import { games } from '../games';
import { routeToHash } from './route';

function meta(def: GameDef): string {
  const players =
    def.players.max === null ? `${def.players.min}人以上` : `${def.players.min}〜${def.players.max}人`;
  const cards = def.cards.reduce((sum, c) => sum + c.copies, 0);
  const length = def.end.rounds !== undefined ? `${def.end.rounds}ラウンド` : '長さは展開しだい';
  return `${players} ・ カード${cards}枚 ・ ${length}`;
}

const STEPS: { title: string; body: string; done: boolean }[] = [
  { title: '核と一人回し', body: 'ゲーム定義を読んで動くエンジンと、全員分を自分で操作する一人回し。', done: true },
  { title: '自動テスト', body: 'ボットに何百回も遊ばせて、強すぎるカードや選ばれないカード、終わらない展開を見つける。', done: true },
  { title: 'エディタ', body: '部品を画面で選び、カードや数値を入力して自分のゲームを作る。', done: false },
  { title: 'オンライン対戦', body: 'ルームのURLを共有し、各自の端末から同じゲームに参加する。', done: false },
];

export function Home() {
  return (
    <div className="stack-lg">
      <section className="stack">
        <h1>ゲーム一覧</h1>
        <p className="lead">ゲームを開くと、ルールとカードを確かめてから、一人回しやボットのテストで試せます。</p>
        <ul className="game-list">
          {games.map((def) => (
            <li key={def.id}>
              <a className="game-item" href={routeToHash({ screen: 'game', gameId: def.id })}>
                <span className="game-kind">サンプル</span>
                <span className="game-name">{def.name}</span>
                <span className="game-summary">{def.summary}</span>
                <span className="game-meta">{meta(def)}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="stack">
        <h2>このサイトの進み具合</h2>
        <ol className="steps">
          {STEPS.map((step) => (
            <li key={step.title} className={step.done ? 'is-done' : undefined}>
              <div>
                <span className="step-title">
                  {step.title}
                  <span className={step.done ? 'pill is-done' : 'pill'}>{step.done ? '使える' : 'これから'}</span>
                </span>
                <span className="step-body">{step.body}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
