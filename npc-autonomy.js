'use strict';

const { DataTypes } = require('sequelize');
const { sequelize, NPC } = require('./database');

const NPCCharacterState = sequelize.define('NPCCharacterState', {
  npcId: { type: DataTypes.INTEGER, primaryKey: true },
  level: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },
  xp: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  rank: { type: DataTypes.STRING, allowNull: false, defaultValue: 'E' },
  characterClass: { type: DataTypes.STRING, allowNull: false, defaultValue: 'Aventurier' },
  strength: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 10 },
  agility: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 10 },
  intelligence: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 10 },
  defense: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 5 },
  health: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
  maxHealth: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 100 },
  mana: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 50 },
  maxMana: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 50 },
  gold: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 50 },
  inventory: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
  skills: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
  ambition: { type: DataTypes.TEXT, allowNull: false, defaultValue: '{}' },
  ambitionHistory: { type: DataTypes.TEXT, allowNull: false, defaultValue: '[]' },
  currentGoal: { type: DataTypes.STRING, allowNull: false, defaultValue: 'Trouver sa voie' },
  goalProgress: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  lastAction: { type: DataTypes.STRING, allowNull: true },
  lastActionAt: { type: DataTypes.DATE, allowNull: true },
  lastSimulatedAt: { type: DataTypes.DATE, allowNull: true }
}, { indexes: [{ fields: ['level'] }, { fields: ['rank'] }] });

function parse(value, fallback) {
  try { return typeof value === 'string' ? JSON.parse(value || '') : (value ?? fallback); }
  catch { return fallback; }
}
function stableNumber(value) {
  let h = 2166136261;
  for (const ch of String(value)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h >>> 0;
}
function classify(npc) {
  const text = [npc.role, npc.specialty, npc.description].join(' ').toLowerCase();
  if (/roi|reine|prince|princesse|noble|conseiller|ministre|diplomat/.test(text)) return 'politique';
  if (/marchand|commerc|artisan|forgeron|boutiquier|banquier/.test(text)) return 'commerce';
  if (/professeur|enseignant|étudiant|eleve|élève|académ|chercheur|mage/.test(text)) return 'savoir';
  if (/médecin|medecin|soigneur|guérisseur|guerisseur|alchimiste|herboriste/.test(text)) return 'soin';
  if (/explorateur|éclaireur|eclaireur|chasseur|aventurier|éclaireuse/.test(text)) return 'exploration';
  if (/garde|soldat|chevalier|capitaine|guerrier|épéiste|epeiste|assassin|mercenaire/.test(text)) return 'combat';
  return 'vie';
}
const AMBITIONS = {
  combat: [
    ['Devenir un combattant reconnu', 'Prouver sa valeur et maîtriser son art', 'S’entraîner régulièrement'],
    ['Obtenir un rang supérieur', 'Se mesurer à des adversaires plus exigeants', 'Accomplir des missions adaptées'],
    ['Fonder sa propre compagnie', 'Rassembler des alliés dignes de confiance', 'Gagner une réputation solide']
  ],
  savoir: [
    ['Devenir une référence dans sa discipline', 'Comprendre ce que les autres ignorent', 'Étudier et pratiquer chaque semaine'],
    ['Découvrir une technique oubliée', 'Faire progresser les connaissances', 'Consulter les archives et expérimenter'],
    ['Diriger une institution', 'Former une nouvelle génération', 'Obtenir reconnaissance et responsabilités']
  ],
  commerce: [
    ['Bâtir une entreprise prospère', 'Assurer son indépendance', 'Développer son activité'],
    ['Contrôler une route commerciale', 'Sécuriser les échanges et les alliances', 'Élargir son réseau'],
    ['Devenir une puissance économique', 'Influencer le marché sans le détruire', 'Accumuler capital et réputation']
  ],
  politique: [
    ['Accroître son influence', 'Faire entendre sa voix', 'Nouer des alliances durables'],
    ['Obtenir une fonction de pouvoir', 'Servir ses intérêts ou sa cause', 'Gagner la confiance des décideurs'],
    ['Marquer l’histoire de son royaume', 'Transformer durablement son territoire', 'Construire un héritage']
  ],
  soin: [
    ['Devenir un soigneur réputé', 'Protéger les habitants', 'Perfectionner ses traitements'],
    ['Créer un remède exceptionnel', 'Résoudre un problème médical majeur', 'Étudier et réunir des ingrédients'],
    ['Ouvrir un centre de soins', 'Rendre les traitements accessibles', 'Former des apprentis']
  ],
  exploration: [
    ['Cartographier des terres inconnues', 'Comprendre le monde au-delà des routes sûres', 'Explorer par étapes'],
    ['Découvrir un lieu légendaire', 'Élucider un mystère ancien', 'Réunir des indices fiables'],
    ['Créer une compagnie d’exploration', 'Partager les découvertes et protéger son équipe', 'Recruter des compagnons']
  ],
  vie: [
    ['Construire une vie stable', 'Protéger ses proches et trouver sa place', 'Améliorer son quotidien'],
    ['Devenir une personne influente localement', 'Aider sa communauté', 'Tisser des liens et tenir ses engagements'],
    ['Laisser un héritage', 'Créer quelque chose qui lui survivra', 'Économiser et préparer son projet']
  ]
};
function initialAmbition(npc, kind) {
  const list = AMBITIONS[kind] || AMBITIONS.vie;
  const index = stableNumber(npc.id + ':' + npc.name) % list.length;
  const [title, motive, step] = list[index];
  return { title, motive, step, stage: 1, progress: 0, startedAt: new Date().toISOString() };
}
function rankForLevel(level) {
  if (level >= 75) return 'SS';
  if (level >= 55) return 'S';
  if (level >= 35) return 'A';
  if (level >= 22) return 'B';
  if (level >= 12) return 'C';
  if (level >= 5) return 'D';
  return 'E';
}
function actionFor(kind, seed) {
  const choices = {
    combat: ['Entraînement technique', 'Sparring encadré', 'Étude d’une technique'],
    savoir: ['Étude approfondie', 'Recherche en bibliothèque', 'Pratique spécialisée'],
    commerce: ['Gestion de son activité', 'Négociation commerciale', 'Recherche de fournisseurs'],
    politique: ['Entretien stratégique', 'Négociation d’alliance', 'Travail au service du royaume'],
    soin: ['Pratique médicale', 'Étude des remèdes', 'Préparation de traitements'],
    exploration: ['Repérage d’un itinéraire', 'Étude de cartes', 'Préparation d’expédition'],
    vie: ['Travail quotidien', 'Service rendu au voisinage', 'Apprentissage personnel']
  };
  const list = choices[kind] || choices.vie;
  return list[seed % list.length];
}
function gainsFor(kind) {
  return ({
    combat: { strength: 2, agility: 2, defense: 1, xp: 22 },
    savoir: { intelligence: 2, mana: 2, xp: 20 },
    commerce: { intelligence: 1, gold: 12, xp: 18 },
    politique: { intelligence: 1, gold: 5, xp: 18 },
    soin: { intelligence: 2, mana: 1, xp: 19 },
    exploration: { agility: 2, intelligence: 1, xp: 20 },
    vie: { intelligence: 1, defense: 1, gold: 3, xp: 12 }
  })[kind] || { xp: 12 };
}
async function initializeNpcAutonomy() {
  await NPCCharacterState.sync();
  console.log('[NPC-AUTONOMY] Table persistante prête.');
}
async function ensureNpcState(npc) {
  let state = await NPCCharacterState.findByPk(npc.id);
  if (state) return state;
  const kind = classify(npc);
  const ambition = initialAmbition(npc, kind);
  state = await NPCCharacterState.create({
    npcId: npc.id,
    characterClass: npc.specialty || npc.role || 'Aventurier',
    strength: Math.max(1, Number(npc.strength) || 10),
    agility: Math.max(1, Number(npc.agility) || 10),
    intelligence: Math.max(1, Number(npc.intelligence) || 10),
    defense: Math.max(1, Number(npc.defense) || 5),
    health: Math.max(1, Number(npc.health) || 100),
    maxHealth: Math.max(1, Number(npc.maxHealth) || 100),
    ambition: JSON.stringify(ambition),
    currentGoal: ambition.step
  });
  return state;
}
async function simulateNpcAutonomy(options = {}) {
  const limit = Math.max(1, Math.min(1000, Number(options.limit) || 1000));
  const npcs = await NPC.findAll({ order: [['id', 'ASC']], limit });
  const now = new Date();
  let acted = 0;
  let leveled = 0;
  for (const npc of npcs) {
    const state = await ensureNpcState(npc);
    const last = state.lastSimulatedAt ? new Date(state.lastSimulatedAt).getTime() : 0;
    if (last && now.getTime() - last < 5.5 * 60 * 60 * 1000) continue;

    const kind = classify(npc);
    const seed = stableNumber(npc.id + ':' + state.level + ':' + state.goalProgress + ':' + now.toISOString().slice(0, 10));
    const action = actionFor(kind, seed);
    const gains = gainsFor(kind);
    const updates = {
      xp: Number(state.xp || 0) + gains.xp,
      lastAction: action,
      lastActionAt: now,
      lastSimulatedAt: now
    };
    for (const stat of ['strength', 'agility', 'intelligence', 'defense']) {
      if (gains[stat]) updates[stat] = Math.min(9999, Number(state[stat] || 0) + gains[stat]);
    }
    if (gains.gold) updates.gold = Math.min(999999999, Number(state.gold || 0) + gains.gold);
    if (gains.mana) updates.mana = Math.min(Number(state.maxMana || 50), Number(state.mana || 0) + gains.mana);

    let nextLevel = Number(state.level || 1);
    let nextXp = updates.xp;
    while (nextLevel < 100 && nextXp >= 100 + nextLevel * 35) {
      nextXp -= 100 + nextLevel * 35;
      nextLevel += 1;
      leveled += 1;
      updates.maxHealth = Math.min(999999, Number(state.maxHealth || 100) + 5);
      updates.health = Math.min(Number(updates.maxHealth), Number(state.health || 100) + 5);
    }
    updates.level = nextLevel;
    updates.xp = nextXp;
    updates.rank = rankForLevel(nextLevel);

    const ambition = parse(state.ambition, initialAmbition(npc, kind));
    const history = parse(state.ambitionHistory, []);
    const progressGain = kind === 'combat' ? 3 : kind === 'politique' ? 2 : 2;
    let progress = Math.min(100, Number(state.goalProgress || ambition.progress || 0) + progressGain);
    let currentGoal = state.currentGoal || ambition.step;
    if (progress >= 100) {
      history.push({ title: ambition.title, completedAt: now.toISOString(), level: nextLevel });
      const list = AMBITIONS[kind] || AMBITIONS.vie;
      const next = list[(Number(ambition.stage || 1)) % list.length];
      ambition.stage = Number(ambition.stage || 1) + 1;
      ambition.title = next[0];
      ambition.motive = next[1];
      ambition.step = next[2];
      ambition.progress = 0;
      ambition.startedAt = now.toISOString();
      currentGoal = ambition.step;
      progress = 0;
    }
    ambition.progress = progress;
    updates.ambition = JSON.stringify(ambition);
    updates.ambitionHistory = JSON.stringify(history.slice(-30));
    updates.goalProgress = progress;
    updates.currentGoal = currentGoal;
    await state.update(updates);

    // Keep the autonomous ambition visible to dialogue, memory and scene systems.
    // Loaded lazily to avoid a module-load cycle with world-engine.js.
    const { NPCProfile, NPCMemory } = require('./world-engine');
    const profile = await NPCProfile.findByPk(npc.id);
    if (profile) await profile.update({ ambitions: JSON.stringify([ambition.title, ambition.motive]) });
    const memory = await NPCMemory.findByPk(npc.id);
    if (memory) {
      const memories = parse(memory.memories, []);
      memories.push({ type: 'autonomous_goal', entry: action + ' — objectif : ' + ambition.title + ' (' + progress + '%).', at: now.toISOString() });
      await memory.update({
        goals: JSON.stringify([ambition.title, ambition.step]),
        memories: JSON.stringify(memories.slice(-40))
      });
    }

    // Mirror combat-relevant growth onto the existing NPC record so current scene
    // and battle systems can read the stronger attributes without changing their APIs.
    await npc.update({
      powerLevel: Math.max(Number(npc.powerLevel || 1), nextLevel * 5 + Number(updates.strength || state.strength) + Number(updates.agility || state.agility)),
      strength: updates.strength ?? state.strength,
      agility: updates.agility ?? state.agility,
      intelligence: updates.intelligence ?? state.intelligence,
      defense: updates.defense ?? state.defense,
      health: Math.min(Number(updates.maxHealth || state.maxHealth), Number(updates.health ?? state.health)),
      maxHealth: updates.maxHealth ?? state.maxHealth
    });
    acted += 1;
  }
  if (acted) console.log('[NPC-AUTONOMY] Cycle:', acted, 'PNJ actifs,', leveled, 'niveau(x) gagné(s).');
  return { processed: npcs.length, acted, leveled };
}
module.exports = { NPCCharacterState, initializeNpcAutonomy, simulateNpcAutonomy, classify, rankForLevel };
