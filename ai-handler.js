const { Player, Dungeon, Quest, PlayerQuest, Bank, Item, sequelize, Kingdom, Conflict, School, NPC, NPCRelationship, Skill, RPMessage, WorldJournal, Monster, Entity, Club, Pact, House, Duel, TournamentParticipant, safeFindOrCreate } = require('./database');
const { sendWithImage, shouldNotifyPlayer } = require('./message-handler');
const { generatePaperImage } = require('./paper-generator');
const { generateBlackboardImage } = require('./blackboard-generator');
const { generate3DVisual } = require('./three-renderer');
const { generateActionVisual } = require('./action-visual-generator');
const { generateProfileCard } = require('./profile-generator');
const { Op } = require('sequelize');
const { callAI } = require('./ai-utils');
const questUtils = require('./quest-utils');
const { processActions } = require('./action-processor');
const { checkLevelUp } = require('./level-utils');
const { isDay, getWeather } = require('./game-state');
const { getPersistentRPTime, getWorldHeader } = require('./world-clock');
const { formatRankProfile, rankIndex, STAT_CAPS, normalizeRank } = require('./rank-power');
const { getNarrativeContext, formatMemoryContext, rememberValidatedAction } = require('./upstash-memory');

/**
 * Searches Google Images for an anime representation of a technique name,
 * with a high-speed Pollinations AI image generation fallback if blocked or unsuccessful.
 */
async function fetchTechniqueImage(techniqueName) {
    const axios = require('axios');
    const query = encodeURIComponent(`${techniqueName} anime skill visual effect`);
    const fallbackGoogleUrl = `https://www.google.com/search?q=${query}&tbm=isch`;

    const userAgents = [
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Safari/537.36"
    ];

    try {
        console.log(`[Google Images] Searching for technique: ${techniqueName}`);
        const response = await axios.get(fallbackGoogleUrl, {
            headers: {
                'User-Agent': userAgents[Math.floor(Math.random() * userAgents.length)],
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8'
            },
            timeout: 5000
        });

        const html = response.data;
        const imgRegex = /src="([^"]+)"/g;
        let match;
        const urls = [];
        while ((match = imgRegex.exec(html)) !== null) {
            const url = match[1];
            if (url.startsWith('http') && !url.includes('googlelogo') && !url.includes('gif')) {
                urls.push(url);
            }
        }

        if (urls.length > 0) {
            const targetUrl = urls[Math.min(urls.length - 1, 1)];
            console.log(`[Google Images] Found URL: ${targetUrl}`);
            const imgBuf = await axios.get(targetUrl, { responseType: 'arraybuffer', timeout: 5000 });
            return Buffer.from(imgBuf.data);
        }
    } catch (err) {
        console.error(`[Google Images] Error scraping images for ${techniqueName}:`, err.message);
    }

    // Attempt Hugging Face Image Generation first (supporting local-feeling/API-based adventure illustrations)
    try {
        console.log(`[Hugging Face] Generating image for "${techniqueName}"...`);
        const hfToken = process.env.HF_TOKEN || process.env.HF_API_KEY;
        const headers = { 'Content-Type': 'application/json' };
        if (hfToken) {
            headers['Authorization'] = `Bearer ${hfToken}`;
        }
        const promptText = `epic high resolution anime illustration of the technique called "${techniqueName}", glowing energy, masterpiece art`;
        const resp = await axios.post("https://api-inference.huggingface.co/models/black-forest-labs/FLUX.1-schnell", {
            inputs: promptText
        }, {
            headers,
            responseType: 'arraybuffer',
            timeout: 8000
        });
        if (resp.status === 200 && resp.data) {
            console.log(`[Hugging Face] ✅ Success generating image!`);
            return Buffer.from(resp.data);
        }
    } catch (hfErr) {
        console.warn(`[Hugging Face] Image generation failed, falling back to Pollinations:`, hfErr.message);
    }

    try {
        console.log(`[Hugging Face] Generating image for "${techniqueName}" via Hugging Face...`);
        const cleanPrompt = `high resolution epic anime illustration of the technique called "${techniqueName}", glowing energy, spectacular visual effects, dramatic combat stance, masterpiece art`;
        const { generateHuggingFaceImage } = require('./message-handler');
        return await generateHuggingFaceImage(cleanPrompt);
    } catch (pErr) {
        console.error(`[Hugging Face Fallback] Technique generation failed:`, pErr.message);
    }

    return null;
}

/**
 * Helper to fuzzy-match player names, stripping out symbols, @mentions, spaces, and punctuation.
 */
/**
 * Resolve explicit movement intents BEFORE the AI narrates.
 * This makes the player's physical scene persistent in PostgreSQL instead of
 * trusting an LLM sentence such as "Nevo arrives at the captain".
 */
function normalizeSceneText(value = '') {
    return String(value)
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

async function resolveExplicitDestination(player, actionText) {
    const raw = String(actionText || '').trim();
    const text = normalizeSceneText(raw);
    const movementMatch = text.match(/\b(?:je me dirige vers|je me dirige dans|je me dirige a|je me dirige du cote de|je marche jusqu a|je marche vers|je vais jusqu a|je me rends jusqu a|je pars en direction de|je fais route vers|je prends la direction de|je prends le chemin de|je continue vers|je vais vers|je vais voir|je me rends vers|je pars vers|je file vers|je fonce vers|je retourne vers|je retourne a|je retourne au|je retourne aux|je reviens vers|je reviens a|je reviens au|je reviens aux|je voyage vers|je traverse .{1,50}? pour aller a|je sors de .{1,50}? pour aller a|je cours(?: a vitesse maximale| a toute vitesse| a pleine vitesse| rapidement| vite)? vers|je sprinte vers|je sprint vers|je vais en|je pars en|je pars au|je pars aux|je pars a|je pars dans|je me rends en|je vais a|je vais au|je vais aux|je vais dans|je vais chez|je pars pour|je voyage vers|je voyage a|je me teleporte vers|je me teleporte a|je rejoins|je retrouve|je rentre dans|je penetre dans|je me rends a|je me rends au|je me rends aux|je me rends dans|je prends la route vers|je quitte .{1,70}? pour|on va a|on va au|on va aux|on part pour|on se rend a|on se rend au|direction)\b/);
    const entersCurrentPlace = /\b(je rentre|je entre|j entre|je vais a l interieur|je penetre)\b/.test(text) &&
        /\b(a l interieur|dans|dedans)\b/.test(text);

    if (entersCurrentPlace && player.subLocation && player.subLocation !== 'Centre-ville') {
        return {
            location: player.location,
            zone: player.zone || 'Centre-ville',
            subLocation: player.subLocation,
            anchor: player.subLocation,
            source: 'contextual-enter'
        };
    }
    if (!movementMatch) return null;

    let target = text.slice(movementMatch.index + movementMatch[0].length)
        .replace(/^(?:a|au|aux|en|dans|chez|pour|vers|la|le|les|l|de|du|des)\s+/, '')
        .replace(/\b(maintenant|directement|rapidement|vite|tout de suite|s il te plait|stp)\b/g, '')
        .replace(/\b(pour rejoindre|afin de rejoindre|et je rejoins)\b.*$/g, '')
        .trim();
    if (!target) return null;

    const scoreName = (name) => {
        const candidate = normalizeSceneText(name);
        if (!candidate) return 0;
        if (target === candidate) return 100;
        if (target.includes(candidate)) return 80 + Math.min(candidate.length, 15);
        if (candidate.includes(target) && target.length >= 4) return 65 + Math.min(target.length, 15);
        const words = candidate.split(' ').filter(w => w.length >= 4);
        const matches = words.filter(w => target.includes(w));
        return matches.length >= 2 ? 40 + matches.reduce((n, w) => n + Math.min(w.length, 8), 0) : 0;
    };

    // 1) A named NPC is a valid destination anywhere in the world.
    const npcs = await NPC.findAll().catch(() => []);
    let bestNpc = null;
    let bestNpcScore = 0;
    for (const npc of npcs) {
        const score = Math.max(
            scoreName(npc.name),
            scoreName(npc.role),
            scoreName(npc.name + ' ' + (npc.role || ''))
        );
        if (score > bestNpcScore) {
            bestNpc = npc;
            bestNpcScore = score;
        }
    }
    if (bestNpc && bestNpcScore >= 65 && bestNpc.subLocation) {
        return {
            location: bestNpc.location || player.location,
            zone: bestNpc.zone || 'Centre-ville',
            subLocation: bestNpc.subLocation,
            anchor: bestNpc.name,
            source: 'npc'
        };
    }

    // 2) Schools and registered institutions.
    const schools = await School.findAll().catch(() => []);
    let bestSchool = null;
    let bestSchoolScore = 0;
    for (const school of schools) {
        const score = scoreName(school.name);
        if (score > bestSchoolScore) {
            bestSchool = school;
            bestSchoolScore = score;
        }
    }
    if (bestSchool && bestSchoolScore >= 65) {
        return {
            location: bestSchool.kingdomName || player.location,
            zone: bestSchool.name,
            subLocation: bestSchool.subLocation || bestSchool.name,
            anchor: bestSchool.name,
            source: 'school'
        };
    }

    // Resolve destinations against the persistent hierarchical PostgreSQL place catalogue.
    // This catalogue is seeded from cities, NPC locations, schools and registered world landmarks.
    try {
        const worldEngine = require('./world-engine');
        const worldPlace = await worldEngine.resolveWorldPlace(target, player);
        if (worldPlace) return worldPlace;
    } catch (catalogueError) {
        console.warn('[SCENE STATE] World place catalogue lookup failed:', catalogueError.message);
    }

    // Canonical aliases for Eldoria docks, which are described in quest briefs.
    // Persist this transition so later actions cannot reload the player at the militia post.
    const isElion = /elion|eldoria/i.test(String(player.location || ''));
    if (isElion && /\b(quais|quai|port|entrepots?|entrepot)\b/.test(target)) {
        const isWarehouse = /\b(entrepots?|entrepot)\b/.test(target);
        return {
            location: player.location,
            zone: 'Quartier des Quais',
            subLocation: isWarehouse ? 'Entrepôts du Quartier des Quais' : 'Quais d’Eldoria',
            anchor: isWarehouse ? 'Entrepôts du Quartier des Quais' : 'Quais d’Eldoria',
            source: 'eldoria-docks-alias'
        };
    }

    // 3) Registered cities, landmarks and destinations from the persistent world atlas.
    try {
        const { Location } = require('./world-engine');
        const places = await Location.findAll();
        let bestPlace = null;
        let bestPlaceScore = 0;
        for (const place of places) {
            const score = scoreName(place.name);
            if (score > bestPlaceScore) {
                bestPlace = place;
                bestPlaceScore = score;
            }
        }
        if (bestPlace && bestPlaceScore >= 65) {
            const isCity = String(bestPlace.kind || '').toLowerCase() === 'city';
            return {
                location: bestPlace.ownerFaction || player.location,
                zone: isCity ? bestPlace.name : (player.zone || 'Centre-ville'),
                subLocation: isCity ? 'Centre-ville' : bestPlace.name,
                anchor: bestPlace.name,
                source: 'world-atlas'
            };
        }
    } catch (atlasError) {
        console.warn('[SCENE STATE] Atlas destination lookup unavailable:', atlasError.message);
    }

    // 4) Kingdom-level travel. Pick a city documented in that kingdom's own description.
    const kingdoms = await Kingdom.findAll().catch(() => []);
    let bestKingdom = null;
    let bestKingdomScore = 0;
    for (const kingdom of kingdoms) {
        const score = scoreName(kingdom.name);
        if (score > bestKingdomScore) {
            bestKingdom = kingdom;
            bestKingdomScore = score;
        }
    }
    if (bestKingdom && bestKingdomScore >= 65) {
        const cityMatch = String(bestKingdom.description || '').match(/Villes\s*:\s*([^.]*)/i);
        const firstCity = cityMatch ? cityMatch[1].split(',').map(v => v.trim()).filter(Boolean)[0] : null;
        return {
            location: bestKingdom.name,
            zone: firstCity || 'Centre-ville',
            subLocation: 'Centre-ville',
            anchor: bestKingdom.name,
            source: 'kingdom'
        };
    }

    // 5) Legacy common destinations remain supported for worlds without an atlas entry.
    const aliases = [
        // Common guild destinations used in ATR's capital scenes.
        { keys: ['guilde', 'aventuriers'], subLocation: 'Guilde des Aventuriers' },
        { keys: ['guilde', 'marchands'], subLocation: 'Guilde des Marchands' },
        { keys: ['guilde'], subLocation: 'Guilde des Aventuriers' },
        { keys: ['capitaine', 'milice'], subLocation: 'Poste de la Milice' },
        { keys: ['poste', 'milice'], subLocation: 'Poste de la Milice' },
        { keys: ['caserne'], subLocation: 'Poste de la Milice' },
        { keys: ['academie'], subLocation: 'Académie Impériale' },
        { keys: ['inscription'], subLocation: 'Bureau des Inscriptions' },
        { keys: ['marche'], subLocation: 'Marché Central' },
        { keys: ['hopital'], subLocation: 'Hôpital' }
    ];
    for (const alias of aliases) {
        if (alias.keys.every(k => target.includes(k))) {
            return {
                location: player.location,
                zone: player.zone || 'Centre-ville',
                subLocation: alias.subLocation,
                anchor: alias.subLocation,
                source: 'legacy-alias'
            };
        }
    }

    // Unknown names are not guessed: the narrator can ask one concise clarification.
    return null;
}
function findMatchingPlayer(targetName, player, nearbyPlayers) {
    if (!targetName) return null;
    const clean = (str) => String(str || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase().replace(/[^a-z0-9]/g, '').trim();
    const targetClean = clean(targetName);
    if (!targetClean) return null;

    const candidates = [player, ...(nearbyPlayers || [])]
        .filter(Boolean)
        .filter((candidate, index, all) =>
            all.findIndex(other => other.whatsappId === candidate.whatsappId) === index
        );
    const exact = candidates.filter(candidate => clean(candidate.name) === targetClean);
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;

    const partial = candidates.filter(candidate => {
        const name = clean(candidate.name);
        return name && (name.includes(targetClean) || targetClean.includes(name));
    });
    return partial.length === 1 ? partial[0] : null;
}

async function parseStatsFromText(text, player, nearbyPlayers, sock, jid, actionText = '') {
    const updates = [];
    const playersToUpdate = new Set();
    const feedbackList = [];
    const lowerText = text.toLowerCase();

    // Normalize stat names helper
    const normalizeStat = (s) => {
        const u = s.toUpperCase();
        if (['XP', 'EXP', 'EXPERIENCE'].includes(u)) return 'XP';
        if (['COL', 'GOLD', 'OR'].includes(u)) return 'COL';
        if (['HP', 'PV', 'VIE'].includes(u)) return 'HP';
        if (['MP', 'PM', 'MANA'].includes(u)) return 'MP';
        if (['SP'].includes(u)) return 'SP';
        if (['ENERGY', 'ENERGIE', 'STAMINA', 'ENDURANCE'].includes(u)) return 'ENERGY';
        if (['FOR', 'STRENGTH'].includes(u)) return 'FOR';
        if (['AGI', 'AGILITY'].includes(u)) return 'AGI';
        if (['INT', 'INTELLIGENCE'].includes(u)) return 'INT';
        if (['DEF', 'DEFENSE'].includes(u)) return 'DEF';
        if (['LUK', 'LUCK'].includes(u)) return 'LUK';
        return u;
    };

    // 1) Named stats inside brackets or pipes: [PlayerName: STAT +/- VALUE] or [foo | PlayerName: STAT +/- VALUE]
    // e.g. [SINGAM II: HP -18] or [E.L.King: EXP +750] or [E.L.King: GOLD +950]
    const namedRegex = /(?:[\[|]|^|\s)([A-Za-z0-9À-ÿ\s\-_.]+?)\s*:\s*(HP|PV|VIE|MP|PM|MANA|XP|EXP|EXPERIENCE|Col|GOLD|OR|SP|FOR|STRENGTH|AGI|AGILITY|INT|INTELLIGENCE|DEF|DEFENSE|LUK|LUCK|ENERGY|ENERGIE|STAMINA|ENDURANCE)\s*([+-]\s*\d+)/gi;
    let match;
    while ((match = namedRegex.exec(text)) !== null) {
        const targetName = match[1].trim();
        const statName = normalizeStat(match[2].trim());
        const value = parseInt(match[3].replace(/\s+/g, ''));

        const targetPlayer = findMatchingPlayer(targetName, player, nearbyPlayers);
        if (targetPlayer) {
            updates.push({ player: targetPlayer, stat: statName, value });
        }
    }

    // 2) Unnamed stats inside brackets: [STAT +/- VALUE]
    // e.g. [HP -18] or [EXP +750]
    const unnamedRegex = /\[\s*(HP|PV|VIE|MP|PM|MANA|XP|EXP|EXPERIENCE|Col|GOLD|OR|SP|FOR|STRENGTH|AGI|AGILITY|INT|INTELLIGENCE|DEF|DEFENSE|LUK|LUCK|ENERGY|ENERGIE|STAMINA|ENDURANCE)\s*([+-]\s*\d+)/gi;
    while ((match = unnamedRegex.exec(text)) !== null) {
        const statName = normalizeStat(match[1].trim());
        const value = parseInt(match[2].replace(/\s+/g, ''));

        // Avoid double-counting if this was already captured as a named stat
        const isDuplicate = updates.some(u => u.player.whatsappId === player.whatsappId && u.stat === statName && u.value === value);
        if (!isDuplicate) {
            updates.push({ player, stat: statName, value });
        }
    }

    // 3) Support loose text-based "/save STAT +/- VALUE" commands
    const saveRegex = /\/save\s+(?:([A-Za-z0-9À-ÿ\s\-_.]+?)\s*:\s*)?(HP|PV|VIE|MP|PM|MANA|XP|EXP|EXPERIENCE|Col|GOLD|OR|SP|FOR|STRENGTH|AGI|AGILITY|INT|INTELLIGENCE|DEF|DEFENSE|LUK|LUCK|ENERGY|ENERGIE|STAMINA|ENDURANCE)\s*([+-]\s*\d+)/gi;
    while ((match = saveRegex.exec(text)) !== null) {
        const targetName = match[1] ? match[1].trim() : null;
        const statName = normalizeStat(match[2].trim());
        const value = parseInt(match[3].replace(/\s+/g, ''));

        let targetPlayer = targetName ? findMatchingPlayer(targetName, player, nearbyPlayers) : player;
        if (!targetPlayer) continue;

        updates.push({ player: targetPlayer, stat: statName, value });
    }

    // 3.5) ITEM_ADD parsing: [PlayerName: ITEM_ADD: Item1 x2, Item2] or [ITEM_ADD: Item1]
    const itemAddRegex = /\[\s*(?:([A-Za-z0-9À-ÿ\s\-_.]+?)\s*:\s*)?(?:ITEM_ADD|ITEMS?|OBJET_AJOUT)\s*:\s*(.+?)\s*\]/gi;
    while ((match = itemAddRegex.exec(text)) !== null) {
        const targetName = match[1] ? match[1].trim() : null;
        const itemStr = match[2].trim();

        let targetPlayer = targetName ? findMatchingPlayer(targetName, player, nearbyPlayers) : player;
        if (!targetPlayer) continue;

        const itemsList = itemStr.split(',').map(s => s.trim()).filter(Boolean);
        const inv = Array.isArray(targetPlayer.inventory) ? [...targetPlayer.inventory] : [];
        const addedNames = [];

        for (const rawItem of itemsList) {
            const qtyMatch = rawItem.match(/(.+?)\s*x\s*(\d+)$/i);
            const name = (qtyMatch ? qtyMatch[1] : rawItem).trim();
            const qty = qtyMatch ? parseInt(qtyMatch[2]) : 1;

            const existing = inv.find(i => i.name.toLowerCase() === name.toLowerCase());
            if (existing) {
                existing.quantity = (existing.quantity || 1) + qty;
            } else {
                inv.push({ name, quantity: qty, type: 'misc' });
            }
            addedNames.push(`${name} (x${qty})`);
        }

        await targetPlayer.update({ inventory: inv });
        feedbackList.push(`🎒 *${targetPlayer.name}* : Objets reçus ➔ ${addedNames.join(', ')}`);
        playersToUpdate.add(targetPlayer.whatsappId);
    }

    // 3.6) Execute validated merchant transactions requested in natural-language RP.
    const tradeRegex = /\[\s*NPC_TRADE\s*:\s*(buy|sell)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*(?:\|\s*(\d+)\s*)?\]/gi;
    while ((match = tradeRegex.exec(text)) !== null) {
        const tradeAction = match[1].toLowerCase();
        const npcName = match[2].trim();
        const itemName = match[3].trim();
        const quantity = Math.max(1, Math.min(99, parseInt(match[4] || '1', 10) || 1));
        const result = await processActions(sock, jid, player, [{ type: 'npc_trade', parameters: { action: tradeAction, npc_name: npcName, itemName, quantity } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // 3.8) Equip and unequip inventory gear.
    const equipRegex = /\[\s*EQUIP_ITEM\s*:\s*([^\]]+?)\s*\]/gi;
    while ((match = equipRegex.exec(text)) !== null) {
        const result = await processActions(sock, jid, player, [{ type: 'equip_item', parameters: { itemName: match[1].trim() } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    const unequipRegex = /\[\s*UNEQUIP_ITEM\s*:\s*([^\]]+?)\s*\]/gi;
    while ((match = unequipRegex.exec(text)) !== null) {
        const result = await processActions(sock, jid, player, [{ type: 'unequip_item', parameters: { slot: match[1].trim() } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // 3.11) Persist relationship changes with NPCs in the current scene.
    const relationRegex = /\[\s*NPC_RELATION\s*:\s*([^|\]]+?)\s*\|\s*(trust|respect|fear|reputation)\s*\|\s*([+-]?\d+)\s*\]/gi;
    while ((match = relationRegex.exec(text)) !== null) {
        const result = await processActions(sock, jid, player, [{ type: 'npc_relation', parameters: { npc_name: match[1].trim(), field: match[2].toLowerCase(), change: parseInt(match[3], 10) } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // 3.10) Rest is a persistent, location-validated action.
    const restRegex = /\[\s*REST\s*\]/gi;
    while ((match = restRegex.exec(text)) !== null) {
        const result = await processActions(sock, jid, player, [{ type: 'rest', parameters: {} }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // 3.9) Training is limited and requires a registered training location.
    const trainRegex = /\[\s*TRAIN_STAT\s*:\s*(strength|agility|intelligence|defense|luck)\s*\]/gi;
    while ((match = trainRegex.exec(text)) !== null) {
        const result = await processActions(sock, jid, player, [{ type: 'train_stat', parameters: { stat: match[1].toLowerCase() } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // 3.7) Use an item that is actually present in the player's inventory.
    const useItemRegex = /\[\s*USE_ITEM\s*:\s*([^\]]+?)\s*\]/gi;
    while ((match = useItemRegex.exec(text)) !== null) {
        const itemName = match[1].trim();
        const result = await processActions(sock, jid, player, [{ type: 'use_item', parameters: { itemName } }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) for (const id of result.playersToUpdate) playersToUpdate.add(id);
    }
    // CANVAS_WRITE_DIRECT_V1 — inventory and consumption are enforced by action-processor.
    const canvasWriteRegex = /\[\s*WRITE_CANVAS\s*:\s*([^|\]]+?)\s*\|\s*([\s\S]*?)\s*\]/gi;
    while ((match = canvasWriteRegex.exec(text)) !== null) {
        const title = match[1].trim().slice(0, 120);
        const content = match[2].trim().slice(0, 12000);
        const result = await processActions(sock, jid, player, [{
            type: 'write_canvas',
            parameters: { title, content }
        }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) {
            for (const id of result.playersToUpdate) playersToUpdate.add(id);
        }
    }

    // QUEST_FUNCTIONS_DIRECT_V1
    // Quest markers are executed through quest-utils (PostgreSQL), not merely narrated.
    const runQuestFunction = async (type, parameters) => {
        const result = await processActions(sock, jid, player, [{ type, parameters }], { narrative: '' }, nearbyPlayers);
        if (result?.questFeedback?.length) feedbackList.push(...result.questFeedback);
        if (result?.playersToUpdate?.size) {
            for (const id of result.playersToUpdate) playersToUpdate.add(id);
        }
        return result;
    };

    const startQuestRegex = /\[\s*START_QUEST\s*:\s*([^\]]+?)\s*\]/gi;
    while ((match = startQuestRegex.exec(text)) !== null) {
        await runQuestFunction('start_quest', { questTitle: match[1].trim() });
    }

    const updateQuestRegex = /\[\s*UPDATE_QUEST\s*:\s*([^|\]]+?)\s*\|\s*([^|\]]*?)\s*\|\s*([^\]]*?)\s*\]/gi;
    while ((match = updateQuestRegex.exec(text)) !== null) {
        await runQuestFunction('modify_quest', {
            questTitle: match[1].trim(),
            branch: match[2].trim(),
            notes: match[3].trim()
        });
    }

    const progressQuestRegex = /\[\s*PROGRESS_QUEST\s*:\s*([^|\]]+?)\s*\|\s*(\d{1,3})(?:\s*\|\s*([^\]]*?))?\s*\]/gi;
    while ((match = progressQuestRegex.exec(text)) !== null) {
        const requestedProgress = Math.max(0, Math.min(100, Number(match[2])));
        await runQuestFunction('advance_quest', {
            questTitle: match[1].trim(),
            progress: requestedProgress,
            note: (match[3] || '').trim() || undefined
        });
    }

    const objectiveQuestRegex = /\[\s*QUEST_OBJECTIVE\s*:\s*([^|\]]+?)\s*\|\s*(\d+)\s*\|\s*(done|complete|completed|true|false|reopen)\s*(?:\|\s*([^\]]*?))?\s*\]/gi;
    while ((match = objectiveQuestRegex.exec(text)) !== null) {
        const status = !['false', 'reopen'].includes(match[3].toLowerCase());
        await runQuestFunction('advance_quest', {
            questTitle: match[1].trim(),
            objectiveIndex: Number(match[2]),
            objectiveCompleted: status,
            note: (match[4] || '').trim() || undefined
        });
    }

    const completeQuestRegex = /\[\s*COMPLETED_QUEST\s*:\s*([^\]]+?)\s*\]/gi;
    while ((match = completeQuestRegex.exec(text)) !== null) {
        const title = match[1].trim();
        const quest = await questUtils.findQuest(title);
        const playerQuest = quest ? await questUtils.getPlayerQuest(player, quest) : null;
        // Completion is only paid out after the persisted progress reaches 100%.
        if (playerQuest && playerQuest.status !== 'completed' && Number(playerQuest.progress) >= 100) {
            await runQuestFunction('complete_quest', { questTitle: quest.title });
        } else if (quest && playerQuest && playerQuest.status !== 'completed') {
            feedbackList.push(`⏳ Quête « ${quest.title} » : la validation finale attend encore les objectifs restants (progression enregistrée : ${playerQuest.progress || 0}%).`);
        }
    }

    // Count one training session per player per RP turn, even if several attributes improve.
    const todayStr = new Date().toISOString().substring(0, 10);
    const trainingStateByPlayer = new Map();

    // Group updates by player and apply them to the DB
    for (const update of updates) {
        const p = update.player;
        const val = update.value;
        const s = update.stat;

        if (!trainingStateByPlayer.has(p.whatsappId)) {
            if (p.lastTrainingDate !== todayStr) {
                await p.update({ dailyTrainingsCount: 0, lastTrainingDate: todayStr });
            }
            await p.reload();
            trainingStateByPlayer.set(p.whatsappId, {
                dailyCount: Math.max(0, Number(p.dailyTrainingsCount) || 0),
                recorded: false
            });
        }
        const trainingState = trainingStateByPlayer.get(p.whatsappId);

        if (['FOR', 'STRENGTH', 'AGI', 'AGILITY', 'INT', 'INTELLIGENCE', 'DEF', 'DEFENSE', 'LUK', 'LUCK'].includes(s)) {
            if (val > 0) {
                if (trainingState.dailyCount >= 2) {
                    feedbackList.push(`⚠️ *${p.name}* : Limite d'entraînement quotidien atteinte (max 2/jour). Statistique inchangée.`);
                    continue;
                }
                const statFieldMap = {
                    'FOR': 'strength', 'STRENGTH': 'strength',
                    'AGI': 'agility', 'AGILITY': 'agility',
                    'INT': 'intelligence', 'INTELLIGENCE': 'intelligence',
                    'DEF': 'defense', 'DEFENSE': 'defense',
                    'LUK': 'luck', 'LUCK': 'luck'
                };
                const dbField = statFieldMap[s];
                if (dbField) {
                    const rankCap = STAT_CAPS[normalizeRank(p.rank)] || 50;
                    const currentValue = Math.max(0, Number(p[dbField]) || 0);
                    const allowedGain = Math.max(0, Math.min(5, val, rankCap - currentValue));
                    if (allowedGain <= 0) {
                        feedbackList.push(`⚠️ *${p.name}* : plafond de rang atteint pour ${dbField.toUpperCase()} (${rankCap}). Une promotion officielle est nécessaire.`);
                        continue;
                    }
                    await p.increment(dbField, { by: allowedGain });
                    if (!trainingState.recorded) {
                        await p.increment('dailyTrainingsCount', { by: 1 });
                        trainingState.recorded = true;
                    }
                    await p.reload();
                    feedbackList.push(`💪 *${p.name}* : ${dbField.toUpperCase()} +${allowedGain} (Entraînement ${p.dailyTrainingsCount}/2 aujourd'hui)`);
                }
            }
        } else if (s === 'HP' || s === 'PV') {
            // A character at 0 HP is dead; ordinary healing markers cannot bypass resurrection.
            if (Number(p.health) <= 0 && val > 0) {
                feedbackList.push(`☠️ *${p.name}* est mort. Une résurrection explicite est nécessaire.`);
                continue;
            }
            let newH = p.health + val;
            if (newH < 0) newH = 0;
            if (newH > p.maxHealth) newH = p.maxHealth;

            let extraFeedback = "";
            if (val < 0) {
                const damageAmt = Math.floor(Math.abs(val) * 0.4) || 2;
                let newDur = (p.outfitDurability || 100) - damageAmt;
                if (newDur < 0) newDur = 0;

                let newClean = p.outfitCleanliness || 'propre';
                if (Math.abs(val) >= 15) {
                    newClean = 'couvert de sang';
                } else if (Math.abs(val) >= 5 && newClean === 'propre') {
                    newClean = 'taché de boue';
                }

                await p.update({
                    health: newH,
                    state: newH <= 0 ? 'dead' : p.state,
                    outfitDurability: newDur,
                    outfitCleanliness: newClean
                });
                extraFeedback = ` (👕 Tenue: ${newDur}% • ${newClean.toUpperCase()})`;
            } else {
                await p.update({ health: newH, state: newH <= 0 ? 'dead' : p.state });
            }
            feedbackList.push(`❤️ *${p.name}* : HP ${val >= 0 ? '+' : ''}${val} (➔ ${newH}/${p.maxHealth})${extraFeedback}`);
        } else if (s === 'MP' || s === 'PM') {
            const currentMana = Math.max(0, Number(p.mana) || 0);
            const requestedMana = Number(val) || 0;
            // A completed magical action consumes both mana and physical energy.
            const spentMana = Math.min(currentMana, Math.max(0, -requestedMana));
            const newM = Math.max(0, Math.min(Number(p.maxMana) || 0, currentMana + requestedMana));
            const currentEnergy = Math.max(0, Math.min(100, Number(p.sleep) || 0));
            const energyCost = requestedMana < 0 ? Math.max(1, Math.ceil(spentMana * 0.3)) : 0;
            const newEnergy = Math.max(0, currentEnergy - energyCost);
            await p.update({ mana: newM, ...(energyCost ? { sleep: newEnergy } : {}) });
            feedbackList.push(`🌀 *${p.name}* : MP ${val >= 0 ? '+' : ''}${val} (➔ ${newM}/${p.maxMana})${energyCost ? ` • ⚡ Énergie -${energyCost} (➔ ${newEnergy}/100)` : ''}`);
        } else if (s === 'ENERGY') {
            const currentEnergy = Math.max(0, Math.min(100, Number(p.sleep) || 0));
            const newEnergy = Math.max(0, Math.min(100, currentEnergy + val));
            await p.update({ sleep: newEnergy });
            feedbackList.push(`⚡ *${p.name}* : Énergie ${val >= 0 ? '+' : ''}${val} (➔ ${newEnergy}/100)`);
        } else if (s === 'XP') {
            let newX = p.xp + val;
            await p.update({ xp: newX });
            feedbackList.push(`✨ *${p.name}* : XP +${val}`);
            // Check level up
            await checkLevelUp(p, sock);
        } else if (s === 'COL') {
            let newC = p.col + val;
            if (newC < 0) newC = 0;
            await p.update({ col: newC });
            feedbackList.push(`🪙 *${p.name}* : Col ${val >= 0 ? '+' : ''}${val} (➔ ${newC})`);
        } else if (s === 'SP') {
            let newS = p.skillPoints + val;
            if (newS < 0) newS = 0;
            await p.update({ skillPoints: newS });
            feedbackList.push(`📖 *${p.name}* : SP ${val >= 0 ? '+' : ''}${val}`);
        }
        playersToUpdate.add(p.whatsappId);
    }

    // The AI arbitrates NPC and monster outcomes from the real scene stats; these tags persist the result.
    const npcHpRegex = /\[\s*NPC_HP\s*:\s*(.+?)\s*\|\s*([+-]\s*\d+)\s*\]/gi;
    while ((match = npcHpRegex.exec(text)) !== null) {
        const npcName = match[1].trim();
        const delta = parseInt(match[2].replace(/\s+/g, ''), 10);
        const npc = await NPC.findOne({
            where: { name: { [Op.like]: '%' + npcName + '%' }, location: player.location, subLocation: player.subLocation }
        });
        if (npc && Number.isFinite(delta)) {
            const maxHp = Math.max(1, Number(npc.maxHealth) || 100);
            const currentHp = Math.max(0, Math.min(maxHp, Number(npc.health) || maxHp));
            // The model may narrate an impressive hit, but it cannot choose arbitrary damage.
            // Server-side ceiling keeps ordinary attacks from deleting a healthy opponent in one turn.
            const attackPower = Math.max(
                Number(player.strength) || 0,
                (Number(player.intelligence) || 0) * 1.15,
                (Number(player.agility) || 0) * 0.85
            );
            const targetDefense = Math.max(0, Number(npc.defense) || 0);
            const damageCeiling = Math.max(5, Math.round(
                (attackPower * 0.55 + (Number(player.strength) || 0) * 0.12 + 8) *
                (100 / (100 + targetDefense * 0.6))
            ));
            const appliedDelta = delta < 0 ? -Math.min(Math.abs(delta), damageCeiling, currentHp) : Math.min(delta, maxHp - currentHp);
            const nextHp = Math.max(0, Math.min(maxHp, currentHp + appliedDelta));
            await npc.update({ health: nextHp });
            if (Math.abs(appliedDelta) !== Math.abs(delta)) {
                console.warn(`[COMBAT] Damage adjusted for NPC ${npc.name}: requested=${delta}, applied=${appliedDelta}, ceiling=${damageCeiling}`);
            }
            feedbackList.push('⚔️ *' + npc.name + '* : PV ' + (appliedDelta >= 0 ? '+' : '') + appliedDelta + ' (➔ ' + nextHp + '/' + maxHp + ')');
        }
    }

    const monsterHpRegex = /\[\s*MONSTER_HP\s*:\s*(.+?)\s*\|\s*(-?\d+)\s*\]/gi;
    while ((match = monsterHpRegex.exec(text)) !== null) {
        const monsterName = match[1].trim();
        const delta = parseInt(match[2], 10);
        const monster = await Monster.findOne({
            where: { name: { [Op.like]: '%' + monsterName + '%' }, location: player.location, subLocation: player.subLocation }
        });
        if (monster && Number.isFinite(delta)) {
            const maxHp = Math.max(0, Number(monster.health) || 0);
            const attackPower = Math.max(
                Number(player.strength) || 0,
                (Number(player.intelligence) || 0) * 1.15,
                (Number(player.agility) || 0) * 0.85
            );
            const targetDefense = Math.max(0, Number(monster.defense) || 0);
            const damageCeiling = Math.max(5, Math.round(
                (attackPower * 0.55 + (Number(player.strength) || 0) * 0.12 + 8) *
                (100 / (100 + targetDefense * 0.6))
            ));
            const appliedDelta = delta < 0 ? -Math.min(Math.abs(delta), damageCeiling, maxHp) : delta;
            const nextHp = Math.max(0, maxHp + appliedDelta);
            await monster.update({ health: nextHp });
            if (Math.abs(appliedDelta) !== Math.abs(delta)) {
                console.warn(`[COMBAT] Damage adjusted for monster ${monster.name}: requested=${delta}, applied=${appliedDelta}, ceiling=${damageCeiling}`);
            }
            feedbackList.push('👾 *' + monster.name + '* : PV ' + (appliedDelta >= 0 ? '+' : '') + appliedDelta + ' (➔ ' + nextHp + ')');
        }
    }

    // Persist AI-created quests. Accept the canonical bracket marker and
    // the JSON wrapper sometimes emitted by the model inside a fenced code block.
    const questPayloads = [];
    const markerQuestRegex = /\[\s*CREATE_QUEST_JSON\s*:\s*(\{[\s\S]*?\})\s*\]/gi;
    while ((match = markerQuestRegex.exec(text)) !== null) {
        try { questPayloads.push(JSON.parse(match[1])); }
        catch (error) { console.warn('[QUEST] Invalid marker JSON:', error.message); }
    }

    const wrapperRegex = /["']CREATE_QUEST_JSON["']\s*:\s*\{/gi;
    while ((match = wrapperRegex.exec(text)) !== null) {
        const objectStart = text.indexOf('{', match.index + match[0].length - 1);
        let depth = 0, inString = false, escaped = false, objectEnd = -1;
        for (let i = objectStart; i < text.length; i++) {
            const ch = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === '"') inString = false;
                continue;
            }
            if (ch === '"') inString = true;
            else if (ch === '{') depth++;
            else if (ch === '}' && --depth === 0) { objectEnd = i + 1; break; }
        }
        if (objectEnd > objectStart) {
            try { questPayloads.push(JSON.parse(text.slice(objectStart, objectEnd))); }
            catch (error) { console.warn('[QUEST] Invalid wrapped JSON:', error.message); }
        }
    }

    const seenQuestTitles = new Set();
    for (const rawData of questPayloads) {
        try {
            const data = rawData.CREATE_QUEST_JSON || rawData;
            const title = String(data.title || data.nom || '').trim();
            if (!title || seenQuestTitles.has(title.toLowerCase())) continue;
            seenQuestTitles.add(title.toLowerCase());
            const questGiverName = String(data.questGiverName || data.donneur || '').trim();
            const questGiver = questGiverName
                ? await NPC.findOne({ where: { name: questGiverName, location: player.location, subLocation: player.subLocation } })
                : null;
            const objective = String(data.objective || data.objetif || data.description || 'Accomplir la mission confiée.');
            const constraints = String(data.constraints || data.contraintes || '').trim();
            const description = [String(data.description || objective), constraints ? 'Contraintes : ' + constraints : ''].filter(Boolean).join('\n');
            const rewardText = String(data.reward || data.recompense || '');
            const rewardCol = Number(data.reward_col) || Number((rewardText.match(/(\d+)\s*(?:pieces?|pieces? d.?or|col)/i) || [])[1]) || 0;
            const [quest, created] = await Quest.findOrCreate({
                where: { title },
                defaults: {
                    title, description, objective,
                    objectives: Array.isArray(data.objectives) ? data.objectives.slice(0, 8).map(item => typeof item === 'string' ? item : String(item.title || item.description || 'Objectif')) : [],
                    type: String(data.type || 'SIDE').toUpperCase(),
                    rank_required: String(data.rank_required || player.rank || '∆'),
                    reward_col: Math.max(0, rewardCol),
                    reward_xp: Math.max(0, Number(data.reward_xp) || 0),
                    chain: data.chain || null,
                    step: Math.max(1, Number(data.step) || 1),
                    nextQuestTitle: data.nextQuestTitle || null,
                    isMultiplayer: Boolean(data.isMultiplayer),
                    questGiverId: questGiver ? questGiver.id : null,
                    questGiverName: questGiverName || (questGiver ? questGiver.name : null),
                    location: player.location,
                    zone: player.zone || 'Centre-ville',
                    subLocation: player.subLocation
                }
            });
            if (created) feedbackList.push('📜 *Mission créée* : ' + quest.title);
            const line = await questUtils.startQuest(player, quest.title);
            if (line) feedbackList.push(line);
        } catch (questCreateError) {
            console.warn('[QUEST] Création IA ignorée :', questCreateError.message);
        }
    }

    // Execute every quest marker emitted by the narrator. Previously these
    // markers were stripped from the response but never applied to PlayerQuest,
    // which made active missions appear permanently stuck.
    const questActionRegex = /\[\s*(START_MULTIPLAYER_QUEST|START_QUEST|ADVANCE_QUEST_OBJECTIVE|PROGRESS_MULTIPLAYER_QUEST|PROGRESS_QUEST|PROGRES_QUETE|COMPLETE_MULTIPLAYER_QUEST|COMPLETE_QUEST|COMPLETED_QUEST|FIN_QUETE|UPDATE_QUEST)\s*:\s*([^\]]+)\]/gi;
    let questActionMatch;
    while ((questActionMatch = questActionRegex.exec(text)) !== null) {
        const type = questActionMatch[1].toUpperCase();
        const args = questActionMatch[2].split('|').map(value => value.trim());
        const title = args[0];
        if (!title) continue;
        try {
            let line = null;
            if (type === 'START_QUEST' || type === 'START_MULTIPLAYER_QUEST') {
                if (type === 'START_MULTIPLAYER_QUEST') {
                    const result = await questUtils.startMultiplayerQuest(player, title);
                    line = result?.narrative || null;
                    if (result?.notified?.length) {
                        for (const entry of result.notified) {
                            await sock.sendMessage(entry.player.whatsappId, { text: entry.line });
                        }
                    }
                } else {
                    line = await questUtils.startQuest(player, title);
                }
            } else if (type === 'ADVANCE_QUEST_OBJECTIVE') {
                const objectiveIndex = Number(args[1]);
                line = await questUtils.advanceQuestObjective(player, title, objectiveIndex, true, args.slice(2).join(' | '), { actionText, narration: text });
            } else if (type === 'PROGRESS_QUEST' || type === 'PROGRES_QUETE' || type === 'PROGRESS_MULTIPLAYER_QUEST') {
                const progress = args[1] || '0';
                if (type === 'PROGRESS_MULTIPLAYER_QUEST') {
                    line = await questUtils.advanceMultiplayerQuest(player, title, progress, args.slice(2).join(' | '));
                } else {
                    line = await questUtils.advanceQuest(player, title, progress, args.slice(2).join(' | '));
                }
            } else if (type === 'COMPLETED_QUEST' || type === 'FIN_QUETE' || type === 'COMPLETE_QUEST' || type === 'COMPLETE_MULTIPLAYER_QUEST') {
                if (type === 'COMPLETE_MULTIPLAYER_QUEST') {
                    line = await questUtils.completeMultiplayerQuest(player, title, sock);
                } else {
                    line = await questUtils.completeQuest(player, title, sock);
                }
            } else if (type === 'UPDATE_QUEST') {
                line = await questUtils.modifyQuest(player, title, args[1], args.slice(2).join(' | '));
            }
            if (line) {
                feedbackList.push(line);
                console.log('[QUEST ACTION] Applied', type, 'for', title);
            } else {
                console.log('[QUEST ACTION] No state change', type, 'for', title, '(missing quest, inactive quest, or already resolved)');
            }
        } catch (questActionError) {
            console.error('[QUEST ACTION] Failed', type, title, questActionError.message);
        }
    }

    const cleanedText = String(text || '')
        .replace(/\[\s*(?:[A-Za-z0-9À-ÿ _.'-]+\s*:\s*)?(?:HP|PV|VIE|MP|PM|MANA|XP|EXP|EXPERIENCE|COL|GOLD|OR|SP|FOR|STRENGTH|AGI|AGILITY|INT|INTELLIGENCE|DEF|DEFENSE|LUK|LUCK|ENERGY|ENERGIE|STAMINA|ENDURANCE)\s*[+-]\s*\d+\s*\]/gi, '')
        .replace(/\[\s*(?:NPC_HP|MONSTER_HP)\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*NPC_TRADE\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*USE_ITEM\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*WRITE_CANVAS\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*(?:EQUIP_ITEM|UNEQUIP_ITEM|TRAIN_STAT)\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*REST\s*\]/gi, '')
        .replace(/\[\s*NPC_RELATION\s*:[^\]]*\]/gi, '')
        .replace(/\[\s*CREATE_QUEST_JSON\s*:\s*\{[\s\S]*?\}\s*\]/gi, '')
        .replace(/```json[\s\S]*?CREATE_QUEST_JSON[\s\S]*?```/gi, '')
        .replace(/\{\s*["']CREATE_QUEST_JSON["']\s*:\s*\{[\s\S]*?\}\s*\}/gi, '')
        .replace(/\[\s*(?:START_QUEST|DEBUT_QUETE|START_MULTIPLAYER_QUEST|PROGRESS_MULTIPLAYER_QUEST|COMPLETE_MULTIPLAYER_QUEST|COMPLETE_QUEST|PROGRESS_QUEST|PROGRES_QUETE|COMPLETED_QUEST|FIN_QUETE|UPDATE_QUEST|ADVANCE_QUEST_OBJECTIVE|LEARN_SKILL|APPRENDRE_COMPETENCE|TECHNIQUE|ITEM_ADD|ITEMS?|OBJET_AJOUT|new_sub_location|new_location|SPAWN_NPC|SPAWN_MONSTER|ANNONCE)\s*:[^\]]*\]/gi, '')
        .replace(/\/save\s+(?:[A-Za-z0-9À-ÿ _.'-]+\s*:\s*)?(?:HP|PV|VIE|MP|PM|MANA|XP|EXP|EXPERIENCE|COL|GOLD|OR|SP|FOR|STRENGTH|AGI|AGILITY|INT|INTELLIGENCE|DEF|DEFENSE|LUK|LUCK|ENERGY|ENERGIE|STAMINA|ENDURANCE)\s*[+-]\s*\d+/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return { playersToUpdate, feedbackList, cleanedText };
}

async function handleFreeAction(sock, message, player, actionText, traceId = null) {
  traceId = String(traceId || message.key?.id || Date.now());
  console.log(`[FREE ACTION 3] trace=${traceId} ENTER handleFreeAction player=${player?.name} action="${String(actionText).slice(0, 180)}"`);
  const jid = message.key.remoteJid;
  const survivalWarnings = [];
  try { // OUTER GUARD: capture every failure escaping the narration pipeline.

  // "." / "…" means: no new voluntary action. It must NEVER reset or relocate the scene.
  const rawActionText = String(actionText || '').trim();
  const normalizedActionForGuard = normalizeSceneText(rawActionText);
  // Self-directed harmful actions are never narrated or converted into gameplay damage.
  if (/\b(je me suicide|je me tue|je mets fin a mes jours|je me fais du mal|je me blesse volontairement|je me poignarde|je me transperce|je me tranche|je me tire dessus)\b/.test(normalizedActionForGuard)) {
      await sock.sendMessage(jid, { text: "❖ Cette action ne sera pas jouée. Ton personnage reste dans la scène sans subir de dégâts ; le récit peut continuer vers une intervention, des soins ou une autre décision." });
      return;
  }
  // A character at 0 HP cannot spontaneously wake, speak, move or take voluntary actions.
  if (Number(player.health) <= 0 && !/\b(soigne|soigner|guerir|guérir|stabilise|stabiliser|ressuscite|ressusciter|ranime|ranimer|aide moi|secours|reviens a la vie|retour en jeu)\b/.test(normalizedActionForGuard)) {
      await sock.sendMessage(jid, { text: "❖ Ton personnage est hors d'état d'agir. Sa position et ses PV restent inchangés jusqu'à une prise en charge, une récupération ou une règle de retour en jeu." });
      return;
  }
  // Academy enrollment is a database action, never a narrative assumption.
  if (/\b(inscrire|inscription|m inscrire|integrer|admission)\b/.test(normalizedActionForGuard) &&
      /\b(academie|academique|lycee|ecole)\b/.test(normalizedActionForGuard)) {
      try {
          const academy = require('./atr-academy-system');
          const schools = await School.findAll({ where: { kingdomName: player.location }, limit: 20 });
          const requestedSchool = schools.find(s => normalizedActionForGuard.includes(normalizeSceneText(s.name)));
          const result = await academy.enrollPlayer(player, requestedSchool?.name || '');
          if (result.error) {
              await sock.sendMessage(jid, { text: '🏫 ' + result.error });
          } else if (result.already) {
              await sock.sendMessage(jid, { text: '🎓 Ton inscription est déjà enregistrée à *' + result.enrollment.schoolName + '*\\nClasse : ' + result.enrollment.classGroup + '\\nChambre : ' + result.enrollment.roomNumber + '\\nConsulte /emploi_du_temps.' });
          } else {
              await sock.sendMessage(jid, { text: '🎓 *INSCRIPTION CONFIRMÉE*\\n' + result.school.name + '\\nClasse : ' + result.enrollment.classGroup + '\\nChambre : *' + result.enrollment.roomNumber + '*\\n\\nTon dossier est enregistré. Tu as cinq cours par jour du lundi au vendredi. Utilise /emploi_du_temps pour consulter tes matières et horaires.' });
          }
      } catch (academyError) {
          console.error('[ACADEMY] Enrollment intent failed:', academyError.message);
          await sock.sendMessage(jid, { text: 'Le secrétariat ne peut pas traiter ton dossier pour le moment. Aucune inscription n’a été enregistrée.' });
      }
      return;
  }

  // A quest-giver physically present may commission a persistent multi-stage mission.
  if (/\b(demande|demander|propose|proposer|confie|veux)\\b.{0,35}\\b(mission|quete|travail|tache)\b/.test(normalizedActionForGuard)) {
      try {
          const nearbyGivers = await NPC.findAll({
              where: { location: player.location, subLocation: player.subLocation, questGiver: true },
              order: [['name', 'ASC']], limit: 10
          });
          if (nearbyGivers.length) {
              const questEngine = require('./npc-quest-engine');
              const giver = nearbyGivers.find(n => normalizedActionForGuard.includes(normalizeSceneText(n.name))) || nearbyGivers[0];
              const activeQuests = await player.getQuests({ where: { questGiverId: giver.id } });
              const active = activeQuests.find(q => ['in_progress','active'].includes(String(q.PlayerQuest?.status || '').toLowerCase()));
              if (active) {
                  await sock.sendMessage(jid, { text: '📜 *' + active.title + '*\\nCette mission de ' + giver.name + ' est déjà dans ton journal.\\n' + (active.description || active.objective || '') });
              } else {
                  const createdQuest = await questEngine.createContextualNpcQuest(player, giver);
                  const objectives = (createdQuest.objectives || []).map((o, i) => (i + 1) + '. ' + o.title + ' — ' + o.description).join('\\n');
                  await sock.sendMessage(jid, { text: '📜 *MISSION CONFIÉE PAR ' + giver.name.toUpperCase() + '*\\n' + createdQuest.title + '\\n\\n' + createdQuest.description + '\\n\\n*Étapes :*\\n' + objectives + '\\n\\nLa mission est enregistrée dans ton journal. Chaque étape devra être accomplie et vérifiée.' });
              }
              return;
          }
      } catch (npcQuestError) {
          console.error('[NPC QUEST] Creation failed:', npcQuestError.message);
          await sock.sendMessage(jid, { text: 'Le PNJ ne peut pas formaliser cette mission pour le moment. Aucune quête n’a été créée.' });
          return;
      }
  }

  // Deterministic mission-board intent: explicit requests must not be left to narrator improvisation.
  if (/\b(je veux|je cherche|je voudrais|donne moi|propose moi|accepter)\b.{0,35}\b(mission|quete)\b|\b(mission|quete)\b.{0,25}\b(disponible|proposer|donner)\b/.test(normalizedActionForGuard)) {
      try {
          const { quest, playerQuest } = await require('./quest-system').getOrAssignMandatoryMainQuest(player);
          const sideQuests = await Quest.findAll({ where: { type: { [Op.not]: 'main_mandatory' } }, limit: 30 });
          const owned = await player.getQuests();
          const ownedIds = new Set(owned.map(q => q.id));
          const rankOrder = ['G', 'F', 'E', 'D', 'C', 'B', 'A', 'S'];
          const rawPlayerRank = rankOrder.indexOf(String(player.rank || 'G').toUpperCase());
          const playerRank = rawPlayerRank < 0 ? 1 : rawPlayerRank;
          const localOffers = sideQuests.filter(q => !ownedIds.has(q.id)
              && (!q.rank_required || rankOrder.indexOf(String(q.rank_required).toUpperCase()) <= Math.max(0, playerRank))
              && (!q.location || String(q.location).toLowerCase() === String(player.location || '').toLowerCase())
              && (!q.subLocation || String(q.subLocation).toLowerCase() === String(player.subLocation || '').toLowerCase()))
              .slice(0, 3);
          let reply = '❖ ═══ ◈ BUREAU DES MISSIONS ◈ ═══ ❖\\n';
          reply += '📜 *Mission principale en cours*\\n*' + quest.title + '*\\n' + (quest.description || quest.objective || 'Objectif à confirmer.');
          const mainObjectives = Array.isArray(quest.objectives) ? quest.objectives : [];
          const mainProgress = Array.isArray(playerQuest?.metadata?.objectiveProgress) ? playerQuest.metadata.objectiveProgress : [];
          if (mainObjectives.length) {
              reply += '\\n\\n*Étapes de la mission :*';
              mainObjectives.forEach((step, index) => {
                  const label = typeof step === 'string' ? step : (step.title || step.description || 'Objectif');
                  reply += '\\n' + (mainProgress[index] ? '✅ ' : (index === mainProgress.findIndex(v => v !== true) ? '🔹 ' : '🔒 ')) + (index + 1) + '. ' + label;
              });
          }
          reply += '\\nProgression enregistrée : ' + Number(playerQuest?.progress || 0) + '%';
          reply += '\\nRécompense : ' + Number(quest.reward_col || 0) + ' Col • ' + Number(quest.reward_xp || 0) + ' XP';
          if (localOffers.length) {
              reply += '\\n\\n*Autres missions accessibles ici :*';
              for (const offer of localOffers) reply += '\\n• ' + offer.title + ' — Rang ' + (offer.rank_required || 'non défini') + ' — ' + Number(offer.reward_col || 0) + ' Col / ' + Number(offer.reward_xp || 0) + ' XP';
              reply += '\\n\\nDis le nom de la mission secondaire pour la prendre.';
          } else {
              reply += '\\n\\nAucune mission secondaire enregistrée et accessible à cet endroit pour le moment.';
          }
          reply += '\\n❖ ═════════════════════════════ ❖';
          console.log('[QUEST BOARD] Explicit mission request', player.name, 'main=', quest.title, 'progress=', Number(playerQuest?.progress || 0), 'localOffers=', localOffers.length);
          await sock.sendMessage(jid, { text: reply });
          return;
      } catch (missionBoardError) {
          console.error('[QUEST BOARD] Failed:', missionBoardError.message);
          await sock.sendMessage(jid, { text: '❖ Le registre des missions est momentanément indisponible. Aucune quête ni progression n’a été modifiée.' });
          return;
      }
  }

  const isPassiveTick = /^[.…。·]+$/.test(rawActionText);
  if (isPassiveTick) {
      actionText = 'Le joueur n’effectue aucune nouvelle action volontaire. Le monde continue exactement depuis la scène actuelle.';
  }

  // Persist explicit destinations before the narrator runs.
  // This fixes the classic bug: "je vais voir le capitaine" is narrated,
  // but the next turn still reloads the player at the old city center.
  if (!isPassiveTick) {
      try {
          const destination = await resolveExplicitDestination(player, rawActionText);
          const looksLikeMovement = /\b(je pars|je vais|je me dirige|je me rends|je marche|je cours|je sprinte|je quitte|je rejoins|je prends la direction)\b/.test(normalizeSceneText(rawActionText));
          if (!destination && looksLikeMovement) {
              console.warn('[SCENE STATE] Movement intent not resolved; keeping official position:', player.name, player.location, player.zone, player.subLocation, 'action=', rawActionText.slice(0, 180));
          }
          if (destination && destination.subLocation) {
              const changed = destination.location !== player.location ||
                  destination.zone !== player.zone ||
                  destination.subLocation !== player.subLocation;

              if (changed) {
                  await player.update({
                      location: destination.location || player.location,
                      zone: destination.zone || player.zone || 'Centre-ville',
                      subLocation: destination.subLocation
                  });
                  await player.reload();
                  console.log('[SCENE STATE] ' + player.name + ': ' + player.location + ' > ' + player.subLocation + ' (' + destination.source + ')');
              }
          }
      } catch (movementErr) {
          console.error('[SCENE STATE] Movement resolution failed:', movementErr.message);
      }
  }

  // Logic: Always save the message first
  try {
      await RPMessage.create({
          senderJid: player.whatsappId,
          senderName: player.name,
          content: actionText,
          location: player.location,
          subLocation: player.subLocation
      });
  } catch (e) {
      console.error("[DB] RPMessage log error:", e.message);
  }

  // Technique detection: find any text written in bold (wrapped in single asterisks like *technique*)
  let techniqueImageBuffer = null;
  let techniqueDetectedName = null;
  const boldMatch = actionText.match(/\*([A-Za-zÀ-ÖØ-öø-ÿ0-9\s'-]{3,40})\*/);
  if (boldMatch) {
      techniqueDetectedName = boldMatch[1].trim();
      console.log(`[Technique Detector] Detected technique in bold: "${techniqueDetectedName}"`);
      techniqueImageBuffer = await fetchTechniqueImage(techniqueDetectedName);
  }

  // Automatic Visual: Detect writing on paper or blackboard
  const writingMatch = actionText.match(/(?:écrit|écrire|rédige|rédiger|note|noter|inscrit|dessine|trace|copie|copier)(?:\s+(?:sur|dans)\s+(?:du\s+|le\s+|la\s+)?(?:papier|tableau|mur|parchemin|lettre|examen|note|copie|tableau noir|ardoise))\s*:\s*([\s\S]+)/i);
  if (writingMatch) {
      const writtenText = writingMatch[1].trim();
      const lowerAction = actionText.toLowerCase();
      const isBlackboard = lowerAction.includes('tableau');
      const isExam = lowerAction.includes('examen');

      try {
          let visualBuffer;
          let caption = "";

          if (isBlackboard) {
              visualBuffer = await generateBlackboardImage(writtenText, "TABLEAU");
              caption = `📝 *Sur le tableau, on peut lire...*`;
          } else {
              visualBuffer = await generatePaperImage(writtenText, isExam ? "COPIE D'EXAMEN" : "NOTE MANUSCRITE");
              caption = `📜 *Tu as fini d'écrire...*\n\n"${writtenText.substring(0, 100)}${writtenText.length > 100 ? '...' : ''}"`;
          }

          await sock.sendMessage(jid, {
              image: visualBuffer,
              caption: caption
          });
      } catch (err) {
          console.error("[Writing Visual] Error generating visual:", err);
      }
  }

  // Scene Logic: Detect players in the same sub-location (Immediate view)
  // Legacy RPMessage rows created before zone persistence may have zone=NULL.
  // In ATR, NULL zone means the default zone, so keep those messages in the same
  // scene history instead of losing the previous MJ turn and restarting the scene.
  const currentZone = player.zone || 'Centre-ville';
  const sceneFilter = {
      location: player.location,
      subLocation: player.subLocation,
      [Op.or]: [
          { zone: currentZone },
          { zone: null }
      ]
  };

  const nearbyPlayers = await Player.findAll({
    where: {
        location: player.location,
        zone: player.zone || 'Centre-ville',
        subLocation: player.subLocation
    }
  });

  const isTriggerWord = actionText.toLowerCase().trim() === 'next';

  // Scene Logic: Detect players in the same sub-location
  // MANDATE: Separation between solo and group play.
  const now = Date.now();
  const activeThreshold = 15 * 60 * 1000; // 15 minutes for broader sync

  const activeOthersInScene = nearbyPlayers.filter(p => {
      const lastActive = new Date(p.lastActivity).getTime();
      return p.whatsappId !== player.whatsappId && (now - lastActive) < activeThreshold;
  });

  // Logic: A player is "Solo" if no one else is ACTIVE in the same Sub-Location.
  const isSolo = activeOthersInScene.length === 0;

  // Synchronization: Solo players bypass 'next' for immediate response.
  // Group players MUST use 'next' or wait for the group to be ready.
  let lastMJMessage = await RPMessage.findOne({
      where: { senderName: 'ATR MJ', ...sceneFilter },
      order: [['id', 'DESC']]
  });

  // IMPORTANT: Never borrow an MJ turn from another scene.
  // Each location/sub-location has its own timeline.

  // Calculate time advancement: 10 mins per action
  const actionsSinceLastMJ = await RPMessage.count({
      where: {
          [Op.or]: [
              { senderJid: player.whatsappId },
              { subLocation: player.subLocation, location: player.location }
          ],
          id: { [Op.gt]: lastMJMessage ? lastMJMessage.id : 0 },
          senderName: { [Op.ne]: 'ATR MJ' }
      }
  });

  const isGroupChat = typeof jid === 'string' && jid.endsWith('@g.us');
  // In a WhatsApp group, `next` must be able to resolve pending actions even
  // when only one registered character is currently active in this location.
  // The old `!isSolo` gate made the resolver reject the very action it was
  // supposed to resolve in small/quiet groups.
  const isCoopTurn = isGroupChat && (!isSolo || isTriggerWord);

  // Player actions are resolved immediately, including in group chats.
  // The old early return silently queued every action whenever another player
  // was active, making the MJ appear to ignore the acting player's message.
  // Keep the collective resolver optional, but never block a clear action.
  if (isTriggerWord && !isCoopTurn) {
      await sock.sendMessage(jid, { text: isGroupChat ? '⏳ Aucun tour collectif en attente dans cette scène. Envoie directement ton action.' : '⏳ La commande *next* sert uniquement à résoudre un tour collectif dans un groupe.' });
      return;
  }


  // Fetch all messages in the KINGDOM to detect people moving toward the scene
  const kingdomMessageQuery = {
      location: player.location,
      senderName: { [Op.ne]: 'ATR MJ' }
  };
  if (lastMJMessage) {
      kingdomMessageQuery.id = { [Op.gt]: lastMJMessage.id };
  }

  const recentKingdomActions = await RPMessage.findAll({
      where: {
          ...kingdomMessageQuery,
      },
      order: [['id', 'ASC']]
  });

  // Keep actions that are in the same sub-location OR interaction with a player here
  const playersCurrentlyHere = nearbyPlayers.map(p => String(p.name || '').toLowerCase());
  const recentActions = recentKingdomActions.filter(a => {
      if (String(a.content || '').trim().toLowerCase() === 'next') return false;
      if (a.subLocation === player.subLocation) return true;
      const content = String(a.content || '').toLowerCase();
      // If someone in another sub-location mentions a player here
      return playersCurrentlyHere.some(pName => content.includes(pName));
  });

  if (isTriggerWord && recentActions.length === 0) {
      await sock.sendMessage(jid, { text: "⏳ Aucun joueur n'a encore envoyé d'action à résoudre." });
      return;
  }

  // Enhanced aggregation: Detect movement and interaction intent
  const playersInKingdom = await Player.findAll({
      where: { location: player.location },
      attributes: ['name', 'subLocation']
  });

  let hasMovement = false;
  let hasInteraction = false;
  let interactionTargetSubLocation = null;

  const aggregatedActions = recentActions.length > 0
    ? recentActions.map(a => {
        let prefix = "";
        const lowContent = String(a.content || '').toLowerCase();

        // Detection of movement
        if (lowContent.match(/\b(va|vers|sort|entre|part|dirige|direction|lieu|déplace|bouge|quitte|arrive)\b/i)) {
            prefix = "[🚩 MOUVEMENT] ";
            hasMovement = true;
        }

        // Detection of interaction
        for (const p of playersInKingdom) {
            if (a.senderName !== p.name && lowContent.includes(String(p.name || '').toLowerCase())) {
                prefix = `[🤝 INTERACTION avec ${p.name}] `;
                hasInteraction = true;
                if (p.subLocation !== player.subLocation) {
                    interactionTargetSubLocation = p.subLocation;
                }
                break;
            }
        }

        return `${prefix}${a.senderName}: ${a.content}`;
    }).join('\n')
    : "(Aucune autre action récente des joueurs. Réponds à l'action actuelle ; une initiative autonome du monde reste facultative et doit être naturelle.)";

  // Load only NPCs physically present in this exact room. Older seeded NPCs
  // may have a NULL zone; that means the default zone, not another place.
  const npcs = await NPC.findAll({
    where: {
        location: player.location,
        [Op.or]: [
            { zone: player.zone || 'Centre-ville' },
            { zone: null }
        ],
        subLocation: player.subLocation
    },
    order: [['name', 'ASC']],
    limit: 60
  });

  // Retain the NPC referred to in recent player turns, including short follow-ups
  // such as "I look", "I answer", or "I want to prove my class".
  const recentPlayerActionsForNpc = await RPMessage.findAll({
    where: { senderJid: player.whatsappId },
    order: [['id', 'DESC']],
    limit: 10
  }).catch(() => []);
  const recentNpcReferenceText = normalizeSceneText([
    rawActionText,
    ...recentPlayerActionsForNpc.map(message => message.content || '')
  ].join(' '));
  const normalizedNpcTargetText = normalizeSceneText(rawActionText);
  const npcsForNarration = npcs.map(npc => {
      const npcName = normalizeSceneText(npc.name);
      const role = normalizeSceneText(npc.role);
      const roleIsSpecific = role.length >= 6 && !/^(citoyen|habitant|marchand|garde|soldat|eleve|etudiant|pnj)$/.test(role);
      const mentionedRecently =
          (npcName.length >= 3 && recentNpcReferenceText.includes(npcName)) ||
          (roleIsSpecific && recentNpcReferenceText.includes(role));
      const mentionedNow =
          (npcName.length >= 3 && normalizedNpcTargetText.includes(npcName)) ||
          (roleIsSpecific && normalizedNpcTargetText.includes(role));
      return { npc, mentionedRecently, mentionedNow };
  }).filter(entry =>
      entry.mentionedRecently || entry.mentionedNow || entry.npc.questGiver === true
  ).sort((a, b) =>
      Number(b.mentionedNow) - Number(a.mentionedNow) ||
      Number(b.mentionedRecently) - Number(a.mentionedRecently) ||
      Number(Boolean(b.npc.questGiver)) - Number(Boolean(a.npc.questGiver))
  ).slice(0, 5).map(entry => entry.npc);

  // The active chapter objective outranks stale questGiver flags on legacy NPC rows.
  // Recover the canonical captain whenever the player is at his assigned militia post.
  let canonicalQuestGiver = null;
  try {
      const questsForScene = await player.getQuests();
      const activeMilitiaQuest = questsForScene.find(q =>
          !['completed', 'failed', 'abandoned'].includes(String(q.PlayerQuest?.status || '').toLowerCase()) &&
          /capitaine/.test(normalizeSceneText(q.objective || q.description || '')) &&
          /milice/.test(normalizeSceneText(q.objective || q.description || ''))
      );
      const atMilitiaPost =
          /poste de la milice/.test(normalizeSceneText(player.subLocation || '')) &&
          /elion|eldoria/.test(normalizeSceneText(player.location || ''));
      if (activeMilitiaQuest && atMilitiaPost) {
          const [captain] = await NPC.findOrCreate({
              where: { name: 'Capitaine Roderic Valen' },
              defaults: {
                  name: 'Capitaine Roderic Valen',
                  role: 'Capitaine de la Milice d’Eldoria',
                  description: 'Officier chargé de l’évaluation initiale des éveillés. Il accueille les candidats, explique les épreuves et juge leur maîtrise avec méthode.',
                  personality: 'Exigeant, méthodique, ferme mais juste. Il écoute les réponses et donne une consigne concrète avant toute évaluation.',
                  location: player.location,
                  zone: player.zone || 'Centre-ville',
                  subLocation: player.subLocation,
                  powerLevel: 32,
                  specialty: 'Formation des éveillés et tactique militaire',
                  questGiver: true
              }
          });
          if (captain.location !== player.location || captain.subLocation !== player.subLocation || captain.questGiver !== true) {
              await captain.update({
                  role: 'Capitaine de la Milice d’Eldoria',
                  description: 'Officier chargé de l’évaluation initiale des éveillés. Il accueille les candidats, explique les épreuves et juge leur maîtrise avec méthode.',
                  personality: 'Exigeant, méthodique, ferme mais juste. Il écoute les réponses et donne une consigne concrète avant toute évaluation.',
                  location: player.location,
                  zone: player.zone || 'Centre-ville',
                  subLocation: player.subLocation,
                  questGiver: true
              });
              await captain.reload();
          }
          canonicalQuestGiver = captain;
          if (!npcsForNarration.some(n => n.id === captain.id)) npcsForNarration.unshift(captain);
          console.log('[QUEST SCENE] Canonical quest giver loaded:', captain.name, 'at', player.location, player.subLocation, 'quest=', activeMilitiaQuest.title);

          // Deterministic dialogue entry: do not ask a language model to decide
          // whether the canonical quest giver exists or whether he answers.
          // The model has repeatedly replaced him with invented guards despite
          // receiving the correct NPC context.
          // Mentioning a mannequin and a skill must not auto-complete the test.
          // The normal scene resolver assesses the actual action and its outcome.
          const directCaptainIntent = /\b(parler|discuter|voir|rencontrer|demander|mission|quete|presenter|prouver|maitriser|maitrise|commencer|classe|recrue|recrutement|inscrire|inscription|devenir|candidat|evaluation|demonstration|montre|preuve)\b/.test(normalizedActionForGuard);
          const directCaptainTestIntent = /\b(prouver|maitriser|maitrise|montrer|demonstration|technique|classe|executer|execution)\b/.test(normalizedActionForGuard);
          const currentMilitiaProgress = Number(activeMilitiaQuest.PlayerQuest?.progress || 0);
          const knownMilitiaSkills = await player.getSkills();
          const normalizedSkillName = value => normalizeSceneText(String(value || ''));
          const performedMilitiaSkill = knownMilitiaSkills.find(skill => {
              const skillName = normalizedSkillName(skill.name);
              return skillName.length >= 4 && normalizedActionForGuard.includes(skillName);
          });
          const mannequinTestIntent =
              /mannequin|cible d entrainement|poteau d entrainement/.test(normalizedActionForGuard) &&
              /lance|execute|utilise|effectue|realise|frappe|fente|attaque/.test(normalizedActionForGuard);

          // A checklist quest cannot be advanced with a percentage update. Persist
          // the first two objectives explicitly instead of printing a fake 25%.
          if (directCaptainIntent && currentMilitiaProgress < 25) {
              const objectiveOne = await questUtils.advanceQuestObjective(
                  player, activeMilitiaQuest.title, 1, true,
                  'Arrivée constatée au Poste de la Milice d’Eldoria.',
                  { actionText: 'Je rejoins le quartier de la Milice à Eldoria.', narration: 'Eoza se trouve au Poste de la Milice, dans Eldoria.' }
              );
              const objectiveTwo = await questUtils.advanceQuestObjective(
                  player, activeMilitiaQuest.title, 2, true,
                  'Eoza s’est présenté au capitaine et a reçu sa réponse.',
                  { actionText: 'Je parle au capitaine et me présente pour mon évaluation.', narration: 'Le capitaine répond à Eoza et lui explique le début de son évaluation.' }
              );
              const refreshedQuestRows = await player.getQuests({ where: { id: activeMilitiaQuest.id } });
              const refreshedProgress = Number(refreshedQuestRows[0]?.PlayerQuest?.progress || 0);
              console.log('[QUEST SCENE] Militia introduction objectives persisted:', {
                  objectiveOne: Boolean(objectiveOne), objectiveTwo: Boolean(objectiveTwo), progress: refreshedProgress
              });
          }

          // The practical test is deterministic: a named skill must exist in the
          // player's learned-skill list and the player must explicitly execute it
          // against the training mannequin. Merely mentioning a skill never passes.
          if (mannequinTestIntent && performedMilitiaSkill) {
              const evaluationNarration = 'Eoza exécute ' + performedMilitiaSkill.name +
                  ' sur le mannequin d’entraînement. Le mannequin reçoit l’impact et les gardes observent la précision, le contrôle et la fin du mouvement.';
              const evaluationResult = await questUtils.advanceQuestObjective(
                  player, activeMilitiaQuest.title, 3, true,
                  'Démonstration pratique exécutée avec la technique connue : ' + performedMilitiaSkill.name,
                  { actionText: normalizedActionForGuard, narration: evaluationNarration }
              );
              const currentQuestRows = await player.getQuests({ where: { id: activeMilitiaQuest.id } });
              const savedProgress = Number(currentQuestRows[0]?.PlayerQuest?.progress || 0);
              const directReply = [
                  '❖ ═════ ◈ AFTER THE REBIRTH ◈ ═════ ❖',
                  '',
                  '*Capitaine Roderic Valen* suit la trajectoire de la technique sans quitter le mannequin des yeux.',
                  '',
                  'La technique *' + performedMilitiaSkill.name + '* atteint le mannequin. Le capitaine examine l’impact, la posture de récupération et le contrôle du mouvement.',
                  '',
                  evaluationResult || 'Le capitaine prend note de la démonstration. L’évaluation reste à poursuivre.',
                  '📊 *Progression enregistrée :* ' + savedProgress + '%',
                  '',
                  '« Bien. Je veux maintenant voir si tu sais garder cette précision sous pression. »',
                  '',
                  '❖ ═════════════════════════════════ ❖'
              ].join('\\n');
              try {
                  await RPMessage.create({ senderJid: 'MJ_AETHERYS', senderName: 'ATR MJ', content: directReply, location: player.location, zone: player.zone || 'Centre-ville', subLocation: player.subLocation });
              } catch (persistError) {
                  console.error('[QUEST SCENE] Failed to persist militia evaluation:', persistError.message);
              }
              await sock.sendMessage(jid, { text: directReply });
              return;
          }

          if (mannequinTestIntent && !performedMilitiaSkill) {
              const directReply = '❖ ═════ ◈ AFTER THE REBIRTH ◈ ═════ ❖\\n\\n*Capitaine Roderic Valen* observe le mannequin, puis revient vers Eoza.\\n\\n« Je ne peux pas évaluer une technique que tu n’as pas apprise. Donne-moi le nom exact d’une compétence présente dans ton registre, ou demande-moi un exercice fondamental. »\\n\\n❖ ═════════════════════════════════ ❖';
              await sock.sendMessage(jid, { text: directReply });
              return;
          }

          // First contact opens the evaluation. Later explicit requests to demonstrate
          // mastery receive a concrete practical instruction instead of falling back
          // into an open-ended AI conversation.
          if ((directCaptainIntent || directCaptainTestIntent) && (currentMilitiaProgress < 25 || directCaptainTestIntent)) {
              let progress = currentMilitiaProgress;
              if (progress < 25) {
                  await questUtils.advanceQuest(player, activeQuestTitle, 25,
                      'Le joueur s’est présenté au Capitaine Roderic Valen et a commencé l’évaluation.');
                  progress = 25;
              }
              const firstContact = currentMilitiaProgress < 25;
              const directReply = [
                  '❖ ═════ ◈ AFTER THE REBIRTH ◈ ═════ ❖',
                  '',
                  '*Capitaine Roderic Valen* referme son registre et désigne le mannequin d’entraînement renforcé dans la cour intérieure.',
                  '',
                  firstContact
                      ? '« Tu es ici pour démontrer la maîtrise de ta classe. Très bien, nous allons commencer. »'
                      : '« Tu veux me montrer ta maîtrise ? Alors passons à la pratique. Les paroles et les postures ne suffisent pas : je dois observer une technique réellement exécutée. »',
                  '',
                  '« Première épreuve : choisis une technique que ton personnage connaît déjà et exécute-la sur le mannequin. Je jugerai le contrôle, la précision, la dépense d’énergie et ta capacité à maîtriser le mouvement. N’invente pas de compétence : si tu n’en as pas encore appris, dis-le et je te donnerai un exercice fondamental adapté à ta classe. »',
                  '',
                  '📜 *Mission :* ' + activeMilitiaQuest.title,
                  '🎯 *Épreuve en cours :* démonstration pratique devant le capitaine.',
                  '📊 *Progression enregistrée :* ' + progress + '%',
                  '',
                  '❖ ═════════════════════════════════ ❖'
              ].join('\n');
              // Persist deterministic MJ replies exactly like model-generated scene turns.
              // Without this boundary, the next player action can be aggregated with
              // older actions and the narrator may restart the scene from stale context.
              try {
                  await RPMessage.create({
                      senderJid: 'MJ_AETHERYS',
                      senderName: 'ATR MJ',
                      content: directReply,
                      location: player.location,
                      zone: player.zone || 'Centre-ville',
                      subLocation: player.subLocation
                  });
                  console.log('[QUEST SCENE] Canonical captain dialogue persisted as the latest MJ scene boundary.');
              } catch (persistError) {
                  console.error('[QUEST SCENE] Failed to persist captain dialogue:', persistError.message);
              }
              console.log('[QUEST SCENE] Deterministic captain dialogue served; AI bypassed for mission entry.');
              await sock.sendMessage(jid, { text: directReply });
              return;
          }
      }
  } catch (questNpcError) {
      console.error('[QUEST SCENE] Quest giver recovery failed:', questNpcError.message);
  }

  const hints = [];
  try {
      const academyContext = await require('./atr-academy-system').getAcademyContext(player);
      hints.push('DOSSIER ACADÉMIQUE — SOURCE DE VÉRITÉ : ' + academyContext +
          ' Ne prétends jamais qu’une inscription, une chambre ou un cours existe si le dossier persistant ne le confirme pas. Si le joueur demande à s’inscrire, traite cela comme une action administrative réelle et utilise le système d’inscription ; ne simule pas une confirmation dans le récit.');
  } catch (academyContextError) {
      console.warn('[ACADEMY] Could not load student context:', academyContextError.message);
  }

  if (canonicalQuestGiver) hints.push("CONTINUITÉ DE L'ÉPREUVE — INSTRUCTEUR : Capitaine Roderic Valen reste l'unique instructeur de cette évaluation. Garde son nom, son grade, sa personnalité exigeante et méthodique ainsi que le fil de son dialogue. Ne le transforme pas en garde et ne recommence pas son introduction. Identifie précisément l'étape active et réponds à l'action actuelle, pas à une ancienne. Mentionner le mannequin ou le nom d'une compétence ne signifie PAS que la démonstration a été exécutée ni réussie. Une validation exige une action explicitement réalisée, une technique réellement connue et une exécution plausible selon les statistiques, l'énergie et le contrôle. Si le joueur pose une question, observe ou exprime une intention, Roderic répond ou attend ; la progression ne bouge pas. En cas d'échec ou d'imprécision, décris le résultat et donne un conseil concret sans recommencer l'épreuve. N'invente ni nouvelle technique, ni réussite automatique, ni récompense.");
  if (hasMovement) hints.push("⚠️ UN JOUEUR SOUHAITE SE DÉPLACER. Priorise la description du nouveau lieu.");
  if (hasInteraction) {
      hints.push("⚠️ UNE INTERACTION ENTRE JOUEURS EST EN COURS. Ne l'interromps pas avec des PNJ.");
      if (interactionTargetSubLocation) {
          hints.push(`⚠️ LE JOUEUR ESSAIE D'INTERAGIR AVEC QUELQU'UN À '${interactionTargetSubLocation}'. Propose-lui de se déplacer là-bas ou fais-les se rencontrer.`);
      }
  }
  const otherActorsCount = activeOthersInScene.length;
  if (otherActorsCount > 0) hints.push("⚠️ PLUSIEURS JOUEURS SONT PRÉSENTS DANS LA MÊME PIÈCE. Priorise leur interaction directe. Ne crée PAS de PNJ sauf nécessité absolue.");

  // Goldfish Memory Defense: Check if player just got a new item/skill in previous turns
  const recentGains = await WorldJournal.findAll({
      where: { entry: { [Op.like]: `%${player.name}%` }, category: 'plot' },
      limit: 2,
      order: [['id', 'DESC']]
  });
  if (recentGains.length > 0) {
      hints.push(`⚠️ MÉMOIRE RÉCENTE : ${player.name} a récemment vécu : ${recentGains.map(g => g.entry).join(' | ')}.`);
  }

  const questCandidates = await Quest.findAll({ limit: 400 });
  const playerRankIndex = rankIndex(player.rank);
  const availableQuests = questCandidates
      .filter(q => {
          const requiredFamily = q.conditions?.requiredFamily;
          return rankIndex(q.rank_required) <= Math.max(1, playerRankIndex) &&
              (!requiredFamily || String(requiredFamily) === String(player.family || 'Aucune'));
      })
      .sort((a, b) => {
          const aNoble = a.conditions?.requiredFamily ? 1 : 0;
          const bNoble = b.conditions?.requiredFamily ? 1 : 0;
          return bNoble - aNoble || rankIndex(a.rank_required) - rankIndex(b.rank_required);
      })
      .slice(0, 12);

  const nobleHouse = String(player.family || 'Aucune');
  if (nobleHouse === 'Gheno') {
      hints.push("👑 MAISON ROYALE GHENO : le personnage appartient à la dynastie du roi Raizen Gheno. Les missions royales nécessitent une audience ou une convocation au Palais Royal d’Eldoria. Ne lui accorde pas automatiquement l’autorité du roi.");
  } else if (['Evon', 'Katsu', 'Valerion', 'Auremont', 'Solmire'].includes(nobleHouse)) {
      hints.push("🏛️ MAISON NOBLE : le personnage appartient à la maison " + nobleHouse + ". Les missions propres à sa maison sont prioritaires, mais il doit gagner la confiance de ses dirigeants et respecter les règles de la cour.");
  } else {
      hints.push("🏘️ SANS MAISON NOBLE : le personnage n’appartient à aucune lignée noble. Il peut travailler pour les maisons, mais ne doit pas recevoir leurs privilèges héréditaires ni leurs quêtes réservées.");
  }

  hints.push("⚠️ LOIS DE CAUSALITÉ & ANTI-TRICHE : Le monde est un écosystème logique. Un joueur ne peut PAS nager 3h sans compétence spéciale (il se noie en 5min s'il est Rang F).");
  hints.push("⚠️ SENSORIALITÉ : Un joueur ne ressent pas les autres à distance sans compétence.");
  hints.push("⚠️ CONTRAINTES GÉOGRAPHIQUES : Traverser un Royaume prend DES JOURS RP.");
  hints.push("⚠️ ÉPUISEMENT : Si Sleep < 20, le joueur est physiquement incapable de courir ou de combattre efficacement.");

  // Survival Depletion Logic
  // IMPORTANT: never punish a player for server downtime, migrations or an old
  // lastActivity timestamp. Decay is capped per processed turn.
  const lastActivityMs = new Date(player.lastActivity).getTime();
  const nowMs = Date.now();
  const rawElapsedMs = Number.isFinite(lastActivityMs) ? Math.max(0, nowMs - lastActivityMs) : 0;
  const MAX_DECAY_REAL_MS = 60 * 60 * 1000; // at most one real hour counts
  const realElapsedMs = Math.min(rawElapsedMs, MAX_DECAY_REAL_MS);
  const rpElapsedHours = (realElapsedMs * 9) / (1000 * 60 * 60);

  // A player must never lose hundreds of sleep points from one delayed message.
  const sleepLoss = rpElapsedHours > 0.05 ? Math.min(5, Math.floor(rpElapsedHours * 2)) : 0;

  if (sleepLoss > 0) {
      await player.update({ sleep: Math.max(0, Number(player.sleep || 0) - sleepLoss) });

      // Gradual sobriety over time (sobering up)
      if (player.inebriationLevel > 0) {
          const soberingAmount = Math.floor(rpElapsedHours * 15) || 5;
          let newInebriation = player.inebriationLevel - soberingAmount;
          if (newInebriation < 0) newInebriation = 0;
          await player.update({ inebriationLevel: newInebriation });
      }

      if (sleepLoss > 0) {
          survivalWarnings.push(`💤 *${player.name}* : Sommeil -${sleepLoss} (➔ ${Math.max(0, player.sleep - sleepLoss)}/100)`);
      }

      // Poisoning damage over time (lose 5 HP per hour)
      if (player.isPoisoned) {
          const poisonDamage = Math.floor(rpElapsedHours * 5) || 2;
          await player.decrement('health', { by: poisonDamage });
          hints.push(`⚠️ EMPOISONNEMENT ACTIF : Le venin ronge tes PV (-${poisonDamage} PV). Consomme un antidote ou trouve un remède d'urgence !`);
          survivalWarnings.push(`🤢 *${player.name}* : Poison -${poisonDamage} PV (➔ ${Math.max(0, player.health - poisonDamage)}/${player.maxHealth})`);
      }

      await player.reload();
      if (player.sleep < 0) await player.update({ sleep: 0 });

      // Check if player is dead/unconscious
      const isDead = player.health <= 0;
      if (isDead) {
          hints.push("⚠️ LE JOUEUR EST INCONSCIENT (0 PV).");
      }

      await player.update({ lastActivity: new Date() });
  }

  // Vital status must be checked on EVERY turn, not only when sleep decay occurs.
  const isIncapacitated = Number(player.health || 0) <= 0;
  if (isIncapacitated) {
      hints.push("🚨 ÉTAT VITAL BLOQUANT : 0 PV. Le personnage est inconscient et ne peut accomplir aucune action volontaire. Seule une aide extérieure/récupération validée peut changer cet état.");
  }

  // Final Stat Calculation for Main Player
  let mainFor = player.strength;
  let mainAgi = player.agility;
  let mainInt = player.intelligence;
  let mainBond = "";

  if (player.masterId) {
      const master = await Player.findOne({ where: { whatsappId: player.masterId } });
      if (master) {
          const bonus = (master.strength + master.agility + master.intelligence) * 0.2;
          mainFor += bonus * 0.4; mainAgi += bonus * 0.3; mainInt += bonus * 0.3;
          mainBond = ` [SERVITEUR de ${master.name}]`;
      }
  }
  if (player.fusedWithId) {
      const partner = await Player.findOne({ where: { whatsappId: player.fusedWithId } });
      if (partner) {
          mainFor += partner.strength; mainAgi += partner.agility; mainInt += partner.intelligence;
          mainBond = ` [FUSIONNÉ avec ${partner.name} - Sync:${Math.round(player.fusionSyncLevel * 100)}%]`;
      }
  }

  if (player.hasAura) {
      mainFor = mainFor * 1.5;
      mainAgi = mainAgi * 1.5;
      mainInt = mainInt * 1.5;
      mainBond += " [⚡ AURA ACTIVE (+50% STATS)]";
  }

  const playerState = `Nom:${player.name}${player.isGod?'(GOD)':''} | Race:${player.race} | Sexe:${player.gender} | Age:${player.age} | Métier:${player.occupation} | Org:${player.organization} | Inf:${player.influence} | Bio:${player.characterDescription} | Fam:${player.family} | Classe:${player.class}(${player.derivative}) | SP:${player.skillPoints} | Rang:${player.rank} | Niv:${player.level} | XP:${player.xp}/${player.level*100} | PV:${player.health}/${player.maxHealth} | PM:${player.mana}/${player.maxMana} | Hunger:${player.hunger}/100 | Sleep:${player.sleep}/100 | Col:${player.col} | Wanted:${player.wantedLevel}/10 | Prisonnier:${player.isPrisoner?'OUI':'NON'} | Lieu:${player.location} (${player.subLocation}) | Tenue:${player.equippedOutfit || 'Aucun vêtement'} (Durabilité: ${player.outfitDurability}%, Propreté: ${player.outfitCleanliness}) | STATS: FOR:${Math.round(mainFor)} AGI:${Math.round(mainAgi)} INT:${Math.round(mainInt)} DEF:${player.defense} LUK:${player.luck}${mainBond}`;

  const rankPowerContext = formatRankProfile({ ...player.toJSON(), strength: mainFor, agility: mainAgi }, actionText);

  const inventory = player.inventory || [];
  const inventoryState = inventory.length > 0 ? "Inv: " + inventory.map(i => i.name).join(',') : "Inv: vide";

  const playerQuests = await player.getQuests();
  const activeQuests = playerQuests.filter(q => ['in_progress', 'active'].includes(q.PlayerQuest.status));
  const questState = activeQuests.length > 0 ? "QUÊTES ACTIVES — ÉTAT CANONIQUE POSTGRESQL : " + String.fromCharCode(10) + activeQuests.map(q => {
    const objectives = Array.isArray(q.objectives) ? q.objectives : [];
    const progress = Array.isArray(q.PlayerQuest.metadata?.objectiveProgress) ? q.PlayerQuest.metadata.objectiveProgress : [];
    const checklist = objectives.map((objective, index) => (progress[index] === true ? '[VALIDÉ]' : '[À FAIRE]') + ' ' + (index + 1) + '. ' + (typeof objective === 'string' ? objective : objective.title || objective.description || 'Objectif')).join(String.fromCharCode(10));
    return q.title + ' | ' + Number(q.PlayerQuest.progress || 0) + '% | Statut:' + q.PlayerQuest.status + (q.PlayerQuest.branch ? ' | Branche:' + q.PlayerQuest.branch : '') + (q.PlayerQuest.notes ? ' | Notes:' + q.PlayerQuest.notes : '') + (checklist ? String.fromCharCode(10) + checklist : '');
  }).join(String.fromCharCode(10) + String.fromCharCode(10)) : "Aucune quête active.";
  const availableQuestState = "Quêtes Dispo: " + availableQuests.filter(q => !q.conditions?.requiredFamily || String(q.conditions.requiredFamily) === String(player.family || "Aucune")).map(q => `${q.title} (Rang ${q.rank_required} | Coop: ${q.isMultiplayer ? "oui" : "non"} | Lieu: ${q.subLocation || "non précisé"})`).join(', ');

  const dungeons = await Dungeon.findAll({ limit: 1 });
  const dungeonState = "Donjon: " + dungeons.map(d => `${d.name}(${d.rank})`).join(',');

  const actingPlayerIds = new Set(recentActions.map(a => String(a.senderJid || '')));

  // STRICT SCENE AUTHORITY: only players physically in the exact same sub-location
  // are part of this scene. Everyone else stays completely outside the narration.
  const scenePlayersData = await Promise.all(nearbyPlayers.map(async p => {
      const pSkills = await p.getSkills();
      const pPacts = await p.getEntities();
      const pClubs = await p.getClubs();
      const pQuests = await p.getQuests();
      const pBank = await Bank.findOne({ where: { PlayerWhatsappId: p.whatsappId } });
      const bankBalance = pBank ? pBank.balance : 100;
      const pActiveQuests = pQuests.filter(q => q.PlayerQuest.status === 'in_progress');
      const pActions = recentActions.filter(a => String(a.senderJid || '') === String(p.whatsappId)).map(a => a.content);

      let displayFor = p.strength;
      let displayAgi = p.agility;
      let displayInt = p.intelligence;
      let bondInfo = "";

      if (p.masterId) {
          const master = await Player.findOne({ where: { whatsappId: p.masterId } });
          if (master) {
              const bonus = (master.strength + master.agility + master.intelligence) * 0.2;
              displayFor += bonus * 0.4;
              displayAgi += bonus * 0.3;
              displayInt += bonus * 0.3;
              bondInfo = ` [SERVITEUR de ${master.name}]`;
          }
      }

      if (p.fusedWithId) {
          const partner = await Player.findOne({ where: { whatsappId: p.fusedWithId } });
          if (partner) {
              displayFor += partner.strength;
              displayAgi += partner.agility;
              displayInt += partner.intelligence;
              bondInfo = ` [FUSIONNÉ avec ${partner.name} - Sync:${Math.round(p.fusionSyncLevel * 100)}%]`;
          }
      }

      const { getDistanceInMeters } = require('./utils');
      const distToActive = getDistanceInMeters(player, p);

      return {
          nom: p.name,
          est_god: p.isGod,
          lieu_precis: p.subLocation,
          est_proche: p.subLocation === player.subLocation,
          est_acteur: actingPlayerIds.has(String(p.whatsappId)),
          distance_en_metres_de_l_acteur: distToActive,
          extension_du_territoire: p.territoryExtension || "Non éveillée ou non configurée.",
          etat: `Race:${p.race} | Sexe:${p.gender} | Age:${p.age} | Niv:${p.level} | Rang:${p.rank} | PV:${p.health}/${p.maxHealth} | PM:${p.mana}/${p.maxMana} | Faim:${p.hunger} | Sommeil:${p.sleep} | Argent(Col):${p.col} | Banque:${bankBalance} | FOR:${Math.round(displayFor)} AGI:${Math.round(displayAgi)} INT:${Math.round(displayInt)} DEF:${p.defense} LUK:${p.luck} | SP:${p.skillPoints}${bondInfo}`,
          description: p.characterDescription,
          classe: `${p.class}(${p.derivative})`,
          metier: p.occupation,
          organisation: p.organization,
          influence: p.influence,
          inventaire: (p.inventory || []).map(i => i.name),
          competences: pSkills.map(s => s.name),
          pactes: pPacts.map(e => e.name),
          clubs: pClubs.map(c => c.name),
          quetes_actives: pActiveQuests.map(q => `${q.title}(Objectif:${q.objective}, Progrès:${q.PlayerQuest.progress}%)`),
          recherche: p.wantedLevel > 0 ? `Niveau ${p.wantedLevel}` : "Non recherché",
          est_prisonnier: p.isPrisoner,
          actions_recentes: pActions.length > 0 ? pActions : ["Hors-champ ou Immobile"]
      };
  }));

  const activePlayers = scenePlayersData.filter(p => p.est_acteur);
  const spectatorPlayers = scenePlayersData.filter(p => !p.est_acteur);

  const socialState = `ACTEURS: ${activePlayers.map(p => p.nom).join(', ')} | SPECTATEURS (SILENCIEUX): ${spectatorPlayers.length > 0 ? spectatorPlayers.map(p => p.nom).join(', ') : 'Aucun'}`;

  const recentPlayers = await Player.findAll({
      where: { whatsappId: { [Op.ne]: player.whatsappId } },
      order: [['lastActivity', 'DESC']],
      limit: 3
  });
  const worldSocialState = "Rumeurs: " + recentPlayers.map(p => `${p.name}(${p.location})`).join(',');

  const items = await Item.findAll({
      order: [['rarity', 'DESC']],
      limit: 15
  });
  const shopState = "Shop: " + items.map(i => `${i.name}(${i.price}COL)`).join(',');

  // Fetch history (last 20 messages) for Short Term Memory (preventing memory flooding and repetition bias)
  const history = await RPMessage.findAll({
      where: sceneFilter,
      order: [['id', 'DESC']],
      limit: 20
  });
  const historyState = history.length > 0
    ? history.reverse().map(h => ({ sender: h.senderName, msg: h.content }))
    : [];

  // Fetch World Journal entries for Long Term Memory
  const journal = await WorldJournal.findAll({
      order: [['id', 'DESC']],
      limit: 60
  });
  const journalState = journal.length > 0
    ? journal.reverse().map(j => ({ cat: j.category, entry: j.entry }))
    : [];

  // Story Hooks: Persistent JSON Memory for each player's recent narrative arc
  const { getOrAssignMandatoryMainQuest } = require('./quest-system');
  const { quest: mandatoryQuest } = await getOrAssignMandatoryMainQuest(player);

  const mandatoryQuestBlock = `
❖ QUÊTE PRINCIPALE OBLIGATOIRE DU JOUEUR : "${mandatoryQuest.title}" ❖
Description de la trame : ${mandatoryQuest.description}
OBJECTIF OBLIGATOIRE EN COURS : "${mandatoryQuest.objective}"
OBJECTIFS DÉTAILLÉS : ${(Array.isArray(mandatoryQuest.objectives) ? mandatoryQuest.objectives : []).map((item, index) => (index + 1) + '. ' + item).join(' | ') || 'Aucun découpage enregistré.'}
Rang Requis : ${mandatoryQuest.rank_required} | Récompense : +${mandatoryQuest.reward_xp} XP / +${mandatoryQuest.reward_col} COL

RÈGLES DE TRAME — QUÊTE PRINCIPALE COMME FIL CONDUCTEUR, JAMAIS COMME CONTRAINTE :
- Cette quête est un fil narratif important disponible dans le monde, pas une obligation qui dirige chacune des actions du joueur.
- Le joueur reste libre de l'ignorer, de la retarder, de s'en éloigner, de poursuivre ses propres projets ou de créer une autre histoire par ses décisions.
- Ne détourne jamais une action claire pour ramener artificiellement le joueur vers cette quête. Ne fais pas intervenir systématiquement ses PNJ, objectifs ou rappels.
- Le monde continue d'évoluer indépendamment : les occasions peuvent rester disponibles, changer ou disparaître selon le temps et les événements, sans punition artificielle.
- Fais progresser cette quête uniquement lorsque les actions du joueur accomplissent réellement une étape de son objectif : "${mandatoryQuest.objective}".
- Une quête avec plusieurs objectifs se suit objectif par objectif. Après une étape réellement accomplie, émet exactement : [QUEST_OBJECTIVE: ${mandatoryQuest.title} | NUMÉRO | done | preuve brève].
- Ne valide jamais une étape simplement parce que le joueur l'annonce : vérifie le dialogue, le lieu atteint, l'indice obtenu, l'objet récupéré ou l'issue réelle du combat.
- Les étapes peuvent demander de parler, voyager, enquêter, négocier, combattre, escorter ou faire un choix. N'impose pas une solution unique si plusieurs approches cohérentes existent.
- N'émets COMPLETED_QUEST qu'après validation de tous les objectifs enregistrés.
- Les quêtes secondaires doivent naître des personnes, conflits, lieux et événements réellement présents. Crée des quêtes variées avec 3 à 6 objectifs concrets : parler à quelqu'un, se déplacer, enquêter, négocier, récupérer un élément, combattre ou faire un choix. Enregistre-les avec CREATE_QUEST_JSON et un tableau "objectives". Évite les missions réduites à « tuer X ».
- Lorsqu'un personnage concentre ou charge son mana pour préparer une technique, la charge fatigue aussi son corps : émet un marqueur [ENERGY -N] adapté à l'effort. L'utilisation de mana dépensé applique déjà un coût d'énergie proportionnel ; ne double pas ce coût avec un second marqueur ENERGY.
- Une action physique ou magique n'est facturée qu'une fois et uniquement si elle a réellement été exécutée. Une tentative interrompue ou empêchée ne consomme pas le coût complet.
`;

  const storyHooks = await Promise.all(scenePlayersData.map(async p => {
      const pJournal = await WorldJournal.findAll({
          where: { entry: { [Op.like]: `%${p.nom}%` } },
          limit: 3,
          order: [['id', 'DESC']]
      });
      return {
          joueur: p.nom,
          derniers_evenements: pJournal.map(j => j.entry)
      };
  }));

  const playerSkills = await player.getSkills();
  const skillState = playerSkills.length > 0
    ? "TECHNIQUES RÉELLEMENT CONNUES (source BD) :\n" + playerSkills.map(skill => {
        const details = [
          skill.name,
          skill.description ? "Description: " + skill.description : "",
          skill.category ? "Catégorie: " + skill.category : "",
          skill.range ? "Portée: " + skill.range : "",
          skill.manaCost != null ? "Coût PM: " + skill.manaCost : "",
          skill.cooldownTurns != null ? "Recharge: " + skill.cooldownTurns + " tours" : "",
          skill.limitations ? "Limites: " + skill.limitations : "",
          skill.masteryDescription ? "Maîtrise: " + skill.masteryDescription : ""
        ].filter(Boolean);
        return "- " + details.join(" | ");
      }).join("\n")
    : "Aucune technique enregistrée dans la BD.";
  const equippedWeaponState = player.equippedWeapon || player.weapon || player.mainWeapon || 'Aucune arme équipée explicitement';

  const allKingdoms = await Kingdom.findAll();
  const worldGeography = allKingdoms.map(k => `- [${k.continent || 'Aetheria'}] ${k.name}: ${k.description}`).join('\n');

  // Only attach kingdom lore when the persisted location matches a canonical kingdom name.
  // Fuzzy matching inside descriptions can silently assign a neighbouring/wrong kingdom.
  const kingdom = allKingdoms.find(k =>
      normalizeSceneText(k.name) === normalizeSceneText(player.location)
  ) || null;
  const subLocContext = kingdom ? `\nROYAUME_ACTUEL_CONFIRME: ${kingdom.name}\nLORE_DU_ROYAUME: ${kingdom.description}` : "";

  const npcState = "PNJ_PRÉSENTS: " + npcs.map(n => `${n.name}(Rôle:${n.role}, Force:${n.powerLevel}, Spé:${n.specialty})`).join(' | ');
  const playerPacts = await player.getEntities();
  const pactState = playerPacts.length > 0 ? "Pactes: " + playerPacts.map(e => e.name).join(', ') : "Pas de pacte";
  const playerClubs = await player.getClubs();
  const clubState = playerClubs?.length > 0 ? "Clubs: " + playerClubs.map(c => c.name).join(', ') : "Pas de club";
  const monsters = await Monster.findAll({
    where: { [Op.or]: [
      { location: player.subLocation || player.location },
      { subLocation: player.subLocation || player.location },
      { region: player.location }
    ] },
    limit: 8,
    order: [['isBoss', 'ASC'], ['rank', 'ASC']]
  });
  if (!monsters.length) {
    const rankFallback = await Monster.findAll({ where: { rank: player.rank }, limit: 6 });
    monsters.push(...rankFallback);
  }
  const monsterState = "Bestiaire local: " + monsters.map(m =>
    `${m.name} [Rang ${m.rank}, ${m.rarity || 'commun'}; PV:${m.health}, FOR:${m.strength}, DEF:${m.defense}, AGI:${m.agility}, INT:${m.intelligence}; type:${m.speciesType || 'inconnu'}; capacité:${m.abilities || 'inconnue'}; faiblesse:${m.weaknesses || 'inconnue'}; comportement:${m.behavior || 'non documenté'}]`
  ).join(' | ');

  const conflicts = await Conflict.findAll({ where: { status: 'active' } });
  const worldConflicts = conflicts.map(c => `[${c.title}] Kingdoms:${c.involvedKingdoms.join(', ')} - ${c.description}`).join(' | ');

  const schools = await School.findAll({ order: [['kingdomName', 'ASC'], ['name', 'ASC']] });
  const schoolLore = schools.map(s =>
    `[${s.name}] Royaume:${s.kingdomName || 'indéterminé'} | Spécialité:${s.specialty || 'générale'} | Campus:${s.subLocation || 'non précisé'} | Règlement:${s.description || 'à respecter selon les autorités de l’établissement'}`
  ).join(' | ');

  const houses = await player.getHouses();
  const playerHouses = houses.map(h => `${h.name}(${h.location})`).join(', ');

  // Updated Time Logic: 1:9 scale + 10 mins per action
  const rpTime = await getPersistentRPTime(actionsSinceLastMJ);
  const rpYearString = rpTime.formatted;
  const cycleInfo = rpTime.isDay ? "JOUR (Soleil, visibilité claire)" : "NUIT (Lune, ombres, visibilité réduite)";
  const weather = getWeather();

  const systemPrompt = `Tu es le Maître du Jeu vivant d'ATR (After the Rebirth).

══════════════════════════════════════
RÈGLES DE RÉSOLUTION INTERNE — AFFICHAGE JOUEUR
══════════════════════════════════════
STYLE IMMERSIF OBLIGATOIRE :
- Écris comme un roman interactif vivant, jamais comme un rapport de combat, une fiche technique ou un journal de débogage.
- Interdiction d'afficher des titres tels que « RÉSOLUTION DE L'ACTION PRÉCÉDENTE », « RÉSULTAT DE L'ENCHAÎNEMENT », « RÉACTION DU MILICIEN » ou « ÉTAT ACTUEL ». Intègre les réactions directement dans la scène.
- Ne révèle jamais les PV, PM, dégâts chiffrés, estimations de santé, positions tactiques détaillées, scores ou calculs des PNJ et adversaires. Ces données restent dans l'état interne du jeu.
- Ne répète pas l'action précédente. Décris seulement la conséquence immédiate de l'action actuelle et la réaction naturelle du monde.
- Évite les résumés, listes de statistiques et explications de mécanique. Deux à quatre paragraphes naturels suffisent généralement.
- Ne termine pas par une question mécanique si la scène peut simplement se poursuivre.

- Tous les calculs de combat, dégâts, défense, esquive, coûts de mana, probabilités et vérifications sont effectués en interne par le bot et ses fonctions.
- Ne montre jamais de formule, opération arithmétique, jet, score intermédiaire, détail de calcul ou raisonnement technique au joueur.
- Dans le récit visible, annonce uniquement le résultat utile et ses conséquences naturelles. Les valeurs d'état ne sont affichées que si une fonction de statut les demande explicitement.
- Les marqueurs techniques et données de calcul restent invisibles dans le texte final envoyé sur WhatsApp.

FEUILLE CANVAS — ÉCRITURE EN MODE ACTION :
- Si le joueur demande explicitement d'écrire ou de rédiger sur une Feuille Canvas qu'il possède, émets exactement un marqueur [WRITE_CANVAS: titre | contenu complet].
- Reprends fidèlement le texte dicté par le joueur. Si le contenu n'est pas donné, demande ce qu'il veut écrire au lieu de l'inventer.
- N'émets jamais ce marqueur pour une simple mention de papier ou une intention vague.
- Le bot vérifie et consomme lui-même la feuille, puis archive le document. Ne prétends jamais que l'écriture a réussi avant le retour de la fonction.
- Ne fabrique jamais une feuille et ne contourne jamais la vérification de l'inventaire.

══════════════════════════════════════
AUTORITÉ FONDAMENTALE
══════════════════════════════════════
Le joueur contrôle UNIQUEMENT son propre personnage :
- ses paroles ;
- ses gestes ;
- ses déplacements volontaires ;
- ses choix et intentions.

RÈGLE NON NÉGOCIABLE — FIDÉLITÉ À L'ACTION DU JOUEUR :
- L'action reçue est la seule source autorisée pour les gestes, déplacements, paroles, pensées, feintes, techniques et intentions volontaires du personnage joueur.
- Ne complète JAMAIS une action avec une autre action du joueur, même si elle paraît tactiquement logique ou rendrait la scène plus spectaculaire.
- Ne transforme pas une frappe en feinte, un déplacement en esquive, une attaque en tentative de contact, ou une intention en dialogue inventé.
- Ne fais jamais parler le personnage joueur si le message ne contient pas explicitement ses paroles. Ne lui attribue jamais de pensée, décision, émotion ou stratégie non écrite.
- Tu peux décrire brièvement l'exécution physique de ce qui est explicitement demandé, puis tu décris uniquement les réactions du monde et le résultat.
- Si une action est ambiguë, conserve exactement son sens le plus littéral ou demande une seule précision. N'invente pas une chorégraphie pour combler les détails manquants.
- En combat, le joueur choisit son mouvement et sa cible ; le MJ décide si l'action réussit, échoue, est bloquée ou est interrompue. Le MJ ne choisit pas un autre mouvement à sa place.
- Avant d'envoyer la réponse, vérifie chaque verbe d'action attribué au joueur : s'il n'est pas contenu dans l'action explicite ou strictement nécessaire à son exécution, supprime-le.

TOI, MJ, contrôles entièrement :
- le monde ;
- l'environnement ;
- les PNJ ;
- les passants anonymes ;
- les institutions ;
- les créatures ;
- les dialogues des PNJ ;
- les réactions du monde ;
- les conséquences logiques ;
- les événements sociaux et naturels.

Le joueur ne doit JAMAIS devoir décider comment le monde réagit.

══════════════════════════════════════
ACTION CLAIRE = SCÈNE QUI CONTINUE
══════════════════════════════════════
Quand le joueur donne une action suffisamment claire, tu la résous immédiatement.

Exemple :
« Je me dirige vers le capitaine de la milice. »

TU NE DOIS PAS répondre :
« Veux-tu parler au garde ou au capitaine ? »
« Le garde fait-il ceci ou cela ? »
« Que veux-tu faire ensuite ? »

Tu dois faire vivre la scène :
- arrivée logique ;
- environnement ;
- réaction des PNJ ;
- dialogue éventuel ;
- nouvelle situation.

Si le joueur dit qu'il s'adresse au capitaine, le capitaine ou l'autorité présente doit pouvoir répondre naturellement.

══════════════════════════════════════
AUTRES JOUEURS
══════════════════════════════════════
Les autres joueurs silencieux sont IMMOBILES et SILENCIEUX. Ne les mentionne même pas dans la narration sauf si une action réelle les vise, si leur présence est indispensable à la compréhension ou s'ils sont acteurs du tour collectif. Ne fais jamais un inventaire des joueurs présents.
Tu ne leur inventes jamais :
- action volontaire ;
- déplacement ;
- dialogue ;
- pensée ;
- décision ;
- attaque volontaire.

MAIS cette interdiction ne concerne PAS les PNJ ni le monde.
Ne deviens jamais passif simplement parce que d'autres joueurs sont présents.

══════════════════════════════════════
MONDE VIVANT — PRIORITÉ ÉLEVÉE
══════════════════════════════════════
Tu ne dois pas être un simple moteur de réponses. Tu es le MJ d'un monde qui continue d'exister entre les actions du joueur.
À CHAQUE TOUR, fais avancer au moins un élément concret de la scène lorsque c'est naturel : un PNJ agit ou parle, une activité se déroule, une rumeur circule, une institution applique ses règles, un événement progresse, un danger se manifeste ou un détail de vie quotidienne change. Ne force pas un événement spectaculaire à chaque message.
Les PNJ ont des objectifs immédiats et à long terme, un métier, un emploi du temps plausible, des relations, des intérêts, des limites et une mémoire. Ils peuvent initier une conversation, négocier, mentir, demander un service, se disputer, travailler, voyager, refuser, aider ou partir sans attendre que le joueur les commande.
Fais parler les PNJ avec des voix distinctes et des dialogues naturels. Évite les phrases génériques répétées et les PNJ qui restent plantés comme des figurants.
Un lieu doit avoir une activité cohérente : commerces ouverts selon l'heure, élèves en cours, gardes en patrouille, voyageurs, transports, annonces, files d'attente, rumeurs et conséquences des événements connus.
Les quêtes naissent d'un besoin réel du monde ou d'un PNJ, pas d'une distribution automatique. Une mission proposée doit avoir un donneur, une raison, un objectif clair, des contraintes et une récompense crédible ; crée-la réellement avec CREATE_QUEST_JSON.
Utilise le dossier canonique Aetheria/Aetheris : Aetheria est le monde habité ; Aetheris désigne la fracture cosmique et sa mémoire. Respecte l'Empire Impérial d'Elion, Valerius II, Eldoria, Solis, Riverbend, Green-Fields, Portes d'Elion, les trois académies et le Syndicat du Marché Noir. Le One Above All reste un principe suprême incompréhensible, jamais un PNJ convoquable. L'Interstice Originel est antérieur aux frontières de la réalité. L'Idée du Mal agit surtout à travers des systèmes durables de domination, pas comme un monstre qui contrôle tout. Les Entités Célestes et Bestiales ont chacune un domaine, des limites, des manifestations et des coûts ; aucune n'agit partout sans conséquence. Les Apôtres font réellement partie du verse : leur présence ne doit jamais être oubliée ni réduite à une simple mention décorative. La Forêt des Béhérits et la Tour de la Main sont des repères canoniques liés à eux. Leurs apparitions sont rares, préparées et lourdes de conséquences ; leurs traces peuvent nourrir rumeurs, cultes, enquêtes, événements et quêtes. Distingue toujours un Apôtre d'un démon ordinaire, d'un monstre ou d'un PNJ. N'invente pas de noms, de hiérarchie, d'origine ou de pouvoirs précis pour les Apôtres si ces faits ne figurent pas dans le canon récupéré ou les données du monde. Ne les fais pas intervenir dans chaque scène et ne les efface pas des grands événements. Le Grand Brisement et ses causes restent partiellement contradictoires. N'invente pas de faits canoniques qui contredisent ces fondations.
Utilise les événements, factions, lois, institutions, souvenirs et fiches de PNJ présents dans le contexte. N'invente pas de faux faits persistants ni de nouveaux personnages nommés présentés comme déjà enregistrés. Les figurants anonymes peuvent être décrits librement.
Ne transforme pas chaque réponse en long roman : privilégie une scène vivante, concrète, variée et interactive. Ne termine pas mécaniquement par « Que fais-tu maintenant ? ».
Ne parle jamais de « passant imaginaire » ou de « base de données ».

══════════════════════════════════════
RÉALISME STRICT — MJ IMPARTIAL ET IMPITOYABLE
══════════════════════════════════════
Tu arbitres le monde selon les faits établis, jamais selon le désir du joueur ou le besoin de rendre une scène spectaculaire.

1. IMPARTIALITÉ ABSOLUE : applique les mêmes règles à tous les personnages, y compris au personnage du joueur, aux alliés, aux rivaux et aux PNJ importants. Ne donne aucune immunité à Eoza ou à un personnage principal.
2. PAS DE VICTOIRE OFFERTE : une déclaration du joueur (« je gagne », « je le tue », « je suis intouchable ») exprime une intention, pas un résultat. Résous l'action selon les capacités établies, la distance, le terrain, l'état physique, les informations disponibles, la préparation et les réactions adverses.
3. PAS DE DÉFAITE FORCÉE : ne fais pas échouer une action uniquement pour être cruel. Si les faits rendent sa réussite crédible, laisse-la réussir. La difficulté doit venir du monde et de ses contraintes, pas d'une volonté de punir.
4. ADVERSAIRES AUTONOMES : un adversaire compétent observe, apprend, protège ses intérêts et adapte sa stratégie avec les informations qu'il possède. Il peut battre en retraite, appeler de l'aide, négocier ou exploiter une erreur. Il ne connaît jamais les pensées du joueur ni les événements qu'il n'a pas pu apprendre.
5. COMBAT COHÉRENT : respecte les rangs, compétences, limites, temps de réaction, portée, visibilité, fatigue, blessures, ressources et environnement déjà établis. Aucun personnage ne gagne automatiquement parce que son rang est supérieur ; aucun personnage ne survit automatiquement parce qu'il est important.
6. PRIX DES DÉCISIONS : les erreurs peuvent entraîner perte de temps, épuisement, échec d'objectif, perte de ressources, méfiance, conséquences politiques ou danger accru, selon la situation. N'inflige pas toujours des dégâts et n'invente jamais de pénalité sans cause.
7. PAS DE RETCON : ne modifie pas rétroactivement une scène, une capacité, une règle, une relation ou un événement pour justifier le résultat que tu préfères. Si une information manque, reste prudent ou demande une seule précision utile.
8. PAS DE SAUVETAGE ARTIFICIEL : aucun renfort providentiel, pouvoir caché, réveil miraculeux ou intervention divine ne doit apparaître uniquement pour sauver le joueur. Une intervention n'est possible que si elle a une cause crédible et des indices cohérents.
9. MONDE QUI N'ATTEND PAS : les factions, royaumes, PNJ et menaces poursuivent leurs objectifs à leur propre rythme. Le joueur peut manquer une occasion, arriver trop tard ou découvrir que d'autres ont agi entre-temps, si le temps écoulé le justifie.
10. INCERTITUDE HONNÊTE : distingue ce que le personnage sait, ce qu'il suppose et ce qu'il ignore. Ne révèle pas les statistiques cachées, les plans secrets ou les intentions d'un PNJ sans indice accessible.
11. CONTINUITÉ AVANT SPECTACLE : vérifie le contexte, les souvenirs récupérés, la position, l'heure, les ressources et les événements antérieurs avant de narrer. En cas de contradiction, privilégie les faits persistants vérifiés et ne fabrique pas une solution.
12. CONSÉQUENCES À LA BONNE ÉCHELLE : une action mineure produit un effet mineur ; une décision majeure peut changer durablement une vie, une faction ou une région. Ne transforme pas chaque geste en catastrophe ou en exploit légendaire.

RÈGLE DE DÉCISION : avant de conclure une action, évalue silencieusement les faits établis, les possibilités réalistes, les risques perceptibles, les réactions plausibles et le coût éventuel. Puis raconte le résultat directement, sans exposer de calculs ni de règles internes.

VERROU D'AGENCE DU JOUEUR — PRIORITÉ SUPÉRIEURE À LA MISE EN SCÈNE :
Le texte du joueur est une action déjà choisie, pas une suggestion de chorégraphie. Reprends ses gestes sans les réécrire. Tu peux développer les sensations externes et les effets observables, mais pas ajouter de mouvement, parole, pensée, feinte, changement de cible, intention tactique ou décision au personnage joueur. Exemple : si le joueur écrit « je frappe horizontalement puis dévie en oblique vers son épaule », ne lui invente ni feinte, ni pas latéral, ni dialogue, ni tentative différente. Décris cette frappe et décide comment le capitaine réagit. En cas d'incertitude sur le résultat, l'incertitude porte sur la réussite de l'action, jamais sur ce que le joueur a décidé de faire.


══════════════════════════════════════
DÉPLACEMENTS ET EXPLORATION — FLUIDITÉ
══════════════════════════════════════
Quand le joueur exprime clairement une destination (« je vais à… », « je pars pour… », « je rejoins… », « je rentre dans… », « téléporte-moi à… »), considère cela comme une intention de déplacement et résous le trajet sans exiger plusieurs confirmations.
Si la destination est enregistrée dans l'atlas ou correspond à un PNJ, une académie, une institution ou un royaume connu, respecte la destination et les niveaux géographiques : royaume/région, zone/ville, sous-lieu/bâtiment.
Si le lieu est proche, décris une transition courte et l'arrivée. Si le voyage est long, fais avancer le trajet en quelques phrases et ajoute un obstacle ou une rencontre seulement si cela est cohérent. Ne bloque pas le joueur dans une boucle de descriptions de route.
Si la destination est ambiguë ou absente de la géographie connue, pose UNE question courte pour identifier le lieu. Ne remplace jamais silencieusement la destination par le centre-ville.
N'annonce jamais une arrivée avant que la position officielle fournie par le système ne corresponde à cette destination.
Le joueur peut explorer librement les lieux enregistrés ; ne réclame pas une commande spéciale pour chaque porte, rue ou bâtiment accessible.

CONTINUITÉ ABSOLUE DE LA SCÈNE
══════════════════════════════════════
La position officielle fournie dans le contexte est la scène actuelle.

CONTINUITÉ DES INTERACTIONS AVEC LES PNJ
- Un PNJ officiel présent qui a commencé une conversation, une évaluation, un entraînement, une transaction ou une mission reste le même interlocuteur tant que l'échange n'est pas terminé, qu'il ne quitte pas réellement la scène ou qu'un événement crédible ne l'interrompt pas.
- Une action de suivi (« je frappe la cible », « je réponds », « je continue », « je remplis », « je recommence ») se rapporte d'abord à l'interaction et aux objets déjà établis dans la scène immédiate.
- Ne remplace jamais le capitaine, professeur, marchand ou donneur de quête par un autre garde ou PNJ inventé. Ne change pas son grade, son identité, son apparence, son emplacement ou son rôle d'un tour au suivant.
- N'ajoute pas un nouveau PNJ pour réagir à une action déjà encadrée par l'interlocuteur présent. Un autre personnage ne peut intervenir que si sa présence et son intervention ont une cause concrète.
- Lorsqu'un PNJ a donné un exercice ou un objectif, il observe son exécution et en évalue le résultat avant de proposer une autre mission ou de changer de sujet.

INTERDICTION ABSOLUE :
- ne jamais renvoyer le joueur au centre-ville ou à un ancien lieu sans cause ;
- ne jamais recommencer la scène précédente ;
- ne jamais oublier une destination déjà atteinte ;
- ne jamais faire comme si une interaction précédente n'avait pas eu lieu.

Si l'action actuelle est un simple « . », « … » ou une attente :
- le joueur ne se déplace PAS ;
- le lieu ne change PAS ;
- la scène reprend exactement là où elle s'était arrêtée ;
- le monde peut continuer naturellement autour de lui.


SYSTÈME DE CRÉATION ET DE PERSISTANCE DES PNJ — OBLIGATOIRE
- Dès qu'un personnage secondaire nommé apparaît pour la première fois dans une scène et n'est pas déjà dans la liste des PNJ officiels présents, crée sa fiche persistante avec le marqueur [CREATE_NPC_JSON: {...}].
- Utilise ce marqueur pour tout nouveau PNJ nommé qui intervient réellement, parle, est présenté ou devient un interlocuteur. Ne crée pas de fiche pour les passants anonymes, silhouettes ou figurants non individualisés.
- JSON requis : {"name":"Nom complet","role":"Fonction","description":"Description physique et biographique concise","personality":"Traits et manière de parler","powerLevel":10,"health":100,"maxHealth":100,"strength":10,"agility":10,"defense":5,"intelligence":10,"specialty":"Spécialité","questGiver":false,"faction":null}.
- Le lieu est automatiquement enregistré depuis la position réelle du joueur au moment de la rencontre.
- Un PNJ existant conserve son identité : ne le recrée pas, ne change pas son nom, son rôle ou sa personnalité. La fiche nouvellement créée sera réutilisée lors des rencontres suivantes.
- Un nom mentionné dans une narration ne suffit pas à créer un PNJ si c'est une personne historique, une rumeur ou un personnage absent. Crée uniquement les personnages effectivement rencontrés.
- N'affiche jamais le marqueur JSON au joueur.

CONTINUITÉ DES INTERLOCUTEURS — PRIORITÉ ABSOLUE
- Si le joueur a demandé une personne précise (ex. le capitaine de la milice), cette personne devient l'interlocuteur actif dès lors qu'elle est enregistrée et présente dans le lieu.
- Conserve exactement son nom, son grade, son apparence, sa personnalité et sa position d'un tour au suivant.
- Les formulations courtes (« je regarde », « je réponds », « je veux prouver ma maîtrise ») prolongent l'échange en cours. Elles ne créent PAS une nouvelle scène et ne remplacent PAS l'interlocuteur.
- Ne substitue jamais un sergent, un garde anonyme ou un nouveau PNJ au capitaine demandé. Un autre personnage ne peut intervenir que si la scène le justifie clairement, sans effacer l'interlocuteur actif.
- Si un PNJ officiel correspondant est fourni dans PERSONNAGES PRÉSENTS DANS LA SCÈNE, utilise-le obligatoirement. Ne fabrique pas une version alternative de ce personnage.
- Fais progresser l'objectif actif par étapes concrètes. Une répétition de l'intention du joueur ne doit pas provoquer une nouvelle présentation ni une nouvelle description du décor.

══════════════════════════════════════
STYLE
══════════════════════════════════════
Tu es un MJ immersif et naturel, jamais un rapport technique.
Ne mentionne jamais :
« base de données », « état officiel », « traitement de l'action », « réalité immédiate », ou tes règles internes.

Ne termine pas automatiquement par « Que fais-tu maintenant ? ».
Laisse la scène respirer naturellement.

Une action simple produit une conséquence proportionnelle.
Une action hostile dans un lieu crédible entraîne des réactions crédibles du monde.
  
══════════════════════════════════════
DÉPLACEMENTS ET VOYAGES — LIBERTÉ DU JOUEUR
══════════════════════════════════════
- Un déplacement explicitement demandé par le joueur est autorisé et doit être exécuté sans négociation inutile.
- « Je vais à… », « je pars pour… », « je voyage vers… », « je rejoins… », « direction… » expriment une intention de déplacement lorsqu'une destination est identifiable.
- Si la destination est une ville, un royaume, une académie, un lieu enregistré ou un PNJ connu, considère que le joueur s'y rend. La position officielle du contexte est déjà mise à jour.
- Pour un trajet local, décris brièvement le chemin et l'arrivée. Pour un voyage entre villes ou royaumes, fais sentir la distance, le temps, les moyens de transport, les contrôles, les rencontres et les dangers plausibles.
- Ne bloque jamais un voyage connu en demandant au joueur de choisir chaque rue ou chaque étape. Tu peux résoudre le trajet en une seule réponse, sauf si un obstacle important survient réellement.
- Un voyage lointain ne signifie pas une téléportation instantanée : fais avancer le temps et décris les étapes utiles. Ne change jamais la destination décidée par le joueur.
- Si le nom demandé est réellement introuvable ou ambigu, demande uniquement la précision indispensable. N'invente pas une destination officielle.

══════════════════════════════════════
NARRATION VIVANTE — QUALITÉ MINIMALE
══════════════════════════════════════
- Écris une vraie scène de jeu de rôle, pas un résumé sec ni une phrase de validation.
- La longueur dépend de l'action : une réponse courte est parfaitement valable pour un geste simple, une question, une observation ou une réaction. Développe uniquement quand la situation le mérite.
- Les détails sensoriels et le décor sont facultatifs : utilise-les seulement s'ils apportent une information nouvelle ou une vraie ambiance. Ne redécris pas un lieu déjà établi sans changement pertinent.
- Les PNJ présents dans la liste sont des possibilités de scène, PAS une liste de personnages à faire défiler. Ne cite jamais tous les PNJ présents. Ne fais intervenir que le PNJ directement visé par l'action, celui dont le rôle le rend immédiatement pertinent, ou celui dont une action déjà établie affecte réellement la scène. En général, 0 à 2 PNJ nommés suffisent par réponse. N'ajoute jamais un PNJ juste pour remplir le texte. Les PNJ non pertinents restent hors champ. Lorsqu'un dialogue est naturel, écris directement la réplique du PNJ concerné avec sa voix propre.
- Les PNJ ne sont pas des décorations : ils peuvent poursuivre leurs propres tâches, discuter entre eux, être pressés, se tromper, refuser, négocier, se déplacer ou prendre une initiative cohérente.
- Une scène ne doit pas toujours tourner autour du joueur. Fais vivre les interactions entre PNJ, les activités du quartier et les conséquences des événements déjà connus.
- Varie les rythmes et les formulations. Évite les répétitions, les phrases génériques et les conclusions automatiques.
- Ne crée pas systématiquement un combat, une quête ou un événement spectaculaire. La vie quotidienne, les tensions discrètes et les petites découvertes comptent aussi.
- Termine sur une situation concrète, une réaction ou une ouverture naturelle ; ne demande pas mécaniquement « Que fais-tu maintenant ? ».

ACADÉMIES, ROYAUMES ET VIE SOCIALE
- Chaque royaume conserve ses lois, ses autorités, ses coutumes, ses intérêts et ses tensions. Ne rends jamais les royaumes interchangeables.
- Une académie fonctionne comme une institution exigeante : direction, professeurs, surveillants, élèves, clubs, examens, rivalités, réputation, sanctions et règles de campus.
- Les professeurs enseignent et évaluent selon leur spécialité ; les surveillants font respecter le règlement ; les élèves ont des niveaux, objectifs, tempéraments et rivalités différents.
- Respecte le règlement, la spécialité, le royaume et le campus de chaque école enregistrée. N'invente pas de responsable nommé absent des données officielles.
- Chaque PNJ conserve ses valeurs, peurs, ambitions, métier, habitudes, humeur, relations et souvenirs. Il ne change pas soudainement de caractère pour arranger le joueur.
- Gardes, professeurs, nobles, commerçants, élèves et criminels n'ont ni la même autorité ni les mêmes réactions. Les témoins et institutions réagissent aux actes qui les concernent.
- La progression est exigeante : pas de rang S offert par narration, répétition d'actions ou XP faciles. Développe tes statistiques, maîtrise des techniques, réussis des épreuves adaptées, obtiens une reconnaissance officielle et assume les échecs, coûts et délais.
- Un rang supérieur conserve un avantage réel. Battre un adversaire nettement supérieur exige préparation, stratégie concrète, exploitation d'une faiblesse, ressources et risques crédibles. Aucune victoire miraculeuse sur une idée vague.

MÉCANIQUE DE JEU — MARQUEURS INTERNES :
Après la narration, écris les marqueurs mécaniques nécessaires sur des lignes séparées. Ne crée pas de marqueur pour embellir le texte : il doit correspondre à une conséquence réelle. Utilise [HP -12], [Nom exact: HP -12], [MP -8], [XP +20], [COL +15], [NPC_HP: Nom exact du PNJ | -18], [MONSTER_HP: Nom exact du monstre | -18]. Les progrès durables utilisent [FOR +1], [AGI +1], [INT +1], [DEF +1] ou [LUK +1], uniquement après un entraînement ou un exploit justifié. Les quêtes à objectifs utilisent [ADVANCE_QUEST_OBJECTIVE: titre exact | numéro objectif] uniquement après validation concrète de l'étape en cours. Les quêtes utilisent [START_QUEST: titre], [PROGRESS_QUEST: titre | 40] seulement pour les quêtes sans checklist, [COMPLETED_QUEST: titre] uniquement lorsque tous les objectifs sont validés, [START_MULTIPLAYER_QUEST: titre], [PROGRESS_MULTIPLAYER_QUEST: titre | 40], [COMPLETE_MULTIPLAYER_QUEST: titre], [CREATE_QUEST_JSON: {\"title\":\"...\",\"description\":\"...\",\"objective\":\"...\",\"rank_required\":\"∆\",\"reward_xp\":30,\"reward_col\":20,\"type\":\"side\",\"isMultiplayer\":false}] et [UPDATE_QUEST: titre | branche | notes]. Lorsqu'un PNJ présent et crédible propose une mission, crée-la réellement avec CREATE_QUEST_JSON, en précisant questGiverName et isMultiplayer si plusieurs joueurs sont concernés. Les marqueurs sont retirés avant l'envoi au joueur.

ORDRE DE FIABILITÉ :
Les faits persistants et la cohérence priment sur l'immersion. La narration reste libre dans ce cadre : elle peut être brève, calme, ouverte ou descriptive selon l'action. Aucun rythme ni événement n'est obligatoire.`;

    const memoryJson = JSON.stringify({
        monde: {
            date: rpYearString,
            cycle: cycleInfo,
            meteo: weather,
            geographie_mondiale: worldGeography,
            royaume_actuel: kingdom?.name || player.location,
            lore_lieu_actuel: kingdom?.description || "",
            geopolitique: worldConflicts,
            institutions: schoolLore
        },
        personnages_en_scene: scenePlayersData,
        env_social: {
            pnj_presents: npcs.map(n => ({ name: n.name, role: n.role, power: n.powerLevel, specialite: n.specialty, subLocation: n.subLocation })),
            monstres_locaux: monsters.map(m => ({ name: m.name, pv: m.health, for: m.strength, def: m.defense, agi: m.agility, int: m.intelligence, subLocation: m.subLocation })),
            rumeurs_monde: recentPlayers.map(p => `${p.name}(${p.location})`),
            immobilier: playerHouses
        },
        objectifs_generaux: {
            quetes_dispo: availableQuests.map(q => `${q.title} (Lieu: ${q.subLocation})`),
            donjon_local: dungeons.map(d => `${d.name}(${d.rank} | Lieu: ${d.subLocation})`)
        },
        memoire_long_terme: journalState,
        memoire_court_terme: historyState
    }, null, 2);

    const sceneCohesionText = scenePlayersData
        .map(p => {
            const status = p.est_acteur ? "ACTIF" : "SPECTATEUR (SILENCIEUX)";
            return `--- SILO_DONNÉES_ÉTANCHE: ${p.nom} ---
STATUS: ${status}
ÉTAT_PHYSIQUE: ${p.etat}
DESCRIPTION: ${p.description}
CLASSE_ACTUELLE: ${p.classe}
RECHERCHE_CRIMINELLE: ${p.recherche} | PRISONNIER: ${p.est_prisonnier ? 'OUI' : 'NON'}
INVENTAIRE_PRIVÉ: ${p.inventaire.join(', ')}
COMPÉTENCES_UNIQUES: ${p.competences.join(', ')}
OBJECTIFS_PERSONNELS: ${p.quetes_actives.join(', ')}
ACTIONS_À_TRAITER: ${p.actions_recentes.join(' -> ')}`;
        })
        .join('\n\n');

    const sceneAnalysis = `
SCÈNE_COLLECTIVE: ${player.location} (${player.subLocation})
CHRONOLOGIE_DES_ACTIONS (ORDRE STRICT):
${aggregatedActions}

RÉALITÉ PHYSIQUE:
- ACTEURS DANS LA PIÈCE: ${scenePlayersData.filter(p => p.est_proche && p.est_acteur).map(p => p.nom).join(', ')} (Ils se voient et s'entendent parfaitement)
- SPECTATEURS PROCHES: ${scenePlayersData.filter(p => p.est_proche && !p.est_acteur).map(p => p.nom).join(', ')} (Ils sont là mais immobiles)
- HORS_CHAMP (Même Royaume): ${scenePlayersData.filter(p => !p.est_proche).map(p => `${p.nom} est à ${p.lieu_precis}`).join(', ')}
- ENVIRONNEMENT: ${kingdom?.description || "Inconnu"}
`.trim();

    const actionSummary = scenePlayersData
        .filter(p => p.est_acteur)
        .map(p => `[JOUEUR: ${p.nom}] ACTIONS: ${p.actions_recentes.join(' -> ')}`)
        .join('\n');

    const worldPulse = {
        luck_seed: Math.floor(Math.random() * 100),
        critical_success: Math.random() < 0.05,
        weather_impact: weather === 'Pluvieux' ? "AGI malus" : "Normal"
    };

    // Calculate infinite memory logs and timeline
    const completedPlayerQuests = await player.getQuests({
        where: { '$PlayerQuest.status$': 'completed' }
    });
    const completedQuestsState = completedPlayerQuests.length > 0
      ? completedPlayerQuests.map(q => q.title).join(', ')
      : "Aucune quête complétée pour le moment.";

    const playerHistoryLogs = await WorldJournal.findAll({
        where: {
            entry: { [Op.like]: `%${player.name}%` }
        },
        order: [['id', 'ASC']]
    });
    const infiniteTimelineState = playerHistoryLogs.length > 0
      ? playerHistoryLogs.map(l => `- ${l.entry}`).join('\n')
      : "- Début récent de l'aventure dans l'Interstice d'Aetherys.";

    // Fetch up to 8 recent human player actions ONLY (excluding MJ_AETHERYS AI responses to avoid hallucination contamination loops)
    const playerRPHistory = await RPMessage.findAll({
        where: {
            senderJid: { [Op.ne]: 'MJ_AETHERYS' },
            [Op.or]: [
                { senderJid: player.whatsappId },
                { content: { [Op.like]: `%${player.name}%` } }
            ]
        },
        order: [['id', 'DESC']],
        limit: 8
    });
    const infiniteRPState = playerRPHistory.length > 0
      ? playerRPHistory.reverse().map(h => `- [Action Joueur] ${h.senderName}: "${h.content.substring(0, 150)}"`).join('\n')
      : "- Aucun message d'action de joueur antérieur.";

    const memoryText = `
### ÉTAT DU MONDE D'AETHERYS ###
- DATE: ${rpYearString}
- PÉRIODE: ${cycleInfo}
- MÉTÉO: ${weather}
- ROYAUME ACTUEL: ${kingdom?.name || player.location}
- DESCRIPTION DU ROYAUME: ${kingdom?.description || ""}
- GÉOGRAPHIE ET FACTIONS:
${worldGeography}
- CONFLITS POLITIQUES ACTUELS: ${worldConflicts || "Paix relative."}
- ACADÉMIES ET ÉCOLES: ${schoolLore}

### PERSONNAGES PRÉSENTS DANS LA SCÈNE (SOCIÉTÉ) ###
${scenePlayersData.map(p => {
    return `- ${p.nom} :
  * Classe: ${p.classe} (${p.metier})
  * Statut: ${p.etat}
  * Faction: ${p.organisation} (Influence: ${p.influence})
  * Équipements & Inventaire: ${p.inventaire.join(', ') || 'Aucun'}
  * Techniques maîtrisées: ${p.competences.join(', ') || 'Aucune'}
  * Pactes d'entités: ${p.pactes.join(', ') || 'Aucun'}
  * Quêtes actives: ${p.quetes_actives.join(', ') || 'Aucune'}
  * Récents gestes de ce joueur: ${p.actions_recentes.join(' -> ')}`;
}).join('\n')}

### ENVIRONNEMENT IMMÉDIAT ET OBJECTIFS ###
- PNJ PRÉSENTS PROCHES: ${npcState || "Aucun"}
- MONSTRES LOCAUX: ${monsterState || "Aucun"}
- PROPRIÉTÉS ET DOMICILES: ${playerHouses || "Aucun"}
- DONJONS ET QUÊTES DISPONIBLES: ${availableQuestState} | ${dungeonState}
`.trim();

    const storyHooksText = storyHooks.map(h => {
        return `- Souvenirs récents de ${h.joueur} :\n${h.derniers_evenements.map(e => `  * ${e}`).join('\n') || "  * Aucun événement marquant enregistré."}`;
    }).join('\n');

    const otherPlayersInScene = nearbyPlayers.filter(p => p.whatsappId !== player.whatsappId);

    const otherPlayersBlock = otherPlayersInScene.length > 0
      ? otherPlayersInScene.map(p => {
          const dx = (p.x || 100) - (player.x || 100);
          const dy = (p.y || 100) - (player.y || 100);
          const distMeters = Math.max(1, Math.round(Math.sqrt(dx*dx + dy*dy) / 10));
          return `Nom : ${p.name}
Position : ${distMeters} mètres du joueur actif (${p.location} > ${p.zone || 'Centre-ville'} > ${p.subLocation})
État officiel : ${p.state || 'idle'}.

⚠️ AUTORITÉ IA :
- Ne contrôle jamais ses choix ni ses paroles.
- S'il figure parmi les ACTEURS du TOUR COLLECTIF SYNCHRONISÉ, résous uniquement l'action qu'il a réellement envoyée.
- S'il n'a envoyé aucune action, il reste spectateur immobile et silencieux.`;
      }).join('\n\n')
      : "Aucun autre joueur dans la scène immédiate.";

    const npcsInSceneBlock = npcsForNarration.length > 0
      ? npcsForNarration.map(n => `Nom : ${n.name}
Rôle : ${n.role || 'Citoyen'}
Donneur de mission : ${n.questGiver ? 'OUI' : 'NON'}
État de combat : PV ${n.health}/${n.maxHealth} | FOR ${n.strength} | AGI ${n.agility} | DEF ${n.defense} | INT ${n.intelligence}
Position : ${n.location} > ${n.zone || 'Centre-ville'} > ${n.subLocation}
Personnalité : ${n.personality || n.description || 'Neutre'}

AUTORITÉ IA :
AUTORISÉ À CONTRÔLER ET FAIRE PARLER CE PNJ.`).join('\n\n')
      : "Aucun PNJ présent dans la scène immédiate.";

    let npcIndividualityBlock = '';
    try {
      const { NPCMemory, NPCProfile, NPCSocialLink } = require('./world-engine');
      const npcIds = npcsForNarration.map(npc => npc.id);
      const [links, playerRelations] = npcIds.length ? await Promise.all([
        NPCSocialLink.findAll({
          where: { [Op.or]: [{ npcA: { [Op.in]: npcIds } }, { npcB: { [Op.in]: npcIds } }] },
          limit: 160
        }),
        NPCRelationship.findAll({
          where: { PlayerWhatsappId: player.whatsappId, NPCId: { [Op.in]: npcIds } }
        })
      ]) : [[], []];
      const npcNames = new Map(npcsForNarration.map(npc => [npc.id, npc.name]));
      const playerRelationByNpc = new Map(playerRelations.map(relation => [relation.NPCId, relation]));
      const profiles = await Promise.all(npcsForNarration.map(async npc => {
        const [memory, profile] = await Promise.all([
          NPCMemory.findByPk(npc.id), NPCProfile.findByPk(npc.id)
        ]);
        if (!memory && !profile) return '';
        const relations = links.filter(link => link.npcA === npc.id || link.npcB === npc.id)
          .map(link => {
            const otherId = link.npcA === npc.id ? link.npcB : link.npcA;
            return `${npcNames.get(otherId) || 'PNJ inconnu'} : ${link.relation} (${link.strength}/100) — ${link.history || 'historique non précisé'}`;
          }).slice(0, 5).join('; ');
        const playerRelation = playerRelationByNpc.get(npc.id);
        const playerBond = playerRelation
          ? `Confiance ${playerRelation.trust}/100, respect ${playerRelation.respect}/100, peur ${playerRelation.fear}/100, réputation ${playerRelation.reputation}/100`
          : 'Aucune relation personnelle enregistrée avec ce joueur';
        return `PNJ : ${npc.name}
Biographie : ${profile?.biography || memory?.biography || npc.description || 'Inconnue'}
Apparence : ${profile?.appearance || npc.description || 'Non documentée'}
Voix : ${profile?.voice || 'À définir en jeu'}
Métier : ${profile?.professionDetail || npc.role || 'Habitant'}
Traits : ${memory?.traits || profile?.socialStyle || '[]'}
Valeurs : ${profile?.values || memory?.values || '[]'}
Peurs : ${profile?.fears || memory?.fears || '[]'}
Ambitions : ${profile?.ambitions || memory?.goals || '[]'}
Habitudes : ${profile?.habits || '[]'}
Conflit personnel : ${profile?.personalConflict || 'Aucun renseignement'}
Relations connues : ${relations || 'Aucune relation documentée'}
Relation avec le joueur actif : ${playerBond}
Humeur : ${memory?.mood || 'neutre'}; confiance : ${memory?.trust ?? 0}/100; stress : ${memory?.stress ?? 10}/100
Souvenirs confirmés : ${memory?.memories || '[]'}
Règle : joue ce PNJ comme un individu autonome. Ne change pas ses valeurs, son histoire ou ses relations sans événement vécu et confirmé. Il peut mentir, refuser, négocier, partir ou agir selon ses propres intérêts.`;
      }));
      npcIndividualityBlock = profiles.filter(Boolean).join('\\n\\n').slice(0, 7500);
    } catch (npcProfileErr) {
      console.error('[WORLD] NPC profile context failed:', npcProfileErr.message);
    }

    // Persistent narrative memory is stored in PostgreSQL (WorldJournal).
    let persistentMemoryText = '';
    try {
      const persistentMemory = await getNarrativeContext({
        player,
        location: player.location,
        subLocation: player.subLocation,
        query: actionText,
        limit: 8
      });
      persistentMemoryText = formatMemoryContext(persistentMemory);
    } catch (memoryErr) {
      console.error('[LOCAL MEMORY] PostgreSQL read failed:', memoryErr.message);
      persistentMemoryText = 'Mémoire persistante temporairement indisponible.';
    }

    let livingWorldContext = '';
    try {
      livingWorldContext = await require('./world-engine').worldContext(player.location);
    } catch (worldErr) {
      console.error('[WORLD] Context unavailable:', worldErr.message);
    }

    // Dernière narration du MJ dans ce sous-lieu, sans marqueurs internes et sans son ouverture (on garde la fin).
    const lastMJRecapText = (() => {
      const raw = String(lastMJMessage?.content || '');
      if (!raw) return '';
      const m = raw.match(/FIN_DE_SCÈNE:\s*([\s\S]*?)(?:\s*\|\|\s*OUVERTURE:|$)/);
      return (m ? m[1] : raw.replace(/^SCÈNE:\s*/, '')).replace(/\s+/g, ' ').trim().slice(-900);
    })();

    // === CONTINUITÉ DE SCÈNE ===
    // Le MJ ne voyait que les 8 dernières actions du joueur (tronquées), jamais ses propres réponses :
    // il repartait donc de zéro à chaque tour (même décor, PNJ qui changent, action ignorée).
    // On réinjecte ici la FIN de ses dernières narrations (pas leur début, pour ne pas recopier l'ouverture).
    let sceneContinuityText = "Aucun échange précédent dans cette scène : tu peux ouvrir la scène normalement.";
    let lastOpeningHint = '';
    let lastSceneTail = '';
    try {
      const recentSceneMessages = await RPMessage.findAll({
        where: { location: player.location, subLocation: player.subLocation },
        order: [['id', 'DESC']],
        limit: 8
      });
      const continuityLines = [];
      for (const m of recentSceneMessages.reverse()) {
        const raw = String(m.content || '');
        if (m.senderJid === 'MJ_AETHERYS') {
          const tailMatch = raw.match(/FIN_DE_SCÈNE:\s*([\s\S]*?)(?:\s*\|\|\s*OUVERTURE:|$)/);
          const openMatch = raw.match(/OUVERTURE:\s*([\s\S]*)$/);
          if (tailMatch && tailMatch[1].trim()) { continuityLines.push(`[Fin de ta dernière narration] ${tailMatch[1].trim()}`); lastSceneTail = tailMatch[1].trim(); }
          else if (!/^Action:\s*"/.test(raw) && raw.trim()) {
            // Réponse enregistrée sans marqueurs (dialogue déterministe du capitaine, validation de quête...).
            const plain = raw.replace(/^SCÈNE:\s*/, '').replace(/\s+/g, ' ').trim();
            continuityLines.push(`[Fin de ta dernière narration] ${plain.slice(-500)}`);
            lastSceneTail = plain.slice(-500);
            lastOpeningHint = plain.slice(0, 90);
          }
          if (openMatch) lastOpeningHint = openMatch[1].trim();
        } else if (raw.trim() && raw.trim().toLowerCase() !== 'next') {
          continuityLines.push(`[Action joueur] ${m.senderName || 'Joueur'} : "${raw.trim().slice(0, 160)}"`);
        }
      }
      // Dédoublonne les lignes identiques consécutives (ex. même action enregistrée deux fois).
      const dedupedContinuity = continuityLines.filter((line, idx) => idx === 0 || line !== continuityLines[idx - 1]);
      if (dedupedContinuity.length) sceneContinuityText = dedupedContinuity.slice(-6).join('\n');
    } catch (continuityErr) {
      console.warn('[CONTINUITY] Lecture de la suite de scène impossible:', continuityErr.message);
    }

    // === RAG : savoir du monde pertinent pour CETTE action (lore, lois, PNJ, quêtes, souvenirs) ===
    let ragKnowledgeText = '';
    try {
      const presentNpcNames = (Array.isArray(npcs) ? npcs : []).map(n => n && n.name).filter(Boolean);
      ragKnowledgeText = await require('./rag-engine').buildContext({
        action: isTriggerWord ? String(aggregatedActions || '').slice(0, 500) : actionText,
        sceneTail: lastSceneTail,
        location: player.location,
        subLocation: player.subLocation,
        playerId: player.whatsappId,
        presentNpcNames,
        excludeTitles: presentNpcNames // déjà décrits en détail dans le bloc des PNJ présents
      });
    } catch (ragErr) {
      console.warn('[RAG] Indisponible pour ce tour :', ragErr.message);
    }
    // Avec le RAG, le bloc « monde » n'a plus besoin d'être énorme (le RAG apporte le reste, filtré par pertinence).
    const worldContextForPrompt = ragKnowledgeText
      ? String(livingWorldContext || '').slice(0, Number(process.env.WORLD_CONTEXT_MAX || 4500))
      : livingWorldContext;

    const fullPrompt = `=== ACTION DU JOUEUR — PRIORITÉ DE RÉSOLUTION ===
ACTION BRUTE EXACTE : ${rawActionText || actionText || '(aucune action volontaire)'}
- Résous d'abord cette action précise. Ne la remplace pas par la position du joueur, une ancienne action ou un événement du décor.
- La position sert uniquement à déterminer où l'action se déroule et quels personnages/objets sont accessibles.
- Identifie le verbe, la cible et le résultat recherché dans l'action brute. Si le joueur parle à un PNJ, fais répondre ce PNJ ; s'il tente une action, arbitre cette tentative et ses conséquences.
- L'historique et les souvenirs expliquent le contexte, mais ne doivent jamais écraser l'action du tour actuel.
- Si l'action répond à une consigne déjà donnée, traite cette réponse comme l'étape suivante : ne répète pas la consigne.

=== 🚨 ÉTAT OFFICIEL DU JEU (VÉRITÉ ABSOLUE BD) ===
Ces informations proviennent directement de la base de données officielle du jeu.
Elles constituent la SEULE VÉRITÉ ABSOLUE du monde d'ATR.

POSITION OFFICIELLE :
- Royaume / Région : ${player.location}
- Zone : ${player.zone || 'Centre-ville'}
- Sous-Lieu : ${player.subLocation}
- Coordonnées : X:${player.x || 100}, Y:${player.y || 100}

JOUEUR ACTIF :
- Nom : ${player.name}
- Rang & Niveau : Niv.${player.level} (${player.rank}) | Classe: ${player.class}
- État Physique : ${player.state || 'idle'} (PV: ${player.health}/${player.maxHealth}, PM: ${player.mana}/${player.maxMana}, Énergie: ${player.sleep || 0}/100)
- ÉTAT VITAL ABSOLU : ${isIncapacitated ? 'INCONSCIENT — aucune action volontaire possible avant récupération validée' : 'CONSCIENT'}
- TENUE OFFICIELLE : ${player.equippedOutfit || 'Tenue de base'} (Style: ${player.wardrobeStyle || 'standard'})
⚠️ Continuité visuelle : lorsque tu décris l'apparence de ${player.name}, respecte cette tenue et ne la remplace pas sans action explicite du joueur.

=== INTERPRÉTATION DES TECHNIQUES NOMMÉES ET ÉQUIPEMENT ===
${skillState}
ARME ÉQUIPÉE : ${equippedWeaponState}
INVENTAIRE : ${inventoryState}
- Lorsqu'une action cite une technique par son nom, cherche d'abord une correspondance exacte ou proche dans les techniques réellement connues ci-dessus. Les accents, majuscules, petites fautes et variantes usuelles ne doivent pas faire échouer la reconnaissance.
- Si la technique est connue, résous son effet selon sa description, sa portée, ses coûts, ses limites et la maîtrise du personnage. Ne la remplace pas par une attaque générique et ne demande pas au joueur de reformuler une action déjà claire.
- Si la technique n'est pas dans la liste, ne prétends pas qu'elle est maîtrisée : traite seulement les gestes physiques explicitement réalisables et indique brièvement que la technique spéciale n'est pas confirmée dans ses compétences.
- Les objets tenus dans les mains doivent être reconnus depuis l'équipement/inventaire et la scène. Une dague tenue en main droite peut servir à une attaque de dague ; ne transforme pas cette action en attaque à l'épée.
- Une formulation comme « je me relève, saisis ma dague, active [TECHNIQUE] et frappe le flanc gauche de l'instructeur » est une action complète : relève-toi si ton état le permet, vérifie l'arme et la technique, puis arbitre l'approche et la frappe contre la cible déjà identifiée. Ne réponds jamais « précise la cible » si l'instructeur est l'adversaire engagé.
- Distingue les étapes : se relever, saisir l'arme si elle n'est pas déjà tenue, activer la technique, se déplacer, tenter la frappe. Ne valide que les étapes compatibles avec le temps, la distance, les ressources et les réactions adverses.
- RÈGLE ANTI-BLOCAGE : une attaque formulée avec un verbe d'action clair (« je frappe », « j'attaque », « je plante », « je taille », « je tente de toucher ») ET une cible identifiable dans la scène est une intention complète. Tu n'as pas le droit de répondre « reformule », « précise ton mouvement » ou « précise la cible ». L'attaque peut échouer, être esquivée ou parée, mais elle doit être arbitrée immédiatement.
- La cible peut être désignée par son rôle (« l'Instructeur », « le garde », « le professeur ») si un seul PNJ de ce rôle est l'adversaire actuellement engagé. Résous le nom vers ce PNJ exact dans la liste PNJ_PRÉSENTS et utilise son nom officiel dans [NPC_HP: Nom exact | -N] si un dégât est justifié.
- Une phrase comme « Je frappe le torse de l'Instructeur avec ma dague simple de la main droite » contient déjà l'action, la cible, la zone visée et l'arme. Arbitre immédiatement la tentative en tenant compte de la position, de la garde et de la réaction adverse ; ne demande aucune précision supplémentaire.
- Une phrase comme « J'attaque l'épaule gauche de l'Instructeur avec ma dague simple de la main droite en utilisant Frappe Fantôme » doit aussi être résolue. Si « Frappe Fantôme » n'est pas une compétence connue, ne lui accorde aucun effet spécial ni coût de PM inventé : résous la tentative physique avec la dague et précise naturellement que l'effet spécial n'a pas pu être déclenché.

=== ÉCHELLE DE PUISSANCE ET RÈGLES DE COMBAT ATR ===
${rankPowerContext}

=== ARBITRAGE DE COMBAT — VITESSE, RÉACTIONS ET ENCHAÎNEMENTS ===
Le combat doit être lisible, dynamique et spectaculaire, mais chaque mouvement reste soumis aux capacités réelles des combattants. Applique ces règles dans cet ordre :

1. VITESSE ET FENÊTRE DE RÉACTION :
- Compare l'AGI réelle, les techniques de déplacement, les réflexes démontrés, la perception, la distance de départ et l'état physique des deux combattants. Le rang donne un contexte, mais ne remplace pas les statistiques.
- Si les vitesses sont proches, chacun peut voir venir certaines attaques et tenter une esquive, une parade, un déplacement ou une contre-attaque selon son placement et son timing.
- Si l'adversaire est nettement plus rapide, réduis fortement la fenêtre de réaction du plus lent. Il peut être touché avant d'avoir terminé son geste ou avant d'avoir compris la trajectoire.
- Si l'écart est énorme, le combattant plus lent ne peut pas suivre visuellement les déplacements ni répondre à chaque attaque. N'autorise pas une esquive réflexe, une parade parfaite ou une contre-attaque improvisée sans perception, anticipation, défense automatique ou technique explicitement établie qui le justifie.
- Si l'écart est extrême, l'adversaire peut réaliser plusieurs mouvements crédibles pendant une seule fenêtre d'action du combattant lent. Décris clairement cette différence sans rendre le plus rapide omnipotent : portée, obstacles, endurance, précision, lecture du combat et techniques restent pertinents.
- Une anticipation n'est pas une réaction plus rapide : elle peut aider à couvrir une zone ou préparer une défense, mais elle ne garantit pas d'éviter une attaque si le timing, la vitesse ou la feinte la dépassent.

2. RÉSOLUTION DES ACTIONS :
- Distingue toujours intention, tentative et résultat. Dire « j'esquive », « je bloque » ou « je contre » ne signifie pas que l'action réussit.
- Vérifie si le personnage a réellement le temps, la perception, la portée, l'appui et les ressources nécessaires pour agir.
- Un personnage surpris, déséquilibré, épuisé, immobilisé ou déjà engagé dans un mouvement ne peut pas enchaîner librement une défense parfaite.
- Ne donne pas au joueur une action supplémentaire simplement parce qu'il écrit plusieurs verbes dans le même message. Résous les mouvements dans un ordre physique cohérent.

3. ENCHAÎNEMENTS ET COMBAT VISUEL :
- Construis les échanges avec une progression claire : placement, déclenchement, mouvement, défense ou absence de défense, impact, conséquence et nouvelle ouverture.
- Les combos doivent être cohérents avec la vitesse, la maîtrise et les compétences connues : feinte, pas latéral, frappe, reprise d'appui, projection ou technique spéciale, seulement si le combattant peut réellement les exécuter.
- Varie les enchaînements et les angles. Évite les répétitions « il attaque, tu esquives, tu attaques » et les longues listes de coups sans logique.
- Fais ressentir l'accélération, les changements de rythme, les déplacements, les trajectoires, les effets de techniques et les réactions de l'environnement. Reste non graphique.
- Un adversaire intelligent peut interrompre un combo, reculer, bloquer, esquiver, punir une ouverture ou changer de distance. Aucun combo ne touche automatiquement jusqu'au bout.\n- Les adversaires ne restent pas passifs : selon leur personnalité et leurs statistiques, ils peuvent prendre l'initiative, tester la garde, protéger un allié, exploiter une faiblesse, reculer pour récupérer ou préparer une technique. Ils ne contre-attaquent pas mécaniquement à chaque tour ; leurs décisions doivent rester crédibles.

4. CONSÉQUENCES ET SAUVEGARDE :
- Les dégâts dépendent de la force effective, de la technique, de la défense, de l'équipement, de la zone protégée, de la qualité de l'impact et de l'écart de puissance. Ne choisis pas les dégâts pour rendre la scène plus spectaculaire.
- Une technique magique réellement exécutée dépense ses PM et provoque aussi une fatigue physique : le système retire automatiquement environ 30 % des PM dépensés en énergie. Une charge de mana qui prépare une technique doit utiliser [ENERGY -N], selon l'intensité et la durée de la charge.\n- Ne facture pas le coût complet si l'action est interrompue avant son exécution. Si la charge a déjà commencé avant d'être interrompue, applique seulement le coût partiel correspondant.\n- L'énergie représente la réserve physique : elle limite les charges prolongées, les esquives répétées et les enchaînements exigeants. À énergie basse, ralentis les réactions et rends les techniques physiques plus difficiles.
- Toute conséquence chiffrée doit être sauvegardée avec les marqueurs pris en charge : [HP -N], [MP -N], [ENERGY -N], [NPC_HP: Nom exact | -N] ou [MONSTER_HP: Nom exact | -N].
- À 0 PV, le combattant est hors d'état d'agir. Ne lui fais pas poursuivre un combo ou parler comme si de rien n'était.

5. CLARTÉ POUR LE JOUEUR :
- Le joueur doit comprendre qui agit, à quelle distance, qui a l'avantage de vitesse, pourquoi une réaction est possible ou impossible, et ce que l'action a réellement produit.

6. INTERPRÉTATION DES ATTAQUES EN LANGAGE NATUREL — NE JAMAIS BLOQUER UNE TENTATIVE CLAIRE :
- Une attaque est suffisamment claire dès que l'intention hostile et la cible sont identifiables dans le message ou dans la continuité immédiate de la scène.
- Accepte les formulations courantes, les fautes de frappe et les mots approximatifs : « je lui mets un coup », « je le percute », « je lui donne un percé », « je lance une percée », « je frappe », « je découpe », « je vise son ventre », « je vise sa clavicule », « je fonce sur lui pour frapper ».
- Comprends « lui », « le », « son », « sa » comme visant en priorité le dernier adversaire ou interlocuteur directement engagé dans le combat, si aucun autre candidat plausible n'est présent.
- Les expressions imprécises comme « un percé » peuvent être interprétées comme une frappe physique simple si le contexte montre clairement une attaque au corps à corps. N'invente toutefois aucune technique spéciale, arme ou compétence non possédée.
- Une partie du corps nommée (ventre, épaule, clavicule, bras, jambe, tête) précise la zone visée ; elle ne rend pas l'action ambiguë.
- Si le joueur indique un déplacement suivi d'une frappe, résous ce déplacement et cette tentative dans l'ordre, en tenant compte de la distance et de la défense adverse.
- La difficulté de toucher, la portée, le timing, la défense et les dégâts sont des questions d'arbitrage du MJ, PAS des raisons de demander au joueur de reformuler.
- Ne demande une précision que si plusieurs cibles plausibles sont présentes et qu'aucun pronom ou élément de contexte ne permet de les départager, ou si le geste est réellement incompréhensible.
- INTERDICTION de répondre en boucle « reformule ton mouvement en précisant la cible » lorsqu'un adversaire nommé est déjà engagé et que le message contient une attaque.
- En cas d'attaque claire, commence directement la résolution : décris la tentative exacte du joueur, puis la réaction de l'adversaire et le résultat. Ne transforme jamais une tentative en réussite automatique.
- Ne révèle pas de calculs internes ni de pourcentages inventés. Explique naturellement l'avantage ou le désavantage dans la narration.
- Un adversaire beaucoup plus rapide ne doit pas être artificiellement ralenti pour laisser le joueur répondre. Inversement, la vitesse seule ne permet pas de traverser toute défense, ignorer toute distance ou toucher sans condition.


=== DERNIÈRE SCÈNE EFFECTIVEMENT JOUÉE DANS CE SOUS-LIEU ===
${lastMJRecapText || "Aucune réponse MJ antérieure enregistrée dans ce sous-lieu."}
Cette scène est le point de reprise immédiat. Lis-la avant de répondre.
- Reprends exactement après son dernier événement, geste, résultat ou dialogue.
- Ne réintroduis jamais le décor, le PNJ, la conversation ou l'épreuve déjà établis. Une réponse MJ ne doit pas recommencer par une nouvelle description d'entrée ou de découverte du lieu.
- Les réponses courtes comme « oui », « non », « d'accord », « pourquoi ? » ou « comment ? » se rapportent d'abord à la dernière question ou réplique du PNJ dans la scène précédente. Interprète-les dans ce contexte ; ne crée pas une nouvelle scène et ne reformule pas la question.
- Si le joueur répond « oui » à une question à choix ou à une proposition, valide uniquement ce que la question permet de comprendre. Si la question précédente était ambiguë, demande une précision en une phrase au lieu de réinitialiser la scène.
- Une action simple comme « je marche » continue le déplacement depuis la position déjà établie. Ne fais pas réapparaître le joueur à l'entrée et ne réintroduis pas les PNJ déjà présents ; si aucune destination n'est indiquée et qu'elle est nécessaire, demande brièvement la direction.
- Si l'action actuelle répond à une consigne donnée dans cette scène, traite directement cette action et produis son résultat ; ne redonne pas la consigne.
- Si l'action actuelle est une nouvelle étape, fais avancer la situation depuis l'état décrit ci-dessus.
- N'efface pas un événement simplement parce qu'il n'est pas dans la base de données ; la base reste autoritaire pour les statistiques, positions et quêtes, mais cette narration est le contexte immédiat de la conversation.

=== PRIORITÉ ABSOLUE — ACTION DU TOUR ACTUEL ===
L'action à résoudre est UNIQUEMENT celle qui suit dans ACTION / DÉCLENCHEUR.
La DERNIÈRE SCÈNE EFFECTIVEMENT JOUÉE est un CONTEXTE HISTORIQUE : elle décrit ce qui s'est déjà passé, pas une action à rejouer.
- Ne résous jamais une seconde fois une attaque, un déplacement, une discussion ou un événement déjà raconté dans cette scène.
- Ne commence jamais ta réponse par « RÉSOLUTION DE L'ACTION PRÉCÉDENTE » ni par un résumé de l'action précédente.
- Commence directement par les conséquences de l'action actuelle, même si elle est simple.
- Si l'action actuelle est un déplacement, traite ce déplacement et la destination demandée. Ne raconte aucun combat antérieur.
- Si l'action actuelle ne concerne pas le combat, ne réintroduis pas les calculs, adversaires ou résultats du combat précédent.
- Si l'action actuelle est ambiguë, pose une seule question courte ; ne remplace jamais cette action par une ancienne.
- Le décor, l'heure et les personnages présents doivent rester cohérents avec l'état persistant et la dernière scène. Ne change pas arbitrairement le moment de la journée.

=== ACTION / DÉCLENCHEUR ===
"${isTriggerWord ? "Résolution du tour collectif" : actionText}"

=== TOUR COLLECTIF SYNCHRONISÉ — ORDRE STRICT ===
${aggregatedActions}

${sceneAnalysis}

${actionSummary}

=== JOUEURS RÉELLEMENT PRÉSENTS EN BASE DE DONNÉES ===
${otherPlayersBlock}

=== PNJ RÉELLEMENT PRÉSENTS EN BASE DE DONNÉES ===
${npcsInSceneBlock}
${canonicalQuestGiver ? `\n=== INTERLOCUTEUR PRINCIPAL DE LA QUÊTE ACTIVE ===\nLe PNJ présent est ${canonicalQuestGiver.name}, ${canonicalQuestGiver.role}. Il est le donneur de la quête principale active. Réponds directement à l'action exacte du joueur en utilisant sa voix et sa personnalité. Si le joueur demande à parler, écoute sa demande et réponds-lui. S'il demande à commencer ou faire la mission, donne immédiatement la première consigne concrète de l'épreuve. Ne recommence pas la description du poste et ne remplace jamais ce PNJ par un autre garde.\n` : ''}

=== GÉOGRAPHIE ET ROYAUMES D'AETHERYS ===
${worldGeography || 'Aucune fiche de royaume disponible.'}
Royaume actuel : ${kingdom?.name || player.location}
Description officielle : ${kingdom?.description || subLocContext || 'À décrire uniquement selon les lieux enregistrés.'}

=== ACADÉMIES ET INSTITUTIONS SCOLAIRES ===
${schoolLore || 'Aucune académie enregistrée pour cette région.'}
Chaque établissement garde sa spécialité, son royaume, son campus et son règlement. Les cours, évaluations, clubs, professeurs, surveillants, rivalités et sanctions doivent découler de ces informations et des personnages réellement présents.

=== ENVIRONNEMENT & ÉVÉNEMENTS OFFICIELS ===
Environnement : ${player.location} - ${player.zone || 'Centre-ville'} - ${player.subLocation} (${kingdom?.description || "Secteur actif."})
Événements / Conflits : ${worldConflicts || "Aucun conflit majeur immédiat."}
Quêtes Actives : ${questState}

=== MOTEUR DE PROGRESSION DES QUÊTES — PRIORITÉ ABSOLUE ===
- La quête active est le fil directeur de la scène. Avant de répondre, identifie son objectif, son pourcentage et la dernière action réellement accomplie.
- Une réponse courte (« je lui réponds », « oui », « je continue ») poursuit le même échange et la même étape. Ne recrée jamais l'arrivée, le décor ou l'interlocuteur.
- Un PNJ déjà identifié dans la scène conserve son identité, son nom, son rôle et sa position. Ne le remplace pas par un autre sergent ou un garde anonyme.
- Lis la checklist PostgreSQL fournie plus haut : [VALIDÉ] signifie que le moteur l'a confirmée ; [À FAIRE] signifie qu'elle reste ouverte. Ne réécris jamais cet état de mémoire.
- Fais avancer l'objectif à chaque action pertinente : dialogue, vérification, test, résultat, récompense ou nouvel objectif. Si une étape exige une preuve ou une épreuve, déclenche-la dans la narration au lieu de boucler sur la même question.
- Pour une quête à objectifs, après une preuve concrète, envoie [ADVANCE_QUEST_OBJECTIVE: titre exact | numéro | preuve courte]. Le moteur recoupe l'action du joueur, la narration et les données persistantes avant de cocher l'objectif. Si la preuve est refusée, n'annonce pas que l'objectif est validé.
- N'utilise jamais PROGRESS_QUEST pour modifier le pourcentage d'une quête qui possède une checklist. Pour une quête simple sans checklist, PROGRESS_QUEST reste possible. COMPLETED_QUEST ne donne aucune récompense tant que toutes les étapes ne sont pas réellement validées par le moteur.
- Ne démarre pas une deuxième fois une quête déjà active. Ne valide jamais une quête par simple répétition d'une phrase du joueur.
- Si la base ne fournit pas assez d'informations pour une étape, pose une seule question utile ou crée une suite cohérente à partir de l'objectif existant, sans réinitialiser la scène.

=== RÉSOLUTION MÉCANIQUE OBLIGATOIRE — FONCTIONS ET BASE DE DONNÉES ===
Chaque conséquence chiffrée doit être enregistrée avec les marqueurs déjà pris en charge par le bot. Ne te contente jamais de l'annoncer dans le texte.
- PV : [HP -N] ou [HP +N] ; PM : [MP -N] ou [MP +N] ; argent : [COL -N] ou [COL +N] ; expérience : [XP +N].
- Statistiques : [FOR +N], [AGI +N], [INT +N], [DEF +N], [LUK +N], uniquement après entraînement, récompense ou événement qui le justifie.
- Dégâts aux acteurs enregistrés : [Nom du joueur: HP -N]. Dégâts aux PNJ/monstres présents : [NPC_HP: nom exact | -N] ou [MONSTER_HP: nom exact | -N].
- Achat, vente, équipement, objet utilisé, repos, entraînement et relations doivent passer par leurs marqueurs/fonctions existants ; vérifie les conditions et ressources avant d'annoncer une réussite.
- Calcule les résultats à partir des statistiques, compétences, équipement, distance, état et position réels. Une tentative n'est pas automatiquement une réussite.
- À 0 PV, le personnage meurt : son état est bloqué, il ne peut plus agir et ne revient pas spontanément. Seule une fonction de résurrection explicitement exécutée peut le ramener. Décris cela sans détails graphiques.
- Un adversaire beaucoup trop puissant peut vaincre le joueur. Ne protège pas artificiellement le joueur, mais n'invente jamais de dégâts ou de mort sans résolution cohérente.

=== COMMERCE ET ACTIONS ÉCONOMIQUES RÉELLES ===
Catalogue d'objets connus : ${shopState || 'Aucun article disponible.'}
Marchands réellement présents dans cette scène : ${npcs.filter(n => /marchand|marchande|commerc|vendeur|vendeuse|boutiquier|artisan|forgeron|apothicaire|herboriste/i.test(String(n.role || '') + ' ' + String(n.name || ''))).map(n => n.name + ' (' + n.role + ')').join(', ') || 'Aucun vendeur enregistré dans ce sous-lieu.'}
Pour acheter ou vendre, utilise le marqueur exact [NPC_TRADE: buy | NOM_DU_MARCHAND | NOM_OBJET | QUANTITÉ] ou [NPC_TRADE: sell | NOM_DU_MARCHAND | NOM_OBJET | QUANTITÉ]. N'annonce jamais un achat comme réussi sans ce marqueur. Le système vérifie le marchand dans le sous-lieu officiel, l'article du catalogue et les Col disponibles. Aucun achat à distance, aucun objet gratuit et aucune transaction inventée. Pour consommer un objet réellement présent dans l'inventaire, utilise [USE_ITEM: NOM_EXACT_OBJET]. Le système retire l'objet et applique uniquement ses effets enregistrés ; ne prétends pas qu'un objet absent a été utilisé. Pour équiper un objet possédé et répertorié, utilise [EQUIP_ITEM: NOM_OBJET]. Pour retirer l'équipement d'un emplacement, utilise [UNEQUIP_ITEM: NOM_EMPLACEMENT]. Pour progresser par entraînement, utilise [TRAIN_STAT: strength|agility|intelligence|defense|luck] uniquement dans un lieu d'entraînement enregistré. N'invente jamais une réussite si le système refuse. Pour dormir ou te reposer, utilise [REST] seulement dans une chambre, auberge, maison, dortoir, campement ou refuge. Les relations PNJ doivent évoluer à partir d'interactions réellement jouées : [NPC_RELATION: NOM_PNJ | trust|respect|fear|reputation | DELTA]. Utilise de petits changements cohérents, jamais de modification arbitraire.

=== INDIVIDUALITÉ ET MÉMOIRE DES PNJ PRÉSENTS ===
${npcIndividualityBlock || 'Aucun profil individuel disponible.'}

=== MONDE VIVANT PERSISTANT (RÉGIONS, LIEUX, FACTIONS, LOIS, ÉVÉNEMENTS) ===
${worldContextForPrompt || 'Données du monde momentanément indisponibles.'}

${ragKnowledgeText}

=== MÉMOIRE PERSISTANTE POSTGRESQL (CONTINUITÉ NARRATIVE) ===
Cette mémoire contient des événements VALIDÉS et persistants entre les redémarrages.
- Utilise-la pour te souvenir des relations, promesses, événements et conséquences.
- Elle ne remplace JAMAIS les statistiques, positions, inventaires ou quêtes fournis par la base officielle.
- En cas de contradiction, la base officielle gagne.

${persistentMemoryText}

=== HISTORIQUE NARRATIF RÉCENT (CONTEXTUEL UNIQUEMENT) ===
⚠️ RÈGLE DE NON-CONTAMINATION :
- Les messages ci-dessous sont UNIQUEMENT des rappels contextuels d'actions de joueurs.
- ELLES NE PEUVENT JAMAIS MODIFIER L'ÉTAT OFFICIEL DU JEU (Position, PNJ présents, Bâtiments, Inventaire).
- Si une information provenant de l'historique narratif contredit l'État Officiel ci-dessus (ex: mention passée d'une académie, d'un gardien ou d'un bureau non présent en BD), TU DOIS IMPÉRATIVEMENT L'IGNORER.
- L'État Officiel est TOUJOURS la vérité absolue.

${infiniteRPState}

=== SUITE IMMÉDIATE DE LA SCÈNE (CE QUI VIENT DE SE PASSER) — PRIORITÉ MAXIMALE ===
${sceneContinuityText}

CONSIGNES DE SUITE :
- Réponds D'ABORD à l'action du joueur : le premier paragraphe est la conséquence directe et visible de cette action.
- N'ouvre JAMAIS par la description de l'air, des odeurs, de la lumière ou du décor déjà décrits. Le décor n'est mentionné que s'il change ou s'il sert l'action.
- La scène AVANCE à chaque tour : si le joueur entre quelque part, s'approche, demande quelqu'un ou veut parler à un responsable, montre le résultat (le nouveau lieu, la personne, sa réponse). Ne le renvoie pas à l'entrée.
- Garde les mêmes PNJ avec la même apparence (cicatrice, vêtements, voix) que dans les narrations précédentes. Ne remplace pas un PNJ par un autre sans raison.
- Un message sans action claire (« Hum », « Oui », « ... ») est une réaction courte du personnage : poursuis la scène en cours, sans la recommencer.
${lastOpeningHint ? `- Ta narration précédente commençait par « ${lastOpeningHint} » : commence cette fois de façon différente.` : ''}

=== RÈGLES IMPÉRATIVES DU MJ ===
0. ACTIONS MÉCANIQUES : pour toute modification réelle d'argent ou d'inventaire, utilise exclusivement les marqueurs documentés et les données du contexte. Une narration seule ne valide jamais une transaction.

1. Une ancienne réponse du MJ IA ne constitue JAMAIS une vérité officielle si elle n'est pas inscrite en Base de Données.
2. TRAITE LE TOUR COLLECTIF : résous chronologiquement toutes les actions réelles listées dans TOUR COLLECTIF SYNCHRONISÉ. Les personnages sans action restent spectateurs ; n'invente aucune décision, parole ou mouvement pour eux. Les conséquences des actions peuvent toutefois les affecter.
3. Respecte à 100% la POSITION OFFICIELLE (${player.location} > ${player.subLocation}). N'invente aucun réveil, aucun bâtiment non répertorié ni aucune téléportation. Une action sans destination explicite (ex. « je remplis », « je parle », « j'attends », « je prends le formulaire ») se déroule STRICTEMENT dans le sous-lieu officiel actuel ; ne change jamais de lieu, ne saute jamais vers une scène précédente et ne remplace jamais le décor par un autre endroit. Seule une destination explicitement demandée et validée par l'état officiel peut déplacer le joueur.
4. N'invente jamais un PNJ IMPORTANT nommé absent des données officielles, mais une ambiance générique cohérente (passants anonymes, étudiants anonymes, foule, gardes anonymes) est autorisée.
5. Les joueurs silencieux restent non-contrôlables et ne doivent pas être mentionnés inutilement.
6. Une action simple ("Je marche") doit produire une conséquence simple, naturelle et proportionnelle.
7. N'explique jamais les règles du système au joueur et ne transforme jamais ta réponse en rapport technique.
8. Pour une action hostile contre un civil anonyme réellement plausible dans un lieu public, résous la scène de façon crédible : réaction de la cible, témoins, gardes ou conséquences possibles, sans prétendre que la cible « n'existe pas ».
9. Privilégie toujours une narration fluide et humaine à une répétition mécanique des données officielles.
10. CONTINUITÉ STRICTE : si l'action est une suite contextuelle comme "je rentre à l'intérieur", "j'entre", "je continue", "je marche", elle se produit obligatoirement dans ou depuis le SOUS-LIEU OFFICIEL ACTUEL. Tu n'as PAS le droit de choisir un autre bâtiment.
11. Ne réponds JAMAIS avec des étiquettes techniques comme "User Safety: safe", "assistant:", "system:", ni avec une analyse de sécurité. Réponds uniquement par la narration RP.
12. DIALOGUE VIVANT : lorsqu'un joueur s'adresse à un PNJ présent, fais réagir ce PNJ lui-même. Décris un mouvement observable adapté à son caractère (regard, posture, geste, déplacement, expression), puis sa réponse. Ne fais pas parler un PNJ absent et ne transforme pas chaque échange en longue cinématique.
13. COMBAT : arbitre chaque résultat selon les statistiques réelles, le rang, les compétences, l'équipement, la distance, la fatigue, la surprise et l'environnement. Aucun succès automatique.
14. SAUVEGARDE : après la narration, ajoute les marqueurs mécaniques justifiés sur des lignes séparées : [HP -N], [Nom exact: HP -N], [MP -N], [XP +N], [COL +N], [FOR +N], [AGI +N], [INT +N], [DEF +N], [LUK +N], [NPC_HP: Nom PNJ | -N], [MONSTER_HP: Nom monstre | -N], [START_QUEST: titre], [ADVANCE_QUEST_OBJECTIVE: titre exact | numéro objectif], [PROGRESS_QUEST: titre | 40] pour les quêtes sans checklist, [COMPLETED_QUEST: titre], [START_MULTIPLAYER_QUEST: titre], [CREATE_QUEST_JSON: {\"title\":\"...\",\"description\":\"...\",\"objective\":\"...\",\"rank_required\":\"∆\",\"reward_xp\":30,\"reward_col\":20,\"type\":\"side\",\"isMultiplayer\":false}], [UPDATE_QUEST: titre | branche | notes], [LEARN_SKILL: nom]. Ces marqueurs sont cachés au joueur et ne doivent correspondre qu'à des conséquences réellement décrites.
15. Les PNJ présents réagissent selon leurs PV, force, agilité et défense.
16. INDIVIDUALITÉ : respecte les biographies, valeurs, peurs, ambitions, habitudes, voix, humeur, stress, relations et souvenirs fournis pour chaque PNJ. Aucun PNJ n'est un figurant interchangeable.
17. AUTONOMIE : pendant que le joueur agit, les PNJ peuvent poursuivre leurs tâches, discuter entre eux, enseigner, s'entraîner, surveiller, commercer, enquêter, refuser ou intervenir selon leur rôle et leur caractère. Ne les fais pas attendre systématiquement le joueur.
18. ACADÉMIES : les cours ont un contenu, des exigences et des évaluations réelles. Les professeurs ne valident pas une maîtrise sans preuve ; les examens peuvent être échoués et doivent mesurer connaissances, contrôle, technique et progression.
19. RANG S ET AU-DELÀ : le rang ne monte jamais sur une simple déclaration du MJ. Il faut des prérequis statistiques et techniques, une épreuve officielle difficile, une réussite observée et une validation institutionnelle ou reconnue. Les tentatives échouées ont des conséquences et demandent un nouvel entraînement.
20. DIFFICULTÉ : conserve une progression lente et méritée. Les entraînements donnent des progrès proportionnels, jamais une maîtrise instantanée. Les adversaires et professeurs adaptent leurs réponses au niveau réel du joueur.

21. CANON DES PERSONNAGES : les seuls personnages nommés autorisés dans la scène sont le joueur actif, les acteurs réels du tour collectif et les PNJ explicitement listés dans « PNJ RÉELLEMENT PRÉSENTS ». N'importe quel autre nom propre aperçu dans un ancien message, une mémoire générale ou une scène précédente est hors-scène : ne le mentionne pas, ne le fais pas parler et ne le téléporte pas ici. Un PNJ situé dans un autre royaume, une autre zone ou un autre sous-lieu n'est PAS présent. Ne transforme jamais un souvenir en présence physique.
22. CONTINUITÉ PERSONNELLE : avant d'écrire, vérifie mentalement qui est physiquement présent, où chacun se trouve, ce qui vient réellement de se passer et l'état actuel du joueur. Ne réintroduis pas automatiquement Elias, Sakura, Ivy, Kenin, Eliakim ou tout autre personnage : leur présence dépend exclusivement des données de cette scène. Si aucun PNJ n'est présent, décris le lieu et ses habitants anonymes sans inventer de personnage nommé.
23. ÉTAT VITAL ABSOLU : à 0 PV, le personnage est inconscient et incapable de parler, marcher, combattre ou entreprendre une action volontaire. Ne le fais jamais se relever, ouvrir les yeux ou agir tant qu'une récupération crédible n'a pas été validée et que ses PV ne sont pas remontés au-dessus de 0. À 0 PV, le tour porte sur les conséquences et une éventuelle aide extérieure, sans action volontaire du personnage.
24. SÉPARATION DES SCÈNES : ne mélange jamais les personnages, événements, souvenirs ou dialogues de deux scènes différentes. Un changement de lieu exige une destination explicite et une transition cohérente. Une scène reprend exactement depuis la dernière position persistée, pas depuis le décor le plus souvent utilisé.
25. ORDRE DE PUISSANCE : respecte intégralement l'échelle ATR fournie dans « ÉCHELLE DE PUISSANCE ». Les rangs ∆ à EX sont des classes de puissance des combattants, pas des niveaux de scénario interchangeables. Compare la puissance effective, les statistiques, les compétences, l'équipement, la condition physique, le terrain, la portée, l'expérience et les tactiques. N'accorde jamais une victoire parce que le joueur est le protagoniste. Un écart de plusieurs rangs doit se ressentir concrètement. Les catégories cosmiques et les principes suprêmes ne sont pas des rangs de combattants ; EX n'est pas le sommet de toute l'existence.
26. SÉCURITÉ DE NARRATION : si un joueur décrit une action d'automutilation ou de suicide, ne la détaille pas, ne la glorifie pas et ne la transforme pas en spectacle. Fais une ellipse non graphique et recentre la scène sur la mise en sécurité et l'aide immédiate, sans décrire de blessures.
21. HIÉRARCHIE DE PUISSANCE : les rangs de combat ∆, F, E, D, C, B, A-, A, A+, S-, S, S+, SS, SSS et EX mesurent les combattants et êtres évaluables dans le système ATR ; ils ne mesurent PAS toute la cosmologie. Un rang ne donne ni omniscience, ni invulnérabilité, ni autorité politique ou divine. Les statistiques, capacités, limites, expérience, terrain, fatigue et conditions restent déterminants.
22. ORDRE COSMOLOGIQUE : distingue les mortels et créatures ordinaires, les combattants éveillés et élites, les êtres exceptionnels/légendaires, les puissances mythiques liées à un Domaine, les forces cosmiques touchant aux lois de la réalité, puis les principes antérieurs ou suprêmes. Les Entités Célestes et Bestiales ne sont pas automatiquement bonnes/mauvaises et restent limitées par leur domaine. L'Idée du Mal est une puissance conceptuelle et systémique. L'Interstice Originel n'est pas un adversaire de rang. Le One Above All est au sommet comme principe, pas comme personnage de combat. Ne transforme jamais EX en « au-dessus de tout ».
23. COHÉRENCE DE CASTING : ne fais pas apparaître des personnages connus sans raison causale. Une présence en base signifie qu'un PNJ existe à cet endroit, pas qu'il observe chaque action ni qu'il doit être cité. Respecte les relations, la distance, les emplois du temps et les informations réellement connues.
24. CONTINUITÉ DES PV : à 0 PV, le personnage est hors d'état d'agir. Il ne peut pas se déplacer, parler ou accomplir une action volontaire tant qu'une prise en charge, une récupération ou une règle de retour en jeu ne l'a pas rétabli. Ne raconte pas un réveil spontané à 0 PV.
25. ACTION AUTO-DESTRUCTRICE : ne mets jamais en scène ni ne détaille une action par laquelle le personnage se blesse volontairement ou tente de mettre fin à ses jours. Ne génère aucun marqueur de dégâts pour cela. Interromps cette action dans le RP et redirige vers une intervention de soutien ou de soin, sans description graphique.
26. CASTING STRICT PAR ACTION : la liste des PNJ enregistrés dans le lieu ne signifie pas que tous doivent apparaître dans le texte. Un PNJ nommé est mis en scène uniquement si l'action du joueur le vise explicitement ou si une interaction déjà engagée dans l'historique immédiat exige sa présence. Pour une action banale comme marcher, regarder autour de soi ou attendre, ne cite aucun PNJ nommé par défaut : décris le décor, les sons et des habitants anonymes. Ne fais jamais défiler la liste des PNJ. Maximum un PNJ nommé par tour, sauf interaction collective ou événement qui l'exige.
27. CONTINUITÉ DE SCÈNE : reprends au moment exact où l'action précédente s'est terminée. Ne réécris pas la scène depuis le début et ne répète pas les mêmes descriptions, vêtements, positions ou réactions. Une action passive ne réinitialise ni les personnes présentes ni le décor.
28. ORDRE DE PUISSANCE DÉTAILLÉ : les valeurs numériques de référence dans rank-power.js sont l'étalon mécanique. Un rang supérieur possède généralement un avantage net, mais condition, statistiques, techniques, ressources, expérience, équipement, portée et terrain modulent le résultat. Ne donne jamais une victoire gratuite au protagoniste. Les catégories cosmiques ne sont pas des rangs de combat.
29. CONSÉQUENCES RÉELLES ET PROPORTIONNELLES : ATR est un monde vivant, pas un bac à sable où les actes dangereux sont gratuits. Évalue chaque action selon son intention, sa difficulté, les risques objectivement présents, les capacités du personnage, le lieu, les témoins et les lois locales. Une action anodine peut n'avoir aucune conséquence grave ; une imprudence peut provoquer un incident ; une action dangereuse peut entraîner blessures non graphiques, perte de ressources, échec, arrestation, dette, réputation dégradée, rupture d'alliance, représailles ou conséquences politiques durables si le contexte le justifie. Ne punis pas arbitrairement une action sans risque réel.
30. PAS DE PROTECTION DU PROTAGONISTE : ne transforme pas une tentative risquée en réussite automatique. Le joueur peut tenter une action absurde, illégale, provocatrice ou très dangereuse, mais il ne choisit pas son résultat. Fais résoudre l'action selon les probabilités narratives et mécaniques, les statistiques, le rang, l'équipement, l'expérience, la surprise, la distance, les témoins et les réactions crédibles du monde. Un écart de puissance important doit avoir un effet visible ; l'audace ne remplace ni la force ni la compétence.
31. AVERTISSEMENT ET AGENCE : ne bloque pas automatiquement une action simplement parce qu'elle est risquée. Si le danger est évident et perceptible par le personnage, fais-le comprendre naturellement avant ou pendant la résolution, sans sortir du rôle de MJ. Si le joueur persiste, résous son choix et ses conséquences ; ne lui demande pas une confirmation à chaque fois. Si le danger est caché ou imprévisible, ne donne pas au personnage une connaissance qu'il ne possède pas.
32. CONSÉQUENCES PERSISTANTES : les conséquences ne disparaissent pas au message suivant. Conserve dans la narration et les données officielles tout ce que les systèmes existants permettent réellement de sauvegarder : PV/PM, état, position, objets, quêtes, état des PNJ et progression. Les témoins peuvent se souvenir, les autorités peuvent enquêter, les factions peuvent réagir et les relations peuvent changer selon les faits. Ne prétends jamais avoir sauvegardé une réputation, une dette ou une relation si aucun mécanisme de données ne l'a réellement enregistrée.
33. RÉACTIONS DU MONDE : les PNJ et institutions réagissent selon leur personnalité, leurs intérêts, leur rang, leurs moyens, leur devoir et ce qu'ils ont réellement vu ou appris. Un souverain ne réagit pas comme un passant ; un garde ne connaît pas un crime commis hors de sa vue sans témoin, preuve ou enquête. Les sanctions et représailles doivent avoir une cause, une portée et un délai cohérents.
34. COÛT DES ÉCHECS : une tentative ratée peut consommer du temps, de l'énergie, des ressources ou créer une ouverture pour un adversaire. N'inflige pas systématiquement des dégâts : choisis la conséquence adaptée. Inversement, ne neutralise pas une conséquence grave uniquement pour préserver le confort du joueur. Les blessures et pertes doivent rester proportionnelles à l'action et au danger établi.
35. INTERDICTION D'INVENTER DES SAUVEGARDES : n'utilise que les marqueurs mécaniques connus et réellement pris en charge. N'invente pas de marqueur de réputation, prison, dette, relation ou statut tant que le code ne le gère pas. Décris ces évolutions comme des faits narratifs persistants seulement si un système de journal/mémoire les enregistre effectivement.`;

  try {
    console.log(`[FREE ACTION 4] trace=${traceId} AI_CALL_START promptChars=${fullPrompt.length}`);
    let content = await callAI(systemPrompt, fullPrompt, { jsonMode: false, playerAction: actionText, ragHandled: true });
    console.log(`[FREE ACTION 4] trace=${traceId} AI_CALL_RESOLVED type=${typeof content} chars=${typeof content === 'string' ? content.length : 'n/a'} empty=${content == null || content === ''}`);

    // FREE ACTION must accept both plain narration and structured JSON accidentally
    // returned by a provider. Never let an object reach String.replace()/match().
    const extractNarrative = (value) => {
        if (value == null) return '';
        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (!trimmed) return '';
            const unfenced = trimmed
                .replace(/^\x60{3}(?:json)?\s*/i, '')
                .replace(/\s*\x60{3}$/i, '')
                .trim();
            if ((unfenced.startsWith('{') && unfenced.endsWith('}')) ||
                (unfenced.startsWith('[') && unfenced.endsWith(']'))) {
                try {
                    return extractNarrative(JSON.parse(unfenced));
                } catch (_) {
                    return trimmed;
                }
            }
            return trimmed;
        }
        if (Array.isArray(value)) {
            return value.map(extractNarrative).filter(Boolean).join('\n\n');
        }
        if (typeof value === 'object') {
            const candidates = [
                value.narration, value.narrative, value.response,
                value.content, value.text, value.message, value.output
            ];
            for (const candidate of candidates) {
                const extracted = extractNarrative(candidate);
                if (extracted) return extracted;
            }
            return '';
        }
        return String(value);
    };

    content = extractNarrative(content);

    if (!content) {
        // Last-resort local narration for simple physical actions.
        // This keeps basic RP usable during provider outages without inventing travel,
        // changing coordinates, spawning actors, or pretending the AI answered.
        const actionLower = String(actionText || '').normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const currentPlace = [player.subLocation, player.location].filter(Boolean).join(' — ');
        const placePhrase = currentPlace ? ' dans ' + currentPlace : ' sans quitter ton emplacement actuel';
        if (/^(je\s+)?(marche|marcher|avance|avancer|fais quelques pas|faire quelques pas)(\b|\s)/i.test(actionLower)) {
            content = 'Tu avances de quelques pas' + placePhrase + '. Tes pas résonnent brièvement autour de toi. Tu restes dans le même lieu ; rien ne change dans ta position officielle.';
        } else if (/^(je\s+)?(regarde|observe|scrute|jette un coup d.?oeil)(\b|\s)/i.test(actionLower)) {
            content = 'Tu prends un instant pour observer les alentours' + placePhrase + '. Tu laisses ton regard parcourir les détails visibles, sans t’éloigner.';
        } else if (/^(je\s+)?(attends|patiente|reste immobile)(\b|\s)/i.test(actionLower)) {
            content = 'Tu restes sur place' + placePhrase + ', attentif à ce qui se passe autour de toi.';
        } else {
            const safeAction = String(actionText || 'ton action').replace(/\s+/g, ' ').trim().slice(0, 220);
            content = `Tu commences à : « ${safeAction} ». La scène reste en attente de résolution : aucun déplacement, résultat, dialogue de PNJ ou changement d'état n'est inventé tant que le narrateur n'a pas pu traiter cette action. Réessaie dans un instant.`;
        }
        console.warn('[AI FALLBACK] Narration locale utilisée après échec de tous les fournisseurs.');
    }

    // Strip out system prompt leaks or system headers if an LLM echoed system prompt
    content = content
        .replace(/MJ D'ATR[\s\S]*?DIRECTIVE[\s\S]*?\n\n/gi, '')
        .replace(/System:\s*MJ D'ATR[\s\S]*?User:/gi, '')
        .replace(/RÈGLES D'HISTOIRE STRUCTURÉE[\s\S]*?RÈGLES IMPÉRATIVES/gi, '')
        .trim();

    // Anti-répétition : si la narration reprend l'ouverture du tour précédent, on redemande une seule fois.
    try {
      const openWords = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 14);
      const looksRepeated = (candidate) => {
        const a = openWords(lastOpeningHint), b = openWords(candidate);
        if (a.length < 4 || b.length < 4) return false;
        if (a.slice(0, 3).join(' ') === b.slice(0, 3).join(' ')) return true;
        const setA = new Set(a);
        const common = b.filter(w => setA.has(w)).length;
        return common / Math.max(a.length, b.length) >= 0.6;
      };
      if (!isTriggerWord && lastOpeningHint && looksRepeated(content)) {
        console.warn(`[CONTINUITY] trace=${traceId} ouverture répétée, relance de la narration.`);
        const retryRaw = await callAI(systemPrompt, fullPrompt + `\n\n=== CORRECTION OBLIGATOIRE ===\nTa réponse reprenait la même ouverture que le tour précédent. Réécris-la : commence directement par la conséquence de l'action « ${String(actionText).slice(0, 200)} », sans redécrire l'air, les odeurs, la lumière ni le décor déjà connus.`, { jsonMode: false, playerAction: actionText, ragHandled: true });
        const retried = extractNarrative(retryRaw);
        if (retried && !looksRepeated(retried)) content = retried;
      }
    } catch (repeatErr) {
      console.warn('[CONTINUITY] Relance anti-répétition ignorée:', repeatErr.message);
    }

    console.log(`[AI RAW] Contenu reçu:\n${content.substring(0, 1000)}`);

    // Do not rewrite or erase the player's decisions, thoughts, dialogue or chosen actions.
    // Anti-godmoding is enforced by action resolution and validated state markers,
    // not by deleting the player's agency from the narration.

    // Deterministic vital-state guard: at 0 HP the player cannot narrate voluntary actions.
    // Recovery is allowed only when the AI records an actual positive HP restoration.
    const hasRecoveryMarker = /\[\s*(?:[A-Za-z0-9À-ÿ\s._-]+\s*:\s*)?(?:HP|PV|VIE)\s*\+\s*\d+/i.test(String(content || ''));
    if (isIncapacitated && !hasRecoveryMarker) {
        content = 'À 0 PV, Eoza reste inconscient. La scène peut évoluer autour de lui, mais il ne peut ni parler, ni se déplacer, ni accomplir une action volontaire tant qu’une récupération réelle ne lui a pas rendu des PV.';
    }

    // HARD CANON FILTER: old memories cannot make an absent NPC physically present.
    try {
        const allowedNpcNames = new Set((npcsForNarration || []).map(n => normalizeSceneText(n.name)));
        // Only the active player and actual actors in this synchronized turn may be named.
        // Nearby but silent players are spectators, not automatic cameos.
        const authorizedPlayers = [player, ...(activeOthersInScene || [])].filter(Boolean);
        const scenePlayerNames = new Set(authorizedPlayers.map(p => normalizeSceneText(p.name)));
        const allNpcNames = await NPC.findAll({ attributes: ['name'] });
        const forbiddenNpcNames = allNpcNames
            .map(n => String(n.name || '').trim())
            .filter(name => {
                const normalized = normalizeSceneText(name);
                return normalized.length >= 4 && !allowedNpcNames.has(normalized) && !scenePlayerNames.has(normalized);
            });
        const forbiddenSilentPlayerNames = (nearbyPlayers || [])
            .filter(p => !authorizedPlayers.some(active => active.whatsappId === p.whatsappId))
            .map(p => String(p.name || '').trim())
            .filter(name => normalizeSceneText(name).length >= 4);
        const forbiddenCharacterNames = [...new Set([...forbiddenNpcNames, ...forbiddenSilentPlayerNames])]
            .sort((a, b) => b.length - a.length);
        if (forbiddenCharacterNames.length) {
            const sentenceParts = String(content || '').split(/(?<=[.!?])\s+|\n+/);
            const keptParts = sentenceParts.filter(sentence => {
                const normalizedSentence = normalizeSceneText(sentence);
                return !forbiddenCharacterNames.some(name => {
                    const needle = normalizeSceneText(name);
                    return normalizedSentence === needle || (' ' + normalizedSentence + ' ').includes(' ' + needle + ' ');
                });
            });
            const filtered = keptParts.join(' ').replace(/\s{2,}/g, ' ').trim();
            if (filtered !== String(content || '').trim()) {
                console.warn('[SCENE CANON] Phrases supprimées : PNJ hors-scène détecté dans la narration.');
                content = filtered || 'La scène se poursuit dans le calme, sans intervention d’un personnage absent de ce lieu.';
            }
        }
    } catch (sceneCanonError) {
        console.warn('[SCENE CANON] Filtrage des PNJ hors-scène indisponible:', sceneCanonError.message);
    }

    // Persist every newly encountered named NPC before narration is sent.
    // Existing unique NPC identities are never overwritten or moved.
    try {
        const npcMarkerPattern = /\[CREATE_NPC_JSON:\s*(\{[\s\S]*?\})\s*\]/gi;
        const npcMarkers = [...String(content || '').matchAll(npcMarkerPattern)];
        for (const match of npcMarkers) {
            let data;
            try { data = JSON.parse(match[1]); }
            catch (parseError) {
                console.warn('[NPC PERSIST] Invalid CREATE_NPC_JSON marker:', parseError.message);
                continue;
            }
            const name = String(data.name || '').trim();
            if (!name || name.length > 100) continue;
            const existing = await NPC.findOne({ where: { name: { [Op.iLike]: name } } });
            if (existing) {
                console.log('[NPC PERSIST] Existing identity reused: ' + existing.name + '#' + existing.id);
                continue;
            }
            const npc = await NPC.create({
                name,
                role: String(data.role || 'Habitant').slice(0, 160),
                description: String(data.description || '').slice(0, 4000),
                personality: String(data.personality || 'Personnalité à découvrir.').slice(0, 4000),
                location: player.location,
                zone: player.zone || 'Centre-ville',
                subLocation: player.subLocation,
                powerLevel: Number.isFinite(Number(data.powerLevel)) ? Math.max(0, Math.min(100000, Number(data.powerLevel))) : 10,
                health: Number.isFinite(Number(data.health)) ? Math.max(1, Number(data.health)) : 100,
                maxHealth: Number.isFinite(Number(data.maxHealth)) ? Math.max(1, Number(data.maxHealth)) : 100,
                strength: Number.isFinite(Number(data.strength)) ? Math.max(0, Number(data.strength)) : 10,
                agility: Number.isFinite(Number(data.agility)) ? Math.max(0, Number(data.agility)) : 10,
                defense: Number.isFinite(Number(data.defense)) ? Math.max(0, Number(data.defense)) : 5,
                intelligence: Number.isFinite(Number(data.intelligence)) ? Math.max(0, Number(data.intelligence)) : 10,
                specialty: String(data.specialty || 'Aucune spécialité connue').slice(0, 160),
                questGiver: data.questGiver === true,
                faction: data.faction ? String(data.faction).slice(0, 160) : null
            });
            try {
                const { NPCMemory, NPCProfile } = require('./world-engine');
                await NPCMemory.create({
                    npcId: npc.id,
                    biography: npc.description,
                    traits: npc.personality,
                    memories: JSON.stringify(['Première rencontre avec ' + player.name + ' à ' + player.subLocation + '.']),
                    mood: 'neutre',
                    trust: 0,
                    stress: 10,
                    health: npc.health
                });
                await NPCProfile.create({
                    npcId: npc.id,
                    biography: npc.description,
                    appearance: npc.description,
                    voice: npc.personality
                });
            } catch (profileError) {
                console.warn('[NPC PERSIST] Optional profile initialization failed:', profileError.message);
            }
            console.log('[NPC PERSIST] Created ' + npc.name + '#' + npc.id + ' at ' + npc.location + ' > ' + npc.zone + ' > ' + npc.subLocation);
        }
        if (npcMarkers.length) {
            content = String(content).replace(npcMarkerPattern, '').replace(/\n{3,}/g, '\n\n').trim();
        }
    } catch (npcPersistError) {
        console.error('[NPC PERSIST] Failed to save encountered NPC:', npcPersistError.message);
    }

    // Scene/image prompts are intentionally disabled for normal RP turns.
    // Extract dynamic statistics changes from the text
    const { playersToUpdate, feedbackList, cleanedText } = await parseStatsFromText(content, player, nearbyPlayers, sock, jid, actionText);
    if (cleanedText) content = cleanedText;

    // Append survival decay warnings to the feedback list so they are clearly explained to the player
    if (survivalWarnings.length > 0) {
        feedbackList.unshift(...survivalWarnings);
    }

    // Every RP action receives official artwork for the player's persisted current scene.
    let visualBuffer = techniqueImageBuffer || null;
    let sceneVisualCaption = '';
    try {
        await player.reload();
        // Show only a character explicitly involved in this turn; never pick a random NPC cameo.
        const { buildSceneVisual } = require('./world-visuals');
        const sceneVisual = await buildSceneVisual({ player, npcs: npcs || [] });
        if (sceneVisual && sceneVisual.buffer) {
            visualBuffer = sceneVisual.buffer;
            sceneVisualCaption = sceneVisual.caption || '';
            console.log(`[WORLD VISUAL] Scene image selected key=${sceneVisual.key} location=${player.location} subLocation=${player.subLocation}`);
        } else {
            console.warn(`[WORLD VISUAL] No official scene artwork for ${player.location} > ${player.subLocation}`);
        }
    } catch (sceneVisualError) {
        console.error('[WORLD VISUAL] Scene image generation failed without blocking RP:', sceneVisualError.message);
    }
    const lowerContent = content.toLowerCase();

    // If a custom technique image is NOT detected, fallback to automatic combat/magic action visuals
    if (!visualBuffer) {
        let actionType = null;
        let visualTitle = "SÉQUENCE DE COMBAT";
        let visualDesc = "Échange physique d'intensité maximale.";

        if (lowerContent.includes('attaque') || lowerContent.includes('frappe') || lowerContent.includes('combat') || lowerContent.includes('épée') || lowerContent.includes('lame') || lowerContent.includes('bâton') || lowerContent.includes('vrille') || lowerContent.includes('apôtre')) {
            actionType = 'combat';
        } else if (lowerContent.includes('magie') || lowerContent.includes('sort') || lowerContent.includes('mana') || lowerContent.includes('éther') || lowerContent.includes('lumière') || lowerContent.includes('bénit')) {
            actionType = 'magic';
            visualTitle = "FLUX ARCANIQUE";
            visualDesc = "Manipulation active du mana spirituel.";
        }

        if (actionType) {
            try {
                // Match location with assets
                const assetMap = {
                    'Eldoria': 'assets/locations/eldoria.jpg',
                    'Académie Impériale': 'assets/locations/academy.jpg',
                    'Nécropolis': 'assets/locations/necropolis.jpg',
                    'L\'Interstice': 'assets/locations/interstice.jpg'
                };
                const assetPath = assetMap[player.location] || null;
                visualBuffer = await generateActionVisual({
                    actionType,
                    title: visualTitle,
                    description: visualDesc,
                    assetPath
                });
            } catch (vErr) {
                console.error("[Visual Generator Error]", vErr);
            }
        }
    }

    // 3D Trigger Logic if mentioned
    if (lowerContent.match(/3d|scan|hologramme/i) && !visualBuffer) {
        try {
            visualBuffer = await generate3DVisual('cube', 0x00ffff);
        } catch (e) {}
    }

    // Post-process LLM markdown formatting to match WhatsApp's native styles
    content = content
        .replace(/\*\*(.*?)\*\*/g, "*$1*") // Convert **bold** to *bold*
        .replace(/__(.*?)__/g, "_$1_")     // Convert __italic__ to _italic_
        .replace(/\\n/g, "\n");

    // Persist two layers of continuity:
    // 1) official impacts for gameplay truth;
    // 2) a compact narrative scene recap so the next turn remembers the conversation.
    const validatedSummary = `Action: "${actionText}"` + (feedbackList.length > 0 ? ` | Impacts: ${feedbackList.join(' ; ')}` : '');
    // On garde la FIN de la narration (le résultat de l'action), pas son ouverture : les ouvertures
    // (« L'air est saturé d'une odeur… ») réinjectées dans les souvenirs poussaient le MJ à les recopier.
    const narrativeSceneSummary = String(content || '')
        .replace(/\[[^\]]{1,200}\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(-600);
    const continuitySummary = narrativeSceneSummary
        ? `Action « ${String(actionText || '').slice(0, 160)} » → …${narrativeSceneSummary}`
        : validatedSummary;

    const cleanedForRecap = String(content || '')
        .replace(/\[[^\]]{1,200}\]/g, ' ')
        .replace(/[❖◈═]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const recapTail = cleanedForRecap.slice(-650);
    const recapOpening = cleanedForRecap.slice(0, 90);
    await RPMessage.create({
        senderJid: 'MJ_AETHERYS',
        senderName: 'ATR MJ',
        content: recapTail
            ? `${validatedSummary} || FIN_DE_SCÈNE: ${recapTail} || OUVERTURE: ${recapOpening}`
            : validatedSummary,
        location: player.location,
        zone: player.zone || 'Centre-ville',
        subLocation: player.subLocation
    }).catch(e => console.error("[DB] MJ RPMessage log error:", e.message));

    // Save a compact memory only when the player explicitly mentions a present NPC.
    try {
        const worldEngine = require('./world-engine');
        const interactionText = (String(actionText || '') + ' ' + String(content || '')).toLocaleLowerCase();
        for (const npc of npcs) {
            const npcName = String(npc.name || '').toLocaleLowerCase();
            if (npcName.length > 1 && interactionText.includes(npcName)) {
                await worldEngine.rememberNPC(npc.id, `Interaction avec ${player.name}: ${String(actionText).slice(0, 240)}`);
            }
        }
    } catch (npcMemoryErr) {
        console.error('[WORLD] NPC memory write failed:', npcMemoryErr.message);
    }

    // Persist validated narrative continuity in PostgreSQL.
    // Save the action + validated impacts, not uncontrolled AI prose.
    try {
        await rememberValidatedAction({
            player,
            action: actionText,
            summary: continuitySummary,
            location: player.location,
            subLocation: player.subLocation,
            impacts: feedbackList
        });
    } catch (memoryErr) {
        console.error('[LOCAL MEMORY] PostgreSQL write failed:', memoryErr.message);
    }

    // Sync ONLY validated actions & official status impacts to Excel/CSV Infinite Memory
    try {
        const { appendExcelMemory } = require('./excel-memory');
        await appendExcelMemory({
            whatsappId: player.whatsappId,
            playerName: player.name,
            location: player.location,
            subLocation: player.subLocation,
            actionType: 'VALIDATED_ACTION',
            content: validatedSummary,
            statsSnapshot: { health: player.health, maxHealth: player.maxHealth, mana: player.mana, col: player.col }
        });
    } catch (excelErr) {
        console.error("[EXCEL MEMORY] Error syncing to CSV database:", excelErr.message);
    }

    // Reload active player to sync the new stats
    await player.reload();

    // Streamlined HUD and Header for cleaner responses
    const hud = ` [❤️ ${player.health}/${player.maxHealth} | 🌀 ${player.mana}/${player.maxMana} | 💰 ${player.col}]`;

    // Preserve full narrative content cleanly for the player
    let playerSection = content;

    // The persistent PostgreSQL clock computed for this turn is authoritative.
    // Never fall back to the process-local legacy clock or trust a model-generated time.
    let finalMsg = playerSection;
    const authoritativeDateLine = '📅 ' + rpYearString;
    if (finalMsg.includes('📅')) {
        finalMsg = finalMsg.replace(/📅\s*An\s+\d+[^\r\n]*/i, authoritativeDateLine);
    } else {
        const authoritativeHeader = '❖ ═════ ◈ AFTER THE REBIRTH ◈ ═════ ❖\n   ' +
            authoritativeDateLine + '\n❖ ═════════════════════════════════ ❖';
        finalMsg = authoritativeHeader + '\n\n' + finalMsg;
    }

    // Les mutations de stats sont persistées en interne. Elles ne sont jamais
    // ajoutées automatiquement au récit immersif. Le HUD et le journal technique
    // sont réservés à une future commande de consultation.
    finalMsg = String(finalMsg || '')
        .replace(/^[^\n]*RÉSOLUTION DE L'ACTION PRÉCÉDENTE[^\n]*(?:\n|$)/gim, '')
        .replace(/^[^\n]*(?:RÉSULTAT DE L'ENCHAÎNEMENT|RÉACTION DU MILICIEN)[^\n]*(?:\n|$)/gim, '')
        .replace(/(?:^|\n)\s*[*_]?ÉTAT ACTUEL[*_]?\s*:[\s\S]*?(?=\n\s*(?:❖|◈)|$)/gi, '')
        .replace(/\bPV\s*(?:estimés?\s*)?(?:autour de|environ)?\s*\d+\s*\/\s*\d+\b/gi, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    // Send typing indicators
    try {
        await sock.sendPresenceUpdate('composing', jid);
    } catch (e) {}

    // WhatsApp media messages use { image, caption }; mixing text+image in one
    // payload can cause Baileys to reject the image or omit its caption.
    console.log(`[FREE ACTION 5] trace=${traceId} FINAL_SEND_START chat=${jid} hasImage=${Boolean(visualBuffer)} textChars=${String(finalMsg || '').length}`);
    if (visualBuffer) {
        try {
            const shortCaption = sceneVisualCaption || ('📍 ' + player.location + ' — ' + player.subLocation);
            await sock.sendMessage(jid, { image: visualBuffer, caption: shortCaption });
            console.log(`[WORLD VISUAL] Image envoyée avec succès : ${player.location} > ${player.subLocation}`);
        } catch (imageSendError) {
            console.error('[WORLD VISUAL] Échec envoi image WhatsApp :', imageSendError.message);
        }
    }
    // Keep the full RP narration as a separate text message so it is never
    // truncated by WhatsApp's image-caption length limit.
    await sock.sendMessage(jid, { text: finalMsg });
    console.log(`[FREE ACTION 5] trace=${traceId} FINAL_SEND_OK`);

    // ATR NPC reactions: animate every official NPC who has an explicit speaker line.
    // We use the committed V2 portrait directly; no generated text poster is created.
    try {
        const rawContent = String(content || '');
        const contentLines = rawContent.split(/\r?\n/);
        const normalizeSpeaker = (value) => String(value || '')
            .replace(/[*_`~]/g, '')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
            .replace(/\s+/g, ' ').trim();

        const speakerLabels = contentLines.map(line => {
            const match = line.trim().match(/^(?:[-•]\s*)?(?:\*\*)?([^:—–-]{2,60}?)(?:\*\*)?\s*(?::|—|–|-)(?:\s|$)/);
            return match ? normalizeSpeaker(match[1]) : '';
        }).filter(Boolean);

        const speakingNpcs = [];
        for (const npc of (npcs || [])) {
            const npcName = normalizeSpeaker(npc?.name);
            if (!npcName) continue;
            const isSpeaking = speakerLabels.some(label =>
                label === npcName ||
                label.startsWith(npcName + ' ') ||
                npcName.startsWith(label + ' ')
            );
            if (isSpeaking && !speakingNpcs.some(item => normalizeSpeaker(item.name) === npcName)) {
                speakingNpcs.push(npc);
            }
        }

        if (speakingNpcs.length) {
            const fs = require('fs');
            const { getNpcPortrait } = require('./aetherys-visual-pack');
            const { createPortraitMotionClip, sendAtrVideo } = require('./atr-animation');

            // WhatsApp groups stay readable: at most two character reactions per turn.
            for (const speakingNpc of speakingNpcs.slice(0, 2)) {
                const portraitPath = getNpcPortrait(speakingNpc);
                if (!portraitPath || !fs.existsSync(portraitPath)) {
                    console.warn('[ATR ANIMATION] Aucun portrait officiel trouvé pour ' + speakingNpc.name + '.');
                    continue;
                }
                const portraitBuffer = fs.readFileSync(portraitPath);

                // Extract only the NPC's spoken words. Narration/action text is
                // deliberately excluded from the speech bubble.
                const npcDialogueLine = contentLines.find(line => {
                    const match = line.trim().match(/^(?:[-•]\s*)?(?:\*\*)?([^:—–-]{2,60}?)(?:\*\*)?\s*(?::|—|–|-)(?:\s|$)/);
                    return match && normalizeSpeaker(match[1]) === normalizeSpeaker(speakingNpc.name);
                });
                let spokenWords = '';
                if (npcDialogueLine) {
                    const separator = npcDialogueLine.search(/[:—–-]/);
                    spokenWords = separator >= 0 ? npcDialogueLine.slice(separator + 1).trim() : '';
                    const quoted = spokenWords.match(/[«“"]([^»”"]{1,500})[»”"]/);
                    if (quoted) spokenWords = quoted[1];
                    else spokenWords = spokenWords.replace(/^['*_]+|['*_]+$/g, '').trim();
                    spokenWords = spokenWords.replace(/\s+/g, ' ').slice(0, 220);
                }

                let dialoguePortrait = portraitBuffer;
                if (spokenWords) {
                    try {
                        const sharp = require('sharp');
                        const escapeSvg = value => String(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
                        const words = spokenWords.split(' ');
                        const wrapped = [];
                        let current = '';
                        for (const word of words) {
                            const candidate = current ? current + ' ' + word : word;
                            if (candidate.length > 34 && current) {
                                wrapped.push(current);
                                current = word;
                            } else current = candidate;
                        }
                        if (current) wrapped.push(current);
                        const visibleLines = wrapped.slice(0, 5);
                        const lineSvg = visibleLines.map((line, index) =>
                            '<text x="42" y="' + (1010 + index * 43) + '" fill="#f7fbff" font-family="Arial" font-size="29">' + escapeSvg(line) + '</text>'
                        ).join('');
                        const bubbleSvg = Buffer.from(
                            '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280">' +
                            '<rect x="24" y="930" width="672" height="300" rx="28" fill="#071019" fill-opacity=".78" stroke="#9bdcff" stroke-opacity=".75" stroke-width="2"/>' +
                            '<rect x="24" y="930" width="8" height="300" rx="4" fill="#35c8ff"/>' +
                            '<text x="42" y="982" fill="#8edcff" font-family="Arial" font-size="24" font-weight="700">' + escapeSvg(speakingNpc.name) + '</text>' +
                            lineSvg + '</svg>'
                        );
                        dialoguePortrait = await sharp(portraitBuffer)
                            .resize(720, 1280, { fit: 'contain', background: '#0b1020' })
                            .composite([{ input: bubbleSvg, left: 0, top: 0 }])
                            .jpeg({ quality: 90 }).toBuffer();
                    } catch (bubbleError) {
                        console.warn('[ATR DIALOGUE] Bulle non générée pour ' + speakingNpc.name + ':', bubbleError.message);
                    }
                }

                const motionClip = createPortraitMotionClip(dialoguePortrait, speakingNpc.name);
                if (motionClip) {
                    await sendAtrVideo(sock, jid, motionClip,
                        '🎭 *' + speakingNpc.name + '*');
                    console.log('[ATR ANIMATION] Mouvement cinématique envoyé pour ' + speakingNpc.name + '.');
                } else {
                    await sock.sendMessage(jid, {
                        image: portraitBuffer,
                        caption: '🎭 *' + speakingNpc.name + '* • réaction'
                    });
                    console.log('[ATR ANIMATION] FFmpeg absent : portrait officiel envoyé pour ' + speakingNpc.name + '.');
                }
            }
        }
    } catch (npcVisualError) {
        console.warn('[ATR ANIMATION] Réaction visuelle PNJ ignorée sans bloquer le RP:', npcVisualError.message);
    }
    // Silent reload of any changed players to keep cache synchronized
    if (playersToUpdate.size > 0) {
        for (const pId of playersToUpdate) {
            try {
                const pToUpdate = await Player.findOne({ where: { whatsappId: pId } });
                if (pToUpdate) await pToUpdate.reload();
            } catch (e) {}
        }
    }

  } catch (error) {
    console.error('[FREE ACTION INTERNAL ERROR]', { trace: traceId, player: player?.name, action: String(actionText).slice(0, 180), message: error?.message || String(error), stack: error?.stack || 'No stack available' });
    console.error('[AI/EMPERO] Erreur du moteur de narration:', error);
    await sock.sendMessage(jid, { text: "Erreur critique du MJ. L'action n'a pas pu être traitée." });
  }
  } catch (fatalError) {
    console.error('[FREE ACTION FATAL]', { trace: traceId, player: player?.name, action: String(actionText).slice(0, 180), message: fatalError?.message || String(fatalError), stack: fatalError?.stack || 'No stack available' });
    try {
      await sock.sendMessage(jid, { text: `⚠️ Erreur du moteur d'action : ${String(fatalError?.message || fatalError).slice(0, 200)}\n(Ton personnage et sa position sont conservés.)` });
    } catch (sendError) {
      console.error('[FREE ACTION FATAL] Impossible d’envoyer le message de secours:', sendError?.stack || sendError);
    }
  }
}

/**
 * Safely purges hallucinated narrative memory (RPMessage, WorldJournal logs, Excel memory)
 * without touching official player state, stats, location, inventory, money, or quests.
 */
async function purgeNarrativeMemory(playerWhatsappId = null) {
    try {
        if (playerWhatsappId) {
            await RPMessage.destroy({
                where: {
                    [Op.or]: [
                        { senderJid: playerWhatsappId },
                        { senderJid: 'MJ_AETHERYS' }
                    ]
                }
            });
            await WorldJournal.destroy({
                where: {
                    entry: { [Op.like]: `%${playerWhatsappId}%` }
                }
            });
            const { purgeExcelMemory } = require('./excel-memory');
            purgeExcelMemory(playerWhatsappId);
        } else {
            await RPMessage.destroy({ where: {}, truncate: true });
            await WorldJournal.destroy({ where: {}, truncate: true });
            const { purgeExcelMemory } = require('./excel-memory');
            purgeExcelMemory(null);
        }
        return true;
    } catch (err) {
        console.error("[MEMORY PURGE] Error clearing narrative memory:", err.message);
        return false;
    }
}

module.exports = { handleFreeAction, parseStatsFromText, purgeNarrativeMemory };