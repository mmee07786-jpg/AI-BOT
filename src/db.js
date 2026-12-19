// تخزين بسيط في ملف JSON (بدون مكتبات إضافية) | Simple JSON file storage (no native deps)
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DIR, 'db.json');

let data = { guilds: {}, links: {} };
let timer = null;

const isPlain = (v) => v && typeof v === 'object' && !Array.isArray(v);

function load() {
  fs.mkdirSync(DIR, { recursive: true });
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    data = { guilds: parsed.guilds || {}, links: parsed.links || {} };
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // ملف تالف: نحفظ نسخة ونبدأ من جديد | corrupt file: keep a copy and start fresh
      try { fs.renameSync(FILE, path.join(DIR, `db.corrupt-${Date.now()}.json`)); } catch {}
      console.error('⚠️ db.json corrupt, started a new one:', err.message);
    }
  }
}

function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

// حفظ متأخر قليلاً لتقليل الكتابة | debounced save
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    try { flush(); } catch (err) { console.error('Failed to save db:', err); }
  }, 300);
}

function fill(target, defaults) {
  for (const [k, v] of Object.entries(defaults)) {
    if (target[k] === undefined) target[k] = structuredClone(v);
    else if (isPlain(v) && isPlain(target[k]) && Object.keys(v).length) fill(target[k], v);
  }
  return target;
}

const GUILD_DEFAULTS = {
  language: 'both', // ar | en | both
  modlog: null,
  verify: {
    channelId: null,
    messageId: null,
    verifiedRole: null,
    unverifiedRole: null,
    logChannel: null,
    nicknameFormat: '{display} ({username})',
    changeNickname: true,
    allowDuplicate: false,
    codeMinutes: 10,
    panel: { title: null, description: null, color: null, image: null, thumbnail: null },
  },
  autoroles: { members: [], bots: [] },
  tops: {},
};

function getGuild(id) {
  if (!data.guilds[id]) data.guilds[id] = {};
  return fill(data.guilds[id], GUILD_DEFAULTS);
}

function getLinks(guildId) {
  if (!data.links[guildId]) data.links[guildId] = {};
  return data.links[guildId];
}

load();
process.on('exit', () => { try { flush(); } catch {} });
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { try { flush(); } catch {} process.exit(0); });
}

module.exports = { getGuild, getLinks, save, flush };
