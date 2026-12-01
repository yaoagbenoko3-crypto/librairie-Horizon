import { requirePartner } from "../../_lib/partner-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const partner=await requirePartner(request,env);if(!partner)return json({success:false,message:"Authentification partenaire requise."},401);
  const body=await request.json().catch(()=>({}));
  const eventType=String(body.eventType||"share_initiated");
  if(eventType!=="share_initiated")return json({success:false,message:"Événement invalide."},400);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS partner_share_events (id TEXT PRIMARY KEY,partner_id TEXT NOT NULL,event_type TEXT NOT NULL DEFAULT 'share_initiated',shared_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,created_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS partner_reminder_queue (id TEXT PRIMARY KEY,partner_id TEXT NOT NULL,reminder_date TEXT NOT NULL,channel TEXT NOT NULL DEFAULT 'in_app',status TEXT NOT NULL DEFAULT 'waiting_email_setup',message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(partner_id,reminder_date),FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
  const id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO partner_share_events(id,partner_id,event_type,shared_at) VALUES(?,?,?,CURRENT_TIMESTAMP)").bind(id,partner.id,eventType).run();
  await env.DB.prepare("DELETE FROM partner_reminder_queue WHERE partner_id=? AND reminder_date=date('now','+1 hour')").bind(partner.id).run();
  return json({success:true,message:"Partage initié enregistré."});
 }catch{return json({success:false,message:"Impossible d’enregistrer cette activité."},500);}
}
