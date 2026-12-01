const { webhookSecret } = require('./accounts');

try {
  process.loadEnvFile('.env.server.local');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

async function run() {
  const site = new URL(process.argv[2]);
  if (site.protocol !== 'https:' || site.username || site.password ||
      !process.env.TELEGRAM_BOT_TOKEN || !process.env.AUTH_SECRET) {
    throw new Error('Saytning HTTPS manzili, TELEGRAM_BOT_TOKEN va AUTH_SECRET kerak.');
  }
  const url = new URL('/api/telegram/webhook', site).href;
  const response = await fetch('https://api.telegram.org/bot' + process.env.TELEGRAM_BOT_TOKEN + '/setWebhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, secret_token: webhookSecret(), allowed_updates: ['message'] }),
    signal: AbortSignal.timeout(10000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error('Telegram webhookni qabul qilmadi (HTTP ' + response.status + ').');
  console.log('Telegram webhook ulandi: ' + url);
}

run().catch(error => {
  console.error('Webhook sozlanmadi:', error.message);
  process.exitCode = 1;
});
