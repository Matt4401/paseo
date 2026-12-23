---
name: stack-sync
description: Mettre à jour une branche ou toute une stack de PR depuis main (ou depuis la branche précédente de la stack), résoudre les conflits sans rien casser, réparer la CI sur la première branche qui échoue et propager la correction aux suivantes. À utiliser pour « pull main et corrige les conflits », « pull depuis <branche> », « je suis sur la branche d'après, fais pareil », « la CI de la stack ne passe pas », « corrige les conflits de la stack et merge tout ».
---

# Synchroniser une stack de branches

« Sans rien casser » veut dire : après la synchro, le build et les tests passent au moins aussi bien qu'avant,
et aucune fonctionnalité d'un côté ou de l'autre n'a disparu en silence.

## 0. Cadrer (une fois)

- Branche courante, état propre : `git status`, `git branch --show-current`. Si des modifications non commitées
  existent, les montrer et demander (ne jamais `stash`/`reset` en douce).
- Source de la synchro : celle que l'utilisateur nomme (`main`, `refactor/Camera`…). Sans précision : la base de
  la PR de la branche courante (`gh pr view --json baseRefName`), sinon `main`.
- Carte de la stack si plusieurs branches sont concernées :
  `gh pr list --state open --json number,headRefName,baseRefName,title` puis reconstituer la chaîne
  base → tête. L'afficher à l'utilisateur.
- Règle de priorité en cas de conflit : celle que l'utilisateur donne (« priorise la version des PR »). Sinon :
  garder l'intention des deux côtés.
- Commande de vérification du projet (détecter, ne pas deviner) : `xmake` + tests (`build-xmake` / `tests-cpp`
  si présents), `pnpm typecheck && pnpm lint && pnpm test`, `uv run pytest`… Lancer la vérification **avant** la
  synchro pour connaître l'état de départ (un test déjà rouge n'est pas une régression de la synchro).
- `git config rerere.enabled true` (réutilise une résolution déjà faite sur les branches suivantes).

## 1. Synchroniser une branche

1. `git fetch origin`.
2. Fusionner par défaut (branches déjà poussées et partagées → pas de réécriture d'historique) :
   `git merge origin/<source>`. Rebase seulement si l'utilisateur le demande ou si le dépôt l'impose.
3. Pour chaque fichier en conflit (`git diff --name-only --diff-filter=U`) :
   - Lire les deux versions et l'historique utile (`git log --oneline -5 origin/<source> -- <fichier>`) pour
     comprendre l'intention de chaque côté. Ne jamais prendre `--ours`/`--theirs` en bloc sans avoir lu.
   - Combiner : renommages + nouvelles fonctions, appels mis à jour vers la nouvelle API, etc.
   - Fichiers générés (lockfiles, `openapi.json`, fixtures, snapshots) : ne pas éditer à la main, prendre une
     version puis **régénérer** avec l'outil du projet.
   - Chercher les conflits sémantiques hors marqueurs : symbole renommé d'un côté et utilisé de l'autre
     (`grep` sur les noms touchés).
4. Vérification complète. Corriger jusqu'au vert (ou jusqu'à l'état de départ).
5. Commit de fusion avec un message qui liste les arbitrages non évidents.
6. Pousser **seulement** si l'utilisateur l'a demandé ou l'a déjà accepté dans la conversation ; jamais de
   `--force` sans accord explicite (préférer `--force-with-lease` si un rebase a été demandé).

## 2. Toute la stack

Descendre la chaîne de la base vers la tête : chaque branche se synchronise depuis **sa** branche parente déjà
synchronisée (la première depuis `main`). Revenir à l'étape 1 pour chacune. Si l'utilisateur change lui-même de
branche entre deux demandes (« je suis sur la branche d'après, fais pareil »), reprendre à l'étape 1 sur la branche
courante avec la branche précédente de la stack comme source.

## 3. CI rouge sur la stack

1. `gh pr checks <n>` pour chaque PR de la chaîne → trouver la **première** branche qui échoue.
2. `gh run view <run-id> --log-failed` : lire l'erreur réelle, l'expliquer en français en 2–3 phrases.
3. Corriger sur cette branche, vérifier en local, puis commiter avec le skill `commit` : un commit par cause, jamais
   plusieurs corrections sans rapport dans le même.
4. Propager : redescendre la stack (section 2). Si l'utilisateur veut l'appliquer lui-même, fournir un script :

```bash
#!/usr/bin/env bash
set -euo pipefail
# Ordre de la stack, de la base vers la tête
BRANCHES=(branche-1 branche-2 branche-3)
prev="${BRANCHES[0]}"
for b in "${BRANCHES[@]:1}"; do
  git checkout "$b"
  git pull --ff-only origin "$b"
  git merge --no-edit "$prev" || { echo "Conflit sur $b : résoudre puis relancer à partir d'ici"; exit 1; }
  # commande de vérification du projet ici
  git push origin "$b"
  prev="$b"
done
```

Problèmes de déploiement fréquents à reconnaître : `Text file busy` (binaire en cours d'exécution sur le serveur
→ arrêter le service ou écrire dans un fichier temporaire puis `mv`), secrets absents sur une PR venant d'un fork.

## 4. « Merge tout, je ne veux plus de PR »

Uniquement sur demande explicite et nominative. Synchroniser d'abord toute la stack (section 2), vérifier, puis
fusionner de la base vers la tête (`gh pr merge <n> --merge`), en reciblant chaque PR suivante sur `main` après la
fusion de sa parente (`gh pr edit <n> --base main`). Si l'utilisateur a dit à un moment de ne jamais merger, ne
rien fusionner et le lui rappeler.

## 5. Compte rendu

Un tableau par branche : source, nb de fichiers en conflit, arbitrages notables, résultat de la vérification
(avec la commande), poussé ou non. Signaler tout test rouge avec sa sortie, sans l'enjoliver.
