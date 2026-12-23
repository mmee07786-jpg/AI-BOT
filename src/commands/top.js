// توب السيرفرات (30 كحد أقصى) + يسجل أمر /مسح
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ChannelType, MessageFlags } = require('discord.js');
const fs = require('fs');
const path = require('path');
const clear = require('./clear');

const FILE = path.join(__dirname, '../../top_data.json');
const MAX = 30;
const EVERY = 5 * 60 * 1000;

let store = {};
try { store = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
catch (e) { if (e.code !== 'ENOENT') throw e; } // ملف خربان: لا تكتب فوقه
function save() {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(store, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
}
const conf = (id) => (store[id] ??= { channelId: null, messageId: null, servers: {} });
const inviteCode = (s) => s.trim().replace(/\/+$/, '').split('/').pop().split('?')[0];
const clean = (s) => s.replace(/[*_`~|<>@\\\[\]]/g, '').trim();

const data = new SlashCommandBuilder()
  .setName('توبات')
  .setDescription('إدارة توب السيرفرات')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((s) => s.setName('الروم').setDescription('تحديد روم التوب')
    .addChannelOption((o) => o.setName('الروم').setDescription('الروم').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true)))
  .addSubcommand((s) => s.setName('اضافة').setDescription('إضافة أو تعديل سيرفر')
    .addStringOption((o) => o.setName('اسم_الكلان').setDescription('الاسم اللي يظهر').setMaxLength(50).setRequired(true))
    .addStringOption((o) => o.setName('ايدي_الاونر').setDescription('أيدي الأونر').setRequired(true))
    .addStringOption((o) => o.setName('الرابط').setDescription('رابط دعوة دائم').setRequired(true)))
  .addSubcommand((s) => s.setName('حذف').setDescription('حذف سيرفر')
    .addStringOption((o) => o.setName('اسم_الكلان').setDescription('نفس الاسم المضاف').setRequired(true)))
  .addSubcommand((s) => s.setName('تحديث').setDescription('تحديث التوب الآن'));

// عدد الأعضاء بدون البوتات إذا البوت داخل السيرفر، وإلا تقريبي من الرابط
async function countMembers(client, serverId, s) {
  const guild = client.guilds.cache.get(serverId);
  if (guild) {
    try {
      if (guild.members.cache.size < guild.memberCount) await guild.members.fetch();
      s.count = guild.members.cache.filter((m) => !m.user.bot).size;
      s.approx = false;
      return;
    } catch (e) { console.error('[top]', e.message); return; }
  }
  const invite = await client.fetchInvite(s.code).catch(() => null);
  if (invite?.guild?.id === serverId && invite.memberCount != null) {
    s.count = invite.memberCount;
    s.approx = true;
  }
}

function buildEmbed(c) {
  const list = Object.entries(c.servers).sort(([, a], [, b]) => (b.count ?? 0) - (a.count ?? 0));
  const medals = ['🥇', '🥈', '🥉'];
  const lines = list.map(([, s], n) =>
    `${medals[n] ?? `**#${n + 1}**`} **${s.name}** | <@${s.ownerId}> — ${s.approx ? '≈' : ''}${s.count ?? 0} 👥`);
  return new EmbedBuilder().setColor(0xf1c40f).setTitle('🏆 توب السيرفرات')
    .setDescription(lines.join('\n') || 'ما أضيف أي سيرفر بعد.')
    .setFooter({ text: 'يتحدث تلقائياً • ≈ عدد تقريبي' }).setTimestamp();
}

const running = new Map();
function update(client, guildId) {
  // تحديث واحد بالدور لكل سيرفر حتى ما تنرسل رسالتين
  const next = (running.get(guildId) ?? Promise.resolve()).catch(() => {}).then(async () => {
    const c = conf(guildId);
    if (!c.channelId) return false;
    for (const [id, s] of Object.entries(c.servers)) await countMembers(client, id, s);
    const channel = await client.channels.fetch(c.channelId);
    const payload = { embeds: [buildEmbed(c)], allowedMentions: { parse: [] } };
    let msg = null;
    if (c.messageId) {
      msg = await channel.messages.fetch(c.messageId).catch((e) => { if (e.code === 10008) return null; throw e; });
    }
    if (msg) await msg.edit(payload);
    else c.messageId = (await channel.send(payload)).id;
    save();
    return true;
  });
  running.set(guildId, next);
  return next;
}

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return i.reply({ content: '❌ للإدارة فقط.', flags: MessageFlags.Ephemeral });
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const say = (content) => i.editReply({ content });
  const c = conf(i.guildId);
  const sub = i.options.getSubcommand();
  let note = '';

  if (sub === 'الروم') {
    const id = i.options.getChannel('الروم', true).id;
    if (id !== c.channelId) c.messageId = null;
    c.channelId = id;
  } else if (sub === 'اضافة') {
    const name = clean(i.options.getString('اسم_الكلان', true));
    const ownerId = i.options.getString('ايدي_الاونر', true).trim();
    if (!name) return say('❌ اسم غير صالح.');
    if (!/^\d{17,20}$/.test(ownerId)) return say('❌ أيدي الأونر غير صحيح.');
    const code = inviteCode(i.options.getString('الرابط', true));
    const invite = await i.client.fetchInvite(code).catch(() => null);
    if (!invite?.guild) return say('❌ الرابط غير صالح أو منتهي.');
    const id = invite.guild.id;
    if (!c.servers[id] && Object.keys(c.servers).length >= MAX) return say(`❌ وصلت للحد الأقصى (${MAX}).`);
    c.servers[id] = { name, ownerId, code, count: invite.memberCount ?? 0, approx: true };
    if (!i.client.guilds.cache.has(id)) note = '\n⚠️ البوت مو داخل هذا السيرفر، فالعدد تقريبي ويشمل البوتات. ضيفه للسيرفر حتى يحسب الأعضاء فقط.';
  } else if (sub === 'حذف') {
    const name = clean(i.options.getString('اسم_الكلان', true));
    const found = Object.keys(c.servers).find((id) => c.servers[id].name === name);
    if (!found) return say('❌ ما لقيت هذا الاسم.');
    delete c.servers[found];
  }
  save();
  try {
    const posted = await update(i.client, i.guildId);
    return say((posted ? '✅ تم وتحدث التوب.' : '✅ تم الحفظ. حدد الروم بأمر /توبات الروم') + note);
  } catch (e) {
    console.error('[top]', e);
    return say('⚠️ انحفظ، بس ما قدرت أرسل بالروم. تأكد من صلاحيات البوت.' + note);
  }
}

let timer = null;
function onReady(client) {
  if (timer) return;
  const tick = async () => {
    for (const id of Object.keys(store)) await update(client, id).catch((e) => console.error('[top]', e.message));
  };
  tick();
  timer = setInterval(tick, EVERY);
}

module.exports = { commands: [{ data, execute }, ...clear.commands], onReady };
