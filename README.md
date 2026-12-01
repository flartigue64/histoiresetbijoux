# Histoire et bijoux

Boutique en ligne de bijoux et couronnes de fleurs faits main (Pau).
Site statique publié avec GitHub Pages (https://flartigue64.github.io/histoiresetbijoux/), données dans Supabase, paiement par Stripe Checkout.

## Structure

| Chemin | Rôle |
|---|---|
| `*.html` | Pages du site (accueil, boutique, fiche produit, panier, avis, contact, CGV, mentions légales, 404, admin) |
| `assets/css/` | Feuille de style (contrastes vérifiés WCAG AA) |
| `assets/js/produits.js` | Client Supabase (clé **publique**) + chargement du catalogue |
| `assets/js/main.js` | Panier, cartes produits, recherche/tri, contact, statistiques anonymes, échappement HTML |
| `assets/js/produit-detail.js` | Fiche produit, stock, avis, référencement (données structurées Google) |
| `assets/js/panier.js` | Panier et parcours de paiement Stripe |
| `assets/js/avis.js` | Dépôt d'un avis via le lien personnel de la cliente |
| `assets/js/admin.js` | Espace de gestion : produits, stock, commandes, avis, messages, visites, sauvegardes |
| `.github/workflows/pages.yml` | Publication automatique sur GitHub Pages (à chaque push sur `main` + chaque nuit) |
| `scripts/build-site.mjs` | Prépare `public/` : copie du site, `sitemap.xml`, `robots.txt`, page 404 |
| `supabase/functions/` | Fonctions Edge : `creer-paiement`, `verifier-paiement`, `stripe-webhook` |
| `supabase/migrations/` | Historique des changements de la base |
| `assets/doc/` | Guides internes (non publiés sur le site) |

Seuls les pages HTML, `assets/css`, `assets/js`, `sitemap.xml` et `robots.txt` sont publiés.

## Fonctionnement

- **Stock** : champ « Stock » dans l'admin (vide = réalisé à la commande). Il diminue
  automatiquement quand une commande est payée ; à 0 la pièce est « Épuisé ».
- **Commandes** : dans l'admin, passer une commande à « Préparée » puis « Expédiée » (transporteur
  + numéro de suivi), puis « Prévenir la cliente par e-mail » : l'e-mail contient le suivi et le lien d'avis.
- **Avis** : la cliente note ses pièces via son lien personnel ; l'avis apparaît après « Publier » dans l'admin.
- **Factures** : Stripe génère une facture PDF pour chaque paiement.
- **Statistiques** : pages vues, pièces les plus consultées et provenance, sans cookie ni adresse IP.
- **Sauvegardes** : boutons d'export CSV dans l'admin ; les commandes abandonnées (non payées)
  et les statistiques de plus de 13 mois sont supprimées automatiquement chaque nuit.

## Sécurité — règles à respecter

- Ne jamais mettre de clé secrète dans le site (clé `service_role` Supabase, `sk_...` Stripe) :
  elles vont uniquement dans **Supabase > Edge Functions > Secrets**.
- Les visiteurs peuvent seulement : lire les produits et les avis publiés, envoyer un message de
  contact, déposer un avis avec un lien valide. Les commandes sont créées uniquement par `creer-paiement`.
- Les comptes admin sont ceux listés dans la table `admins`. Un admin ne peut pas modifier les
  montants ni les informations de paiement d'une commande (protégé par la base).
- Toute donnée affichée dans une page doit passer par `echapperHTML()` ou `textContent`.
- Les bibliothèques externes sont épinglées sur une version précise avec un hash `integrity`.
  Pour les mettre à jour, changer la version **et** recalculer le hash :
  `curl -s URL | openssl dgst -sha384 -binary | openssl base64 -A`.

## Réglages à faire dans les tableaux de bord (hors code)

- **Supabase > Authentication > Sign In / Providers** : désactiver « Allow new users to sign up »
  (seuls les admins ont besoin d'un compte).
- **Supabase > Authentication > Passwords** : activer la protection contre les mots de passe divulgués.
- **EmailJS > Account > Security** : limiter les origines autorisées à l'adresse du site.
- **Supabase > Edge Functions > Secrets** : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL`.
- **Stripe > Paramètres > E-mails clients** : activer l'envoi des reçus (la facture PDF y est jointe).
- **GitHub > Settings > Pages** : « Source » = **GitHub Actions** (une seule fois). Le site est ensuite
  republié à chaque push sur `main` et chaque nuit (nouveaux produits dans le plan du site).
- **Google Search Console** : ajouter le site, déposer le fichier de vérification `googleXXXX.html`
  à la racine du dépôt (il sera publié automatiquement), puis soumettre `sitemap.xml`.

Voir `assets/doc/GUIDE-STRIPE.md` pour le paiement et `assets/doc/GUIDE-GIT.md` pour la publication.
