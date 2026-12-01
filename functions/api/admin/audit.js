import {requireAdmin} from "../../_lib/auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_audit_logs(id TEXT PRIMARY KEY,admin_id TEXT NOT NULL,admin_email TEXT,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT,details TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  const rows=await env.DB.prepare("SELECT id,admin_email,action,entity_type,entity_id,details,created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 250").all();
  return json({success:true,logs:rows.results||[]});
 }catch{return json({success:false,message:"Lecture du journal impossible."},500);}
}