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
function ascii(v){return String(v??"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").replace(/[’‘]/g,"'").replace(/[–—]/g,"-").replace(/[€]/g,"EUR").replace(/[^\\x20-\\x7E]/g,"?");}
function pdfEscape(v){return ascii(v).replace(/\\\\/g,"\\\\\\\\").replace(/\\(/g,"\\\\(").replace(/\\)/g,"\\\\)");}
function money(v){return Number(v||0).toLocaleString("fr-FR")+" FCFA";}
function makePdf(report,range){
 const W=842,H=595,objects=[],add=o=>{objects.push(o);return objects.length;};
 const catalogId=add(""),pagesId=add(""),fontId=add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),boldId=add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"),pageIds=[];
 const navy="0.05 0.10 0.23",blue="0.12 0.22 0.40",gold="0.85 0.70 0.36",ink="0.12 0.16 0.23",muted="0.39 0.44 0.53",line="0.88 0.90 0.93",paper="0.96 0.97 0.98";
 const pages=[];
 const drawText=(a,x,y,size=9,font="F1",color=ink)=>{a.push(color+" rg BT /"+font+" "+size+" Tf 1 0 0 1 "+x+" "+y+" Tm ("+pdfEscape(a)+" ) Tj ET");};
 const txt=(a,s,x,y,size=9,font="F1",color=ink)=>a.push(color+" rg BT /"+font+" "+size+" Tf 1 0 0 1 "+x+" "+y+" Tm ("+pdfEscape(s)+") Tj ET");
 const rect=(a,x,y,w,h,color)=>a.push(color+" rg "+x+" "+y+" "+w+" "+h+" re f");
 const rule=(a,x,y,w)=>a.push(line+" RG 0.6 w "+x+" "+y+" m "+(x+w)+" "+y+" l S");
 const fmtDate=s=>String(s||"").replace("T"," ").slice(0,16);
 const best=report.bestSellers||[],sales=report.sales||[],summary=report.summary||{};
 const inventoryPages=[];for(let i=0;i<best.length;i+=19)inventoryPages.push(best.slice(i,i+19));if(!inventoryPages.length)inventoryPages.push([]);
 const detailPages=[];for(let i=0;i<sales.length;i+=20)detailPages.push(sales.slice(i,i+20));if(!detailPages.length)detailPages.push([]);
 const addPage=(stream)=>{const streamId=add("<< /Length "+stream.length+" >>\\nstream\\n"+stream+"\\nendstream");const pageId=add("<< /Type /Page /Parent "+pagesId+" 0 R /MediaBox [0 0 "+W+" "+H+"] /Resources << /Font << /F1 "+fontId+" 0 R /F2 "+boldId+" 0 R >> >> /Contents "+streamId+" 0 R >>");pageIds.push(pageId);};
 // Cover and KPI overview.
 let a=[];rect(a,0,H-118,W,118,navy);rect(a,0,H-124,W,6,gold);
 txt(a,"LIBRAIRIE HORIZON",38,H-43,11,"F2","1 1 1");txt(a,"RAPPORT DES VENTES",38,H-78,25,"F2","1 1 1");txt(a,range.label+"  |  "+range.start+" au "+addDays(range.end,-1),40,H-99,10,"F1","0.88 0.91 0.96");
 txt(a,"EDITION DU "+new Date().toLocaleString("fr-FR",{timeZone:"Africa/Lome"}),W-220,H-43,8,"F1","0.88 0.91 0.96");
 const cards=[["LIVRES VENDUS",summary.quantity||0],["NOMBRE DE VENTES",summary.saleCount||0],["CHIFFRE D'AFFAIRES",money(summary.revenue)],["PRIX MOYEN / LIVRE",money(summary.quantity?Math.round(summary.revenue/summary.quantity):0)]];
 cards.forEach((v,i)=>{const x=38+i*194;rect(a,x,355,178,75,paper);txt(a,v[0],x+12,410,8,"F2",muted);txt(a,String(v[1]),x+12,380, i===2||i===3?12:20,"F2",navy);});
 txt(a,"REPARTITION PAR CANAL",38,325,11,"F2",navy);
 rect(a,38,265,365,42,"0.99 0.97 0.92");rect(a,411,265,393,42,"0.93 0.96 1.00");
 txt(a,"BOUTIQUE",52,289,9,"F2","0.55 0.29 0.04");txt(a,(summary.store?.quantity||0)+" livres  |  "+money(summary.store?.revenue),52,274,10,"F2",ink);
 txt(a,"SITE INTERNET",425,289,9,"F2","0.10 0.27 0.60");txt(a,(summary.online?.quantity||0)+" livres  |  "+money(summary.online?.revenue),425,274,10,"F2",ink);
 txt(a,"A PROPOS DE CE RAPPORT",38,226,11,"F2",navy);
 txt(a,"Les ventes boutique sont issues des saisies au comptoir et des canaux physiques.",38,205,9,"F1",muted);
 txt(a,"Les ventes du site sont incluses uniquement lorsque le paiement est confirme.",38,190,9,"F1",muted);
 txt(a,"Les prix presentes sont les prix effectivement enregistres au moment de chaque vente.",38,175,9,"F1",muted);
 rule(a,38,145,W-76);txt(a,"Document de gestion interne - Librairie Horizon",38,125,8,"F1",muted);
 addPage(a.join("\\n"));
 // Inventory table with weighted average unit price and total.
 inventoryPages.forEach((rows,idx)=>{let p=[];rect(p,0,H-78,W,78,navy);txt(p,"LIBRAIRIE HORIZON  /  INVENTAIRE DES VENTES",34,H-36,16,"F2","1 1 1");txt(p,range.label+"  -  Page "+(idx+1)+" / "+inventoryPages.length,35,H-58,9,"F1","0.88 0.91 0.96");
 const y0=H-112;rect(p,30,y0-8,W-60,28,blue);
 const cols=[38,310,478,552,658,806];const heads=["LIVRE","AUTEUR","QTE VENDUE","PRIX MOYEN","TOTAL VENDU"];heads.forEach((h,i)=>txt(p,h,cols[i],y0+2,8,"F2","1 1 1"));
 let y=y0-35;rows.forEach((b,i)=>{if(i%2===0)rect(p,30,y-7,W-60,25,paper);const avg=b.quantity?Math.round(b.revenue/b.quantity):0;txt(p,String(b.book_title).slice(0,43),cols[0],y,8,"F2",ink);txt(p,String(b.book_author||"-").slice(0,25),cols[1],y,8,"F1",muted);txt(p,String(b.quantity),cols[2],y,8,"F2",ink);txt(p,money(avg),cols[3],y,8,"F1",ink);txt(p,money(b.revenue),cols[4],y,8,"F2",navy);y-=25;});
 if(!rows.length)txt(p,"Aucune vente enregistree pour cette periode.",38,y0-38,10,"F1",muted);
 rule(p,30,35,W-60);txt(p,"Quantites et prix regroupes par livre et auteur. Prix moyen pondere = chiffre d'affaires / quantite.",34,20,7,"F1",muted);addPage(p.join("\\n"));});
 // Transaction-level details, with actual unit price on every sale.
 detailPages.forEach((rows,idx)=>{let p=[];rect(p,0,H-78,W,78,navy);txt(p,"LIBRAIRIE HORIZON  /  DETAIL DES TRANSACTIONS",34,H-36,15,"F2","1 1 1");txt(p,range.label+"  -  Page "+(idx+1)+" / "+detailPages.length,35,H-58,9,"F1","0.88 0.91 0.96");
 const y0=H-112;rect(p,30,y0-8,W-60,28,blue);const x=[36,145,392,478,548,650,744];["DATE","LIVRE","AUTEUR","QTE","PRIX UNIT.","TOTAL","ORIGINE"].forEach((h,i)=>txt(p,h,x[i],y0+2,7,"F2","1 1 1"));
 let y=y0-34;rows.forEach((s,i)=>{if(i%2===0)rect(p,30,y-7,W-60,24,paper);txt(p,fmtDate(s.created_at).slice(0,16),x[0],y,7,"F1",muted);txt(p,String(s.book_title||"").slice(0,39),x[1],y,7,"F2",ink);txt(p,String(s.book_author||"-").slice(0,17),x[2],y,7,"F1",muted);txt(p,String(s.quantity),x[3],y,7,"F2",ink);txt(p,money(s.unit_price),x[4],y,7,"F1",ink);txt(p,money(s.total_amount),x[5],y,7,"F2",navy);txt(p,s.source==="Site internet"?"Site":"Boutique",x[6],y,7,"F2",s.source==="Site internet"?"0.10 0.27 0.60":"0.55 0.29 0.04");y-=24;});
 if(!rows.length)txt(p,"Aucune transaction enregistree.",38,y0-38,10,"F1",muted);
 rule(p,30,35,W-60);txt(p,"Detail des ventes - montants en FCFA.",34,20,7,"F1",muted);addPage(p.join("\\n"));});
 objects[ catalogId-1 ]="<< /Type /Catalog /Pages "+pagesId+" 0 R >>";
 objects[ pagesId-1 ]="<< /Type /Pages /Kids ["+pageIds.map(id=>id+" 0 R").join(" ")+"] /Count "+pageIds.length+" >>";
 let pdf="%PDF-1.4\\n",offsets=[0];objects.forEach((obj,i)=>{offsets.push(pdf.length);pdf+=(i+1)+" 0 obj\\n"+obj+"\\nendobj\\n";});
 const xref=pdf.length;pdf+="xref\\n0 "+(objects.length+1)+"\\n0000000000 65535 f \\n";for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,"0")+" 00000 n \\n";pdf+="trailer\\n<< /Size "+(objects.length+1)+" /Root "+catalogId+" 0 R >>\\nstartxref\\n"+xref+"\\n%%EOF";return new TextEncoder().encode(pdf);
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
 for(const sale of sales){const title=String(sale.book_title||"Sans titre"),author=String(sale.book_author||"");const key=title.toLocaleLowerCase("fr")+"|"+author.toLocaleLowerCase("fr");const item=aggregate.get(key)||{book_title:title,book_author:author,quantity:0,revenue:0,storeQuantity:0,onlineQuantity:0};item.quantity+=Number(sale.quantity||0);item.revenue+=Number(sale.total_amount||0);if(sale.source==="Site internet")item.onlineQuantity+=Number(sale.quantity||0);else item.storeQuantity+=Number(sale.quantity||0);aggregate.set(key,item);}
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
   const bytes=makePdf(report,range);return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="rapport-ventes-'+range.type+'-'+range.value+'.pdf"',"Cache-Control":"no-store"}});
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
