import { passwordHash, randomHex } from "../_lib/partner-auth.js";
import {consumeRateLimit} from "../_lib/rate-limit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v||"").trim().replace(/[<>]/g,"").slice(0,160);
async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_applications (id TEXT PRIMARY KEY,last_name TEXT NOT NULL,first_name TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL,consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'En attente',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
 const info=await db.prepare("PRAGMA table_info(partner_applications)").all();
 const columns=new Set((info.results||[]).map(row=>row.name));
 if(!columns.has("password_hash"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_hash TEXT").run();
 if(!columns.has("password_salt"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_salt TEXT").run();
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const lastName=clean(b.lastName),firstName=clean(b.firstName),country=clean(b.country),city=clean(b.city),phone=clean(b.phone),email=clean(b.email);
 const password=String(b.password||""),confirmPassword=String(b.confirmPassword||"");
 if(!lastName||!firstName||!country||!city||!phone||!email||b.consent!==true)return json({success:false,message:"Complétez les champs obligatoires et acceptez le consentement."},400);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({success:false,message:"Adresse e-mail invalide."},400);
 if(password.length<14||password.length>200)return json({success:false,message:"Choisissez un mot de passe de 14 caractères minimum."},400);
 if(password!==confirmPassword)return json({success:false,message:"Les deux mots de passe ne correspondent pas."},400);
 try{
  await ensureTable(env.DB);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipLimit=await consumeRateLimit(env.DB,"partner-application-ip",ip,25,3600);
  if(!ipLimit.allowed)return json({success:false,message:"Limite temporaire atteinte depuis cette connexion. Réessayez dans une heure ou utilisez un autre réseau si plusieurs personnes partagent cette connexion."},429);
  const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM partner_applications WHERE phone=? AND created_at>=datetime('now','-1 day')").bind(phone).first();
  if(Number(recent?.n||0)>=3)return json({success:false,message:"Trop de demandes récentes pour ce numéro."},429);
  const duplicate=await env.DB.prepare("SELECT id FROM partner_applications WHERE email=? AND status='En attente' LIMIT 1").bind(email).first();
  if(duplicate)return json({success:false,message:"Une candidature avec cette adresse e-mail est déjà en attente."},409);
  const id=crypto.randomUUID(),salt=randomHex(16),hash=await passwordHash(password,salt);
  await env.DB.prepare("INSERT INTO partner_applications(id,last_name,first_name,country,city,phone,email,consent_at,password_hash,password_salt) VALUES(?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?,?)").bind(id,lastName,firstName,country,city,phone,email,hash,salt).run();
  return json({success:true,applicationId:id,message:"Votre candidature a été reçue. Votre mot de passe est protégé. Vous pourrez vous connecter dès que l'administrateur aura approuvé votre candidature."},201);
 }catch{return json({success:false,message:"Impossible d'enregistrer la candidature pour le moment."},500);}
}
