import { digest, passwordHash, randomHex } from "../../_lib/partner-auth.js";
import {ensurePartnerSchema} from "../../_lib/partner-schema.js";
import {consumeRateLimit} from "../../_lib/rate-limit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service indisponible."},503);
  let body; try { body=await request.json(); } catch { return json({success:false,message:"Données invalides."},400); }
  const token=String(body.token||"").trim(), password=String(body.password||"");
  if(token.length<20) return json({success:false,message:"Code d'activation invalide."},400);
  if(password.length<14||password.length>200) return json({success:false,message:"Mot de passe trop court (14 caractères minimum)."},400);
  try {
    const ip=request.headers.get("CF-Connecting-IP")||"unknown";
    const ipLimit=await consumeRateLimit(env.DB,"partner-activation-ip",ip,10,3600);
    if(!ipLimit.allowed)return json({success:false,message:"Trop de tentatives d’activation. Réessayez plus tard."},429);
    await ensurePartnerSchema(env.DB);
    const tokenHash=await digest(token);
    const activation=await env.DB.prepare("SELECT t.partner_id FROM partner_activation_tokens t JOIN partners p ON p.id=t.partner_id WHERE t.token_hash=? AND t.used_at IS NULL AND t.expires_at>? AND p.status='Approuvé'").bind(tokenHash,Math.floor(Date.now()/1000)).first();
    if(!activation) return json({success:false,message:"Code d'activation invalide, expiré ou déjà utilisé."},400);
    const salt=randomHex(16), hash=await passwordHash(password,salt);
    const result=await env.DB.prepare("UPDATE partner_activation_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND used_at IS NULL AND expires_at>?").bind(tokenHash,Math.floor(Date.now()/1000)).run();
    if(!result.meta?.changes) return json({success:false,message:"Ce code a déjà été utilisé."},409);
    await env.DB.prepare("INSERT INTO partner_credentials(partner_id,password_hash,password_salt) VALUES(?,?,?) ON CONFLICT(partner_id) DO UPDATE SET password_hash=excluded.password_hash,password_salt=excluded.password_salt,updated_at=CURRENT_TIMESTAMP").bind(activation.partner_id,hash,salt).run();
    return json({success:true,message:"Compte partenaire activé. Vous pouvez maintenant vous connecter."},201);
  } catch { return json({success:false,message:"Activation impossible pour le moment."},500); }
}
