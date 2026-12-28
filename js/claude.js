export const CLAUDE_PROXY_STORAGE = "fitatu_pro_claude_proxy_v1";

export function getClaudeProxyUrl() {
  return (localStorage.getItem(CLAUDE_PROXY_STORAGE) || "").trim();
}

export function setClaudeProxyUrl(url) {
  localStorage.setItem(CLAUDE_PROXY_STORAGE, (url || "").trim());
}

async function fileToCompressedJpeg(file, maxSide = 1024, quality = 0.75) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Nie udało się przygotować zdjęcia.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const base64 = canvas.toDataURL("image/jpeg", quality).split(",")[1];
  if (!base64) throw new Error("Nie udało się zakodować zdjęcia.");
  return { base64, mediaType: "image/jpeg" };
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

    if (macroKcal > 0 && (Math.abs(kcal - macroKcal) / macroKcal) * 100 > 20) {
      issues.push(`Rozjazd kcal vs makro przy "${ing.name}" (${kcal} vs ${macroKcal} kcal).`);
    }
  }
  return { totalKcal, totalMacroKcal, issues };
}

export async function analyzeFoodWithClaudeProxy(file, proxyUrl) {
  const cleanUrl = (proxyUrl || "").trim();
  if (!cleanUrl.startsWith("https://")) {
    throw new Error("Podaj adres HTTPS swojego proxy do Claude (np. Cloudflare Worker).");
  }

  const { base64, mediaType } = await fileToCompressedJpeg(file);
  const res = await fetch(cleanUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageBase64: base64, mediaType }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Błąd proxy Claude (${res.status}): ${txt.slice(0, 180)}`);
  }

  const data = await res.json();
  const ingredients = (Array.isArray(data.ingredients) ? data.ingredients : [])
    .map((x, idx) => ({
      id: `${Date.now()}-c-${idx}`,
      name: String(x.name || "Składnik"),
      grams: Math.max(0, Number(x.grams) || 0),
      kcal100: Math.max(0, Number(x.kcal100) || 0),
      protein100: Math.max(0, Number(x.protein100) || 0),
      fat100: Math.max(0, Number(x.fat100) || 0),
      carbs100: Math.max(0, Number(x.carbs100) || 0),
    }))
    .filter((x) => x.grams > 0);

  if (!ingredients.length) {
    throw new Error("Claude nie rozpoznał jedzenia na zdjęciu.");
  }

  const math = auditMath(ingredients);
  return {
    title: String(data.title || "Posiłek ze zdjęcia"),
    confidence: String(data.confidence || "medium"),
    ingredients,
    totalKcal: math.totalKcal,
    auditNotes: [...(Array.isArray(data.auditNotes) ? data.auditNotes : []), ...math.issues],
  };
}
