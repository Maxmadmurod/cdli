const express = require('express');
const { randomBytes } = require('node:crypto');

async function prepareSeller(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_seller_listings (
      listing_id VARCHAR(16) PRIMARY KEY,
      seller_id INT UNSIGNED NOT NULL,
      description TEXT NOT NULL,
      photo_type VARCHAR(24) NOT NULL,
      photo MEDIUMBLOB NOT NULL,
      FOREIGN KEY (listing_id) REFERENCES kidcl_listings(id) ON DELETE CASCADE,
      FOREIGN KEY (seller_id) REFERENCES kidcl_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

function imageType(buffer) {
  if (buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

function sellerRoutes(app, pool, getUser) {
  app.get('/api/listings/:id/photo', async (request, response) => {
    const [[row]] = await pool.execute(
      'SELECT photo_type, photo FROM kidcl_seller_listings WHERE listing_id = ?', [request.params.id]);
    if (!row) return response.sendStatus(404);
    response.set('X-Content-Type-Options', 'nosniff').type(row.photo_type).send(row.photo);
  });

  app.post('/api/seller/listings', async (request, response, next) => {
    const user = await getUser(request);
    if (user?.role !== 'seller') return response.status(403).json({ error: 'E’lonni sotuvchi akkaunti joylay oladi.' });
    request.seller = user;
    next();
  }, express.json({ limit: '4mb' }), async (request, response) => {
    const { name, category, size, condition, description, price, photo } = request.body || {};
    const required = [[name, 120], [size, 40], [description, 2000]];
    if (!required.every(([value, max]) => typeof value === 'string' && value.trim() && value.trim().length <= max) ||
        !['Kiyim', 'Oyoq kiyim', 'Anjom'].includes(category) || !['Yaxshi', 'Qoniqarli', 'Yangi'].includes(condition) ||
        !Number.isSafeInteger(price) || price < 1 || price > 4294967295 || typeof photo !== 'string') {
      return response.status(400).json({ error: 'Buyum haqidagi ma’lumotlarni to‘ldiring.' });
    }
    const buffer = Buffer.from(photo, 'base64');
    const mime = imageType(buffer);
    if (!mime || buffer.length > 2 * 1024 * 1024) {
      return response.status(400).json({ error: '2 MB gacha JPG, PNG yoki WebP rasm tanlang.' });
    }

    const id = randomBytes(8).toString('hex').toUpperCase();
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(`
        INSERT INTO kidcl_listings (id, name, category, item_size, item_condition, price, color)
        VALUES (?, ?, ?, ?, ?, ?, 'uploaded')
      `, [id, name.trim(), category, size.trim(), condition, price]);
      await connection.execute(`
        INSERT INTO kidcl_seller_listings (listing_id, seller_id, description, photo_type, photo)
        VALUES (?, ?, ?, ?, ?)
      `, [id, request.seller.id, description.trim(), mime, buffer]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
    response.status(201).json({ id });
  });
}

module.exports = { prepareSeller, sellerRoutes };
