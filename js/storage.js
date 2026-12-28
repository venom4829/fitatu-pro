import { DAYS, SLOTS, STORAGE_KEY, LEGACY_KEY, DEFAULT_PROFILE } from "./constants.js";

export function defaultState() {
  const days = {};
  DAYS.forEach(d => { days[d] = {}; SLOTS.forEach(s => { days[d][s] = []; }); });
  return {
    activeDay: DAYS[0],
    profile: { ...DEFAULT_PROFILE },
    days,
    weights: [
      { date: "2026-12-14", kg: 78.8, avgKcal: 3150 },
      { date: "2026-12-28", kg: 79.0, avgKcal: 3200 }
    ]
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY);
    if (!raw) return defaultState();
    const p = JSON.parse(raw);
    const base = defaultState();
    base.profile = { ...DEFAULT_PROFILE, ...(p.profile || {}) };
    DAYS.forEach(d => SLOTS.forEach(s => {
      if (Array.isArray(p?.days?.[d]?.[s])) base.days[d][s] = p.days[d][s];
    }));
    base.activeDay = DAYS.includes(p?.activeDay) ? p.activeDay : DAYS[0];
    if (Array.isArray(p?.weights) && p.weights.length) base.weights = p.weights;
    return base;
  } catch { return defaultState(); }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getWeighReminderStatus(profile, now = new Date()) {
  const everyDays = Number(profile.weighReminderDays) || 14;
  const lastDate = profile.lastWeighInDate ? new Date(profile.lastWeighInDate + "T00:00:00") : now;
  const diffDays = Math.floor((now - lastDate) / 86400000);
  return { due: diffDays >= everyDays, diffDays, everyDays };
}

export function triggerBrowserWeighNotification(body) {
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Przypomnienie o ważeniu", { body });
  }
}
