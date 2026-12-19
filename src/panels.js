import { MessageFlags } from 'discord.js';

// نسخة مؤقتة: ترد على أي زر برسالة خاصة بالمستخدم فقط
export async function handlePanelButton(i) {
  await i.reply({
    content: 'هذا الزر غير مفعّل بعد.',
    flags: MessageFlags.Ephemeral,
  });
}
