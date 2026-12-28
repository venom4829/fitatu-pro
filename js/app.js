import { DAYS, SLOTS } from "./constants.js";
import { loadState, saveState, getWeighReminderStatus, triggerBrowserWeighNotification } from "./storage.js";
import { computeTrendAndTdee } from "./tdee.js";
import { analyzeAndVerifyFoodPhoto, getGeminiKey, setGeminiKey } from "./vision.js?v=6";

let state = loadState();

function calcMealKcal(meal) {
  return (meal.ingredients || []).reduce(
    (s, i) => s + Math.round((Number(i.kcal100) || 0) * ((Number(i.grams) || 0) / 100)),
    0
  );
}

function calcDayKcal(day) {
  let kcal = 0;
  SLOTS.forEach((s) => (state.days[day][s] || []).forEach((m) => { kcal += calcMealKcal(m); }));
  return kcal;
}

function renderReminder() {
  const st = getWeighReminderStatus(state.profile);
  const banner = document.getElementById("reminderBanner");
  const txt = document.getElementById("reminderText");
  banner.classList.toggle("hidden", !st.due);
  if (st.due) {
    txt.textContent = `Minęło ${st.diffDays} dni od ostatniego ważenia (co ${st.everyDays} dni). Zważ się i zaktualizuj wagę.`;
    triggerBrowserWeighNotification(txt.textContent);
  }
}

function renderDiary() {
  const t = computeTrendAndTdee(state).targets;
  const daysBar = document.getElementById("daysBar");
  daysBar.innerHTML = "";
  DAYS.forEach((d) => {
    const b = document.createElement("button");
    b.className = "day-btn" + (d === state.activeDay ? " active" : "");
    b.textContent = `${d.slice(0, 3)} (${calcDayKcal(d)})`;
    b.onclick = () => { state.activeDay = d; saveState(state); renderAll(); };
    daysBar.appendChild(b);
  });

  document.getElementById("daySummaryTitle").textContent = `${state.activeDay}: ${calcDayKcal(state.activeDay)} / ${t.kcal} kcal`;
  document.getElementById("targetsReadout").textContent = `B: ${t.protein}g · T: ${t.fat}g · W: ${t.carbs}g (TDEE: ${t.tdee} kcal)`;

  const container = document.getElementById("mealsContainer");
  container.innerHTML = SLOTS.map((slot) => {
    const meals = state.days[state.activeDay][slot] || [];
    const slotKcal = meals.reduce((sum, m) => sum + calcMealKcal(m), 0);
    const itemsHtml = meals
      .map((m, idx) => `
        <div class="meal-entry">
          <span><strong>${m.title}</strong> — ${calcMealKcal(m)} kcal</span>
          <button class="btn-delete" data-del-slot="${slot}" data-del-idx="${idx}">Usuń</button>
        </div>
      `)
      .join("");

    return `
      <div class="card">
        <div class="row" style="justify-content:space-between;">
          <div><strong>${slot}</strong> <span style="color:#6b7280;">(${slotKcal} kcal)</span></div>
          <label class="btn-gallery">
            Zdjęcie z galerii
            <input type="file" accept="image/*" data-gallery-slot="${slot}" hidden />
          </label>
        </div>
        ${itemsHtml}
      </div>
    `;
  }).join("");

  container.querySelectorAll("[data-del-slot]").forEach((btn) => {
    btn.onclick = () => {
      const slot = btn.dataset.delSlot;
      const idx = Number(btn.dataset.delIdx);
      const meal = state.days[state.activeDay][slot]?.[idx];
      if (!meal) return;
      if (!confirm(`Usunąć posiłek "${meal.title}"?`)) return;
      state.days[state.activeDay][slot].splice(idx, 1);
      saveState(state);
      renderAll();
    };
  });

  container.querySelectorAll("[data-gallery-slot]").forEach((input) => {
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const slot = input.dataset.gallerySlot;
      try {
        const result = await analyzeAndVerifyFoodPhoto(file, getGeminiKey());
        state.days[state.activeDay][slot].push({
          id: Date.now(),
          title: result.title,
          confidence: result.confidence,
          auditNotes: result.auditNotes,
          ingredients: result.ingredients,
        });
        saveState(state);
        renderAll();
        if (result.auditNotes.length) {
          alert(`Zweryfikowano (${result.totalKcal} kcal). Uwagi AI:\n- ${result.auditNotes.join("\n- ")}`);
        }
      } catch (err) {
        alert(err.message);
      } finally {
        input.value = "";
      }
    };
  });
}

function renderProfileTab() {
  const p = state.profile;
  document.getElementById("profWeight").value = p.weightKg;
  document.getElementById("profHeight").value = p.heightCm;
  document.getElementById("profAge").value = p.age;
  document.getElementById("profWorkouts").value = p.workoutsPerWeek;
  document.getElementById("profSteps").value = p.avgSteps;
  document.getElementById("profPace").value = String(p.goalPaceKgPerWeek);

  const info = computeTrendAndTdee(state);
  const t = info.targets;
  document.getElementById("calcTargetsCards").innerHTML = `
    <div class="pill"><strong>BMR:</strong> ${t.bmr} kcal · <strong>TDEE:</strong> ${t.tdee} kcal</div>
    <div class="pill"><strong>Cel dzienny:</strong> ${t.kcal} kcal</div>
    <div class="pill"><strong>Białko / Tłuszcze:</strong> ${t.protein} g / ${t.fat} g</div>
    <div class="pill"><strong>Węglowodany:</strong> ${t.carbs} g · <strong>Trend:</strong> ${info.weeklyDelta >= 0 ? "+" : ""}${info.weeklyDelta} kg/tydz.</div>
  `;
}

function renderAll() { renderReminder(); renderDiary(); renderProfileTab(); }

document.querySelectorAll("nav button[data-tab]").forEach((btn) => {
  btn.onclick = () => {
    const target = btn.dataset.tab;
    document.getElementById("tab-diary").classList.toggle("hidden", target !== "diary");
    document.getElementById("tab-tdee").classList.toggle("hidden", target !== "tdee");
  };
});

document.getElementById("goWeighBtn").onclick = () => {
  document.getElementById("tab-diary").classList.add("hidden");
  document.getElementById("tab-tdee").classList.remove("hidden");
};

document.getElementById("saveProfileBtn").onclick = () => {
  const today = new Date().toISOString().slice(0, 10);
  state.profile.weightKg = Number(document.getElementById("profWeight").value) || 79;
  state.profile.heightCm = Number(document.getElementById("profHeight").value) || 178;
  state.profile.age = Number(document.getElementById("profAge").value) || 19;
  state.profile.workoutsPerWeek = Number(document.getElementById("profWorkouts").value) || 0;
  state.profile.avgSteps = Number(document.getElementById("profSteps").value) || 0;
  state.profile.goalPaceKgPerWeek = Number(document.getElementById("profPace").value) || 0;
  state.profile.lastWeighInDate = today;
  state.weights.push({ date: today, kg: state.profile.weightKg, avgKcal: calcDayKcal(state.activeDay) || computeTrendAndTdee(state).targets.kcal });
  saveState(state); renderAll();
};

document.getElementById("enableNotifBtn").onclick = async () => {
  if (!("Notification" in window)) return;
  const perm = await Notification.requestPermission();
  state.profile.notificationsEnabled = perm === "granted";
  saveState(state);
  alert(perm === "granted" ? "Powiadomienia co 14 dni włączone." : "Brak zgody na powiadomienia.");
};

const keyInput = document.getElementById("geminiKeyInput");
if (keyInput) keyInput.value = getGeminiKey();
document.getElementById("saveGeminiKeyBtn")?.addEventListener("click", () => {
  setGeminiKey(keyInput.value);
  alert("Zapisano klucz Gemini API lokalnie.");
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

renderAll();

