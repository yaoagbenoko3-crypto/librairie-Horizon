const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=s=>String(s||"").replace(/[<>]/g," ").replace(/\s+/g," ").trim().slice(0,500);
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const WA="https://wa.me/22899194421";
const PHONE="+228 99 19 44 21";
const ADDRESS="Lomé, Togo, quartier Léo 2000, près du restaurant Le Raffiti et de la gendarmerie de Léo 2000.";
const STOP=new Set(["avez","vous","avezvous","le","la","les","un","une","des","du","de","d","livre","livres","est","ce","cet","cette","sont","disponible","disponibles","chez","vous","svp","sil","vous","plait","bonjour","bonsoir","je","cherche","recherche","voudrais","veux","votre","catalogue","actuellement","estce","que","quoi","sur","pour","moi","a","au","aux","mon","ma"]);
function scoreTitle(question,title){
 const q=norm(question).split(" ").filter(t=>t.length>1&&!STOP.has(t));
 const titleTokens=norm(title).split(" ").filter(t=>t.length>1);
 if(!q.length||!titleTokens.length)return 0;
 const found=titleTokens.filter(t=>q.includes(t)).length;
 const coverage=found/titleTokens.length;
 const precision=found/Math.max(1,Math.min(q.length,titleTokens.length));
 const phrase=norm(question).includes(norm(title))?1:0;
 return Math.max(phrase?1:0,coverage*.72+precision*.28);
}
async function googleDetails(title){
 try{
  const u=new URL("https://www.googleapis.com/books/v1/volumes");
  u.searchParams.set("q",'intitle:"'+title+'"');u.searchParams.set("maxResults","5");u.searchParams.set("printType","books");
  const r=await fetch(u.toString(),{headers:{"Accept":"application/json"}});
  if(!r.ok)return null;
  const data=await r.json(),items=Array.isArray(data.items)?data.items:[];
  let best=null,bestScore=0;
  for(const item of items){const info=item.volumeInfo||{},s=scoreTitle(title,info.title||"");if(s>bestScore){bestScore=s;best=info;}}
  if(!best||bestScore<.65)return null;
  return {title:best.title||title,authors:Array.isArray(best.authors)?best.authors.join(", "):"",categories:Array.isArray(best.categories)?best.categories.join(", "):"",description:String(best.description||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").slice(0,1800),publisher:best.publisher||"",publishedDate:best.publishedDate||"",source:"Google Books"};
 }catch{return null;}
}
function fallback(book,external){
 const author=book.author||external?.authors||"non renseigné dans notre fiche";
 const category=book.category||external?.categories||"catégorie à préciser";
 const description=book.description||external?.description||"";
 const intro="Oui ! Nous avons « "+book.title+" » dans notre catalogue.\nAuteur indiqué dans notre fiche : "+author+".\nRubrique : "+category+".";
 const summary=description?"\n\nÀ propos du livre : "+description.slice(0,650):"\n\nCe livre est référencé dans notre catalogue, mais sa présentation détaillée n'est pas encore renseignée.";
 const stock=Number(book.stock_quantity)>0&&book.stock_status==="En stock"?"\n\nBonne nouvelle : il est actuellement indiqué en stock.":"\n\nAttention : sa disponibilité immédiate doit être confirmée par notre équipe.";
 return intro+summary+stock+"\n\nSouhaitez-vous le commander ? Vous pouvez utiliser le bouton WhatsApp en bas de cette fenêtre pour nous contacter.";
}
function generic(message){
 const q=message.toLocaleLowerCase("fr");
 if(/bonjour|bonsoir|salut|hello/.test(q))return "Bonjour et bienvenue chez Librairie Horizon ! 😊 Donnez-moi le titre du livre qui vous intéresse. Je vais vérifier notre catalogue et vous présenter son auteur et son contenu.";
 if(/adresse|situe|localis|où êtes|ou etes|lom[eé]|leo 2000|lé[o0]/.test(q))return "Nous sommes à "+ADDRESS+" Téléphone : "+PHONE+".";
 if(/téléphone|telephone|appeler|numéro|numero|contact/.test(q))return "Vous pouvez appeler la librairie au "+PHONE+" ou utiliser le bouton WhatsApp en bas de cette fenêtre.";
 if(/livraison|livrer|expédi|exped/.test(q))return "Les modalités et frais de livraison dépendent de votre destination. Indiquez-nous votre quartier ou votre ville pour obtenir une confirmation. Vous pouvez nous joindre au "+PHONE+".";
 return "Quel est le titre exact du livre que vous recherchez ? Je vais vérifier s'il figure dans notre catalogue.";
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service temporairement indisponible."},503);
 try{
  const body=await request.json().catch(()=>({})),message=clean(body.message);
  if(message.length<2)return json({success:false,message:"Écrivez votre question pour commencer."},400);
  const q=norm(message);
  if(/^(bonjour|bonsoir|salut|hello)$/.test(q)||/adresse|situe|localis|ou etes|telephone|numero|livraison/.test(q))return json({success:true,answer:generic(message),whatsapp:WA});
  const rows=await env.DB.prepare("SELECT id,title,author,category,description,stock_quantity,stock_status FROM books WHERE is_active=1 ORDER BY title COLLATE NOCASE").all();
  const books=rows.results||[];
  const ranked=books.map(book=>({book,score:scoreTitle(message,book.title)})).sort((a,b)=>b.score-a.score);
  const best=ranked[0];
  if(!best||best.score<0.48){
   return json({success:true,answer:"Désolé, nous n'avons pas ce livre dans notre catalogue actuellement. Il est possible que notre équipe puisse vous renseigner sur une prochaine disponibilité. Utilisez le bouton vert « Contacter la librairie sur WhatsApp » sous cette conversation ou appelez-nous au "+PHONE+".",whatsapp:WA,found:false});
  }
  const book=best.book;
  const inStock=Number(book.stock_quantity)>0&&book.stock_status==="En stock";
  if(!inStock){
   return json({success:true,answer:"J'ai retrouvé « "+book.title+" » dans notre catalogue, mais il n'est pas indiqué comme disponible actuellement. Désolé pour cela. Utilisez le bouton vert « Contacter la librairie sur WhatsApp » sous cette conversation pour vérifier une prochaine disponibilité.",whatsapp:WA,found:true});
  }
  const external=(!book.description||!book.category||!book.author)?await googleDetails(book.title):null;
  const details={title:book.title,author:book.author||"",category:book.category||"",description:book.description||"",stock:"En stock",external};
  let answer="";
  if(env.AI){
   try{
    const prompt="Tu es le conseiller libraire de Librairie Horizon à Lomé. Réponds en français, de façon naturelle, persuasive mais honnête (100 à 150 mots maximum). Le client demande si nous avons un livre. Le livre a été trouvé dans le catalogue et son stock est confirmé disponible. Présente clairement le titre, l'auteur, le thème, puis un petit résumé engageant pour aider le client à décider. N'invente aucun détail. Si la fiche boutique indique un auteur, présente-le comme l'auteur indiqué dans notre catalogue. Si une source bibliographique externe donne un auteur différent, signale avec tact qu'il peut s'agir d'une édition ou d'un résumé différent, sans remplacer silencieusement la fiche boutique. Ne révèle jamais les quantités en stock. Termine par une invitation à ajouter au panier ou à contacter la librairie. Informations vérifiées : "+JSON.stringify(details)+" Adresse : "+ADDRESS+". Ne donne aucune adresse web ni URL dans ta réponse. Si le client souhaite contacter la librairie, indique simplement : « Utilisez le bouton WhatsApp en bas de cette fenêtre ».
    const result=await env.AI.run("@cf/meta/llama-3.1-8b-instruct",{messages:[{role:"system",content:prompt},{role:"user",content:message}],max_tokens:300,temperature:0.25});
    answer=String(result?.response||"").trim();
   }catch(error){console.error("Workers AI assistant error",error?.message||error);}
  }
  if(!answer)answer=fallback(book,external);
  return json({success:true,answer,found:true,whatsapp:WA});
 }catch(error){
  console.error("Librairie Horizon assistant error",error?.stack||error?.message||error);
  return json({success:false,message:"Une erreur technique empêche momentanément la recherche. Réessayez dans un instant ou utilisez le bouton vert de contact sous la conversation."},500);
 }
}