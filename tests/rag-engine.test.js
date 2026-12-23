// Test unitaire du moteur RAG sur un mini-monde synthétique (aucune BD requise).
const assert = require('assert');
const rag = require('../rag-engine');

rag._setDocuments({
  staticDocs: [
    { id: 'npc:1', type: 'npc', title: 'Capitaine Aldric Vance', location: 'Elion', subLocation: 'Bureau des Requêtes', text: 'Capitaine de la milice d\'Elion. Barbe grise, cicatrice à la tempe gauche, voix grave. Donne les missions de patrouille aux recrues.', tags: 'capitaine milice donneur de quêtes mission', importance: 3 },
    { id: 'npc:2', type: 'npc', title: 'Sergent Kaelen', location: 'Elion', subLocation: 'Poste de la milice', text: 'Sergent de rang E, cicatrice sur la joue gauche, lassé par la paperasse.', tags: 'sergent milice' },
    { id: 'npc:3', type: 'npc', title: 'Mira la Fleuriste', location: 'Elion', subLocation: 'Marché', text: 'Vend des fleurs et des herbes.', tags: 'marchande' },
    { id: 'law:1', type: 'law', title: 'Édit contre les violences sur la milice', realm: 'Elion', text: 'Frapper ou menacer un agent de la milice est puni de prison et d\'une lourde amende.', tags: 'loi justice agression', importance: 4 },
    { id: 'law:2', type: 'law', title: 'Taxe des marchés', realm: 'Elion', text: 'Chaque étal paie une taxe hebdomadaire.', tags: 'loi commerce' },
    { id: 'inst:1', type: 'institution', title: 'Milice d\'Elion', realm: 'Elion', text: 'Force de police de la cité. Recrute sur lettre de recommandation de l\'Académie ou d\'un noble. Poste central en centre-ville.', tags: 'milice recrutement police' },
    { id: 'quest:1', type: 'quest', title: 'Patrouille des Faubourgs', location: 'Elion', subLocation: 'Bureau des Requêtes', text: 'Première mission : escorter une charrette de grain dans le quartier sud. Donneur : Capitaine Aldric Vance.', tags: 'quête mission recrue' },
    { id: 'skill:1', type: 'skill', title: 'Lame d\'Éther', text: 'Technique de rang D : projette un arc d\'énergie tranchant.', tags: 'technique épée' },
    { id: 'ev:1', type: 'event', title: 'Agitation du quartier marchand', text: 'Des troubles agitent le quartier marchand du secteur sud.', tags: 'événement', importance: 3 }
  ],
  episodicDocs: [
    { id: 'memory:1', type: 'memory', title: 'Eoza — Poste de la milice', playerId: 'p1', location: 'Elion', subLocation: 'Poste de la milice', at: new Date(Date.now() - 2 * 86400000), text: 'Action : « Je lui donne un coup de pied ». Le sergent Kaelen a titubé et sifflé ses gardes.', importance: 3 },
    { id: 'memory:2', type: 'memory', title: 'Autre joueur — Marché', playerId: 'p2', location: 'Elion', subLocation: 'Marché', text: 'A acheté une épée au forgeron.', at: new Date() }
  ]
});

const present = ['Sergent Kaelen'];
const q = async (action, extra = {}) => rag.retrieve({ action, location: 'Elion', subLocation: 'Poste de la milice', playerId: 'p1', presentNpcNames: present, sceneTail: 'Le sergent te fixe, attendant que tu parles.', ...extra });
const titles = (r) => r.map(x => x.doc.title);

(async () => {
  // 1) Entité nommée / rôle : « capitaine » ramène le capitaine et sa quête
  let r = await q('Je veux parler au capitaine pour commencer ma mission.');
  console.log('capitaine  ->', titles(r));
  assert(titles(r).includes('Capitaine Aldric Vance'), 'capitaine absent');
  assert(titles(r).includes('Patrouille des Faubourgs'), 'quête absente');

  // 2) Violence : la loi et la milice remontent, pas la taxe des marchés
  r = await q('Je donne un coup de pied au sergent');
  console.log('coup       ->', titles(r));
  assert(titles(r).includes('Édit contre les violences sur la milice'), 'loi absente');
  assert(!titles(r).includes('Taxe des marchés'), 'taxe hors sujet');
  assert(titles(r).some(t => t.startsWith('Eoza')), 'souvenir du joueur absent');

  // 3) Cloisonnement : le souvenir d'un autre joueur ne fuit jamais
  r = await q('J\'achète une épée');
  console.log('épée       ->', titles(r));
  assert(!titles(r).includes('Autre joueur — Marché'), 'fuite de souvenir inter-joueurs');

  // 4) Action vide de sens (« Hum ») : la scène sert de requête, pas de crash, pas de bruit
  r = await q('Hum');
  console.log('hum        ->', titles(r));
  assert(r.length <= 9);

  // 5) Mise en forme : budget respecté, canon/souvenir distingués
  const text = rag.format(await q('Je veux parler au capitaine pour commencer ma mission.'), 900);
  assert(text.length <= 900, 'budget dépassé: ' + text.length);
  assert(/\[CANON · Personnage/.test(text));
  console.log('\n' + text);

  // 6) Accents / pluriels
  assert.deepStrictEqual(rag.tokenize('Les Miliciens ÉCOUTENT'), rag.tokenize('milicien écoutent'));
  console.log('\nOK — tous les tests passent.');
})().catch(e => { console.error('ÉCHEC:', e.message); process.exit(1); });