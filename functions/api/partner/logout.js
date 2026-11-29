import { digest, partnerCookie } from "../../_lib/partner-auth.js";
import { cookieValue } from "../../_lib/auth.js";
export async function onRequestPost({request,env}) {
  const token=cookieValue(request,"lh_partner");
  if(token&&env?.DB){try{await env.DB.prepare("DELETE FROM partner_sessions WHERE token_hash=?").bind(await digest(token)).run();}catch{}}
  return new Response(JSON.stringify({success:true}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":partnerCookie("",0)}});
}
