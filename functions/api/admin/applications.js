import {requireAdmin} from "../../_lib/auth.js";
import {digest,randomHex} from "../../_lib/partner-auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const rows=await env.DB.prepare("SELECT id,last_name,first_name,country,city,phone,email,status,created_at FROM partner_applications ORDER BY created_at DESC LIMIT 100").all();
 return json({success:true,applications:rows.results||[]});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["approved","rejected"].includes(status))return json({success:false,message:"Décision invalide."},400);
  const app=await env.DB.prepare("SELECT id,status,email FROM partner_applications WHERE id=?").bind(id).first();
  if(!app)return json({success:false,message:"Candidature introuvable."},404);
  if(status==="approved"){
   if(!app.email)return json({success:false,message:"Cette candidature ne comporte pas d'e-mail. Demandez au candidat de compléter son adresse avant validation."},400);
   const code=randomHex(24), tokenHash=await digest(code), partnerId=crypto.randomUUID(), referralCode="HORIZON"+randomHex(5).toUpperCase();
   await env.DB.batch([
    env.DB.prepare("UPDATE partner_applications SET status='approved' WHERE id=?").bind(id),
    env.DB.prepare("INSERT OR IGNORE INTO partners(id,application_id,referral_code,commission_rate,status) VALUES(?,?,?,0.10,'active')").bind(partnerId,id,referralCode),
    env.DB.prepare("INSERT INTO partner_activation_tokens(token_hash,partner_id,expires_at) SELECT ?,id,? FROM partners WHERE application_id=? ON CONFLICT(token_hash) DO NOTHING").bind(tokenHash,Math.floor(Date.now()/1000)+86400,id)
   ]);
   const partner=await env.DB.prepare("SELECT id,referral_code FROM partners WHERE application_id=?").bind(id).first();
   if(!partner)return json({success:false,message:"Création du compte partenaire impossible."},500);
   return json({success:true,message:"Partenaire validé. Transmettez le code d'activation au candidat par un canal privé.",referralCode:partner.referral_code,activationCode:code,activationExpiresInHours:24});
  }
  await env.DB.prepare("UPDATE partner_applications SET status='rejected' WHERE id=?").bind(id).run();
  return json({success:true,message:"Candidature refusée."});
 }catch{return json({success:false,message:"Décision impossible."},500);}
}
