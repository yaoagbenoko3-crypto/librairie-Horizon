const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function onRequestGet({env}) {
  if (!env?.DB) return json({success:false,message:"Base de données indisponible."},503);
  try {
    const row=await env.DB.prepare("SELECT setting_value FROM site_settings WHERE setting_key=?").bind("promoter_profile").first();
    let profile={};
    if(row?.setting_value) {
      try { profile=JSON.parse(row.setting_value); } catch {}
    }
    return json({success:true,profile:{
      name:String(profile.name||"").slice(0,120),
      title:String(profile.title||"Promotrice de Librairie Horizon").slice(0,160),
      photo:typeof profile.photo==="string" ? profile.photo : ""
    }});
  } catch {
    return json({success:false,message:"Lecture de la présentation impossible."},500);
  }
}
