const serverless = require('serverless-http');
const { createPool, createApp, prepareDatabase } = require('../../server');
const { proxyToTunnel } = require('../../server/tunnel-proxy');

let ready;

async function initialize() {
  const pool = createPool({ hosted: true });
  try {
    await prepareDatabase(pool);
    const { app } = createApp(pool, { hosted: true });
    return serverless(app, { binary: ['image/*'] });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

function apiPath(path) {
  return path?.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, '/api');
}

exports.handler = async (event, context) => {
  const request = {
    ...event,
    path: apiPath(event.path),
    requestPath: apiPath(event.requestPath),
    rawPath: apiPath(event.rawPath),
  };
  if (process.env.KIDCL_TUNNEL_ORIGIN) return proxyToTunnel(request);
  context.callbackWaitsForEmptyEventLoop = false;
  ready ||= initialize().catch(error => {
    ready = undefined;
    throw error;
  });
  try {
    const handler = await ready;
    return await handler(request, context);
  } catch (error) {
    console.error('KIDCL Netlify API:', error.code || error.message);
    return {
      statusCode: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: 'KIDCL xizmati hozircha mavjud emas.' }),
    };
  }
};
