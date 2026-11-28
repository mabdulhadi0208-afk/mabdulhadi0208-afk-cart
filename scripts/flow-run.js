'use strict';
// node scripts/flow-run.js: the flow-hover contrast check (scripts/flow.js) in Electron, light then dark, under
// xvfb-run on Linux without a display. Passes only when both themes print FLOW PASS.
const { spawnSync } = require('child_process');
const path = require('path');
const electron = require('electron');
const args = [path.join(__dirname, 'flow.js'), '--no-sandbox'];
const needX = process.platform === 'linux' && !process.env.DISPLAY;
let ok = true;
for (const theme of ['light', 'dark']) {
  const env = { ...process.env, DROP_THEME: theme };
  const o = { env, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 240000 };
  const r = needX ? spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1920x1200x24', electron, ...args], o) : spawnSync(electron, args, o);
  // the check writes its lines to a log file too (stdout can be cut short when Electron exits)
  let out = String(r.stdout || ''); try { out = require('fs').readFileSync('/tmp/drop-flow-' + theme + '.log', 'utf8'); } catch {}
  try { require('fs').unlinkSync('/tmp/drop-flow-' + theme + '.log'); } catch {}
  for (const line of out.split('\n')) if (/^(PASS|FAIL|FLOW)/.test(line)) console.log(line);
  if (!/FLOW PASS/.test(out)) { ok = false; if (!/FLOW FAIL/.test(out)) console.log('FAIL ' + theme + ': the check did not finish (exit ' + r.status + ')'); }
}
console.log(ok ? 'FLOW ALL PASS' : 'FLOW FAILED');
process.exit(ok ? 0 : 1);
