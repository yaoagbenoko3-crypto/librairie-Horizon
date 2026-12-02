const hex = bytes => [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,"0")).join("");
export async function digest(value){return hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));}
export async function passwordHash(password,salt){
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:100000,hash:"SHA-256"},key,256));
}
export function cookieValue(request,name){
  const part=(request.headers.get("Cookie")||"").split(";").map(v=>v.trim()).find(v=>v.startsWith(name+"="));
  if (!part) return "";
  try { return decodeURIComponent(part.slice(name.length+1)); }
  catch { return ""; }
}
export function isSameOriginMutation(request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return true;
  const fetchSite = String(request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  if (fetchSite === "cross-site") return false;
  const origin = request.headers.get("Origin");
  // Cookie-authenticated browser mutations must prove same-origin. If Origin is absent,
  // accept only an explicit Fetch Metadata same-origin signal; otherwise fail closed.
  if (!origin) return fetchSite === "same-origin";
  try { return new URL(origin).origin === new URL(request.url).origin; }
  catch { return false; }
}
export async function requireAdmin(request,env){
  if(!env?.DB || !isSameOriginMutation(request)) return null;
  const token=cookieValue(request,"lh_admin");
  if(!token) return null;
  const tokenHash=await digest(token);
  const row=await env.DB.prepare("SELECT a.id,a.email,a.role FROM admin_sessions s JOIN admin_users a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at>? AND a.is_active=1").bind(tokenHash,Math.floor(Date.now()/1000)).first();
  return row||null;
}
export function sessionCookie(token,maxAge){
  return "lh_admin="+encodeURIComponent(token)+"; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age="+maxAge;
}
