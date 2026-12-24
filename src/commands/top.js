// التوبات عبر ويب هوك | Top boards posted through webhooks
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, WebhookClient, MessageFlags,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ChannelSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle,
} = require('discord.js');
const db = require('../db');
const { tr } = require('../i18n');
const { UserError, parseColor, colorToHex, isHttpUrl, truncate } = require('../utils');
const clear = require('./clear');

const EPHEMERAL = MessageFlags.Ephemeral;
const MAX_TOPS = 25; // حد قائمة ديسكورد
const MAX_ENTRIES = 30;
const REFRESH_MS = 5 * 60 * 1000;
const DEFAULT_COLOR = 0x5865f2;
const WEBHOOK_RE = /discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)/i;
const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const allowedMentions = { parse: [] }; // المنشن يظهر بدون تنبيه

const keyOf = (name) => String(name).trim().toLowerCase().slice(0, 80);

// ---------- الأمر ----------

const data = new SlashCommandBuilder()
  .setName('top')
  .setDescription('لوحة التحكم بالتوبات')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false);

// ---------- أدوات | helpers ----------

class Notice extends Error {}

function mentionOf(entry) {
  const parts = [];
  if (entry.user) parts.push(`<@${entry.user}>`);
  if (entry.role) parts.push(`<@&${entry.role}>`);
  if (entry.text) parts.push(entry.text);
  return parts.join(' ');
}

// ---------- أعداد الأعضاء | member counts ----------

async function countMembers(client, entry) {
  const guild = client.guilds.cache.get(entry.serverId);
  if (guild) {
    try {
      if (guild.members.cache.size < guild.memberCount) await guild.members.fetch();
      entry.count = guild.members.cache.filter((m) => !m.user.bot).size; // بدون البوتات
      entry.approx = false;
    } catch (err) { console.error('[top] members:', err.message); }
    return;
  }
  // البوت مو داخل السيرفر: عدد تقريبي من الرابط ويشمل البوتات
  const invite = await client.fetchInvite(entry.code).catch(() => null);
  if (invite?.guild?.id === entry.serverId && invite.memberCount != null) {
    entry.count = invite.memberCount;
    entry.approx = true;
  }
}

async function serverFields(client, top, current, raw) {
  const code = raw.replace(/\/+$/, '').split('/').pop().split('?')[0];
  const invite = await client.fetchInvite(code).catch(() => null);
  if (!invite?.guild) throw new Notice('❌ رابط السيرفر غير صالح أو منتهي.');
  if (top.entries.some((e) => e !== current && e.serverId === invite.guild.id)) throw new Notice('❌ هذا السيرفر مضاف مسبقاً.');
  const fields = { serverId: invite.guild.id, code, count: invite.memberCount ?? 0, approx: true };
  await countMembers(client, fields);
  return fields;
}

const isAuto = (top) => top.entries.some((e) => e.serverId);
// الأكثر أعضاء أولاً، والعناصر اليدوية بالأخير
function sortEntries(top) {
  if (isAuto(top)) top.entries.sort((a, b) => (b.count ?? -1) - (a.count ?? -1));
}
const signature = (top) => JSON.stringify(top.entries.map((e) => [e.name, e.user, e.count, e.approx]));

// ---------- النشر | publishing ----------

function buildEmbed(guild, top) {
  const lang = db.getGuild(guild.id).language;
  const lines = top.entries.map((e, idx) => {
    const m = mentionOf(e);
    const count = e.serverId ? ` — ${e.approx ? '≈' : ''}${e.count} 👥` : '';
    return `${idx + 1}. ${e.name}${m ? ` - ${m}` : ''}${count}`;
  });
  const description = lines.length ? lines.join('\n') : tr(lang, 's.noEntries');
  if (description.length > 4000) throw new UserError('top.tooLong');
  const embed = new EmbedBuilder().setTitle(top.title || top.name).setDescription(description).setColor(top.color ?? DEFAULT_COLOR).setTimestamp();
  if (top.thumbnail) embed.setThumbnail(top.thumbnail);
  if (top.image) embed.setImage(top.image);
  if (top.footer) embed.setFooter({ text: top.footer });
  return embed;
}

async function createWebhook(guild, channelId) {
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!channel) throw new UserError('top.channelGone');
  if (!channel.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.ManageWebhooks)) {
    throw new UserError('err.botPerm', { perm: 'Manage Webhooks' });
  }
  return channel.createWebhook({ name: 'Tops', reason: 'Tops board' });
}

async function getHook(guild, top) {
  if (!top.webhookId || !top.webhookToken) {
    const wh = await createWebhook(guild, top.channelId);
    top.webhookId = wh.id;
    top.webhookToken = wh.token;
    db.save();
  }
  return new WebhookClient({ id: top.webhookId, token: top.webhookToken });
}

async function send(guild, top, { repost = false } = {}) {
  sortEntries(top);
  const embed = buildEmbed(guild, top);
  const sig = signature(top);
  const username = truncate(top.webhookName || 'Tops', 80);
  const avatarURL = top.avatar || undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const hook = await getHook(guild, top);
    try {
      if (top.messageId && !repost) {
        try {
          await hook.editMessage(top.messageId, { content: top.content || '', embeds: [embed], allowedMentions });
          top.sig = sig;
          db.save();
          return;
        } catch (err) {
          if (err.code !== 10008) throw err; // الرسالة انحذفت: نرسل جديدة
        }
      }
      const previous = top.messageId;
      const sent = await hook.send({ content: top.content || undefined, embeds: [embed], username, avatarURL, allowedMentions });
      top.messageId = sent.id;
      top.sig = sig;
      db.save();
      if (previous) await hook.deleteMessage(previous).catch(() => {});
      return;
    } catch (err) {
      const gone = err.code === 10015 || err.code === 50027;
      if (gone && !top.external && attempt === 0) {
        top.webhookId = null; top.webhookToken = null; top.messageId = null;
        continue;
      }
      if (gone) throw new UserError('top.webhookGone');
      if (err.code === 50013 || err.code === 50001) throw new UserError('err.botPerm', { perm: 'Manage Webhooks' });
      throw err;
    } finally {
      hook.destroy();
    }
  }
}

// نشر واحد بالدور لكل توب حتى ما تتكرر الرسالة
const queues = new WeakMap();
function publish(guild, top, options) {
  const next = (queues.get(top) ?? Promise.resolve()).catch(() => {}).then(() => send(guild, top, options));
  queues.set(top, next);
  return next;
}

const ready = (top) => Boolean(top.channelId || top.webhookId);
async function sync(guild, top) {
  if (ready(top)) await publish(guild, top);
  db.save();
}

function messageUrl(guildId, top) {
  return top.channelId && top.messageId ? `https://discord.com/channels/${guildId}/${top.channelId}/${top.messageId}` : null;
}

// ---------- اللوحة | panel ----------

const newId = () => Math.random().toString(36).slice(2, 8);
function getTops(guildId) {
  const g = db.getGuild(guildId);
  let changed = false;
  for (const top of Object.values(g.tops)) {
    if (!top.id) { top.id = newId(); changed = true; }
    for (const e of top.entries) if (!e.id) { e.id = newId(); changed = true; }
  }
  if (changed) db.save();
  return g.tops;
}
const findTop = (guildId, id) => Object.values(getTops(guildId)).find((t) => t.id === id);

const row = (...c) => new ActionRowBuilder().addComponents(...c);
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const menu = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options));
const panelEmbed = (title, text) => new EmbedBuilder().setColor(DEFAULT_COLOR).setTitle(truncate(title, 256)).setDescription(truncate(text, 4000));

function home(guildId, notice = '') {
  const tops = Object.values(getTops(guildId)).slice(0, 25);
  const components = [];
  if (tops.length) {
    components.push(menu('tops:pick', 'اختر توب...', tops.map((t) => ({ label: truncate(t.name, 100), value: t.id, description: `${t.entries.length} سيرفر` }))));
  }
  components.push(row(btn('tops:new', '➕ إنشاء توب', ButtonStyle.Success)));
  return { content: notice, embeds: [panelEmbed('🏆 لوحة التوبات', tops.length ? 'اختر توب من القائمة أو أنشئ واحد جديد.' : 'ما عندك توبات بعد.')], components };
}

function topPage(guildId, top, notice = '') {
  sortEntries(top);
  const url = messageUrl(guildId, top);
  const lines = top.entries.map((e, n) => `${n + 1}. ${e.name} ${mentionOf(e)}${e.serverId ? ` — ${e.approx ? '≈' : ''}${e.count} 👥` : ''}`);
  const text = `**الروم:** ${top.channelId ? `<#${top.channelId}>` : top.webhookId ? 'ويب هوك خارجي' : '⚠️ حدده من القائمة تحت'}`
    + `${url ? ` — [الرسالة](${url})` : ''}\n**السيرفرات:** ${top.entries.length}/${MAX_ENTRIES}\n\n${lines.join('\n')}`;
  const components = [];
  for (let n = 0; n < Math.min(top.entries.length, 50); n += 25) {
    components.push(menu(`tops:entry:${top.id}:${n}`, `تعديل أو حذف سيرفر (${n + 1}-${Math.min(n + 25, top.entries.length)})`,
      top.entries.slice(n, n + 25).map((e, k) => ({ label: truncate(`${n + k + 1}. ${e.name}`, 100), value: e.id }))));
  }
  components.push(row(new ChannelSelectMenuBuilder().setCustomId(`tops:room:${top.id}`).setChannelTypes(channelTypes).setPlaceholder('📍 تحديد أو تغيير الروم')));
  components.push(row(
    btn(`tops:add:${top.id}`, '➕ إضافة سيرفر', ButtonStyle.Success), btn(`tops:style:${top.id}`, '🎨 الشكل', ButtonStyle.Primary),
    btn(`tops:hook:${top.id}`, '🪝 الويب هوك', ButtonStyle.Primary), btn(`tops:refresh:${top.id}`, '🔄 تحديث')));
  components.push(row(btn(`tops:ask:${top.id}:clear`, '🧹 مسح الكل', ButtonStyle.Danger),
    btn(`tops:ask:${top.id}:delete`, '🗑️ حذف التوب', ButtonStyle.Danger), btn('tops:home', '⬅️ رجوع')));
  return { content: notice, embeds: [panelEmbed(`🛠️ ${top.name}`, text)], components };
}

function modal(id, title, fields) {
  return new ModalBuilder().setCustomId(id).setTitle(truncate(title, 45)).addComponents(
    ...fields.map(([key, label, value, max, required, long]) => {
      const input = new TextInputBuilder().setCustomId(key).setLabel(label).setMaxLength(max)
        .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(required));
      if (value) input.setValue(String(value).slice(0, max));
      return row(input);
    }));
}
const entryModal = (top, e) => modal(`tops:saveentry:${top.id}:${e?.id ?? 0}`, e ? 'تعديل سيرفر' : 'إضافة سيرفر', [
  ['name', 'اسم الكلان', e?.name, 100, true],
  ['invite', 'رابط السيرفر (ما يظهر)', e?.code ? `discord.gg/${e.code}` : '', 100],
  ['owner', 'أيدي الأونر', e?.user, 20],
  ['text', 'نص إضافي (اختياري)', e?.text, 100],
  ['position', 'المركز (للتوب اليدوي فقط)', '', 2],
]);

async function saveEntry(i, top, entryId) {
  const get = (k) => i.fields.getTextInputValue(k).trim();
  const current = top.entries.find((e) => e.id === entryId);
  if (entryId !== '0' && !current) throw new Notice('❌ هذا السيرفر انحذف.');
  const [name, invite, owner, text, position] = ['name', 'invite', 'owner', 'text', 'position'].map(get);
  if (!name) throw new Notice('❌ اكتب اسم الكلان.');
  if (owner && !/^\d{17,20}$/.test(owner)) throw new Notice('❌ أيدي الأونر غير صحيح.');
  const server = invite && !(current?.serverId && invite === `discord.gg/${current.code}`)
    ? await serverFields(i.client, top, current, invite) : {};
  if (!current && top.entries.length >= MAX_ENTRIES) throw new Notice(`❌ الحد الأقصى ${MAX_ENTRIES} سيرفر.`);

  const entry = current ?? { id: newId(), role: null };
  Object.assign(entry, { name, text: text || null, user: owner || null }, server);
  if (current && !invite) for (const k of ['serverId', 'code', 'count', 'approx']) delete entry[k];
  // إذا البوت داخل السيرفر وما كتبت أيدي، ياخذ الأونر تلقائياً
  if (!entry.user && entry.serverId) entry.user = i.client.guilds.cache.get(entry.serverId)?.ownerId ?? null;

  const pos = parseInt(position, 10);
  if (current && pos > 0) top.entries.splice(top.entries.indexOf(entry), 1);
  if (!current || pos > 0) top.entries.splice(pos > 0 ? pos - 1 : top.entries.length, 0, entry);
  db.save();
  return entry.approx ? '⚠️ انحفظ. العدد تقريبي ويشمل البوتات لأن البوت ما يكدر يقرأ أعضاء السيرفر.' : '✅ انحفظ.';
}

async function setRoom(guild, top, channelId) {
  const old = { channelId: top.channelId, webhookId: top.webhookId, webhookToken: top.webhookToken, messageId: top.messageId, external: top.external };
  const wh = await createWebhook(guild, channelId);
  Object.assign(top, { channelId, webhookId: wh.id, webhookToken: wh.token, messageId: null, external: false });
  try { await publish(guild, top); }
  catch (err) { Object.assign(top, old); await wh.delete().catch(() => {}); throw err; }
  db.save();
  await removePosted(old);
}

// يحذف الرسالة المنشورة (والويب هوك إذا البوت هو اللي سواه)
async function removePosted(t) {
  if (!t.webhookId || !t.webhookToken) return;
  const hook = new WebhookClient({ id: t.webhookId, token: t.webhookToken });
  if (t.messageId) await hook.deleteMessage(t.messageId).catch(() => {});
  if (!t.external) await hook.delete('Top removed').catch(() => {});
  hook.destroy();
}

async function onComponent(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new Notice('❌ للإدارة فقط.');
  const [, act, id, extra] = i.customId.split(':');
  const gid = i.guildId;
  const g = db.getGuild(gid);
  if (act === 'home') return i.update(home(gid));
  if (act === 'new') {
    return i.showModal(modal('tops:create', 'إنشاء توب', [
      ['name', 'اسم التوب', '', 60, true], ['webhook', 'رابط ويب هوك جاهز (اختياري)', '', 200]]));
  }
  if (act === 'create') {
    await i.deferUpdate();
    const name = i.fields.getTextInputValue('name').trim();
    const url = i.fields.getTextInputValue('webhook').trim();
    const key = keyOf(name);
    if (!key) throw new Notice('❌ اسم غير صالح.');
    if (g.tops[key]) throw new Notice('❌ هذا الاسم موجود.');
    if (Object.keys(g.tops).length >= MAX_TOPS) throw new Notice(`❌ الحد الأقصى ${MAX_TOPS} توب.`);
    const m = url ? WEBHOOK_RE.exec(url) : null;
    if (url && !m) throw new Notice('❌ رابط الويب هوك غير صحيح.');
    const top = { id: newId(), name, title: name, channelId: null, webhookId: m?.[1] ?? null, webhookToken: m?.[2] ?? null,
      external: Boolean(m), messageId: null, color: null, webhookName: null, avatar: null, image: null, thumbnail: null, footer: null, content: null, entries: [] };
    if (m) await publish(i.guild, top);
    g.tops[key] = top;
    db.save();
    return i.editReply(topPage(gid, top, '✅ تم إنشاء التوب.'));
  }

  const top = findTop(gid, act === 'pick' ? i.values[0] : id);
  if (!top) return i.update(home(gid, '❌ هذا التوب انحذف.'));

  switch (act) {
    case 'pick':
    case 'open': return i.update(topPage(gid, top));
    case 'add':
      if (top.entries.length >= MAX_ENTRIES) throw new Notice(`❌ الحد الأقصى ${MAX_ENTRIES} سيرفر.`);
      return i.showModal(entryModal(top));
    case 'entry': {
      const e = top.entries.find((x) => x.id === i.values[0]);
      if (!e) return i.update(topPage(gid, top, '❌ هذا السيرفر انحذف.'));
      return i.update({ content: '', embeds: [panelEmbed(e.name, `**الأونر:** ${mentionOf(e) || '—'}`)],
        components: [row(btn(`tops:editentry:${top.id}:${e.id}`, '✏️ تعديل', ButtonStyle.Primary),
          btn(`tops:remove:${top.id}:${e.id}`, '🗑️ حذف', ButtonStyle.Danger), btn(`tops:open:${top.id}`, '⬅️ رجوع'))] });
    }
    case 'editentry': {
      const e = top.entries.find((x) => x.id === extra);
      return e ? i.showModal(entryModal(top, e)) : i.update(topPage(gid, top, '❌ هذا السيرفر انحذف.'));
    }
    case 'saveentry': {
      await i.deferUpdate();
      const note = await saveEntry(i, top, extra);
      await sync(i.guild, top);
      return i.editReply(topPage(gid, top, note));
    }
    case 'remove':
      await i.deferUpdate();
      top.entries = top.entries.filter((e) => e.id !== extra);
      await sync(i.guild, top);
      return i.editReply(topPage(gid, top, '✅ تم الحذف.'));
    case 'room':
      await i.deferUpdate();
      if (i.values[0] !== top.channelId) await setRoom(i.guild, top, i.values[0]);
      else await sync(i.guild, top);
      return i.editReply(topPage(gid, top, '✅ التوب منشور بالروم.'));
    case 'refresh':
      await i.deferUpdate();
      for (const e of top.entries) if (e.serverId) await countMembers(i.client, e);
      await sync(i.guild, top);
      return i.editReply(topPage(gid, top, ready(top) ? '✅ تم التحديث.' : '⚠️ حدد الروم أولاً.'));
    case 'style':
      return i.showModal(modal(`tops:savestyle:${top.id}`, 'شكل التوب', [
        ['title', 'العنوان', top.title, 256], ['color', 'اللون مثل #5865F2', top.color != null ? colorToHex(top.color) : '', 7],
        ['image', 'رابط صورة كبيرة', top.image, 500], ['thumbnail', 'رابط صورة مصغرة', top.thumbnail, 500], ['footer', 'الفوتر', top.footer, 200]]));
    case 'hook':
      return i.showModal(modal(`tops:savehook:${top.id}`, 'الويب هوك', [
        ['webhookName', 'اسم الويب هوك', top.webhookName, 80], ['avatar', 'رابط صورة الويب هوك', top.avatar, 500],
        ['content', 'نص فوق التوب', top.content, 500, false, true]]));
    case 'savestyle':
    case 'savehook': {
      await i.deferUpdate();
      const keys = act === 'savestyle' ? ['title', 'color', 'image', 'thumbnail', 'footer'] : ['webhookName', 'avatar', 'content'];
      const v = Object.fromEntries(keys.map((k) => [k, i.fields.getTextInputValue(k).trim() || null]));
      for (const k of ['image', 'thumbnail', 'avatar']) if (v[k] && !isHttpUrl(v[k])) throw new Notice('❌ رابط الصورة غير صالح.');
      if (v.color && (v.color = parseColor(v.color)) === null) throw new Notice('❌ اللون غير صالح.');
      if (v.webhookName && /discord|clyde/i.test(v.webhookName)) throw new Notice('❌ الاسم ما يصير يحتوي discord أو clyde.');
      Object.assign(top, v);
      // اسم وصورة الويب هوك يحتاجون رسالة جديدة
      if (ready(top)) await publish(i.guild, top, { repost: act === 'savehook' });
      db.save();
      return i.editReply(topPage(gid, top, '✅ انحفظ.'));
    }
    case 'ask':
      return i.update({ content: '', embeds: [panelEmbed('⚠️ تأكيد', extra === 'clear' ? `تمسح كل سيرفرات **${top.name}**؟` : `تحذف التوب **${top.name}**؟`)],
        components: [row(btn(`tops:${extra}:${top.id}`, 'نعم', ButtonStyle.Danger), btn(`tops:open:${top.id}`, 'إلغاء'))] });
    case 'clear':
      await i.deferUpdate();
      top.entries = [];
      await sync(i.guild, top);
      return i.editReply(topPage(gid, top, '✅ تم المسح.'));
    case 'delete': {
      await i.deferUpdate();
      await removePosted(top);
      for (const [key, t] of Object.entries(g.tops)) if (t === top) delete g.tops[key];
      db.save();
      return i.editReply(home(gid, '🗑️ تم حذف التوب.'));
    }
  }
}

async function handleComponent(i) {
  try { await onComponent(i); }
  catch (err) {
    if (!(err instanceof Notice) && !(err instanceof UserError)) console.error('[top]', err);
    const content = err instanceof Notice ? err.message
      : err instanceof UserError ? tr(db.getGuild(i.guildId).language, err.key, err.vars) : '❌ صار خطأ، شوف الكونسول.';
    const payload = { content, flags: EPHEMERAL };
    await (i.deferred || i.replied ? i.followUp(payload) : i.reply(payload)).catch(() => {});
  }
}

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('err.perm');
  return i.reply({ flags: EPHEMERAL, ...home(i.guildId) });
}

async function refreshAll(guild) {
  const g = db.getGuild(guild.id);
  for (const top of Object.values(g.tops)) {
    try { await publish(guild, top); } catch (err) { console.error('Top refresh failed:', err.message); }
  }
}

// تحديث تلقائي: يعدل الرسالة بس إذا تغير العدد أو الترتيب
let timer = null;
let busy = false;
function onReady(client) {
  if (timer) return;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      for (const guild of client.guilds.cache.values()) {
        for (const top of Object.values(db.getGuild(guild.id).tops ?? {})) {
          if (!isAuto(top)) continue;
          try {
            for (const e of top.entries) if (e.serverId) await countMembers(client, e);
            sortEntries(top);
            if (signature(top) !== top.sig) await publish(guild, top);
          } catch (err) { console.error('[top] auto refresh:', err.message); }
        }
      }
    } finally { busy = false; }
  };
  tick();
  timer = setInterval(tick, REFRESH_MS);
}

module.exports = { commands: [{ data, execute }, ...clear.commands], componentPrefix: 'tops', handleComponent, refreshAll, onReady };
