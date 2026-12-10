import { useState } from 'react';
import type { GameDef } from '../../engine';
import { ROOM_LIMITS, cleanName, isRoomCode, settingsFor, type RoomSettings } from '../../online/protocol';
import { navigate, routeToHash } from '../route';
import { memberKey, rememberName, savedName } from './identity';
import { SettingsFields, rememberSettings, savedSettings } from './settings';

/** オンライン対戦の部屋を作る画面。 */
export function CreateRoomPage({ def }: { def: GameDef }) {
  const [name, setName] = useState(savedName);
  const [plays, setPlays] = useState(true);
  // 時間と途中参加は前回の部屋の設定を引き継ぎ、見える範囲はこのゲームの設計で決めた値から始める
  const [settings, setSettings] = useState<RoomSettings>(() => settingsFor(def, savedSettings()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    const clean = cleanName(name);
    if (clean === null) {
      setError('名前を入れてください。');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ def, settings, name: clean, plays, key: memberKey() }),
      });
      const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
      if (!isJson) {
        setError('オンライン対戦は、公開したサイトの上でだけ動きます。');
        return;
      }
      const data = (await res.json()) as { code?: unknown; error?: unknown };
      if (res.ok && isRoomCode(data.code)) {
        rememberName(clean);
        rememberSettings(settings);
        navigate({ screen: 'room', code: data.code });
        return;
      }
      setError(typeof data.error === 'string' ? data.error : '部屋を作れませんでした。もう一度試してください。');
    } catch {
      setError('部屋を作れませんでした。通信の状態を確かめて、もう一度試してください。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg room-create">
      <section className="stack">
        <a className="back" href={routeToHash({ screen: 'game', gameId: def.id })}>
          ← {def.name}
        </a>
        <h1>みんなで遊ぶ部屋を作る</h1>
        <p className="lead">
          「{def.name}」を、各自のスマホやパソコンから同時に遊ぶための部屋を作ります。作ったあとに出るアドレスかQRコードを、仲間に伝えてください。
        </p>
      </section>

      <form
        className="stack-lg"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <section className="panel stack">
          <h2>あなた（進行役）</h2>
          <div className="ed-field">
            <label className="ed-label" htmlFor="host-name">
              名前
            </label>
            <input
              id="host-name"
              type="text"
              value={name}
              maxLength={ROOM_LIMITS.nameLength}
              autoComplete="nickname"
              onChange={(e) => setName(e.target.value)}
            />
            <span className="ed-hint">ほかの人に見える名前です。あだ名でかまいません。</span>
          </div>
          <div className="ed-field">
            <label className="check">
              <input type="checkbox" checked={plays} onChange={(e) => setPlays(e.target.checked)} />
              自分も遊ぶ
            </label>
            <span className="ed-hint">
              オフにすると、進行だけをする画面になります。会場のスクリーンに映したり、画面を共有したりするとき向けです。
            </span>
          </div>
        </section>

        <section className="panel stack">
          <div className="stack-sm">
            <h2>部屋の決めごと</h2>
            <p className="small muted">部屋を作ったあとでも、ゲームを始める前なら変えられます。</p>
          </div>
          <SettingsFields value={settings} onChange={setSettings} gameDefault={def.visibility ?? 'all'} />
        </section>

        {error && (
          <p className="notice is-error" role="alert">
            {error}
          </p>
        )}
        <div className="room-create-actions">
          <button type="submit" className="button is-primary" disabled={busy}>
            {busy ? '作っています…' : '部屋を作る'}
          </button>
          <span className="small muted">部屋は、誰もいなくなってから12時間ほどで片づけられます。</span>
        </div>
      </form>
    </div>
  );
}
