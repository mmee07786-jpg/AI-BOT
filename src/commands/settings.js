// إعدادات عامة: اللغة وسجل الإدارة | General settings: language and mod log
const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const db = require('../db');
const { tr } = require('../i18n');
const { UserError } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;

const data = new SlashCommandBuilder()
  .setName('settings')
  .setDescription('إعدادات البوت | Bot settings')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((s) => s.setName('language').setDescription('لغة رسائل البوت | Bot message language')
    .addStringOption((o) => o.setName('language').setDescription('اللغة | Language').setRequired(true)
      .addChoices(
        { name: 'عربي + English (الاثنين | both)', value: 'both' },
        { name: 'العربية فقط | Arabic only', value: 'ar' },
        { name: 'English only | الإنجليزية فقط', value: 'en' },
      )))
  .addSubcommand((s) => s.setName('modlog').setDescription('روم سجل الإدارة (بدون خيار = إيقاف) | Mod log channel (empty = off)')
    .addChannelOption((o) => o.setName('channel').setDescription('الروم | Channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)));

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('err.perm');
  const g = db.getGuild(i.guildId);

  if (i.options.getSubcommand() === 'language') {
    await i.deferReply({ flags: EPHEMERAL });
    g.language = i.options.getString('language', true);
    db.save();
    // نحدّث اللوحة والتوبات باللغة الجديدة | refresh panel and tops in the new language
    if (g.verify.channelId) await require('./verify').publishPanel(i.guild).catch(() => {});
    await require('./top').refreshAll(i.guild);
    return i.editReply({ content: tr(g.language, 'settings.languageSet') });
  }

  const channel = i.options.getChannel('channel');
  g.modlog = channel ? channel.id : null;
  db.save();
  return i.reply({ flags: EPHEMERAL, content: channel ? tr(g.language, 'settings.modlogSet', { channel: `<#${channel.id}>` }) : tr(g.language, 'settings.modlogOff') });
}

module.exports = { commands: [{ data, execute }] };
