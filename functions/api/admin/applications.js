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
  if(!id||!["Approuvé","Refusé"].includes(status))return json({success:false,message:"Décision invalide."},400);
  const app=await env.DB.prepare("SELECT * FROM partner_applications WHERE id=?").bind(id).first();
  if(!app)return json({success:false,message:"Candidature introuvable."},404);
  if(status==="Approuvé"){
   const existing=await env.DB.prepare("SELECT id FROM partners WHERE email=? OR phone=? LIMIT 1").bind(app.email,app.phone).first();
   if(!existing){
    const partnerId=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO partners(id,first_name,last_name,email,phone,country,city,payout_phone,payout_method,status,commission_rate) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
     .bind(partnerId,app.first_name,app.last_name,app.email,app.phone,app.country,app.city,app.phone,"Mobile Money","Approuvé",10).run();
   }
  }
  await env.DB.prepare("UPDATE partner_applications SET status=? WHERE id=?").bind(status,id).run();
  return json({success:true,message:status==="Approuvé"?"Candidature approuvée. Le profil partenaire a été créé avec une commission de 10 %. Les coordonnées de versement utilisent provisoirement le numéro WhatsApp fourni.":"Candidature refusée."});
 }catch{return json({success:false,message:"Décision impossible."},500);}
}
