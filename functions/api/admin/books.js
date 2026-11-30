import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
const statusToDb={available:"En stock",order:"En commande",out:"Épuisé"};
const statusToUi={"En stock":"available","En commande":"order","Épuisé":"out"};
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const rows=await env.DB.prepare("SELECT id,title,price,description,is_active,stock_quantity,stock_status FROM books ORDER BY title COLLATE NOCASE").all();
  return json({success:true,books:(rows.results||[]).map(b=>({...b,price_xof:b.price,availability:statusToUi[b.stock_status]||"out",active:b.is_active}))});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),title=String(b.title||"").trim().slice(0,200),availability=String(b.availability||"available"),price=b.priceXof===null||b.priceXof===""?0:Number(b.priceXof),description=String(b.description||"").trim().slice(0,2000);
  if(!title||!statusToDb[availability]||!Number.isSafeInteger(price)||price<0)return json({success:false,message:"Informations du livre invalides."},400);
  const id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO books(id,title,description,price,stock_quantity,stock_status,is_active) VALUES(?,?,?,?,?,?,1)").bind(id,title,description||null,price,availability==="available"?1:0,statusToDb[availability]).run();
  return json({success:true,id},201);
 }catch{return json({success:false,message:"Création impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=String(b.id||""),availability=String(b.availability||"available"),price=b.priceXof===null||b.priceXof===""?0:Number(b.priceXof),active=b.active===undefined?1:Number(b.active);
  if(!id||!statusToDb[availability]||!Number.isSafeInteger(price)||price<0||![0,1].includes(active))return json({success:false,message:"Modification invalide."},400);
  const r=await env.DB.prepare("UPDATE books SET stock_status=?,stock_quantity=?,price=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(statusToDb[availability],availability==="available"?1:0,price,active,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Livre introuvable."},404);
  return json({success:true,message:"Livre mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}
