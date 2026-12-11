const { spawn } = require('child_process');
const { existsSync } = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const services = [
  { name: '后端', file: path.join(root, 'server/index.js'), cwd: root },
  { name: '前端', file: path.join(root, 'client/node_modules/vite/bin/vite.js'), cwd: path.join(root, 'client') },
];
if (!existsSync(services[1].file) || !existsSync(path.join(root, 'server/node_modules/express'))) {
  console.error('请先运行 npm --prefix server ci 和 npm --prefix client ci。');
  process.exit(1);
}

const children = services.map(({ file, cwd }) =>
  spawn(process.execPath, [file], { cwd, stdio: 'inherit' }),
);
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  children.forEach((child) => child.kill());
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
children.forEach((child, index) => {
  child.on('error', (error) => {
    console.error(services[index].name + '启动失败', error.message);
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 1));
});
