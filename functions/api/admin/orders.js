import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const rows=await env.DB.prepare("SELECT o.id,o.customer_name,o.customer_phone,o.country,o.delivery_address,o.total_amount,o.payment_method,o.payment_status,o.order_status,o.created_at, GROUP_CONCAT(i.book_title || ' × ' || i.quantity, ', ') AS items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100").all();
  return json({success:true,orders:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des commandes impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  const allowed=["Nouvelle","Confirmée","En préparation","Expédiée","Livrée","Annulée"];
  if(!id||!allowed.includes(status))return json({success:false,message:"Statut de commande invalide."},400);
  const r=await env.DB.prepare("UPDATE orders SET order_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Commande introuvable."},404);
  return json({success:true,message:"Statut de commande mis à jour. Le paiement reste à confirmer par le prestataire."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
