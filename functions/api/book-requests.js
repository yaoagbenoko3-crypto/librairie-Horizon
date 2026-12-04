import {consumeRateLimit} from "../_lib/rate-limit.js";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const clean=(v,max=240)=>String(v??"").trim().replace(/[<>]/g,"").slice(0,max);
const emailOk=v=>!v||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
async function ensureTable(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS book_requests (id TEXT PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL, phone TEXT NOT NULL, whatsapp TEXT, email TEXT, book_title TEXT NOT NULL, author TEXT NOT NULL, details TEXT, library_subscription TEXT NOT NULL CHECK(library_subscription IN ('Oui','Non')), status TEXT NOT NULL DEFAULT 'Nouvelle', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT)").run();
}
export async function onRequestPost({request,env}){
 if(!env?.DB)return json({success:false,message:"Service momentanément indisponible."},503);
 let b;try{b=await request.json();}catch{return json({success:false,message:"Données invalides."},400);}
 const firstName=clean(b.firstName,80),lastName=clean(b.lastName,80),phone=clean(b.phone,30),whatsapp=clean(b.whatsapp,30),email=clean(b.email,254),bookTitle=clean(b.bookTitle,180),author=clean(b.author,140),details=clean(b.details,1500),subscription=String(b.librarySubscription||"");
 if(!firstName||!lastName||!phone||!bookTitle||!author||!["Oui","Non"].includes(subscription))return json({success:false,message:"Veuillez remplir tous les champs obligatoires."},400);
 if(!emailOk(email))return json({success:false,message:"L'adresse e-mail n'est pas valide."},400);
 if(!email&&!phone)return json({success:false,message:"Indiquez un moyen de contact."},400);
 const ip=request.headers.get("CF-Connecting-IP")||"unknown";
 try{
  const limit=await consumeRateLimit(env.DB,"book-request",ip,5,3600);
  if(!limit.allowed)return json({success:false,message:"Vous avez envoyé plusieurs demandes. Réessayez dans une heure."},429);
  await ensureTable(env.DB);
  const id=crypto.randomUUID();
  await env.DB.prepare("INSERT INTO book_requests(id,first_name,last_name,phone,whatsapp,email,book_title,author,details,library_subscription) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,firstName,lastName,phone,whatsapp||null,email||null,bookTitle,author,details||null,subscription).run();
  return json({success:true,message:"Votre demande a bien été enregistrée. Notre équipe vous recontactera après étude de votre recherche.",requestId:id},201);
 }catch{return json({success:false,message:"Votre demande n'a pas pu être enregistrée. Réessayez plus tard."},500);}
}
