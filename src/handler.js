import { ComponentType } from 'discord.js';
import { config } from './config.js';
import { isAdminMember } from './access.js';
import { planActions } from './ai.js';
import { snapshotGuild } from './snapshot.js';
import { HANDLER_TYPES, DANGEROUS_TYPES, describeAction, executePlan, undoCreated } from './executor.js';
import { COLORS, box, confirmRow, undoRow, noMentions, bar } from './ui.js';
import { truncate } from './utils.js';

const MAX_ACTIONS = 150;
const MAX_HISTORY = 6;
const history = new Map(); // channelId -> [{ user, assistant }]
const busy = new Set(); // guildId (تنفيذ واحد بنفس الوقت لكل سيرفر)

function remember(channelId, user, assistant) {
  const list = history.get(channelId) ?? [];
  list.push({ user: truncate(user, 2000), assistant: truncate(assistant, 2000) });
  while (list.length > MAX_HISTORY) list.shift();
  history.set(channelId, list);
}

async function readAttachments(msg) {
  const texts = [];
  const images = [];

  const sources = [msg];
  if (msg.reference?.messageId) {
    const ref = await msg.fetchReference().catch(() => null);
    if (ref) {
      if (ref.content) texts.push(`[رسالة مقتبسة من ${ref.author.tag}]\n${truncate(ref.content, 6000)}`);
      sources.push(ref);
    }
  }

  for (const m of sources) {
    for (const a of m.attachments.values()) {
      if (a.contentType?.startsWith('image/')) {
        images.push(a.url);
      } else if ((a.contentType?.startsWith('text/') || /\.(txt|md|json|csv)$/i.test(a.name || '')) && a.size <= 200_000) {
        const t = await fetch(a.url).then((r) => r.text()).catch(() => null);
        if (t) texts.push(`--- ${a.name} ---\n${truncate(t, 15000)}`);
      }
    }
  }
  return { texts, images };
}

function previewText(summary, actions) {
  const lines = [];
  let len = 0;
  for (let i = 0; i < actions.length; i++) {
    const line = `\`${i + 1}.\` ${truncate(describeAction(actions[i]), 140)}`;
    if (len + line.length > 3000) {
      lines.push(`…و ${actions.length - i} إجراء آخر`);
      break;
    }
    lines.push(line);
    len += line.length + 1;
  }
  return `${truncate(summary, 800)}\n\n${lines.join('\n')}`;
}

async function runPlan(msg, statusMsg, actions) {
  busy.add(msg.guild.id);
  const edit = (payload) => statusMsg.edit({ ...payload, allowedMentions: noMentions }).catch(() => {});
  let last = 0;

  try {
    await edit({
      embeds: [box('⏳ جاري التنفيذ', `${bar(0, actions.length)}  0/${actions.length}`, COLORS.warn)],
      components: [],
    });

    const ctx = await executePlan(msg.guild, actions, {
      delay: config.actionDelayMs,
      keepChannelId: msg.channel.id,
      onProgress: (done, total) => {
        const now = Date.now();
        if (done < total && now - last < 3000) return;
        last = now;
        edit({ embeds: [box('⏳ جاري التنفيذ', `${bar(done, total)}  ${done}/${total}`, COLORS.warn)] });
      },
    });

    const lines = [`✅ نجح: **${ctx.ok}**   |   ❌ فشل: **${ctx.failed}**`];
    if (ctx.notes.length) lines.push('', ...ctx.notes.slice(0, 10));
    if (ctx.warnings.length) lines.push('', ...[...new Set(ctx.warnings)].slice(0, 5).map((w) => `⚠️ ${w}`));
    if (ctx.errors.length) {
      lines.push('', ...ctx.errors.slice(0, 10).map((e) => `❌ #${e.n} \`${e.type}\`: ${e.msg}`));
      if (ctx.errors.length > 10) lines.push(`…و ${ctx.errors.length - 10} أخطاء أخرى`);
    }

    const color = ctx.failed === 0 ? COLORS.ok : ctx.ok === 0 ? COLORS.err : COLORS.warn;
    await edit({
      embeds: [box('📊 نتيجة التنفيذ', lines.join('\n'), color)],
      components: ctx.created.length ? [undoRow()] : [],
    });

    if (ctx.created.length) {
      const col = statusMsg.createMessageComponentCollector({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === msg.author.id && i.customId === 'plan:undo',
        time: 10 * 60 * 1000,
        max: 1,
      });
      col.on('collect', async (i) => {
        await i.deferUpdate().catch(() => {});
        await edit({ embeds: [box('↩️ جاري التراجع', 'أحذف كل اللي انصنع...', COLORS.warn)], components: [] });
        const n = await undoCreated(msg.guild, ctx.created);
        await edit({ embeds: [box('↩️ تم التراجع', `انحذف **${n}** عنصر من اللي أنشأته.`, COLORS.grey)], components: [] });
      });
      col.on('end', (_, reason) => {
        if (reason === 'time') edit({ components: [] });
      });
    }
  } catch (e) {
    console.error('[runPlan]', e);
    await edit({ embeds: [box('❌ خطأ أثناء التنفيذ', truncate(e?.message || String(e), 500), COLORS.err)], components: [] });
  } finally {
    busy.delete(msg.guild.id);
  }
}

export async function handleMessage(client, msg) {
  if (msg.author.bot || !msg.guild || !msg.member) return;
  if (!msg.mentions.has(client.user, { ignoreEveryone: true, ignoreRoles: true })) return;
  if (!isAdminMember(msg.guild, msg.member)) return; // الأعضاء العاديين: تجاهل كامل

  const text = msg.content.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim();
  if (!text && msg.attachments.size === 0 && !msg.reference) {
    await msg.reply({
      embeds: [box('👋 أهلاً', 'منشنّي واكتب اللي تبيه، مثلاً: **سوّلي سيرفر مجتمع كامل** أو **سكّر روم الشات**.')],
      allowedMentions: noMentions,
    });
    return;
  }

  if (busy.has(msg.guild.id)) {
    await msg.reply({ embeds: [box('⏳ انتظر', 'فيه تنفيذ شغال حالياً، انتظر يخلص.', COLORS.warn)], allowedMentions: noMentions });
    return;
  }

  // تخطيط الذكاء الاصطناعي
  const typing = setInterval(() => msg.channel.sendTyping().catch(() => {}), 8000);
  msg.channel.sendTyping().catch(() => {});
  let plan;
  try {
    const [snapshot, att] = await Promise.all([snapshotGuild(msg.guild), readAttachments(msg)]);
    plan = await planActions({
      snapshot,
      history: history.get(msg.channel.id) ?? [],
      text,
      attachmentTexts: att.texts,
      images: att.images,
      authorTag: msg.author.tag,
    });
  } catch (e) {
    console.error('[plan]', e);
    await msg.reply({ embeds: [box('❌ خطأ', truncate(e?.message || String(e), 500), COLORS.err)], allowedMentions: noMentions });
    return;
  } finally {
    clearInterval(typing);
  }

  const known = plan.actions.filter((a) => HANDLER_TYPES.has(a.type));
  const unknown = plan.actions.length - known.length;
  const actions = known.slice(0, MAX_ACTIONS);
  const summary = plan.summary || 'تمام.';

  remember(msg.channel.id, text || '(مرفقات)', `${summary}${actions.length ? `\n[actions: ${actions.map((a) => a.type).join(', ')}]` : ''}`);

  // رد فقط (بدون تنفيذ)
  if (actions.length === 0) {
    await msg.reply({
      embeds: [box('🤖', unknown ? `${summary}\n\n⚠️ تجاهلت ${unknown} إجراء غير مدعوم.` : summary)],
      allowedMentions: noMentions,
    });
    return;
  }

  const dangerous = actions.some((a) => DANGEROUS_TYPES.has(a.type));
  let preview = previewText(summary, actions);
  if (unknown) preview += `\n\n⚠️ تجاهلت ${unknown} إجراء غير مدعوم.`;
  if (dangerous) preview += '\n\n⚠️ **فيها إجراءات خطيرة** (حذف/طرد/حظر/مسح)، راجعها قبل التنفيذ.';

  // تنفيذ مباشر لو التأكيد التلقائي شغال والخطة غير خطيرة
  if (config.autoConfirm && !dangerous) {
    const status = await msg.reply({ embeds: [box('📋 الخطة', preview)], allowedMentions: noMentions });
    await runPlan(msg, status, actions);
    return;
  }

  const confirmMsg = await msg.reply({
    embeds: [box('📋 الخطة', preview, dangerous ? COLORS.warn : COLORS.main)],
    components: [confirmRow(dangerous)],
    allowedMentions: noMentions,
  });

  const col = confirmMsg.createMessageComponentCollector({
    componentType: ComponentType.Button,
    filter: (i) => i.user.id === msg.author.id && i.customId.startsWith('plan:') && i.customId !== 'plan:undo',
    time: 5 * 60 * 1000,
  });

  col.on('collect', async (i) => {
    if (i.customId === 'plan:cancel') {
      col.stop('done');
      await i.update({ embeds: [box('❌ تم الإلغاء', 'ما نفذت شي.', COLORS.grey)], components: [] }).catch(() => {});
      return;
    }
    if (i.customId === 'plan:run') {
      col.stop('done');
      await i.deferUpdate().catch(() => {});
      await runPlan(msg, confirmMsg, actions);
    }
  });

  col.on('end', (_, reason) => {
    if (reason === 'time') {
      confirmMsg
        .edit({ embeds: [box('⌛ انتهى الوقت', 'أعد الطلب لو تبي تنفذه.', COLORS.grey)], components: [] })
        .catch(() => {});
    }
  });
}
