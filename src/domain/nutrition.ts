import { diffDaysIsoDate, estimateTreadmillKcalPerMin } from './training';
import type {
  EveningAdviceInput,
  EveningAdviceResult,
  MacroTargets,
  MacroTotals,
  MealEntry,
  UserProfile,
} from './types';

const ACTIVITY_MULTIPLIERS: Record<UserProfile['activityLevel'], number> = {
  desk: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

/**
 * Estimates daily calorie & macro targets using Mifflin-St Jeor BMR + activity
 * multiplier + goal weight trajectory, clamped to safe minimum floors.
 */
export function calculateRecommendedTargets(
  profile: UserProfile,
  weekNumber = 1,
): MacroTargets {
  const bmr =
    10 * profile.startWeightKg +
    6.25 * profile.heightCm -
    5 * profile.age +
    (profile.sex === 'male' ? 5 : -161);
  const tdee = bmr * (ACTIVITY_MULTIPLIERS[profile.activityLevel] ?? 1.2);

  let days = 180;
  try {
    const computed = diffDaysIsoDate(profile.startDate, profile.targetDate);
    if (computed > 0) {
      days = computed;
    }
  } catch {
    days = 180;
  }

  const weightDeltaKg = profile.targetWeightKg - profile.startWeightKg;
  const rawDailyDelta = (weightDeltaKg * 7700) / days;
  const clampedDelta = Math.max(-750, Math.min(400, rawDailyDelta));

  const minCalories = profile.sex === 'male' ? 1500 : 1200;
  const rawCalories = Math.max(minCalories, tdee + clampedDelta);
  const calories = Math.round(rawCalories / 10) * 10;

  const targetRefKg =
    profile.targetWeightKg > 0 ? profile.targetWeightKg : profile.startWeightKg;
  const maxProteinG = Math.floor((calories * 0.4) / 4);
  const proteinG = Math.min(
    maxProteinG,
    Math.max(70, Math.round(targetRefKg * 1.8)),
  );
  const fatG = Math.max(35, Math.round((calories * 0.28) / 9));
  const remainingForCarbs = calories - proteinG * 4 - fatG * 9;
  const carbsG = Math.max(50, Math.round(remainingForCarbs / 4));

  return {
    calories,
    proteinG,
    carbsG,
    fatG,
    weekNumber: Math.max(1, Math.round(weekNumber)),
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function sumDailyMacros(meals: readonly MealEntry[]): MacroTotals {
  let calories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;

  for (const meal of meals) {
    calories += meal.calories;
    proteinG += meal.proteinG;
    carbsG += meal.carbsG;
    fatG += meal.fatG;
  }

  return {
    calories: round1(calories),
    proteinG: round1(proteinG),
    carbsG: round1(carbsG),
    fatG: round1(fatG),
  };
}

export function computeRemainingMacros(
  targets: MacroTargets,
  logged: MacroTotals,
): MacroTotals {
  return {
    calories: round1(targets.calories - logged.calories),
    proteinG: round1(targets.proteinG - logged.proteinG),
    carbsG: round1(targets.carbsG - logged.carbsG),
    fatG: round1(targets.fatG - logged.fatG),
  };
}

export function estimateStepCaloriesBurned(
  steps: number,
  bodyWeightKg: number,
): number {
  if (!Number.isFinite(steps) || steps <= 0) {
    return 0;
  }
  const safeWeight =
    Number.isFinite(bodyWeightKg) && bodyWeightKg > 0 ? bodyWeightKg : 75;
  // Standard walking expenditure: ~0.00055 kcal/step/kg (~44 kcal per 1,000 steps at 80 kg)
  return Math.round(steps * safeWeight * 0.00055);
}

export type ActivityBurnSource = 'Smartwatch' | 'Workouts' | 'Steps (est.)';

export interface DailyActivityBurnSummary {
  totalBurnKcal: number;
  watchActiveKcal: number;
  cardioKcal: number;
  stepEstimatedKcal: number;
  sourceLabel: ActivityBurnSource | null;
}

export function computeDailyActivityBurn(input: {
  watchActiveCaloriesKcal?: number;
  cardioCaloriesKcal: number;
  steps: number;
  bodyWeightKg: number;
}): DailyActivityBurnSummary {
  const watchActiveKcal = Math.max(
    0,
    Math.round(input.watchActiveCaloriesKcal ?? 0),
  );
  const cardioKcal = Math.max(0, Math.round(input.cardioCaloriesKcal));
  const stepEstimatedKcal = estimateStepCaloriesBurned(
    input.steps,
    input.bodyWeightKg,
  );

  // Smartwatch active calories already cover daily steps + watch-tracked workouts.
  // Take max vs logged FitTrack cardio so we never double-count.
  if (watchActiveKcal > 0) {
    if (watchActiveKcal >= cardioKcal) {
      return {
        totalBurnKcal: watchActiveKcal,
        watchActiveKcal,
        cardioKcal,
        stepEstimatedKcal,
        sourceLabel: 'Smartwatch',
      };
    }
    return {
      totalBurnKcal: cardioKcal,
      watchActiveKcal,
      cardioKcal,
      stepEstimatedKcal,
      sourceLabel: 'Workouts',
    };
  }

  // Fallback when watch synced steps without ActiveCaloriesBurnedRecord:
  // use max of cardio vs step estimate to avoid double-counting walks/runs.
  if (cardioKcal > 0 && cardioKcal >= stepEstimatedKcal) {
    return {
      totalBurnKcal: cardioKcal,
      watchActiveKcal: 0,
      cardioKcal,
      stepEstimatedKcal,
      sourceLabel: 'Workouts',
    };
  }

  if (stepEstimatedKcal > 0) {
    return {
      totalBurnKcal: stepEstimatedKcal,
      watchActiveKcal: 0,
      cardioKcal,
      stepEstimatedKcal,
      sourceLabel: 'Steps (est.)',
    };
  }

  return {
    totalBurnKcal: 0,
    watchActiveKcal: 0,
    cardioKcal: 0,
    stepEstimatedKcal: 0,
    sourceLabel: null,
  };
}

export function shouldWarnCaffeine(
  timeHHmm: string,
  isCaffeinated: boolean,
  cutoffHour = 18,
): boolean {
  if (!isCaffeinated) {
    return false;
  }
  const match = /^(\d{1,2}):(\d{2})$/.exec(timeHHmm.trim());
  if (!match) {
    return false;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return false;
  }
  return hour >= cutoffHour || hour < 4;
}

function formatCutoffLabel(cutoffHour: number): string {
  if (cutoffHour === 18) return '6:00 PM';
  const suffix = cutoffHour >= 12 ? 'PM' : 'AM';
  const hour12 = cutoffHour % 12 === 0 ? 12 : cutoffHour % 12;
  return `${hour12}:00 ${suffix}`;
}

export function generateEveningAdvice(
  input: EveningAdviceInput,
): EveningAdviceResult {
  const effectiveRemainingKcal =
    input.remainingKcal + Math.max(0, input.cardioBurnToday);
  const cutoffHour = input.caffeineCutoffHour ?? 18;
  const isEveningOrNight =
    input.currentHour >= cutoffHour || input.currentHour < 4;
  const sleepSuffix = isEveningOrNight
    ? ` Choose caffeine-free after ${formatCutoffLabel(cutoffHour)} to protect sleep.`
    : '';

  // 1. Over calorie budget or high-fat meal offset
  if (
    effectiveRemainingKcal < -100 ||
    (input.loggedFatG > input.targetFatG + 15 && effectiveRemainingKcal < 100)
  ) {
    const excessKcal = Math.max(0, -effectiveRemainingKcal);
    const targetBurn =
      excessKcal > 0
        ? excessKcal
        : Math.max(120, Math.round((input.loggedFatG - input.targetFatG) * 9));

    const computedRate = estimateTreadmillKcalPerMin(
      input.currentWeightKg,
      8,
      4.5,
      'incline_walk',
    );
    const rate = computedRate > 0 ? computedRate : 8.42;
    const suggestedWalkMinutes = Math.min(
      45,
      Math.max(15, Math.ceil(targetBurn / rate)),
    );
    const suggestedWalkBurnKcal = Math.round(suggestedWalkMinutes * rate);

    const roundedExcessKcal = Math.round(excessKcal);
    const leadMessage =
      roundedExcessKcal > 0
        ? `You are ${roundedExcessKcal} kcal over net target${input.loggedFatG > input.targetFatG + 15 ? ` with ${round1(input.loggedFatG)}g fat logged` : ''}.`
        : `High fat intake (${Math.round(input.loggedFatG)}g vs ${Math.round(input.targetFatG)}g target) with limited calorie room (${Math.round(effectiveRemainingKcal)} kcal left).`;

    return {
      type: 'cardio_offset',
      title: 'Offset Surplus with Incline Walk',
      message: `${leadMessage} A ${suggestedWalkMinutes}-min treadmill walk at 8% incline (4.5 kph) burns ~${suggestedWalkBurnKcal} kcal.`,
      suggestedWalkMinutes,
      suggestedWalkBurnKcal,
      recommendedAction: {
        type: 'log_incline_walk',
        label: `Log ${suggestedWalkMinutes}m Incline Walk (~${suggestedWalkBurnKcal} kcal)`,
      },
    };
  }

  // 2. Large protein gap with plenty of calorie headroom -> 2 scoops caffeine-free whey
  if (input.remainingProteinG >= 35 && effectiveRemainingKcal >= 220) {
    return {
      type: 'whey_two_scoops',
      title: '2 Scoops Caffeine-Free Active Whey',
      message: `You still need ${round1(input.remainingProteinG)}g protein with ${Math.round(effectiveRemainingKcal)} kcal left. Take 2 scoops of caffeine-free Active Whey (248 kcal, 48g protein).${sleepSuffix}`,
      recommendedAction: {
        type: 'add_whey_2_caffeine_free',
        label: 'Add 2 Scoops Caffeine-Free Whey',
      },
    };
  }

  // 3. Moderate protein gap with room -> 1 scoop caffeine-free whey
  if (input.remainingProteinG >= 15 && effectiveRemainingKcal >= 100) {
    return {
      type: 'whey_one_scoop',
      title: '1 Scoop Caffeine-Free Active Whey',
      message: `You need ${round1(input.remainingProteinG)}g more protein and have ${Math.round(effectiveRemainingKcal)} kcal remaining. Add 1 scoop of caffeine-free Active Whey (124 kcal, 24g protein).${sleepSuffix}`,
      recommendedAction: {
        type: 'add_whey_1_caffeine_free',
        label: 'Add 1 Scoop Caffeine-Free Whey',
      },
    };
  }

  // 4. Protein needed, tight calories -> 1 scoop whey + short walk
  if (input.remainingProteinG >= 15 && effectiveRemainingKcal < 100) {
    const computedRate = estimateTreadmillKcalPerMin(
      input.currentWeightKg,
      8,
      4.5,
      'incline_walk',
    );
    const rate = computedRate > 0 ? computedRate : 8.42;
    const suggestedWalkMinutes = 15;
    const suggestedWalkBurnKcal = Math.round(suggestedWalkMinutes * rate);

    return {
      type: 'whey_plus_walk',
      title: '1 Scoop Whey + 15m Easy Incline Walk',
      message: `You need ${round1(input.remainingProteinG)}g protein with tight calories (${Math.round(effectiveRemainingKcal)} kcal left). Pair 1 scoop caffeine-free Active Whey (124 kcal) with a ${suggestedWalkMinutes}-min incline walk (~${suggestedWalkBurnKcal} kcal burn).${sleepSuffix}`,
      suggestedWalkMinutes,
      suggestedWalkBurnKcal,
      recommendedAction: {
        type: 'add_whey_1_caffeine_free',
        label: 'Add 1 Scoop Caffeine-Free Whey',
      },
    };
  }

  // 5. On track
  return {
    type: 'on_track',
    title: 'Macros On Track for Today',
    message:
      'Your calories and protein are right on target. Stay hydrated and aim for 7+ hours of sleep.',
    recommendedAction: {
      type: 'none',
      label: 'On Track',
    },
  };
}
