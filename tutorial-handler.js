const fs = require('fs');
const path = require('path');
const { generateClassSelectionImage } = require('./class-visualizer');
const { generateLinkStartImage } = require('./start-image-generator');
const { generateProfileCard } = require('./profile-generator');
const { sendWithImage } = require('./message-handler');
const { callAI } = require('./ai-utils');
const { Skill, Op, PlayerMemory } = require('./database');
const { buildCharacterPortraitBoard, getCharacterPortraitChoices } = require('./character-portrait-board');
const { retrieveInstructorKnowledge } = require('./instructor-rag');

async function startTutorial(sock, jid, player) {
    // The first registration form already collected name, identity, age and appearance.
    // Continue directly to class selection; do not restart a second identity wizard.
    await player.update({ tutorialStep: 1, mode: 'creation' });

    const welcomeText = "╔════════════════════════════╗\n" +
                        "     ⚡ AFTER THE REBIRTH ⚡\n" +
                        "        CRÉATION DU PERSONNAGE\n" +
                        "╚════════════════════════════╝\n\n" +
                        "La Matrice a validé ton identité. Ton dossier est prêt.\n\n" +
                        "📁 *PHASE 5/5 — VOIE DE COMBAT*\n\n" +
                        "Choisis la classe qui définira ton style de combat :\n" +
                        "⚔️ Guerrier   🔮 Mage   🗡️ Assassin\n" +
                        "🏹 Archer     ✝️ Prêtre  🧘 Moine\n" +
                        "🛡️ Paladin    🌀 Invocateur\n" +
                        "💀 Nécromancien  ⚔️ Samouraï\n" +
                        "🐉 Chevalier-Dragon  ⚗️ Alchimiste  🎵 Barde\n\n" +
                        "_Réponds par le nom de la classe choisie._";

    try {
        const introImg = await generateLinkStartImage();
        await sock.sendMessage(jid, { image: introImg, caption: "⚡ INITIALISATION DU SYSTÈME..." });

        const imageBuffer = await generateClassSelectionImage();
        await sock.sendMessage(jid, { image: imageBuffer, caption: welcomeText });
    } catch (error) {
        console.error("[TUTORIAL] Erreur d'envoi du menu de classe:", error.message);
        await sock.sendMessage(jid, { text: welcomeText + "\n\n⚠️ Le visuel n'a pas pu être chargé, mais tu peux choisir ta classe normalement." });
    }
}

async function handleTutorialAction(sock, message, player, actionText) {
    const jid = message.key.remoteJid;
    console.log(`[TUTORIAL] Step: ${player.tutorialStep}, Action: "${actionText}"`);

    // ═══════════════════════════════════════════════════════════════
    // CHARACTER CREATOR — identity first, then appearance, origin and build.
    // ═══════════════════════════════════════════════════════════════
    if (player.tutorialStep === 0.1) {
        const name = String(actionText || '').trim().replace(/[^\p{L}\p{N} '\-_.]/gu, '').slice(0, 24);
        if (name.length < 2) {
            await sock.sendMessage(jid, { text: "⚠️ *IDENTITÉ INVALIDE*\nChoisis un nom RP de 2 à 24 caractères." });
            return;
        }
        await player.update({ name, tutorialStep: 0.2 });
        await sock.sendMessage(jid, { text:
            "╔═══ 🧬 IDENTITÉ ENREGISTRÉE ═══╗\n" +
            "👤 *" + name + "*\n╚════════════════════════════╝\n\n" +
            "📁 *PHASE 2/5 — IDENTITÉ SOCIALE*\n" +
            "Comment ton personnage se présente-t-il ?\n\n" +
            "• Homme\n• Femme\n• Autre / Non précisé\n\n" +
            "_Tu peux simplement écrire ton choix._"
        });
        return;
    }

    if (player.tutorialStep === 0.2) {
        const lower = String(actionText || '').toLowerCase();
        let gender = 'Non précisé';
        if (/\b(homme|masculin|garcon)\b/.test(lower)) gender = 'Homme';
        else if (/\b(femme|feminin|fille)\b/.test(lower)) gender = 'Femme';
        await player.update({ gender, tutorialStep: 0.3 });
        await sock.sendMessage(jid, { text:
            "📁 *PHASE 3/5 — APPARENCE*\n\n" +
            "Décris ton personnage en quelques lignes : cheveux, yeux, silhouette, style vestimentaire ou signes distinctifs.\n\n" +
            "🎨 *Exemple :* Cheveux noirs courts, yeux dorés, manteau sombre et cicatrice sur la joue.\n\n" +
            "_Cette description servira au profil et aux visuels du personnage._"
        });
        return;
    }

    if (player.tutorialStep === 0.3) {
        const description = String(actionText || '').trim().slice(0, 600);
        await player.update({
            characterDescription: description || 'Apparence encore inconnue.',
            tutorialStep: 0.35
        });
        try {
            const board = await buildCharacterPortraitBoard();
            if (board.buffer && board.choices.length) {
                await sock.sendMessage(jid, {
                    image: board.buffer,
                    caption: "🎨 *PHASE 3/5 — CHOIX DU VISAGE*\n\nVoici plusieurs portraits de référence. Réponds avec un numéro de 1 à " + board.choices.length + ". Ton descriptif physique reste enregistré ; ce portrait servira de base visuelle."
                });
            } else {
                await player.update({ tutorialStep: 0.4 });
                await sock.sendMessage(jid, { text: "🎨 Aucun portrait du pack n'est disponible pour le moment. Ton apparence écrite est conservée.\n\n📁 *PHASE 4/5 — ORIGINE*\nQuelle est l'origine de ton personnage ?\n1️⃣ Humain\n2️⃣ Elfe\n3️⃣ Nain\n4️⃣ Homme-bête\n5️⃣ Autre origine autorisée par le lore." });
            }
        } catch (visualError) {
            console.warn('[CHARACTER CREATOR] Portrait board unavailable:', visualError.message);
            await player.update({ tutorialStep: 0.4 });
            await sock.sendMessage(jid, { text: "Ton apparence est enregistrée.\n\n📁 *PHASE 4/5 — ORIGINE*\nQuelle est l'origine de ton personnage ?\n1️⃣ Humain\n2️⃣ Elfe\n3️⃣ Nain\n4️⃣ Homme-bête\n5️⃣ Autre origine autorisée par le lore." });
        }
        return;
    }

    if (player.tutorialStep === 0.35) {
        const choices = getCharacterPortraitChoices();
        const match = String(actionText || '').trim().match(/^([1-6])$/);
        const selected = match ? choices.find(item => item.number === Number(match[1])) : null;
        if (!selected) {
            await sock.sendMessage(jid, { text: "⚠️ Choix invalide. Réponds par un numéro visible sur la planche (1 à " + choices.length + ")." });
            return;
        }
        await player.update({ characterPortrait: selected.slug, tutorialStep: 0.4 });
        await sock.sendMessage(jid, { text:
            "🖼️ *Portrait enregistré :* " + String(selected.number).padStart(2, '0') + "\n\n" +
            "📁 *PHASE 4/5 — ORIGINE*\n\n" +
            "Quelle est l'origine de ton personnage ?\n\n" +
            "1️⃣ Humain\n2️⃣ Elfe\n3️⃣ Nain\n4️⃣ Homme-bête\n5️⃣ Autre origine autorisée par le lore\n\n" +
            "💡 Tu peux écrire directement le nom de l'origine."
        });
        return;
    }

    if (player.tutorialStep === 0.4) {
        const rawRace = String(actionText || '').trim();
        const lower = rawRace.toLowerCase();
        let race = 'Humain';
        if (lower.includes('elf')) race = 'Elfe';
        else if (lower.includes('nain')) race = 'Nain';
        else if (lower.includes('bête') || lower.includes('animal')) race = 'Homme-bête';
        else if (rawRace.length >= 2 && rawRace.length <= 40) race = rawRace;

        await player.update({ race, tutorialStep: 1 });

        await sock.sendMessage(jid, { text:
            "╔════════════════════════════╗\n" +
            "      🧬 PROFIL INITIAL PRÊT\n" +
            "╚════════════════════════════╝\n\n" +
            "👤 *Nom :* " + player.name + "\n" +
            "🧬 *Origine :* " + race + "\n\n" +
            "📁 *PHASE 5/5 — VOIE DE COMBAT*\n\n" +
            "Choisis une classe :\n" +
            "⚔️ Guerrier   🔮 Mage   🗡️ Assassin\n" +
            "🏹 Archer     ✝️ Prêtre  🧘 Moine\n" +
            "🛡️ Paladin    🌀 Invocateur\n" +
            "💀 Nécromancien  ⚔️ Samouraï\n" +
            "🐉 Chevalier-Dragon  ⚗️ Alchimiste  🎵 Barde\n\n" +
            "_Ton choix définit ton équipement et ton orientation initiale._"
        });
        return;
    }

    if (player.tutorialStep === 1.5) {
        const lowerAction = actionText.toLowerCase();
        let derivative = "Équilibré";
        let bonus = { strength: 0, defense: 0, luck: 0, intelligence: 0, agility: 0 };

        if (lowerAction.includes("berserker")) {
            derivative = "Berserker";
            bonus.strength = 15;
            bonus.defense = -5;
        } else if (lowerAction.includes("tank")) {
            derivative = "Tank";
            bonus.defense = 20;
            bonus.agility = -5;
        } else if (lowerAction.includes("sniper") || lowerAction.includes("assassin")) {
            derivative = "Sniper/Assassin";
            bonus.luck = 15;
            bonus.health = -10;
        } else if (lowerAction.includes("tacticien")) {
            derivative = "Tacticien";
            bonus.intelligence = 10;
            bonus.mana = 30;
        }

        await player.update({
            derivative: derivative,
            tutorialStep: 1.7, // Move to Occupation selection
            strength: player.strength + bonus.strength,
            defense: player.defense + bonus.defense,
            intelligence: player.intelligence + bonus.intelligence,
            agility: player.agility + (bonus.agility || 0),
            luck: player.luck + (bonus.luck || 0)
        });

        const nextText = `Superviseur : 'Style ${derivative} enregistré.'\n\n` +
                         "Il te regarde avec indifférence.\n\n" +
                         "'Le combat n'est pas tout dans cette vie. Quelle sera ta place dans la société d'Aetherys ?'\n\n" +
                         "1. **Artisan** (Forge et création)\n" +
                         "2. **Commerçant** (Économie et négoce)\n" +
                         "3. **Politicien** (Influence et pouvoir social)\n" +
                         "4. **Chercheur** (Connaissance et science)\n" +
                         "5. **Simple Citoyen** (Polyvalence modeste)\n\n" +
                         "Réponds par le nom de ton métier choisi.";

        try {
            const profileCard = await generateProfileCard(player);
            await sock.sendMessage(jid, { image: profileCard, caption: `📇 *STATUT DE LA MATRICE - PHASE 2*\n\nStyle ${derivative} enregistré.` });
        } catch (e) {}

        await sock.sendMessage(jid, { text: nextText });
        return;
    }

    if (player.tutorialStep === 1.7) {
        const lowerAction = actionText.toLowerCase();
        let occupation = "Simple Citoyen";
        let bonus = { intelligence: 0, luck: 0, col: 0, influence: 0 };

        if (lowerAction.includes("artisan")) {
            occupation = "Artisan";
            bonus.intelligence = 5;
            bonus.col = 200;
        } else if (lowerAction.includes("commerçant")) {
            occupation = "Commerçant";
            bonus.luck = 10;
            bonus.col = 500;
        } else if (lowerAction.includes("politicien")) {
            occupation = "Politicien";
            bonus.influence = 20;
            bonus.intelligence = 10;
        } else if (lowerAction.includes("chercheur")) {
            occupation = "Chercheur";
            bonus.intelligence = 15;
        }

        await player.update({
            occupation: occupation,
            influence: bonus.influence,
            intelligence: player.intelligence + bonus.intelligence,
            luck: player.luck + bonus.luck,
            col: player.col + bonus.col,
            tutorialStep: 1.8 // Move to Gift selection
        });

        const nextText = `Superviseur : 'Un ${occupation}... C'est noté.'\n\n` +
                         "Il s'arrête un instant, observant un écran de diagnostic.\n\n" +
                         "'Le système détecte une anomalie mineure dans ton code génétique. Nous pouvons la stabiliser de trois manières différentes. Choisis ton **Don Initial** :'\n\n" +
                         "1. **Instinct de Survie** (+20 PV Max)\n" +
                         "2. **Flux d'Éther** (+20 PM Max)\n" +
                         "3. **Surcharge de Potentiel** (+5 SP immédiats)\n\n" +
                         "Réponds par le nom du don choisi.";

        try {
            const profileCard = await generateProfileCard(player);
            await sock.sendMessage(jid, { image: profileCard, caption: `📇 *STATUT DE LA MATRICE - PHASE 3*\n\nOccupation: ${occupation}` });
        } catch (e) {}

        await sock.sendMessage(jid, { text: nextText });
        return;
    }

    if (player.tutorialStep === 1.8) {
        const lowerAction = actionText.toLowerCase();
        let gift = "Aucun";
        let bonus = { maxHealth: 0, maxMana: 0, skillPoints: 0 };

        if (lowerAction.includes("instinct")) {
            gift = "Instinct de Survie";
            bonus.maxHealth = 20;
        } else if (lowerAction.includes("éther")) {
            gift = "Flux d'Éther";
            bonus.maxMana = 20;
        } else if (lowerAction.includes("surcharge")) {
            gift = "Surcharge de Potentiel";
            bonus.skillPoints = 5;
        }

        await player.update({
            maxHealth: player.maxHealth + bonus.maxHealth,
            health: player.health + bonus.maxHealth,
            maxMana: player.maxMana + bonus.maxMana,
            mana: player.mana + bonus.maxMana,
            skillPoints: player.skillPoints + bonus.skillPoints,
            tutorialTurns: 0,
            tutorialStep: 2,
            mode: 'creation'
        });

        const nextText = `Superviseur : 'Don ${gift} activé. Ton profil est maintenant complet.'\n\n` +
                         `*GÉNÉRATION FINALE DU PROFIL...*\n\n` +
                         "Il appuie sur un bouton et le sol se dérobe. Tu tombes dans une simulation de combat.\n\n" +
                         "Instructeur : 'Debout, vermisseau ! Tu n'es personne ici, mais si tu ne veux pas mourir, apprends à te battre !'\n\n" +
                         "--- 💡 *CONSEIL DE SURVIE* --- \n" +
                         "Décris tes actions avec précision (membre utilisé, cible). L'IA est impitoyable.";

        try {
            const profileCard = await generateProfileCard(player);
            await sock.sendMessage(jid, { image: profileCard, caption: "📇 *TON PROFIL COMPLET*" });

            let bossImage;
            try {
                bossImage = fs.readFileSync(path.join('assets', 'tutorial_boss.jpg'));
                await sock.sendMessage(jid, { image: bossImage, caption: nextText });
            } catch (e) {
                await sock.sendMessage(jid, { text: nextText });
            }
        } catch (error) {
            console.error("Error sending tutorial images:", error);
            await sock.sendMessage(jid, { text: nextText });
        }
        return;
    }

    if (player.tutorialStep === 1) {
        // Class selection logic
        const lowerAction = actionText.toLowerCase();
        const classes = {
            'guerrier': 'Guerrier',
            'mage': 'Mage',
            'assassin': 'Assassin',
            'archer': 'Archer',
            'prêtre': 'Prêtre',
            'moine': 'Moine',
            'paladin': 'Paladin',
            'invocateur': 'Invocateur',
            'nécromancien': 'Nécromancien',
            'samouraï': 'Samouraï',
            'chevalier-dragon': 'Chevalier-Dragon',
            'chevalier dragon': 'Chevalier-Dragon',
            'alchimiste': 'Alchimiste',
            'barde': 'Barde'
        };

        let chosenClass = null;
        for (const [key, value] of Object.entries(classes)) {
            if (lowerAction.includes(key)) {
                chosenClass = value;
                break;
            }
        }

        if (chosenClass) {
            // Family "Gacha" (1% - 10% - 25% - 75% interpretation)
            const roll = Math.random() * 100;
            let family = "Sans Famille";
            let familyBonus = { strength: 0, agility: 0, intelligence: 0, luck: 0, defense: 0 };

            if (roll < 1) { // 1% Royale
                family = "Famille Royale d'Elion";
                familyBonus = { strength: 25, agility: 25, intelligence: 25, luck: 25, defense: 25 };
            } else if (roll < 10) { // 9% Noble (Top 10%)
                family = "Maison de la Lame d'Argent";
                familyBonus = { strength: 15, agility: 15, intelligence: 15, luck: 15, defense: 15 };
            } else if (roll < 25) { // 15% Connue (Top 25%)
                family = "Clan des Loups d'Acier";
                familyBonus = { strength: 8, agility: 8, intelligence: 8, luck: 8, defense: 8 };
            }

            let startingItems = [];
            if (['Guerrier', 'Samouraï', 'Paladin', 'Chevalier-Dragon'].includes(chosenClass)) {
                startingItems = [{ name: 'Épée de Fer', quantity: 1 }, { name: 'Armure de Cuir', quantity: 1 }];
            } else if (['Mage', 'Invocateur', 'Nécromancien', 'Alchimiste', 'Prêtre'].includes(chosenClass)) {
                startingItems = [{ name: 'Bâton Apprenti', quantity: 1 }, { name: 'Robe en Tissu', quantity: 1 }];
            } else if (['Assassin', 'Archer'].includes(chosenClass)) {
                startingItems = [{ name: 'Dague Simple', quantity: 1 }, { name: 'Vêtements de Furtivité', quantity: 1 }];
            } else {
                startingItems = [{ name: 'Bâton de Voyage', quantity: 1 }, { name: 'Tunique Simple', quantity: 1 }];
            }

            console.log(`[TUTORIAL] Class chosen: ${chosenClass}, Family: ${family}`);
            try {
                await player.update({
                    class: chosenClass,
                    family: family,
                    tutorialStep: 1.5, // Intermediate step for Derivative
                    inventory: startingItems,
                    strength: (chosenClass === 'Guerrier' || chosenClass === 'Paladin' || chosenClass === 'Samouraï') ? 20 + familyBonus.strength : 10 + familyBonus.strength,
                    intelligence: (chosenClass === 'Mage' || chosenClass === 'Invocateur' || chosenClass === 'Nécromancien' || chosenClass === 'Alchimiste') ? 20 + familyBonus.intelligence : 10 + familyBonus.intelligence,
                    agility: (chosenClass === 'Assassin' || chosenClass === 'Archer' || chosenClass === 'Moine') ? 20 + familyBonus.agility : 10 + familyBonus.agility,
                    luck: 5 + familyBonus.luck,
                    defense: 10 + familyBonus.defense
                });

                // Assign basic skills for the class (strictly capped at 5 starting techniques/skills)
                const basicSkills = await Skill.findAll({ where: { type: chosenClass } });
                const startingSkills = basicSkills.slice(0, 5);
                for (const s of startingSkills) {
                    await player.addSkill(s);
                    // Apply stat bonuses immediately
                    const bonuses = s.statBonuses || {};
                    for (const [stat, val] of Object.entries(bonuses)) {
                        if (['strength', 'agility', 'intelligence', 'luck', 'defense'].includes(stat)) {
                            await player.increment(stat, { by: val });
                        }
                    }
                }
                await player.reload();

                console.log(`[TUTORIAL] Player updated successfully.`);
            } catch (err) {
                console.error(`[TUTORIAL] Failed to update player:`, err);
                throw err;
            }

            let nextText = `Instructeur : 'Un ${chosenClass}, hein ? *DODODO!* Un choix qui en dit long sur ton tempérament.\n\n`;

            nextText += `*Dés de Destin lancés... 🎲 Résultat : ${roll.toFixed(1)}%*\n\n`;

            if (family !== "Sans Famille") {
                nextText += `Tiens... ce sceau sur ton épaule... Incroyable ! Tu appartiens à la **${family}** ! Ton sang est porteur d'une puissance latente qui surpasse le commun des mortels...'\n\n`;
            } else {
                nextText += `Tu n'as peut-être pas de nom illustre (75% de chance d'être "Sans Famille"), mais ta volonté semble d'acier.'\n\n`;
            }

            nextText += "Mais ce n'est pas tout. Chaque individu a un style qui lui est propre, une *dérivée* de ses capacités de base.\n\n" +
                        "Quel est ton style de combat de prédilection ?\n" +
                        "1. **Berserker** (Force brute)\n" +
                        "2. **Tank** (Défense)\n" +
                        "3. **Sniper/Assassin** (Agilité)\n" +
                        "4. **Tacticien/Mage de Soutien** (Intelligence)\n" +
                        "5. **Équilibré** (Polyvalence)\n\n" +
                        "Réponds par le nom du style choisi.";

            try {
                const profileCard = await generateProfileCard(player);
                await sock.sendMessage(message.key.remoteJid, { image: profileCard, caption: "📇 *STATUT DE LA MATRICE - PHASE 1*\n\nVoici ton enregistrement initial." });
            } catch (e) {
                console.error("Error sending mid-tutorial profile card:", e);
            }

            await sock.sendMessage(message.key.remoteJid, { text: nextText });
            return;
        } else {
            await sock.sendMessage(jid, { text: "Instructeur : 'Concentrate-toi ! Tu dois choisir une classe parmi les 13 disponibles (Guerrier, Mage, Assassin, Archer, Prêtre, Moine, Paladin, Invocateur, Nécromancien, Samouraï, Chevalier-Dragon, Alchimiste, Barde).'" });
            return;
        }
    }

    if (player.tutorialStep === 2) {
        // All natural-language actions now use the same combat referee.
        // This removes the keyword shortcut that treated movement as a completed exercise.
        const turnsSoFar = Math.max(0, Math.min(2, Number(player.tutorialTurns) || 0));
        const nextExchange = turnsSoFar + 1;
        let trainingHistory = [];
        try {
            trainingHistory = await PlayerMemory.findAll({
                where: { playerWhatsappId: player.whatsappId, category: 'tutorial_instructor' },
                order: [['createdAt', 'DESC']],
                limit: 6
            });
            trainingHistory = trainingHistory.reverse().map(entry => ({
                action: String(entry.action || '').slice(0, 500),
                result: String(entry.content || '').slice(0, 900)
            }));
        } catch (memoryError) {
            console.warn('[TUTORIAL] Instructor memory read failed:', memoryError.message);
        }
        const normalizedAction = String(actionText || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (/^next\b|^suivant\b|^[?.!]+$/.test(normalizedAction.trim())) {
            await sock.sendMessage(jid, { text: "L'Instructeur attend une action de ta part. Écris par exemple : « J'avance vers lui », « Je pare son mouvement » ou « J'attaque son torse avec ma dague droite »." });
            return;
        }
        const ragResult = await retrieveInstructorKnowledge({ actionText, player, history: trainingHistory, limit: 6 });
        const systemPrompt = `
Tu es l'Instructeur officiel de la simulation de GHENO CITY.
PERSONNAGES ET LIEU FIXES : le seul adversaire est l'Instructeur déjà présenté. Le combat se déroule dans la même arène d'entraînement. N'introduis jamais de colosse, cartel, garde, deuxième adversaire ou nouveau lieu. Ne change jamais l'identité de l'Instructeur.
Le joueur est un ${player.class} (${player.derivative}), métier : ${player.occupation}.
Statistiques réelles : FOR ${player.strength}, AGI ${player.agility}, INT ${player.intelligence}, DEF ${player.defense}, PV ${player.health}/${player.maxHealth}.
ÉTAPE PERSISTANTE : échange ${nextExchange}/3. Le nombre d'échanges validés est enregistré entre les messages.
HISTORIQUE RÉEL DES ÉCHANGES (du plus ancien au plus récent) :
${trainingHistory.length ? trainingHistory.map((entry, index) => (index + 1) + ". Action du joueur : " + entry.action + "\nRéaction précédente : " + entry.result).join("\n") : "Aucun échange précédent. Commence face au joueur à quelques mètres, en garde d'entraînement."}
CONNAISSANCES RÉCUPÉRÉES PAR LE RAG (référentiel de l'instructeur ; applique uniquement les règles pertinentes) :\n${ragResult.context}\nCONTINUITÉ : conserve exactement la distance, la posture, l'équilibre, les déplacements et la dernière action établis dans cet historique. Ne réinitialise jamais la scène entre deux messages. N'invente pas une nouvelle attaque ennemie sans lien avec la position précédente. Ne décris jamais les pensées, paroles ou décisions du joueur.
ARBITRAGE : lis toute l'action, pas seulement les premiers mots. Décompose les mouvements successifs (déplacement, feinte, invocation, attaque, saisie, immobilisation) et arbitre-les dans l'ordre. N'efface jamais une action décrite par le joueur et ne la remplace pas par une action différente. Compare statistiques, portée, mouvement, terrain, coûts en mana et temps de réaction. Une action impossible ou incompréhensible reçoit action_valid=false et une question courte ; aucun dégât ni progression dans ce cas.
INSTRUCTEUR COMBATTANT : l'Instructeur est un adversaire actif, pas un narrateur immobile. Il doit choisir et exécuter une décision crédible à chaque échange : observer, feinter, avancer, reculer, esquiver, parer, contre-attaquer, rompre une saisie ou exploiter une ouverture. Il agit selon la situation comme un joueur contrôlé par le moteur. Il peut être touché, déséquilibré, repoussé ou immobilisé si l'action du joueur le justifie ; il n'esquive pas automatiquement tout. Une immobilisation réussie reste acquise jusqu'à ce que l'Instructeur tente de s'en dégager lors d'un échange ultérieur.
COMBAT : une seule action et une réaction crédible par échange. L'Instructeur cherche à enseigner, pas à tuer. Pas d'attaque mortelle, pas de menace de mort, pas de blessure graphique, pas de fracture décrite. Les conséquences restent modérées et cohérentes.
PROGRESSION : n'annonce jamais la fin du tutoriel avant le troisième échange valide. Sur les échanges 1 et 2, laisse une ouverture concrète pour apprendre. Sur l'échange 3, conclus uniquement après avoir arbitré une action valide du joueur.
FORMAT : réponds uniquement avec ce JSON :
{"narrative":"...","action_valid":true,"health_change":0}
health_change est un entier entre -10 et 0 ; utilise 0 si aucune touche crédible n'a eu lieu. Ne modifie jamais les PV par narration seule.
`;
        const fullPrompt = `ÉCHANGE ${nextExchange}/3. PV actuels : ${player.health}/${player.maxHealth}. Action du joueur : ${actionText}`;

        try {
            const contentRaw = await callAI(systemPrompt, fullPrompt, {
                playerAction: true,
                allowEmergencyFallback: true,
                maxOutputTokens: 1400,
                reasoningBudget: 256,
                timeoutMs: 15000,
                totalTimeoutMs: 55000,
                temperature: 0.25
            });
            let aiResponse = { narrative: "", action_valid: false, health_change: 0 };
            const raw = typeof contentRaw === 'string' ? contentRaw : JSON.stringify(contentRaw || {});
            const firstBrace = raw.indexOf('{');
            const lastBrace = raw.lastIndexOf('}');
            let parsedSuccessfully = false;
            if (firstBrace >= 0 && lastBrace > firstBrace) {
                try {
                    const parsed = JSON.parse(raw.slice(firstBrace, lastBrace + 1));
                    if (parsed && typeof parsed === 'object' && typeof parsed.narrative === 'string') {
                        aiResponse = { ...aiResponse, ...parsed };
                        parsedSuccessfully = true;
                    }
                } catch (error) {
                    console.warn('[TUTORIAL] JSON parse failed:', error.message);
                }
            } else if (typeof contentRaw === 'object' && contentRaw && typeof contentRaw.narrative === 'string') {
                aiResponse = { ...aiResponse, ...contentRaw };
                parsedSuccessfully = true;
            }
            if (!parsedSuccessfully) {
                // Deterministic offline referee: AI providers can all be unavailable.
                // Do not turn a valid player action into a dead-end because JSON is absent.
                const intent = String(actionText || '').toLowerCase()
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const hasAction = /\b(attaque|attaquer|frappe|frapper|coup|pied|poing|jab|direct|crochet|uppercut|kick|genou|lance|tape|assene|assener|donne|pare|parade|bloque|bloquer|esquive|esquiver|recule|reculer|avance|avancer|approche|approcher|eloigne|eloigner|saisis|saisir|attrape|attraper|feinte|feinter|saute|sauter|roule|rouler|evite|eviter|invoque|invoquer|incante|incanter|vise|tente|cours|courir|marche|marcher|deplace|deplacer|fonce|foncer|garde|protege|proteger)\b/.test(intent);
                if (hasAction) {
                    const previous = trainingHistory[trainingHistory.length - 1];
                    let reaction;
                    if (/\b(pare|parade|bloque|bloquer|esquive|esquiver|evite|eviter|recule|reculer|garde|protege|proteger)\b/.test(intent)) {
                        reaction = "L'Instructeur observe ta défense et ajuste son angle. Il rompt le contact sans quitter ta portée, puis t'invite à enchaîner.";
                    } else if (/\b(attaque|attaquer|frappe|frapper|coup|pied|poing|jab|direct|crochet|uppercut|kick|genou|lance|tape|assene|assener|donne|charge|vise)\b/.test(intent)) {
                        reaction = "L'Instructeur réagit à ton attaque : il dévie le mouvement de son avant-bras et pivote d'un pas pour sortir de l'axe. Le contact est contrôlé ; aucun dégât sérieux n'est infligé. Il reste face à toi, désormais légèrement décalé sur ta droite.";
                    } else if (/\b(approche|approcher|avance|avancer|cours|courir|marche|marcher|fonce|foncer|deplace|deplacer)\b/.test(intent)) {
                        reaction = "Tu réduis la distance. L'Instructeur garde sa posture, se décale pour ne pas se laisser enfermer et te fait signe de poursuivre.";
                    } else if (/\b(feinte|feinter|saisis|saisir|attrape|attraper|saute|sauter|roule|rouler|invoque|invoquer|incante|incanter)\b/.test(intent)) {
                        reaction = "L'Instructeur lit ton mouvement et adapte sa garde sans interrompre l'exercice. Il conserve sa position relative et attend la suite de ton enchaînement.";
                    } else {
                        reaction = "L'Instructeur suit ton mouvement, ajuste sa garde et maintient la distance d'entraînement.";
                    }
                    aiResponse = {
                        narrative: reaction + (previous ? " Il tient compte de l'échange précédent et ne reprend pas la position initiale." : ""),
                        action_valid: true,
                        health_change: 0
                    };
                    parsedSuccessfully = true;
                    console.warn('[TUTORIAL] Deterministic local referee used (AI providers unavailable).');
                } else {
                    console.warn('[TUTORIAL] No AI response and no recognizable action; exchange not advanced.');
                    await sock.sendMessage(jid, { text: "L'Instructeur attend un mouvement précis : avance, recule, esquive, pare ou tente une attaque. Aucun progrès ni PV n'a été modifié." });
                    return;
                }
            }

            // Reliable local intent gate: provider JSON must not reject ordinary,
            // clearly expressed training actions. This also handles compound sequences.
            const localIntent = String(actionText || '').toLowerCase()
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .replace(/[’']/g, ' ');
            const movementIntent = /\b(avance|avancer|avances|recul|recule|reculer|approche|approcher|eloigne|eloigner|cours|courir|marche|marcher|deplace|deplacer|fonce|foncer)\b/.test(localIntent);
            const attackIntent = /\b(attaque|attaquer|frappe|frapper|coup|pied|poing|jab|direct|crochet|uppercut|kick|low kick|genou|lance|tape|assene|donne|vise|charge)\b/.test(localIntent);
            const defenseIntent = /\b(pare|parer|parade|bloque|bloquer|esquive|esquiver|evite|eviter|garde|protege|proteger)\b/.test(localIntent);
            const techniqueIntent = /\b(feinte|feinter|saisis|saisir|attrape|attraper|agrippe|agripper|saute|sauter|roule|rouler|invoque|invoquer|incante|incanter)\b/.test(localIntent);
            if (!aiResponse.action_valid && (movementIntent || attackIntent || defenseIntent || techniqueIntent)) {
                const parts = [];
                if (movementIntent) parts.push('Tu effectues le déplacement annoncé et ajustes ta distance.');
                if (attackIntent) parts.push('Tu engages la frappe annoncée ; l’Instructeur lit la trajectoire et répond par une garde adaptée.');
                if (defenseIntent) parts.push('Tu prends la défense annoncée ; l’Instructeur teste ta garde sans forcer le contact.');
                if (techniqueIntent) parts.push('Tu exécutes la technique annoncée ; l’Instructeur adapte son équilibre et sa position.');
                aiResponse = {
                    ...aiResponse,
                    narrative: parts.join(' ') + ' L’échange reste contrôlé et la position obtenue est conservée.',
                    action_valid: true,
                    health_change: 0
                };
                console.warn('[TUTORIAL] Local action intent accepted despite provider rejection.');
            }

            const narrative = String(aiResponse.narrative || '').replace(/\x60{3}[\s\S]*?\x60{3}/g, '').trim();
            if (!narrative) {
                await sock.sendMessage(jid, { text: "L'Instructeur garde sa position. Reformule ton mouvement en précisant ce que tu essaies de faire et la cible." });
                return;
            }

            const actionValid = aiResponse.action_valid === true;
            let nextTurns = turnsSoFar;
            if (actionValid) nextTurns += 1;

            const healthChange = actionValid ? Math.max(-10, Math.min(0, Number(aiResponse.health_change) || 0)) : 0;
            const nextHealth = Math.max(1, Math.min(Number(player.maxHealth) || 100, Number(player.health) + healthChange));
            const tutorialComplete = actionValid && nextTurns >= 3;

            try {
                await PlayerMemory.create({
                    playerWhatsappId: player.whatsappId,
                    category: 'tutorial_instructor',
                    action: String(actionText || '').slice(0, 1000),
                    content: narrative.slice(0, 2000),
                    location: 'Arène d’entraînement',
                    subLocation: 'Simulation finale de création',
                    importance: 3,
                    metadata: { exchange: nextExchange, actionValid, healthChange, healthAfter: nextHealth }
                });
            } catch (memoryError) {
                console.warn('[TUTORIAL] Instructor memory write failed:', memoryError.message);
            }

            await player.update({
                tutorialTurns: nextTurns,
                ...(healthChange !== 0 ? { health: nextHealth } : {}),
                ...(tutorialComplete ? { tutorialStep: 3, mode: 'normal' } : {})
            });

            let finalNarrative = narrative;
            if (healthChange !== 0) {
                finalNarrative += `\n\n❤️ PV : ${nextHealth}/${player.maxHealth}`;
            }
            if (tutorialComplete) {
                finalNarrative += "\n\n*FÉLICITATIONS ! Tu as terminé les trois exercices. Utilise /menu pour commencer.*";
                try {
                    const finalProfile = await generateProfileCard(player);
                    await sock.sendMessage(jid, { image: finalProfile, caption: "🏆 *AVENTURE COMMENCÉE ! Voici ton profil final.*" });
                } catch (error) {
                    console.warn('[TUTORIAL] Final profile image unavailable:', error.message);
                }
            } else if (!actionValid) {
                finalNarrative += "\n\n*L'exercice reste en cours : précise ton mouvement pour continuer.*";
            } else {
                finalNarrative += `\n\n*Exercice ${nextTurns}/3 terminé.*`;
            }

            await sendWithImage(sock, jid, { narrative: finalNarrative });
            console.log(`[TUTORIAL] player=${player.name} exchange=${nextTurns}/3 valid=${actionValid} completed=${tutorialComplete} hp=${nextHealth}`);
        } catch (error) {
            console.error("[TUTORIAL] Combat exchange failed:", error);
            await sock.sendMessage(jid, { text: "L'exercice est momentanément indisponible. Ton progrès et tes PV sont conservés. Réessaie avec une action simple ; l'Instructeur et l'arène ne changent pas." });
        }
        return;
    }
}

module.exports = { startTutorial, handleTutorialAction };
