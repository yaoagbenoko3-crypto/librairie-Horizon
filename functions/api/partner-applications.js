const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=v=>String(v||"").trim().replace(/[<>]/g,"").slice(0,160);
export async function onRequestPost({request,env}) {
  if(!env?.DB) return json({success:false,message:"Service temporairement indisponible."},503);
  let b; try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
  const lastName=clean(b.lastName), firstName=clean(b.firstName), country=clean(b.country), city=clean(b.city), phone=clean(b.phone), email=clean(b.email);
  if(!lastName||!firstName||!country||!city||!phone||b.consent!==true) return json({success:false,message:"Complétez les champs obligatoires et acceptez le consentement."},400);
  if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({success:false,message:"Adresse e-mail invalide."},400);
  try{
    const recent=await env.DB.prepare("SELECT COUNT(*) AS n FROM partner_applications WHERE phone=? AND created_at >= datetime('now','-1 day')").bind(phone).first();
    if(Number(recent?.n||0)>=3) return json({success:false,message:"Trop de demandes récentes pour ce numéro."},429);
    const id=crypto.randomUUID();
    await env.DB.prepare("INSERT INTO partner_applications (id,last_name,first_name,country,city,phone,email,consent_at) VALUES (?,?,?,?,?,?,?,CURRENT_TIMESTAMP)")
      .bind(id,lastName,firstName,country,city,phone,email||null).run();
    return json({success:true,applicationId:id,message:"Votre candidature a été reçue. Elle sera examinée par Librairie Horizon."},201);
  }catch{return json({success:false,message:"Impossible d'enregistrer la candidature pour le moment."},500);}
}
