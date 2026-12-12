// オンライン対戦の部屋の画面。
// 名前を入れて入る → 待合室 → 遊ぶ → 結果、の順に切り替わる。
// 卓の見た目は一人回しと同じ部品（table/parts.tsx）を使う。

import { useEffect, useState, type ReactNode } from 'react';
import {
  counterName,
  fieldOptions,
  markTaken,
  getCard,
  sameChoice,
  specialCards,
  usesManual,
  type Choice,
  type GameDef,
} from '../../engine';
import {
  ROOM_LIMITS,
  cleanName,
  type BoardEntry,
  type ClientMessage,
  type Mine,
  type RoomSettings,
  type SeatView,
  type Shared,
  type SharedGame,
  type You,
} from '../../online/protocol';
import { createTakeHome } from '../../store/library';
import { RulesView } from '../RulesView';
import { routeToHash } from '../route';
import { GameCard } from '../table/GameCard';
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
} from '../table/parts';
import { CounterIcon, Meeple, counterMeter, playerColor } from '../table/pieces';
import { currentGames, saveGame } from '../useLibrary';
import { QrCode } from './QrCode';
import { rememberName, savedName } from './identity';
import { SettingsFields, SettingsSummary } from './settings';
import { useRoom, type Link, type RoomMessage } from './useRoom';

type Send = (message: ClientMessage) => void;

export function RoomPage({ code }: { code: string }) {
  const room = useRoom(code);
  const { link, shared, you, def } = room;

  if (link === 'missing') {
    return (
      <Problem title="部屋が見つかりません">
        番号がちがうか、もう片づけられた部屋です。進行役に、部屋のアドレスをもう一度聞いてください。
      </Problem>
    );
  }
  if (link === 'unavailable') {
    return <Problem title="ここではオンライン対戦が動きません">オンライン対戦は、公開したサイトの上でだけ動きます。</Problem>;
  }
  if (link === 'locked') {
    return (
      <Problem title="合言葉が必要です">
        合言葉の期限が切れたようです。
        <button type="button" className="button is-small" onClick={() => window.location.reload()}>
          合言葉を入れ直す
        </button>
      </Problem>
    );
  }
  if (!shared || !def) {
    return (
      <p className="room-wait" role="status">
        部屋につないでいます…
      </p>
    );
  }

  const inGame = shared.phase !== 'lobby' && shared.game !== null;
  return (
    <div className={inGame && you ? 'play room' : 'room stack-lg'}>
      <RoomBar shared={shared} link={link} />
      <Toast message={room.message} onClose={room.dismiss} />
      {!you ? (
        <JoinForm shared={shared} send={room.send} />
      ) : inGame ? (
        <TableView def={def} shared={shared} game={shared.game!} you={you} offset={room.clockOffset} send={room.send} />
      ) : (
        <Lobby def={def} shared={shared} you={you} send={room.send} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 共通の小さな部品
// ---------------------------------------------------------------------------

function Problem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="stack">
      <h1>{title}</h1>
      <p className="room-problem">{children}</p>
      <p>
        <a href={routeToHash({ screen: 'home' })}>ゲーム一覧へ戻る</a>
      </p>
    </div>
  );
}

function RoomBar({ shared, link }: { shared: Shared; link: Link }) {
  return (
    <div className="play-top room-bar">
      <a className="back" href={routeToHash({ screen: 'home' })}>
        ← ゲーム一覧
      </a>
      <span className="play-meta">
        {shared.gameName} ・ 部屋 <b className="room-code-inline">{shared.code}</b> ・ {shared.counts.members}人
        {link === 'retrying' && (
          <span className="room-retry" role="status">
            つなぎ直しています…
          </span>
        )}
      </span>
    </div>
  );
}

function Toast({ message, onClose }: { message: RoomMessage | null; onClose: () => void }) {
  // お知らせはしばらくすると自分で消える。エラーは読んでから閉じてもらう
  useEffect(() => {
    if (!message || message.kind !== 'notice') return;
    const timer = window.setTimeout(onClose, 8000);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;
  return (
    <p className={`notice room-toast${message.kind === 'error' ? ' is-error' : ''}`} role="alert">
      <span>{message.text}</span>
      <button type="button" className="button is-small is-quiet" onClick={onClose}>
        閉じる
      </button>
    </p>
  );
}

/** 1秒より細かく進む「いま」。残り時間の表示に使う。 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

function Countdown({ deadline, offset }: { deadline: number; offset: number }) {
  const now = useNow(true) + offset;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span className={`timer${left <= 10 ? ' is-urgent' : ''}`} role="timer" aria-label={`のこり${left}秒`}>
      のこり <b>{left}</b>秒
    </span>
  );
}

/** 遊んだゲームの設計を、自分の一覧に複製する。 */
function TakeHome({ def }: { def: GameDef }) {
  const [savedId, setSavedId] = useState<string | null>(null);
  if (savedId) {
    return (
      <p className="small take-home">
        自分の一覧に入れました。
        <a href={routeToHash({ screen: 'game', gameId: savedId })}>開く</a>
      </p>
    );
  }
  return (
    <button
      type="button"
      className="button is-small"
      onClick={() => {
        const copy = createTakeHome(currentGames(), def);
        saveGame(copy);
        setSavedId(copy.id);
      }}
    >
      このゲームを自分の一覧に入れる
    </button>
  );
}

// ---------------------------------------------------------------------------
// 入る
// ---------------------------------------------------------------------------

function JoinForm({ shared, send }: { shared: Shared; send: Send }) {
  const [name, setName] = useState(savedName);
  const [error, setError] = useState<string | null>(null);

  const enter = (play: boolean) => {
    const clean = cleanName(name);
    if (clean === null) {
      setError('名前を入れてください。');
      return;
    }
    setError(null);
    rememberName(clean);
    send({ t: 'join', name: clean, play });
  };

  return (
    <section className="panel stack room-join">
      <div className="stack-sm">
        <h1>{shared.gameName}</h1>
        <p className="lead">
          部屋 <b className="room-code-inline">{shared.code}</b> に入ります。いま{shared.counts.members}人がいます。
        </p>
      </div>
      {shared.phase === 'playing' && (
        <p className="notice">
          ゲームはもう始まっています。
          {shared.settings.lateJoin
            ? '参加すると、次のラウンドから席につきます。'
            : '参加すると、次のゲームから席につきます。それまでは見学です。'}
        </p>
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          enter(true);
        }}
      >
        <div className="ed-field">
          <label className="ed-label" htmlFor="join-name">
            あなたの名前
          </label>
          <input
            id="join-name"
            type="text"
            value={name}
            maxLength={ROOM_LIMITS.nameLength}
            autoComplete="nickname"
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
          <span className="ed-hint">ほかの人に見える名前です。あだ名でかまいません。</span>
        </div>
        {error && (
          <p className="notice is-error" role="alert">
            {error}
          </p>
        )}
        <div className="room-join-actions">
          <button type="submit" className="button is-primary">
            参加する
          </button>
          <button type="button" className="button" onClick={() => enter(false)}>
            見るだけで入る
          </button>
        </div>
        <p className="small muted">「見るだけ」は、紙で遊ぶ人や、画面を見ていたい人向けです。あとから参加に切り替えられます。</p>
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// 待合室
// ---------------------------------------------------------------------------

function roomAddress(code: string): string {
  return `${window.location.origin}${window.location.pathname}${routeToHash({ screen: 'room', code })}`;
}

function ShareBox({ code }: { code: string }) {
  const address = roomAddress(code);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <section className="panel share">
      <QrCode text={address} label="この部屋のQRコード" />
      <div className="share-body">
        <h2>仲間を呼ぶ</h2>
        <p className="small muted">QRコードをスマホのカメラで読むか、下のアドレスを開くと、この部屋に入れます。</p>
        <p className="share-code" aria-label={`部屋番号 ${code}`}>
          {code}
        </p>
        <p className="share-address">{address}</p>
        <button type="button" className="button is-small" onClick={() => void copy()}>
          {copied ? 'コピーしました' : 'アドレスをコピー'}
        </button>
      </div>
    </section>
  );
}

function People({ shared }: { shared: Shared }) {
  const rest = shared.counts.members - shared.people.length;
  return (
    <section className="stack-sm">
      <h2>
        いる人 <span className="count-badge">{shared.counts.members}人</span>
      </h2>
      <ul className="people">
        {shared.people.map((p, i) => (
          <li key={p.id} className={`person p-${playerColor(i)}${p.online ? '' : ' is-away'}`}>
            <Meeple color={playerColor(i)} size={24} />
            <span className="person-name">{p.name}</span>
            {p.host && <span className="tag">進行役</span>}
            {!p.play && <span className="tag is-plain">見るだけ</span>}
            {!p.online && <span className="tag is-plain">切れています</span>}
          </li>
        ))}
        {rest > 0 && <li className="person is-rest">ほか {rest}人</li>}
      </ul>
      <p className="small muted">
        参加する人 {shared.counts.players}人 ・ つながっている人 {shared.counts.online}人
      </p>
    </section>
  );
}

function Lobby({ def, shared, you, send }: { def: GameDef; shared: Shared; you: You; send: Send }) {
  const min = Math.max(1, def.players.min);
  const ready = shared.people.length < shared.counts.members ? shared.counts.players : shared.people.filter((p) => p.play && p.online).length;
  const enough = ready >= min;

  return (
    <>
      <section className="stack-sm">
        <h1>{shared.gameName}</h1>
        <p className="lead">
          {you.host ? '人がそろったら、ゲームを始めてください。' : '進行役がゲームを始めるのを待っています。'}
        </p>
      </section>

      <div className="lobby-grid">
        <div className="stack-lg">
          <ShareBox code={shared.code} />
          <People shared={shared} />
        </div>

        <div className="stack-lg">
          <section className="panel stack">
            <h2>あなた：{you.name}</h2>
            <div className="role-switch" role="group" aria-label="参加のしかた">
              <button type="button" className={you.play ? 'is-on' : ''} aria-pressed={you.play} onClick={() => send({ t: 'play', play: true })}>
                参加する
              </button>
              <button type="button" className={you.play ? '' : 'is-on'} aria-pressed={!you.play} onClick={() => send({ t: 'play', play: false })}>
                見るだけ
              </button>
            </div>
            {you.host && !you.play && (
              <p className="small muted">進行だけをする画面になります。会場のスクリーンに映すとき向けです。</p>
            )}
          </section>

          <section className="panel stack">
            <h2>部屋の決めごと</h2>
            {you.host ? (
              <SettingsFields
                value={shared.settings}
                onChange={(settings: RoomSettings) => send({ t: 'settings', settings })}
                gameDefault={def.visibility ?? 'all'}
              />
            ) : (
              <SettingsSummary settings={shared.settings} />
            )}
          </section>

          {you.host ? (
            <section className="panel stack room-start">
              <button type="button" className="tbtn is-primary" disabled={!enough} onClick={() => send({ t: 'start' })}>
                ゲームを始める
                <span className="tbtn-sub">{enough ? `${ready}人で始めます` : `${min}人から遊べます（いま${ready}人）`}</span>
              </button>
              <p className="small muted">
                ひとりで試すときは、別のブラウザか、シークレットウィンドウでこの部屋を開くと、別の人として入れます。
              </p>
            </section>
          ) : (
            <p className="notice">進行役（{shared.people.find((p) => p.host)?.name ?? '進行役'}）が始めると、この画面がそのままゲームに切り替わります。</p>
          )}
        </div>
      </div>

      <details className="record room-rules">
        <summary>このゲームのルールとカードを見る</summary>
        <div className="record-body">
          <RulesView def={def} />
          <div className="card-grid">
            {def.cards.map((card) => (
              <GameCard key={card.id} def={def} card={card} footer={`山札に${card.copies}枚`} />
            ))}
            {specialCards(def).map((card) => (
              <GameCard key={card.id} def={def} card={card} footer={`特殊カードの山に${card.copies}枚`} />
            ))}
          </div>
          <TakeHome def={def} />
        </div>
      </details>
    </>
  );
}

// ---------------------------------------------------------------------------
// 遊ぶ・結果
// ---------------------------------------------------------------------------

interface TableProps {
  def: GameDef;
  shared: Shared;
  game: SharedGame;
  you: You;
  offset: number;
  send: Send;
}

function sameAs(a: Choice | null, b: Choice): boolean {
  return a !== null && sameChoice(a, b);
}

function TableView({ def, shared, game, you, offset, send }: TableProps) {
  const mine = you.mine;
  const playing = game.status === 'playing';
  const [viewSeat, setViewSeat] = useState<number | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);

  const left = shared.counts.seats - shared.counts.chosen;
  // 進行役がいないあいだは、席についている人が締め切れる
  const canClose = playing && (you.host || (!shared.hostOnline && mine !== null));

  const choose = (choice: Choice) => {
    if (!mine) return;
    // 同じものをもう一度押すと、選び直すために取り消す
    send({ t: 'choose', game: game.number, round: game.round, choice: sameAs(mine.choice, choice) ? null : choice });
  };

  const phase = def.phases[game.phaseIndex];
  // 「もう1枚」をパスしても、パスでもらえる数値はない
  const passReward = phase?.type === 'choose' && !game.extraPick ? phase.pass : undefined;
  const specialField = game.special?.field ?? [];
  const extraPick = mine?.extraPick;
  const baseOptions = mine && playing ? fieldOptions(def, game.field, mine.counters, specialField) : [];
  const options = extraPick ? markTaken(baseOptions, extraPick.taken, extraPick.picking) : baseOptions;

  let coach: string;
  if (!playing) coach = 'ゲームが終わりました。';
  else if (!mine) {
    coach =
      you.waitingFor === 'round'
        ? '次のラウンドから参加します。それまで、場の様子を見ていてください。'
        : you.waitingFor === 'game'
          ? '次のゲームから参加します。それまでは見学です。'
          : you.host
            ? '進行役の画面です。みんなが選ぶのを待っています。'
            : '見るだけで入っています。';
  } else if (extraPick && !extraPick.picking) {
    coach = `${(game.extraPick ?? []).join('、')}が「もう1枚」を選んでいます。少し待ってください。`;
  } else if (extraPick && !mine.choice) {
    coach = 'もう1枚選べます。このラウンドに選んだカード以外から1枚選ぶか、パスしてください。';
  } else if (mine.choice) coach = left > 0 ? `選びました。あと${left}人を待っています。押し直すと選び直せます。` : '選びました。';
  else if (specialField.length > 0) coach = '場のカードか特殊カードを1枚選ぶか、パスしてください。';
  else coach = '場からカードを1枚選ぶか、パスしてください。';

  // 少人数のときは席を並べ、押すとその人の場を見られる
  const shownSeat = viewSeat ?? mine?.seat ?? (game.table ? 0 : null);
  const shown: SeatView | undefined = game.table?.find((s) => s.seat === shownSeat);
  // 直前のラウンドで置いたカードには NEW を付ける
  const newestRound = playing ? game.round - 1 : game.round;

  return (
    <>
      <div className="table-rim">
        <div className="table">
          <div className="table-head">
            <RoundTrack def={def} round={game.round} />
            <Piles def={def} deck={game.deck} discard={game.discard} effect={game.effect} special={game.special?.deck} />
          </div>

          <PhaseStrip def={def} phaseIndex={game.phaseIndex} playing={playing} />

          <p className="coach" aria-live="polite">
            {mine && playing && !mine.choice && <Meeple color={playerColor(mine.seat)} size={22} />}
            {coach}
          </p>

          {playing && game.effect && (
            <EffectRow
              def={def}
              cards={game.effect.field}
              extra={game.effect.extra}
              tableau={mine?.tableau}
              slots={mine?.slots ?? 0}
            />
          )}

          {playing ? (
            <>
              <div className="field" role="group" aria-label="場">
                {mine
                  ? options.map((option, i) =>
                      option.card ? (
                        <FieldSlot
                          key={`${game.number}-${game.round}-${i}`}
                          def={def}
                          option={option}
                          order={i}
                          selected={sameAs(mine.choice, option.choice)}
                          seat={mine.seat}
                          meeples={sameAs(mine.choice, option.choice) ? [mine.seat] : []}
                          onChoose={choose}
                        />
                      ) : (
                        <PassSlot
                          key="pass"
                          def={def}
                          reward={passReward}
                          selected={mine.choice?.type === 'pass'}
                          seat={mine.seat}
                          meeples={mine.choice?.type === 'pass' ? [mine.seat] : []}
                          onChoose={() => choose(option.choice)}
                        />
                      ),
                    )
                  : [...game.field, ...specialField].map((cardId, i) => (
                      <div
                        key={`${game.number}-${game.round}-${i}`}
                        className={`field-slot is-show${i >= game.field.length ? ' is-special' : ''}`}
                        style={{ animationDelay: `${i * 90}ms` }}
                      >
                        {i >= game.field.length && <span className="special-tag">特殊カード</span>}
                        <GameCard def={def} card={getCard(def, cardId)} />
                      </div>
                    ))}
                {game.field.length === 0 && specialField.length === 0 && <p className="field-empty">場にカードがありません。</p>}
              </div>

              {game.upcoming && <UpcomingRow def={def} cards={game.upcoming} round={game.round} />}

              <div className="round-status">
                <span className="progress" role="img" aria-label={`${shared.counts.seats}人のうち${shared.counts.chosen}人が選び終えた`}>
                  <span className="progress-bar">
                    <span style={{ width: `${shared.counts.seats ? (shared.counts.chosen / shared.counts.seats) * 100 : 0}%` }} />
                  </span>
                  選び終えた人 <b>{shared.counts.chosen}</b> / {shared.counts.seats}
                </span>
                {game.deadline !== null && <Countdown deadline={game.deadline} offset={offset} />}
              </div>
            </>
          ) : (
            <ResultBoard def={def} game={game} mine={mine} />
          )}

          {game.table ? (
            <div className="seats" role="tablist" aria-label="プレイヤー">
              {game.table.map((seat) => (
                <SeatChip
                  key={seat.seat}
                  def={def}
                  game={game}
                  seat={seat}
                  mine={mine?.seat === seat.seat ? mine : null}
                  active={seat.seat === shownSeat}
                  onSelect={() => setViewSeat(seat.seat)}
                />
              ))}
            </div>
          ) : (
            <Crowd def={def} game={game} mine={mine} you={you} />
          )}

          {shown?.tableau ? (
            <>
              <Mat def={def} name={shown.name} seat={shown.seat} tableau={shown.tableau} newestRound={newestRound} />
              <SpecialMat
                def={def}
                name={shown.name}
                seat={shown.seat}
                specials={shown.specials ?? []}
                slots={shown.slots ?? 0}
                newestRound={newestRound}
              />
            </>
          ) : mine && (shownSeat === null || shownSeat === mine.seat) ? (
            <>
              <Mat def={def} name={you.name} seat={mine.seat} tableau={mine.tableau} newestRound={newestRound} />
              <SpecialMat
                def={def}
                name={you.name}
                seat={mine.seat}
                specials={mine.specials ?? []}
                slots={mine.slots ?? 0}
                newestRound={newestRound}
              />
            </>
          ) : shown ? (
            <p className="mat-hidden">この部屋では、ゲームが終わるまで、ほかの人の場は見えません。</p>
          ) : null}
          {mine && usesManual(def) && (shownSeat === null || shownSeat === mine.seat) && (
            <HandPanel
              def={def}
              name={you.name}
              seat={mine.seat}
              counters={mine.counters}
              todo={mine.todo ?? []}
              onAdjust={(counter, delta) => send({ t: 'adjust', counter, delta })}
            />
          )}
        </div>
      </div>

      {(canClose || you.host) && (
        <div className="play-actions">
          {canClose && (
            <button type="button" className="tbtn room-close" onClick={() => send({ t: 'close', game: game.number, round: game.round })}>
              締め切って次へ
              <span className="tbtn-sub">{left > 0 ? `選んでいない${left}人はパスになります` : '全員が選び終えています'}</span>
            </button>
          )}
          {you.host && !playing && (
            <button type="button" className="tbtn is-primary" onClick={() => send({ t: 'start' })}>
              もう一度遊ぶ
              <span className="tbtn-sub">同じ部屋・同じ人で、新しい山札から</span>
            </button>
          )}
          {you.host && !confirmStop && (
            <button type="button" className="tbtn is-quiet" onClick={() => (playing ? setConfirmStop(true) : send({ t: 'stop' }))}>
              {playing ? 'ゲームをやめる' : '待合室にもどる'}
            </button>
          )}
          {you.host && confirmStop && (
            <span className="confirm-stop" role="alertdialog" aria-label="ゲームをやめる確認">
              ゲームを途中でやめて、待合室にもどります。
              <button
                type="button"
                className="tbtn is-quiet"
                onClick={() => {
                  setConfirmStop(false);
                  send({ t: 'stop' });
                }}
              >
                やめる
              </button>
              <button type="button" className="tbtn is-quiet" onClick={() => setConfirmStop(false)}>
                続ける
              </button>
            </span>
          )}
        </div>
      )}
      {!you.host && !playing && <p className="notice">進行役が次のゲームを始めるのを待っています。</p>}

      <LastRound def={def} game={game} mine={mine} />

      <details className="record room-rules">
        <summary>このゲームのルール・部屋のアドレス</summary>
        <div className="record-body">
          <SettingsSummary settings={shared.settings} />
          <p className="small">
            部屋のアドレス：<span className="share-address">{roomAddress(shared.code)}</span>
          </p>
          <RulesView def={def} />
          <TakeHome def={def} />
        </div>
      </details>
    </>
  );
}

interface SeatChipProps {
  def: GameDef;
  game: SharedGame;
  seat: SeatView;
  /** 自分の席なら、自分の手元（数値はいつでも見える）。 */
  mine: Mine | null;
  active: boolean;
  onSelect: () => void;
}

function SeatChip({ def, game, seat, mine, active, onSelect }: SeatChipProps) {
  const color = playerColor(seat.seat);
  const counters = mine?.counters ?? seat.counters;
  const before = mine?.before ?? seat.before;
  // 「得点だけ見える」部屋では、持ち物は届かないが、順位表の得点は届く
  const entry = game.board?.find((b) => b.seat === seat.seat);
  const rank = entry?.rank;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`seat p-${color}${active ? ' is-active' : ''}${seat.online ? '' : ' is-away'}`}
      onClick={onSelect}
    >
      <Meeple color={color} size={30} />
      <span className="seat-body">
        <span className="seat-name">
          {game.status === 'ended' && rank !== undefined && <span className="seat-rank">{rank}位</span>}
          {seat.name}
          {mine && <span className="seat-you">あなた</span>}
        </span>
        {counters ? (
          <span className="seat-counters">
            {def.counters.map((c) => {
              const value = counters[c.id] ?? 0;
              const diff = before ? value - (before[c.id] ?? 0) : 0;
              return (
                <span key={c.id} {...counterMeter(def, c.id, value)}>
                  <CounterIcon def={def} counter={c.id} size={18} />
                  <b>{value}</b>
                  {diff !== 0 && (
                    // key を変えて、ラウンドが進むたびに動きをやり直す
                    <span key={`${game.number}-${game.round}`} className={diff > 0 ? 'delta is-up' : 'delta is-down'}>
                      {signed(diff)}
                    </span>
                  )}
                </span>
              );
            })}
          </span>
        ) : entry ? (
          <span className="seat-counters">
            <span className="seat-counter" aria-label={`${counterName(def, def.victory.counter)} ${entry.score}`}>
              <CounterIcon def={def} counter={def.victory.counter} size={18} />
              <b>{entry.score}</b>
            </span>
          </span>
        ) : (
          <span className="seat-counters is-hidden">{seat.online ? '非公開' : '切れています'}</span>
        )}
      </span>
      {game.status === 'playing' && seat.chosen && (
        <span className="stamp" aria-label="選択済み">
          済
        </span>
      )}
    </button>
  );
}

/** 大人数のとき：自分の手元と、上位の人だけを見せる。 */
function Crowd({ def, game, mine, you }: { def: GameDef; game: SharedGame; mine: Mine | null; you: You }) {
  return (
    <div className="crowd">
      {mine && (
        <div className={`crowd-me p-${playerColor(mine.seat)}`}>
          <Meeple color={playerColor(mine.seat)} size={34} />
          <span className="seat-body">
            <span className="seat-name">
              {you.name}
              <span className="seat-you">あなた</span>
            </span>
            <span className="seat-counters">
              {def.counters.map((c) => {
                const value = mine.counters[c.id] ?? 0;
                const diff = mine.before ? value - (mine.before[c.id] ?? 0) : 0;
                return (
                  <span key={c.id} {...counterMeter(def, c.id, value)}>
                    <CounterIcon def={def} counter={c.id} size={18} />
                    <b>{value}</b>
                    {diff !== 0 && (
                      <span key={`${game.number}-${game.round}`} className={diff > 0 ? 'delta is-up' : 'delta is-down'}>
                        {signed(diff)}
                      </span>
                    )}
                  </span>
                );
              })}
            </span>
          </span>
          {mine.rank && (
            <span className="crowd-rank">
              <b>{mine.rank.rank}</b>位<span className="crowd-of"> / {mine.rank.of}人</span>
            </span>
          )}
        </div>
      )}
      {game.status === 'playing' && game.board && <Board def={def} board={game.board} rest={game.boardRest} mySeat={mine?.seat ?? null} title="いまの上位" />}
      {game.status === 'playing' && !game.board && <p className="mat-hidden">この部屋では、順位はゲームが終わるまで見えません。</p>}
    </div>
  );
}

interface BoardProps {
  def: GameDef;
  board: BoardEntry[];
  rest: number;
  mySeat: number | null;
  title: string;
}

function Board({ def, board, rest, mySeat, title }: BoardProps) {
  const { counter, tiebreak } = def.victory;
  return (
    <div className="board">
      <h3 className="board-title">{title}</h3>
      <ol className="board-list">
        {board.map((entry) => (
          <li key={entry.seat} className={entry.seat === mySeat ? 'is-me' : undefined}>
            <span className="board-rank">{entry.rank}位</span>
            <Meeple color={playerColor(entry.seat)} size={20} />
            <span className="board-name">{entry.name}</span>
            <span className="board-score" aria-label={`${counterName(def, counter)} ${entry.score}`}>
              <CounterIcon def={def} counter={counter} size={18} />
              {entry.score}
            </span>
            {tiebreak && entry.tiebreak !== null && (
              <span className="board-sub" aria-label={`${counterName(def, tiebreak)} ${entry.tiebreak}`}>
                <CounterIcon def={def} counter={tiebreak} size={14} />
                {entry.tiebreak}
              </span>
            )}
          </li>
        ))}
      </ol>
      {rest > 0 && <p className="board-rest">ほか {rest}人</p>}
    </div>
  );
}

function ResultBoard({ def, game, mine }: { def: GameDef; game: SharedGame; mine: Mine | null }) {
  const { counter, tiebreak } = def.victory;
  const board = game.board ?? [];
  const listed = mine !== null && board.some((b) => b.seat === mine.seat);
  return (
    <section className="result-board" aria-label="結果">
      <h2>結果発表</h2>
      <p className="result-reason">{game.endReason}</p>
      <ol className="podium">
        {board.map((entry) => (
          <li key={entry.seat} className={entry.rank === 1 ? 'is-winner' : undefined}>
            <span className="podium-rank">{entry.rank}位</span>
            <Meeple color={playerColor(entry.seat)} size={entry.rank === 1 ? 40 : 30} />
            <span className="podium-name">
              {entry.name}
              {mine?.seat === entry.seat && <span className="seat-you">あなた</span>}
            </span>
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
      {game.boardRest > 0 && <p className="board-rest">ほか {game.boardRest}人</p>}
      {mine?.rank && !listed && (
        <p className="result-mine">
          あなたは <b>{mine.rank.rank}位</b>（{mine.rank.of}人中）・
          <CounterIcon def={def} counter={counter} size={18} /> {mine.counters[counter] ?? 0}
        </p>
      )}
    </section>
  );
}

/** 直前のラウンドで起きたこと。どのカードが何人に選ばれたかと、記録。 */
function LastRound({ def, game, mine }: { def: GameDef; game: SharedGame; mine: Mine | null }) {
  const picks = game.picks;
  // 全員分の記録が届いていなければ、自分の分を足す
  const hasSeatLines = game.log.some((line) => line.seat !== undefined);
  const lines = hasSeatLines || !mine ? game.log : [...game.log, ...mine.log];
  if (!picks && lines.length === 0) return null;

  const seatName = (seat: number): string =>
    game.table?.find((s) => s.seat === seat)?.name ?? (mine?.seat === seat ? 'あなた' : `席${seat + 1}`);

  return (
    <details className="record" open={Boolean(picks)}>
      <summary>直前に起きたこと</summary>
      <div className="record-body">
        {picks && (
          <div className="picks">
            <span className="picks-label">ラウンド{picks.round}で選ばれたもの</span>
            <ul>
              {picks.cards.map((p) => (
                <li key={p.cardId}>
                  {getCard(def, p.cardId).name}
                  <b>{p.count}人</b>
                </li>
              ))}
              <li>
                パス<b>{picks.pass}人</b>
              </li>
            </ul>
          </div>
        )}
        {lines.length > 0 && (
          <ol className="log">
            {lines.map((line, i) => (
              <li key={i}>
                <span className="log-line">
                  {line.seat !== undefined && <b>{seatName(line.seat)}</b>}
                  {line.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
