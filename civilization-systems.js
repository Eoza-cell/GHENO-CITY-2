'use strict';

const { DataTypes, Op } = require('sequelize');
const { sequelize, Player, Kingdom, WorldJournal } = require('./database');

const RealmState = sequelize.define('CivilizationRealmState', {
  realm: { type: DataTypes.STRING, primaryKey: true },
  government: { type: DataTypes.STRING, defaultValue: 'monarchie' },
  ruler: { type: DataTypes.STRING, defaultValue: 'Conseil de la Couronne' },
  stability: { type: DataTypes.INTEGER, defaultValue: 65 },
  treasury: { type: DataTypes.BIGINT, defaultValue: 250000 },
  taxRate: { type: DataTypes.INTEGER, defaultValue: 8 },
  tradeLevel: { type: DataTypes.INTEGER, defaultValue: 50 },
  publicOrder: { type: DataTypes.INTEGER, defaultValue: 60 },
  nobleInfluence: { type: DataTypes.INTEGER, defaultValue: 35 },
  commonerInfluence: { type: DataTypes.INTEGER, defaultValue: 20 },
  arcaneInfluence: { type: DataTypes.INTEGER, defaultValue: 25 },
  laborSystem: { type: DataTypes.STRING, defaultValue: 'servitude réglementée' },
  emancipationProgress: { type: DataTypes.INTEGER, defaultValue: 0 },
  demonRelations: { type: DataTypes.INTEGER, defaultValue: -35 },
  laws: { type: DataTypes.TEXT, defaultValue: '[]' },
  lastTickAt: DataTypes.DATE
});

const CitizenState = sequelize.define('CivilizationCitizenState', {
  whatsappId: { type: DataTypes.STRING, primaryKey: true },
  realm: { type: DataTypes.STRING, defaultValue: "Empire Impérial d'Elion" },
  socialRank: { type: DataTypes.STRING, defaultValue: 'roturier' },
  nobleHouse: { type: DataTypes.STRING, defaultValue: '' },
  title: { type: DataTypes.STRING, defaultValue: '' },
  office: { type: DataTypes.STRING, defaultValue: '' },
  politicalReputation: { type: DataTypes.INTEGER, defaultValue: 0 },
  estate: { type: DataTypes.STRING, defaultValue: 'aucun' },
  business: { type: DataTypes.STRING, defaultValue: '' },
  powerTier: { type: DataTypes.STRING, defaultValue: 'Éveillé' },
  demonStanding: { type: DataTypes.STRING, defaultValue: 'étranger' },
  lastWorkAt: { type: DataTypes.DATE, allowNull: true },
  lastPoliticalActionAt: { type: DataTypes.DATE, allowNull: true }
});

const EconomyLedger = sequelize.define('CivilizationEconomyLedger', {
  id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
  whatsappId: { type: DataTypes.STRING, allowNull: true },
  realm: { type: DataTypes.STRING, allowNull: false },
  kind: { type: DataTypes.STRING, allowNull: false },
  amount: { type: DataTypes.BIGINT, allowNull: false },
  note: { type: DataTypes.TEXT, allowNull: false }
});

const WorldClock = sequelize.define('CivilizationWorldClock', {
  id: { type: DataTypes.INTEGER, primaryKey: true, defaultValue: 1 },
  worldDate: { type: DataTypes.DATE, defaultValue: new Date('2024-01-01T00:00:00Z') },
  lastRealAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  paused: { type: DataTypes.BOOLEAN, defaultValue: false },
  season: { type: DataTypes.STRING, defaultValue: 'Printemps' },
  era: { type: DataTypes.STRING, defaultValue: 'Ère des Éveillés' }
});

const DEMON_REALM = 'Dominion Noir de Vharos';
const DEFAULT_REALMS = [
  "Empire Impérial d'Elion", 'Royaume de Valkyrr', 'Sylva-Lumia',
  'Dominion Noir de Vharos', 'Gheno Souterrain', 'Interstice', 'Pandémonium'
];
const clamp = (n, min = 0, max = 100) => Math.max(min, Math.min(max, Math.round(Number(n) || 0)));
const parse = value => { try { return JSON.parse(value || '[]'); } catch { return []; } };

async function initializeCivilization() {
  await Promise.all([RealmState.sync(), CitizenState.sync(), EconomyLedger.sync(), WorldClock.sync()]);
  const kingdoms = await Kingdom.findAll();
  const realms = [...new Set([...DEFAULT_REALMS, ...kingdoms.map(k => k.name)])];
  for (const realm of realms) {
    const demon = /vharos|pandemonium|dominion noir/i.test(realm);
    await RealmState.findOrCreate({ where: { realm }, defaults: {
      realm, government: demon ? 'Conseil infernal et maisons démoniaques' : 'Monarchie féodale',
      ruler: demon ? 'Trône des Maisons Noires' : 'Couronne locale',
      stability: demon ? 48 : 65, treasury: demon ? 400000 : 250000,
      laborSystem: demon ? 'servitude coercitive infernale' : 'servitude coercitive en vigueur',
      demonRelations: demon ? 80 : -35,
      laws: JSON.stringify([
        'Les habitants disposent d’un statut civil enregistré.',
        'Les contrats de travail doivent être consentis et rémunérés.',
        'La servitude coercitive est contestée et peut faire l’objet de mouvements d’émancipation.',
        'Les décisions fiscales et les lois sont consignées dans les archives du royaume.'
      ])
    }});
  }
  await WorldClock.findOrCreate({ where: { id: 1 }, defaults: { id: 1 } });
}

async function getRealm(realm) {
  await initializeCivilization();
  const exact = await RealmState.findByPk(realm);
  if (exact) return exact;
  const all = await RealmState.findAll();
  return all.find(r => String(realm || '').toLowerCase().includes(r.realm.toLowerCase()) || r.realm.toLowerCase().includes(String(realm || '').toLowerCase())) || RealmState.findByPk("Empire Impérial d'Elion");
}
async function getCitizen(player) {
  await initializeCivilization();
  const [state] = await CitizenState.findOrCreate({ where: { whatsappId: player.whatsappId }, defaults: {
    whatsappId: player.whatsappId, realm: player.location || "Empire Impérial d'Elion",
    socialRank: Number(player.influence || 0) >= 80 ? 'notable' : 'roturier',
    powerTier: powerTier(player)
  }});
  return state;
}
function powerTier(player) {
  const score = Math.max(0, Number(player.level || 1) * 4 + Number(player.strength || 0) * 2 +
    Number(player.agility || 0) + Number(player.intelligence || 0) + Number(player.defense || 0) * 2);
  if (player.isGod || score >= 250 || player.rank === 'SSS') return 'Transcendant';
  if (score >= 170 || player.rank === 'SS') return 'Légendaire';
  if (score >= 110 || player.rank === 'S') return 'Rang supérieur';
  if (score >= 65 || player.rank === 'A') return 'Élite';
  if (score >= 30 || player.rank === 'B') return 'Confirmé';
  return 'Éveillé';
}
function socialSummary(c) {
  return '🏛️ *STATUT SOCIAL*\n' +
    'Rang : ' + c.socialRank + '\nMaison : ' + (c.nobleHouse || 'aucune') +
    '\nTitre : ' + (c.title || 'aucun') + '\nFonction : ' + (c.office || 'aucune') +
    '\nDomaine : ' + c.estate + '\nRéputation politique : ' + c.politicalReputation + '/100';
}
async function realmSummary(realmName) {
  const r = await getRealm(realmName);
  const laws = parse(r.laws);
  return '👑 *' + r.realm.toUpperCase() + '*\n' +
    'Gouvernement : ' + r.government + '\nDirigeant : ' + r.ruler +
    '\nStabilité : ' + r.stability + '/100 | Ordre : ' + r.publicOrder + '/100' +
    '\nTrésor : ' + Number(r.treasury).toLocaleString('fr-FR') + ' Col' +
    '\nImpôt : ' + r.taxRate + '% | Commerce : ' + r.tradeLevel + '/100' +
    '\nInfluence — noblesse ' + r.nobleInfluence + ', peuple ' + r.commonerInfluence + ', arcanes ' + r.arcaneInfluence +
    '\nStatut du travail : ' + r.laborSystem + '\nÉmancipation : ' + r.emancipationProgress + '/100' +
    '\nRelations démoniaques : ' + r.demonRelations + '/100' +
    (laws.length ? '\nLois :\n• ' + laws.join('\n• ') : '');
}
async function changePolicy(player, action) {
  const c = await getCitizen(player);
  const r = await getRealm(c.realm);
  const text = String(action || '').toLowerCase();
  if (!text) return 'Usage : /politique <proposition|abolition|taxe 5-20|alliance démoniaque|réforme noble>';
  if (c.lastPoliticalActionAt && Date.now() - new Date(c.lastPoliticalActionAt).getTime() < 24 * 60 * 60 * 1000) return 'Une proposition est déjà en cours de traitement. Tu pourras déposer une nouvelle initiative après le prochain cycle politique.';
  if (text.includes('abolition') || text.includes('emancip')) {
    if (Number(player.influence || 0) < 10 && c.politicalReputation < 10) return 'Il te faut au moins 10 points d’influence ou de réputation politique pour déposer cette proposition.';
    const next = clamp(r.emancipationProgress + 8 + Math.floor((Number(player.influence || 0) + c.politicalReputation) / 20));
    const laws = parse(r.laws);
    const law = 'Une proposition d’émancipation a été déposée ; les assemblées doivent l’examiner.';
    if (!laws.includes(law)) laws.push(law);
    const completed = next >= 100;
    if (completed) laws.push('La servitude coercitive est abolie : seuls les contrats de travail libres et révocables sont reconnus.');
    await r.update({ emancipationProgress: next, stability: clamp(r.stability - 1), laborSystem: completed ? 'travail libre' : r.laborSystem, laws: JSON.stringify(laws) });
    await c.update({ politicalReputation: clamp(c.politicalReputation + 3)  , lastPoliticalActionAt: new Date() });
    return '📜 Proposition enregistrée dans ' + r.realm + '. Progression du débat : ' + next + '/100. La réforme demande des soutiens et peut provoquer des oppositions politiques.';
  }
  if (text.startsWith('taxe')) {
    const value = Number(text.match(/\d+/)?.[0]);
    if (!Number.isInteger(value) || value < 0 || value > 25) return 'Choisis un taux compris entre 0 et 25 %.';
    if (Number(player.influence || 0) < 30 && c.office !== 'Conseiller') return 'Il faut 30 points d’influence ou une fonction de conseiller pour proposer une réforme fiscale.';
    await r.update({ taxRate: value, stability: clamp(r.stability - (value > r.taxRate ? 2 : 0)) });
    await c.update({ politicalReputation: clamp(c.politicalReputation + 2)  , lastPoliticalActionAt: new Date() });
    return '🏛️ Proposition fiscale transmise : ' + value + ' %. La stabilité et les recettes évolueront lors des prochains cycles.';
  }
  if (text.includes('alliance') && text.includes('démon')) {
    if (Number(player.influence || 0) < 30 && c.office !== 'Conseiller') return 'Il faut 30 points d’influence ou une fonction de conseiller pour porter une proposition diplomatique.';
    await r.update({ demonRelations: clamp(r.demonRelations + 8, -100, 100) });
    await c.update({ politicalReputation: clamp(c.politicalReputation + 2), lastPoliticalActionAt: new Date() });
    return '🕊️ Une proposition de rapprochement avec le Dominion Noir est inscrite aux archives diplomatiques.';
  }
  if (text.includes('noble') || text.includes('noblesse')) {
    if (Number(player.influence || 0) < 60) return 'La réforme n’est recevable qu’avec 60 points d’influence ou un titre noble.';
    await r.update({ nobleInfluence: clamp(r.nobleInfluence - 3), commonerInfluence: clamp(r.commonerInfluence + 3) });
    await c.update({ lastPoliticalActionAt: new Date() });
    return '📜 Réforme de représentation proposée : +3 influence aux communes, -3 à la chambre nobiliaire.';
  }
  return 'Proposition inconnue. Essaie : abolition, taxe 10, alliance démoniaque ou réforme noble.';
}
async function advanceWorldTime() {
  await initializeCivilization();
  const clock = await WorldClock.findByPk(1);
  const now = new Date();
  if (!clock.paused) {
    const elapsed = Math.max(0, now.getTime() - new Date(clock.lastRealAt).getTime());
    // Established setting: one real month corresponds to one in-world year.
    const worldMs = elapsed * 12;
    const worldDate = new Date(new Date(clock.worldDate).getTime() + worldMs);
    const month = worldDate.getUTCMonth();
    const season = ['Hiver','Hiver','Printemps','Printemps','Printemps','Été','Été','Été','Automne','Automne','Automne','Hiver'][month];
    await clock.update({ worldDate, lastRealAt: now, season });
  }
  return clock.reload();
}
async function timeSummary() {
  const clock = await advanceWorldTime();
  const date = new Date(clock.worldDate).toISOString().slice(0, 10);
  return '⏳ *HORLOGE D’AETHERYS*\nDate du monde : ' + date +
    '\nSaison : ' + clock.season + '\nÈre : ' + clock.era +
    '\nÉchelle : 1 mois réel = 1 année dans le monde.\nÉtat : ' + (clock.paused ? 'en pause' : 'en progression');
}
async function economicSummary(player) {
  const c = await getCitizen(player);
  const r = await getRealm(c.realm);
  const { Bank } = require('./database');
  const [bank] = await Bank.findOrCreate({ where: { PlayerWhatsappId: player.whatsappId }, defaults: { balance: 0 } });
  return '💰 *ÉCONOMIE DE ' + c.realm.toUpperCase() + '*\n' +
    'Espèces : ' + Number(player.col || 0).toLocaleString('fr-FR') + ' Col' +
    '\nBanque : ' + Number(bank.balance || 0).toLocaleString('fr-FR') + ' Col' +
    '\nTrésor public : ' + Number(r.treasury).toLocaleString('fr-FR') + ' Col' +
    '\nFiscalité : ' + r.taxRate + '% | Commerce : ' + r.tradeLevel + '/100' +
    '\nMétier : ' + (player.occupation || 'Citoyen') + '\nEntreprise : ' + (c.business || 'aucune') +
    '\nDomaine : ' + c.estate;
}
async function registerBusiness(player, name) {
  const c = await getCitizen(player);
  const clean = String(name || '').trim().slice(0, 48);
  if (clean.length < 3) return 'Usage : /entreprise <nom de ton activité> (3 à 48 caractères).';
  if (c.business) return 'Tu possèdes déjà une activité : ' + c.business + '.';
  const fee = 1000;
  if (Number(player.col || 0) < fee) return 'Il faut ' + fee + ' Col pour enregistrer une petite activité.';
  await sequelize.transaction(async transaction => {
    await player.decrement('col', { by: fee, transaction });
    await c.update({ business: clean, estate: 'commerce indépendant' }, { transaction });
    const realm = await getRealm(c.realm);
    await realm.increment('treasury', { by: fee, transaction });
    await EconomyLedger.create({ whatsappId: player.whatsappId, realm: c.realm, kind: 'business_registration', amount: fee, note: 'Enregistrement de ' + clean }, { transaction });
  });
  return '🏪 Activité enregistrée : *' + clean + '*.\nFrais : ' + fee + ' Col.\nTu peux utiliser /travailler une fois par journée réelle pour générer un revenu.';
}
async function workShift(player) {
  const c = await getCitizen(player);
  if (!c.business && !player.occupation) return 'Choisis d’abord un métier ou crée une activité avec /entreprise.';
  const now = new Date();
  if (c.lastWorkAt && now.getTime() - new Date(c.lastWorkAt).getTime() < 24 * 60 * 60 * 1000) {
    const hours = Math.ceil((24 * 60 * 60 * 1000 - (now - new Date(c.lastWorkAt))) / 3600000);
    return 'Tu as déjà travaillé aujourd’hui. Prochain service dans environ ' + hours + ' h.';
  }
  const base = c.business ? 180 : Math.max(40, 60 + Number(player.level || 1) * 8);
  const bonus = Math.min(160, Math.floor(Number(player.intelligence || 0) * 2 + Number(player.influence || 0)));
  const tax = Math.floor((base + bonus) * (Number((await getRealm(c.realm)).taxRate) / 100));
  const net = Math.max(1, base + bonus - tax);
  const realm = await getRealm(c.realm);
  await sequelize.transaction(async transaction => {
    await player.increment('col', { by: net, transaction });
    await realm.increment('treasury', { by: tax, transaction });
    await c.update({ lastWorkAt: now }, { transaction });
    await EconomyLedger.create({ whatsappId: player.whatsappId, realm: c.realm, kind: 'wages', amount: net, note: 'Revenu du travail ; prélèvement ' + tax + ' Col.' }, { transaction });
  });
  await player.reload();
  return '🧰 *JOURNÉE DE TRAVAIL TERMINÉE*\nRevenu brut : ' + (base + bonus) + ' Col\nImpôt : ' + tax + ' Col\nNet reçu : +' + net + ' Col\nPoche : ' + player.col + ' Col.';
}
async function seekNobility(player) {
  const c = await getCitizen(player);
  if (c.socialRank === 'noble' || c.socialRank === 'haute noblesse') return 'Tu appartiens déjà à la noblesse : ' + (c.nobleHouse || 'maison non enregistrée') + '.';
  if (Number(player.influence || 0) < 60) return 'Il faut 60 points d’influence pour demander une élévation nobiliaire.';
  const fee = 5000;
  if (Number(player.col || 0) < fee) return 'La cérémonie et l’enregistrement coûtent ' + fee + ' Col.';
  const house = player.family && player.family !== 'Aucune' ? 'Maison ' + player.family : 'Maison ' + String(player.name || 'Nouvelle').replace(/[^a-zA-ZÀ-ÿ0-9 -]/g, '').slice(0, 28);
  const realm = await getRealm(c.realm);
  await sequelize.transaction(async transaction => {
    await player.decrement('col', { by: fee, transaction });
    await c.update({ socialRank: 'noble', nobleHouse: house, title: 'Seigneur / Dame', politicalReputation: clamp(c.politicalReputation + 10), estate: 'fief mineur' }, { transaction });
    await realm.increment('treasury', { by: fee, transaction });
    await EconomyLedger.create({ whatsappId: player.whatsappId, realm: c.realm, kind: 'nobility_fee', amount: fee, note: 'Enregistrement de ' + house }, { transaction });
  });
  return '🏰 *ÉLÉVATION NOBILIAIRE*\nLa cour reconnaît officiellement ' + house + '.\nTitre : Seigneur / Dame.\nUn fief mineur est attribué avec ses obligations fiscales et politiques.\nFrais : ' + fee + ' Col.';
}
async function swearDemonOath(player) {
  const c = await getCitizen(player);
  if (c.demonStanding !== 'étranger') return 'Ton statut auprès du Dominion Noir est déjà : ' + c.demonStanding + '.';
  const fee = 3000;
  if (Number(player.col || 0) < fee) return 'Le rite diplomatique et l’inscription au registre coûtent ' + fee + ' Col.';
  const home = await getRealm(c.realm);
  const demon = await getRealm(DEMON_REALM);
  await sequelize.transaction(async transaction => {
    await player.decrement('col', { by: fee, transaction });
    await c.update({ demonStanding: 'vassal sous serment', politicalReputation: clamp(c.politicalReputation - 5) }, { transaction });
    await home.increment('demonRelations', { by: 4, transaction });
    await demon.increment('treasury', { by: fee, transaction });
    await EconomyLedger.create({ whatsappId: player.whatsappId, realm: DEMON_REALM, kind: 'demon_oath', amount: fee, note: 'Serment diplomatique volontaire' }, { transaction });
  });
  return '😈 *SERMENT DU DOMINION NOIR*\nTu deviens vassal sous serment. Tu obtiens un accès diplomatique aux maisons démoniaques, mais ta réputation dans ton royaume d’origine diminue. Aucun gain de puissance automatique : les pactes et leurs coûts doivent être joués en RP.';
}
async function nobilitySummary(player) {
  const c = await getCitizen(player);
  const r = await getRealm(c.realm);
  return socialSummary(c) + '\n\n🏰 *ORDRES DU ROYAUME*\n' +
    '1. Couronne et maison souveraine\n2. Haute noblesse et grands domaines\n3. Petite noblesse, chevaliers et officiers\n4. Clergé, érudits et institutions\n5. Bourgeois, marchands et artisans\n6. Peuple, paysans et travailleurs\n\nInfluence nobiliaire : ' + r.nobleInfluence + '/100.\nLa noblesse apporte des obligations, des rivalités et un accès politique ; elle n’accorde pas automatiquement la victoire au combat.';
}
async function demonSummary(player) {
  const c = await getCitizen(player);
  const r = await getRealm(DEMON_REALM);
  return '😈 *DOMINION NOIR — ' + DEMON_REALM.toUpperCase() + '*\n' +
    'Régime : ' + r.government + '\nSiège : ' + r.ruler +
    '\nPuissance militaire : ' + r.publicOrder + '/100' +
    '\nStabilité : ' + r.stability + '/100 | Influence des maisons : ' + r.nobleInfluence + '/100' +
    '\nRelations avec ton royaume : ' + (await getRealm(c.realm)).demonRelations + '/100' +
    '\nTon statut : ' + c.demonStanding +
    '\nMaisons : Vharos, Cendreval, Nox-Aeterna.\nLes pactes démoniaques ont un prix narratif et des limites ; ils ne donnent pas de puissance gratuite.';
}
async function powerSummary(player) {
  const tier = powerTier(player);
  return '⚡ *ÉCHELLE DE PUISSANCE*\n' +
    'Classement : ' + tier + '\nRang : ' + player.rank + ' | Niveau : ' + player.level +
    '\nFOR ' + player.strength + ' · AGI ' + player.agility + ' · INT ' + player.intelligence + ' · DEF ' + player.defense +
    '\nPV ' + player.health + '/' + player.maxHealth + ' · PM ' + player.mana + '/' + player.maxMana +
    '\nLa puissance dépend des statistiques, du rang, des techniques, des contres et du contexte. Aucun rang ne garantit une victoire.';
}
module.exports = { initializeCivilization, getCitizen, getRealm, socialSummary, realmSummary, changePolicy, advanceWorldTime, timeSummary, economicSummary, registerBusiness, workShift, seekNobility, swearDemonOath, nobilitySummary, demonSummary, powerSummary, powerTier, RealmState, CitizenState, EconomyLedger, WorldClock };
