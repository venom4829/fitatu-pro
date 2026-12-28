import { DAYS, SLOTS, VERIFIED_DB } from "./constants.js";
import { loadState, saveState, getWeighReminderStatus, triggerBrowserWeighNotification } from "./storage.js";
import { computeTrendAndTdee } from "./tdee.js";

let state = loadState();

function calcDayKcal(day) {
  let kcal = 0;
  SLOTS.forEach(s => (state.days[day][s] || []).forEach(m => (m.ingredients || []).forEach(i => {
    kcal += Math.round((Number(i.kcal100) || 0) * ((Number(i.grams) || 0) / 100));
  })));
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
  DAYS.forEach(d => {
    const b = document.createElement("button");
    b.className = "day-btn" + (d === state.activeDay ? " active" : "");
    b.textContent = `${d.slice(0,3)} (${calcDayKcal(d)})`;
    b.onclick = () => { state.activeDay = d; saveState(state); renderAll(); };
    daysBar.appendChild(b);
  });

  document.getElementById("daySummaryTitle").textContent = `${state.activeDay}: ${calcDayKcal(state.activeDay)} / ${t.kcal} kcal`;
  document.getElementById("targetsReadout").textContent = `B: ${t.protein}g · T: ${t.fat}g · W: ${t.carbs}g (TDEE: ${t.tdee} kcal)`;

  const container = document.getElementById("mealsContainer");
  container.innerHTML = SLOTS.map(slot => {
    const meals = state.days[state.activeDay][slot] || [];
    return `<div class="card"><div class="row" style="justify-content:space-between;"><strong>${slot}</strong><button class="primary" data-add-slot="${slot}">+ Kurczak 150g</button></div><div style="margin-top:8px;color:#6b7280;font-size:0.9rem;">Wpisy: ${meals.length}</div></div>`;
  }).join("");

  container.querySelectorAll("[data-add-slot]").forEach(btn => {
    btn.onclick = () => {
      const chicken = VERIFIED_DB[1];
      state.days[state.activeDay][btn.dataset.addSlot].push({ id: Date.now(), title: chicken.name, ingredients: [{ ...chicken, grams: 150 }] });
      saveState(state); renderAll();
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

document.querySelectorAll("nav button[data-tab]").forEach(btn => {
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

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

renderAll();
