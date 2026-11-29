# Librairie Horizon

Site de vente et de présentation de livres, API Cloudflare Pages Functions et base Cloudflare D1.

## Architecture
- Site public : `index.html` (catalogue synchronisé avec D1, demandes de commande, attribution par code partenaire).
- Administration : `/admin.html` (connexion sécurisée, catalogue, candidatures, commandes et commissions).
- Espace partenaire : `/partenaire.html` (activation du compte, connexion, lien personnel, tableau de bord et historique).
- API : `functions/api/`.
- Base : binding Cloudflare D1 nommé `DB`.
- Branche de production prévue : `principal`.

## Mise en service D1
Le binding `DB` et son identifiant sont déclarés dans `wrangler.toml`.
Appliquer les migrations dans l'ordre, puis importer le catalogue :
```sh
npx wrangler d1 migrations apply librairie-horizon --remote
npx wrangler d1 execute librairie-horizon --remote --file=seeds/0001_catalogue.sql
``
La migration `0002_partner_accounts.sql` ajoute les comptes et sessions partenaires. Si la migration 0001 a déjà été appliquée, exécuter la migration 0002 avant d'utiliser le nouvel espace partenaire.

## Premier administrateur
1. Définir temporairement un secret Cloudflare Pages nommé `ADMIN_SETUP_TOKEN` avec une valeur aléatoire longue.
2. Appeler une seule fois `POST /api/admin/bootstrap`, avec `Authorization: Bearer <secret>` et JSON `{"email":"administrateur@exemple.com","password":"Une phrase secrète longue!"}` (14 caractères minimum).
3. Supprimer immédiatement le secret `ADMIN_SETUP_TOKEN`.
4. Se connecter sur `/admin.html`.

## Parcours partenaire
1. Le candidat envoie sa candidature depuis la page d'accueil avec une adresse e-mail valide.
2. L'administrateur examine la demande dans `/admin.html`.
3. Lorsqu'il valide, un code d'activation aléatoire à usage unique et valable 24 heures est affiché une seule fois. Le transmettre au candidat par un canal privé.
4. Le candidat ouvre `/partenaire.html`, saisit le code et crée un mot de passe d'au moins 14 caractères.
5. Il se connecte et retrouve son code de recommandation et son tableau de bord.

Ne jamais publier le code d'activation. Les pièces d'identité et coordonnées de paiement ne sont pas collectées dans cette version.

## Commandes et commissions
- Les demandes de commande sont enregistrées comme demandes non payées.
- L'administrateur confirme, marque payée ou annule une demande.
- Lorsqu'une commande référencée est marquée payée, la commission est créée à 10 % du prix enregistré dans D1 multiplié par la quantité.
- Les commissions restent soumises à vérification et approbation administrative. L'annulation d'une commande annule les commissions encore en attente ou approuvées.
- Aucun paiement automatique n'est configuré. Le statut « payé » d'une commission est une opération administrative et doit correspondre à un versement réellement effectué.

## API principales
- `GET /api/books`, `POST /api/orders`, `POST /api/partner-applications`.
- `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/admin/bootstrap`.
- `GET /api/admin/summary`, gestion admin de `books`, `applications`, `orders`, `commissions`.
- `POST /api/partner/setup`, `POST /api/partner/login`, `POST /api/partner/logout`, `GET /api/partner/dashboard`.

## Vérifications avant ouverture au public
- Appliquer toutes les migrations D1 sur l'environnement de production.
- Vérifier les variables et bindings Cloudflare Pages.
- Définir les prix des livres depuis l'administration avant de calculer des commissions.
- Tester un parcours complet avec une commande fictive et un compte partenaire de test.
- Prévoir une politique de confidentialité, une durée de conservation des données et un processus de versement vérifiable.
