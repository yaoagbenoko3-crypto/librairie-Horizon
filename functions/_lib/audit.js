export async function writeAudit(db,admin,action,entityType,entityId,details=""){
 if(!db||!admin?.id)return;
 try{
  await db.prepare("CREATE TABLE IF NOT EXISTS admin_audit_logs(id TEXT PRIMARY KEY,admin_id TEXT NOT NULL,admin_email TEXT,action TEXT NOT NULL,entity_type TEXT NOT NULL,entity_id TEXT,details TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
  await db.prepare("INSERT INTO admin_audit_logs(id,admin_id,admin_email,action,entity_type,entity_id,details) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),admin.id,admin.email||"",String(action).slice(0,80),String(entityType).slice(0,80),String(entityId||"").slice(0,120),String(details||"").slice(0,500)).run();
 }catch{}
}