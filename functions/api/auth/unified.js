import { onRequestPost as adminLogin } from "./login.js";
import { onRequestPost as partnerLogin } from "../partner/login.js";
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store",...extra}});
export async function onRequestPost(context){
 const {request}=context;
 let body;try{body=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const payload=JSON.stringify({email:body.email,password:body.password});
 const adminRequest=new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json","CF-Connecting-IP":request.headers.get("CF-Connecting-IP")||""},body:payload});
 const adminResponse=await adminLogin({...context,request:adminRequest});
 if(adminResponse.ok){
  const data=await adminResponse.json();
  return json({...data,role:"admin"},200,{"Set-Cookie":adminResponse.headers.get("Set-Cookie")||""});
 }
 if(adminResponse.status===429)return adminResponse;
 const partnerRequest=new Request(request.url,{method:"POST",headers:{"Content-Type":"application/json","CF-Connecting-IP":request.headers.get("CF-Connecting-IP")||""},body:payload});
 const partnerResponse=await partnerLogin({...context,request:partnerRequest});
 if(partnerResponse.ok){
  const data=await partnerResponse.json();
  return json({...data,role:"partner"},200,{"Set-Cookie":partnerResponse.headers.get("Set-Cookie")||""});
 }
 if(partnerResponse.status===429)return partnerResponse;
 return json({success:false,message:"Compte introuvable ou identifiants incorrects. Si vous n’avez pas encore de compte partenaire, choisissez « S’inscrire » et envoyez une demande d’approbation."},401);
}
