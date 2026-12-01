import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
import {ensurePartnerSchema} from "../../_lib/partner-schema.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensurePartnerSchema(env.DB);
  const rows=await env.DB.prepare("SELECT p.id,p.first_name,p.last_name,p.email,p.phone,p.country,p.city,p.status,p.created_at,p.referral_code,(SELECT COUNT(*) FROM orders o WHERE o.partner_id=p.id) AS order_count,(SELECT COALESCE(SUM(c.commission_amount),0) FROM commissions c WHERE c.partner_id=p.id) AS commission_total FROM partners p ORDER BY p.created_at DESC LIMIT 200").all();
  return json({success:true,partners:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des partenaires impossible."},500);}
}
export async function onRequestDelete({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensurePartnerSchema(env.DB);
  const body=await request.json(),id=String(body.id||"").trim();
  if(!id)return json({success:false,message:"Partenaire non identifié."},400);
  const partner=await env.DB.prepare("SELECT id,status FROM partners WHERE id=?").bind(id).first();
  if(!partner)return json({success:false,message:"Partenaire introuvable."},404);
  if(partner.status==="Supprimé")return json({success:true,message:"Ce partenaire est déjà désactivé."});
  await env.DB.prepare("DELETE FROM partner_sessions WHERE partner_id=?").bind(id).run();
  await env.DB.prepare("DELETE FROM partner_activation_tokens WHERE partner_id=?").bind(id).run();
  await env.DB.prepare("DELETE FROM partner_credentials WHERE partner_id=?").bind(id).run();
  await env.DB.prepare("UPDATE partners SET status='Supprimé',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
  await writeAudit(env.DB,admin,"Désactivation","Partenaire",id,"Accès révoqué ; historique conservé");
  return json({success:true,message:"Partenaire désactivé. Son accès est révoqué ; les commandes et commissions historiques sont conservées."});
 }catch{return json({success:false,message:"Suppression impossible. Aucune donnée financière ne doit être effacée."},500);}
}
