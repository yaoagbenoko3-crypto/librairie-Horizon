import {requireAdmin} from "../../_lib/auth.js";
import {writeAudit} from "../../_lib/audit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=(v,n)=>String(v??"").trim().slice(0,n);
function periodRange(params){
 const type=clean(params.get("period")||"daily",12),value=clean(params.get("value")||"",10);
 if(type==="daily"&&/^\d{4}-\d{2}-\d{2}$/.test(value))return {type,value,start:value,end:addDays(value,1),label:"Jour du "+value};
 if(type==="monthly"&&/^\d{4}-\d{2}$/.test(value))return {type,value,start:value+"-01",end:addMonths(value+"-01",1),label:"Mois de "+value};
 if(type==="semester"&&/^\d{4}-[12]$/.test(value)){const [y,h]=value.split("-").map(Number),start=y+"-"+(h===1?"01-01":"07-01");return {type,value,start,end:addMonths(start,6),label:(h===1?"1er":"2e")+" semestre "+y};}
 if(type==="yearly"&&/^\d{4}$/.test(value))return {type,value,start:value+"-01-01",end:(Number(value)+1)+"-01-01",label:"Année "+value};
 return null;
}
function addDays(d,n){const x=new Date(d+"T12:00:00Z");x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10);}
function addMonths(d,n){const x=new Date(d+"T12:00:00Z");x.setUTCMonth(x.getUTCMonth()+n);return x.toISOString().slice(0,10);}
async function ensureSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS store_sales (id TEXT PRIMARY KEY, book_id TEXT, book_title TEXT NOT NULL, book_author TEXT, quantity INTEGER NOT NULL CHECK(quantity>0), unit_price INTEGER NOT NULL CHECK(unit_price>=0), total_amount INTEGER NOT NULL CHECK(total_amount>=0), sales_channel TEXT NOT NULL DEFAULT 'Boutique', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_store_sales_created ON store_sales(created_at)").run();
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_store_sales_book ON store_sales(book_id)").run();
}
function ascii(v){return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7E]/g,"?");}
function pdfEscape(v){return ascii(v).replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)");}
function makePdf(lines){
 const pages=[];for(let i=0;i<lines.length;i+=38)pages.push(lines.slice(i,i+38));if(!pages.length)pages.push(["Aucune vente pour cette periode."]);
 const objects=[];const add=o=>{objects.push(o);return objects.length;};
 const catalogId=add(""),pagesId=add(""),fontId=add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),pageIds=[];
 for(const pageLines of pages){
  let stream="BT\n/F1 10 Tf\n50 790 Td\n";
  pageLines.forEach((line,i)=>{if(i)stream+="0 -18 Td\n";stream+="("+pdfEscape(line)+") Tj\n";});
  stream+="ET";
  const streamId=add("<< /Length "+stream.length+" >>\nstream\n"+stream+"\nendstream");
  const pageId=add("<< /Type /Page /Parent "+pagesId+" 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 "+fontId+" 0 R >> >> /Contents "+streamId+" 0 R >>");
  pageIds.push(pageId);
 }
 objects[catalogId-1]="<< /Type /Catalog /Pages "+pagesId+" 0 R >>";
 objects[pagesId-1]="<< /Type /Pages /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] /Count "+pageIds.length+" >>";
 let pdf="%PDF-1.4\n",offsets=[0];
 objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\n"+obj+"\nendobj\n";});
 const xref=pdf.length;pdf+="xref\n0 "+(objects.length+1)+"\n0000000000 65535 f \n";
 for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,"0")+" 00000 n \n";
 pdf+="trailer\n<< /Size "+(objects.length+1)+" /Root "+catalogId+" 0 R >>\nstartxref\n"+xref+"\n%%EOF";
 return new TextEncoder().encode(pdf);
}
async function getReport(db,range){
 const [storeSummary,storeRows,onlineSummary,onlineRows]=await Promise.all([
  db.prepare("SELECT COUNT(*) AS sale_count,COALESCE(SUM(quantity),0) AS quantity,COALESCE(SUM(total_amount),0) AS revenue FROM store_sales WHERE date(created_at)>=date(?) AND date(created_at)<date(?)").bind(range.start,range.end).first(),
  db.prepare("SELECT id,book_title,book_author,quantity,unit_price,total_amount,sales_channel,created_at FROM store_sales WHERE date(created_at)>=date(?) AND date(created_at)<date(?) ORDER BY created_at DESC LIMIT 1000").bind(range.start,range.end).all(),
  db.prepare("SELECT COUNT(DISTINCT o.id) AS sale_count,COALESCE(SUM(i.quantity),0) AS quantity,COALESCE(SUM(i.subtotal),0) AS revenue FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.payment_status='Payée' AND o.order_status!='Annulée' AND date(COALESCE(o.paid_at,o.created_at))>=date(?) AND date(COALESCE(o.paid_at,o.created_at))<date(?)").bind(range.start,range.end).first(),
  db.prepare("SELECT o.id,i.book_title,COALESCE(b.author,'') AS book_author,i.quantity,i.unit_price,i.subtotal AS total_amount,'Site internet' AS sales_channel,COALESCE(o.paid_at,o.created_at) AS created_at FROM orders o JOIN order_items i ON i.order_id=o.id LEFT JOIN books b ON b.id=i.book_id WHERE o.payment_status='Payée' AND o.order_status!='Annulée' AND date(COALESCE(o.paid_at,o.created_at))>=date(?) AND date(COALESCE(o.paid_at,o.created_at))<date(?) ORDER BY COALESCE(o.paid_at,o.created_at) DESC LIMIT 1000").bind(range.start,range.end).all()
 ]);
 const storeSales=(storeRows.results||[]).map(x=>({...x,source:"Boutique"}));
 const onlineSales=(onlineRows.results||[]).map(x=>({...x,source:"Site internet"}));
 const sales=[...storeSales,...onlineSales].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,2000);
 const aggregate=new Map();
 for(const sale of sales){const key=sale.book_title;const item=aggregate.get(key)||{book_title:key,quantity:0,revenue:0,storeQuantity:0,onlineQuantity:0};item.quantity+=Number(sale.quantity||0);item.revenue+=Number(sale.total_amount||0);if(sale.source==="Site internet")item.onlineQuantity+=Number(sale.quantity||0);else item.storeQuantity+=Number(sale.quantity||0);aggregate.set(key,item);}
 const store={saleCount:Number(storeSummary?.sale_count||0),quantity:Number(storeSummary?.quantity||0),revenue:Number(storeSummary?.revenue||0)};
 const online={saleCount:Number(onlineSummary?.sale_count||0),quantity:Number(onlineSummary?.quantity||0),revenue:Number(onlineSummary?.revenue||0)};
 return {summary:{saleCount:store.saleCount+online.saleCount,quantity:store.quantity+online.quantity,revenue:store.revenue+online.revenue,store,online},sales,bestSellers:[...aggregate.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,100)};
}
export async function onRequestGet({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureSchema(env.DB);
  const params=new URL(request.url).searchParams,range=periodRange(params);if(!range)return json({success:false,message:"Période invalide."},400);
  const report=await getReport(env.DB,range);
  if(params.get("format")==="pdf"){
   const lines=["LIBRAIRIE HORIZON - RAPPORT DES VENTES",range.label,"Periode : "+range.start+" au "+addDays(range.end,-1)," ","Nombre de ventes : "+report.summary.saleCount,"Quantites vendues : "+report.summary.quantity,"Chiffre d'affaires total : "+report.summary.revenue.toLocaleString("fr-FR")+" FCFA","VENTES EN BOUTIQUE : "+report.summary.store.quantity+" livre(s) - "+report.summary.store.revenue.toLocaleString("fr-FR")+" FCFA","VENTES SUR LE SITE : "+report.summary.online.quantity+" livre(s) - "+report.summary.online.revenue.toLocaleString("fr-FR")+" FCFA"," ","DETAIL DES VENTES","Origine | Date/heure | Livre | Auteur | Qte | Prix unite | Total | Canal"];
   for(const sale of report.sales)lines.push(sale.source+" | "+sale.created_at+" | "+sale.book_title+" | "+(sale.book_author||"-")+" | "+sale.quantity+" | "+sale.unit_price+" | "+sale.total_amount+" | "+sale.sales_channel);
   lines.push(" ","LIVRES LES PLUS VENDUS");for(const b of report.bestSellers)lines.push(b.book_title+" : "+b.quantity+" exemplaire(s) - "+Number(b.revenue).toLocaleString("fr-FR")+" FCFA");
   const bytes=makePdf(lines);return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="rapport-ventes-'+range.type+'-'+range.value+'.pdf"',"Cache-Control":"no-store"}});
  }
  return json({success:true,period:range, ...report});
 }catch{return json({success:false,message:"Impossible de lire les ventes de la boutique."},500);}
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  const admin=await requireAdmin(request,env);if(!admin)return json({success:false,message:"Authentification requise."},401);
  await ensureSchema(env.DB);
  const b=await request.json(),bookId=clean(b.bookId,100),title=clean(b.title,200),author=clean(b.author,200),channel=clean(b.channel||"Boutique",40)||"Boutique",quantity=Number(b.quantity),unitPrice=Number(b.unitPrice);
  if(!title||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||!Number.isSafeInteger(unitPrice)||unitPrice<0||unitPrice>100000000)return json({success:false,message:"Vérifie le livre, la quantité et le prix de vente."},400);
  const id=crypto.randomUUID(),total=quantity*unitPrice;if(!Number.isSafeInteger(total)||total>100000000000)return json({success:false,message:"Montant total trop élevé."},400);
  if(bookId){
   const book=await env.DB.prepare("SELECT id,title,author,stock_quantity FROM books WHERE id=? AND is_active=1").bind(bookId).first();
   if(!book)return json({success:false,message:"Livre introuvable ou non publié. Choisis une saisie manuelle si nécessaire."},404);
   if(Number(book.stock_quantity)<quantity)return json({success:false,message:"Stock insuffisant : il reste "+Number(book.stock_quantity)+" exemplaire(s)."},409);
   const finalTitle=book.title,finalAuthor=book.author||author||null;
   const results=await env.DB.batch([
    env.DB.prepare("UPDATE books SET stock_quantity=stock_quantity-?,stock_status=CASE WHEN stock_quantity-?<=0 THEN 'Épuisé' ELSE stock_status END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND stock_quantity=?").bind(quantity,quantity,bookId,Number(book.stock_quantity)),
    env.DB.prepare("INSERT INTO store_sales(id,book_id,book_title,book_author,quantity,unit_price,total_amount,sales_channel) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM books WHERE id=? AND is_active=1 AND stock_quantity=?)").bind(id,bookId,finalTitle,finalAuthor,quantity,unitPrice,total,channel,bookId,Number(book.stock_quantity)-quantity)
   ]);
   if(!results[0]?.meta?.changes||!results[1]?.meta?.changes)return json({success:false,message:"La vente n'a pas été enregistrée. Vérifie le stock puis réessaie."},409);
   await writeAudit(env.DB,admin,"Vente boutique","Vente",id,finalTitle+" × "+quantity+" · "+total+" FCFA · "+channel);
   return json({success:true,id,message:"Vente enregistrée. Le stock du catalogue a été diminué de "+quantity+" exemplaire(s).",totalAmount:total},201);
  }
  await env.DB.prepare("INSERT INTO store_sales(id,book_title,book_author,quantity,unit_price,total_amount,sales_channel) VALUES(?,?,?,?,?,?,?)").bind(id,title,author||null,quantity,unitPrice,total,channel).run();
  await writeAudit(env.DB,admin,"Vente boutique","Vente",id,title+" × "+quantity+" · "+total+" FCFA · "+channel);
  return json({success:true,id,message:"Vente enregistrée. Aucun stock du catalogue n'a été modifié car le livre a été saisi manuellement.",totalAmount:total},201);
 }catch{return json({success:false,message:"Enregistrement de la vente impossible."},500);}
}
