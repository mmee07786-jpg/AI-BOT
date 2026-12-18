import { ChannelType } from 'discord.js';

const TYPE_NAMES = {
  [ChannelType.GuildText]: 'text',
  [ChannelType.GuildVoice]: 'voice',
  [ChannelType.GuildCategory]: 'category',
  [ChannelType.GuildAnnouncement]: 'announcement',
  [ChannelType.GuildStageVoice]: 'stage',
  [ChannelType.GuildForum]: 'forum',
  [ChannelType.GuildMedia]: 'media',
};

export async function snapshotGuild(guild) {
  await Promise.all([guild.channels.fetch(), guild.roles.fetch()]).catch(() => {});
  const me = guild.members.me;

  const roles = [...guild.roles.cache.values()]
    .sort((a, b) => b.position - a.position)
    .slice(0, 200)
    .map((r) => ({
      name: r.name,
      id: r.id,
      position: r.position,
      ...(r.managed ? { managed: true } : {}),
      ...(r.permissions.has('Administrator') ? { administrator: true } : {}),
    }));

  const all = [...guild.channels.cache.values()].sort((a, b) => a.rawPosition - b.rawPosition).slice(0, 450);
  const categories = all
    .filter((c) => c.type === ChannelType.GuildCategory)
    .map((c) => ({ name: c.name, id: c.id, channels: [] }));
  const byId = new Map(categories.map((c) => [c.id, c]));
  const uncategorized = [];

  for (const c of all) {
    if (c.type === ChannelType.GuildCategory) continue;
    const item = { name: c.name, id: c.id, type: TYPE_NAMES[c.type] || String(c.type) };
    const cat = c.parentId && byId.get(c.parentId);
    (cat ? cat.channels : uncategorized).push(item);
  }

  return {
    server: { name: guild.name, id: guild.id, members: guild.memberCount, ownerId: guild.ownerId },
    botHighestRole: me?.roles.highest.name,
    roles,
    categories,
    uncategorized,
  };
}
