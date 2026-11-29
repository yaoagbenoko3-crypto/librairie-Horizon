export async function onRequestGet({ env, request }) {
  if (!env?.DB) return Response.json({ success:false, message:"Base de données indisponible." }, { status:503 });
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0,100);
  const availability = url.searchParams.get("availability");
  const clauses = ["active = 1"];
  const values = [];
  if (q) { clauses.push("title LIKE ?"); values.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%"); }
  if (["available","order","out"].includes(availability)) { clauses.push("availability = ?"); values.push(availability); }
  try {
    const rows = await env.DB.prepare(
      "SELECT id, title, availability, price_xof, description FROM books WHERE " + clauses.join(" AND ") + " ORDER BY title COLLATE NOCASE"
    ).bind(...values).all();
    return Response.json({ success:true, books:rows.results || [] }, { headers:{ "Cache-Control":"public, max-age=60" } });
  } catch {
    return Response.json({ success:false, message:"Impossible de charger le catalogue." }, { status:500 });
  }
}
