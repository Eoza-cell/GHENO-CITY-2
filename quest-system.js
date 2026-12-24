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

const WORLD_SIDE_QUESTS = [
 {title:'Les lettres disparues d’Eldoria',description:'Un archiviste de la capitale attend une correspondance officielle qui n’est jamais arrivée.',objective:'Retrouver les lettres et établir pourquoi le courrier a disparu.',type:'SIDE',rank_required:'F',reward_col:250,reward_xp:120,location:"Empire Impérial d'Elion",zone:'Eldoria',subLocation:'Archives Impériales',objectives:['Parler à l’archiviste et obtenir la dernière destination connue du courrier.','Se rendre au relais de Riverbend et interroger les personnes présentes.','Examiner les traces et retrouver le paquet de lettres.','Rapporter les lettres à l’archiviste et découvrir ce qu’elles contiennent.']},
 {title:'Le signal de Sparkwell',description:'Les balises de la ville technologique envoient un signal irrégulier qui inquiète les habitants.',objective:'Identifier la panne et rétablir le signal de la balise.',type:'SIDE',rank_required:'E',reward_col:450,reward_xp:220,location:'Royaume de Valkyrr',zone:'Sparkwell',subLocation:'Poste de Contrôle',objectives:['Rencontrer l’ingénieure de garde et écouter son rapport.','Rejoindre la balise et examiner ses conduits de mana.','Retrouver le composant manquant dans les ateliers voisins.','Installer le composant et vérifier la stabilité du signal.']},
 {title:'Dette au Marché Noir',description:'Un intermédiaire de Gheno cherche à récupérer un registre disparu avant qu’une faction rivale ne le trouve.',objective:'Retrouver le registre et décider comment régler le différend.',type:'SIDE',rank_required:'E',reward_col:500,reward_xp:240,location:'Gheno souterrain',zone:'Marché Noir',subLocation:'Marché Noir',objectives:['Parler à l’intermédiaire et comprendre les termes de la dette.','Trouver le dernier témoin qui a vu le registre.','Explorer les passages indiqués et récupérer le registre.','Négocier sa restitution et assumer les conséquences du choix.']},
 {title:'La source silencieuse',description:'Une source sacrée de la Forêt de l’Éveil a cessé de chanter et les plantes voisines dépérissent.',objective:'Comprendre le trouble de la source et restaurer son équilibre.',type:'SIDE',rank_required:'E',reward_col:480,reward_xp:230,location:'Forêt de l’Éveil',zone:'Sources d’Argent',subLocation:'Source Ancienne',objectives:['Rencontrer la gardienne de la source et écouter ses observations.','Se rendre au bassin supérieur et examiner l’eau et les racines.','Identifier ce qui bloque le courant naturel.','Restaurer le passage et informer la gardienne du résultat.']},
 {title:'Le phare éteint',description:'Le phare d’Écume ne guide plus les navires et plusieurs équipages refusent de prendre la mer.',objective:'Rallumer le phare et sécuriser la route maritime.',type:'SIDE',rank_required:'F',reward_col:300,reward_xp:150,location:'Archipel des Murmures',zone:'Phare d’Écume',subLocation:'Salle de la Lentille',objectives:['Parler au gardien du phare et comprendre la panne.','Rejoindre la salle de la lentille au sommet de la tour.','Retrouver la pièce de rechange dans les réserves du quai.','Remettre le mécanisme en fonction et prévenir les marins.']},
 {title:'Les traces du Pic',description:'Des chasseurs ont découvert des traces inhabituelles près du Pic du Prédateur.',objective:'Identifier l’origine des traces et rapporter les informations au clan.',type:'SIDE',rank_required:'F',reward_col:320,reward_xp:160,location:'Terres Bestiales',zone:'Pic du Prédateur',subLocation:'Sentier des Crêtes',objectives:['Interroger le pisteur qui a découvert les empreintes.','Suivre les traces jusqu’au premier point d’observation.','Examiner le territoire et identifier la créature ou le phénomène.','Rapporter les preuves au camp des chasseurs.']},
 {title:'Le défi des forges',description:'Un maître-forgeron d’Orkh cherche un apprenti capable de retrouver un minerai rare et de comprendre ses propriétés.',objective:'Apporter le minerai et réussir l’épreuve artisanale.',type:'SIDE',rank_required:'E',reward_col:520,reward_xp:260,location:"Bastion d'Orkh",zone:'Fort-Sang',subLocation:'Forges de Fort-Sang',objectives:['Rencontrer le maître-forgeron et apprendre quel minerai est nécessaire.','Se rendre aux Mines Rouges et localiser le filon indiqué.','Rapporter un échantillon sans détériorer sa qualité.','Assister à la forge et réussir l’épreuve de précision.']},
 {title:'L’écho de la galerie',description:'Les mineurs de Forge-Profonde entendent un écho anormal dans une galerie condamnée.',objective:'Explorer la galerie et déterminer si elle peut être rouverte.',type:'SIDE',rank_required:'F',reward_col:350,reward_xp:170,location:'Montagnes de Iron',zone:'Forge-Profonde',subLocation:'Galerie des Cristaux',objectives:['Parler au contremaître et obtenir le plan de la galerie.','Se rendre à l’entrée condamnée et examiner les soutènements.','Retrouver l’outil de mesure perdu par l’équipe précédente.','Présenter les observations au contremaître et décider de la suite.']},
 {title:'La caravane retardée',description:'Une caravane attendue à Oasis d’Or n’est jamais arrivée au rendez-vous.',objective:'Retrouver la caravane et faire parvenir son chargement à destination.',type:'SIDE',rank_required:'F',reward_col:330,reward_xp:165,location:"Désert d'Ambre",zone:'Oasis d’Or',subLocation:'Caravansérail',objectives:['Interroger le responsable de la caravane sur son itinéraire.','Rejoindre le dernier point de halte connu.','Examiner les traces et retrouver les marchandises égarées.','Ramener le chargement ou négocier une nouvelle livraison.']},
 {title:'Les lanternes de Vharos',description:'Le gardien d’un ancien cimetière affirme que plusieurs lanternes funéraires ont perdu leur lumière.',objective:'Découvrir pourquoi les lanternes se sont éteintes et rétablir le rituel.',type:'SIDE',rank_required:'E',reward_col:550,reward_xp:275,location:'Dominion Noir de Vharos',zone:'Champs Éternels',subLocation:'Cimetière des Veilleurs',objectives:['Rencontrer le gardien et écouter l’histoire des lanternes.','Visiter les tombes concernées et relever les noms effacés.','Retrouver les souvenirs ou objets liés aux défunts.','Rétablir le rituel avec le gardien et consigner les noms retrouvés.']},
 {title:'Le souvenir incomplet',description:'Une âme de Nécropolis ne parvient plus à se rappeler son dernier souvenir.',objective:'Retrouver le fragment manquant et le présenter au Juge.',type:'SIDE',rank_required:'D',reward_col:900,reward_xp:450,location:'Nécropolis',zone:'Allée des Tombeaux',subLocation:'Archives des Âmes',objectives:['Parler à l’âme et recueillir les détails de son souvenir.','Consulter les Archives des Âmes pour retrouver une trace.','Identifier le lieu lié au fragment manquant.','Présenter le souvenir reconstitué au Juge Orpheon.']},
 {title:'Les fragments du pont',description:'Le Pont des Fractures perd ses fragments et devient de plus en plus difficile à traverser.',objective:'Stabiliser un passage sûr et prévenir les voyageurs.',type:'SIDE',rank_required:'C',reward_col:1500,reward_xp:750,location:"L'Interstice",zone:'Ravin des Âmes',subLocation:'Pont des Fractures',objectives:['Rencontrer le guide qui surveille le passage.','Rejoindre les fragments détachés et observer leur mouvement.','Récupérer les marques nécessaires à l’ancrage du pont.','Stabiliser un passage et avertir les voyageurs des limites restantes.']},
 {title:'Le reflet manquant',description:'Un conservateur de la Cité de Verre a perdu un reflet essentiel à une ancienne fresque.',objective:'Retrouver le reflet et restaurer la fresque.',type:'SIDE',rank_required:'D',reward_col:950,reward_xp:470,location:'Cité de Verre',zone:'Palais des Reflets',subLocation:'Galerie des Reflets',objectives:['Rencontrer le conservateur et examiner la fresque.','Explorer le Labyrinthe de Cristal pour retrouver la trace du reflet.','Identifier le miroir qui déforme la mémoire de la galerie.','Récupérer le prisme et restaurer la fresque avec le conservateur.']},
 {title:'Le jardin suspendu',description:'Une partie des Jardins d’Éther perd sa lumière et menace de se détacher des îles célestes.',objective:'Comprendre le déséquilibre et préserver le jardin.',type:'SIDE',rank_required:'D',reward_col:1100,reward_xp:550,location:'Royaume Céleste',zone:'Jardins d’Éther',subLocation:'Terrasse des Nuages',objectives:['Rencontrer le jardinier céleste et apprendre ce qui a changé.','Inspecter les bassins et les racines des jardins suspendus.','Retrouver la graine ancienne conservée dans le sanctuaire.','Réactiver le jardin et vérifier la stabilité de l’île.']},
 {title:'La flamme contenue',description:'Une flamme ancienne du Bastion du Pêché devient instable et inquiète les gardiens.',objective:'Retrouver le sceau manquant et stabiliser la flamme.',type:'SIDE',rank_required:'C',reward_col:1600,reward_xp:800,location:'Abysse Inférieur',zone:'Bastion du Pêché',subLocation:'Sanctuaire des Flammes',objectives:['Parler au sentinelle et obtenir l’histoire du sceau.','Se rendre au sanctuaire et examiner les runes.','Retrouver le fragment de sceau dans les salles voisines.','Réunir les fragments et vérifier que la flamme est stabilisée.']},
 {title:'Le fragment du temps',description:'Un archiviste de l’Origine a détecté une anomalie dans les anneaux de l’Observatoire du Temps.',objective:'Étudier l’anomalie et décider du sort du fragment temporel.',type:'SIDE',rank_required:'S',reward_col:5000,reward_xp:2500,location:"Origine de l'Existence",zone:'Observatoire du Temps',subLocation:'Salle des Anneaux',objectives:['Rencontrer l’archiviste et examiner les relevés temporels.','Rejoindre la Salle des Anneaux et observer le phénomène.','Recueillir l’écho temporel sans perturber les autres anneaux.','Choisir de préserver, sceller ou restituer le fragment et expliquer ce choix.']},
 {title:'Les cloches du matin',description:'Les cloches de la Cité de l’Aube ne sonnent plus à l’heure du premier rayon.',objective:'Réparer le mécanisme et restaurer la cérémonie du matin.',type:'SIDE',rank_required:'D',reward_col:1000,reward_xp:500,location:"Cité de l'Aube",zone:'Tour du Matin',subLocation:'Chambre des Cloches',objectives:['Parler au gardien des cloches et comprendre le retard.','Monter à la Chambre des Cloches et examiner le mécanisme.','Retrouver la pièce manquante dans les ateliers du palais.','Réparer le mécanisme et assister à la prochaine sonnerie.']}
];

/**
 * Initializes and assigns the active mandatory main quest to a player if missing.
 * @param {Object} player Sequelize Player instance
 * @returns {Promise<Object>} Active main quest object
 */
async function getOrAssignMandatoryMainQuest(player) {
    // Seed the regional side-quest board once; existing player progress is never overwritten.
    for (const sideQuest of WORLD_SIDE_QUESTS) {
        await Quest.findOrCreate({
            where: { title: sideQuest.title },
            defaults: { ...sideQuest, objectives: sideQuest.objectives }
        });
    }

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
    MANDATORY_MAIN_QUESTS,\n    WORLD_SIDE_QUESTS,
    getOrAssignMandatoryMainQuest,
    verifyRegionAccess,
    getNPCRelationship,
    updateNPCRelationship
};
