# Pack visuel officiel ATR

Ce pack contient les 57 images extraites sans retouche du PDF « AFTER THE REBIRTH — Atlas visuel des royaumes et lieux ».

## Installation

1. Décompresser le contenu de `ATR_ATLAS_IMAGES.zip` à la racine du dépôt.
2. Vérifier que les fichiers se trouvent dans `assets/world/atlas/`.
3. Conserver les noms `page-003.jpg` à `page-064.jpg` : ils sont référencés par `atr-atlas.js`.
4. Commit/push sur la branche `jules-living-world-overhaul`. Render redéploiera ensuite.

## Commandes

- `/visuel Eldoria` affiche un lieu précis.
- `/visuel` affiche le visuel correspondant à la position du joueur.
- `/map` privilégie désormais le visuel exact du sous-lieu, puis celui du royaume.

Le pack reçu couvre les sept royaumes du PDF : Elion, Valkyrr, Gheno souterrain, Forêt de l’Éveil, Archipel des Murmures, Terres Bestiales et Bastion d’Orkh. Les autres royaumes ne sont pas ajoutés à ce mapping tant que leurs images ne figurent pas dans un atlas fourni.
