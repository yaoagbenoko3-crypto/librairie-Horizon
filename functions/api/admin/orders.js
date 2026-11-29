import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const rows=await env.DB.prepare("SELECT id,book_title,customer_name,phone,country,city,quantity,status,referral_code,created_at FROM orders ORDER BY created_at DESC LIMIT 100").all();
 return json({success:true,orders:rows.results||[]});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["confirmed","paid","cancelled"].includes(status))return json({success:false,message:"Modification invalide."},400);
  const order=await env.DB.prepare("SELECT o.id,o.status,o.quantity,o.referral_code,b.price_xof FROM orders o LEFT JOIN books b ON b.id=o.book_id WHERE o.id=?").bind(id).first();
  if(!order)return json({success:false,message:"Demande introuvable."},404);
  await env.DB.prepare("UPDATE orders SET status=? WHERE id=?").bind(status,id).run();
  if(status==="cancelled"){
   await env.DB.prepare("UPDATE commissions SET status='cancelled' WHERE order_id=? AND status IN ('pending','approved')").bind(id).run();
  }
  if(status==="paid"&&order.referral_code&&Number(order.price_xof)>0){
   const partner=await env.DB.prepare("SELECT id,commission_rate FROM partners WHERE referral_code=? AND status='active'").bind(order.referral_code).first();
   if(partner){
    const amount=Math.floor(Number(order.price_xof)*Number(order.quantity)*Number(partner.commission_rate));
    await env.DB.prepare("INSERT OR IGNORE INTO commissions(id,partner_id,order_id,amount_xof,status) VALUES(?,?,?,?, 'pending')").bind(crypto.randomUUID(),partner.id,id,amount).run();
   }
  }
  return json({success:true,message:"Statut de la demande mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
