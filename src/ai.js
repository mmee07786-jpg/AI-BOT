import { config } from './config.js';
import { SYSTEM_PROMPT } from './prompt.js';

const PLAN_DECLARATION = {
  name: 'submit_plan',
  description: 'Submit the reply to the admin and the ordered list of actions to execute on the Discord server.',
  parameters: {
    type: 'OBJECT',
    properties: {
      summary: {
        type: 'STRING',
        description: 'Short reply to the admin in their language.',
      },
      actions: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            type: { type: 'STRING' },
          },
          required: ['type'],
        },
      },
    },
    required: ['summary', 'actions'],
  },
};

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

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.geminiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents,
      tools: [{ functionDeclarations: [PLAN_DECLARATION] }],
      toolConfig: {
        functionCallingConfig: {
          mode: 'ANY',
          allowedFunctionNames: ['submit_plan'],
        },
      },
      generationConfig: {
        temperature: 0.2,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`خطأ من Gemini API (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') {
    throw new Error('الخطة طويلة جداً، قسّم الطلب على مراحل.');
  }

  const callPart = candidate?.content?.parts?.find((p) => p.functionCall);
  if (!callPart) {
    throw new Error('الذكاء الاصطناعي ما رجّع خطة.');
  }

  const input = callPart.functionCall.args || {};
  return {
    summary: String(input.summary || ''),
    actions: Array.isArray(input.actions) ? input.actions.filter((a) => a && typeof a.type === 'string') : [],
  };
}
