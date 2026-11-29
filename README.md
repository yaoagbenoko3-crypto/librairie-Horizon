# Librairie Horizon

Site vitrine et API Cloudflare Pages Functions avec D1.

## Déploiement Cloudflare
- Branche de production : `principal`
- Répertoire de sortie Pages : `.`
- Binding D1 requis : `DB`, base `librairie-horizon`
- Le fichier `wrangler.toml` déclare le binding D1.

## Initialiser D1 (une seule fois)
Après connexion Wrangler à Cloudflare :
```sh
npx wrangler d1 migrations apply librairie-horizon --remote
npx wrangler d1 execute librairie-horizon --remote --file=seeds/0001_catalogue.sql
```

## Créer le premier administrateur
1. Après migration, créer un secret Pages nommé `ADMIN_SETUP_TOKEN` avec une valeur longue et aléatoire.
2. Appeler une seule fois `POST /api/admin/bootstrap` avec `Authorization: Bearer <secret>` et JSON `{"email":"admin@exemple.com","password":"Une phrase secrète longue!"}` (14 caractères minimum).
3. Supprimer immédiatement le secret `ADMIN_SETUP_TOKEN`.
4. Se connecter via `POST /api/auth/login`; la session utilise un cookie HttpOnly.

## API
- `GET /api/books` : catalogue public.
- `POST /api/orders` : demande de commande, sans paiement.
- `POST /api/partner-applications` : candidature partenaire sans pièce d'identité.
- `POST /api/auth/login` et `POST /api/auth/logout`.
- `POST /api/admin/bootstrap` : initialisation unique.
- `GET /api/admin/summary` : résumé protégé.

## Limites de sécurité et fonctions non activées
Aucune pièce d'identité ni coordonnée bancaire n'est collectée par le formulaire. Ne pas activer la collecte d'identité sans stockage privé, contrôle d'accès, politique de conservation et audit. Les demandes ne sont pas des commandes payées/confirmées. Les commissions et paiements ne sont pas encore calculés ni exécutés automatiquement. L'administration actuelle expose uniquement un résumé protégé; les opérations de gestion doivent encore être développées.
