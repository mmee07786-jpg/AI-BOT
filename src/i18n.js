// الترجمة: عربي / إنجليزي / الاثنين | Translations: Arabic / English / both
// المفاتيح اللي تبدأ بـ "s." قصيرة (تنربط بـ " | ")، والباقي رسائل طويلة (سطر فاضي بينهم)
// Keys starting with "s." are short (joined with " | "), the rest are long messages (blank line between)
const db = require('./db');

const T = {
  // ===== عام | general =====
  'err.perm': { ar: '❌ ما عندك صلاحية لاستخدام هذا الأمر.', en: "❌ You don't have permission to use this." },
  'err.generic': { ar: '⚠️ صار خطأ غير متوقع، حاول مرة ثانية.', en: '⚠️ Something went wrong, please try again.' },
  'err.guildOnly': { ar: 'هذا الأمر يعمل داخل السيرفرات فقط.', en: 'This only works inside servers.' },
  'err.botPerm': { ar: '⚠️ ينقص البوت صلاحية: **{perm}**', en: '⚠️ The bot is missing permission: **{perm}**' },
  'err.badColor': { ar: '❌ اللون غير صحيح. مثال: `#5865F2`', en: '❌ Invalid color. Example: `#5865F2`' },
  'err.badUrl': { ar: '❌ الرابط غير صحيح، لازم يبدأ بـ http أو https.', en: '❌ Invalid link, it must start with http or https.' },
  's.yes': { ar: 'نعم', en: 'Yes' },
  's.no': { ar: 'لا', en: 'No' },
  's.none': { ar: 'لا يوجد', en: 'None' },
  's.noReason': { ar: 'بدون سبب', en: 'No reason provided' },
  's.phDefault': { ar: 'اتركه فاضي للنص الافتراضي', en: 'Leave empty for the default' },
  's.fTitle': { ar: 'العنوان', en: 'Title' },
  's.fDesc': { ar: 'الوصف', en: 'Description' },
  's.fColor': { ar: 'اللون', en: 'Color' },
  's.fImage': { ar: 'صورة كبيرة (رابط)', en: 'Image URL' },
  's.fThumb': { ar: 'صورة مصغرة (رابط)', en: 'Thumbnail URL' },
  's.fUser': { ar: 'العضو', en: 'User' },
  's.fModerator': { ar: 'المشرف', en: 'Moderator' },
  's.fReason': { ar: 'السبب', en: 'Reason' },
  's.fDuration': { ar: 'المدة', en: 'Duration' },

  // ===== التوثيق | verification =====
  's.panelTitle': { ar: 'توثيق حساب روبلوكس', en: 'Roblox Account Verification' },
  'verify.panelDesc': {
    ar: 'اضغط على زر **توثيق** واكتب يوزر حسابك في روبلوكس، وراح يعطيك البوت كود تضعه في وصف حسابك (About) ثم تضغط **تحقق**.\nبعد التوثيق يتغير اسمك تلقائياً إلى اسم حسابك في روبلوكس ويوزره بين قوسين، وتحصل على رتبة التوثيق.\nإذا ما تعرف كيف، اضغط **كيف أوثق؟**',
    en: 'Press **Verify** and type your Roblox username. The bot gives you a code to put in your Roblox profile description (About), then press **Check**.\nAfter verifying, your nickname becomes your Roblox name with your username in parentheses, and you get the verified role.\nNot sure how? Press **How to verify**.',
  },
  's.verifyBtn': { ar: '✅ توثيق', en: '✅ Verify' },
  's.helpBtn': { ar: '❓ كيف أوثق؟', en: '❓ How to verify' },
  's.checkBtn': { ar: '🔄 تحقق', en: '🔄 Check' },
  's.openProfile': { ar: 'فتح البروفايل', en: 'Open profile' },
  's.panelModalTitle': { ar: 'تعديل لوحة التوثيق', en: 'Verification panel' },
  's.usernameModalTitle': { ar: 'توثيق روبلوكس', en: 'Roblox verify' },
  's.fUsername': { ar: 'يوزر روبلوكس', en: 'Roblox username' },
  's.stepsTitle': { ar: 'خطوات التوثيق', en: 'Verification steps' },
  's.helpTitle': { ar: 'كيف أوثق حسابي؟', en: 'How do I verify?' },
  's.logTitle': { ar: 'توثيق جديد', en: 'New verification' },
  's.settingsTitle': { ar: 'إعدادات التوثيق', en: 'Verification settings' },
  'verify.notConfigured': { ar: '⚠️ نظام التوثيق غير مفعّل بعد، بلّغ الإدارة.', en: '⚠️ Verification is not set up yet, tell the staff.' },
  'verify.alreadyVerified': {
    ar: '✅ حسابك موثّق مسبقاً: **{display}** (@{username}).\nلتغيير الحساب اطلب من الإدارة فك الربط.',
    en: '✅ You are already verified as **{display}** (@{username}).\nTo change account, ask the staff to unlink you.',
  },
  'verify.invalidName': {
    ar: '❌ اليوزر غير صحيح. اليوزر من 3 إلى 20 حرف، أحرف إنجليزية وأرقام و `_` فقط.',
    en: '❌ Invalid username. 3-20 characters: English letters, numbers and `_` only.',
  },
  'verify.notFound': {
    ar: '❌ ما لقيت حساب روبلوكس بهذا اليوزر: `{name}`.\nتأكد من كتابة **اليوزر** وليس اسم العرض.',
    en: "❌ I couldn't find a Roblox account with username `{name}`.\nMake sure you typed the **username**, not the display name.",
  },
  'verify.taken': { ar: '❌ حساب روبلوكس هذا موثّق مسبقاً مع عضو آخر.', en: '❌ This Roblox account is already verified by another member.' },
  'verify.robloxDown': { ar: '⚠️ ما قدرت أتصل بروبلوكس حالياً، حاول بعد شوي.', en: "⚠️ I couldn't reach Roblox right now, try again in a moment." },
  'verify.found': { ar: '✅ تم إيجاد الحساب: **{display}** (@{username})', en: '✅ Account found: **{display}** (@{username})' },
  'verify.step1': { ar: '**الخطوة 1:** انسخ الكود التالي (لازم يكون نفسه بالضبط):', en: '**Step 1:** Copy this code (it must match exactly):' },
  'verify.step2': {
    ar: '**الخطوة 2:** افتح بروفايلك في روبلوكس ← **Edit** (✏️) ← الصق الكود في خانة **About / الوصف** ← **Save**.\n**الخطوة 3:** ارجع هنا واضغط زر **تحقق**.\n⏳ الكود صالح لمدة **{minutes}** دقيقة.',
    en: '**Step 2:** Open your Roblox profile → **Edit** (✏️) → paste the code in the **About / description** box → **Save**.\n**Step 3:** Come back here and press **Check**.\n⏳ The code is valid for **{minutes}** minutes.',
  },
  'verify.noPending': {
    ar: '⌛ انتهت صلاحية الكود أو ما بدأت التوثيق. اضغط زر **توثيق** من جديد.',
    en: "⌛ Your code expired or you haven't started. Press **Verify** again.",
  },
  'verify.cooldown': { ar: '⏳ انتظر 5 ثواني قبل المحاولة مرة ثانية.', en: '⏳ Wait 5 seconds before trying again.' },
  'verify.codeMissing': {
    ar: '❌ ما لقيت الكود في وصف حسابك.\n• تأكد إنك لصقت الكود **كما هو** وضغطت حفظ.\n• انتظر 10-20 ثانية ثم اضغط **تحقق** مرة ثانية.\n• تأكد إن الحساب هو نفس الحساب اللي كتبت يوزره.',
    en: "❌ I couldn't find the code in your profile description.\n• Make sure you pasted it **exactly** and saved.\n• Wait 10-20 seconds, then press **Check** again.\n• Make sure it is the same account whose username you typed.",
  },
  'verify.success': {
    ar: '🎉 **تم التحقق بنجاح!**\nتم ربط حسابك **{display}** (@{username})، وتقدر تمسح الكود من وصف حسابك.',
    en: '🎉 **Verified successfully!**\nYour account **{display}** (@{username}) is linked. You can remove the code from your profile now.',
  },
  'verify.nickOk': { ar: '✏️ تم تغيير اسمك في السيرفر إلى: **{nick}**', en: '✏️ Your server nickname is now: **{nick}**' },
  'verify.nickFail': {
    ar: '⚠️ ما قدرت أغير اسمك (رتبتي أقل من رتبتك أو أنت مالك السيرفر). غيّره يدوياً أو بلّغ الإدارة.',
    en: "⚠️ I couldn't change your nickname (my role is below yours, or you own the server). Change it manually or tell the staff.",
  },
  'verify.roleFail': {
    ar: '⚠️ ما قدرت أعطيك رتبة التوثيق، بلّغ الإدارة (لازم رتبة البوت تكون أعلى من رتبة التوثيق).',
    en: "⚠️ I couldn't give you the verified role, tell the staff (the bot's role must be above it).",
  },
  'verify.logBody': {
    ar: 'العضو: {user}\nحساب روبلوكس: **{display}** (@{username})\nالآيدي: `{id}`',
    en: 'Member: {user}\nRoblox account: **{display}** (@{username})\nID: `{id}`',
  },
  'verify.help': {
    ar: [
      '1️⃣ اضغط زر **توثيق** واكتب **اليوزر نيم** الخاص بحسابك في روبلوكس (وليس اسم العرض). تلقاه في: روبلوكس ← الإعدادات ← معلومات الحساب.',
      '2️⃣ يعطيك البوت **كود** من 5 كلمات، انسخه.',
      '3️⃣ **كيف تحط الكود في الوصف (About):**',
      '• افتح روبلوكس (الموقع أو التطبيق) ← بروفايلك.',
      '• اضغط **Edit** (✏️) لتعديل البروفايل.',
      '• الصق الكود في خانة **About / الوصف** ثم اضغط **Save**.',
      '4️⃣ ارجع لديسكورد واضغط **تحقق**.',
      '',
      '✅ بعد النجاح يتغير اسمك إلى **اسم العرض (اليوزر)** وتحصل على رتبة التوثيق، وتقدر تمسح الكود.',
      '',
      '**مشاكل شائعة:**',
      '• الكود لازم يكون نفسه بالضبط، وتأكد إنك ضغطت حفظ.',
      '• انتظر 10-20 ثانية وأعد المحاولة.',
      '• إذا انتهى الكود اضغط **توثيق** من جديد للحصول على كود جديد.',
    ].join('\n'),
    en: [
      '1️⃣ Press **Verify** and type your Roblox **username** (not the display name). Find it in: Roblox → Settings → Account Info.',
      '2️⃣ The bot gives you a **code** made of 5 words, copy it.',
      '3️⃣ **How to put the code in your description (About):**',
      '• Open Roblox (website or app) → your profile.',
      '• Press **Edit** (✏️) to edit the profile.',
      '• Paste the code in the **About / description** box and press **Save**.',
      '4️⃣ Come back to Discord and press **Check**.',
      '',
      '✅ After success your nickname becomes **Display name (username)** and you get the verified role. You can remove the code afterwards.',
      '',
      '**Common problems:**',
      '• The code must match exactly, and make sure you saved.',
      '• Wait 10-20 seconds and try again.',
      '• If the code expired, press **Verify** again to get a new one.',
    ].join('\n'),
  },
  'verify.roleBad': {
    ar: '❌ ما أقدر أستخدم الرتبة **{role}** (رتبة بوت، أو @everyone، أو أعلى من رتبة البوت). ارفع رتبة البوت فوقها.',
    en: "❌ I can't use the role **{role}** (bot-managed, @everyone, or above the bot's role). Move the bot's role above it.",
  },
  'verify.channelFail': {
    ar: '❌ ما قدرت أرسل الرسالة في الروم. تأكد من صلاحيات البوت (عرض الروم، إرسال الرسائل، تضمين الروابط).',
    en: "❌ I couldn't post in that channel. Check the bot's permissions (View Channel, Send Messages, Embed Links).",
  },
  'verify.noSetup': { ar: '⚠️ شغّل `/verify setup` أولاً.', en: '⚠️ Run `/verify setup` first.' },
  'verify.badFormat': {
    ar: '❌ الصيغة لازم تحتوي `{display}` أو `{username}`. مثال: `{display} ({username})`',
    en: '❌ The format must contain `{display}` or `{username}`. Example: `{display} ({username})`',
  },
  'verify.summary': {
    ar: '**الروم:** {channel}\n**رتبة الموثّقين:** {verified}\n**رتبة غير الموثّقين:** {unverified}\n**روم السجل:** {log}\n**صيغة الاسم:** `{format}`\n**تغيير الاسم:** {nick}\n**السماح بتكرار الحساب:** {dup}\n**صلاحية الكود:** {minutes} دقيقة',
    en: '**Channel:** {channel}\n**Verified role:** {verified}\n**Unverified role:** {unverified}\n**Log channel:** {log}\n**Nickname format:** `{format}`\n**Change nickname:** {nick}\n**Allow duplicate accounts:** {dup}\n**Code validity:** {minutes} min',
  },
  'verify.noLink': { ar: 'ℹ️ {user} غير مرتبط بأي حساب روبلوكس.', en: 'ℹ️ {user} is not linked to any Roblox account.' },
  'verify.unlinked': { ar: '✅ تم فك ربط {user} وسحب رتبة التوثيق منه.', en: '✅ {user} was unlinked and the verified role removed.' },
  'verify.lookup': {
    ar: '👤 {user}\n🎮 **{display}** (@{username})\n🆔 `{id}`\n🔗 [البروفايل]({url})\n🕒 <t:{ts}:F>',
    en: '👤 {user}\n🎮 **{display}** (@{username})\n🆔 `{id}`\n🔗 [Profile]({url})\n🕒 <t:{ts}:F>',
  },
  'verify.setupDone': { ar: '✅ تم إرسال لوحة التوثيق في {channel}.\n{url}', en: '✅ The verification panel was sent to {channel}.\n{url}' },
  'verify.editDone': { ar: '✅ تم تحديث لوحة التوثيق.\n{url}', en: '✅ The verification panel was updated.\n{url}' },

  // ===== التوبات | tops =====
  's.noEntries': { ar: 'لا توجد عناصر بعد.', en: 'No entries yet.' },
  'top.created': { ar: '✅ تم إنشاء التوب **{name}** في {where}.\n{url}\nأضف عناصر بالأمر `/top add`.', en: '✅ Top **{name}** created in {where}.\n{url}\nAdd entries with `/top add`.' },
  'top.updated': { ar: '✅ تم تحديث التوب **{name}**.', en: '✅ Top **{name}** updated.' },
  'top.updatedRepost': {
    ar: '✅ تم تحديث التوب **{name}** وأُعيد إرسال الرسالة (اسم وصورة الويب هوك يتغيرون عند الإرسال فقط).',
    en: '✅ Top **{name}** updated and the message was re-posted (webhook name and avatar only change when a message is sent).',
  },
  'top.added': { ar: '✅ تمت إضافة **{name}** في المركز {rank}.', en: '✅ Added **{name}** at rank {rank}.' },
  'top.entryUpdated': { ar: '✅ تم تعديل المركز {rank}.', en: '✅ Rank {rank} updated.' },
  'top.removed': { ar: '✅ تم حذف **{name}** (المركز {rank}).', en: '✅ Removed **{name}** (rank {rank}).' },
  'top.moved': { ar: '✅ تم نقل **{name}** من المركز {from} إلى {to}.', en: '✅ Moved **{name}** from rank {from} to {to}.' },
  'top.cleared': { ar: '✅ تم مسح كل عناصر **{name}**.', en: '✅ All entries of **{name}** were cleared.' },
  'top.refreshed': { ar: '✅ تم تحديث **{name}**.', en: '✅ **{name}** refreshed.' },
  'top.channelMoved': { ar: '✅ تم نقل **{name}** إلى {channel}.', en: '✅ **{name}** moved to {channel}.' },
  'top.deleted': { ar: '🗑️ تم حذف التوب **{name}**.', en: '🗑️ Top **{name}** deleted.' },
  'top.noTops': { ar: 'ما فيه توبات بعد. أنشئ واحد بالأمر `/top create`.', en: 'No tops yet. Create one with `/top create`.' },
  'top.notFound': { ar: '❌ ما لقيت توب بهذا الاسم. استخدم `/top list`.', en: '❌ No top with that name. Use `/top list`.' },
  'top.badName': { ar: '❌ اسم التوب غير صالح.', en: '❌ Invalid top name.' },
  'top.exists': { ar: '❌ يوجد توب بنفس الاسم.', en: '❌ A top with that name already exists.' },
  'top.limit': { ar: '❌ وصلت للحد الأقصى ({max} توب).', en: '❌ You reached the limit ({max} tops).' },
  'top.needTarget': { ar: '❌ اختر روم أو ضع رابط ويب هوك.', en: '❌ Pick a channel or give a webhook URL.' },
  'top.badWebhookName': { ar: '❌ ديسكورد ما يقبل اسم ويب هوك يحتوي على discord أو clyde.', en: '❌ Discord does not allow webhook names containing discord or clyde.' },
  'top.badWebhookUrl': { ar: '❌ رابط الويب هوك غير صحيح.', en: '❌ Invalid webhook URL.' },
  'top.nothingToEdit': { ar: '❌ ما حددت أي شيء للتعديل.', en: '❌ You did not choose anything to edit.' },
  'top.entriesLimit': { ar: '❌ وصلت للحد الأقصى ({max} عنصر).', en: '❌ You reached the limit ({max} entries).' },
  'top.rankInvalid': { ar: '❌ رقم المركز غير موجود.', en: '❌ That rank does not exist.' },
  'top.tooLong': { ar: '❌ القائمة طويلة جداً للإيمبد، احذف بعض العناصر.', en: '❌ The list is too long for one embed, remove some entries.' },
  'top.channelGone': { ar: '❌ الروم محذوف أو ما أقدر أشوفه.', en: '❌ The channel was deleted or I cannot see it.' },
  'top.webhookGone': { ar: '❌ الويب هوك محذوف أو غير صالح.', en: '❌ The webhook was deleted or is invalid.' },
  'top.externalNoMove': { ar: '❌ ما أقدر أنقل توب مربوط برابط ويب هوك خارجي.', en: '❌ I cannot move a top that uses an external webhook URL.' },

  // ===== الإدارة | moderation =====
  's.act.ban': { ar: 'حظر', en: 'Ban' },
  's.act.unban': { ar: 'فك حظر', en: 'Unban' },
  's.act.kick': { ar: 'طرد', en: 'Kick' },
  's.act.timeout': { ar: 'تايم أوت', en: 'Timeout' },
  's.act.untimeout': { ar: 'إلغاء تايم أوت', en: 'Timeout removed' },
  'mod.dm': { ar: 'تم اتخاذ إجراء ضدك في سيرفر **{guild}**.\nالسبب: {reason}', en: 'An action was taken against you in **{guild}**.\nReason: {reason}' },
  'mod.done': { ar: '✅ تم تنفيذ **{action}** على {user}.\nالسبب: {reason}', en: '✅ **{action}** applied to {user}.\nReason: {reason}' },
  'mod.cantSelf': { ar: '❌ ما تقدر تنفذ هذا على نفسك.', en: "❌ You can't do this to yourself." },
  'mod.cantBot': { ar: '❌ ما أقدر أنفذ هذا على نفسي.', en: "❌ I can't do this to myself." },
  'mod.hierarchyBot': {
    ar: '❌ ما أقدر أنفذ الإجراء على هذا العضو (رتبته أعلى من رتبتي أو مساوية لها، أو هو مالك السيرفر).',
    en: "❌ I can't act on this member (their role is equal or higher than mine, or they own the server).",
  },
  'mod.hierarchyUser': { ar: '❌ رتبة هذا العضو أعلى منك أو مساوية لرتبتك.', en: '❌ This member has a role equal to or higher than yours.' },
  'mod.notBanned': { ar: 'ℹ️ {user} غير محظور.', en: 'ℹ️ {user} is not banned.' },
  'mod.notInGuild': { ar: '❌ هذا العضو غير موجود في السيرفر.', en: '❌ This member is not in the server.' },
  'mod.badDuration': { ar: '❌ المدة غير صحيحة. أمثلة: 30s ، 10m ، 2h ، 1d ، 1h30m', en: '❌ Invalid duration. Examples: 30s, 10m, 2h, 1d, 1h30m' },
  'mod.durationMax': { ar: '❌ أقصى مدة للتايم أوت هي 28 يوم.', en: '❌ The maximum timeout is 28 days.' },
  'mod.notTimedOut': { ar: 'ℹ️ {user} ليس عليه تايم أوت.', en: 'ℹ️ {user} is not timed out.' },

  // ===== الرتب التلقائية | auto roles =====
  'auto.everyone': { ar: '❌ ما أقدر أستخدم رتبة @everyone.', en: "❌ I can't use @everyone." },
  'auto.managed': { ar: '❌ الرتبة **{role}** تابعة لبوت أو خدمة، ما أقدر أعطيها.', en: '❌ The role **{role}** is managed by a bot/integration, I cannot assign it.' },
  'auto.tooHigh': { ar: '❌ الرتبة **{role}** أعلى من رتبة البوت. ارفع رتبة البوت فوقها.', en: "❌ The role **{role}** is above the bot's role. Move the bot's role above it." },
  'auto.exists': { ar: 'ℹ️ {role} موجودة مسبقاً في الرتب التلقائية.', en: 'ℹ️ {role} is already an auto role.' },
  'auto.added': { ar: '✅ تمت إضافة {role} للرتب التلقائية.', en: '✅ {role} added to the auto roles.' },
  'auto.notFound': { ar: 'ℹ️ {role} ليست من الرتب التلقائية.', en: 'ℹ️ {role} is not an auto role.' },
  'auto.removed': { ar: '✅ تم حذف {role} من الرتب التلقائية.', en: '✅ {role} removed from the auto roles.' },
  'auto.cleared': { ar: '✅ تم حذف الرتب التلقائية.', en: '✅ Auto roles cleared.' },
  's.pickRoles': { ar: 'اختر الرتب (حتى 25)', en: 'Pick roles (up to 25)' },
  'auto.pick': {
    ar: 'اختر الرتب اللي تبيها تنعطى تلقائياً. تقدر تكرر الأمر لإضافة أكثر (لا يوجد حد 100).',
    en: 'Pick the roles to give automatically. Run the command again to add more (there is no 100 limit).',
  },
  'auto.manyDone': { ar: '✅ تمت إضافة {added} رتبة، وتخطيت {skipped} (مكررة أو ما أقدر أعطيها).', en: '✅ Added {added} roles, skipped {skipped} (duplicates or roles I cannot assign).' },
  's.autoMembers': { ar: 'رتب الأعضاء', en: 'Member roles' },
  's.autoBots': { ar: 'رتب البوتات', en: 'Bot roles' },

  // ===== الإعدادات | settings =====
  'settings.languageSet': { ar: '✅ تم تغيير اللغة.', en: '✅ Language updated.' },
  'settings.modlogSet': { ar: '✅ روم سجل الإدارة: {channel}', en: '✅ Mod log channel: {channel}' },
  'settings.modlogOff': { ar: '✅ تم إيقاف سجل الإدارة.', en: '✅ Mod log disabled.' },
};

function fill(str, vars) {
  return str.replace(/\{(\w+)\}/g, (m, k) => (vars && Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

function tr(lang, key, vars = {}) {
  const entry = T[key];
  if (!entry) return key;
  if (lang === 'ar') return fill(entry.ar, vars);
  if (lang === 'en') return fill(entry.en, vars);
  const sep = key.startsWith('s.') ? ' | ' : '\n\n';
  return fill(entry.ar, vars) + sep + fill(entry.en, vars);
}

const getLang = (guildId) => db.getGuild(guildId).language;

module.exports = { T, tr, getLang };
