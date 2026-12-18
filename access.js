import { PermissionFlagsBits } from 'discord.js';
import { config } from './config.js';

// أدمن = مالك السيرفر، أو عنده Administrator، أو موجود في OWNER_IDS
export function isAdminMember(guild, member) {
  if (!member) return false;
  if (config.ownerIds.includes(member.id)) return true;
  if (config.strictOwners) return false;
  if (guild.ownerId === member.id) return true;
  return member.permissions.has(PermissionFlagsBits.Administrator);
}
