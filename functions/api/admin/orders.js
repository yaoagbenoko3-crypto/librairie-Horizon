import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
import {ensureShippingSchema} from "../../_lib/shipping.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensureFields(db){
 const info=await db.prepare("PRAGMA table_info(orders)").all(),cols=new Set((info.results||[]).map(x=>x.name));
 if(!cols.has("archived_at"))await db.prepare("ALTER TABLE orders ADD COLUMN archived_at TEXT").run();
 if(!cols.has("payment_reference"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_reference TEXT").run();
 if(!cols.has("paid_at"))await db.prepare("ALTER TABLE orders ADD COLUMN paid_at TEXT").run();
 if(!cols.has("payment_provider"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_provider TEXT").run();
 if(!cols.has("payment_token"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_token TEXT").run();
 if(!cols.has("payment_mode"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_mode TEXT").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS order_stock_reservations(order_id TEXT NOT NULL,book_id TEXT NOT NULL,quantity INTEGER NOT NULL,released_at TEXT,PRIMARY KEY(order_id,book_id))").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureFields(env.DB);
  await ensureShippingSchema(env.DB);
  const rows=await env.DB.prepare("SELECT o.id,o.archived_at,o.customer_name,o.customer_phone,o.country,o.delivery_address,o.delivery_method,o.delivery_city,o.delivery_neighborhood,o.delivery_latitude,o.delivery_longitude,o.shipping_fee,o.subtotal_amount,o.tracking_number,o.shipping_carrier,o.delivery_notes,o.total_amount,o.payment_method,o.payment_status,o.payment_reference,o.payment_provider,o.payment_mode,o.order_status,o.created_at,GROUP_CONCAT(i.book_title || ' × ' || i.quantity, ', ') AS items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id GROUP BY o.id HAVING (o.archived_at IS NULL OR ?=1) ORDER BY o.created_at DESC LIMIT 150").bind(new URL(request.url).searchParams.get("includeArchived")==="1"?1:0).all();
  return json({success:true,orders:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des commandes impossible."},500);}
}

export async function onRequestDelete({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureFields(env.DB);
  const b=await request.json();
  if(b.action==="archive_completed"){
   const result=await env.DB.prepare("UPDATE orders SET archived_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE archived_at IS NULL AND order_status IN ('Livrée','Annulée')").run();
   await writeAudit(env.DB,admin,"Archivage groupé","Commandes","",String(result.meta?.changes||0)+" commande(s) terminée(s) ou annulée(s)");
   return json({success:true,message:(result.meta?.changes||0)+" commande(s) archivée(s). Les paiements, articles et commissions sont conservés."});
  }
  const id=String(b.id||"");if(!id)return json({success:false,message:"Commande invalide."},400);
  const order=await env.DB.prepare("SELECT id FROM orders WHERE id=?").bind(id).first();
  if(!order)return json({success:false,message:"Commande introuvable."},404);
  await env.DB.prepare("UPDATE orders SET archived_at=COALESCE(archived_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();
  await writeAudit(env.DB,admin,"Archivage","Commande",id,"Commande masquée; données conservées");
  return json({success:true,message:"Commande archivée. Elle reste accessible dans les archives."});
 }catch{return json({success:false,message:"Archivage impossible."},500);}
}

export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureFields(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id)return json({success:false,message:"Commande invalide."},400);
  const order=await env.DB.prepare("SELECT id,partner_id,total_amount,payment_status,order_status FROM orders WHERE id=?").bind(id).first();
  if(!order)return json({success:false,message:"Commande introuvable."},404);
  if(b.trackingNumber!==undefined||b.shippingCarrier!==undefined){
   const tracking=String(b.trackingNumber||"").trim().slice(0,120),carrier=String(b.shippingCarrier||"").trim().slice(0,100);
   await env.DB.prepare("UPDATE orders SET tracking_number=?,shipping_carrier=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(tracking||null,carrier||null,id).run();
   await writeAudit(env.DB,admin,"Mise à jour du suivi colis","Commande",id,(carrier+" "+tracking).trim());
   return json({success:true,message:"Informations de suivi enregistrées."});
  }
  if(b.paymentStatus==="Payée"){
   const reference=String(b.paymentReference||"").trim().slice(0,120);
   if(reference.length<4)return json({success:false,message:"Saisissez une référence de transaction vérifiée."},400);
   if(order.order_status==="Annulée")return json({success:false,message:"Une commande annulée ne peut pas être payée."},409);
   if(order.payment_status==="Payée")return json({success:true,message:"Ce paiement est déjà confirmé. Aucune commission supplémentaire n'a été créée."});
   if(Number(order.total_amount)<=0)return json({success:false,message:"Le montant doit être confirmé avant de valider le paiement."},409);
   const statements=[
    env.DB.prepare("UPDATE orders SET payment_status='Payée',payment_reference=?,paid_at=CURRENT_TIMESTAMP,order_status=CASE WHEN order_status='Nouvelle' THEN 'Confirmée' ELSE order_status END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status!='Payée' AND order_status!='Annulée' AND total_amount>0").bind(reference,id),
    env.DB.prepare("INSERT INTO commissions(id,partner_id,order_id,order_amount,commission_rate,commission_amount,status) SELECT ?,p.id,o.id,(SELECT COALESCE(SUM(b.base_price*i.quantity),0) FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL),p.commission_rate,(SELECT COALESCE(SUM(ROUND(b.base_price*p.commission_rate/100)*i.quantity),0) FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL),'En attente' FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.id=? AND o.payment_status='Payée' AND p.status='Approuvé' AND EXISTS(SELECT 1 FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM commissions c WHERE c.order_id=o.id)").bind(crypto.randomUUID(),id)
   ];
   const result=await env.DB.batch(statements);
   if(!result[0]?.meta?.changes)return json({success:false,message:"Le paiement n'a pas pu être confirmé. Vérifiez à nouveau la commande."},409);
   await writeAudit(env.DB,admin,"Confirmation du paiement","Commande",id,"Référence : "+reference);
   return json({success:true,message:"Paiement enregistré. La commission éligible a été créée une seule fois."});
  }
  const allowed=["Nouvelle","Confirmée","En préparation","Prête au retrait","À retirer","Expédiée","En livraison","Livrée","Annulée"];
  if(!allowed.includes(status))return json({success:false,message:"Statut de commande invalide."},400);
  if(status==="Annulée"){
   if(order.order_status==="Annulée")return json({success:true,message:"Cette commande est déjà annulée."});
   const reservations=await env.DB.prepare("SELECT book_id,quantity FROM order_stock_reservations WHERE order_id=? AND released_at IS NULL").bind(id).all();
   const statements=[env.DB.prepare("UPDATE orders SET order_status='Annulée',updated_at=CURRENT_TIMESTAMP WHERE id=? AND order_status!='Annulée'").bind(id)];
   for(const item of reservations.results||[]){
    statements.push(env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.quantity,item.book_id));
    statements.push(env.DB.prepare("UPDATE order_stock_reservations SET released_at=CURRENT_TIMESTAMP WHERE order_id=? AND book_id=? AND released_at IS NULL").bind(id,item.book_id));
   }
   statements.push(env.DB.prepare("UPDATE commissions SET status='Annulée',paid_at=NULL WHERE order_id=? AND status IN ('En attente','Validée')").bind(id));
   await env.DB.batch(statements);
   await writeAudit(env.DB,admin,"Annulation","Commande",id,order.payment_status==="Payée"?"Commande annulée après paiement confirmé; statut de paiement conservé pour contrôle du remboursement; stock restitué et commissions non payées annulées":"Commande annulée; stock restitué et commissions non payées annulées");
   return json({success:true,message:order.payment_status==="Payée"?"Commande annulée et exclue des ventes nettes. Le paiement reste enregistré : effectuez ou vérifiez le remboursement séparément.":"Commande annulée. Elle est exclue des ventes et le stock réservé a été restitué."});
  }
  const r=await env.DB.prepare("UPDATE orders SET order_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND order_status!='Annulée'").bind(status,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Cette commande est annulée ou ne peut plus être modifiée."},409);
  await writeAudit(env.DB,admin,"Changement de statut","Commande",id,status);
  return json({success:true,message:"Statut de commande mis à jour."});
 }catch{return json({success:false,message:"Modification impossible. Vérifiez les données puis réessayez."},500);}
}