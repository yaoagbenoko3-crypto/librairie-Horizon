import { requirePartner } from "../../_lib/partner-auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service indisponible."},503);
  try {
    const partner=await requirePartner(request,env);
    if(!partner) return json({success:false,message:"Authentification partenaire requise."},401);
    const [sales,commissions,payouts,history]=await Promise.all([
      env.DB.prepare("SELECT COUNT(*) AS n FROM commissions WHERE partner_id=?").bind(partner.id).first(),
      env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('pending','approved') THEN amount_xof ELSE 0 END),0) AS due,COALESCE(SUM(CASE WHEN status='paid' THEN amount_xof ELSE 0 END),0) AS paid FROM commissions WHERE partner_id=?").bind(partner.id).first(),
      env.DB.prepare("SELECT COALESCE(SUM(amount_xof),0) AS paid FROM payouts WHERE partner_id=? AND status='paid'").bind(partner.id).first(),
      env.DB.prepare("SELECT c.id,c.amount_xof,c.status,c.created_at,o.book_title FROM commissions c JOIN orders o ON o.id=c.order_id WHERE c.partner_id=? ORDER BY c.created_at DESC LIMIT 50").bind(partner.id).all()
    ]);
    const base=new URL(request.url);
    const referralUrl=base.origin+"/?ref="+encodeURIComponent(partner.referral_code);
    return json({success:true,partner:{firstName:partner.first_name,lastName:partner.last_name,country:partner.country,referralCode:partner.referral_code,commissionRate:Number(partner.commission_rate)},metrics:{attributedSales:Number(sales?.n||0),pendingXof:Number(commissions?.due||0),commissionsPaidXof:Number(commissions?.paid||0),payoutsPaidXof:Number(payouts?.paid||0)},referralUrl,history:history.results||[]});
  } catch { return json({success:false,message:"Chargement du tableau de bord impossible."},500); }
}
