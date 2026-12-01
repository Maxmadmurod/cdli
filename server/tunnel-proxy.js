const { isIP } = require('node:net');

const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const errorResponse = (statusCode, error) => ({ statusCode, headers: jsonHeaders, body: JSON.stringify({ error }) });

function originFrom(value) {
  const origin = new URL(value);
  if (origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('KIDCL tunnel origin must be an HTTPS origin');
  }
  return origin;
}

async function proxyToTunnel(event) {
  try {
    const secret = process.env.KIDCL_PROXY_SECRET;
    if (!/^[a-f0-9]{64}$/i.test(secret || '')) throw new Error('KIDCL proxy secret is missing');
    const path = event.requestPath || event.path || event.rawPath || '';
    if (!path.startsWith('/api/')) return errorResponse(404, 'Bu API manzili topilmadi.');
    const target = originFrom(process.env.KIDCL_TUNNEL_ORIGIN);
    target.pathname = path;
    if (!target.pathname.startsWith('/api/')) return errorResponse(404, 'Bu API manzili topilmadi.');
    if (event.rawQueryString) target.search = event.rawQueryString;
    else if (event.multiValueQueryStringParameters) {
      for (const [name, values] of Object.entries(event.multiValueQueryStringParameters)) {
        for (const value of values) target.searchParams.append(name, value);
      }
    } else if (event.queryStringParameters) {
      target.search = new URLSearchParams(event.queryStringParameters);
    }

    const method = event.httpMethod || event.requestContext?.http?.method || 'GET';
    const headers = new Headers({ 'X-KIDCL-Proxy-Secret': secret });
    const incoming = new Headers(event.headers || {});
    for (const name of ['accept', 'content-type', 'cookie', 'x-telegram-bot-api-secret-token']) {
      if (incoming.has(name)) headers.set(name, incoming.get(name));
    }
    if (!headers.has('cookie') && event.cookies?.length) headers.set('cookie', event.cookies.join('; '));
    const ip = incoming.get('x-nf-client-connection-ip') ||
      event.requestContext?.identity?.sourceIp || event.requestContext?.http?.sourceIp || '';
    if (isIP(ip)) headers.set('X-KIDCL-Client-IP', ip);

    const upstream = await fetch(target, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' || event.body == null
        ? undefined
        : Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8'),
      redirect: 'manual',
      signal: AbortSignal.timeout(18000),
    });
    const type = upstream.headers.get('content-type') || 'application/octet-stream';
    if (upstream.status >= 500 || (upstream.status >= 300 && upstream.status < 400) ||
        /text\/html/i.test(type)) {
      return errorResponse(502, 'Mahalliy KIDCL serveri javob bermadi.');
    }

    const binary = type.startsWith('image/');
    const cookies = upstream.headers.getSetCookie();
    const headersOut = {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    };
    return {
      statusCode: upstream.status,
      headers: headersOut,
      ...(cookies.length ? { multiValueHeaders: { 'Set-Cookie': cookies } } : {}),
      body: binary ? Buffer.from(await upstream.arrayBuffer()).toString('base64') : await upstream.text(),
      isBase64Encoded: binary,
    };
  } catch (error) {
    console.error('KIDCL Tunnel:', error.name);
    return errorResponse(502, 'Mahalliy KIDCL serveriga ulanib bo‘lmadi.');
  }
}

module.exports = { originFrom, proxyToTunnel };
