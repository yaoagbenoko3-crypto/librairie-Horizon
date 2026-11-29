import {requireAdmin} from "../../_lib/auth.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const [books,orders,applications,partners,commissions]=await Promise.all([
   env.DB.prepare("SELECT COUNT(*) AS n FROM books WHERE active=1").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM partner_applications WHERE status='pending'").first(),
   env.DB.prepare("SELECT COUNT(*) AS n FROM partners WHERE status='active'").first(),
   env.DB.prepare("SELECT COALESCE(SUM(amount_xof),0) AS n FROM commissions WHERE status IN ('pending','approved')").first()
  ]);
  return json({success:true,admin:{email:admin.email,role:admin.role},metrics:{books:Number(books?.n||0),pendingOrders:Number(orders?.n||0),pendingApplications:Number(applications?.n||0),activePartners:Number(partners?.n||0),commissionsDueXof:Number(commissions?.n||0)}});
 }catch{return json({success:false,message:"Lecture du tableau de bord impossible."},500);}
}
