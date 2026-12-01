import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensureFields(db){const info=await db.prepare("PRAGMA table_info(commissions)").all(),cols=new Set((info.results||[]).map(x=>x.name));if(!cols.has("paid_reference"))await db.prepare("ALTER TABLE commissions ADD COLUMN paid_reference TEXT").run();}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureFields(env.DB);
  const rows=await env.DB.prepare("SELECT c.id,c.partner_id,c.order_id,c.order_amount,c.commission_rate,c.commission_amount,c.status,c.created_at,c.paid_at,c.paid_reference,p.first_name,p.last_name,o.customer_name FROM commissions c LEFT JOIN partners p ON p.id=c.partner_id LEFT JOIN orders o ON o.id=c.order_id ORDER BY c.created_at DESC LIMIT 250").all();
  return json({success:true,commissions:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des commissions impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureFields(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["En attente","Validée","Payée","Annulée"].includes(status))return json({success:false,message:"Statut de commission invalide."},400);
  if(status==="Payée"){
   const reference=String(b.paymentReference||"").trim().slice(0,120);
   if(reference.length<4)return json({success:false,message:"Ajoutez la référence du versement réellement effectué."},400);
   const row=await env.DB.prepare("SELECT c.status,o.payment_status FROM commissions c JOIN orders o ON o.id=c.order_id WHERE c.id=?").bind(id).first();
   if(!row||!["En attente","Validée"].includes(row.status)||row.payment_status!=="Payée")return json({success:false,message:"Cette commission n'est pas éligible au paiement."},409);
   const r=await env.DB.prepare("UPDATE commissions SET status='Payée',paid_at=CURRENT_TIMESTAMP,paid_reference=? WHERE id=? AND status IN ('En attente','Validée')").bind(reference,id).run();
   if(!r.meta?.changes)return json({success:false,message:"Commission déjà traitée ou introuvable."},409);
  }else{
   const r=await env.DB.prepare("UPDATE commissions SET status=?,paid_at=NULL,paid_reference=NULL WHERE id=? AND status!='Payée'").bind(status,id).run();
   if(!r.meta?.changes)return json({success:false,message:"Commission introuvable ou déjà payée."},404);
  }
  await writeAudit(env.DB,admin,"Changement de statut","Commission",id,status);
  return json({success:true,message:"Statut de commission mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}