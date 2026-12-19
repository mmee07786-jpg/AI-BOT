// دوال مساعدة | Helpers

// خطأ يظهر للمستخدم بلغة السيرفر | An error shown to the user in the server language
class UserError extends Error {
  constructor(key, vars = {}) {
    super(key);
    this.key = key;
    this.vars = vars;
  }
}

// يرجع رقم اللون، أو null إذا كان غير صالح | returns the color number, or null when invalid
function parseColor(input) {
  let s = String(input ?? '').trim().replace(/^#/, '').replace(/^0x/i, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(s)) return null;
  return parseInt(s, 16);
}

const colorToHex = (n) => '#' + Number(n).toString(16).padStart(6, '0').toUpperCase();

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function truncate(str, max) {
  const chars = Array.from(String(str ?? ''));
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
}

// "10m" "2h" "1d" "1h30m" "90" (دقائق | minutes) -> ms
function parseDuration(input) {
  const s = String(input ?? '').trim().toLowerCase();
  if (/^\d+$/.test(s)) return Number(s) * 60_000;
  if (!/^(\s*\d+\s*[wdhms])+\s*$/.test(s)) return null;
  const units = { s: 1e3, m: 60e3, h: 3600e3, d: 86400e3, w: 604800e3 };
  let total = 0;
  for (const [, n, u] of s.matchAll(/(\d+)\s*([wdhms])/g)) total += Number(n) * units[u];
  return total > 0 ? total : null;
}

function formatDuration(ms) {
  const parts = [];
  let s = Math.floor(ms / 1000);
  for (const [label, size] of [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]]) {
    const n = Math.floor(s / size);
    if (n) { parts.push(`${n}${label}`); s -= n * size; }
  }
  return parts.join(' ') || '0s';
}

// يقسّم أسطر إلى رسائل لا تتجاوز الحد | splits lines into messages under the limit
function chunkLines(lines, max = 3800, joiner = '\n') {
  const out = [];
  let cur = '';
  for (const line of lines) {
    if (cur && (cur + joiner + line).length > max) { out.push(cur); cur = line; }
    else cur = cur ? cur + joiner + line : line;
  }
  if (cur) out.push(cur);
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { UserError, parseColor, colorToHex, isHttpUrl, truncate, parseDuration, formatDuration, chunkLines, sleep };
