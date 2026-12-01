const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
export async function onRequestGet({request,env,params}){
 if(!env?.DB)return json({success:false,message:"Catalogue indisponible."},503);
 const id=String(params.id||"").slice(0,80),url=new URL(request.url),ref=String(url.searchParams.get("ref")||"").trim().toUpperCase();
 try{
  const book=await env.DB.prepare("SELECT id,title,author,category,description,cover_url,price,stock_status,stock_quantity FROM books WHERE id=? AND is_active=1").bind(id).first();
  if(!book)return new Response("Livre introuvable",{status:404,headers:{"Content-Type":"text/plain; charset=utf-8"}});
  let code="";
  if(/^[A-Z0-9_-]{3,40}$/.test(ref)){
   const partner=await env.DB.prepare("SELECT referral_code FROM partners WHERE referral_code=? AND status='Approuvé'").bind(ref).first();
   if(partner)code=partner.referral_code;
  }
  const base=url.origin,canonical=base+"/share/"+encodeURIComponent(id)+(code?"?ref="+encodeURIComponent(code):"");
  const rawCover=String(book.cover_url||"").trim();const cover=rawCover?(rawCover.startsWith("https://")||rawCover.startsWith("http://")?rawCover:base+(rawCover.startsWith("/")?rawCover:"/"+rawCover)):base+"/icons/icon.svg";
  const desc=String(book.description||("Découvrez "+book.title+" chez Librairie Horizon.")).replace(/\s+/g," ").slice(0,500);
  const text=esc(desc),title=esc(book.title+" | Librairie Horizon"),image=esc(cover),link=esc(canonical);
  const safeTitle=esc(book.title),author=esc(book.author||""),price=Number(book.price||0);
  const pageHtml="<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>"+title+"</title><meta name=\"description\" content=\""+text+"\"><link rel=\"canonical\" href=\""+link+"\"><meta property=\"og:type\" content=\"product\"><meta property=\"og:site_name\" content=\"Librairie Horizon\"><meta property=\"og:title\" content=\""+title+"\"><meta property=\"og:description\" content=\""+text+"\"><meta property=\"og:image\" content=\""+image+"\"><meta property=\"og:image:alt\" content=\"Couverture de "+safeTitle+"\"><meta property=\"og:url\" content=\""+link+"\"><meta name=\"twitter:card\" content=\"summary_large_image\"><meta name=\"twitter:title\" content=\""+title+"\"><meta name=\"twitter:description\" content=\""+text+"\"><meta name=\"twitter:image\" content=\""+image+"\"><style>body{font-family:Arial,sans-serif;background:#f5f6fa;color:#1d2940;margin:0}.wrap{max-width:760px;margin:35px auto;padding:20px}.card{background:white;border-radius:16px;padding:24px;box-shadow:0 8px 28px #0d1b3e15}img{width:100%;max-height:460px;object-fit:contain;background:#f1f3f7;border-radius:10px}h1{color:#0d1b3e}.muted{color:#65718a}.btn{display:inline-block;background:#0d1b3e;color:white;text-decoration:none;padding:14px 20px;border-radius:9px;font-weight:bold}</style></head><body><main class=\"wrap\"><article class=\"card\"><p class=\"muted\">LIBRAIRIE HORIZON</p><img src=\""+image+"\" alt=\"Couverture de "+safeTitle+"\"><h1>"+safeTitle+"</h1><p class=\"muted\">"+author+(book.category?" · "+esc(book.category):"")+"</p><p>"+text+"</p>"+(price>0?"<p><strong>"+price.toLocaleString("fr-FR")+" FCFA</strong></p>":"")+"<a class=\"btn\" href=\""+base+"/?"+(code?"ref="+encodeURIComponent(code)+"&":"")+"fromShare=1#catalogue\">Voir la librairie et commander</a></article></main><script>location.replace("+JSON.stringify(base+"/?"+(code?"ref="+encodeURIComponent(code)+"&":"")+"fromShare=1#catalogue")+");</script></body></html>";
  return new Response(pageHtml,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"public, max-age=300","X-Content-Type-Options":"nosniff"}});
 }catch(e){return json({success:false,message:"Impossible de préparer la page de partage."},500);}
}
