export async function onRequestGet({ env, request }) {
  if (!env?.DB) {
    return Response.json(
      { success: false, message: "Base de données indisponible." },
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  const q = (url.searchParams.get("q") || "").trim().slice(0, 100);
  const availability = url.searchParams.get("availability");
  const clauses = ["is_active = 1"];
  const values = [];

  if (q) {
    clauses.push("(title LIKE ? OR author LIKE ? OR category LIKE ?)");
    const term = "%" + q.replace(/[\\%_]/g, "\\    const term="%" + q.replace(/[\\%_]/g, "\\    clauses.push("title LIKE ?");
    values.push("%" + q.replace(/[\\%_]/g, "\\$&") + "%");") + "%";values.push(term,term,term);") + "%";
    values.push(term,term,term);
  }

  if (availability === "available") {
    clauses.push("stock_quantity > 0");
    clauses.push("LOWER(stock_status) NOT LIKE '%rupture%'");
    clauses.push("LOWER(stock_status) NOT LIKE '%commande%'");
  } else if (availability === "order") {
    clauses.push("LOWER(stock_status) LIKE '%commande%'");
  } else if (availability === "out") {
    clauses.push("(stock_quantity <= 0 OR LOWER(stock_status) LIKE '%rupture%')");
  }

  try {
    const rows = await env.DB.prepare(
      `SELECT
        id,
        title,
        author,
        category,
        description,
        cover_url,
        price,
        price AS price_xof,
        stock_status,
        is_active,
        CASE
          WHEN stock_quantity <= 0 OR LOWER(stock_status) LIKE '%rupture%' THEN 'out'
          WHEN LOWER(stock_status) LIKE '%commande%' THEN 'order'
          ELSE 'available'
        END AS availability,
        created_at,
        updated_at
      FROM books
      WHERE ${clauses.join(" AND ")}
      ORDER BY title COLLATE NOCASE`
    ).bind(...values).all();

    return Response.json(
      { success: true, books: rows.results || [] },
      { headers: { "Cache-Control": "public, max-age=60" } }
    );
  } catch (error) {
    return Response.json(
      { success: false, message: "Impossible de charger le catalogue." },
      { status: 500 }
    );
  }
}
