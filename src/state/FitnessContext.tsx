import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createWorkoutSessionFromWeeklyPlan,
  createWorkoutTemplateForDayType,
} from '../domain/defaults';
import {
  mergeImportedLogsIntoState,
  parseSeedHandoffInput,
  type MergeImportSummary,
} from '../domain/logImporter';
import { mergeHealthSyncBundleIntoState } from '../domain/miFitnessSync';
import { createInitialSeedState } from '../domain/seed';
import { formatIsoDateLocal, getDayTypeForDate } from '../domain/training';
import type {
  AppSettings,
  CardioLog,
  DailyMetrics,
  FitnessAppState,
  FoodPreset,
  HealthSyncBundle,
  HealthSyncMergeSummary,
  IsoDate,
  MacroTargets,
  MealEntry,
  UserProfile,
  WeeklyWorkoutPlan,
  WeighInEntry,
  WorkoutCompletionStatus,
  WorkoutPreset,
  WorkoutSession,
} from '../domain/types';
import {
  createWorkoutSessionFromPreset,
  getEffectiveWorkoutPresets,
  slugifyExerciseId,
} from '../domain/workoutPresets';
import {
  getFitnessRepository,
  getStoredGeminiApiKey,
  setStoredGeminiApiKey,
  type FitnessStorageAdapter,
} from '../services/storage';

function generateId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function computeCurrentWeightKg(state: FitnessAppState): number {
  const relevant = state.weighIns.filter(
    (w) => w.date >= state.profile.startDate,
  );
  if (relevant.length === 0) {
    return state.profile.startWeightKg;
  }
  const sorted = [...relevant].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt);
  });
  return sorted[sorted.length - 1].weightKg;
}

export interface FitnessContextValue {
  state: FitnessAppState;
  isLoading: boolean;
  error: string | null;
  selectedDate: IsoDate;
  setSelectedDate: (date: IsoDate) => void;
  currentWeightKg: number;
  geminiApiKey: string;
  workoutPresets: WorkoutPreset[];
  addMeal: (meal: Omit<MealEntry, 'id' | 'createdAt'>) => Promise<MealEntry>;
  updateMeal: (meal: MealEntry) => Promise<void>;
  deleteMeal: (id: string) => Promise<void>;
  addPreset: (preset: Omit<FoodPreset, 'id'>) => Promise<FoodPreset>;
  deletePreset: (id: string) => Promise<void>;
  saveWorkoutPreset: (
    preset: Omit<WorkoutPreset, 'id'> & { id?: string },
  ) => Promise<WorkoutPreset>;
  deleteWorkoutPreset: (id: string) => Promise<void>;
  resetWorkoutPresets: () => Promise<void>;
  applyPresetToDate: (
    date: IsoDate,
    presetId: string,
  ) => Promise<WorkoutSession>;
  getOrCreateWorkoutForDate: (date: IsoDate) => WorkoutSession;
  saveWorkout: (session: WorkoutSession) => Promise<void>;
  logCardioForDate: (
    date: IsoDate,
    cardio: Omit<CardioLog, 'id'>,
  ) => Promise<WorkoutSession>;
  addOrUpdateWeighIn: (
    entry: Omit<WeighInEntry, 'id' | 'createdAt'> & { id?: string },
  ) => Promise<WeighInEntry>;
  deleteWeighIn: (id: string) => Promise<void>;
  updateProfile: (profile: UserProfile) => Promise<void>;
  updateTargets: (targets: MacroTargets) => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  saveWeeklyPlan: (plan: WeeklyWorkoutPlan | undefined) => Promise<void>;
  setDailyPlanStatus: (
    date: IsoDate,
    status: WorkoutCompletionStatus,
  ) => Promise<void>;
  updateDailyMetrics: (
    date: IsoDate,
    partial: Partial<DailyMetrics>,
  ) => Promise<void>;
  saveGeminiApiKey: (key: string) => void;
  exportBackupJson: () => Promise<string>;
  importBackupJson: (jsonText: string) => Promise<void>;
  appendLogsFromImport: (rawText: string) => Promise<MergeImportSummary>;
  applyHealthSyncBundle: (
    bundle: HealthSyncBundle,
  ) => Promise<HealthSyncMergeSummary>;
  reloadFromStorage: () => Promise<void>;
  removeSeedData: () => Promise<void>;
  resetAllToSeed: () => Promise<void>;
}

const FitnessContext = createContext<FitnessContextValue | null>(null);

export interface FitnessProviderProps {
  children: ReactNode;
  repository?: FitnessStorageAdapter;
  initialDate?: IsoDate;
}

export function FitnessProvider({
  children,
  repository,
  initialDate,
}: FitnessProviderProps) {
  const repo = useMemo(
    () => repository ?? getFitnessRepository(),
    [repository],
  );
  const [state, setState] = useState<FitnessAppState>(() => ({
    ...createInitialSeedState(),
    initialized: false,
  }));
  const stateRef = useRef<FitnessAppState>(state);
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const hydratedRepoRef = useRef<FitnessStorageAdapter | null>(null);
  const activeRepoRef = useRef<FitnessStorageAdapter>(repo);

  const enqueueMutation = useCallback(<T,>(op: () => Promise<T>): Promise<T> => {
    const next = mutationQueueRef.current.then(op, op);
    mutationQueueRef.current = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }, []);

  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<IsoDate>(
    () => initialDate ?? formatIsoDateLocal(new Date()),
  );
  const [geminiApiKey, setGeminiApiKey] = useState<string>(() =>
    getStoredGeminiApiKey(),
  );

  const hydrateRepo = useCallback(
    async (targetRepo: FitnessStorageAdapter): Promise<FitnessAppState> => {
      if (
        hydratedRepoRef.current === targetRepo &&
        stateRef.current.initialized
      ) {
        return stateRef.current;
      }
      const hydrated = await targetRepo.initializeIfNeeded();
      if (activeRepoRef.current === targetRepo) {
        hydratedRepoRef.current = targetRepo;
        stateRef.current = hydrated;
        setState(hydrated);
        setIsLoading(false);
        setError(null);
      }
      return hydrated;
    },
    [],
  );

  useEffect(() => {
    let active = true;
    activeRepoRef.current = repo;
    if (hydratedRepoRef.current !== repo) {
      hydratedRepoRef.current = null;
      stateRef.current = { ...stateRef.current, initialized: false };
      setIsLoading(true);
      setError(null);
    }

    void enqueueMutation(async () => {
      if (activeRepoRef.current !== repo) {
        return;
      }
      try {
        const hydrated = await hydrateRepo(repo);
        if (!active || activeRepoRef.current !== repo) {
          return;
        }
        stateRef.current = hydrated;
        setState(hydrated);
        setIsLoading(false);
        setError(null);
      } catch (err: unknown) {
        if (!active || activeRepoRef.current !== repo) {
          return;
        }
        setError(
          err instanceof Error ? err.message : 'Failed to initialize storage.',
        );
        setIsLoading(false);
      }
    });

    return () => {
      active = false;
    };
  }, [enqueueMutation, hydrateRepo, repo]);

  const currentWeightKg = useMemo(() => computeCurrentWeightKg(state), [state]);
  const workoutPresets = useMemo(
    () => getEffectiveWorkoutPresets(state.workoutPresets),
    [state.workoutPresets],
  );

  const addMeal = useCallback(
    (mealInput: Omit<MealEntry, 'id' | 'createdAt'>) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const meal: MealEntry = {
          ...mealInput,
          id: generateId('meal'),
          createdAt: new Date().toISOString(),
        };
        await repo.upsertMeal(meal);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          meals: [...current.meals, meal],
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return meal;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const updateMeal = useCallback(
    (meal: MealEntry) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.upsertMeal(meal);
        const exists = current.meals.some((m) => m.id === meal.id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          meals: exists
            ? current.meals.map((m) => (m.id === meal.id ? meal : m))
            : [...current.meals, meal],
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const deleteMeal = useCallback(
    (id: string) => {
      if (activeRepoRef.current === repo && stateRef.current.initialized) {
        const optimistic: FitnessAppState = {
          ...stateRef.current,
          meals: stateRef.current.meals.filter((m) => m.id !== id),
        };
        stateRef.current = optimistic;
        setState(optimistic);
      }
      return enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.deleteMeal(id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          meals: current.meals.filter((m) => m.id !== id),
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      });
    },
    [enqueueMutation, hydrateRepo, repo],
  );

  const addPreset = useCallback(
    (presetInput: Omit<FoodPreset, 'id'>) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const preset: FoodPreset = {
          ...presetInput,
          id: generateId('preset'),
        };
        const nextPresets = [...current.presets, preset];
        await repo.savePresets(nextPresets);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          presets: nextPresets,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return preset;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const deletePreset = useCallback(
    (id: string) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const nextPresets = current.presets.filter((p) => p.id !== id);
        await repo.savePresets(nextPresets);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          presets: nextPresets,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const saveWorkoutPreset = useCallback(
    (presetInput: Omit<WorkoutPreset, 'id'> & { id?: string }) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const basePresets = getEffectiveWorkoutPresets(current.workoutPresets);
        const nowIso = new Date().toISOString();
        const normalizedExercises = presetInput.exercises.map((ex) => ({
          ...ex,
          exerciseId: ex.exerciseId.trim() || slugifyExerciseId(ex.name),
        }));
        const presetId = presetInput.id?.trim() || generateId('wpreset');
        const existingIdx = basePresets.findIndex((p) => p.id === presetId);
        const savedPreset: WorkoutPreset = {
          ...presetInput,
          id: presetId,
          exercises: normalizedExercises,
          isBuiltIn:
            existingIdx >= 0
              ? basePresets[existingIdx].isBuiltIn
              : presetInput.isBuiltIn ?? false,
          updatedAt: nowIso,
        };
        const nextPresets =
          existingIdx >= 0
            ? basePresets.map((p) => (p.id === presetId ? savedPreset : p))
            : [...basePresets, savedPreset];
        if (typeof repo.saveWorkoutPresets === 'function') {
          await repo.saveWorkoutPresets(nextPresets);
        }
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: nowIso,
          workoutPresets: nextPresets,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return savedPreset;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const deleteWorkoutPreset = useCallback(
    (id: string) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const basePresets = getEffectiveWorkoutPresets(current.workoutPresets);
        const nextPresets = basePresets.filter((p) => p.id !== id);
        if (typeof repo.saveWorkoutPresets === 'function') {
          await repo.saveWorkoutPresets(nextPresets);
        }
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          workoutPresets: nextPresets,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const resetWorkoutPresets = useCallback(
    () =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const defaults = getEffectiveWorkoutPresets(undefined);
        if (typeof repo.saveWorkoutPresets === 'function') {
          await repo.saveWorkoutPresets(defaults);
        }
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          workoutPresets: defaults,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const applyPresetToDate = useCallback(
    (date: IsoDate, presetId: string) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const available = getEffectiveWorkoutPresets(current.workoutPresets);
        const preset = available.find((p) => p.id === presetId);
        if (!preset) {
          throw new Error(`Workout preset "${presetId}" not found.`);
        }
        const existing = current.workouts.find((w) => w.date === date);
        const session = createWorkoutSessionFromPreset(preset, date, existing);
        await repo.upsertWorkout(session);
        const exists = current.workouts.some((w) => w.id === session.id);
        const nextWorkouts = exists
          ? current.workouts.map((w) => (w.id === session.id ? session : w))
          : [...current.workouts, session];
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          workouts: nextWorkouts,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return session;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const getOrCreateWorkoutForDate = useCallback(
    (date: IsoDate): WorkoutSession => {
      const existing = stateRef.current.workouts.find((w) => w.date === date);
      if (existing) {
        return existing;
      }
      if (stateRef.current.weeklyPlan) {
        return createWorkoutSessionFromWeeklyPlan(
          stateRef.current.weeklyPlan,
          date,
        );
      }
      const dayType = getDayTypeForDate(date);
      return createWorkoutTemplateForDayType(dayType, date, currentWeightKg);
    },
    [currentWeightKg],
  );

  const saveWorkout = useCallback(
    (session: WorkoutSession) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.upsertWorkout(session);
        const exists = current.workouts.some((w) => w.id === session.id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          workouts: exists
            ? current.workouts.map((w) => (w.id === session.id ? session : w))
            : [...current.workouts, session],
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const logCardioForDate = useCallback(
    (date: IsoDate, cardioInput: Omit<CardioLog, 'id'>) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const existing = current.workouts.find((w) => w.date === date);
        const base =
          existing ??
          (current.weeklyPlan
            ? createWorkoutSessionFromWeeklyPlan(current.weeklyPlan, date)
            : createWorkoutTemplateForDayType(
                getDayTypeForDate(date),
                date,
                computeCurrentWeightKg(current),
              ));
        const cardioEntry: CardioLog = {
          ...cardioInput,
          id: generateId('cardio'),
        };
        const updated: WorkoutSession = {
          ...base,
          cardio: [...base.cardio, cardioEntry],
        };
        await repo.upsertWorkout(updated);
        const exists = current.workouts.some((w) => w.id === updated.id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          workouts: exists
            ? current.workouts.map((w) => (w.id === updated.id ? updated : w))
            : [...current.workouts, updated],
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return updated;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const addOrUpdateWeighIn = useCallback(
    (entry: Omit<WeighInEntry, 'id' | 'createdAt'> & { id?: string }) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const existing = entry.id
          ? current.weighIns.find((w) => w.id === entry.id)
          : current.weighIns.find((w) => w.date === entry.date);
        const mergedBodyComp =
          existing?.bodyComp || entry.bodyComp
            ? { ...(existing?.bodyComp ?? {}), ...(entry.bodyComp ?? {}) }
            : undefined;
        const waistCm =
          entry.waistCm !== undefined ? entry.waistCm : existing?.waistCm;
        const hipsCm =
          entry.hipsCm !== undefined ? entry.hipsCm : existing?.hipsCm;
        const source = entry.source ?? existing?.source;
        const weighIn: WeighInEntry = {
          id: entry.id ?? existing?.id ?? generateId('weighin'),
          date: entry.date,
          weightKg: entry.weightKg,
          isFasted: entry.isFasted,
          ...(waistCm !== undefined ? { waistCm } : {}),
          ...(hipsCm !== undefined ? { hipsCm } : {}),
          ...(mergedBodyComp && Object.keys(mergedBodyComp).length > 0
            ? { bodyComp: mergedBodyComp }
            : {}),
          ...(source ? { source } : {}),
          notes: entry.notes,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
        };
        await repo.upsertWeighIn(weighIn);
        const idx = current.weighIns.findIndex((w) => w.id === weighIn.id);
        const nextWeighIns =
          idx >= 0
            ? current.weighIns.map((w) => (w.id === weighIn.id ? weighIn : w))
            : [...current.weighIns, weighIn];
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          weighIns: nextWeighIns,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
        return weighIn;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const deleteWeighIn = useCallback(
    (id: string) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.deleteWeighIn(id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          weighIns: current.weighIns.filter((w) => w.id !== id),
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const updateProfile = useCallback(
    (profile: UserProfile) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.saveProfile(profile);

        const startChanged =
          profile.startDate !== current.profile.startDate ||
          profile.startWeightKg !== current.profile.startWeightKg;
        let nextWeighIns = current.weighIns;

        if (startChanged) {
          const toDelete = current.weighIns.filter(
            (w) =>
              (w.id.startsWith('baseline-weighin-') ||
                w.id.startsWith('seed-weighin-')) &&
              (w.date < profile.startDate ||
                w.date === current.profile.startDate) &&
              w.date !== profile.startDate,
          );
          for (const oldEntry of toDelete) {
            await repo.deleteWeighIn(oldEntry.id);
          }
          const deleteIds = new Set(toDelete.map((w) => w.id));
          nextWeighIns = current.weighIns.filter((w) => !deleteIds.has(w.id));

          const existingOnStart = nextWeighIns.find(
            (w) => w.date === profile.startDate,
          );
          if (!existingOnStart) {
            const baseline: WeighInEntry = {
              id: `baseline-weighin-${profile.startDate}`,
              date: profile.startDate,
              weightKg: profile.startWeightKg,
              isFasted: true,
              notes: 'Starting baseline',
              createdAt: new Date().toISOString(),
            };
            await repo.upsertWeighIn(baseline);
            nextWeighIns = [...nextWeighIns, baseline];
          } else if (
            existingOnStart.id.startsWith('baseline-weighin-') ||
            existingOnStart.id.startsWith('seed-weighin-')
          ) {
            const updatedBaseline: WeighInEntry = {
              ...existingOnStart,
              weightKg: profile.startWeightKg,
            };
            await repo.upsertWeighIn(updatedBaseline);
            nextWeighIns = nextWeighIns.map((w) =>
              w.id === updatedBaseline.id ? updatedBaseline : w,
            );
          }
        }

        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          profile,
          weighIns: nextWeighIns,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const updateTargets = useCallback(
    (targets: MacroTargets) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        await repo.saveTargets(targets);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          targets,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const updateSettings = useCallback(
    (partial: Partial<AppSettings>) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const nextSettings: AppSettings = {
          ...current.settings,
          ...partial,
        };
        await repo.saveSettings(nextSettings);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          settings: nextSettings,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const saveWeeklyPlan = useCallback(
    (plan: WeeklyWorkoutPlan | undefined) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        if (typeof repo.saveWeeklyPlan === 'function') {
          await repo.saveWeeklyPlan(plan);
        }

        // Sync any saved future/today sessions that have no logged sets/cardio yet
        // so the active AI weekly plan immediately aligns with Daily Log without
        // overwriting real completed exercises or cardio logs.
        const todayIso = formatIsoDateLocal(new Date());
        let nextWorkouts = current.workouts;
        if (plan) {
          const syncedWorkouts: WorkoutSession[] = [];
          for (const w of current.workouts) {
            const hasLoggedWork =
              w.cardio.length > 0 ||
              w.exercises.some((ex) =>
                ex.sets.some(
                  (s) =>
                    s.completed || s.weightKg !== null || s.reps !== null,
                ),
              );
            if (w.date >= todayIso && !hasLoggedWork) {
              const aligned = createWorkoutSessionFromWeeklyPlan(plan, w.date);
              const merged: WorkoutSession = {
                ...aligned,
                id: w.id,
                sleepHours: w.sleepHours,
                completed: w.completed,
                completionStatus: w.completionStatus,
                completedAt: w.completedAt,
              };
              await repo.upsertWorkout(merged);
              syncedWorkouts.push(merged);
            } else {
              syncedWorkouts.push(w);
            }
          }
          nextWorkouts = syncedWorkouts;
        }

        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          weeklyPlan: plan,
          workouts: nextWorkouts,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const setDailyPlanStatus = useCallback(
    (date: IsoDate, status: WorkoutCompletionStatus) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);

        let nextWeeklyPlan = current.weeklyPlan;
        if (nextWeeklyPlan) {
          nextWeeklyPlan = {
            ...nextWeeklyPlan,
            dailyStatusByDate: {
              ...nextWeeklyPlan.dailyStatusByDate,
              [date]: status,
            },
          };
          if (typeof repo.saveWeeklyPlan === 'function') {
            await repo.saveWeeklyPlan(nextWeeklyPlan);
          }
        }

        const existingWorkout = current.workouts.find((w) => w.date === date);
        const baseWorkout =
          existingWorkout ??
          (nextWeeklyPlan
            ? createWorkoutSessionFromWeeklyPlan(nextWeeklyPlan, date)
            : createWorkoutTemplateForDayType(
                getDayTypeForDate(date),
                date,
                computeCurrentWeightKg(current),
              ));
        const updatedWorkout: WorkoutSession = {
          ...baseWorkout,
          completed: status === 'completed',
          completionStatus: status,
          completedAt:
            status === 'completed'
              ? baseWorkout.completedAt ?? new Date().toISOString()
              : undefined,
        };
        await repo.upsertWorkout(updatedWorkout);

        const exists = current.workouts.some((w) => w.id === updatedWorkout.id);
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          weeklyPlan: nextWeeklyPlan,
          workouts: exists
            ? current.workouts.map((w) =>
                w.id === updatedWorkout.id ? updatedWorkout : w,
              )
            : [...current.workouts, updatedWorkout],
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const saveGeminiApiKey = useCallback((key: string) => {
    setStoredGeminiApiKey(key);
    setGeminiApiKey(key.trim());
  }, []);

  const updateDailyMetrics = useCallback(
    (date: IsoDate, partial: Partial<DailyMetrics>) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const prev = current.dailyMetrics?.[date] ?? { waterMl: 0, steps: 0 };
        const nextActive =
          partial.activeCaloriesKcal !== undefined
            ? Math.max(0, Math.round(partial.activeCaloriesKcal))
            : prev.activeCaloriesKcal;
        const nextTotal =
          partial.totalCaloriesBurnedKcal !== undefined
            ? Math.max(0, Math.round(partial.totalCaloriesBurnedKcal))
            : prev.totalCaloriesBurnedKcal;
        const nextEntry: DailyMetrics = {
          waterMl: Math.max(0, Math.round(partial.waterMl ?? prev.waterMl)),
          steps: Math.max(0, Math.round(partial.steps ?? prev.steps)),
          ...(nextActive !== undefined && nextActive > 0
            ? { activeCaloriesKcal: nextActive }
            : {}),
          ...(nextTotal !== undefined && nextTotal > 0
            ? { totalCaloriesBurnedKcal: nextTotal }
            : {}),
        };
        const nextMetrics = {
          ...(current.dailyMetrics ?? {}),
          [date]: nextEntry,
        };
        if (typeof repo.saveDailyMetrics === 'function') {
          await repo.saveDailyMetrics(nextMetrics);
        }
        const nextState: FitnessAppState = {
          ...current,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          dailyMetrics: nextMetrics,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const exportBackupJson = useCallback(
    () =>
      enqueueMutation(async () => {
        await hydrateRepo(repo);
        const payload = await repo.exportBackup();
        return JSON.stringify(payload, null, 2);
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const importBackupJson = useCallback(
    (jsonText: string) =>
      enqueueMutation(async () => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(jsonText);
        } catch {
          throw new Error('Invalid JSON file. Could not parse backup.');
        }
        if (
          hydratedRepoRef.current !== repo ||
          !stateRef.current.initialized
        ) {
          try {
            await hydrateRepo(repo);
          } catch {
            // Allow backup import to recover even if initial storage hydration fails.
          }
        }
        const restored = await repo.importBackup(parsed);
        const normalized: FitnessAppState = {
          ...restored,
          initialized: true,
        };
        if (activeRepoRef.current === repo) {
          hydratedRepoRef.current = repo;
          stateRef.current = normalized;
          setState(normalized);
          setIsLoading(false);
          setError(null);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const appendLogsFromImport = useCallback(
    (rawText: string) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const bodyWeightKg = computeCurrentWeightKg(current);
        const parsed = parseSeedHandoffInput(rawText, bodyWeightKg);
        const summary = mergeImportedLogsIntoState(current, parsed);

        const existingMealIds = new Set(current.meals.map((m) => m.id));
        const existingWorkoutIds = new Set(current.workouts.map((w) => w.id));
        const existingWeighInIds = new Set(current.weighIns.map((w) => w.id));

        for (const meal of summary.nextState.meals) {
          if (!existingMealIds.has(meal.id)) {
            await repo.upsertMeal(meal);
          }
        }
        for (const workout of summary.nextState.workouts) {
          if (!existingWorkoutIds.has(workout.id)) {
            await repo.upsertWorkout(workout);
          }
        }
        for (const weighIn of summary.nextState.weighIns) {
          if (!existingWeighInIds.has(weighIn.id)) {
            await repo.upsertWeighIn(weighIn);
          }
        }

        if (activeRepoRef.current === repo) {
          const bumped: FitnessAppState = {
            ...summary.nextState,
            stateRevision: (current.stateRevision ?? 0) + 1,
            lastModifiedAt: new Date().toISOString(),
          };
          stateRef.current = bumped;
          setState(bumped);
        }
        return summary;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const applyHealthSyncBundle = useCallback(
    (bundle: HealthSyncBundle) =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        const merged = mergeHealthSyncBundleIntoState(current, bundle);

        if (merged.metricsChanged && typeof repo.saveDailyMetrics === 'function') {
          await repo.saveDailyMetrics(merged.nextState.dailyMetrics ?? {});
        }
        for (const workout of merged.changedWorkouts) {
          await repo.upsertWorkout(workout);
        }
        for (const weighIn of merged.changedWeighIns) {
          await repo.upsertWeighIn(weighIn);
        }

        if (activeRepoRef.current === repo && merged.nextState !== current) {
          stateRef.current = merged.nextState;
          setState(merged.nextState);
        }
        return merged.summary;
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const reloadFromStorage = useCallback(
    () =>
      enqueueMutation(async () => {
        const fresh = await repo.getState();
        if (activeRepoRef.current === repo) {
          hydratedRepoRef.current = repo;
          stateRef.current = fresh;
          setState(fresh);
          setIsLoading(false);
          setError(null);
        }
      }),
    [enqueueMutation, repo],
  );

  const removeSeedData = useCallback(
    () =>
      enqueueMutation(async () => {
        const current = await hydrateRepo(repo);
        if (typeof repo.removeSeedData === 'function') {
          const cleaned = await repo.removeSeedData();
          if (activeRepoRef.current === repo) {
            hydratedRepoRef.current = repo;
            stateRef.current = cleaned;
            setState(cleaned);
            setIsLoading(false);
            setError(null);
          }
          return;
        }

        for (const m of current.meals) {
          if (m.source === 'seed' || m.id.startsWith('seed-')) {
            await repo.deleteMeal(m.id);
          }
        }
        for (const w of current.weighIns) {
          if (w.id.startsWith('seed-')) {
            await repo.deleteWeighIn(w.id);
          }
        }
        const filteredMeals = current.meals.filter(
          (m) => m.source !== 'seed' && !m.id.startsWith('seed-'),
        );
        const filteredWorkouts = current.workouts.filter(
          (w) => !w.id.startsWith('seed-'),
        );
        const filteredWeighIns = current.weighIns.filter(
          (w) => !w.id.startsWith('seed-'),
        );
        const hasCycleWeighIn = filteredWeighIns.some(
          (w) => w.date >= current.profile.startDate,
        );
        let nextWeighIns = filteredWeighIns;
        if (!hasCycleWeighIn) {
          const baseline: WeighInEntry = {
            id: `baseline-weighin-${current.profile.startDate}`,
            date: current.profile.startDate,
            weightKg: current.profile.startWeightKg,
            isFasted: true,
            notes: 'Starting baseline',
            createdAt: new Date().toISOString(),
          };
          await repo.upsertWeighIn(baseline);
          nextWeighIns = [...filteredWeighIns, baseline];
        }
        const nextState: FitnessAppState = {
          ...current,
          seedRemoved: true,
          stateRevision: (current.stateRevision ?? 0) + 1,
          lastModifiedAt: new Date().toISOString(),
          meals: filteredMeals,
          workouts: filteredWorkouts,
          weighIns: nextWeighIns,
        };
        if (activeRepoRef.current === repo) {
          stateRef.current = nextState;
          setState(nextState);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const resetAllToSeed = useCallback(
    () =>
      enqueueMutation(async () => {
        if (
          hydratedRepoRef.current !== repo ||
          !stateRef.current.initialized
        ) {
          try {
            await hydrateRepo(repo);
          } catch {
            // Allow reset to recover even if initial storage hydration fails.
          }
        }
        const seed = await repo.resetToSeed();
        const normalized: FitnessAppState = {
          ...seed,
          initialized: true,
        };
        if (activeRepoRef.current === repo) {
          hydratedRepoRef.current = repo;
          stateRef.current = normalized;
          setState(normalized);
          setIsLoading(false);
          setError(null);
        }
      }),
    [enqueueMutation, hydrateRepo, repo],
  );

  const value = useMemo<FitnessContextValue>(
    () => ({
      state,
      isLoading,
      error,
      selectedDate,
      setSelectedDate,
      currentWeightKg,
      geminiApiKey,
      workoutPresets,
      addMeal,
      updateMeal,
      deleteMeal,
      addPreset,
      deletePreset,
      saveWorkoutPreset,
      deleteWorkoutPreset,
      resetWorkoutPresets,
      applyPresetToDate,
      getOrCreateWorkoutForDate,
      saveWorkout,
      logCardioForDate,
      addOrUpdateWeighIn,
      deleteWeighIn,
      updateProfile,
      updateTargets,
      updateSettings,
      saveWeeklyPlan,
      setDailyPlanStatus,
      updateDailyMetrics,
      saveGeminiApiKey,
      exportBackupJson,
      importBackupJson,
      appendLogsFromImport,
      applyHealthSyncBundle,
      reloadFromStorage,
      removeSeedData,
      resetAllToSeed,
    }),
    [
      state,
      isLoading,
      error,
      selectedDate,
      currentWeightKg,
      geminiApiKey,
      workoutPresets,
      addMeal,
      updateMeal,
      deleteMeal,
      addPreset,
      deletePreset,
      saveWorkoutPreset,
      deleteWorkoutPreset,
      resetWorkoutPresets,
      applyPresetToDate,
      getOrCreateWorkoutForDate,
      saveWorkout,
      logCardioForDate,
      addOrUpdateWeighIn,
      deleteWeighIn,
      updateProfile,
      updateTargets,
      updateSettings,
      saveWeeklyPlan,
      setDailyPlanStatus,
      updateDailyMetrics,
      saveGeminiApiKey,
      exportBackupJson,
      importBackupJson,
      appendLogsFromImport,
      applyHealthSyncBundle,
      reloadFromStorage,
      removeSeedData,
      resetAllToSeed,
    ],
  );

  return (
    <FitnessContext.Provider value={value}>{children}</FitnessContext.Provider>
  );
}

export function useFitness(): FitnessContextValue {
  const ctx = useContext(FitnessContext);
  if (!ctx) {
    throw new Error('useFitness must be used within a FitnessProvider.');
  }
  return ctx;
}
