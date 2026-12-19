const UPSTREAM_TIMEOUT_MS = 20_000;

function sendJson(response, status, body) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(body));
}

function hasSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const requestHost = String(request.headers.host || '').trim().toLowerCase();
    return parsedOrigin.protocol === 'https:' && parsedOrigin.host.toLowerCase() === requestHost;
  } catch {
    return false;
  }
}

function parseBody(rawBody) {
  if (rawBody && typeof rawBody === 'object' && !Buffer.isBuffer(rawBody)) return rawBody;
  if (Buffer.isBuffer(rawBody)) rawBody = rawBody.toString('utf8');
  if (typeof rawBody !== 'string' || !rawBody.trim()) return null;
  try { return JSON.parse(rawBody); }
  catch { return null; }
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');

  if (!hasSameOrigin(request)) {
    return sendJson(response, 403, { error: { code: 'permission-denied', message: 'يُسمح بطلبات التطبيق من نفس النطاق فقط.' } });
  }
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: { code: 'method-not-allowed', message: 'استخدم POST.' } });
  }

  const authorization = String(request.headers.authorization || '').trim();
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return sendJson(response, 401, { error: { code: 'unauthenticated', message: 'تسجيل الدخول مطلوب.' } });
  }

  const body = parseBody(request.body);
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string') {
    return sendJson(response, 400, { error: { code: 'invalid-argument', message: 'الطلب غير صالح.' } });
  }

  const supabaseUrl = String(process.env.VITE_SUPABASE_URL || '').trim();
  const publishableKey = String(process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
  let upstreamUrl;
  try {
    const projectUrl = new URL(supabaseUrl);
    if (projectUrl.protocol !== 'https:' || !projectUrl.hostname.endsWith('.supabase.co')) throw new Error('Invalid Supabase URL');
    if (!publishableKey) throw new Error('Missing Supabase publishable key');
    upstreamUrl = new URL('/functions/v1/app-api', projectUrl).toString();
  } catch {
    return sendJson(response, 503, { error: { code: 'supabase/proxy-configuration-missing', message: 'إعدادات خدمة Supabase في المعاينة غير مكتملة.' } });
  }

  try {
    const upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        authorization,
        'content-type': 'application/json',
        accept: 'application/json',
        'x-client-info': 'anmessa-vercel-same-origin-proxy'
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS)
    });
    const responseBody = await upstream.text();
    response.statusCode = upstream.status;
    response.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.end(responseBody);
  } catch (error) {
    // Never log request bodies or authorization headers. The error name is sufficient
    // for Vercel's function logs while keeping user credentials out of logs.
    console.error('Supabase app-api proxy request failed:', error?.name || 'upstream-error');
    return sendJson(response, 502, { error: { code: 'supabase/proxy-upstream-unavailable', message: 'تعذر على خادم المعاينة الوصول إلى Supabase.' } });
  }
}
