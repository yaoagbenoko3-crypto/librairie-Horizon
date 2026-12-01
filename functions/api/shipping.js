import {ensureShippingSchema,getShippingQuote} from "../_lib/shipping.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Service indisponible."},503);
 try{await ensureShippingSchema(env.DB);const u=new URL(request.url);const quote=await getShippingQuote(env.DB,{country:u.searchParams.get("country"),city:u.searchParams.get("city"),neighborhood:u.searchParams.get("neighborhood"),method:u.searchParams.get("method")||"home"});return json(quote,quote.success?200:409);}
 catch{return json({success:false,message:"Calcul des frais impossible."},500);}
}
