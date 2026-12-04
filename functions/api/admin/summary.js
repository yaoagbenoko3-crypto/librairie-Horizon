import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
async function ensureApplications(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS partner_applications (id TEXT PRIMARY KEY,last_name TEXT NOT NULL,first_name TEXT NOT NULL,country TEXT NOT NULL,city TEXT NOT NULL,phone TEXT NOT NULL,email TEXT NOT NULL,consent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,status TEXT NOT NULL DEFAULT 'En attente',created_at TEXT DEFAULT CURRENT_TIMESTAMP)").run();
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureApplications(env.DB);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS book_requests (id TEXT PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT NOT NULL, whatsapp TEXT, email TEXT, book_title TEXT NOT NULL, author TEXT NOT NULL, details TEXT, library_subscription TEXT NOT NULL CHECK(library_subscription IN ('Oui','Non')), status TEXT NOT NULL DEFAULT 'Nouvelle', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT)").run();
  const [books,orders,allOpenOrders,partners,commissions,applications,unpaidOrders,pendingOrderBooks,bookRequests]=await Promise.all([
   env.DB.prepare("SELECT COUNT(*) AS n FROM books WHERE is_active=1").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_status='Nouvelle' AND archived_at IS NULL").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_status NOT IN ('Livrée','Annulée') AND archived_at IS NULL").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM partners WHERE status='Approuvé'").first(),
   env.DB.prepare("SELECT COALESCE(SUM(c.commission_amount),0) AS n FROM commissions c JOIN orders o ON o.id=c.order_id WHERE c.status='En attente' AND o.order_status!='Annulée'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM partner_applications WHERE status='En attente'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE payment_status NOT IN ('Payée','Test réussie') AND order_status!='Annulée' AND archived_at IS NULL").first(),
   env.DB.prepare("SELECT COALESCE(SUM(i.quantity),0) AS n FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.order_status='Nouvelle' AND o.archived_at IS NULL").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM book_requests WHERE status='Nouvelle'").first()
  ]);
  return json({success:true,admin:{email:admin.email,role:admin.role},metrics:{books:Number(books?.n||0),pendingOrders:Number(orders?.n||0),openOrders:Number(allOpenOrders?.n||0),unpaidOrders:Number(unpaidOrders?.n||0),pendingOrderBooks:Number(pendingOrderBooks?.n||0),pendingApplications:Number(applications?.n||0),pendingBookRequests:Number(bookRequests?.n||0),activePartners:Number(partners?.n||0),commissionsDueXof:Number(commissions?.n||0)}});
 }catch{return json({success:false,message:"Lecture du tableau de bord impossible."},500);}
}
