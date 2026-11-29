import { digest, passwordHash, randomHex } from "../../_lib/partner-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service indisponible."},503);
  let body; try { body=await request.json(); } catch { return json({success:false,message:"Données invalides."},400); }
  const token=String(body.token||"").trim(), password=String(body.password||"");
  if(token.length<20||password.length<14||password.length>200) return json({success:false,message:"Code invalide ou mot de passe trop court (14 caractères minimum)."},400);
  try {
    const tokenHash=await digest(token);
    const activation=await env.DB.prepare("SELECT partner_id FROM partner_activation_tokens WHERE token_hash=? AND used_at IS NULL AND expires_at>?").bind(tokenHash,Math.floor(Date.now()/1000)).first();
    if(!activation) return json({success:false,message:"Code d'activation invalide, expiré ou déjà utilisé."},400);
    const salt=randomHex(16), hash=await passwordHash(password,salt);
    const claimed=await env.DB.prepare("UPDATE partner_activation_tokens SET used_at=CURRENT_TIMESTAMP WHERE token_hash=? AND used_at IS NULL AND expires_at>?").bind(tokenHash,Math.floor(Date.now()/1000)).run();
    if(!claimed.meta?.changes) return json({success:false,message:"Ce code a déjà été utilisé."},409);
    await env.DB.prepare("INSERT INTO partner_credentials(partner_id,password_hash,password_salt) VALUES(?,?,?) ON CONFLICT(partner_id) DO UPDATE SET password_hash=excluded.password_hash,password_salt=excluded.password_salt,updated_at=CURRENT_TIMESTAMP").bind(activation.partner_id,hash,salt).run();
    return json({success:true,message:"Compte partenaire activé. Vous pouvez maintenant vous connecter."},201);
  } catch { return json({success:false,message:"Activation impossible pour le moment."},500); }
}
