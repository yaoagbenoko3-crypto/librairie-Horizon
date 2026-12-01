import { requirePartner } from "../../_lib/partner-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
async function ensureReminderTables(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_reminder_preferences (partner_id TEXT PRIMARY KEY,email_opt_in INTEGER NOT NULL DEFAULT 0,consented_at TEXT,revoked_at TEXT,last_email_sent_at TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_share_events (id TEXT PRIMARY KEY,partner_id TEXT NOT NULL,event_type TEXT NOT NULL DEFAULT 'share_initiated',shared_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,created_at TEXT DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_partner_share_events_day ON partner_share_events(partner_id,shared_at)").run();
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_reminder_queue (id TEXT PRIMARY KEY,partner_id TEXT NOT NULL,reminder_date TEXT NOT NULL,channel TEXT NOT NULL DEFAULT 'in_app',status TEXT NOT NULL DEFAULT 'waiting_email_setup',message TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(partner_id,reminder_date),FOREIGN KEY(partner_id) REFERENCES partners(id))").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const partner=await requirePartner(request,env);if(!partner)return json({success:false,message:"Authentification partenaire requise."},401);
  await ensureReminderTables(env.DB);
  const row=await env.DB.prepare("SELECT email_opt_in,consented_at,revoked_at,last_email_sent_at FROM partner_reminder_preferences WHERE partner_id=?").bind(partner.id).first();
  const activity=await env.DB.prepare("SELECT COUNT(*) AS n FROM partner_share_events WHERE partner_id=? AND date(datetime(shared_at,'+1 hour'))=date('now','+1 hour')").bind(partner.id).first();
  const queued=await env.DB.prepare("SELECT message,status FROM partner_reminder_queue WHERE partner_id=? AND reminder_date=date('now','+1 hour') LIMIT 1").bind(partner.id).first();
  return json({success:true,enabled:Number(row?.email_opt_in||0)===1,consentedAt:row?.consented_at||null,revokedAt:row?.revoked_at||null,email:partner.email||null,hasSharedToday:Number(activity?.n||0)>0,motivation:queued?.message||null,reminderStatus:queued?.status||null});
 }catch(error){console.error("partner-reminders GET failed",error);return json({success:false,message:"Impossible de charger vos préférences. Réessayez après reconnexion."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const partner=await requirePartner(request,env);if(!partner)return json({success:false,message:"Authentification partenaire requise."},401);
  const body=await request.json().catch(()=>({}));
  if(typeof body.enabled!=="boolean")return json({success:false,message:"Choisissez d’abord oui ou non."},400);
  await ensureReminderTables(env.DB);
  if(body.enabled){
   if(!partner.email)return json({success:false,message:"Aucune adresse e-mail n’est associée à votre compte."},400);
   await env.DB.prepare("INSERT INTO partner_reminder_preferences(partner_id,email_opt_in,consented_at,revoked_at,updated_at) VALUES(?,1,CURRENT_TIMESTAMP,NULL,CURRENT_TIMESTAMP) ON CONFLICT(partner_id) DO UPDATE SET email_opt_in=1,consented_at=CURRENT_TIMESTAMP,revoked_at=NULL,updated_at=CURRENT_TIMESTAMP").bind(partner.id).run();
   return json({success:true,enabled:true,message:"Votre accord pour recevoir les e-mails de motivation est enregistré. Vous pourrez le retirer à tout moment."});
  }
  await env.DB.prepare("INSERT INTO partner_reminder_preferences(partner_id,email_opt_in,revoked_at,updated_at) VALUES(?,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) ON CONFLICT(partner_id) DO UPDATE SET email_opt_in=0,revoked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP").bind(partner.id).run();
  return json({success:true,enabled:false,message:"Les e-mails de motivation sont désactivés pour votre compte."});
 }catch(error){console.error("partner-reminders POST failed",error);return json({success:false,message:"Erreur technique pendant l’enregistrement. Vos informations n’ont pas été modifiées. Réessayez après reconnexion."},500);}
}
