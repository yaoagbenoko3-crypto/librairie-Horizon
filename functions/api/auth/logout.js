import {cookieValue,digest} from "../../_lib/auth.js";
export async function onRequestPost({request,env}){
 const token=cookieValue(request,"lh_admin");
 if(token&&env?.DB){try{await env.DB.prepare("DELETE FROM admin_sessions WHERE token_hash=?").bind(await digest(token)).run();}catch{}}
 return new Response(JSON.stringify({success:true}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":"lh_admin=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"}});
}
