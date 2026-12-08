export async function ensureTchinFields(db){
 const info=await db.prepare("PRAGMA table_info(orders)").all(),cols=new Set((info.results||[]).map(x=>x.name));
 if(!cols.has("payment_provider"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_provider TEXT").run();
 if(!cols.has("payment_token"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_token TEXT").run();
 if(!cols.has("payment_mode"))await db.prepare("ALTER TABLE orders ADD COLUMN payment_mode TEXT").run();
}
export async function applyTchinPayment(db,data){
 const token=String(data.reference||data.token||"").trim();
 if(!token)return {ok:false,status:400,message:"Référence de paiement absente."};
 const order=await db.prepare("SELECT id,partner_id,total_amount,payment_status,order_status,payment_token,payment_mode FROM orders WHERE payment_token=? AND payment_provider='Tchin'").bind(token).first();
 if(!order)return {ok:false,status:404,message:"Commande associée introuvable."};
 if(order.payment_status==="Payée"||order.payment_status==="Test réussie")return {ok:true,already:true,status:200,message:"Paiement déjà enregistré."};
 if(order.order_status==="Annulée")return {ok:false,status:409,message:"Commande annulée."};
 const mode=String(data.mode||"");
 if(!["test","live"].includes(mode)||mode!==String(order.payment_mode||""))return {ok:false,status:409,message:"Mode de paiement incohérent."};
 if(String(data.currency||"XOF")!=="XOF")return {ok:false,status:409,message:"Devise de paiement incorrecte."};
 const net=Number(data.net??data.amount);
 if(!Number.isFinite(net)||Math.round(net)!==Number(order.total_amount))return {ok:false,status:409,message:"Montant reçu différent du montant de la commande."};
 const status=String(data.status||"");
 if(status==="completed"){
  if(mode==="test"){
   const reservations=await db.prepare("SELECT book_id,quantity FROM order_stock_reservations WHERE order_id=? AND released_at IS NULL").bind(order.id).all();
   const statements=[db.prepare("UPDATE orders SET payment_status='Test réussie',payment_reference=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status NOT IN ('Payée','Test réussie')").bind(token,order.id)];
   for(const item of reservations.results||[]){statements.push(db.prepare("UPDATE books SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.quantity,item.book_id));statements.push(db.prepare("UPDATE order_stock_reservations SET released_at=CURRENT_TIMESTAMP WHERE order_id=? AND book_id=? AND released_at IS NULL").bind(order.id,item.book_id));}
   await db.batch(statements);
   return {ok:true,test:true,status:200,message:"Paiement de test vérifié. Aucun encaissement réel ni commission n'a été enregistré ; le stock a été restitué."};
  }
  const result=await db.batch([
   db.prepare("UPDATE orders SET payment_status='Payée',payment_reference=?,paid_at=CURRENT_TIMESTAMP,order_status=CASE WHEN order_status='Nouvelle' THEN 'Confirmée' ELSE order_status END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status!='Payée' AND order_status!='Annulée' AND total_amount=?").bind(token,order.id,Number(order.total_amount)),
   db.prepare("INSERT INTO commissions(id,partner_id,order_id,order_amount,commission_rate,commission_amount,status) SELECT ?,p.id,o.id,(SELECT COALESCE(SUM(b.base_price*i.quantity),0) FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL),p.commission_rate,(SELECT COALESCE(SUM(ROUND(b.base_price*p.commission_rate/100)*i.quantity),0) FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL),'En attente' FROM orders o JOIN partners p ON p.id=o.partner_id WHERE o.id=? AND o.payment_status='Payée' AND p.status='Approuvé' AND EXISTS(SELECT 1 FROM order_items i JOIN books b ON b.id=i.book_id WHERE i.order_id=o.id AND b.base_price IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM commissions c WHERE c.order_id=o.id)").bind(crypto.randomUUID(),order.id)
  ]);
  if(!result[0]?.meta?.changes)return {ok:false,status:409,message:"La commande n'a pas pu être confirmée."};
  return {ok:true,paid:true,status:200,message:"Paiement confirmé par Tchin."};
 }
 if(status==="failed"){
  await db.prepare("UPDATE orders SET payment_status='Échouée',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status NOT IN ('Payée','Test réussie')").bind(order.id).run();
  return {ok:true,status:200,message:"Paiement refusé. Vous pouvez réessayer."};
 }
 if(status==="cancelled"){
  if(order.order_status==="Annulée")return {ok:true,status:200,message:"Commande déjà annulée."};
  const reservations=await db.prepare("SELECT book_id,quantity FROM order_stock_reservations WHERE order_id=? AND released_at IS NULL").bind(order.id).all();
  const statements=[db.prepare("UPDATE orders SET payment_status='Annulée',order_status='Annulée',updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_status NOT IN ('Payée','Test réussie') AND order_status!='Annulée'").bind(order.id)];
  for(const item of reservations.results||[]){
   statements.push(db.prepare("UPDATE books SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.quantity,item.book_id));
   statements.push(db.prepare("UPDATE order_stock_reservations SET released_at=CURRENT_TIMESTAMP WHERE order_id=? AND book_id=? AND released_at IS NULL").bind(order.id,item.book_id));
  }
  statements.push(db.prepare("UPDATE commissions SET status='Annulée',paid_at=NULL WHERE order_id=? AND status IN ('En attente','Validée')").bind(order.id));
  await db.batch(statements);
  return {ok:true,status:200,message:"Paiement annulé. La commande est annulée, retirée des ventes et le stock est restitué."};
 }
 return {ok:true,pending:true,status:200,message:"Paiement toujours en attente de confirmation."};
}
export async function verifyTchinSignature(data,secret,headerSignature=""){
 const timestamp=String(data.timestamp??"");
 const numericTimestamp=Number(timestamp);if(!timestamp||!Number.isFinite(numericTimestamp)||Math.abs(Date.now()/1000-numericTimestamp)>600)return false;
 const supplied=String(headerSignature||data.signature||"").replace(/^v1=/,"").toLowerCase();
 if(!/^[a-f0-9]{64}$/.test(supplied))return false;
 const message=["timestamp","reference","token","status","amount","net","mode"].map(k=>String(data[k]??"")).join(".");
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));
 const expected=[...bytes].map(x=>x.toString(16).padStart(2,"0")).join("");
 let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^supplied.charCodeAt(i);
 return diff===0;
}