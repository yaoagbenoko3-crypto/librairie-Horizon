import {ensureTchinFields} from "../../../_lib/tchin.js";
import {consumeRateLimit} from "../../../_lib/rate-limit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 if(!env.TCHIN_PUBLIC_KEY||!env.TCHIN_PRIVATE_KEY)return json({success:false,message:"Le paiement Mobile Money n'est pas encore configuré par la librairie."},503);
 try{
  await ensureTchinFields(env.DB);
  const body=await request.json(),orderId=String(body.orderId||"").trim();
  if(!orderId)return json({success:false,message:"Référence de commande manquante."},400);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipLimit=await consumeRateLimit(env.DB,"tchin-create-ip",ip,25,900);
  if(!ipLimit.allowed)return json({success:false,message:"Trop de demandes de paiement depuis cette connexion. Réessayez dans 15 minutes."},429);
  const orderLimit=await consumeRateLimit(env.DB,"tchin-create-order",orderId,5,900);
  if(!orderLimit.allowed)return json({success:false,message:"Trop de tentatives pour cette commande. Contactez la librairie si le problème persiste."},429);
  const order=await env.DB.prepare("SELECT id,total_amount,payment_method,payment_status,order_status,payment_provider,payment_token,payment_mode FROM orders WHERE id=?").bind(orderId).first();
  if(!order)return json({success:false,message:"Commande introuvable."},404);
  if(order.payment_method!=="Tchin")return json({success:false,message:"Cette commande n'utilise pas le paiement Tchin."},409);
  if(order.order_status==="Annulée"||order.payment_status==="Payée")return json({success:false,message:"Cette commande ne peut plus être payée."},409);
  const mode=String(env.TCHIN_ENV||"test").toLowerCase()==="live"?"live":"test";
  if(order.payment_status==="Annulée"&&order.payment_provider==="Tchin"&&order.payment_token){
   await env.DB.prepare("UPDATE orders SET payment_provider=NULL,payment_token=NULL,payment_reference=NULL,payment_mode=NULL,payment_status='En attente' WHERE id=? AND payment_status='Annulée' AND order_status!='Annulée'").bind(orderId).run();
   order.payment_provider=null;order.payment_token=null;order.payment_mode=null;order.payment_status="En attente";
  }
  if(order.payment_token&&order.payment_provider==="Tchin"){
   if(order.payment_mode!==mode)return json({success:false,message:"Un paiement existe déjà dans un autre mode. Contactez la librairie."},409);
   return json({success:true,token:order.payment_token,payment_url:"https://tchin.tech/pay/"+encodeURIComponent(order.payment_token),mode});
  }
  if(order.payment_provider==="Tchin")return json({success:false,message:"Création du paiement déjà en cours. Réessayez dans quelques instants."},409);
  const amount=Number(order.total_amount);
  if(!Number.isSafeInteger(amount)||amount<100||amount>100000000)return json({success:false,message:"Le montant doit être compris entre 100 et 100 000 000 FCFA pour le paiement Mobile Money."},409);
  const lock=await env.DB.prepare("UPDATE orders SET payment_provider='Tchin',payment_mode=? WHERE id=? AND payment_provider IS NULL AND payment_token IS NULL").bind(mode,orderId).run();
  if(!lock.meta?.changes)return json({success:false,message:"Une création de paiement est déjà en cours. Réessayez."},409);
  const base=new URL(request.url).origin,callback=base+"/api/payments/tchin/webhook",returnUrl=base+"/?payment=return&orderId="+encodeURIComponent(orderId),cancelUrl=base+"/?payment=cancel&orderId="+encodeURIComponent(orderId);
  let response,data;
  try{
   response=await fetch("https://tchin.tech/api/v1/payments",{method:"POST",headers:{"TCHIN-PUBLIC-KEY":env.TCHIN_PUBLIC_KEY,"TCHIN-PRIVATE-KEY":env.TCHIN_PRIVATE_KEY,"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({amount,description:"Commande Librairie Horizon "+orderId.slice(0,8),callback_url:callback,return_url:returnUrl,cancel_url:cancelUrl,fees_on_customer:true,env:mode}),signal:AbortSignal.timeout(12000)});
   data=await response.json();
  }catch{
   await env.DB.prepare("UPDATE orders SET payment_provider=NULL,payment_mode=NULL WHERE id=? AND payment_token IS NULL").bind(orderId).run();
   return json({success:false,message:"Le service de paiement ne répond pas. Votre commande est enregistrée ; réessayez."},502);
  }
  const token=String(data?.token||"").trim(),paymentUrl=String(data?.payment_url||"");
  let validUrl=false;try{const u=new URL(paymentUrl);validUrl=u.protocol==="https:"&&u.hostname==="tchin.tech";}catch{}
  if(!response.ok||data?.success!==true||!token||!validUrl){
   await env.DB.prepare("UPDATE orders SET payment_provider=NULL,payment_mode=NULL WHERE id=? AND payment_token IS NULL").bind(orderId).run();
   return json({success:false,message:data?.message||"Impossible de créer le paiement Tchin. Votre commande reste enregistrée."},502);
  }
  const saved=await env.DB.prepare("UPDATE orders SET payment_token=?,payment_reference=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND payment_provider='Tchin' AND payment_token IS NULL").bind(token,token,orderId).run();
  if(!saved.meta?.changes)return json({success:false,message:"Le paiement a été créé mais sa référence n'a pas pu être enregistrée. Contactez la librairie avant de recommencer."},500);
  return json({success:true,token,payment_url:paymentUrl,mode,message:mode==="test"?"Paiement en mode test. Aucun argent réel ne sera débité.":"Ouvrez la page sécurisée pour confirmer votre paiement."});
 }catch{return json({success:false,message:"Impossible de préparer le paiement."},500);}
}