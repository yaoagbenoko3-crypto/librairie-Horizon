const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Service indisponible."},503);
 const code=String(new URL(request.url).searchParams.get("ref")||"").trim().toUpperCase();
 if(!/^[A-Z0-9_-]{3,40}$/.test(code))return json({success:false,message:"Lien partenaire invalide."},400);
 try{
  const partner=await env.DB.prepare("SELECT id FROM partners WHERE referral_code=? AND status='Approuvé'").bind(code).first();
  if(!partner)return json({success:false,message:"Ce lien partenaire n'est plus actif."},404);
  return new Response(JSON.stringify({success:true,message:"Lien partenaire enregistré."}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":"lh_ref="+encodeURIComponent(code)+"; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax"}});
 }catch{return json({success:false,message:"Impossible d'enregistrer le lien partenaire."},500);}
}
