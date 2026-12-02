import {requireAdmin} from "../../_lib/auth.js";

const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

function similarity(a,b){
  const x=norm(a),y=norm(b);
  if(!x||!y)return 0;
  if(x===y)return 1;
  const A=new Set(x.split(" ")),B=new Set(y.split(" "));
  let common=0;
  for(const token of A)if(B.has(token))common++;
  const overlap=common/Math.max(A.size,B.size);
  return y.includes(x)||x.includes(y)?Math.max(.78,overlap):overlap;
}
function safeImage(value){
  if(typeof value!=="string")return "";
  try{const url=new URL(value);return url.protocol==="https:"?url.href:"";}catch{return "";}
}
function plainDescription(value){
  if(typeof value==="string")return value.replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim().slice(0,1800);
  if(value&&typeof value==="object"&&typeof value.value==="string")return plainDescription(value.value);
  return "";
}
function inferCategory(title,description=""){
  const t=norm(title+" "+description);
  const rules=[
    ["Finance et investissement",/argent|finance|invest|epargne|millionnaire|richesse|trading|trader|bitcoin|buffett|bourse|money|wealth|capital/],
    ["Entrepreneuriat et management",/entreprise|business|entrepreneur|leadership|manager|management|strategie|negociation|vendre|vente|sell|marketing|commercial|startup/],
    ["Développement personnel",/habitude|mindset|succes|reussir|confiance|objectif|discipline|motivation|potentiel|pensee|obstacle|effet cumule|developpement personnel/],
    ["Psychologie et relations humaines",/psycholog|emotion|stress|manipulation|comportement|relations|amis|communiquer|communication|parler|convaincre|persuasion|hypocrisie/],
    ["Littérature et romans",/roman|litterature|etranger|peste|petit prince|kunta|prince$|voyage|lumiere en nous|douleur intime/],
    ["Histoire et civilisation",/histoire|afrique noire|civilisation|precoloniale|gandhi|nation negre|coloniale/],
    ["Langues et apprentissage",/anglais|allemand|russe|english|vocabulary|grammaire|expressions|mots a connaitre|let.s go/],
    ["Éducation et parentalité",/eduquer|education|enfant|naissance|apprendre|enseignement|scolaire|pedagogie/],
    ["Spiritualité et religion",/spirit|foi|dieu|biblique|priere|delivrance|accords tolt|secret/],
    ["Cuisine et gastronomie",/cuisine|salades|larousse|recette|gastronomie|soleil/],
    ["Sciences et santé",/science|medecine|sante|guerison|blessures|intelligence emotionnelle/],
    ["Art et loisirs",/art de la guerre|chandeliers japonais|photographie|dessin|musique|sport/]
  ];
  for(const [category,re] of rules)if(re.test(t))return category;
  return "";
}
async function getJson(url){
  const response=await fetch(url,{headers:{"Accept":"application/json","User-Agent":"LibrairieHorizon/1.0 (catalogue enrichment)"}});
  if(!response.ok)throw new Error("HTTP "+response.status);
  return response.json();
}
async function findGoogle(title){
  const query=new URLSearchParams({q:'intitle:"'+title+'"',maxResults:"8",printType:"books"});
  const data=await getJson("https://www.googleapis.com/books/v1/volumes?"+query.toString());
  const items=Array.isArray(data.items)?data.items:[];
  let best=null,bestScore=0;
  for(const item of items){
    const info=item.volumeInfo||{};
    const score=similarity(title,info.title);
    if(score>bestScore){bestScore=score;best={info};}
  }
  if(!best||bestScore<.72)return null;
  const info=best.info,images=info.imageLinks||{};
  return {
    author:Array.isArray(info.authors)?info.authors.join(", ").slice(0,200):"",
    category:Array.isArray(info.categories)?String(info.categories[0]||"").slice(0,160):"",
    description:plainDescription(info.description),
    cover:safeImage(images.thumbnail||images.smallThumbnail||images.small||"").replace(/^http:/,"https:"),
    source:"Google Books"
  };
}
async function findOpenLibrary(title){
  const query=new URLSearchParams({title,limit:"8"});
  const data=await getJson("https://openlibrary.org/search.json?"+query.toString());
  const docs=Array.isArray(data.docs)?data.docs:[];
  let best=null,bestScore=0;
  for(const doc of docs){
    const score=similarity(title,doc.title);
    if(score>bestScore){bestScore=score;best=doc;}
  }
  if(!best||bestScore<.72)return null;
  let description=plainDescription(Array.isArray(best.first_sentence)?best.first_sentence[0]:best.first_sentence);
  if(!description&&typeof best.key==="string"&&best.key.startsWith("/works/")){
    try{
      const work=await getJson("https://openlibrary.org"+best.key+".json");
      description=plainDescription(work.description);
    }catch{}
  }
  const cover=best.cover_i?"https://covers.openlibrary.org/b/id/"+Number(best.cover_i)+"-L.jpg":"";
  return {
    author:Array.isArray(best.author_name)?best.author_name.join(", ").slice(0,200):"",
    category:Array.isArray(best.subject)?best.subject.slice(0,3).join(", ").slice(0,160):"",
    description,
    cover:safeImage(cover),
    source:"Open Library"
  };
}
export async function onRequestPost({request,env}){
  if(!env?.DB)return json({success:false,message:"Base de données indisponible."},503);
  try{
    if(!await requireAdmin(request,env))return json({success:false,message:"Authentification requise."},401);
    const body=await request.json().catch(()=>({}));
    const limit=Math.min(8,Math.max(1,Number(body.limit)||8));
    const afterId=String(body.afterId||"").slice(0,100);
    const includeComplete=body.includeComplete===true;
    const missing="(author IS NULL OR author='' OR category IS NULL OR category='' OR description IS NULL OR description='' OR cover_url IS NULL OR cover_url='')";
    const rows=await env.DB.prepare("SELECT id,title,author,category,description,cover_url FROM books WHERE is_active=1 AND "+(includeComplete?"1=1":missing)+" AND id>? ORDER BY id LIMIT ?").bind(afterId,limit).all();
    let enriched=0,unmatched=0,checked=0;
    const details=[];
    for(const book of rows.results||[]){
      checked++;
      try{
        let result=null,googleError="",openLibraryError="";
        try{result=await findGoogle(book.title);}catch(error){googleError=String(error?.message||"Erreur Google Books").slice(0,80);}
        if(!result){
          try{result=await findOpenLibrary(book.title);}catch(error){openLibraryError=String(error?.message||"Erreur Open Library").slice(0,80);}
        }
        const inferredCategory=result?.category||inferCategory(book.title,result?.description||"");
        if(!result&&!inferredCategory){
          unmatched++;
          const reason=googleError&&openLibraryError
            ? "Sources indisponibles ("+googleError+" / "+openLibraryError+")"
            : "Aucune correspondance suffisamment fiable";
          details.push({title:book.title,status:"À vérifier",reason});
          continue;
        }
        result=result||{};
        const changed=!!(result.author||inferredCategory||result.description||result.cover);
        await env.DB.prepare("UPDATE books SET author=COALESCE(NULLIF(author,''),?),category=COALESCE(NULLIF(category,''),?),description=COALESCE(NULLIF(description,''),?),cover_url=COALESCE(NULLIF(cover_url,''),?),updated_at=CURRENT_TIMESTAMP WHERE id=?")
          .bind(result.author||null,inferredCategory||null,result.description||null,result.cover||null,book.id).run();
        if(changed){
          enriched++;
          details.push({title:book.title,status:"Informations trouvées",source:result.source||"Catégorisation thématique",cover:!!result.cover,author:!!result.author,category:!!inferredCategory,description:!!result.description});
        }else{
          unmatched++;
          details.push({title:book.title,status:"À vérifier",reason:"La source ne fournit aucune donnée exploitable"});
        }
      }catch(error){
        unmatched++;
        details.push({title:book.title,status:"Erreur",reason:String(error?.message||"Erreur inconnue").slice(0,100)});
      }
    }
    const remaining=await env.DB.prepare("SELECT COUNT(*) AS total FROM books WHERE is_active=1 AND (author IS NULL OR author='' OR category IS NULL OR category='' OR description IS NULL OR description='' OR cover_url IS NULL OR cover_url='')").first();
    return json({
      success:true,checked,enriched,unmatched,remaining:Number(remaining?.total||0),
      nextAfterId:(rows.results||[]).at(-1)?.id||afterId,
      hasMore:(rows.results||[]).length===limit,\n      includeComplete,
      details
    });
  }catch(error){
    return json({success:false,message:"Enrichissement impossible : "+String(error?.message||"erreur inconnue").slice(0,140)},500);
  }
}
