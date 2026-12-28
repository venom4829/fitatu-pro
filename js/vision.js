export const GEMINI_KEY_STORAGE = "fitatu_pro_gemini_key_v1";

export function getGeminiKey() {
  return (localStorage.getItem(GEMINI_KEY_STORAGE) || "").trim();
}

export function setGeminiKey(key) {
  localStorage.setItem(GEMINI_KEY_STORAGE, (key || "").trim());
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = String(reader.result || "").split(",")[1];
      if (!base64) return reject(new Error("Nie udało się odczytać zdjęcia."));
      resolve(base64);
    };
    reader.onerror = () => reject(new Error("Błąd odczytu pliku z galerii."));
    reader.readAsDataURL(file);
  });
}

function parseJsonStrict(rawText) {
  const cleaned = String(rawText || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

async function callGemini(apiKey, parts, temperature = 0.2) {
  const url = `[https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$](https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$){encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      generationConfig: { temperature, responseMimeType: "application/json" },
      contents: [{ parts }],
    }),
  });

  if (!res.ok) {
    throw new Error(`Błąd API (${res.status}). Sprawdź klucz lub limit.`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("API nie zwróciło treści.");
  return parseJsonStrict(text);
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
  if (!apiKey) {
    throw new Error("Brak klucza Gemini API. Wpisz go w zakładce Waga, Profil & TDEE.");
  }

  const base64 = await fileToBase64(file);
  const mimeType = file.type || "image/jpeg";
  const imagePart = { inlineData: { mimeType, data: base64 } };

  const estimatePrompt = `
Przeanalizuj zdjęcie posiłku i oszacuj składniki, gramaturę (g) oraz wartości na 100 g.
Jeśli na zdjęciu nie ma jedzenia, zwróć pustą tablicę ingredients.
Zwróć wyłącznie JSON:
{
  "title": "nazwa posiłku",
  "ingredients": [
    { "name": "składnik", "grams": 150, "kcal100": 130, "protein100": 2.7, "fat100": 0.3, "carbs100": 28 }
  ]
}`;

  const draft = await callGemini(apiKey, [{ text: estimatePrompt }, imagePart], 0.2);
  const draftIngredients = (Array.isArray(draft.ingredients) ? draft.ingredients : [])
    .map((x, idx) => ({
      id: `${Date.now()}-${idx}`,
      name: String(x.name || "Składnik"),
      grams: Math.max(0, Number(x.grams) || 0),
      kcal100: Math.max(0, Number(x.kcal100) || 0),
      protein100: Math.max(0, Number(x.protein100) || 0),
      fat100: Math.max(0, Number(x.fat100) || 0),
      carbs100: Math.max(0, Number(x.carbs100) || 0),
    }))
    .filter((x) => x.grams > 0);

  if (!draftIngredients.length) {
    throw new Error("AI nie rozpoznało jedzenia na zdjęciu — nic nie dodano.");
  }

  const verifyPrompt = `
Jesteś audytorem żywieniowym. Sprawdź poniższą estymację względem zdjęcia posiłku.
Popraw ewidentne błędy gramatury lub kcal/100g (np. pomylony surowy/gotowany, brak tłuszczu z obróbki), ale nie zmyślaj losowych pozycji.
Zwróć wyłącznie JSON:
{
  "title": "poprawiona nazwa posiłku",
  "confidence": "high" | "medium" | "low",
  "auditNotes": ["krótka uwaga 1"],
  "ingredients": [
    { "name": "składnik", "grams": 150, "kcal100": 130, "protein100": 2.7, "fat100": 0.3, "carbs100": 28 }
  ]
}
Estymacja do sprawdzenia: ${JSON.stringify({ title: draft.title, ingredients: draftIngredients })}`;

  const verified = await callGemini(apiKey, [{ text: verifyPrompt }, imagePart], 0.1);
  const finalIngredients = (Array.isArray(verified.ingredients) && verified.ingredients.length
    ? verified.ingredients
    : draftIngredients
  )
    .map((x, idx) => ({
      id: `${Date.now()}-v-${idx}`,
      name: String(x.name || "Składnik"),
      grams: Math.max(0, Number(x.grams) || 0),
      kcal100: Math.max(0, Number(x.kcal100) || 0),
      protein100: Math.max(0, Number(x.protein100) || 0),
      fat100: Math.max(0, Number(x.fat100) || 0),
      carbs100: Math.max(0, Number(x.carbs100) || 0),
    }))
    .filter((x) => x.grams > 0);

  const mathAudit = auditMath(finalIngredients);
  const notes = [
    ...(Array.isArray(verified.auditNotes) ? verified.auditNotes : []),
    ...mathAudit.issues,
  ];

  return {
    title: String(verified.title || draft.title || "Posiłek ze zdjęcia"),
    confidence: String(verified.confidence || "medium"),
    ingredients: finalIngredients,
    totalKcal: mathAudit.totalKcal,
    totalMacroKcal: mathAudit.totalMacroKcal,
    auditNotes: notes,
  };
}
