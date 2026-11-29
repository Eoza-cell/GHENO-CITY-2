# ATR V2 — nouveau pack visuel

Le pack officiel est extrait directement depuis `ATR_x5f_Tout_x5f_Aujourd_x5f_hui.pdf` par GitHub Actions :
- 16 illustrations de monde et de lieux ;
- 20 portraits de PNJ ;
- 10 portraits de méchants et boss.

Les fichiers WEBP générés sont enregistrés sous `assets/atr_v2/` avec des noms prévisibles :
`atr_v2_world_<slug>.webp`, `atr_v2_npcs_<slug>.webp`, `atr_v2_bosses_<slug>.webp`.
Le manifeste JSON est conservé dans le même dossier. Les anciens assets AETHERYS ne sont ni supprimés ni remplacés.

## Extraction

Le workflow `.github/workflows/extract-atr-assets.yml` lance `scripts/extract_atr_pdf_assets.py` quand le PDF ou le script change. Il convertit les images intégrées du PDF en WEBP et crée un commit avec les 46 visuels. On peut aussi lancer le workflow depuis l'onglet Actions de GitHub.

## Commandes WhatsApp

- `/pnj` : liste les 20 portraits disponibles.
- `/pnj Kael` : envoie le portrait demandé.
- `/boss` : liste les 10 boss.
- `/boss Azrael` : envoie le portrait demandé.

Les portraits des PNJ sont également utilisés automatiquement dans les visuels de scène quand le nom du PNJ correspond. Les décors ATR V2 sont utilisés en priorité lorsqu'une zone correspond, puis le moteur revient aux planches AETHERYS existantes.

## Catalogue du pack

### Monde
`aetheris-cover`, `empire-elion`, `valkyrr`, `dominion-noir`, `lycee-ether`, `ecole-ombres`, `creatures-aetheris`, `old-npc-portraits`, `ports-mers`, `marche-noir`, `iles-flottantes`, `champs-ruines`, `donjons-cristal`, `villes-neon`, `temples-divins`, `forets-mystiques`.

### PNJ
Kael, Lyra, Nyx, Zane, Brynhild, Noctis, Ryo, Mama Elda, Dorin, Vera, Elia, Captain Drake, Mira, Kai, Yuki, Kenji, Nova, Alex, Mia, Orin.

### Méchants & boss
Azrael, Morga, Korvus, Drakor, Seraphiel, Dr. Vex, Vlad, Glacia, Terrax, Kage.


## Correction de cohérence visuelle (29 novembre 2026)

Le PDF source comporte plusieurs légendes placées sous la mauvaise illustration. Les 16 décors ont donc été réassociés après inspection visuelle des pages rendues. La table de correspondance corrigée est codée explicitement par page et ordre vertical dans `scripts/extract_atr_pdf_assets.py`. Les scènes sélectionnent maintenant d'abord le royaume du joueur, puis sa sous-localisation et sa zone, sans mots-clés trop génériques.
