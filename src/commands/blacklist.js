// نظام البلاك ليست | Blacklist system
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  UserSelectMenuBuilder, RoleSelectMenuBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder,
  TextInputStyle, MessageFlags, GatewayIntentBits, Events,
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const db = require('../db');

const FILE = path.join(__dirname, '../../blacklist_data.json');
const EPHEMERAL = MessageFlags.Ephemeral;
const PER_PAGE = 25;

let store = {};
try { store = JSON.parse(fs.readFileSync(FILE, 'utf8')); }
catch (e) { if (e.code !== 'ENOENT') throw e; } // ملف خربان: لا تكتب فوقه
function save() {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(store, null, 2));
  fs.renameSync(FILE + '.tmp', FILE);
}
const conf = (gid) => (store[gid] ??= { roleId: null, users: {} });

class Notice extends Error {}
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const embed = (title, text, color = 0x2b2d31) => new EmbedBuilder().setColor(color).setTitle(title).setDescription(text);

const data = new SlashCommandBuilder()
  .setName('blacklist')
  .setDescription('لوحة البلاك ليست | Blacklist panel')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .setDMPermission(false);

// ---------- تطبيق العقوبة | enforcement ----------

// يسحب كل الرتب ويعطي رتبة البلاك ليست فقط
async function enforce(member) {
  const c = store[member.guild.id];
  if (!c?.users[member.id] || !c.roleId) return;
  const role = member.guild.roles.cache.get(c.roleId);
  if (!role?.editable) return;
  const current = member.roles.cache.filter((r) => r.id !== member.guild.id);
  const locked = current.filter((r) => r.managed || !r.editable); // رتب ما يكدر البوت يشيلها
  const target = new Set([...locked.keys(), role.id]);
  if (current.size === target.size && current.every((r) => target.has(r.id))) return;
  await member.roles.set([...target], 'Blacklist').catch((e) => console.error('[blacklist]', e.message));
}

// ---------- الصفحات | pages ----------

function home(guild, page = 0, notice = '') {
  const c = conf(guild.id);
  const list = Object.entries(c.users);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);
  const slice = list.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const text = '**وش هذي اللوحة؟** من هنا تحط العضو بالبلاك ليست: نسحب كل رتبه ونعطيه رتبة وحدة بس، ولو طلع ورجع ترجع له تلقائي.\n'
    + '*Blacklisted members lose all roles and get only the blacklist role, even if they rejoin.*\n\n'
    + `🎭 **الرتبة | Role:** ${c.roleId ? `<@&${c.roleId}>` : '⚠️ ما حددتها، اخترها أول | Not set, pick it first'}\n`
    + `📋 **العدد | Total:** ${list.length}\n\n`
    + '1️⃣ اختر الرتبة | Pick the role\n2️⃣ اختر العضو واكتب السبب | Pick a member and write the reason\n'
    + '3️⃣ اضغط على اسمه بالقائمة عشان تشوف تفاصيله | Pick a name to see details';
  const components = [
    row(new RoleSelectMenuBuilder().setCustomId('bl:role').setPlaceholder('🎭 حدد رتبة البلاك ليست | Blacklist role')),
    row(new UserSelectMenuBuilder().setCustomId('bl:pick').setPlaceholder('⛔ أضف عضو | Add a member')),
  ];
  if (slice.length) {
    components.push(row(new StringSelectMenuBuilder().setCustomId('bl:view')
      .setPlaceholder(`📋 المحظورين | Blacklisted (${page + 1}/${pages})`)
      .addOptions(slice.map(([id, u]) => ({ label: u.tag.slice(0, 100), value: id, description: u.reason.slice(0, 100) })))));
  }
  components.push(row(btn('bl:byid', '🆔 إضافة بالأيدي | Add by ID', ButtonStyle.Primary),
    btn(`bl:page:${page - 1}`, '◀️', ButtonStyle.Secondary, page === 0),
    btn(`bl:page:${page + 1}`, '▶️', ButtonStyle.Secondary, page >= pages - 1)));
  return { content: notice, embeds: [embed('⛔ البلاك ليست | Blacklist', text, 0xed4245)], components };
}

async function fetchMember(client, guild, id) {
  const presences = client.options.intents.has(GatewayIntentBits.GuildPresences);
  const found = await guild.members.fetch({ user: [id], withPresences: presences }).catch(() => null);
  return found?.get(id) ?? null;
}

function statusOf(client, member) {
  if (!client.options.intents.has(GatewayIntentBits.GuildPresences)) return '⚠️ فعّل Presence Intent | Not enabled';
  if (!member) return '—';
  const names = { online: '🟢 متصل | Online', idle: '🌙 خامل | Idle', dnd: '⛔ مشغول | Do not disturb' };
  const status = names[member.presence?.status] ?? '⚫ غير متصل أو مخفي | Offline or invisible';
  const devices = { desktop: 'كمبيوتر PC', mobile: 'جوال Mobile', web: 'متصفح Web' };
  const used = Object.keys(member.presence?.clientStatus ?? {}).map((d) => devices[d]).join('، ');
  return used ? `${status}\n📱 ${used}` : status;
}

async function details(i, id, notice = '') {
  const entry = conf(i.guildId).users[id];
  if (!entry) return home(i.guild, 0, '❌ هذا العضو مو بالقائمة | Not on the list');
  const user = await i.client.users.fetch(id, { force: true }).catch(() => null);
  const member = await fetchMember(i.client, i.guild, id);
  const time = (ms) => (ms ? `<t:${Math.floor(ms / 1000)}:F>` : '—');
  const link = db.getLinks(i.guildId)[id];
  const roles = entry.roles.map((r) => `<@&${r}>`).join(' ').slice(0, 1000) || 'ما كان عنده | None';
  const e = embed(`👤 ${entry.tag}`, 'كل تفاصيل الحساب والعقوبة.\n*Account and blacklist details.*', 0xed4245).addFields(
    { name: 'الحساب | Account', value: `<@${id}>\n${user?.globalName ?? '—'} (@${user?.username ?? entry.tag})\n\`${id}\`${user?.bot ? '\n🤖 Bot' : ''}` },
    { name: 'إنشاء الحساب | Created', value: time(user?.createdTimestamp), inline: true },
    { name: 'دخل السيرفر | Joined', value: member ? time(member.joinedTimestamp) : 'طلع من السيرفر | Left', inline: true },
    { name: 'الحالة | Status', value: statusOf(i.client, member) },
    { name: 'السبب | Reason', value: entry.reason },
    { name: 'بواسطة | By', value: `<@${entry.by}>`, inline: true },
    { name: 'التاريخ | Date', value: time(entry.at), inline: true },
    { name: 'رتبه قبل | Previous roles', value: roles },
    { name: 'روبلوكس | Roblox', value: link ? `${link.displayName} (@${link.username})` : 'غير موثق | Not linked' });
  if (user) e.setThumbnail(user.displayAvatarURL({ size: 256 }));
  return { content: notice, embeds: [e], components: [row(
    btn(`bl:ask:${id}`, '🔓 إفراج | Release', ButtonStyle.Success),
    btn(`bl:refresh:${id}`, '🔄 تحديث | Refresh'), btn('bl:page:0', '⬅️ رجوع | Back'))] };
}

// ---------- الإضافة والإفراج | add & release ----------

async function checkTarget(i, id) {
  const c = conf(i.guildId);
  if (!c.roleId) throw new Notice('⚠️ حدد رتبة البلاك ليست أول | Pick the blacklist role first');
  if (c.users[id]) throw new Notice('⚠️ العضو موجود بالقائمة | Already blacklisted');
  if (id === i.user.id || id === i.client.user.id || id === i.guild.ownerId) {
    throw new Notice('❌ ما تقدر تحط نفسك أو البوت أو صاحب السيرفر | Not allowed');
  }
  const member = await i.guild.members.fetch(id).catch(() => null);
  if (member) {
    if (i.user.id !== i.guild.ownerId && member.roles.highest.position >= i.member.roles.highest.position) {
      throw new Notice('❌ رتبته مثلك أو أعلى منك | Their role is equal or higher than yours');
    }
    if (!member.manageable) throw new Notice('❌ رتبته أعلى من رتبة البوت | Their role is above the bot');
  }
  return member;
}

function reasonModal(id) {
  const input = (key, label, max, style) => row(new TextInputBuilder()
    .setCustomId(key).setLabel(label).setStyle(style).setRequired(true).setMaxLength(max));
  const m = new ModalBuilder().setCustomId(`bl:add:${id ?? 'id'}`).setTitle('البلاك ليست | Blacklist');
  if (!id) m.addComponents(input('userId', 'أيدي العضو | Member ID', 20, TextInputStyle.Short));
  return m.addComponents(input('reason', 'وش السبب؟ | Reason', 500, TextInputStyle.Paragraph));
}

async function add(i, target) {
  const id = target === 'id' ? i.fields.getTextInputValue('userId').trim() : target;
  const reason = i.fields.getTextInputValue('reason').trim();
  if (!/^\d{17,20}$/.test(id)) throw new Notice('❌ الأيدي غلط | Invalid ID');
  if (!reason) throw new Notice('❌ اكتب السبب | Reason is required');
  const member = await checkTarget(i, id);
  const user = member?.user ?? await i.client.users.fetch(id).catch(() => null);
  if (!user) throw new Notice('❌ ما لقيت هذا الحساب | User not found');
  const c = conf(i.guildId);
  const roles = member ? member.roles.cache.filter((r) => r.id !== i.guildId && r.id !== c.roleId && !r.managed).map((r) => r.id) : [];
  c.users[id] = { tag: user.username, reason, by: i.user.id, at: Date.now(), roles };
  save();
  if (member) await enforce(member);
  return id;
}

async function release(i, id) {
  const c = conf(i.guildId);
  const entry = c.users[id];
  if (!entry) return home(i.guild, 0, '❌ مو بالقائمة | Not on the list');
  delete c.users[id]; // لازم قبل إرجاع الرتب
  save();
  const member = await i.guild.members.fetch(id).catch(() => null);
  let failed = 0;
  if (member) {
    if (c.roleId) await member.roles.remove(c.roleId, 'Blacklist release').catch(() => failed++);
    for (const roleId of entry.roles) {
      if (i.guild.roles.cache.get(roleId)?.editable) await member.roles.add(roleId, 'Blacklist release').catch(() => failed++);
      else failed++;
    }
  }
  const note = failed ? `\n⚠️ ${failed} رتبة ما قدرت أرجعها أو أشيلها | roles failed` : '';
  return home(i.guild, 0, `✅ تم الإفراج عن <@${id}> ورجعت له رتبه | Released${note}`);
}

async function onComponent(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) throw new Notice('❌ ما عندك صلاحية | No permission');
  const [, act, arg] = i.customId.split(':');
  if (act === 'pick') { await checkTarget(i, i.values[0]); return i.showModal(reasonModal(i.values[0])); }
  if (act === 'byid') return i.showModal(reasonModal());
  if (act === 'page') return i.update(home(i.guild, Number(arg)));
  if (act === 'ask') {
    return i.update({ content: '', embeds: [embed('🔓 تأكيد الإفراج | Confirm', `تبي تفرج عن <@${arg}>؟ بنرجع له رتبه القديمة.\n*Release and restore old roles?*`)],
      components: [row(btn(`bl:release:${arg}`, 'إيه، أفرج | Yes', ButtonStyle.Success), btn(`bl:refresh:${arg}`, 'لا | No'))] });
  }
  // هذي تاخذ وقت
  await i.deferUpdate();
  if (act === 'view') return i.editReply(await details(i, i.values[0]));
  if (act === 'refresh') return i.editReply(await details(i, arg));
  if (act === 'add') return i.editReply(await details(i, await add(i, arg), '✅ تم | Done'));
  if (act === 'release') return i.editReply(await release(i, arg));
  if (act === 'role') {
    const role = i.guild.roles.cache.get(i.values[0]);
    const tooHigh = i.user.id !== i.guild.ownerId && role.position >= i.member.roles.highest.position;
    if (role.id === i.guildId || role.managed || !role.editable || tooHigh) {
      throw new Notice('❌ اختر رتبة تحت رتبتك وتحت رتبة البوت | Pick a role below yours and the bot’s');
    }
    conf(i.guildId).roleId = role.id;
    save();
    for (const id of Object.keys(conf(i.guildId).users)) {
      const member = await i.guild.members.fetch(id).catch(() => null);
      if (member) await enforce(member);
    }
    return i.editReply(home(i.guild, 0, '✅ تم تحديد الرتبة | Role saved'));
  }
}

async function handleComponent(i) {
  try { await onComponent(i); }
  catch (err) {
    if (!(err instanceof Notice)) console.error('[blacklist]', err);
    const payload = { content: err instanceof Notice ? err.message : '❌ صار خطأ | Something went wrong', flags: EPHEMERAL };
    await (i.deferred || i.replied ? i.followUp(payload) : i.reply(payload)).catch(() => {});
  }
}

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) return i.reply({ content: '❌ ما عندك صلاحية | No permission', flags: EPHEMERAL });
  return i.reply({ flags: EPHEMERAL, ...home(i.guild) });
}

// يراقب الدخول وتغيير الرتب حتى ما يهرب من العقوبة
let started = false;
function onReady(client) {
  if (started) return;
  started = true;
  const run = (m) => enforce(m).catch((e) => console.error('[blacklist]', e.message));
  client.on(Events.GuildMemberAdd, run);
  client.on(Events.GuildMemberUpdate, (_, m) => run(m));
  (async () => {
    for (const [gid, c] of Object.entries(store)) {
      for (const id of Object.keys(c.users)) {
        const member = await client.guilds.cache.get(gid)?.members.fetch(id).catch(() => null);
        if (member) await run(member);
      }
    }
  })();
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'bl', handleComponent, onReady };
