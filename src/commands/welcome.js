// src/commands/welcome.js — نظام الترحيب والمغادرة  (/welcome and leave)
const {
  SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
  ModalBuilder, TextInputBuilder, TextInputStyle, ChannelSelectMenuBuilder, ChannelType, MessageFlags,
} = require('discord.js');
const { store, split } = require('../store');

const db = store('welcome');
const MAX_TEXT = 40000; // حوالي 20 رسالة لكل عضو
const EPHEMERAL = MessageFlags.Ephemeral;
const TYPES = {
  w: { name: 'الترحيب', color: '#57F287', text: '{tsbac} منور السيرفر' },
  l: { name: 'المغادرة', color: '#ED4245', text: '{tsbac} غادر السيرفر، نتمنى له التوفيق' },
};

function config(guildId, type) {
  db.data[guildId] ??= {};
  return (db.data[guildId][type] ??= {
    enabled: false, channelId: null, text: TYPES[type].text, color: TYPES[type].color,
    embed: true, image: '', avatar: true,
  });
}

const row = (...items) => new ActionRowBuilder().addComponents(...items);
const button = (id, label, style) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

// ───── بناء رسالة العضو ─────
function buildMessages(c, member, type) {
  const vars = {
    tsbac: `<@${member.id}>`,
    username: member.user.username,
    server: member.guild.name,
    count: member.guild.memberCount,
  };
  const text = c.text.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m));
  const parts = split(text, c.embed ? 4000 : 2000);
  const ping = type === 'w' && c.text.includes('{tsbac}');

  return parts.map((part, n) => {
    const first = n === 0;
    const last = n === parts.length - 1;
    const msg = { allowedMentions: { users: type === 'w' ? [member.id] : [] } };
    if (c.embed) {
      const embed = new EmbedBuilder().setColor(parseInt(c.color.slice(1), 16)).setDescription(part);
      if (first && c.avatar) embed.setThumbnail(member.user.displayAvatarURL({ size: 256 }));
      if (last && c.image) embed.setImage(c.image);
      msg.embeds = [embed];
      if (first && ping) msg.content = `<@${member.id}>`; // المنشن داخل الإمبلد ما ينبه
    } else {
      msg.content = part;
      if (last && c.image) {
        const ext = /\.(png|jpe?g|gif|webp)(\?|$)/i.exec(c.image)?.[1] ?? 'png';
        msg.files = [{ attachment: c.image, name: `image.${ext}` }];
      }
    }
    return msg;
  });
}

async function announce(member, type) {
  const c = db.data[member.guild.id]?.[type];
  if (!c?.enabled || !c.channelId) return;
  const channel = member.guild.channels.cache.get(c.channelId);
  if (!channel) return;
  for (const msg of buildMessages(c, member, type)) {
    try {
      await channel.send(msg);
    } catch (e) {
      if (!msg.files) throw e;
      delete msg.files; // رابط الصورة خربان: نرسل النص بدونها
      await channel.send(msg);
    }
  }
}

// ───── واجهات الإعداد ─────
function homePayload() {
  const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('👋 نظام الترحيب والمغادرة').setDescription([
    '**طريقة التفعيل**',
    '1️⃣ اضغط زر **نظام الترحيب** أو **نظام المغادرة**.',
    '2️⃣ اضغط **نعم** للتفعيل.',
    '3️⃣ اختر الروم من القائمة (ضروري).',
    '4️⃣ اكتب الرسالة، وعدّل اللون والصورة وشكل الرسالة.',
    '5️⃣ اضغط **معاينة** حتى تشوف النتيجة.',
    '',
    '**طريقة المنشن**',
    'اكتب `{tsbac}` بالمكان الي تريد يطلع بيه منشن العضو.',
    'مثال: `{tsbac} منور السيرفر`',
    'النتيجة: @العضو منور السيرفر',
    '',
    '**متغيرات إضافية**',
    '`{username}` اسم العضو • `{server}` اسم السيرفر • `{count}` عدد الأعضاء',
    '',
    '**المغادرة** تستخدم نفس `{tsbac}` ونفس الخطوات.',
    '💡 بالمغادرة العضو طالع من السيرفر، فممكن المنشن يظهر كأرقام، لذلك `{username}` أضمن.',
  ].join('\n'));
  return {
    content: '', embeds: [embed],
    components: [row(
      button('wl:ask:w', 'نظام الترحيب', ButtonStyle.Primary),
      button('wl:ask:l', 'نظام المغادرة', ButtonStyle.Secondary),
    )],
  };
}

function panelPayload(guildId, type, notice = '') {
  const c = config(guildId, type);
  const { name } = TYPES[type];
  const embed = new EmbedBuilder().setColor(parseInt(c.color.slice(1), 16)).setTitle(`⚙️ إعداد نظام ${name}`)
    .setDescription([
      '**شرح الأزرار**',
      `✍️ **رسالة ${name}**: تكتب الرسالة (5 خانات، كل خانة 4000 حرف).`,
      '➕ **تكملة النص**: تضيف كلام على الرسالة الحالية.',
      '🎨 **لون الشريط**: كود اللون فقط، مثل `#FF0000`.',
      '🖼️ **رابط الصورة**: صورة كبيرة أسفل الرسالة.',
      '📄 **نوع الرسالة**: عادية أو داخل إمبلد.',
      '👤 **صورة العضو**: تظهر فوق على الجانب (بالإمبلد فقط).',
      '👁️ **معاينة**: تشوف الرسالة قبل لا تنرسل للأعضاء.',
      '',
      '**الحالة الحالية**',
      `الروم: ${c.channelId ? `<#${c.channelId}>` : '⚠️ لم يتم اختياره'}`,
      `اللون: \`${c.color}\` • النوع: ${c.embed ? 'إمبلد' : 'عادية'}`,
      `صورة العضو: ${c.avatar ? '✅' : '❌'} • الصورة الكبيرة: ${c.image ? '✅' : '❌'}`,
      `طول الرسالة: ${c.text.length} / ${MAX_TEXT} حرف`,
    ].join('\n'));
  return {
    content: notice, embeds: [embed],
    components: [
      row(
        button(`wl:text:${type}`, `✍️ رسالة ${name}`, ButtonStyle.Primary),
        button(`wl:more:${type}`, '➕ تكملة النص', ButtonStyle.Secondary),
        button(`wl:color:${type}`, '🎨 لون الشريط', ButtonStyle.Secondary),
        button(`wl:image:${type}`, '🖼️ رابط الصورة', ButtonStyle.Secondary),
      ),
      row(
        button(`wl:mode:${type}`, c.embed ? '📄 إمبلد' : '📄 عادية', ButtonStyle.Secondary),
        button(`wl:avatar:${type}`, `👤 صورة العضو ${c.avatar ? '✅' : '❌'}`, ButtonStyle.Secondary),
        button(`wl:test:${type}`, '👁️ معاينة', ButtonStyle.Success),
      ),
      row(new ChannelSelectMenuBuilder().setCustomId(`wl:channel:${type}`).setPlaceholder(`اختر روم ${name}`)
        .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
      row(
        button('wl:home:x', '⬅️ رجوع', ButtonStyle.Secondary),
        button(`wl:no:${type}`, 'إيقاف النظام', ButtonStyle.Danger),
      ),
    ],
  };
}

function modal(id, title, fields) {
  const m = new ModalBuilder().setCustomId(id).setTitle(title);
  for (const f of fields) {
    const input = new TextInputBuilder().setCustomId(f.id).setLabel(f.label).setRequired(!!f.required)
      .setStyle(f.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setMaxLength(f.long ? 4000 : f.max);
    if (f.value) input.setValue(f.value);
    m.addComponents(row(input));
  }
  return m;
}

function textModal(id, title, current = '') {
  const chunks = current ? split(current, 4000) : [];
  const prefill = chunks.length <= 5 ? chunks : [];
  return modal(id, title, [0, 1, 2, 3, 4].map((n) => ({
    id: `p${n}`, label: `النص - جزء ${n + 1}`, long: true, required: n === 0, value: prefill[n],
  })));
}

async function handleComponent(i) {
  if (!i.memberPermissions.has(PermissionFlagsBits.Administrator)) {
    return i.reply({ content: '❌ للإدارة فقط.', flags: EPHEMERAL });
  }
  const [, act, type] = i.customId.split(':');
  if (act === 'home') return i.update(homePayload());

  const c = config(i.guildId, type);
  const { name } = TYPES[type];
  const show = (notice) => i.update(panelPayload(i.guildId, type, notice));

  switch (act) {
    case 'ask':
      return i.update({
        content: `هل تريد تفعيل نظام ${name}؟`, embeds: [],
        components: [row(button(`wl:yes:${type}`, 'نعم', ButtonStyle.Success), button(`wl:no:${type}`, 'لا', ButtonStyle.Danger))],
      });
    case 'no':
      c.enabled = false; db.save();
      return i.update({ content: `تم إلغاء تفعيل نظام ${name}`, embeds: [], components: [] });
    case 'yes':
      c.enabled = true; db.save();
      return show(`✅ تم تفعيل نظام ${name}`);
    case 'text':
      return i.showModal(textModal(`wl:mtext:${type}`, `رسالة ${name}`, c.text));
    case 'more':
      return i.showModal(textModal(`wl:mmore:${type}`, `تكملة رسالة ${name}`));
    case 'color':
      return i.showModal(modal(`wl:mcolor:${type}`, 'لون الشريط', [{ id: 'v', label: 'كود اللون مثل #FF0000', max: 7, required: true, value: c.color }]));
    case 'image':
      return i.showModal(modal(`wl:mimage:${type}`, 'رابط الصورة', [{ id: 'v', label: 'الرابط (فارغ = بدون صورة)', max: 1000, value: c.image }]));
    case 'mode':
      c.embed = !c.embed; db.save(); return show('✅ تم تغيير نوع الرسالة');
    case 'avatar':
      c.avatar = !c.avatar; db.save(); return show('✅ تم التغيير');
    case 'channel': {
      c.channelId = i.values[0]; db.save();
      const perms = i.guild.channels.cache.get(c.channelId)?.permissionsFor(i.guild.members.me);
      const ok = perms?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles]);
      return show(ok ? '✅ تم تحديد الروم' : '⚠️ تم تحديد الروم، لكن البوت تنقصه صلاحيات الإرسال بيه');
    }
    case 'test': {
      await i.deferReply({ flags: EPHEMERAL });
      const msgs = buildMessages(c, i.member, type).slice(0, 5);
      try {
        await i.editReply({ ...msgs[0], allowedMentions: { parse: [] } });
        for (const m of msgs.slice(1)) await i.followUp({ ...m, allowedMentions: { parse: [] }, flags: EPHEMERAL });
      } catch (e) {
        await i.editReply({ content: `❌ فشلت المعاينة، تأكد من رابط الصورة: ${e.message}`.slice(0, 2000), embeds: [] });
      }
      return;
    }
    // ───── نتائج النوافذ ─────
    case 'mtext':
    case 'mmore': {
      const added = [0, 1, 2, 3, 4].map((n) => i.fields.getTextInputValue(`p${n}`)).filter((v) => v.trim()).join('\n');
      const text = act === 'mmore' ? [c.text, added].filter(Boolean).join('\n') : added;
      if (!text.trim()) return show('❌ الرسالة فارغة');
      if (text.length > MAX_TEXT) return show(`❌ الرسالة أطول من ${MAX_TEXT} حرف`);
      c.text = text; db.save();
      return show('✅ تم حفظ الرسالة');
    }
    case 'mcolor': {
      const m = /^#?([0-9a-f]{6})$/i.exec(i.fields.getTextInputValue('v').trim());
      if (!m) return show('❌ كود لون غير صحيح');
      c.color = `#${m[1].toUpperCase()}`; db.save();
      return show('✅ تم تغيير اللون');
    }
    case 'mimage': {
      const url = i.fields.getTextInputValue('v').trim();
      if (url && !/^https?:\/\/\S+$/i.test(url)) return show('❌ الرابط لازم يبدأ بـ https://');
      c.image = url; db.save();
      return show('✅ تم حفظ الصورة');
    }
  }
}

const data = new SlashCommandBuilder()
  .setName('welcome')
  .setDescription('نظام الترحيب والمغادرة')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommandGroup((g) => g.setName('and').setDescription('الترحيب والمغادرة')
    .addSubcommand((s) => s.setName('leave').setDescription('إعداد الترحيب والمغادرة')));

module.exports = {
  commands: [{ data, execute: (i) => i.reply({ ...homePayload(), flags: EPHEMERAL }) }],
  componentPrefix: 'wl',
  handleComponent,
  onMemberAdd: (member) => announce(member, 'w'),
  onMemberRemove: (member) => announce(member, 'l'),
};
