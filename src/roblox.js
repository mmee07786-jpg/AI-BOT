// التعامل مع واجهة روبلوكس العامة | Roblox public API helper
const crypto = require('crypto');
const { sleep } = require('./utils');

const BASE = 'https://users.roblox.com';

async function rfetch(url, options = {}, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 10_000);
    try {
      const res = await fetch(url, {
        ...options,
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(options.headers || {}) },
      });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      await sleep(700);
    } finally {
      clearTimeout(timeout);
    }
  }
}

// يبحث عن مستخدم باليوزر | find a user by username -> {id, name, displayName} | null
async function findUserByName(username) {
  const res = await rfetch(`${BASE}/v1/usernames/users`, {
    method: 'POST',
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  });
  if (!res.ok) throw new Error(`Roblox usernames API ${res.status}`);
  const json = await res.json();
  const u = json?.data?.[0];
  return u ? { id: u.id, name: u.name, displayName: u.displayName } : null;
}

// يجيب بيانات الحساب مع الوصف (البايو) | get account info incl. bio
// الـ ?t= لتجاوز الكاش | cache-buster
async function getUser(id) {
  const res = await rfetch(`${BASE}/v1/users/${id}?t=${Date.now()}`, {
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Roblox users API ${res.status}`);
  const u = await res.json();
  return { id: u.id, name: u.name, displayName: u.displayName, description: u.description || '' };
}

const WORDS = [
  'apple', 'river', 'tiger', 'moon', 'cloud', 'stone', 'flame', 'ocean', 'eagle', 'storm',
  'forest', 'silver', 'golden', 'shadow', 'thunder', 'crystal', 'falcon', 'meadow', 'rocket', 'planet',
  'island', 'dragon', 'castle', 'garden', 'harbor', 'jungle', 'lantern', 'mountain', 'orange', 'pepper',
  'rabbit', 'sunset', 'turtle', 'violet', 'winter', 'yellow', 'zebra', 'anchor', 'bridge', 'candle',
  'desert', 'ember', 'feather', 'glacier', 'hammer', 'iron', 'jasmine', 'kettle', 'lemon', 'marble',
  'noodle', 'olive', 'pillow', 'quartz', 'ribbon', 'spiral', 'tunnel', 'umbrella', 'velvet', 'walnut',
];

// كود من 5 كلمات (الكلمات العادية ما يفلترها روبلوكس) | 5-word code (plain words are not filtered by Roblox)
function generateCode() {
  const picked = [];
  while (picked.length < 5) {
    const w = WORDS[crypto.randomInt(WORDS.length)];
    if (!picked.includes(w)) picked.push(w);
  }
  return picked.join(' ');
}

const normalize = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// هل الكود موجود في البايو؟ (نفس الكود، بغض النظر عن الحروف الكبيرة والفواصل)
// is the exact code in the bio? (case/separator-insensitive)
function bioHasCode(bio, code) {
  return ` ${normalize(bio)} `.includes(` ${normalize(code)} `);
}

module.exports = { findUserByName, getUser, generateCode, bioHasCode };
