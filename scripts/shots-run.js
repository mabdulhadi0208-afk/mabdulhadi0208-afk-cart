'use strict';
// node scripts/shots-run.js [outDir]: runs scripts/shots.js in Electron (under xvfb-run on Linux without a display).
const { spawnSync } = require('child_process');
const path = require('path');
const electron = require('electron');
const env = { ...process.env, DROP_SHOTS: process.argv[2] || process.env.DROP_SHOTS || '/tmp/drop-shots' };
const args = [path.join(__dirname, 'shots.js'), '--no-sandbox'];
const needX = process.platform === 'linux' && !process.env.DISPLAY;
let status = 0;
for (const theme of ['light', 'dark']) {
  env.DROP_THEME = theme;
  const r = needX ? spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1200x24', electron, ...args], { env, stdio: 'inherit' }) : spawnSync(electron, args, { env, stdio: 'inherit' });
  status = status || r.status || 0;
}
process.exit(status);
