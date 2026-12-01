const { fork } = require('node:child_process');
const path = require('node:path');

const children = [
  fork(path.join(__dirname, 'index.js')),
  fork(require.resolve('react-scripts/scripts/start'), {
    env: { ...process.env, HOST: process.env.HOST || '127.0.0.1' },
  }),
];

function stop(code) {
  for (const child of children) child.kill();
  process.exitCode = code;
}

for (const child of children) {
  child.on('exit', code => stop(code ?? process.exitCode ?? 1));
  child.on('error', error => {
    console.error(error.message);
    stop(1);
  });
}
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
