import { useState } from 'react';
import {
  adjustCounter,
  usesManual,
  allChosen,
  choiceOptions,
  clearChoice,
  counterName,
  createGame,
  resolveChoices,
  sameChoice,
  submitChoice,
  type Choice,
  type GameDef,
  type GameState,
  type LogEntry,
  type PlayerState,
} from '../engine';
import { navigate, newSeed, routeToHash } from './route';
import {
  EffectRow,
  FieldSlot,
  HandPanel,
  Mat,
  PassSlot,
  PhaseStrip,
  Piles,
  RoundTrack,
  SpecialMat,
  UpcomingRow,
  signed,
} from './table/parts';
import { CounterIcon, Meeple, counterMeter, playerColor } from './table/pieces';

interface Props {
  def: GameDef;
  players: number;
  seed: number;
  /** 自分のゲームなら、戻り先を編集画面にする。 */
  editable?: boolean;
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

export function SoloPlay({ def, players, seed, editable = false }: Props) {
  const start = (): Session => {
    const names = Array.from({ length: players }, (_, i) => `プレイヤー${i + 1}`);
    return { past: [], current: { state: createGame(def, names, seed), recentFrom: 0 } };
  };
  const [session, setSession] = useState<Session>(start);
  /** いま操作している席。一人回しでは席を切り替えながら全員分を選ぶ。 */
  const [seat, setSeat] = useState(0);
  const [showAllLog, setShowAllLog] = useState(false);

  const { state, recentFrom } = session.current;
  const before = session.past.length > 0 ? session.past[session.past.length - 1].state : null;
  const playing = state.status === 'playing';
  const ready = allChosen(state);
  const waiting = state.players.filter((p) => p.choice === null).length;
  const active = state.players[seat];
  const options = choiceOptions(def, state, seat);

  const setState = (next: GameState) => setSession((s) => ({ ...s, current: { ...s.current, state: next } }));

  const choose = (choice: Choice) => {
    if (active.choice && sameChoice(active.choice, choice)) {
      setState(clearChoice(state, seat));
      return;
    }
    const next = submitChoice(def, state, seat, choice);
    setState(next);
    // まだ選んでいない次の席へ移る
    const n = next.players.length;
    for (let step = 1; step < n; step++) {
      const i = (seat + step) % n;
      if (next.players[i].choice === null) {
        setSeat(i);
        break;
      }
    }
  };

  const fillRest = () => {
    let next = state;
    state.players.forEach((p, i) => {
      if (p.choice !== null) return;
      const legal = choiceOptions(def, next, i).filter((o) => o.legal);
      next = submitChoice(def, next, i, legal[Math.floor(Math.random() * legal.length)].choice);
    });
    setState(next);
  };

  const reveal = () => {
    const next = resolveChoices(def, state);
    setSession((s) => ({
      past: [...s.past, s.current],
      current: { state: next, recentFrom: s.current.state.log.length },
    }));
    // 「もう1枚」の最中なら、選べる人の席から
    setSeat(next.extraPick?.[0] ?? 0);
  };

  const undo = () => {
    setSession((s) => {
      if (s.past.length === 0) return s;
      return { past: s.past.slice(0, -1), current: s.past[s.past.length - 1] };
    });
  };

  const restart = () => {
    setSession(start());
    setSeat(0);
  };

  /** 場のカードやパスに、誰がコマを置いているか。 */
  // 「もう1枚」の最中は、選ぶ番でない人のパスは見せない
  const picking = (i: number) => !state.extraPick || state.extraPick.includes(i);
  const placed = (choice: Choice): number[] =>
    state.players.flatMap((p, i) => (picking(i) && p.choice && sameChoice(p.choice, choice) ? [i] : []));

  const passPhase = def.phases[state.phaseIndex];
  const passReward = passPhase?.type === 'choose' && !state.extraPick ? passPhase.pass : undefined;
  const passOption = options.find((o) => o.choice.type === 'pass');

  const coach = !playing
    ? 'ゲームが終わりました。'
    : ready
      ? state.extraPick
        ? '選び終えました。「公開する」を押すと、もう1枚のカードが場に置かれます。'
        : '全員が選びました。「公開する」を押すと、選んだカードが各自の場に置かれます。'
      : state.extraPick
        ? picking(seat)
          ? `${active.name}は、もう1枚選べます。このラウンドに選んだカード以外から1枚選ぶか、パスしてください。`
          : `${state.extraPick.map((i) => state.players[i].name).join('、')}が、もう1枚選びます。`
      : state.specialField.length > 0
        ? `${active.name}の番です。場のカードか特殊カードを1枚選ぶか、パスしてください。`
        : `${active.name}の番です。場からカードを1枚選ぶか、パスしてください。`;

  return (
    <div className="play">
      <div className="play-top">
        <a className="back" href={routeToHash({ screen: editable ? 'edit' : 'game', gameId: def.id })}>
          ← {editable ? '編集にもどる' : def.name}
        </a>
        <span className="play-meta">
          一人回し ・ {players}人 ・ 山札の並び番号 {seed}
        </span>
      </div>

      <div className="table-rim">
        <div className="table">
          <div className="table-head">
            <RoundTrack def={def} round={state.round} />
            <Piles
              def={def}
              deck={state.deck.length}
              discard={state.discard.length}
              effect={{ deck: state.effectDeck.length, discard: state.effectDiscard.length }}
              special={state.specialDeck.length}
            />
          </div>

          <PhaseStrip def={def} phaseIndex={state.phaseIndex} playing={playing} />

          <p className="coach" aria-live="polite">
            {playing && !ready && <Meeple color={playerColor(seat)} size={22} />}
            {coach}
          </p>

          {playing && (
            <EffectRow
              def={def}
              cards={state.effectField}
              extra={state.effectExtra}
              tableau={active.tableau}
              slots={active.slots ?? 0}
              who={active.name}
            />
          )}

          {playing ? (
            <div className="field" role="group" aria-label="場">
              {options.map((option, i) =>
                option.card ? (
                  <FieldSlot
                    key={`${state.round}-${i}`}
                    def={def}
                    option={option}
                    order={i}
                    selected={active.choice !== null && sameChoice(active.choice, option.choice)}
                    seat={seat}
                    meeples={placed(option.choice)}
                    onChoose={choose}
                  />
                ) : null,
              )}
              {passOption && (
                <PassSlot
                  def={def}
                  reward={passReward}
                  selected={active.choice?.type === 'pass'}
                  seat={seat}
                  meeples={placed(passOption.choice)}
                  onChoose={() => choose(passOption.choice)}
                />
              )}
              {state.field.length === 0 && state.specialField.length === 0 && (
                <p className="field-empty">場にカードがありません。</p>
              )}
            </div>
          ) : (
            <ResultBoard def={def} state={state} players={players} onRestart={restart} />
          )}

          {playing && <UpcomingRow def={def} cards={state.upcoming} round={state.round} />}

          <div className="seats" role="tablist" aria-label="プレイヤー">
            {state.players.map((p, i) => (
              <SeatChip
                key={p.id}
                def={def}
                state={state}
                before={before}
                player={p}
                index={i}
                active={i === seat}
                onSelect={() => setSeat(i)}
              />
            ))}
          </div>

          <Mat
            def={def}
            name={active.name}
            seat={seat}
            tableau={active.tableau}
            // 直前のラウンドで置いたカードには NEW を付ける
            newestRound={state.status === 'ended' ? state.round : state.round - 1}
          />
          <SpecialMat
            def={def}
            name={active.name}
            seat={seat}
            specials={active.specials ?? []}
            slots={active.slots ?? 0}
            newestRound={state.status === 'ended' ? state.round : state.round - 1}
          />
          {usesManual(def) && (
            <HandPanel
              def={def}
              name={active.name}
              seat={seat}
              counters={active.counters}
              todo={active.todo ?? []}
              onAdjust={(counter, delta) => setState(adjustCounter(def, state, seat, counter, delta))}
            />
          )}
        </div>
      </div>

      {playing && (
        <div className="play-actions">
          <button type="button" className="tbtn is-primary" disabled={!ready} onClick={reveal}>
            公開する
            <span className="tbtn-sub">{ready ? '全員そろいました' : `あと${waiting}人`}</span>
          </button>
          <button type="button" className="tbtn" disabled={ready} onClick={fillRest}>
            残りはおまかせ
          </button>
          <button type="button" className="tbtn is-quiet" disabled={session.past.length === 0} onClick={undo}>
            1つ戻す
          </button>
        </div>
      )}
      {!playing && session.past.length > 0 && (
        <div className="play-actions is-inline">
          <button type="button" className="tbtn is-quiet" onClick={undo}>
            最後の選択に戻す
          </button>
        </div>
      )}

      <details className="record">
        <summary>きろく（何が起きたかを文字で確かめる）</summary>
        <div className="record-body">
          <button type="button" className="button is-quiet is-small" onClick={() => setShowAllLog((v) => !v)}>
            {showAllLog ? '直前だけ表示' : '最初からすべて表示'}
          </button>
          <LogList state={state} entries={showAllLog ? state.log : state.log.slice(recentFrom)} />
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 卓の上の部品
// ---------------------------------------------------------------------------

interface SeatProps {
  def: GameDef;
  state: GameState;
  before: GameState | null;
  player: PlayerState;
  index: number;
  active: boolean;
  onSelect: () => void;
}

function SeatChip({ def, state, before, player, index, active, onSelect }: SeatProps) {
  const color = playerColor(index);
  const rank = state.ranking?.find((r) => r.player === index)?.rank;
  const chosen = state.status === 'playing' && player.choice !== null;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`seat p-${color}${active ? ' is-active' : ''}`}
      onClick={onSelect}
    >
      <Meeple color={color} size={30} />
      <span className="seat-body">
        <span className="seat-name">
          {rank !== undefined && <span className="seat-rank">{rank}位</span>}
          {player.name}
        </span>
        <span className="seat-counters">
          {def.counters.map((c) => {
            const value = player.counters[c.id] ?? 0;
            const diff = before ? value - (before.players[index].counters[c.id] ?? 0) : 0;
            return (
              <span key={c.id} {...counterMeter(def, c.id, value)}>
                <CounterIcon def={def} counter={c.id} size={18} />
                <b>{value}</b>
                {diff !== 0 && (
                  // key を変えて、ラウンドが進むたびに動きをやり直す
                  <span key={state.log.length} className={diff > 0 ? 'delta is-up' : 'delta is-down'}>
                    {signed(diff)}
                  </span>
                )}
              </span>
            );
          })}
        </span>
      </span>
      {chosen && (
        <span className="stamp" aria-label="選択済み">
          済
        </span>
      )}
    </button>
  );
}

interface ResultProps {
  def: GameDef;
  state: GameState;
  players: number;
  /** 同じ山札の並びで最初からやり直す。 */
  onRestart: () => void;
}

function ResultBoard({ def, state, players, onRestart }: ResultProps) {
  const { counter, tiebreak } = def.victory;
  return (
    <section className="result-board" aria-label="結果">
      <h2>結果発表</h2>
      <p className="result-reason">{state.endReason}</p>
      <ol className="podium">
        {state.ranking?.map((entry) => (
          <li key={entry.player} className={entry.rank === 1 ? 'is-winner' : undefined}>
            <span className="podium-rank">{entry.rank}位</span>
            <Meeple color={playerColor(entry.player)} size={entry.rank === 1 ? 40 : 30} />
            <span className="podium-name">{state.players[entry.player].name}</span>
            <span className="podium-score" aria-label={`${counterName(def, counter)} ${entry.score}`}>
              <CounterIcon def={def} counter={counter} size={22} />
              {entry.score}
            </span>
            {tiebreak && (
              <span className="podium-sub" aria-label={`${counterName(def, tiebreak)} ${entry.tiebreak}`}>
                <CounterIcon def={def} counter={tiebreak} size={16} />
                {entry.tiebreak}
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="result-actions">
        <button
          type="button"
          className="tbtn is-primary"
          onClick={() => navigate({ screen: 'play', gameId: def.id, players, seed: newSeed() })}
        >
          新しい山札でもう一度
        </button>
        <button type="button" className="tbtn" onClick={onRestart}>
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
