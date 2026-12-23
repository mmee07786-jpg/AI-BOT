// src/store.js — تخزين JSON بسيط داخل مجلد data + تقسيم النصوص الطويلة
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '../data');

function store(name) {
  const file = path.join(DIR, `${name}.json`);
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') {
      console.error(`[store] ${name}.json تالف، تم حفظ نسخة منه:`, e.message);
      fs.copyFileSync(file, `${file}.broken`);
    }
  }
  return {
    data,
    save() {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    },
  };
}

// يقسم النص الطويل حتى يقبله ديسكورد (يقص عند سطر جديد أو مسافة)
function split(text, size) {
  const out = [];
  let rest = String(text);
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut <= 0) cut = rest.lastIndexOf(' ', size);
    const hard = cut <= 0;
    if (hard) cut = size;
    out.push(rest.slice(0, cut));
    rest = rest.slice(hard ? cut : cut + 1);
  }
  out.push(rest);
  return out.filter((p) => p.trim());
}

module.exports = { store, split };
