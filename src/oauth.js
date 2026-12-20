// تسجيل الدخول بروبلوكس (OAuth 2.0) | Sign in with Roblox
// يشغّل سيرفر ويب صغير يستقبل رجوع المستخدم من روبلوكس | tiny web server for the Roblox redirect
const http = require('http');
const crypto = require('crypto');

const CLIENT_ID = process.env.ROBLOX_CLIENT_ID;
const CLIENT_SECRET = process.env.ROBLOX_CLIENT_SECRET;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
const PORT = Number(process.env.OAUTH_PORT || process.env.PORT || 3000);
const CALLBACK_PATH = '/oauth/callback';
// بدون PUBLIC_URL = الوضع اليدوي: العضو ينسخ رابط الرجوع ويلصقه بالديسكورد
// no PUBLIC_URL = manual mode: the member copies the redirect URL and pastes it in Discord
const MANUAL = !PUBLIC_URL;
const REDIRECT_URI = MANUAL ? `http://localhost${CALLBACK_PATH}` : `${PUBLIC_URL}${CALLBACK_PATH}`;
const STATE_TTL = 10 * 60_000; // 10 دقايق | 10 minutes
const API = 'https://apis.roblox.com/oauth/v1';

// خطأ نعرضه للمستخدم بصفحة الويب | error whose message is safe to show on the web page
class OAuthError extends Error {}

const states = new Map(); // state -> { ctx, expiresAt }
let loginHandler = null;  // async (ctx, user) => string
let server = null;

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of states) if (v.expiresAt < now) states.delete(k);
}, 60_000).unref();

function isConfigured() {
  return Boolean(CLIENT_ID && CLIENT_SECRET && (MANUAL || /^https?:\/\/[^/]+/.test(PUBLIC_URL)));
}

function onLogin(fn) { loginHandler = fn; }

// ---------- صفحة النتيجة | result page ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(res, status, ok, text) {
  const html = `<!doctype html><html lang="ar" dir="auto"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${ok ? '✅' : '❌'} Roblox</title>
<style>
:root{--bg:#f4f5f7;--card:#fff;--fg:#1b1d22;--ac:${ok ? '#1f9d55' : '#d64545'}}
@media(prefers-color-scheme:dark){:root{--bg:#111318;--card:#1b1e26;--fg:#eceef2}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}
.c{background:var(--card);border-radius:16px;padding:28px 24px;max-width:420px;width:calc(100% - 32px);text-align:center;box-shadow:0 8px 30px rgba(0,0,0,.15);border-top:5px solid var(--ac)}
.i{font-size:48px}p{line-height:1.8;white-space:pre-line;margin:12px 0 0}
</style></head><body><div class="c"><div class="i">${ok ? '✅' : '❌'}</div><p dir="auto">${esc(text)}</p></div></body></html>`;
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

// ---------- التبادل مع روبلوكس | talking to Roblox ----------
async function exchangeCode(code) {
  const tokRes = await fetch(`${API}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: 'authorization_code', code }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokRes.ok) throw new Error(`Roblox token ${tokRes.status}: ${(await tokRes.text()).slice(0, 200)}`);
  const tok = await tokRes.json();

  const infoRes = await fetch(`${API}/userinfo`, {
    headers: { Authorization: `Bearer ${tok.access_token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!infoRes.ok) throw new Error(`Roblox userinfo ${infoRes.status}`);
  const info = await infoRes.json();
  if (!info.sub) throw new Error('Roblox userinfo without sub');

  // ما نحتاج التوكن بعد هيج، نلغيه | we don't need the token anymore, revoke it (best effort)
  if (tok.refresh_token) {
    fetch(`${API}/token/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: tok.refresh_token, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {});
  }

  const displayName = info.name || info.nickname || info.preferred_username || `User ${info.sub}`;
  return { id: Number(info.sub), username: info.preferred_username || displayName, displayName };
}

async function handleCallback(url, res) {
  const q = url.searchParams;
  const state = q.get('state');
  const entry = state ? states.get(state) : null;
  if (!entry || entry.expiresAt < Date.now()) {
    return page(res, 400, false, 'انتهت صلاحية الرابط. ارجع للديسكورد واضغط زر التوثيق من جديد.\nThis link expired. Go back to Discord and press Verify again.');
  }
  states.delete(state); // الرابط يشتغل مرة وحدة | one-time use

  if (q.get('error')) {
    return page(res, 400, false, 'تم إلغاء التوثيق أو ما وافقت على الطلب.\nVerification was cancelled or not approved.');
  }
  const code = q.get('code');
  if (!code) return page(res, 400, false, 'Missing code.');

  try {
    const user = await exchangeCode(code);
    const text = await loginHandler(entry.ctx, user);
    return page(res, 200, true, text);
  } catch (err) {
    if (err instanceof OAuthError) return page(res, 400, false, err.message);
    console.error('[oauth] callback failed:', err.message);
    return page(res, 500, false, 'صار خطأ أثناء التوثيق، جرّب مرة ثانية.\nSomething went wrong, please try again.');
  }
}

// ---------- السيرفر | server ----------
function ensureServer() {
  if (server) return;
  server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { res.writeHead(400); return res.end(); }
    if (req.method === 'GET' && url.pathname === CALLBACK_PATH) return handleCallback(url, res);
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end('ok');
    }
    res.writeHead(404);
    res.end();
  });
  server.on('error', (err) => {
    console.error(`[oauth] web server error on port ${PORT}: ${err.message}`);
    server = null;
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[oauth] listening on port ${PORT} | Redirect URL to put in Roblox: ${REDIRECT_URI}`);
  });
}

// ينشئ رابط تسجيل الدخول لعضو | build the sign-in link for one member
function createLoginUrl(ctx) {
  if (!MANUAL) ensureServer();
  for (const [k, v] of states) if (v.ctx.guildId === ctx.guildId && v.ctx.userId === ctx.userId) states.delete(k);
  const state = crypto.randomBytes(24).toString('base64url');
  states.set(state, { ctx, expiresAt: Date.now() + STATE_TTL });
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    scope: 'openid profile',
    response_type: 'code',
    state,
  });
  return `${API}/authorize?${params}`;
}

// ---------- الوضع اليدوي | manual mode ----------
// العضو يلصق رابط الرجوع (فيه code=...) بنافذة بالديسكورد | the member pastes the redirect URL (has code=...)
async function completeManual(guildId, userId, pasted) {
  let found = null;
  for (const [k, v] of states) {
    if (v.ctx.guildId === guildId && v.ctx.userId === userId && v.expiresAt > Date.now()) found = [k, v];
  }
  if (!found) throw new OAuthError('انتهت صلاحية المحاولة. اضغط زر التوثيق من جديد.\nThis attempt expired. Press Verify again.');
  const [state, entry] = found;

  const text = String(pasted).trim();
  let code = null;
  let pastedState = null;
  let denied = false;
  try {
    const u = new URL(text);
    code = u.searchParams.get('code');
    pastedState = u.searchParams.get('state');
    denied = Boolean(u.searchParams.get('error'));
  } catch {}
  if (denied) throw new OAuthError('تم إلغاء التوثيق أو ما وافقت على الطلب.\nVerification was cancelled or not approved.');
  if (!code) {
    const m = text.match(/[?&]code=([^&\s]+)/);
    if (m) code = decodeURIComponent(m[1]);
    else if (/^[\w.~-]{20,}$/.test(text)) code = text; // الكود لحاله | the bare code
  }
  if (!code) throw new OAuthError('ما لكيت الكود بالرابط. انسخ الرابط كامل من شريط العنوان (فيه code=).\nNo code found. Copy the full link from the address bar (it contains code=).');
  if (pastedState && pastedState !== state) throw new OAuthError('هذا الرابط من محاولة قديمة. اضغط زر التوثيق من جديد.\nThis link is from an old attempt. Press Verify again.');

  states.delete(state);
  let user;
  try {
    user = await exchangeCode(code);
  } catch (err) {
    console.error('[oauth] manual exchange failed:', err.message);
    throw new OAuthError('الكود انتهت صلاحيته (دقيقة وحدة بس) أو انستخدم. اضغط توثيق وجرّب من جديد ولصق الرابط بسرعة.\nThe code expired (1 minute only) or was already used. Press Verify and paste the link faster.');
  }
  return loginHandler(entry.ctx, user);
}

module.exports = { isConfigured, isManual: () => MANUAL, onLogin, createLoginUrl, completeManual, OAuthError, REDIRECT_URI };
