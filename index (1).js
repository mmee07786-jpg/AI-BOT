import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { config } from './config.js';
import { handleMessage } from './handler.js';
import { handlePanelButton } from './panels.js';

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, (c) => {
  console.log(`✅ Logged in as ${c.user.tag} | model: ${config.model}`);
});

// الأعضاء العاديين: تجاهل كامل (التحقق من الصلاحية داخل handleMessage قبل أي رد)
client.on(Events.MessageCreate, (msg) => {
  handleMessage(client, msg).catch((e) => console.error('[message]', e));
});

// أزرار لوحة التوثيق والتذاكر فقط (أزرار التأكيد تُعالج عبر collectors)
client.on(Events.InteractionCreate, (i) => {
  if (i.isButton()) handlePanelButton(i).catch((e) => console.error('[button]', e));
});

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

client.login(config.token);
