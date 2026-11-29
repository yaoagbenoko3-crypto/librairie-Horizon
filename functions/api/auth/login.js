import {digest,passwordHash,sessionCookie} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const email=String(b.email||"").trim().toLowerCase(),password=String(b.password||"");
 if(!email||!password||email.length>254||password.length>200)return json({success:false,message:"Identifiants invalides."},400);
 try{
  const admin=await env.DB.prepare("SELECT id,email,password_hash,password_salt,role FROM admins WHERE email=?").bind(email).first();
  const salt=admin?.password_salt||"invalid-account-salt";
  const hash=await passwordHash(password,salt);
  if(!admin||hash!==admin.password_hash)return json({success:false,message:"E-mail ou mot de passe incorrect."},401);
  const token=hexRandom(32),tokenHash=await digest(token),expires=Math.floor(Date.now()/1000)+43200;
  await env.DB.prepare("INSERT INTO admin_sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)").bind(tokenHash,admin.id,expires).run();
  return new Response(JSON.stringify({success:true,admin:{email:admin.email,role:admin.role}}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":sessionCookie(token,43200)}});
 }catch{return json({success:false,message:"Connexion impossible."},500);}
}
function hexRandom(n){const a=new Uint8Array(n);crypto.getRandomValues(a);return [...a].map(x=>x.toString(16).padStart(2,"0")).join("");}
