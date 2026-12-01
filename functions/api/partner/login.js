import { digest, passwordHash, randomHex, partnerCookie } from "../../_lib/partner-auth.js";
import {ensurePartnerSchema} from "../../_lib/partner-schema.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service indisponible."},503);
  let body; try { body=await request.json(); } catch { return json({success:false,message:"Données invalides."},400); }
  const email=String(body.email||"").trim().toLowerCase(), password=String(body.password||"");
  if(!email||!password||email.length>254||password.length>200) return json({success:false,message:"Identifiants invalides."},400);
  try {
    await ensurePartnerSchema(env.DB);
    const row=await env.DB.prepare("SELECT p.id,p.status,c.password_hash,c.password_salt FROM partners p JOIN partner_credentials c ON c.partner_id=p.id WHERE p.email=? COLLATE NOCASE").bind(email).first();
    const hash=await passwordHash(password,row?.password_salt||"invalid-partner-salt");
    if(!row||row.status!=="Approuvé"||hash!==row.password_hash) return json({success:false,message:"E-mail ou mot de passe incorrect."},401);
    const token=randomHex(32), tokenHash=await digest(token), maxAge=43200;
    await env.DB.prepare("INSERT INTO partner_sessions(token_hash,partner_id,expires_at) VALUES(?,?,?)").bind(tokenHash,row.id,Math.floor(Date.now()/1000)+maxAge).run();
    return new Response(JSON.stringify({success:true,message:"Connexion réussie."}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":partnerCookie(token,maxAge)}});
  } catch { return json({success:false,message:"Connexion impossible."},500); }
}
