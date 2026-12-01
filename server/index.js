const express = require('express');
const mysql = require('mysql2/promise');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const catalog = require('./catalog.json');
const { accounts, prepareAccounts } = require('./accounts');
const { prepareSeller, sellerRoutes } = require('./seller');
const { originFrom } = require('./tunnel-proxy');

function createPool({ hosted = false } = {}) {
  if (hosted && ['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].some(key => !process.env[key])) {
    throw new Error('Netlify uchun MySQL ulanish qiymatlari yetishmayapti.');
  }
  const ssl = (process.env.DB_SSL || (hosted ? 'true' : 'false')) === 'true';
  return mysql.createPool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'kiyimlar',
    ssl: ssl ? { rejectUnauthorized: true, ca: process.env.DB_SSL_CA } : undefined,
    charset: 'utf8mb4',
    connectionLimit: hosted ? 2 : 5,
    connectTimeout: 5000,
  });
}


async function prepareDatabase(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_listings (
      id VARCHAR(16) PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      category VARCHAR(40) NOT NULL,
      item_size VARCHAR(40) NOT NULL,
      item_condition VARCHAR(40) NOT NULL,
      price INT UNSIGNED NOT NULL,
      color VARCHAR(20) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_inquiries (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      listing_id VARCHAR(16) NOT NULL,
      buyer_name VARCHAR(120) NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT kidcl_inquiries_listing_fk
        FOREIGN KEY (listing_id) REFERENCES kidcl_listings(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const rows = catalog.map(({ id, name, type, size, condition, price, color }) =>
    [id, name, type, size, condition, price, color]);
  await pool.query(`
    INSERT INTO kidcl_listings (id, name, category, item_size, item_condition, price, color)
    VALUES ?
    ON DUPLICATE KEY UPDATE id = kidcl_listings.id
  `, [rows]);
  await prepareAccounts(pool);
  await prepareSeller(pool);
}

function createApp(pool, { hosted = false, tunnel = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (tunnel) {
    const value = process.env.KIDCL_PROXY_SECRET;
    if (!/^[a-f0-9]{64}$/i.test(value || '')) throw new Error('KIDCL_PROXY_SECRET 64 belgili hex qiymat bo‘lishi kerak.');
    const expected = Buffer.from(value);
    app.use('/api', (request, response, next) => {
      response.set('Cache-Control', 'no-store');
      const received = Buffer.from(request.get('X-KIDCL-Proxy-Secret') || '');
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        return response.status(403).json({ error: 'API manziliga to‘g‘ridan-to‘g‘ri kirib bo‘lmaydi.' });
      }
      const ip = request.get('X-KIDCL-Client-IP') || '';
      if (isIP(ip)) request.kidclClientIp = ip;
      next();
    });
  }
  app.use('/api/auth', express.json({ limit: '16kb' }));
  app.use('/api/telegram', express.json({ limit: '64kb' }));
  const auth = accounts(app, pool, { hosted: hosted || tunnel, polling: !hosted });
  sellerRoutes(app, pool, auth.getUser);
  app.use('/api', express.json({ limit: '16kb' }));

  app.get('/api/listings', async (_request, response) => {
    const [listings] = await pool.query(`
      SELECT l.id, l.name, l.category AS type, l.item_size AS size,
        l.item_condition AS \`condition\`, l.price, l.color, s.description,
        IF(s.listing_id IS NULL, NULL, CONCAT('/api/listings/', l.id, '/photo')) AS photoUrl
      FROM kidcl_listings l LEFT JOIN kidcl_seller_listings s ON l.id = s.listing_id
      ORDER BY (s.listing_id IS NOT NULL), l.id
    `);
    response.json(listings);
  });

  app.post('/api/inquiries', async (request, response) => {
    const user = await auth.getUser(request);
    if (!user) return response.status(401).json({ error: 'Murojaat yuborish uchun akkauntingizga kiring.' });
    const { listingId, message } = request.body ?? {};
    const buyer = `${user.firstName} ${user.lastName}`;
    const text = typeof message === 'string' ? message.trim() : '';
    if (typeof listingId !== 'string' || !listingId.trim() || listingId.length > 16 ||
        !text || text.length > 2000) {
      return response.status(400).json({ error: 'Buyum, ism va xabarni tekshiring.' });
    }

    const [result] = await pool.execute(`
      INSERT INTO kidcl_inquiries (listing_id, buyer_name, message)
      SELECT id, ?, ? FROM kidcl_listings WHERE id = ?
    `, [buyer, text, listingId]);

    if (!result.affectedRows) {
      return response.status(404).json({ error: 'Bu e’lon topilmadi.' });
    }
    response.status(201).json({ id: result.insertId, name: buyer, message: text });
  });

  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'Bu API manzili topilmadi.' });
  });
  if (!hosted && !tunnel) app.use(express.static(path.join(__dirname, '..', 'build')));
  app.use((error, _request, response, _next) => {
    if (error.status === 400 || error.status === 413) {
      return response.status(error.status).json({ error: 'So‘rov ma’lumotlari yaroqsiz.' });
    }
    console.error('KIDCL API:', error.code || error.message);
    response.status(500).json({ error: 'Ma’lumotlar bazasi bilan bog‘lanishda xato yuz berdi.' });
  });

  return { app, auth };
}

async function startLocal() {
  const configPath = path.join(__dirname, '..', '.env.server.local');
  try {
    process.loadEnvFile(configPath);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const tunnel = process.argv.includes('--tunnel');
  if (tunnel) {
    if (!['127.0.0.1', 'localhost', '::1'].includes(process.env.DB_HOST || '127.0.0.1')) {
      throw new Error('Tunnel rejimida DB_HOST mahalliy MySQL manzili bo‘lishi kerak.');
    }
    try {
      originFrom(process.env.KIDCL_PUBLIC_URL);
    } catch {
      throw new Error('KIDCL_PUBLIC_URL uchun Netlify saytining HTTPS manzilini kiriting.');
    }
  }
  const pool = createPool();

  async function fail(error) {
    console.error('KIDCL serveri ishga tushmadi:', error.code || error.message);
    await pool.end();
    process.exitCode = 1;
  }

  try {
    await prepareDatabase(pool);
    const { app, auth } = createApp(pool, { tunnel });
    const port = 3101;
    const server = app.listen(port, '127.0.0.1');
    server.on('error', fail);
    server.on('listening', () => {
      console.log('KIDCL: http://127.0.0.1:' + port + ' · MySQL ulandi' + (tunnel ? ' · Tunnel rejimi' : ''));
      void auth.startBot();
    });
  } catch (error) {
    await fail(error);
  }
}

if (require.main === module) {
  startLocal().catch(error => {
    console.error('KIDCL serveri ishga tushmadi:', error.code || error.message);
    process.exitCode = 1;
  });
}

module.exports = { createPool, prepareDatabase, createApp };
