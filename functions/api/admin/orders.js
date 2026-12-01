import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensurePaymentFields(db){
 const info=await db.prepare("PRAGMA table_info(orders)").all(),cols=new Set((info.results||[]).map(x=>x.name));
 if(!cols.has("payment_reference"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_reference TEXT").run();
 if(!cols.has("paid_at"))await db.prepare("ALTER TABLE orders ADD COLUMN paid_at TEXT").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  await ensurePaymentFields(env.DB);
  const rows=await env.DB.prepare("SELECT o.id,o.customer_name,o.customer_phone,o.country,o.delivery_address,o.total_amount,o.payment_method,o.payment_status,o.payment_reference,o.order_status,o.created_at,GROUP_CONCAT(i.book_title || ' × ' || i.quantity, ', ') AS items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id GROUP BY o.id ORDER BY o.created_at DESC LIMIT 100").all();
  return json({success:true,orders:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des commandes impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  await ensurePaymentFields(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id)return json({success:false,message:"Commande invalide."},400);
  if(b.paymentStatus==="Payée"){
   const reference=String(b.paymentReference||"").trim().slice(0,120);
   if(reference.length<4)return json({success:false,message:"Saisissez la référence ou preuve du paiement avant validation."},400);
   const order=await env.DB.prepare("SELECT id,partner_id,total_amount,payment_status FROM orders WHERE id=?").bind(id).first();
   if(!order)return json({success:false,message:"Commande introuvable."},404);
   if(order.payment_status==="Payée")return json({success:true,message:"Ce paiement est déjà confirmé. Aucune commission supplémentaire n'a été créée."});
   if(Number(order.total_amount)<=0)return json({success:false,message:"Le montant de cette commande doit être confirmé avant de valider le paiement."},409);
   await env.DB.prepare("UPDATE orders SET payment_status='Payée',payment_reference=?,paid_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status!='Payée'").bind(reference,id).run();
   if(order.partner_id){
    const partner=await env.DB.prepare("SELECT commission_rate FROM partners WHERE id=? AND status='Approuvé'").bind(order.partner_id).first();
    if(partner){
     const rate=Number(partner.commission_rate||10),amount=Math.round(Number(order.total_amount)*rate/100);
     await env.DB.prepare("INSERT OR IGNORE INTO commissions(id,partner_id,order_id,order_amount,commission_rate,commission_amount,status) VALUES(?,?,?,?,?,?, 'En attente')").bind(crypto.randomUUID(),order.partner_id,id,Number(order.total_amount),rate,amount).run();
    }
   }
   return json({success:true,message:"Paiement confirmé et enregistré. La commission éventuelle a été créée une seule fois."});
  }
  const allowed=["Nouvelle","Confirmée","En préparation","Expédiée","Livrée","Annulée"];
  if(!allowed.includes(status))return json({success:false,message:"Statut de commande invalide."},400);
  const r=await env.DB.prepare("UPDATE orders SET order_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Commande introuvable."},404);
  if(status==="Annulée"){
   await env.DB.prepare("UPDATE commissions SET status='Annulée',paid_at=NULL WHERE order_id=? AND status IN ('En attente','Validée')").bind(id).run();
  }
  return json({success:true,message:status==="Annulée"?"Commande annulée. Les commissions non payées associées ont également été annulées.":"Statut de commande mis à jour. Le paiement reste à confirmer."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
