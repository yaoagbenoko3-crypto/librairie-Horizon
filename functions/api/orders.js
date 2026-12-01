const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v??"").trim().replace(/[<>]/g,"").slice(0,240);
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 let body;try{body=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const name=clean(body.customerName),phone=clean(body.phone),country=clean(body.country),city=clean(body.city),email=clean(body.email),address=clean(body.deliveryAddress||body.address||city+", "+country);
 const requested=Array.isArray(body.items)?body.items:[{bookId:body.bookId,quantity:body.quantity||1,bookTitle:body.bookTitle}];
 if(!name||!phone||!country||!city||!requested.length||requested.length>30)return json({success:false,message:"Complétez vos coordonnées et choisissez au moins un livre."},400);
 const quantities=new Map();
 for(const item of requested){const id=String(item.bookId||"").trim(),qty=Number(item.quantity||1);if(!id||!Number.isSafeInteger(qty)||qty<1||qty>30)return json({success:false,message:"Un article du panier est invalide."},400);quantities.set(id,(quantities.get(id)||0)+qty);}
 if([...quantities.values()].some(q=>q>30))return json({success:false,message:"La quantité maximale par livre est de 30."},400);
 const referralCode=clean(body.referralCode).toUpperCase();
 const reserved=[];
 try{
  const items=[];
  for(const [id,quantity] of quantities){
   const book=await env.DB.prepare("SELECT id,title,price,stock_quantity,stock_status FROM books WHERE id=? AND is_active=1").bind(id).first();
   if(!book)return json({success:false,message:"Un livre du panier n'est plus disponible. Actualisez le catalogue."},404);
   const price=Number(book.price);
   if(!Number.isFinite(price)||price<=0)return json({success:false,message:"Le prix de « "+book.title+" » doit être renseigné par la librairie avant la commande."},409);
   if(book.stock_status==="Épuisé"||book.stock_status==="out")return json({success:false,message:"« "+book.title+" » est actuellement épuisé."},409);
   const onOrder=String(book.stock_status).toLowerCase().includes("commande");
   if(!onOrder){
    const update=await env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity-?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND is_active=1 AND stock_quantity>=? AND stock_status='En stock'").bind(quantity,id,quantity).run();
    if(!update.meta?.changes)return json({success:false,message:"Stock insuffisant pour « "+book.title+" ». Actualisez le panier."},409);
    reserved.push({id,quantity});
   }
   items.push({id,title:book.title,quantity,price,subtotal:price*quantity});
  }
  const total=items.reduce((sum,item)=>sum+item.subtotal,0);
  if(!Number.isSafeInteger(Math.round(total))||total<=0)return json({success:false,message:"Le montant de la commande est invalide."},409);
  let partnerId=null;
  if(referralCode){const partner=await env.DB.prepare("SELECT id FROM partners WHERE referral_code=? AND status='Approuvé'").bind(referralCode).first();if(partner)partnerId=partner.id;}
  const customerId=crypto.randomUUID(),orderId=crypto.randomUUID();
  const statements=[
   env.DB.prepare("INSERT INTO customers(id,full_name,phone,email,country,city) VALUES(?,?,?,?,?,?)").bind(customerId,name,phone,email||null,country,city),
   env.DB.prepare("INSERT INTO orders(id,customer_id,partner_id,customer_name,customer_phone,delivery_address,country,total_amount,payment_method,payment_status,order_status) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(orderId,customerId,partnerId,name,phone,address,country,total,"À confirmer","En attente","Nouvelle"),
   ...items.map(item=>env.DB.prepare("INSERT INTO order_items(id,order_id,book_id,book_title,quantity,unit_price,subtotal) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),orderId,item.id,item.title,item.quantity,item.price,item.subtotal))
  ];
  await env.DB.batch(statements);
  return json({success:true,orderId,totalAmount:total,currency:"XOF",message:"Votre commande a été enregistrée. La librairie vous contactera pour confirmer la livraison et les modalités de paiement."},201);
 }catch(error){
  for(const item of reserved){try{await env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity+?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(item.quantity,item.id).run();}catch{}}
  return json({success:false,message:"La commande n'a pas pu être enregistrée. Aucun paiement n'a été demandé. Réessayez."},500);
 }
}