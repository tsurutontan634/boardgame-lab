// 部屋とのつながりを受け持つ。つなぐ、切れたらつなぎ直す、届いた様子を画面に渡す。

import { useCallback, useEffect, useRef, useState } from 'react';
import { parseGameDef, type GameDef } from '../../engine';
import type { ClientMessage, ServerMessage, Shared, You } from '../../online/protocol';
import { memberKey } from './identity';

/**
 * つながりの様子。
 * checking: 部屋があるか確かめている / open: つながっている / retrying: 切れたのでつなぎ直している /
 * missing: 部屋がない / unavailable: この環境ではオンライン対戦が動かない / locked: 合言葉が必要
 */
export type Link = 'checking' | 'open' | 'retrying' | 'missing' | 'unavailable' | 'locked';

export interface RoomMessage {
  kind: 'error' | 'notice';
  text: string;
  id: number;
}

export interface RoomConnection {
  link: Link;
  shared: Shared | null;
  you: You | null;
  def: GameDef | null;
  /** 部屋の時計と、この端末の時計の差（ミリ秒）。残り時間の表示に使う。 */
  clockOffset: number;
  message: RoomMessage | null;
  send: (message: ClientMessage) => void;
  dismiss: () => void;
}

const PING_EVERY_MS = 25_000;
const PONG_WITHIN_MS = 8_000;

export function useRoom(code: string): RoomConnection {
  const [link, setLink] = useState<Link>('checking');
  const [shared, setShared] = useState<Shared | null>(null);
  const [you, setYou] = useState<You | null>(null);
  const [def, setDef] = useState<GameDef | null>(null);
  const [clockOffset, setClockOffset] = useState(0);
  const [message, setMessage] = useState<RoomMessage | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const messageId = useRef(0);

  const say = useCallback((kind: RoomMessage['kind'], text: string) => {
    messageId.current += 1;
    setMessage({ kind, text, id: messageId.current });
  }, []);

  useEffect(() => {
    let stopped = false;
    let ws: WebSocket | null = null;
    let attempt = 0;
    let hasDef = false;
    let everOpen = false;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;
    let pongTimer: number | undefined;

    const clearTimers = () => {
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      window.clearTimeout(pongTimer);
    };

    const retryLater = () => {
      if (stopped) return;
      setLink(everOpen ? 'retrying' : 'checking');
      // 1秒、2秒、4秒…と間をあけ、長くても10秒おきに試す
      const wait = Math.min(10_000, 1000 * 2 ** Math.min(attempt, 4));
      attempt += 1;
      window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => void connect(), wait);
    };

    const ping = () => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send('ping');
      window.clearTimeout(pongTimer);
      // 返事がなければ、つながりが死んでいるとみなして作り直す
      pongTimer = window.setTimeout(() => ws?.close(), PONG_WITHIN_MS);
    };

    const onMessage = (data: unknown) => {
      if (data === 'pong') {
        window.clearTimeout(pongTimer);
        return;
      }
      if (typeof data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(data) as ServerMessage;
      } catch {
        return;
      }
      switch (msg.t) {
        case 'def': {
          const parsed = parseGameDef(msg.def);
          if (parsed.ok) {
            hasDef = true;
            setDef(parsed.def);
          }
          break;
        }
        case 'state':
          everOpen = true;
          setShared(msg.shared);
          setYou(msg.you);
          setClockOffset(msg.shared.now - Date.now());
          setLink('open');
          break;
        case 'counts':
          setShared((prev) => (prev ? { ...prev, counts: msg.counts, hostOnline: msg.hostOnline } : prev));
          break;
        case 'notice':
        case 'error':
          say(msg.t, msg.text);
          break;
        case 'gone':
          stopped = true;
          clearTimers();
          setLink('missing');
          break;
      }
    };

    const connect = async () => {
      if (stopped) return;
      // 先に部屋があるかを確かめる。ないときに「つながらない」とだけ出るのを避ける
      try {
        const res = await fetch(`/api/rooms/${code}`, { headers: { Accept: 'application/json' } });
        if (stopped) return;
        const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
        if (res.status === 404 && isJson) return setLink('missing');
        if (res.status === 401) return setLink('locked');
        // 画面だけを動かしているとき（npm run dev）は、この窓口がない
        if (res.status === 503 || !isJson) return setLink('unavailable');
        if (!res.ok) throw new Error(`status ${res.status}`);
      } catch {
        retryLater();
        return;
      }

      const scheme = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const next = new WebSocket(`${scheme}//${window.location.host}/api/rooms/${code}/ws`);
      ws = next;
      socket.current = next;
      next.onopen = () => {
        attempt = 0;
        next.send(JSON.stringify({ t: 'hello', key: memberKey(), hasDef } satisfies ClientMessage));
        window.clearInterval(pingTimer);
        pingTimer = window.setInterval(ping, PING_EVERY_MS);
      };
      next.onmessage = (event) => onMessage(event.data);
      next.onclose = () => {
        if (ws !== next) return;
        window.clearInterval(pingTimer);
        window.clearTimeout(pongTimer);
        retryLater();
      };
    };

    // スマホをしばらく置いてから戻ったときは、すぐにつながりを確かめる
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || stopped) return;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        attempt = 0;
        window.clearTimeout(retryTimer);
        void connect();
      } else {
        ping();
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    void connect();
    return () => {
      stopped = true;
      clearTimers();
      document.removeEventListener('visibilitychange', onVisible);
      socket.current = null;
      ws?.close();
    };
  }, [code, say]);

  const send = useCallback(
    (msg: ClientMessage) => {
      const ws = socket.current;
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
      else say('error', 'いま部屋につながっていません。少し待ってから、もう一度試してください。');
    },
    [say],
  );

  const dismiss = useCallback(() => setMessage(null), []);

  return { link, shared, you, def, clockOffset, message, send, dismiss };
}
