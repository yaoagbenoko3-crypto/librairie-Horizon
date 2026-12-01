import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
import {ensurePartnerSchema} from "../../_lib/partner-schema.js";
import {digest,randomHex} from "../../_lib/partner-auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_applications (id TEXT PRIMARY KEY,last_name TEXT NOT NULL,first_name TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL,consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'En attente',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
 const info=await db.prepare("PRAGMA table_info(partner_applications)").all();
 const columns=new Set((info.results||[]).map(row=>row.name));
 if(!columns.has("password_hash"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_hash TEXT").run();
 if(!columns.has("password_salt"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_salt TEXT").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB);
  const rows=await env.DB.prepare("SELECT id,last_name,first_name,country,city,phone,email,status,created_at FROM partner_applications ORDER BY created_at DESC LIMIT 100").all();
  return json({success:true,applications:rows.results||[]});
 }catch{return json({success:false,message:"Lecture des candidatures impossible."},500);}
}
export async function onRequestPatch({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureTable(env.DB); await ensurePartnerSchema(env.DB);
  const b=await request.json(),id=String(b.id||""),status=String(b.status||"");
  if(!id||!["Approuvé","Refusé"].includes(status))return json({success:false,message:"Décision invalide."},400);
  const app=await env.DB.prepare("SELECT * FROM partner_applications WHERE id=?").bind(id).first();
  if(!app)return json({success:false,message:"Candidature introuvable."},404);
  if(status==="Refusé"){
   await env.DB.prepare("UPDATE partner_applications SET status='Refusé',password_hash=NULL,password_salt=NULL WHERE id=?").bind(id).run();
   await writeAudit(env.DB,admin,"Refus candidature","Candidature",id);
   return json({success:true,message:"Candidature refusée."});
  }
  let partner=await env.DB.prepare("SELECT * FROM partners WHERE application_id=? OR email=? OR phone=? LIMIT 1").bind(id,app.email,app.phone).first();
  if(!partner){
   const partnerId=crypto.randomUUID(),referralCode="LH"+randomHex(5).toUpperCase();
   await env.DB.prepare("INSERT INTO partners(id,application_id,first_name,last_name,email,phone,country,city,payout_phone,payout_method,status,commission_rate,referral_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(partnerId,id,app.first_name,app.last_name,app.email,app.phone,app.country,app.city,app.phone,"Mobile Money","Approuvé",10,referralCode).run();
   partner={id:partnerId,referral_code:referralCode};
  }else if(!partner.application_id){
   await env.DB.prepare("UPDATE partners SET application_id=?,status='Approuvé',commission_rate=10 WHERE id=?").bind(id,partner.id).run();
  }
  await env.DB.prepare("UPDATE partner_applications SET status='Approuvé' WHERE id=?").bind(id).run();
  await writeAudit(env.DB,admin,"Approbation candidature","Candidature",id,partner.referral_code||"");
  const credentials=await env.DB.prepare("SELECT partner_id FROM partner_credentials WHERE partner_id=?").bind(partner.id).first();
  if(credentials){
   await env.DB.prepare("UPDATE partner_applications SET password_hash=NULL,password_salt=NULL WHERE id=?").bind(id).run();
   return json({success:true,message:"Candidature approuvée. Le compte partenaire est déjà activé."});
  }
  if(app.password_hash&&app.password_salt){
   await env.DB.prepare("INSERT INTO partner_credentials(partner_id,password_hash,password_salt) VALUES(?,?,?) ON CONFLICT(partner_id) DO NOTHING").bind(partner.id,app.password_hash,app.password_salt).run();
   const saved=await env.DB.prepare("SELECT partner_id FROM partner_credentials WHERE partner_id=?").bind(partner.id).first();
   if(!saved)return json({success:false,message:"Candidature approuvée, mais l'activation du mot de passe n'a pas abouti. Réessayez depuis l'administration."},500);
   await env.DB.prepare("UPDATE partner_applications SET password_hash=NULL,password_salt=NULL WHERE id=?").bind(id).run();
   return json({success:true,message:"Candidature approuvée. Le partenaire peut maintenant se connecter avec le mot de passe choisi lors de son inscription."});
  }
  const token=randomHex(32),tokenHash=await digest(token),expires=Math.floor(Date.now()/1000)+86400;
  await env.DB.prepare("DELETE FROM partner_activation_tokens WHERE partner_id=? AND used_at IS NULL").bind(partner.id).run();
  await env.DB.prepare("INSERT INTO partner_activation_tokens(token_hash,partner_id,expires_at) VALUES(?,?,?)").bind(tokenHash,partner.id,expires).run();
  const activationUrl=new URL("/partenaire.html?activation="+encodeURIComponent(token),request.url).toString();
  return json({success:true,message:"Candidature approuvée. Transmettez au partenaire le lien privé d’activation ci-dessous (valable 24 heures).",activationUrl});
 }catch{return json({success:false,message:"Approbation impossible. Vérifiez les données de la candidature."},500);}
}
