import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { truncate } from './utils.js';

export const COLORS = { main: 0x5865f2, ok: 0x57f287, warn: 0xfee75c, err: 0xed4245, grey: 0x99aab5 };

export const noMentions = { parse: [], repliedUser: false };

export const box = (title, desc, color = COLORS.main) =>
  new EmbedBuilder()
    .setTitle(truncate(title || '​', 250))
    .setDescription(truncate(desc || '​', 4000))
    .setColor(color);

export const confirmRow = (dangerous) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('plan:run')
      .setLabel('تنفيذ')
      .setEmoji('✅')
      .setStyle(dangerous ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder().setCustomId('plan:cancel').setLabel('إلغاء').setEmoji('❌').setStyle(ButtonStyle.Secondary),
  );

export const undoRow = () =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('plan:undo').setLabel('تراجع').setEmoji('↩️').setStyle(ButtonStyle.Secondary),
  );

export const bar = (done, total, size = 20) => {
  const filled = total ? Math.round((done / total) * size) : 0;
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
};
