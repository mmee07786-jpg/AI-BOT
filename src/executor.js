import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
} from 'discord.js';
import { chunkText, clamp, cleanPerms, extractId, norm, parseColor, sleep, truncate } from './utils.js';

const REASON = 'Server Builder AI';
const CT = ChannelType;

/* ------------------------------------------------------------------ */
/* Resolvers                                                           */
/* ------------------------------------------------------------------ */

function register(ctx, ch, requested) {
  const map = ch.type === CT.GuildCategory ? ctx.categories : ctx.channels;
  for (const name of [requested, ch.name]) {
    const k = norm(name).replace(/^#/, '');
    map.set(k, ch);
    map.set(k.replace(/\s+/g, '-'), ch);
  }
}

function findRole(ctx, ref) {
  if (ref == null || ref === '') return null;
  const s = String(ref).trim();
  const k = norm(s).replace(/^@(?!everyone)/, '');
  if (k === '@everyone' || k === 'everyone') return ctx.guild.roles.everyone;
  const id = extractId(s);
  if (id) {
    const byId = ctx.guild.roles.cache.get(id);
    if (byId) return byId;
  }
  const made = ctx.roles.get(k);
  if (made && ctx.guild.roles.cache.has(made.id)) return made;
  const exact = ctx.guild.roles.cache.find((r) => norm(r.name) === k);
  if (exact) return exact;
  const partial = ctx.guild.roles.cache.filter((r) => norm(r.name).includes(k));
  return partial.size === 1 ? partial.first() : null;
}

function findChannel(ctx, ref, mode = 'any') {
  if (ref == null || ref === '') return null;
  const s = String(ref).trim();
  const id = extractId(s);
  const isCat = (c) => c.type === CT.GuildCategory;
  const allowed = (c) => mode === 'any' || (mode === 'category') === isCat(c);
  if (id) {
    const c = ctx.guild.channels.cache.get(id);
    if (c && allowed(c)) return c;
  }
  const k = norm(s).replace(/^#/, '');
  const slug = k.replace(/\s+/g, '-');
  const order = mode === 'category' ? [true] : mode === 'channel' ? [false] : [false, true];
  for (const cat of order) {
    const map = cat ? ctx.categories : ctx.channels;
    const hit = map.get(k) || map.get(slug);
    if (hit && ctx.guild.channels.cache.has(hit.id)) return hit;
    const found = ctx.guild.channels.cache.find((c) => isCat(c) === cat && [k, slug].includes(norm(c.name)));
    if (found) return found;
  }
  for (const cat of order) {
    const partial = ctx.guild.channels.cache.filter((c) => isCat(c) === cat && norm(c.name).includes(k));
    if (partial.size === 1) return partial.first();
  }
  return null;
}

function needRole(ctx, ref) {
  const r = findRole(ctx, ref);
  if (!r) throw new Error(`الرتبة غير موجودة: ${ref}`);
  return r;
}

function needChannel(ctx, ref, mode = 'any') {
  const c = findChannel(ctx, ref, mode);
  if (!c) throw new Error(`الروم غير موجود: ${ref}`);
  return c;
}

async function needMember(ctx, ref) {
  const id = extractId(ref);
  if (!id) throw new Error(`آيدي العضو غير صحيح: ${ref}`);
  const m = await ctx.guild.members.fetch(id).catch(() => null);
  if (!m) throw new Error(`العضو غير موجود في السيرفر: ${id}`);
  return m;
}

function buildOverwrites(ctx, list) {
  if (!Array.isArray(list) || !list.length) return undefined;
  const out = [];
  for (const o of list) {
    let id = null;
    if (o.user) id = extractId(o.user);
    else id = findRole(ctx, o.role)?.id ?? null;
    if (!id) {
      ctx.warnings.push(`تخطي صلاحية لمرجع غير موجود: ${o.role ?? o.user}`);
      continue;
    }
    out.push({ id, allow: cleanPerms(o.allow), deny: cleanPerms(o.deny) });
  }
  return out.length ? out : undefined;
}

function fill(ctx, text) {
  if (typeof text !== 'string') return text;
  return text
    .replace(/\{role:([^}]+)\}/g, (_, n) => {
      const r = findRole(ctx, n);
      return r ? `<@&${r.id}>` : n;
    })
    .replace(/\{channel:([^}]+)\}/g, (_, n) => {
      const c = findChannel(ctx, n, 'channel');
      return c ? `<#${c.id}>` : n;
    })
    .replace(/\{everyone\}/g, '@everyone')
    .replace(/\{here\}/g, '@here');
}

function buildEmbed(ctx, e) {
  const emb = new EmbedBuilder();
  if (e.title) emb.setTitle(truncate(fill(ctx, e.title), 256));
  if (e.description) emb.setDescription(truncate(fill(ctx, e.description), 4096));
  const color = parseColor(e.color);
  emb.setColor(color ?? 0x5865f2);
  if (Array.isArray(e.fields)) {
    const fields = e.fields
      .filter((f) => f && f.name && f.value)
      .slice(0, 25)
      .map((f) => ({
        name: truncate(fill(ctx, String(f.name)), 256),
        value: truncate(fill(ctx, String(f.value)), 1024),
        inline: !!f.inline,
      }));
    if (fields.length) emb.addFields(fields);
  }
  if (e.footer) emb.setFooter({ text: truncate(String(e.footer), 2048) });
  if (typeof e.image === 'string' && e.image.startsWith('https://')) emb.setImage(e.image);
  if (typeof e.thumbnail === 'string' && e.thumbnail.startsWith('https://')) emb.setThumbnail(e.thumbnail);
  return emb;
}

function permObject(o) {
  const obj = {};
  for (const p of cleanPerms(o.allow)) obj[p] = true;
  for (const p of cleanPerms(o.deny)) obj[p] = false;
  for (const p of cleanPerms(o.reset)) obj[p] = null;
  return obj;
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

const TYPE_MAP = {
  text: CT.GuildText,
  voice: CT.GuildVoice,
  announcement: CT.GuildAnnouncement,
  forum: CT.GuildForum,
  stage: CT.GuildStageVoice,
};
const FALLBACK = { [CT.GuildAnnouncement]: CT.GuildText, [CT.GuildForum]: CT.GuildText, [CT.GuildStageVoice]: CT.GuildVoice };

function channelOptions(a, type, parent, overwrites) {
  if (!a.name) throw new Error('اسم الروم ناقص');
  const o = { name: String(a.name).slice(0, 100), type, reason: REASON };
  if (parent) o.parent = parent.id;
  if (overwrites) o.permissionOverwrites = overwrites;
  if ([CT.GuildText, CT.GuildAnnouncement, CT.GuildForum].includes(type)) {
    if (a.topic) o.topic = String(a.topic).slice(0, 1024);
    if (a.nsfw != null) o.nsfw = !!a.nsfw;
    if (a.slowmode != null) o.rateLimitPerUser = clamp(a.slowmode, 0, 21600);
  } else if (a.user_limit != null) {
    o.userLimit = clamp(a.user_limit, 0, 99);
  }
  return o;
}

const handlers = {
  async server_edit(ctx, a) {
    const data = { reason: REASON };
    if (a.name) data.name = String(a.name).slice(0, 100);
    if (a.verification_level != null) data.verificationLevel = clamp(a.verification_level, 0, 4);
    if (a.default_notifications) data.defaultMessageNotifications = a.default_notifications === 'all' ? 0 : 1;
    await ctx.guild.edit(data);
  },

  async system_channel_set(ctx, a) {
    await ctx.guild.setSystemChannel(needChannel(ctx, a.channel, 'channel'), REASON);
  },

  async role_create(ctx, a) {
    if (!a.name) throw new Error('اسم الرتبة ناقص');
    const role = await ctx.guild.roles.create({
      name: String(a.name).slice(0, 100),
      color: parseColor(a.color),
      hoist: !!a.hoist,
      mentionable: !!a.mentionable,
      permissions: cleanPerms(a.permissions),
      reason: REASON,
    });
    ctx.roles.set(norm(a.name), role);
    ctx.roles.set(norm(role.name), role);
    ctx.created.push({ kind: 'role', id: role.id });
    ctx.createdRoles.push(role);
  },

  async role_edit(ctx, a) {
    const role = needRole(ctx, a.role);
    if (!role.editable) throw new Error(`ما أقدر أعدل ${role.name} (رتبتي أقل منها)`);
    const data = {};
    if (a.name) data.name = String(a.name).slice(0, 100);
    if (a.color != null) data.color = parseColor(a.color);
    if (a.hoist != null) data.hoist = !!a.hoist;
    if (a.mentionable != null) data.mentionable = !!a.mentionable;
    if (Array.isArray(a.permissions)) data.permissions = cleanPerms(a.permissions);
    else {
      let perms = role.permissions;
      if (a.add_permissions) perms = perms.add(cleanPerms(a.add_permissions));
      if (a.remove_permissions) perms = perms.remove(cleanPerms(a.remove_permissions));
      if (a.add_permissions || a.remove_permissions) data.permissions = perms;
    }
    await role.edit({ ...data, reason: REASON });
  },

  async role_delete(ctx, a) {
    const role = needRole(ctx, a.role);
    if (role.id === ctx.guild.id || role.managed) throw new Error(`ما أقدر أحذف ${role.name}`);
    if (!role.editable) throw new Error(`ما أقدر أحذف ${role.name} (رتبتي أقل منها)`);
    await role.delete(REASON);
  },

  async delete_all_roles(ctx, a) {
    const keep = new Set((a.except || []).map(norm));
    let n = 0;
    for (const role of [...ctx.guild.roles.cache.values()]) {
      if (role.id === ctx.guild.id || role.managed || !role.editable || keep.has(norm(role.name))) continue;
      await role.delete(REASON).then(() => n++).catch(() => {});
      await sleep(ctx.delay);
    }
    return `تم حذف ${n} رتبة`;
  },

  async category_create(ctx, a) {
    if (!a.name) throw new Error('اسم الكاتيجوري ناقص');
    const ch = await ctx.guild.channels.create({
      name: String(a.name).slice(0, 100),
      type: CT.GuildCategory,
      permissionOverwrites: buildOverwrites(ctx, a.overwrites),
      reason: REASON,
    });
    register(ctx, ch, a.name);
    ctx.created.push({ kind: 'channel', id: ch.id });
  },

  async channel_create(ctx, a) {
    const kind = a.channel_type ?? a.kind;
    const wanted = TYPE_MAP[norm(kind)] ?? CT.GuildText;
    const parent = a.category ? findChannel(ctx, a.category, 'category') : null;
    if (a.category && !parent) throw new Error(`الكاتيجوري غير موجودة: ${a.category}`);
    const overwrites = buildOverwrites(ctx, a.overwrites);

    let ch;
    try {
      ch = await ctx.guild.channels.create(channelOptions(a, wanted, parent, overwrites));
    } catch (e) {
      const fb = FALLBACK[wanted];
      if (!fb) throw e;
      ch = await ctx.guild.channels.create(channelOptions(a, fb, parent, overwrites));
      ctx.warnings.push(`${a.name}: النوع ${kind} غير متاح (يحتاج Community) فتم إنشاؤه كروم عادي`);
    }
    if (parent && !overwrites) await ch.lockPermissions().catch(() => {});
    register(ctx, ch, a.name);
    ctx.created.push({ kind: 'channel', id: ch.id });
  },

  async channel_edit(ctx, a) {
    const ch = needChannel(ctx, a.channel);
    const data = { reason: REASON };
    if (a.name) data.name = String(a.name).slice(0, 100);
    if (a.topic != null && 'topic' in ch) data.topic = String(a.topic).slice(0, 1024);
    if (a.slowmode != null && 'rateLimitPerUser' in ch) data.rateLimitPerUser = clamp(a.slowmode, 0, 21600);
    if (a.nsfw != null && 'nsfw' in ch) data.nsfw = !!a.nsfw;
    if (a.user_limit != null && 'userLimit' in ch) data.userLimit = clamp(a.user_limit, 0, 99);
    if (a.position != null) data.position = Math.max(0, Number(a.position) || 0);
    if ('category' in a) {
      if (a.category === null || a.category === '') data.parent = null;
      else data.parent = needChannel(ctx, a.category, 'category').id;
    }
    if (a.sync_with_category) data.lockPermissions = true;
    const ow = buildOverwrites(ctx, a.overwrites);
    if (ow) data.permissionOverwrites = ow;
    await ch.edit(data);
    register(ctx, ch, a.name || a.channel);
  },

  async channel_delete(ctx, a) {
    const ch = needChannel(ctx, a.channel);
    if (ch.id === ctx.keepChannelId) throw new Error('هذا الروم اللي نتكلم فيه، احذفه يدوياً');
    await ch.delete(REASON);
  },

  async delete_all_channels(ctx, a) {
    const keep = new Set((a.except || []).map(norm));
    const all = [...ctx.guild.channels.cache.values()].filter(
      (c) => c.id !== ctx.keepChannelId && !keep.has(norm(c.name)),
    );
    all.sort((x, y) => (x.type === CT.GuildCategory) - (y.type === CT.GuildCategory));
    let n = 0;
    for (const ch of all) {
      await ch.delete(REASON).then(() => n++).catch(() => {});
      await sleep(ctx.delay);
    }
    return `تم حذف ${n} روم/كاتيجوري (تم تخطي الروم الحالي، احذفه يدوياً إذا تبي)`;
  },

  async permissions_set(ctx, a) {
    const ch = needChannel(ctx, a.target ?? a.channel);
    if (norm(a.mode) === 'replace') {
      const ow = buildOverwrites(ctx, a.overwrites) ?? [];
      await ch.permissionOverwrites.set(ow, REASON);
    } else {
      for (const o of a.overwrites || []) {
        const id = o.user ? extractId(o.user) : findRole(ctx, o.role)?.id;
        if (!id) {
          ctx.warnings.push(`تخطي صلاحية لمرجع غير موجود: ${o.role ?? o.user}`);
          continue;
        }
        await ch.permissionOverwrites.edit(id, permObject(o), { reason: REASON });
      }
    }
    if (a.sync_children && ch.type === CT.GuildCategory) {
      for (const child of ch.children.cache.values()) await child.lockPermissions().catch(() => {});
    }
  },

  async lock(ctx, a) {
    const ch = needChannel(ctx, a.target ?? a.channel);
    const role = a.role ? needRole(ctx, a.role) : ctx.guild.roles.everyone;
    const voice = [CT.GuildVoice, CT.GuildStageVoice].includes(ch.type);
    await ch.permissionOverwrites.edit(role, voice ? { Connect: false } : { SendMessages: false, AddReactions: false }, { reason: REASON });
  },

  async unlock(ctx, a) {
    const ch = needChannel(ctx, a.target ?? a.channel);
    const role = a.role ? needRole(ctx, a.role) : ctx.guild.roles.everyone;
    const voice = [CT.GuildVoice, CT.GuildStageVoice].includes(ch.type);
    await ch.permissionOverwrites.edit(role, voice ? { Connect: null } : { SendMessages: null, AddReactions: null }, { reason: REASON });
  },

  async send_message(ctx, a) {
    const ch = needChannel(ctx, a.channel, 'channel');
    if (typeof ch.send !== 'function') throw new Error(`ما أقدر أرسل في ${ch.name}`);
    const allowedMentions = a.ping_everyone ? { parse: ['everyone', 'roles'] } : { parse: [] };
    let first = null;
    if (a.content) {
      const parts = chunkText(fill(ctx, String(a.content)), 1900);
      for (const p of parts) {
        const m = await ch.send({ content: p, allowedMentions });
        first ??= m;
      }
    }
    if (a.embed) {
      const m = await ch.send({ embeds: [buildEmbed(ctx, a.embed)], allowedMentions });
      first ??= m;
    }
    if (!first) throw new Error('الرسالة فاضية');
    if (a.pin) await first.pin().catch(() => {});
    for (const r of (a.reactions || []).slice(0, 10)) await first.react(r).catch(() => {});
  },

  async verify_panel(ctx, a) {
    const ch = needChannel(ctx, a.channel, 'channel');
    const role = needRole(ctx, a.role);
    const embed = new EmbedBuilder()
      .setTitle(truncate(fill(ctx, a.title || '✅ التوثيق'), 256))
      .setDescription(truncate(fill(ctx, a.description || 'اضغط على الزر بالأسفل لتوثيق حسابك والدخول للسيرفر.'), 4096))
      .setColor(0x57f287);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`verify:${role.id}`)
        .setLabel(truncate(a.button_label || 'توثيق', 80))
        .setEmoji('✅')
        .setStyle(ButtonStyle.Success),
    );
    await ch.send({ embeds: [embed], components: [row] });
  },

  async ticket_panel(ctx, a) {
    const ch = needChannel(ctx, a.channel, 'channel');
    const cat = a.category ? findChannel(ctx, a.category, 'category') : null;
    const sup = a.support_role ? needRole(ctx, a.support_role) : null;
    const embed = new EmbedBuilder()
      .setTitle(truncate(fill(ctx, a.title || '🎫 الدعم الفني'), 256))
      .setDescription(truncate(fill(ctx, a.description || 'تحتاج مساعدة؟ اضغط على الزر لفتح تذكرة، وراح يتواصل معك فريق الدعم.'), 4096))
      .setColor(0x5865f2);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket:open:${cat?.id ?? 0}:${sup?.id ?? 0}`)
        .setLabel(truncate(a.button_label || 'فتح تذكرة', 80))
        .setEmoji('🎫')
        .setStyle(ButtonStyle.Primary),
    );
    await ch.send({ embeds: [embed], components: [row] });
  },

  async member_role(ctx, a) {
    const member = await needMember(ctx, a.user);
    const role = needRole(ctx, a.role);
    if (!role.editable) throw new Error(`ما أقدر أتحكم بالرتبة ${role.name}`);
    if (norm(a.mode) === 'remove') await member.roles.remove(role, REASON);
    else await member.roles.add(role, REASON);
  },

  async kick(ctx, a) {
    const m = await needMember(ctx, a.user);
    if (!m.kickable) throw new Error(`ما أقدر أطرد ${m.user.tag}`);
    await m.kick(a.reason || REASON);
  },

  async ban(ctx, a) {
    const id = extractId(a.user);
    if (!id) throw new Error('آيدي غير صحيح');
    const m = await ctx.guild.members.fetch(id).catch(() => null);
    if (m && !m.bannable) throw new Error(`ما أقدر أحظر ${m.user.tag}`);
    await ctx.guild.members.ban(id, {
      reason: a.reason || REASON,
      deleteMessageSeconds: clamp(a.delete_message_days ?? 0, 0, 7) * 86400,
    });
  },

  async unban(ctx, a) {
    const id = extractId(a.user);
    if (!id) throw new Error('آيدي غير صحيح');
    await ctx.guild.bans.remove(id, a.reason || REASON);
  },

  async timeout(ctx, a) {
    const m = await needMember(ctx, a.user);
    if (!m.moderatable) throw new Error(`ما أقدر أعطي تايم أوت لـ ${m.user.tag}`);
    const minutes = clamp(a.minutes, 0, 40320);
    await m.timeout(minutes ? minutes * 60000 : null, a.reason || REASON);
  },

  async nickname(ctx, a) {
    const m = await needMember(ctx, a.user);
    if (!m.manageable) throw new Error(`ما أقدر أغير لقب ${m.user.tag}`);
    await m.setNickname(a.nickname ? String(a.nickname).slice(0, 32) : null, REASON);
  },

  async purge(ctx, a) {
    const ch = needChannel(ctx, a.channel, 'channel');
    if (typeof ch.bulkDelete !== 'function') throw new Error('هذا الروم ما يدعم المسح');
    let left = clamp(a.amount, 1, 500);
    let deleted = 0;
    while (left > 0) {
      const n = Math.min(100, left);
      const res = await ch.bulkDelete(n, true);
      deleted += res.size;
      left -= n;
      if (res.size < n) break;
      await sleep(1000);
    }
    return `تم مسح ${deleted} رسالة من ${ch.name}`;
  },

  async invite_create(ctx, a) {
    const ch = needChannel(ctx, a.channel, 'channel');
    const inv = await ch.createInvite({
      maxAge: clamp(a.max_age_hours ?? 0, 0, 168) * 3600,
      maxUses: clamp(a.max_uses ?? 0, 0, 100),
      unique: true,
      reason: REASON,
    });
    return `رابط الدعوة: https://discord.gg/${inv.code}`;
  },
};

/* ------------------------------------------------------------------ */
/* Descriptions (preview)                                              */
/* ------------------------------------------------------------------ */

const R = (v) => `**${v}**`;
const DESC = {
  server_edit: (a) => `⚙️ تعديل السيرفر${a.name ? ` ← ${R(a.name)}` : ''}`,
  system_channel_set: (a) => `⚙️ روم النظام ← ${R(a.channel)}`,
  role_create: (a) => `🎭 إنشاء رتبة ${R(a.name)}`,
  role_edit: (a) => `🎭 تعديل رتبة ${R(a.role)}`,
  role_delete: (a) => `🗑️ حذف رتبة ${R(a.role)}`,
  delete_all_roles: () => '🗑️ حذف **كل** الرتب (ما عدا المحمية)',
  category_create: (a) => `📁 إنشاء كاتيجوري ${R(a.name)}`,
  channel_create: (a) => `${a.channel_type === 'voice' ? '🔊' : '💬'} إنشاء روم ${R(a.name)}${a.category ? ` داخل ${a.category}` : ''}`,
  channel_edit: (a) => `✏️ تعديل روم ${R(a.channel)}`,
  channel_delete: (a) => `🗑️ حذف ${R(a.channel)}`,
  delete_all_channels: () => '🗑️ حذف **كل** الرومات والكاتيجوريات',
  permissions_set: (a) => `🔐 ضبط صلاحيات ${R(a.target ?? a.channel)}`,
  lock: (a) => `🔒 قفل ${R(a.target ?? a.channel)}`,
  unlock: (a) => `🔓 فتح ${R(a.target ?? a.channel)}`,
  send_message: (a) => `📨 إرسال رسالة في ${R(a.channel)}`,
  verify_panel: (a) => `✅ لوحة توثيق في ${R(a.channel)}`,
  ticket_panel: (a) => `🎫 لوحة تذاكر في ${R(a.channel)}`,
  member_role: (a) => `👤 ${norm(a.mode) === 'remove' ? 'سحب' : 'إعطاء'} رتبة ${R(a.role)}`,
  kick: (a) => `👢 طرد ${R(a.user)}`,
  ban: (a) => `🔨 حظر ${R(a.user)}`,
  unban: (a) => `♻️ فك حظر ${R(a.user)}`,
  timeout: (a) => `⏳ تايم أوت ${R(a.user)} (${a.minutes} د)`,
  nickname: (a) => `🏷️ لقب ${R(a.user)}`,
  purge: (a) => `🧹 مسح ${a.amount} رسالة من ${R(a.channel)}`,
  invite_create: (a) => `🔗 رابط دعوة لـ ${R(a.channel)}`,
};

export const HANDLER_TYPES = new Set(Object.keys(handlers));
export const DANGEROUS_TYPES = new Set([
  'role_delete', 'delete_all_roles', 'channel_delete', 'delete_all_channels', 'kick', 'ban', 'purge',
]);

export const describeAction = (a) => (DESC[a.type] ? DESC[a.type](a) : a.type);

/* ------------------------------------------------------------------ */
/* Execution                                                           */
/* ------------------------------------------------------------------ */

async function orderRoles(ctx) {
  const roles = ctx.createdRoles.filter((r) => ctx.guild.roles.cache.has(r.id));
  if (roles.length < 2) return;
  const top = ctx.me.roles.highest.position;
  if (top - roles.length < 1) return;
  try {
    await ctx.guild.roles.setPositions(roles.map((role, i) => ({ role: role.id, position: top - 1 - i })));
  } catch (e) {
    ctx.warnings.push('ما قدرت أرتب الرتب تلقائياً، رتبها يدوياً من إعدادات السيرفر');
  }
}

export async function executePlan(guild, actions, { delay = 450, keepChannelId, onProgress } = {}) {
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const ctx = {
    guild, me, delay, keepChannelId,
    roles: new Map(), channels: new Map(), categories: new Map(),
    created: [], createdRoles: [],
    ok: 0, failed: 0, errors: [], warnings: [], notes: [],
  };

  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    try {
      const note = await handlers[a.type](ctx, a);
      ctx.ok++;
      if (note) ctx.notes.push(note);
    } catch (e) {
      ctx.failed++;
      ctx.errors.push({ n: i + 1, type: a.type, msg: truncate(e?.message || String(e), 200) });
      console.error(`[action ${i + 1} ${a.type}]`, e?.message || e);
    }
    onProgress?.(i + 1, actions.length);
    await sleep(delay);
  }

  await orderRoles(ctx);
  return ctx;
}

export async function undoCreated(guild, created) {
  let n = 0;
  for (const item of [...created].reverse()) {
    const target = item.kind === 'role' ? guild.roles.cache.get(item.id) : guild.channels.cache.get(item.id);
    if (!target) continue;
    await target.delete(REASON).then(() => n++).catch(() => {});
    await sleep(350);
  }
  return n;
}
