// Cloudflare が最初に読み込むファイル。
// 玄関（index.ts）と、部屋1つぶんを受け持つ Durable Object（Room）をここから差し出す。

import { DurableObject } from 'cloudflare:workers';
import { handle, type Env } from './index';
import { RoomHost } from './room-host';

/**
 * オンライン対戦の部屋。部屋番号ごとに1つずつ作られ、その部屋の全員がここにつながる。
 * 中身は RoomHost にあり、ここは Cloudflare の部品との橋渡しだけをする。
 */
export class Room extends DurableObject<Env> {
  private readonly host: RoomHost;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.host = new RoomHost(ctx);
    // 「ping」には、部屋を起こさずに「pong」と返す。つながりが生きているかを端末が確かめるのに使う
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    // 保存してあった部屋を読み終えるまで、ほかの処理を待たせる
    void ctx.blockConcurrencyWhile(() => this.host.load());
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/ws') return this.host.fetch(request);

    if (!this.host.exists) return new Response('この部屋は見つかりません。', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket でつないでください。', { status: 426 });
    if (!this.host.hasRoomForSocket) return new Response('この部屋はいっぱいです。', { status: 503 });

    const pair = new WebSocketPair();
    // acceptWebSocket でつなぐと、やり取りがないあいだ部屋は眠っていられる（料金がかからない）
    this.ctx.acceptWebSocket(pair[1]);
    this.host.welcome(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.host.onMessage(ws, message);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    this.host.onClose(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.host.onClose(ws);
  }

  async alarm(): Promise<void> {
    await this.host.onAlarm();
  }
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, env, Date.now() / 1000);
  },
};
