export async function ensureShippingSchema(db){
 await db.prepare("CREATE TABLE IF NOT EXISTS shipping_rates (id TEXT PRIMARY KEY, country TEXT NOT NULL, city TEXT NOT NULL DEFAULT '*', neighborhood TEXT NOT NULL DEFAULT '*', delivery_type TEXT NOT NULL CHECK(delivery_type IN ('local','national','international')), fee_xof INTEGER NOT NULL CHECK(fee_xof>=0), active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(country,city,neighborhood,delivery_type))").run();
 const info=await db.prepare("PRAGMA table_info(orders)").all(),cols=new Set((info.results||[]).map(x=>x.name));
 const fields={delivery_method:"TEXT",delivery_city:"TEXT",delivery_neighborhood:"TEXT",delivery_latitude:"REAL",delivery_longitude:"REAL",shipping_fee:"INTEGER NOT NULL DEFAULT 0",subtotal_amount:"REAL",shipping_rate_id:"TEXT",tracking_number:"TEXT",shipping_carrier:"TEXT",delivery_notes:"TEXT"};
 for(const [name,type] of Object.entries(fields))if(!cols.has(name))await db.prepare("ALTER TABLE orders ADD COLUMN "+name+" "+type).run();
}
const norm=v=>String(v??"").trim().slice(0,120);
export async function getShippingQuote(db,{country,city,neighborhood="",method="home"}){
 if(method==="pickup")return {success:true,method,fee:0,rateId:null,configured:true,description:"Retrait gratuit à la boutique — Léo 2000, Lomé."};
 const c=norm(country),town=norm(city),area=norm(neighborhood);
 if(!c||!town)return {success:false,configured:false,message:"Indiquez le pays et la ville pour calculer les frais."};
 const isTogo=/^(togo|tg)$/i.test(c),isLome=isTogo&&/^(lom[eé]|lome)$/i.test(town);
 const type=!isTogo?"international":isLome?"local":"national";
 const row=await db.prepare("SELECT id,fee_xof,country,city,neighborhood,delivery_type FROM shipping_rates WHERE active=1 AND lower(country)=lower(?) AND delivery_type=? AND (city='*' OR lower(city)=lower(?)) AND (neighborhood='*' OR lower(neighborhood)=lower(?)) ORDER BY CASE WHEN neighborhood!='*' THEN 0 ELSE 1 END,CASE WHEN city!='*' THEN 0 ELSE 1 END LIMIT 1").bind(c,type,town,area).first();
 if(!row)return {success:false,configured:false,type,message:"Les frais de livraison pour cette destination ne sont pas encore configurés. Contactez la librairie pour obtenir un devis."};
 return {success:true,method,fee:Number(row.fee_xof),rateId:row.id,configured:true,type,description:type==="local"?"Livraison à domicile à Lomé":type==="national"?"Expédition vers une autre ville du Togo":"Expédition internationale"};
}
