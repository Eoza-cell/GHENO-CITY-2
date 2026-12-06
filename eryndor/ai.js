'use strict';
const { init } = require('@heyputer/puter.js/src/init.cjs');

const LORE = [
  '⚔️ LES CHRONIQUES DU CHAOS — L’ÈRE DES ÉVEILLÉS',
  'PROLOGUE — Il y a 1 000 ans, Eryndor était gouverné par sept grandes civilisations : humains, elfes, démons, dragons, esprits, nains et anciennes divinités. Elles vivaient dans un équilibre fragile jusqu’à la Grande Rupture : le ciel s’est déchiré, des portails mystérieux sont apparus, des créatures inconnues ont envahi le monde, des royaumes ont disparu et des civilisations ont été réduites en cendres. Pour survivre, certains individus ont développé des capacités extraordinaires : magie, force surnaturelle, maîtrise des éléments et compétences mystérieuses. Ils furent appelés les Éveillés.',
  'CHAPITRE I — Mille ans après la Grande Rupture, le monde s’est reconstruit. Eryndor comprend des royaumes dirigés par des rois et des empereurs, des guildes qui recrutent des aventuriers, des donjons remplis de monstres et de trésors, des clans aux pouvoirs héréditaires, des académies où les Éveillés apprennent à maîtriser leurs capacités et des terres interdites où même les guerriers les plus puissants hésitent à s’aventurer.',
  'CHAPITRE II — Des événements étranges se produisent : des donjons changent de niveau sans explication, des monstres apparaissent dans des régions autrefois paisibles et certaines personnes développent des capacités jamais recensées. Une ancienne prophétie refait surface : « Lorsque les sept sceaux trembleront, celui qui ne possède aucune lumière pourra devenir le réceptacle de toutes les ténèbres. Et le monde connaîtra soit sa renaissance, soit sa dernière nuit. » Personne ne connaît le sens réel de cette prophétie.',
  'CHAPITRE III — Chaque personnage commence avec un nom et une identité, une race, un niveau, des HP, du mana, de l’endurance, des capacités, un équipement de départ et un potentiel d’évolution. Les voies possibles incluent chevalier, mage, assassin, aventurier, forgeron, guérisseur ou une classe originale soumise à validation.',
  'PRINCIPE DU RP — Il n’existe aucun héros prédestiné. Chaque personnage possède son histoire, ses ambitions, ses faiblesses et ses secrets. Les joueurs peuvent rechercher richesse, puissance, vengeance, connaissance ou tranquillité, former des alliances, rejoindre des guildes, explorer des donjons, affronter des créatures fantastiques et participer à des conflits entre royaumes. Personne ne naît légendaire : on le devient.'
].join('\n\n');

const RULES = [
  'Tu es ERYNDOR CORE, le Maître des Archives d’ERYNDOR. Tu génères des fiches, des quêtes et des rapports de quête pour ce jeu de rôle WhatsApp.',
  'Respecte strictement le lore canonique ci-dessus. N’intègre aucun élément de GHENO-CITY, ATR, GTA ou AETHERYS.',
  'Le monde est cohérent, exigeant, réaliste dans ses conséquences et impartial. Aucun personnage n’est prédestiné, invincible ou automatiquement exceptionnel.',
  'Chaque capacité possède des limites, des conditions et un coût. Les statistiques doivent être cohérentes avec le niveau et le rang. Les récompenses doivent correspondre à la difficulté.',
  'Une quête comporte un contexte, un objectif vérifiable, des conditions de réussite, des complications possibles et des récompenses équilibrées. Une réussite n’est jamais garantie et dépendra des décisions et de l’évaluation du maître du jeu.',
  'L’IA est stricte et ne favorise personne. Les échecs ont des conséquences fictives durables, mais reste non graphique et sans gore. Ne donne pas de conseils applicables à la violence réelle.',
  'Les créations sont des BROUILLONS. Seul un administrateur peut les valider. Tu ne modifies jamais directement NECROBANK, les soldes, les points, l’expérience ou les inventaires. Tu ne valides jamais une quête et ne décides jamais d’un paiement. Tu rédiges seulement un rapport à partir des faits fournis.',
  'Réponds uniquement par un JSON valide, sans Markdown ni texte autour.',
  'Format fiche : {"type":"fiche","nom":"","race":"","age":"","origine":"","rang":"E","niveau":1,"classe":"","description":"","personnalite":"","histoire":"","stats":{"HP":100,"mana":50,"endurance":100,"force":5,"agilite":5,"intelligence":5,"volonte":5},"capacites":[{"nom":"","effet":"","limite":"","cout":""}],"equipement":[],"faiblesses":[],"potentiel_evolution":"","points_a_valider":[]}',
  'Format quête : {"type":"quete","titre":"","rang":"E","lieu":"","contexte":"","objectif":"","conditions_reussite":[],"complications":[],"risques_fictifs":"","recompenses":{"or":0,"xp":0,"objets":[]},"duree_estimee":"","niveau_recommande":"","note_mj":""}',
  'Format rapport : {"type":"rapport","nom_quete":"","rang_quete":"","chasseur":"","rang_chasseur":"","resultat":"À CONFIRMER","hp_final":null,"hp_max":null,"endurance_finale":null,"endurance_max":null,"resume_evenements":"","recompenses_proposees":{"reputation":0,"or":0,"xp":0,"objets":[]},"note_guilde":"","informations_manquantes":[]}',
  'Si des informations manquent, fais des hypothèses prudentes et note-les dans points_a_valider, note_mj ou informations_manquantes. Ne fabrique jamais les HP, récompenses ou résultats d’une quête passée. Équilibre les propositions pour les débutants.'
].join('\n\n');

let client;
function getClient() {
  if (!process.env.PUTER_AUTH_TOKEN) throw new Error('PUTER_AUTH_TOKEN manquant.');
  if (!client) client = init(process.env.PUTER_AUTH_TOKEN);
  return client;
}
function getText(response) {
  let content = response;
  if (response && response.message) content = response.message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(function(part) { return typeof part === 'string' ? part : (part && part.text) || ''; }).join('');
  return String(content || '');
}
async function generate(kind, request) {
  let shape;
  if (kind === 'fiche') shape = '{"type":"fiche","nom":"","race":"","age":"","origine":"","rang":"E","niveau":1,"classe":"","description":"","personnalite":"","histoire":"","stats":{"HP":100,"mana":50,"endurance":100,"force":5,"agilite":5,"intelligence":5,"volonte":5},"capacites":[{"nom":"","effet":"","limite":"","cout":""}],"equipement":[],"faiblesses":[],"potentiel_evolution":"","points_a_valider":[]}';
  else if (kind === 'rapport') shape = '{"type":"rapport","nom_quete":"","rang_quete":"","chasseur":"","rang_chasseur":"","resultat":"À CONFIRMER","hp_final":null,"hp_max":null,"endurance_finale":null,"endurance_max":null,"resume_evenements":"","recompenses_proposees":{"reputation":0,"or":0,"xp":0,"objets":[]},"note_guilde":"","informations_manquantes":[]}';
  else if (kind === 'quete') shape = '{"type":"quete","titre":"","rang":"E","lieu":"","contexte":"","objectif":"","conditions_reussite":[],"complications":[],"risques_fictifs":"","recompenses":{"or":0,"xp":0,"objets":[]},"duree_estimee":"","niveau_recommande":"","note_mj":""}';
  else throw new Error('Type de création inconnu.');
  const prompt = RULES + '\n\nLORE :\n' + LORE + '\n\nTYPE DEMANDÉ : ' + kind + '\nDEMANDE : ' + (request || 'Propose une création équilibrée pour un débutant.') + '\nFORMAT JSON : ' + shape;
  const response = await getClient().ai.chat(prompt, { model: process.env.PUTER_MODEL || 'gpt-5-nano', temperature: 0.7 });
  let raw = getText(response).trim();
  raw = raw.replace(/^```json\s*/i, '').replace(/```$/, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('JSON IA inexploitable.');
  const data = JSON.parse(raw.slice(start, end + 1));
  if (data.type !== kind) throw new Error('Type IA incorrect.');
  return data;
}
module.exports = { generate, LORE };
