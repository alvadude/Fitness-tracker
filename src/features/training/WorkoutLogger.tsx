import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Check,
  Dumbbell,
  Plus,
  Timer,
  Trash2,
  Trophy,
} from 'lucide-react';
import { getExerciseProgressionHint } from '../../domain/prTracker';
import { getPreviousExercisePerformance } from '../../domain/training';
import type {
  ExerciseLog,
  ExerciseSetLog,
  IsoDate,
  WorkoutSession,
} from '../../domain/types';

export function calculateBarbellPlates(
  totalWeightKg: number,
  barWeightKg = 20,
): {
  perSideKg: number;
  plates: { weight: number; count: number }[];
  remainderKg: number;
} {
  if (!Number.isFinite(totalWeightKg) || totalWeightKg <= barWeightKg) {
    return { perSideKg: 0, plates: [], remainderKg: 0 };
  }
  const perSideKg = Math.round(((totalWeightKg - barWeightKg) / 2) * 100) / 100;
  let remaining = perSideKg;
  const availablePlates = [20, 15, 10, 5, 2.5, 1.25];
  const plates: { weight: number; count: number }[] = [];
  for (const plate of availablePlates) {
    const count = Math.floor((remaining + 1e-6) / plate);
    if (count > 0) {
      plates.push({ weight: plate, count });
      remaining = Math.round((remaining - count * plate) * 100) / 100;
    }
  }
  return { perSideKg, plates, remainderKg: remaining };
}

const SWAP_ALTERNATIVES: Record<ExerciseLog['equipment'], string[]> = {
  barbell: [
    'Barbell Back Squat',
    'Barbell Romanian Deadlift',
    'Barbell Bench Press',
    'Barbell Bent-Over Row',
    'Barbell Overhead Press',
  ],
  dumbbell: [
    'Dumbbell Goblet Squat',
    'Incline Dumbbell Press',
    'Dumbbell Shoulder Press',
    'Dumbbell Romanian Deadlift',
    'One-Arm Dumbbell Row',
  ],
  bodyweight: [
    'Push-Ups',
    'Bodyweight Squat',
    'Inverted Row',
    'Glute Bridge',
    'Plank Hold',
  ],
};

export interface WorkoutLoggerProps {
  exercises: ExerciseLog[];
  selectedDate: IsoDate;
  workouts: readonly WorkoutSession[];
  onSaveExercises: (updatedExercises: ExerciseLog[]) => void | Promise<void>;
  onSetCompleted?: (restSec: 90 | 120 | 180) => void;
}

function formatRestLabel(restSec: 90 | 120 | 180): string {
  if (restSec === 90) return '90s';
  return `${restSec / 60}m`;
}

function parseNullableNonNegative(
  raw: string,
  integerOnly: boolean,
): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return integerOnly ? Math.round(parsed) : Math.round(parsed * 100) / 100;
}

function formatPrevSetLabel(prevSet: ExerciseSetLog | undefined): string | null {
  if (!prevSet) return null;
  if (prevSet.weightKg !== null && prevSet.reps !== null) {
    return `Prev: ${prevSet.weightKg} kg × ${prevSet.reps}`;
  }
  if (prevSet.weightKg !== null) {
    return `Prev: ${prevSet.weightKg} kg`;
  }
  if (prevSet.reps !== null) {
    return `Prev: ${prevSet.reps} reps`;
  }
  return null;
}

export function WorkoutLogger({
  exercises,
  selectedDate,
  workouts,
  onSaveExercises,
  onSetCompleted,
}: WorkoutLoggerProps) {
  const [draftExercises, setDraftExercises] =
    useState<ExerciseLog[]>(exercises);
  const [plateCalcOpenById, setPlateCalcOpenById] = useState<
    Record<string, boolean>
  >({});
  const [barWeightKg, setBarWeightKg] = useState<20 | 15>(20);
  const draftByDateRef = useRef<Map<IsoDate, ExerciseLog[]>>(new Map());
  const pendingSavesByDateRef = useRef<Map<IsoDate, number>>(new Map());
  const draftRef = useRef<ExerciseLog[]>(exercises);

  useEffect(() => {
    const pending = pendingSavesByDateRef.current.get(selectedDate) ?? 0;
    if (pending === 0) {
      draftByDateRef.current.set(selectedDate, exercises);
    }
    const activeDraft = draftByDateRef.current.get(selectedDate) ?? exercises;
    draftRef.current = activeDraft;
    setDraftExercises(activeDraft);
  }, [selectedDate, exercises]);

  if (draftExercises.length === 0) {
    return null;
  }

  const commitExercises = (nextExercises: ExerciseLog[]) => {
    const targetDate = selectedDate;
    draftByDateRef.current.set(targetDate, nextExercises);
    draftRef.current = nextExercises;
    setDraftExercises(nextExercises);
    pendingSavesByDateRef.current.set(
      targetDate,
      (pendingSavesByDateRef.current.get(targetDate) ?? 0) + 1,
    );
    void Promise.resolve(onSaveExercises(nextExercises)).finally(() => {
      const nextPending = Math.max(
        0,
        (pendingSavesByDateRef.current.get(targetDate) ?? 1) - 1,
      );
      if (nextPending === 0) {
        pendingSavesByDateRef.current.delete(targetDate);
      } else {
        pendingSavesByDateRef.current.set(targetDate, nextPending);
      }
    });
  };

  const updateSet = (
    exerciseIndex: number,
    setIndex: number,
    updater: (set: ExerciseSetLog) => ExerciseSetLog,
  ) => {
    const nextExercises = draftRef.current.map((ex, eIdx) => {
      if (eIdx !== exerciseIndex) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s, sIdx) => (sIdx === setIndex ? updater(s) : s)),
      };
    });
    commitExercises(nextExercises);
  };

  const handleAddSet = (exerciseIndex: number) => {
    const nextExercises = draftRef.current.map((ex, eIdx) => {
      if (eIdx !== exerciseIndex) return ex;
      const template = ex.sets[ex.sets.length - 1];
      const nextSet: ExerciseSetLog = {
        setNumber: ex.sets.length + 1,
        targetRepsMin: template?.targetRepsMin ?? 8,
        targetRepsMax: template?.targetRepsMax ?? 10,
        weightKg: null,
        reps: null,
        completed: false,
      };
      return {
        ...ex,
        sets: [...ex.sets, nextSet],
      };
    });
    commitExercises(nextExercises);
  };

  const handleRemoveExercise = (exerciseIndex: number) => {
    const nextExercises = draftRef.current.filter(
      (_, idx) => idx !== exerciseIndex,
    );
    commitExercises(nextExercises);
  };

  const handleSwapExercise = (exerciseIndex: number) => {
    const nextExercises = draftRef.current.map((ex, idx) => {
      if (idx !== exerciseIndex) return ex;
      const options = SWAP_ALTERNATIVES[ex.equipment] ?? SWAP_ALTERNATIVES.dumbbell;
      const currentIdx = options.findIndex(
        (name) => name.toLowerCase() === ex.name.toLowerCase(),
      );
      const nextName = options[(currentIdx + 1) % options.length];
      return {
        ...ex,
        exerciseId: nextName.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: nextName,
      };
    });
    commitExercises(nextExercises);
  };

  const handleFillPreviousSets = (
    exerciseIndex: number,
    prevSets: ExerciseSetLog[],
  ) => {
    const nextExercises = draftRef.current.map((ex, idx) => {
      if (idx !== exerciseIndex) return ex;
      return {
        ...ex,
        sets: ex.sets.map((s, sIdx) => {
          if (s.completed) return s;
          const prev = prevSets[sIdx] ?? prevSets[prevSets.length - 1];
          if (!prev) return s;
          return {
            ...s,
            weightKg: s.weightKg ?? prev.weightKg,
            reps: s.reps ?? prev.reps,
          };
        }),
      };
    });
    commitExercises(nextExercises);
  };

  return (
    <div className="space-y-3">
      {draftExercises.map((exercise, exerciseIndex) => {
        const previousSets = getPreviousExercisePerformance(
          exercise.exerciseId,
          selectedDate,
          workouts,
        );
        const prHint = getExerciseProgressionHint(
          exercise.exerciseId,
          selectedDate,
          workouts,
        );
        const priorBestWeightKg = workouts
          .filter((w) => w.date < selectedDate)
          .flatMap((w) => w.exercises)
          .filter((ex) => ex.exerciseId === exercise.exerciseId)
          .flatMap((ex) => ex.sets)
          .filter((s) => s.completed && typeof s.weightKg === 'number')
          .reduce((max, s) => Math.max(max, s.weightKg ?? 0), 0);
        const completedSetsCount = exercise.sets.filter((s) => s.completed).length;
        const hasPrevValues = Boolean(
          previousSets?.some((s) => s.weightKg !== null || s.reps !== null),
        );
        const plateWeightTarget =
          exercise.sets.find((s) => typeof s.weightKg === 'number' && s.weightKg > 0)
            ?.weightKg ??
          exercise.suggestedWeightKg ??
          60;
        const plateCalcOpen = Boolean(plateCalcOpenById[exercise.exerciseId]);
        const isReadyWithTarget =
          prHint !== null &&
          prHint.progressionStatus === 'ready_to_progress' &&
          prHint.nextTargetWeightKg !== null;

        return (
          <article
            key={exercise.exerciseId}
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3"
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                    <Dumbbell className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-slate-100">
                    {exercise.name}
                  </h3>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Swap exercise ${exercise.name}`}
                    onClick={() => handleSwapExercise(exerciseIndex)}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete exercise ${exercise.name}`}
                    onClick={() => handleRemoveExercise(exerciseIndex)}
                    className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-400 hover:border-rose-500/40 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                  <span className="whitespace-nowrap rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 capitalize text-slate-300">
                    {exercise.equipment}
                  </span>
                  {exercise.sets[0] && (
                    <span className="whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-medium text-emerald-300">
                      {exercise.sets.length}×{exercise.sets[0].targetRepsMin}–
                      {exercise.sets[0].targetRepsMax}
                    </span>
                  )}
                  {typeof exercise.suggestedWeightKg === 'number' &&
                    exercise.suggestedWeightKg > 0 && (
                      <span className="whitespace-nowrap rounded-full border border-cyan-500/30 bg-cyan-500/15 px-2 py-0.5 font-semibold text-cyan-300">
                        Target: {exercise.suggestedWeightKg} kg
                      </span>
                    )}
                  <span className="whitespace-nowrap">
                    {completedSetsCount}/{exercise.sets.length} sets done
                  </span>
                  {previousSets === null && (
                    <span className="whitespace-nowrap text-slate-500">
                      · No prior log
                    </span>
                  )}
                </div>

                {prHint && (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                        <Trophy className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {prHint.bestWeightKg > 0
                          ? `PR: ${prHint.bestWeightKg} kg × ${prHint.bestWeightReps}`
                          : `PR: ${prHint.bestWeightReps} reps`}
                      </span>
                      {isReadyWithTarget && (
                        <span className="inline-flex items-center whitespace-nowrap rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          Try {prHint.nextTargetWeightKg} kg ↑
                        </span>
                      )}
                    </div>
                    {isReadyWithTarget && (
                      <p className="text-[11px] leading-relaxed text-emerald-300/90">
                        {prHint.progressionCue}
                      </p>
                    )}
                  </div>
                )}

                {exercise.notes && (
                  <p className="text-xs leading-relaxed text-cyan-200/90">
                    {exercise.notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {hasPrevValues && previousSets && (
                  <button
                    type="button"
                    aria-label={`Fill previous sets for ${exercise.name}`}
                    onClick={() =>
                      handleFillPreviousSets(exerciseIndex, previousSets)
                    }
                    className="min-h-[38px] rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/25"
                  >
                    Fill Prev
                  </button>
                )}
                {exercise.equipment === 'barbell' && (
                  <button
                    type="button"
                    aria-label={`Plate calculator for ${exercise.name}`}
                    aria-expanded={plateCalcOpen}
                    onClick={() =>
                      setPlateCalcOpenById((prev) => ({
                        ...prev,
                        [exercise.exerciseId]: !prev[exercise.exerciseId],
                      }))
                    }
                    className="min-h-[38px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700"
                  >
                    Plates
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onSetCompleted?.(exercise.defaultRestSec)}
                  aria-label={`Start ${formatRestLabel(exercise.defaultRestSec)} rest timer`}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20"
                >
                  <Timer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Rest {formatRestLabel(exercise.defaultRestSec)}</span>
                </button>
              </div>
            </div>

            {plateCalcOpen && exercise.equipment === 'barbell' && (
              <div className="space-y-1.5 rounded-xl border border-slate-700 bg-slate-950/70 p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-200">
                    Barbell Plates ({plateWeightTarget} kg total)
                  </span>
                  <div className="flex gap-1">
                    {([20, 15] as const).map((bw) => (
                      <button
                        key={bw}
                        type="button"
                        onClick={() => setBarWeightKg(bw)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          barWeightKg === bw
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {bw}kg bar
                      </button>
                    ))}
                  </div>
                </div>
                {(() => {
                  const calc = calculateBarbellPlates(
                    plateWeightTarget,
                    barWeightKg,
                  );
                  if (calc.plates.length === 0) {
                    return (
                      <div className="text-slate-400">
                        Empty {barWeightKg} kg bar (no plates needed).
                      </div>
                    );
                  }
                  return (
                    <div className="text-cyan-300">
                      Each side ({calc.perSideKg} kg):{' '}
                      {calc.plates
                        .map((p) => `${p.weight}kg × ${p.count}`)
                        .join(' + ')}
                      {calc.remainderKg > 0
                        ? ` (${calc.remainderKg}kg remainder)`
                        : ''}
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="space-y-2">
              {exercise.sets.map((set, setIndex) => {
                const prevLabel = formatPrevSetLabel(previousSets?.[setIndex]);

                return (
                  <div
                    key={set.setNumber}
                    className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                      set.completed
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-slate-800 bg-slate-800/50'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-200">
                          Set {set.setNumber}{' '}
                          <span className="font-normal text-slate-400">
                            · Target {set.targetRepsMin}–{set.targetRepsMax} reps
                          </span>
                        </span>
                        {set.completed &&
                          priorBestWeightKg > 0 &&
                          (set.weightKg ?? 0) > priorBestWeightKg && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                              <Award className="h-3 w-3" />
                              New PR
                            </span>
                          )}
                      </div>
                      {prevLabel && (
                        <span className="text-xs font-medium text-cyan-300">
                          {prevLabel}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] items-end gap-2">
                      <label className="block min-w-0">
                        <span className="mb-1 block text-[11px] font-medium text-slate-400">
                          Weight (kg)
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.5"
                          placeholder="0"
                          aria-label={`${exercise.name} Set ${set.setNumber} weight (kg)`}
                          value={set.weightKg ?? ''}
                          onChange={(e) => {
                            const nextWeight = parseNullableNonNegative(
                              e.target.value,
                              false,
                            );
                            updateSet(exerciseIndex, setIndex, (prev) => ({
                              ...prev,
                              weightKg: nextWeight,
                            }));
                          }}
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                        />
                      </label>

                      <label className="block min-w-0">
                        <span className="mb-1 block text-[11px] font-medium text-slate-400">
                          Reps
                        </span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          step="1"
                          placeholder={`${set.targetRepsMin}-${set.targetRepsMax}`}
                          aria-label={`${exercise.name} Set ${set.setNumber} reps`}
                          value={set.reps ?? ''}
                          onChange={(e) => {
                            const nextReps = parseNullableNonNegative(
                              e.target.value,
                              true,
                            );
                            updateSet(exerciseIndex, setIndex, (prev) => ({
                              ...prev,
                              reps: nextReps,
                            }));
                          }}
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-slate-700 bg-slate-950/80 px-3 text-sm text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                        />
                      </label>

                      <button
                        type="button"
                        aria-pressed={set.completed}
                        aria-label={`Complete Set ${set.setNumber} — ${exercise.name}`}
                        onClick={() => {
                          const nextCompleted = !set.completed;
                          updateSet(exerciseIndex, setIndex, (prev) => ({
                            ...prev,
                            completed: nextCompleted,
                          }));
                          if (nextCompleted) {
                            onSetCompleted?.(exercise.defaultRestSec);
                          }
                        }}
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors ${
                          set.completed
                            ? 'border-emerald-500 bg-emerald-500 text-slate-950'
                            : 'border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                        }`}
                      >
                        <Check className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => handleAddSet(exerciseIndex)}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-700 bg-slate-800/40 px-3 text-xs font-semibold text-slate-300 transition-colors hover:border-slate-500 hover:bg-slate-800/70"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Set</span>
            </button>
          </article>
        );
      })}
    </div>
  );
}
