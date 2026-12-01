import { digest, passwordHash, cookieValue, isSameOriginMutation } from "./auth.js";
export { digest, passwordHash };
export async function requirePartner(request, env) {
  if (!env?.DB || !isSameOriginMutation(request)) return null;
  const token = cookieValue(request, "lh_partner");
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT p.id,p.referral_code,p.commission_rate,p.status,a.first_name,a.last_name,a.country,a.city,a.phone,a.email FROM partner_sessions s JOIN partners p ON p.id=s.partner_id JOIN partner_applications a ON a.id=p.application_id WHERE s.token_hash=? AND s.expires_at>? AND p.status='Approuvé'"
  ).bind(await digest(token), Math.floor(Date.now()/1000)).first();
  return row || null;
}
export function partnerCookie(token, maxAge) {
  return "lh_partner=" + encodeURIComponent(token) + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" + maxAge;
}
export function randomHex(bytes=32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return [...data].map(v=>v.toString(16).padStart(2,"0")).join("");
}
