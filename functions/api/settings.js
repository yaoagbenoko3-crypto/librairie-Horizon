import {requireAdmin} from "../_lib/auth.js";
import {writeAudit} from "../_lib/audit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
const KEY="storefront_settings";
const defaults={storeName:"Librairie Horizon",whatsappPhone:"+22899194421",contactEmail:"",address:"",tagline:"Ouvrez un livre, élargissez vos horizons.",primaryColor:"#0d1b3e",accentColor:"#d9b45b"};
function clean(v,n){return String(v??"").trim().slice(0,n);}
export async function onRequestGet({env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{const row=await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key=?").bind(KEY).first();let saved={};try{saved=JSON.parse(row?.setting_value||"{}")}catch{}return json({success:true,settings:{...defaults,...saved},payments:{tchinEnabled:!!(env.TCHIN_PUBLIC_KEY&&env.TCHIN_PRIVATE_KEY),tchinMode:String(env.TCHIN_ENV||"test").toLowerCase()==="live"?"live":"test"}});}catch{return json({success:false,message:"Lecture des paramètres impossible."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const b=await request.json(),settings={
   storeName:clean(b.storeName,100)||defaults.storeName,
   whatsappPhone:clean(b.whatsappPhone,30),
   contactEmail:clean(b.contactEmail,254),
   address:clean(b.address,240),
   tagline:clean(b.tagline,180)||defaults.tagline,
   primaryColor:clean(b.primaryColor,7),
   accentColor:clean(b.accentColor,7)
  };
  if(!/^\+?[0-9\s().-]{8,25}$/.test(settings.whatsappPhone)||!/^#[0-9a-fA-F]{6}$/.test(settings.primaryColor)||!/^#[0-9a-fA-F]{6}$/.test(settings.accentColor)|| (settings.contactEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.contactEmail)))return json({success:false,message:"Vérifiez le numéro WhatsApp, l'e-mail et les couleurs."},400);
  await env.DB.prepare("INSERT INTO site_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP").bind(KEY,JSON.stringify(settings)).run();
  await writeAudit(env.DB,admin,"Modification paramètres boutique","Configuration",KEY,settings.storeName);
  return json({success:true,message:"Paramètres de la boutique enregistrés.",settings});
 }catch{return json({success:false,message:"Enregistrement impossible."},500);}
}