const { Quest, Player } = require('./database');
const { Op } = require('sequelize');
const { checkLevelUp } = require('./level-utils');

function normalizeEvidence(value) {
    return String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

async function validateObjectiveEvidence(player, quest, objectiveIndex, evidence = {}) {
    const action = normalizeEvidence(evidence.actionText);
    const narration = normalizeEvidence(evidence.narration);
    const objectiveEntry = quest.objectives?.[objectiveIndex - 1];
    const objective = normalizeEvidence(typeof objectiveEntry === 'string' ? objectiveEntry : [objectiveEntry?.title, objectiveEntry?.description, objectiveEntry?.kind, objectiveEntry?.target].filter(Boolean).join(' '));
    if (!action || !narration || !objective) return false;
    const combined = action + ' ' + narration;
    const currentPlace = normalizeEvidence([player.location, player.zone, player.subLocation].join(' '));

    // Location objectives are confirmed by the persisted player position, not prose alone.
    if (/rejoindre|atteindre|se rendre|aller|entrer|retourner|arriver/.test(objective) &&
        /lieu|quartier|poste|ville|camp|temple|academie|milice|donjon|foret|mine/.test(objective)) {
        const placeTerms = objective.split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !['rejoindre','atteindre','rendre','aller','entrer','retourner','arriver','quartier','poste','ville'].includes(w));
        return placeTerms.some(term => currentPlace.includes(term));
    }

    // Dialogue objectives require an explicit player attempt and a canonical NPC in the same place.
    if (/parler|dialogue|interroger|discuter|rencontrer|demander/.test(objective)) {
        if (!/parl|discut|interrog|demande|question|adresse/.test(action)) return false;
        const { NPC } = require('./database');
        const localNpcs = await NPC.findAll({ where: { location: player.location, subLocation: player.subLocation } });
        const objectiveNames = objective.split(/[^a-z0-9]+/).filter(w => w.length >= 5);
        return localNpcs.some(npc => {
            const identity = normalizeEvidence([npc.name, npc.role].join(' '));
            return /capitaine|officier|professeur|marchand|chef|garde|temoin/.test(objective)
                ? /capitaine|officier|professeur|marchand|chef|garde|temoin/.test(identity)
                : objectiveNames.some(term => identity.includes(term));
        }) && /repond|explique|dit|confirme|indique|demande|question|dialogue/.test(narration);
    }

    // Practical evaluations require a known skill and a narrated, observable test.
    if (/evaluation|epreuve|mannequin|test pratique|maitrise/.test(objective)) {
        if (!/technique|mannequin|evaluation|epreuve|test|lance|utilise|execute/.test(action)) return false;
        if (!/mannequin|evaluation|epreuve|test|impact|reussit|rate|bloque/.test(narration)) return false;
        const skills = await player.getSkills();
        const known = skills.some(skill => action.includes(normalizeEvidence(skill.name)));
        return known;
    }

    // An assignment objective must contain the concrete assignment/result, not just a promise to do it.
    if (/affectation|assignation|recevoir|ordre/.test(objective)) {
        return /affect|assign|ordre|mission|confie/.test(combined) &&
            (!/beherit/.test(objective) || /beherit/.test(combined));
    }

    const stop = new Set(['pour','dans','avec','elle','elles','vous','nous','leur','cette','cela','faire','etre','avoir','rejoindre','parler','passer','recevoir','decouvrir','objectif']);
    const terms = objective.split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !stop.has(w));
    if (!terms.length) return false;
    const inAction = terms.some(term => action.includes(term));
    const inNarration = terms.some(term => narration.includes(term));
    const overlap = terms.filter(term => combined.includes(term)).length;
    return inAction && inNarration && overlap >= Math.min(2, terms.length);
}

/**
 * Find a quest by (fuzzy) title.
 */
async function findQuest(title) {
    if (!title) return null;
    const exact = await Quest.findOne({ where: { title: String(title).trim() } });
    if (exact) return exact;
    const matches = await Quest.findAll({
        where: { title: { [Op.like]: `%${String(title).trim()}%` } },
        limit: 3
    });
    return matches.length === 1 ? matches[0] : null;
}

/**
 * Get the PlayerQuest join row for a player + quest, if any.
 */
async function getPlayerQuest(player, quest) {
    const rows = await player.getQuests({ where: { id: quest.id } });
    return rows.length > 0 ? rows[0].PlayerQuest : null;
}

/**
 * Assign a quest to a player (status in_progress). Idempotent.
 * Returns a short narrative line, or null if nothing changed.
 */
async function startQuest(player, title) {
    const quest = await findQuest(title);
    if (!quest) return null;

    const questConditions = quest.conditions || {};
    if (questConditions.requiredFamily && String(player.family || 'Aucune') !== String(questConditions.requiredFamily)) return null;

    const existing = await getPlayerQuest(player, quest);
    if (existing && existing.status === 'in_progress') return null;
    if (existing && existing.status === 'completed') return null;

    if (existing) {
        await existing.update({ status: 'in_progress', progress: 0, metadata: { ...(existing.metadata || {}), objectiveProgress: Array.isArray(quest.objectives) ? quest.objectives.map(() => false) : [] } });
    } else {
        await player.addQuest(quest, { through: { status: 'in_progress', progress: 0, metadata: { objectiveProgress: Array.isArray(quest.objectives) ? quest.objectives.map(() => false) : [] } } });
    }
    return `📜 *Nouvelle quête${quest.chain ? ` [${quest.chain} • étape ${quest.step}]` : ''}* : ${quest.title}\n${quest.objective || quest.description}`;
}

/**
 * Update the progress of a quest (0-100). Optional note stored per player.
 */
async function advanceQuest(player, title, progress, note) {
    const quest = await findQuest(title);
    if (!quest) return null;
    // Checklist quests can only advance through validated objective evidence.
    if (Array.isArray(quest.objectives) && quest.objectives.length > 0) {
        console.warn('[QUEST SYNC] Percentage update blocked for checklist quest:', quest.title);
        return null;
    }
    const pq = await getPlayerQuest(player, quest);
    if (!pq || pq.status === 'completed') return null;

    const rawProgress = progress == null ? Number(pq.progress || 0) : progress;
    let newProgress;
    if (typeof rawProgress === 'string' && /^\+\d+$/.test(rawProgress.trim())) {
        const inc = Number(rawProgress.trim().slice(1));
        newProgress = Math.min(100, Number(pq.progress || 0) + inc);
        const meta = { ...(pq.metadata || {}) };
        meta.counter = Number(meta.counter || 0) + inc;
        await pq.update({ metadata: meta, progress: newProgress, notes: note || pq.notes });
    } else {
        const parsed = Number(rawProgress);
        if (!Number.isFinite(parsed)) return null;
        newProgress = Math.max(Number(pq.progress || 0), Math.max(0, Math.min(100, parsed)));
        await pq.update({ progress: newProgress, notes: note || pq.notes });
    }

    return `📈 *${quest.title}* — progression : ${newProgress}%\n${renderProgressBar(newProgress)}`;
}

/**
 * Mark one numbered objective as complete. Objective indexes are 1-based for
 * the AI and player-facing quest list. Overall progress is derived from the
 * objective checklist, so a quest cannot be completed by jumping to 100%.
 */
async function advanceQuestObjective(player, title, objectiveIndex, completed = true, note, evidence = null) {
    const quest = await findQuest(title);
    if (!quest) return null;
    const objectives = Array.isArray(quest.objectives) ? quest.objectives : [];
    if (!objectives.length) return advanceQuest(player, title, completed ? 100 : 0, note);

    const index = Number(objectiveIndex) - 1;
    if (!Number.isInteger(index) || index < 0 || index >= objectives.length) return null;
    const pq = await getPlayerQuest(player, quest);
    if (!pq || pq.status !== 'in_progress') return null;
    if (completed !== false && evidence && !(await validateObjectiveEvidence(player, quest, Number(objectiveIndex), evidence))) {
        console.warn('[QUEST SYNC] Evidence rejected for ' + quest.title + ' objective ' + objectiveIndex + '.');
        return '⏳ L’action est enregistrée dans la scène, mais la preuve de cet objectif n’est pas encore suffisante pour le valider.';
    }

    const metadata = { ...(pq.metadata || {}) };
    const progress = Array.isArray(metadata.objectiveProgress)
        ? [...metadata.objectiveProgress]
        : objectives.map(() => false);
    while (progress.length < objectives.length) progress.push(false);
    // Objectives must be completed in order. This prevents jumping directly
    // to the final stage of a multi-part mission.
    if (completed !== false) {
        const firstPending = progress.findIndex(value => value !== true);
        if (index !== firstPending) {
            return '⛔ Objectif verrouillé : termine d’abord l’étape ' + (firstPending + 1) + '.';
        }
    }
    progress[index] = completed !== false;

    const done = progress.filter(Boolean).length;
    const percent = Math.round((done / objectives.length) * 100);
    metadata.objectiveProgress = progress;
    metadata.completedObjectives = done;
    await pq.update({
        metadata,
        progress: percent,
        notes: note || pq.notes
    });

    const checklist = objectives.map((item, i) =>
        (progress[i] ? '✅' : '⬜') + ' ' + (i + 1) + '. ' +
        (typeof item === 'string' ? item : item.title || item.description || 'Objectif')
    ).join('\n');
    return '📌 *' + quest.title + '* — objectif ' + (index + 1) + '/' + objectives.length +
        (progress[index] ? ' validé.' : ' réouvert.') + '\n' +
        'Progression : ' + percent + '%\n' + checklist;
}

function renderProgressBar(progress) {
    const size = 10;
    const filled = Math.round((progress / 100) * size);
    const empty = size - filled;
    return "◈" + "▰".repeat(filled) + "▱".repeat(empty) + "◈";
}

/**
 * AI modifies the course of a quest for this player (branch + notes).
 */
async function modifyQuest(player, title, branch, notes) {
    const quest = await findQuest(title);
    if (!quest) return null;
    const pq = await getPlayerQuest(player, quest);
    if (!pq) return null;

    await pq.update({
        branch: branch || pq.branch,
        notes: notes || pq.notes
    });
    return `🔀 *Le cours de la quête "${quest.title}" a changé !*${branch ? ` (${branch})` : ''}${notes ? `\n${notes}` : ''}`;
}

/**
 * Complete a quest: grant rewards, mark completed, auto-start the next quest
 * in the chain (ordered quests). Returns a multi-line narrative string.
 */
async function completeQuest(player, title, sock) {
    const quest = await findQuest(title);
    if (!quest) return null;

    const pq = await getPlayerQuest(player, quest);
    // Completion cannot create a quest or bypass its objective.
    const objectives = Array.isArray(quest.objectives) ? quest.objectives : [];
    const objectiveProgress = Array.isArray(pq?.metadata?.objectiveProgress) ? pq.metadata.objectiveProgress : [];
    const allObjectivesDone = !objectives.length || objectives.every((_, index) => objectiveProgress[index] === true);
    if (!pq || pq.status !== 'in_progress' || Number(pq.progress || 0) < 100 || !allObjectivesDone) {
        console.warn(`[QUEST] Completion blocked for ${player.name}: "${quest.title}" is not active at 100%.`);
        return null;
    }

    await pq.update({ status: 'completed', progress: 100 });
    await pq.save();

    if (quest.reward_col) await player.increment('col', { by: quest.reward_col });
    if (quest.reward_xp) {
        await player.increment('xp', { by: quest.reward_xp });
        await checkLevelUp(player, sock);
    }
    await player.reload();

    let msg = `✅ *Quête terminée* : ${quest.title}\nRécompense : ${quest.reward_col} Col, ${quest.reward_xp} XP.`;

    // Ordered chain: automatically unlock the next quest.
    if (quest.nextQuestTitle) {
        const nextLine = await startQuest(player, quest.nextQuestTitle);
        if (nextLine) msg += `\n\n➡️ *Suite de "${quest.chain}"*\n${nextLine}`;
    } else if (quest.chain) {
        msg += `\n\n🏆 Tu as terminé la chaîne *"${quest.chain}"* !`;
    }
    return msg;
}

/**
 * Assign a multiplayer/co-op quest to the player and every other player in the
 * same location, so they can interact and progress together.
 * Returns { narrative, notified: [names] }.
 */
async function startMultiplayerQuest(player, title) {
    const quest = await findQuest(title);
    if (!quest || !quest.isMultiplayer) return null;

    const startedSelf = await startQuest(player, title);

    // Only characters physically present in the same scene join the cooperative mission.
    const others = await Player.findAll({
        where: {
            location: player.location,
            subLocation: player.subLocation,
            whatsappId: { [Op.ne]: player.whatsappId }
        }
    });

    const notified = [];
    for (const other of others) {
        const line = await startQuest(other, title);
        if (line) notified.push({ player: other, line });
    }

    return {
        quest,
        narrative: startedSelf || `📜 *Quête coopérative* : ${quest.title}`,
        notified
    };
}

async function advanceMultiplayerQuest(player, title, progress, note) {
    const quest = await findQuest(title);
    if (!quest || !quest.isMultiplayer) return null;

    const participants = await Player.findAll({
        where: { location: player.location, subLocation: player.subLocation }
    });
    const lines = [];
    for (const participant of participants) {
        const pq = await getPlayerQuest(participant, quest);
        if (!pq || pq.status !== 'in_progress') continue;
        const line = await advanceQuest(participant, title, progress, note);
        if (line) lines.push(participant.name + ' : ' + line);
    }
    return lines.length ? lines.join('\n') : null;
}

async function completeMultiplayerQuest(player, title, sock) {
    const quest = await findQuest(title);
    if (!quest || !quest.isMultiplayer) return null;

    const participants = await Player.findAll({
        where: { location: player.location, subLocation: player.subLocation }
    });
    const lines = [];
    for (const participant of participants) {
        const pq = await getPlayerQuest(participant, quest);
        if (!pq || pq.status !== 'in_progress') continue;
        const line = await completeQuest(participant, title, sock);
        if (line) lines.push(participant.name + ' : ' + line);
    }
    return lines.length ? lines.join('\n\n') : null;
}

module.exports = {
    findQuest,
    getPlayerQuest,
    startQuest,
    advanceQuest,
    advanceQuestObjective,
    validateObjectiveEvidence,
    modifyQuest,
    completeQuest,
    startMultiplayerQuest,
    advanceMultiplayerQuest,
    completeMultiplayerQuest,
};
