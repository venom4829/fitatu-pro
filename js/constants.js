export const DAYS = ["Poniedziałek","Wtorek","Środa","Czwartek","Piątek","Sobota","Niedziela"];
export const SLOTS = ["Śniadanie","II śniadanie","Obiad","Podwieczorek","Kolacja"];
export const STORAGE_KEY = "fitatu_pro_modules_v1";
export const LEGACY_KEY = "fitatu_pro_state_v1";

export const DEFAULT_PROFILE = {
  age: 19,
  heightCm: 178,
  weightKg: 79,
  workoutsPerWeek: 3,
  avgSteps: 10000,
  goalPaceKgPerWeek: 0.25,
  proteinPerKg: 2.5,
  fatPerKg: 0.8,
  weighReminderDays: 14,
  lastWeighInDate: "2026-12-28",
  notificationsEnabled: false
};

export const VERIFIED_DB = [
  { id:"chk-raw", name:"Pierś z kurczaka (surowa)", kcal100:120 },
  { id:"chk-baked", name:"Pierś z kurczaka (pieczona/grill)", kcal100:165 }
];
