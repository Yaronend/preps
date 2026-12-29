# Preps

Ce dépôt est public et publié par GitHub Pages. **Aucun cours ici** : ni carte, ni fiche, ni essai, ni image de cours, même dans `index.html` ou dans l'historique d'une branche. Les cours sont dans Supabase et seuls les comptes acceptés par le propriétaire peuvent les télécharger.

Dépôt recréé le 2026-12-29 : ne jamais pousser une copie locale plus ancienne, son historique contient des cours. Recloner.

## Changer les cours

1. `python3 outils/cours.py lire /tmp/cours.json` (jeton : variable `PREPS_JETON`, ou fichier `PREPS_JETON_FICHIER`).
2. Modifier `/tmp/cours.json`, hors de ce dépôt. Garder les `id` : la progression y est liée.
3. `python3 outils/cours.py publier /tmp/cours.json "ce qui a changé"`. Si quelqu'un a publié entre-temps, la commande refuse : relire et refaire la modification.

Rien à pousser sur GitHub. Les appareils reçoivent les cours à la prochaine ouverture avec du réseau. Les 10 dernières versions sont gardées.

Format : `chapters[id, subject, title, group, source, order, etudes, notes[], cards[], quiz[]]`, `extras[]` (Hors programme), `essais[]` (espagnol, à apprendre par cœur).

## Changer l'application

Modifier `index.html`, recopier dans `app.html` (identiques), augmenter le numéro de `CACHE` dans `sw.js`, puis ouvrir vraiment la page avant de pousser. Tests : `node outils/test.js`.

Le jeton, l'e-mail du propriétaire et tout mot de passe restent hors du dépôt. Règles d'accès : `supabase/acces-cours.sql`.
