// نظام توثيق روبلوكس بالكود في البايو | Roblox verification (bio code)
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const db = require('../db');
const { tr, getLang } = require('../i18n');
const oauth = require('../oauth');
const { UserError, parseColor, colorToHex, isHttpUrl, truncate } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const BLURPLE = 0x5865f2;

const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const data = new SlashCommandBuilder()
  .setName('verify')
  .setDescription('نظام توثيق روبلوكس | Roblox verification system')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((s) => s
    .setName('setup')
    .setDescription('إرسال لوحة التوثيق في روم | Send the verification panel to a channel')
    .addChannelOption((o) => o.setName('channel').setDescription('روم التوثيق | Verification channel').addChannelTypes(...channelTypes).setRequired(true))
    .addRoleOption((o) => o.setName('verified_role').setDescription('رتبة الموثّقين | Role given after verifying').setRequired(true))
    .addRoleOption((o) => o.setName('unverified_role').setDescription('رتبة تنسحب عند التوثيق (اختياري) | Role removed on verify (optional)')))
  .addSubcommand((s) => s
    .setName('edit')
    .setDescription('تعديل رسالة لوحة التوثيق | Edit the verification panel message'))
  .addSubcommand((s) => s
    .setName('settings')
    .setDescription('إعدادات التوثيق (بدون خيارات = عرض) | Verification settings (no options = show)')
    .addStringOption((o) => o.setName('nickname_format').setDescription('صيغة الاسم {display} {username} | Nickname format').setMaxLength(60))
    .addBooleanOption((o) => o.setName('change_nickname').setDescription('تغيير اسم العضو عند التوثيق | Change nickname on verify'))
    .addBooleanOption((o) => o.setName('allow_duplicate').setDescription('السماح بربط نفس حساب روبلوكس بأكثر من عضو | Allow one Roblox account on many members'))
    .addIntegerOption((o) => o.setName('code_minutes').setDescription('مدة صلاحية الكود بالدقائق | Code validity in minutes').setMinValue(3).setMaxValue(60))
    .addRoleOption((o) => o.setName('verified_role').setDescription('رتبة الموثّقين | Verified role'))
    .addRoleOption((o) => o.setName('unverified_role').setDescription('رتبة غير الموثّقين | Unverified role'))
    .addChannelOption((o) => o.setName('log_channel').setDescription('روم سجل التوثيق | Verification log channel').addChannelTypes(...channelTypes)))
  .addSubcommand((s) => s
    .setName('unlink')
    .setDescription('فك ربط حساب روبلوكس من عضو | Unlink a member from Roblox')
    .addUserOption((o) => o.setName('user').setDescription('العضو | Member').setRequired(true)))
  .addSubcommand((s) => s
    .setName('lookup')
    .setDescription('عرض حساب روبلوكس المرتبط بعضو | Show a member\'s linked Roblox account')
    .addUserOption((o) => o.setName('user').setDescription('العضو | Member').setRequired(true)));

// ---------- أدوات مساعدة | helpers ----------

function checkRole(guild, role) {
  if (role.id === guild.id || role.managed || !role.editable) {
    throw new UserError('verify.roleBad', { role: role.name });
  }
}

function buildNickname(format, display, username) {
  const render = (d) => format.replaceAll('{display}', d).replaceAll('{username}', username).trim();
  const len = (s) => Array.from(s).length;
  let nick = render(display);
  if (len(nick) > 32) {
    const chars = Array.from(display);
    const over = len(nick) - 32;
    const keep = Math.max(1, chars.length - over - 1);
    nick = render(chars.slice(0, keep).join('') + '…');
  }
  if (len(nick) > 32) nick = Array.from(nick).slice(0, 32).join('');
  return nick;
}

function panelPayload(guild) {
  const g = db.getGuild(guild.id);
  const lang = g.language;
  const p = g.verify.panel;
  const embed = new EmbedBuilder()
    .setTitle(p.title || tr(lang, 's.panelTitle'))
    .setDescription(p.description || tr(lang, 'verify.panelDesc'))
    .setColor(p.color ?? BLURPLE);
  if (p.image) embed.setImage(p.image);
  if (p.thumbnail) embed.setThumbnail(p.thumbnail);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verify:start').setLabel(tr(lang, 's.verifyBtn')).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('verify:help').setLabel(tr(lang, 's.helpBtn')).setStyle(ButtonStyle.Secondary),
  );
  return { embeds: [embed], components: [row] };
}

// ينشر أو يعدّل رسالة اللوحة | send or edit the panel message
async function publishPanel(guild) {
  const v = db.getGuild(guild.id).verify;
  const channel = await guild.channels.fetch(v.channelId).catch(() => null);
  if (!channel) throw new UserError('verify.channelFail');
  const payload = panelPayload(guild);
  try {
    if (v.messageId) {
      const msg = await channel.messages.fetch(v.messageId).catch(() => null);
      if (msg && msg.editable) { await msg.edit(payload); return msg; }
    }
    const sent = await channel.send(payload);
    v.messageId = sent.id;
    db.save();
    return sent;
  } catch (err) {
    if (err instanceof UserError) throw err;
    throw new UserError('verify.channelFail');
  }
}

async function deleteOldPanel(guild, channelId, messageId) {
  if (!channelId || !messageId) return;
  try {
    const ch = await guild.channels.fetch(channelId);
    const msg = await ch.messages.fetch(messageId);
    await msg.delete();
  } catch {}
}

function panelModal(customId, lang, p) {
  const modal = new ModalBuilder().setCustomId(customId).setTitle(truncate(tr(lang, 's.panelModalTitle'), 45));
  const field = (id, label, style, placeholder, value, max) => {
    const input = new TextInputBuilder()
      .setCustomId(id).setLabel(truncate(label, 45)).setStyle(style).setRequired(false)
      .setMaxLength(max).setPlaceholder(truncate(placeholder, 100));
    if (value) input.setValue(String(value).slice(0, max));
    return new ActionRowBuilder().addComponents(input);
  };
  const ph = tr(lang, 's.phDefault');
  modal.addComponents(
    field('title', tr(lang, 's.fTitle'), TextInputStyle.Short, ph, p.title, 256),
    field('description', tr(lang, 's.fDesc'), TextInputStyle.Paragraph, ph, p.description, 4000),
    field('color', tr(lang, 's.fColor'), TextInputStyle.Short, '#5865F2', p.color != null ? colorToHex(p.color) : '', 7),
    field('image', tr(lang, 's.fImage'), TextInputStyle.Short, 'https://...', p.image, 500),
    field('thumbnail', tr(lang, 's.fThumb'), TextInputStyle.Short, 'https://...', p.thumbnail, 500),
  );
  return modal;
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

// ---------- أوامر السلاش | slash commands ----------

async function execute(i) {
  console.log('[verify] command /verify', i.options.getSubcommand(), '| by', i.user.tag);
  try {
    return await executeInner(i);
  } catch (err) {
    if (!(err instanceof UserError)) console.error('[verify] command error:', err);
    throw err;
  }
}

async function executeInner(i) {
  requireManage(i);
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const v = g.verify;
  const o = i.options;

  switch (o.getSubcommand()) {
    case 'setup': {
      const channel = o.getChannel('channel', true);
      const verified = o.getRole('verified_role', true);
      const unverified = o.getRole('unverified_role');
      checkRole(i.guild, verified);
      if (unverified) checkRole(i.guild, unverified);
      const need = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];
      if (!channel.permissionsFor(i.guild.members.me)?.has(need)) {
        throw new UserError('err.botPerm', { perm: 'View Channel, Send Messages, Embed Links' });
      }
      return i.showModal(panelModal(`verify:setup:${channel.id}:${verified.id}:${unverified?.id ?? 0}`, lang, v.panel));
    }

    case 'edit': {
      if (!v.channelId) throw new UserError('verify.noSetup');
      return i.showModal(panelModal('verify:edit', lang, v.panel));
    }

    case 'settings': {
      const nf = o.getString('nickname_format');
      if (nf !== null) {
        if (!/\{(display|username)\}/.test(nf)) throw new UserError('verify.badFormat');
        v.nicknameFormat = nf.trim();
      }
      const cn = o.getBoolean('change_nickname'); if (cn !== null) v.changeNickname = cn;
      const ad = o.getBoolean('allow_duplicate'); if (ad !== null) v.allowDuplicate = ad;
      const cm = o.getInteger('code_minutes'); if (cm !== null) v.codeMinutes = cm;
      const vr = o.getRole('verified_role'); if (vr) { checkRole(i.guild, vr); v.verifiedRole = vr.id; }
      const ur = o.getRole('unverified_role'); if (ur) { checkRole(i.guild, ur); v.unverifiedRole = ur.id; }
      const lc = o.getChannel('log_channel'); if (lc) v.logChannel = lc.id;
      db.save();
      const yes = tr(lang, 's.yes'); const no = tr(lang, 's.no'); const none = '—';
      return i.reply({
        flags: EPHEMERAL,
        embeds: [new EmbedBuilder().setColor(BLURPLE).setTitle(tr(lang, 's.settingsTitle')).setDescription(tr(lang, 'verify.summary', {
          channel: v.channelId ? `<#${v.channelId}>` : none,
          verified: v.verifiedRole ? `<@&${v.verifiedRole}>` : none,
          unverified: v.unverifiedRole ? `<@&${v.unverifiedRole}>` : none,
          log: v.logChannel ? `<#${v.logChannel}>` : none,
          format: v.nicknameFormat,
          nick: v.changeNickname ? yes : no,
          dup: v.allowDuplicate ? yes : no,
          minutes: v.codeMinutes,
        }))],
      });
    }

    case 'unlink': {
      const user = o.getUser('user', true);
      const links = db.getLinks(i.guildId);
      if (!links[user.id]) throw new UserError('verify.noLink', { user: `<@${user.id}>` });
      delete links[user.id];
      db.save();
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      if (member && v.verifiedRole) await member.roles.remove(v.verifiedRole, 'Roblox unlink').catch(() => {});
      return i.reply({ flags: EPHEMERAL, content: tr(lang, 'verify.unlinked', { user: `<@${user.id}>` }) });
    }

    case 'lookup': {
      const user = o.getUser('user', true);
      const link = db.getLinks(i.guildId)[user.id];
      if (!link) throw new UserError('verify.noLink', { user: `<@${user.id}>` });
      return i.reply({
        flags: EPHEMERAL,
        content: tr(lang, 'verify.lookup', {
          user: `<@${user.id}>`, display: link.displayName, username: link.username, id: link.robloxId,
          url: `https://www.roblox.com/users/${link.robloxId}/profile`, ts: Math.floor(link.at / 1000),
        }),
      });
    }
  }
}

// ---------- الأزرار والنوافذ | buttons & modals ----------

async function handleComponent(i) {
  console.log('[verify] component', i.customId, '| by', i.user.tag);
  try {
    return await handleComponentInner(i);
  } catch (err) {
    if (!(err instanceof UserError)) console.error('[verify] component error:', err);
    throw err;
  }
}

async function handleComponentInner(i) {
  const [, action, ...rest] = i.customId.split(':');
  switch (action) {
    case 'start': return onStart(i);
    case 'paste': return onPaste(i);
    case 'pastesubmit': return onPasteSubmit(i);
    case 'help': return onHelp(i);
    case 'setup': return onSetupSubmit(i, rest);
    case 'edit': return onEditSubmit(i);
    case 'name':
    case 'check': return onOldButton(i); // أزرار قديمة | buttons from the old bio system
  }
}

function onOldButton(i) {
  return i.reply({
    flags: EPHEMERAL,
    content: 'تغيّر نظام التوثيق. اضغط زر التوثيق من اللوحة من جديد.\nThe verification system changed. Press the Verify button on the panel again.',
  });
}

async function onStart(i) {
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const v = g.verify;
  if (!v.verifiedRole) throw new UserError('verify.notConfigured');
  const link = db.getLinks(i.guildId)[i.user.id];
  if (link && i.member.roles.cache.has(v.verifiedRole)) {
    throw new UserError('verify.alreadyVerified', { display: link.displayName, username: link.username });
  }
  if (!oauth.isConfigured()) {
    return i.reply({
      flags: EPHEMERAL,
      content: '⚠️ التوثيق غير مكتمل الإعداد (ROBLOX_CLIENT_ID / ROBLOX_CLIENT_SECRET). بلّغ الإدارة.\n⚠️ Verification is not fully set up. Tell the staff.',
    });
  }

  const url = oauth.createLoginUrl({ guildId: i.guildId, userId: i.user.id, interaction: i });
  const manual = oauth.isManual();
  const embed = new EmbedBuilder().setColor(BLURPLE).setTitle(tr(lang, 's.stepsTitle')).setDescription(manual
    ? '**1.** اضغط «تسجيل الدخول بروبلوكس» ووافق.\n'
      + '**2.** بعدها تطلع صفحة ما تفتح (خطأ) — هذا طبيعي! انسخ **رابط الصفحة كامل** من شريط العنوان (فيه `code=`).\n'
      + '**3.** ارجع هنا، اضغط «📋 لصقت الرابط» والصقه.\n'
      + '⚠️ عندك **دقيقة وحدة** بس بعد الموافقة.\n\n'
      + '**1.** Press "Sign in with Roblox" and approve.\n'
      + '**2.** An error page will open — that is normal! Copy the **full page link** from the address bar (it has `code=`).\n'
      + '**3.** Come back, press "📋 I copied the link" and paste it.\n'
      + '⚠️ You only have **1 minute** after approving.'
    : '**1.** اضغط الزر تحت وسجّل دخول بروبلوكس ووافق.\n'
      + '**2.** ارجع للديسكورد، ويتوثق حسابك تلقائياً.\n\n'
      + '**1.** Press the button below, sign in to Roblox and approve.\n'
      + '**2.** Come back to Discord — you will be verified automatically.\n\n'
      + '⏳ 10 min',
  );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setLabel('Sign in with Roblox | تسجيل الدخول بروبلوكس').setStyle(ButtonStyle.Link).setURL(url),
  );
  if (manual) row.addComponents(new ButtonBuilder().setCustomId('verify:paste').setLabel('📋 لصقت الرابط | I copied the link').setStyle(ButtonStyle.Primary));
  row.addComponents(new ButtonBuilder().setCustomId('verify:help').setLabel(tr(lang, 's.helpBtn')).setStyle(ButtonStyle.Secondary));
  return i.reply({ flags: EPHEMERAL, embeds: [embed], components: [row] });
}

// الوضع اليدوي: نافذة لصق الرابط | manual mode: paste-the-link modal
async function onPaste(i) {
  const input = new TextInputBuilder()
    .setCustomId('link').setLabel('الصق الرابط كامل | Paste the full link').setStyle(TextInputStyle.Paragraph)
    .setRequired(true).setMinLength(10).setMaxLength(2000).setPlaceholder('http://localhost/oauth/callback?code=...');
  const modal = new ModalBuilder().setCustomId('verify:pastesubmit').setTitle('Roblox')
    .addComponents(new ActionRowBuilder().addComponents(input));
  return i.showModal(modal);
}

async function onPasteSubmit(i) {
  await i.deferReply({ flags: EPHEMERAL });
  try {
    const text = await oauth.completeManual(i.guildId, i.user.id, i.fields.getTextInputValue('link'));
    return i.editReply({ content: `✅ ${text}` });
  } catch (err) {
    if (err instanceof oauth.OAuthError) return i.editReply({ content: `❌ ${err.message}` });
    console.error('[verify] paste error:', err);
    return i.editReply({ content: '❌ صار خطأ، جرّب مرة ثانية.\n❌ Something went wrong, try again.' });
  }
}

// يُستدعى لمن العضو يخلص تسجيل الدخول بروبلوكس | called when the member finishes Roblox sign-in
oauth.onLogin(async ({ guildId, userId, interaction: i }, user) => {
  const g = db.getGuild(guildId);
  const lang = g.language;
  const v = g.verify;
  const guild = i.guild ?? await i.client.guilds.fetch(guildId);

  if (!v.allowDuplicate) {
    const taken = Object.entries(db.getLinks(guildId)).some(([discordId, l]) => l.robloxId === user.id && discordId !== userId);
    if (taken) {
      await i.editReply({ embeds: [new EmbedBuilder().setColor(0xed4245).setDescription(tr(lang, 'verify.taken'))], components: [] }).catch(() => {});
      throw new oauth.OAuthError(tr(lang, 'verify.taken'));
    }
  }

  const member = await guild.members.fetch(userId);
  db.getLinks(guildId)[userId] = { robloxId: user.id, username: user.username, displayName: user.displayName, at: Date.now() };
  db.save();

  const notes = [];
  try {
    if (v.verifiedRole) await member.roles.add(v.verifiedRole, 'Roblox verification');
    if (v.unverifiedRole && member.roles.cache.has(v.unverifiedRole)) await member.roles.remove(v.unverifiedRole, 'Roblox verification');
  } catch (err) {
    console.error('Role update failed:', err.message);
    notes.push(tr(lang, 'verify.roleFail'));
  }
  if (v.changeNickname) {
    const nick = buildNickname(v.nicknameFormat, user.displayName, user.username);
    try {
      await member.setNickname(nick, 'Roblox verification');
      notes.push(tr(lang, 'verify.nickOk', { nick }));
    } catch {
      notes.push(tr(lang, 'verify.nickFail'));
    }
  }

  if (v.logChannel) {
    const ch = await guild.channels.fetch(v.logChannel).catch(() => null);
    ch?.send({
      embeds: [new EmbedBuilder().setColor(0x57f287).setTitle(tr(lang, 's.logTitle')).setThumbnail(member.user.displayAvatarURL())
        .setDescription(tr(lang, 'verify.logBody', { user: `<@${userId}>`, display: user.displayName, username: user.username, id: user.id }))
        .setTimestamp()],
    }).catch(() => {});
  }

  const text = [tr(lang, 'verify.success', { display: user.displayName, username: user.username }), ...notes].join('\n\n');
  await i.editReply({ embeds: [new EmbedBuilder().setColor(0x57f287).setDescription(text)], components: [] }).catch(() => {});

  // نص صفحة الويب | web page text
  return `تم ربط حساب روبلوكس ${user.displayName} (@${user.username}) بحساب ديسكورد ${member.user.username}.\nارجع للديسكورد.\n\n`
    + `Roblox account ${user.displayName} (@${user.username}) is now linked to Discord account ${member.user.username}.\nYou can go back to Discord.`;
});

async function onHelp(i) {
  const lang = getLang(i.guildId);
  return i.reply({
    flags: EPHEMERAL,
    embeds: [new EmbedBuilder().setColor(BLURPLE).setTitle(tr(lang, 's.helpTitle')).setDescription(
      '**1.** اضغط زر التوثيق ثم «تسجيل الدخول بروبلوكس».\n'
      + '**2.** سجّل دخول بحسابك ووافق. نشوف بس اسم حسابك ورقمه، وما نطلب كلمة سر.\n'
      + '**3.** ارجع للديسكورد ويتوثق حسابك تلقائياً.\n\n'
      + '**1.** Press Verify, then "Sign in with Roblox".\n'
      + '**2.** Sign in and approve. We only see your username and ID — no password.\n'
      + '**3.** Come back to Discord and you are verified automatically.',
    )],
  });
}

async function onSetupSubmit(i, [channelId, verifiedId, unverifiedId]) {
  requireManage(i);
  const panel = readPanel(i);
  await i.deferReply({ flags: EPHEMERAL });
  const lang = getLang(i.guildId);
  const v = db.getGuild(i.guildId).verify;
  const old = { channelId: v.channelId, messageId: v.messageId };

  v.channelId = channelId;
  v.verifiedRole = verifiedId;
  v.unverifiedRole = unverifiedId === '0' ? null : unverifiedId;
  v.panel = panel;
  if (old.channelId !== channelId) v.messageId = null;
  db.save();

  const sent = await publishPanel(i.guild);
  if (old.channelId && old.channelId !== channelId) await deleteOldPanel(i.guild, old.channelId, old.messageId);
  return i.editReply({ content: tr(lang, 'verify.setupDone', { channel: `<#${channelId}>`, url: sent.url }) });
}

async function onEditSubmit(i) {
  requireManage(i);
  const panel = readPanel(i);
  await i.deferReply({ flags: EPHEMERAL });
  const g = db.getGuild(i.guildId);
  g.verify.panel = panel;
  db.save();
  const sent = await publishPanel(i.guild);
  return i.editReply({ content: tr(g.language, 'verify.editDone', { url: sent.url }) });
}

// عند خروج العضو نفك الربط ليقدر يوثق من جديد | on leave, free the link so the account can be re-verified
function onMemberRemove(member) {
  const links = db.getLinks(member.guild.id);
  if (links[member.id]) { delete links[member.id]; db.save(); }
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'verify', handleComponent, onMemberRemove, publishPanel, buildNickname };
