import { config } from './config.js';
import { SYSTEM_PROMPT } from './prompt.js';

const OUTPUT_RULES = `

## OUTPUT FORMAT (this overrides every earlier instruction about calling a tool)
No tools exist. Reply with exactly ONE JSON object and nothing else (no markdown, no code fences):
{"summary": "<short reply to the admin>", "actions": [ { "type": "<action type>", ...all the fields that action needs } ]}
- Every action MUST carry all of its fields (name, role, channel, category, overwrites...). An action with only "type" is useless.
- "type" is ALWAYS the action type (role_create, channel_create, ...). For channel_create the kind of channel goes in "channel_type" ("text"|"voice"|"announcement"|"forum"|"stage"), never in "type".
- If there is nothing to execute, return "actions": [].`;

function parsePlan(candidate) {
  const raw = (candidate?.content?.parts ?? [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  if (!raw) return null;
  const clean = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(clean);
  } catch {
    const a = clean.indexOf('{');
    const b = clean.lastIndexOf('}');
    if (a === -1 || b <= a) return null;
    try {
      return JSON.parse(clean.slice(a, b + 1));
    } catch {
      return null;
    }
  }
}

// موديل فشل مؤقتاً/دائماً يُؤجَّل ويُجرَّب غيره (الاسم -> وقت العودة)
const cooldown = new Map();

function orderedModels() {
  const now = Date.now();
  const ready = config.models.filter((m) => (cooldown.get(m) ?? 0) <= now);
  const waiting = config.models.filter((m) => !ready.includes(m));
  return [...ready, ...waiting];
}

async function callGemini(model, body) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.geminiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`${res.status}: ${text.slice(0, 200)}`);
    err.status = res.status;
    err.body = text;
    throw err;
  }
  return res.json();
}

// هل يستاهل ننتقل للموديل التالي؟
function isRetryable(err) {
  if (err.fatal) return false;
  const s = err.status;
  if (s === undefined) return true; // خطأ شبكة أو انتهاء مهلة
  if ([403, 404, 408, 429].includes(s) || s >= 500) return true;
  return s === 400 && /model/i.test(err.body || '');
}

function cooldownFor(err) {
  if (err.status === 404 || err.status === 403) return 60 * 60_000; // الموديل غير متاح
  if (err.status === 429) return 60_000; // ضغط/حد استخدام
  return 30_000;
}

export async function planActions({ snapshot, history, text, attachmentTexts, images, authorTag }) {
  const contents = [];

  for (const h of history) {
    contents.push({ role: 'user', parts: [{ text: h.user }] });
    contents.push({ role: 'model', parts: [{ text: h.assistant }] });
  }

  let state = JSON.stringify(snapshot);
  if (state.length > 70000) state = state.slice(0, 70000) + '…(truncated)';

  const parts = [];
  if (Array.isArray(images) && images.length > 0) {
    for (const url of images) {
      parts.push({ text: `[Attached image URL: ${url}]` });
    }
  }

  parts.push({
    text:
      `Live server state:\n${state}\n\n` +
      `Admin (${authorTag}) says:\n${text || '(no text, see attachments)'}` +
      (attachmentTexts.length ? `\n\nAttached files:\n${attachmentTexts.join('\n\n')}` : ''),
  });

  contents.push({ role: 'user', parts });

  const body = {
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT + OUTPUT_RULES }],
    },
    contents,
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      maxOutputTokens: 32768,
    },
  };

  const failures = [];

  for (const model of orderedModels()) {
    try {
      const data = await callGemini(model, body);
      const candidate = data.candidates?.[0];
      if (candidate?.finishReason === 'MAX_TOKENS') {
        const err = new Error('الخطة طويلة جداً، قسّم الطلب على مراحل.');
        err.fatal = true;
        throw err;
      }

      const input = parsePlan(candidate);
      if (!input) {
        const err = new Error('no plan returned');
        err.noPlan = true;
        throw err;
      }

      return {
        model,
        summary: String(input.summary || ''),
        actions: Array.isArray(input.actions) ? input.actions.filter((a) => a && typeof a.type === 'string') : [],
      };
    } catch (err) {
      if (!isRetryable(err) && !err.noPlan) throw err;
      cooldown.set(model, Date.now() + cooldownFor(err));
      failures.push(`• ${model}: ${err.status ?? (err.noPlan ? 'بدون خطة' : 'خطأ اتصال')}`);
      console.warn(`[ai] الموديل ${model} فشل (${err.status ?? err.message}) - أجرب التالي`);
    }
  }

  throw new Error(`كل الموديلات فشلت:\n${failures.join('\n')}`);
}
