import { useMemo, useState } from 'react';
import {
  PHASE_LABEL,
  allChosen,
  choiceOptions,
  clearChoice,
  createGame,
  describeCost,
  describeEffect,
  getCard,
  resolveChoices,
  sameChoice,
  submitChoice,
  type Choice,
  type GameDef,
  type GameState,
  type LogEntry,
  type PlayerState,
} from '../engine';
import { CardView } from './CardView';
import { navigate, newSeed, routeToHash } from './route';

interface Props {
  def: GameDef;
  players: number;
  seed: number;
}

/** 「1つ戻す」で戻れる地点。recentFrom は「直前に起きたこと」の先頭位置。 */
interface Snapshot {
  state: GameState;
  recentFrom: number;
}

interface Session {
  past: Snapshot[];
  current: Snapshot;
}

export function SoloPlay({ def, players, seed }: Props) {
  const start = (): Session => {
    const names = Array.from({ length: players }, (_, i) => `プレイヤー${i + 1}`);
    return { past: [], current: { state: createGame(def, names, seed), recentFrom: 0 } };
  };
  const [session, setSession] = useState<Session>(start);
  const [showLog, setShowLog] = useState(false);

  const { state, recentFrom } = session.current;
  const playing = state.status === 'playing';
  const chosenCount = state.players.filter((p) => p.choice !== null).length;
  const ready = allChosen(state);
  const recent = state.log.slice(recentFrom);

  const setState = (next: GameState) => setSession((s) => ({ ...s, current: { ...s.current, state: next } }));

  const choose = (player: number, choice: Choice) => {
    const current = state.players[player].choice;
    if (current && sameChoice(current, choice)) setState(clearChoice(state, player));
    else setState(submitChoice(def, state, player, choice));
  };

  const fillRest = () => {
    let next = state;
    next.players.forEach((p, i) => {
      if (p.choice !== null) return;
      const legal = choiceOptions(def, next, i).filter((o) => o.legal);
      next = submitChoice(def, next, i, legal[Math.floor(Math.random() * legal.length)].choice);
    });
    setState(next);
  };

  const reveal = () => {
    setSession((s) => ({
      past: [...s.past, s.current],
      current: { state: resolveChoices(def, s.current.state), recentFrom: s.current.state.log.length },
    }));
  };

  const undo = () => {
    setSession((s) => {
      if (s.past.length === 0) return s;
      return { past: s.past.slice(0, -1), current: s.past[s.past.length - 1] };
    });
  };

  return (
    <div className="stack-lg">
      <section className="stack-sm">
        <a className="back" href={routeToHash({ screen: 'game', gameId: def.id })}>
          ← {def.name}
        </a>
        <div className="play-head">
          <h1>一人回し</h1>
          <span className="small muted">
            {players}人 ・ 山札の並び番号 {seed}
          </span>
        </div>
      </section>

      <StatusBar def={def} state={state} />

      {!playing && <Result def={def} state={state} players={players} onRestart={() => setSession(start())} />}

      {playing && (
        <section className="stack">
          <div className="section-row">
            <h2>場</h2>
            <span className="small muted">
              山札 残り{state.deck.length}枚 ・ 捨て札 {state.discard.length}枚
            </span>
          </div>
          {state.field.length === 0 ? (
            <p className="muted">場にカードがありません。</p>
          ) : (
            <div className="card-grid">
              {state.field.map((cardId, i) => (
                <CardView key={i} def={def} card={getCard(def, cardId)} />
              ))}
            </div>
          )}
        </section>
      )}

      <section className="stack">
        <div className="section-row">
          <h2>{playing ? '各プレイヤーの選択' : '最終的な場'}</h2>
          {playing && (
            <span className="small muted">
              {chosenCount} / {state.players.length}人が選択済み
            </span>
          )}
        </div>
        <div className="players">
          {state.players.map((p, i) => (
            <PlayerPanel key={p.id} def={def} state={state} player={p} index={i} onChoose={choose} />
          ))}
        </div>
      </section>

      {playing && (
        <div className="actions">
          <button type="button" className="button is-primary" disabled={!ready} onClick={reveal}>
            全員の選択を公開して次へ
          </button>
          <button type="button" className="button" disabled={ready} onClick={fillRest}>
            残りをおまかせで選ぶ
          </button>
          <button type="button" className="button is-quiet" disabled={session.past.length === 0} onClick={undo}>
            1つ戻す
          </button>
        </div>
      )}
      {!playing && session.past.length > 0 && (
        <div className="actions is-inline">
          <button type="button" className="button is-quiet" onClick={undo}>
            最後の選択に戻す
          </button>
        </div>
      )}

      <section className="stack">
        <div className="section-row">
          <h2>{showLog ? 'これまでの記録' : '直前に起きたこと'}</h2>
          <button type="button" className="button is-quiet is-small" onClick={() => setShowLog((v) => !v)}>
            {showLog ? '直前だけ表示' : 'すべての記録を表示'}
          </button>
        </div>
        <LogList state={state} entries={showLog ? state.log : recent} />
      </section>
    </div>
  );
}

function StatusBar({ def, state }: { def: GameDef; state: GameState }) {
  const total = def.end.rounds;
  return (
    <section className="status" aria-label="進行状況">
      <div className="round">
        <span className="round-label">ラウンド</span>
        <span className="round-number">
          {state.round}
          {total !== undefined && <span className="round-total"> / {total}</span>}
        </span>
      </div>
      <ol className="phases">
        {def.phases.map((phase, i) => {
          const ended = state.status === 'ended';
          const cls = ended || i < state.phaseIndex ? 'is-done' : i === state.phaseIndex ? 'is-current' : '';
          return (
            <li key={i} className={cls} aria-current={cls === 'is-current' ? 'step' : undefined}>
              {PHASE_LABEL[phase.type]}
            </li>
          );
        })}
      </ol>
      {state.status === 'ended' && <span className="pill is-done">終了</span>}
    </section>
  );
}

interface PanelProps {
  def: GameDef;
  state: GameState;
  player: PlayerState;
  index: number;
  onChoose: (player: number, choice: Choice) => void;
}

function PlayerPanel({ def, state, player, index, onChoose }: PanelProps) {
  const options = choiceOptions(def, state, index);
  const phase = def.phases[state.phaseIndex];
  const pass = phase?.type === 'choose' ? phase.pass : undefined;
  const rank = state.ranking?.find((r) => r.player === index)?.rank;

  // 同じカードはまとめて「×2」のように表示する
  const groups = useMemo(() => {
    const counts = new Map<string, number>();
    for (const inst of player.tableau) counts.set(inst.cardId, (counts.get(inst.cardId) ?? 0) + 1);
    return [...counts.entries()].map(([cardId, count]) => ({ card: getCard(def, cardId), count }));
  }, [def, player.tableau]);

  return (
    <article className={player.choice ? 'player has-chosen' : 'player'}>
      <header className="player-head">
        <h3>
          {rank !== undefined && <span className="rank">{rank}位</span>}
          {player.name}
        </h3>
        <dl className="counters">
          {def.counters.map((c) => (
            <div key={c.id} className={c.id === def.victory.counter ? 'counter is-score' : 'counter'}>
              <dt>{c.name}</dt>
              <dd>{player.counters[c.id] ?? 0}</dd>
            </div>
          ))}
        </dl>
      </header>

      {options.length > 0 && (
        <div className="choices" role="group" aria-label={`${player.name}の選択`}>
          {options.map((option, i) => {
            const selected = player.choice !== null && sameChoice(player.choice, option.choice);
            const sub = option.card
              ? describeCost(def, option.card)
              : pass
                ? `${def.counters.find((c) => c.id === pass.counter)?.name ?? pass.counter}+${pass.amount}`
                : '何も得ない';
            return (
              <button
                key={i}
                type="button"
                className={selected ? 'choice is-selected' : 'choice'}
                aria-pressed={selected}
                disabled={!option.legal}
                onClick={() => onChoose(index, option.choice)}
              >
                <span className="choice-name">{option.card ? option.card.name : 'パス'}</span>
                <span className="choice-sub">{option.legal ? sub : option.reason}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="tableau">
        <h4>自分の場（{player.tableau.length}枚）</h4>
        {groups.length === 0 ? (
          <p className="small muted">まだカードがありません。</p>
        ) : (
          <ul>
            {groups.map(({ card, count }) => (
              <li key={card.id}>
                <span className="tableau-name">
                  {card.name}
                  {count > 1 && <span className="times"> ×{count}</span>}
                </span>
                <span className="tableau-effect">{card.effects.map((e) => describeEffect(def, e)).join(' / ')}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}

interface ResultProps {
  def: GameDef;
  state: GameState;
  players: number;
  /** 同じ山札の並びで最初からやり直す。 */
  onRestart: () => void;
}

function Result({ def, state, players, onRestart }: ResultProps) {
  const scoreName = def.counters.find((c) => c.id === def.victory.counter)?.name ?? def.victory.counter;
  const tieName = def.victory.tiebreak
    ? (def.counters.find((c) => c.id === def.victory.tiebreak)?.name ?? def.victory.tiebreak)
    : null;
  return (
    <section className="panel result">
      <div className="stack-sm">
        <h2>結果</h2>
        <p className="small muted">終了の理由：{state.endReason}</p>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>順位</th>
              <th>プレイヤー</th>
              <th className="num">{scoreName}</th>
              {tieName && <th className="num">{tieName}</th>}
              <th className="num">カード</th>
            </tr>
          </thead>
          <tbody>
            {state.ranking?.map((entry) => (
              <tr key={entry.player} className={entry.rank === 1 ? 'is-winner' : undefined}>
                <td>{entry.rank}位</td>
                <td>{state.players[entry.player].name}</td>
                <td className="num">{entry.score}</td>
                {tieName && <td className="num">{entry.tiebreak}</td>}
                <td className="num">{state.players[entry.player].tableau.length}枚</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions is-inline">
        <button
          type="button"
          className="button is-primary"
          onClick={() => navigate({ screen: 'play', gameId: def.id, players, seed: newSeed() })}
        >
          新しい山札でもう一度
        </button>
        <button type="button" className="button" onClick={onRestart}>
          同じ山札でもう一度
        </button>
      </div>
    </section>
  );
}

function LogList({ state, entries }: { state: GameState; entries: LogEntry[] }) {
  if (entries.length === 0) return <p className="muted">まだ記録がありません。</p>;
  return (
    <ol className="log">
      {entries.map((entry, i) => {
        const newRound = i === 0 || entries[i - 1].round !== entry.round;
        return (
          <li key={i} className={newRound ? 'is-new-round' : undefined}>
            {newRound && <span className="log-round">ラウンド {entry.round}</span>}
            <span className="log-line">
              {entry.player !== undefined && <b>{state.players[entry.player].name}</b>}
              {entry.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
