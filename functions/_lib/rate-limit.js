import { digest } from "./auth.js";

/**
 * D1-backed rate limiter for public endpoints.
 * The key is hashed before storage so raw IP addresses are not retained here.
 */
export async function consumeRateLimit(db, namespace, identity, limit, windowSeconds) {
  await db.prepare(`
    CREATE TABLE IF NOT EXISTS security_rate_limits (
      rate_key TEXT PRIMARY KEY,
      hit_count INTEGER NOT NULL,
      window_started INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `).run();
  const key = await digest(String(namespace) + "|" + String(identity || "unknown"));
  const now = Math.floor(Date.now() / 1000);
  await db.prepare(`
    INSERT INTO security_rate_limits(rate_key, hit_count, window_started, updated_at)
    VALUES(?, 1, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(rate_key) DO UPDATE SET
      hit_count = CASE WHEN window_started <= ? THEN 1 ELSE hit_count + 1 END,
      window_started = CASE WHEN window_started <= ? THEN excluded.window_started ELSE window_started END,
      updated_at = CURRENT_TIMESTAMP
  `).bind(key, now, now - windowSeconds, now - windowSeconds).run();
  const row = await db.prepare("SELECT hit_count FROM security_rate_limits WHERE rate_key=?").bind(key).first();
  return { allowed: Number(row?.hit_count || 0) <= limit, remaining: Math.max(0, limit - Number(row?.hit_count || 0)) };
}
