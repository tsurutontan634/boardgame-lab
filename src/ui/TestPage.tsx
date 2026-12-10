import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  BOTS,
  botInfo,
  createSimulation,
  describeCost,
  findInsights,
  mean,
  smartPickRate,
  validateDef,
  type BotKind,
  type CardDef,
  type CardStat,
  type Finding,
  type FindingLevel,
  type GameDef,
  type PaletteColor,
  type SimReport,
  type Simulation,
} from '../engine';
import { navigate, newSeed, routeToHash } from './route';
import { MiniCard } from './table/GameCard';
import { CounterIcon, Meeple } from './table/pieces';

/** 選べる人数。定義の人数の範囲に入るものだけを出す。 */
const PLAYER_CHOICES = [2, 3, 4, 5, 6, 8, 10, 20, 50, 100, 200];

const GAME_CHOICES = [
  { games: 100, label: 'さっと', sub: '100ゲーム' },
  { games: 300, label: 'ふつう', sub: '300ゲーム' },
  { games: 1000, label: 'じっくり', sub: '1000ゲーム' },
];

/** ボットのコマの色。 */
const BOT_COLOR: Record<BotKind, PaletteColor> = { smart: 'blue', random: 'green', spender: 'orange' };

const LEVEL_LABEL: Record<FindingLevel, string> = {
  problem: '直したほうがよい',
  caution: '気になる',
  note: 'メモ',
  good: 'よかった',
};

/** カードの表に付ける短いしるし。 */
const FLAG_LABEL: Record<string, string> = {
  'card-unaffordable': '買えない',
  'card-rarely-affordable': 'ほぼ買えない',
  'card-ignored': '選ばれない',
  'card-must-take': '強すぎるかも',
  'card-wins': '勝ちに直結',
  'card-fizzles': '空振り多め',
};

function pct(ratio: number): string {
  const value = ratio * 100;
  if (value > 0 && value < 1) return '1%未満';
  return `${Math.round(value)}%`;
}

function num(value: number): string {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

function signed(value: number): string {
  const text = Math.abs(value) >= 10 ? `${Math.round(value)}` : num(Math.round(value * 10) / 10);
  return value > 0 ? `+${text}` : text;
}

// ---------------------------------------------------------------------------
// テストを少しずつ進める
// ---------------------------------------------------------------------------

type Run =
  | { status: 'idle' }
  | { status: 'running'; done: number; total: number }
  | { status: 'done' | 'stopped'; report: SimReport };

/**
 * テストを細切れに進める。1回に進めるのは数十ミリ秒ぶんだけにして、
 * そのあいだに画面（進み具合や「やめる」ボタン）が動けるようにする。
 */
function useTestRun(def: GameDef) {
  const [run, setRun] = useState<Run>({ status: 'idle' });
  const sim = useRef<Simulation | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const clearTimer = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => clearTimer, []);

  const start = (players: number, games: number) => {
    clearTimer();
    const s = createSimulation(def, { players, games, seed: newSeed() });
    sim.current = s;
    setRun({ status: 'running', done: 0, total: s.total });
    const tick = () => {
      if (s.step(40)) {
        timer.current = undefined;
        setRun({ status: 'done', report: structuredClone(s.report()) });
      } else {
        setRun({ status: 'running', done: s.done, total: s.total });
        timer.current = window.setTimeout(tick, 0);
      }
    };
    timer.current = window.setTimeout(tick, 60);
  };

  const stop = () => {
    clearTimer();
    const s = sim.current;
    if (s && s.done > 0) setRun({ status: 'stopped', report: structuredClone(s.report()) });
    else setRun({ status: 'idle' });
  };

  return { run, start, stop };
}

// ---------------------------------------------------------------------------
// 画面
// ---------------------------------------------------------------------------

export function TestPage({ def, editable = false }: { def: GameDef; editable?: boolean }) {
  const hasErrors = useMemo(() => validateDef(def).some((i) => i.level === 'error'), [def]);
  const playerChoices = useMemo(() => {
    const min = Math.max(1, def.players.min);
    const max = def.players.max ?? Infinity;
    const list = PLAYER_CHOICES.filter((n) => n >= min && n <= max);
    return list.length > 0 ? list : [min];
  }, [def]);
  const [players, setPlayers] = useState(() => (playerChoices.includes(4) ? 4 : playerChoices[0]));
  const [games, setGames] = useState(300);
  const { run, start, stop } = useTestRun(def);
  const reportRef = useRef<HTMLDivElement>(null);

  // 終わったら、報告の先頭が見えるところまで動かす
  const finished = run.status === 'done' || run.status === 'stopped';
  useEffect(() => {
    if (finished) reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [finished]);

  return (
    <div className="stack-lg lab">
      <section className="stack">
        <a className="back" href={routeToHash({ screen: editable ? 'edit' : 'game', gameId: def.id })}>
          ← {editable ? '編集にもどる' : def.name}
        </a>
        <h1>ボットにテストしてもらう</h1>
        <p className="lead">
          コンピュータのプレイヤー（ボット）がこのゲームを何百回も遊んで、気づいたことを報告します。
        </p>
      </section>

      <div className="table-rim">
        <section className="table lab-table" aria-label="テストの準備">
          <div className="stack-sm">
            <h2 className="lab-heading">テストプレイヤー</h2>
            <p className="lab-note">選び方のちがう3種類のボットが、同じ卓に交代で座って遊びます。</p>
          </div>
          <ul className="bots">
            {BOTS.map((bot) => (
              <li key={bot.kind} className="bot">
                <Meeple color={BOT_COLOR[bot.kind]} size={36} />
                <div>
                  <span className="bot-name">{bot.name}</span>
                  <span className="bot-blurb">{bot.blurb}</span>
                </div>
              </li>
            ))}
          </ul>

          {run.status === 'running' ? (
            <Progress done={run.done} total={run.total} onStop={stop} />
          ) : (
            <form
              className="lab-form"
              onSubmit={(e) => {
                e.preventDefault();
                start(players, games);
              }}
            >
              <label className="lab-field">
                <span className="lab-label">1ゲームの人数</span>
                <select value={players} onChange={(e) => setPlayers(Number(e.target.value))}>
                  {playerChoices.map((n) => (
                    <option key={n} value={n}>
                      {n}人
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="lab-field">
                <legend className="lab-label">遊ぶ回数</legend>
                <div className="seg">
                  {GAME_CHOICES.map((choice) => (
                    <label key={choice.games} className={choice.games === games ? 'seg-item is-on' : 'seg-item'}>
                      <input
                        type="radio"
                        name="games"
                        value={choice.games}
                        checked={choice.games === games}
                        onChange={() => setGames(choice.games)}
                      />
                      <span className="seg-label">{choice.label}</span>
                      <span className="seg-sub">{choice.sub}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" className="tbtn is-primary" disabled={hasErrors}>
                {finished ? 'もう一度テストする' : 'テストを始める'}
              </button>
              {hasErrors && (
                <p className="lab-note">定義にエラーがあるため始められません。ゲームのページの指摘を先に直してください。</p>
              )}
              {!hasErrors && players >= 50 && (
                <p className="lab-note">人数が多いと時間がかかります。途中でやめても、そこまでの結果を見られます。</p>
              )}
            </form>
          )}
        </section>
      </div>

      {finished && (
        <div ref={reportRef} className="stack-lg report">
          <Report def={def} report={run.report} stopped={run.status === 'stopped'} />
          <div className="report-actions">
            <button
              type="button"
              className="button"
              onClick={() => navigate({ screen: 'play', gameId: def.id, players: Math.min(run.report.players, 8), seed: newSeed() })}
            >
              一人回しで自分でも確かめる
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Progress({ done, total, onStop }: { done: number; total: number; onStop: () => void }) {
  const ratio = total > 0 ? done / total : 0;
  return (
    <div className="run">
      <p className="run-text">
        テスト中… <b>{done}</b> / {total} ゲーム
      </p>
      <div
        className="run-track"
        role="progressbar"
        aria-label="テストの進み具合"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <div className="run-fill" style={{ width: `${ratio * 100}%` }} />
        <span className="run-meeple" style={{ left: `${ratio * 100}%` }}>
          <Meeple color="red" size={28} />
        </span>
      </div>
      <button type="button" className="tbtn" onClick={onStop}>
        ここでやめる
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 報告
// ---------------------------------------------------------------------------

function Report({ def, report, stopped }: { def: GameDef; report: SimReport; stopped: boolean }) {
  const findings = useMemo(() => findInsights(def, report), [def, report]);
  const problems = findings.filter((f) => f.level === 'problem').length;
  const cautions = findings.filter((f) => f.level === 'caution').length;

  const tone: FindingLevel = problems > 0 ? 'problem' : cautions > 0 ? 'caution' : 'good';
  const verdict =
    problems > 0
      ? `直したほうがよい点が${problems}つ見つかりました`
      : cautions > 0
        ? `大きな問題はありません。気になる点が${cautions}つあります`
        : '大きな問題は見つかりませんでした';

  const rounds = report.rounds;
  const tied = report.games > 0 ? report.tiedGames / report.games : 0;
  const stuck = report.decisions > 0 ? report.stuck / report.decisions : 0;

  return (
    <>
      <section className="stack" aria-labelledby="report-title">
        <div className={`verdict is-${tone}`}>
          <LevelIcon level={tone} size={30} />
          <div>
            <h2 id="report-title">{verdict}</h2>
            <p className="small">
              {report.players}人で{report.games}ゲーム遊びました。
              {stopped && '途中でやめたところまでの結果です。'}
            </p>
          </div>
        </div>
        <ul className="findings">
          {findings.map((finding, i) => (
            <FindingItem key={i} def={def} finding={finding} />
          ))}
        </ul>
      </section>

      <section className="stack">
        <h2>数字で見る</h2>
        <dl className="tiles">
          <Tile
            label="ゲームの長さ"
            value={rounds.min === rounds.max ? `${rounds.min}` : num(mean(rounds))}
            unit="ラウンド"
            note={rounds.min === rounds.max ? '毎回同じ' : `短くて${rounds.min}、長くて${rounds.max}`}
          />
          <Tile
            label="1位の得点"
            value={num(mean(report.winnerScore))}
            unit="平均"
            note={`低くて${report.winnerScore.min}、高くて${report.winnerScore.max}`}
          />
          <Tile
            label="最下位の得点"
            value={num(mean(report.lastScore))}
            unit="平均"
            note={`低くて${report.lastScore.min}、高くて${report.lastScore.max}`}
          />
          <Tile label="同点1位が出たゲーム" value={pct(tied)} note={`${report.games}ゲームのうち${report.tiedGames}ゲーム`} />
          <Tile label="買えるカードがない場面" value={pct(stuck)} note="パスするしかなかった割合" />
        </dl>
      </section>

      {report.players > 1 && (
        <section className="stack">
          <div className="stack-sm">
            <h2>ボットごとの勝ちやすさ</h2>
            <p className="small muted">
              1席あたりの勝率です。全員が同じ強さなら{pct(1 / report.players)}になります（細い線の位置）。
            </p>
          </div>
          <BotBars report={report} />
        </section>
      )}

      <section className="stack">
        <div className="stack-sm">
          <h2>カードごとの成績</h2>
          <p className="small muted">
            「人気」は、{botInfo('smart').name}がそのカードを買えた場面のうち、実際に選んだ割合です。人気の高い順に並べています。
          </p>
        </div>
        <CardTable def={def} report={report} findings={findings} />
      </section>
    </>
  );
}

function LevelIcon({ level, size = 22 }: { level: FindingLevel; size?: number }) {
  const paths: Record<FindingLevel, ReactNode> = {
    problem: <path d="M8 8l8 8M16 8l-8 8" />,
    caution: <path d="M12 6.5v7M12 17v.5" />,
    note: <path d="M12 11v6.5M12 7v.5" />,
    good: <path d="M7 12.5l3.5 3.5L17 9" />,
  };
  return (
    <svg className={`level-icon is-${level}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="11" />
      {paths[level]}
    </svg>
  );
}

function FindingItem({ def, finding }: { def: GameDef; finding: Finding }) {
  const card = finding.cardId ? def.cards.find((c) => c.id === finding.cardId) : undefined;
  return (
    <li className={`finding is-${finding.level}`}>
      <LevelIcon level={finding.level} />
      <div className="finding-body">
        <span className="finding-level">{LEVEL_LABEL[finding.level]}</span>
        <h3>{finding.title}</h3>
        <p>{finding.detail}</p>
        {finding.hint && (
          <p className="finding-hint">
            <span className="finding-hint-label">ヒント</span>
            {finding.hint}
          </p>
        )}
      </div>
      {card && <MiniCard card={card} />}
    </li>
  );
}

function Tile({ label, value, unit, note }: { label: string; value: string; unit?: string; note?: string }) {
  return (
    <div className="tile">
      <dt>{label}</dt>
      <dd>
        <span className="tile-value">{value}</span>
        {unit && <span className="tile-unit">{unit}</span>}
        {note && <span className="tile-note">{note}</span>}
      </dd>
    </div>
  );
}

/** 値の上に出す小さな説明。マウスを乗せたとき、キーボードで選んだときに見える。 */
function Tip({ children }: { children: ReactNode }) {
  return (
    <span className="tip" role="tooltip">
      {children}
    </span>
  );
}

function BotBars({ report }: { report: SimReport }) {
  const kinds = BOTS.map((b) => b.kind).filter((kind) => report.kinds[kind].seats > 0);
  const fair = 1 / report.players;
  return (
    <div className="panel bars" style={{ '--fair': `${fair * 100}%` } as CSSProperties}>
      {kinds.map((kind) => {
        const stat = report.kinds[kind];
        const rate = stat.wins / stat.seats;
        const info = botInfo(kind);
        return (
          <div className="bar-row" key={kind}>
            <div className="bar-name">
              <Meeple color={BOT_COLOR[kind]} size={24} />
              <span>{info.name}</span>
            </div>
            <div className="bar-plot has-tip" tabIndex={0} aria-label={`${info.name}の勝率 ${pct(rate)}`}>
              <div className="bar-fill" style={{ width: `${rate * 100}%` }} />
              <Tip>
                <b>{pct(rate)}</b>
                {stat.seats}回座って、約{Math.round(stat.wins)}回勝ちました。平均{num(Math.round(mean(stat.score) * 10) / 10)}点。
              </Tip>
            </div>
            <div className="bar-value">{pct(rate)}</div>
          </div>
        );
      })}
    </div>
  );
}

interface CardRow {
  card: CardDef;
  stat: CardStat;
  pick: number | null;
  flags: Finding[];
}

function CardTable({ def, report, findings }: { def: GameDef; report: SimReport; findings: Finding[] }) {
  const rows: CardRow[] = def.cards
    .filter((card) => card.copies > 0 && report.cards[card.id])
    .map((card) => {
      const stat = report.cards[card.id];
      return {
        card,
        stat,
        pick: smartPickRate(stat),
        flags: findings.filter((f) => f.cardId === card.id && FLAG_LABEL[f.code]),
      };
    })
    .sort((a, b) => (b.pick ?? -1) - (a.pick ?? -1));

  return (
    <div className="panel card-table-wrap">
      <table className="card-table">
        <thead>
          <tr>
            <th scope="col">カード</th>
            <th scope="col">人気</th>
            <th scope="col">買えた割合</th>
            <th scope="col">
              1枚あたりの働き
              <span className="th-sub">効果で動いた量の平均</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ card, stat, pick, flags }) => {
            const produced = Object.entries(stat.produced).filter(([, total]) => total !== 0);
            return (
              <tr key={card.id}>
                <th scope="row">
                  <div className="card-cell">
                    <MiniCard card={card} />
                    <div>
                      <span className="card-cell-name">{card.name}</span>
                      <span className="card-cell-cost">コスト：{describeCost(def, card)}</span>
                      {flags.length > 0 && (
                        <span className="flags">
                          {flags.map((f) => (
                            <span key={f.code} className={`flag is-${f.level}`}>
                              <LevelIcon level={f.level} size={14} />
                              {FLAG_LABEL[f.code]}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  </div>
                </th>
                <td data-label="人気">
                  {pick === null ? (
                    <span className="muted">—</span>
                  ) : (
                    <div className="meter has-tip" tabIndex={0}>
                      <div className="meter-track">
                        <div className="meter-fill" style={{ width: `${pick * 100}%` }} />
                      </div>
                      <span className="meter-value">{pct(pick)}</span>
                      <Tip>
                        <b>{pct(pick)}</b>
                        買えた場面{stat.smartAffordable}回のうち、{stat.smartTaken}回選びました。
                      </Tip>
                    </div>
                  )}
                </td>
                <td data-label="買えた割合">{stat.seen > 0 ? pct(stat.affordable / stat.seen) : '—'}</td>
                <td data-label="1枚あたりの働き">
                  {stat.taken > 0 && produced.length > 0 ? (
                    <span className="yields">
                      {produced.map(([counter, total]) => (
                        <span key={counter} className="yield">
                          <CounterIcon def={def} counter={counter} size={16} />
                          {signed(total / stat.taken)}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
