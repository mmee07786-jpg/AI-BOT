import 'dotenv/config';

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  token: process.env.DISCORD_TOKEN,
  geminiKey: process.env.GEMINI_API_KEY,
  model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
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
