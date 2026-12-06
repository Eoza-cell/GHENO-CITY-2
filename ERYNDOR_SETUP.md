# ERYNDOR — Chroniques du Chaos

Bot WhatsApp autonome consacré aux fiches de personnages et aux quêtes. Il démarre avec `node eryndor-bot.js` et n'importe aucun gestionnaire RP ni aucune table de jeu de GHENO-CITY/ATR. Les dépendances et le dépôt GitHub sont réutilisés, mais les données d'Eryndor sont isolées.

## Déploiement Render

- Build command : `npm install`
- Start command : `node eryndor-bot.js`

Ne pas utiliser l'ancien `npm start`, qui démarre le bot historique.

## Variables Render

- `PHONE_NUMBER` : numéro WhatsApp au format international, chiffres uniquement.
- `PUTER_AUTH_TOKEN` : jeton Puter utilisé par l'IA côté Node.js.
- `PUTER_MODEL` : facultatif, modèle IA. Valeur par défaut : `gpt-5-nano`.
- `ERYNDOR_ADMIN_PHONE` : numéro WhatsApp de l'administrateur, chiffres uniquement.
- `DATABASE_URL` : recommandé pour conserver les fiches et quêtes dans PostgreSQL.
- `DATABASE_SSL` : mettre `false` seulement si la base n'utilise pas TLS.
- `ERYNDOR_AUTH_DIR` : dossier de session WhatsApp, par défaut `eryndor-auth`.
- `ERYNDOR_DATA_DIR` : dossier de secours JSON si PostgreSQL n'est pas configuré.

Sur Render, prévoir un disque persistant pour le dossier `eryndor-auth` si la session WhatsApp est conservée localement. PostgreSQL est recommandé pour les créations. Le stockage JSON local peut être perdu lors d'un redéploiement sans disque persistant.

## Commandes WhatsApp

- `!aide` : afficher l'aide.
- `!fiche [description]` : générer une fiche de personnage en brouillon.
- `!quete [description]` : générer une quête en brouillon.
- `!brouillons` : afficher les brouillons en attente (administrateur).
- `!valider ID` : valider une création (administrateur).

L'IA propose, l'administrateur valide. Le lore et les règles du Maître des Archives sont définis dans `eryndor/ai.js`.
