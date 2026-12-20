import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DIST_DIR = resolve(ROOT_DIR, 'dist');
const DEFAULT_SERVER_BUNDLE = resolve(ROOT_DIR, 'dist-server', 'worker', 'index.js');
const MAX_API_BODY_BYTES = 5 * 1024 * 1024;
const HOP_BY_HOP_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host',
]);

const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function isValidPublicSupabaseKey(key, projectRef) {
  if (typeof key !== 'string' || key.length < 20) return false;
  if (/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key)) return true;
  const segments = key.split('.');
  if (segments.length !== 3 || segments.some((segment) => !segment)) return false;
  try {
    const header = JSON.parse(Buffer.from(segments[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf8'));
    return header?.alg === 'HS256' &&
      payload?.iss === 'supabase' &&
      payload?.ref === projectRef &&
      payload?.role === 'anon' &&
      Number.isFinite(payload?.iat) &&
      Number.isFinite(payload?.exp) &&
      payload.exp > payload.iat;
  } catch {
    return false;
  }
}

/** Only browser-safe Supabase project information is returned. */
export function buildRuntimeConfigScript(env = process.env) {
  const configuredUrl = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim();
  const configuredKey = String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  let supabaseUrl = '';
  let supabaseAnonKey = '';
  try {
    const parsed = new URL(configuredUrl);
    const match = /^([a-z0-9]{20})\.supabase\.co$/i.exec(parsed.hostname);
    const validUrl = parsed.protocol === 'https:' && match &&
      parsed.pathname === '/' && !parsed.search && !parsed.hash;
    if (validUrl && isValidPublicSupabaseKey(configuredKey, match[1])) {
      supabaseUrl = parsed.origin;
      supabaseAnonKey = configuredKey;
    }
  } catch {
    // Missing or invalid public settings keep browser authentication disabled.
  }
  const payload = JSON.stringify({ supabaseUrl, supabaseAnonKey })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return 'globalThis.__COPILOTO_RUNTIME_CONFIG__ = Object.freeze(' + payload + ');\n';
}

function securityHeaders(response, incomingHeaders) {
  const headers = new Headers(response.headers);
  const defaults = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'X-XSS-Protection': '1; mode=block',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)',
    'Content-Security-Policy-Report-Only': "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self' https://accounts.google.com; script-src 'self' https://accounts.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob:; connect-src 'self' https://*.supabase.co wss://*.supabase.co; frame-src 'self' https://accounts.google.com; worker-src 'self' blob:",
  };
  for (const [name, value] of Object.entries(defaults)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const forwardedProto = String(incomingHeaders['x-forwarded-proto'] || '')
    .split(',')[0].trim().toLowerCase();
  if (forwardedProto === 'https' && !headers.has('Strict-Transport-Security')) {
    headers.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function contentTypeFor(filePath) {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function cachePolicy(filePath) {
  const extension = extname(filePath).toLowerCase();
  const basename = filePath.split(/[\\/]/).pop() || '';
  if (basename === 'index.html' || extension === '.html') {
    return 'no-store, no-cache, must-revalidate, max-age=0';
  }
  if (/[.-][A-Za-z0-9_-]{8,}\./.test(basename)) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=300';
}

function parseByteRange(header, size) {
  if (typeof header !== 'string' || !header.startsWith('bytes=')) return null;
  if (header.includes(',')) return { invalid: true };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return { invalid: true };
  let start;
  let end;
  if (!match[1]) {
    const suffixLength = Number(match[2]);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { invalid: true };
    start = Math.max(0, size - suffixLength);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || start >= size || end < start) return { invalid: true };
  return { start, end: Math.min(end, size - 1) };
}

async function serveStaticAsset(request, distDir, env) {
  const url = new URL(request.url);
  if (url.pathname === '/runtime-config.js') {
    return new Response(buildRuntimeConfigScript(env), {
      status: 200,
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return Response.json({ ok: false, error: 'Method Not Allowed' }, {
      status: 405, headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
    });
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
  if (decodedPath.includes('\0') || decodedPath.includes('\\')) {
    return new Response('Bad Request', { status: 400 });
  }

  const normalizedPath = decodedPath === '/' ? '/index.html' : decodedPath;
  const distRoot = resolve(distDir);
  const filePath = resolve(distRoot, '.' + normalizedPath);
  if (filePath !== distRoot && !filePath.startsWith(distRoot + sep)) {
    return new Response('Forbidden', { status: 403 });
  }

  let selectedPath = filePath;
  let fileInfo;
  try {
    fileInfo = await stat(selectedPath);
    if (fileInfo.isDirectory()) {
      selectedPath = resolve(selectedPath, 'index.html');
      fileInfo = await stat(selectedPath);
    }
    if (!fileInfo.isFile()) throw new Error('Not a file');
  } catch {
    if (extname(normalizedPath)) {
      return Response.json({ ok: false, error: 'Not Found' }, {
        status: 404, headers: { 'Cache-Control': 'no-store' },
      });
    }
    selectedPath = resolve(distRoot, 'index.html');
    try {
      fileInfo = await stat(selectedPath);
      if (!fileInfo.isFile()) throw new Error('Missing SPA entry point');
    } catch {
      return Response.json({ ok: false, error: 'Static application build is unavailable.' }, {
        status: 503, headers: { 'Cache-Control': 'no-store' },
      });
    }
  }

  const headers = new Headers({
    'Content-Type': contentTypeFor(selectedPath),
    'Content-Length': String(fileInfo.size),
    'Cache-Control': cachePolicy(selectedPath),
    'Accept-Ranges': 'bytes',
  });
  const range = parseByteRange(request.headers.get('range'), fileInfo.size);
  if (range?.invalid) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': 'bytes */' + fileInfo.size, 'Cache-Control': 'no-store' },
    });
  }
  if (range) {
    const length = range.end - range.start + 1;
    headers.set('Content-Length', String(length));
    headers.set('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + fileInfo.size);
    const body = request.method === 'HEAD' ? null :
      Readable.toWeb(createReadStream(selectedPath, { start: range.start, end: range.end }));
    return new Response(body, { status: 206, headers });
  }
  const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(selectedPath));
  return new Response(body, { status: 200, headers });
}

async function readRequestBody(incoming) {
  const declaredLength = Number(incoming.headers['content-length'] || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_API_BODY_BYTES) {
    const error = new Error('PAYLOAD_TOO_LARGE');
    error.statusCode = 413;
    throw error;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of incoming) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_API_BODY_BYTES) {
      const error = new Error('PAYLOAD_TOO_LARGE');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, total);
}

function buildFetchHeaders(incomingHeaders) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incomingHeaders)) {
    if (value === undefined || HOP_BY_HOP_HEADERS.has(name.toLowerCase())) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
  }
  return headers;
}

async function toFetchRequest(incoming) {
  const method = String(incoming.method || 'GET').toUpperCase();
  const url = new URL(incoming.url || '/', 'http://cloudrun.internal');
  const headers = buildFetchHeaders(incoming.headers || {});
  const init = { method, headers };
  if (method !== 'GET' && method !== 'HEAD') {
    const body = await readRequestBody(incoming);
    if (body.length > 0) init.body = body;
  }
  return new Request(url, init);
}

async function sendWebResponse(webResponse, nodeResponse) {
  nodeResponse.statusCode = webResponse.status;
  for (const [name, value] of webResponse.headers.entries()) {
    nodeResponse.setHeader(name, value);
  }
  if (!webResponse.body) {
    nodeResponse.end();
    return;
  }
  await pipeline(Readable.fromWeb(webResponse.body), nodeResponse);
}

export function createCloudRunServer(options = {}) {
  const distDir = resolve(options.distDir || DEFAULT_DIST_DIR);
  const env = options.env || process.env;
  let workerPromise = null;
  const getWorker = async () => {
    if (options.worker) return options.worker;
    if (!workerPromise) {
      workerPromise = import(pathToFileURL(DEFAULT_SERVER_BUNDLE).href)
        .then((module) => module.default);
    }
    return workerPromise;
  };

  const server = createServer((incoming, outgoing) => {
    void (async () => {
      if (incoming.url === '/healthz' || incoming.url?.startsWith('/healthz?')) {
        const health = Response.json({
          ok: true, service: 'copiloto-financeiro', environment: 'cloud-run-poc',
        }, { headers: { 'Cache-Control': 'no-store' } });
        await sendWebResponse(securityHeaders(health, incoming.headers || {}), outgoing);
        return;
      }

      let request;
      try {
        request = await toFetchRequest(incoming);
      } catch (error) {
        const status = error?.statusCode === 413 ? 413 : 400;
        const response = Response.json({
          ok: false,
          error: status === 413 ? 'Solicitação excede o limite permitido.' : 'Requisição inválida.',
        }, { status, headers: { 'Cache-Control': 'no-store' } });
        await sendWebResponse(securityHeaders(response, incoming.headers || {}), outgoing);
        return;
      }

      try {
        const worker = await getWorker();
        // Preserve the Vercel rewrite used by the public legal-supplier endpoint.
        const routeUrl = new URL(request.url);
        if (routeUrl.pathname === '/api/legal/profile') {
          routeUrl.pathname = '/api/billing/status';
          routeUrl.searchParams.set('public', 'legal-profile');
          request = new Request(routeUrl, request);
        }
        const response = await worker.fetch(request, {
          ASSETS: { fetch: (assetRequest) => serveStaticAsset(assetRequest, distDir, env) },
        });
        await sendWebResponse(securityHeaders(response, incoming.headers || {}), outgoing);
      } catch (error) {
        console.error('Cloud Run request failed:', error instanceof Error ? error.message : 'unknown error');
        if (outgoing.headersSent) {
          outgoing.destroy();
          return;
        }
        const response = Response.json({
          ok: false, error: 'Serviço temporariamente indisponível.',
        }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
        await sendWebResponse(securityHeaders(response, incoming.headers || {}), outgoing);
      }
    })();
  });

  return server;
}

export function startCloudRunServer(options = {}) {
  const server = createCloudRunServer(options);
  const port = Number(options.port || process.env.PORT || 8080);
  const host = options.host || '0.0.0.0';
  server.listen(port, host, () => {
    console.info('Copiloto Financeiro Cloud Run POC listening on ' + host + ':' + port);
  });
  return server;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  startCloudRunServer();
}
