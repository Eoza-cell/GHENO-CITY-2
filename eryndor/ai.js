'use strict';
const { init } = require('@heyputer/puter.js/src/init.cjs');
const LORE = 'Eryndor, mille ans après la Grande Rupture : sept civilisations, les Éveillés, royaumes, guildes, donjons, clans, académies, terres interdites et prophétie des sept sceaux. Aucun héros prédestiné.';
const RULES = 'Tu es le Maître des Archives d’Eryndor. Génère des fiches et des quêtes équilibrées. Chaque capacité a des limites et des coûts. Les récompenses correspondent au rang. Les quêtes ont objectifs vérifiables, conditions, complications et risques fictifs. Aucune victoire n’est garantie. Brouillon à valider. N’importe aucun élément de GHENO-CITY, ATR, GTA ou AETHERYS. Réponds uniquement en JSON valide.';
let client;
function getClient() {
 if (!process.env.PUTER_AUTH_TOKEN) throw new Error('PUTER_AUTH_TOKEN manquant.');
 if (!client) client = init(process.env.PUTER_AUTH_TOKEN);
 return client;
}
function getText(r) {
 let c = r;
 if (r && r.message) c = r.message.content;
 if (typeof c === 'string') return c;
 if (Array.isArray(c)) return c.map(x => typeof x === 'string' ? x : (x && x.text) || '').join('');
 return String(c || '');
}
async function generate(kind, request) {
 let shape;
 if (kind === 'fiche') shape = '{"type":"fiche","nom":"","race":"","age":"","origine":"","rang":"E","niveau":1,"classe":"","histoire":"","personnalite":"","stats":{"HP":100,"mana":50,"endurance":100,"force":5,"agilite":5,"intelligence":5,"volonte":5},"capacites":[{"nom":"","effet":"","limite":"","cout":""}],"equipement":[],"faiblesses":[],"potentiel_evolution":"","points_a_valider":[]}';
 else shape = '{"type":"quete","titre":"","rang":"E","lieu":"","contexte":"","objectif":"","conditions_reussite":[],"complications":[],"recompenses":{"or":0,"xp":0,"objets":[]},"duree_estimee":"","niveau_recommande":"","note_mj":""}';
 const prompt = RULES + '\nLORE : ' + LORE + '\nTYPE : ' + kind + '\nDEMANDE : ' + (request || 'Proposition équilibrée pour débutant.') + '\nFORMAT EXACT : ' + shape;
 const response = await getClient().ai.chat(prompt, { model: process.env.PUTER_MODEL || 'gpt-5-nano', temperature: 0.7 });
 let raw = getText(response).trim();
 raw = raw.replace(/^```json\s*/i, '').replace(/```$/,'');
 const a = raw.indexOf('{');
 const b = raw.lastIndexOf('}');
 if (a < 0 || b <= a) throw new Error('JSON IA inexploitable.');
 const data = JSON.parse(raw.slice(a, b + 1));
 if (data.type !== kind) throw new Error('Type IA incorrect.');
 return data;
}
module.exports = { generate, LORE };
