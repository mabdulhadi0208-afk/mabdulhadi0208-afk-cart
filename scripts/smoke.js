'use strict';
// The Electron smoke test: runs the real app in self-test mode (src/selftest.js) with a fresh profile and no network
// fetches for logos, and passes when it logs SELFTEST PASS. On Linux without a display it runs under xvfb-run.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
const electron = require('electron'); // the path to the Electron binary when required from Node
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'drop-smoke-'));
const args = [root, '--no-sandbox', `--user-data-dir=${prof}`];
const env = { ...process.env, DROP_SELFTEST: '1', DROP_OFFLINE: '1', DROP_DEBUG: '1' };
const needX = process.platform === 'linux' && !process.env.DISPLAY;
const [cmd, argv] = needX ? ['xvfb-run', ['-a', electron, ...args]] : [electron, args];
const log = path.join(os.tmpdir(), 'drop-smoke.log');
const out = fs.createWriteStream(log);
const p = spawn(cmd, argv, { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let text = '';
const take = (d) => { text += d; out.write(d); const s = String(d); for (const line of s.split('\n')) if (/PASS|FAIL|SELFTEST|UNCAUGHT|UNHANDLED|renderer ERROR/.test(line)) console.log(line.replace(/^\[[^\]]+\] /, '')); };
p.stdout.on('data', take); p.stderr.on('data', (d) => out.write(d));
const kill = setTimeout(() => { console.log('FAIL smoke test hung'); try { process.kill(-p.pid, 'SIGKILL'); } catch {} }, 180000);
p.on('exit', (code) => {
  clearTimeout(kill);
  const ok = code === 0 && /SELFTEST PASS/.test(text) && !/UNCAUGHT|UNHANDLED|renderer ERROR/.test(text);
  console.log(ok ? 'SMOKE PASS' : `SMOKE FAIL (exit ${code}); full log: ${log}`);
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch {}
  process.exit(ok ? 0 : 1);
});
