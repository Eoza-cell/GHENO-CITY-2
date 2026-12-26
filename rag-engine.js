'use strict';
/**
 * ATR RAG ENGINE — récupération de savoir pour le Maître du Jeu.
 *
 * Pourquoi ce moteur :
 *  - l'ancien RAG ne contenait jamais rien (index alimenté seulement par Upstash, désactivé) ;
 *  - le lore était injecté en bloc (10 000 car. tronqués au hasard) au lieu d'être choisi selon l'action ;
 *  - la requête n'était que l'action brute (« Oui », « Je marche ») sans le contexte de la scène.
 *
 * Fonctionnement :
 *  1. Base de connaissances construite depuis la BD (royaumes, lieux, factions, lois, PNJ, quêtes,
 *     techniques, événements...) + mémoire épisodique (souvenirs validés, fins de narration, souvenirs de PNJ).
 *  2. Recherche hybride : BM25 (mots-clés, accents/pluriels normalisés, titres pondérés)
 *     + embeddings optionnels (RAG_DENSE=true), fusionnés par Reciprocal Rank Fusion.
 *  3. Liaison d'entités : un nom cité dans l'action (« Kaelen », « Bureau des Requêtes ») force le document.
 *  4. Boosts : même sous-lieu / même royaume, intention de l'action (combat → lois, mission → quêtes...),
 *     fraîcheur pour les souvenirs, cloisonnement par joueur.
 *  5. Diversité (pas de doublons, quotas par type) et budget de caractères strict.
 *  6. Sortie séparée en [CANON] (faits officiels) et [SOUVENIR] (rappels), avec consigne anti-invention.
 *
 * Fonctionne sans aucun modèle d'embedding (aucun téléchargement, quelques Mo de RAM).
 */

const CFG = {
    maxChars: Math.max(800, Number(process.env.RAG_MAX_CHARS || 3200)),
    topK: Math.max(3, Math.min(Number(process.env.RAG_TOP_K || 9), 16)),
    perDocChars: Math.max(160, Number(process.env.RAG_DOC_CHARS || 380)),
    staticTtlMs: Number(process.env.RAG_STATIC_TTL_MS || 10 * 60 * 1000),
    episodicTtlMs: Number(process.env.RAG_EPISODIC_TTL_MS || 60 * 1000),
    halfLifeDays: Number(process.env.RAG_HALF_LIFE_DAYS || 21),
    dense: String(process.env.RAG_DENSE || '').toLowerCase() === 'true',
    minRelative: Number(process.env.RAG_MIN_RELATIVE || 0.3),
    minAbsolute: Number(process.env.RAG_MIN_ABSOLUTE || 1.0),
    rrfK: 60
};

// ───────────────────────── Texte : normalisation, tokens, racinisation légère ─────────────────────────

const STOP = new Set(('le la les un une des du de d l au aux et ou mais donc or ni car que qui quoi dont où ou ce cet cette ces ' +
    'mon ma mes ton ta tes son sa ses notre nos votre vos leur leurs je tu il elle on nous vous ils elles me te se lui y en ' +
    'a ai as avons avez ont est es suis sommes etes sont ete etre avoir fait faire dans sur sous par pour avec sans chez vers ' +
    'entre plus moins tres pas ne non oui si aussi comme quand puis alors tout tous toute toutes cela ca c qu s j m t n ' +
    'veux voudrais vais va vas peux peut hum euh ok ah oh bon bien encore deja').split(/\s+/));

function fold(value) {
    return String(value || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[’'`]/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function stem(word) {
    let w = word;
    if (w.length <= 3) return w;
    if (w.endsWith('aux') && w.length > 4) w = w.slice(0, -3) + 'al';
    else if (w.endsWith('eaux')) w = w.slice(0, -1);
    else if (w.endsWith('s') || w.endsWith('x')) w = w.slice(0, -1);
    if (w.length > 5 && w.endsWith('e')) w = w.slice(0, -1);
    if (w.length >= 8) {
        for (const suf of ['ement', 'ation', 'ition', 'ique', 'ence', 'ance', 'eur', 'ite']) {
            if (w.endsWith(suf) && w.length - suf.length >= 4) { w = w.slice(0, -suf.length); break; }
        }
    }
    return w;
}

// Verbes très génériques : ils décrivent le geste du joueur, pas le sujet à documenter.
const FILLER = new Set(('marche marches marcher avance avancer regarde regarder observe observer attends attendre entre entrer rentre rentrer ' +
    'sors sortir vais aller allons suis suivre cherche chercher prends prendre donne donner dis dire demande demander pense penser parle parler ' +
    'veux voudrais souhaite voir vois reste rester').split(/\s+/));

function tokenize(text) {
    const out = [];
    for (const word of String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
        if (!word) continue;
        const raw = fold(word);
        if (!raw || raw.length < 2 || STOP.has(raw)) continue;
        if (FILLER.has(raw) && !(raw === 'marche' && word !== 'marche')) continue;
        out.push(stem(raw));
    }
    return out;
}

function clip(text, max) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t.replace(/\.{2,}$/, '.');
    const cut = t.slice(0, max);
    const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    const body = (lastStop > max * 0.55 ? cut.slice(0, lastStop + 1) : cut.replace(/\s+\S*$/, '')).replace(/[.…\s]+$/, '');
    return body + '…';
}

// ───────────────────────── Base de documents ─────────────────────────

const state = {
    staticDocs: [],
    episodicDocs: [],
    docs: [],
    postings: new Map(),     // terme -> Map(index doc -> tf)
    docLen: [],
    avgLen: 1,
    entityDocs: [],          // index des documents « entité » (liaison de noms)
    staticAt: 0,
    episodicAt: 0,
    refreshing: null,
    dense: new Map()         // id -> vecteur (embeddings optionnels)
};

const ENTITY_TYPES = new Set(['npc', 'location', 'faction', 'institution', 'kingdom', 'school', 'quest', 'region', 'place']);
const CANON_TYPES = new Set(['action_rule', 'npc', 'location', 'faction', 'institution', 'kingdom', 'school', 'quest', 'region', 'place',
    'law', 'discipline', 'order', 'event', 'conflict', 'skill']);

const TYPE_LABEL = {
    action_rule: 'Règle de résolution d’action',
    npc: 'Personnage', location: 'Lieu', faction: 'Faction', institution: 'Institution', kingdom: 'Royaume',
    school: 'École', quest: 'Quête', region: 'Région', place: 'Lieu', law: 'Loi', discipline: 'Discipline',
    order: 'Ordre social', event: 'Événement', conflict: 'Conflit', skill: 'Technique',
    memory: 'Souvenir', episode: 'Scène passée', npcmemory: 'Souvenir de PNJ'
};

const TYPE_CAP = {
    action_rule: 5,
    law: 3, discipline: 2, skill: 3, event: 3, conflict: 2, location: 3, npc: 3, faction: 2, institution: 2,
    quest: 2, kingdom: 2, region: 1, school: 2, order: 2, place: 2, memory: 4, episode: 3, npcmemory: 3
};

const TYPE_PRIOR = { kingdom: 0.7, region: 0.6, order: 0.8, skill: 0.7, school: 0.9 };

function makeDoc(d) {
    const title = String(d.title || '').trim();
    const text = String(d.text || '').replace(/\s+/g, ' ').trim();
    if (!title && !text) return null;
    const doc = {
        id: String(d.id || `${d.type}:${title}`),
        type: d.type,
        title,
        text,
        tags: String(d.tags || ''),
        location: d.location || null,
        subLocation: d.subLocation || null,
        realm: d.realm || null,
        playerId: d.playerId ? String(d.playerId) : null,
        importance: Math.max(1, Math.min(5, Number(d.importance) || 1)),
        at: d.at ? new Date(d.at).getTime() : null,
        recent: !!d.recent
    };
    doc.generated = /#\d+\s*$/.test(title);   // PNJ / techniques générés en masse : rarement pertinents
    doc.titleFold = fold(title);
    doc.locFold = fold(doc.location || '');
    doc.realmFold = fold(doc.realm || '');
    doc.subFold = fold(doc.subLocation || '');
    doc.nameTokens = ENTITY_TYPES.has(doc.type)
        ? [...new Set(doc.titleFold.split(' ').filter(t => t.length >= 4 && !STOP.has(t)))]
        : [];
    return doc;
}

function rebuildIndex() {
    const docs = [...state.staticDocs, ...state.episodicDocs];
    const postings = new Map();
    const docLen = new Array(docs.length);
    const entityDocs = [];
    let total = 0;
    docs.forEach((doc, i) => {
        const tf = new Map();
        const add = (tokens, weight) => { for (const t of tokens) tf.set(t, (tf.get(t) || 0) + weight); };
        add(tokenize(doc.title), 3);
        add(tokenize(doc.tags), 2);
        add(tokenize(doc.text), 1);
        let len = 0;
        for (const [term, count] of tf) {
            len += count;
            if (!postings.has(term)) postings.set(term, new Map());
            postings.get(term).set(i, count);
        }
        docLen[i] = len || 1;
        total += docLen[i];
        if (ENTITY_TYPES.has(doc.type) && doc.titleFold.length >= 4) entityDocs.push(i);
    });
    state.docs = docs;
    state.postings = postings;
    state.docLen = docLen;
    state.avgLen = docs.length ? total / docs.length : 1;
    state.entityDocs = entityDocs;
}

// ───────────────────────── Chargement depuis la base de données ─────────────────────────

const parseJson = (v, fallback = []) => { try { return JSON.parse(v || 'null') ?? fallback; } catch { return fallback; } };
const joinParts = (...parts) => parts.map(p => String(p || '').trim()).filter(Boolean).join(' ');

async function safe(label, fn) {
    try { return await fn(); }
    catch (err) { console.warn(`[RAG] Source « ${label} » indisponible : ${err.message}`); return []; }
}

async function loadStaticDocs() {
    const db = require('./database');
    const world = require('./world-engine');
    const docs = [];
    const push = (d) => { const doc = makeDoc(d); if (doc) docs.push(doc); };

    const [regions, kingdoms, locations, factions, events, conflicts, laws, disciplines, orders, institutions,
        schools, skills, npcs, profiles, quests] = await Promise.all([
        safe('régions', () => world.Region.findAll({ limit: 200 })),
        safe('royaumes', () => db.Kingdom.findAll({ limit: 200 })),
        safe('lieux', () => world.Location.findAll({ limit: 600 })),
        safe('factions', () => world.Faction.findAll({ limit: 200 })),
        safe('événements', () => world.Event.findAll({ where: { status: 'active' }, limit: 200 })),
        safe('conflits', () => db.Conflict.findAll({ where: { status: 'active' }, limit: 100 })),
        safe('lois', () => world.Law.findAll({ where: { active: true }, limit: 400 })),
        safe('disciplines', () => world.Discipline.findAll({ limit: 100 })),
        safe('ordres sociaux', () => world.SocialOrder.findAll({ limit: 100 })),
        safe('institutions', () => world.Institution.findAll({ limit: 300 })),
        safe('écoles', () => db.School.findAll({ limit: 200 })),
        safe('techniques', () => db.Skill.findAll({ limit: 800 })),
        safe('PNJ', () => db.NPC.findAll({ limit: 2000 })),
        safe('profils PNJ', () => world.NPCProfile.findAll({ limit: 2000 })),
        safe('quêtes', () => db.Quest.findAll({ limit: 600 }))
    ]);

    for (const r of regions) push({ id: `region:${r.key}`, type: 'region', title: r.name, realm: r.name,
        text: joinParts(r.climate && `Climat : ${r.climate}.`, r.culture, r.resources && `Ressources : ${r.resources}.`, r.lore),
        tags: `continent région stabilité ${r.stability} danger ${r.danger}` });
    for (const k of kingdoms) push({ id: `kingdom:${k.name}`, type: 'kingdom', title: k.name, realm: k.name, location: k.name,
        text: joinParts(k.description, k.leader && `Dirigeant : ${k.leader}.`, k.status && `Statut : ${k.status}.`, k.continent && `Continent : ${k.continent}.`),
        tags: `royaume ${k.continent || ''} ${k.leader || ''}` });
    for (const l of locations) push({ id: `location:${l.key}`, type: 'location', title: l.name, realm: l.ownerFaction, location: l.ownerFaction,
        text: joinParts(l.description, parseJson(l.services).length && `Services : ${parseJson(l.services).slice(0, 8).join(', ')}.`,
            `Sécurité ${l.security}/100, prospérité ${l.prosperity}/100.`),
        tags: `${l.kind || ''} lieu ${l.ownerFaction || ''}` });
    for (const f of factions) push({ id: `faction:${f.key}`, type: 'faction', title: f.name,
        text: joinParts(f.ideology, f.leader && `Chef : ${f.leader}.`, f.agenda && `Objectif : ${f.agenda}`, f.territory && `Territoire : ${f.territory}`),
        tags: `faction ${f.leader || ''}`, importance: f.influence > 60 ? 3 : 2 });
    for (const e of events) push({ id: `event:${e.eventKey}`, type: 'event', title: e.title, location: e.locationKey,
        text: joinParts(e.description, e.consequences), tags: `événement ${e.category || ''}`, importance: Math.min(5, 1 + Number(e.severity || 1)) });
    for (const c of conflicts) push({ id: `conflict:${c.id}`, type: 'conflict', title: c.title || `Conflit ${c.id}`, text: joinParts(c.description), tags: 'conflit guerre tension', importance: 3 });
    for (const l of laws) push({ id: `law:${l.lawKey}`, type: 'law', title: l.title, realm: l.realm, location: l.realm === 'general' ? null : l.realm,
        text: joinParts(l.description), tags: `loi justice ${l.category || ''} ${l.realm || ''}`, importance: Math.min(5, 1 + Number(l.severity || 1)) });
    for (const d of disciplines) push({ id: `discipline:${d.key}`, type: 'discipline', title: d.name,
        text: joinParts(d.philosophy, d.strengths && `Forces : ${d.strengths}`, d.limits && `Limites : ${d.limits}`, d.counters && `Contres : ${d.counters}`),
        tags: `pouvoir discipline ${d.source || ''}` });
    for (const o of orders) push({ id: `order:${o.key}`, type: 'order', title: o.name, realm: o.realm,
        text: joinParts(o.description, o.privileges && `Privilèges : ${o.privileges}`, o.duties && `Devoirs : ${o.duties}`), tags: 'ordre social rang statut' });
    for (const i of institutions) push({ id: `institution:${i.key}`, type: 'institution', title: i.name, realm: i.realm, location: i.realm,
        text: joinParts(i.specialty && `Spécialité : ${i.specialty}.`, i.description, i.admission && `Admission : ${i.admission}`, i.authority && `Autorité : ${i.authority}`),
        tags: `${i.kind || ''} institution ${i.authority || ''}` });
    for (const s of schools) push({ id: `school:${s.id || s.name}`, type: 'school', title: s.name, location: s.kingdomName, subLocation: s.subLocation,
        text: joinParts(s.description, s.specialty && `Spécialité : ${s.specialty}.`), tags: `école académie ${s.kingdomName || ''}` });
    for (const s of skills) push({ id: `skill:${s.id || s.name}`, type: 'skill', title: s.name,
        text: joinParts(s.description, s.manaCost != null && `Coût : ${s.manaCost} mana.`), tags: `technique compétence ${s.type || ''}` });

    const profileByNpc = new Map(profiles.map(p => [Number(p.npcId), p]));
    const npcNameById = new Map();
    for (const n of npcs) {
        npcNameById.set(Number(n.id), n.name);
        const p = profileByNpc.get(Number(n.id));
        push({ id: `npc:${n.id}`, type: 'npc', title: n.name, location: n.location, subLocation: n.subLocation, realm: n.location,
            text: joinParts(n.role && `${n.role}.`, n.description, n.personality && `Caractère : ${n.personality}.`,
                p?.appearance && `Apparence : ${p.appearance}`, p?.voice && `Voix : ${p.voice}`, n.faction && `Faction : ${n.faction}.`),
            tags: `${n.role || ''} ${n.specialty || ''} ${n.faction || ''} ${n.questGiver ? 'donneur de quêtes mission' : ''}`,
            importance: n.questGiver ? 3 : 2 });
    }
    for (const q of quests) push({ id: `quest:${q.id}`, type: 'quest', title: q.title, location: q.location, subLocation: q.subLocation,
        text: joinParts(q.description, q.objective && `Objectif : ${q.objective}`, q.questGiverName && `Donneur : ${q.questGiverName}.`),
        tags: `quête mission ${q.type || ''} ${q.questGiverName || ''} rang ${q.rank_required || ''}`, importance: 2 });

    // Référentiel procédural du mode action. Ces documents guident l'interprétation,
    // mais ne remplacent jamais les validateurs et mutations déterministes du moteur.
    const actionRules = [
        ['action_order', 'Ordre et granularité des actions', 'action enchaînement séquence intention résultat', 'Découper une action composée dans l’ordre décrit. Distinguer intention, tentative et résultat. Résoudre chaque étape réalisable sans transformer l’action du joueur. Une étape impossible n’annule pas automatiquement les autres étapes déjà possibles.'],
        ['movement_position', 'Déplacement et positions', 'déplacement mouvement marche course fuite approche distance position', 'Respecter la position officielle, les obstacles, la distance et le temps de déplacement. Ne pas téléporter un personnage. Un déplacement annoncé ne signifie pas que la destination est atteinte si un obstacle, une distance ou une interruption l’empêche. La position persistée en base reste prioritaire sur la narration.'],
        ['combat_range', 'Combat, portée et ligne d’action', 'combat attaque frappe arme portée distance contact cible', 'Avant de décrire une attaque, vérifier la portée, la cible, l’accès et la cohérence du mouvement. Une attaque de contact ne touche pas une cible hors de portée. Une cible peut se déplacer ou interrompre l’approche. Ne jamais garantir une touche par la seule formulation du joueur.'],
        ['combat_defense', 'Défense et réactions', 'combat défense esquive parade blocage garde contre attaque', 'Distinguer esquive, parade, blocage, garde et recul. Une défense doit correspondre à la trajectoire, au timing et à la position. Une défense réussie n’est pas automatique ; décrire la conséquence plausible sans inventer de dégâts ou de statistiques.'],
        ['combat_sequence', 'Enchaînements et initiative', 'combat combo enchaînement vitesse initiative réaction tour', 'Respecter l’ordre temporel des actions et les possibilités de réaction. Une action rapide ne donne pas plusieurs tours gratuits. Ne pas faire agir un personnage avant qu’il ait une possibilité crédible de percevoir et répondre. Maintenir la continuité des postures et positions.'],
        ['stealth', 'Discrétion, observation et détection', 'discrétion furtif cacher se cacher écouter observer espionner détecter', 'La discrétion dépend du bruit, de la visibilité, de la couverture, de la distance et de la vigilance des témoins. Ne pas déclarer automatiquement qu’un personnage est invisible ou indétectable. Les PNJ ne connaissent que ce qu’ils peuvent percevoir ou apprendre.'],
        ['social', 'Dialogue, persuasion et mensonge', 'dialogue parler convaincre persuader négocier mentir intimider relation', 'Un dialogue n’impose pas l’accord d’un PNJ. La réaction dépend de sa personnalité, de ses objectifs, de ses connaissances, de ses relations et du contexte. Distinguer ce que le PNJ sait, croit, soupçonne et ignore.'],
        ['environment', 'Interactions avec le décor', 'objet porte ouvrir fermer casser pousser tirer environnement obstacle', 'Vérifier qu’un objet ou élément existe dans la scène et que le personnage peut l’atteindre. Décrire les interactions selon le matériau, l’état, les contraintes et les conséquences déjà établies. Ne pas créer un objet utile uniquement pour valider l’action.'],
        ['resources', 'Compétences, équipement et ressources', 'compétence technique sort magie mana arme inventaire équipement objet', 'Une technique ou un objet doit exister dans les données officielles et être utilisable dans les conditions présentes. Les coûts et effets chiffrés sont calculés par le moteur. Le RAG ne doit jamais créer une compétence, un objet, une dépense ou un bonus.'],
        ['injury_state', 'États et conséquences', 'blessure fatigue épuisement inconscient immobilisé état santé', 'Respecter les états officiels du personnage. Une narration ne peut ni soigner, ni blesser, ni restaurer une ressource sans marqueur validé et traitement par le moteur. À incapacité officielle, aucune action volontaire impossible ne doit être racontée comme réussie.'],
        ['quest_truth', 'Quêtes et progression', 'quête mission objectif progression terminer valider', 'Une quête ne progresse ou ne se termine que par les fonctions officielles de quête et des conditions vérifiées. Une narration de réussite ne suffit pas à modifier le journal de quête. Ne pas inventer de récompense ni valider un objectif non accompli.'],
        ['npc_agency', 'Autonomie et connaissances des PNJ', 'pnj personnage non joueur ambition mémoire relation comportement', 'Chaque PNJ agit selon sa personnalité, ses ambitions, ses relations, ses souvenirs et ce qu’il peut réellement savoir. Ne pas donner à un PNJ une connaissance omnisciente de l’action ou des secrets du joueur. Les changements durables doivent être enregistrés par les systèmes du monde.'],
        ['time_weather', 'Temps et environnement', 'temps heure nuit jour météo voyage durée attendre', 'Le temps du monde et la météo officiels sont fournis par les systèmes persistants. Une action peut faire évoluer la scène, mais ne doit pas inventer une date, une heure ou une météo contradictoire avec les données du moteur.'],
        ['consequence_fairness', 'Cohérence et équité des conséquences', 'échec réussite conséquence risque probabilité difficulté', 'Les conséquences doivent être proportionnées aux capacités, à la situation et aux règles officielles. Un échec peut avoir une conséquence narrative sans mutation chiffrée. En cas de données manquantes, rester descriptif et ne pas inventer de calcul.']
    ];
    for (const [key, title, tags, text] of actionRules) {
        push({ id: 'action_rule:' + key, type: 'action_rule', title, text, tags, importance: 4 });
    }

    state.npcNameById = npcNameById;
    return docs;
}

async function loadEpisodicDocs() {
    const db = require('./database');
    const docs = [];
    const push = (d) => { const doc = makeDoc(d); if (doc) docs.push(doc); };

    const journal = await safe('journal', () => db.WorldJournal.findAll({
        where: { category: ['memory', 'world_memory'] }, order: [['id', 'DESC']], limit: 400
    }));
    for (const row of journal) {
        const raw = String(row.entry || '');
        const prefix = raw.startsWith('LOCAL_PLAYER_MEMORY:') ? 'LOCAL_PLAYER_MEMORY:' : raw.startsWith('LOCAL_WORLD_MEMORY:') ? 'LOCAL_WORLD_MEMORY:' : null;
        if (!prefix) continue;
        const e = parseJson(raw.slice(prefix.length), null);
        if (!e) continue;
        const text = joinParts(e.action && `Action : « ${e.action} ».`, e.summary, e.impacts?.length && `Conséquences : ${e.impacts.join(' ; ')}.`);
        push({ id: `memory:${row.id}`, type: 'memory', title: `${e.playerName || 'Monde'} — ${e.subLocation || e.location || ''}`.trim(),
            text, location: e.location, subLocation: e.subLocation, playerId: prefix === 'LOCAL_PLAYER_MEMORY:' ? e.playerId : null,
            at: e.at || row.timestamp, importance: Number(row.importance) || 2, tags: `souvenir ${e.playerName || ''}` });
    }

    const mj = await safe('narrations', () => db.RPMessage.findAll({
        where: { senderJid: 'MJ_AETHERYS' }, order: [['id', 'DESC']], limit: 300
    }));
    const seenPerScene = new Map();
    for (const row of mj) {
        const m = String(row.content || '').match(/FIN_DE_SCÈNE:\s*([\s\S]*?)(?:\s*\|\|\s*OUVERTURE:|$)/);
        if (!m || !m[1].trim()) continue;
        const sceneKey = `${row.location}|${row.subLocation}`;
        const n = (seenPerScene.get(sceneKey) || 0) + 1;
        seenPerScene.set(sceneKey, n);
        const action = (String(row.content).match(/^Action:\s*"([\s\S]*?)"(?:\s*\||\s*$)/) || [])[1];
        push({ id: `episode:${row.id}`, type: 'episode', title: `Scène à ${row.subLocation || row.location || '?'}`,
            text: joinParts(action && `Après l'action « ${action} » :`, m[1].trim()), location: row.location, subLocation: row.subLocation,
            at: row.timestamp || row.createdAt, importance: 2, recent: n <= 4, tags: 'scène passée narration' });
    }

    const npcMemories = await safe('souvenirs PNJ', () => require('./world-engine').NPCMemory.findAll({ limit: 1500 }));
    for (const nm of npcMemories) {
        const items = parseJson(nm.memories).map(x => typeof x === 'string' ? x : (x.entry || x.text || JSON.stringify(x))).filter(Boolean);
        if (!items.length) continue;
        const name = state.npcNameById?.get(Number(nm.npcId)) || `PNJ ${nm.npcId}`;
        push({ id: `npcmemory:${nm.npcId}`, type: 'npcmemory', title: name, text: `${name} se souvient : ${items.slice(-4).join(' ; ')}`,
            tags: `souvenir ${name} mémoire`, importance: 2 });
    }
    return docs;
}

async function refresh(force = false) {
    if (state.refreshing) return state.refreshing;
    const now = Date.now();
    const staticStale = force || !state.staticAt || now - state.staticAt > CFG.staticTtlMs;
    const episodicStale = force || !state.episodicAt || now - state.episodicAt > CFG.episodicTtlMs;
    if (!staticStale && !episodicStale) return null;

    state.refreshing = (async () => {
        const started = Date.now();
        try {
            if (staticStale) { state.staticDocs = await loadStaticDocs(); state.staticAt = Date.now(); }
            if (episodicStale) { state.episodicDocs = await loadEpisodicDocs(); state.episodicAt = Date.now(); }
            rebuildIndex();
            console.log(`[RAG] Index prêt : ${state.docs.length} documents (${state.staticDocs.length} savoir + ${state.episodicDocs.length} souvenirs) en ${Date.now() - started} ms.`);
        } catch (err) {
            console.warn('[RAG] Rafraîchissement échoué :', err.message);
            state.staticAt = state.staticAt || Date.now();
            state.episodicAt = Date.now();
        } finally {
            state.refreshing = null;
        }
    })();
    return state.refreshing;
}

// ───────────────────────── Recherche ─────────────────────────

function bm25(queryTerms) {
    const N = state.docs.length;
    const scores = new Map();
    const k1 = 1.4, b = 0.75;
    for (const [term, weight] of queryTerms) {
        const posting = state.postings.get(term);
        if (!posting) continue;
        const idf = Math.log(1 + (N - posting.size + 0.5) / (posting.size + 0.5));
        for (const [i, tf] of posting) {
            const norm = tf * (k1 + 1) / (tf + k1 * (1 - b + b * state.docLen[i] / state.avgLen));
            scores.set(i, (scores.get(i) || 0) + weight * idf * norm);
        }
    }
    return scores;
}

// Expansion par concepts : relie le vocabulaire du joueur à celui du lore (« coup de pied » -> loi sur les violences).
// Complète la recherche par mots-clés quand les embeddings ne sont pas activés.
const CONCEPTS = [
    [/\\b(esquive|esquiver|parer|parade|bloquer|blocage|garde|contre attaque|riposte)\\w*/, 'action_rule defense combat portée position'],
    [/\\b(courir|courant|marche|marcher|avancer|reculer|approcher|fuir|poursuivre|sauter|grimper)\\w*/, 'action_rule movement position distance environnement'],
    [/\\b(furtif|discret|cacher|cache|espionner|ecouter|observer|surveiller|se dissimuler)\\w*/, 'action_rule stealth perception pnjs'],
    [/\\b(parle|dialogue|convaincre|persuader|negocier|mentir|intimider|menacer|demander)\\w*/, 'action_rule social npc relation connaissances'],
    [/\\b(ouvrir|fermer|pousser|tirer|casser|ramasser|saisir|utiliser|interagir)\\w*/, 'action_rule environment object position'],
    [/\\b(fatigue|epuise|blesse|inconscient|immobilise|soigner|recuperer)\\w*/, 'action_rule injury_state resources'],
    [/\\b(temps|attendre|nuit|matin|soir|voyager|voyage)\\w*/, 'action_rule time_weather movement'],
    [/\\b(enchainer|enchaînement|combo|feinte|prise|agripper|immobiliser)\\w*/, 'action_rule combat_sequence combat_defense combat_range'],

    [/\b(coup|frappe|frapper|pied|poing|gifle|attaque|attaquer|tue|tuer|bagarre|agress|blesse|menace|insulte|egorge|poignarde)\w*/,
        'frapper violence agression menacer blesser loi justice garde milice prison amende crime'],
    [/\b(vol|voler|voleur|pickpocket|derobe|cambriol|contrebande|racket|soudoie|corrompre)\w*/,
        'vol voleur crime loi justice garde milice prison amende contrebande'],
    [/\b(mission|quete|recrut|requete|capitaine|engage|inscri|rejoindre|enrol|travail|emploi)\w*/,
        'mission quete recrutement capitaine donneur milice guilde inscription'],
    [/\b(technique|sort|magie|competence|pouvoir|apprend|entrain|maitris|mana)\w*/,
        'technique competence sort pouvoir discipline mana entrainement'],
    [/\b(acheter|achete|vendre|vend|prix|marchand|boutique|commerce|negocie|forge|forgeron|armurier)\w*/,
        'marchand boutique prix taxe commerce marche cout col'],
    [/\b(roi|reine|noble|empereur|empire|imperial|royaume|politique|rebelle|guerre|trone|duc|comte)\w*/,
        'royaume noble empire politique faction conflit guerre souverain loi'],
    [/\b(ecole|academie|cours|professeur|etudiant|examen|eleve)\w*/,
        'ecole academie professeur cours examen admission institution'],
    [/\b(souviens|rappelle|avant|dernier|hier|promis|promesse|deja)\w*/,
        'souvenir passe promesse precedemment']
];

function expandConcepts(actionFold) {
    return CONCEPTS.filter(([re]) => re.test(actionFold)).map(([, words]) => words).join(' ');
}

function buildQueryTerms({ action, sceneTail, location, subLocation, presentNpcNames }) {
    const terms = new Map();
    const add = (text, weight) => { for (const t of tokenize(text)) terms.set(t, Math.max(terms.get(t) || 0, weight)); };
    add(action, 3);
    add(expandConcepts(fold(action)), 1.3);
    const actionTokens = tokenize(action).length;
    // Action très courte (« Oui », « Hum », « Je marche ») : la scène porte le sens de la requête.
    add(sceneTail, actionTokens < 4 ? 1.4 : 0.6);
    // Le lieu ne sert PAS de terme de recherche (il ferait remonter tout le royaume) : il agit via les boosts de retrieve().
    add((presentNpcNames || []).join(' '), 0.5);
    return terms;
}

function linkEntities(actionFold, contextFold) {
    const strong = new Set(), weak = new Set();
    const padA = ` ${actionFold} `, padC = ` ${contextFold} `;
    for (const i of state.entityDocs) {
        const d = state.docs[i];
        if (padA.includes(` ${d.titleFold} `)) { strong.add(i); continue; }
        if (d.type === 'npc' && d.nameTokens.some(t => padA.includes(` ${t} `))) { strong.add(i); continue; }
        if (padC.includes(` ${d.titleFold} `)) weak.add(i);
    }
    return { strong, weak };
}

function intentBoosts(actionFold) {
    b.action_rule = 1.0;
    const actionRule = (re, factor = 2.0) => { if (re.test(actionFold)) b.action_rule = Math.max(b.action_rule, factor); };
    actionRule(/\\b(attaque|attaquer|frappe|frapper|combat|esquive|esquiver|parade|parer|bloquer|garde|riposte|feinte|combo|portee|distance|arme)\\w*/, 2.8);
    actionRule(/\\b(deplace|deplacement|marche|courir|fuir|approche|grimper|sauter|voyage|destination)\\w*/, 2.3);
    actionRule(/\\b(discretion|furtif|cacher|espionner|ecouter|observer|surveiller)\\w*/, 2.5);
    actionRule(/\\b(parler|dialogue|convaincre|persuader|negocier|mentir|intimider|menacer)\\w*/, 2.3);
    actionRule(/\\b(objet|porte|ouvrir|fermer|pousser|tirer|casser|ramasser|interagir)\\w*/, 2.0);
    actionRule(/\\b(quete|mission|objectif|recompense|terminer|progresser)\\w*/, 2.0);

    const b = {};
    const hit = (re, types, factor) => { if (re.test(actionFold)) for (const t of types) b[t] = Math.max(b[t] || 1, factor); };
    hit(/\b(vol|voler|frappe|frapper|coup|attaque|attaquer|tue|tuer|bagarre|agress|arme|menace|insulte|corrompre|soudoie|contrebande|arrete|prison)\w*/, ['law', 'institution', 'conflict'], 1.6);
    hit(/\b(mission|quete|recrut|requete|capitaine|engage|inscri|rejoindre|enrol)\w*/, ['quest', 'npc', 'institution'], 1.5);
    hit(/\b(technique|sort|magie|competence|pouvoir|apprend|entrain|maitris)\w*/, ['skill', 'discipline', 'school'], 1.5);
    hit(/\b(acheter|vendre|prix|marchand|boutique|commerce|negocie|forgeron|armurier)\w*/, ['location', 'order', 'faction'], 1.2);
    hit(/\b(roi|reine|noble|empire|imperial|royaume|politique|rebelle|guerre)\w*/, ['kingdom', 'faction', 'conflict', 'event', 'order'], 1.4);
    hit(/\b(souviens|rappelle|avant|dernier|hier|promis|promesse|deja)\w*/, ['memory', 'episode', 'npcmemory'], 1.6);
    return b;
}

function jaccard(a, b) {
    const A = new Set(a), B = new Set(b);
    let common = 0;
    for (const x of A) if (B.has(x)) common++;
    return common / Math.max(1, A.size + B.size - common);
}

async function denseRanks(queryText) {
    if (!CFG.dense) return null;
    try {
        const { embed } = require('./rag-memory');
        const q = await Promise.race([embed(queryText), new Promise(r => setTimeout(() => r(null), 2500))]);
        if (!q) return null;
        // Vectorisation progressive en arrière-plan (60 docs max par requête) : aucune attente pour le joueur.
        setImmediate(async () => {
            let done = 0;
            for (const d of state.docs) {
                if (done >= 60) break;
                if (state.dense.has(d.id)) continue;
                const v = await embed(`${d.title}. ${d.text}`.slice(0, 900));
                if (v) state.dense.set(d.id, v);
                done++;
            }
        });
        const sims = [];
        state.docs.forEach((d, i) => {
            const v = state.dense.get(d.id);
            if (!v || v.length !== q.length) return;
            let dot = 0;
            for (let k = 0; k < q.length; k++) dot += q[k] * v[k];
            if (dot >= 0.3) sims.push([i, dot]);
        });
        sims.sort((a, b) => b[1] - a[1]);
        return new Map(sims.slice(0, 40).map(([i, s], rank) => [i, { rank: rank + 1, sim: s }]));
    } catch (err) {
        console.warn('[RAG] Recherche dense ignorée :', err.message);
        return null;
    }
}

async function retrieve(opts = {}) {
    await refresh(false);
    if (!state.docs.length) return [];

    const action = String(opts.action || '').slice(0, 600);
    const sceneTail = String(opts.sceneTail || '').slice(-420);
    const location = opts.location || null;
    const subLocation = opts.subLocation || null;
    const playerId = opts.playerId ? String(opts.playerId) : null;
    const exclude = new Set((opts.excludeTitles || []).map(fold));
    const locF = fold(location), subF = fold(subLocation);
    const sameSub = (d) => !!subF && d.subFold === subF;
    const sameLoc = (d) => !!locF && (d.locFold === locF || d.realmFold === locF);

    const queryTerms = buildQueryTerms({ action, sceneTail, location, subLocation, presentNpcNames: opts.presentNpcNames });
    if (!queryTerms.size) return [];

    const lexical = bm25(queryTerms);
    const actionFold = fold(action);
    const { strong, weak } = linkEntities(actionFold, fold(`${sceneTail} ${subLocation || ''} ${location || ''}`));
    const intent = intentBoosts(actionFold);
    if (tokenize(action).length === 0) {
        return [...weak]
            .map(i => ({ i, doc: state.docs[i], score: 1, lex: 0, linked: false }))
            .filter(x => !x.doc.recent && !exclude.has(x.doc.titleFold) && x.doc.type !== 'episode')
            .sort((a, b) => b.doc.importance - a.doc.importance)
            .slice(0, 3);
    }
    const dense = await denseRanks(`${action} ${sceneTail}`.trim());

    const actionTokens = tokenize(action).length;
    const strict = strong.size > 0 || actionTokens < 3;
    const minRelative = strict ? Math.max(CFG.minRelative, 0.5) : CFG.minRelative;
    const topK = Math.min(opts.topK || CFG.topK, actionTokens < 3 && !strong.size ? 5 : 99);
    const lexRank = [...lexical.entries()].sort((a, b) => b[1] - a[1]);
    const maxLex = lexRank.length ? lexRank[0][1] : 0;
    const maxLexOthers = lexRank.find(([i]) => !strong.has(i))?.[1] || 0;
    const rankOfLex = new Map(lexRank.slice(0, 80).map(([i], r) => [i, r + 1]));

    const candidates = new Set([...rankOfLex.keys(), ...strong, ...(dense ? dense.keys() : [])]);
    const now = Date.now();
    const scored = [];
    for (const i of candidates) {
        const d = state.docs[i];
        if (exclude.has(d.titleFold)) continue;
        if (d.recent) continue;                                         // déjà visible dans la suite immédiate de la scène
        if ((d.type === 'memory') && d.playerId && playerId && d.playerId !== playerId) continue; // cloisonnement joueur
        if (d.type === 'episode' && !(sameLoc(d) && sameSub(d)) && !strong.has(i)) continue; // pas de mélange de scènes

        let score = 0;
        const lr = rankOfLex.get(i);
        if (lr) score += 1 / (CFG.rrfK + lr);
        if (dense?.has(i)) score += 1 / (CFG.rrfK + dense.get(i).rank);
        if (strong.has(i)) score += 1 / (CFG.rrfK + 1) * 1.5;
        if (!score) continue;

        const lex = lexical.get(i) || 0;
        const isLinked = strong.has(i);
        if (!isLinked && !dense?.has(i) && (lex < CFG.minAbsolute || lex < minRelative * (strong.size ? maxLexOthers : maxLex))) continue;

        // Quand le joueur nomme explicitement quelqu'un/quelque chose, le reste doit être très proche
        // du sujet OU appartenir à la scène : on évite d'ajouter du lore d'un autre royaume « au cas où ».
        const affinity = sameSub(d) || sameLoc(d);
        if (strong.size && !isLinked && !affinity && d.type !== 'memory' && d.type !== 'npcmemory' && lex < 0.8 * maxLex) continue;

        // Entrées générées en masse : seulement si on les nomme, ou si l'action vise explicitement une technique.
        if (d.generated && !isLinked && !(d.type === 'skill' && intent.skill)) continue;
        // Un PNJ qui n'est pas dans cette scène n'est utile que s'il est nommé, ou si son rôle correspond à la demande.
        let mult = 1;
        if (d.type === 'npc' && !isLinked && subF && d.subFold && d.subFold !== subF) mult *= 0.5;
        if (isLinked) mult *= 2.2; else if (weak.has(i)) mult *= 1.25;
        if (sameSub(d)) mult *= 1.35;
        else if (sameLoc(d)) mult *= 1.15;
        else if (locF && d.locFold && d.locFold !== locF && !isLinked && !actionFold.includes(d.locFold)) mult *= 0.55; // autre royaume, non cité
        if (intent[d.type]) mult *= intent[d.type];
        else if (!isLinked && TYPE_PRIOR[d.type]) mult *= TYPE_PRIOR[d.type];
        mult *= 1 + 0.12 * (d.importance - 1);
        if (d.at && (d.type === 'memory' || d.type === 'episode')) {
            const ageDays = Math.max(0, (now - d.at) / 86400000);
            mult *= 0.45 + 0.55 * Math.pow(0.5, ageDays / CFG.halfLifeDays);
        }
        scored.push({ i, doc: d, score: score * mult, lex, linked: isLinked });
    }
    scored.sort((a, b) => b.score - a.score);

    // Sélection diversifiée : quotas par type + élimination des quasi-doublons.
    const picked = [];
    const perType = {};
    const tokenCache = new Map();
    const toks = (s) => { if (!tokenCache.has(s.i)) tokenCache.set(s.i, tokenize(`${s.doc.title} ${s.doc.text}`)); return tokenCache.get(s.i); };
    for (const s of scored) {
        if (picked.length >= Math.min(opts.topK || CFG.topK, topK)) break;
        const cap = TYPE_CAP[s.doc.type] || 2;
        if ((perType[s.doc.type] || 0) >= cap) continue;
        if (picked.some(p => jaccard(toks(p), toks(s)) > 0.6)) continue;
        picked.push(s);
        perType[s.doc.type] = (perType[s.doc.type] || 0) + 1;
    }
    return picked;
}

// ───────────────────────── Mise en forme pour le prompt ─────────────────────────

function format(picked, maxChars = CFG.maxChars) {
    if (!picked.length) return '';
    const header = [
        '=== 📚 SAVOIR PERTINENT POUR CETTE ACTION (RAG) ===',
        '[CANON] = fait officiel du monde : ne le contredis jamais, ne change ni nom, ni titre, ni apparence, ni règle.',
        '[SOUVENIR] = événement déjà vécu : rappelle-le fidèlement quand c\'est naturel, sans en tirer de nouvel état officiel (position, PV, inventaire).',
        'Si le joueur touche à un point de lore absent de cette liste et du reste du contexte, reste vague et laisse le monde répondre : n\'invente ni nom propre, ni loi, ni lieu, ni date précis.'
    ].join('\n');
    const lines = [];
    let used = header.length;
    for (const s of picked) {
        const d = s.doc;
        const tag = CANON_TYPES.has(d.type) ? 'CANON' : 'SOUVENIR';
        const where = d.type === 'npc' ? [d.subLocation, d.location].filter(Boolean).join(', ') : (d.realm && d.realm !== 'general' ? d.realm : '');
        const line = `- [${tag} · ${TYPE_LABEL[d.type] || d.type}${where ? ' · ' + where : ''}] ${d.title}${d.text ? ' — ' + clip(d.text, CFG.perDocChars) : ''}`;
        if (used + line.length + 1 > maxChars) break;
        lines.push(line);
        used += line.length + 1;
    }
    return lines.length ? `${header}\n${lines.join('\n')}` : '';
}

async function buildContext(opts = {}) {
    try {
        const picked = await retrieve(opts);
        const text = format(picked, opts.maxChars || CFG.maxChars);
        if (opts.debug) console.log('[RAG] Sélection :', picked.map(p => `${p.doc.type}:${p.doc.title}(${p.score.toFixed(4)}${p.linked ? ',lié' : ''})`).join(' | '));
        return text;
    } catch (err) {
        console.warn('[RAG] buildContext a échoué (le jeu continue sans RAG) :', err.message);
        return '';
    }
}

// Utilitaires pour les tests / l'extension.
function _setDocuments({ staticDocs = [], episodicDocs = [] }) {
    state.staticDocs = staticDocs.map(makeDoc).filter(Boolean);
    state.episodicDocs = episodicDocs.map(makeDoc).filter(Boolean);
    state.staticAt = state.episodicAt = Date.now();
    rebuildIndex();
}

module.exports = {
    refresh, retrieve, format, buildContext, _setDocuments, tokenize, fold,
    stats: () => ({ documents: state.docs.length, savoir: state.staticDocs.length, souvenirs: state.episodicDocs.length, termes: state.postings.size, dense: CFG.dense })
};