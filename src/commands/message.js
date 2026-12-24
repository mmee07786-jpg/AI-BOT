// أمر /رسالة: كتابة، معاينة، ثم إرسال رسالة عادية
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ChannelSelectMenuBuilder, MentionableSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const crypto = require('crypto');

const EPHEMERAL = MessageFlags.Ephemeral;
const MAX_CHARS = 1_000_000;
const PART = 2000; // حد رسالة ديسكورد
const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const drafts = new Map(); // المسودات بالذاكرة وتنمسح بعد ساعتين

class Notice extends Error {}
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary, disabled = false) =>
  new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);

const data = new SlashCommandBuilder()
  .setName('رسالة')
  .setDescription('إرسال رسالة باسم البوت')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addChannelOption((o) => o.setName('الروم').setDescription('وين تنرسل الرسالة').addChannelTypes(...channelTypes).setRequired(true))
  .addMentionableOption((o) => o.setName('المنشن').setDescription('منشن بنهاية الرسالة (اختياري)'))
  .addAttachmentOption((o) => o.setName('ملف').setDescription('ملف txt للنصوص الطويلة جداً (اختياري)'));

function splitText(text, max = PART) {
  const parts = [];
  let rest = text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
    if (cut < max / 2) {
      cut = max;
      const code = rest.charCodeAt(cut - 1);
      if (code >= 0xd800 && code <= 0xdbff) cut--; // لا نقص الإيموجي من النص
    }
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^[\n ]/, '');
  }
  parts.push(rest);
  return parts.filter((p) => p.trim());
}

const mentionText = (d) => [
  d.everyone && '@everyone', d.here && '@here',
  ...[...d.roles].map((id) => `<@&${id}>`), ...[...d.users].map((id) => `<@${id}>`),
].filter(Boolean).join(' ');

// الرسائل مثل ما راح تنرسل، والمنشن بآخر وحدة
function build(d) {
  const parts = splitText(d.text);
  const mentions = mentionText(d);
  if (mentions) {
    const last = parts[parts.length - 1];
    if (last.length + mentions.length + 1 <= PART) parts[parts.length - 1] = `${last}\n${mentions}`;
    else parts.push(...splitText(mentions));
  }
  return parts;
}

function addMention(d, guild, id, isRole) {
  if (id === guild.id) d.everyone = true;
  else (isRole ? d.roles : d.users).add(id);
}

function preview(d, notice = '') {
  const parts = build(d);
  d.page = Math.min(Math.max(d.page, 0), parts.length - 1);
  const info = new EmbedBuilder().setColor(0x5865f2).setTitle('👁️ معاينة (تطلع لك فقط)')
    .setDescription(`📍 **الروم:** <#${d.channelId}>\n📣 **المنشن:** ${mentionText(d) || 'بدون'}\n`
      + `📝 **الحروف:** ${d.text.length.toLocaleString('en')} • **عدد الرسائل:** ${parts.length}`
      + (notice ? `\n\n${notice}` : ''));
  const id = d.id;
  const components = [
    row(btn(`msg:send:${id}`, 'إرسال الآن', ButtonStyle.Success), btn(`msg:cancel:${id}`, 'إلغاء', ButtonStyle.Danger),
      btn(`msg:edit:${id}`, 'تعديل الرسالة', ButtonStyle.Primary), btn(`msg:mention:${id}`, 'تعديل المنشن'),
      btn(`msg:room:${id}`, 'تغيير الروم')),
    row(btn(`msg:more:${id}`, '➕ تكملة النص'),
      ...(parts.length > 1 ? [btn(`msg:prev:${id}`, '◀️', ButtonStyle.Secondary, d.page === 0),
        btn(`msg:next:${id}`, `▶️ ${d.page + 1}/${parts.length}`, ButtonStyle.Secondary, d.page === parts.length - 1)] : [])),
  ];
  return { content: parts[d.page], embeds: [info], components, allowedMentions: { parse: [] } };
}

// نافذة الكتابة: 5 خانات × 4000 حرف
function textModal(id, mode, text = '') {
  const chunks = text ? splitText(text, 4000) : [];
  const m = new ModalBuilder().setCustomId(`msg:${mode}:${id}`).setTitle(mode === 'append' ? 'تكملة النص' : 'اكتب رسالتك');
  for (let n = 0; n < 5; n++) {
    const input = new TextInputBuilder().setCustomId(`t${n}`).setLabel(n ? `تكملة ${n} (اختياري)` : 'الرسالة')
      .setStyle(TextInputStyle.Paragraph).setMaxLength(4000).setRequired(n === 0);
    if (chunks[n]) input.setValue(chunks[n]);
    m.addComponents(row(input));
  }
  return m;
}

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return i.reply({ content: '❌ ما عندك صلاحية.', flags: EPHEMERAL });
  for (const [key, d] of drafts) if (Date.now() - d.at > 2 * 3600_000) drafts.delete(key);

  const id = crypto.randomBytes(4).toString('hex');
  const d = { id, userId: i.user.id, channelId: i.options.getChannel('الروم', true).id, text: '', everyone: false, here: false,
    roles: new Set(), users: new Set(), page: 0, at: Date.now() };
  const mention = i.options.getMentionable('المنشن');
  if (mention) addMention(d, i.guild, mention.id, i.guild.roles.cache.has(mention.id));
  drafts.set(id, d);

  const file = i.options.getAttachment('ملف');
  if (!file) return i.showModal(textModal(id, 'write'));

  await i.deferReply({ flags: EPHEMERAL });
  if (!file.name.toLowerCase().endsWith('.txt') || file.size > 4_000_000) return i.editReply({ content: '❌ لازم ملف txt وحجمه أقل من 4MB.' });
  const text = (await (await fetch(file.url)).text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
  if (!text || text.length > MAX_CHARS) return i.editReply({ content: '❌ الملف فارغ أو أكثر من مليون حرف.' });
  d.text = text;
  return i.editReply(preview(d));
}

async function checkSend(i, d) {
  const channel = await i.guild.channels.fetch(d.channelId).catch(() => null);
  if (!channel) throw new Notice('❌ الروم مو موجود، غيره.');
  const mine = channel.permissionsFor(i.member);
  if (!mine?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) throw new Notice('❌ ما تكدر ترسل بهذا الروم.');
  const bot = channel.permissionsFor(i.guild.members.me);
  if (!bot?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) throw new Notice('❌ البوت ما يكدر يرسل بهذا الروم.');
  const mass = d.everyone || d.here || [...d.roles].some((r) => !i.guild.roles.cache.get(r)?.mentionable);
  if (mass && !mine.has(PermissionFlagsBits.MentionEveryone)) throw new Notice('❌ ما عندك صلاحية هذا المنشن.');
  if (mass && !bot.has(PermissionFlagsBits.MentionEveryone)) throw new Notice('❌ أعطِ البوت صلاحية «منشن الجميع» حتى يشتغل المنشن.');
  return channel;
}

async function send(i, d) {
  const channel = await checkSend(i, d);
  drafts.delete(d.id); // يمنع الإرسال مرتين
  const parts = build(d);
  await i.update({ content: `⏳ جاري إرسال ${parts.length} رسالة...`, embeds: [], components: [] });
  const ping = { parse: d.everyone || d.here ? ['everyone'] : [], users: [...d.users], roles: [...d.roles] };
  // المنشن يتنبه فقط من القسم المضاف بالنهاية
  const tail = mentionText(d);
  let sent = 0;
  try {
    for (let n = 0; n < parts.length; n++) {
      const isTail = tail && n === parts.length - 1;
      await channel.send({ content: parts[n], allowedMentions: isTail ? ping : { parse: [] } });
      sent++;
    }
  } catch (err) {
    console.error('[message]', err.message);
    drafts.set(d.id, d);
    return i.editReply({ content: `❌ توقف الإرسال بعد ${sent} من ${parts.length}: ${err.message}` });
  }
  return i.editReply({ content: `✅ انرسلت بـ <#${channel.id}>` }).catch(() => {});
}

async function onComponent(i) {
  const [, act, id] = i.customId.split(':');
  const d = drafts.get(id);
  if (!d || d.userId !== i.user.id) throw new Notice('⌛ انتهت المسودة، اكتب /رسالة من جديد.');
  d.at = Date.now();

  if (i.isModalSubmit()) {
    const typed = [0, 1, 2, 3, 4].map((n) => i.fields.getTextInputValue(`t${n}`)).filter((t) => t.trim()).join('\n').trim();
    if (!typed) throw new Notice('❌ الرسالة فارغة.');
    const text = act === 'append' ? `${d.text}\n${typed}` : typed;
    if (text.length > MAX_CHARS) throw new Notice('❌ أكثر من مليون حرف.');
    d.text = text;
    d.page = 0;
    return i.isFromMessage() ? i.update(preview(d)) : i.reply({ flags: EPHEMERAL, ...preview(d) });
  }

  switch (act) {
    case 'send': return send(i, d);
    case 'cancel':
      drafts.delete(id);
      return i.update({ content: '🚫 تم الإلغاء.', embeds: [], components: [] });
    case 'edit':
      if (d.text.length > 18000) throw new Notice('⚠️ النص أطول من نافذة التعديل. ألغِ وارفع ملف txt معدل.');
      return i.showModal(textModal(id, 'write', d.text));
    case 'more': return i.showModal(textModal(id, 'append'));
    case 'prev': d.page--; return i.update(preview(d));
    case 'next': d.page++; return i.update(preview(d));
    case 'mention':
      return i.update({ content: `📣 المنشن الحالي: ${mentionText(d) || 'بدون'}`, embeds: [], allowedMentions: { parse: [] }, components: [
        row(new MentionableSelectMenuBuilder().setCustomId(`msg:pick:${id}`).setPlaceholder('أضف رتب أو أعضاء').setMinValues(1).setMaxValues(25)),
        row(btn(`msg:everyone:${id}`, '@everyone', d.everyone ? ButtonStyle.Success : ButtonStyle.Secondary),
          btn(`msg:here:${id}`, '@here', d.here ? ButtonStyle.Success : ButtonStyle.Secondary),
          btn(`msg:clear:${id}`, 'مسح المنشنات', ButtonStyle.Danger), btn(`msg:back:${id}`, 'تم', ButtonStyle.Primary))] });
    case 'pick':
      for (const v of i.values) addMention(d, i.guild, v, i.roles.has(v));
      return i.update(preview(d, '✅ تمت إضافة المنشن.'));
    case 'everyone': d.everyone = !d.everyone; return i.update(preview(d));
    case 'here': d.here = !d.here; return i.update(preview(d));
    case 'clear':
      d.everyone = d.here = false; d.roles.clear(); d.users.clear();
      return i.update(preview(d, '✅ انمسحت المنشنات.'));
    case 'room':
      return i.update({ content: '📍 اختر الروم الجديد:', embeds: [], components: [
        row(new ChannelSelectMenuBuilder().setCustomId(`msg:setroom:${id}`).setChannelTypes(channelTypes)),
        row(btn(`msg:back:${id}`, 'رجوع'))] });
    case 'setroom': d.channelId = i.values[0]; return i.update(preview(d, '✅ تغير الروم.'));
    case 'back': return i.update(preview(d));
  }
}

async function handleComponent(i) {
  try { await onComponent(i); }
  catch (err) {
    if (!(err instanceof Notice)) console.error('[message]', err);
    const payload = { content: err instanceof Notice ? err.message : '❌ صار خطأ.', flags: EPHEMERAL };
    await (i.deferred || i.replied ? i.followUp(payload) : i.reply(payload)).catch(() => {});
  }
}

module.exports = { commands: [{ data, execute }], componentPrefix: 'msg', handleComponent };
