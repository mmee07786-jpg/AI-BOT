// src/commands/tickets.js — يربط نظام التذاكر (src/ticket-system.js) بالبوت
const fs = require('fs');
const path = require('path');
const { MessageFlags } = require('discord.js');

// إذا طفى البوت أثناء إغلاق تذكرة تبقى عالقة، فنفكها عند التشغيل
const FILE = path.join(__dirname, '../../ticket_system.json');
try {
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  for (const g of Object.values(saved.guilds ?? {})) {
    for (const t of Object.values(g.tickets ?? {})) delete t.closing;
  }
  fs.writeFileSync(FILE, JSON.stringify(saved, null, 2));
} catch (e) {
  if (e.code !== 'ENOENT') console.error('[tickets]', e.message);
}

const system = require('../ticket-system');
const opening = new Set();

async function handle(i) {
  const run = () => system.handleInteraction(i, i.client);
  if (!/^tk_(open|menu):/.test(i.customId ?? '')) return run();

  // يمنع فتح تذكرتين بضغطتين سريعتين
  const key = `${i.guildId}:${i.user.id}`;
  if (opening.has(key)) return i.reply({ content: '⏳ لحظة، تذكرتك قيد الفتح.', flags: MessageFlags.Ephemeral });
  opening.add(key);
  try { await run(); } finally { opening.delete(key); }
}

module.exports = {
  commands: [{ data: system.ticketCommand, execute: handle }],
  componentPrefix: ['tk_open', 'tk_menu', 'tk_t', 'tk_tu', 'tk_tm', 'tk_rate', 'tk_main', 'tk_sel', 'tk_ch', 'tk_p', 'tk_b', 'tk_set', 'tk_m'],
  handleComponent: handle,
  onReady: (client) => system.startLoop(client), // الإغلاق التلقائي يشتغل من البداية
};
