// أمر /مسح
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

const data = new SlashCommandBuilder()
  .setName('مسح')
  .setDescription('حذف رسائل من هذا الروم')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
  .setDMPermission(false)
  .addIntegerOption((o) => o.setName('العدد').setDescription('من 1 إلى 100').setMinValue(1).setMaxValue(100).setRequired(true))
  .addUserOption((o) => o.setName('العضو').setDescription('رسائل عضو معين فقط'));

async function execute(i) {
  const say = (content) => (i.deferred ? i.editReply({ content }) : i.reply({ content, flags: MessageFlags.Ephemeral }));
  if (!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) return say('❌ ما عندك صلاحية إدارة الرسائل.');
  const need = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory];
  if (!i.channel.permissionsFor(i.guild.members.me)?.has(need)) return say('❌ البوت محتاج: رؤية الروم، إدارة الرسائل، قراءة السجل.');

  await i.deferReply({ flags: MessageFlags.Ephemeral });
  const count = i.options.getInteger('العدد', true);
  const user = i.options.getUser('العضو');
  let target = count;
  if (user) {
    const recent = await i.channel.messages.fetch({ limit: 100 });
    target = [...recent.filter((m) => m.author.id === user.id).values()].slice(0, count);
    if (!target.length) return say('ما لقيت رسائل لهذا العضو ضمن آخر 100 رسالة.');
  }
  const deleted = await i.channel.bulkDelete(target, true); // يتجاهل الأقدم من 14 يوم
  return say(`🧹 تم مسح ${deleted.size} رسالة.`);
}

module.exports = { commands: [{ data, execute }] };
