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

function tokenize(value) {
  return new Set(String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\\s+/)
    .filter(word => word.length >= 3 && !['dans', 'avec', 'pour', 'mais', 'alors', 'elle', 'elles', 'vous', 'nous', 'leur', 'cette', 'cela', 'fait', 'faire', 'etre', 'avoir', 'tout', 'tous'].includes(word)));
}

function relevanceScore(event, queryTokens, location, subLocation, playerId) {
  const text = [event.action, event.summary, ...(event.impacts || []), event.playerName, event.location, event.subLocation].join(' ');
  const tokens = tokenize(text);
  let overlap = 0;
  for (const token of queryTokens) if (tokens.has(token)) overlap++;
  let score = overlap * 3;
  if (String(event.playerId || '') === String(playerId || '')) score += 8;
  if (event.location === location) score += 5;
  if (event.subLocation === subLocation) score += 8;
  if (event.type === 'validated_action') score += 2;
  const ageDays = Math.max(0, (Date.now() - new Date(event.at || 0).getTime()) / 86400000);
  score += Math.max(0, 4 - ageDays * 0.15);
  return score;
}

async function getNarrativeContext({ player, location, subLocation, query = '', limit = 8 }) {
  const { WorldJournal } = require('./database');
  const playerId = String(player?.whatsappId || '');
  const queryTokens = tokenize([query, location, subLocation, player?.name].join(' '));
  // Read a bounded candidate pool, then rank it by relevance instead of
  // assuming the newest 30 global journal rows are the useful memories.
  const rows = await WorldJournal.findAll({
    where: { category: ['memory', 'world_memory'] },
    order: [['id', 'DESC']],
    limit: 250
  });

  const candidates = [];
  for (const row of rows) {
    const own = decodeEntry(row.entry, PLAYER_PREFIX);
    const world = decodeEntry(row.entry, WORLD_PREFIX);
    if (own && String(own.playerId) === playerId) {
      candidates.push({ ...own, memoryKind: 'player', importance: Number(row.importance) || 1 });
    } else if (world) {
      // World events are shared context, but only retain events tied to the
      // current region unless they explicitly match the current action.
      const sameRegion = !world.location || world.location === location;
      if (sameRegion) candidates.push({ ...world, memoryKind: 'world', importance: Number(row.importance) || 1 });
    }
  }

  const ranked = candidates.map(event => ({
    event,
    score: relevanceScore(event, queryTokens, location, subLocation, playerId) + (event.importance || 1)
  })).sort((a, b) => b.score - a.score);

  const selected = [];
  const seen = new Set();
  for (const item of ranked) {
    const event = item.event;
    const key = [event.type, event.at, event.action, event.summary].join('|');
    if (seen.has(key)) continue;
    // Avoid filling the entire context with weakly related world events.
    if (item.score < 5 && selected.length >= 2) continue;
    seen.add(key);
    selected.push({ ...event, relevance: item.score });
    if (selected.length >= Math.max(3, Math.min(12, Number(limit) || 8))) break;
  }

  const playerMemory = selected.filter(event => event.memoryKind === 'player');
  const localMemory = playerMemory.filter(event => event.location === location && event.subLocation === subLocation);
  const worldMemory = selected.filter(event => event.memoryKind === 'world');
  const summary = selected.slice(0, 6).reverse()
    .map(event => clean(`${event.location || '?'} > ${event.subLocation || '?'}: ${event.summary || event.action}`))
    .join('\\n• ').slice(-2600) || null;

  console.log('[RAG] Mémoire récupérée:', {
    candidates: candidates.length,
    selected: selected.length,
    player: playerMemory.length,
    local: localMemory.length,
    world: worldMemory.length
  });

  return { enabled: true, playerMemory, localMemory, worldMemory, summary, retrieved: selected };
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
