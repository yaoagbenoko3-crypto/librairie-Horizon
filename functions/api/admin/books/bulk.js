import {requireAdmin} from "../../../_lib/auth.js";
import {writeAudit} from "../../../_lib/audit.js";
const json=(d,s=200)=>Response.json(d,{status:s,headers:{"Cache-Control":"no-store"}});
const clean=(v,n)=>String(v??"").trim().slice(0,n);
const statuses={"En stock":"En stock","En commande":"En commande","Épuisé":"Épuisé",available:"En stock",order:"En commande",out:"Épuisé"};
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  const body=await request.json(),items=body.books;
  if(!Array.isArray(items)||!items.length||items.length>200)return json({success:false,message:"Le fichier doit contenir entre 1 et 200 livres."},400);
  const updates=[];
  for(const item of items){
   const id=clean(item.id,100),title=clean(item.title,200);
   if(!id&&!title)return json({success:false,message:"Chaque ligne doit contenir un identifiant ou un titre."},400);
   const current=id?await env.DB.prepare("SELECT id,price,base_price FROM books WHERE id=?").bind(id).first():await env.DB.prepare("SELECT id,price,base_price FROM books WHERE title=? COLLATE NOCASE LIMIT 1").bind(title).first();
   if(!current)return json({success:false,message:"Livre introuvable : "+(title||id)+". Aucune modification n'a été appliquée."},404);
   const sets=[],values=[];
   if(item.priceXof!==undefined&&String(item.priceXof).trim()!==""){const p=Number(item.priceXof);if(!Number.isFinite(p)||p<=0||p>100000000||Math.round(p)!==p)return json({success:false,message:"Prix invalide pour "+(title||id)+". Utilisez un prix positif en FCFA."},400);if(!(current.base_price!=null&&p===Number(current.base_price))&&!(current.base_price==null&&p===Number(current.price))){sets.push("price=?","base_price=?");values.push(Math.round(p*1.10),p);}}
   for(const [key,column,max] of [["author","author",200],["category","category",120],["description","description",4000]])if(item[key]!==undefined&&String(item[key]).trim()!==""){sets.push(column+"=?");values.push(clean(item[key],max));}
   if(item.stockQuantity!==undefined&&String(item.stockQuantity).trim()!==""){const q=Number(item.stockQuantity);if(!Number.isSafeInteger(q)||q<0||q>100000)return json({success:false,message:"Quantité invalide pour "+(title||id)+"."},400);sets.push("stock_quantity=?");values.push(q);}
   if(item.availability!==undefined&&String(item.availability).trim()!==""){const status=statuses[String(item.availability).trim()];if(!status)return json({success:false,message:"Disponibilité invalide pour "+(title||id)+"."},400);sets.push("stock_status=?");values.push(status);}
   if(sets.length){sets.push("updated_at=CURRENT_TIMESTAMP");values.push(current.id);updates.push({id:current.id,sql:"UPDATE books SET "+sets.join(",")+" WHERE id=?",values});}
  }
  if(!updates.length)return json({success:false,message:"Aucune modification à appliquer."},400);
  await env.DB.batch(updates.map(x=>env.DB.prepare(x.sql).bind(...x.values)));
  await writeAudit(env.DB,admin,"Import CSV","Catalogue",String(updates.length),updates.length+" fiches mises à jour");
  return json({success:true,updated:updates.length,message:updates.length+" fiche(s) de livre mise(s) à jour."});
 }catch{return json({success:false,message:"Import impossible. Vérifiez le fichier CSV."},500);}
}