// Authenticated Cloudflare Worker gateway for Jasmine Remote (Desktop PC + Browser PWA + Native).

const PUBLIC_PWA_PATHS = new Set([
  '/',
  '/remote',
  '/remote/',
  '/remote/index.html',
  '/remote/app.js',
  '/remote/styles.css',
  '/remote/manifest.webmanifest',
  '/remote/sw.js',
  '/remote/icon.svg',
  '/index.html',
  '/app.js',
  '/styles.css',
  '/manifest.webmanifest',
  '/sw.js',
  '/icon.svg',
]);

const ALLOWED_API = new Map([
  ['/api/info', 'GET'],
  ['/api/chats', 'GET'],
  ['/api/chat', 'POST'],
  ['/api/notes-tasks', 'GET'],
  ['/api/reminders', 'GET'],
  ['/api/clipboard', 'GET'],
  ['/api/screenshot', 'GET'],
  ['/api/files', 'GET'],
  ['/api/files/upload', 'POST'],
  ['/api/files/download', 'GET'],
  ['/api/pc-action', 'POST'],
]);

const deny = (status = 403) => new Response(null, {
  status, headers: { 'Cache-Control': 'no-store' }
});

function offlineShellHtml(host) {
  const safeHost = String(host || '').replace(/[^a-z0-9.-]/gi, '');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Jasmine Remote — Laptop Offline</title>
  <style>
    body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#090d14;color:#eef3ff;font:16px/1.6 system-ui,-apple-system,sans-serif;padding:24px}
    .card{max-width:420px;background:#111824;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:24px;text-align:center}
    h1{margin:0 0 8px;font-size:20px;color:#57e4dd}
    p{margin:8px 0;color:#b7c2d6}
    .hint{font-size:13px;color:#7e8ca6}
    button{margin-top:16px;padding:10px 18px;border-radius:10px;border:0;background:#57e4dd;color:#08161a;font-weight:700;cursor:pointer}
  </style>
</head>
<body>
  <main class="card">
    <h1>Laptop Jasmine Offline</h1>
    <p>Keep Jasmine AI open and unlocked on your laptop, then tap Retry.</p>
    <p class="hint">Target: ${safeHost}</p>
    <button type="button" onclick="location.reload()">Retry Connection</button>
  </main>
</body>
</html>`;
}

async function valid(token, digest) {
  if (!/^[0-9a-f]{48}$/.test(token || '') || typeof token !== 'string') return false;
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const expected = Uint8Array.from(digest.match(/../g), h => parseInt(h, 16));
  return crypto.subtle.timingSafeEqual(bytes, expected);
}

function defaultContentType(pathname) {
  if (pathname.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (pathname.endsWith('.css')) return 'text/css; charset=utf-8';
  if (pathname.endsWith('.webmanifest') || pathname.endsWith('.json')) return 'application/manifest+json; charset=utf-8';
  if (pathname.endsWith('.svg')) return 'image/svg+xml';
  if (pathname.endsWith('.png')) return 'image/png';
  if (pathname.endsWith('.ico')) return 'image/x-icon';
  return 'text/html; charset=utf-8';
}

async function servePublicPwa(env, target, pathname, method, ip) {
  const forwardHeaders = new Headers({ 'CF-Connecting-IP': ip });
  let res;
  try {
    res = await env.JASMINE.fetch(target, { headers: forwardHeaders, method, redirect: 'manual' });
  } catch {
    res = null;
  }
  const isHtmlShell = pathname === '/' || pathname === '/remote' || pathname === '/remote/' || pathname.endsWith('.html');
  if (!res || (res.status >= 500 && isHtmlShell)) {
    if (isHtmlShell) {
      return new Response(offlineShellHtml(env.REMOTE_HOST), {
        status: 503,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return deny(502);
  }
  if (res.status >= 300 && res.status < 400) return deny(502);
  const out = new Headers({
    'Content-Type': res.headers.get('Content-Type') || defaultContentType(pathname),
    'Cache-Control': pathname.endsWith('sw.js') ? 'no-cache, no-store, must-revalidate' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'microphone=(self), camera=(self)',
    'Content-Security-Policy':
      "default-src 'self'; connect-src 'self' wss://" + env.REMOTE_HOST +
      "; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  });
  return new Response(res.body, { status: res.status, headers: out });
}

function acceptPhone(env, target, headers) {
  const [client, phone] = Object.values(new WebSocketPair());
  let laptop, phase = 'auth';
  const finish = (code = 1008) => {
    if (phase === 'closed') return;
    phase = 'closed';
    clearTimeout(timer);
    for (const ws of [phone, laptop]) {
      try { ws?.close(code); } catch {}
    }
  };
  const timer = setTimeout(() => finish(), 8000);
  const safeCode = (e) => {
    const c = Number(e?.code);
    return (c === 1000 || (c >= 4000 && c <= 4999)) ? c : 1000;
  };
  phone.accept();
  phone.addEventListener('close', (e) => finish(safeCode(e)));
  phone.addEventListener('error', () => finish(1011));
  phone.addEventListener('message', async ({ data }) => {
    try {
      if (phase === 'ready') return laptop.send(data);
      if (phase !== 'auth' || typeof data !== 'string' || data.length > 32768) return finish();
      phase = 'checking';
      const msg = JSON.parse(data);
      if (msg?.type !== 'auth' || !await valid(msg.token, env.PAIR_SHA256)) return finish();
      if (phase !== 'checking') return;
      headers.set('Upgrade', 'websocket');
      const res = await env.JASMINE.fetch(target, { headers, redirect: 'manual' });
      if (res.status !== 101 || !res.webSocket) return finish(1011);
      laptop = res.webSocket;
      laptop.accept();
      if (phase !== 'checking') { laptop.close(1000); return; }
      laptop.addEventListener('message', e => {
        try { phone.send(e.data); } catch { finish(1011); }
      });
      laptop.addEventListener('close', (e) => finish(safeCode(e)));
      laptop.addEventListener('error', () => finish(1011));
      // The desktop remains authoritative for login, device approval and revocation.
      laptop.send(JSON.stringify(msg));
      phase = 'ready';
      clearTimeout(timer);
    } catch { finish(); }
  });
  return new Response(null, { status: 101, webSocket: client });
}

export default {
  async fetch(request, env) {
    try {
      if (!env.JASMINE || !/^[0-9a-f]{64}$/.test(env.PAIR_SHA256 || '')) return deny(503);
      const url = new URL(request.url);
      if (url.protocol !== 'https:' || url.hostname !== env.REMOTE_HOST) return deny();

      const origin = request.headers.get('Origin');
      const allowedOrigin = 'https://' + env.REMOTE_HOST;
      if (origin !== null && origin !== allowedOrigin) return deny();

      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return deny();

      const { pathname, searchParams } = url;
      const hasUpgrade = request.headers.has('Upgrade');

      if (PUBLIC_PWA_PATHS.has(pathname)) {
        if (hasUpgrade || (request.method !== 'GET' && request.method !== 'HEAD')) return deny(405);
        if (url.search) return deny(400);
        const target = 'http://' + env.REMOTE_HOST + pathname;
        return await servePublicPwa(env, target, pathname, request.method, ip);
      }

      const headers = new Headers();
      headers.set('CF-Connecting-IP', ip);
      if (origin === allowedOrigin) headers.set('Origin', origin);

      const target = 'http://' + env.REMOTE_HOST + pathname + url.search;
      if (pathname === '/ws' && request.method === 'GET' &&
          request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
        if (url.search) return deny(400);
        return acceptPhone(env, target, headers);
      }

      if (ALLOWED_API.get(pathname) !== request.method || hasUpgrade) return deny(404);

      if (pathname === '/api/files/download') {
        if ([...searchParams.keys()].length !== 1 || !searchParams.get('path')) return deny(400);
      } else if (pathname === '/api/files') {
        if (url.search) {
          const keys = [...searchParams.keys()];
          const folder = searchParams.get('folder') || '';
          if (keys.length !== 1 || !/^(shared|desktop|downloads|documents)$/.test(folder)) return deny(400);
        }
      } else if (url.search) {
        return deny(400);
      }

      if (!await valid(request.headers.get('X-Jasmine-Token'), env.PAIR_SHA256)) return deny();
      for (const name of ['X-Jasmine-Token', 'X-Jasmine-Device', 'X-Jasmine-Session']) {
        const value = request.headers.get(name);
        if (!value) return deny();
        headers.set(name, value);
      }

      if (request.method === 'POST') {
        if (pathname === '/api/files/upload') {
          headers.set('Content-Type', 'application/octet-stream');
          headers.set('X-File-Name', request.headers.get('X-File-Name') || '');
        } else {
          headers.set('Content-Type', 'application/json; charset=utf-8');
        }
      }

      const res = await env.JASMINE.fetch(target, {
        headers, method: request.method, body: request.body, redirect: 'manual'
      });
      if (res.status >= 300 && res.status < 400) return deny(502);
      const out = new Headers({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
      });
      out.set('Content-Type', res.headers.get('Content-Type') || 'application/octet-stream');
      if (pathname === '/api/files/download' && res.headers.has('Content-Disposition')) {
        out.set('Content-Disposition', res.headers.get('Content-Disposition'));
      }
      return new Response(res.body, { status: res.status, headers: out });
    } catch { return deny(502); }
  }
};
