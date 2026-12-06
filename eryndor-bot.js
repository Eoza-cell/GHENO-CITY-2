'use strict';
require('dotenv').config();
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const pino = require('pino');
const baileys = require('@whiskeysockets/baileys');
const makeWASocket = baileys.makeWASocket;
const fetchLatestBaileysVersion = baileys.fetchLatestBaileysVersion;
const Browsers = baileys.Browsers;
const delay = baileys.delay;
const useMultiFileAuthState = baileys.useMultiFileAuthState;
const ai = require('./eryndor/ai');
const store = require('./eryndor/store');
const PORT = Number(process.env.PORT || 3005);
const AUTH_DIR = process.env.ERYNDOR_AUTH_DIR || path.join(process.cwd(), 'eryndor-auth');
const ADMIN_PHONE = String(process.env.ERYNDOR_ADMIN_PHONE || '').replace(/\D/g, '');
let connected = false;
let pairingCode = '';
const server = http.createServer((req, res) => {
 if (req.url === '/health' || req.url === '/') {
  res.writeHead(200, { 'content-type':'text/plain; charset=utf-8' });
  return res.end(connected ? 'ERYNDOR_OPERATIONAL' : 'ERYNDOR_AWAITING_PAIRING');
 }
 if (req.url === '/pairing') {
  res.writeHead(200, { 'content-type':'text/html; charset=utf-8' });
  const status = connected ? 'WhatsApp connecté' : 'Connexion en attente';
  const code = pairingCode || '';
  return res.end('<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ERYNDOR</title><body style="background:#101426;color:#f5f2ff;font:16px system-ui;text-align:center;padding:12vh 20px"><h1>ERYNDOR</h1><p>Chroniques du Chaos</p><h2>' + status + '</h2><p style="font-size:2rem;letter-spacing:5px;color:#c6a7ff">' + code + '</p><p>WhatsApp : Appareils connectés, puis lier avec un numéro.</p><script>setTimeout(function(){location.reload()},8000)</script></body></html>');
 }
 res.writeHead(404);
 res.end('Not found');
});
server.listen(PORT, function(){ console.log('[ERYNDOR] Health server on port ' + PORT); });
function getText(message) {
 const m = message.message || {};
 return m.conversation || (m.extendedTextMessage && m.extendedTextMessage.text) || (m.imageMessage && m.imageMessage.caption) || (m.videoMessage && m.videoMessage.caption) || '';
}
function admin(sender) {
 if (!ADMIN_PHONE) return false;
 return String(sender).replace(/\D/g, '') === ADMIN_PHONE;
}
function render(record) {
 const p = record.payload || {};
 if (record.type === 'necrobank') {
  return '💀 *NECROBANK — OUVERTURE DE COMPTE*\n━━━━━━━━━━━━━━━━━━\n👤 Nom RP : *' + p.nom_rp + '*\n🆔 N° de compte : *' + p.numero_compte + '*\n💰 Argent de départ : ' + p.argent_depart + ' $\n⭐ Points : ' + p.points + ' PTS\n💎 Niveau : ' + p.niveau + '\n\n📝 *BROUILLON — EN ATTENTE D’APPROBATION ADMIN*\nAucun solde n’est modifié avant approbation.';
 }
 if (record.type === 'rapport') {
  const r = p.recompenses_proposees || {};
  return '📜 *RAPPORT OFFICIEL DE GUILDE — ERYNDOR*\n━━━━━━━━━━━━━━━━━━\n🆔 Brouillon : *' + record.id + '*\n⚔️ Quête : *' + (p.nom_quete || 'À confirmer') + '*\n🏷️ Rang : ' + (p.rang_quete || '—') + '\n🪓 Chasseur : *' + (p.chasseur || 'À confirmer') + '* (' + (p.rang_chasseur || '—') + ')\n📌 Résultat proposé : *' + (p.resultat || 'À CONFIRMER') + '*\n❤️ HP final : ' + (p.hp_final == null ? 'Non renseigné' : p.hp_final + ' / ' + (p.hp_max || '?')) + '\n⚡ Endurance finale : ' + (p.endurance_finale == null ? 'Non renseignée' : p.endurance_finale + ' / ' + (p.endurance_max || '?')) + '\n\n📖 *Résumé des événements*\n' + (p.resume_evenements || 'À compléter') + '\n\n🏆 *Récompenses proposées — non créditées*\nRéputation : +' + (r.reputation || 0) + '\nOr : ' + (r.or || 0) + '\nEXP : +' + (r.xp || 0) + '\nObjets : ' + ((r.objets || []).join(', ') || 'Aucun') + '\n\n📜 Note de la Guilde : ' + (p.note_guilde || 'Aucune') + '\nInformations manquantes : ' + ((p.informations_manquantes || []).join(', ') || 'Aucune') + '\n\n📝 *BROUILLON — AUCUNE QUÊTE NI RÉCOMPENSE N’EST VALIDÉE AUTOMATIQUEMENT*';
 }
 if (record.type === 'fiche') {
  const s = p.stats || {};
  const abilities = (p.capacites || []).map(function(x){ return '• ' + x.nom + ' — ' + x.effet + ' | Limite : ' + x.limite + ' | Coût : ' + x.cout; }).join('\n');
  return '📜 *FICHE DE PERSONNAGE — ERYNDOR*\n━━━━━━━━━━━━━━━━━━\n🆔 Brouillon : *' + record.id + '*\n👤 Nom : *' + (p.nom || 'À définir') + '*\n🧬 Race : ' + (p.race || 'À définir') + '\n🎂 Âge : ' + (p.age || 'À définir') + '\n🌍 Origine : ' + (p.origine || 'À définir') + '\n⭐ Rang : ' + (p.rang || 'E') + ' | Niveau : ' + (p.niveau || 1) + '\n🎭 Classe : ' + (p.classe || 'À définir') + '\n\n📖 *Histoire*\n' + (p.histoire || 'Non renseignée') + '\n\n🧠 *Personnalité*\n' + (p.personnalite || 'Non renseignée') + '\n\n📊 *ATTRIBUTS*\n❤️ HP : ' + (s.HP || 100) + ' | 🔷 Mana : ' + (s.mana || 50) + '\n⚡ Endurance : ' + (s.endurance || 100) + '\n💪 Force : ' + (s.force || 5) + ' | 🏃 Agilité : ' + (s.agilite || 5) + '\n🧠 Intelligence : ' + (s.intelligence || 5) + ' | 🔥 Volonté : ' + (s.volonte || 5) + '\n\n✨ *Capacités*\n' + (abilities || 'À définir') + '\n\n🎒 Équipement : ' + ((p.equipement || []).join(', ') || 'Aucun') + '\n⚠️ Faiblesses : ' + ((p.faiblesses || []).join(', ') || 'À préciser') + '\n🌱 Potentiel : ' + (p.potentiel_evolution || 'À découvrir') + '\n\n📝 *STATUT : EN ATTENTE DE VALIDATION*';
 }
 const rewards = p.recompenses || {};
 const conditions = (p.conditions_reussite || []).map(function(x){ return '• ' + x; }).join('\n');
 const complications = (p.complications || []).map(function(x){ return '• ' + x; }).join('\n');
 return '📜 *QUÊTE DE GUILDE — ERYNDOR*\n━━━━━━━━━━━━━━━━━━\n🆔 Brouillon : *' + record.id + '*\n⚔️ *' + (p.titre || 'Quête sans titre') + '*\n🏷️ Rang : ' + (p.rang || 'E') + '\n📍 Lieu : ' + (p.lieu || 'À définir') + '\n⏳ Durée : ' + (p.duree_estimee || 'À définir') + '\n👥 Niveau conseillé : ' + (p.niveau_recommande || 'Débutant') + '\n\n📖 *Contexte*\n' + (p.contexte || '') + '\n\n🎯 *Objectif*\n' + (p.objectif || '') + '\n\n✅ *Conditions de réussite*\n' + (conditions || 'À préciser') + '\n\n⚠️ *Complications possibles*\n' + (complications || 'Aucune précisée') + '\n\n🎁 *Récompenses proposées*\n💰 Or : ' + (rewards.or || 0) + '\n⭐ XP : ' + (rewards.xp || 0) + '\n📦 Objets : ' + ((rewards.objets || []).join(', ') || 'Aucun') + '\n\n🗒️ Note MJ : ' + (p.note_mj || 'Aucune') + '\n\n📝 *STATUT : EN ATTENTE DE VALIDATION*';
}
async function handle(sock, msg) {
 if (!msg.message || msg.key.fromMe) return;
 const jid = msg.key.remoteJid;
 if (!jid || jid === 'status@broadcast') return;
 const input = getText(msg).trim();
 if (!input.startsWith('!')) return;
 const bits = input.split(/\s+/);
 const command = bits.shift();
 const args = bits.join(' ');
 const sender = msg.key.participant || jid;
 const reply = function(value) { return sock.sendMessage(jid, { text:value }, { quoted:msg }); };
 if (command === '!aide') {
  return reply('⚔️ *ERYNDOR — CHRONIQUES DU CHAOS*\n\n!fiche [description] — créer une fiche\n!quete [description] — créer une quête\n!rapport [faits de mission] — rédiger un rapport de réussite ou d’échec\n!compte [nom RP] — préparer un compte NECROBANK\n!brouillons — voir les brouillons (admin)\n!valider ID — approuver un brouillon (admin)\n\nERYNDOR CORE propose. L’administrateur décide.');
 }
 if (command === '!compte') {
  if (!args) return reply('Utilisation : !compte Nom RP');
  const payload = { nom_rp:args, numero_compte:'NB-' + crypto.randomInt(10000, 99999), argent_depart:500, points:0, niveau:1 };
  const record = await store.create('necrobank', sender, payload);
  return reply(render(record) + '\n\nAdministrateur : *!valider ' + record.id + '*');
 }
 if (command === '!rapport' && !args) return reply('Utilisation : !rapport Décris la quête, le chasseur, le résultat et les valeurs finales connues.');
 if (command === '!fiche' || command === '!quete' || command === '!rapport') {
  await reply('⏳ ERYNDOR CORE prépare le brouillon…');
  let kind = 'quete';
  if (command === '!fiche') kind = 'fiche';
  if (command === '!rapport') kind = 'rapport';
  const payload = await ai.generate(kind, args);
  const record = await store.create(kind, sender, payload);
  return reply(render(record) + '\n\nAdministrateur : *!valider ' + record.id + '*');
 }
 if (command === '!brouillons') {
  if (!admin(sender)) return reply('⛔ Accès réservé à l’administrateur.');
  const records = await store.list('pending', 10);
  if (!records.length) return reply('Aucun brouillon en attente.');
  const lines = records.map(function(r) { return '• ' + r.id + ' — ' + r.type + ' — ' + (r.payload.titre || r.payload.nom || r.payload.nom_rp || 'Sans nom'); });
  return reply('📂 *BROUILLONS EN ATTENTE*\n' + lines.join('\n'));
 }
 if (command === '!valider') {
  if (!admin(sender)) return reply('⛔ Seul l’administrateur peut approuver une création.');
  if (!args) return reply('Utilisation : !valider ID');
  const record = await store.validate(args.trim(), sender);
  if (!record) return reply('Aucun brouillon en attente avec cet identifiant.');
  return reply('✅ *BROUILLON APPROUVÉ*\nIdentifiant : ' + record.id + '\nType : ' + record.type + '\nDocument approuvé par l’administrateur. Aucun solde NECROBANK, inventaire, XP ou résultat de quête n’est modifié automatiquement.');
 }
 return reply('Commande inconnue. Écris !aide pour voir les commandes.');
}
async function connect() {
 fs.mkdirSync(AUTH_DIR, { recursive:true });
 const auth = await useMultiFileAuthState(AUTH_DIR);
 const state = auth.state;
 const saveCreds = auth.saveCreds;
 const latest = await fetchLatestBaileysVersion();
 const sock = makeWASocket({ auth:state, version:latest.version, logger:pino({ level:process.env.LOG_LEVEL || 'warn' }), browser:Browsers.ubuntu('Chrome'), printQRInTerminal:false, markOnlineOnConnect:false, syncFullHistory:false });
 if (!state.creds.registered) {
  const phone = String(process.env.PHONE_NUMBER || '').replace(/\D/g, '');
  if (!phone) throw new Error('PHONE_NUMBER manquant dans les variables Render.');
  await delay(2500);
  try {
   pairingCode = await sock.requestPairingCode(phone);
   console.log('[ERYNDOR] Pairing code : ' + pairingCode);
  } catch (error) { console.error('[ERYNDOR] Pairing error : ' + error.message); }
 }
 sock.ev.on('creds.update', saveCreds);
 sock.ev.on('connection.update', async function(update) {
  if (update.connection === 'open') { connected = true; pairingCode = ''; console.log('[ERYNDOR] WhatsApp connected.'); }
  if (update.connection === 'close') {
   connected = false;
   const code = update.lastDisconnect && update.lastDisconnect.error && update.lastDisconnect.error.output && update.lastDisconnect.error.output.statusCode;
   console.error('[ERYNDOR] Connection closed : ' + code);
   if (code !== 401 && code !== 440) { await delay(8000); connect().catch(function(err){ console.error('[ERYNDOR] Reconnect failed:', err); }); }
  }
 });
 sock.ev.on('messages.upsert', async function(event) {
  for (const msg of event.messages) {
   try { await handle(sock, msg); }
   catch (error) { console.error('[ERYNDOR] Handler error:', error); }
  }
 });
}
connect().catch(function(error){ console.error('[ERYNDOR] Startup failed:', error); process.exitCode = 1; });
