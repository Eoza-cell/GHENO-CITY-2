const { Quest, NPC, Player } = require('./database');
const questUtils = require('./quest-utils');

function clean(value, max = 500) {
  return String(value || '').replace(/[<>]/g, '').trim().slice(0, max);
}

function normalizeObjectives(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 8).map((item, index) => {
    if (typeof item === 'string') return { title: clean(item, 100), description: clean(item, 350), kind: 'story', target: 1 };
    return {
      title: clean(item?.title || 'Étape ' + (index + 1), 100),
      description: clean(item?.description || item?.details || '', 350),
      kind: clean(item?.kind || 'story', 30),
      target: Math.max(1, Math.min(100, Number(item?.target || 1)))
    };
  }).filter(item => item.title && item.description);
}

/**
 * Creates a real, persistent quest authored by an in-world NPC.
 * The caller must supply the narrative brief; this module validates and stores it.
 */
async function createNpcQuest({ npcId, npcName, player, title, description, objectives, type = 'SIDE', rank = 'E', rewardXp = 50, rewardCol = 25, location, zone, subLocation, conditions = {} }) {
  const npc = npcId ? await NPC.findByPk(npcId) : await NPC.findOne({ where: { name: npcName } });
  if (!npc) throw new Error('Le PNJ donneur de quête est introuvable.');
  if (player && (npc.location !== player.location || npc.subLocation !== player.subLocation)) {
    throw new Error('Le PNJ doit être présent dans la scène du joueur pour lui confier cette quête.');
  }
  const cleanTitle = clean(title, 120);
  const cleanDescription = clean(description, 1800);
  const steps = normalizeObjectives(objectives);
  if (cleanTitle.length < 5 || cleanDescription.length < 30 || steps.length < 2) {
    throw new Error('Une quête exige un titre, un contexte détaillé et au moins deux objectifs distincts.');
  }
  const safeRank = ['F','E','D','C','B','A','S','SS'].includes(String(rank).toUpperCase()) ? String(rank).toUpperCase() : 'E';
  const quest = await Quest.create({
    title: cleanTitle + ' — ' + Date.now().toString(36),
    description: cleanDescription,
    objective: steps[0].description,
    objectives: steps,
    type: ['SIDE','EVENT','SECRET','POLITICAL','HUNT','ECONOMY','ACADEMY','INVESTIGATION'].includes(String(type).toUpperCase()) ? String(type).toUpperCase() : 'SIDE',
    rank_required: safeRank,
    reward_xp: Math.max(0, Math.min(10000, Number(rewardXp) || 0)),
    reward_col: Math.max(0, Math.min(10000, Number(rewardCol) || 0)),
    questGiverId: npc.id,
    questGiverName: npc.name,
    location: location || npc.location,
    zone: zone || npc.zone,
    subLocation: subLocation || npc.subLocation,
    conditions
  });
  if (player) await questUtils.startQuest(player, quest.title);
  await npc.update({ questGiver: true });
  return quest;
}

async function offerQuestToPlayer(player, questId) {
  const quest = await Quest.findByPk(Number(questId));
  if (!quest) return { error: 'Cette mission n’existe plus.' };
  if (quest.questGiverId) {
    const npc = await NPC.findByPk(quest.questGiverId);
    if (!npc || npc.location !== player.location || npc.subLocation !== player.subLocation) {
      return { error: 'Le donneur de quête n’est pas présent ici.' };
    }
  }
  const line = await questUtils.startQuest(player, quest.title);
  return { quest, line: line || 'Cette mission est déjà active ou a déjà été terminée.' };
}

async function createContextualNpcQuest(player, npc) {
  const profile = clean([npc.role, npc.specialty, npc.description].filter(Boolean).join(' — '), 500);
  const profileText = clean([npc.role, npc.specialty].filter(Boolean).join(' '), 240).toLowerCase();
  let title = 'Une affaire à régler pour ' + npc.name;
  let description = npc.name + ', ' + (npc.role || 'un habitant') + ', sollicite ton aide. ' + clean(npc.description || '', 700) + ' Sa spécialité : ' + clean(npc.specialty || 'affaires locales', 120) + '. Il attend une intervention suivie et un rapport vérifiable.';
  let objectives;
  let type = 'SIDE';
  if (/capitaine|milice|garde|soldat|officier/.test(profileText)) {
    title = 'Patrouille et rapport d’Eldoria — ' + npc.name;
    objectives = [
      { title: 'Recevoir les consignes', description: 'Écouter les instructions de ' + npc.name + ' et relever la zone, les risques et les règles de patrouille.' },
      { title: 'Inspecter le secteur', description: 'Parcourir le secteur indiqué, observer les traces et identifier les faits sans engager inutilement un affrontement.' },
      { title: 'Rendre compte', description: 'Revenir auprès de ' + npc.name + ' et présenter les observations permettant à la milice de décider de la suite.' }
    ];
  } else if (/professeur|enseignant|directeur|maitre|maîtresse|academ|école|lycee/.test(profileText)) {
    title = 'Travail pratique de l’académie — ' + npc.name;
    type = 'ACADEMY';
    objectives = [
      { title: 'Obtenir le sujet', description: 'Écouter le cours ou le sujet confié par ' + npc.name + ' et noter les critères d’évaluation.' },
      { title: 'Réaliser les recherches', description: 'Consulter les ressources et interroger les personnes ou archives autorisées pour réunir des éléments fiables.' },
      { title: 'Présenter le travail', description: 'Remettre le résultat à ' + npc.name + ' et répondre à ses questions de vérification.' }
    ];
  } else if (/marchand|boutiquier|commerc|artisan|forgeron/.test(profileText)) {
    title = 'Commande spéciale — ' + npc.name;
    objectives = [
      { title: 'Clarifier la commande', description: 'Vérifier auprès de ' + npc.name + ' les quantités, la destination et les conditions de livraison.' },
      { title: 'Réunir les fournitures', description: 'Trouver les marchandises ou matériaux demandés auprès de sources adaptées.' },
      { title: 'Livrer et vérifier', description: 'Rapporter les fournitures à ' + npc.name + ' et faire contrôler la commande avant validation.' }
    ];
  } else if (/medecin|médecin|soigneur|alchimiste|herboriste/.test(profileText)) {
    title = 'Réapprovisionnement de l’infirmerie — ' + npc.name;
    objectives = [
      { title: 'Évaluer les besoins', description: 'Demander à ' + npc.name + ' quels remèdes ou ingrédients manquent et dans quelles conditions ils seront utilisés.' },
      { title: 'Trouver les ingrédients', description: 'Identifier et réunir les composants requis en respectant les consignes de conservation.' },
      { title: 'Remettre les composants', description: 'Présenter les ingrédients à ' + npc.name + ' pour vérification et inventaire.' }
    ];
  } else {
    objectives = [
      { title: 'Comprendre la demande', description: 'Écouter les détails de la demande de ' + npc.name + ' et identifier précisément le problème à résoudre.' },
      { title: 'Rassembler les éléments', description: 'Explorer le lieu indiqué et réunir les informations ou ressources nécessaires sans conclure prématurément.' },
      { title: 'Faire son rapport', description: 'Revenir auprès de ' + npc.name + ' et présenter les résultats afin qu’il puisse vérifier le travail accompli.' }
    ];
  }
  const quest = await createNpcQuest({
    npcId: npc.id, player, title,
    description: description + ' Profil du donneur : ' + profile,
    objectives, type, rank: player.rank || 'E',
    rewardXp: 90, rewardCol: 45,
    conditions: { giverMustBePresent: true, requireEvidenceBeforeReport: true, generatedFromNpcProfile: true }
  });
  return quest;
}

async function getNpcOffers(player) {
  const npcs = await NPC.findAll({ where: { location: player.location, subLocation: player.subLocation } });
  const ids = npcs.map(n => n.id);
  if (!ids.length) return [];
  return Quest.findAll({ where: { questGiverId: ids }, order: [['createdAt','DESC']], limit: 15 });
}

module.exports = { createNpcQuest, createContextualNpcQuest, offerQuestToPlayer, getNpcOffers, normalizeObjectives };
