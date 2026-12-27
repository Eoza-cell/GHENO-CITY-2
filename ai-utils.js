const axios = require('axios');

/**
 * ATR AI — Gemini Flash primary, NVIDIA / Puter.js fallbacks, GPT-OSS emergency fallback.
 *
 * Puter Node.js authentication:
 *   PUTER_AUTH_TOKEN (or legacy PUTER_TOKEN)
 * Model:
 *   PUTER_MODEL (default: gemini-3.1-flash-lite)
 *
 * Puter is a user-pays service: availability and included usage depend on
 * the account/model. It must not be advertised as permanently unlimited.
 */

let puterClient = null;
let puterInitAttempted = false;

function getPuterClient() {
    if (puterClient) return puterClient;
    if (puterInitAttempted) return null;
    puterInitAttempted = true;

    const token = process.env.PUTER_AUTH_TOKEN || process.env.PUTER_TOKEN;
    if (!token) {
        console.warn('[AI] PUTER_AUTH_TOKEN / PUTER_TOKEN absent; Puter disabled.');
        return null;
    }

    try {
        const { init } = require('@heyputer/puter.js/src/init.cjs');
        puterClient = init(token);
        console.log('[AI] Puter.js initialisé.');
        return puterClient;
    } catch (error) {
        console.error('[AI] Initialisation Puter.js impossible:', error.message);
        return null;
    }
}

function extractPuterText(response) {
    const content =
        response?.message?.content ??
        response?.choices?.[0]?.message?.content ??
        response?.text ??
        response?.content ??
        response;

    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
        return content.map(part => typeof part === 'string' ? part : (part?.text || '')).join('').trim();
    }
    if (content && typeof content.toString === 'function') {
        const text = content.toString();
        return text === '[object Object]' ? '' : text.trim();
    }
    return '';
}

function isValidAIResponse(input) {
    if (!input) return false;
    const text = typeof input === 'string' ? input : JSON.stringify(input);
    const cleaned = text.trim();
    if (cleaned.length < 3) return false;

    const lower = cleaned.toLowerCase();
    if (/^(user safety|safety|content safety)\s*:/i.test(cleaned)) return false;
    if (/^safe\s*$/.test(lower)) return false;
    if (cleaned === '[DONE]' || lower.includes('<!doctype html>') || lower.includes('<html>')) return false;

    const errors = [
        '"error":',
        'unauthorized',
        'token_missing',
        'insufficient_quota',
        'rate_limit_exceeded',
        'api_key_invalid',
        'service_unavailable',
        'permission_denied'
    ];
    if (cleaned.length < 500 && errors.some(x => lower.includes(x))) return false;

    return true;
}



/**
 * Cohere Chat API v2 — fournisseur principal de narration RP.
 * Configure COHERE_API_KEY dans les variables d'environnement Render.
 */
async function callCohere(system, prompt, options = {}) {
    const apiKey = process.env.COHERE_API_KEY;
    if (!apiKey) {
        console.warn('[AI] COHERE_API_KEY absente ; Cohere désactivé.');
        return null;
    }

    const model = options.cohereModel || process.env.COHERE_MODEL || 'command-a-plus-05-2026';
    const timeoutMs = Math.max(5000, Number.parseInt(process.env.COHERE_TIMEOUT_MS || '10000', 10));
    const maxTokens = Math.min(4096, Math.max(256, Number.parseInt(
        options.maxOutputTokens || process.env.COHERE_MAX_TOKENS || '4096', 10
    )));

    try {
        console.log('[AI] Cohere Chat v2 → ' + model);
        const response = await axios.post(
            'https://api.cohere.com/v2/chat',
            {
                model,
                stream: false,
                messages: [
                    { role: 'system', content: String(system || 'Tu es le maître du jeu RP ATR.') },
                    { role: 'user', content: String(prompt || '') }
                ],
                max_tokens: maxTokens,
                temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.8
            },
            {
                headers: {
                    'Authorization': 'Bearer ' + apiKey,
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-Client-Name': 'AFTER-THE-REBIRTH'
                },
                timeout: timeoutMs
            }
        );

        const blocks = response.data?.message?.content;
        const content = Array.isArray(blocks)
            ? blocks.filter(block => block?.type === 'text' && typeof block.text === 'string')
                .map(block => block.text).join('').trim()
            : '';
        if (isValidAIResponse(content)) {
            console.log('[AI] Réponse reçue via Cohere (' + model + ').');
            return content;
        }

        console.warn('[AI] Cohere a renvoyé une réponse vide/invalide.');
        return null;
    } catch (error) {
        const detail = error.response?.data?.message ||
            error.response?.data?.error?.message ||
            error.response?.data;
        console.warn('[AI] Cohere indisponible:', typeof detail === 'string' ? detail : error.message);
        return null;
    }
}

/**
 * NVIDIA NIM — OpenAI-compatible chat completions endpoint.
 * Configure NVIDIA_API_KEY in the hosting provider's environment.
 */
/**
 * NVIDIA NIM — streaming Chat Completions.
 * Nemotron 3.5 Super VL is listed with a free NVIDIA-hosted endpoint.
 */
async function callNvidia(system, prompt, options = {}) {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
        console.warn('[AI] NVIDIA_API_KEY absente ; NVIDIA NIM désactivé.');
        return null;
    }

    const model = options.nvidiaModel || process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';
    // Keep player actions responsive: a stalled NVIDIA stream must not block
    // the WhatsApp conversation for 95 seconds before the fallback can run.
    const requestedTimeout = Number.parseInt(process.env.NVIDIA_TIMEOUT_MS || '25000', 10);
    const timeoutMs = options.playerAction
        ? Math.min(22000, Math.max(8000, requestedTimeout))
        : Math.max(15000, requestedTimeout);
    const requestedTokens = Number.parseInt(
        options.maxOutputTokens || process.env.NVIDIA_MAX_TOKENS || '8192', 10
    );
    const maxTokens = Math.min(16384, Math.max(256,
        options.playerAction ? Math.min(3072, requestedTokens) : requestedTokens
    ));

    try {
        console.log('[AI] NVIDIA NIM streaming → ' + model);
        const response = await axios.post(
            'https://integrate.api.nvidia.com/v1/chat/completions',
            {
                model,
                messages: [
                    { role: 'system', content: String(system || 'Tu es le maître du jeu RP ATR.') },
                    { role: 'user', content: String(prompt || '') }
                ],
                temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 1,
                top_p: 0.95,
                max_tokens: maxTokens,
                reasoning_budget: Math.min(maxTokens, Math.max(0, Number.parseInt(
                    options.reasoningBudget != null ? String(options.reasoningBudget) : (options.playerAction ? '768' : (process.env.NVIDIA_REASONING_BUDGET || '8192')), 10
                ))),
                stream: true,
                seed: 42,
                chat_template_kwargs: { enable_thinking: true }
            },
            {
                headers: {
                    'Authorization': 'Bearer ' + apiKey,
                    'Content-Type': 'application/json',
                    'Accept': 'text/event-stream'
                },
                responseType: 'stream',
                timeout: timeoutMs
            }
        );

        let buffer = '';
        let result = '';
        let streamError = null;

        for await (const chunk of response.data) {
            buffer += chunk.toString('utf8');
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop() || '';

            for (const line of lines) {
                if (!line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;

                try {
                    const event = JSON.parse(payload);
                    if (event.error) {
                        streamError = event.error.message || 'Erreur NVIDIA pendant le streaming';
                        continue;
                    }
                    const delta = event.choices?.[0]?.delta;
                    // Keep internal reasoning out of WhatsApp replies.
                    if (typeof delta?.content === 'string') result += delta.content;
                } catch {
                    // Ignore malformed/incomplete SSE records.
                }
            }
        }

        if (buffer.startsWith('data:')) {
            const payload = buffer.slice(5).trim();
            if (payload && payload !== '[DONE]') {
                try {
                    const event = JSON.parse(payload);
                    if (event.error) streamError = event.error.message || 'Erreur NVIDIA pendant le streaming';
                    const delta = event.choices?.[0]?.delta;
                    if (typeof delta?.content === 'string') result += delta.content;
                } catch {
                    // Ignore an incomplete final SSE record.
                }
            }
        }

        if (streamError) {
            console.warn('[AI] NVIDIA streaming error:', streamError);
            return null;
        }

        result = result.trim();
        if (isValidAIResponse(result)) {
            console.log('[AI] Réponse complète reçue via NVIDIA NIM (' + model + ').');
            return result;
        }

        console.warn('[AI] NVIDIA NIM a renvoyé une réponse vide/invalide.');
        return null;
    } catch (error) {
        const detail = error.response?.data?.detail ||
            error.response?.data?.message ||
            error.response?.data?.error?.message;
        console.warn('[AI] NVIDIA NIM indisponible:', detail || error.message);
        return null;
    }
}

/** Google Gemini API free Flash models. Configure Render variable G-API-KEY. */
async function callGemini(system, prompt, options = {}) {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env['G-API-KEY'];
    if (!apiKey) {
        console.warn('[AI] Variable G-API-KEY absente ; Gemini API désactivée.');
        return null;
    }

    const configuredModels = String(process.env.GEMINI_MODELS || 'gemini-3.8-flash,gemini-3.5-flash-lite')
        .split(',').map(model => model.trim()).filter(Boolean);
    const models = options.model ? [options.model] : (options.playerAction ? configuredModels.slice(0, 1) : configuredModels);
    const timeoutMs = Math.max(5000, Number.parseInt(options.timeoutMs || process.env.GEMINI_TIMEOUT_MS || (options.playerAction ? '7000' : '8000'), 10));
    const maxOutputTokens = Math.max(256, Number.parseInt(options.maxOutputTokens || process.env.GEMINI_MAX_OUTPUT_TOKENS || '8192', 10));

    for (const model of models) {
        try {
            console.log('[AI] Google Gemini API (free Flash tier) → ' + model);
            const response = await axios.post(
                'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
                {
                    system_instruction: { parts: [{ text: String(system || 'Tu es le maître du jeu ATR.') }] },
                    contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
                    generationConfig: {
                        maxOutputTokens: maxOutputTokens,
                        temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 0.8
                    }
                },
                {
                    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
                    timeout: timeoutMs
                }
            );
            const candidate = response.data && response.data.candidates && response.data.candidates[0];
            const parts = candidate && candidate.content && candidate.content.parts;
            const content = Array.isArray(parts)
                ? parts.map(part => typeof part.text === 'string' ? part.text : '').join('').trim()
                : '';
            if (isValidAIResponse(content)) {
                console.log('[AI] Réponse reçue via Google Gemini API (' + model + ').');
                return content;
            }
            const reason = (candidate && candidate.finishReason) ||
                (response.data && response.data.promptFeedback && response.data.promptFeedback.blockReason);
            console.warn('[AI] Gemini ' + model + ' réponse vide/invalide' + (reason ? ' (reason: ' + reason + ')' : '') + '.');
        } catch (error) {
            const detail = error.response && error.response.data && error.response.data.error && error.response.data.error.message;
            console.warn('[AI] Gemini ' + model + ' indisponible:', detail || error.message);
        }
    }
    console.warn('[AI] Tous les modèles Gemini Flash configurés ont échoué ou atteint leurs limites.');
    return null;
}

/**
 * NVIDIA Nemotron through Puter.js.
 * Uses Puter's user-pays gateway and the free-tier model shown in its
 * official tutorial. Requires the same authenticated Puter client as callPuter.
 */
async function callPuterNemotron(system, prompt, options = {}) {
    const model = options.nemotronModel ||
        process.env.PUTER_NEMOTRON_MODEL ||
        'nvidia/nemotron-3-nano-30b-a3b:free';
    const timeoutMs = Math.max(12000, Number.parseInt(
        process.env.PUTER_NEMOTRON_TIMEOUT_MS || '20000', 10
    ));

    console.log('[AI] Secours NVIDIA Nemotron via Puter.js → ' + model);
    const result = await callPuter(system, prompt, {
        ...options,
        model,
        timeoutMs
    });
    if (isValidAIResponse(result)) {
        console.log('[AI] Réponse reçue via Puter.js / NVIDIA Nemotron.');
        return result;
    }
    console.warn('[AI] NVIDIA Nemotron via Puter.js indisponible.');
    return null;
}

async function callPuter(system, prompt, options = {}) {
    const puter = getPuterClient();
    if (!puter) return null;

    const model = options.model || process.env.PUTER_MODEL || (options.playerAction ? 'google/gemini-3.1-flash-lite' : 'google/gemini-3.8-flash');
    const timeoutMs = Math.max(10000, Number.parseInt(options.timeoutMs || process.env.PUTER_TIMEOUT_MS || (options.playerAction ? '14000' : '10000'), 10));
    const messages = [
        { role: 'system', content: system },
        { role: 'user', content: prompt }
    ];

    let timeout;
    try {
        console.log(`[AI] Puter.js → ${model}`);
        const response = await Promise.race([
            puter.ai.chat(messages, { model }),
            new Promise((_, reject) => {
                timeout = setTimeout(() => reject(new Error('Puter timeout')), timeoutMs);
            })
        ]);
        const content = extractPuterText(response);
        if (isValidAIResponse(content)) return content;
        console.warn('[AI] Puter a renvoyé une réponse vide/invalide.');
        return null;
    } catch (error) {
        console.warn('[AI] Puter indisponible:', error?.message || error);
        return null;
    } finally {
        if (timeout) clearTimeout(timeout);
    }
}

const GPTOSS_BASE_URL = (
    process.env.GPTOSS_PROXY_URL ||
    'https://gptoss-proxy.eozaatlas-3d0.workers.dev'
).replace(/\/$/, '');

async function callGPTOSS(system, prompt, options = {}) {
    const model = options.fallbackModel || process.env.GPTOSS_MODEL || 'gpt-oss-120b';
    const timeoutMs = Number.parseInt(process.env.GPTOSS_TIMEOUT_MS || '12000', 10);
    const maxTokens = Number.parseInt(options.maxOutputTokens || process.env.GPTOSS_MAX_OUTPUT_TOKENS || '8192', 10);

    try {
        console.log(`[AI] Fallback GPT-OSS ${model} → ${GPTOSS_BASE_URL}`);
        const response = await axios.post(
            `${GPTOSS_BASE_URL}/v1/chat/completions`,
            {
                model,
                messages: [
                    { role: 'system', content: system },
                    { role: 'user', content: prompt }
                ],
                stream: false,
                max_tokens: maxTokens
            },
            {
                headers: { 'Content-Type': 'application/json' },
                timeout: timeoutMs
            }
        );
        const content = response.data?.choices?.[0]?.message?.content;
        return isValidAIResponse(content) ? content : null;
    } catch (error) {
        console.warn('[AI] GPT-OSS fallback indisponible:', error.response?.data?.error?.message || error.message);
        return null;
    }
}

const providerCooldownUntil = new Map();
async function callProviderWithCooldown(name, fn, cooldownMs = 60000) {
    const now = Date.now();
    const blockedUntil = providerCooldownUntil.get(name) || 0;
    if (blockedUntil > now) {
        console.warn('[AI] ' + name + ' ignoré temporairement après un échec récent (' + Math.ceil((blockedUntil - now) / 1000) + 's restantes).');
        return null;
    }
    try {
        const result = await fn();
        if (isValidAIResponse(result)) {
            providerCooldownUntil.delete(name);
            return result;
        }
        providerCooldownUntil.set(name, Date.now() + cooldownMs);
        console.warn('[AI] ' + name + ' placé en pause temporaire après une réponse vide/invalide.');
        return null;
    } catch (error) {
        providerCooldownUntil.set(name, Date.now() + cooldownMs);
        console.warn('[AI] ' + name + ' placé en pause temporaire:', error?.message || error);
        return null;
    }
}

async function callAIProviders(systemPrompt, userPrompt, options = {}) {
    const maxLength = 12000;
    const system = String(systemPrompt || '').slice(0, maxLength);
    const rawPrompt = String(userPrompt || '');
    // Preserve the immediate RP continuity block when a large world prompt must
    // be shortened. The previous first-5k/last-7k slicing could silently remove
    // the last played scene, leaving the model with only the new player action.
    const sceneStartMarker = '=== DERNIÈRE SCÈNE EFFECTIVEMENT JOUÉE DANS CE SOUS-LIEU ===';
    const sceneEndMarker = '=== ACTION / DÉCLENCHEUR ===';
    const sceneStart = rawPrompt.indexOf(sceneStartMarker);
    const sceneEnd = sceneStart >= 0 ? rawPrompt.indexOf(sceneEndMarker, sceneStart) : -1;
    const continuityBlock = sceneStart >= 0
        ? rawPrompt.slice(sceneStart, sceneEnd > sceneStart ? sceneEnd : sceneStart + 2600).slice(0, 3200)
        : '';
    const prompt = rawPrompt.length > maxLength
        ? rawPrompt.substring(0, 4200) +
          (continuityBlock ? '\n\n' + continuityBlock + '\n' : '') +
          '\n...[CONTEXTE INTERMÉDIAIRE RÉDUIT POUR PRÉSERVER LA CONTINUITÉ RP]...\n' +
          rawPrompt.slice(-6500)
        : rawPrompt;
    if (rawPrompt.length > maxLength) {
        console.warn('[AI] Prompt RP réduit:', rawPrompt.length, '→', prompt.length,
            'chars; continuité de scène préservée:', Boolean(continuityBlock));
    }

    // NVIDIA Nemotron reste le narrateur principal ; les fournisseurs en échec
    // sont temporairement mis en pause pour éviter de répéter des délais inutiles.
    const nvidiaResult = await callProviderWithCooldown('NVIDIA', () => callNvidia(system, prompt, options));
    if (isValidAIResponse(nvidiaResult)) return nvidiaResult;

    const cohereResult = await callProviderWithCooldown('Cohere', () => callCohere(system, prompt, options));
    if (isValidAIResponse(cohereResult)) return cohereResult;

    const geminiResult = await callProviderWithCooldown('Gemini', () => callGemini(system, prompt, options));
    if (isValidAIResponse(geminiResult)) return geminiResult;

    const nemotronResult = await callProviderWithCooldown('Puter-Nemotron', () => callPuterNemotron(system, prompt, options));
    if (isValidAIResponse(nemotronResult)) return nemotronResult;

    const puterResult = await callProviderWithCooldown('Puter', () => callPuter(system, prompt, options));
    if (isValidAIResponse(puterResult)) return puterResult;

    // For interactive RP actions, avoid waiting through the unrelated GPT-OSS
    // and Transformers emergency providers; use the local narration fallback.
    if (options.playerAction && !options.allowEmergencyFallback) {
        console.warn('[AI] NVIDIA, Gemini et Puter indisponibles pour cette action ; retour au moteur narratif local.');
        return null;
    }

    console.warn('[AI] Fournisseurs principaux indisponibles ; bascule vers GPT-OSS.');
    const gptossResult = await callGPTOSS(system, prompt, options);
    if (isValidAIResponse(gptossResult)) return gptossResult;

    // Final provider: the repository's existing Transformers.js runtime.
    try {
        console.warn('[AI] Fournisseurs distants indisponibles ; tentative Transformers.js local.');
        const { callTransformersJS } = require('./transformers-js-handler');
        const timeoutMs = Math.max(5000, Number.parseInt(process.env.TRANSFORMERS_RP_TIMEOUT_MS || '15000', 10));
        let timeout;
        const localResult = await Promise.race([
            callTransformersJS(system, prompt, options),
            new Promise(resolve => {
                timeout = setTimeout(() => {
                    console.error(`[AI] Transformers.js timeout après ${timeoutMs} ms ; retour au fallback narratif.`);
                    resolve(null);
                }, timeoutMs);
            })
        ]).finally(() => {
            if (timeout) clearTimeout(timeout);
        });
        if (isValidAIResponse(localResult)) {
            console.log('[AI] Réponse obtenue via Transformers.js.');
            return localResult;
        }
    } catch (error) {
        console.error('[AI] Transformers.js fallback failed:', error.message);
    }

    console.error('[AI] Aucun fournisseur n’a produit de narration valide.');
    return null;
}

// A single RP action must never wait through every provider's full timeout chain.
async function callAI(systemPrompt, userPrompt, options = {}) {
    const configuredTimeout = Math.max(15000, Number.parseInt(process.env.AI_TOTAL_TIMEOUT_MS || '105000', 10));
    // Player actions need a fast fallback path; provider-specific timeouts
    // are enforced inside callAIProviders so one stalled endpoint cannot freeze RP.
    const timeoutMs = Number.isFinite(Number(options.totalTimeoutMs))
        ? Math.max(15000, Number(options.totalTimeoutMs))
        : (options.playerAction ? Math.min(35000, Math.max(25000, configuredTimeout)) : configuredTimeout);
    let timer;
    try {
        return await Promise.race([
            callAIProviders(systemPrompt, userPrompt, options),
            new Promise(resolve => {
                timer = setTimeout(() => {
                    console.error('[AI] Délai global dépassé après ' + timeoutMs + ' ms ; le moteur local de narration prendra le relais.');
                    resolve(null);
                }, timeoutMs);
            })
        ]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

const callEmpero = callGPTOSS;
const callOllama = callGPTOSS;
const callHuggingFaceLocal = async () => null;
const callAether = async () => null;
const callOmniRouter = async () => null;
const call9Router = async () => null;

module.exports = {
    callAI,
    callCohere,
    callNvidia,
    callGemini,
    callPuter,
    callPuterNemotron,
    callGPTOSS,
    callEmpero,
    callOllama,
    callHuggingFaceLocal,
    callAether,
    callOmniRouter,
    call9Router,
    isValidAIResponse
};
