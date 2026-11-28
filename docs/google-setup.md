# Setting up Sign in with Google (sync through your own Google Drive)

Drop's sync has no server. When someone signs in, Drop keeps one file, `drop-sync.json`, in the hidden app folder
(`appDataFolder`) of their own Google Drive. Only Drop can see that folder, and Drop cannot see anything else in their
Drive. For this to work, Google needs to know about Drop: you create one Google Cloud project with two OAuth clients
(one for the Mac and Windows app, one for the website) and put their IDs in GitHub secrets.

Until you do this, the Account and sync card is simply hidden, in the app and on the web. Nothing is broken.

## 1. Create the project

1. Go to https://console.cloud.google.com and sign in with the Google account that should own Drop.
2. At the top, click the project picker, then **New project**. Name it `Drop`. Click **Create**, then select it.
3. Open **APIs and Services**, **Library**. Search for **Google Drive API** and click **Enable**.

## 2. The consent screen (what people see when they sign in)

1. Open **Google Auth Platform** (in older consoles: **APIs and Services**, **OAuth consent screen**). Click **Get started**.
2. App name: `Drop`. User support email: your email. Click **Next**.
3. Audience: **External**. Click **Next**.
4. Contact email: your email. Click **Next**, agree, **Create**.
5. **Branding**: add the app logo (`build/icon.png`), home page `https://getlumen.info`, privacy policy
   `https://getlumen.info/#privacy` (or wherever the privacy text lives), and the authorised domain `getlumen.info`.
6. **Data access**, **Add or remove scopes**. Tick exactly these and nothing else:
   - `openid`
   - `.../auth/userinfo.email`
   - `.../auth/userinfo.profile`
   - `https://www.googleapis.com/auth/drive.appdata` (See, create and delete its own configuration data in your Google Drive)

   Save.
7. **Audience**: while the app is in **Testing**, only the test users you add here can sign in (up to 100). Add your
   own Google account to try it. When you are ready for everyone, click **Publish app**.
   - `drive.appdata` is a "sensitive" scope, not a "restricted" one, so publishing needs Google's verification of
     the consent screen (a short review of the privacy policy and the domain; usually a few days), but no security
     audit. Until it is verified, people see an "unverified app" warning and there is a 100-user cap.

## 3. The client for the Mac and Windows app

1. **Clients** (or **Credentials**), **Create client**.
2. Application type: **Desktop app**. Name: `Drop desktop`. Click **Create**.
3. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and the **Client secret**.
   Google treats a desktop app's secret as not confidential (it ships inside the app), but still keep it out of git.

Drop signs in with the system browser and a loopback address (`http://127.0.0.1:<any port>`), which desktop clients
allow by themselves: there are no redirect URIs to add.

## 4. The client for the website (drop.getlumen.info)

1. **Create client** again. Application type: **Web application**. Name: `Drop web`.
2. **Authorised JavaScript origins**: add `https://drop.getlumen.info`. (No redirect URIs are needed.)
3. Click **Create** and copy its **Client ID**. The web client has no secret that Drop uses.

## 5. Add the GitHub secrets

In https://github.com/mabdulhadi0208-afk/mabdulhadi0208-afk-cart, **Settings**, **Secrets and variables**,
**Actions**, **New repository secret**, add:

| Name | Value |
| --- | --- |
| `DROP_GOOGLE_CLIENT_ID` | the Desktop client ID |
| `DROP_GOOGLE_CLIENT_SECRET` | the Desktop client secret |
| `DROP_GOOGLE_WEB_CLIENT_ID` | the Web client ID |

The release workflow (`.github/workflows/build.yml`) runs `node scripts/google-config.js`, which writes the desktop
client into `src/google.config.json` (gitignored) before packaging. The next release then shows Sign in with Google.

For the website, build it with the web client ID in the environment:

```
DROP_GOOGLE_WEB_CLIENT_ID=<web client id> node scripts/web/build.js <site folder>
```

`scripts/web/build.js` puts the ID in `lib.js` and lets `https://accounts.google.com` through the page's CSP. Without
the variable the web build has no sign-in.

## 6. Trying it locally

Either set the env vars before `npm start`:

```
DROP_GOOGLE_CLIENT_ID=<desktop client id> DROP_GOOGLE_CLIENT_SECRET=<secret> npm start
```

or create `google.local.json` in the repo root (gitignored):

```json
{ "clientId": "<desktop client id>", "clientSecret": "<secret>" }
```

The tests never reach Google: `npm test` runs `scripts/sync-test.js` and `scripts/sync-e2e-run.js`, which point Drop
at a local fake Google (`scripts/fake-google.js`) through `DROP_GOOGLE_BASE`. The self test (the release gate)
never signs in.

## What is not built

Sign in with Apple is not built: it needs a paid Apple Developer account, and Apple gives apps no private storage
like Drive's app folder, so it would need a server of ours.
