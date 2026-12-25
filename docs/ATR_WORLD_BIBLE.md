# AFTER THE REBIRTH — Bible du monde vivant
Version de travail : 25 décembre 2026  
Branche : `jules-living-world-overhaul`

## 1. Règle de canon

Ce document formalise le canon déjà présent dans le dépôt. Il distingue :
- **Établi** : donnée nommée et explicitement enregistrée dans les seeds historiques.
- **À approfondir** : domaine déjà représenté par le moteur mais dont les règles ou les détails sont génériques.
- **À arbitrer** : contradiction ou donnée manquante qui ne doit pas être résolue silencieusement par l'IA.

Aucune initialisation du monde ne doit effacer les données PostgreSQL existantes. Les seeds doivent rester idempotents. Une évolution de lore ne doit pas réécrire les souvenirs des joueurs ni les conséquences déjà jouées.

## 2. Carte politique canonique

Le seed historique contient **17 royaumes répartis sur 4 continents**. Les noms, dirigeants et villes ci-dessous sont les références à conserver.

### Aetheria
| Royaume | Dirigeant enregistré | Villes enregistrées | Situation seed |
|---|---|---|---|
| Empire Impérial d'Elion | Empereur Valerius II | Eldoria, Solis, Riverbend, Green-Fields, Portes d'Elion | paix |
| Royaume de Valkyrr | Archimage Kaelen | Gearhead, Sparkwell, Grand Laboratoire, Marché de l'Éther, Lycée de l'Éther | paix |
| Gheno souterrain | L'Ombre | Marché Noir, Caveau des Ombres, Taverne de l'Exilé, École des Ombres, Bas-fonds | neutre |
| Forêt de l'Éveil | Reine Elara | Sylva-Lumia, Arbre-Mère, Sources d'Argent, Clairière du Destin, Racines Éternelles | paix |
| Archipel des Murmures | Capitaine Drake | Port-Brume, Crique de Corail, Phare d'Écume, Atoll des Sirènes, Rocher Percé | neutre |

### Zendora
| Royaume | Dirigeant enregistré | Villes enregistrées | Situation seed |
|---|---|---|---|
| Terres Bestiales | Krakos | Oakhaven, Claw-reach, Jungle de Fer, Caverne Primordiale, Pic du Prédateur | neutre |
| Bastion d'Orkh | Grommash | Fort-Sang, Arène de Iron, Mines Rouges, Canyon des Crânes, Temple de la Rage | guerre |
| Montagnes de Iron | Roi Thrain | Forge-Profonde, Cité-Sous-Montagne, Gouffre d'Or, Porte de Granit, Salle du Trône | paix |
| Désert d'Ambre | Sultan Malek | Oasis d'Or, Cité des Dunes, Souk des Mirages, Pyramide de Cristal, Temple Solaire | neutre |

### Umbra
| Royaume | Dirigeant enregistré | Villes enregistrées | Situation seed |
|---|---|---|---|
| Dominion Noir de Vharos | Seigneur Vharos | Marais Putrides, Donjon de la Liche, Champs Éternels, Fort-Désolation, Sépulture de Sang | guerre |
| Nécropolis | Orpheon | Le Seuil, Allée des Tombeaux, Trône du Jugement, Val des Pleurs, Nécropole d'Ébène | neutre |
| L'Interstice | L'Idée du Mal | Ravin des Âmes, Forêt des Béhérits, Tour de la Main, Miroir Déformé, Fissure du Néant | inconnu |
| Cité de Verre | Le Miroir | Palais des Reflets, Prisme d'Ombre, Labyrinthe de Cristal, Tour de Verre, Miroir Brisé | neutre |

### Caelum
| Royaume | Dirigeant enregistré | Villes enregistrées | Situation seed |
|---|---|---|---|
| Royaume Céleste | Aetherius | Palais d'Argent, Jardins d'Éther, Cascade des Lumières, Portes du Ciel, Sanctuaire Ailé | paix |
| Abysse Inférieur | Belial | Cité de Pandémonium, Lac de Soufre, Trône de Flammes, Bastion du Péché, Fosse de Sang | guerre |
| Origine de l'Existence | ONE ABOVE ALL | Autel de la Causalité, Mer de Conscience, Portes du Temps, Origine du Vide, Zénith Absolu | éternel |
| Cité de l'Aube | Dame Aurora | Bastion de l'Aurore, Palais d'Or, Jardins Suspendus, Port de Lumière, Tour du Matin | paix |

**À approfondir pour chaque royaume :** constitution et succession, pouvoirs exécutif/législatif/judiciaire, ministères ou conseils, noblesse et familles, impôts et budget, armée et chaîne de commandement, droit civil et pénal, citoyenneté, diplomatie, commerce, religion et fêtes, tensions internes, opinion des habitants, routes et frontières. Les dirigeants ne doivent pas être de simples noms : chaque décision doit découler d'intérêts et de contraintes documentés.

**À arbitrer :** les seeds utilisent parfois des noms différents pour un même lieu (ex. « Abysse Inférieur » et « L'Interstice »), et la liste de royaumes ne constitue pas à elle seule une carte complète des continents. Ne pas fusionner ces entités automatiquement.

## 3. Institutions et factions déjà inscrites

### Factions politiques et sociales
- **Couronne d'Elion** — ordre impérial et centralisation ; agenda enregistré : préserver la stabilité et contenir les Maisons.
- **Grandes Maisons** — autonomie nobiliaire et patrimoine ; agenda : étendre leur influence à la Cour.
- **Ligue des Guildes** — liberté contractuelle et innovation ; agenda : sécuriser les routes commerciales.
- **Syndicat de Gheno** — réseaux secrets et contrôle des échanges ; agenda : étendre ses réseaux.
- **Ordre des Veilleurs** — protection des morts et des archives ; agenda : protéger les sanctuaires.

Le moteur possède déjà des champs de trésorerie, influence, force militaire, légitimité, territoire et agenda. Ils doivent représenter des ressources et contraintes distinctes. Une faction ne doit pas être toute-puissante sur tous les plans.

### Établissements enregistrés
- Empire d'Elion : Académie de la Lame d'Argent ; Académie Royale d'Elion ; Garde Impériale de Fer.
- Valkyrr : Lycée Supérieur de l'Éther ; Milice de Sparkwell.
- Gheno : École de l'Ombre Silencieuse ; Syndicat du Marché Noir.
- Forêt de l'Éveil : Collège Elfique de Sylva-Lumia.
- Archipel : Garde Blanche des Frontières.
- Terres Bestiales : Clan de la Griffe Sauvage.
- Bastion d'Orkh : Arène des Sables Sanglants.
- Montagnes de Iron : Citadelle de Forge-Profonde.
- Désert d'Ambre : Académie Solaire des Dunes.
- Dominion Noir de Vharos : Sanctuaire de l'Abîme.
- Royaume Céleste : Ordre de la Justice Céleste.
- Abysse Inférieur : Lycée du Pandémonium.

Ces établissements n'ont pas tous la même nature : une école, une milice, un ordre religieux, une arène et un syndicat ne doivent pas recevoir artificiellement les mêmes règles scolaires. Leur catégorie, juridiction, hiérarchie, budget, personnel, recrutement et pouvoirs doivent être explicites.

## 4. Vie académique — canon déjà visible

L'Académie de la Lame d'Argent dispose déjà d'un noyau de personnages :
- **Darius Freindry** — élève de 2e année, surnom « Le Fil d'Argent », calme, méthodique et loyal.
- **Elysia Von Argentia** — élève de 3e année, surnom « La Lame Immaculée », prodige disciplinée et stratégique, issue de la Maison Argentia.
- **Serena Valcrest** — présidente du Bureau des Élèves, 3e année ; calme, autoritaire, juste et stratège.
- **Kael Veyron** — vice-président, 3e année ; spécialiste de la défense et loyal envers Serena.
- **Mira Solenne** — trésorière, 2e année ; organisée, sociable et informée des rumeurs et dettes.
- **Riven Ashford** — chef des Crocs d'Argent, 3e année ; provocateur et influent.
- **Joren Malik** — membre des Crocs d'Argent, 2e année ; opportuniste et influençable.
- **Sacha Noirel** — membre des Crocs d'Argent, 1re année ; observateur, nerveux et moins convaincu par Riven.

L'uniforme de la Lame d'Argent est commun : veste bleu nuit à liserés argent, chemise ivoire, cravate argent et insigne de lame. Les fonctions du Bureau des Élèves et les distinctions peuvent ajouter des insignes discrets, pas changer l'uniforme.

Le moteur doit distinguer : année, classe, emploi du temps, résultats, absences, clubs, dortoir, réputation, sanctions, amitiés, rivalités, enseignants, examens, événements et progression. Les élèves doivent poursuivre leur vie en dehors des scènes du joueur. Les conflits entre élèves ne doivent pas transformer toute l'école en groupe hostile.

## 5. Personnages d'autorité déjà établis

- **Empereur Valerius II** — souverain d'Elion ; décrit comme sévère et puissant, gardien du Code.
- **Capitaine Roderic Valen** — capitaine de la Milice d'Eldoria ; exigeant, méthodique, ferme mais juste. Il observe les actes et ne confond pas maladresse et agression.
- **Directeur Magnus** — directeur d'académie ; cherche un moyen de sceller les Béhérits.
- **Reine Elara**, **Archimage Kaelen**, **L'Ombre**, **Capitaine Drake**, **Krakos**, **Grommash**, **Roi Thrain**, **Sultan Malek**, **Seigneur Vharos**, **Orpheon**, **Le Miroir**, **Aetherius**, **Belial** et **Dame Aurora** sont des dirigeants ou figures de référence du seed. Leurs biographies détaillées restent à établir à partir du canon et des événements joués.

## 6. PNJ : règles de qualité

Un PNJ important doit avoir une fiche stable :
1. identité, âge adulte ou statut d'élève cohérent, origine et langue ;
2. apparence canonique et portrait associé ;
3. fonction, employeur, rang et juridiction ;
4. personnalité nuancée, valeurs, limites, peurs et ambitions ;
5. histoire personnelle, famille et relations nommées ;
6. routine quotidienne et lieux fréquentés ;
7. ressources, compétences et limites réelles ;
8. réputation publique distincte de ce qu'il pense réellement ;
9. secrets avec niveau d'accès (ce que le PNJ sait, soupçonne ou ignore) ;
10. mémoire des rencontres et évolution de confiance.

Les PNJ secondaires peuvent être moins détaillés, mais doivent rester cohérents avec leur métier, leur lieu, leur culture et leur statut. Les noms et biographies ne doivent pas être générés au hasard à chaque redémarrage.

## 7. Problèmes techniques et narratifs constatés dans le dépôt

1. Le seed crée jusqu'à 1 000 PNJ génériques avec noms, rôles, apparences et motivations aléatoires. Cela produit des doublons de style, des personnages sans ancrage social et une population incohérente.
2. Les profils persistants ajoutent actuellement des traits, valeurs, peurs, objectifs et conflits à partir de listes génériques déterministes. C'est utile comme valeur de secours, mais insuffisant pour les personnages canoniques.
3. Les liens sociaux sont créés en chaîne entre voisins de liste, pas à partir de familles, de biographies ou d'événements communs.
4. La vie académique est initialisée pour chaque établissement, mais le calendrier et la culture restent génériques et les directeurs ne sont pas tous renseignés.
5. Les cours royales sont créées avec un agenda générique. Les relations diplomatiques, les lois et les factions n'ont pas encore une couverture homogène des 17 royaumes.
6. Certaines institutions sont des milices ou des syndicats, mais sont enregistrées comme « académie ou institution » sans classification assez précise.
7. Les emplacements et alias doivent être normalisés : ne jamais déplacer un PNJ ou un joueur vers un lieu approximatif parce qu'un nom ressemble à un autre.

## 8. Architecture cible — sans casser les sauvegardes

- **Canon statique versionné** : fichiers de données lisibles, identifiants stables et validation des références.
- **État vivant PostgreSQL** : trésoreries, relations, réputation, événements, présence, emplois du temps et conséquences.
- **Moteur de simulation** : décisions politiques et routines à intervalles maîtrisés, avec journal des changements et sans événements aléatoires absurdes.
- **Mémoire PNJ** : souvenirs séparés par personnage et par joueur ; une information entendue par un PNJ n'est pas automatiquement connue de tout le monde.
- **Contexte IA** : fournir les faits utiles de la scène, les relations pertinentes et les règles locales ; l'IA raconte mais ne modifie pas seule le canon.
- **Migration prudente** : pas de truncate, pas de reset, pas de remplacement global des fiches existantes. Les mises à jour doivent être ciblées et réversibles.

## 9. Ordre de développement

1. Auditer les 17 royaumes, les continents, les frontières et les dirigeants ; résoudre les alias sans fusion automatique.
2. Établir une fiche politique complète pour chaque royaume et un graphe de diplomatie.
3. Classer les institutions par nature et définir leurs juridictions.
4. Compléter les académies : directions, enseignants, classes, promotions, emplois du temps, clubs, règlements et événements.
5. Établir les familles, maisons, élèves et relations sociales à partir des personnages déjà nommés.
6. Remplacer progressivement les PNJ aléatoires par des habitants ancrés dans des lieux et métiers, sans supprimer les PNJ déjà enregistrés.
7. Brancher les décisions, routines et événements sur les faits réellement stockés.
8. Vérifier la cohérence par des scénarios : changement de souverain, crise commerciale, conflit scolaire, rumeur, absence d'un PNJ, rencontre répétée et déplacement entre royaumes.

## 10. Règles absolues pour le MJ

- Un PNJ ne sait que ce qu'il a appris ou ce que sa fonction lui permet raisonnablement de savoir.
- Un élève absent ne peut pas être présent dans une salle sans explication.
- Un professeur ne change pas de matière, de personnalité ou de fonction d'une scène à l'autre.
- Une institution respecte sa juridiction et sa chaîne de commandement.
- Un souverain ne prend pas une décision sans raison, information, coût ou conséquence.
- Une guerre, une alliance, une sanction ou une rumeur persiste jusqu'à résolution documentée.
- Le joueur peut influencer le monde, mais le monde ne tourne pas exclusivement autour de lui.
- En cas d'information manquante ou contradictoire, le MJ doit rester prudent et ne pas inventer un fait présenté comme canon.
