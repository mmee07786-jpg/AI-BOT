// نقطة تشغيل البوت | Bot entry point
require('dotenv').config();
const { Client, GatewayIntentBits, Events, MessageFlags } = require('discord.js');
const { tr, getLang } = require('./src/i18n');
const { UserError } = require('./src/utils');

if (!process.env.TOKEN) {
  console.error('❌ TOKEN is missing. Put it in the .env file or in the hosting environment variables.\n❌ التوكن ناقص، ضعه في ملف .env أو في متغيرات البيئة بالاستضافة.');
  process.exit(1);
}

const modules = [
  require('./src/commands/verify'),
  require('./src/commands/top'),
  require('./src/commands/moderation'),
  require('./src/commands/autorole'),
  require('./src/commands/settings'),
];

const commands = new Map();
const componentHandlers = new Map();
for (const m of modules) {
  for (const c of m.commands) commands.set(c.data.name, c);
  if (m.componentPrefix) componentHandlers.set(m.componentPrefix, m.handleComponent);
}

// GuildMembers = صلاحية مميزة لازم تتفعل من بوابة المطورين | privileged intent, enable it in the developer portal
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers] });

client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Logged in as ${c.user.tag} | تم تسجيل الدخول`);
  const body = [...commands.values()].map((x) => x.data.toJSON());
  try {
    if (process.env.GUILD_ID) {
      const guild = await c.guilds.fetch(process.env.GUILD_ID);
      await guild.commands.set(body);
      await c.application.commands.set([]); // نمنع تكرار الأوامر | avoid duplicate global commands
      console.log(`✅ Registered ${body.length} commands in guild ${guild.name}`);
    } else {
      await c.application.commands.set(body);
      console.log(`✅ Registered ${body.length} global commands (may take a few minutes to appear)`);
    }
  } catch (err) {
    console.error('❌ Failed to register commands:', err);
  }
});

async function reportError(interaction, err) {
  let message;
  if (err instanceof UserError) {
    message = tr(interaction.guildId ? getLang(interaction.guildId) : 'both', err.key, err.vars);
  } else {
    console.error('Interaction error:', err);
    message = tr(interaction.guildId ? getLang(interaction.guildId) : 'both', 'err.generic');
  }
  try {
    const payload = { content: message, flags: MessageFlags.Ephemeral };
    if (interaction.replied || (interaction.deferred && interaction.isMessageComponent())) await interaction.followUp(payload);
    else if (interaction.deferred) await interaction.editReply({ content: message, embeds: [], components: [] });
    else await interaction.reply(payload);
  } catch (e) {
    console.error('Could not report error:', e.message);
  }
}

client.on(Events.InteractionCreate, async (interaction) => {
  // 🔍 لوق تشخيصي: كل تفاعل يوصل + كم تأخر | diagnostic: every interaction received + its delay
  try {
    const what = interaction.isChatInputCommand()
      ? `/${interaction.commandName} ${interaction.options.getSubcommand(false) ?? ''}`.trim()
      : (interaction.customId ?? `type ${interaction.type}`);
    console.log('[interaction]', what, '| by', interaction.user?.tag, '| delay', Date.now() - interaction.createdTimestamp, 'ms');
  } catch {}

  try {
    if (!interaction.inGuild()) {
      if (interaction.isRepliable()) await interaction.reply({ content: tr('both', 'err.guildOnly'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (interaction.isChatInputCommand()) {
      const cmd = commands.get(interaction.commandName);
      if (cmd) await cmd.execute(interaction);
      else console.warn('[interaction] no handler for command:', interaction.commandName);
    } else if (interaction.isAutocomplete()) {
      const cmd = commands.get(interaction.commandName);
      if (cmd?.autocomplete) await cmd.autocomplete(interaction);
    } else if (interaction.isButton() || interaction.isModalSubmit() || interaction.isAnySelectMenu()) {
      const handler = componentHandlers.get(interaction.customId.split(':')[0]);
      if (handler) await handler(interaction);
      else console.warn('[interaction] no handler for component:', interaction.customId);
    }
  } catch (err) {
    if (interaction.isAutocomplete()) return console.error('Autocomplete error:', err.message);
    await reportError(interaction, err);
  }
});

client.on(Events.GuildMemberAdd, (member) => {
  require('./src/commands/autorole').onMemberAdd(member).catch((e) => console.error('Auto role error:', e.message));
});
client.on(Events.GuildMemberRemove, (member) => {
  try { require('./src/commands/verify').onMemberRemove(member); } catch (e) { console.error(e.message); }
});

client.on(Events.Error, (e) => console.error('Client error:', e));
client.on(Events.Warn, (m) => console.warn('Client warn:', m));
client.on(Events.ShardDisconnect, (ev, id) => console.warn(`[gateway] shard ${id} disconnected (code ${ev?.code})`));
client.on(Events.ShardReconnecting, (id) => console.warn(`[gateway] shard ${id} reconnecting...`));
client.on(Events.ShardResume, (id) => console.log(`[gateway] shard ${id} resumed`));
client.on(Events.ShardError, (e, id) => console.error(`[gateway] shard ${id} error:`, e.message));
process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));

client.login(process.env.TOKEN);
