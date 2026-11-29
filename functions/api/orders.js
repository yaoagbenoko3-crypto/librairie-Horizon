const json = (data, status=200) => Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean = value => String(value || "").trim().replace(/[<>]/g,"").slice(0,160);
export async function onRequestPost({ request, env }) {
  if (!env?.DB) return json({success:false,message:"Service temporairement indisponible."},503);
  let body;
  try { body = await request.json(); } catch { return json({success:false,message:"Données invalides."},400); }
  const bookId = Number(body.bookId);
  const name = clean(body.customerName), phone = clean(body.phone), country = clean(body.country), city = clean(body.city);
  const quantity = Number(body.quantity || 1);
  const referral = clean(body.referralCode).toUpperCase();
  if (!name || !phone || !country || !city || !Number.isInteger(quantity) || quantity < 1 || quantity > 50)
    return json({success:false,message:"Vérifiez les champs obligatoires."},400);
  try {
    const book = Number.isInteger(bookId) && bookId > 0
      ? await env.DB.prepare("SELECT id,title,availability FROM books WHERE id=? AND active=1").bind(bookId).first()
      : null;
    if (bookId && !book) return json({success:false,message:"Livre introuvable."},404);
    if (book?.availability === "out") return json({success:false,message:"Ce livre est actuellement épuisé."},409);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO orders (id,book_id,book_title,customer_name,phone,country,city,quantity,referral_code) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id,book?.id || null,book?.title || "Demande générale",name,phone,country,city,quantity,referral || null).run();
    return json({success:true,orderId:id,message:"Votre demande a été enregistrée. La librairie vous contactera pour confirmer le prix et la disponibilité."},201);
  } catch {
    return json({success:false,message:"Votre demande n'a pas pu être enregistrée. Réessayez plus tard."},500);
  }
}
