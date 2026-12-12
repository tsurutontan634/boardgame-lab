import { useMemo, useState } from 'react';
import { specialCards, validateDef, type GameDef } from '../engine';
import { createCopy, exportFileName, exportGame } from '../store/library';
import { RulesView } from './RulesView';
import { navigate, newSeed, routeToHash } from './route';
import { GameCard } from './table/GameCard';
import { currentGames, deleteGame, saveGame } from './useLibrary';

/** 一人回しで選べる人数。全員分を一人で操作するので、多すぎない範囲にしている。 */
const SOLO_MAX = 8;

/** ゲームの定義を、ファイルとして手元に保存する。 */
function downloadGame(def: GameDef): void {
  const url = URL.createObjectURL(new Blob([exportGame(def)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = exportFileName(def);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Props {
  def: GameDef;
  /** 自分のゲーム（編集できる）かどうか。サンプルは複製してから改造する。 */
  mine: boolean;
}

export function GamePage({ def, mine }: Props) {
  const issues = useMemo(() => validateDef(def), [def]);
  const [confirming, setConfirming] = useState(false);

  const duplicate = () => {
    const copy = createCopy(currentGames(), def);
    saveGame(copy);
    navigate({ screen: 'edit', gameId: copy.id });
  };

  const remove = () => {
    // 一覧へ移ってから消す（消えたゲームのページが一瞬見えないように）
    window.addEventListener('hashchange', () => deleteGame(def.id), { once: true });
    navigate({ screen: 'home' });
  };
  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');

  const minPlayers = Math.max(1, def.players.min);
  const maxPlayers = Math.max(minPlayers, Math.min(SOLO_MAX, def.players.max ?? SOLO_MAX));
  const counts = Array.from({ length: maxPlayers - minPlayers + 1 }, (_, i) => minPlayers + i);
  const [players, setPlayers] = useState(Math.min(Math.max(3, minPlayers), maxPlayers));

  return (
    <div className="stack-lg">
      <section className="stack">
        <a className="back" href={routeToHash({ screen: 'home' })}>
          ← ゲーム一覧
        </a>
        <h1>{def.name.trim() || '名前のないゲーム'}</h1>
        <p className="lead">{def.summary}</p>
        {mine ? (
          <div className="game-actions">
            <a className="button is-primary" href={routeToHash({ screen: 'edit', gameId: def.id })}>
              編集する
            </a>
            <button type="button" className="button" onClick={duplicate}>
              複製する
            </button>
            <button type="button" className="button" onClick={() => downloadGame(def)}>
              ファイルに書き出す
            </button>
            <button type="button" className="button is-danger" onClick={() => setConfirming(true)}>
              削除する
            </button>
          </div>
        ) : (
          <div className="game-actions">
            <button type="button" className="button" onClick={duplicate}>
              複製して改造する
            </button>
            <span className="small muted">サンプルはそのままでは変えられません。複製すると、自分のゲームとして自由に変えられます。</span>
          </div>
        )}
        {confirming && (
          <div className="notice is-error confirm" role="alertdialog" aria-label="削除の確認">
            <span>「{def.name}」を削除します。元には戻せません。</span>
            <span className="confirm-actions">
              <button type="button" className="button is-small is-danger" onClick={remove}>
                削除する
              </button>
              <button type="button" className="button is-small" autoFocus onClick={() => setConfirming(false)}>
                やめる
              </button>
            </span>
          </div>
        )}
      </section>

      <div className="start-grid">
        <section className="panel start">
          <div className="stack-sm">
            <h2>一人回しで試す</h2>
            <p className="small muted">全員分を自分で操作して、ゲームの流れを確かめます。</p>
          </div>
          <form
            className="start-form"
            onSubmit={(e) => {
              e.preventDefault();
              navigate({ screen: 'play', gameId: def.id, players, seed: newSeed() });
            }}
          >
            <label htmlFor="solo-players">人数</label>
            <select id="solo-players" value={players} onChange={(e) => setPlayers(Number(e.target.value))}>
              {counts.map((n) => (
                <option key={n} value={n}>
                  {n}人
                </option>
              ))}
            </select>
            <button type="submit" className="button is-primary" disabled={errors.length > 0}>
              一人回しを始める
            </button>
          </form>
          {errors.length > 0 && (
            <p className="small issue-text is-error">
              定義にエラーがあるため始められません。{mine ? '「編集する」から下の指摘を直してください。' : '下の指摘を見てください。'}
            </p>
          )}
        </section>

        <section className="panel start">
          <div className="stack-sm">
            <h2>ボットにテストしてもらう</h2>
            <p className="small muted">
              コンピュータが何百回も遊んで、強すぎるカードや、終わらない展開がないかを報告します。
            </p>
          </div>
          <button
            type="button"
            className="button is-primary"
            disabled={errors.length > 0}
            onClick={() => navigate({ screen: 'test', gameId: def.id })}
          >
            テストの準備へ
          </button>
        </section>

        <section className="panel start">
          <div className="stack-sm">
            <h2>みんなで遊ぶ</h2>
            <p className="small muted">部屋を作って、仲間と各自のスマホやパソコンから同時に遊びます。</p>
          </div>
          <button
            type="button"
            className="button is-primary"
            disabled={errors.length > 0}
            onClick={() => navigate({ screen: 'host', gameId: def.id })}
          >
            部屋を作る準備へ
          </button>
        </section>

        <section className="panel start">
          <div className="stack-sm">
            <h2>紙とペンで遊ぶ</h2>
            <p className="small muted">
              各自は印刷したシートに書き込みます。進行役の画面をスクリーンに映すと、山をめくって、出た効果を見せます。
            </p>
          </div>
          <div className="start-form">
            <button
              type="button"
              className="button"
              disabled={errors.length > 0}
              onClick={() => navigate({ screen: 'sheet', gameId: def.id })}
            >
              シートを印刷する
            </button>
            <button
              type="button"
              className="button is-primary"
              disabled={errors.length > 0}
              onClick={() => navigate({ screen: 'paper', gameId: def.id, seed: newSeed(), steps: 0 })}
            >
              進行役の画面を開く
            </button>
          </div>
        </section>
      </div>

      <section className="stack">
        <h2>定義チェック</h2>
        {issues.length === 0 ? (
          <p className="check-ok">指摘はありません。終了条件、山札の枚数、数値の参照に食い違いは見つかりませんでした。</p>
        ) : (
          <ul className="issues">
            {[...errors, ...warnings].map((issue, i) => (
              <li key={i} className={issue.level === 'error' ? 'issue is-error' : 'issue'}>
                <span className="issue-level">{issue.level === 'error' ? 'エラー' : '注意'}</span>
                <span>{issue.message}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stack">
        <div className="stack-sm">
          <h2>ルール</h2>
          <p className="small muted">この文面はゲーム定義から自動で作っています。定義を変えると、文面も動きも一緒に変わります。</p>
        </div>
        <RulesView def={def} />
      </section>

      <section className="stack">
        <h2>カード一覧</h2>
        <div className="card-grid">
          {def.cards.map((card) => (
            <GameCard key={card.id} def={def} card={card} footer={`山札に${card.copies}枚`} />
          ))}
        </div>
      </section>

      {specialCards(def).length > 0 && (
        <section className="stack">
          <h2>特殊カード一覧</h2>
          <div className="card-grid">
            {specialCards(def).map((card) => (
              <GameCard key={card.id} def={def} card={card} footer={`特殊カードの山に${card.copies}枚`} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
