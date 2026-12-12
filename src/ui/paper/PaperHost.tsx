// 紙とペンで遊ぶときの、進行役の画面。会場のスクリーンに映して使う。
//
// サイトが進めるのは、全員に共通の山だけ（めくる、片づける）。
// 誰が何を選んだか、いくつ持っているかは、各自が紙のシートに書く。

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PHASE_LABEL,
  describeEndFlags,
  describeFinish,
  describeRevealed,
  describeTriggerSpecials,
  endTable,
  isShownStep,
  replayTable,
  specialCards,
  type GameDef,
  type GameState,
  type PhaseDef,
  type TableStep,
  usesExtraPick,
} from '../../engine';
import { navigate, newSeed, parseRoute, routeToHash } from '../route';
import { GameCard, MiniCard } from '../table/GameCard';
import { Piles, RoundTrack, UpcomingRow } from '../table/parts';

interface Props {
  def: GameDef;
  seed: number;
  /** 画面を開いたときに、何回「次へ」を押したところから始めるか。 */
  steps: number;
}

const TIMES = [30, 60, 90, 120] as const;

function counterName(def: GameDef, id: string): string {
  return def.counters.find((c) => c.id === id)?.name ?? id;
}

/** 同じカードをまとめて、出た順に並べる。 */
function grouped(def: GameDef, ids: readonly string[]) {
  const order: string[] = [];
  const counts = new Map<string, number>();
  for (const id of ids) {
    if (!counts.has(id)) order.push(id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return order.flatMap((id) => {
    const card = def.cards.find((c) => c.id === id) ?? def.specials?.find((c) => c.id === id);
    return card ? [{ card, count: counts.get(id)! }] : [];
  });
}

export function PaperHost({ def, seed, steps: initialSteps }: Props) {
  const [steps, setSteps] = useState(initialSteps);
  const [endedByHost, setEndedByHost] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const progress = useMemo(() => {
    const p = replayTable(def, seed, steps);
    return endedByHost ? { state: endTable(def, p.state, '進行役がここで終わりにした'), step: p.step } : p;
  }, [def, seed, steps, endedByHost]);
  const { state, step } = progress;
  const ended = state.status === 'ended';

  // 開き直しても続きから進められるように、いまの位置をアドレスに残す（履歴は増やさない）
  useEffect(() => {
    const hash = routeToHash({ screen: 'paper', gameId: def.id, seed, steps });
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [def.id, seed, steps]);

  // --- タイマー ---
  const [limit, setLimit] = useState<number>(60);
  const [until, setUntil] = useState<number | null>(null);

  // アドレスを手で書き換えたときは、その位置に合わせる（「次へ」では hashchange は起きない）
  useEffect(() => {
    const onHash = () => {
      const route = parseRoute(window.location.hash);
      if (route.screen !== 'paper' || route.gameId !== def.id || route.seed !== seed) return;
      setSteps(route.steps);
      setEndedByHost(false);
      setConfirmEnd(false);
      setUntil(null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [def.id, seed]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [until]);
  const left = until === null ? null : Math.max(0, Math.ceil((until - now) / 1000));

  const next = () => {
    setUntil(null);
    setConfirmEnd(false);
    setSteps((n) => n + 1);
  };
  const back = () => {
    setUntil(null);
    setConfirmEnd(false);
    if (endedByHost) setEndedByHost(false);
    else setSteps((n) => Math.max(0, n - 1));
  };

  // 次に止まる手順の名前（ボタンに出す）
  const upcoming = useMemo<PhaseDef | null>(() => {
    if (ended || def.phases.length === 0) return null;
    for (let i = 0; i < def.phases.length; i++) {
      const phase = def.phases[(state.phaseIndex + i) % def.phases.length];
      if (isShownStep(phase)) return phase;
    }
    return null;
  }, [def, state.phaseIndex, ended]);

  const wrapsRound = !ended && step !== null && upcoming !== null && state.phaseIndex + offsetTo(def, state.phaseIndex) >= def.phases.length;
  const lastRound = def.end.rounds !== undefined && state.round >= def.end.rounds;

  const fullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  const started = steps > 0;
  const goals = def.end.goals ?? [];
  const flags = describeEndFlags(def);

  return (
    <div className="play paper-host" ref={rootRef}>
      <div className="play-top">
        <a className="back" href={routeToHash({ screen: 'game', gameId: def.id })}>
          ← {def.name}
        </a>
        <span className="play-meta">
          紙とペンで遊ぶ ・ 進行役の画面 ・ 山札の並び番号 {seed}
          <button type="button" className="paper-link" onClick={fullscreen}>
            全画面で映す
          </button>
        </span>
      </div>

      <div className="table-rim">
        <div className="table paper-table">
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

          <StepStrip def={def} step={ended ? null : step} />

          <div className="paper-stage" aria-live="polite">
            {!started && <Setup def={def} />}
            {started && ended && <Finish def={def} state={state} />}
            {started && !ended && step && (
              <Stage def={def} state={state} step={step} left={left} limit={limit} />
            )}
          </div>
        </div>
      </div>

      <div className="play-actions paper-actions">
        {!ended && (
          <button type="button" className="tbtn is-primary" onClick={next}>
            {started ? '次へ' : 'はじめる'}
            <span className="tbtn-sub">
              {upcoming
                ? wrapsRound
                  ? lastRound
                    ? 'このラウンドで終わり'
                    : `ラウンド${state.round + 1}：${PHASE_LABEL[upcoming.type]}`
                  : PHASE_LABEL[upcoming.type]
                : ''}
            </span>
          </button>
        )}
        {started && !ended && step?.phase.type === 'choose' && (
          <span className="paper-timer-controls">
            <label className="paper-timer-label" htmlFor="paper-limit">
              時間
            </label>
            <select id="paper-limit" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {TIMES.map((s) => (
                <option key={s} value={s}>
                  {s}秒
                </option>
              ))}
            </select>
            {until === null ? (
              <button type="button" className="tbtn" onClick={() => { setNow(Date.now()); setUntil(Date.now() + limit * 1000); }}>
                時間を計る
              </button>
            ) : (
              <button type="button" className="tbtn" onClick={() => setUntil(null)}>
                止める
              </button>
            )}
          </span>
        )}
        <button type="button" className="tbtn is-quiet" disabled={!started} onClick={back}>
          1つ戻す
        </button>
        {started && !ended && (
          confirmEnd ? (
            <span className="paper-confirm" role="alertdialog" aria-label="終了の確認">
              ここでゲームを終わりにしますか？
              <button type="button" className="tbtn" onClick={() => { setEndedByHost(true); setConfirmEnd(false); setUntil(null); }}>
                終わりにする
              </button>
              <button type="button" className="tbtn is-quiet" onClick={() => setConfirmEnd(false)}>
                やめる
              </button>
            </span>
          ) : (
            <button type="button" className="tbtn is-quiet" onClick={() => setConfirmEnd(true)}>
              ここで終わりにする
            </button>
          )
        )}
        {ended && (
          <button type="button" className="tbtn" onClick={() => navigate({ screen: 'paper', gameId: def.id, seed: newSeed(), steps: 0 })}>
            新しい山でもう一度
          </button>
        )}
      </div>

      {started && !ended && flags.length > 1 && (
        <p className="paper-note">
          <b>終わり方（どれか1つで終わり）：</b>
          {flags.map((flag, i) => `${i + 1}. ${flag}`).join('　')}
        </p>
      )}
      {started && !ended && goals.length > 0 && (
        <p className="paper-note">
          {goals.map((g) => `${counterName(def, g.counter)}が${g.value}以上`).join('、または ')}
          {def.end.immediate
            ? 'になった人は、手を挙げて知らせてください。いまの手順を全員が終えたら、すぐ「ここで終わりにする」を押します（サイトは各自の数値を知らないので、自動では終わりません）。'
            : 'になった人は、手を挙げて知らせてください。そのラウンドの最後まで進めてから「ここで終わりにする」を押します（サイトは各自の数値を知らないので、自動では終わりません）。'}
        </p>
      )}
    </div>
  );
}

/** いまの位置から、次に止まる手順までの数（0 なら、いまの位置がそのまま止まる手順）。 */
function offsetTo(def: GameDef, from: number): number {
  for (let i = 0; i < def.phases.length; i++) {
    if (isShownStep(def.phases[(from + i) % def.phases.length])) return i;
  }
  return 0;
}

/** 止まる手順だけを並べた帯。 */
function StepStrip({ def, step }: { def: GameDef; step: TableStep | null }) {
  return (
    <ol className="phase-strip" aria-label="1ラウンドの流れ">
      {def.phases.map((phase, i) => {
        const cls = step === null ? '' : i < step.phaseIndex ? 'is-done' : i === step.phaseIndex ? 'is-current' : '';
        return (
          <li key={i} className={cls} aria-current={cls === 'is-current' ? 'step' : undefined}>
            {PHASE_LABEL[phase.type]}
          </li>
        );
      })}
    </ol>
  );
}

function Setup({ def }: { def: GameDef }) {
  const start = def.counters.map((c) => `${c.name} ${c.initial}`).join('、');
  return (
    <div className="paper-panel">
      <h2 className="paper-title">はじめる前に</h2>
      <ol className="paper-list">
        <li>
          全員にシートとペンを配る（
          <a href={routeToHash({ screen: 'sheet', gameId: def.id })}>シートを印刷する</a>）。
        </li>
        <li>シートに名前を書く。はじめの数値は {start}。</li>
        <li>この画面を、全員から見えるように映す。</li>
      </ol>
      <p className="paper-sub">この画面は山をめくって見せるだけです。選んだカードと数値は、各自がシートに書きます。</p>
    </div>
  );
}

interface StageProps {
  def: GameDef;
  state: GameState;
  step: TableStep;
  left: number | null;
  limit: number;
}

function Stage({ def, state, step, left, limit }: StageProps) {
  const phase = step.phase;

  if (phase.type === 'trigger') {
    const groups = describeRevealed(def, state.effectField);
    // 種類が少ないうちはカードを見せ、多くなったら1画面に収まるように小さい札にする
    const few = groups.length <= 4;
    return (
      <div className="paper-panel">
        <h2 className="paper-title">
          効果の山から {state.effectField.length}枚
        </h2>
        {groups.length === 0 ? (
          <p className="paper-sub">効果の山には、まだめくれるカードがありません。場に出たカードが、あとで効果の山に加わります。</p>
        ) : (
          <>
            <p className="paper-sub">出たカードに印がある人は、効果を受け取ってシートに書いてください。</p>
            <ul className={`paper-calls ${few ? 'is-few' : 'is-many'}`}>
              {groups.map(({ card, count, effects, times }) => (
                <li key={card.id} className={effects.length > 0 ? 'is-live' : 'is-quiet'}>
                  {few ? (
                    <GameCard def={def} card={card} size="sm" badge={count > 1 ? <span className="times">×{count}</span> : undefined} />
                  ) : (
                    <MiniCard card={card} />
                  )}
                  <div className="paper-call">
                    <b>
                      「{card.name}」{few ? 'に印がある人' : ''}
                      {!few && count > 1 && <span className="paper-x">×{count}</span>}
                    </b>
                    {effects.length > 0 ? (
                      <>
                        <span className="paper-effect">{effects.join('、')}</span>
                        {times && <span className="paper-times">{times}</span>}
                      </>
                    ) : (
                      <span className="paper-none">出ても何も起きません</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {state.effectExtra.length > 0 && <ExtraSlots def={def} cards={state.effectExtra} />}
        <TriggerSpecials def={def} cards={state.effectField} />
      </div>
    );
  }

  if (phase.type === 'reveal' || phase.type === 'choose') {
    const cards = grouped(def, state.field);
    const choosing = phase.type === 'choose';
    const pass = choosing && phase.pass ? `パスした人は ${counterName(def, phase.pass.counter)} +${phase.pass.amount}。` : '';
    const paid = def.cards.some((c) => c.cost && c.cost.amount > 0);
    const specials = choosing ? grouped(def, state.specialField) : [];
    const special =
      specials.length > 0
        ? '場のカードの代わりに、特殊カードを選んでもよい（どちらか1つ）。特殊カードを選んだ人は、シートの特殊カードの欄にチェックして、効果を受け取ってください。'
        : '';
    const extra =
      choosing && usesExtraPick(def)
        ? '「もう1枚選べる」をこのラウンドに使える人は、みんなが選び終えたあとで、ほかのカードをもう1枚選んでください。'
        : '';
    return (
      <div className="paper-panel">
        <div className="paper-head">
          <h2 className="paper-title">{choosing ? '選ぶ時間' : `場に ${state.field.length}枚`}</h2>
          {choosing && left !== null && (
            <span className={`paper-clock${left === 0 ? ' is-over' : left <= 10 ? ' is-soon' : ''}`} role="timer">
              {left === 0 ? '時間です' : `のこり ${left}秒`}
            </span>
          )}
          {choosing && left === null && <span className="paper-clock is-idle">目安 {limit}秒</span>}
        </div>
        {state.field.length === 0 && specials.length === 0 ? (
          <p className="paper-sub">
            {choosing ? '場にカードがないので、このラウンドは選べません。' : '場に出せるカードがありません。'}
          </p>
        ) : (
          <>
            <p className="paper-sub">
              {choosing
                ? `場から1枚選んで、シートのそのカードの印を1つぬってください。${paid ? 'コストを払えるカードだけ選べます。' : ''}${special}選ばないこと（パス）もできます。${pass}同じカードを何人が選んでもかまいません。${extra}`
                : 'このあと、この中から選びます。'}
            </p>
            <ul className="paper-cards is-field">
              {cards.map(({ card, count }) => (
                <li key={card.id}>
                  <GameCard def={def} card={card} badge={count > 1 ? <span className="times">×{count}</span> : undefined} />
                </li>
              ))}
              {specials.map(({ card }) => (
                <li key={`special-${card.id}`} className="field-slot is-special is-show">
                  <span className="special-tag">特殊カード</span>
                  <GameCard def={def} card={card} />
                </li>
              ))}
            </ul>
          </>
        )}
        <UpcomingRow def={def} cards={state.upcoming} round={step.round} />
      </div>
    );
  }

  // 効果を処理する
  const live = [...def.cards, ...specialCards(def)].filter(
    (c) => c.copies > 0 && c.effects.some((e) => e.when === 'everyRound' || e.when === 'onceNext'),
  );
  return (
    <div className="paper-panel">
      <h2 className="paper-title">効果を処理する</h2>
      <p className="paper-sub">
        自分のシートで印が付いているカードの「毎ラウンド」と「次に1回だけ」の効果を、上から順に受け取ってください。
      </p>
      {live.length > 0 && (
        <ul className="paper-cards is-small">
          {live.map((card) => (
            <li key={card.id}>
              <GameCard def={def} card={card} size="sm" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * 「効果の山をめくるたび」の特殊カードのうち、いまの場で条件を満たしているもの。持っている人が効果を受け取る。
 * 拡張枠のカードは数えずに判定する（拡張枠を持っている人は、自分の枠のカードも足して確かめる）。
 */
function TriggerSpecials({ def, cards }: { def: GameDef; cards: readonly string[] }) {
  const lines = describeTriggerSpecials(def, cards);
  if (lines.length === 0) return null;
  return (
    <div className="paper-extra">
      <p className="paper-sub">
        <b>特殊カードの効果：</b>
        持っている人は受け取ってください（拡張枠を持っている人は、自分の枠のカードも足して数えます）。
      </p>
      <ul className="paper-list">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

/** 拡張枠に置かれたカード。拡張枠を持っている人だけが、印があれば効果を受け取る。 */
function ExtraSlots({ def, cards }: { def: GameDef; cards: readonly string[] }) {
  return (
    <div className="paper-extra">
      <p className="paper-sub">
        <b>拡張枠に {cards.length}枚：</b>
        拡張枠を持っている人だけが受け取れます（枠1は拡張枠1つ以上、枠2は2つ以上の人）。
      </p>
      <ul className="paper-calls is-many">
        {cards.map((id, j) => {
          const [group] = describeRevealed(def, [id]);
          return (
            <li key={j} className={group.effects.length > 0 ? 'is-live' : 'is-quiet'}>
              <MiniCard card={group.card} />
              <div className="paper-call">
                <b>
                  枠{j + 1}「{group.card.name}」
                </b>
                {group.effects.length > 0 ? (
                  <span className="paper-effect">{group.effects.join('、')}</span>
                ) : (
                  <span className="paper-none">出ても何も起きません</span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Finish({ def, state }: { def: GameDef; state: GameState }) {
  return (
    <div className="paper-panel">
      <h2 className="paper-title">ゲーム終了</h2>
      {state.endReason && <p className="paper-sub">{state.endReason}</p>}
      <ol className="paper-list">
        {describeFinish(def).map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ol>
    </div>
  );
}
