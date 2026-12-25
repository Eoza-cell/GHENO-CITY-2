/**
 * ATR — Catalogue de quêtes persistantes.
 * 8 familles x 28 lieux = 224 quêtes distinctes, avec objectifs séquentiels.
 * Les titres sont stables : le seed peut être relancé sans créer de doublons.
 */
const places = [
  "Eldoria","Forêt des Gobelins","Vieille Route Royale","Mines de Cobalt",
  "Quartier des Quais","Marché Central","Poste de la Milice","Vieux Aqueduc",
  "Vallée des Brumes","Ruines de Nareth","Colline des Veilleurs","Lac d'Azur",
  "Village de Solis","Frontière de Valkyrr","Bois des Murmures","Tour des Astres",
  "Désert d'Ambre","Oasis de Qamar","Nécropolis","Cimetière des Rois",
  "Gheno souterrain","Archives Impériales","Académie Impériale","Sanctuaire d'Aube",
  "Gorges de Caelum","Port de Lyr","Forteresse de Dargan","Plaine des Cendres"
];

const families = [
  {
    key:"HUNT", label:"La piste des prédateurs", kind:"chasse", rank:"F",
    threat:"prédateurs", clue:"des traces fraîches et des témoignages contradictoires",
    objectives:[
      ["Recueillir les témoignages","Interroger les habitants et noter les lieux où les attaques ont été signalées."],
      ["Lire les traces","Examiner les empreintes, les dégâts et les indices pour identifier la menace."],
      ["Sécuriser le secteur","Neutraliser ou éloigner la menace, puis vérifier que le passage est sûr."],
      ["Faire le rapport","Revenir auprès du donneur de mission et présenter les preuves recueillies."]
    ]
  },
  {
    key:"EXPLORE", label:"Les cartes inachevées", kind:"exploration", rank:"E",
    threat:"un secteur mal cartographié", clue:"une ancienne carte dont plusieurs repères ne correspondent plus",
    objectives:[
      ["Obtenir les repères","Consulter la carte et recueillir les indications d'un guide local."],
      ["Atteindre le premier point","Rejoindre le repère sans perdre le matériel de relevé."],
      ["Explorer les environs","Identifier les accès, les dangers et les points remarquables de la zone."],
      ["Remettre la cartographie","Présenter les relevés et faire confirmer les informations importantes."]
    ]
  },
  {
    key:"DELIVERY", label:"Le convoi retardé", kind:"escorte", rank:"E",
    threat:"un convoi en difficulté", clue:"des livraisons qui n'arrivent plus à destination",
    objectives:[
      ["Vérifier le chargement","Contrôler les marchandises, les documents et l'itinéraire prévu."],
      ["Rassembler l'escorte","Retrouver le responsable du convoi et convenir des consignes de route."],
      ["Conduire le convoi","Accompagner les voyageurs jusqu'au point de livraison et gérer les incidents."],
      ["Faire signer la livraison","Obtenir la confirmation du destinataire et rapporter le reçu."]
    ]
  },
  {
    key:"GATHER", label:"Les réserves épuisées", kind:"récolte", rank:"F",
    threat:"une pénurie de ressources", clue:"des réserves locales presque vides",
    objectives:[
      ["Identifier les besoins","Demander la liste exacte des ressources et leur état de conservation."],
      ["Trouver une zone de collecte","Repérer un lieu où les composants demandés peuvent être obtenus."],
      ["Réunir les ressources","Collecter les quantités demandées sans détériorer les composants."],
      ["Déposer les fournitures","Remettre les ressources au responsable et faire vérifier l'inventaire."]
    ]
  },
  {
    key:"INVESTIGATE", label:"Les indices effacés", kind:"enquête", rank:"D",
    threat:"une affaire inexpliquée", clue:"des versions incompatibles d'un même incident",
    objectives:[
      ["Ouvrir l'enquête","Écouter le commanditaire et établir une chronologie des faits connus."],
      ["Interroger les témoins","Recueillir plusieurs témoignages sans confondre rumeurs et faits."],
      ["Vérifier les preuves","Comparer les indices matériels et relever les contradictions."],
      ["Présenter les conclusions","Exposer les faits établis et remettre les éléments au commanditaire."]
    ]
  },
  {
    key:"ACADEMY", label:"L'épreuve des connaissances", kind:"académie", rank:"F",
    threat:"un exercice académique", clue:"un exercice pratique dont les consignes sont incomplètes",
    objectives:[
      ["Recevoir le sujet","Écouter l'enseignant et noter les critères précis de réussite."],
      ["Préparer la méthode","Consulter les cours ou les ressources nécessaires et expliquer la démarche."],
      ["Réaliser l'exercice","Effectuer la pratique demandée en respectant les consignes de sécurité."],
      ["Soutenir le résultat","Présenter le travail au professeur et répondre à ses questions."]
    ]
  },
  {
    key:"CRAFT", label:"La commande de l'artisan", kind:"artisanat", rank:"E",
    threat:"une commande urgente", clue:"un artisan qui attend des composants précis",
    objectives:[
      ["Clarifier la commande","Vérifier les caractéristiques, les quantités et le délai auprès de l'artisan."],
      ["Trouver les composants","Identifier les fournisseurs ou les lieux où obtenir les matériaux requis."],
      ["Préparer la commande","Faire assembler ou préparer les composants selon les spécifications."],
      ["Faire contrôler le résultat","Présenter la commande et corriger les défauts signalés."]
    ]
  },
  {
    key:"DIPLOMACY", label:"Les voix de la cité", kind:"diplomatie", rank:"C",
    threat:"un conflit entre groupes", clue:"des intérêts opposés qui menacent la stabilité locale",
    objectives:[
      ["Comprendre les positions","Rencontrer les représentants et consigner leurs demandes respectives."],
      ["Vérifier les faits","Chercher les éléments qui confirment ou contredisent les accusations."],
      ["Proposer un accord","Présenter une solution réaliste qui tient compte des contraintes des parties."],
      ["Obtenir une réponse","Faire confirmer l'accord ou consigner clairement le refus et ses motifs."]
    ]
  }
];

async function seedAtrQuestCatalog(Quest) {
  const batch = [];
  for (const family of families) {
    for (let i = 0; i < places.length; i++) {
      const place = places[i];
      const title = family.label + " — " + place;
      const objectives = family.objectives.map((step, index) => ({
        title: step[0],
        description: step[1] + " Contexte : " + family.clue + " à " + place + ".",
        kind: family.kind,
        target: 1,
        order: index + 1
      }));
      batch.push({
        title,
        description: "À " + place + ", " + family.threat + " perturbe la vie locale. " +
          family.clue + ". Le commanditaire attend une intervention documentée, menée par étapes, avec un compte rendu final.",
        objective: objectives[0].description,
        objectives,
        type: family.key,
        rank_required: family.rank,
        reward_col: 90 + (i % 7) * 25 + families.indexOf(family) * 35,
        reward_xp: 65 + (i % 5) * 20 + families.indexOf(family) * 25,
        chain: "Chroniques locales — " + place,
        step: families.indexOf(family) + 1,
        location: place === "Eldoria" ? "Empire Impérial d'Elion" : "Empire Impérial d'Elion",
        zone: place,
        subLocation: place,
        conditions: {
          sequentialObjectives: true,
          requireEvidenceForReport: family.key === "INVESTIGATE",
          source: "atr-curated-catalog-v1",
          family: family.key
        }
      });
    }
  }

  let created = 0;
  for (let i = 0; i < batch.length; i += 50) {
    const slice = batch.slice(i, i + 50);
    const result = await Quest.bulkCreate(slice, { ignoreDuplicates: true, returning: true });
    created += Array.isArray(result) ? result.length : 0;
  }
  const total = await Quest.count({ where: { title: { [require('sequelize').Op.like]: '% — %' } } });
  console.log(`[QUEST CATALOG] ${batch.length} curated quests checked; current catalog rows=${total}; inserted approximately ${created}.`);
  return { catalogSize: batch.length, created, total };
}

module.exports = { seedAtrQuestCatalog, catalogSize: families.length * places.length };
