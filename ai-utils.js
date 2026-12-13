const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { callTransformersJS } = require('./transformers-js-handler');

/**
 * ATR AI Engine — High Availability with Puter, NVIDIA API, Transformers.js, OllamaFreeAPI & Fallbacks.
 */

function isValidAIResponse(input) {
    if (!input) return false;
    const text = typeof input === 'string' ? input : JSON.stringify(input);
    const cleaned = text.trim();
    if (cleaned.length < 2) return false;

    const lower = cleaned.toLowerCase();
    if (/^(user safety|safety|content safety)\s*:/i.test(cleaned)) return false;
    if (/^safe\s*$/i.test(cleaned)) return false;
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

async function callPuter(systemPrompt, userPrompt, options = {}) {
    try {
        const { JSDOM } = require('jsdom');
        if (!global.window) {
            const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
            global.window = dom.window;
            global.document = dom.window.document;
            global.navigator = dom.window.navigator;
        }

        const puterLib = require('@heyputer/puter.js');
        const puter = puterLib.default || puterLib;

        const token = process.env.PUTER_TOKEN || process.env.PUTER_API_KEY;
        if (token) {
            puter.setAuthToken(token);
        }

        console.log('[AI] Requesting via Puter AI...');
        const prompt = systemPrompt ? `System: ${systemPrompt}\nUser: ${userPrompt}` : userPrompt;
        const resp = await puter.ai.chat(prompt, { model: options.model || 'gpt-4o-mini' });

        const content = typeof resp === 'string' ? resp : (resp?.message?.content || resp?.text);
        if (isValidAIResponse(content)) {
            console.log('[AI] Puter AI success.');
            return content.trim();
        }
    } catch (e) {
        console.warn('[AI] Puter AI error:', e.message);
    }
    return null;
}

async function callTransformersLocal(systemPrompt, userPrompt, options = {}) {
    try {
        console.log('[AI] Requesting via Transformers.js ONNX local engine...');
        const result = await callTransformersJS(systemPrompt, userPrompt, options);
        if (isValidAIResponse(result)) {
            console.log('[AI] Transformers.js ONNX success.');
            return result.trim();
        }
    } catch (err) {
        console.warn('[AI] Transformers.js engine error:', err.message);
    }
    return null;
}

async function callNvidia(systemPrompt, userPrompt, options = {}) {
    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
        console.warn('[AI] NVIDIA_API_KEY absente ; NVIDIA NIM désactivé.');
        return null;
    }

    const model = process.env.NVIDIA_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b';
    const timeoutMs = Math.max(10000, parseInt(process.env.NVIDIA_TIMEOUT_MS || '120000', 10));
    const maxTokens = Math.max(256, parseInt(options.maxOutputTokens || process.env.NVIDIA_MAX_TOKENS || '8192', 10));

    try {
        console.log(`[AI] Requesting via NVIDIA NIM (${model})...`);
        const response = await axios.post(
            'https://integrate.api.nvidia.com/v1/chat/completions',
            {
                model,
                messages: [
                    { role: 'system', content: String(systemPrompt || '') },
                    { role: 'user', content: String(userPrompt || '') }
                ],
                temperature: Number.isFinite(Number(options.temperature)) ? Number(options.temperature) : 1,
                top_p: 0.95,
                max_tokens: maxTokens,
                stream: false,
                chat_template_kwargs: { enable_thinking: true }
            },
            {
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                timeout: timeoutMs
            }
        );

        const message = response.data?.choices?.[0]?.message;
        const content = typeof message?.content === 'string'
            ? message.content.trim()
            : Array.isArray(message?.content)
                ? message.content.map(part => typeof part === 'string' ? part : (part?.text || '')).join('').trim()
                : '';
        if (isValidAIResponse(content)) {
            console.log('[AI] NVIDIA NIM success.');
            return content;
        }
        console.warn('[AI] NVIDIA NIM returned an empty or invalid response.');
        return null;
    } catch (error) {
        const detail = error.response?.data?.detail ||
            error.response?.data?.message ||
            error.response?.data?.error?.message;
        console.warn('[AI] NVIDIA NIM unavailable:', detail || error.message);
        return null;
    }
}

async function callOllamaFreeAPI(systemPrompt, userPrompt, options = {}) {
    return new Promise((resolve) => {
        try {
            console.log('[AI] Requesting via OllamaFreeAPI Python bridge...');
            const sysFile = path.join(os.tmpdir(), `ollamafreeapi_sys_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.txt`);
            const usrFile = path.join(os.tmpdir(), `ollamafreeapi_usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.txt`);

            fs.writeFileSync(sysFile, systemPrompt || '', 'utf-8');
            fs.writeFileSync(usrFile, userPrompt || '', 'utf-8');

            const scriptPath = path.join(__dirname, 'ollamafreeapi_handler.py');
            const args = [scriptPath, sysFile, usrFile];

            execFile('python3', args, { timeout: 8000, maxBuffer: 10 * 1024 * 1024 }, (error, stdout) => {
                try { if (fs.existsSync(sysFile)) fs.unlinkSync(sysFile); } catch (e) {}
                try { if (fs.existsSync(usrFile)) fs.unlinkSync(usrFile); } catch (e) {}

                if (error) return resolve(null);

                const response = stdout ? stdout.trim() : '';
                if (isValidAIResponse(response)) {
                    console.log('[AI] OllamaFreeAPI success.');
                    return resolve(response);
                }
                return resolve(null);
            });
        } catch (err) {
            resolve(null);
        }
    });
}

async function callAI(systemPrompt, userPrompt, options = {}) {
    const maxSystemLength = 16000;
    const maxUserLength = 16000;

    const system = String(systemPrompt || '').length > maxSystemLength
        ? String(systemPrompt).substring(0, maxSystemLength)
        : String(systemPrompt || '');

    const prompt = String(userPrompt || '').length > maxUserLength
        ? String(userPrompt).substring(0, 7000) + '\n...[TRUNCATED]...\n' + String(userPrompt).slice(-9000)
        : String(userPrompt || '');

    // 1. NVIDIA NIM is the primary narration engine.
    let result = await callNvidia(system, prompt, options);

    // 2. Keep Puter as the first fallback.
    if (!isValidAIResponse(result)) {
        result = await callPuter(system, prompt, options);
    }

    // 3. Keep the existing local Transformers.js engine as fallback.
    if (!isValidAIResponse(result)) {
        result = await callTransformersLocal(system, prompt, options);
    }

    // 4. Keep OllamaFreeAPI as the final external fallback.
    if (!isValidAIResponse(result)) {
        result = await callOllamaFreeAPI(system, prompt, options);
    }

    // 5. Existing narrative fallback remains unchanged.
    if (!isValidAIResponse(result)) {
        result = `[NARRATION ATR]\nL'atmosphère crépite d'énergie pure. Les choix de l'Héritier résonnent à travers les dimensions d'After the Rebirth. L'aventure se poursuit !`;
    }

    return result;
}

// Compatibility aliases
const callOllama = async () => null;
const callHuggingFaceLocal = callTransformersJS;
const callAether = async () => null;
const callOmniRouter = async () => null;
const call9Router = async () => null;

module.exports = {
    callAI,
    callPuter,
    callNvidia,
    callTransformersJS,
    callOllamaFreeAPI,
    callHuggingFaceLocal,
    callAether,
    callOmniRouter,
    call9Router,
    isValidAIResponse
};
