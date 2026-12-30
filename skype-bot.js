// Charger les variables d'environnement au tout début
require('dotenv').config();

// Semantic RAG preload désactivé sur le chemin critique : la mémoire narrative PostgreSQL reste active.

// Le bot utilise maintenant exclusivement Transformers.js local pour le moteur IA.

const http = require('http');
const crypto = require('crypto');
// Baileys v7 is ESM-only; its API is loaded asynchronously inside connectToWhatsApp().
const pino = require('pino');
const QRCode = require('qrcode');
const fs = require('fs');
const path = require('path');
const { default: PQueue } = require('p-queue');
const { Sequelize } = require('sequelize');
const { setupDatabase, Creds } = require('./database');
const { useDatabaseAuth } = require('./database-auth');
const { handleCommand, getJid } = require('./command-handler');
const { startTutorial } = require('./tutorial-handler');
const { startDayNightCycle } = require('./game-state');
const { startModelServer } = require('./model-server');
const { startProactiveAIEngagement } = require('./proactive-engagement');
const { prepareAetherysVisualPack } = require('./aetherys-visual-pack');

let isWhatsAppConnected = false;
let currentPairingCode = null;
let currentQrCode = null;
let pendingPairingPhone = null;
let pairingCodeRequested = false;
let pairingCodeStatus = 'idle';
let pairingRequestAt = 0;
let pairingRequestIp = null;
let pairingLogInterval = null;
let activeSocket = null;
let connectionStarting = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let reconnectScheduled = false;
// Un 401 LoggedOut est définitif pour ce processus : aucune reconnexion automatique.
let authRejected = false;
let authRecoveryAttempted = false;
let undecryptableCount = 0;
const undecryptableNoticeAt = new Map();

// Baileys peut fournir un JID LID (@lid) avec son numéro associé dans
// remoteJidAlt/participantAlt. On conserve le LID d'origine pour le diagnostic,
// mais on utilise le numéro WhatsApp lorsque Baileys le fournit.
async function normalizeIncomingJid(message, sock) {
    const key = message?.key;
    if (!key) return;

    if (key.remoteJid?.endsWith('@lid') && key.remoteJidAlt?.endsWith('@s.whatsapp.net')) {
        key.remoteJidLid = key.remoteJid;
        key.remoteJid = key.remoteJidAlt;
    }

    if (key.participant?.endsWith('@lid') && key.participantAlt?.endsWith('@s.whatsapp.net')) {
        key.participantLid = key.participant;
        key.participant = key.participantAlt;
    }

    // Compatibilité avec les variantes PN déjà exposées par Baileys 6.x.
    if (key.participant?.endsWith('@lid') && key.participantPn?.endsWith('@s.whatsapp.net')) {
        key.participantLid = key.participant;
        key.participant = key.participantPn;
    }
    if (key.remoteJid?.endsWith('@lid') && key.senderPn?.endsWith('@s.whatsapp.net')) {
        key.remoteJidLid = key.remoteJid;
        key.remoteJid = key.senderPn;
    }

    // Certains messages de groupe arrivent avec un participant LID sans
    // participantPn/participantAlt. Interroger le mapping LID de Baileys avant
    // que getJid() ne rejette le message et que le mode action ne le voie jamais.
    const lidMapping = sock?.signalRepository?.lidMapping;
    if (key.participant?.endsWith('@lid') &&
        !key.participantPn?.endsWith('@s.whatsapp.net') &&
        typeof lidMapping?.getPNForLID === 'function') {
        try {
            const pn = await lidMapping.getPNForLID(key.participant);
            if (pn?.endsWith('@s.whatsapp.net')) {
                key.participantPn = pn;
                console.log(`[WA-LID] participant résolu via mapping Baileys: ${key.participant} -> ${pn}`);
            } else {
                console.warn(`[WA-LID] participant LID non résolu: ${key.participant}`);
            }
        } catch (error) {
            console.warn('[WA-LID] résolution participant échouée:', error?.message || error);
        }
    }

    if (key.remoteJid?.endsWith('@lid') &&
        !key.senderPn?.endsWith('@s.whatsapp.net') &&
        typeof lidMapping?.getPNForLID === 'function') {
        try {
            const pn = await lidMapping.getPNForLID(key.remoteJid);
            if (pn?.endsWith('@s.whatsapp.net')) {
                key.senderPn = pn;
                console.log(`[WA-LID] expéditeur résolu via mapping Baileys: ${key.remoteJid} -> ${pn}`);
            }
        } catch (error) {
            console.warn('[WA-LID] résolution expéditeur échouée:', error?.message || error);
        }
    }
}
let authResetAttempts = 0;
let pairingRejections = 0;
const MAX_RECONNECT_DELAY = 60000;

function scheduleWhatsAppReconnect(reason, minimumDelay = 5000, options = {}) {
    if (authRejected || reconnectScheduled || reconnectTimer || isWhatsAppConnected) return;
    reconnectScheduled = true;
    let wait;
    if (typeof options.fixedDelay === 'number') {
        // Pairage (515 après scan, QR expiré) : délai court et constant, sans backoff exponentiel,
        // sinon le QR met jusqu'à 60 s à réapparaître et le pairage échoue.
        wait = options.fixedDelay;
    } else {
        reconnectAttempts += 1;
        const backoff = Math.min(MAX_RECONNECT_DELAY, Math.max(minimumDelay, 3000 * (2 ** Math.min(reconnectAttempts - 1, 5))));
        const jitter = Math.floor(Math.random() * 1500);
        wait = backoff + jitter;
    }
    console.warn(`[CONN] Reconnexion planifiée dans ${Math.round(wait / 1000)}s (tentative ${reconnectAttempts}) — ${reason}`);
    reconnectTimer = setTimeout(async () => {
        reconnectTimer = null;
        reconnectScheduled = false;
        try { await connectToWhatsApp(); }
        catch (error) { console.error('[CONN] Échec de relance:', error.message); scheduleWhatsAppReconnect('échec de relance'); }
    }, wait);
}

function isAuthorizedPairingRequest(req) {
    const expectedToken = process.env.PAIRING_PAGE_TOKEN;
    const header = req.headers.authorization || '';
    if (!expectedToken || !header.startsWith('Basic ')) return false;
    try {
        const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
        const separator = decoded.indexOf(':');
        if (separator < 0) return false;
        const supplied = Buffer.from(decoded.slice(separator + 1));
        const expected = Buffer.from(expectedToken);
        return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
    } catch {
        return false;
    }
}

async function requestPairingCodeForPhone(phone, sock) {
    if (!sock || sock !== activeSocket) throw new Error('La connexion WhatsApp n’est pas prête.');
    // A stale registered=true flag can survive while WhatsApp asks for a fresh registration.
    // The live connection state and Baileys response are authoritative here.
    if (pairingCodeRequested) throw new Error('Une demande de code est déjà en cours.');
    pairingCodeRequested = true;
    pairingCodeStatus = 'requesting';
    try {
        const code = await sock.requestPairingCode(phone);
        currentPairingCode = code;
        // Pairing-code mode and QR mode are alternatives for the same attempt.
        // Stop rendering the QR once WhatsApp has issued a pairing code.
        currentQrCode = null;
        pairingCodeStatus = 'ready';
        console.log('[AUTH-CODE] Code de jumelage généré (valeur masquée).');
        return code;
    } catch (error) {
        pairingCodeStatus = 'error';
        pairingCodeRequested = false;
        console.error('[AUTH-CODE] Échec de génération du code:', error?.message || error);
        throw error;
    }
}

const server = http.createServer(async (req, res) => {
    if (req.url === '/pairing/request-code' && req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin) {
            try {
                if (new URL(origin).host !== req.headers.host) {
                    res.writeHead(403, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'Origine refusée.' }));
                }
            } catch {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: 'Origine invalide.' }));
            }
        }
        let body = '';
        req.on('data', chunk => {
            body += chunk;
            if (body.length > 256) req.destroy();
        });
        req.on('end', async () => {
            try {
                const payload = JSON.parse(body || '{}');
                const phone = String(payload.phone || '').replace(/\D/g, '');
                if (!/^\d{8,15}$/.test(phone)) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'Entre le numéro avec indicatif pays, chiffres uniquement (8 à 15 chiffres).' }));
                }
                const now = Date.now();
                const ip = req.socket.remoteAddress || 'unknown';
                if (now - pairingRequestAt < 60000 && pairingRequestIp === ip) {
                    res.writeHead(429, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'Patiente une minute avant une nouvelle demande.' }));
                }
                if (isWhatsAppConnected) {
                    res.writeHead(409, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'WhatsApp est déjà connecté.' }));
                }
                // Do not block a fresh pairing request on a stale persisted registered flag.
                // Baileys may emit a QR and report 'not logged in' while this flag remains true.
                if (pairingCodeRequested) {
                    res.writeHead(409, { 'Content-Type': 'application/json' });
                    return res.end(JSON.stringify({ error: 'Une demande de code est déjà en cours.' }));
                }
                pairingRequestAt = now;
                pairingRequestIp = ip;
                pendingPairingPhone = phone;
                if (currentQrCode && activeSocket) {
                    await requestPairingCodeForPhone(phone, activeSocket);
                } else {
                    pairingCodeStatus = 'waiting';
                }
                res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                return res.end(JSON.stringify({ status: pairingCodeStatus }));
            } catch (error) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                return res.end(JSON.stringify({ error: error?.message || 'Impossible de demander le code pour le moment.' }));
            }
        });
        return;
    }

    if (req.url === '/pairing/status') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        return res.end(JSON.stringify({
            connected: isWhatsAppConnected,
            pairingRequired: !isWhatsAppConnected,
            qrAvailable: Boolean(currentQrCode),
            pairingCode: currentPairingCode,
            pairingCodeStatus,
            pairingCodeError: pairingCodeStatus === 'error' ? 'La demande a échoué. Vérifie le numéro et consulte les logs du service.' : null
        }));
    }

    if (req.url === '/pairing') {
        let qrMarkup = '<div id="qr" style="font:16px sans-serif;color:#64748b">QR en attente…</div>';
        if (!isWhatsAppConnected && currentQrCode) {
            try {
                const qrImage = await QRCode.toDataURL(currentQrCode, { width: 320, margin: 1 });
                qrMarkup = `<img id="qr" alt="QR WhatsApp" src="${qrImage}" style="display:block;width:320px;max-width:90vw;height:auto;background:#fff;padding:8px;border-radius:8px"/>`;
            } catch (e) {
                console.error('[AUTH] QR render failed:', e.message);
            }
        } else if (isWhatsAppConnected) {
            qrMarkup = '<div id="qr" style="font:20px sans-serif;color:#00a884">Connecté</div>';
        }
        const page = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connexion WhatsApp</title></head><body style="margin:0;padding:24px;min-height:100vh;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#f8fafc;font-family:Arial,sans-serif;color:#0f172a">
        <main style="width:min(100%,380px);display:flex;flex-direction:column;align-items:center;gap:14px;background:white;padding:22px;border-radius:16px;box-shadow:0 8px 30px #0f172a12">
        <h2 style="margin:0">Connexion WhatsApp</h2><div id="qr-wrap" style="min-height:40px;display:grid;place-items:center">${qrMarkup}</div>
        <p style="margin:0;color:#64748b;text-align:center;font-size:14px">Méthode 1 : scanne le QR depuis WhatsApp → Appareils connectés.</p>
        <div style="width:100%;border-top:1px solid #e2e8f0;margin:4px 0"></div>
        <form id="pair-form" style="width:100%;display:grid;gap:10px">
          <strong>Méthode 2 : code de jumelage</strong>
          <label for="phone" style="font-size:13px;color:#475569">Numéro WhatsApp avec indicatif pays, chiffres uniquement</label>
          <input id="phone" name="phone" inputmode="numeric" autocomplete="tel" placeholder="Ex. 226XXXXXXXX" required pattern="[0-9]{8,15}" style="box-sizing:border-box;width:100%;padding:12px;border:1px solid #cbd5e1;border-radius:9px;font-size:16px"/>
          <button id="submit" type="submit" style="padding:12px;border:0;border-radius:9px;background:#128c7e;color:white;font-weight:700;font-size:15px">Générer le code pairing</button>
        </form>
        <div id="code-area" style="text-align:center;min-height:28px;width:100%;overflow-wrap:anywhere"></div>
        <p style="font-size:12px;color:#94a3b8;text-align:center;margin:0">Ne partage pas cette page ni le code avec quelqu’un.</p>
        </main>
        <script>
        const form=document.getElementById('pair-form'), submit=document.getElementById('submit'), area=document.getElementById('code-area');
        form.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;area.textContent='Demande du code…';try{const r=await fetch('/pairing/request-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:document.getElementById('phone').value})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Erreur');area.textContent=d.status==='waiting'?'Demande enregistrée : le code apparaîtra dès que WhatsApp sera prêt.':'Code en préparation…';}catch(err){area.textContent=err.message;submit.disabled=false;}});
        async function refresh(){try{const r=await fetch('/pairing/status',{cache:'no-store'});const d=await r.json();if(d.connected){area.textContent='WhatsApp est connecté.';document.getElementById('qr-wrap').textContent='Connecté';form.style.display='none';}else if(d.pairingCode){document.getElementById('qr-wrap').textContent='Code de jumelage demandé : utilise le code ci-dessous.';area.innerHTML='<div style="color:#475569;font-size:13px">Ton code de jumelage</div><div style="font-size:30px;font-weight:800;letter-spacing:5px;padding:8px">'+d.pairingCode+'</div><div style="font-size:13px;color:#64748b">WhatsApp → Appareils connectés → Connecter un appareil → Associer avec un numéro de téléphone.</div>';submit.disabled=true;}else if(d.pairingCodeStatus==='error'){area.textContent='Échec de génération. Recharge la page et réessaie plus tard.';submit.disabled=false;}}catch{}}
        refresh();setInterval(refresh,1500);
        </script></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(page);
    }

    if (req.url.startsWith('/family-wheel')) {
        const page = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ATR — Roue du Destin</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at top,#263653,#080d18 68%);color:#f4f0e7;font-family:Arial,sans-serif;display:grid;place-items:center;padding:22px}
main{width:min(100%,560px);text-align:center}.eyebrow{letter-spacing:.22em;color:#d8bd78;font-size:11px;font-weight:800}h1{font-family:Georgia,serif;font-size:clamp(27px,7vw,42px);margin:10px 0 4px}.sub{color:#aebbd0;font-size:14px;margin:0 0 20px}
.wheel-wrap{position:relative;width:min(88vw,460px);aspect-ratio:1;margin:0 auto 20px;filter:drop-shadow(0 20px 28px #0009)}
canvas{width:100%;height:100%;display:block}.pointer{position:absolute;z-index:2;top:-7px;left:50%;transform:translateX(-50%);width:0;height:0;border-left:19px solid transparent;border-right:19px solid transparent;border-top:42px solid #fff0bd;filter:drop-shadow(0 3px 3px #000)}
.result{min-height:62px;padding:14px;border:1px solid #8c7546;border-radius:14px;background:#111b2bdc;font-size:18px;font-weight:800}.note{color:#9aa9bf;font-size:12px;line-height:1.5;margin:12px auto;max-width:420px}
</style></head><body><main><div class="eyebrow">AFTER THE REBIRTH • ELION</div><h1>La Roue du Destin</h1><p class="sub">Les lignées nobles et le hasard de la naissance</p>
<div class="wheel-wrap"><div class="pointer"></div><canvas id="wheel" width="900" height="900"></canvas></div>
<div class="result" id="result">Le destin a parlé…</div><p class="note">Le résultat a déjà été tiré et sauvegardé par ATR. Cette animation le révèle ; elle ne relance pas le tirage. 75 % des personnages naissent sans maison noble.</p>
</main>
<script>
(function(){
const segments=[
{name:'Sans famille',family:'Aucune',weight:75,color:'#596273'},
{name:'EVON',family:'Evon',weight:6,color:'#b58a42'},
{name:'KATSU',family:'Katsu',weight:5.5,color:'#b64242'},
{name:'VALERION',family:'Valerion',weight:5,color:'#477fae'},
{name:'GHENO',family:'Gheno',weight:2,color:'#d7b95c'},
{name:'AUREMONT',family:'Auremont',weight:3.5,color:'#668c62'},
{name:'SOLMIRE',family:'Solmire',weight:3,color:'#8063a8'}
];
const params=new URLSearchParams(location.search);
const selected=params.get('family')||'Aucune';
const chosen=segments.findIndex(s=>s.family.toLowerCase()===selected.toLowerCase());
const index=chosen<0?0:chosen;
const canvas=document.getElementById('wheel'),ctx=canvas.getContext('2d'),cx=450,cy=450,r=410;
function draw(rotation){
ctx.clearRect(0,0,900,900);
ctx.save();ctx.translate(cx,cy);ctx.rotate(rotation);
let angle=-Math.PI/2;
segments.forEach(s=>{
const sweep=s.weight/100*Math.PI*2;
ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r,angle,angle+sweep);ctx.closePath();ctx.fillStyle=s.color;ctx.fill();ctx.lineWidth=9;ctx.strokeStyle='#111827';ctx.stroke();
ctx.save();ctx.rotate(angle+sweep/2);ctx.translate(r*.64,0);ctx.rotate(Math.PI/2);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold '+(s.family==='Aucune'?28:31)+'px Arial';ctx.shadowColor='#0009';ctx.shadowBlur=5;ctx.fillText(s.name,0,0);ctx.restore();
angle+=sweep;
});
ctx.beginPath();ctx.arc(0,0,91,0,Math.PI*2);ctx.fillStyle='#f5e9c8';ctx.fill();ctx.lineWidth=14;ctx.strokeStyle='#172033';ctx.stroke();
ctx.fillStyle='#172033';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='900 34px Georgia';ctx.fillText('ATR',0,-8);ctx.font='bold 16px Arial';ctx.fillText('DESTIN',0,27);ctx.restore();
}
let start=0,finish=0;
let before=0;for(let i=0;i<index;i++)before+=segments[i].weight/100*Math.PI*2;
const center=before+segments[index].weight/100*Math.PI;
finish=Math.PI*2*6-(center);
draw(0);
const duration=5600,started=performance.now();
function animate(now){const t=Math.min(1,(now-started)/duration),ease=1-Math.pow(1-t,4);draw(start+(finish-start)*ease);if(t<1)requestAnimationFrame(animate);else document.getElementById('result').textContent=selected==='Aucune'?'Résultat : Sans famille noble':'Résultat : Maison '+selected;}
requestAnimationFrame(animate);
})();
</script></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(page);
    }

    if (req.url === '/version') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
            service: 'GHENO-CITY-2',
            commit: process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'unknown',
            branch: process.env.RENDER_GIT_BRANCH || 'unknown',
            connected: isWhatsAppConnected,
            database: /^(1|true|yes)$/i.test(process.env.LOCAL_DATABASE || '') || !(process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.AIVEN_DATABASE_URL) ? 'sqlite-local' : 'postgres-configured'
        }));
    }

    if (req.url === '/health') {
        // Liveness : le processus tourne => 200. WhatsApp peut être en attente de pairage ;
        // cela ne doit pas empêcher Render de mettre le service en ligne ni rendre /pairing inaccessible.
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store'
        });
        res.end(JSON.stringify({
            status: 'alive',
            whatsapp: isWhatsAppConnected ? 'connected' : 'awaiting_pairing'
        }));
        return;
    }

    if (req.url === '/') {
        // La racine reste accessible pendant le pairage pour permettre d'ouvrir /pairing.
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
            status: isWhatsAppConnected ? 'healthy' : 'awaiting_pairing',
            whatsapp: isWhatsAppConnected ? 'connected' : 'awaiting_pairing'
        }));
        return;
    }

    res.writeHead(404);
    res.end();
});
const PORT = process.env.PORT || 3005;

// Aucun verrou PostgreSQL : le bot suit le démarrage simple des anciennes branches ATR.
server.listen(PORT, () => {
    console.log(`[SYSTEM] Serveur de santé actif sur le port ${PORT}`);
});

const messageQueue = new PQueue({ concurrency: 5 });

async function connectToWhatsApp() {
  const { jidNormalizedUser, downloadMediaMessage, makeWASocket, fetchLatestBaileysVersion, makeCacheableSignalKeyStore } = await import('@whiskeysockets/baileys');
  const socketState = activeSocket?.ws?.readyState;
  // WebSocket CONNECTING (0) et OPEN (1) : ne jamais créer un second socket.
  if (isWhatsAppConnected || connectionStarting || socketState === 0 || socketState === 1) {
      console.log(`[CONN] Démarrage ignoré : connexion déjà active/en cours (readyState=${socketState ?? 'n/a'}).`);
      return;
  }
  if (activeSocket && socketState !== 0 && socketState !== 1) activeSocket = null;
  connectionStarting = true;
  try {
  if (!fs.existsSync(path.join('assets', 'profiles'))) {
      fs.mkdirSync(path.join('assets', 'profiles'), { recursive: true });
  }

  const { state, saveCreds, clearSession } = await useDatabaseAuth();

  const resetToken = (process.env.RESET_SESSION || '').trim();
  if (resetToken && !['false', '0', 'no'].includes(resetToken.toLowerCase())) {
      const marker = await Creds.findOne({ where: { key: 'reset-marker' } });
      if (!marker || marker.value !== resetToken) {
          console.warn('[AUTH] RESET_SESSION demandé : effacement volontaire de la session WhatsApp.');
          await clearSession();
          await Creds.upsert({ key: 'reset-marker', value: resetToken });
          connectionStarting = false;
          return connectToWhatsApp();
      }
  }
  // RESET_SIGNAL_SESSIONS=<valeur> : réinitialise uniquement les clés de chiffrement Signal.
// Le pairage/creds WhatsApp et les tables des personnages restent intacts.
// Une seule exécution par valeur ; modifier la valeur pour lancer une nouvelle réinitialisation.
  const signalResetToken = (process.env.RESET_SIGNAL_SESSIONS || '').trim();
  if (signalResetToken && !['false', '0', 'no'].includes(signalResetToken.toLowerCase())) {
      const { Op } = require('sequelize');
      const sigMarker = await Creds.findOne({ where: { key: 'signal-reset-marker' } });
      if (!sigMarker || sigMarker.value !== signalResetToken) {
          // Nettoyage exhaustif des clés d'authentification résiduelles :
          // on conserve uniquement le snapshot principal et les marqueurs de reset.
          // Les tables joueurs/monde/quêtes ne sont jamais touchées.
          const removed = await Creds.destroy({
              where: {
                  key: {
                      [Op.notIn]: ['creds', 'reset-marker', 'signal-reset-marker']
                  }
              }
          });
          await Creds.upsert({ key: 'signal-reset-marker', value: signalResetToken });
          console.warn(`[AUTH] RESET_SIGNAL_SESSIONS="${signalResetToken}" : ${removed} clé(s) Signal supprimée(s). Pairage WhatsApp conservé.`);
          connectionStarting = false;
          return connectToWhatsApp();
      }
  }
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(`Utilisation de la version Baileys v${version.join('.')} (dernière version : ${isLatest})`);

  const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'info' });
  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, baileysLogger)
    },
    printQRInTerminal: false,
    syncFullHistory: false,
    version,
    logger: baileysLogger,
    getMessage: async key => {
        console.log('⚠️ Message non déchiffré, retry demandé:', key);
        return undefined;
    }
  });

  activeSocket = sock;
  sock.ev.on('creds.update', async () => {
    try {
      await saveCreds();
      console.log(`[AUTH] Session WhatsApp persistée dans ${require('./database').sequelize.getDialect()}.`);
    } catch (error) {
      console.error('[AUTH] Échec de persistance des credentials:', error.message);
    }
  });

  // Toujours écouter les QR, même si le snapshot indique registered=true.
  // Une session peut conserver ce marqueur alors que WhatsApp redemande un pairage.
  // Le listener conditionnel précédent ignorait alors update.qr et la page restait vide.
  if (pairingLogInterval) {
    clearInterval(pairingLogInterval);
    pairingLogInterval = null;
  }
  currentPairingCode = null;
  currentQrCode = null;
  pairingCodeRequested = false;
  pairingCodeStatus = 'idle';

  sock.ev.on('connection.update', async (update) => {
    if (update.connection === 'close') {
      currentQrCode = null;
      console.warn('[AUTH-QR] Connexion interrompue ; QR précédent invalidé.');
    }

    if (update.qr) {
      currentQrCode = update.qr;
      console.error('[AUTH-QR] QR WhatsApp généré et mémorisé pour /pairing.');
      if (pendingPairingPhone && !pairingCodeRequested) {
        const phone = pendingPairingPhone;
        pendingPairingPhone = null;
        try {
          await requestPairingCodeForPhone(phone, sock);
        } catch (error) {
          console.error('[AUTH-CODE] Demande différée impossible:', error?.message || error);
        }
      }
    }

    if (update.connection === 'open') {
      currentQrCode = null;
      currentPairingCode = null;
      console.log('[AUTH-QR] Session WhatsApp ouverte.');
    }
  });

  console.log(`[AUTH-QR] Écouteur QR actif (credentials.registered=${Boolean(sock.authState.creds.registered)}).`);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'close') {
      // Ignore les événements tardifs d'un ancien socket après une reconnexion.
      if (activeSocket && activeSocket !== sock) return;
      isWhatsAppConnected = false;
      const disconnectError = lastDisconnect?.error;
      const statusCode = disconnectError?.output?.statusCode;
      if (statusCode === 401) {
        console.error('[AUTH-401] Diagnostic:', JSON.stringify({
          name: disconnectError?.name || null,
          message: disconnectError?.message || null,
          data: disconnectError?.data ?? disconnectError?.output?.payload ?? null,
          statusCode
        }));
      }
      const isConflict = statusCode === 440 || disconnectError?.message?.toLowerCase().includes('conflict');
      const isLoggedOut = statusCode === 401;

      console.log(`[CONN] Fermée. Code: ${statusCode}, Conflict: ${isConflict}, LoggedOut: ${isLoggedOut}`);

      if (activeSocket === sock) activeSocket = null;
      currentPairingCode = null;
      currentQrCode = null;
      pendingPairingPhone = null;
      pairingCodeRequested = false;
      pairingCodeStatus = 'idle';
      if (pairingLogInterval) { clearInterval(pairingLogInterval); pairingLogInterval = null; }

      if (isLoggedOut) {
          authResetAttempts += 1;
          if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
          reconnectScheduled = false;

          // Pendant le premier pairage, un 401 ne doit jamais effacer automatiquement
          // les credentials/cles Signal stockes : laisser le proprietaire verifier
          // l'etat du pairage avant toute reinitialisation explicite.
          if (!sock.authState.creds.registered) {
              pairingRejections += 1;
              if (pairingRejections <= 3) {
                  console.warn(`[AUTH] 401 pendant le pairage initial (essai ${pairingRejections}/3) : nouveau QR dans 3 s, session conservée.`);
                  scheduleWhatsAppReconnect('401 pendant le pairage', 0, { fixedDelay: 3000 });
                  return;
              }
              authRejected = true;
              console.error('[AUTH] 401 répétés pendant le pairage initial : session conservée, aucune suppression automatique de Creds. Vérifier WhatsApp > Appareils connectés, puis relancer le service.');
              return;
          }

          // Ne jamais effacer automatiquement Creds après un 401 : la session
          // reste disponible pour diagnostic et toute réinitialisation doit être explicite.
          authRejected = true;
          console.error('[AUTH] 401 LoggedOut sur une session déjà enregistrée : reconnexion suspendue, credentials conservées. Vérifier les appareils liés avant toute réinitialisation manuelle.');
          return;
      }

      if (isConflict) {
          console.error('[CONN] Conflit Baileys 440 : une autre instance utilise probablement cette session. Vérifie que Render ne lance qu’une seule instance et qu’aucun ancien déploiement ne tourne.');
          scheduleWhatsAppReconnect('conflit de session 440', 25000);
          return;
      }

      // 515 = restartRequired : WhatsApp impose de rouvrir le socket juste après le scan du QR.
      // Il faut le faire tout de suite, avec les creds fraîchement sauvegardées.
      if (statusCode === 515) {
          scheduleWhatsAppReconnect('redémarrage requis (515)', 0, { fixedDelay: 500 });
          return;
      }
      // Tant que l'appareil n'est pas lié : pas de backoff exponentiel (QR expiré = 408, etc.).
      if (!sock.authState.creds.registered) {
          scheduleWhatsAppReconnect('QR/pairage interrompu (' + (statusCode || 'sans code') + ')', 0, { fixedDelay: 2500 });
          return;
      }

      scheduleWhatsAppReconnect('connexion fermée (' + (statusCode || 'sans code') + ')', 5000);
    } else if (connection === 'open') {
      console.log('Connecté à WhatsApp');
      isWhatsAppConnected = true;
      reconnectAttempts = 0;
      authResetAttempts = 0;
      pairingRejections = 0;
      reconnectScheduled = false;
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      try {
        await saveCreds();
        console.log('[AUTH] Snapshot final de session enregistré.');
      } catch (error) {
        console.error("[AUTH] Impossible d'enregistrer le snapshot de session:", error.message);
      }
      currentPairingCode = null;
      currentQrCode = null;

      try {
          const botJid = jidNormalizedUser(sock.user.id);
          sock.sendMessage(botJid, { text: "🚀 *SYSTÈME OPÉRATIONNEL* - After the Rebirth (ATR) est en ligne." });
      } catch (e) {}

      startDayNightCycle();
    }
  });

  console.log('[WA-IN] Listener messages.upsert enregistré; en attente des événements entrants.');
  sock.ev.on('messages.upsert', async (m) => {
    const batch = Array.isArray(m?.messages) ? m.messages : [];
    console.log(`[WA-IN RAW] événement reçu type=${m?.type || 'unknown'} messages=${batch.length}`);
    console.log(`[WA-IN] upsert type=${m?.type || 'unknown'} count=${batch.length}`);
    for (const message of batch) {
        const key = message?.key || {};
        const remoteJid = String(key.remoteJid || '');
        // Écarter les statuts/chaînes avant même de les placer dans la file RP.
        if (remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter') || remoteJid.endsWith('@broadcast')) {
            console.log(`[WA-IN] Flux non conversation ignoré avant file: ${remoteJid}`);
            continue;
        }
        console.log(`[WA-IN] id=${key.id || 'n/a'} fromMe=${Boolean(key.fromMe)} remote=${key.remoteJid || 'n/a'} remoteAlt=${key.remoteJidAlt || 'n/a'} participant=${key.participant || 'n/a'} participantAlt=${key.participantAlt || 'n/a'} content=${Boolean(message?.message)}`);
        messageQueue.add(async () => {
            try {
                if (!message.message) {
                    // Message non déchiffré : le bot ne peut pas deviner le texte reçu.
                    undecryptableCount += 1;
                    if (!key.fromMe || undecryptableCount === 1 || undecryptableCount % 25 === 0) {
                        console.warn(`[WA-IN] Message non déchiffré ignoré (id=${key.id || 'n/a'}, total=${undecryptableCount}).`);
                    }
                    const chatJid = String(key.remoteJid || '');
                    const isConversation = chatJid.endsWith('@g.us') || chatJid.endsWith('@s.whatsapp.net');
                    if (!key.fromMe && !message.messageStubType && isConversation) {
                        const now = Date.now();
                        const lastNotice = undecryptableNoticeAt.get(chatJid) || 0;
                        if (now - lastNotice >= 120000) {
                            undecryptableNoticeAt.set(chatJid, now);
                            try {
                                await sock.sendMessage(chatJid, {
                                    text: '⚠️ Je n’ai pas réussi à déchiffrer ton dernier message WhatsApp. Je n’ai donc pas reçu son contenu. Renvoie simplement ton action en texte pour que la scène puisse continuer.'
                                });
                            } catch (noticeError) {
                                console.warn('[WA-IN] Impossible d’envoyer l’avertissement de déchiffrement:', noticeError.message);
                            }
                        }
                    }
                    return;
                }

                await normalizeIncomingJid(message, sock);
                const jid = getJid(message);
                if (!jid) {
                    console.warn(`[WA-IN] Message ignoré : expéditeur/JID introuvable (id=${key.id || 'n/a'}).`);
                    return;
                }

                // Profile-image upload / 'passer' is handled once in command-handler.js.
                // Keeping a second handler here caused duplicate onboarding and premature auto-skip.

                await handleCommand(sock, message, downloadMediaMessage);
            } catch (globalError) {
                console.error("[CRITICAL] Erreur lors du traitement d'un message upsert:", globalError);
            }
        });
    }
  });
  } catch (error) {
    console.error('[CONN] Échec pendant la préparation de la connexion WhatsApp:', error?.stack || error?.message || error);
    if (!isWhatsAppConnected) {
      scheduleWhatsAppReconnect('erreur de préparation Baileys', 8000);
    }
  } finally {
    connectionStarting = false;
  }
}

if (require.main === module) {
  setupDatabase()
    .then(() => {
      console.log('[CORE] Base de données prête. Lancement prioritaire de WhatsApp...');

      // Le monde et ses cycles démarrent même si WhatsApp est temporairement hors ligne.
      startDayNightCycle();

      // Démarrer Baileys immédiatement après la base, sans attendre les tâches secondaires.
      try {
        startModelServer();
      } catch (error) {
        console.error('[AI] Démarrage du serveur de modèle impossible (WhatsApp continue):', error?.message || error);
      }
      connectToWhatsApp();

      // Préparation visuelle et monde vivant en arrière-plan.
      prepareAetherysVisualPack()
        .then(() => console.log('[VISUAL] Pack visuel Aetheris prêt.'))
        .catch(err => console.error('[VISUAL] Préparation du pack visuel échouée:', err));

      require('./world-engine').initializeWorld()
        .then(() => console.log('[WORLD] Monde vivant initialisé en arrière-plan.'))
        .catch(err => console.error('[WORLD] Initialisation du monde vivant échouée:', err));
    })
    .catch(err => {
      console.error('[CRITICAL] Échec du démarrage de la base de données:', err);
      process.exit(1);
    });
}
