const { normalizeParsedOrder, normalizePhone, extractPhoneFromText } = require('./normalize');
const { resolveOrderPrice } = require('./price');
const { isSpamMessage } = require('./spamFilter');
const { parseWithRegex, extractRoute } = require('./regexParser');
const { isStrictFilters, UNKNOWN_CAR_TYPE } = require('../config/constants');

const AI_PROMPT_STRICT =
  "JSON only: from_region,to_region,car_type,cargo_details,phone_number. " +
  "Regions:Toshkent,Farg'ona,Andijon,Namangan,Samarqand,Buxoro,Navoiy,Jizzax,Sirdaryo,Qashqadaryo,Surxondaryo,Xorazm,Qoraqalpog'iston. " +
  "Map districts: Qo'qon/Marg'ilon/Rishton/Oltiariq/Quva/Bog'dod/Uchko'prik→Farg'ona; " +
  "Asaka/Shahrixon/Xo'jaobod/Bo'z/Marhamat/Qorasuv→Andijon; " +
  "Chust/Pop/Kosonsoy/To'raqo'rg'on/Uychi→Namangan; " +
  "Kattaqo'rg'on/Urgut/Toyloq/Oqdaryo/Pastdarg'om→Samarqand; " +
  "Qarshi/Shahrisabz/Kitob/G'uzor/Koson/Nishon→Qashqadaryo; " +
  "Termiz/Denov/Sherobod/Sho'rchi/Boysun→Surxondaryo; " +
  "Zarafshon/Uchquduq→Navoiy; Guliston/Yangiyer→Sirdaryo; Urganch/Xiva→Xorazm; Nukus→Qoraqalpog'iston. " +
  "Never map Navoiy/Jizzax/Sirdaryo/Xorazm/Qoraqalpog'iston to Qashqadaryo. " +
  "Cars:Labo/Damas,Gazel,Isuzu,Fura or Ko'rsatilmagan. Phone:+998. Spam:{\"error\":\"spam\"}";

const AI_PROMPT_RELAXED =
  "JSON only: from_region,to_region,car_type,cargo_details,phone_number. " +
  "Regions:Toshkent,Farg'ona,Andijon,Namangan,Samarqand,Buxoro,Navoiy,Jizzax,Sirdaryo,Qashqadaryo,Surxondaryo,Xorazm,Qoraqalpog'iston. " +
  "Districts MUST map to province: Qo'qon/Kokand/Marg'ilon/Rishton/Quva→Farg'ona; " +
  "Asaka/Shahrixon/Marhamat→Andijon; Chust/Pop/Kosonsoy→Namangan; " +
  "Urgut/Kattaqo'rg'on→Samarqand; Qarshi/G'uzor/Koson→Qashqadaryo; Termiz/Denov→Surxondaryo; " +
  "Zarafshon→Navoiy; Guliston→Sirdaryo; Urganch→Xorazm; Nukus→Qoraqalpog'iston. " +
  "Keep Navoiy/Jizzax/Sirdaryo/Xorazm/Qoraqalpog'iston as their own names (NOT Qashqadaryo). " +
  "Cars:Labo/Damas,Gazel,Isuzu,Fura,chakman,kamaz→Fura; unknown→Ko'rsatilmagan. Always extract phone +998 if present.";

const MAX_INPUT_CHARS = 800;
const aiCache = new Map();
const CACHE_MAX = 500;

let aiStats = { regex: 0, cache: 0, ai: 0, spam: 0 };

let geminiClient = null;

function getGemini() {
  if (geminiClient) return geminiClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY must be set');
  // Og'ir kutubxona faqat Gemini ishlatilganda yuklanadi (xotira tejash)
  const { GoogleGenAI } = require('@google/genai');
  geminiClient = new GoogleGenAI({ apiKey });
  return geminiClient;
}

function cacheKey(text) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function aiPrompt() {
  return isStrictFilters() ? AI_PROMPT_STRICT : AI_PROMPT_RELAXED;
}

function parseJsonResponse(raw) {
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (isStrictFilters() && parsed.error === 'spam') return null;
    const order = normalizeParsedOrder(parsed);
    if (!order) return null;
    return {
      ...order,
      ...resolveOrderPrice({
        price: parsed.price ?? parsed.narx ?? parsed.price_uzs,
        cargo_details: order.cargo_details,
      }),
    };
  } catch {
    return null;
  }
}

async function parseWithDeepSeek(text) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error('DEEPSEEK_API_KEY must be set');

  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'deepseek-chat',
      messages: [
        { role: 'system', content: aiPrompt() },
        { role: 'user', content: text },
      ],
      temperature: 0,
      max_tokens: 80,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`DeepSeek ${res.status}: ${errText.slice(0, 150)}`);
  }

  const data = await res.json();
  return (data.choices?.[0]?.message?.content || '').trim();
}

async function parseWithGemini(text) {
  const gemini = getGemini();
  const response = await gemini.models.generateContent({
    model: 'gemini-2.0-flash',
    contents: text,
    config: { systemInstruction: aiPrompt(), temperature: 0, maxOutputTokens: 180 },
  });
  return (response.text || '').trim();
}

async function parseWithAI(text) {
  const truncated = text.slice(0, MAX_INPUT_CHARS);
  const useGemini = !!process.env.GEMINI_API_KEY;
  const raw = useGemini ? await parseWithGemini(truncated) : await parseWithDeepSeek(truncated);
  return parseJsonResponse(raw);
}

/**
 * 1) Spam filter (0 token)
 * 2) Regex parser (0 token)
 * 3) Cache (0 token)
 * 4) AI faqat qolganlarida
 */
async function parseCargoMessage(text) {
  if (!text?.trim()) return null;

  if (isSpamMessage(text)) {
    aiStats.spam++;
    return null;
  }

  const regexResult = parseWithRegex(text);
  if (regexResult) {
    aiStats.regex++;
    return {
      ...regexResult,
      ...resolveOrderPrice({ cargo_details: regexResult.cargo_details || text }),
    };
  }

  // Regex to'liq tutmadi — marshrut+telefon bor bo'lsa AI siz tez yo'l
  const route = extractRoute(text);
  const phone = extractPhoneFromText(text);
  if (route && phone) {
    const quick = normalizeParsedOrder({
      from_region: route.from_region,
      to_region: route.to_region,
      car_type: UNKNOWN_CAR_TYPE,
      cargo_details: text.slice(0, 300),
      phone_number: phone,
    });
    if (quick) {
      aiStats.regex++;
      return {
        ...quick,
        ...resolveOrderPrice({ cargo_details: quick.cargo_details || text }),
      };
    }
  }

  const key = cacheKey(text);
  if (aiCache.has(key)) {
    aiStats.cache++;
    return aiCache.get(key);
  }

  if (!process.env.GEMINI_API_KEY && !process.env.DEEPSEEK_API_KEY) {
    throw new Error('Set GEMINI_API_KEY or DEEPSEEK_API_KEY');
  }

  aiStats.ai++;
  let result = await parseWithAI(text);

  if (result && !String(result.cargo_details || '').trim()) {
    result = { ...result, cargo_details: text.slice(0, 800) };
  }
  if (result && !normalizePhone(result.phone_number)) {
    const phone = extractPhoneFromText(text);
    if (phone) result = { ...result, phone_number: phone };
  }

  if (aiCache.size >= CACHE_MAX) {
    const first = aiCache.keys().next().value;
    aiCache.delete(first);
  }
  aiCache.set(key, result);

  return result;
}

function getAiStats() {
  return { ...aiStats };
}

function logAiStats() {
  const s = aiStats;
  const total = s.regex + s.cache + s.ai + s.spam;
  if (total === 0) return;
  console.log(
    `[ai] Stat: regex=${s.regex} cache=${s.cache} ai=${s.ai} spam=${s.spam} ` +
      `(AI ${total ? Math.round((s.ai / total) * 100) : 0}% chaqiruv)`
  );
}

module.exports = { parseCargoMessage, getAiStats, logAiStats };
