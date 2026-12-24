const { Quest, PlayerQuest, Player, NPCRelationship, sequelize } = require('./database');
const { Op } = require('sequelize');

// Mandatory 10-Chapter Main Storyline
const MANDATORY_MAIN_QUESTS = [
    {
        title: "Ch.1 : L'Éveil à Eldoria",
        description: "Tu t'éveilles dans la cité d'Eldoria. Ton essence spirituelle s'est stabilisée, mais l'Ordre exige que tu te présentes au Capitaine de la Milice.",
        objective: "Présente-toi au Capitaine de la Milice à Eldoria et prouve la maîtrise de ta classe.",\n        objectives: ["Rejoindre le quartier de la Milice à Eldoria.", "Parler au Capitaine et découvrir les raisons de ta convocation.", "Passer une évaluation pratique adaptée à ta classe.", "Recevoir ton affectation et les premières informations sur les Béhérits."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 1,
        nextQuestTitle: "Ch.2 : La Menace des Béhérits",
        rank_required: "F",
        reward_col: 500,
        reward_xp: 300,
        unlockedRegion: "Empire Impérial d'Elion"
    },
    {
        title: "Ch.2 : La Menace des Béhérits",
        description: "Des créatures corrompues menacent les routes commerciales. Un fragment de Béhérit rouge a été repéré.",
        objective: "Élimine le chef des pillards et récupère le fragment de Béhérit rouge.",\n        objectives: ["Interroger les marchands sur les attaques des routes commerciales.", "Se rendre au dernier lieu d'attaque et examiner les traces.", "Retrouver le camp des pillards et identifier leur chef.", "Affronter le chef des pillards et récupérer le fragment de Béhérit rouge.", "Rapporter le fragment à l'officier chargé de l'enquête."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 2,
        nextQuestTitle: "Ch.3 : L'Ombre de Gheno",
        rank_required: "F",
        reward_col: 1000,
        reward_xp: 600,
        unlockedRegion: "Royaume de Valkyrr"
    },
    {
        title: "Ch.3 : L'Ombre de Gheno",
        description: "Les pistes mènent aux bas-fonds criminels de Gheno. Le Syndicat de l'Ombre dissimule une relique ancienne.",
        objective: "Infiltre le Marché Noir de Gheno et obtiens la clé du Compas d'Or.",\n        objectives: ["Trouver un contact capable d'ouvrir l'accès aux bas-fonds.", "Rejoindre le Marché Noir et observer ses factions.", "Obtenir des informations en dialoguant ou en négociant avec un intermédiaire.", "Localiser le détenteur de la clé et résoudre le conflit sans imposer une seule méthode.", "Récupérer la clé du Compas d'Or et quitter le marché."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 3,
        nextQuestTitle: "Ch.4 : L'Épreuve de l'Académie",
        rank_required: "E",
        reward_col: 2000,
        reward_xp: 1200,
        unlockedRegion: "Gheno souterrain"
    },
    {
        title: "Ch.4 : L'Épreuve de l'Académie",
        description: "Pour prétendre affronter les Apôtres, tu dois passer l'Épreuve du Mana à l'Académie Impériale.",
        objective: "Rejoins l'Académie Impériale et réussis l'examen d'Escrime de Mana devant le Directeur Magnus.",\n        objectives: ["Se présenter à l'accueil de l'Académie et faire vérifier son inscription.", "Rencontrer le Directeur Magnus et comprendre les règles de l'examen.", "Suivre une séance préparatoire ou obtenir les conseils d'un instructeur.", "Réussir une épreuve de contrôle du mana.", "Passer le duel d'évaluation et recevoir le résultat officiel."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 4,
        nextQuestTitle: "Ch.5 : Le Sceau de l'Interstice",
        rank_required: "D",
        reward_col: 4000,
        reward_xp: 2500,
        unlockedRegion: "Forêt de l'Éveil"
    },
    {
        title: "Ch.5 : Le Sceau de l'Interstice",
        description: "Une faille dimensionnelle s'ouvre. Les morts marchent à la frontière de l'Interstice.",
        objective: "Escorte le Directeur Magnus et scelle la faille dimensionnelle de l'Interstice.",\n        objectives: ["Retrouver Magnus et préparer le matériel de scellement.", "Traverser la zone instable en protégeant l'équipe.", "Interroger les témoins ou examiner les anomalies pour comprendre la faille.", "Repousser les créatures qui gardent le point d'ancrage.", "Activer le sceau et vérifier que la faille est stabilisée."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 5,
        nextQuestTitle: "Ch.6 : La Confrontation avec Griffith",
        rank_required: "C",
        reward_col: 8000,
        reward_xp: 5000,
        unlockedRegion: "Interstice"
    },
    {
        title: "Ch.6 : La Confrontation avec Griffith",
        description: "Griffith, le Chef des Apôtres, rassemble les armées démoniaques au sommet de la Tour de la Main.",
        objective: "Ascends la Tour de la Main et affronte l'Apôtre Griffith.",\n        objectives: ["Obtenir des renseignements sur les défenses de la Tour de la Main.", "Atteindre le premier niveau et trouver un passage vers les étages supérieurs.", "Surmonter les épreuves et gardiens de la tour.", "Atteindre le sommet et confronter Griffith.", "Survivre à la confrontation et découvrir les conséquences de son issue."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 6,
        nextQuestTitle: "Ch.7 : Le Jugement des Âmes",
        rank_required: "B",
        reward_col: 15000,
        reward_xp: 10000,
        unlockedRegion: "Nécropolis"
    },
    {
        title: "Ch.7 : Le Jugement des Âmes",
        description: "Ton âme doit être purifiée et pesée devant le Juge Orpheon à Nécropolis.",
        objective: "Présente-toi au Trône du Jugement à Nécropolis et soumets ton essence au Juge Orpheon.",\n        objectives: ["Trouver un guide capable de mener jusqu'au Trône du Jugement.", "Traverser l'Allée des Tombeaux et écouter les âmes qui y résident.", "Présenter les preuves de son parcours au Juge Orpheon.", "Répondre à son jugement et affronter l'épreuve qu'il impose.", "Accepter ou contester la décision et en assumer les conséquences."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 7,
        nextQuestTitle: "Ch.8 : Le Secret de l'Idée du Mal",
        rank_required: "A",
        reward_col: 30000,
        reward_xp: 20000,
        unlockedRegion: "Abysse Inférieur"
    },
    {
        title: "Ch.8 : Le Secret de l'Idée du Mal",
        description: "Découvre la source du désespoir des mortels scellée dans le Miroir Déformé.",
        objective: "Pénètre dans le Miroir Déformé et confronte le Héraut Void.",\n        objectives: ["Rassembler des témoignages sur les distorsions du Miroir.", "Trouver l'accès au Miroir Déformé.", "Résoudre les énigmes de reflets sans perdre ses repères.", "Découvrir la vérité cachée derrière les visions.", "Confronter le Héraut Void et décider du sort des révélations."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 8,
        nextQuestTitle: "Ch.9 : La Révolution de la Renaissance",
        rank_required: "A",
        reward_col: 60000,
        reward_xp: 40000,
        unlockedRegion: "Royaume Céleste"
    },
    {
        title: "Ch.9 : La Révolution de la Renaissance",
        description: "Rassemble les dirigeants des 17 Royaumes d'ATR pour l'ultime bataille contre l'Éclipse.",
        objective: "Obtiens le ralliement de l'Empereur Valerius II et déclenche la mobilisation générale.",\n        objectives: ["Réunir des preuves de la menace qui approche.", "Rencontrer l'Empereur Valerius II et présenter la situation.", "Négocier avec plusieurs représentants de royaumes aux intérêts divergents.", "Résoudre au moins une opposition diplomatique majeure.", "Obtenir le ralliement impérial et transmettre l'ordre de mobilisation."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 9,
        nextQuestTitle: "Ch.10 : L'Apothéose de Caelum",
        rank_required: "S",
        reward_col: 100000,
        reward_xp: 80000,
        unlockedRegion: "Origine de l'Existence"
    },
    {
        title: "Ch.10 : L'Apothéose de Caelum",
        description: "L'ultime chapitre de la Causalité. Brise le cycle de la Renaissance et affronte l'Entité Primordiale.",
        objective: "Défie l'Entité Primordiale au Zénith Absolu et accomplis ton destin ultime.",\n        objectives: ["Atteindre le Zénith Absolu et découvrir les règles de ce lieu.", "Rassembler les éléments nécessaires pour briser le cycle.", "Affronter les gardiens de la causalité.", "Confronter l'Entité Primordiale.", "Faire un choix final et en vivre les conséquences dans le monde."],
        type: "main_mandatory",
        chain: "La Renaissance de la Causalité",
        step: 10,
        nextQuestTitle: null,
        rank_required: "S",
        reward_col: 250000,
        reward_xp: 200000,
        unlockedRegion: "Caelum Universel"
    }
];

/**
 * Initializes and assigns the active mandatory main quest to a player if missing.
 * @param {Object} player Sequelize Player instance
 * @returns {Promise<Object>} Active main quest object
 */
async function getOrAssignMandatoryMainQuest(player) {
    // Seed main quests in database if needed
    for (const qData of MANDATORY_MAIN_QUESTS) {
        const { unlockedRegion, ...dbFields } = qData;
        const [questRecord, created] = await Quest.findOrCreate({
            where: { title: qData.title },
            defaults: dbFields
        });
        // Keep the canonical multi-step design synchronized without touching
        // player progress, rewards already earned, or unrelated quest records.
        if (!created) {
            await questRecord.update({
                objective: dbFields.objective,
                objectives: dbFields.objectives,
                description: dbFields.description,
                type: dbFields.type,
                chain: dbFields.chain,
                step: dbFields.step,
                nextQuestTitle: dbFields.nextQuestTitle,
                rank_required: dbFields.rank_required
            });
        }
    }

    // Check existing in-progress mandatory main quest
    const playerQuests = await PlayerQuest.findAll({
        where: { PlayerWhatsappId: player.whatsappId }
    });

    const activeMainPq = playerQuests.find(pq => pq.status === 'in_progress' || pq.status === 'active');
    if (activeMainPq) {
        const quest = await Quest.findByPk(activeMainPq.QuestId);
        if (quest && quest.type === 'main_mandatory') {
            return { quest, playerQuest: activeMainPq };
        }
    }

    // Find the next uncompleted mandatory chapter for the player
    const completedQuestIds = playerQuests.filter(pq => pq.status === 'completed').map(pq => pq.QuestId);

    let targetMainQuest = null;
    for (const qData of MANDATORY_MAIN_QUESTS) {
        const qRecord = await Quest.findOne({ where: { title: qData.title } });
        if (qRecord && !completedQuestIds.includes(qRecord.id)) {
            targetMainQuest = qRecord;
            break;
        }
    }

    if (!targetMainQuest) {
        // Fallback to Chapter 1
        targetMainQuest = await Quest.findOne({ where: { title: MANDATORY_MAIN_QUESTS[0].title } });
    }

    // Assign the mandatory quest using direct PlayerQuest creation
    let pq = await PlayerQuest.findOne({
        where: { PlayerWhatsappId: player.whatsappId, QuestId: targetMainQuest.id }
    });
    if (!pq) {
        try {
            pq = await PlayerQuest.create({
                PlayerWhatsappId: player.whatsappId,
                QuestId: targetMainQuest.id,
                status: 'in_progress',
                progress: 0,
                metadata: { objectiveProgress: Array.isArray(targetMainQuest.objectives) ? targetMainQuest.objectives.map(() => false) : [] }
            });
        } catch (e) {
            pq = await PlayerQuest.findOne({
                where: { PlayerWhatsappId: player.whatsappId }
            });
        }
    } else if (pq && pq.status !== 'in_progress') {
        await pq.update({ status: 'in_progress' });
    }

    return { quest: targetMainQuest, playerQuest: pq };
}

/**
 * Checks if a player is authorized to travel to a target region based on mandatory quest progression.
 * @param {Object} player Sequelize Player
 * @param {string} targetLocation Target region name
 * @returns {Promise<{ allowed: boolean, reason: string }>}
 */
async function verifyRegionAccess(player, targetLocation) {
    if (player.isGod) return { allowed: true, reason: "" };

    const { quest } = await getOrAssignMandatoryMainQuest(player);
    const currentStep = quest ? quest.step : 1;

    // Region requirements map
    const regionRequirements = {
        "Empire Impérial d'Elion": 1,
        "Royaume de Valkyrr": 2,
        "Gheno souterrain": 3,
        "Forêt de l'Éveil": 4,
        "Interstice": 5,
        "Nécropolis": 6,
        "Abysse Inférieur": 7,
        "Royaume Céleste": 8,
        "Origine de l'Existence": 9
    };

    const reqStep = regionRequirements[targetLocation];
    if (reqStep && currentStep < reqStep) {
        return {
            allowed: false,
            reason: `🔒 **RÉGION VERROUILLÉE PAR L'HISTOIRE OBLIGATOIRE !**\n\nTu dois d'abord accomplir la Quête Principale : **« ${quest.title} »** pour débloquer l'accès à la région : **${targetLocation}**.`
        };
    }

    return { allowed: true, reason: "" };
}

async function getNPCRelationship(playerWhatsappId, npcId, npcName = '') {
    const numericNpcId = typeof npcId === 'number' ? npcId : (parseInt(npcId, 10) || 1);
    let rel = await NPCRelationship.findOne({
        where: { PlayerWhatsappId: playerWhatsappId, NPCId: numericNpcId }
    });
    if (!rel) {
        rel = await NPCRelationship.create({
            PlayerWhatsappId: playerWhatsappId,
            NPCId: numericNpcId,
            trust: 50,
            respect: 50,
            fear: 0,
            reputation: 50
        });
    }
    return rel;
}

async function updateNPCRelationship(playerWhatsappId, npcId, npcName, changes = {}) {
    const rel = await getNPCRelationship(playerWhatsappId, npcId, npcName);
    const newTrust = Math.min(100, Math.max(0, rel.trust + (changes.trust || 0)));
    const newRespect = Math.min(100, Math.max(0, rel.respect + (changes.respect || 0)));
    const newFear = Math.min(100, Math.max(0, rel.fear + (changes.fear || 0)));
    const newReputation = Math.min(100, Math.max(0, rel.reputation + (changes.reputation || 0)));

    await rel.update({
        trust: newTrust,
        respect: newRespect,
        fear: newFear,
        reputation: newReputation
    });
    return rel;
}

module.exports = {
    MANDATORY_MAIN_QUESTS,
    getOrAssignMandatoryMainQuest,
    verifyRegionAccess,
    getNPCRelationship,
    updateNPCRelationship
};
