import 'dotenv/config';

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

// الموديلات بالترتيب: يبدأ بالأول، ولو ما اشتغل ينتقل للتالي تلقائياً
const DEFAULT_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
];

// GEMINI_MODELS="a,b,c" يستبدل القائمة كلها، و GEMINI_MODEL="a" يُضاف في المقدمة
const models = [
  ...new Set(
    process.env.GEMINI_MODELS
      ? list(process.env.GEMINI_MODELS)
      : [...list(process.env.GEMINI_MODEL), ...DEFAULT_MODELS],
  ),
];

export const config = {
  token: process.env.DISCORD_TOKEN,
  geminiKey: process.env.GEMINI_API_KEY,
  models,
  model: models[0], // للعرض في السجل فقط
  ownerIds: list(process.env.OWNER_IDS),
  strictOwners: process.env.STRICT_OWNERS === 'true',
  autoConfirm: process.env.AUTO_CONFIRM === 'true',
  actionDelayMs: Number(process.env.ACTION_DELAY_MS || 450),
};

for (const [key, val] of [['DISCORD_TOKEN', config.token], ['GEMINI_API_KEY', config.geminiKey]]) {
  if (!val) {
    console.error(`Missing env var: ${key} (check your .env file)`);
    process.exit(1);
  }
}
