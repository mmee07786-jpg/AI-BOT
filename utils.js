import { PermissionFlagsBits } from 'discord.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const clamp = (n, min, max) => Math.min(max, Math.max(min, Number(n) || 0));

export const norm = (s) => String(s ?? '').trim().toLowerCase();

export const extractId = (v) => String(v ?? '').match(/\d{17,20}/)?.[0] ?? null;

export const truncate = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

const PERM_MAP = new Map(Object.keys(PermissionFlagsBits).map((k) => [k.toLowerCase(), k]));

export function cleanPerms(list) {
  if (!Array.isArray(list)) return [];
  const out = new Set();
  for (const p of list) {
    const key = PERM_MAP.get(String(p).replace(/[\s_]/g, '').toLowerCase());
    if (key) out.add(key);
  }
  return [...out];
}

export function parseColor(c) {
  if (c == null) return undefined;
  if (typeof c === 'number') return c;
  const m = String(c).trim().replace('#', '');
  return /^[0-9a-f]{6}$/i.test(m) ? parseInt(m, 16) : undefined;
}

export function chunkText(text, max = 1900) {
  const out = [];
  let cur = '';
  for (const line of String(text).split('\n')) {
    if ((cur + '\n' + line).length > max) {
      if (cur) out.push(cur);
      cur = line;
      while (cur.length > max) {
        out.push(cur.slice(0, max));
        cur = cur.slice(max);
      }
    } else {
      cur = cur ? cur + '\n' + line : line;
    }
  }
  if (cur) out.push(cur);
  return out;
}
