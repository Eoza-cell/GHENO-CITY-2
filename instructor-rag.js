'use strict';

// ATR Instructor RAG: compact local knowledge retrieval.
// It needs no external API, vector service or new database. Validated exchange
// history continues to come from the existing PostgreSQL PlayerMemory table.
// Retrieval is hybrid lexical (French normalization, domain synonyms, phrase
// boosts); it deliberately does not invent mechanics or alter game state.

const KNOWLEDGE = [
  { id:'role-and-teaching', topic:'pedagogy', text:"L'instructeur est un personnage actif qui enseigne progressivement. Il réagit à la situation présente, explique brièvement les conséquences et laisse au joueur le contrôle exclusif de son personnage. Il ne décide jamais à sa place." },
  { id:'action-arbitration', topic:'rules', text:"Arbitrer une action complète dans l'ordre où elle est décrite. Distinguer intention, action tentée et résultat réellement possible. Ne pas transformer une action en une autre. Si une information essentielle manque, demander une précision et ne pas valider l'échange." },
  { id:'scene-continuity', topic:'continuity', text:"La continuité de la scène est prioritaire : conserver le lieu, les positions relatives, les états, les conséquences déjà établies et les événements du dernier échange. Ne pas réinitialiser la scène et ne pas introduire de nouveau personnage ou lieu sans justification." },
  { id:'game-stats', topic:'stats', text:"Les statistiques du personnage sont des données officielles fournies par le moteur. Les utiliser comme facteurs de résolution abstraits, sans les modifier ni en inventer. Une statistique élevée ne garantit pas automatiquement la réussite." },
  { id:'abilities-and-costs', topic:'resources', text:"Une capacité ne peut être utilisée que si elle existe dans les données du personnage et si ses conditions de jeu sont remplies. Ne jamais inventer une capacité, un objet, une ressource, un coût ou une dépense. Si les données ne sont pas disponibles, ne pas valider un effet chiffré." },
  { id:'opponent-agency', topic:'npc', text:"L'instructeur possède sa propre initiative et doit réagir de façon cohérente à chaque échange. Sa décision dépend de l'état actuel de la scène et de l'historique. Il ne réussit pas automatiquement et ne peut pas ignorer les conséquences déjà établies." },
  { id:'fair-outcomes', topic:'balance', text:"Les résultats doivent rester proportionnés aux statistiques, aux états et aux règles disponibles. Ne pas garantir la réussite du joueur ou de l'instructeur. Une action invalide ne cause aucun dégât et ne fait pas progresser le tutoriel." },
  { id:'training-safety', topic:'safety', text:"Le cadre est une simulation d'entraînement fictive. Garder les conséquences modérées et non graphiques. Aucune blessure détaillée, aucune issue mortelle et aucune escalade inutile. L'objectif est pédagogique." },
  { id:'progression', topic:'progression', text:"Un échange ne compte que si action_valid vaut true. Ne pas annoncer la fin avant le troisième échange valide. Une action ambiguë ou impossible reçoit action_valid false et une question brève. Ne jamais attribuer de progression pour une simple intention." },
  { id:'json-contract', topic:'format', text:"Répondre uniquement avec un objet JSON valide contenant narrative (texte), action_valid (booléen) et health_change (entier entre -10 et 0). Utiliser zéro si aucune conséquence crédible. Le moteur valide et applique ensuite les changements ; la narration seule ne modifie jamais les statistiques." }
];

const STOP = new Set(('alors avec apres avant dans pour vers chez depuis contre entre sous sur sans une des les aux est sont etre avoir faire cela ceci que qui quoi comment pourquoi mon ma mes ton ta tes son sa ses nous vous ils elles leur leurs joueur personnage instructeur action').split(/\s+/));
const SYNONYMS = {
  action:['mouvement','tentative','intention','enchaînement','sequence'],
  continuité:['historique','position','etat','precedent','scene'],
  statistiques:['stats','force','agilite','intelligence','defense','pv'],
  capacité:['competence','pouvoir','sort','technique','aptitude','ressource'],
  progression:['exercice','etape','validation','echange','tutoriel'],
  instructeur:['adversaire','pnj','personnage','superviseur'],
  résultat:['consequence','effet','reussite','echec','arbitrage']
};

function fold(value) {
  return String(value || '').toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function terms(value) {
  return fold(value).split(/\s+/).filter(term => term.length > 2 && !STOP.has(term));
}
function expand(queryTerms) {
  const expanded = new Set(queryTerms);
  for (const [root, variants] of Object.entries(SYNONYMS)) {
    if (queryTerms.some(term => term === fold(root) || variants.some(v => term === fold(v)))) {
      expanded.add(fold(root));
      variants.forEach(value => expanded.add(fold(value)));
    }
  }
  return expanded;
}

function retrieveFromCorpus(query, limit = 5) {
  const queryTerms = expand(terms(query));
  return KNOWLEDGE.map(document => {
    const normalized = fold(document.text);
    const frequencies = new Map();
    for (const term of terms(normalized)) frequencies.set(term, (frequencies.get(term) || 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const count = frequencies.get(term) || 0;
      if (count) score += 1 + Math.log(1 + count);
      if (term.length > 5 && normalized.includes(term)) score += 0.35;
    }
    const phrase = fold(query);
    if (phrase.length > 8 && normalized.includes(phrase)) score += 4;
    return { ...document, score };
  }).filter(document => document.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, Math.min(8, Number(limit) || 5)));
}

async function retrieveInstructorKnowledge({ actionText, player, history = [], limit = 6 } = {}) {
  const recentHistory = history.slice(-3)
    .map(entry => [entry.action, entry.result].join(' ')).join(' ');
  const query = [actionText, player?.class, player?.derivative, player?.occupation, recentHistory]
    .filter(Boolean).join(' ');
  const documents = retrieveFromCorpus(query, limit);
  const context = documents.map((document, index) =>
    '[' + (index + 1) + ' | ' + document.topic + ' | ' + document.id + '] ' + document.text
  ).join('\n');
  console.log('[INSTRUCTOR-RAG] retrieved=' + documents.map(document => document.id).join(','));
  return {
    context: context || KNOWLEDGE[0].text,
    sources: documents.map(document => document.id),
    count: documents.length
  };
}

module.exports = { retrieveInstructorKnowledge, retrieveFromCorpus };
