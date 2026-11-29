import { requirePartner } from "../../_lib/partner-auth.js";
export async function onRequestGet({request,env}) {
  const partner=await requirePartner(request,env);
  return Response.json({success:!!partner,partner:partner?{firstName:partner.first_name,lastName:partner.last_name}:null},{headers:{"Cache-Control":"no-store"}});
}
