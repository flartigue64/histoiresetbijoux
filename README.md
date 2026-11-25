# Judit création

Boutique en ligne de bijoux et couronnes de fleurs faits main (Pau).
Site statique publié avec GitLab Pages, données dans Supabase, paiement par Stripe Checkout.

## Structure

| Chemin | Rôle |
|---|---|
| `*.html` | Pages du site (accueil, boutique, fiche produit, panier, contact, CGV, mentions légales, admin) |
| `assets/css/` | Feuille de style |
| `assets/js/produits.js` | Client Supabase (clé **publique**) + chargement du catalogue |
| `assets/js/main.js` | Panier, cartes produits, boutique, contact, échappement HTML |
| `assets/js/panier.js` | Panier et parcours de paiement Stripe |
| `assets/js/admin.js` | Espace de gestion (produits, commandes, messages) |
| `supabase/functions/` | Fonctions Edge : `creer-paiement`, `verifier-paiement`, `stripe-webhook` |
| `supabase/migrations/` | Historique des changements de la base |
| `assets/doc/` | Guides internes (non publiés sur le site) |

Seuls les fichiers HTML, `assets/css` et `assets/js` sont publiés (voir `.gitlab-ci.yml`).

## Sécurité — règles à respecter

- Ne jamais mettre de clé secrète dans le site (clé `service_role` Supabase, `sk_...` Stripe) :
  elles vont uniquement dans **Supabase > Edge Functions > Secrets**.
- Les visiteurs peuvent seulement : lire les produits, envoyer un message de contact.
  Les commandes sont créées uniquement par la fonction `creer-paiement`.
- Les comptes admin sont ceux listés dans la table `admins` (lecture/écriture des produits,
  lecture des commandes et messages).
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

Voir `assets/doc/GUIDE-STRIPE.md` pour le paiement et `assets/doc/GUIDE-GIT.md` pour la publication.
