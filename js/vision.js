export const GEMINI_KEY_STORAGE = "fitatu_pro_gemini_key_v1";
export const GEMINI_DOUBLE_PASS_STORAGE = "fitatu_pro_gemini_double_pass_v1";

const MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];
const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export function getGeminiKey() {
  return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim();
}

export function setGeminiKey(key) {
  localStorage.setItem(GEMINI_KEY_STORAGE, (key || "").trim());
}

export function getDoublePassEnabled() {
  return localStorage.getItem(GEMINI_DOUBLE_PASS_STORAGE) === "1";
}

export function setDoublePassEnabled(enabled) {
  localStorage.setItem(GEMINI_DOUBLE_PASS_STORAGE, enabled ? "1" : "0");
}

async function fileToCompressedJpegBase64(file, maxSide = 1024, quality = 0.75) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Nie udało się przygotować podglądu zdjęcia.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const base64 = dataUrl.split(",")[1];
  if (!base64) throw new Error("Nie udało się zakodować zdjęcia.");
  return { base64, mimeType: "image/jpeg" };
}

function parseJsonStrict(rawText) {
  const cleaned = String(rawText || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

function formatHttpError(status, bodyText, model) {
  const trimmed = String(bodyText || "").trim();
  if (trimmed.startsWith("<")) {
    return `Błąd API (${status}) na modelu ${model}: serwer zwrócił stronę HTML zamiast JSON (sprawdź adres/proxy lub blokadę sieci).`;
  }
  let detail = "";
  try {
    const parsed = JSON.parse(trimmed);
    detail = parsed?.error?.message || "";
  } catch {
    detail = trimmed.slice(0, 180);
  }

  if (status === 405) {
    return `Błąd 405 (Method Not Allowed) dla ${model}. Żądanie POST nie dotarło do API Gemini.${detail ? ` (${detail})` : ""}`;
  }
  if (status === 429) {
    return `Limit zapytań/tokenów Gemini (429). Odczekaj chwilę albo sprawdź limit w Google AI Studio.${detail ? ` (${detail})` : ""}`;
  }
  if (status === 403 || status === 401) {
    return `Brak dostępu lub zły klucz API (${status}). Sprawdź klucz w AI Studio.${detail ? ` (${detail})` : ""}`;
  }
  return `Błąd API (${status}) na ${model}.${detail ? ` ${detail}` : ""}`;
}

async function callGeminiWithFallback(apiKey, parts, temperature = 0.2) {
  const cleanKey = String(apiKey || "").trim();
  if (!cleanKey) {
    throw new Error("Brak klucza Gemini API. Wpisz go w zakładce Waga, Profil & TDEE.");
  }

  let lastError = null;

  for (const model of MODELS) {
    const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;
    if (!url.startsWith(`${API_BASE}/`)) {
      throw new Error("Nieprawidłowy adres endpointu API.");
    }

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: { temperature, responseMimeType: "application/json" },
        contents: [{ parts }],
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error("API nie zwróciło treści.");
      return { parsed: parseJsonStrict(text), model };
    }

    const bodyText = await res.text().catch(() => "");
    console.error("Gemini error:", model, res.status, url, bodyText.slice(0, 300));
    lastError = new Error(formatHttpError(res.status, bodyText, model));

    if (res.status === 401 || res.status === 403) break;
  }

  throw lastError || new Error("Nie udało się połączyć z Gemini API.");
}

function normalizeIngredients(rawList, prefix) {
  return (Array.isArray(rawList) ? rawList : [])
    .map((x, idx) => ({
      id: `${Date.now()}-${prefix}-${idx}`,
      name: String(x.name || "Składnik"),
      grams: Math.max(0, Number(x.grams) || 0),
      kcal100: Math.max(0, Number(x.kcal100) || 0),
      protein100: Math.max(0, Number(x.protein100) || 0),
      fat100: Math.max(0, Number(x.fat100) || 0),
      carbs100: Math.max(0, Number(x.carbs100) || 0),
    }))
    .filter((x) => x.grams > 0);
}

function auditMath(ingredients) {
  const issues = [];
  let totalKcal = 0;
  let totalMacroKcal = 0;

  for (const ing of ingredients) {
    const factor = ing.grams / 100;
    const kcal = Math.round(ing.kcal100 * factor);
    const macroKcal = Math.round((ing.protein100 * 4 + ing.fat100 * 9 + ing.carbs100 * 4) * factor);
    totalKcal += kcal;
    totalMacroKcal += macroKcal;

    if (macroKcal > 0) {
      const diffPct = (Math.abs(kcal - macroKcal) / macroKcal) * 100;
      if (diffPct > 20) {
        issues.push(`Rozjazd kcal vs makro przy "${ing.name}" (${kcal} vs ${macroKcal} kcal).`);
      }
    }
  }

  return { totalKcal, totalMacroKcal, issues };
}

export async function analyzeAndVerifyFoodPhoto(file, apiKey) {
  const { base64, mimeType } = await fileToCompressedJpegBase64(file);
  const imagePart = { inlineData: { mimeType, data: base64 } };

  const singlePassPrompt = `
Przeanalizuj zdjęcie posiłku, oszacuj składniki, gramaturę (g) oraz makro na 100 g, a następnie zrób krótki audyt (czy nie brakuje tłuszczu z obróbki, czy kcal zgadza się z 4B+9T+4W).
Jeśli na zdjęciu nie ma jedzenia, zwróć pustą tablicę ingredients.
Zwróć wyłącznie JSON:
{
  "title": "nazwa posiłku",
  "confidence": "high" | "medium" | "low",
  "auditNotes": ["krótka uwaga"],
  "ingredients": [
    { "name": "składnik", "grams": 150, "kcal100": 130, "protein100": 2.7, "fat100": 0.3, "carbs100": 28 }
  ]
}`;

  const first = await callGeminiWithFallback(apiKey, [{ text: singlePassPrompt }, imagePart], 0.2);
  let finalIngredients = normalizeIngredients(first.parsed.ingredients, "s");

  if (!finalIngredients.length) {
    throw new Error("AI nie rozpoznało jedzenia na zdjęciu — nic nie dodano.");
  }

  let title = String(first.parsed.title || "Posiłek ze zdjęcia");
  let confidence = String(first.parsed.confidence || "medium");
  let notes = Array.isArray(first.parsed.auditNotes) ? first.parsed.auditNotes : [];

  if (getDoublePassEnabled()) {
    const verifyPrompt = `
Sprawdź i popraw tę estymację względem zdjęcia (nie zmyślaj nowych pozycji). Zwróć JSON:
{
  "title": "nazwa",
  "confidence": "high" | "medium" | "low",
  "auditNotes": ["uwaga"],
  "ingredients": [
    { "name": "składnik", "grams": 150, "kcal100": 130, "protein100": 2.7, "fat100": 0.3, "carbs100": 28 }
  ]
}
Dane: ${JSON.stringify({ title, ingredients: finalIngredients })}`;

    try {
      const second = await callGeminiWithFallback(apiKey, [{ text: verifyPrompt }, imagePart], 0.1);
      const checked = normalizeIngredients(second.parsed.ingredients, "v");
      if (checked.length) finalIngredients = checked;
      title = String(second.parsed.title || title);
      confidence = String(second.parsed.confidence || confidence);
      notes = [...notes, ...(Array.isArray(second.parsed.auditNotes) ? second.parsed.auditNotes : [])];
    } catch {
      notes.push("Drugi przebieg audytu pominięto (limit/odpowiedź API).");
    }
  }

  const mathAudit = auditMath(finalIngredients);
  const allNotes = [...notes, ...mathAudit.issues];

  return {
    title,
    confidence,
    ingredients: finalIngredients,
    totalKcal: mathAudit.totalKcal,
    totalMacroKcal: mathAudit.totalMacroKcal,
    auditNotes: allNotes,
  };
}
