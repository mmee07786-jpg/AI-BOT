// أوامر الإدارة: طرد، باند، تايم أوت | Moderation: kick, ban, timeout
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../db');
const { tr } = require('../i18n');
const { UserError, parseDuration, formatDuration, truncate } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const MAX_TIMEOUT = 28 * 24 * 3600 * 1000;
const COLORS = { ban: 0xed4245, kick: 0xe67e22, timeout: 0xfee75c, untimeout: 0x57f287, unban: 0x57f287 };

const reasonOpt = (o) => o.setName('reason').setDescription('السبب | Reason').setMaxLength(400);
const dmOpt = (o) => o.setName('dm').setDescription('إرسال رسالة خاصة للعضو (افتراضي: نعم) | DM the member (default: yes)');

const base = (name, desc, perm) => new SlashCommandBuilder().setName(name).setDescription(desc)
  .setDefaultMemberPermissions(perm).setDMPermission(false);

const ban = base('ban', 'حظر عضو من السيرفر | Ban a member', PermissionFlagsBits.BanMembers)
  .addUserOption((o) => o.setName('user').setDescription('العضو | Member').setRequired(true))
  .addStringOption(reasonOpt)
  .addIntegerOption((o) => o.setName('delete_days').setDescription('حذف رسائله لآخر كم يوم (0-7) | Delete his messages (days, 0-7)').setMinValue(0).setMaxValue(7))
  .addBooleanOption(dmOpt);

const unban = base('unban', 'فك الحظر عن مستخدم | Unban a user', PermissionFlagsBits.BanMembers)
  .addUserOption((o) => o.setName('user').setDescription('المستخدم | User').setRequired(true))
  .addStringOption(reasonOpt);

const kick = base('kick', 'طرد عضو من السيرفر | Kick a member', PermissionFlagsBits.KickMembers)
  .addUserOption((o) => o.setName('member').setDescription('العضو | Member').setRequired(true))
  .addStringOption(reasonOpt)
  .addBooleanOption(dmOpt);

const timeout = base('timeout', 'تايم أوت لعضو | Timeout a member', PermissionFlagsBits.ModerateMembers)
  .addUserOption((o) => o.setName('member').setDescription('العضو | Member').setRequired(true))
  .addStringOption((o) => o.setName('duration').setDescription('المدة مثل 10m أو 2h أو 1d (أقصى 28d) | e.g. 10m, 2h, 1d (max 28d)').setRequired(true))
  .addStringOption(reasonOpt)
  .addBooleanOption(dmOpt);

const untimeout = base('untimeout', 'إلغاء التايم أوت | Remove a timeout', PermissionFlagsBits.ModerateMembers)
  .addUserOption((o) => o.setName('member').setDescription('العضو | Member').setRequired(true))
  .addStringOption(reasonOpt);

// ---------- أدوات | helpers ----------

function need(i, perm) {
  if (!i.memberPermissions?.has(perm)) throw new UserError('err.perm');
}

// فحص الرتب: ما أقدر أعاقب نفسي ولا البوت ولا من رتبته أعلى
// hierarchy checks: not yourself, not the bot, not someone above you / above the bot
function checkTarget(i, user, member) {
  if (user.id === i.user.id) throw new UserError('mod.cantSelf');
  if (user.id === i.client.user.id) throw new UserError('mod.cantBot');
  if (user.id === i.guild.ownerId) throw new UserError('mod.hierarchyBot');
  if (member) {
    const bot = i.guild.members.me;
    if (member.roles.highest.position >= bot.roles.highest.position) throw new UserError('mod.hierarchyBot');
    if (i.user.id !== i.guild.ownerId && member.roles.highest.position >= i.member.roles.highest.position) {
      throw new UserError('mod.hierarchyUser');
    }
  }
}

const auditReason = (i, reason) => truncate(`${i.user.username}: ${reason}`, 500);

async function dmUser(user, lang, action, guild, reason, duration) {
  try {
    const embed = new EmbedBuilder().setColor(COLORS[action]).setTitle(tr(lang, `s.act.${action}`))
      .setDescription(tr(lang, 'mod.dm', { guild: guild.name, reason }))
      .setTimestamp();
    if (duration) embed.addFields({ name: tr(lang, 's.fDuration'), value: duration, inline: true });
    await user.send({ embeds: [embed] });
  } catch {} // الخاص مقفل | DMs closed
}

async function logMod(i, lang, action, user, reason, duration) {
  const g = db.getGuild(i.guildId);
  if (!g.modlog) return;
  const ch = await i.guild.channels.fetch(g.modlog).catch(() => null);
  if (!ch) return;
  const embed = new EmbedBuilder().setColor(COLORS[action]).setTitle(tr(lang, `s.act.${action}`)).setTimestamp()
    .setThumbnail(user.displayAvatarURL())
    .addFields(
      { name: tr(lang, 's.fUser'), value: `<@${user.id}> (${user.username})`, inline: true },
      { name: tr(lang, 's.fModerator'), value: `<@${i.user.id}>`, inline: true },
      { name: tr(lang, 's.fReason'), value: truncate(reason, 1000) },
    );
  if (duration) embed.addFields({ name: tr(lang, 's.fDuration'), value: duration, inline: true });
  ch.send({ embeds: [embed] }).catch(() => {});
}

function done(i, lang, action, user, reason, duration) {
  return i.editReply({
    content: tr(lang, 'mod.done', { action: tr(lang, `s.act.${action}`), user: `<@${user.id}>`, reason }) + (duration ? `\n⏱️ ${duration}` : ''),
  });
}

// يلتقط أخطاء ديسكورد الشائعة | map common Discord API errors
function mapError(err) {
  if (err instanceof UserError) return err;
  if (err.code === 50013) return new UserError('mod.hierarchyBot');
  return err;
}

// ---------- التنفيذ | execution ----------

const commands = [
  {
    data: ban,
    async execute(i) {
      need(i, PermissionFlagsBits.BanMembers);
      await i.deferReply({ flags: EPHEMERAL });
      const lang = db.getGuild(i.guildId).language;
      const user = i.options.getUser('user', true);
      const member = i.options.getMember('user');
      const reason = i.options.getString('reason') || tr(lang, 's.noReason');
      checkTarget(i, user, member);
      if (i.options.getBoolean('dm') ?? true) await dmUser(user, lang, 'ban', i.guild, reason);
      try {
        await i.guild.members.ban(user.id, { reason: auditReason(i, reason), deleteMessageSeconds: (i.options.getInteger('delete_days') ?? 0) * 86400 });
      } catch (err) { throw mapError(err); }
      await logMod(i, lang, 'ban', user, reason);
      return done(i, lang, 'ban', user, reason);
    },
  },
  {
    data: unban,
    async execute(i) {
      need(i, PermissionFlagsBits.BanMembers);
      await i.deferReply({ flags: EPHEMERAL });
      const lang = db.getGuild(i.guildId).language;
      const user = i.options.getUser('user', true);
      const reason = i.options.getString('reason') || tr(lang, 's.noReason');
      const banned = await i.guild.bans.fetch(user.id).catch(() => null);
      if (!banned) throw new UserError('mod.notBanned', { user: `<@${user.id}>` });
      try { await i.guild.members.unban(user.id, auditReason(i, reason)); } catch (err) { throw mapError(err); }
      await logMod(i, lang, 'unban', user, reason);
      return done(i, lang, 'unban', user, reason);
    },
  },
  {
    data: kick,
    async execute(i) {
      need(i, PermissionFlagsBits.KickMembers);
      await i.deferReply({ flags: EPHEMERAL });
      const lang = db.getGuild(i.guildId).language;
      const user = i.options.getUser('member', true);
      const member = i.options.getMember('member');
      if (!member) throw new UserError('mod.notInGuild');
      const reason = i.options.getString('reason') || tr(lang, 's.noReason');
      checkTarget(i, user, member);
      if (i.options.getBoolean('dm') ?? true) await dmUser(user, lang, 'kick', i.guild, reason);
      try { await member.kick(auditReason(i, reason)); } catch (err) { throw mapError(err); }
      await logMod(i, lang, 'kick', user, reason);
      return done(i, lang, 'kick', user, reason);
    },
  },
  {
    data: timeout,
    async execute(i) {
      need(i, PermissionFlagsBits.ModerateMembers);
      await i.deferReply({ flags: EPHEMERAL });
      const lang = db.getGuild(i.guildId).language;
      const user = i.options.getUser('member', true);
      const member = i.options.getMember('member');
      if (!member) throw new UserError('mod.notInGuild');
      const ms = parseDuration(i.options.getString('duration', true));
      if (!ms) throw new UserError('mod.badDuration');
      if (ms > MAX_TIMEOUT) throw new UserError('mod.durationMax');
      const reason = i.options.getString('reason') || tr(lang, 's.noReason');
      checkTarget(i, user, member);
      if (!member.moderatable) throw new UserError('mod.hierarchyBot');
      const label = formatDuration(ms);
      if (i.options.getBoolean('dm') ?? true) await dmUser(user, lang, 'timeout', i.guild, reason, label);
      try { await member.timeout(ms, auditReason(i, reason)); } catch (err) { throw mapError(err); }
      await logMod(i, lang, 'timeout', user, reason, label);
      return done(i, lang, 'timeout', user, reason, label);
    },
  },
  {
    data: untimeout,
    async execute(i) {
      need(i, PermissionFlagsBits.ModerateMembers);
      await i.deferReply({ flags: EPHEMERAL });
      const lang = db.getGuild(i.guildId).language;
      const user = i.options.getUser('member', true);
      const member = i.options.getMember('member');
      if (!member) throw new UserError('mod.notInGuild');
      if (!member.isCommunicationDisabled()) throw new UserError('mod.notTimedOut', { user: `<@${user.id}>` });
      const reason = i.options.getString('reason') || tr(lang, 's.noReason');
      try { await member.timeout(null, auditReason(i, reason)); } catch (err) { throw mapError(err); }
      await logMod(i, lang, 'untimeout', user, reason);
      return done(i, lang, 'untimeout', user, reason);
    },
  },
];

module.exports = { commands };
