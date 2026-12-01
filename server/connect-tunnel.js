const { existsSync, readFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { parseEnv } = require('node:util');

const root = path.join(__dirname, '..');
const configPath = path.join(root, '.env.server.local');
const config = existsSync(configPath) ? parseEnv(readFileSync(configPath, 'utf8')) : {};
const token = process.env.CLOUDFLARE_TUNNEL_TOKEN || config.CLOUDFLARE_TUNNEL_TOKEN;
if (!token) {
  console.error('CLOUDFLARE_TUNNEL_TOKEN qiymatini .env.server.local fayliga kiriting.');
  process.exitCode = 1;
} else {
  const local = path.join(root, '.tools', process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared');
  const child = spawn(existsSync(local) ? local : 'cloudflared', ['tunnel', 'run'], {
    env: { ...process.env, TUNNEL_TOKEN: token },
    stdio: 'inherit',
  });
  child.on('error', () => {
    console.error('cloudflared topilmadi yoki ishga tushmadi.');
    process.exitCode = 1;
  });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
