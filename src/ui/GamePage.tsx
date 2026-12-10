import { useMemo, useState } from 'react';
import { describeRules, validateDef, type GameDef } from '../engine';
import { navigate, newSeed, routeToHash } from './route';
import { GameCard } from './table/GameCard';

/** 一人回しで選べる人数。全員分を一人で操作するので、多すぎない範囲にしている。 */
const SOLO_MAX = 8;

export function GamePage({ def }: { def: GameDef }) {
  const issues = useMemo(() => validateDef(def), [def]);
  const rules = useMemo(() => describeRules(def), [def]);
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
        <h1>{def.name}</h1>
        <p className="lead">{def.summary}</p>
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
            <p className="small issue-text is-error">定義にエラーがあるため始められません。下の指摘を直してください。</p>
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
        <div className="rules">
          {rules.map((section) => (
            <div className="rule-section" key={section.heading}>
              <h3>{section.heading}</h3>
              {section.numbered ? (
                <ol>
                  {section.lines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ol>
              ) : (
                <ul>
                  {section.lines.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="stack">
        <h2>カード一覧</h2>
        <div className="card-grid">
          {def.cards.map((card) => (
            <GameCard key={card.id} def={def} card={card} footer={`山札に${card.copies}枚`} />
          ))}
        </div>
      </section>
    </div>
  );
}
