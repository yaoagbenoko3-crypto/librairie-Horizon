import { requirePartner } from "../../_lib/partner-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service indisponible."},503);
  try {
    const partner=await requirePartner(request,env);
    if(!partner) return json({success:false,message:"Authentification partenaire requise."},401);
    const [sales,commissions,history]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE partner_id=? AND payment_status='Payée' AND order_status!='Annulée'").bind(partner.id).first(),
      env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('En attente','Validée') THEN commission_amount ELSE 0 END),0) AS due,COALESCE(SUM(CASE WHEN status='Payée' THEN commission_amount ELSE 0 END),0) AS paid FROM commissions WHERE partner_id=?").bind(partner.id).first(),
      env.DB.prepare("SELECT c.id,c.order_amount,c.commission_rate,c.commission_amount,c.status,c.created_at,o.customer_name,GROUP_CONCAT(i.book_title || ' × ' || i.quantity, ', ') AS book_title FROM commissions c JOIN orders o ON o.id=c.order_id LEFT JOIN order_items i ON i.order_id=o.id WHERE c.partner_id=? GROUP BY c.id ORDER BY c.created_at DESC LIMIT 50").bind(partner.id).all()
    ]);
    const base=new URL(request.url);
    const referralUrl=base.origin+"/?ref="+encodeURIComponent(partner.referral_code);
    return json({success:true,partner:{firstName:partner.first_name,lastName:partner.last_name,country:partner.country,referralCode:partner.referral_code,commissionRate:Number(partner.commission_rate)},metrics:{attributedSales:Number(sales?.n||0),pendingXof:Number(commissions?.due||0),commissionsPaidXof:Number(commissions?.paid||0)},referralUrl,history:history.results||[]});
  } catch { return json({success:false,message:"Chargement du tableau de bord impossible."},500); }
}
