import { passwordHash, randomHex } from "../_lib/partner-auth.js";
import {consumeRateLimit} from "../_lib/rate-limit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v||"").trim().replace(/[<>]/g,"").slice(0,160);
const phoneDigits=v=>String(v||"").replace(/\D/g,"");

async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_applications (id TEXT PRIMARY KEY,last_name TEXT NOT NULL,first_name TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL,consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'En attente',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
 const info=await db.prepare("PRAGMA table_info(partner_applications)").all();
 const columns=new Set((info.results||[]).map(row=>row.name));
 if(!columns.has("password_hash"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_hash TEXT").run();
 if(!columns.has("password_salt"))await db.prepare("ALTER TABLE partner_applications ADD COLUMN password_salt TEXT").run();

 // Claim table gives phone uniqueness across applications and approved partner accounts.
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_phone_claims (phone_digits TEXT PRIMARY KEY,owner_id TEXT NOT NULL,source TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS security_schema_migrations (migration_key TEXT PRIMARY KEY,applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 const seeded=await db.prepare("SELECT migration_key FROM security_schema_migrations WHERE migration_key='partner-phone-claims-v1'").first();
 if(!seeded){
  const existing=await db.prepare("SELECT id,phone,'partner' AS source FROM partners UNION ALL SELECT id,phone,'application' AS source FROM partner_applications").all();
  const statements=[];
  for(const row of existing.results||[]){
   const digits=phoneDigits(row.phone);
   if(digits.length>=8&&digits.length<=15){
    statements.push(db.prepare("INSERT OR IGNORE INTO partner_phone_claims(phone_digits,owner_id,source) VALUES(?,?,?)").bind(digits,String(row.id),String(row.source)));
   }
  }
  for(let i=0;i<statements.length;i+=80)await db.batch(statements.slice(i,i+80));
  await db.prepare("INSERT OR IGNORE INTO security_schema_migrations(migration_key) VALUES('partner-phone-claims-v1')").run();
 }
}

export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const lastName=clean(b.lastName),firstName=clean(b.firstName),country=clean(b.country),city=clean(b.city),phone=clean(b.phone),email=clean(b.email).toLowerCase();
 const digits=phoneDigits(phone);
 const password=String(b.password||""),confirmPassword=String(b.confirmPassword||"");
 if(!lastName||!firstName||!country||!city||!phone||!email||b.consent!==true)return json({success:false,message:"Complétez les champs obligatoires et acceptez le consentement."},400);
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json({success:false,message:"Adresse e-mail invalide."},400);
 if(digits.length<8||digits.length>15)return json({success:false,message:"Numéro de téléphone invalide. Vérifiez l'indicatif et le numéro."},400);
 if(password.length<14||password.length>200)return json({success:false,message:"Choisissez un mot de passe de 14 caractères minimum."},400);
 if(password!==confirmPassword)return json({success:false,message:"Les deux mots de passe ne correspondent pas."},400);
 try{
  await ensureTable(env.DB);
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipLimit=await consumeRateLimit(env.DB,"partner-application-ip",ip,25,3600);
  if(!ipLimit.allowed)return json({success:false,message:"Limite temporaire atteinte depuis cette connexion. Réessayez dans une heure ou utilisez un autre réseau si plusieurs personnes partagent cette connexion."},429);
  const duplicateEmail=await env.DB.prepare("SELECT id FROM partner_applications WHERE lower(email)=lower(?) LIMIT 1").bind(email).first();
  if(duplicateEmail)return json({success:false,message:"Une candidature avec cette adresse e-mail a déjà été envoyée. Elle ne peut pas être soumise une seconde fois."},409);

  const id=crypto.randomUUID(),salt=randomHex(16),hash=await passwordHash(password,salt);
  // D1 batch is transactional: the application is inserted only if this request owns the unique phone claim.
  const results=await env.DB.batch([
   env.DB.prepare("INSERT OR IGNORE INTO partner_phone_claims(phone_digits,owner_id,source) VALUES(?,?,'application')").bind(digits,id),
   env.DB.prepare("INSERT INTO partner_applications(id,last_name,first_name,country,city,phone,email,consent_at,password_hash,password_salt) SELECT ?,?,?,?,?,?, ?,CURRENT_TIMESTAMP,?,? WHERE EXISTS(SELECT 1 FROM partner_phone_claims WHERE phone_digits=? AND owner_id=?)").bind(id,lastName,firstName,country,city,phone,email,hash,salt,digits,id)
  ]);
  if(!results[0]?.meta?.changes)return json({success:false,message:"Ce numéro de téléphone a déjà été utilisé pour une candidature ou un compte partenaire. Chaque demande doit utiliser un numéro unique."},409);
  if(!results[1]?.meta?.changes)return json({success:false,message:"La candidature n'a pas pu être enregistrée. Réessayez."},500);
  return json({success:true,applicationId:id,message:"Votre candidature a été reçue. Votre mot de passe est protégé. Vous pourrez vous connecter dès que l'administrateur aura approuvé votre candidature."},201);
 }catch{return json({success:false,message:"Impossible d'enregistrer la candidature pour le moment."},500);}
}
