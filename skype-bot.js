// Charger les variables d'environnement au tout début
require('dotenv').config();

// Note : La vérification pour GROQ_API_KEY a été supprimée car le bot utilise maintenant Pollination AI.

const http = require('http');
const { getContentType, jidNormalizedUser, delay, downloadMediaMessage, makeWASocket, fetchLatestBaileysVersion } = require('@animebails/baileys');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { default: PQueue } = require('p-queue');
const { Sequelize } = require('sequelize');
const { setupDatabase, Player } = require('./database');
const { useDatabaseAuth } = require('./database-auth');
const { handleCommand, getJid } = require('./command-handler');
const { handleNaturalMessage } = require('./human-ai');
const { startTutorial } = require('./tutorial-handler');
const { startDayNightCycle } = require('./game-state');
const { startModelServer } = require('./model-server');

// Crée un serveur HTTP minimaliste pour répondre aux contrôles de santé de Render
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running');
});
const PORT = process.env.PORT || 3000;
let serverStarted = false;
let reconnectTimer = null;
let reconnectAttempts = 0;

// Initialisation de la queue pour gérer la charge
const messageQueue = new PQueue({ concurrency: 5 });

async function connectToWhatsApp() {
  // Assure que le dossier des profils existe
  if (!fs.existsSync(path.join('assets', 'profiles'))) {
      fs.mkdirSync(path.join('assets', 'profiles'), { recursive: true });
  }

  const { state, saveCreds } = await useDatabaseAuth();
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Utilisation de la version Baileys v${version.join('.')} (dernière version : ${isLatest})`);

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: false,
    browser: ['Ubuntu', 'Chrome', '128.0.6613.86'],
    version,
    logger: pino({ level: 'silent' }),
    syncFullHistory: false,
    markOnlineOnConnect: true,
    retryRequestDelayMs: 250,
    maxMsgRetryCount: 5,
    getMessage: async (key) => {
      try {
        if (key && key.id) {
          console.log(`[RETRY] Requesting re-encryption for message ID: ${key.id}`);
        }
      } catch (err) {
        console.error('[RETRY ERROR]', err);
      }
      return { conversation: '🔄 Réessaye d\'envoyer ton message' };
    }
  });

  // Handle pairing code logic
  if (!sock.authState.creds.registered) {
    const phoneNumber = process.env.PHONE_NUMBER;
    if (!phoneNumber) {
      console.error('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
      console.error('!!! ERREUR : Le numéro de téléphone n\'est pas configuré.   !!!');
      console.error('!!! Créez un fichier .env avec : PHONE_NUMBER=votre_numéro !!!');
      console.error('!!! Exemple : PHONE_NUMBER=33612345678 (sans le signe +)  !!!');
      console.error('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
      process.exit(1);
    }

    await delay(1500); // Small delay to ensure the socket is ready
    console.log(`Tentative de connexion avec le numéro de téléphone : ${phoneNumber}`);
    console.log('Demande du code de pairage...');
    try {
      const code = await sock.requestPairingCode(phoneNumber);
      console.log('==============================================================');
      console.log('Votre code de pairage Skype :');
      console.log(`➡️➡️➡️   ${code?.match(/.{1,4}/g)?.join('-') || code}   ⬅️⬅️⬅️`);
      console.log('==============================================================');
      console.log('Ouvrez WhatsApp sur votre téléphone, allez dans "Appareils connectés" > "Connecter un appareil" et entrez ce code.');
    } catch (error) {
      console.error('Impossible de demander le code de pairage :', error);
      process.exit(1);
    }
  }

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = statusCode !== 401;
      const registered = Boolean(sock.authState?.creds?.registered);

      console.log('Connection fermée à cause de :', lastDisconnect?.error, ', reconnexion:', shouldReconnect);

      // Ne pas recréer un socket toutes les quelques secondes avant que le premier pairing soit terminé.
      // Cela redemandait le code de pairing en boucle sans résoudre l'authentification.
      if (shouldReconnect && !registered) {
        console.error('[AUTH] Session WhatsApp non enregistrée : arrêt de la reconnexion automatique pour éviter de redemander le code en boucle. Vérifiez le pairing et les logs Render.');
        return;
      }

      if (shouldReconnect && reconnectTimer === null) {
        const waitMs = Math.min(3000 * (2 ** reconnectAttempts), 30000);
        reconnectAttempts += 1;
        console.log(`[WA] Nouvelle tentative dans ${Math.round(waitMs / 1000)} s.`);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connectToWhatsApp().catch((error) => {
            console.error('[WA] Échec de la reconnexion :', error);
          });
        }, waitMs);
      } else if (!shouldReconnect) {
        console.error('[AUTH] WhatsApp a refusé/terminé la session (401). Vérifiez l’appareil lié avant de relancer le pairing.');
      }
    } else if (connection === 'open') {
      reconnectAttempts = 0;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      console.log('Connecté à WhatsApp');
      startDayNightCycle();

      // Démarre le serveur HTTP uniquement si ce n'est pas déjà fait
      if (!serverStarted) {
          server.listen(PORT, () => {
              console.log(`Server listening on port ${PORT} for Render health checks.`);
              serverStarted = true;
          });
      }
    }
  });

  sock.ev.on('creds.update', async () => {
    await saveCreds();
    console.log('[AUTH] Session synchronisée avec la base de données.');
  });

  sock.ev.on('messages.upsert', async (m) => {
    for (const message of m.messages) {
        messageQueue.add(async () => {
            try {
                if (!message.message) return;

                const jid = getJid(message);
                if (!jid) return;

                // L'IA répond aux conversations naturelles ; les commandes restent prioritaires.
                const handledByAI = await handleNaturalMessage(sock, message);
                if (!handledByAI) {
                    await handleCommand(sock, message, downloadMediaMessage);
                }
            } catch (globalError) {
                console.error('[CRITICAL] Erreur lors du traitement d\'un message upsert:', globalError);
            }
        });
    }
  });
}

setupDatabase()
  .then(() => {
    console.log('[CORE] Base de données prête. Lancement du bot...');

    connectToWhatsApp();
  })
  .catch(err => {
    console.error('[CRITICAL] Échec du démarrage de la base de données:', err);
    process.exit(1);
  });
