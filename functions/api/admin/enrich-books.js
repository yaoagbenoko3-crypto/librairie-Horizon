import {requireAdmin} from "../../_lib/auth.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function similarity(a,b){
 const x=norm(a),y=norm(b);if(!x||!y)return 0;if(x===y)return 1;
 const A=new Set(x.split(" ")),B=new Set(y.split(" "));let common=0;for(const t of A)if(B.has(t))common++;
 const overlap=common/Math.max(A.size,B.size);
 return y.includes(x)||x.includes(y)?Math.max(.78,overlap):overlap;
}
function safeImage(v){if(typeof v!=="string")return "";try{const u=new URL(v);return u.protocol==="https:"?u.href:"";}catch{return "";}}
function plainDescription(v){return String(v||"").replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim().slice(0,1800);}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
 try{
  if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
  const body=await request.json().catch(()=>({})),limit=Math.min(8,Math.max(1,Number(body.limit)||8)),afterId=String(body.afterId||"").slice(0,100);
  const rows=await env.DB.prepare("SELECT id,title,author,category,description,cover_url FROM books WHERE is_active=1 AND (author IS NULL OR author='' OR category IS NULL OR category='' OR description IS NULL OR description='' OR cover_url IS NULL OR cover_url='') AND id>? ORDER BY id LIMIT ?").bind(afterId,limit).all();
  let enriched=0,unmatched=0,checked=0;const details=[];
  for(const book of rows.results||[]){
   checked++;
   try{
    const url="https://www.googleapis.com/books/v1/volumes?q="+encodeURIComponent('intitle:"'+book.title+'"')+"&maxResults=8&printType=books";
    const response=await fetch(url,{headers:{"Accept":"application/json"},cf:{cacheTtl:3600,cacheEverything:true}});
    if(!response.ok)throw new Error("Google Books indisponible");
    const data=await response.json(),items=Array.isArray(data.items)?data.items:[];
    let best=null,bestScore=0;
    for(const item of items){const info=item.volumeInfo||{},score=similarity(book.title,info.title);if(score>bestScore){bestScore=score;best={info};}}
    if(!best||bestScore<.72){unmatched++;details.push({title:book.title,status:"À vérifier"});continue;}
    const info=best.info,authors=Array.isArray(info.authors)?info.authors.join(", ").slice(0,200):"";
    const category=Array.isArray(info.categories)?info.categories[0]||"": "";
    const description=plainDescription(info.description);
    const images=info.imageLinks||{},cover=safeImage(images.thumbnail||images.smallThumbnail||images.small||"").replace(/^http:/,"https:");
    await env.DB.prepare("UPDATE books SET author=COALESCE(NULLIF(author,''),?),category=COALESCE(NULLIF(category,''),?),description=COALESCE(NULLIF(description,''),?),cover_url=COALESCE(NULLIF(cover_url,''),?),updated_at=CURRENT_TIMESTAMP WHERE id=?")
      .bind(authors||null,category||null,description||null,cover||null,book.id).run();
    enriched++;details.push({title:book.title,status:"Informations trouvées",cover:!!cover,author:!!authors,description:!!description});
   }catch{details.push({title:book.title,status:"Recherche à réessayer"});}
  }
  const remaining=await env.DB.prepare("SELECT COUNT(*) AS total FROM books WHERE is_active=1 AND (author IS NULL OR author='' OR category IS NULL OR category='' OR description IS NULL OR description='' OR cover_url IS NULL OR cover_url='')").first();
  return json({success:true,checked,enriched,unmatched,remaining:Number(remaining?.total||0),nextAfterId:(rows.results||[]).at(-1)?.id||afterId,hasMore:(rows.results||[]).length===limit,details});
 }catch{return json({success:false,message:"Enrichissement impossible. Réessaie dans quelques instants."},500);}
}
