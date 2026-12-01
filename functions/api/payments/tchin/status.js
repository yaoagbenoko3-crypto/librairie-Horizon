import {ensureTchinFields,applyTchinPayment} from "../../../_lib/tchin.js";
import {consumeRateLimit} from "../../../_lib/rate-limit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  await ensureTchinFields(env.DB);
  const id=new URL(request.url).searchParams.get("orderId")||"";
  if(!id)return json({success:false,message:"Référence de commande manquante."},400);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipLimit=await consumeRateLimit(env.DB,"tchin-status-ip",ip,40,900);
  if(!ipLimit.allowed)return json({success:false,message:"Trop de vérifications de paiement depuis cette connexion. Réessayez dans 15 minutes."},429);
  const orderLimit=await consumeRateLimit(env.DB,"tchin-status-order",id,20,900);
  if(!orderLimit.allowed)return json({success:false,message:"Trop de vérifications pour cette commande. Réessayez plus tard."},429);
  const order=await env.DB.prepare("SELECT id,payment_status,order_status,payment_provider,payment_token,payment_mode FROM orders WHERE id=?").bind(id).first();
  if(!order)return json({success:false,message:"Commande introuvable."},404);
  if(order.payment_provider!=="Tchin"||!order.payment_token)return json({success:true,paymentStatus:order.payment_status,orderStatus:order.order_status,message:"Aucun paiement Tchin n'est associé à cette commande."});
  if(!env.TCHIN_PUBLIC_KEY||!env.TCHIN_PRIVATE_KEY)return json({success:true,paymentStatus:order.payment_status,orderStatus:order.order_status,message:"Vérification du paiement momentanément indisponible."});
  const response=await fetch("https://tchin.tech/api/v1/payments/"+encodeURIComponent(order.payment_token)+"/status",{headers:{"TCHIN-PUBLIC-KEY":env.TCHIN_PUBLIC_KEY,"TCHIN-PRIVATE-KEY":env.TCHIN_PRIVATE_KEY,"Accept":"application/json"},signal:AbortSignal.timeout(10000)});
  const data=await response.json(),p=data?.data||data;
  if(response.ok&&data?.success!==false&&p?.status){
   await applyTchinPayment(env.DB,{reference:order.payment_token,token:p.token,status:p.status,amount:p.amount,net:p.net,mode:p.mode||p.env||order.payment_mode,currency:p.currency||"XOF"});
  }
  const fresh=await env.DB.prepare("SELECT payment_status,order_status FROM orders WHERE id=?").bind(id).first();
  return json({success:true,paymentStatus:fresh?.payment_status||order.payment_status,orderStatus:fresh?.order_status||order.order_status,message:fresh?.payment_status==="Payée"?"Paiement confirmé.":fresh?.payment_status==="Test réussie"?"Paiement de test confirmé.":fresh?.payment_status==="Échouée"?"Le paiement a échoué. Vous pouvez réessayer.":"Paiement en attente de confirmation."});
 }catch{return json({success:false,message:"Vérification du paiement impossible."},502);}
}