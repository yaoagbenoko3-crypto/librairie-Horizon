import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const rows=await env.DB.prepare("SELECT id,title,availability,price_xof,description,active FROM books ORDER BY title COLLATE NOCASE").all();
 return json({success:true,books:rows.results||[]});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const b=await request.json(),title=String(b.title||"").trim().slice(0,200),availability=String(b.availability||"available"),price=b.priceXof===null||b.priceXof===""?null:Number(b.priceXof),description=String(b.description||"").trim().slice(0,2000);
 if(!title||!["available","order","out"].includes(availability)||!(price===null||(Number.isSafeInteger(price)&&price>=0)))return json({success:false,message:"Informations du livre invalides."},400);
 const r=await env.DB.prepare("INSERT INTO books(title,availability,price_xof,description) VALUES(?,?,?,?)").bind(title,availability,price,description||null).run();
 return json({success:true,id:r.meta?.last_row_id},201);
 }catch{return json({success:false,message:"Création impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
 const b=await request.json(),id=Number(b.id),availability=String(b.availability||"available"),price=b.priceXof===null||b.priceXof===""?null:Number(b.priceXof),active=b.active===undefined?1:Number(b.active);
 if(!Number.isInteger(id)||id<1||!["available","order","out"].includes(availability)||!(price===null||(Number.isSafeInteger(price)&&price>=0))||![0,1].includes(active))return json({success:false,message:"Modification invalide."},400);
 const r=await env.DB.prepare("UPDATE books SET availability=?,price_xof=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(availability,price,active,id).run();
 if(!r.meta?.changes)return json({success:false,message:"Livre introuvable."},404);
 return json({success:true,message:"Livre mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
