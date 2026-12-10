import { useRef, useState } from 'react';
import type { GameDef } from '../engine';
import { games as samples } from '../games';
import { isRoomCode, normalizeCode } from '../online/protocol';
import { createStarter, importGame } from '../store/library';
import { navigate, routeToHash } from './route';
import { useGate } from './useGate';
import { currentGames, saveGame, useLibrary, useSaveError } from './useLibrary';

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
  { title: 'エディタ', body: '部品を画面で選び、カードや数値を入力して自分のゲームを作る。', done: true },
  { title: 'オンライン対戦', body: '部屋を作ってアドレスを共有し、各自の端末から同じゲームに参加する。', done: true },
];

/** 読み込むファイルの大きさの上限。画像入りのカードが多くても収まる程度。 */
const MAX_IMPORT_BYTES = 8_000_000;

function GameItem({ def, kind }: { def: GameDef; kind: string }) {
  return (
    <a className="game-item" href={routeToHash({ screen: 'game', gameId: def.id })}>
      <span className="game-kind">{kind}</span>
      <span className="game-name">{def.name.trim() || '名前のないゲーム'}</span>
      <span className="game-summary">{def.summary}</span>
      <span className="game-meta">{meta(def)}</span>
    </a>
  );
}

export function Home() {
  const mine = useLibrary();
  const saveError = useSaveError();
  const gate = useGate();
  const [importError, setImportError] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);

  const enterRoom = () => {
    const code = normalizeCode(roomCode);
    if (!isRoomCode(code)) {
      setRoomError('部屋番号は、英数字5文字です。進行役に聞いた番号をもう一度確かめてください。');
      return;
    }
    setRoomError(null);
    navigate({ screen: 'room', code });
  };
  const fileRef = useRef<HTMLInputElement>(null);

  const create = () => {
    const def = createStarter(currentGames());
    saveGame(def);
    navigate({ screen: 'edit', gameId: def.id });
  };

  const load = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('ファイルが大きすぎて読み込めません。');
      return;
    }
    const result = importGame(currentGames(), await file.text());
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    setImportError(null);
    saveGame(result.def);
    navigate({ screen: 'game', gameId: result.def.id });
  };

  return (
    <div className="stack-lg">
      <section className="stack">
        <h1>ゲーム一覧</h1>
        <p className="lead">自分のゲームを作るか、サンプルを開いて試してみてください。</p>
        {gate === 'off' && (
          <p className="notice">
            このサイトは、まだ合言葉で守られていません。アドレスを知っている人は誰でも開けます。Cloudflareの管理画面で合言葉を設定すると、入り口に合言葉の画面が出るようになります。
          </p>
        )}
      </section>

      <section className="panel room-enter">
        <form
          className="room-enter-form"
          onSubmit={(e) => {
            e.preventDefault();
            enterRoom();
          }}
        >
          <label htmlFor="room-code">
            <b>部屋に入る</b>
            <span className="small muted">仲間が作ったオンライン対戦の部屋に、番号で入ります。</span>
          </label>
          <span className="room-enter-row">
            <input
              id="room-code"
              type="text"
              value={roomCode}
              placeholder="部屋番号"
              maxLength={12}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setRoomCode(e.target.value)}
            />
            <button type="submit" className="button">
              入る
            </button>
          </span>
        </form>
        {roomError && (
          <p className="notice is-error" role="alert">
            {roomError}
          </p>
        )}
      </section>

      <section className="stack">
        <div className="section-row">
          <h2>自分のゲーム</h2>
          <button type="button" className="button is-small" onClick={() => fileRef.current?.click()}>
            ファイルから読み込む
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void load(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {importError && (
          <p className="notice is-error" role="alert">
            {importError}
          </p>
        )}
        {saveError && (
          <p className="notice is-error" role="alert">
            {saveError}
          </p>
        )}
        <ul className="game-list">
          <li>
            <button type="button" className="game-item is-new" onClick={create}>
              <span className="game-new-plus" aria-hidden="true">
                ＋
              </span>
              <span className="game-name">新しいゲームを作る</span>
              <span className="game-summary">
                そのまま遊べる小さなゲームから始めて、カードやルールを少しずつ変えていけます。
              </span>
            </button>
          </li>
          {mine.map((def) => (
            <li key={def.id}>
              <GameItem def={def} kind="自分のゲーム" />
            </li>
          ))}
        </ul>
        <p className="small muted">
          自分のゲームは、このブラウザの中に保存されます。ほかの端末や仲間に渡すときは、ゲームのページの「ファイルに書き出す」を使ってください。
        </p>
      </section>

      <section className="stack">
        <h2>サンプル</h2>
        <ul className="game-list">
          {samples.map((def) => (
            <li key={def.id}>
              <GameItem def={def} kind="サンプル" />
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
