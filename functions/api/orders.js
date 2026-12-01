const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v||"").trim().replace(/[<>]/g,"").slice(0,160);
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const name=clean(b.customerName),phone=clean(b.phone),country=clean(b.country),city=clean(b.city),quantity=Number(b.quantity||1);
 const requestedBookId=String(b.bookId||"").trim(),requestedTitle=clean(b.bookTitle),referralCode=clean(b.referralCode).toUpperCase();
 if(!name||!phone||!country||!city||!Number.isInteger(quantity)||quantity<1||quantity>50||(!requestedBookId&&!requestedTitle))return json({success:false,message:"Vérifiez les champs obligatoires."},400);
 try{
  let book=null;
  if(requestedBookId)book=await env.DB.prepare("SELECT id,title,price,stock_quantity,stock_status FROM books WHERE id=? AND is_active=1").bind(requestedBookId).first();
  if(requestedBookId&&!book&&!requestedTitle)return json({success:false,message:"Livre introuvable. Actualisez le catalogue puis réessayez."},404);
  if(book&&book.stock_status==="Épuisé")return json({success:false,message:"Ce livre est actuellement épuisé."},409);
  if(book&&book.stock_quantity>0&&quantity>book.stock_quantity)return json({success:false,message:"La quantité demandée dépasse le stock disponible."},409);
  const title=book?.title||requestedTitle||"Demande générale",unitPrice=Number(book?.price||0),total=unitPrice*quantity;
  let partnerId=null;
  if(referralCode){const partner=await env.DB.prepare("SELECT id FROM partners WHERE referral_code=? AND status='Approuvé'").bind(referralCode).first();if(partner)partnerId=partner.id;}
  const customerId=crypto.randomUUID(),orderId=crypto.randomUUID();
  await env.DB.batch([
   env.DB.prepare("INSERT INTO customers(id,full_name,phone,email,country,city) VALUES(?,?,?,?,?,?)").bind(customerId,name,phone,country,clean(b.email)||null,country,city),
   env.DB.prepare("INSERT INTO orders(id,customer_id,partner_id,customer_name,customer_phone,delivery_address,country,total_amount,payment_method,payment_status,order_status) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(orderId,customerId,partnerId,name,phone,city+", "+country,country,total,"À confirmer","En attente","Nouvelle"),
   env.DB.prepare("INSERT INTO order_items(id,order_id,book_id,book_title,quantity,unit_price,subtotal) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),orderId,book?.id||null,title,quantity,unitPrice,total)
  ]);
  return json({success:true,orderId,message:"Votre demande a été enregistrée. La librairie vous contactera pour confirmer le prix, la disponibilité et le paiement."},201);
 }catch{return json({success:false,message:"Votre demande n'a pas pu être enregistrée. Réessayez plus tard."},500);}
}
