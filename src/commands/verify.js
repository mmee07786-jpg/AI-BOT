// نظام توثيق روبلوكس بالكود في البايو | Roblox verification (bio code)
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder,
  ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const db = require('../db');
const { tr, getLang } = require('../i18n');
const roblox = require('../roblox');
const { UserError, parseColor, colorToHex, isHttpUrl, truncate } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const BLURPLE = 0x5865f2;

// التوثيقات الجارية والتبريد | pending verifications and cooldowns (memory only)
const pending = new Map(); // `${guildId}:${userId}` -> { robloxId, username, displayName, code, expiresAt }
const lastCheck = new Map();
const checking = new Set(); // يمنع تشغيل فحصين بنفس الوقت لنفس العضو | one running check per member
const CHECK_ATTEMPTS = 12;  // عدد المحاولات | attempts
const CHECK_INTERVAL = 4000; // كل كم ميلي ثانية | ms between attempts (~48s total)
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pending) if (v.expiresAt < now) pending.delete(k);
  for (const [k, t] of lastCheck) if (now - t > 60_000) lastCheck.delete(k);
}, 60_000).unref();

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
  const [, action, ...rest] = i.customId.split(':');
  switch (action) {
    case 'start': return onStart(i);
    case 'name': return onNameSubmit(i);
    case 'check': return onCheck(i);
    case 'help': return onHelp(i);
    case 'setup': return onSetupSubmit(i, rest);
    case 'edit': return onEditSubmit(i);
  }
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
  const input = new TextInputBuilder()
    .setCustomId('username').setLabel(truncate(tr(lang, 's.fUsername'), 45)).setStyle(TextInputStyle.Short)
    .setRequired(true).setMinLength(3).setMaxLength(20).setPlaceholder('Roblox_Username');
  const modal = new ModalBuilder().setCustomId('verify:name').setTitle(truncate(tr(lang, 's.usernameModalTitle'), 45))
    .addComponents(new ActionRowBuilder().addComponents(input));
  return i.showModal(modal);
}

async function onNameSubmit(i) {
  await i.deferReply({ flags: EPHEMERAL });
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const v = g.verify;
  if (!v.verifiedRole) throw new UserError('verify.notConfigured');

  const name = i.fields.getTextInputValue('username').trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw new UserError('verify.invalidName');

  let user;
  try { user = await roblox.findUserByName(name); } catch (err) { console.error('Roblox lookup failed:', err.message); throw new UserError('verify.robloxDown'); }
  if (!user) throw new UserError('verify.notFound', { name });

  if (!v.allowDuplicate) {
    const taken = Object.entries(db.getLinks(i.guildId)).some(([discordId, l]) => l.robloxId === user.id && discordId !== i.user.id);
    if (taken) throw new UserError('verify.taken');
  }

  // نتأكد إن الكود مو موجود أصلاً بالبايو | make sure the code isn't already in the bio
  let existingBio = '';
  try { existingBio = (await roblox.getUser(user.id))?.description || ''; } catch {}
  let code = roblox.generateCode();
  for (let n = 0; n < 50 && roblox.bioHasCode(existingBio, code); n++) code = roblox.generateCode();

  pending.set(`${i.guildId}:${i.user.id}`, {
    robloxId: user.id, username: user.name, displayName: user.displayName, code,
    expiresAt: Date.now() + v.codeMinutes * 60_000,
  });

  const embed = new EmbedBuilder().setColor(BLURPLE).setTitle(tr(lang, 's.stepsTitle')).setDescription(
    `${tr(lang, 'verify.found', { display: user.displayName, username: user.name })}\n\n`
    + `**الخطوة 1 | Step 1:** انسخ الكود | Copy the code\n\`\`\`\n${code}\n\`\`\`\n`
    + `**الخطوة 2 | Step 2:** افتح بروفايلك بروبلوكس ← الصق الكود بوصف الحساب (About) ← Save.\n`
    + `اكتبه لحاله ككلمة منفصلة (مو ملصوق بكلمة ثانية).\n`
    + `Open your Roblox profile → paste the code in About → Save. Keep it as a separate word.\n\n`
    + `**الخطوة 3 | Step 3:** ارجع هنا واضغط تحقق، والبوت يظل يفحص بروفايلك تلقائياً.\n`
    + `Come back and press Check — the bot keeps re-checking your profile automatically.\n\n`
    + `⏳ ${v.codeMinutes} min`,
  );
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('verify:check').setLabel(tr(lang, 's.checkBtn')).setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('verify:help').setLabel(tr(lang, 's.helpBtn')).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setLabel(tr(lang, 's.openProfile')).setStyle(ButtonStyle.Link).setURL(`https://www.roblox.com/users/${user.id}/profile`),
  );
  return i.editReply({ embeds: [embed], components: [row] });
}

async function onCheck(i) {
  await i.deferUpdate();
  const g = db.getGuild(i.guildId);
  const lang = g.language;
  const v = g.verify;
  const key = `${i.guildId}:${i.user.id}`;
  const warn = (k, vars) => i.followUp({ flags: EPHEMERAL, content: tr(lang, k, vars) });

  const p = pending.get(key);
  if (!p || p.expiresAt < Date.now()) { pending.delete(key); return warn('verify.noPending'); }
  if (checking.has(key)) return warn('verify.cooldown');
  checking.add(key);

  // رسالة حالة وحدة نحدّثها | one status message we keep editing
  let status = null;
  const setStatus = async (content) => {
    try {
      if (!status) status = await i.followUp({ flags: EPHEMERAL, content });
      else await i.webhook.editMessage(status.id, { content });
    } catch {}
  };

  try {
    let user = null;
    let lastBio = null;
    let found = false;
    let tries = 0;

    for (let n = 1; n <= CHECK_ATTEMPTS; n++) {
      tries = n;
      let res = null;
      try { res = await roblox.getUser(p.robloxId); } catch (err) { console.error('Roblox fetch failed:', err.message); }
      if (res) {
        user = res;
        lastBio = res.description;
        console.log('[verify] try', n, '| expected:', JSON.stringify(p.code), '| bio:', JSON.stringify(res.description), '| name:', res.name);
        if (roblox.bioHasCode(res.description, p.code)) { found = true; break; }
      }
      if (n < CHECK_ATTEMPTS) {
        await setStatus(`⏳ جاري فحص بروفايلك... | Checking your profile... (${n}/${CHECK_ATTEMPTS})`);
        await sleep(CHECK_INTERVAL);
      }
    }

    if (!found) {
      if (lastBio === null) return setStatus(tr(lang, 'verify.robloxDown'));
      const shown = lastBio.trim() ? truncate(lastBio.replace(/`/g, "'"), 300) : '(فاضي | empty)';
      return setStatus([
        `❌ ما لكيت الكود \`${p.code}\` بوصف حسابك (${tries} محاولات).`,
        `❌ Couldn't find the code \`${p.code}\` in your description (${tries} tries).`,
        `\nالبوت شاف هذا الوصف | The bot saw:\n\`\`\`\n${shown}\n\`\`\``,
        `• اكتب الكود لحاله ككلمة منفصلة واضغط Save، وبعدين اضغط تحقق.`,
        `• Write the code as a separate word, press Save, then press Check.`,
      ].join('\n'));
    }

    // ✅ نجح التحقق | verified
    pending.delete(key);
    await setStatus('✅ تم التحقق | Verified');
    const member = await i.guild.members.fetch(i.user.id);
    db.getLinks(i.guildId)[i.user.id] = { robloxId: user.id, username: user.name, displayName: user.displayName, at: Date.now() };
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
      const nick = buildNickname(v.nicknameFormat, user.displayName, user.name);
      try {
        await member.setNickname(nick, 'Roblox verification');
        notes.push(tr(lang, 'verify.nickOk', { nick }));
      } catch {
        notes.push(tr(lang, 'verify.nickFail'));
      }
    }

    if (v.logChannel) {
      const ch = await i.guild.channels.fetch(v.logChannel).catch(() => null);
      ch?.send({
        embeds: [new EmbedBuilder().setColor(0x57f287).setTitle(tr(lang, 's.logTitle')).setThumbnail(i.user.displayAvatarURL())
          .setDescription(tr(lang, 'verify.logBody', { user: `<@${i.user.id}>`, display: user.displayName, username: user.name, id: user.id }))
          .setTimestamp()],
      }).catch(() => {});
    }

    const text = [tr(lang, 'verify.success', { display: user.displayName, username: user.name }), ...notes].join('\n\n');
    return i.editReply({ embeds: [new EmbedBuilder().setColor(0x57f287).setDescription(text)], components: [] });
  } finally {
    checking.delete(key);
  }
}

async function onHelp(i) {
  const lang = getLang(i.guildId);
  return i.reply({
    flags: EPHEMERAL,
    embeds: [new EmbedBuilder().setColor(BLURPLE).setTitle(tr(lang, 's.helpTitle')).setDescription(tr(lang, 'verify.help'))],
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
