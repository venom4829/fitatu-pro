export function calculateTargetsFromProfile(profile, emaTdeeOverride = null) {
  const weight = Number(profile.weightKg) || 79;
  const height = Number(profile.heightCm) || 178;
  const age = Number(profile.age) || 19;
  const steps = Number(profile.avgSteps) || 0;
  const workouts = Number(profile.workoutsPerWeek) || 0;
  const pace = Number(profile.goalPaceKgPerWeek) || 0;

  const bmr = 10 * weight + 6.25 * height - 5 * age + 5;
  const stepBonus = Math.min(0.25, Math.max(0, (steps - 4000) / 30000));
  const gymBonus = Math.min(0.22, workouts * 0.055);
  const formulaTdee = Math.round(bmr * (1.2 + stepBonus + gymBonus));
  const tdee = emaTdeeOverride && emaTdeeOverride > 1200 ? emaTdeeOverride : formulaTdee;
  const kcal = Math.max(1400, Math.round(tdee + pace * 1100));

  const protein = Math.round(weight * (Number(profile.proteinPerKg) || 2.5));
  const fat = Math.round(weight * (Number(profile.fatPerKg) || 0.8));
  const carbs = Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4));

  return { bmr: Math.round(bmr), tdee, kcal, protein, fat, carbs };
}

export function computeTrendAndTdee(state) {
  const sorted = [...(state.weights || [])].sort((a, b) => a.date.localeCompare(b.date));
  const alpha = 0.35;
  let ema = sorted[0]?.kg ?? state.profile.weightKg;
  const series = sorted.map((w, idx) => {
    ema = idx === 0 ? w.kg : alpha * w.kg + (1 - alpha) * ema;
    return { ...w, trend: Number(ema.toFixed(2)) };
  });

  const first = series[0];
  const last = series[series.length - 1];
  const daysSpan = first && last ? Math.max(1, (new Date(last.date) - new Date(first.date)) / 86400000) : 14;
  const weeklyDelta = first && last ? ((last.trend - first.trend) / daysSpan) * 7 : 0;

  const fallback = calculateTargetsFromProfile(state.profile);
  const avgIntake = series.reduce((acc, x) => acc + (Number(x.avgKcal) || fallback.kcal), 0) / Math.max(1, series.length);
  const impliedTdee = series.length >= 2 ? Math.round(avgIntake - weeklyDelta * 1100) : fallback.tdee;
  const targets = calculateTargetsFromProfile(state.profile, impliedTdee);

  return { series, weeklyDelta: Number(weeklyDelta.toFixed(2)), targets };
}
