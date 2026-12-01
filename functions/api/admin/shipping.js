import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
import {ensureShippingSchema} from "../../_lib/shipping.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v??"").trim().slice(0,120);
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);await ensureShippingSchema(env.DB);const r=await env.DB.prepare("SELECT id,country,city,neighborhood,delivery_type,fee_xof,active,updated_at FROM shipping_rates ORDER BY country,delivery_type,city,neighborhood").all();return json({success:true,rates:r.results||[]});}catch{return json({success:false,message:"Lecture des tarifs impossible."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);await ensureShippingSchema(env.DB);const b=await request.json(),country=clean(b.country),city=clean(b.city)||"*",neighborhood=clean(b.neighborhood)||"*",type=String(b.deliveryType||""),fee=Number(b.feeXof);
 if(!country||!["local","national","international"].includes(type)||!Number.isSafeInteger(fee)||fee<0||fee>100000000)return json({success:false,message:"Vérifiez le pays, le type de livraison et le tarif en FCFA."},400);
 const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO shipping_rates(id,country,city,neighborhood,delivery_type,fee_xof,active) VALUES(?,?,?,?,?,?,1) ON CONFLICT(country,city,neighborhood,delivery_type) DO UPDATE SET fee_xof=excluded.fee_xof,active=1,updated_at=CURRENT_TIMESTAMP").bind(id,country,city,neighborhood,type,fee).run();
 const row=await env.DB.prepare("SELECT id,country,city,neighborhood,delivery_type,fee_xof,active FROM shipping_rates WHERE lower(country)=lower(?) AND city=? AND neighborhood=? AND delivery_type=?").bind(country,city,neighborhood,type).first();
 await writeAudit(env.DB,admin,"Configuration tarif livraison","Tarif livraison",row.id,country+" / "+city+" / "+neighborhood+" — "+fee+" XOF");
 return json({success:true,rate:row,message:"Tarif de livraison enregistré."},201);
 }catch{return json({success:false,message:"Enregistrement du tarif impossible."},500);}
}
export async function onRequestDelete({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);await ensureShippingSchema(env.DB);const b=await request.json(),id=clean(b.id);if(!id)return json({success:false,message:"Tarif invalide."},400);await env.DB.prepare("UPDATE shipping_rates SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(id).run();await writeAudit(env.DB,admin,"Désactivation tarif livraison","Tarif livraison",id,"Tarif désactivé");return json({success:true,message:"Tarif désactivé."});}catch{return json({success:false,message:"Désactivation impossible."},500);}
}
