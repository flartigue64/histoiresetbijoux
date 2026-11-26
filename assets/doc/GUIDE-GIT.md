# Guide Git et GitLab pour Histoire et bijoux

Tout ce qui concerne Git : vérification, configuration, premier envoi, mises à jour et dépannage.

---

## 1. Vérifier Git

Git est déjà installé et configuré sur votre ordinateur. Pour le vérifier, dans PowerShell :

```powershell
git --version
git config --global --list
```

Si `user.name` et `user.email` apparaissent, la configuration globale est bonne.

---

## 2. Configurer Git pour ce projet uniquement

Pour que l'e-mail de ce projet soit différent de votre configuration globale (par exemple pour ne pas exposer une adresse professionnelle), configurez-le **uniquement dans le dossier du site**, sans `--global` :

```powershell
cd C:\Users\flart\Documents\site-judit
git init
git config user.name "flartigue64"
git config user.email "adresse-a-utiliser-pour-ce-projet"
```

Vous pouvez utiliser l'adresse « noreply » fournie par GitLab : avatar → **Edit profile** → **Emails** → **Commit email**.

---

## 3. Créer le projet sur GitLab

1. Se connecter sur https://gitlab.com
2. **New project** → **Create blank project**.
3. Nom du projet : `judit-creation` (sans espaces ni accents).
4. **Visibility Level** : choisir **Private**. Le dépôt (fichiers, historique, adresses e-mail des commits) ne sera visible que par vous et les personnes que vous inviterez.
5. **Décocher** **Initialize repository with a README** (le dossier sera poussé depuis votre ordinateur).
6. **Create project**.

---

## 4. Créer le fichier `.gitignore`

Dans le dossier du site, créer un fichier `.gitignore` pour ne pas pousser de fichiers inutiles ou sensibles :

```
.DS_Store
Thumbs.db
node_modules/
*.log
.env
```

---

## 5. Créer le fichier de déploiement `.gitlab-ci.yml`

Dans le dossier de votre site, créer un fichier nommé exactement `.gitlab-ci.yml` (avec le point au début) contenant :

```yaml
create-pages:
  stage: deploy
  script:
    - mkdir .public
    - cp -r * .public
    - rm -rf public
    - mv .public public
  pages: true
  artifacts:
    paths:
      - public
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
```

Ce fichier dit à GitLab : « à chaque mise à jour de la branche principale, copie tout le site dans un dossier `public` et publie-le ».

> Attention : l'indentation se fait avec des **espaces**, jamais des tabulations.

---

## 6. Créer un jeton d'accès (pour s'authentifier)

1. Sur GitLab : votre avatar → **Edit profile** → **Access tokens** → **Add new token**.
2. Nom : `ordinateur`. Date d'expiration : dans un an environ.
3. Cocher **write_repository**.
4. **Create** puis **copier le jeton immédiatement** (il ne sera plus affiché). Il servira de mot de passe.

---

## 7. Envoyer le code sur GitLab (premier envoi)

Dans le terminal, se placer dans le dossier du site :

```bash
cd chemin/vers/mon-site
```

Puis, en remplaçant `VOTRE-IDENTIFIANT` par votre nom d'utilisateur GitLab :

```bash
git init
git add .
git commit -m "Premier envoi du site"
git branch -M main
git remote add origin https://gitlab.com/VOTRE-IDENTIFIANT/judit-creation.git
git push -u origin main
```

Quand Git demande :
- **Username** : votre identifiant GitLab
- **Password** : le jeton copié à l'étape 6 (pas votre mot de passe GitLab)

Rafraîchir la page du projet sur GitLab : vos fichiers doivent apparaître.

---

## 8. Mettre à jour le site plus tard

À chaque modification, dans le dossier du site :

```bash
git add .
git commit -m "Description de la modification"
git push
```

Le site se met à jour tout seul en 1 à 3 minutes.

---

## 9. Vérifier le déploiement après un push

1. Dans le projet : **Build** → **Pipelines**. Un pipeline doit tourner (il passe au vert en 1 à 3 minutes).
2. Une fois vert : **Deploy** → **Pages**. L'adresse du site y est affichée, de la forme :
   `https://VOTRE-IDENTIFIANT.gitlab.io/judit-creation`

Si le pipeline échoue : cliquer dessus, ouvrir le job, lire l'erreur.

---

## 10. Ce que « dépôt privé » protège, et ce qu'il ne protège pas

Avec un dépôt privé :
- le code source sur GitLab, l'historique et les e-mails des commits ne sont visibles que par vous ;
- personne ne peut copier ou proposer de modifications sur votre projet.

Mais un site web **doit** envoyer son HTML, son CSS et son JavaScript au navigateur de chaque visiteur. Le code reste donc visible avec F12 ou « Afficher le code source ». Ne mettez jamais de clé secrète (par exemple la clé **service_role** de Supabase) ni de mot de passe dans un fichier du site, ni dans le dépôt.

---

## Problèmes fréquents

| Problème | Cause probable | Solution |
|---|---|---|
| `git push` refuse le mot de passe | Vous avez saisi le mot de passe du compte | Utiliser le jeton (étape 6) |
| Pipeline en échec | Erreur dans `.gitlab-ci.yml` | Lire le log du job, vérifier l'indentation (espaces, pas de tabulations) |
| Erreur 404 sur le site | Pipeline pas encore terminé ou Pages non publiées | Attendre, vérifier **Build** → **Pipelines** |
| Pas de style / pas d'images | Chemins commençant par `/` ou mauvaise casse (`Assets` ≠ `assets`) | Utiliser des chemins relatifs, respecter la casse |
