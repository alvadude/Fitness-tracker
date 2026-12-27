import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../domain/seed';
import type {
  FitnessAppState,
  FitnessBackupPayload,
  WorkoutFocusSubtype,
  WorkoutPreset,
  WorkoutPresetCategory,
  WorkoutSession,
} from '../domain/types';
import {
  DEFAULT_WORKOUT_PRESETS,
  WORKOUT_FOCUS_SUBTYPES,
  WORKOUT_PRESET_CATEGORIES,
  convertPresetToExercises,
  createWorkoutSessionFromPreset,
  getEffectiveWorkoutPresets,
  slugifyExerciseId,
} from '../domain/workoutPresets';
import { IndexedDbRepository } from '../services/storage/indexedDbRepository';
import { validateBackupPayload } from '../services/storage/repository';
import {
  isUnmodifiedInitialState,
  mergeCloudAndLocalBackup,
} from '../services/sync/cloudSyncService';

function makeBackupFromState(state: FitnessAppState): FitnessBackupPayload {
  return {
    schemaVersion: 1,
    exportedAt: '2026-12-01T10:00:00.000Z',
    ...(state.seedRemoved ? { seedRemoved: true } : {}),
    profile: state.profile,
    targets: state.targets,
    presets: state.presets,
    meals: state.meals,
    workouts: state.workouts,
    weighIns: state.weighIns,
    settings: state.settings,
    ...(state.weeklyPlan ? { weeklyPlan: state.weeklyPlan } : {}),
    ...(state.workoutPresets !== undefined
      ? { workoutPresets: state.workoutPresets }
      : {}),
    ...(state.dailyMetrics ? { dailyMetrics: state.dailyMetrics } : {}),
  };
}

function makeCustomPreset(
  overrides: Partial<WorkoutPreset> = {},
): WorkoutPreset {
  return {
    id: 'custom-preset-upper-push',
    name: 'Custom Upper Push',
    category: 'upper_body',
    focus: 'muscle_building',
    description: 'Chest and shoulder focus with dumbbells.',
    estimatedDurationMin: 45,
    isBuiltIn: false,
    updatedAt: '2026-12-01T08:00:00.000Z',
    exercises: [
      {
        exerciseId: 'incline_db_press',
        name: 'Incline Dumbbell Press',
        equipment: 'dumbbell',
        sets: 4,
        targetRepsMin: 8,
        targetRepsMax: 12,
        defaultRestSec: 90,
        notes: 'Control the lowering phase.',
      },
      {
        exerciseId: 'barbell_overhead_press',
        name: 'Barbell Overhead Press',
        equipment: 'barbell',
        sets: 3,
        targetRepsMin: 6,
        targetRepsMax: 8,
        defaultRestSec: 120,
      },
    ],
    ...overrides,
  };
}

describe('workout presets domain', () => {
  it('defines the 3 exact workout preset categories', () => {
    expect(WORKOUT_PRESET_CATEGORIES.map((c) => c.id)).toEqual([
      'upper_body',
      'lower_body',
      'accessories',
    ]);
    for (const category of WORKOUT_PRESET_CATEGORIES) {
      expect(category.label.trim().length).toBeGreaterThan(0);
      expect(category.shortLabel.trim().length).toBeGreaterThan(0);
      expect(category.description.trim().length).toBeGreaterThan(0);
    }
  });

  it('defines muscle_building, functional, and the 3 suggested focus subtypes', () => {
    expect(WORKOUT_FOCUS_SUBTYPES.map((f) => f.id)).toEqual([
      'muscle_building',
      'functional',
      'strength_power',
      'endurance_conditioning',
      'mobility_recovery',
    ]);

    const byId = new Map(WORKOUT_FOCUS_SUBTYPES.map((f) => [f.id, f]));
    expect(byId.get('muscle_building')?.isSuggested).toBeFalsy();
    expect(byId.get('functional')?.isSuggested).toBeFalsy();
    expect(byId.get('strength_power')?.isSuggested).toBe(true);
    expect(byId.get('endurance_conditioning')?.isSuggested).toBe(true);
    expect(byId.get('mobility_recovery')?.isSuggested).toBe(true);
  });

  it('covers every category × focus combination across 15 valid built-in presets', () => {
    expect(DEFAULT_WORKOUT_PRESETS).toHaveLength(
      WORKOUT_PRESET_CATEGORIES.length * WORKOUT_FOCUS_SUBTYPES.length,
    );
    expect(DEFAULT_WORKOUT_PRESETS).toHaveLength(15);

    const seenIds = new Set<string>();
    const seenPairs = new Set<string>();
    const validRest = new Set([90, 120, 180]);
    const validEquipment = new Set(['barbell', 'dumbbell', 'bodyweight']);

    for (const preset of DEFAULT_WORKOUT_PRESETS) {
      expect(preset.id.trim().length).toBeGreaterThan(0);
      expect(seenIds.has(preset.id)).toBe(false);
      seenIds.add(preset.id);

      const pairKey = `${preset.category}::${preset.focus}`;
      expect(seenPairs.has(pairKey)).toBe(false);
      seenPairs.add(pairKey);

      expect(preset.isBuiltIn).toBe(true);
      expect(preset.name.trim().length).toBeGreaterThan(0);
      expect(preset.estimatedDurationMin).toBeGreaterThan(0);
      expect(preset.exercises.length).toBeGreaterThan(0);

      for (const ex of preset.exercises) {
        expect(ex.exerciseId.trim().length).toBeGreaterThan(0);
        expect(ex.name.trim().length).toBeGreaterThan(0);
        expect(validEquipment.has(ex.equipment)).toBe(true);
        expect(ex.sets).toBeGreaterThanOrEqual(1);
        expect(Number.isInteger(ex.sets)).toBe(true);
        expect(ex.targetRepsMin).toBeGreaterThan(0);
        expect(ex.targetRepsMax).toBeGreaterThanOrEqual(ex.targetRepsMin);
        expect(validRest.has(ex.defaultRestSec)).toBe(true);
      }
    }

    for (const category of WORKOUT_PRESET_CATEGORIES) {
      for (const focus of WORKOUT_FOCUS_SUBTYPES) {
        expect(seenPairs.has(`${category.id}::${focus.id}`)).toBe(true);
      }
    }
  });

  it('returns cloned defaults or saved presets via getEffectiveWorkoutPresets', () => {
    const defaults = getEffectiveWorkoutPresets(undefined);
    expect(defaults).toHaveLength(15);
    defaults[0].name = 'Mutated Name';
    defaults[0].exercises[0].sets = 99;
    expect(DEFAULT_WORKOUT_PRESETS[0].name).not.toBe('Mutated Name');
    expect(DEFAULT_WORKOUT_PRESETS[0].exercises[0].sets).not.toBe(99);

    const custom = [makeCustomPreset()];
    const effective = getEffectiveWorkoutPresets(custom);
    expect(effective).toHaveLength(1);
    expect(effective[0].id).toBe(custom[0].id);
    effective[0].exercises[0].name = 'Changed';
    expect(custom[0].exercises[0].name).toBe('Incline Dumbbell Press');
  });

  it('slugifies exercise names cleanly with a safe fallback', () => {
    expect(slugifyExerciseId('  Barbell Bench Press! ')).toBe(
      'barbell_bench_press',
    );
    expect(slugifyExerciseId('90/90 Hip Mobility Switch')).toBe(
      '90_90_hip_mobility_switch',
    );
    expect(slugifyExerciseId('   ---   ')).toBe('custom_exercise');
  });

  it('creates a workout session from a preset while preserving existing cardio and sleep', () => {
    const existingSession: WorkoutSession = {
      id: 'existing-workout-2026-12-05',
      date: '2026-12-05',
      dayType: 'workday_recovery',
      title: 'Old Session',
      exercises: [],
      cardio: [
        {
          id: 'cardio-1',
          mode: 'incline_walk',
          durationMin: 25,
          inclinePct: 8,
          speedKph: 5.0,
          bodyWeightKgUsed: 82,
          estimatedCaloriesBurned: 210,
          notes: 'Morning walk',
        },
      ],
      completed: true,
      completionStatus: 'completed',
      sleepHours: 7.5,
      notes: 'Previous note',
    };

    const upperPreset = makeCustomPreset({
      id: 'custom-upper-1',
      name: 'Upper Push Power',
      category: 'upper_body',
      focus: 'strength_power',
      description: '  Heavy upper session  ',
      exercises: [
        {
          exerciseId: '',
          name: 'Weighted Dip',
          equipment: 'bodyweight',
          sets: 3,
          targetRepsMin: 6,
          targetRepsMax: 8,
          defaultRestSec: 180,
          notes: '  Full lockout  ',
        },
      ],
    });

    const session = createWorkoutSessionFromPreset(
      upperPreset,
      '2026-12-05',
      existingSession,
    );

    expect(session.id).toBe('existing-workout-2026-12-05');
    expect(session.date).toBe('2026-12-05');
    expect(session.dayType).toBe('offday_sun_upper');
    expect(session.title).toBe('Upper Push Power');
    expect(session.presetId).toBe('custom-upper-1');
    expect(session.presetCategory).toBe('upper_body');
    expect(session.presetFocus).toBe('strength_power');
    expect(session.completed).toBe(false);
    expect(session.completionStatus).toBe('not_completed');
    expect(session.sleepHours).toBe(7.5);
    expect(session.notes).toBe('Heavy upper session');

    // Cardio preserved and cloned
    expect(session.cardio).toEqual(existingSession.cardio);
    session.cardio[0].durationMin = 99;
    expect(existingSession.cardio[0].durationMin).toBe(25);

    // Exercises mapped cleanly with empty sets
    expect(session.exercises).toHaveLength(1);
    expect(session.exercises[0]).toEqual({
      exerciseId: 'weighted_dip',
      name: 'Weighted Dip',
      equipment: 'bodyweight',
      defaultRestSec: 180,
      notes: 'Full lockout',
      sets: [
        {
          setNumber: 1,
          targetRepsMin: 6,
          targetRepsMax: 8,
          weightKg: null,
          reps: null,
          completed: false,
        },
        {
          setNumber: 2,
          targetRepsMin: 6,
          targetRepsMax: 8,
          weightKg: null,
          reps: null,
          completed: false,
        },
        {
          setNumber: 3,
          targetRepsMin: 6,
          targetRepsMax: 8,
          weightKg: null,
          reps: null,
          completed: false,
        },
      ],
    });
  });

  it('maps category to the appropriate dayType and generates an id when no existing session is passed', () => {
    const cases: Array<{
      category: WorkoutPresetCategory;
      expectedDayType: WorkoutSession['dayType'];
    }> = [
      { category: 'upper_body', expectedDayType: 'offday_sun_upper' },
      { category: 'lower_body', expectedDayType: 'offday_sat_lower' },
      { category: 'accessories', expectedDayType: 'offday_mon_full' },
    ];

    for (const { category, expectedDayType } of cases) {
      const preset = DEFAULT_WORKOUT_PRESETS.find(
        (p) => p.category === category,
      )!;
      const session = createWorkoutSessionFromPreset(preset, '2026-12-06');

      expect(session.id).toBe('workout-2026-12-06');
      expect(session.dayType).toBe(expectedDayType);
      expect(session.presetId).toBe(preset.id);
      expect(session.presetCategory).toBe(category);
      expect(session.presetFocus).toBe(preset.focus);
      expect(session.cardio).toEqual([]);
      expect(session.sleepHours).toBeUndefined();
      expect(session.exercises).toEqual(convertPresetToExercises(preset));
    }
  });
});

describe('workout presets persistence, backup validation, and cloud sync merge', () => {
  it('round-trips custom & edited presets and session preset metadata through IndexedDbRepository backup APIs', async () => {
    const repoKey = `test_workout_presets_roundtrip_${Date.now()}`;
    const repo = new IndexedDbRepository({ localStorageKey: repoKey });
    await repo.initializeIfNeeded();

    const editedBuiltIn: WorkoutPreset = {
      ...DEFAULT_WORKOUT_PRESETS[0],
      name: 'Upper Body Hypertrophy (Edited)',
      estimatedDurationMin: 55,
      updatedAt: '2026-12-02T09:30:00.000Z',
    };
    const customPreset = makeCustomPreset({
      id: 'custom-accessories-core',
      name: 'Express Core Finisher',
      category: 'accessories',
      focus: 'endurance_conditioning',
      updatedAt: '2026-12-02T09:35:00.000Z',
    });

    await repo.saveWorkoutPresets([editedBuiltIn, customPreset]);

    const presetSession = createWorkoutSessionFromPreset(
      customPreset,
      '2026-12-02',
    );
    await repo.upsertWorkout(presetSession);

    const stateAfterSave = await repo.getState();
    expect(stateAfterSave.workoutPresets).toHaveLength(2);
    expect(stateAfterSave.workoutPresets?.[0].name).toBe(
      'Upper Body Hypertrophy (Edited)',
    );
    expect(stateAfterSave.workoutPresets?.[1].id).toBe(
      'custom-accessories-core',
    );

    const exported = await repo.exportBackup();
    const validated = validateBackupPayload(
      JSON.parse(JSON.stringify(exported)),
    );
    expect(validated.workoutPresets).toEqual([editedBuiltIn, customPreset]);

    const exportedWorkout = validated.workouts.find(
      (w) => w.id === presetSession.id,
    );
    expect(exportedWorkout?.presetId).toBe('custom-accessories-core');
    expect(exportedWorkout?.presetCategory).toBe('accessories');
    expect(exportedWorkout?.presetFocus).toBe('endurance_conditioning');

    // Import into a brand new repository instance and verify full fidelity
    const restoreRepo = new IndexedDbRepository({
      localStorageKey: `${repoKey}_restored`,
    });
    const restoredState = await restoreRepo.importBackup(exported);

    expect(restoredState.workoutPresets).toEqual([editedBuiltIn, customPreset]);
    const restoredWorkout = restoredState.workouts.find(
      (w) => w.id === presetSession.id,
    );
    expect(restoredWorkout?.presetId).toBe('custom-accessories-core');
    expect(restoredWorkout?.presetCategory).toBe('accessories');
    expect(restoredWorkout?.presetFocus).toBe('endurance_conditioning');
    expect(restoredWorkout?.exercises).toHaveLength(
      customPreset.exercises.length,
    );
  });

  it('rejects malformed workoutPresets in validateBackupPayload', () => {
    const baseState = createInitialSeedState();
    const validBackup = makeBackupFromState(baseState);

    expect(() =>
      validateBackupPayload({
        ...validBackup,
        workoutPresets: 'not-an-array',
      }),
    ).toThrow(/workoutPresets/i);

    expect(() =>
      validateBackupPayload({
        ...validBackup,
        workoutPresets: [
          {
            ...makeCustomPreset(),
            category: 'invalid_category',
          },
        ],
      }),
    ).toThrow(/category/i);

    expect(() =>
      validateBackupPayload({
        ...validBackup,
        workoutPresets: [
          {
            ...makeCustomPreset(),
            focus: 'invalid_focus' as WorkoutFocusSubtype,
          },
        ],
      }),
    ).toThrow(/focus/i);

    expect(() =>
      validateBackupPayload({
        ...validBackup,
        workoutPresets: [
          {
            ...makeCustomPreset(),
            exercises: null,
          },
        ],
      }),
    ).toThrow(/exercises/i);
  });

  it('merges custom and concurrently edited workoutPresets cleanly across devices in mergeCloudAndLocalBackup', () => {
    const baseLocal = createInitialSeedState();
    const baseCloud = createInitialSeedState();

    const sharedPresetLocalNewer = makeCustomPreset({
      id: 'shared-preset-local-wins',
      name: 'Shared Upper (Local Newer)',
      updatedAt: '2026-12-03T12:00:00.000Z',
    });
    const sharedPresetCloudOlder = makeCustomPreset({
      id: 'shared-preset-local-wins',
      name: 'Shared Upper (Cloud Older)',
      updatedAt: '2026-12-03T10:00:00.000Z',
    });

    const sharedPresetLocalOlder = makeCustomPreset({
      id: 'shared-preset-cloud-wins',
      name: 'Shared Lower (Local Older)',
      category: 'lower_body',
      focus: 'functional',
      updatedAt: '2026-12-03T09:00:00.000Z',
    });
    const sharedPresetCloudNewer = makeCustomPreset({
      id: 'shared-preset-cloud-wins',
      name: 'Shared Lower (Cloud Newer)',
      category: 'lower_body',
      focus: 'functional',
      updatedAt: '2026-12-03T14:00:00.000Z',
    });

    const localOnlyPreset = makeCustomPreset({
      id: 'local-only-accessories',
      name: 'Phone Custom Arms',
      category: 'accessories',
      focus: 'muscle_building',
      updatedAt: '2026-12-03T11:00:00.000Z',
    });
    const cloudOnlyPreset = makeCustomPreset({
      id: 'cloud-only-mobility',
      name: 'Desktop Custom Mobility',
      category: 'lower_body',
      focus: 'mobility_recovery',
      updatedAt: '2026-12-03T11:30:00.000Z',
    });

    const localState: FitnessAppState = {
      ...baseLocal,
      stateRevision: 4,
      lastModifiedAt: '2026-12-03T12:00:00.000Z',
      workoutPresets: [
        sharedPresetLocalNewer,
        sharedPresetLocalOlder,
        localOnlyPreset,
      ],
    };

    const cloudBackup = makeBackupFromState({
      ...baseCloud,
      workoutPresets: [
        sharedPresetCloudOlder,
        sharedPresetCloudNewer,
        cloudOnlyPreset,
      ],
    });

    expect(isUnmodifiedInitialState(localState)).toBe(false);

    // Concurrent offline edits (lastSyncedRevision = 2, localRev = 4, cloudRev = 5)
    const merged = mergeCloudAndLocalBackup(
      localState,
      cloudBackup,
      5,
      '2026-12-03T14:00:00.000Z',
      2,
    );

    expect(merged.localChanged).toBe(true);
    expect(merged.needsPush).toBe(true);
    expect(merged.targetRevision).toBe(6);

    const presetsById = new Map(
      (merged.nextState.workoutPresets ?? []).map((p) => [p.id, p]),
    );
    expect(presetsById.size).toBe(4);
    expect(presetsById.get('local-only-accessories')?.name).toBe(
      'Phone Custom Arms',
    );
    expect(presetsById.get('cloud-only-mobility')?.name).toBe(
      'Desktop Custom Mobility',
    );
    expect(presetsById.get('shared-preset-local-wins')?.name).toBe(
      'Shared Upper (Local Newer)',
    );
    expect(presetsById.get('shared-preset-cloud-wins')?.name).toBe(
      'Shared Lower (Cloud Newer)',
    );
  });

  it('preserves workoutPresets when only one device has customized them', () => {
    const localOnlyCustom = makeCustomPreset({
      id: 'only-on-local',
      name: 'Local Only Preset',
    });
    const localState: FitnessAppState = {
      ...createInitialSeedState(),
      stateRevision: 3,
      lastModifiedAt: '2026-12-04T10:00:00.000Z',
      workoutPresets: [localOnlyCustom],
    };
    const cloudBackupWithoutPresets = makeBackupFromState(
      createInitialSeedState(),
    );

    const mergedLocalOnly = mergeCloudAndLocalBackup(
      localState,
      cloudBackupWithoutPresets,
      4,
      '2026-12-04T11:00:00.000Z',
      1,
    );
    expect(mergedLocalOnly.nextState.workoutPresets).toEqual([localOnlyCustom]);

    // Reverse: fresh unmodified local state adopts cloud presets cleanly
    const freshLocal: FitnessAppState = {
      ...createInitialSeedState(),
      stateRevision: 1,
    };
    const cloudOnlyCustom = makeCustomPreset({
      id: 'only-on-cloud',
      name: 'Cloud Only Preset',
    });
    const cloudBackupWithPresets = makeBackupFromState({
      ...createInitialSeedState(),
      workoutPresets: [cloudOnlyCustom],
    });

    const adopted = mergeCloudAndLocalBackup(
      freshLocal,
      cloudBackupWithPresets,
      3,
      '2026-12-04T12:00:00.000Z',
    );
    expect(adopted.localChanged).toBe(true);
    expect(adopted.needsPush).toBe(false);
    expect(adopted.nextState.workoutPresets).toEqual([cloudOnlyCustom]);
  });
});
