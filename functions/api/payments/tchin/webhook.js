import {ensureTchinFields,verifyTchinSignature,applyTchinPayment} from "../../../../_lib/tchin.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB||!env.TCHIN_PRIVATE_KEY)return json({success:false,message:"Webhook non configuré."},503);
 try{
  await ensureTchinFields(env.DB);
  const form=await request.formData(),data={};
  for(const [key,value] of form.entries()){
   const match=key.match(/^data\[([^\]]+)\]$/);
   if(match)data[match[1]]=String(value);
  }
  const raw=form.get("data");
  if(typeof raw==="string"&&!data.reference){try{Object.assign(data,JSON.parse(raw));}catch{}}
  const headerSignature=request.headers.get("Tchin-Signature")||"";
  const headerTimestamp=request.headers.get("Tchin-Timestamp")||"";
  if(headerTimestamp&&String(data.timestamp||"")!==headerTimestamp)return json({success:false,message:"Horodatage incohérent."},401);
  if(headerSignature&&data.signature&&headerSignature.replace(/^v1=/,"")!==String(data.signature))return json({success:false,message:"Signatures incohérentes."},401);
  if(!await verifyTchinSignature(data,env.TCHIN_PRIVATE_KEY,headerSignature))return json({success:false,message:"Signature invalide ou webhook expiré."},401);
  const result=await applyTchinPayment(env.DB,data);
  return json({success:result.ok,message:result.message},result.status);
 }catch{return json({success:false,message:"Traitement du webhook impossible."},500);}
}