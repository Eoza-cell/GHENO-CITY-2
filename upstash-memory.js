/**
 * Mémoire narrative personnelle persistante ATR.
 * Stockage principal : PostgreSQL / table PlayerMemories.
 * WorldJournal reste lu en compatibilité avec les anciennes sauvegardes.
 */
const clean = value => String(value || '').replace(/\\s+/g, ' ').trim().slice(0, 1800);
const PLAYER_PREFIX = 'LOCAL_PLAYER_MEMORY:';
const WORLD_PREFIX = 'LOCAL_WORLD_MEMORY:';

function tokenize(value) {
  return new Set(String(value || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\\s+/)
    .filter(word => word.length >= 3 && !['dans','avec','pour','mais','alors','elle','elles','vous','nous','leur','cette','cela','fait','faire','etre','avoir','tout','tous','joueur','personnage'].includes(word)));
}

function scoreMemory(memory, tokens, location, subLocation) {
  const haystack = [memory.content, memory.action, memory.location, memory.subLocation, memory.category, ...(memory.impacts || [])].join(' ');
  const terms = tokenize(haystack);
  let score = Math.max(0, Number(memory.importance) || 1) * 2;
  for (const token of tokens) if (terms.has(token)) score += 3;
  if (memory.location && memory.location === location) score += 5;
  if (memory.subLocation && memory.subLocation === subLocation) score += 7;
  const ageDays = Math.max(0, (Date.now() - new Date(memory.createdAt || memory.at || 0).getTime()) / 86400000);
  score += Math.max(0, 3 - ageDays * 0.08);
  if (memory.category === 'quest' || memory.category === 'relationship' || memory.category === 'identity') score += 5;
  return score;
}

async function rememberValidatedAction({ player, action, summary, location, subLocation, impacts = [] }) {
  if (!player?.whatsappId) return false;
  const { PlayerMemory } = require('./database');
  const safeImpacts = Array.isArray(impacts) ? impacts.map(clean).filter(Boolean).slice(0, 12) : [];
  const text = clean(summary || action);
  const combined = (String(action || '') + ' ' + text + ' ' + safeImpacts.join(' ')).toLowerCase();
  let category = 'scene';
  let importance = 2;
  if (/quête|objectif|mission|quest|récompense/.test(combined)) { category = 'quest'; importance = 5; }
  else if (/confiance|respect|relation|promis|promesse|trahison|amitié|rivalité/.test(combined)) { category = 'relationship'; importance = 4; }
  else if (/hp|pv|mp|pm|dégât|bless|combat|technique/.test(combined)) { category = 'combat'; importance = 3; }
  else if (/nom|origine|classe|famille|identité|apparence/.test(combined)) { category = 'identity'; importance = 5; }
  await PlayerMemory.create({
    playerWhatsappId: String(player.whatsappId),
    category,
    content: text,
    action: clean(action),
    impacts: JSON.stringify(safeImpacts),
    location: location || null,
    subLocation: subLocation || null,
    importance,
    metadata: { source: 'validated_rp_turn', version: 2 }
  });
  return true;
}

async function rememberImportantEvent(event = {}) {
  const { WorldJournal } = require('./database');
  await WorldJournal.create({
    entry: WORLD_PREFIX + JSON.stringify({
      type: event.type || 'world_event',
      location: event.location || null,
      subLocation: event.subLocation || null,
      summary: clean(event.summary || event.entry || ''),
      at: new Date().toISOString()
    }),
    category: 'world_memory',
    importance: Math.max(1, Math.min(5, Number(event.importance) || 2)),
    timestamp: new Date()
  });
  return true;
}

async function getNarrativeContext({ player, location, subLocation, query = '', limit = 8 }) {
  const { PlayerMemory, WorldJournal } = require('./database');
  const playerId = String(player?.whatsappId || '');
  if (!playerId) return { enabled: true, retrieved: [] };
  const tokens = tokenize([query, location, subLocation, player?.name].join(' '));
  const [rows, legacyRows] = await Promise.all([
    PlayerMemory.findAll({ where: { playerWhatsappId: playerId }, order: [['createdAt', 'DESC']], limit: 180 }),
    WorldJournal.findAll({ where: { category: ['memory', 'world_memory'] }, order: [['id', 'DESC']], limit: 180 })
  ]);
  const candidates = rows.map(row => {
    let impacts = [];
    try { impacts = Array.isArray(row.impacts) ? row.impacts : JSON.parse(row.impacts || '[]'); } catch (_) {}
    return {
      type: row.category, category: row.category, content: row.content,
      summary: row.content, action: row.action, impacts,
      location: row.location, subLocation: row.subLocation,
      importance: row.importance, createdAt: row.createdAt, memoryKind: 'player'
    };
  });
  // Read older WorldJournal-based memories so existing history is not lost.
  for (const row of legacyRows) {
    const raw = String(row.entry || '');
    if (!raw.startsWith(PLAYER_PREFIX)) continue;
    try {
      const event = JSON.parse(raw.slice(PLAYER_PREFIX.length));
      if (String(event.playerId || '') !== playerId) continue;
      candidates.push({ ...event, content: event.summary, summary: event.summary, createdAt: event.at, importance: row.importance, memoryKind: 'legacy' });
    } catch (_) {}
  }
  const ranked = candidates.map(memory => ({ memory, score: scoreMemory(memory, tokens, location, subLocation) }))
    .sort((a, b) => b.score - a.score);
  const selected = [];
  const seen = new Set();
  for (const item of ranked) {
    const m = item.memory;
    const key = [m.category, m.action, m.content, m.createdAt].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push({ ...m, relevance: item.score });
    if (selected.length >= Math.max(4, Math.min(14, Number(limit) || 8))) break;
  }
  const playerMemory = selected.filter(m => m.memoryKind === 'player' || m.memoryKind === 'legacy');
  const localMemory = playerMemory.filter(m => m.location === location && m.subLocation === subLocation);
  const summary = selected.slice(0, 10).reverse()
    .map(m => clean((m.location || '?') + ' > ' + (m.subLocation || '?') + ' : ' + (m.content || m.action)))
    .join('\\n• ').slice(-4200) || null;
  console.log('[ATR MEMORY] PostgreSQL recall:', { playerId, candidates: candidates.length, selected: selected.length, local: localMemory.length });
  return { enabled: true, playerMemory, localMemory, worldMemory: [], summary, retrieved: selected };
}

function formatMemoryContext(memory) {
  if (!memory?.enabled) return '';
  const events = Array.isArray(memory.retrieved) ? memory.retrieved.slice(0, 12) : [];
  if (!events.length) return 'Aucun souvenir personnel pertinent retrouvé.';
  return [
    'MÉMOIRE PERSONNELLE PERSISTANTE — faits déjà vécus, ne pas les réinitialiser :',
    ...events.map(event => {
      const where = [event.location, event.subLocation].filter(Boolean).join(' / ');
      const impacts = Array.isArray(event.impacts) && event.impacts.length ? ' | Faits système : ' + event.impacts.join('; ') : '';
      return '- [' + (event.category || event.type || 'souvenir') + '] ' + (where || 'lieu inconnu') + ' | ' + (event.content || event.summary || event.action || '') + impacts;
    })
  ].join('\\n').slice(0, 4600);
}

module.exports = {
  isUpstashMemoryEnabled: () => false,
  rememberValidatedAction,
  rememberImportantEvent,
  getNarrativeContext,
  formatMemoryContext
};
