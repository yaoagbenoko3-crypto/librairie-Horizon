import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const rows=await env.DB.prepare("SELECT c.id,c.partner_id,c.order_id,c.order_amount,c.commission_rate,c.commission_amount,c.status,c.created_at,c.paid_at,p.first_name,p.last_name,o.customer_name FROM commissions c LEFT JOIN partners p ON p.id=c.partner_id LEFT JOIN orders o ON o.id=c.order_id ORDER BY c.created_at DESC LIMIT 200").all();
  return json({success:true,commissions:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des commissions impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["En attente","Validée","Payée","Annulée"].includes(status))return json({success:false,message:"Statut de commission invalide."},400);
  if(status==="Payée"){
   const row=await env.DB.prepare("SELECT status FROM commissions WHERE id=?").bind(id).first();
   if(!row||!["En attente","Validée"].includes(row.status))return json({success:false,message:"Cette commission ne peut pas être marquée comme payée."},409);
   const r=await env.DB.prepare("UPDATE commissions SET status='Payée',paid_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
   if(!r.meta?.changes)return json({success:false,message:"Commission introuvable."},404);
  }else{
   const r=await env.DB.prepare("UPDATE commissions SET status=?,paid_at=NULL WHERE id=? AND status!='Payée'").bind(status,id).run();
   if(!r.meta?.changes)return json({success:false,message:"Commission introuvable ou déjà payée."},404);
  }
  await writeAudit(env.DB,admin,"Changement de statut","Commission",id,status);
  return json({success:true,message:"Statut de commission mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
