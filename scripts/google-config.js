'use strict';
// CI: writes src/google.config.json (gitignored) from the DROP_GOOGLE_CLIENT_ID and DROP_GOOGLE_CLIENT_SECRET
// secrets, so the built app can offer Sign in with Google. Without them it writes nothing and the app hides sign-in.
// Never prints the values.  node scripts/google-config.js
const fs = require('fs');
const path = require('path');
const id = (process.env.DROP_GOOGLE_CLIENT_ID || '').trim(), secret = (process.env.DROP_GOOGLE_CLIENT_SECRET || '').trim();
const file = path.join(__dirname, '..', 'src', 'google.config.json');
if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id)) {
  try { fs.unlinkSync(file); } catch {}
  console.log(id ? 'google-config: DROP_GOOGLE_CLIENT_ID does not look like a client ID; sign-in stays hidden' : 'google-config: no DROP_GOOGLE_CLIENT_ID; sign-in stays hidden');
  process.exit(0);
}
fs.writeFileSync(file, JSON.stringify({ clientId: id, clientSecret: secret }));
console.log('google-config: wrote src/google.config.json (sign-in on' + (secret ? ', with the client secret' : ', no client secret') + ')');
