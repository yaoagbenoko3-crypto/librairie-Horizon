import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
const statusToDb={available:"En stock",order:"En commande",out:"Épuisé"};
const statusToUi={"En stock":"available","En commande":"order","Épuisé":"out"};
const clean=(v,n)=>String(v??"").trim().slice(0,n);
function validPrice(v){const n=Number(v);return Number.isFinite(n)&&n>=0&&n<=100000000&&Math.round(n)===n?n:null;}
function validCover(v){
 if(v==null||v==="")return "";
 if(typeof v!=="string")return null;
 if(v.length<=1400000&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(v))return v;
 if(v.length<=2048){try{const u=new URL(v);if(u.protocol==="https:"&&u.hostname&&!u.username&&!u.password)return u.href;}catch{}}
 return null;
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const rows=await env.DB.prepare("SELECT id,title,author,category,description,cover_url,price,is_active,stock_quantity,stock_status FROM books ORDER BY title COLLATE NOCASE").all();
  return json({success:true,books:(rows.results||[]).map(b=>({...b,price_xof:b.price,availability:Number(b.stock_quantity)<=0&&b.stock_status!=="En commande"?"out":(statusToUi[b.stock_status]||"out"),active:b.is_active}))});
 }catch{return json({success:false,message:"Lecture impossible."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),title=clean(b.title,200),availability=String(b.availability||"available"),price=validPrice(b.priceXof??0),description=clean(b.description,4000),author=clean(b.author,200),category=clean(b.category,120),cover=validCover(b.coverUrl),qty=Number(b.stockQuantity??(availability==="available"?1:0));
  if(!title||!statusToDb[availability]||price===null||price<=0||cover===null||!Number.isSafeInteger(qty)||qty<0||qty>100000)return json({success:false,message:"Vérifie le titre, le prix, la photo et la quantité."},400);
  const id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO books(id,title,author,category,description,cover_url,price,stock_quantity,stock_status,is_active) VALUES(?,?,?,?,?,?,?,?,?,1)").bind(id,title,author||null,category||null,description||null,cover||null,price,qty,statusToDb[availability]).run();
  await writeAudit(env.DB,admin,"Création","Livre",id,title);
  return json({success:true,id},201);
 }catch{return json({success:false,message:"Création impossible. Vérifie les informations et réessaie."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),id=clean(b.id,100);
  if(!id)return json({success:false,message:"Identifiant manquant."},400);
  const current=await env.DB.prepare("SELECT * FROM books WHERE id=?").bind(id).first();
  if(!current)return json({success:false,message:"Livre introuvable."},404);
  const availability=b.availability===undefined?(statusToUi[current.stock_status]||"out"):String(b.availability);
  const price=b.priceXof===undefined?Number(current.price):validPrice(b.priceXof);
  const title=b.title===undefined?current.title:clean(b.title,200);
  const author=b.author===undefined?current.author:clean(b.author,200);
  const category=b.category===undefined?current.category:clean(b.category,120);
  const description=b.description===undefined?current.description:clean(b.description,4000);
  const cover=b.coverUrl===undefined?(current.cover_url||""):validCover(b.coverUrl);
  const qty=b.stockQuantity===undefined?Number(current.stock_quantity):Number(b.stockQuantity);
  const active=b.active===undefined?Number(current.is_active):Number(b.active);
  if(!title||!statusToDb[availability]||price===null||cover===null||!Number.isSafeInteger(qty)||qty<0||qty>100000||![0,1].includes(active))return json({success:false,message:"Modification invalide. Vérifie les champs."},400);
  await env.DB.prepare("UPDATE books SET title=?,author=?,category=?,description=?,cover_url=?,price=?,stock_quantity=?,stock_status=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(title,author||null,category||null,description||null,cover||null,price,qty,statusToDb[availability],active,id).run();
  await writeAudit(env.DB,admin,"Modification","Livre",id,title+" · "+price+" FCFA · stock "+qty);
  return json({success:true,message:"Livre mis à jour."});
 }catch{return json({success:false,message:"Modification impossible."},500);}
}