// V0id CLI - Hardened Local WebSocket Server (Port 7777)
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const MAX_PAYLOAD_BYTES = 256 * 1024; // 256 KB anti-DoS
const RATE_WINDOW_MS = 10000;
const RATE_MAX_MSGS = 25;

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export class V0idWSServer {
  constructor(port = 7777, onMessage = null, options = {}) {
    this.port = port;
    this.onMessage = onMessage;
    this.authToken = options.authToken ?? process.env.V0ID_WS_TOKEN ?? '';
    this.wss = null;
    this.clients = new Set();
  }

  start() {
    try {
      this.wss = new WebSocketServer({
        host: '127.0.0.1',
        port: this.port,
        maxPayload: MAX_PAYLOAD_BYTES,
        verifyClient: ({ origin, req }) => {
          if (origin && !LOCAL_ORIGIN_RE.test(origin)) return false;
          if (this.authToken) {
            const authHeader = String(req?.headers?.authorization || '');
            const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
            const urlObj = new URL(req?.url || '/', 'http://127.0.0.1');
            const queryToken = urlObj.searchParams.get('token') || '';
            if (!safeEqual(bearer, this.authToken) && !safeEqual(queryToken, this.authToken)) {
              return false;
            }
          }
          return true;
        }
      });

      this.wss.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          console.log(`[WebSocket] Porta ${this.port} em uso por outra instância ativa. Continuando em modo CLI.`);
        } else {
          console.error(`[WebSocket Server Error] ${err.message}`);
        }
      });

      this.wss.on('connection', (ws) => {
        this.clients.add(ws);
        const timestamps = [];
        this.broadcast({ type: 'connected', message: 'Conectado ao V0id Core OS' });

        ws.on('message', (data) => {
          const now = Date.now();
          while (timestamps.length > 0 && now - timestamps[0] > RATE_WINDOW_MS) timestamps.shift();
          timestamps.push(now);
          if (timestamps.length > RATE_MAX_MSGS) {
            ws.send(JSON.stringify({ type: 'error', message: 'Rate limit excedido' }));
            ws.close(1008, 'Rate limit exceeded');
            return;
          }

          try {
            const parsed = JSON.parse(data.toString());
            if (this.onMessage) this.onMessage(parsed, ws);
          } catch {
            ws.send(JSON.stringify({ type: 'error', message: 'JSON inválido' }));
          }
        });

        ws.on('close', () => { this.clients.delete(ws); });
        ws.on('error', () => { this.clients.delete(ws); });
      });

      return true;
    } catch (err) {
      console.error(`[WebSocket Server Error] Porta ${this.port}: ${err.message}`);
      return false;
    }
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    for (const client of this.clients) {
      if (client.readyState === 1) {
        client.send(raw);
      }
    }
  }

  stop() {
    if (this.wss) {
      this.wss.close();
    }
  }
}
