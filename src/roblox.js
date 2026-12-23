// Roblox public API helper
const { sleep } = require('./utils');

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

async function findUserByName(username) {
  const res = await rfetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  });
  if (!res.ok) throw new Error(`Roblox usernames API ${res.status}`);
  const u = (await res.json())?.data?.[0];
  return u ? { id: u.id, name: u.name, displayName: u.displayName } : null;
}

async function getUser(id) {
  const res = await rfetch(`https://users.roblox.com/v1/users/${id}`);
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Roblox users API ${res.status}`);
  const u = await res.json();
  return { id: u.id, name: u.name, displayName: u.displayName };
}

// صورة السكن كاملة، ترجع null إذا ما جهزت
async function getAvatar(id) {
  try {
    const res = await rfetch(`https://thumbnails.roblox.com/v1/users/avatar?userIds=${id}&size=420x420&format=Png&isCircular=false`);
    if (!res.ok) return null;
    return (await res.json())?.data?.[0]?.imageUrl || null;
  } catch { return null; }
}

module.exports = { findUserByName, getUser, getAvatar };
