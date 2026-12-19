// الرتب التلقائية (بدون حد 100، الحد الوحيد هو حد ديسكورد 250 رتبة)
// Auto roles (no 100 limit; the only cap is Discord's own 250 roles per server)
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, RoleSelectMenuBuilder, MessageFlags,
} = require('discord.js');
const db = require('../db');
const { tr } = require('../i18n');
const { UserError, chunkLines, sleep } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const BLURPLE = 0x5865f2;

const typeOpt = (o) => o.setName('type').setDescription('لمن؟ أعضاء / بوتات / الكل | For: members / bots / all')
  .addChoices({ name: 'أعضاء | Members', value: 'members' }, { name: 'بوتات | Bots', value: 'bots' }, { name: 'الكل | All', value: 'all' });

const data = new SlashCommandBuilder()
  .setName('autorole')
  .setDescription('الرتب التلقائية عند دخول السيرفر | Auto roles on join')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .setDMPermission(false)
  .addSubcommand((s) => s.setName('add').setDescription('إضافة رتبة تلقائية | Add an auto role')
    .addRoleOption((o) => o.setName('role').setDescription('الرتبة | Role').setRequired(true))
    .addStringOption(typeOpt))
  .addSubcommand((s) => s.setName('add-many').setDescription('إضافة عدة رتب مرة وحدة (قائمة) | Add many roles at once (menu)')
    .addStringOption(typeOpt))
  .addSubcommand((s) => s.setName('remove').setDescription('حذف رتبة تلقائية | Remove an auto role')
    .addRoleOption((o) => o.setName('role').setDescription('الرتبة | Role').setRequired(true))
    .addStringOption(typeOpt))
  .addSubcommand((s) => s.setName('list').setDescription('عرض الرتب التلقائية | Show auto roles'))
  .addSubcommand((s) => s.setName('clear').setDescription('حذف كل الرتب التلقائية | Remove all auto roles')
    .addStringOption(typeOpt));

const typesOf = (t) => (t === 'all' ? ['members', 'bots'] : [t || 'members']);

// يتأكد إن الرتبة تنفع | validates a role; returns a reason key if unusable
function roleProblem(guild, role) {
  if (role.id === guild.id) return 'auto.everyone';
  if (role.managed) return 'auto.managed';
  if (!role.editable) return 'auto.tooHigh';
  return null;
}

function addRole(g, role, types) {
  let added = 0;
  for (const t of types) {
    if (!g.autoroles[t].includes(role.id)) { g.autoroles[t].push(role.id); added++; }
  }
  return added;
}

function requireManageRoles(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) throw new UserError('err.perm');
}

async function execute(i) {
  requireManageRoles(i);
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const sub = i.options.getSubcommand();
  const types = typesOf(i.options.getString('type'));

  switch (sub) {
    case 'add': {
      const role = i.options.getRole('role', true);
      const problem = roleProblem(i.guild, role);
      if (problem) throw new UserError(problem, { role: role.name });
      if (!addRole(g, role, types)) throw new UserError('auto.exists', { role: `<@&${role.id}>` });
      db.save();
      return i.reply({ flags: EPHEMERAL, content: tr(lang, 'auto.added', { role: `<@&${role.id}>` }) });
    }

    case 'add-many': {
      const menu = new RoleSelectMenuBuilder().setCustomId(`autorole:many:${types.join('+')}`)
        .setPlaceholder(tr(lang, 's.pickRoles')).setMinValues(1).setMaxValues(25);
      return i.reply({
        flags: EPHEMERAL,
        content: tr(lang, 'auto.pick'),
        components: [new ActionRowBuilder().addComponents(menu)],
      });
    }

    case 'remove': {
      const role = i.options.getRole('role', true);
      let removed = 0;
      for (const t of types) {
        const idx = g.autoroles[t].indexOf(role.id);
        if (idx !== -1) { g.autoroles[t].splice(idx, 1); removed++; }
      }
      if (!removed) throw new UserError('auto.notFound', { role: `<@&${role.id}>` });
      db.save();
      return i.reply({ flags: EPHEMERAL, content: tr(lang, 'auto.removed', { role: `<@&${role.id}>` }) });
    }

    case 'clear': {
      for (const t of types) g.autoroles[t] = [];
      db.save();
      return i.reply({ flags: EPHEMERAL, content: tr(lang, 'auto.cleared') });
    }

    case 'list': {
      // ننظف الرتب المحذوفة | prune deleted roles
      for (const t of ['members', 'bots']) g.autoroles[t] = g.autoroles[t].filter((id) => i.guild.roles.cache.has(id));
      db.save();
      const pages = [];
      for (const [t, label] of [['members', 's.autoMembers'], ['bots', 's.autoBots']]) {
        const ids = g.autoroles[t];
        const title = `${tr(lang, label)} (${ids.length})`;
        if (!ids.length) { pages.push({ title, text: tr(lang, 's.none') }); continue; }
        // نقسم القائمة إلى صفحات حسب حد الإيمبد | split into pages (mentions joined by space)
        const parts = chunkLines(ids.map((id) => `<@&${id}>`), 3800, ' ');
        parts.forEach((text, n) => pages.push({ title: parts.length > 1 ? `${title} #${n + 1}` : title, text }));
      }
      const embeds = pages.map((p) => new EmbedBuilder().setColor(BLURPLE).setTitle(p.title).setDescription(p.text));
      await i.reply({ flags: EPHEMERAL, embeds: [embeds[0]] });
      for (const e of embeds.slice(1)) await i.followUp({ flags: EPHEMERAL, embeds: [e] });
      return;
    }
  }
}

async function handleComponent(i) {
  const [, action, typeStr] = i.customId.split(':');
  if (action !== 'many') return;
  requireManageRoles(i);
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const types = typeStr.split('+');
  let added = 0; let skipped = 0;
  for (const role of i.roles.values()) {
    if (roleProblem(i.guild, role) || !addRole(g, role, types)) skipped++;
    else added++;
  }
  db.save();
  return i.update({ content: tr(lang, 'auto.manyDone', { added, skipped }), components: [] });
}

// عند دخول عضو: نعطيه كل الرتب مرة وحدة (طلب واحد، يشتغل حتى مع مئات الرتب)
// on join: give all roles in a single request (works with hundreds of roles)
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
    // إذا فشل الطلب المجمّع نجرب رتبة رتبة | fallback: one by one
    console.error('Bulk auto-role failed, retrying one by one:', err.message);
    for (const id of ids) {
      await member.roles.add(id, 'Auto roles').catch(() => {});
      await sleep(300);
    }
  }
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'autorole', handleComponent, onMemberAdd };
