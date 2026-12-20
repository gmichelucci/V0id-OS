import { NextRequest, NextResponse } from 'next/server';

const LOCAL_HOST = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

// Protege as APIs locais (que acessam disco e PowerShell) contra DNS rebinding e CSRF de abas externas
export function middleware(req: NextRequest) {
  const host = req.headers.get('host') || '';
  if (!LOCAL_HOST.test(host)) {
    return NextResponse.json({ error: 'Host não autorizado' }, { status: 403 });
  }

  const origin = req.headers.get('origin');
  if (origin && !LOCAL_ORIGIN.test(origin)) {
    return NextResponse.json({ error: 'Origem externa bloqueada' }, { status: 403 });
  }

  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite === 'cross-site') {
    return NextResponse.json({ error: 'Requisição cross-site bloqueada' }, { status: 403 });
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*'
};
