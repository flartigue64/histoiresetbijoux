# Guide Stripe (mode test) — Histoire et bijoux

## Comment ça marche

1. La cliente accepte les CGV et clique sur **Commander avec obligation de paiement**. Le navigateur envoie seulement ses coordonnées et la liste `slug + quantité` à la fonction Supabase `creer-paiement`.
2. `creer-paiement` lit **les vrais prix dans la base**, enregistre elle-même la commande (`en_attente`) et ses lignes, crée la session Stripe et renvoie l'adresse de la page de paiement. Le navigateur n'a **aucun droit d'écriture** sur les tables `commandes` et `commande_lignes`.

> Le code source des 3 fonctions est dans `supabase/functions/` et la migration de sécurité dans `supabase/migrations/`.
3. La cliente paie sur la page **hébergée par Stripe** (carte, 3D Secure géré par Stripe). Vos fichiers ne voient jamais de numéro de carte.
4. Au retour sur `panier.html`, la fonction `verifier-paiement` **interroge Stripe** : seulement si le paiement est réellement encaissé, la commande passe en `payee`, les e-mails partent et le panier est vidé.
5. En parallèle, Stripe appelle `stripe-webhook`, qui marque la commande `payee` même si la cliente ferme son navigateur avant le retour.

## Étape 1 — Compte Stripe en mode test

1. Créez un compte sur https://dashboard.stripe.com (gratuit).
2. Activez le **mode test** (interrupteur « Mode test » / « Sandbox » en haut du tableau de bord). Tant qu'il est actif, aucun vrai paiement n'est possible.
3. Allez dans **Développeurs > Clés API** et copiez la **clé secrète** : `sk_test_...` (cliquez sur « Révéler »).
4. Ne mettez **jamais** cette clé dans un fichier du site (`.js`, `.html`). Elle ne va que dans les secrets Supabase (étape 3).

## Étape 2 — Base de données

1. Supabase > **SQL Editor** : si ce n'est pas déjà fait, supprimez l'ancien trigger :
   ```sql
   drop trigger if exists trigger_retirer_produit_vendu on commande_lignes;
   ```
2. Ouvrez `supabase/sql/01-stripe.sql`, collez-le dans le SQL Editor et cliquez sur **Run**.
   Il ajoute le statut de paiement sur les commandes et empêche tout visiteur de créer une commande déjà « payée ».

## Étape 3 — Secrets et fonctions Supabase

### Les secrets (Supabase > Edge Functions > Secrets)

| Nom | Valeur |
|---|---|
| `STRIPE_SECRET_KEY` | votre clé `sk_test_...` |
| `SITE_URL` | l'adresse de votre site, sans `/` final (ex. `https://judit-creation.fr`) |
| `STRIPE_WEBHOOK_SECRET` | à ajouter à l'étape 4 (`whsec_...`) |

Pour tester sur votre ordinateur, `SITE_URL` peut valoir `http://localhost:5500` (ou le port de votre serveur local). Le site doit être servi en `http://`, pas ouvert en double-clic (`file://`), sinon le retour depuis Stripe ne fonctionnera pas.

### Les 3 fonctions

**Avec le terminal (Supabase CLI), depuis le dossier de ce projet :**

```bash
supabase login
supabase link --project-ref VOTRE_REF_PROJET
supabase functions deploy creer-paiement
supabase functions deploy verifier-paiement
supabase functions deploy stripe-webhook --no-verify-jwt
```

**Sans terminal (tableau de bord Supabase) :** Edge Functions > **Deploy a new function** > collez le contenu de chaque `index.ts` en les nommant exactement `creer-paiement`, `verifier-paiement`, `stripe-webhook`. Pour `stripe-webhook`, **désactivez « Verify JWT »** (c'est Stripe qui l'appelle, pas votre site).

## Étape 4 — Webhook Stripe

1. Stripe > **Développeurs > Webhooks > Ajouter un endpoint**.
2. URL : `https://VOTRE_REF_PROJET.supabase.co/functions/v1/stripe-webhook`
3. Événements à écouter :
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.expired`
4. Après création, copiez la **clé de signature** `whsec_...` et ajoutez-la dans les secrets Supabase sous le nom `STRIPE_WEBHOOK_SECRET`.

## Étape 5 — Le site

1. Remplacez `panier.html` et `panier.js` par les nouveaux fichiers (dossier `site/`).
2. Vous pouvez supprimer `paiement-test.js` : il n'est plus utilisé.

## Étape 6 — Tester

Cartes de test Stripe (date d'expiration future quelconque, CVC quelconque, code postal quelconque) :

| Carte | Résultat |
|---|---|
| `4242 4242 4242 4242` | Paiement réussi |
| `4000 0025 0000 3155` | Paiement réussi après authentification 3D Secure |
| `4000 0027 6000 3184` | 3D Secure obligatoire (vous pouvez « Échouer » ou « Valider » dans la fenêtre de test) |
| `4000 0000 0000 0002` | Carte refusée |
| `4000 0000 0000 9995` | Refusée : fonds insuffisants |

### Scénarios

**A. Paiement réussi** (`4242…`)
- Attendu : retour sur `panier.html`, message « Merci pour votre commande », deux e-mails reçus, panier vide.
- Supabase, table `commandes` : `statut = payee`, `paye_le` rempli, `stripe_session_id` rempli, produit toujours présent dans `produits`.
- Stripe > Paiements (mode test) : le paiement apparaît.

**B. Carte refusée** (`4000 0000 0000 0002`)
- Attendu : Stripe affiche le refus et laisse réessayer. **Aucun e-mail** n'est envoyé. La commande reste `en_attente`.

**C. 3D Secure** (`4000 0025 0000 3155`)
- Attendu : une fenêtre d'authentification de test s'ouvre. Valider = paiement réussi. Échouer = paiement non abouti, aucun e-mail.

**D. Annulation**
- Sur la page Stripe, cliquez sur la flèche de retour : retour sur `panier.html` avec « Paiement annulé », panier conservé, aucun e-mail.

**E. Rechargement après succès**
- Rechargez la page de succès : les e-mails ne sont **pas** renvoyés une deuxième fois.

**F. Webhook**
- Stripe > Webhooks > votre endpoint : les événements doivent apparaître avec le code **200**. Si vous voyez 400 ou 500, vérifiez `STRIPE_WEBHOOK_SECRET`.

## En cas de problème

| Symptôme | Cause probable |
|---|---|
| « Le paiement n'a pas pu démarrer » | Secrets manquants, ou noms des fonctions différents. Voir Supabase > Edge Functions > Logs. |
| Erreur CORS dans la console | Fonction non déployée ou mal nommée. |
| Webhook en 401 | `stripe-webhook` déployée avec « Verify JWT » activé : il faut le désactiver. |
| Webhook en 400 | `STRIPE_WEBHOOK_SECRET` incorrect (il change à chaque nouvel endpoint). |
| « Produit introuvable » / prix à 0 | La table ou les colonnes ne s'appellent pas `produits` / `id`, `nom`, `prix`, `image_url`. À adapter dans `creer-paiement`. |
| Retour de Stripe sur une page blanche | `SITE_URL` incorrect, ou site ouvert en `file://`. |

## Passer en production plus tard

1. Activer votre compte Stripe (informations légales et bancaires).
2. Basculer en mode production, copier la clé `sk_live_...` dans le secret `STRIPE_SECRET_KEY`.
3. Créer un **nouveau** webhook en mode production et mettre son `whsec_...` dans `STRIPE_WEBHOOK_SECRET`.
4. Mettre `SITE_URL` sur l'adresse définitive.
5. Vérifier vos mentions légales et conditions de vente (obligatoires pour vendre en ligne).
