// التوبات عبر ويب هوك | Top boards posted through webhooks
const {
  SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder, WebhookClient, MessageFlags,
} = require('discord.js');
const db = require('../db');
const { tr } = require('../i18n');
const { UserError, parseColor, isHttpUrl, truncate, chunkLines } = require('../utils');

const EPHEMERAL = MessageFlags.Ephemeral;
const MAX_TOPS = 50;
const MAX_ENTRIES = 50;
const DEFAULT_COLOR = 0x5865f2;
const WEBHOOK_RE = /discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/(\d+)\/([\w-]+)/i;
const channelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const keyOf = (name) => String(name).trim().toLowerCase().slice(0, 80);

// ---------- بناء الأمر | command builder ----------

const topOpt = (o) => o.setName('top').setDescription('اسم التوب | Top name').setAutocomplete(true).setRequired(true);
const urlHint = ' (none = حذف | remove)';

const data = new SlashCommandBuilder()
  .setName('top')
  .setDescription('إدارة التوبات (ويب هوك) | Manage tops (webhooks)')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false)
  .addSubcommand((s) => s
    .setName('create')
    .setDescription('إنشاء توب جديد | Create a new top')
    .addStringOption((o) => o.setName('name').setDescription('اسم التوب | Top name').setRequired(true).setMaxLength(60))
    .addChannelOption((o) => o.setName('channel').setDescription('الروم (ينشئ البوت ويب هوك) | Channel (bot creates a webhook)').addChannelTypes(...channelTypes))
    .addStringOption((o) => o.setName('webhook_url').setDescription('أو رابط ويب هوك جاهز | Or an existing webhook URL'))
    .addStringOption((o) => o.setName('title').setDescription('عنوان الإيمبد | Embed title').setMaxLength(256))
    .addStringOption((o) => o.setName('color').setDescription('اللون مثال #5865F2 | Color e.g. #5865F2').setMaxLength(8))
    .addStringOption((o) => o.setName('webhook_name').setDescription('اسم الويب هوك | Webhook display name').setMaxLength(80))
    .addStringOption((o) => o.setName('avatar_url').setDescription('رابط صورة الويب هوك | Webhook avatar image URL'))
    .addStringOption((o) => o.setName('image_url').setDescription('رابط صورة كبيرة بالإيمبد | Large embed image URL')))
  .addSubcommand((s) => s
    .setName('edit')
    .setDescription('تعديل شكل التوب | Edit how a top looks')
    .addStringOption(topOpt)
    .addStringOption((o) => o.setName('title').setDescription('العنوان | Title').setMaxLength(256))
    .addStringOption((o) => o.setName('color').setDescription('اللون مثال #5865F2 | Color e.g. #5865F2').setMaxLength(8))
    .addStringOption((o) => o.setName('webhook_name').setDescription('اسم الويب هوك (يعيد الإرسال) | Webhook name (re-posts)').setMaxLength(80))
    .addStringOption((o) => o.setName('avatar_url').setDescription('صورة الويب هوك (يعيد الإرسال)' + urlHint))
    .addStringOption((o) => o.setName('image_url').setDescription('صورة كبيرة' + urlHint))
    .addStringOption((o) => o.setName('thumbnail_url').setDescription('صورة مصغرة' + urlHint))
    .addStringOption((o) => o.setName('footer').setDescription('نص الفوتر | Footer text (none = remove)').setMaxLength(200))
    .addStringOption((o) => o.setName('content').setDescription('نص/منشن فوق الإيمبد | Text/mention above embed (none = remove)').setMaxLength(500)))
  .addSubcommand((s) => s
    .setName('add')
    .setDescription('إضافة عنصر للتوب | Add an entry to a top')
    .addStringOption(topOpt)
    .addStringOption((o) => o.setName('name').setDescription('الاسم (مثل اسم الكلان) | Name (e.g. clan name)').setRequired(true).setMaxLength(100))
    .addUserOption((o) => o.setName('user').setDescription('منشن عضو | Mention a user'))
    .addRoleOption((o) => o.setName('role').setDescription('منشن رتبة | Mention a role'))
    .addStringOption((o) => o.setName('mention_text').setDescription('نص حر بدل المنشن | Free text instead of a mention').setMaxLength(100))
    .addIntegerOption((o) => o.setName('position').setDescription('المركز (افتراضي: آخر القائمة) | Rank (default: end)').setMinValue(1).setMaxValue(MAX_ENTRIES)))
  .addSubcommand((s) => s
    .setName('entry')
    .setDescription('تعديل عنصر موجود | Edit an existing entry')
    .addStringOption(topOpt)
    .addIntegerOption((o) => o.setName('rank').setDescription('رقم المركز | Rank number').setRequired(true).setMinValue(1).setMaxValue(MAX_ENTRIES))
    .addStringOption((o) => o.setName('name').setDescription('الاسم الجديد | New name').setMaxLength(100))
    .addUserOption((o) => o.setName('user').setDescription('منشن عضو | Mention a user'))
    .addRoleOption((o) => o.setName('role').setDescription('منشن رتبة | Mention a role'))
    .addStringOption((o) => o.setName('mention_text').setDescription('نص حر بدل المنشن | Free text instead of a mention').setMaxLength(100))
    .addBooleanOption((o) => o.setName('clear_mention').setDescription('حذف المنشن القديم | Remove the old mention')))
  .addSubcommand((s) => s
    .setName('remove')
    .setDescription('حذف عنصر من التوب | Remove an entry')
    .addStringOption(topOpt)
    .addIntegerOption((o) => o.setName('rank').setDescription('رقم المركز | Rank number').setRequired(true).setMinValue(1).setMaxValue(MAX_ENTRIES)))
  .addSubcommand((s) => s
    .setName('move')
    .setDescription('نقل عنصر لمركز ثاني | Move an entry to another rank')
    .addStringOption(topOpt)
    .addIntegerOption((o) => o.setName('rank').setDescription('المركز الحالي | Current rank').setRequired(true).setMinValue(1).setMaxValue(MAX_ENTRIES))
    .addIntegerOption((o) => o.setName('to').setDescription('المركز الجديد | New rank').setRequired(true).setMinValue(1).setMaxValue(MAX_ENTRIES)))
  .addSubcommand((s) => s
    .setName('clear')
    .setDescription('مسح كل عناصر التوب | Remove all entries')
    .addStringOption(topOpt))
  .addSubcommand((s) => s
    .setName('refresh')
    .setDescription('تحديث رسالة التوب | Refresh the top message')
    .addStringOption(topOpt)
    .addBooleanOption((o) => o.setName('repost').setDescription('حذف الرسالة وإرسالها من جديد | Delete and send a new message')))
  .addSubcommand((s) => s
    .setName('channel')
    .setDescription('نقل التوب لروم ثاني | Move a top to another channel')
    .addStringOption(topOpt)
    .addChannelOption((o) => o.setName('channel').setDescription('الروم الجديد | New channel').addChannelTypes(...channelTypes).setRequired(true)))
  .addSubcommand((s) => s
    .setName('delete')
    .setDescription('حذف التوب بالكامل | Delete a top completely')
    .addStringOption(topOpt))
  .addSubcommand((s) => s
    .setName('list')
    .setDescription('عرض كل التوبات | List all tops'));

// ---------- أدوات | helpers ----------

function getTop(i) {
  const g = db.getGuild(i.guildId);
  const top = g.tops[keyOf(i.options.getString('top', true))];
  if (!top) throw new UserError('top.notFound');
  return top;
}

// خيار نصي: undefined = بدون تغيير، null = حذف، نص = قيمة جديدة
// text option: undefined = unchanged, null = clear, string = new value
function textOpt(value) {
  if (value === null || value === undefined) return undefined;
  const t = value.trim();
  return ['none', '-', 'حذف'].includes(t.toLowerCase()) ? null : t;
}

function urlOpt(value) {
  const t = textOpt(value);
  if (t && !isHttpUrl(t)) throw new UserError('err.badUrl');
  return t;
}

function checkWebhookName(name) {
  if (name && /discord|clyde/i.test(name)) throw new UserError('top.badWebhookName');
}

function mentionOf(entry) {
  const parts = [];
  if (entry.user) parts.push(`<@${entry.user}>`);
  if (entry.role) parts.push(`<@&${entry.role}>`);
  if (entry.text) parts.push(entry.text);
  return parts.join(' ');
}

function buildEmbed(guild, top) {
  const lang = db.getGuild(guild.id).language;
  const lines = top.entries.map((e, idx) => {
    const m = mentionOf(e);
    return `${idx + 1}. ${e.name}${m ? ` - ${m}` : ''}`;
  });
  const description = lines.length ? lines.join('\n') : tr(lang, 's.noEntries');
  if (description.length > 4000) throw new UserError('top.tooLong');
  const embed = new EmbedBuilder().setTitle(top.title || top.name).setDescription(description).setColor(top.color ?? DEFAULT_COLOR).setTimestamp();
  if (top.thumbnail) embed.setThumbnail(top.thumbnail);
  if (top.image) embed.setImage(top.image);
  if (top.footer) embed.setFooter({ text: top.footer });
  return embed;
}

const allowedMentions = { parse: ['users', 'roles'] };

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

// ينشر أو يعدّل رسالة التوب | send or edit the top message
async function publish(guild, top, { repost = false } = {}) {
  const embed = buildEmbed(guild, top);
  const username = truncate(top.webhookName || 'Tops', 80);
  const avatarURL = top.avatar || undefined;

  for (let attempt = 0; attempt < 2; attempt++) {
    const hook = await getHook(guild, top);
    try {
      if (top.messageId && !repost) {
        try {
          await hook.editMessage(top.messageId, { content: top.content || '', embeds: [embed], allowedMentions });
          return;
        } catch (err) {
          if (err.code !== 10008) throw err; // الرسالة انحذفت: نرسل جديدة | message deleted: send a new one
        }
      }
      const previous = top.messageId;
      const sent = await hook.send({ content: top.content || undefined, embeds: [embed], username, avatarURL, allowedMentions });
      top.messageId = sent.id;
      db.save();
      if (previous) await hook.deleteMessage(previous).catch(() => {});
      return;
    } catch (err) {
      const gone = err.code === 10015 || err.code === 50027;
      if (gone && !top.external && attempt === 0) {
        top.webhookId = null; top.webhookToken = null; top.messageId = null; // نعيد إنشاء الويب هوك | recreate webhook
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

function messageUrl(guildId, top) {
  return top.channelId && top.messageId ? `https://discord.com/channels/${guildId}/${top.channelId}/${top.messageId}` : null;
}

// ---------- التنفيذ | execution ----------

const handlers = {
  async create(i, g, lang) {
    const o = i.options;
    const name = o.getString('name', true).trim();
    const key = keyOf(name);
    if (!key) throw new UserError('top.badName');
    if (g.tops[key]) throw new UserError('top.exists');
    if (Object.keys(g.tops).length >= MAX_TOPS) throw new UserError('top.limit', { max: MAX_TOPS });

    const channel = o.getChannel('channel');
    const webhookUrl = o.getString('webhook_url');
    if (!channel && !webhookUrl) throw new UserError('top.needTarget');

    const colorRaw = o.getString('color');
    const color = colorRaw ? parseColor(colorRaw) : null;
    if (colorRaw && color === null) throw new UserError('err.badColor');
    const avatar = urlOpt(o.getString('avatar_url')) ?? null;
    const image = urlOpt(o.getString('image_url')) ?? null;
    const webhookName = o.getString('webhook_name')?.trim() || null;
    checkWebhookName(webhookName);

    const top = {
      name, channelId: channel?.id ?? null, webhookId: null, webhookToken: null, external: false, messageId: null,
      title: o.getString('title')?.trim() || name, color, webhookName, avatar, image, thumbnail: null, footer: null, content: null, entries: [],
    };

    let created = null;
    if (webhookUrl) {
      const m = WEBHOOK_RE.exec(webhookUrl);
      if (!m) throw new UserError('top.badWebhookUrl');
      top.webhookId = m[1]; top.webhookToken = m[2]; top.external = true;
    } else {
      created = await createWebhook(i.guild, channel.id);
      top.webhookId = created.id; top.webhookToken = created.token;
    }

    g.tops[key] = top;
    try {
      await publish(i.guild, top);
    } catch (err) {
      delete g.tops[key];
      db.save();
      if (created) await created.delete('Tops setup failed').catch(() => {});
      throw err;
    }
    db.save();
    const url = messageUrl(i.guildId, top);
    return i.editReply({ content: tr(lang, 'top.created', { name, where: channel ? `<#${channel.id}>` : '🔗', url: url || '—' }) });
  },

  async edit(i, g, lang) {
    const top = getTop(i);
    const o = i.options;
    let repost = false;
    let changed = false;

    const title = textOpt(o.getString('title')); if (title) { top.title = title; changed = true; }
    const colorRaw = textOpt(o.getString('color'));
    if (colorRaw === null) { top.color = null; changed = true; }
    else if (colorRaw) {
      const c = parseColor(colorRaw);
      if (c === null) throw new UserError('err.badColor');
      top.color = c; changed = true;
    }
    const wn = textOpt(o.getString('webhook_name'));
    if (wn !== undefined) { checkWebhookName(wn); top.webhookName = wn; repost = true; changed = true; }
    const av = urlOpt(o.getString('avatar_url')); if (av !== undefined) { top.avatar = av; repost = true; changed = true; }
    const img = urlOpt(o.getString('image_url')); if (img !== undefined) { top.image = img; changed = true; }
    const th = urlOpt(o.getString('thumbnail_url')); if (th !== undefined) { top.thumbnail = th; changed = true; }
    const ft = textOpt(o.getString('footer')); if (ft !== undefined) { top.footer = ft; changed = true; }
    const ct = textOpt(o.getString('content')); if (ct !== undefined) { top.content = ct; changed = true; }

    if (!changed) throw new UserError('top.nothingToEdit');
    db.save();
    await publish(i.guild, top, { repost });
    return i.editReply({ content: tr(lang, repost ? 'top.updatedRepost' : 'top.updated', { name: top.name }) });
  },

  async add(i, g, lang) {
    const top = getTop(i);
    if (top.entries.length >= MAX_ENTRIES) throw new UserError('top.entriesLimit', { max: MAX_ENTRIES });
    const o = i.options;
    const entry = {
      name: o.getString('name', true).trim(),
      user: o.getUser('user')?.id ?? null,
      role: o.getRole('role')?.id ?? null,
      text: o.getString('mention_text')?.trim() || null,
    };
    const pos = Math.min(o.getInteger('position') ?? top.entries.length + 1, top.entries.length + 1);
    top.entries.splice(pos - 1, 0, entry);
    await publish(i.guild, top);
    db.save();
    return i.editReply({ content: tr(lang, 'top.added', { name: entry.name, rank: pos }) });
  },

  async entry(i, g, lang) {
    const top = getTop(i);
    const o = i.options;
    const rank = o.getInteger('rank', true);
    const entry = top.entries[rank - 1];
    if (!entry) throw new UserError('top.rankInvalid');
    const name = o.getString('name')?.trim(); if (name) entry.name = name;
    if (o.getBoolean('clear_mention')) { entry.user = null; entry.role = null; entry.text = null; }
    const user = o.getUser('user'); if (user) entry.user = user.id;
    const role = o.getRole('role'); if (role) entry.role = role.id;
    const text = o.getString('mention_text')?.trim(); if (text) entry.text = text;
    await publish(i.guild, top);
    db.save();
    return i.editReply({ content: tr(lang, 'top.entryUpdated', { rank }) });
  },

  async remove(i, g, lang) {
    const top = getTop(i);
    const rank = i.options.getInteger('rank', true);
    if (!top.entries[rank - 1]) throw new UserError('top.rankInvalid');
    const [removed] = top.entries.splice(rank - 1, 1);
    await publish(i.guild, top);
    db.save();
    return i.editReply({ content: tr(lang, 'top.removed', { name: removed.name, rank }) });
  },

  async move(i, g, lang) {
    const top = getTop(i);
    const from = i.options.getInteger('rank', true);
    const to = i.options.getInteger('to', true);
    if (!top.entries[from - 1] || to > top.entries.length) throw new UserError('top.rankInvalid');
    const [item] = top.entries.splice(from - 1, 1);
    top.entries.splice(to - 1, 0, item);
    await publish(i.guild, top);
    db.save();
    return i.editReply({ content: tr(lang, 'top.moved', { name: item.name, from, to }) });
  },

  async clear(i, g, lang) {
    const top = getTop(i);
    top.entries = [];
    await publish(i.guild, top);
    db.save();
    return i.editReply({ content: tr(lang, 'top.cleared', { name: top.name }) });
  },

  async refresh(i, g, lang) {
    const top = getTop(i);
    await publish(i.guild, top, { repost: i.options.getBoolean('repost') ?? false });
    return i.editReply({ content: tr(lang, 'top.refreshed', { name: top.name }) });
  },

  async channel(i, g, lang) {
    const top = getTop(i);
    if (top.external) throw new UserError('top.externalNoMove');
    const channel = i.options.getChannel('channel', true);
    const oldHook = top.webhookId && top.webhookToken ? new WebhookClient({ id: top.webhookId, token: top.webhookToken }) : null;
    const oldMessage = top.messageId;

    const wh = await createWebhook(i.guild, channel.id);
    const backup = { channelId: top.channelId, webhookId: top.webhookId, webhookToken: top.webhookToken, messageId: top.messageId };
    top.channelId = channel.id; top.webhookId = wh.id; top.webhookToken = wh.token; top.messageId = null;
    try {
      await publish(i.guild, top);
    } catch (err) {
      Object.assign(top, backup);
      await wh.delete().catch(() => {});
      oldHook?.destroy();
      throw err;
    }
    if (oldHook) {
      if (oldMessage) await oldHook.deleteMessage(oldMessage).catch(() => {});
      await oldHook.delete('Tops moved').catch(() => {});
      oldHook.destroy();
    }
    db.save();
    return i.editReply({ content: tr(lang, 'top.channelMoved', { name: top.name, channel: `<#${channel.id}>` }) });
  },

  async delete(i, g, lang) {
    const top = getTop(i);
    if (top.webhookId && top.webhookToken) {
      const hook = new WebhookClient({ id: top.webhookId, token: top.webhookToken });
      if (top.messageId) await hook.deleteMessage(top.messageId).catch(() => {});
      if (!top.external) await hook.delete('Top deleted').catch(() => {});
      hook.destroy();
    }
    delete g.tops[keyOf(top.name)];
    db.save();
    return i.editReply({ content: tr(lang, 'top.deleted', { name: top.name }) });
  },

  async list(i, g, lang) {
    const tops = Object.values(g.tops);
    if (!tops.length) return i.editReply({ content: tr(lang, 'top.noTops') });
    const lines = tops.map((t) => {
      const url = messageUrl(i.guildId, t);
      const where = t.channelId ? `<#${t.channelId}>` : '🔗';
      return `• **${t.name}** — ${where} — ${t.entries.length}${url ? ` — [↗](${url})` : ''}`;
    });
    const chunks = chunkLines(lines);
    await i.editReply({ content: chunks[0] });
    for (const c of chunks.slice(1)) await i.followUp({ content: c, flags: EPHEMERAL });
  },
};

async function execute(i) {
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) throw new UserError('err.perm');
  await i.deferReply({ flags: EPHEMERAL });
  const g = db.getGuild(i.guildId);
  return handlers[i.options.getSubcommand()](i, g, g.language);
}

async function autocomplete(i) {
  const g = db.getGuild(i.guildId);
  const focused = i.options.getFocused().toLowerCase();
  const choices = Object.entries(g.tops)
    .filter(([, t]) => t.name.toLowerCase().includes(focused))
    .slice(0, 25)
    .map(([key, t]) => ({ name: truncate(t.name, 100), value: key }));
  return i.respond(choices);
}

// يحدّث كل التوبات (مثلاً عند تغيير اللغة) | refresh every top (e.g. after a language change)
async function refreshAll(guild) {
  const g = db.getGuild(guild.id);
  for (const top of Object.values(g.tops)) {
    try { await publish(guild, top); } catch (err) { console.error('Top refresh failed:', err.message); }
  }
}

module.exports = { commands: [{ data, execute, autocomplete }], refreshAll };
