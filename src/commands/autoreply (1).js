// src/commands/autoreply.js — نظام الرد التلقائي  (/الرد التلقائي)
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags,
} = require('discord.js');
const { store, split } = require('../store');

const db = store('autoreply'); // يبقى بالذاكرة حتى يرد فوراً
const drafts = new Map();      // ردود قيد الإنشاء
const EPHEMERAL = MessageFlags.Ephemeral;

// يتجاهل التشكيل والتطويل والمسافات الزايدة وحالة الأحرف
const normalize = (s) => s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const row = (...items) => new ActionRowBuilder().addComponents(...items);
const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

function homePayload(notice = '') {
  return {
    content: notice,
    embeds: [new EmbedBuilder().setColor(0x5865f2).setTitle('🤖 الرد التلقائي').setDescription([
      '➕ **إضافة رد**: تكتب الكلمة، تختار صورة أو رسالة، وتقرر تنحذف رسالة العضو لو لا.',
      '📋 **عرض الردود**: كل الكلمات المضافة.',
      '🗑️ **حذف رد**: تكتب الكلمة الي تريد تشيلها.',
      '',
      'البوت يرد لمن تكون رسالة العضو هي الكلمة نفسها.',
    ].join('\n'))],
    components: [row(
      button('ar:add', '➕ إضافة رد', ButtonStyle.Success),
      button('ar:list', '📋 عرض الردود', ButtonStyle.Primary),
      button('ar:remove', '🗑️ حذف رد', ButtonStyle.Danger),
    )],
  };
}

function modal(id, title, label, long) {
  const input = new TextInputBuilder().setCustomId('v').setLabel(label).setRequired(true)
    .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(long ? 4000 : 200);
  return new ModalBuilder().setCustomId(id).setTitle(title).addComponents(row(input));
}

async function handleComponent(i) {
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: '❌ للإدارة فقط.', flags: EPHEMERAL });
  }
  const [, act, arg] = i.customId.split(':');
  const key = `${i.guildId}:${i.user.id}`;
  const list = (db.data[i.guildId] ??= {});
  const draft = drafts.get(key);
  const value = () => i.fields.getTextInputValue('v').trim();
  const expired = () => i.update(homePayload('⚠️ انتهت العملية، ابدأ من جديد.'));

  switch (act) {
    case 'add':
      return i.showModal(modal('ar:mword', 'إضافة رد', 'شنو الكلمة؟'));
    case 'remove':
      return i.showModal(modal('ar:mremove', 'حذف رد', 'اكتب الكلمة الي تريد تحذفها'));
    case 'list': {
      const words = Object.values(list).map((r) => `• ${r.word} — ${r.type === 'image' ? 'صورة' : 'رسالة'}${r.del ? ' (يحذف الرسالة)' : ''}`);
      return i.reply({ content: (split(words.join('\n'), 1900)[0] ?? 'ما عندك ردود بعد.'), flags: EPHEMERAL, allowedMentions: { parse: [] } });
    }
    case 'mword': {
      const word = value();
      if (!normalize(word)) return i.update(homePayload('❌ الكلمة فارغة'));
      drafts.set(key, { word });
      return i.update({
        content: `تريد البوت يرد على «${word}» بشنو؟`, embeds: [], allowedMentions: { parse: [] },
        components: [row(button('ar:type:image', '🖼️ صورة', ButtonStyle.Primary), button('ar:type:text', '💬 رسالة عادية', ButtonStyle.Secondary))],
      });
    }
    case 'type': {
      if (!draft) return expired();
      draft.type = arg;
      return i.showModal(arg === 'image'
        ? modal('ar:mvalue', 'رد بصورة', 'رابط الصورة')
        : modal('ar:mvalue', 'رد برسالة', 'اكتب الرسالة', true));
    }
    case 'mvalue': {
      if (!draft?.type) return expired();
      const v = value();
      if (!v) return i.update(homePayload('❌ الرد فارغ'));
      if (draft.type === 'image' && !/^https?:\/\/\S+$/i.test(v)) return i.update(homePayload('❌ الرابط لازم يبدأ بـ https://'));
      draft.value = v;
      return i.update({
        content: 'تريد البوت يحذف رسالة العضو ويخلي الرد، لو تبقى رسالته؟', embeds: [],
        components: [row(button('ar:del:yes', '🗑️ احذفها', ButtonStyle.Danger), button('ar:del:no', '📌 ابقيها', ButtonStyle.Success))],
      });
    }
    case 'del': {
      if (!draft?.value) return expired();
      list[normalize(draft.word)] = { ...draft, del: arg === 'yes' };
      drafts.delete(key);
      db.save();
      return i.update(homePayload('✅ تم حفظ الرد التلقائي'));
    }
    case 'mremove': {
      const word = normalize(value());
      if (!Object.hasOwn(list, word)) return i.update(homePayload('❌ هذي الكلمة ما موجودة'));
      delete list[word];
      db.save();
      return i.update(homePayload('🗑️ تم الحذف'));
    }
  }
}

async function onMessage(msg) {
  if (!msg.guildId || msg.author.bot || !msg.content) return;
  const list = db.data[msg.guildId];
  const word = normalize(msg.content);
  if (!list || !Object.hasOwn(list, word)) return;
  const r = list[word];

  const payloads = r.type === 'image'
    ? [{ embeds: [new EmbedBuilder().setImage(r.value)] }]
    : split(r.value.replaceAll('{tsbac}', `<@${msg.author.id}>`), 2000).map((content) => ({ content }));

  for (const [n, p] of payloads.entries()) {
    const options = { ...p, allowedMentions: { users: [msg.author.id], repliedUser: false } };
    if (n === 0 && !r.del) await msg.reply(options);
    else await msg.channel.send(options);
  }
  if (r.del) await msg.delete(); // يحتاج صلاحية إدارة الرسائل
}

const data = new SlashCommandBuilder()
  .setName('الرد')
  .setDescription('الرد التلقائي')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((s) => s.setName('التلقائي').setDescription('إعداد الردود التلقائية'));

module.exports = {
  commands: [{ data, execute: (i) => i.reply({ ...homePayload(), flags: EPHEMERAL }) }],
  componentPrefix: 'ar',
  handleComponent,
  onMessage,
};
