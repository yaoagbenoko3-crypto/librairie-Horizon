import {digest,passwordHash,sessionCookie} from "../../_lib/auth.js";
import {consumeRateLimit} from "../../_lib/rate-limit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const email=String(b.email||"").trim().toLowerCase(),password=String(b.password||"");
 if(!email||!password||email.length>254||password.length>200)return json({success:false,message:"Identifiants invalides."},400);
 try{
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, admin_id TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY (admin_id) REFERENCES admin_users(id))").run();
  const ip=request.headers.get("CF-Connecting-IP")||"unknown";
  const ipLimit=await consumeRateLimit(env.DB,"admin-login-ip",ip,40,900);
  if(!ipLimit.allowed)return json({success:false,message:"Trop de tentatives depuis cette connexion. Réessayez dans 15 minutes."},429);
  const attemptKey=await digest(ip+"|"+email);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS auth_attempts(attempt_key TEXT PRIMARY KEY,attempt_count INTEGER NOT NULL,window_start INTEGER NOT NULL,updated_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  await env.DB.prepare("INSERT INTO auth_attempts(attempt_key,attempt_count,window_start) VALUES(?,1,unixepoch()) ON CONFLICT(attempt_key) DO UPDATE SET attempt_count=CASE WHEN window_start<unixepoch()-900 THEN 1 ELSE attempt_count+1 END,window_start=CASE WHEN window_start<unixepoch()-900 THEN unixepoch() ELSE window_start END,updated_at=CURRENT_TIMESTAMP").bind(attemptKey).run();
  const attempts=await env.DB.prepare("SELECT attempt_count FROM auth_attempts WHERE attempt_key=?").bind(attemptKey).first();
  if(Number(attempts?.attempt_count||0)>8)return json({success:false,message:"Trop de tentatives. Réessayez dans 15 minutes."},429);
  const admin=await env.DB.prepare("SELECT id,email,password_hash,role,is_active FROM admin_users WHERE email=?").bind(email).first();
  let valid=false;
  if(admin?.is_active===1){
   const parts=String(admin.password_hash||"").split("$");
   if(parts.length===4&&parts[0]==="pbkdf2_sha256"&&parts[1]==="100000"){
    const calculated=await passwordHash(password,parts[2]);
    valid=calculated===parts[3];
   }
  }
  if(!valid)return json({success:false,message:"E-mail ou mot de passe incorrect."},401);
  await env.DB.prepare("DELETE FROM auth_attempts WHERE attempt_key=?").bind(attemptKey).run();
  const token=hexRandom(32),tokenHash=await digest(token),expires=Math.floor(Date.now()/1000)+43200;
  await env.DB.prepare("INSERT INTO admin_sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)").bind(tokenHash,admin.id,expires).run();
  return new Response(JSON.stringify({success:true,admin:{id:admin.id,email:admin.email,role:admin.role}}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":sessionCookie(token,43200)}});
 }catch{return json({success:false,message:"Connexion impossible."},500);}
}
function hexRandom(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>x.toString(16).padStart(2,"0")).join("");}
