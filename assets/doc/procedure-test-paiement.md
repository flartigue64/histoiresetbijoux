# Procédure de test du paiement simulé (avec vérification 3D Secure)

Ce guide explique comment tester le parcours de commande avec le faux paiement (`paiement-test.js`).
Aucun vrai argent n'est utilisé : tout se passe dans le navigateur.

## 1. Comment fonctionne le paiement

1. La cliente saisit sa carte (numéro, expiration, cryptogramme).
2. Le site contrôle la carte et le solde. **Rien n'est débité à ce stade.**
3. Une fenêtre « Banque Test — Vérification 3D Secure » s'ouvre : la banque envoie un code à 6 chiffres. Ici, le « SMS » s'affiche dans la fenêtre : il suffit de taper ce code.
   - Le code est aléatoire, à usage unique.
   - Il est valable 3 minutes.
   - 3 essais maximum, puis le paiement est bloqué.
4. Si le code est bon : l'acheteur est débité, le vendeur est crédité.
5. Seulement ensuite : enregistrement de la commande dans Supabase, puis envoi des e-mails.
6. Si l'enregistrement de la commande échoue après le paiement, le paiement est automatiquement annulé (remboursement simulé).

## 2. Mise en place (une seule fois)

1. Placer `paiement-test.js` dans `assets/js/`.
2. Remplacer `panier.html` (champs de carte + chargement du script) et `panier.js` (appel au paiement).
3. Dans Supabase, supprimer le trigger qui retire le produit vendu :
   ```sql
   drop trigger if exists trigger_retirer_produit_vendu on commande_lignes;
   ```

## 3. Les faux comptes

| | Acheteur | Vendeur |
|---|---|---|
| Titulaire | Client Test | Judit création |
| Carte | `4242 4242 4242 4242` | — |
| Expiration | `12/30` | — |
| CVC | `123` | — |
| IBAN | `FR76 3000 6000 0112 3456 7890 189` | `FR76 1234 5678 9012 3456 7890 123` |
| Solde de départ | 500,00 € | 0,00 € |

## 4. Scénarios à tester

### A. Paiement réussi
1. Ajouter un produit au panier, aller sur `panier.html`.
2. Remplir nom, e-mail, adresse, puis la carte `4242 4242 4242 4242`, `12/30`, `123`.
3. Cliquer sur « Passer la commande ».
4. Dans la fenêtre 3D Secure, taper le code affiché dans le SMS simulé, puis « Valider ».
5. **Attendu** : message de confirmation, panier vidé, commande dans Supabase, produit toujours présent dans `produits`, deux e-mails envoyés.

### B. Carte refusée
1. Saisir un mauvais numéro (`1111 1111 1111 1111`).
2. **Attendu** : « Carte refusée », **pas de fenêtre 3D Secure**, rien d'enregistré, aucun e-mail.

### C. Mauvais cryptogramme ou mauvaise date
1. Bonne carte, CVC `999`.
2. **Attendu** : « Carte refusée (date ou cryptogramme invalide) », rien d'enregistré.

### D. Solde insuffisant
1. Ajouter assez d'articles pour dépasser 500 €, ou enchaîner les commandes jusqu'à épuiser le solde.
2. **Attendu** : « solde insuffisant », pas de fenêtre 3D Secure, rien d'enregistré.

### E. Mauvais code 3D Secure
1. Carte correcte, puis taper un code faux (par exemple `000000`).
2. **Attendu** : « Code incorrect. 2 essais restants. » Puis « 1 essai restant. »
3. Au 3e échec : « Trop de tentatives : paiement bloqué par la banque. » Rien n'est débité, rien n'est enregistré, aucun e-mail.

### F. Code invalide en format
1. Taper `12` ou des lettres.
2. **Attendu** : « Le code comporte exactement 6 chiffres. » Cela ne compte pas comme un essai.

### G. Annulation
1. Dans la fenêtre 3D Secure, cliquer sur « Annuler » (ou appuyer sur Échap).
2. **Attendu** : « Paiement annulé. » Rien n'est débité, rien n'est enregistré.

### H. Code expiré
1. Laisser la fenêtre ouverte 3 minutes (le compte à rebours s'affiche).
2. **Attendu** : « Code expiré : le paiement a été annulé. » Rien n'est débité.

## 5. Vérifier les soldes et l'historique

Console du navigateur (F12, onglet « Console »), sur `panier.html`. Si Chrome bloque le collage, tapez d'abord `allow pasting` puis Entrée, ou tapez la commande à la main :

```js
lireComptesTest()
```

- `acheteur.solde` baisse du montant de la commande, `vendeur.solde` augmente du même montant.
- `historique` liste les paiements avec leur référence (`TEST-XXXXXXXX`) et leur statut (`payé` ou `remboursé`).

## 6. Remettre à zéro

```js
reinitialiserComptesTest()
```

L'acheteur retrouve 500 €, le vendeur 0 €, l'historique est vidé.

## 7. Points de vigilance

- Les soldes sont stockés dans `localStorage` : ils sont propres à chaque navigateur. Un autre navigateur ou une navigation privée repart de zéro.
- Ce simulateur ne sert qu'à valider le parcours. **Ne jamais le laisser en production** : la vérification se fait dans le navigateur, donc n'importe qui pourrait la contourner.
- Pour de vrais paiements, passer à **Stripe** (mode test d'abord, cartes fictives `4242…`, 3D Secure géré par la vraie banque), avec une fonction serveur pour créer la session de paiement.
