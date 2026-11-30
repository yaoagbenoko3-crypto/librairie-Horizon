import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const [books,orders,partners,commissions]=await Promise.all([
   env.DB.prepare("SELECT COUNT(*) AS n FROM books WHERE is_active=1").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE order_status='Nouvelle'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM partners WHERE status='Approuvé'").first(),
   env.DB.prepare("SELECT COALESCE(SUM(commission_amount),0) AS n FROM commissions WHERE status='En attente'").first()
  ]);
  return json({success:true,admin:{email:admin.email,role:admin.role},metrics:{books:Number(books?.n||0),pendingOrders:Number(orders?.n||0),pendingApplications:0,activePartners:Number(partners?.n||0),commissionsDueXof:Number(commissions?.n||0)}});
 }catch{return json({success:false,message:"Lecture du tableau de bord impossible."},500);}
}
