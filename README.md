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
| `supabase/functions/` | Fonctions Edge : `creer-paiement`, `verifier-paiement`, `stripe-webhook`, `rembourser-commande`, `publier-site`, `notifier-message`, `gerer-coupons`, `newsletter-mensuelle` |
| `supabase/migrations/` | Historique des changements de la base |
| `assets/doc/` | Guides internes (non publiés sur le site) |

Seuls les pages HTML, `assets/css`, `assets/js`, `sitemap.xml` et `robots.txt` sont publiés.

## Fonctionnement

- **Stock** : champ « Stock » dans l'admin (vide = réalisé à la commande). Il diminue
  automatiquement quand une commande est payée ; à 0 la pièce est « Épuisé ».
- **Réservation** : pendant le paiement (30 minutes), les pièces du panier sont réservées : deux
  clientes ne peuvent pas payer la même dernière pièce. Si cela arrive malgré tout (paiement très
  tardif), la commande est marquée ⚠ « Stock insuffisant » dans l'admin.
- **Livraison et catégories** : frais, seuil de livraison offerte et remise en main propre se règlent
  dans la carte « Livraison » de l'admin (tables `reglages_boutique`), les catégories dans la carte
  « Catégories » (table `categories`). Le panier et le paiement lisent les mêmes réglages.
- **Identifiant web** : le slug d'un produit ne peut plus être modifié après sa création (il relie la
  pièce aux commandes, aux avis et aux liens déjà partagés).
- **Messages** : chaque message du formulaire de contact est envoyé par e-mail à `EMAIL_ATELIER`
  (fonction `notifier-message`) ; « Répondre » répond directement à la personne.
- **Commandes** : dans l'admin, passer une commande à « Préparée » puis « Expédiée » (transporteur
  + numéro de suivi), puis « Prévenir la cliente par e-mail » : l'e-mail contient le suivi et le lien d'avis.
- **Publication** : les pages fixes `produit-….html` et `sitemap.xml` (lues par Google et les aperçus
  de partage) sont republiées automatiquement environ 10 minutes après la dernière modification d'un
  produit ou d'une catégorie (table `publication_site`, tâche `publication-automatique`, fonction
  `publier-site` qui lance le workflow GitHub « Publier le site »), chaque nuit, et à la demande avec le
  bouton « Publier les changements » de l'admin.
- **Remboursements** : bouton « Annuler et rembourser » dans la commande (fonction
  `rembourser-commande`), ou remboursement fait directement dans Stripe (événement `charge.refunded`
  reçu par `stripe-webhook`). Remboursement complet : statut « Remboursée », e-mail à la cliente, et
  pièces remises en vente si la commande n'était pas expédiée (sinon bouton « Remettre en stock » à
  réception du retour). Remboursement partiel : montant affiché, statut inchangé, e-mail à la cliente.
  Les commandes remboursées ne sont jamais supprimées (comptabilité).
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
- **EmailJS > Account > Security** : cocher « Use Private Key » (les e-mails partent uniquement du
  serveur, le site n'envoie plus rien lui-même) et limiter les origines autorisées à l'adresse du site.
- **Supabase > Edge Functions > Secrets** : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL`,
  `EMAILJS_PRIVATE_KEY` (envoi des e-mails par le serveur), `EMAIL_ATELIER` (adresse qui reçoit
  les commandes et les alertes de nouveaux messages) et `GITHUB_TOKEN_PUBLICATION`.
- **Stripe > Développeurs > Webhooks** (à faire en mode test ET en mode réel) : adresse
  `https://ylqfehmmqsvmidycttfj.supabase.co/functions/v1/stripe-webhook`, événements
  `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `checkout.session.expired` et `charge.refunded` ; sa clé de signature (`whsec_...`) va dans
  le secret `STRIPE_WEBHOOK_SECRET`.
- **Stripe > Paramètres > E-mails clients** : activer l'envoi des reçus (la facture PDF y est jointe).
- **Clé GitHub de publication** : GitHub > Settings > Developer settings > Fine-grained tokens, limitée
  au dépôt `histoiresetbijoux`, permission « Actions : Read and write », dans le secret Supabase
  `GITHUB_TOKEN_PUBLICATION`. Elle expire (1 an) : l'admin affiche « clé GitHub expirée » ; en créer une
  nouvelle et remplacer le secret.
- **GitHub > Settings > Pages** : « Source » = **GitHub Actions** (une seule fois). Le site est ensuite
  republié à chaque push sur `main` et chaque nuit (nouveaux produits dans le plan du site).
- **Google Search Console** : ajouter le site, déposer le fichier de vérification `googleXXXX.html`
  à la racine du dépôt (il sera publié automatiquement), puis soumettre `sitemap.xml`.

Voir `assets/doc/GUIDE-STRIPE.md` pour le paiement et `assets/doc/GUIDE-GIT.md` pour la publication.
