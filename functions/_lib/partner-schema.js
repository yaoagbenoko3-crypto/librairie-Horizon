export async function ensurePartnerSchema(db) {
  const info = await db.prepare("PRAGMA table_info(partners)").all();
  const columns = new Set((info.results || []).map(row => row.name));
  if (!columns.has("application_id")) await db.prepare("ALTER TABLE partners ADD COLUMN application_id TEXT").run();
  if (!columns.has("referral_code")) await db.prepare("ALTER TABLE partners ADD COLUMN referral_code TEXT").run();
  await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_partners_referral_code ON partners(referral_code) WHERE referral_code IS NOT NULL").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS partner_credentials (partner_id TEXT PRIMARY KEY,password_hash TEXT NOT NULL,password_salt TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS partner_activation_tokens (token_hash TEXT PRIMARY KEY,partner_id TEXT NOT NULL,expires_at INTEGER NOT NULL,used_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS partner_sessions (token_hash TEXT PRIMARY KEY,partner_id TEXT NOT NULL,expires_at INTEGER NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
}
