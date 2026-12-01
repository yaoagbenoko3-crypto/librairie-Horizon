export async function onRequestGet({env,request}){
 if(!env?.DB)return Response.json({success:false,message:"Base de données indisponible."},{status:503});
 const url=new URL(request.url),q=(url.searchParams.get("q")||"").trim().slice(0,100),availability=url.searchParams.get("availability");
 const clauses=["is_active=1"],values=[];
 if(q){const escaped=q.replace(/[\\%_]/g,"\\$&"),term="%"+escaped+"%";clauses.push("(title LIKE ? OR author LIKE ? OR category LIKE ?)");values.push(term,term,term);}
 if(availability==="available"){clauses.push("stock_quantity>0");clauses.push("stock_status='En stock'");}
 else if(availability==="order")clauses.push("stock_status='En commande'");
 else if(availability==="out")clauses.push("(stock_quantity<=0 OR stock_status='Épuisé')");
 try{
  const rows=await env.DB.prepare("SELECT id,title,author,category,description,cover_url,price,price AS price_xof,stock_status,is_active,CASE WHEN stock_quantity<=0 OR stock_status='Épuisé' THEN 'out' WHEN stock_status='En commande' THEN 'order' ELSE 'available' END AS availability,created_at,updated_at FROM books WHERE "+clauses.join(" AND ")+" ORDER BY title COLLATE NOCASE").bind(...values).all();
  return Response.json({success:true,books:rows.results||[]},{headers:{"Cache-Control":"public, max-age=60"}});
 }catch{return Response.json({success:false,message:"Impossible de charger le catalogue."},{status:500});}
}