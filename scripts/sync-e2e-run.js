'use strict';
// The sync end-to-end test with a mocked Google (part of npm test): node scripts/sync-e2e-run.js
// Starts scripts/fake-google.js, then runs two "devices" (two profiles) in turn, each a real Drop main process:
//   A1 signs in, syncs first, and a change syncs by itself; B1 signs in, gets A's data, removes and adds things;
//   A2 restarts still signed in, gets B's changes, survives a write during its merge, and signs out (revoked);
//   B2 deletes the synced data from Drive. Never contacts Google. Log: /tmp/drop-sync-e2e.log
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const electron = require('electron');

(async () => {
  const fake = await require('./fake-google').start();
  const profs = { A: fs.mkdtempSync(path.join(os.tmpdir(), 'drop-sync-a-')), B: fs.mkdtempSync(path.join(os.tmpdir(), 'drop-sync-b-')) };
  const needX = process.platform === 'linux' && !process.env.DISPLAY;
  const log = path.join(os.tmpdir(), 'drop-sync-e2e.log'); fs.writeFileSync(log, '');
  let bad = 0;
  for (const phase of ['A1', 'B1', 'A2', 'B2']) {
    const env = { ...process.env, DROP_E2E_PHASE: phase, DROP_E2E_PROFILE: profs[phase[0]], DROP_GOOGLE_BASE: fake.base, DROP_GOOGLE_CLIENT_ID: 'test-client', DROP_GOOGLE_CLIENT_SECRET: 'test-secret' };
    const args = [path.join(__dirname, 'sync-e2e.js'), '--no-sandbox'];
    // spawnSync would block this process, and with it the fake Google: run the phase asynchronously
    const out = await new Promise((res) => {
      const p = needX ? spawn('xvfb-run', ['-a', electron, ...args], { env }) : spawn(electron, args, { env });
      let text = ''; p.stdout.on('data', d => { text += d; }); p.stderr.on('data', d => { fs.appendFileSync(log, d); });
      const kill = setTimeout(() => { text += '\nFAIL ' + phase + ': hung'; try { p.kill('SIGKILL'); } catch {} }, 120000);
      p.on('exit', (code) => { clearTimeout(kill); res({ text, code }); });
    });
    fs.appendFileSync(log, out.text);
    for (const line of out.text.split('\n')) if (/^(PASS|FAIL) /.test(line)) console.log(line);
    if (out.code !== 0 || /^FAIL /m.test(out.text) || !/^PASS /m.test(out.text)) bad++;
  }
  fake.srv.close();
  for (const p of Object.values(profs)) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} }
  console.log(bad ? `SYNC E2E FAIL; full log: ${log}` : 'SYNC E2E PASS');
  process.exit(bad ? 1 : 0);
})();
