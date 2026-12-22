/**
 * Mémoire narrative persistante locale.
 * PostgreSQL (WorldJournal) est l'unique stockage de continuité narrative.
 * Aucun client Redis/Upstash ni index distant n'est initialisé ici.
 */
const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, 1600);
const PLAYER_PREFIX = 'LOCAL_PLAYER_MEMORY:';
const WORLD_PREFIX = 'LOCAL_WORLD_MEMORY:';

function encodeEvent(prefix, event) {
  return prefix + JSON.stringify({
    type: event.type || 'world_event',
    playerId: event.playerId || null,
    playerName: event.playerName || null,
    location: event.location || null,
    subLocation: event.subLocation || null,
    action: clean(event.action || ''),
    summary: clean(event.summary || event.entry || ''),
    impacts: Array.isArray(event.impacts) ? event.impacts.map(clean).filter(Boolean).slice(0, 12) : [],
    at: event.at || new Date().toISOString()
  });
}

function decodeEntry(entry, prefix) {
  const raw = String(entry || '');
  if (!raw.startsWith(prefix)) return null;
  try { return JSON.parse(raw.slice(prefix.length)); } catch { return null; }
}

async function rememberValidatedAction({ player, action, summary, location, subLocation, impacts = [] }) {
  if (!player?.whatsappId) return false;
  const { WorldJournal } = require('./database');
  const event = {
    type: 'validated_action',
    playerId: String(player.whatsappId),
    playerName: player.name,
    location,
    subLocation,
    action: clean(action),
    summary: clean(summary),
    impacts
  };
  await WorldJournal.create({
    entry: encodeEvent(PLAYER_PREFIX, event),
    category: 'memory',
    importance: 2,
    timestamp: new Date()
  });
  return true;
}

async function rememberImportantEvent(event = {}) {
  const { WorldJournal } = require('./database');
  await WorldJournal.create({
    entry: encodeEvent(WORLD_PREFIX, event),
    category: 'world_memory',
    importance: Math.max(1, Math.min(5, Number(event.importance) || 2)),
    timestamp: new Date()
  });
  return true;
}

async function getNarrativeContext({ player, location, subLocation, limit = 6 }) {
  const { WorldJournal } = require('./database');
  const rows = await WorldJournal.findAll({
    where: { category: ['memory', 'world_memory'] },
    order: [['id', 'DESC']],
    limit: Math.max(30, limit * 8)
  });

  const playerMemory = [];
  const localMemory = [];
  const worldMemory = [];
  for (const row of rows) {
    const own = decodeEntry(row.entry, PLAYER_PREFIX);
    const world = decodeEntry(row.entry, WORLD_PREFIX);
    if (own && String(own.playerId) === String(player?.whatsappId)) {
      if (playerMemory.length < limit) playerMemory.push(own);
      if (own.location === location && own.subLocation === subLocation && localMemory.length < 4) localMemory.push(own);
      else if (own.location === location && worldMemory.length < 3) worldMemory.push(own);
    } else if (world && worldMemory.length < 3) {
      worldMemory.push(world);
    }
    if (playerMemory.length >= limit && localMemory.length >= 4 && worldMemory.length >= 3) break;
  }

  const summary = playerMemory.slice().reverse()
    .map(event => clean(`${event.location || '?'} > ${event.subLocation || '?'}: ${event.summary || event.action}`))
    .join('\n• ').slice(-5000) || null;

  return {
    enabled: true,
    playerMemory: playerMemory.reverse(),
    localMemory: localMemory.reverse(),
    worldMemory: worldMemory.reverse(),
    summary
  };
}

function formatMemoryContext(memory) {
  if (!memory?.enabled) return 'Mémoire narrative locale indisponible pour cette requête.';
  const fmt = event => {
    const impact = event.impacts?.length ? ` | Conséquences: ${event.impacts.join('; ')}` : '';
    return `- [${event.at || 'ancien'}] ${event.playerName || 'Monde'} @ ${event.location || '?'} > ${event.subLocation || '?'} : ${event.summary || event.action || ''}${impact}`;
  };
  return [
    'RÉSUMÉ PERSISTANT DU JOUEUR:',
    memory.summary || 'Aucun résumé compact encore enregistré.',
    '',
    'SOUVENIRS PERSISTANTS DU JOUEUR:',
    ...(memory.playerMemory.length ? memory.playerMemory.map(fmt) : ['- Aucun événement enregistré.']),
    '',
    'SOUVENIRS DE LA SCÈNE:',
    ...(memory.localMemory.length ? memory.localMemory.map(fmt) : ['- Aucun événement local récent.']),
    '',
    'CONTEXTE DU ROYAUME:',
    ...(memory.worldMemory.length ? memory.worldMemory.map(fmt) : ['- Aucun événement régional récent.'])
  ].join('\n').slice(0, 5000);
}

module.exports = {
  isUpstashMemoryEnabled: () => false,
  rememberValidatedAction,
  rememberImportantEvent,
  getNarrativeContext,
  formatMemoryContext
};
