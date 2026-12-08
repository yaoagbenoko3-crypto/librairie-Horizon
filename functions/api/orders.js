import {digest} from "../_lib/auth.js";
import {consumeRateLimit} from "../_lib/rate-limit.js";
import {ensureShippingSchema,getShippingQuote} from "../_lib/shipping.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v??"").trim().replace(/[<>]/g,"").slice(0,240);
async function ensureReservationTable(db){await db.prepare("CREATE TABLE IF NOT EXISTS order_stock_reservations(order_id TEXT NOT NULL,book_id TEXT NOT NULL,quantity INTEGER NOT NULL,released_at TEXT,PRIMARY KEY(order_id,book_id))").run();}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 let body;try{body=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const name=clean(body.customerName),phone=clean(body.phone),country=clean(body.country),city=clean(body.city),neighborhood=clean(body.neighborhood),email=clean(body.email),method=body.deliveryMethod==="pickup"?"pickup":"home",latitude=body.latitude!==undefined&&body.latitude!==null&&String(body.latitude).trim()!==""&&Number.isFinite(Number(body.latitude))?Number(body.latitude):null,longitude=body.longitude!==undefined&&body.longitude!==null&&String(body.longitude).trim()!==""&&Number.isFinite(Number(body.longitude))?Number(body.longitude):null,address=clean(body.deliveryAddress||body.address||city+", "+country);
 const requested=Array.isArray(body.items)?body.items:[{bookId:body.bookId,quantity:body.quantity||1,bookTitle:body.bookTitle}];
 if(!name||!phone||!country||!city||!requested.length||requested.length>30)return json({success:false,message:"Complétez vos coordonnées et choisissez au moins un livre."},400);
 const quantities=new Map();
 for(const item of requested){const id=String(item.bookId||"").trim(),qty=Number(item.quantity||1);if(!id||!Number.isSafeInteger(qty)||qty<1||qty>30)return json({success:false,message:"Un article du panier est invalide."},400);quantities.set(id,(quantities.get(id)||0)+qty);}
 if([...quantities.values()].some(q=>q>30))return json({success:false,message:"La quantité maximale par livre est de 30."},400);
 const cookies=Object.fromEntries((request.headers.get("Cookie")||"").split(";").map(x=>x.trim().split("=")).filter(x=>x.length>=2).map(([k,...v])=>[k,v.join("=")]));
 const referralCode=clean(body.referralCode||cookies.lh_ref).toUpperCase(),reserved=[];
 const ip=request.headers.get("CF-Connecting-IP")||"unknown";
 const ipLimit=await consumeRateLimit(env.DB,"order-create-ip",ip,20,3600);
 if(!ipLimit.allowed)return json({success:false,message:"Trop de commandes depuis cette connexion. Réessayez plus tard."},429);
 const rateKey=await digest(ip+"|"+phone);
 try{
  await ensureReservationTable(env.DB);
  await ensureShippingSchema(env.DB);
  const shipping=await getShippingQuote(env.DB,{country,city,neighborhood,method});
  if(!shipping.success)return json({success:false,message:shipping.message||"Tarif de livraison indisponible."},409);
  if(method==="home"&&!address)return json({success:false,message:"Une adresse de livraison est obligatoire."},400);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS order_rate_limits(rate_key TEXT PRIMARY KEY,attempt_count INTEGER NOT NULL,window_start INTEGER NOT NULL)").run();
  await env.DB.prepare("INSERT INTO order_rate_limits(rate_key,attempt_count,window_start) VALUES(?,1,unixepoch()) ON CONFLICT(rate_key) DO UPDATE SET attempt_count=CASE WHEN window_start<unixepoch()-3600 THEN 1 ELSE attempt_count+1 END,window_start=CASE WHEN window_start<unixepoch()-3600 THEN unixepoch() ELSE window_start END").bind(rateKey).run();
  const rate=await env.DB.prepare("SELECT attempt_count FROM order_rate_limits WHERE rate_key=?").bind(rateKey).first();
  if(Number(rate?.attempt_count||0)>12)return json({success:false,message:"Trop de demandes depuis ce réseau. Réessayez plus tard ou contactez la librairie."},429);
  const items=[];
  for(const [id,quantity] of quantities){
   const book=await env.DB.prepare("SELECT id,title,price,base_price,stock_quantity,stock_status FROM books WHERE id=? AND is_active=1").bind(id).first();
   if(!book)return json({success:false,message:"Un livre du panier n'est plus disponible. Actualisez le catalogue."},404);
   const price=Number(book.price);
   if(!Number.isFinite(price)||price<=0)return json({success:false,message:"Le prix de « "+book.title+" » doit être renseigné par la librairie avant la commande."},409);
   if(["Épuisé","out"].includes(book.stock_status))return json({success:false,message:"« "+book.title+" » est actuellement épuisé."},409);
   const onOrder=String(book.stock_status).toLowerCase().includes("commande");
   if(!onOrder&&Number(book.stock_quantity)<quantity)return json({success:false,message:"Stock insuffisant pour « "+book.title+" ». Quantité disponible : "+Number(book.stock_quantity)+"."},409);
   items.push({id,title:book.title,quantity,price,basePrice:book.base_price==null?null:Number(book.base_price),subtotal:price*quantity,reserve:!onOrder});
  }
  let partnerId=null,partnerRate=10;
  if(referralCode){const partner=await env.DB.prepare("SELECT id,commission_rate FROM partners WHERE referral_code=? AND status='Approuvé'").bind(referralCode).first();if(partner){partnerId=partner.id;partnerRate=Number(partner.commission_rate||10);}}
  const subtotal=items.reduce((sum,item)=>sum+item.subtotal,0),partnerFee=partnerId?items.reduce((sum,item)=>sum+(item.basePrice===null?0:Math.round(item.basePrice*partnerRate/100)*item.quantity),0):0,shippingFee=Number(shipping.fee||0),total=subtotal+shippingFee;
  if(!Number.isSafeInteger(Math.round(total))||total<=0)return json({success:false,message:"Le montant de la commande est invalide."},409);
  if(body.paymentMethod==="Tchin"&&(total<100||total>100000000))return json({success:false,message:"Le paiement Mobile Money accepte les commandes de 100 à 100 000 000 FCFA."},409);
  for(const item of items.filter(x=>x.reserve)){
   const update=await env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity-?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND is_active=1 AND stock_quantity>=? AND stock_status='En stock'").bind(item.quantity,item.id,item.quantity).run();
   if(!update.meta?.changes)throw new Error("STOCK_CHANGED:"+item.title);
   reserved.push(item);
  }
  const customerId=crypto.randomUUID(),orderId=crypto.randomUUID();
  const statements=[
   env.DB.prepare("INSERT INTO customers(id,full_name,phone,email,country,city) VALUES(?,?,?,?,?,?)").bind(customerId,name,phone,email||null,country,city),
   env.DB.prepare("INSERT INTO orders(id,customer_id,partner_id,customer_name,customer_phone,delivery_address,country,total_amount,payment_method,payment_status,order_status,delivery_method,delivery_city,delivery_neighborhood,delivery_latitude,delivery_longitude,shipping_fee,subtotal_amount,shipping_rate_id,delivery_notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(orderId,customerId,partnerId,name,phone,address,country,total,String(body.paymentMethod||"")==="Tchin"?"Tchin":(String(body.paymentMethod||"").startsWith("Mobile Money")?"Mobile Money (à confirmer)":"À confirmer"),"En attente","Nouvelle",method,city,neighborhood||null,latitude,longitude,shippingFee,subtotal,shipping.rateId,clean(body.deliveryNotes)),
   ...items.map(item=>env.DB.prepare("INSERT INTO order_items(id,order_id,book_id,book_title,quantity,unit_price,subtotal) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),orderId,item.id,item.title,item.quantity,item.price,item.subtotal)),
   ...reserved.map(item=>env.DB.prepare("INSERT INTO order_stock_reservations(order_id,book_id,quantity) VALUES(?,?,?)").bind(orderId,item.id,item.quantity))
  ];
  await env.DB.batch(statements);
  return json({success:true,orderId,subtotalAmount:subtotal,partnerFeeAmount:partnerFee,shippingFee,totalAmount:total,currency:"XOF",deliveryMethod:method,message:"Votre commande a été enregistrée. La librairie vous contactera pour confirmer la préparation et les modalités de remise."},201);
 }catch(error){
  for(const item of reserved){try{await env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.quantity,item.id).run();}catch{}}
  if(String(error?.message||"").startsWith("STOCK_CHANGED:"))return json({success:false,message:"Le stock vient de changer pour un livre de votre panier. Actualisez le catalogue et réessayez."},409);
  return json({success:false,message:"La commande n'a pas pu être enregistrée. Aucun paiement n'a été demandé. Réessayez."},500);
 }
}