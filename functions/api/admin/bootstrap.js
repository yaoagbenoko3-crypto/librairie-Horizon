import {passwordHash} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB||!env?.ADMIN_SETUP_TOKEN)return json({success:false,message:"Initialisation non configurée. Ajoutez le secret ADMIN_SETUP_TOKEN dans Cloudflare."},503);
 const supplied=request.headers.get("Authorization")||"";
 const origin=request.headers.get("Origin");
 const fetchSite=String(request.headers.get("Sec-Fetch-Site")||"").toLowerCase();
 if(fetchSite==="cross-site")return json({success:false,message:"Non autorisé."},403);
 if(origin){try{if(new URL(origin).origin!==new URL(request.url).origin)return json({success:false,message:"Non autorisé."},403);}catch{return json({success:false,message:"Non autorisé."},403);}}
 else if(fetchSite!=="same-origin")return json({success:false,message:"Non autorisé."},403);
 if(supplied!=="Bearer "+env.ADMIN_SETUP_TOKEN)return json({success:false,message:"Non autorisé."},401);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const email=String(b.email||"").trim().toLowerCase(),password=String(b.password||"");
 if(!/^[^ @]+@[^ @]+\.[^ @]+$/.test(email)||password.length<14||password.length>200)return json({success:false,message:"E-mail invalide ou mot de passe trop court (14 caractères minimum)."},400);
 try{
  const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM admin_users").first();
  if(Number(count?.n||0)>0)return json({success:false,message:"Un administrateur existe déjà. Initialisation fermée."},409);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (admin_id) REFERENCES admin_users(id))").run();
  const salt=randomHex(16),hash=await passwordHash(password,salt),storedHash="pbkdf2_sha256$100000$"+salt+"$"+hash,id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO admin_users(id,full_name,email,password_hash,role,is_active) VALUES(?,?,?,?,?,1)").bind(id,String(b.full_name||"Administrateur").trim().slice(0,120),email,storedHash,"admin").run();
  return json({success:true,message:"Compte administrateur créé. Supprimez maintenant le secret ADMIN_SETUP_TOKEN de Cloudflare."},201);
 }catch(error){console.error("Erreur bootstrap administrateur:",error);return json({success:false,message:"Création impossible. Vérifiez la configuration ou contactez le support."},500);}
}
function randomHex(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>x.toString(16).padStart(2,"0")).join("");}
