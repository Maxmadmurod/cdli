const http = require('node:http');

module.exports = function setupProxy(app) {
  app.use('/api', (request, response) => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(request.hostname)) {
      return response.status(403).json({ error: 'API faqat mahalliy manzilda ishlaydi.' });
    }

    const upstream = http.request({
      hostname: '127.0.0.1',
      port: 3101,
      method: request.method,
      path: request.originalUrl,
      headers: request.headers,
    }, result => {
      response.writeHead(result.statusCode, result.headers);
      result.on('error', () => response.destroy());
      result.pipe(response);
    });

    upstream.on('error', () => {
      if (!response.headersSent && !response.destroyed) {
        response.status(502).json({ error: 'KIDCL serveriga ulanib bo‘lmadi.' });
      } else {
        response.destroy();
      }
    });
    upstream.setTimeout(15000, () => upstream.destroy());
    response.on('close', () => upstream.destroy());
    request.pipe(upstream);
  });
};
