import {requireAdmin} from "../../_lib/auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const [daily,statuses,categories,lowStock,revenue,counts]=await Promise.all([
   env.DB.prepare("SELECT date(created_at) AS day,COALESCE(SUM(CASE WHEN payment_status='Payée' AND order_status!='Annulée' THEN total_amount ELSE 0 END),0) AS revenue,SUM(CASE WHEN order_status!='Annulée' THEN 1 ELSE 0 END) AS orders FROM orders WHERE date(created_at)>=date('now','-6 day') GROUP BY date(created_at) ORDER BY day").all(),
   env.DB.prepare("SELECT order_status AS label,COUNT(*) AS value FROM orders GROUP BY order_status ORDER BY value DESC").all(),
   env.DB.prepare("SELECT COALESCE(NULLIF(TRIM(category),''),'Non classé') AS label,COUNT(*) AS value FROM books WHERE is_active=1 GROUP BY COALESCE(NULLIF(TRIM(category),''),'Non classé') ORDER BY value DESC LIMIT 8").all(),
   env.DB.prepare("SELECT id,title,stock_quantity,stock_status FROM books WHERE is_active=1 AND stock_quantity<=3 AND stock_status!='En commande' ORDER BY stock_quantity ASC,title LIMIT 20").all(),
   env.DB.prepare("SELECT COALESCE(SUM(total_amount),0) AS amount,COUNT(*) AS count FROM orders WHERE payment_status='Payée' AND order_status!='Annulée' AND date(created_at)>=date('now','-29 day')").first(),
   env.DB.prepare("SELECT (SELECT COUNT(*) FROM books WHERE is_active=1) AS books,(SELECT COUNT(*) FROM orders WHERE order_status IN ('Nouvelle','Confirmée','En préparation')) AS active_orders,(SELECT COUNT(*) FROM partners WHERE status='Approuvé') AS partners,(SELECT COUNT(*) FROM commissions WHERE status='En attente') AS pending_commissions,(SELECT COALESCE(SUM(commission_amount),0) FROM commissions WHERE status='En attente') AS pending_amount,(SELECT COUNT(*) FROM books WHERE is_active=1 AND price<=0) AS unpriced_books").first()
  ]);
  return json({success:true,daily:daily.results||[],statuses:statuses.results||[],categories:categories.results||[],lowStock:lowStock.results||[],revenue30d:Number(revenue?.amount||0),paidOrders30d:Number(revenue?.count||0),metrics:{books:Number(counts?.books||0),activeOrders:Number(counts?.active_orders||0),partners:Number(counts?.partners||0),pendingCommissions:Number(counts?.pending_commissions||0),pendingAmount:Number(counts?.pending_amount||0),unpricedBooks:Number(counts?.unpriced_books||0)}});
 }catch{return json({success:false,message:"Impossible de charger les statistiques."},500);}
}