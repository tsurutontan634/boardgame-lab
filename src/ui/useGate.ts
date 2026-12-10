// サイトが合言葉で守られているかを、玄関（worker/index.ts）に聞く。
// 手元で画面だけを動かしているとき（npm run dev）は玄関がないので「分からない」になる。

import { useEffect, useState } from 'react';

export type GateStatus = 'on' | 'off' | 'unknown';

let asked: Promise<GateStatus> | null = null;

function askGate(): Promise<GateStatus> {
  asked ??= fetch('/api/gate', { headers: { Accept: 'application/json' } })
    .then(async (res): Promise<GateStatus> => {
      if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('application/json')) return 'unknown';
      const data: unknown = await res.json();
      const gate = typeof data === 'object' && data !== null ? (data as { gate?: unknown }).gate : undefined;
      return gate === 'on' || gate === 'off' ? gate : 'unknown';
    })
    .catch((): GateStatus => 'unknown');
  return asked;
}

export function useGate(): GateStatus {
  const [status, setStatus] = useState<GateStatus>('unknown');
  useEffect(() => {
    let alive = true;
    void askGate().then((next) => {
      if (alive) setStatus(next);
    });
    return () => {
      alive = false;
    };
  }, []);
  return status;
}

/** 通行証を捨てて、合言葉の画面に戻る（共用の端末で使ったあと用）。 */
export async function leaveSite(): Promise<void> {
  try {
    await fetch('/api/leave', { method: 'POST' });
  } finally {
    window.location.reload();
  }
}
