// الرتب التلقائية: لوحة بقوائم وأزرار
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  RoleSelectMenuBuilder, StringSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const db = require('../db');
const { UserError, truncate, sleep } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const COLOR = 0x5865f2;
const PER_PAGE = 25;
const LABELS = { members: '👤 رتب الأعضاء', bots: '🤖 رتب البوتات' };

const data = new SlashCommandBuilder()
  .setName('autorole')
  .setDescription('لوحة الرتب التلقائية')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .setDMPermission(false);

const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
const embed = (title, text) => new EmbedBuilder().setColor(COLOR).setTitle(title).setDescription(text);

function requireManageRoles(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) throw new UserError('err.perm');
}

// يشيل الرتب المحذوفة من السيرفر ويرجع الإعدادات
function getRoles(guild) {
  const g = db.getGuild(guild.id);
  let changed = false;
  for (const t of Object.keys(LABELS)) {
    const kept = g.autoroles[t].filter((id) => guild.roles.cache.has(id));
    if (kept.length !== g.autoroles[t].length) { g.autoroles[t] = kept; changed = true; }
  }
  if (changed) db.save();
  return g.autoroles;
}

// قائمة المنشنات ضمن حد الإيمبد
function listText(ids, max) {
  if (!ids.length) return 'لا يوجد';
  const shown = [];
  let len = 0;
  for (const id of ids) {
    const m = `<@&${id}>`;
    if (len + m.length + 1 > max) break;
    shown.push(m);
    len += m.length + 1;
  }
  const rest = ids.length - shown.length;
  return shown.join(' ') + (rest ? ` …و ${rest} غيرها` : '');
}

function home(guild) {
  const roles = getRoles(guild);
  const text = Object.entries(LABELS).map(([t, label]) => `**${label} (${roles[t].length})**\n${listText(roles[t], 1800)}`).join('\n\n');
  return {
    content: '',
    embeds: [embed('⚙️ الرتب التلقائية', text)],
    components: [row(btn('autorole:page:members:0', LABELS.members, ButtonStyle.Primary), btn('autorole:page:bots:0', LABELS.bots, ButtonStyle.Primary))],
  };
}

function typePage(guild, type, page = 0, notice = '') {
  const ids = getRoles(guild)[type];
  const pages = Math.max(1, Math.ceil(ids.length / PER_PAGE));
  page = Math.min(Math.max(page, 0), pages - 1);
  const components = [row(new RoleSelectMenuBuilder().setCustomId(`autorole:add:${type}`)
    .setPlaceholder('➕ اختر رتب للإضافة').setMinValues(1).setMaxValues(PER_PAGE))];
  const slice = ids.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  if (slice.length) {
    components.push(row(new StringSelectMenuBuilder().setCustomId(`autorole:del:${type}:${page}`)
      .setPlaceholder('➖ اختر رتب للحذف من القائمة').setMinValues(1).setMaxValues(slice.length)
      .addOptions(slice.map((id) => ({ label: truncate(guild.roles.cache.get(id).name, 100), value: id })))));
  }
  const buttons = [btn('autorole:home', '⬅️ رجوع'), btn(`autorole:ask:${type}`, '🧹 مسح الكل', ButtonStyle.Danger, !ids.length)];
  if (pages > 1) {
    buttons.push(btn(`autorole:page:${type}:${page - 1}`, '◀️ السابق', ButtonStyle.Secondary, page === 0),
      btn(`autorole:page:${type}:${page + 1}`, 'التالي ▶️', ButtonStyle.Secondary, page === pages - 1));
  }
  components.push(row(...buttons));
  return {
    content: notice,
    embeds: [embed(`${LABELS[type]} (${ids.length})`, listText(ids, 3900))],
    components,
  };
}

async function execute(i) {
  requireManageRoles(i);
  return i.reply({ flags: EPHEMERAL, ...home(i.guild) });
}

async function handleComponent(i) {
  requireManageRoles(i);
  const [, action, type, page] = i.customId.split(':');
  if (action === 'home') return i.update(home(i.guild));
  if (!LABELS[type]) return i.reply({ flags: EPHEMERAL, content: 'هذي لوحة قديمة، اكتب /autorole من جديد.' });
  if (action === 'page') return i.update(typePage(i.guild, type, Number(page)));
  if (action === 'ask') {
    return i.update({
      content: '',
      embeds: [embed('⚠️ تأكيد', `تمسح كل ${LABELS[type]}؟`)],
      components: [row(btn(`autorole:clear:${type}`, 'نعم', ButtonStyle.Danger), btn(`autorole:page:${type}:0`, 'إلغاء'))],
    });
  }

  const roles = getRoles(i.guild);
  if (action === 'add') {
    let added = 0; let skipped = 0;
    for (const role of i.roles.values()) {
      const unusable = role.id === i.guild.id || role.managed || !role.editable;
      if (unusable || roles[type].includes(role.id)) { skipped++; continue; }
      roles[type].push(role.id);
      added++;
    }
    db.save();
    const note = skipped ? `\n⚠️ تجاهلت ${skipped}: مضافة مسبقاً، أو أعلى من رتبة البوت، أو ما تنعطى.` : '';
    return i.update(typePage(i.guild, type, 0, `✅ تمت إضافة ${added}.${note}`));
  }
  if (action === 'del') roles[type] = roles[type].filter((id) => !i.values.includes(id));
  else if (action === 'clear') roles[type] = [];
  else return;
  db.save();
  return i.update(typePage(i.guild, type, Number(page) || 0, '✅ تم الحذف.'));
}

async function onMemberAdd(member) {
  const g = db.getGuild(member.guild.id);
  const list = member.user.bot ? g.autoroles.bots : g.autoroles.members;
  const ids = list.filter((id) => {
    const r = member.guild.roles.cache.get(id);
    return r && r.editable && !r.managed;
  });
  if (!ids.length) return;
  try {
    await member.roles.add(ids, 'Auto roles');
  } catch (err) {
    console.error('Bulk auto-role failed, retrying one by one:', err.message);
    for (const id of ids) {
      await member.roles.add(id, 'Auto roles').catch(() => {});
      await sleep(300);
    }
  }
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'autorole', handleComponent, onMemberAdd };
