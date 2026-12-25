'use strict';

const houses = [
  { family: 'Evon', chain: 'Les Serments d’Evon', giver: 'Lady Maëlys Evon', rank: 'E', missions: [
    ['Les archives disparues','Les registres de la maison Evon ont été déplacés.',['Retrouver le bibliothécaire','Comparer les registres de prêt','Identifier le document manquant','Rapporter une copie authentifiée']],
    ['Une rumeur à la cour','Une rumeur menace un accord diplomatique.',['Écouter les versions des courtisans','Vérifier les lettres et les dates','Retrouver la source de la rumeur','Présenter les faits à Lady Maëlys']],
    ['Le sceau des anciens','Un sceau familial doit être reconnu par les anciens alliés.',['Consulter les archives généalogiques','Retrouver le témoin du pacte','Obtenir sa confirmation','Faire enregistrer le sceau']]
  ]},
  { family: 'Katsu', chain: 'La Voie de Katsu', giver: 'Maître Ren Katsu', rank: 'E', missions: [
    ['L’épreuve du dojo','Le dojo Katsu cherche un élève discipliné.',['Recevoir les règles du dojo','Réussir l’exercice de contrôle','Aider un élève à corriger sa posture','Recevoir le verdict du maître']],
    ['Les lames émoussées','Les armes d’entraînement doivent être inspectées.',['Inventorier les armes','Trouver l’artisan responsable','Récupérer les pièces réparées','Faire valider l’équipement']],
    ['Le défi des trois sceaux','Trois instructeurs évaluent la maîtrise et le sang-froid.',['Obtenir le premier sceau','Réussir l’épreuve de déplacement','Réussir l’épreuve de précision','Présenter les trois résultats']]
  ]},
  { family: 'Valerion', chain: 'Le Devoir de Valerion', giver: 'Duc Adrien Valerion', rank: 'E', missions: [
    ['La garde du domaine','Le domaine Valerion réorganise ses patrouilles.',['Consulter le plan de garde','Inspecter les postes assignés','Recueillir les rapports des sentinelles','Remettre le rapport au duc']],
    ['La route des messagers','Des courriers officiels n’atteignent plus leur destination.',['Vérifier les lettres scellées','Retrouver le dernier relais','Accompagner le messager jusqu’au poste sûr','Obtenir le reçu de livraison']],
    ['Le conseil des bannières','Les officiers ne s’accordent pas sur une décision.',['Rencontrer les représentants','Comparer leurs propositions','Préparer une synthèse impartiale','Présenter la synthèse au conseil']]
  ]},
  { family: 'Gheno', chain: 'Le Sang du Trône', giver: 'Roi Raizen Gheno', rank: 'D', missions: [
    ['Convocation royale','Le roi Raizen Gheno convoque les membres reconnus de sa maison.',['Obtenir une audience au palais','Présenter la preuve de filiation','Écouter le devoir confié par le roi','Faire enregistrer la convocation']],
    ['Les clés d’Eldoria','Un ancien registre royal mentionne des clés confiées à plusieurs gardiens.',['Consulter le conservateur royal','Interroger les gardiens désignés','Vérifier l’authenticité des clés','Remettre le rapport au roi']],
    ['Le poids de la couronne','Une décision de la cour exige une médiation entre maisons nobles.',['Écouter les maisons concernées','Vérifier les revendications','Proposer un compromis au conseil','Présenter la décision finale à Raizen']]
  ]}
];

async function seedNobleHouseQuests(Quest) {
  const batch = [];
  for (const house of houses) {
    for (let i = 0; i < house.missions.length; i++) {
      const [title, context, steps] = house.missions[i];
      const objectives = steps.map((description, index) => ({
        title: description, description: description + ' Cette étape doit être confirmée avant la suivante.',
        kind: 'noble_house', target: 1, order: index + 1
      }));
      batch.push({
        title: title + ' — Maison ' + house.family,
        description: context + ' Chaîne « ' + house.chain + ' », confiée par ' + house.giver + '.',
        objective: objectives[0].description, objectives, type: 'POLITICAL',
        rank_required: house.rank,
        reward_col: house.family === 'Gheno' ? 650 + i * 150 : 220 + i * 80,
        reward_xp: house.family === 'Gheno' ? 450 + i * 100 : 180 + i * 60,
        chain: house.chain, step: i + 1, questGiverName: house.giver,
        location: "Empire Impérial d'Elion", zone: 'Eldoria',
        subLocation: house.family === 'Gheno' ? 'Palais Royal' : 'Quartier des Maisons Nobles',
        conditions: { sequentialObjectives: true, requiredFamily: house.family, nobleHouse: house.family, questGiver: house.giver, source: 'atr-noble-houses-v1' },
        rewards: { reputation: 10 + i * 5, nobleHouse: house.family }
      });
    }
  }
  let created = 0;
  for (let i = 0; i < batch.length; i += 20) {
    const result = await Quest.bulkCreate(batch.slice(i, i + 20), { ignoreDuplicates: true, returning: true });
    created += Array.isArray(result) ? result.length : 0;
  }
  console.log('[NOBLE HOUSES] ' + batch.length + ' family quests checked; inserted approximately ' + created + '.');
  return { catalogSize: batch.length, created };
}

module.exports = { houses, seedNobleHouseQuests };
