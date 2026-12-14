const functions = require('firebase-functions/v1');
const { HttpsError } = require('firebase-functions/v1/https');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

const REGION = 'asia-southeast2'; // Jakarta
const DAILY_LIMIT = 100; // panggilan AI per user per hari

// Keys dibaca dari functions/.env (tidak pernah sampai ke browser)
const getSharedKeys = () =>
    (process.env.AI_SHARED_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);

const detectKeyProvider = (key) => {
    const k = (key || '').trim();
    if (k.startsWith('sk-ant')) return 'anthropic';
    if (k.startsWith('sk-')) return 'openai';
    if (k.startsWith('AIza')) return 'google';
    if (k.startsWith('AQ.')) return 'google';
    return null;
};

const GOOGLE_MODELS = [
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3.5-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-flash-lite-latest'
];
const OPENAI_MODELS = ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'];
const ANTHROPIC_MODELS = ['claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'];

async function checkRateLimit(uid) {
    const today = new Date().toISOString().split('T')[0];
    const ref = db.collection('lomeal__aiUsage').doc(uid);
    await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() : {};
        const count = data.date === today ? (data.count || 0) : 0;
        if (count >= DAILY_LIMIT) {
            throw new HttpsError('resource-exhausted',
                'Batas penggunaan AI harian tercapai. Coba lagi besok, atau pasang API key pribadimu di Pengaturan.');
        }
        tx.set(ref, { date: today, count: count + 1 });
    });
}

// ---------- Provider callers (server-side: tanpa masalah CORS) ----------

async function callGoogle(key, model, systemPrompt, contents, tools = null, responseMimeType = null) {
    const preferred = GOOGLE_MODELS.includes(model) ? model : 'gemini-3.8-flash';
    const chain = [preferred, ...GOOGLE_MODELS.filter(m => m !== preferred)];
    const generationConfig = { temperature: 0, topP: 0.1 };
    if (responseMimeType && !tools) {
        generationConfig.responseMimeType = responseMimeType;
    }
    const payload = {
        system_instruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
        contents,
        generationConfig
    };
    if (tools) {
        payload.tools = tools;
    }
    const cleanKey = (key || '').trim();
    const isOAuth = cleanKey.startsWith('ya29.');
    const headers = {
        'Content-Type': 'application/json',
        ...(isOAuth ? { 'Authorization': `Bearer ${cleanKey}` } : { 'x-goog-api-key': cleanKey })
    };
    for (let i = 0; i < chain.length; i++) {
        const isLast = i === chain.length - 1;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 25000); // 25 detik per model agar tidak memakan deadline fungsi
        try {
            const url = isOAuth
                ? `https://generativelanguage.googleapis.com/v1beta/models/${chain[i]}:generateContent`
                : `https://generativelanguage.googleapis.com/v1beta/models/${chain[i]}:generateContent?key=${cleanKey}`;
            const res = await fetch(url, {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            clearTimeout(timer);
            if (res.status === 400 && payload.tools) {
                delete payload.tools;
                if (responseMimeType) payload.generationConfig.responseMimeType = responseMimeType;
                i--;
                continue;
            }
            if (res.status === 400 && payload.generationConfig?.responseMimeType) {
                delete payload.generationConfig.responseMimeType;
                i--;
                continue;
            }
            if ([400, 401, 403, 404, 429, 503].includes(res.status) && !isLast) continue;
            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Google API Error (${res.status}): ${errText.substring(0, 150)}`);
            }
            const data = await res.json();
            const partsArr = data.candidates?.[0]?.content?.parts || [];
            const text = partsArr
                .filter((p) => !p.thought && typeof p.text === 'string' && p.text.length > 0)
                .map((p) => p.text)
                .join('\n')
                .trim();
            if (!text && !isLast) continue;
            return text;
        } catch (fetchErr) {
            clearTimeout(timer);
            if (fetchErr.name === 'AbortError' && !isLast) {
                console.warn(`Model ${chain[i]} timeout 25s, mencoba fallback model berikutnya...`);
                continue;
            }
            if (!isLast && isFallbackable(fetchErr.message)) continue;
            throw fetchErr;
        }
    }
    throw new Error('All Gemini models failed (429/timeout) for this key.');
}

async function callOpenAI(key, model, messages) {
    const m = OPENAI_MODELS.includes(model) ? model : 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
        body: JSON.stringify({ model: m, messages })
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI API Error (${res.status}): ${errText.substring(0, 150)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic(key, model, systemPrompt, messages) {
    const m = ANTHROPIC_MODELS.includes(model) ? model : 'claude-sonnet-4-5';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: m, max_tokens: 4096, system: systemPrompt, messages })
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Anthropic API Error (${res.status}): ${errText.substring(0, 150)}`);
    }
    const data = await res.json();
    return data.content?.find(b => b.type === 'text')?.text || '';
}

const isFallbackable = (errMsg) => {
    const statusMatch = (errMsg || '').match(/\((\d{3})\)/);
    const status = statusMatch ? parseInt(statusMatch[1], 10) : null;
    return (status !== null && (status === 401 || status === 403 || status === 404 || status === 429 || status >= 500)) ||
        (errMsg || '').includes('All Gemini models failed') || (errMsg || '').includes('fetch failed') || (errMsg || '').includes('timeout');
};

// ---------- Endpoints ----------

exports.lomealAiChat = functions.region(REGION).runWith({ timeoutSeconds: 120, memory: '512MB', maxInstances: 10 }).https.onCall(async (data, context) => {
    if (!context.auth) throw new HttpsError('unauthenticated', 'Harus login untuk memakai AI.');

    const { messages, provider = 'google', model = '', tools = null, responseMimeType = null } = data || {};
    if (!Array.isArray(messages) || messages.length === 0) {
        throw new HttpsError('invalid-argument', 'messages harus berupa array.');
    }
    const totalChars = messages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0);
    if (totalChars > 200000) throw new HttpsError('invalid-argument', 'Pesan terlalu panjang.');

    await checkRateLimit(context.auth.uid);

    const keys = getSharedKeys().filter(k => detectKeyProvider(k) === provider);
    if (keys.length === 0) {
        throw new HttpsError('failed-precondition', `Server tidak punya key untuk provider ${provider}. Pakai API key pribadi di Pengaturan.`);
    }

    const startIdx = Math.floor(Math.random() * keys.length);
    const rotatedKeys = [...keys.slice(startIdx), ...keys.slice(0, startIdx)];

    const systemPrompt = messages.find(m => m.role === 'system')?.content || '';
    const nonSystem = messages.filter(m => m.role !== 'system');

    let lastError = null;
    for (const key of rotatedKeys) {
        try {
            if (provider === 'google') {
                const contents = nonSystem.map(m => {
                    if (Array.isArray(m.content)) {
                        return { role: m.role === 'user' ? 'user' : 'model', parts: m.content };
                    }
                    return {
                        role: m.role === 'user' ? 'user' : 'model',
                        parts: [{ text: m.content }]
                    };
                });
                return { text: await callGoogle(key, model, systemPrompt, contents, tools, responseMimeType) };
            }
            if (provider === 'openai') {
                const oaMessages = messages.map(m => ({
                    role: m.role === 'system' ? 'system' : m.role === 'user' ? 'user' : 'assistant',
                    content: m.content
                }));
                return { text: await callOpenAI(key, model, oaMessages) };
            }
            if (provider === 'anthropic') {
                const antMessages = nonSystem.map(m => ({
                    role: m.role === 'user' ? 'user' : 'assistant',
                    content: m.content
                }));
                return { text: await callAnthropic(key, model, systemPrompt, antMessages) };
            }
            throw new HttpsError('invalid-argument', `Provider tidak dikenal: ${provider}`);
        } catch (err) {
            if (err instanceof HttpsError) throw err;
            console.error(`aiChat key failed:`, err.message);
            lastError = err;
            if (!isFallbackable(err.message)) break;
        }
    }
    throw new HttpsError('resource-exhausted',
        'Maaf, saat ini server sedang sibuk. Silakan ulangi kembali beberapa saat lagi.');
});

exports.lomealAiVision = functions.region(REGION).runWith({ timeoutSeconds: 120, memory: '512MB', maxInstances: 10 }).https.onCall(async (data, context) => {
    if (!context.auth) throw new HttpsError('unauthenticated', 'Harus login untuk memakai AI.');

    const { imageBase64, mimeType = 'image/jpeg', prompt, provider = 'google', model = '', responseMimeType = null } = data || {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
        throw new HttpsError('invalid-argument', 'imageBase64 wajib diisi.');
    }
    if (imageBase64.length > 8 * 1024 * 1024) throw new HttpsError('invalid-argument', 'Gambar terlalu besar (maks ~6MB).');

    await checkRateLimit(context.auth.uid);

    const keys = getSharedKeys().filter(k => detectKeyProvider(k) === provider);
    if (keys.length === 0) {
        throw new HttpsError('failed-precondition', `Server tidak punya key untuk provider ${provider}.`);
    }

    const startIdx = Math.floor(Math.random() * keys.length);
    const rotatedKeys = [...keys.slice(startIdx), ...keys.slice(0, startIdx)];

    let lastError = null;
    for (const key of rotatedKeys) {
        try {
            let rawText = '';
            if (provider === 'google') {
                const contents = [{
                    parts: [
                        { text: prompt },
                        { inline_data: { mime_type: mimeType, data: imageBase64 } }
                    ]
                }];
                rawText = await callGoogle(key, model, '', contents, null, responseMimeType);
            } else if (provider === 'openai') {
                rawText = await callOpenAI(key, model, [{
                    role: 'user',
                    content: [
                        { type: 'text', text: prompt },
                        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
                    ]
                }]);
            } else if (provider === 'anthropic') {
                rawText = await callAnthropic(key, model, '', [{
                    role: 'user',
                    content: [
                        { type: 'image', source: { type: 'base64', media_type: mimeType, data: imageBase64 } },
                        { type: 'text', text: prompt }
                    ]
                }]);
            } else {
                throw new HttpsError('invalid-argument', `Provider tidak dikenal: ${provider}`);
            }
            return { text: rawText };
        } catch (err) {
            if (err instanceof HttpsError) throw err;
            console.error(`aiVision key failed:`, err.message);
            lastError = err;
            if (!isFallbackable(err.message)) break;
        }
    }
    throw new HttpsError('resource-exhausted',
        'Maaf, saat ini server sedang sibuk. Silakan ulangi kembali beberapa saat lagi.');
});

// Salinan bridgeLomealAuth yang dulu pernah ada di sini (gak pernah beneran ke-deploy/dipanggil —
// versi asli yang aktif ada di logym.app/functions) DIHAPUS. Lomeal & Logym sekarang satu project
// Firebase (hexa-life) = satu identitas Auth bareng, jembatan token gak dibutuhkan lagi sama sekali.

// force deploy env vars

exports.lomealTrendCatcher = functions.region(REGION).runWith({ maxInstances: 2 }).pubsub.schedule('every 24 hours').onRun(async (context) => {
    const snapshot = await db.collection('lomeal_search_misses').where('count', '>=', 5).get();
    if (snapshot.empty) return null;

    for (const doc of snapshot.docs) {
        const query = doc.data().query;
        const prompt = `Lakukan riset mendalam mengenai nutrisi rata-rata untuk makanan/produk: "${query}". Format output JSON murni: {"foods":[{"name":"${query}","grams":100,"unit":"g","nutrition":{"kcal":0,"protein":0,"carbs":0,"fat":0,"sodium":0,"sugar":0,"cholesterol":0,"satFat":0,"iron":0,"calcium":0,"purine":0}}]}`;
        
        try {
            const keys = getSharedKeys().filter(k => detectKeyProvider(k) === 'google');
            if (keys.length > 0) {
                const res = await callGoogle(keys[0], 'gemini-3.6-flash', '', [{ parts: [{ text: prompt }] }], null, 'application/json');
                const parsed = JSON.parse(res);
                if (parsed.foods && parsed.foods.length > 0) {
                    await db.collection('lomeal_pending_foods').add({
                        ...parsed.foods[0],
                        source: 'Automated Research',
                        searchCount: doc.data().count,
                        createdAt: admin.firestore.FieldValue.serverTimestamp()
                    });
                    await doc.ref.delete();
                }
            }
        } catch (e) {
            console.error('Failed to research', query, e);
        }
    }
    return null;
});
