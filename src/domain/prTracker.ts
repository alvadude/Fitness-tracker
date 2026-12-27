import type { ExerciseLog, ExerciseSetLog, IsoDate, WorkoutSession } from './types';

export type ProgressionStatus = 'ready_to_progress' | 'build_reps' | 'first_log';

export interface LiftSessionPoint {
  date: IsoDate;
  maxWeightKg: number;
  bestRepsAtMaxWeight: number;
  estOneRmKg: number;
  totalSetsCompleted: number;
  hitAllTopReps: boolean;
}

export interface ExercisePrRecord {
  exerciseId: string;
  name: string;
  equipment: 'barbell' | 'dumbbell' | 'bodyweight';
  bestWeightKg: number;
  bestWeightReps: number;
  bestWeightDate: IsoDate;
  bestEstOneRmKg: number;
  bestEstOneRmDate: IsoDate;
  bestSetVolumeKg: number;
  lastSessionDate: IsoDate;
  lastMaxWeightKg: number;
  lastRepsSummary: string;
  sessionsCount: number;
  progressionStatus: ProgressionStatus;
  incrementKg: number;
  nextTargetWeightKg: number | null;
  progressionCue: string;
  recentHistory: LiftSessionPoint[];
}

export interface ExerciseProgressionHint {
  bestWeightKg: number;
  bestWeightReps: number;
  bestEstOneRmKg: number;
  progressionStatus: ProgressionStatus;
  nextTargetWeightKg: number | null;
  progressionCue: string;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeEpleyOneRm(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || weightKg <= 0 || !Number.isFinite(reps) || reps <= 0) {
    return 0;
  }
  if (reps === 1) {
    return round2(weightKg);
  }
  return round2(weightKg * (1 + reps / 30));
}

function getIncrementForEquipment(
  equipment: 'barbell' | 'dumbbell' | 'bodyweight',
): number {
  if (equipment === 'barbell') return 2.5;
  if (equipment === 'dumbbell') return 2.0;
  return 0;
}

function isQualifyingCompletedSet(
  set: ExerciseSetLog,
  equipment: 'barbell' | 'dumbbell' | 'bodyweight',
): boolean {
  if (!set.completed) return false;
  if (set.reps === null || !Number.isFinite(set.reps) || set.reps <= 0) {
    return false;
  }
  if (equipment === 'bodyweight') {
    if (set.weightKg !== null && (!Number.isFinite(set.weightKg) || set.weightKg < 0)) {
      return false;
    }
    return true;
  }
  return (
    set.weightKg !== null &&
    Number.isFinite(set.weightKg) &&
    set.weightKg > 0
  );
}

function formatRepsSummary(repsList: readonly number[]): string {
  if (repsList.length === 0) return '—';
  const allSame = repsList.every((r) => r === repsList[0]);
  if (allSame) {
    return `${repsList.length}×${repsList[0]} reps`;
  }
  return `${repsList.join(' / ')} reps`;
}

function formatKg(value: number): string {
  return Number.isInteger(value) ? `${value}` : `${round2(value)}`;
}

interface RawExerciseSessionEntry {
  date: IsoDate;
  name: string;
  equipment: 'barbell' | 'dumbbell' | 'bodyweight';
  allSets: ExerciseSetLog[];
  completedSets: ExerciseSetLog[];
}

export function computeExercisePrRecords(
  workouts: readonly WorkoutSession[],
  referenceDate?: IsoDate,
): ExercisePrRecord[] {
  const filteredWorkouts = workouts
    .filter((w) => (referenceDate ? w.date <= referenceDate : true))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  const sessionsByExercise = new Map<string, Map<IsoDate, RawExerciseSessionEntry>>();

  for (const workout of filteredWorkouts) {
    for (const ex of workout.exercises) {
      const completedSets = ex.sets.filter((s) =>
        isQualifyingCompletedSet(s, ex.equipment),
      );
      if (completedSets.length === 0) {
        continue;
      }

      let byDate = sessionsByExercise.get(ex.exerciseId);
      if (!byDate) {
        byDate = new Map<IsoDate, RawExerciseSessionEntry>();
        sessionsByExercise.set(ex.exerciseId, byDate);
      }

      const existingEntry = byDate.get(workout.date);
      if (existingEntry) {
        existingEntry.name = ex.name;
        existingEntry.equipment = ex.equipment;
        existingEntry.allSets = [...existingEntry.allSets, ...ex.sets];
        existingEntry.completedSets = [
          ...existingEntry.completedSets,
          ...completedSets,
        ];
      } else {
        byDate.set(workout.date, {
          date: workout.date,
          name: ex.name,
          equipment: ex.equipment,
          allSets: [...ex.sets],
          completedSets: [...completedSets],
        });
      }
    }
  }

  const records: ExercisePrRecord[] = [];

  for (const [exerciseId, byDate] of sessionsByExercise.entries()) {
    const orderedSessions = Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    if (orderedSessions.length === 0) continue;

    const latest = orderedSessions[orderedSessions.length - 1];
    const equipment = latest.equipment;
    const incrementKg = getIncrementForEquipment(equipment);

    let bestWeightKg = -1;
    let bestWeightReps = -1;
    let bestWeightDate: IsoDate = orderedSessions[0].date;

    let bestEstOneRmKg = -1;
    let bestEstOneRmDate: IsoDate = orderedSessions[0].date;

    let bestSetVolumeKg = 0;

    const historyPoints: LiftSessionPoint[] = [];

    for (const session of orderedSessions) {
      let sessionMaxWeight = 0;
      let sessionBestRepsAtMax = 0;
      let sessionMaxOneRm = 0;

      for (const s of session.completedSets) {
        const w =
          s.weightKg !== null && Number.isFinite(s.weightKg) && s.weightKg > 0
            ? round2(s.weightKg)
            : 0;
        const r = s.reps ?? 0;
        const oneRm = computeEpleyOneRm(w, r);
        const setVolume = w > 0 ? round2(w * r) : 0;

        if (w > sessionMaxWeight) {
          sessionMaxWeight = w;
          sessionBestRepsAtMax = r;
        } else if (w === sessionMaxWeight && r > sessionBestRepsAtMax) {
          sessionBestRepsAtMax = r;
        }

        if (oneRm > sessionMaxOneRm) {
          sessionMaxOneRm = oneRm;
        }

        if (
          w > bestWeightKg ||
          (w === bestWeightKg && r > bestWeightReps)
        ) {
          bestWeightKg = w;
          bestWeightReps = r;
          bestWeightDate = session.date;
        }

        if (oneRm > bestEstOneRmKg) {
          bestEstOneRmKg = oneRm;
          bestEstOneRmDate = session.date;
        }

        if (setVolume > bestSetVolumeKg) {
          bestSetVolumeKg = setVolume;
        }
      }

      const hitAllTopReps =
        session.allSets.length > 0 &&
        session.allSets.every(
          (s) =>
            isQualifyingCompletedSet(s, session.equipment) &&
            s.targetRepsMax > 0 &&
            (s.reps ?? 0) >= s.targetRepsMax,
        );

      historyPoints.push({
        date: session.date,
        maxWeightKg: sessionMaxWeight,
        bestRepsAtMaxWeight: sessionBestRepsAtMax,
        estOneRmKg: sessionMaxOneRm,
        totalSetsCompleted: session.completedSets.length,
        hitAllTopReps,
      });
    }

    const latestPoint = historyPoints[historyPoints.length - 1];
    const lastRepsSummary = formatRepsSummary(
      latest.completedSets.map((s) => s.reps ?? 0),
    );
    const totalPlannedSets = latest.allSets.length;
    const targetMax = latest.allSets.reduce(
      (max, s) => (s.targetRepsMax > max ? s.targetRepsMax : max),
      0,
    );

    const isWeighted =
      equipment !== 'bodyweight' || latestPoint.maxWeightKg > 0;

    let progressionStatus: ProgressionStatus;
    let nextTargetWeightKg: number | null;
    let progressionCue: string;

    if (latestPoint.hitAllTopReps) {
      progressionStatus = 'ready_to_progress';
      if (isWeighted && incrementKg > 0 && latestPoint.maxWeightKg > 0) {
        nextTargetWeightKg = round2(latestPoint.maxWeightKg + incrementKg);
        progressionCue = `All ${totalPlannedSets} sets hit ${targetMax}+ reps at ${formatKg(latestPoint.maxWeightKg)} kg. Increase to ${formatKg(nextTargetWeightKg)} kg (+${formatKg(incrementKg)} kg) next session.`;
      } else if (isWeighted && latestPoint.maxWeightKg > 0) {
        nextTargetWeightKg = latestPoint.maxWeightKg;
        progressionCue = `All ${totalPlannedSets} sets hit ${targetMax}+ reps at ${formatKg(latestPoint.maxWeightKg)} kg. Add +1–2 reps or small extra load next session.`;
      } else {
        nextTargetWeightKg = null;
        progressionCue = `All ${totalPlannedSets} sets hit ${targetMax}+ reps. Add +1–2 reps, slow your tempo, or add light load next session.`;
      }
    } else {
      progressionStatus = 'build_reps';
      if (isWeighted && latestPoint.maxWeightKg > 0) {
        nextTargetWeightKg = latestPoint.maxWeightKg;
        if (targetMax > 0) {
          const nextStepText =
            incrementKg > 0
              ? ` before adding +${formatKg(incrementKg)} kg`
              : '';
          progressionCue = `Stay at ${formatKg(latestPoint.maxWeightKg)} kg and build to ${totalPlannedSets}×${targetMax} reps${nextStepText}.`;
        } else {
          progressionCue = `Stay at ${formatKg(latestPoint.maxWeightKg)} kg and aim for +1–2 reps on your working sets.`;
        }
      } else {
        nextTargetWeightKg = null;
        if (targetMax > 0) {
          progressionCue = `Build to ${totalPlannedSets}×${targetMax} clean reps before progressing difficulty or load.`;
        } else {
          progressionCue = `Aim to add +1–2 clean reps per set next session.`;
        }
      }
    }

    records.push({
      exerciseId,
      name: latest.name,
      equipment,
      bestWeightKg: Math.max(0, bestWeightKg),
      bestWeightReps: Math.max(0, bestWeightReps),
      bestWeightDate,
      bestEstOneRmKg: Math.max(0, bestEstOneRmKg),
      bestEstOneRmDate:
        bestEstOneRmKg > 0 ? bestEstOneRmDate : bestWeightDate,
      bestSetVolumeKg,
      lastSessionDate: latest.date,
      lastMaxWeightKg: latestPoint.maxWeightKg,
      lastRepsSummary,
      sessionsCount: orderedSessions.length,
      progressionStatus,
      incrementKg,
      nextTargetWeightKg,
      progressionCue,
      recentHistory: historyPoints.slice(-10),
    });
  }

  return records.sort((a, b) => {
    if (b.bestEstOneRmKg !== a.bestEstOneRmKg) {
      return b.bestEstOneRmKg - a.bestEstOneRmKg;
    }
    if (b.bestWeightKg !== a.bestWeightKg) {
      return b.bestWeightKg - a.bestWeightKg;
    }
    return a.name.localeCompare(b.name);
  });
}

export function getExerciseProgressionHint(
  exerciseId: string,
  beforeDate: IsoDate,
  workouts: readonly WorkoutSession[],
): ExerciseProgressionHint | null {
  const priorWorkouts = workouts.filter((w) => w.date < beforeDate);
  if (priorWorkouts.length === 0) {
    return null;
  }
  const records = computeExercisePrRecords(priorWorkouts);
  const match = records.find((r) => r.exerciseId === exerciseId);
  if (!match) {
    return null;
  }
  return {
    bestWeightKg: match.bestWeightKg,
    bestWeightReps: match.bestWeightReps,
    bestEstOneRmKg: match.bestEstOneRmKg,
    progressionStatus: match.progressionStatus,
    nextTargetWeightKg: match.nextTargetWeightKg,
    progressionCue: match.progressionCue,
  };
}

export function extractExerciseIdsFromWorkout(workout: WorkoutSession): string[] {
  return workout.exercises.map((ex: ExerciseLog) => ex.exerciseId);
}
