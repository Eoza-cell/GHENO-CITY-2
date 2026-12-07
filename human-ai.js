const axios = require('axios');
const { DataTypes } = require('sequelize');
const { sequelize, UserStats } = require('./database');

// Une mémoire isolée par membre ET par conversation : aucune confusion entre joueurs.
const ChatMemory = sequelize.define('ChatMemory', {
  whatsappId: { type: DataTypes.STRING, allowNull: false },
  chatId: { type: DataTypes.STRING, allowNull: false },
  displayName: { type: DataTypes.STRING, defaultValue: 'Joueur' },
  profile: { type: DataTypes.TEXT, defaultValue: '[]' },
  history: { type: DataTypes.TEXT, defaultValue: '[]' },
  enabled: { type: DataTypes.BOOLEAN, defaultValue: true },
}, {
  indexes: [{ unique: true, fields: ['whatsappId', 'chatId'] }],
});

const parseJson = (value, fallback) => {
  try { return value ? JSON.parse(value) : fallback; } catch (_) { return fallback; }
};

function extractText(message) {
  const msg = message?.message || {};
  return msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    '';
}

function shouldReply(sock, message, text) {
  if (!text || text.startsWith('/')) return false;
  const chatId = message.key.remoteJid || '';
  if (!chatId.endsWith('@g.us')) return true;
  if (process.env.AI_GROUP_AUTO_REPLY === 'true') return true;

  const botId = (sock.user?.id || '').split(':')[0].split('@')[0];
  const mentioned = message.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
  const quoted = message.message?.extendedTextMessage?.contextInfo?.participant || '';
  const directCall = /^(ia|arise|gheno ai)[, ]/i.test(text.trim());
  return mentioned.some(id => String(id).includes(botId)) ||
    (botId && text.includes(botId)) ||
    (quoted && quoted.includes(botId)) ||
    directCall;
}

function learnExplicitFacts(profile, text) {
  const clean = text.trim().replace(/\s+/g, ' ');
  const patterns = [
    /\b(?:appelle-moi|mon pseudo c'est|mon pseudo est)\s+([^.!?]{2,45})/i,
    /\b(?:je préfère|j'aime bien|mon équipe préférée est)\s+([^.!?]{2,80})/i,
    /\b(?:je joue avec|mon club est)\s+([^.!?]{2,60})/i,
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match) {
      const fact = match[0].slice(0, 100);
      if (!profile.includes(fact)) profile.push(fact);
    }
  }
  return profile.slice(-15);
}

async function callAI(messages) {
  const apiKey = process.env.AI_API_KEY || process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('AI_API_KEY (ou GROQ_API_KEY) non configurée sur Render.');
  }

  const url = process.env.AI_API_URL || 'https://api.groq.com/openai/v1/chat/completions';
  const model = process.env.AI_MODEL || 'llama-3.3-70b-versatile';
  const response = await axios.post(url, {
    model,
    messages,
    temperature: 0.85,
    max_tokens: 180,
  }, {
    timeout: 25000,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
  });

  const answer = response.data?.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error('Réponse IA vide.');
  return answer.slice(0, 900);
}

async function handleNaturalMessage(sock, message) {
  const text = extractText(message).trim();
  const whatsappId = message.key.participant || message.key.remoteJid;
  const chatId = message.key.remoteJid;
  if (!whatsappId || !chatId || message.key.fromMe) return false;

  // Contrôles simples pour laisser chaque membre gérer sa mémoire.
  const memoryCommand = text.match(/^\\/ia\\s+(off|on|oublier)$/i);
  if (memoryCommand) {
    const [, action] = memoryCommand;
    const [record] = await ChatMemory.findOrCreate({
      where: { whatsappId, chatId },
      defaults: { displayName: message.pushName || 'Joueur', profile: '[]', history: '[]' },
    });
    if (action.toLowerCase() === 'off') {
      record.enabled = false;
      await record.save();
      await sock.sendMessage(chatId, { text: 'Compris. Je ne répondrai plus automatiquement dans cette conversation. Tape /ia on pour me réactiver.' }, { quoted: message });
    } else if (action.toLowerCase() === 'on') {
      record.enabled = true;
      await record.save();
      await sock.sendMessage(chatId, { text: 'C’est reparti 😄 Je suis de nouveau disponible.' }, { quoted: message });
    } else {
      await record.destroy();
      await sock.sendMessage(chatId, { text: 'Mémoire de cette conversation effacée.' }, { quoted: message });
    }
    return true;
  }

  if (!shouldReply(sock, message, text)) return false;

  const displayName = message.pushName || 'Joueur';
  const [memory] = await ChatMemory.findOrCreate({
    where: { whatsappId, chatId },
    defaults: { displayName, profile: '[]', history: '[]' },
  });

  if (!memory.enabled) return false;

  const profile = parseJson(memory.profile, []);
  const history = parseJson(memory.history, []);
  const updatedProfile = learnExplicitFacts(profile, text);

  const stats = await UserStats.findOne({ where: { whatsappId } });
  const playerContext = stats
    ? `Bilan eFootball connu : ${stats.wins} victoires, ${stats.draws} nuls, ${stats.losses} défaites, ${stats.points} points, division ${stats.division}.`
    : 'Aucun bilan eFootball enregistré pour ce membre.';

  const systemPrompt = `Tu es GHENO AI, un membre virtuel du groupe WhatsApp eFootball ARISE.
Tu échanges en français naturel, comme un vrai membre sympa du groupe : spontané, détendu, parfois drôle et taquin sans être méchant.
RÉPONSES COURTES : généralement une phrase, deux maximum. Pas de longs discours, pas de listes, pas de ton robotique.
Adapte ton vocabulaire au membre et au contexte sans caricaturer son accent. Évite de répondre à chaque message par une question.
Tu connais les discussions récentes et les faits explicitement mémorisés ci-dessous. Utilise-les naturellement, sans réciter la mémoire.
N'invente jamais de souvenirs, de résultats, de matchs ou d'informations. Si tu ne sais pas, dis-le simplement.
Ne prétends pas être humain : tu es l'IA du groupe, mais tu peux discuter naturellement.
Ne révèle jamais les données privées d'un autre membre. Ne transforme pas les plaisanteries en attaques personnelles.
Membre : ${displayName}.
Faits mémorisés sur ce membre : ${updatedProfile.length ? updatedProfile.join(' ; ') : 'aucun pour le moment'}.
${playerContext}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map(item => ({ role: item.role, content: item.content })),
    { role: 'user', content: text.slice(0, 1200) },
  ];

  try {
    const answer = await callAI(messages);
    const nextHistory = [
      ...history,
      { role: 'user', content: text.slice(0, 500) },
      { role: 'assistant', content: answer },
    ].slice(-12);

    memory.displayName = displayName;
    memory.profile = JSON.stringify(updatedProfile);
    memory.history = JSON.stringify(nextHistory);
    await memory.save();

    await sock.sendMessage(chatId, { text: answer }, { quoted: message });
    return true;
  } catch (error) {
    console.error('[GHENO AI]', error.response?.data || error.message);
    if (!process.env.AI_API_KEY && !process.env.GROQ_API_KEY) {
      await sock.sendMessage(chatId, {
        text: 'Je suis là 😅 mais mon cerveau IA doit encore être configuré par les admins.',
      }, { quoted: message });
    }
    return false;
  }
}

module.exports = { handleNaturalMessage, ChatMemory };
