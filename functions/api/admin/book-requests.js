import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS book_requests (id TEXT PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT NOT NULL, whatsapp TEXT, email TEXT, book_title TEXT NOT NULL, author TEXT NOT NULL, details TEXT, library_subscription TEXT NOT NULL CHECK(library_subscription IN ('Oui','Non')), status TEXT NOT NULL DEFAULT 'Nouvelle', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT)").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB);
  const rows=await env.DB.prepare("SELECT id,first_name,last_name,phone,whatsapp,email,book_title,author,details,library_subscription,status,created_at,updated_at FROM book_requests ORDER BY created_at DESC LIMIT 200").all();
  return json({success:true,requests:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des demandes impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["Nouvelle","Recherche en cours","Devis envoyé","Indisponible","Terminée"].includes(status))return json({success:false,message:"État de suivi invalide."},400);
  const result=await env.DB.prepare("UPDATE book_requests SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(status,id).run();
  if(!result.meta?.changes)return json({success:false,message:"Demande introuvable."},404);
  await writeAudit(env.DB,admin,"Suivi demande de livre","Demande de livre",id,status);
  return json({success:true,message:"Suivi de la demande mis à jour."});
 }catch{return json({success:false,message:"Mise à jour impossible."},500);}
}
