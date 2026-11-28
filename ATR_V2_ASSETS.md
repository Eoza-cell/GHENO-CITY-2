# ATR V2 — nouveau pack visuel

Le pack fourni avec **ATR_Tout_Aujourd_hui.pdf** est préparé en 46 images WEBP (environ 4,4 Mo avant compression ZIP) :
- 16 visuels de monde et de lieux ;
- 20 portraits de PNJ ;
- 10 portraits de méchants et boss.

## Installation du pack binaire

Copier le fichier `ATR-Aetheris-Visual-Pack-V2.zip` à la racine du dépôt, à côté de `package.json`.
Au démarrage, `prepareAetherysVisualPack()` extrait uniquement les images `atr_v2_*.webp` vers `assets/atr_v2/`.
L'extraction ne supprime et ne remplace aucun fichier AETHERYS déjà présent.

## Commandes WhatsApp

- `/pnj` : liste des 20 portraits disponibles.
- `/pnj Kael` : envoie le portrait demandé.
- `/boss` : liste des 10 boss.
- `/boss Azrael` : envoie le portrait demandé.

Les portraits des PNJ sont également utilisés automatiquement dans les visuels de scène quand le nom du PNJ correspond.
Les décors ATR V2 sont utilisés en priorité lorsqu'une zone correspond, puis le moteur revient aux planches AETHERYS existantes.

## Images du pack

### Monde
`aetheris-cover`, `empire-elion`, `valkyrr`, `dominion-noir`, `lycee-ether`, `ecole-ombres`, `creatures-aetheris`, `old-npc-portraits`, `ports-mers`, `marche-noir`, `iles-flottantes`, `champs-ruines`, `donjons-cristal`, `villes-neon`, `temples-divins`, `forets-mystiques`.

### PNJ
Kael, Lyra, Nyx, Zane, Brynhild, Noctis, Ryo, Mama Elda, Dorin, Vera, Elia, Captain Drake, Mira, Kai, Yuki, Kenji, Nova, Alex, Mia, Orin.

### Méchants & boss
Azrael, Morga, Korvus, Drakor, Seraphiel, Dr. Vex, Vlad, Glacia, Terrax, Kage.

Les nouveaux fichiers sont distincts des anciens assets : préfixe `atr_v2_`.
