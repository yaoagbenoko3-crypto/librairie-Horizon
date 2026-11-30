import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_applications (id TEXT PRIMARY KEY,last_name TEXT NOT NULL,first_name TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL,consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'En attente',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB);
  const rows=await env.DB.prepare("SELECT id,last_name,first_name,country,city,phone,email,status,created_at FROM partner_applications ORDER BY created_at DESC LIMIT 100").all();
  return json({success:true,applications:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des candidatures impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  const values={"En attente":"En attente","Approuvé":"Approuvé","Refusé":"Refusé"};
  if(!id||!values[status])return json({success:false,message:"Décision invalide."},400);
  const r=await env.DB.prepare("UPDATE partner_applications SET status=? WHERE id=?").bind(status,id).run();
  if(!r.meta?.changes)return json({success:false,message:"Candidature introuvable."},404);
  return json({success:true,message:"Statut de candidature mis à jour. L'accès partenaire sera activé après la mise en place de la procédure de vérification."});
 }catch{return json({success:false,message:"Décision impossible."},500);}
}
