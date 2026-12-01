export async function onRequestGet({ env }) {
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  };

  if (!env?.DB) {
    return Response.json(
      {
        success: false,
        message: "La liaison D1 « DB » n'est pas configurée sur cet environnement."
      },
      { status: 503, headers }
    );
  }

  try {
    await env.DB.prepare("SELECT 1 AS ok").first();

    return Response.json(
      {
        success: true,
        message: "API Librairie Horizon opérationnelle. Connexion D1 vérifiée."
      },
      { status: 200, headers }
    );
  } catch {
    return Response.json(
      {
        success: false,
        message: "La liaison DB existe, mais la requête de vérification D1 a échoué."
      },
      { status: 503, headers }
    );
  }
}
