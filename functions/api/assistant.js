const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=s=>String(s||"").replace(/[<>]/g," ").replace(/\s+/g," ").trim().slice(0,500);
const WA="https://wa.me/22899194421?text="+encodeURIComponent("Bonjour Librairie Horizon, je souhaite un renseignement sur un livre.");
const PHONE="+228 99 19 44 21";
const ADDRESS="Lomé, Togo, quartier Léo 2000, près du restaurant Le Raffiti et de la gendarmerie de Léo 2000.";
function fallback(message,books){
 const q=message.toLocaleLowerCase("fr");
 if(/bonjour|bonsoir|salut|hello/.test(q))return "Bonjour et bienvenue chez Librairie Horizon ! 😊 Je peux vous aider à chercher un livre, vérifier sa disponibilité ou vous renseigner sur notre librairie.";
 if(/adresse|situe|localis|où êtes|ou etes|lom[eé]|leo 2000|lé[o0]/.test(q))return "Nous sommes à "+ADDRESS+" Pour vous orienter, contactez-nous au "+PHONE+".";
 if(/téléphone|telephone|appeler|numéro|numero|contact/.test(q))return "Vous pouvez appeler la librairie au "+PHONE+" ou nous écrire directement sur WhatsApp.";
 if(/livraison|livrer|expédi|exped/.test(q))return "Les modalités et frais de livraison dépendent de votre destination. Indiquez-nous votre quartier ou votre ville au "+PHONE+" pour confirmation.";
 if(books.length){const b=books[0];const availability=Number(b.stock_quantity)>0&&b.stock_status!=="Épuisé"?"Il apparaît dans notre catalogue comme disponible.":"Je ne peux pas confirmer sa disponibilité actuellement.";return "J'ai trouvé « "+b.title+" »"+(b.author?" de "+b.author:"")+". "+availability+" Pour confirmer le stock, le prix actuel ou obtenir plus de détails, écrivez-nous sur WhatsApp.";}
 return "Merci pour votre question ! Je ne trouve pas de réponse suffisamment fiable dans les informations de la boutique. Pour ce livre ou une demande particulière, contactez directement notre équipe sur WhatsApp ou appelez-nous au "+PHONE+". Nous sommes à "+ADDRESS;
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 try{
  const body=await request.json().catch(()=>({}));const message=clean(body.message);
  if(message.length<2)return json({success:false,message:"Écrivez votre question pour commencer."},400);
  const terms=message.split(/[^\p{L}\p{N}]+/u).filter(x=>x.length>2).slice(0,8);let matches=[];
  if(terms.length){const clauses=terms.map(()=>"(title LIKE ? OR author LIKE ? OR category LIKE ?)");const values=[];for(const t of terms){const v="%"+t.replace(/[\\%_]/g,"\\$&")+"%";values.push(v,v,v);}const result=await env.DB.prepare("SELECT title,author,category,description,stock_quantity,stock_status,price FROM books WHERE is_active=1 AND ("+clauses.join(" OR ")+") ORDER BY title LIMIT 5").bind(...values).all();matches=result.results||[];}
  const context=matches.map(b=>({title:b.title,author:b.author||"",category:b.category||"",description:String(b.description||"").slice(0,700),availability:Number(b.stock_quantity)>0&&b.stock_status!=="Épuisé"?"En stock":b.stock_status||"À confirmer",price_xof:Number(b.price)||null}));
  let answer="";
  if(env.AI){const system="Tu es l'assistant officiel de Librairie Horizon à Lomé au Togo. Réponds en français, chaleureusement et brièvement. Adresse: "+ADDRESS+" Téléphone: "+PHONE+" WhatsApp: https://wa.me/22899194421. Utilise exclusivement les informations de catalogue fournies pour parler des livres, prix et stocks. N'invente jamais de prix, titre, auteur, disponibilité ou frais de livraison. Si le livre demandé est absent ou si les données sont insuffisantes, invite le visiteur à écrire sur WhatsApp. Catalogue: "+JSON.stringify(context);const response=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:system},{role:"user",content:message}],max_tokens:260,temperature:0.2});answer=String(response?.response||"").trim();}
  if(!answer)answer=fallback(message,matches);
  if(!answer.includes("wa.me")&&(!matches.length||/confirmer|contact|whatsapp/i.test(answer)))answer+="\n\nWhatsApp : "+WA;
  return json({success:true,answer,whatsapp:WA,phone:PHONE});
 }catch(error){return json({success:true,answer:"Je rencontre momentanément une difficulté. Écrivez-nous sur WhatsApp : "+WA+" ou appelez le "+PHONE+".",whatsapp:WA,phone:PHONE});}
}