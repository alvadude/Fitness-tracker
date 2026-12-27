import { describe, expect, it } from 'vitest';
import {
  computeExercisePrRecords,
  getExerciseProgressionHint,
} from '../domain/prTracker';
import type {
  ExerciseLog,
  ExerciseSetLog,
  IsoDate,
  WorkoutSession,
} from '../domain/types';

function makeSet(
  setNumber: number,
  weightKg: number | null,
  reps: number | null,
  options: {
    targetRepsMin?: number;
    targetRepsMax?: number;
    completed?: boolean;
  } = {},
): ExerciseSetLog {
  return {
    setNumber,
    targetRepsMin: options.targetRepsMin ?? 8,
    targetRepsMax: options.targetRepsMax ?? 10,
    weightKg,
    reps,
    completed: options.completed ?? true,
  };
}

function makeWorkout(
  date: IsoDate,
  exercises: ExerciseLog[],
  id = `workout-${date}`,
): WorkoutSession {
  return {
    id,
    date,
    dayType: 'offday_sun_upper',
    title: `Session ${date}`,
    exercises,
    cardio: [],
    completed: true,
    completionStatus: 'completed',
  };
}

describe('PR tracker domain', () => {
  it('computes heaviest weight, reps at heaviest weight, Epley Est. 1RM, best set volume, session count, and chronological history', () => {
    // Provide workouts out of chronological order to ensure sorting is handled internally
    const workouts: WorkoutSession[] = [
      makeWorkout('2026-12-15', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 80, 6, { targetRepsMin: 6, targetRepsMax: 8 }), // Epley: 80 * (1 + 6/30) = 96, vol = 480
            makeSet(2, 80, 8, { targetRepsMin: 6, targetRepsMax: 8 }), // Epley: 80 * (1 + 8/30) = 101.33, vol = 640
            makeSet(3, 85, 1, { targetRepsMin: 6, targetRepsMax: 8 }), // Single rep: Epley = 85 (exact), vol = 85
          ],
        },
      ]),
      makeWorkout('2026-12-01', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 70, 10, { targetRepsMin: 8, targetRepsMax: 10 }), // Epley: 70 * (1 + 10/30) = 93.33, vol = 700
            makeSet(2, 70, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(3, 70, 9, { targetRepsMin: 8, targetRepsMax: 10 }),
          ],
        },
      ]),
      makeWorkout('2026-12-08', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 75, 10, { targetRepsMin: 8, targetRepsMax: 10 }), // Epley: 75 * (1 + 10/30) = 100, vol = 750
            makeSet(2, 85, 3, { targetRepsMin: 8, targetRepsMax: 10 }), // Heaviest tie (85 kg) with MORE reps (3 > 1) -> Epley: 85 * 1.1 = 93.5
            // Incomplete set should be ignored for PR calculations
            makeSet(3, 120, 12, {
              targetRepsMin: 8,
              targetRepsMax: 10,
              completed: false,
            }),
          ],
        },
      ]),
    ];

    const records = computeExercisePrRecords(workouts);
    expect(records).toHaveLength(1);

    const bench = records[0];
    expect(bench.exerciseId).toBe('barbell_bench_press');
    expect(bench.name).toBe('Barbell Bench Press');
    expect(bench.equipment).toBe('barbell');
    expect(bench.sessionsCount).toBe(3);

    // Heaviest weight is 85 kg, and 3 reps on 2026-12-08 beats 1 rep on 2026-12-15
    expect(bench.bestWeightKg).toBe(85);
    expect(bench.bestWeightReps).toBe(3);
    expect(bench.bestWeightDate).toBe('2026-12-08');

    // Best Epley Est. 1RM is 80 × (1 + 8/30) = 101.33 kg on 2026-12-15
    expect(bench.bestEstOneRmKg).toBe(101.33);
    expect(bench.bestEstOneRmDate).toBe('2026-12-15');

    // Best single-set volume is 75 × 10 = 750 kg
    expect(bench.bestSetVolumeKg).toBe(750);

    expect(bench.lastSessionDate).toBe('2026-12-15');
    expect(bench.lastMaxWeightKg).toBe(85);
    expect(bench.lastRepsSummary).toBe('6 / 8 / 1 reps');

    // Recent history ordered chronologically oldest -> newest
    expect(bench.recentHistory.map((pt) => pt.date)).toEqual([
      '2026-12-01',
      '2026-12-08',
      '2026-12-15',
    ]);
    expect(bench.recentHistory[0]).toEqual({
      date: '2026-12-01',
      maxWeightKg: 70,
      bestRepsAtMaxWeight: 10,
      estOneRmKg: 93.33,
      totalSetsCompleted: 3,
      hitAllTopReps: false,
    });
    expect(bench.recentHistory[1].maxWeightKg).toBe(85);
    expect(bench.recentHistory[1].bestRepsAtMaxWeight).toBe(3);
    expect(bench.recentHistory[1].totalSetsCompleted).toBe(2);
    expect(bench.recentHistory[2].estOneRmKg).toBe(101.33);
  });

  it('caps recentHistory to the latest 10 sessions and supports referenceDate filtering', () => {
    const workouts: WorkoutSession[] = Array.from({ length: 12 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0');
      return makeWorkout(`2026-12-${day}`, [
        {
          exerciseId: 'barbell_back_squat',
          name: 'Barbell Back Squat',
          equipment: 'barbell',
          defaultRestSec: 180,
          sets: [makeSet(1, 100 + idx * 2.5, 5, { targetRepsMin: 5, targetRepsMax: 5 })],
        },
      ]);
    });

    const allRecords = computeExercisePrRecords(workouts);
    expect(allRecords[0].sessionsCount).toBe(12);
    expect(allRecords[0].recentHistory).toHaveLength(10);
    expect(allRecords[0].recentHistory[0].date).toBe('2026-12-03');
    expect(allRecords[0].recentHistory[9].date).toBe('2026-12-12');

    const cappedByDate = computeExercisePrRecords(workouts, '2026-12-05');
    expect(cappedByDate[0].sessionsCount).toBe(5);
    expect(cappedByDate[0].lastSessionDate).toBe('2026-12-05');
    expect(cappedByDate[0].bestWeightKg).toBe(110);
  });

  it('flags barbell (+2.5 kg) and dumbbell (+2.0 kg) exercises as ready_to_progress when all sets hit targetRepsMax', () => {
    const workouts: WorkoutSession[] = [
      makeWorkout('2026-12-10', [
        {
          exerciseId: 'barbell_back_squat',
          name: 'Barbell Back Squat',
          equipment: 'barbell',
          defaultRestSec: 180,
          sets: [
            makeSet(1, 100, 8, { targetRepsMin: 6, targetRepsMax: 8 }),
            makeSet(2, 100, 8, { targetRepsMin: 6, targetRepsMax: 8 }),
            makeSet(3, 100, 9, { targetRepsMin: 6, targetRepsMax: 8 }),
          ],
        },
        {
          exerciseId: 'incline_db_press',
          name: 'Incline Dumbbell Press',
          equipment: 'dumbbell',
          defaultRestSec: 90,
          sets: [
            makeSet(1, 24, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
            makeSet(2, 24, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
            makeSet(3, 24, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
          ],
        },
      ]),
    ];

    const records = computeExercisePrRecords(workouts);
    const squat = records.find((r) => r.exerciseId === 'barbell_back_squat')!;
    const dbPress = records.find((r) => r.exerciseId === 'incline_db_press')!;

    expect(squat.progressionStatus).toBe('ready_to_progress');
    expect(squat.incrementKg).toBe(2.5);
    expect(squat.nextTargetWeightKg).toBe(102.5);
    expect(squat.progressionCue).toContain('102.5 kg');
    expect(squat.progressionCue).toContain('+2.5 kg');
    expect(squat.recentHistory[0].hitAllTopReps).toBe(true);

    expect(dbPress.progressionStatus).toBe('ready_to_progress');
    expect(dbPress.incrementKg).toBe(2.0);
    expect(dbPress.nextTargetWeightKg).toBe(26);
    expect(dbPress.lastRepsSummary).toBe('3×12 reps');
    expect(dbPress.progressionCue).toContain('26 kg');
    expect(dbPress.progressionCue).toContain('+2 kg');
    expect(dbPress.recentHistory[0].hitAllTopReps).toBe(true);
  });

  it('sets progressionStatus to build_reps and holds working weight when sets are below targetRepsMax or incomplete', () => {
    const workouts: WorkoutSession[] = [
      makeWorkout('2026-12-11', [
        {
          exerciseId: 'barbell_rdl',
          name: 'Barbell Romanian Deadlift',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 90, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(2, 90, 9, { targetRepsMin: 8, targetRepsMax: 10 }), // below 10
            makeSet(3, 90, 8, { targetRepsMin: 8, targetRepsMax: 10 }),
          ],
        },
        {
          exerciseId: 'db_shoulder_press',
          name: 'Dumbbell Shoulder Press',
          equipment: 'dumbbell',
          defaultRestSec: 90,
          sets: [
            makeSet(1, 18, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
            makeSet(2, 18, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
            // Planned 3rd set incomplete
            makeSet(3, 18, 12, {
              targetRepsMin: 10,
              targetRepsMax: 12,
              completed: false,
            }),
          ],
        },
      ]),
    ];

    const records = computeExercisePrRecords(workouts);
    const rdl = records.find((r) => r.exerciseId === 'barbell_rdl')!;
    const dbPress = records.find((r) => r.exerciseId === 'db_shoulder_press')!;

    expect(rdl.progressionStatus).toBe('build_reps');
    expect(rdl.nextTargetWeightKg).toBe(90);
    expect(rdl.progressionCue).toContain('Stay at 90 kg');
    expect(rdl.progressionCue).toContain('3×10 reps');
    expect(rdl.recentHistory[0].hitAllTopReps).toBe(false);

    expect(dbPress.progressionStatus).toBe('build_reps');
    expect(dbPress.nextTargetWeightKg).toBe(18);
    expect(dbPress.progressionCue).toContain('Stay at 18 kg');
    expect(dbPress.progressionCue).toContain('3×12 reps');
    expect(dbPress.recentHistory[0].hitAllTopReps).toBe(false);
  });

  it('tracks max reps for bodyweight exercises (null or 0 weightKg) and gives rep cues without NaN or kg targets', () => {
    const workouts: WorkoutSession[] = [
      makeWorkout('2026-12-01', [
        {
          exerciseId: 'push_up',
          name: 'Push-Up',
          equipment: 'bodyweight',
          defaultRestSec: 90,
          sets: [
            makeSet(1, null, 15, { targetRepsMin: 12, targetRepsMax: 15 }),
            makeSet(2, 0, 15, { targetRepsMin: 12, targetRepsMax: 15 }),
            makeSet(3, null, 16, { targetRepsMin: 12, targetRepsMax: 15 }),
          ],
        },
        {
          exerciseId: 'dead_bug',
          name: 'Controlled Dead Bug',
          equipment: 'bodyweight',
          defaultRestSec: 90,
          sets: [
            makeSet(1, 0, 12, { targetRepsMin: 10, targetRepsMax: 12 }),
            makeSet(2, null, 10, { targetRepsMin: 10, targetRepsMax: 12 }),
          ],
        },
      ]),
    ];

    const records = computeExercisePrRecords(workouts);
    const pushUp = records.find((r) => r.exerciseId === 'push_up')!;
    const deadBug = records.find((r) => r.exerciseId === 'dead_bug')!;

    // Push-up: all sets >= 15 reps -> ready_to_progress with rep/tempo cue, null weight target
    expect(pushUp.bestWeightKg).toBe(0);
    expect(pushUp.bestWeightReps).toBe(16);
    expect(pushUp.bestEstOneRmKg).toBe(0);
    expect(pushUp.bestSetVolumeKg).toBe(0);
    expect(pushUp.incrementKg).toBe(0);
    expect(pushUp.progressionStatus).toBe('ready_to_progress');
    expect(pushUp.nextTargetWeightKg).toBeNull();
    expect(Number.isNaN(pushUp.bestWeightKg)).toBe(false);
    expect(Number.isNaN(pushUp.bestEstOneRmKg)).toBe(false);
    expect(pushUp.progressionCue).not.toMatch(/NaN|\bkg\b/i);
    expect(pushUp.progressionCue).toMatch(/reps/i);

    // Dead bug: 2nd set below targetRepsMax -> build_reps with rep cue, null weight target
    expect(deadBug.bestWeightKg).toBe(0);
    expect(deadBug.bestWeightReps).toBe(12);
    expect(deadBug.bestEstOneRmKg).toBe(0);
    expect(deadBug.incrementKg).toBe(0);
    expect(deadBug.progressionStatus).toBe('build_reps');
    expect(deadBug.nextTargetWeightKg).toBeNull();
    expect(deadBug.progressionCue).not.toMatch(/NaN|\bkg\b/i);
    expect(deadBug.progressionCue).toContain('2×12 clean reps');
  });

  it('strictly excludes sessions on or after beforeDate in getExerciseProgressionHint', () => {
    const workouts: WorkoutSession[] = [
      makeWorkout('2026-12-01', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 60, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(2, 60, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(3, 60, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
          ],
        },
      ]),
      makeWorkout('2026-12-08', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 62.5, 8, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(2, 62.5, 8, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(3, 62.5, 8, { targetRepsMin: 8, targetRepsMax: 10 }),
          ],
        },
      ]),
      makeWorkout('2026-12-15', [
        {
          exerciseId: 'barbell_bench_press',
          name: 'Barbell Bench Press',
          equipment: 'barbell',
          defaultRestSec: 120,
          sets: [
            makeSet(1, 90, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(2, 90, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
            makeSet(3, 90, 10, { targetRepsMin: 8, targetRepsMax: 10 }),
          ],
        },
      ]),
    ];

    // Before earliest session -> null
    expect(
      getExerciseProgressionHint('barbell_bench_press', '2026-12-01', workouts),
    ).toBeNull();

    // On 2026-12-08 -> strictly sees ONLY 2026-12-01 (60 kg × 10 all sets -> ready to progress to 62.5 kg)
    // Must NOT include 2026-12-08 (62.5 kg) or 2026-12-15 (90 kg)
    const hintOnDec08 = getExerciseProgressionHint(
      'barbell_bench_press',
      '2026-12-08',
      workouts,
    );
    expect(hintOnDec08).not.toBeNull();
    expect(hintOnDec08?.bestWeightKg).toBe(60);
    expect(hintOnDec08?.bestWeightReps).toBe(10);
    expect(hintOnDec08?.bestEstOneRmKg).toBe(80);
    expect(hintOnDec08?.progressionStatus).toBe('ready_to_progress');
    expect(hintOnDec08?.nextTargetWeightKg).toBe(62.5);

    // On 2026-12-15 -> strictly sees 2026-12-01 and 2026-12-08 (latest 62.5 kg × 8 -> build_reps at 62.5 kg)
    // Must NOT include 2026-12-15 (90 kg)
    const hintOnDec15 = getExerciseProgressionHint(
      'barbell_bench_press',
      '2026-12-15',
      workouts,
    );
    expect(hintOnDec15).not.toBeNull();
    expect(hintOnDec15?.bestWeightKg).toBe(62.5);
    expect(hintOnDec15?.bestWeightReps).toBe(8);
    expect(hintOnDec15?.progressionStatus).toBe('build_reps');
    expect(hintOnDec15?.nextTargetWeightKg).toBe(62.5);

    // Unknown exercise returns null
    expect(
      getExerciseProgressionHint('nonexistent_lift', '2026-12-20', workouts),
    ).toBeNull();
  });
});
