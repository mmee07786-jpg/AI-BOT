// توثيق روبلوكس: يوزر -> صورة السكن -> "هل هذا حسابك؟"
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const db = require('../db');
const roblox = require('../roblox');
const { tr, getLang } = require('../i18n');
const { UserError, parseColor, colorToHex, isHttpUrl, truncate } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const BLURPLE = 0x5865f2;
const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const PANEL_DESC = 'اضغط زر التوثيق واكتب يوزرك في روبلوكس.';

const data = new SlashCommandBuilder()
  .setName('verify')
  .setDescription('نظام توثيق روبلوكس')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((s) => s.setName('setup').setDescription('إرسال لوحة التوثيق')
    .addChannelOption((o) => o.setName('channel').setDescription('روم التوثيق').addChannelTypes(...channelTypes).setRequired(true))
    .addRoleOption((o) => o.setName('verified_role').setDescription('رتبة الموثقين').setRequired(true))
    .addRoleOption((o) => o.setName('unverified_role').setDescription('رتبة تنسحب عند التوثيق')))
  .addSubcommand((s) => s.setName('edit').setDescription('تعديل رسالة اللوحة'))
  .addSubcommand((s) => s.setName('settings').setDescription('إعدادات التوثيق (بدون خيارات = عرض)')
    .addStringOption((o) => o.setName('nickname_format').setDescription('صيغة الاسم {display} {username}').setMaxLength(60))
    .addBooleanOption((o) => o.setName('change_nickname').setDescription('تغيير الاسم تلقائياً'))
    .addBooleanOption((o) => o.setName('allow_duplicate').setDescription('نفس حساب روبلوكس لأكثر من عضو'))
    .addRoleOption((o) => o.setName('verified_role').setDescription('رتبة الموثقين'))
    .addRoleOption((o) => o.setName('unverified_role').setDescription('رتبة غير الموثقين'))
    .addChannelOption((o) => o.setName('log_channel').setDescription('روم السجل').addChannelTypes(...channelTypes)))
  .addSubcommand((s) => s.setName('unlink').setDescription('فك ربط عضو')
    .addUserOption((o) => o.setName('user').setDescription('العضو').setRequired(true)))
  .addSubcommand((s) => s.setName('lookup').setDescription('عرض حساب العضو')
    .addUserOption((o) => o.setName('user').setDescription('العضو').setRequired(true)));

function checkRole(guild, role) {
  if (role.id === guild.id || role.managed || !role.editable) throw new UserError('verify.roleBad', { role: role.name });
}

function buildNickname(format, display, username) {
  const render = (d) => format.replaceAll('{display}', d).replaceAll('{username}', username).trim();
  const len = (s) => Array.from(s).length;
  let nick = render(display);
  if (len(nick) > 32) {
    const chars = Array.from(display);
    nick = render(chars.slice(0, Math.max(1, chars.length - (len(nick) - 32) - 1)).join('') + '…');
  }
  return Array.from(nick).slice(0, 32).join('');
}

const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

function panelPayload(guild) {
  const g = db.getGuild(guild.id);
  const p = g.verify.panel;
  const embed = new EmbedBuilder()
    .setTitle(p.title || tr(g.language, 's.panelTitle'))
    .setDescription(p.description || PANEL_DESC)
    .setColor(p.color ?? BLURPLE);
  if (p.image) embed.setImage(p.image);
  if (p.thumbnail) embed.setThumbnail(p.thumbnail);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(
    button('verify:start', tr(g.language, 's.verifyBtn'), ButtonStyle.Success),
    button('verify:help', tr(g.language, 's.helpBtn'), ButtonStyle.Secondary))] };
}

async function publishPanel(guild) {
  const v = db.getGuild(guild.id).verify;
  const channel = await guild.channels.fetch(v.channelId).catch(() => null);
  if (!channel) throw new UserError('verify.channelFail');
  try {
    const payload = panelPayload(guild);
    if (v.messageId) {
      const msg = await channel.messages.fetch(v.messageId).catch(() => null);
      if (msg?.editable) { await msg.edit(payload); return msg; }
    }
    const sent = await channel.send(payload);
    v.messageId = sent.id;
    db.save();
    return sent;
  } catch {
    throw new UserError('verify.channelFail');
  }
}

function panelModal(customId, lang, p) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(truncate(tr(lang, 's.panelModalTitle'), 45));
  const field = (id, key, style, value, max) => {
    const input = new TextInputBuilder().setCustomId(id).setLabel(truncate(tr(lang, key), 45))
      .setStyle(style).setRequired(false).setMaxLength(max);
    if (value) input.setValue(String(value).slice(0, max));
    return new ActionRowBuilder().addComponents(input);
  };
  return modal.addComponents(
    field('title', 's.fTitle', TextInputStyle.Short, p.title, 256),
    field('description', 's.fDesc', TextInputStyle.Paragraph, p.description, 4000),
    field('color', 's.fColor', TextInputStyle.Short, p.color != null ? colorToHex(p.color) : '', 7),
    field('image', 's.fImage', TextInputStyle.Short, p.image, 500),
    field('thumbnail', 's.fThumb', TextInputStyle.Short, p.thumbnail, 500));
}

function readPanel(i) {
  const get = (id) => i.fields.getTextInputValue(id).trim();
  const color = get('color');
  const parsed = color ? parseColor(color) : null;
  if (color && parsed === null) throw new UserError('err.badColor');
  const image = get('image');
  const thumbnail = get('thumbnail');
  if ((image && !isHttpUrl(image)) || (thumbnail && !isHttpUrl(thumbnail))) throw new UserError('err.badUrl');
  return { title: get('title') || null, description: get('description') || null, color: parsed, image: image || null, thumbnail: thumbnail || null };
}

function requireManage(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('err.perm');
}

async function execute(i) {
  requireManage(i);
  const g = db.getGuild(i.guildId);
  const v = g.verify;
  const o = i.options;
  const reply = (content) => i.reply({ flags: EPHEMERAL, content, allowedMentions: { parse: [] } });

  switch (o.getSubcommand()) {
    case 'setup': {
      const channel = o.getChannel('channel', true);
      const verified = o.getRole('verified_role', true);
      const unverified = o.getRole('unverified_role');
      checkRole(i.guild, verified);
      if (unverified) checkRole(i.guild, unverified);
      const need = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
      if (!channel.permissionsFor(i.guild.members.me)?.has(need)) throw new UserError('err.botPerm', { perm: 'View Channel, Send Messages, Embed Links' });
      return i.showModal(panelModal(`verify:setup:${channel.id}:${verified.id}:${unverified?.id ?? 0}`, g.language, v.panel));
    }
    case 'edit':
      if (!v.channelId) throw new UserError('verify.noSetup');
      return i.showModal(panelModal('verify:edit', g.language, v.panel));
    case 'settings': {
      const nf = o.getString('nickname_format');
      if (nf !== null) {
        if (!/\{(display|username)\}/.test(nf)) throw new UserError('verify.badFormat');
        v.nicknameFormat = nf.trim();
      }
      const cn = o.getBoolean('change_nickname'); if (cn !== null) v.changeNickname = cn;
      const ad = o.getBoolean('allow_duplicate'); if (ad !== null) v.allowDuplicate = ad;
      const vr = o.getRole('verified_role'); if (vr) { checkRole(i.guild, vr); v.verifiedRole = vr.id; }
      const ur = o.getRole('unverified_role'); if (ur) { checkRole(i.guild, ur); v.unverifiedRole = ur.id; }
      const lc = o.getChannel('log_channel'); if (lc) v.logChannel = lc.id;
      db.save();
      const role = (id) => (id ? `<@&${id}>` : '—');
      const chan = (id) => (id ? `<#${id}>` : '—');
      return reply(`روم اللوحة: ${chan(v.channelId)}\nرتبة الموثقين: ${role(v.verifiedRole)}\nرتبة غير الموثقين: ${role(v.unverifiedRole)}\n`
        + `روم السجل: ${chan(v.logChannel)}\nصيغة الاسم: \`${v.nicknameFormat}\`\nتغيير الاسم: ${v.changeNickname ? '✅' : '❌'}\nتكرار الحساب: ${v.allowDuplicate ? '✅' : '❌'}`);
    }
    case 'unlink': {
      const user = o.getUser('user', true);
      const links = db.getLinks(i.guildId);
      if (!links[user.id]) throw new UserError('verify.noLink', { user: `<@${user.id}>` });
      delete links[user.id];
      db.save();
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      if (member && v.verifiedRole) await member.roles.remove(v.verifiedRole).catch(() => {});
      return reply(tr(g.language, 'verify.unlinked', { user: `<@${user.id}>` }));
    }
    case 'lookup': {
      const user = o.getUser('user', true);
      const l = db.getLinks(i.guildId)[user.id];
      if (!l) throw new UserError('verify.noLink', { user: `<@${user.id}>` });
      return reply(`<@${user.id}> = ${l.displayName} (@${l.username})\nhttps://www.roblox.com/users/${l.robloxId}/profile`);
    }
  }
}

function usernameModal() {
  return new ModalBuilder().setCustomId('verify:name').setTitle('توثيق روبلوكس').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('username')
      .setLabel('اكتب يوزرك في روبلوكس').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(3).setMaxLength(20)));
}

function ensureCanVerify(i) {
  const v = db.getGuild(i.guildId).verify;
  if (!v.verifiedRole) throw new UserError('verify.notConfigured');
  const l = db.getLinks(i.guildId)[i.user.id];
  if (l && i.member.roles.cache.has(v.verifiedRole)) throw new UserError('verify.alreadyVerified', { display: l.displayName, username: l.username });
}

async function onName(i) {
  ensureCanVerify(i);
  await i.deferReply({ flags: EPHEMERAL });
  const user = await roblox.findUserByName(i.fields.getTextInputValue('username').trim().replace(/^@/, ''));
  if (!user) {
    return i.editReply({ content: '❌ ما لقيت هذا اليوزر، تأكد منه.', components: [new ActionRowBuilder().addComponents(
      button('verify:start', 'اكتب اليوزر من جديد', ButtonStyle.Primary))] });
  }
  const embed = new EmbedBuilder().setColor(BLURPLE).setTitle('هل هذا حسابك؟')
    .setDescription(`**الاسم:** ${user.displayName}\n**اليوزر:** @${user.name}`);
  const avatar = await roblox.getAvatar(user.id);
  if (avatar) embed.setImage(avatar);
  return i.editReply({ embeds: [embed], components: [new ActionRowBuilder().addComponents(
    button(`verify:yes:${user.id}`, 'نعم', ButtonStyle.Success),
    button('verify:start', 'لا', ButtonStyle.Danger))] });
}

async function onYes(i, robloxId) {
  ensureCanVerify(i);
  await i.deferUpdate();
  const g = db.getGuild(i.guildId);
  const v = g.verify;
  const user = await roblox.getUser(robloxId);
  const done = (text, color) => i.editReply({ content: '', embeds: [new EmbedBuilder().setColor(color).setDescription(text)], components: [] });
  if (!user) return done('❌ ما قدرت أجيب الحساب، حاول مرة ثانية.', 0xed4245);

  const links = db.getLinks(i.guildId);
  if (!v.allowDuplicate && Object.entries(links).some(([id, l]) => l.robloxId === user.id && id !== i.user.id)) {
    return done(tr(g.language, 'verify.taken'), 0xed4245);
  }
  links[i.user.id] = { robloxId: user.id, username: user.name, displayName: user.displayName, at: Date.now() };
  db.save();

  const notes = ['✅ تم توثيقك.'];
  try {
    await i.member.roles.add(v.verifiedRole, 'Roblox verification');
    if (v.unverifiedRole) await i.member.roles.remove(v.unverifiedRole, 'Roblox verification');
  } catch { notes.push(tr(g.language, 'verify.roleFail')); }
  if (v.changeNickname) {
    const nick = buildNickname(v.nicknameFormat, user.displayName, user.name);
    try {
      await i.member.setNickname(nick, 'Roblox verification');
      notes.push(tr(g.language, 'verify.nickOk', { nick }));
    } catch { notes.push(tr(g.language, 'verify.nickFail')); }
  }
  if (v.logChannel) {
    const ch = await i.guild.channels.fetch(v.logChannel).catch(() => null);
    ch?.send({ allowedMentions: { parse: [] }, content: `✅ <@${i.user.id}> توثق بحساب ${user.displayName} (@${user.name}) | ${user.id}` }).catch(() => {});
  }
  return done(notes.join('\n'), 0x57f287);
}

async function handleComponent(i) {
  const [, action, ...rest] = i.customId.split(':');
  if (action === 'start') { ensureCanVerify(i); return i.showModal(usernameModal()); }
  if (action === 'name' && i.isModalSubmit()) return onName(i);
  if (action === 'yes') return onYes(i, rest[0]);
  if (action === 'help') {
    return i.reply({ flags: EPHEMERAL, content: '1. اضغط زر التوثيق.\n2. اكتب يوزرك في روبلوكس.\n3. إذا الصورة صورتك اضغط «نعم».' });
  }
  if (action === 'setup' || action === 'edit') {
    requireManage(i);
    const panel = readPanel(i);
    await i.deferReply({ flags: EPHEMERAL });
    const v = db.getGuild(i.guildId).verify;
    if (action === 'setup') {
      const [channelId, verifiedId, unverifiedId] = rest;
      if (v.channelId && v.channelId !== channelId) {
        const old = await i.guild.channels.fetch(v.channelId).catch(() => null);
        const msg = v.messageId && await old?.messages.fetch(v.messageId).catch(() => null);
        if (msg) await msg.delete().catch(() => {});
        v.messageId = null;
      }
      v.channelId = channelId;
      v.verifiedRole = verifiedId;
      v.unverifiedRole = unverifiedId === '0' ? null : unverifiedId;
    }
    v.panel = panel;
    db.save();
    const sent = await publishPanel(i.guild);
    return i.editReply({ content: tr(getLang(i.guildId), action === 'setup' ? 'verify.setupDone' : 'verify.editDone', { channel: `<#${v.channelId}>`, url: sent.url }) });
  }
  // أزرار النظام القديم
  return i.reply({ flags: EPHEMERAL, content: 'تغيّر نظام التوثيق، اضغط زر التوثيق من اللوحة.' });
}

function onMemberRemove(member) {
  const links = db.getLinks(member.guild.id);
  if (links[member.id]) { delete links[member.id]; db.save(); }
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'verify', handleComponent, onMemberRemove, publishPanel, buildNickname };
