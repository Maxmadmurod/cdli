const { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const cookie = { httpOnly: true, sameSite: 'lax', path: '/' };

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function phoneNumber(value) {
  let digits = text(value).replace(/[+\s()-]/g, '');
  if (/^\d{9}$/.test(digits)) digits = '998' + digits;
  return /^[1-9]\d{8,14}$/.test(digits) ? '+' + digits : '';
}

const tokenHash = token => createHash('sha256').update(token).digest('hex');
const codeId = phone => tokenHash('kidcl:phone:' + phone).slice(0, 32);
const codeHash = (id, code) => createHmac('sha256', process.env.AUTH_SECRET)
  .update(id + ':' + code).digest('hex');
const webhookSecret = () => createHmac('sha256', process.env.AUTH_SECRET)
  .update('kidcl:telegram:webhook').digest('hex');

async function prepareAccounts(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      first_name VARCHAR(60) NOT NULL,
      last_name VARCHAR(60) NOT NULL,
      phone VARCHAR(16) NOT NULL UNIQUE,
      role ENUM('buyer','seller') NOT NULL,
      password_hash VARCHAR(161) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_sessions (
      token_hash CHAR(64) PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      expires_at DATETIME NOT NULL,
      INDEX (expires_at),
      FOREIGN KEY (user_id) REFERENCES kidcl_users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS kidcl_codes (
      id CHAR(32) PRIMARY KEY,
      phone VARCHAR(16) NOT NULL,
      telegram_id BIGINT NULL,
      code_hash CHAR(64) NULL,
      attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
      sent_at DATETIME NULL,
      expires_at DATETIME NOT NULL,
      INDEX (expires_at),
      INDEX (telegram_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

function accounts(app, pool, { hosted = false, polling = !hosted } = {}) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  let botName;
  let pollingReady = false;
  let webhookReady = false;
  const requests = new Map();
  let nextCleanup = 0;

  async function telegram(method, data = {}, timeout = 8000) {
    const response = await fetch('https://api.telegram.org/bot' + botToken + '/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(timeout),
    });
    const body = await response.json();
    if (!response.ok || !body.ok) throw new Error('Telegram API ' + response.status);
    return body.result;
  }

  const send = (chat_id, message, reply_markup) => telegram('sendMessage', { chat_id, text: message, reply_markup });

  async function handleUpdate(message) {
    if (message?.chat?.type !== 'private' || !message.from) return;
    const chat = message.chat.id;
    if (/^\/start(?:@\w+)?(?:\s|$)/.test(message.text || '')) {
      await send(chat, 'KIDCL kodi uchun o‘z telefon raqamingizni ulashing.', {
        keyboard: [[{ text: 'Telefon raqamni ulashish', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      });
      return;
    }
    if (!message.contact) return;
    if (message.contact.user_id !== message.from.id) {
      await send(chat, 'Tugma orqali faqat o‘z telefon raqamingizni ulashing.');
      return;
    }
    const phone = phoneNumber(message.contact.phone_number);
    if (!phone) {
      await send(chat, 'Telefon raqamini o‘qib bo‘lmadi. /start orqali qayta ulashing.');
      return;
    }
    await pool.query('DELETE FROM kidcl_codes WHERE expires_at <= NOW()');
    const id = codeId(phone);
    const code = String(randomInt(0, 1000000)).padStart(6, '0');
    const hash = codeHash(id, code);
    await pool.execute(`
      INSERT INTO kidcl_codes (id, phone, telegram_id, code_hash, sent_at, expires_at)
      VALUES (?, ?, ?, ?, NOW(), NOW() + INTERVAL 5 MINUTE)
      ON DUPLICATE KEY UPDATE
        code_hash = IF(sent_at <= NOW() - INTERVAL 10 SECOND, ?, code_hash),
        attempts = IF(sent_at <= NOW() - INTERVAL 10 SECOND, 0, attempts),
        expires_at = IF(sent_at <= NOW() - INTERVAL 10 SECOND, NOW() + INTERVAL 5 MINUTE, expires_at),
        sent_at = IF(sent_at <= NOW() - INTERVAL 10 SECOND, NOW(), sent_at)
    `, [id, phone, message.from.id, hash, hash]);
    const [[stored]] = await pool.execute('SELECT code_hash FROM kidcl_codes WHERE id = ?', [id]);
    if (stored?.code_hash !== hash) return;
    try {
      await send(chat, 'KIDCL tasdiqlash kodi: ' + code + '. Kod 5 daqiqa amal qiladi.', { remove_keyboard: true });
    } catch (error) {
      await pool.execute('DELETE FROM kidcl_codes WHERE id = ? AND code_hash = ?', [id, hash]);
      throw error;
    }
  }

  async function startBot() {
    if (!polling || !botToken || !process.env.AUTH_SECRET) return;
    let offset;
    let checkWebhook = hosted;
    for (;;) {
      try {
        if (checkWebhook) {
          const { url } = await telegram('getWebhookInfo');
          if (url) {
            console.log('KIDCL Telegram: webhook faol');
            return;
          }
          checkWebhook = false;
        }
        if (!botName) {
          const bot = await telegram('getMe');
          botName = bot.username;
          if (!botName) throw new Error('Bot username unavailable');
          console.log('KIDCL Telegram: @' + botName);
        }
        const updates = await telegram('getUpdates', { offset, timeout: pollingReady ? 20 : 0, allowed_updates: ['message'] }, 26000);
        if (!pollingReady) console.log('KIDCL Telegram: bot xabarlarni qabul qilyapti');
        pollingReady = true;
        for (const update of updates) {
          try {
            await handleUpdate(update.message);
          } catch {
            console.error('KIDCL Telegram: xabarni qayta ishlashda xato.');
          }
          offset = update.update_id + 1;
        }
      } catch (error) {
        pollingReady = false;
        if (hosted && error.message === 'Telegram API 409') checkWebhook = true;
        console.error('KIDCL Telegram: ' + (error.message.startsWith('Telegram API ') ? error.message : 'ulanishda xato'));
        await delay(5000);
      }
    }
  }

  function limited(request, response, next) {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [key, record] of requests) if (record.until <= now) requests.delete(key);
      nextCleanup = now + 60000;
    }
    const key = (request.kidclClientIp || request.ip) + ':' + request.path;
    let record = requests.get(key);
    if (!record || record.until <= now) {
      record = { count: 0, until: now + 60000 };
      requests.set(key, record);
    }
    if (++record.count > 12) return response.status(429).json({ error: 'Biroz kutib, qayta urinib ko‘ring.' });
    next();
  }

  function sessionToken(request) {
    return /(?:^|;\s*)kidcl_session=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
  }

  async function getUser(request) {
    const token = sessionToken(request);
    if (!token) return null;
    const [[user]] = await pool.execute(`
      SELECT u.id, u.first_name AS firstName, u.last_name AS lastName, u.phone, u.role
      FROM kidcl_sessions s JOIN kidcl_users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > NOW()
    `, [tokenHash(token)]);
    return user || null;
  }

  app.get('/api/auth/session', async (request, response) => {
    response.set('Cache-Control', 'no-store').json({ user: await getUser(request) });
  });

  if (hosted) {
    app.post('/api/telegram/webhook', async (request, response) => {
      if (!process.env.AUTH_SECRET || !botToken) return response.sendStatus(503);
      const received = Buffer.from(request.get('X-Telegram-Bot-Api-Secret-Token') || '');
      const expected = Buffer.from(webhookSecret());
      if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
        return response.sendStatus(403);
      }
      await handleUpdate(request.body?.message);
      response.sendStatus(204);
    });
  }

  app.post('/api/auth/code', limited, async (request, response) => {
    if (hosted && !pollingReady && !webhookReady && botToken && process.env.AUTH_SECRET) {
      try {
        const bot = await telegram('getMe');
        const { url } = await telegram('getWebhookInfo');
        const publicUrl = process.env.KIDCL_PUBLIC_URL || process.env.URL;
        const expected = publicUrl && new URL('/api/telegram/webhook', publicUrl).href;
        if (url && (!expected || url === expected) && bot.username) {
          botName = bot.username;
          webhookReady = true;
        }
      } catch {
        console.error('KIDCL Telegram: webhook holatini tekshirib bo‘lmadi.');
      }
    }
    if (!pollingReady && !webhookReady) {
      return response.status(503).json({ error: 'Telegram bot bilan aloqa hozircha mavjud emas.' });
    }
    response.json({ botUrl: 'https://t.me/' + botName });
  });

  async function authenticate(request, response, register) {
    const { firstName, lastName, phone, role, code, challenge } = request.body || {};
    const first = text(firstName);
    const last = text(lastName);
    const number = phoneNumber(phone);
    if (!number || !/^\d{6}$/.test(text(code))) {
      return response.status(400).json({ error: 'Telefon raqami va Telegramdan kelgan 6 xonali kodni tekshiring.' });
    }
    if (register && (!first || first.length > 60 || !last || last.length > 60 || first.length + last.length > 119 ||
        !['buyer', 'seller'].includes(role))) {
      return response.status(400).json({ error: 'Ism, familiya va akkaunt turini tekshiring.' });
    }
    if (!process.env.AUTH_SECRET) return response.status(503).json({ error: 'Tasdiqlash xizmati mavjud emas.' });
    const id = /^[a-f0-9]{32}$/.test(text(challenge)) ? text(challenge) : codeId(number);
    const connection = await pool.getConnection();
    let user;
    let token;
    try {
      await connection.beginTransaction();
      const [[row]] = await connection.execute(`
        SELECT code_hash, attempts FROM kidcl_codes
        WHERE id = ? AND phone = ? AND expires_at > NOW() FOR UPDATE
      `, [id, number]);
      const valid = row?.code_hash && row.attempts < 5 &&
        timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(codeHash(id, text(code)), 'hex'));
      if (!valid) {
        if (row?.code_hash && row.attempts < 5) {
          await connection.execute('UPDATE kidcl_codes SET attempts = attempts + 1 WHERE id = ?', [id]);
        }
        await connection.commit();
        return response.status(400).json({ error: 'Kod noto‘g‘ri yoki muddati tugagan. Zarur bo‘lsa yangi kod oling.' });
      }
      [[user]] = await connection.execute(`
        SELECT id, first_name AS firstName, last_name AS lastName, phone, role
        FROM kidcl_users WHERE phone = ?
      `, [number]);
      if (register && user) {
        await connection.rollback();
        return response.status(409).json({ error: 'Bu raqam ro‘yxatdan o‘tgan. Shu kod bilan Kirish bo‘limidan foydalaning.' });
      }
      if (!register && !user) {
        await connection.rollback();
        return response.status(404).json({ error: 'Bu raqam ro‘yxatdan o‘tmagan. Shu kod bilan akkaunt yarating.' });
      }
      if (register) {
        // The legacy database column is required, but new accounts use Telegram codes only.
        const [result] = await connection.execute(`
          INSERT INTO kidcl_users (first_name, last_name, phone, role, password_hash) VALUES (?, ?, ?, ?, '')
        `, [first, last, number, role]);
        user = { id: result.insertId, firstName: first, lastName: last, phone: number, role };
      }
      token = randomBytes(32).toString('hex');
      await connection.execute('INSERT INTO kidcl_sessions VALUES (?, ?, NOW() + INTERVAL 7 DAY)', [tokenHash(token), user.id]);
      await connection.execute('DELETE FROM kidcl_codes WHERE id = ?', [id]);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return response.status(409).json({ error: 'Bu raqam ro‘yxatdan o‘tgan.' });
      throw error;
    } finally {
      connection.release();
    }
    response.cookie('kidcl_session', token, { ...cookie, secure: hosted || request.secure, maxAge: sessionAge });
    return response.status(register ? 201 : 200).json({ user });
  }

  app.post('/api/auth/register', limited, (request, response) => authenticate(request, response, true));
  app.post('/api/auth/login', limited, (request, response) => authenticate(request, response, false));

  app.post('/api/auth/logout', async (request, response) => {
    const token = sessionToken(request);
    if (token) await pool.execute('DELETE FROM kidcl_sessions WHERE token_hash = ?', [tokenHash(token)]);
    response.clearCookie('kidcl_session', { ...cookie, secure: hosted || request.secure }).status(204).end();
  });

  return { getUser, startBot };
}

module.exports = { accounts, prepareAccounts, webhookSecret };
