import { ButtonBuilder, ActionRowBuilder, ButtonStyle, ChannelType, EmbedBuilder, MessageFlags, OverwriteType, PermissionFlagsBits as P } from 'discord.js';
import { sleep } from './utils.js';

const REASON = 'Server Builder AI';
const reply = (i, content) => i.editReply({ content });

export async function handlePanelButton(i) {
  const id = i.customId;
  if (id.startsWith('plan:')) return; // أزرار التأكيد تُعالج عبر collectors
  if (!i.guild) return;

  if (id.startsWith('verify:')) return verify(i, id.split(':')[1]);
  if (id.startsWith('ticket:open:')) return openTicket(i, id);
  if (id === 'ticket:close') return closeTicket(i);
}

/* ---------------------------- التوثيق ---------------------------- */

async function verify(i, roleId) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const role = i.guild.roles.cache.get(roleId);
  if (!role) return reply(i, '❌ رتبة التوثيق غير موجودة، كلّم الإدارة.');
  if (!role.editable) return reply(i, '❌ ما أقدر أعطي هذي الرتبة (رتبتها أعلى من رتبة البوت).');

  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  if (!member) return reply(i, '❌ ما قدرت أجيب بياناتك.');
  if (member.roles.cache.has(role.id)) return reply(i, '✅ أنت موثّق من قبل.');

  await member.roles.add(role, REASON).catch(() => null);
  const ok = member.roles.cache.has(role.id) || (await i.guild.members.fetch(i.user.id)).roles.cache.has(role.id);
  return reply(i, ok ? `✅ تم توثيقك وأخذت رتبة **${role.name}**` : '❌ صار خطأ أثناء التوثيق.');
}

/* ----------------------------- التذاكر ----------------------------- */

async function openTicket(i, id) {
  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const [, , catId, supId] = id.split(':');

  const existing = i.guild.channels.cache.find((c) => c.topic === `ticket:${i.user.id}`);
  if (existing) return reply(i, `عندك تذكرة مفتوحة: <#${existing.id}>`);

  const category = catId !== '0' ? i.guild.channels.cache.get(catId) : null;
  const support = supId !== '0' ? i.guild.roles.cache.get(supId) : null;
  const me = i.guild.members.me;

  const allow = [P.ViewChannel, P.SendMessages, P.ReadMessageHistory, P.AttachFiles, P.EmbedLinks];
  const overwrites = [
    { id: i.guild.roles.everyone.id, deny: [P.ViewChannel] },
    { id: i.user.id, allow },
    { id: me.id, allow: [...allow, P.ManageChannels] },
  ];
  if (support) overwrites.push({ id: support.id, allow: [...allow, P.ManageMessages] });

  const name = `ticket-${i.user.username.toLowerCase().replace(/[^a-z0-9]/g, '') || i.user.id.slice(-4)}`.slice(0, 90);

  try {
    const ch = await i.guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: category?.type === ChannelType.GuildCategory ? category.id : undefined,
      topic: `ticket:${i.user.id}`,
      permissionOverwrites: overwrites,
      reason: REASON,
    });

    const embed = new EmbedBuilder()
      .setTitle('🎫 تذكرة جديدة')
      .setDescription(`أهلاً <@${i.user.id}>، اكتب مشكلتك بالتفصيل وراح يرد عليك فريق الدعم قريباً.`)
      .setColor(0x5865f2);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:close').setLabel('إغلاق التذكرة').setEmoji('🔒').setStyle(ButtonStyle.Danger),
    );
    await ch.send({
      content: `<@${i.user.id}>${support ? ` <@&${support.id}>` : ''}`,
      embeds: [embed],
      components: [row],
      allowedMentions: { users: [i.user.id], roles: support ? [support.id] : [] },
    });
    return reply(i, `✅ انفتحت تذكرتك: <#${ch.id}>`);
  } catch (e) {
    console.error('[ticket:open]', e?.message || e);
    return reply(i, '❌ ما قدرت أفتح التذكرة (تأكد أن البوت عنده صلاحية Manage Channels).');
  }
}

async function closeTicket(i) {
  const ch = i.channel;
  if (!ch?.topic?.startsWith('ticket:')) {
    return i.reply({ content: '❌ هذا مو روم تذكرة.', flags: MessageFlags.Ephemeral });
  }

  const ownerId = ch.topic.split(':')[1];
  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  const isSupport = ch.permissionOverwrites.cache.some(
    (o) => o.type === OverwriteType.Role && o.id !== i.guild.id && member?.roles.cache.has(o.id),
  );
  const allowed = i.user.id === ownerId || isSupport || i.memberPermissions.has(P.ManageChannels);
  if (!allowed) {
    return i.reply({ content: '❌ ما عندك صلاحية تغلق هذي التذكرة.', flags: MessageFlags.Ephemeral });
  }

  await i.reply('🔒 راح تنحذف التذكرة بعد 5 ثواني...');
  await sleep(5000);
  await ch.delete(REASON).catch(() => {});
}
