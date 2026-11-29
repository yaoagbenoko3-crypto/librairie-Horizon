import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const rows=await env.DB.prepare("SELECT c.id,c.amount_xof,c.status,c.created_at,p.referral_code,a.first_name,a.last_name,o.book_title,o.id AS order_id FROM commissions c JOIN partners p ON p.id=c.partner_id JOIN partner_applications a ON a.id=p.application_id JOIN orders o ON o.id=c.order_id ORDER BY c.created_at DESC LIMIT 200").all();
 return json({success:true,commissions:rows.results||[]});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["approved","paid","cancelled"].includes(status))return json({success:false,message:"Statut invalide."},400);
  const r=await env.DB.prepare("UPDATE commissions SET status=? WHERE id=? AND status IN ('pending','approved')").bind(status,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Commission introuvable ou déjà clôturée."},404);
  return json({success:true,message:"Commission mise à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
