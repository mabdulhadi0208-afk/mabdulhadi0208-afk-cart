'use strict';
// A local fake of the parts of Google that Drop's sync uses: the OAuth endpoints (it approves at once, and checks
// PKCE, the redirect and the scopes), userinfo, token revocation, and Drive v3's appDataFolder (list, read, create,
// update, delete, with versions). Used by scripts/sync-e2e-run.js and the screenshots; point Drop at it with
// DROP_GOOGLE_BASE and DROP_GOOGLE_CLIENT_ID=test-client. Test controls live under /__test/.
const http = require('http');
const crypto = require('crypto');

function start({ port = 0, user = { sub: '1001', name: 'Alex Rivera', email: 'alex.rivera@example.com' } } = {}) {
  const S = { codes: new Map(), refresh: new Map(), access: new Map(), revoked: new Set(), files: new Map(), next: 1, race: null, log: [], grantDrive: true };
  const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const tok = (p) => p + crypto.randomBytes(12).toString('hex');
  const json = (res, code, j) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  const body = (req) => new Promise(r => { let d = ''; req.on('data', c => { d += c; }); req.on('end', () => r(d)); });
  const authed = (req) => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); const a = m && S.access.get(m[1]); return a && a.exp > Date.now() && !S.revoked.has(a.refresh) ? a : null; };
  const meta = (f) => ({ id: f.id, name: f.name, version: String(f.version), modifiedTime: new Date(f.mtime).toISOString() });
  const avatar = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#2f5d8a"/><circle cx="48" cy="38" r="17" fill="#e9eef4"/><path d="M16 92c4-20 18-30 32-30s28 10 32 30z" fill="#e9eef4"/></svg>`;
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1'); const p = u.pathname;
    S.log.push(req.method + ' ' + p);
    try {
      // ---- OAuth
      if (p === '/o/oauth2/v2/auth') {
        const q = u.searchParams, redirect = q.get('redirect_uri') || '';
        if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(redirect) || q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge') || !q.get('state') || q.get('response_type') !== 'code') { res.writeHead(400); return res.end('bad request'); }
        const scopes = (q.get('scope') || '').split(' ');
        const code = tok('code-'); S.codes.set(code, { challenge: q.get('code_challenge'), redirect, client: q.get('client_id'), scope: scopes.filter(s => S.grantDrive || !/drive/.test(s)).join(' ') });
        res.writeHead(302, { Location: `${redirect}/?code=${code}&state=${encodeURIComponent(q.get('state'))}&scope=x` }); return res.end();
      }
      if (p === '/token' && req.method === 'POST') {
        const f = new URLSearchParams(await body(req));
        if (f.get('grant_type') === 'authorization_code') {
          const c = S.codes.get(f.get('code')); S.codes.delete(f.get('code'));
          if (!c || c.redirect !== f.get('redirect_uri') || c.client !== f.get('client_id') || b64u(crypto.createHash('sha256').update(f.get('code_verifier') || '').digest()) !== c.challenge) return json(res, 400, { error: 'invalid_grant' });
          const refresh = tok('1//r-'), access = tok('ya29.a-'); S.refresh.set(refresh, { scope: c.scope }); S.access.set(access, { refresh, exp: Date.now() + 3600e3 });
          return json(res, 200, { access_token: access, refresh_token: refresh, expires_in: 3599, scope: c.scope, token_type: 'Bearer' });
        }
        if (f.get('grant_type') === 'refresh_token') {
          const r = f.get('refresh_token'); if (!S.refresh.has(r) || S.revoked.has(r)) return json(res, 400, { error: 'invalid_grant' });
          const access = tok('ya29.a-'); S.access.set(access, { refresh: r, exp: Date.now() + 3600e3 });
          return json(res, 200, { access_token: access, expires_in: 3599, scope: S.refresh.get(r).scope, token_type: 'Bearer' });
        }
        return json(res, 400, { error: 'unsupported_grant_type' });
      }
      if (p === '/revoke' && req.method === 'POST') { const t = new URLSearchParams(await body(req)).get('token'); S.revoked.add(t); return json(res, 200, {}); }
      if (p === '/v1/userinfo') { if (!authed(req)) return json(res, 401, { error: 'unauthorized' }); return json(res, 200, { ...user, picture: `http://127.0.0.1:${srv.address().port}/avatar.svg`, email_verified: true }); }
      if (p === '/avatar.svg') { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(avatar); }
      // ---- test controls
      if (p === '/__test/state') return json(res, 200, { files: [...S.files.values()].map(f => ({ ...meta(f), doc: JSON.parse(f.content) })), revoked: S.revoked.size, refresh: S.refresh.size, log: S.log.slice(-200) });
      if (p === '/__test/race' && req.method === 'POST') { S.race = JSON.parse(await body(req)); return json(res, 200, {}); }
      if (p === '/__test/reset' && req.method === 'POST') { S.files.clear(); return json(res, 200, {}); }
      // ---- Drive v3, appDataFolder only
      const drive = /^\/(upload\/)?drive\/v3\/files(?:\/([^/]+))?$/.exec(p);
      if (drive) {
        if (!authed(req)) return json(res, 401, { error: { code: 401, message: 'Invalid Credentials' } });
        const id = drive[2] && decodeURIComponent(drive[2]);
        if (!drive[1] && !id && req.method === 'GET') {
          if (u.searchParams.get('spaces') !== 'appDataFolder') return json(res, 403, { error: { message: 'appDataFolder only' } });
          const m = /name='([^']+)'/.exec(u.searchParams.get('q') || '');
          return json(res, 200, { files: [...S.files.values()].filter(f => !m || f.name === m[1]).sort((a, b) => a.mtime - b.mtime).map(meta) });
        }
        if (drive[1] && !id && req.method === 'POST') {
          const raw = await body(req); const b = /boundary=([^;]+)/.exec(req.headers['content-type'] || ''); if (!b) return json(res, 400, {});
          const parts = raw.split('--' + b[1]).map(x => x.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '')).filter(Boolean);
          const md = JSON.parse(parts[0]); if (!(md.parents || []).includes('appDataFolder')) return json(res, 403, {});
          const f = { id: 'f' + S.next++, name: md.name, content: parts[1], version: 1, mtime: Date.now() }; JSON.parse(f.content); S.files.set(f.id, f);
          return json(res, 200, meta(f));
        }
        const f = id && S.files.get(id);
        if (!f) return json(res, 404, { error: { code: 404, message: 'File not found' } });
        if (!drive[1] && req.method === 'GET' && u.searchParams.get('alt') === 'media') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(f.content); }
        if (!drive[1] && req.method === 'GET') {
          // a race: another device writes between this device's read and its write
          if (S.race) { const d = JSON.parse(f.content); for (const [k, v] of Object.entries(S.race)) d[k] = { ...(d[k] || {}), ...v }; f.content = JSON.stringify(d); f.version++; f.mtime = Date.now(); S.race = null; }
          return json(res, 200, meta(f));
        }
        if (drive[1] && req.method === 'PATCH') { const c = await body(req); JSON.parse(c); f.content = c; f.version++; f.mtime = Date.now(); return json(res, 200, meta(f)); }
        if (!drive[1] && req.method === 'DELETE') { S.files.delete(id); res.writeHead(204); return res.end(); }
      }
      res.writeHead(404); res.end('not found');
    } catch (e) { json(res, 500, { error: String(e.message || e) }); }
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ srv, S, base: `http://127.0.0.1:${srv.address().port}` })));
}

module.exports = { start };
if (require.main === module) start({ port: +process.argv[2] || 0 }).then(({ base }) => console.log('fake google at ' + base));
