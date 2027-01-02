import { createWorkoutTemplateForDayType } from './defaults';
import {
  formatIsoDateLocal,
  getDayTypeForDate,
  parseIsoDateLocal,
} from './training';
import type {
  BodyCompositionMetrics,
  CardioLog,
  CardioMode,
  DailyMetrics,
  FitnessAppState,
  HealthSyncActiveCaloriesItem,
  HealthSyncBundle,
  HealthSyncCardioItem,
  HealthSyncMergeSummary,
  HealthSyncWeighInItem,
  IsoDate,
  WeighInEntry,
  WeighInSource,
  WorkoutSession,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function normalizeIsoDate(raw: unknown, fallbackDate: IsoDate): IsoDate {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Unix timestamp in seconds or milliseconds
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      return formatIsoDateLocal(d);
    }
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
    if (isoMatch) {
      try {
        parseIsoDateLocal(isoMatch[1]);
        return isoMatch[1];
      } catch {
        // Fall through
      }
    }
    const slashMatch = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(trimmed);
    if (slashMatch) {
      const candidate = `${slashMatch[1]}-${slashMatch[2].padStart(2, '0')}-${slashMatch[3].padStart(2, '0')}`;
      try {
        parseIsoDateLocal(candidate);
        return candidate;
      } catch {
        // Fall through
      }
    }
    const dmySlashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed);
    if (dmySlashMatch) {
      const day = Number(dmySlashMatch[1]);
      const month = Number(dmySlashMatch[2]);
      const year = Number(dmySlashMatch[3]);
      // Xiaomi Home scale reports use DD/MM/YYYY HH:mm (fallback to MM/DD if second > 12)
      const resolvedMonth = month <= 12 ? month : day;
      const resolvedDay = month <= 12 ? day : month;
      const candidate = `${String(year).padStart(4, '0')}-${String(resolvedMonth).padStart(2, '0')}-${String(resolvedDay).padStart(2, '0')}`;
      try {
        parseIsoDateLocal(candidate);
        return candidate;
      } catch {
        // Fall through
      }
    }
    const numeric = Number(trimmed);
    if (trimmed.length >= 9 && Number.isFinite(numeric)) {
      const ms = numeric > 1e12 ? numeric : numeric * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        return formatIsoDateLocal(d);
      }
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatIsoDateLocal(parsed);
    }
  }
  return fallbackDate;
}

export function mapXiaomiSportToCardio(rawType: unknown): {
  mode: CardioMode;
  label: string;
} {
  if (typeof rawType === 'number') {
    // Common Mi Fitness / Health Connect sport type codes
    const codeMap: Record<number, { mode: CardioMode; label: string }> = {
      1: { mode: 'interval_run', label: 'Outdoor Run' },
      2: { mode: 'easy_walk', label: 'Outdoor Walk' },
      3: { mode: 'incline_walk', label: 'Treadmill Run / Walk' },
      4: { mode: 'incline_walk', label: 'Hiking' },
      5: { mode: 'sport', label: 'Outdoor Cycling' },
      6: { mode: 'sport', label: 'Indoor Cycling' },
      7: { mode: 'sport', label: 'Swimming' },
      8: { mode: 'sport', label: 'Freestyle Workout' },
      9: { mode: 'sport', label: 'Elliptical' },
      10: { mode: 'sport', label: 'Jump Rope' },
      11: { mode: 'sport', label: 'Rowing Machine' },
      12: { mode: 'sport', label: 'HIIT' },
      13: { mode: 'sport', label: 'Badminton' },
      14: { mode: 'sport', label: 'Basketball' },
    };
    return codeMap[rawType] ?? { mode: 'sport', label: `Mi Fitness Workout #${rawType}` };
  }

  const label = typeof rawType === 'string' ? rawType.trim() : '';
  const lower = label.toLowerCase();
  if (!lower) {
    return { mode: 'sport', label: 'Mi Fitness Workout' };
  }
  if (lower.includes('incline') || lower.includes('treadmill') || lower.includes('hike') || lower.includes('hiking') || lower.includes('stair')) {
    return { mode: 'incline_walk', label };
  }
  if (lower.includes('run') || lower.includes('jog') || lower.includes('sprint') || lower.includes('interval')) {
    return { mode: 'interval_run', label };
  }
  if (lower.includes('walk')) {
    return { mode: 'easy_walk', label };
  }
  return { mode: 'sport', label };
}

export function sanitizeBodyComposition(
  raw: unknown,
): BodyCompositionMetrics | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }

  const pickRange = (
    keys: string[],
    min: number,
    max: number,
    decimals: 0 | 1 | 2 = 1,
  ): number | undefined => {
    for (const key of keys) {
      const val = toFiniteNumber(raw[key]);
      if (val !== undefined && val >= min && val <= max) {
        if (decimals === 0) return Math.round(val);
        if (decimals === 2) return round2(val);
        return round1(val);
      }
    }
    return undefined;
  };

  const pickString = (keys: string[], maxLen = 48): string | undefined => {
    for (const key of keys) {
      const val = raw[key];
      if (typeof val === 'string') {
        const cleaned = val.trim().slice(0, maxLen);
        if (cleaned.length > 0) {
          return cleaned;
        }
      }
    }
    return undefined;
  };

  const bodyScore = pickRange(['bodyScore', 'body_score', 'score'], 1, 100, 0);
  const bodyFatPct = pickRange(
    ['bodyFatPct', 'body_fat_pct', 'bodyFat', 'body_fat', 'fatRate', 'bfp', 'fat_percentage'],
    2,
    80,
    1,
  );
  const fatMassKg = pickRange(
    ['fatMassKg', 'fat_mass_kg', 'fatMass', 'fat_mass'],
    1,
    150,
    1,
  );
  const muscleMassKg = pickRange(
    ['muscleMassKg', 'muscle_mass_kg', 'muscleMass', 'muscle_mass', 'muscle', 'muscleRate'],
    5,
    140,
    1,
  );
  const musclePct = pickRange(
    ['musclePct', 'muscle_pct', 'musclePercentage', 'muscle_percentage'],
    10,
    95,
    1,
  );
  const skeletalMuscleMassKg = pickRange(
    ['skeletalMuscleMassKg', 'skeletal_muscle_mass_kg', 'skeletalMuscleMass', 'skeletal_muscle'],
    5,
    100,
    1,
  );
  const waterPct = pickRange(
    ['waterPct', 'water_pct', 'bodyWaterPct', 'body_water_pct', 'bodyWaterRate', 'water'],
    20,
    85,
    1,
  );
  const waterMassKg = pickRange(
    ['waterMassKg', 'water_mass_kg', 'bodyWaterMassKg', 'body_water_mass_kg', 'waterMass'],
    10,
    120,
    1,
  );
  const boneMassKg = pickRange(
    ['boneMassKg', 'bone_mass_kg', 'boneMass', 'bone_mass', 'boneMineralContentKg', 'bone'],
    0.5,
    10,
    1,
  );
  const bonePct = pickRange(
    ['bonePct', 'bone_pct', 'boneMineralPct', 'bone_mineral_pct', 'boneMineralPercentage'],
    1,
    15,
    1,
  );
  const visceralFat = pickRange(
    ['visceralFat', 'visceral_fat', 'visceralFatRating', 'visceral'],
    1,
    60,
    0,
  );
  const bmrKcal = pickRange(
    ['bmrKcal', 'bmr_kcal', 'bmr', 'metabolism', 'basalMetabolism', 'basal_metabolic_rate'],
    500,
    6000,
    0,
  );
  const bmi = pickRange(['bmi', 'BMI'], 10, 80, 1);
  const proteinPct = pickRange(
    ['proteinPct', 'protein_pct', 'protein', 'proteinRate', 'proteinPercentage'],
    5,
    40,
    1,
  );
  const proteinMassKg = pickRange(
    ['proteinMassKg', 'protein_mass_kg', 'proteinMass', 'protein_mass'],
    2,
    50,
    1,
  );
  const leanBodyMassKg = pickRange(
    [
      'leanBodyMassKg',
      'lean_body_mass_kg',
      'leanBodyMass',
      'lean_mass',
      'lbm',
      'fatFreeMass',
      'fatFreeBodyWeightKg',
      'fat_free_body_weight',
    ],
    15,
    150,
    1,
  );
  const waistHipRatio = pickRange(
    ['waistHipRatio', 'waist_hip_ratio', 'whr', 'estimatedWaistToHipRatio'],
    0.4,
    2.0,
    2,
  );
  const metabolicAge = pickRange(
    ['metabolicAge', 'metabolic_age', 'bodyAge', 'body_age'],
    12,
    100,
    0,
  );
  const bodyType = pickString(['bodyType', 'body_type'], 40);
  const standardWeightKg = pickRange(
    ['standardWeightKg', 'standard_weight_kg', 'standardWeight', 'idealWeightKg'],
    25,
    180,
    1,
  );
  const weightControlKg = pickRange(
    ['weightControlKg', 'weight_control_kg', 'weightControl'],
    -120,
    120,
    1,
  );
  const fatControlKg = pickRange(
    ['fatControlKg', 'fat_control_kg', 'fatControl'],
    -120,
    120,
    1,
  );
  const muscleControl = pickString(['muscleControl', 'muscle_control'], 40);
  const impedanceOhm = pickRange(
    ['impedanceOhm', 'impedance_ohm', 'impedance', 'impedance_low'],
    100,
    2500,
    0,
  );
  const heartRateBpm = pickRange(
    ['heartRateBpm', 'heart_rate_bpm', 'heartRate', 'heart_rate', 'hr'],
    30,
    220,
    0,
  );

  const comp: BodyCompositionMetrics = {
    ...(bodyScore !== undefined ? { bodyScore } : {}),
    ...(bodyFatPct !== undefined ? { bodyFatPct } : {}),
    ...(fatMassKg !== undefined ? { fatMassKg } : {}),
    ...(muscleMassKg !== undefined ? { muscleMassKg } : {}),
    ...(musclePct !== undefined ? { musclePct } : {}),
    ...(skeletalMuscleMassKg !== undefined ? { skeletalMuscleMassKg } : {}),
    ...(waterPct !== undefined ? { waterPct } : {}),
    ...(waterMassKg !== undefined ? { waterMassKg } : {}),
    ...(boneMassKg !== undefined ? { boneMassKg } : {}),
    ...(bonePct !== undefined ? { bonePct } : {}),
    ...(visceralFat !== undefined ? { visceralFat } : {}),
    ...(bmrKcal !== undefined ? { bmrKcal } : {}),
    ...(bmi !== undefined ? { bmi } : {}),
    ...(proteinPct !== undefined ? { proteinPct } : {}),
    ...(proteinMassKg !== undefined ? { proteinMassKg } : {}),
    ...(leanBodyMassKg !== undefined ? { leanBodyMassKg } : {}),
    ...(waistHipRatio !== undefined ? { waistHipRatio } : {}),
    ...(metabolicAge !== undefined ? { metabolicAge } : {}),
    ...(bodyType !== undefined ? { bodyType } : {}),
    ...(standardWeightKg !== undefined ? { standardWeightKg } : {}),
    ...(weightControlKg !== undefined ? { weightControlKg } : {}),
    ...(fatControlKg !== undefined ? { fatControlKg } : {}),
    ...(muscleControl !== undefined ? { muscleControl } : {}),
    ...(impedanceOhm !== undefined ? { impedanceOhm } : {}),
    ...(heartRateBpm !== undefined ? { heartRateBpm } : {}),
  };

  return Object.keys(comp).length > 0 ? comp : undefined;
}

export function createEmptyHealthSyncBundle(
  source: WeighInSource = 'mi_fitness_import',
): HealthSyncBundle {
  return {
    source,
    dailySteps: [],
    dailyActiveCalories: [],
    sleep: [],
    cardio: [],
    weighIns: [],
  };
}

export function combineHealthSyncBundles(
  bundles: readonly HealthSyncBundle[],
  source: WeighInSource = 'mi_fitness_import',
): HealthSyncBundle {
  const stepsByDate = new Map<IsoDate, number>();
  const activeCaloriesByDate = new Map<IsoDate, HealthSyncActiveCaloriesItem>();
  const sleepByDate = new Map<IsoDate, number>();
  const cardio: HealthSyncCardioItem[] = [];
  const weighInByDate = new Map<IsoDate, HealthSyncWeighInItem>();

  for (const bundle of bundles) {
    for (const s of bundle.dailySteps) {
      const prev = stepsByDate.get(s.date) ?? 0;
      stepsByDate.set(s.date, Math.max(prev, Math.round(s.steps)));
    }
    for (const cal of bundle.dailyActiveCalories ?? []) {
      const prev = activeCaloriesByDate.get(cal.date);
      const nextActive = Math.max(
        prev?.activeCaloriesKcal ?? 0,
        Math.round(cal.activeCaloriesKcal ?? 0),
      );
      const nextTotal = Math.max(
        prev?.totalCaloriesBurnedKcal ?? 0,
        Math.round(cal.totalCaloriesBurnedKcal ?? 0),
      );
      if (nextActive > 0 || nextTotal > 0) {
        activeCaloriesByDate.set(cal.date, {
          date: cal.date,
          ...(nextActive > 0 ? { activeCaloriesKcal: nextActive } : {}),
          ...(nextTotal > 0 ? { totalCaloriesBurnedKcal: nextTotal } : {}),
        });
      }
    }
    for (const sl of bundle.sleep) {
      const prev = sleepByDate.get(sl.date) ?? 0;
      sleepByDate.set(sl.date, Math.max(prev, round1(sl.sleepHours)));
    }
    for (const c of bundle.cardio) {
      cardio.push(c);
    }
    for (const w of bundle.weighIns) {
      const prev = weighInByDate.get(w.date);
      weighInByDate.set(w.date, {
        ...prev,
        ...w,
        bodyComp:
          prev?.bodyComp || w.bodyComp
            ? { ...(prev?.bodyComp ?? {}), ...(w.bodyComp ?? {}) }
            : undefined,
      });
    }
  }

  return {
    source,
    dailySteps: Array.from(stepsByDate.entries())
      .map(([date, steps]) => ({ date, steps }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    dailyActiveCalories: Array.from(activeCaloriesByDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
    sleep: Array.from(sleepByDate.entries())
      .map(([date, sleepHours]) => ({ date, sleepHours }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    cardio,
    weighIns: Array.from(weighInByDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    ),
  };
}

/**
 * Normalizes flexible JSON payloads from:
 * - FitTrack webhook (/api/health/ingest)
 * - Android Health Connect bridge apps (Health Connect Webhook / Tasker / MacroDroid)
 * - Native FitTrack Android Health Connect plugin
 * - AI screenshot extractor output
 */
export function normalizeHealthPayload(
  raw: unknown,
  fallbackDate: IsoDate,
  source: WeighInSource = 'mi_fitness_webhook',
): HealthSyncBundle {
  const bundle = createEmptyHealthSyncBundle(source);
  if (!isRecord(raw)) {
    return bundle;
  }

  const topDate = normalizeIsoDate(
    raw.date ?? raw.day ?? raw.timestamp ?? raw.startTime ?? raw.time,
    fallbackDate,
  );

  // 1. Direct flat daily steps
  const directSteps = toFiniteNumber(
    raw.steps ?? raw.dailySteps ?? raw.stepCount ?? raw.step_count,
  );
  if (directSteps !== undefined && directSteps > 0) {
    bundle.dailySteps.push({ date: topDate, steps: Math.round(directSteps) });
  }
  if (Array.isArray(raw.dailySteps)) {
    for (const item of raw.dailySteps) {
      if (!isRecord(item)) continue;
      const steps = toFiniteNumber(item.steps ?? item.count ?? item.value);
      if (steps !== undefined && steps > 0) {
        bundle.dailySteps.push({
          date: normalizeIsoDate(item.date ?? item.time ?? item.startTime, topDate),
          steps: Math.round(steps),
        });
      }
    }
  }

  // 1b. Direct flat & array daily active / total smartwatch calories burned
  const directActiveKcal = toFiniteNumber(
    raw.activeCaloriesKcal ??
      raw.activeCalories ??
      raw.active_calories ??
      raw.active_calories_kcal ??
      raw.watchActiveCaloriesKcal,
  );
  const directTotalKcal = toFiniteNumber(
    raw.totalCaloriesBurnedKcal ??
      raw.totalCaloriesBurned ??
      raw.total_calories_burned ??
      raw.totalCalories,
  );
  if (
    (directActiveKcal !== undefined && directActiveKcal > 0) ||
    (directTotalKcal !== undefined && directTotalKcal > 0)
  ) {
    bundle.dailyActiveCalories?.push({
      date: topDate,
      ...(directActiveKcal !== undefined && directActiveKcal > 0
        ? { activeCaloriesKcal: Math.round(directActiveKcal) }
        : {}),
      ...(directTotalKcal !== undefined && directTotalKcal > 0
        ? { totalCaloriesBurnedKcal: Math.round(directTotalKcal) }
        : {}),
    });
  }
  if (Array.isArray(raw.dailyActiveCalories)) {
    for (const item of raw.dailyActiveCalories) {
      if (!isRecord(item)) continue;
      const activeKcal = toFiniteNumber(
        item.activeCaloriesKcal ??
          item.activeCalories ??
          item.calories ??
          item.kcal ??
          item.value,
      );
      const totalKcal = toFiniteNumber(
        item.totalCaloriesBurnedKcal ?? item.totalCalories,
      );
      if (
        (activeKcal !== undefined && activeKcal > 0) ||
        (totalKcal !== undefined && totalKcal > 0)
      ) {
        bundle.dailyActiveCalories?.push({
          date: normalizeIsoDate(item.date ?? item.time ?? item.startTime, topDate),
          ...(activeKcal !== undefined && activeKcal > 0
            ? { activeCaloriesKcal: Math.round(activeKcal) }
            : {}),
          ...(totalKcal !== undefined && totalKcal > 0
            ? { totalCaloriesBurnedKcal: Math.round(totalKcal) }
            : {}),
        });
      }
    }
  }
  if (Array.isArray(raw.dailyTotalCalories)) {
    for (const item of raw.dailyTotalCalories) {
      if (!isRecord(item)) continue;
      const totalKcal = toFiniteNumber(
        item.totalCaloriesBurnedKcal ??
          item.totalCalories ??
          item.calories ??
          item.kcal ??
          item.value,
      );
      if (totalKcal !== undefined && totalKcal > 0) {
        bundle.dailyActiveCalories?.push({
          date: normalizeIsoDate(item.date ?? item.time ?? item.startTime, topDate),
          totalCaloriesBurnedKcal: Math.round(totalKcal),
        });
      }
    }
  }

  // 2. Direct sleep hours / minutes
  const directSleepHours = toFiniteNumber(raw.sleepHours ?? raw.sleep_hours);
  const directSleepMinutes = toFiniteNumber(
    raw.sleepMinutes ?? raw.sleep_minutes ?? raw.sleepDurationMin,
  );
  if (directSleepHours !== undefined && directSleepHours > 0 && directSleepHours <= 24) {
    bundle.sleep.push({ date: topDate, sleepHours: round1(directSleepHours) });
  } else if (
    directSleepMinutes !== undefined &&
    directSleepMinutes > 0 &&
    directSleepMinutes <= 1440
  ) {
    bundle.sleep.push({
      date: topDate,
      sleepHours: round1(directSleepMinutes / 60),
    });
  }
  if (Array.isArray(raw.sleep)) {
    for (const item of raw.sleep) {
      if (!isRecord(item)) continue;
      const hrs =
        toFiniteNumber(item.sleepHours ?? item.hours) ??
        (toFiniteNumber(item.minutes ?? item.durationMin) !== undefined
          ? (toFiniteNumber(item.minutes ?? item.durationMin)! / 60)
          : undefined);
      if (hrs !== undefined && hrs > 0 && hrs <= 24) {
        bundle.sleep.push({
          date: normalizeIsoDate(item.date ?? item.endTime ?? item.startTime, topDate),
          sleepHours: round1(hrs),
        });
      }
    }
  }

  // 3. Direct weight + body composition
  const directWeightKg = toFiniteNumber(
    raw.weightKg ?? raw.weight_kg ?? raw.weight,
  );
  const nestedBodyComp = sanitizeBodyComposition(raw.bodyComp ?? raw.body_comp);
  const flatBodyComp = sanitizeBodyComposition(raw);
  const mergedDirectComp =
    nestedBodyComp || flatBodyComp
      ? { ...(flatBodyComp ?? {}), ...(nestedBodyComp ?? {}) }
      : undefined;

  if (directWeightKg !== undefined && directWeightKg >= 20 && directWeightKg <= 300) {
    bundle.weighIns.push({
      date: topDate,
      weightKg: round2(directWeightKg),
      isFasted: typeof raw.isFasted === 'boolean' ? raw.isFasted : true,
      bodyComp: mergedDirectComp,
      source,
      notes:
        typeof raw.notes === 'string' && raw.notes.trim()
          ? raw.notes.trim()
          : undefined,
    });
  }

  if (Array.isArray(raw.weighIns)) {
    for (const item of raw.weighIns) {
      if (!isRecord(item)) continue;
      const weightKg = toFiniteNumber(
        item.weightKg ?? item.weight_kg ?? item.weight,
      );
      if (weightKg === undefined || weightKg < 20 || weightKg > 300) continue;
      const itemComp =
        sanitizeBodyComposition(item.bodyComp ?? item.body_comp) ??
        sanitizeBodyComposition(item);
      bundle.weighIns.push({
        date: normalizeIsoDate(item.date ?? item.time ?? item.timestamp, topDate),
        weightKg: round2(weightKg),
        isFasted: typeof item.isFasted === 'boolean' ? item.isFasted : true,
        bodyComp: itemComp,
        source,
        notes:
          typeof item.notes === 'string' && item.notes.trim()
            ? item.notes.trim()
            : undefined,
      });
    }
  }

  // 4. Direct workouts / cardio array
  const rawWorkouts = Array.isArray(raw.workouts)
    ? raw.workouts
    : Array.isArray(raw.cardio)
      ? raw.cardio
      : [];
  for (const item of rawWorkouts) {
    if (!isRecord(item)) continue;
    const durationMin =
      toFiniteNumber(item.durationMin ?? item.duration_min ?? item.durationMinutes) ??
      (toFiniteNumber(item.durationSec ?? item.duration_sec) !== undefined
        ? Math.round(toFiniteNumber(item.durationSec ?? item.duration_sec)! / 60)
        : undefined);
    if (durationMin === undefined || durationMin <= 0) continue;
    const calories =
      toFiniteNumber(
        item.estimatedCaloriesBurned ??
          item.calories ??
          item.activeCalories ??
          item.kcal,
      ) ?? 0;
    const mapped = mapXiaomiSportToCardio(
      item.activityLabel ?? item.sportType ?? item.type ?? item.name ?? item.mode,
    );
    const mode: CardioMode =
      item.mode === 'incline_walk' ||
      item.mode === 'interval_run' ||
      item.mode === 'easy_walk' ||
      item.mode === 'sport'
        ? item.mode
        : mapped.mode;
    bundle.cardio.push({
      date: normalizeIsoDate(item.date ?? item.startTime ?? item.time, topDate),
      mode,
      activityLabel:
        typeof item.activityLabel === 'string' && item.activityLabel.trim()
          ? item.activityLabel.trim()
          : mapped.label,
      durationMin: Math.max(1, Math.round(durationMin)),
      estimatedCaloriesBurned: Math.max(0, Math.round(calories)),
      notes:
        typeof item.notes === 'string' && item.notes.trim()
          ? item.notes.trim()
          : undefined,
      externalId:
        typeof item.externalId === 'string' && item.externalId.trim()
          ? item.externalId.trim()
          : typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : undefined,
    });
  }

  // 5. Android Health Connect records array format (e.g. records: [{ type: 'Steps', ... }])
  const records = Array.isArray(raw.records)
    ? raw.records
    : Array.isArray(raw.data)
      ? raw.data
      : [];
  const hcWeighInByDate = new Map<
    IsoDate,
    { weightKg?: number; bodyComp: BodyCompositionMetrics }
  >();

  for (const rec of records) {
    if (!isRecord(rec)) continue;
    const typeStr = String(
      rec.type ?? rec.recordType ?? rec.dataType ?? '',
    ).toLowerCase();
    const recDate = normalizeIsoDate(
      rec.date ?? rec.endTime ?? rec.startTime ?? rec.time ?? rec.timestamp,
      topDate,
    );

    if (typeStr.includes('step')) {
      const count = toFiniteNumber(rec.count ?? rec.steps ?? rec.value);
      if (count !== undefined && count > 0) {
        bundle.dailySteps.push({ date: recDate, steps: Math.round(count) });
      }
      continue;
    }

    if (
      typeStr.includes('activecalories') ||
      typeStr.includes('active_calories') ||
      typeStr.includes('totalcalories') ||
      typeStr.includes('total_calories')
    ) {
      const energyObj = isRecord(rec.energy) ? rec.energy : rec;
      const kcal = toFiniteNumber(
        energyObj.inKilocalories ??
          rec.calories ??
          rec.kcal ??
          rec.activeCaloriesKcal ??
          rec.totalCaloriesBurnedKcal ??
          rec.value,
      );
      if (kcal !== undefined && kcal > 0) {
        if (typeStr.includes('totalcalories') || typeStr.includes('total_calories')) {
          bundle.dailyActiveCalories?.push({
            date: recDate,
            totalCaloriesBurnedKcal: Math.round(kcal),
          });
        } else {
          bundle.dailyActiveCalories?.push({
            date: recDate,
            activeCaloriesKcal: Math.round(kcal),
          });
        }
      }
      continue;
    }

    if (typeStr.includes('sleep')) {
      let hours = toFiniteNumber(rec.hours ?? rec.sleepHours);
      if (hours === undefined) {
        const mins = toFiniteNumber(rec.minutes ?? rec.durationMin ?? rec.durationMinutes);
        if (mins !== undefined) {
          hours = mins / 60;
        } else if (
          typeof rec.startTime === 'string' &&
          typeof rec.endTime === 'string'
        ) {
          const start = Date.parse(rec.startTime);
          const end = Date.parse(rec.endTime);
          if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
            hours = (end - start) / 3_600_000;
          }
        }
      }
      if (hours !== undefined && hours > 0 && hours <= 24) {
        bundle.sleep.push({ date: recDate, sleepHours: round1(hours) });
      }
      continue;
    }

    if (
      typeStr.includes('weight') ||
      typeStr.includes('bodyfat') ||
      typeStr.includes('body_fat') ||
      typeStr.includes('leanbodymass') ||
      typeStr.includes('bonemass') ||
      typeStr.includes('basalmetabolic')
    ) {
      const bucket = hcWeighInByDate.get(recDate) ?? { bodyComp: {} };
      if (typeStr.includes('weight')) {
        const wObj = isRecord(rec.weight) ? rec.weight : rec;
        const w = toFiniteNumber(
          wObj.inKilograms ?? wObj.weightKg ?? wObj.value ?? rec.weightKg ?? rec.value,
        );
        if (w !== undefined && w >= 20 && w <= 300) {
          bucket.weightKg = round2(w);
        }
      }
      if (typeStr.includes('bodyfat') || typeStr.includes('body_fat')) {
        const pct = toFiniteNumber(
          rec.percentage ?? rec.bodyFatPct ?? rec.value,
        );
        if (pct !== undefined && pct >= 2 && pct <= 80) {
          bucket.bodyComp.bodyFatPct = round1(pct);
        }
      }
      if (typeStr.includes('leanbodymass')) {
        const massObj = isRecord(rec.mass) ? rec.mass : rec;
        const kg = toFiniteNumber(massObj.inKilograms ?? massObj.value);
        if (kg !== undefined && kg >= 15 && kg <= 150) {
          bucket.bodyComp.leanBodyMassKg = round1(kg);
        }
      }
      if (typeStr.includes('bonemass')) {
        const massObj = isRecord(rec.mass) ? rec.mass : rec;
        const kg = toFiniteNumber(massObj.inKilograms ?? massObj.value);
        if (kg !== undefined && kg >= 0.5 && kg <= 10) {
          bucket.bodyComp.boneMassKg = round1(kg);
        }
      }
      if (typeStr.includes('basalmetabolic')) {
        const rateObj = isRecord(rec.basalMetabolicRate)
          ? rec.basalMetabolicRate
          : rec;
        const kcal = toFiniteNumber(
          rateObj.inKilocaloriesPerDay ?? rateObj.value,
        );
        if (kcal !== undefined && kcal >= 500 && kcal <= 6000) {
          bucket.bodyComp.bmrKcal = Math.round(kcal);
        }
      }
      hcWeighInByDate.set(recDate, bucket);
      continue;
    }

    if (typeStr.includes('exercise') || typeStr.includes('workout') || typeStr.includes('sport')) {
      let durationMin = toFiniteNumber(
        rec.durationMin ?? rec.durationMinutes ?? rec.duration,
      );
      if (
        durationMin === undefined &&
        typeof rec.startTime === 'string' &&
        typeof rec.endTime === 'string'
      ) {
        const start = Date.parse(rec.startTime);
        const end = Date.parse(rec.endTime);
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
          durationMin = (end - start) / 60_000;
        }
      }
      if (durationMin !== undefined && durationMin > 0) {
        const mapped = mapXiaomiSportToCardio(
          rec.title ?? rec.exerciseType ?? rec.activityLabel ?? rec.name,
        );
        const calories =
          toFiniteNumber(
            rec.calories ?? rec.activeCalories ?? rec.estimatedCaloriesBurned,
          ) ?? 0;
        bundle.cardio.push({
          date: recDate,
          mode: mapped.mode,
          activityLabel:
            typeof rec.title === 'string' && rec.title.trim()
              ? rec.title.trim()
              : mapped.label,
          durationMin: Math.max(1, Math.round(durationMin)),
          estimatedCaloriesBurned: Math.max(0, Math.round(calories)),
          externalId:
            typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : undefined,
        });
      }
    }
  }

  for (const [date, entry] of hcWeighInByDate.entries()) {
    if (entry.weightKg !== undefined) {
      bundle.weighIns.push({
        date,
        weightKg: entry.weightKg,
        isFasted: true,
        bodyComp:
          Object.keys(entry.bodyComp).length > 0 ? entry.bodyComp : undefined,
        source,
      });
    }
  }

  return combineHealthSyncBundles([bundle], source);
}

/**
 * Simple RFC-4180 compliant CSV line splitter handling quoted fields & escaped quotes.
 */
function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const clean = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim().length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some((cell) => cell.trim().length > 0)) {
      rows.push(currentRow);
    }
  }
  return rows;
}

/**
 * Parses Xiaomi Mi Fitness export CSVs (Uid,Sid,Key,Time,Value JSON format),
 * Zepp Life / Mi Fit flat CSVs, or Health Connect JSON exports into a HealthSyncBundle.
 */
export function parseMiFitnessExportText(
  rawText: string,
  fallbackDate: IsoDate,
  filename = '',
): HealthSyncBundle {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Selected file is empty.');
  }

  // 1. JSON export format
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(`Could not parse JSON file${filename ? ` (${filename})` : ''}.`);
    }
    if (Array.isArray(parsed)) {
      return normalizeHealthPayload(
        { records: parsed },
        fallbackDate,
        'mi_fitness_import',
      );
    }
    return normalizeHealthPayload(parsed, fallbackDate, 'mi_fitness_import');
  }

  // 2. CSV export format
  const rows = parseCsvRows(trimmed);
  if (rows.length < 2) {
    throw new Error('CSV file must include a header row and at least one data row.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const bundle = createEmptyHealthSyncBundle('mi_fitness_import');

  // Case A: Official Mi Fitness CSV format -> Uid, Sid, Key, Time, Value (JSON)
  const keyIdx = headers.indexOf('key');
  const timeIdx = headers.indexOf('time');
  const valueIdx = headers.indexOf('value');

  if (keyIdx >= 0 && valueIdx >= 0) {
    for (let r = 1; r < rows.length; r += 1) {
      const row = rows[r];
      const key = (row[keyIdx] ?? '').trim().toLowerCase();
      const rawTime = timeIdx >= 0 ? row[timeIdx] : undefined;
      const rawValue = (row[valueIdx] ?? '').trim();
      if (!rawValue) continue;

      let valObj: Record<string, unknown> | null = null;
      if (rawValue.startsWith('{')) {
        try {
          const parsedVal = JSON.parse(rawValue);
          if (isRecord(parsedVal)) {
            valObj = parsedVal;
          }
        } catch {
          continue;
        }
      }

      const date = normalizeIsoDate(
        valObj?.time ?? valObj?.start_time ?? valObj?.bedtime ?? rawTime,
        fallbackDate,
      );

      // Steps (and accompanying daily active calories when bundled by Mi Fitness)
      if (
        key.includes('step') ||
        (valObj && toFiniteNumber(valObj.steps) !== undefined && !key.includes('sport') && !key.includes('workout'))
      ) {
        const steps = valObj
          ? toFiniteNumber(valObj.steps ?? valObj.count)
          : toFiniteNumber(rawValue);
        if (steps !== undefined && steps > 0) {
          bundle.dailySteps.push({ date, steps: Math.round(steps) });
        }
        if (valObj) {
          const cal = toFiniteNumber(
            valObj.calories ?? valObj.cal ?? valObj.active_calories ?? valObj.activeCalories,
          );
          if (cal !== undefined && cal > 0) {
            bundle.dailyActiveCalories?.push({
              date,
              activeCaloriesKcal: Math.round(cal),
            });
          }
        }
        continue;
      }

      // Dedicated daily active calories row (non-sport)
      if (
        (key.includes('calor') || key.includes('energy')) &&
        !key.includes('sport') &&
        !key.includes('workout')
      ) {
        const cal = valObj
          ? toFiniteNumber(
              valObj.calories ?? valObj.cal ?? valObj.active_calories ?? valObj.value,
            )
          : toFiniteNumber(rawValue);
        if (cal !== undefined && cal > 0) {
          bundle.dailyActiveCalories?.push({
            date,
            activeCaloriesKcal: Math.round(cal),
          });
        }
        continue;
      }

      // Sleep
      if (key.includes('sleep') && valObj) {
        const durMin = toFiniteNumber(
          valObj.sleep_duration ?? valObj.duration ?? valObj.total_duration,
        );
        const deep = toFiniteNumber(valObj.deep_sleep_duration ?? valObj.deep_duration) ?? 0;
        const light = toFiniteNumber(valObj.light_sleep_duration ?? valObj.light_duration) ?? 0;
        const rem = toFiniteNumber(valObj.rem_sleep_duration ?? valObj.rem_duration) ?? 0;
        const totalMinutes =
          durMin !== undefined && durMin > 0 ? durMin : deep + light + rem;
        if (totalMinutes > 0) {
          // If value looks like seconds (> 1440), convert to minutes
          const mins = totalMinutes > 1440 ? totalMinutes / 60 : totalMinutes;
          const hrs = round1(mins / 60);
          if (hrs > 0 && hrs <= 24) {
            bundle.sleep.push({ date, sleepHours: hrs });
          }
        }
        continue;
      }

      // Weight & Xiaomi Body Composition
      if (
        (key.includes('weight') || key.includes('body')) &&
        valObj
      ) {
        const weightKg = toFiniteNumber(
          valObj.weight ?? valObj.weight_kg ?? valObj.weightKg,
        );
        if (weightKg !== undefined && weightKg >= 20 && weightKg <= 300) {
          const bodyComp = sanitizeBodyComposition(valObj);
          bundle.weighIns.push({
            date,
            weightKg: round2(weightKg),
            isFasted: true,
            bodyComp,
            source: 'mi_fitness_import',
          });
        }
        continue;
      }

      // Workouts / Sport Records
      if (
        (key.includes('sport') ||
          key.includes('workout') ||
          key.includes('run') ||
          key.includes('walk') ||
          key.includes('cycling') ||
          filename.toLowerCase().includes('sport')) &&
        valObj
      ) {
        const rawDur = toFiniteNumber(
          valObj.duration ?? valObj.sport_time ?? valObj.time_length,
        );
        if (rawDur !== undefined && rawDur > 0) {
          // Mi Fitness sport_record duration is typically in seconds
          const durationMin = rawDur > 240 ? Math.round(rawDur / 60) : Math.round(rawDur);
          const calories =
            toFiniteNumber(valObj.calories ?? valObj.cal ?? valObj.active_calories) ?? 0;
          const mapped = mapXiaomiSportToCardio(
            valObj.sport_type ?? valObj.type ?? key,
          );
          bundle.cardio.push({
            date,
            mode: mapped.mode,
            activityLabel: mapped.label,
            durationMin: Math.max(1, durationMin),
            estimatedCaloriesBurned: Math.max(0, Math.round(calories)),
            externalId: `mifit-${date}-${key}-${rawTime ?? r}`,
          });
        }
      }
    }

    return combineHealthSyncBundles([bundle], 'mi_fitness_import');
  }

  // Case B: Flat CSV columns (Zepp Life / Mi Fit / generic health CSV)
  const colIndex = (candidates: string[]): number => {
    for (const c of candidates) {
      const idx = headers.indexOf(c.toLowerCase());
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const dateCol = colIndex(['date', 'day', 'time', 'timestamp', 'starttime', 'start_time']);
  const stepsCol = colIndex(['steps', 'step', 'step_count', 'stepcount']);
  const sleepMinCol = colIndex([
    'sleep_minutes',
    'sleepmin',
    'deepsleeptime',
    'total_sleep_min',
  ]);
  const lightSleepCol = colIndex(['shallowsleeptime', 'lightsleeptime']);
  const remSleepCol = colIndex(['remsleeptime', 'remtime']);
  const sleepHrsCol = colIndex(['sleep_hours', 'sleephours', 'sleep']);
  const weightCol = colIndex(['weight', 'weightkg', 'weight_kg']);
  const fatCol = colIndex(['fatrate', 'bodyfat', 'body_fat_pct', 'bodyfatpct', 'fat']);
  const muscleCol = colIndex(['muscle', 'musclemass', 'muscle_mass_kg', 'musclerate']);
  const waterCol = colIndex(['bodywaterrate', 'water', 'water_pct', 'waterpct']);
  const boneCol = colIndex(['bonemass', 'bone_mass_kg', 'bonemasskg', 'bone']);
  const visceralCol = colIndex(['visceralfat', 'visceral_fat', 'visceral']);
  const bmrCol = colIndex(['metabolism', 'bmr', 'bmr_kcal', 'bmrkcal']);
  const bmiCol = colIndex(['bmi']);
  const proteinCol = colIndex(['protein', 'protein_pct', 'proteinpct']);
  const sportTypeCol = colIndex(['type', 'sport', 'activity', 'workout', 'activitylabel']);
  const sportDurCol = colIndex(['sporttime(s)', 'duration_min', 'durationmin', 'duration']);
  const sportCalCol = colIndex(['calories', 'kcal', 'active_calories']);

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const date = normalizeIsoDate(
      dateCol >= 0 ? row[dateCol] : undefined,
      fallbackDate,
    );

    if (stepsCol >= 0) {
      const steps = toFiniteNumber(row[stepsCol]);
      if (steps !== undefined && steps > 0) {
        bundle.dailySteps.push({ date, steps: Math.round(steps) });
      }
    }

    if (sleepHrsCol >= 0) {
      const hrs = toFiniteNumber(row[sleepHrsCol]);
      if (hrs !== undefined && hrs > 0 && hrs <= 24) {
        bundle.sleep.push({ date, sleepHours: round1(hrs) });
      }
    } else if (sleepMinCol >= 0) {
      const base = toFiniteNumber(row[sleepMinCol]) ?? 0;
      const light = lightSleepCol >= 0 ? toFiniteNumber(row[lightSleepCol]) ?? 0 : 0;
      const rem = remSleepCol >= 0 ? toFiniteNumber(row[remSleepCol]) ?? 0 : 0;
      const totalMins = base + light + rem;
      if (totalMins > 0 && totalMins <= 1440) {
        bundle.sleep.push({ date, sleepHours: round1(totalMins / 60) });
      }
    }

    if (weightCol >= 0) {
      const weightKg = toFiniteNumber(row[weightCol]);
      if (weightKg !== undefined && weightKg >= 20 && weightKg <= 300) {
        const comp = sanitizeBodyComposition({
          bodyFatPct: fatCol >= 0 ? row[fatCol] : undefined,
          muscleMassKg: muscleCol >= 0 ? row[muscleCol] : undefined,
          waterPct: waterCol >= 0 ? row[waterCol] : undefined,
          boneMassKg: boneCol >= 0 ? row[boneCol] : undefined,
          visceralFat: visceralCol >= 0 ? row[visceralCol] : undefined,
          bmrKcal: bmrCol >= 0 ? row[bmrCol] : undefined,
          bmi: bmiCol >= 0 ? row[bmiCol] : undefined,
          proteinPct: proteinCol >= 0 ? row[proteinCol] : undefined,
        });
        bundle.weighIns.push({
          date,
          weightKg: round2(weightKg),
          isFasted: true,
          bodyComp: comp,
          source: 'mi_fitness_import',
        });
      }
    }

    if (sportDurCol >= 0 && (sportTypeCol >= 0 || sportCalCol >= 0)) {
      const rawDur = toFiniteNumber(row[sportDurCol]);
      if (rawDur !== undefined && rawDur > 0) {
        const isSecondsCol = headers[sportDurCol]?.includes('(s)');
        const durationMin = isSecondsCol
          ? Math.max(1, Math.round(rawDur / 60))
          : Math.max(1, Math.round(rawDur));
        const calories =
          sportCalCol >= 0 ? Math.max(0, Math.round(toFiniteNumber(row[sportCalCol]) ?? 0)) : 0;
        const mapped = mapXiaomiSportToCardio(
          sportTypeCol >= 0 ? row[sportTypeCol] : 'Workout',
        );
        bundle.cardio.push({
          date,
          mode: mapped.mode,
          activityLabel: mapped.label,
          durationMin,
          estimatedCaloriesBurned: calories,
        });
      }
    } else if (sportCalCol >= 0) {
      const dailyCal = toFiniteNumber(row[sportCalCol]);
      if (dailyCal !== undefined && dailyCal > 0) {
        bundle.dailyActiveCalories?.push({
          date,
          activeCaloriesKcal: Math.round(dailyCal),
        });
      }
    }
  }

  return combineHealthSyncBundles([bundle], 'mi_fitness_import');
}

function makeCardioFingerprint(
  date: IsoDate,
  activityLabel: string | undefined,
  durationMin: number,
  calories: number,
): string {
  return `${date}|${(activityLabel ?? '').trim().toLowerCase()}|${Math.round(durationMin)}|${Math.round(calories)}`;
}

export function mergeHealthSyncBundleIntoState(
  state: FitnessAppState,
  bundle: HealthSyncBundle,
): {
  nextState: FitnessAppState;
  summary: HealthSyncMergeSummary;
  changedWorkouts: WorkoutSession[];
  changedWeighIns: WeighInEntry[];
  metricsChanged: boolean;
} {
  const nextDailyMetrics: Record<string, DailyMetrics> = {
    ...(state.dailyMetrics ?? {}),
  };
  let updatedStepDays = 0;
  let updatedActiveCalorieDays = 0;
  let metricsChanged = false;

  for (const item of bundle.dailySteps) {
    if (!Number.isFinite(item.steps) || item.steps <= 0) continue;
    const prev = nextDailyMetrics[item.date] ?? { waterMl: 0, steps: 0 };
    const nextSteps = Math.max(prev.steps, Math.round(item.steps));
    if (nextSteps !== prev.steps || !nextDailyMetrics[item.date]) {
      nextDailyMetrics[item.date] = {
        ...prev,
        waterMl: prev.waterMl,
        steps: nextSteps,
      };
      updatedStepDays += 1;
      metricsChanged = true;
    }
  }

  for (const item of bundle.dailyActiveCalories ?? []) {
    const incomingActive =
      item.activeCaloriesKcal !== undefined &&
      Number.isFinite(item.activeCaloriesKcal) &&
      item.activeCaloriesKcal > 0
        ? Math.round(item.activeCaloriesKcal)
        : 0;
    const incomingTotal =
      item.totalCaloriesBurnedKcal !== undefined &&
      Number.isFinite(item.totalCaloriesBurnedKcal) &&
      item.totalCaloriesBurnedKcal > 0
        ? Math.round(item.totalCaloriesBurnedKcal)
        : 0;
    if (incomingActive <= 0 && incomingTotal <= 0) continue;

    const prev = nextDailyMetrics[item.date] ?? { waterMl: 0, steps: 0 };
    const nextActive = Math.max(prev.activeCaloriesKcal ?? 0, incomingActive);
    const nextTotal = Math.max(prev.totalCaloriesBurnedKcal ?? 0, incomingTotal);
    const activeChanged = nextActive > 0 && nextActive !== (prev.activeCaloriesKcal ?? 0);
    const totalChanged = nextTotal > 0 && nextTotal !== (prev.totalCaloriesBurnedKcal ?? 0);

    if (activeChanged || totalChanged || !nextDailyMetrics[item.date]) {
      nextDailyMetrics[item.date] = {
        ...prev,
        waterMl: prev.waterMl,
        steps: prev.steps,
        ...(nextActive > 0 ? { activeCaloriesKcal: nextActive } : {}),
        ...(nextTotal > 0 ? { totalCaloriesBurnedKcal: nextTotal } : {}),
      };
      updatedActiveCalorieDays += 1;
      metricsChanged = true;
    }
  }

  // Merge weigh-ins + body composition
  const weighInByDate = new Map<IsoDate, WeighInEntry>(
    state.weighIns.map((w) => [w.date, w]),
  );
  const changedWeighInMap = new Map<string, WeighInEntry>();
  let upsertedWeighIns = 0;

  for (const incoming of bundle.weighIns) {
    if (!Number.isFinite(incoming.weightKg) || incoming.weightKg < 20 || incoming.weightKg > 300) {
      continue;
    }
    const existing = weighInByDate.get(incoming.date);
    const mergedBodyComp =
      existing?.bodyComp || incoming.bodyComp
        ? { ...(existing?.bodyComp ?? {}), ...(incoming.bodyComp ?? {}) }
        : undefined;
    const entry: WeighInEntry = {
      id: existing?.id ?? `weighin-${incoming.date}-${Date.now()}-${upsertedWeighIns}`,
      date: incoming.date,
      weightKg: round2(incoming.weightKg),
      isFasted: incoming.isFasted ?? existing?.isFasted ?? true,
      ...(existing?.waistCm !== undefined ? { waistCm: existing.waistCm } : {}),
      ...(existing?.hipsCm !== undefined ? { hipsCm: existing.hipsCm } : {}),
      ...(mergedBodyComp && Object.keys(mergedBodyComp).length > 0
        ? { bodyComp: mergedBodyComp }
        : {}),
      source: incoming.source ?? bundle.source,
      notes: incoming.notes ?? existing?.notes,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    weighInByDate.set(incoming.date, entry);
    changedWeighInMap.set(entry.id, entry);
    upsertedWeighIns += 1;
  }

  const nextWeighIns = Array.from(weighInByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  // Determine current body weight for cardio fallback
  const latestWeightKg =
    nextWeighIns.length > 0
      ? nextWeighIns[nextWeighIns.length - 1].weightKg
      : state.profile.startWeightKg;

  // Merge sleep & cardio into WorkoutSessions
  const workoutsByDate = new Map<IsoDate, WorkoutSession>(
    state.workouts.map((w) => [w.date, w]),
  );
  const changedWorkoutMap = new Map<string, WorkoutSession>();
  let updatedSleepDays = 0;
  let addedWorkouts = 0;
  let skippedDuplicateWorkouts = 0;

  const ensureSessionForDate = (date: IsoDate): WorkoutSession => {
    const existing = workoutsByDate.get(date);
    if (existing) return existing;
    const created = createWorkoutTemplateForDayType(
      getDayTypeForDate(date),
      date,
      latestWeightKg,
    );
    workoutsByDate.set(date, created);
    return created;
  };

  for (const sl of bundle.sleep) {
    if (!Number.isFinite(sl.sleepHours) || sl.sleepHours <= 0 || sl.sleepHours > 24) {
      continue;
    }
    const base = ensureSessionForDate(sl.date);
    const rounded = round1(sl.sleepHours);
    if (base.sleepHours !== rounded) {
      const updated: WorkoutSession = {
        ...base,
        sleepHours: rounded,
      };
      workoutsByDate.set(sl.date, updated);
      changedWorkoutMap.set(updated.id, updated);
      updatedSleepDays += 1;
    }
  }

  for (let idx = 0; idx < bundle.cardio.length; idx += 1) {
    const item = bundle.cardio[idx];
    if (!Number.isFinite(item.durationMin) || item.durationMin <= 0) {
      continue;
    }
    const base = ensureSessionForDate(item.date);
    const incomingFp = makeCardioFingerprint(
      item.date,
      item.activityLabel,
      item.durationMin,
      item.estimatedCaloriesBurned,
    );
    const isDuplicate = base.cardio.some((existingCardio) => {
      if (item.externalId && existingCardio.id === `sync-${item.externalId}`) {
        return true;
      }
      return (
        makeCardioFingerprint(
          item.date,
          existingCardio.activityLabel,
          existingCardio.durationMin,
          existingCardio.estimatedCaloriesBurned,
        ) === incomingFp
      );
    });

    if (isDuplicate) {
      skippedDuplicateWorkouts += 1;
      continue;
    }

    const newCardio: CardioLog = {
      id: item.externalId
        ? `sync-${item.externalId}`
        : `cardio-sync-${item.date}-${Date.now()}-${idx}`,
      mode: item.mode,
      activityLabel: item.activityLabel,
      durationMin: Math.max(1, Math.round(item.durationMin)),
      inclinePct: item.inclinePct ?? 0,
      speedKph: item.speedKph ?? 0,
      bodyWeightKgUsed: latestWeightKg,
      estimatedCaloriesBurned: Math.max(0, Math.round(item.estimatedCaloriesBurned)),
      notes: item.notes ?? 'Synced from Mi Fitness',
    };

    const updated: WorkoutSession = {
      ...base,
      cardio: [...base.cardio, newCardio],
    };
    workoutsByDate.set(item.date, updated);
    changedWorkoutMap.set(updated.id, updated);
    addedWorkouts += 1;
  }

  const nextWorkouts = Array.from(workoutsByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );

  const hasChanges =
    updatedStepDays > 0 ||
    updatedActiveCalorieDays > 0 ||
    updatedSleepDays > 0 ||
    addedWorkouts > 0 ||
    upsertedWeighIns > 0;

  const nextState: FitnessAppState = hasChanges
    ? {
        ...state,
        stateRevision: (state.stateRevision ?? 0) + 1,
        lastModifiedAt: new Date().toISOString(),
        dailyMetrics: nextDailyMetrics,
        workouts: nextWorkouts,
        weighIns: nextWeighIns,
      }
    : state;

  return {
    nextState,
    summary: {
      updatedStepDays,
      updatedActiveCalorieDays,
      updatedSleepDays,
      addedWorkouts,
      skippedDuplicateWorkouts,
      upsertedWeighIns,
    },
    changedWorkouts: Array.from(changedWorkoutMap.values()),
    changedWeighIns: Array.from(changedWeighInMap.values()),
    metricsChanged,
  };
}
