// نسخة مؤقتة: ترد فقط عند منشن البوت، وتحتاج ربطًا بـ ai.js و access.js و executor.js
export async function handleMessage(client, msg) {
  if (msg.author.bot || !msg.guild) return;
  if (!msg.mentions.has(client.user)) return;

  const text = msg.content.replace(/<@!?\d+>/g, '').trim();
  if (!text) return;

  await msg.reply('✅ البوت شغال. هذا handler مؤقت ولم يُربط بالذكاء الاصطناعي بعد.');
}
