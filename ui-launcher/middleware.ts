import { NextRequest, NextResponse } from 'next/server';

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);
const HEAVY_API_PREFIXES = ['/api/chat', '/api/automations', '/api/game', '/api/rea', '/api/security', '/api/omnimedia'];

// Sliding-window rate limiter em memória (por bucket de rota)
const rateBuckets: Map<string, number[]> = ((globalThis as any).__v0idRateBuckets ??= new Map());
const WINDOW_MS = 60_000;

function checkRateLimit(bucket: string, limit: number): { ok: boolean; retryAfter: number } {
  const now = Date.now();
  const list = rateBuckets.get(bucket) || [];
  while (list.length > 0 && now - list[0] > WINDOW_MS) list.shift();
  if (list.length >= limit) {
    const retryAfter = Math.max(1, Math.ceil((WINDOW_MS - (now - list[0])) / 1000));
    rateBuckets.set(bucket, list);
    return { ok: false, retryAfter };
  }
  list.push(now);
  rateBuckets.set(bucket, list);
  return { ok: true, retryAfter: 0 };
}

function applySecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'no-referrer');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.headers.set(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self' ws://127.0.0.1:7777 ws://localhost:7777",
      "frame-src 'self' http://127.0.0.1:* http://localhost:*",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'"
    ].join('; ')
  );
  res.headers.set('X-V0id-Security', 'hardened');
  return res;
}

export function middleware(req: NextRequest) {
  const host = req.headers.get('host') || '';
  if (!LOCAL_HOST.test(host)) {
    return applySecurityHeaders(NextResponse.json({ error: 'Host não autorizado (DNS rebinding bloqueado)' }, { status: 403 }));
  }

  const pathname = req.nextUrl.pathname;
  if (pathname.startsWith('/api/')) {
    const origin = req.headers.get('origin');
    if (origin && !LOCAL_ORIGIN.test(origin)) {
      return applySecurityHeaders(NextResponse.json({ error: 'Origem externa bloqueada' }, { status: 403 }));
    }

    const referer = req.headers.get('referer');
    if (referer && !LOCAL_ORIGIN.test(referer)) {
      return applySecurityHeaders(NextResponse.json({ error: 'Referer externo bloqueado' }, { status: 403 }));
    }

    const fetchSite = req.headers.get('sec-fetch-site');
    if (fetchSite === 'cross-site') {
      return applySecurityHeaders(NextResponse.json({ error: 'Requisição cross-site bloqueada' }, { status: 403 }));
    }

    // Bloqueia CSRF via formulários HTML simples (application/x-www-form-urlencoded, text/plain, multipart)
    if (MUTATING_METHODS.has(req.method)) {
      const ct = (req.headers.get('content-type') || '').toLowerCase();
      if (ct && !ct.includes('application/json')) {
        return applySecurityHeaders(NextResponse.json({ error: 'Content-Type deve ser application/json' }, { status: 415 }));
      }
    }

    // Rate limiting por classe de endpoint (polling GET de automations/projects usa limite mais alto)
    const isHeavy = MUTATING_METHODS.has(req.method) && HEAVY_API_PREFIXES.some(p => pathname.startsWith(p));
    const bucket = isHeavy ? `heavy:${pathname}` : 'api:general';
    const limit = isHeavy ? 45 : 240;
    const rl = checkRateLimit(bucket, limit);
    if (!rl.ok) {
      const blocked = NextResponse.json(
        { error: `Rate limit excedido. Tente novamente em ${rl.retryAfter}s.` },
        { status: 429 }
      );
      blocked.headers.set('Retry-After', String(rl.retryAfter));
      return applySecurityHeaders(blocked);
    }
  }

  return applySecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)']
};
