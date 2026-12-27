import {
  CURRENT_SEED_REVISION,
  createInitialSeedState,
  mergeSeedEntriesIntoState,
} from '../../domain/seed';
import type {
  AppSettings,
  DailyMetrics,
  FitnessAppState,
  FitnessBackupPayload,
  FoodPreset,
  MacroTargets,
  MealEntry,
  UserProfile,
  WeeklyWorkoutPlan,
  WeighInEntry,
  WorkoutPreset,
  WorkoutSession,
} from '../../domain/types';
import {
  validateBackupPayload,
  type FitnessStorageAdapter,
} from './repository';

export interface IndexedDbRepositoryOptions {
  dbName?: string;
  storeName?: string;
  recordKey?: string;
  localStorageKey?: string;
  initialStateFactory?: () => FitnessAppState;
  enableSeedMigration?: boolean;
}

const DEFAULT_DB_NAME = 'fitness_tracker_db';
const DEFAULT_STORE_NAME = 'app_state';
const DEFAULT_RECORD_KEY = 'root';
const DEFAULT_LOCAL_STORAGE_KEY = 'fittrack_state_v1';

let persistenceRequested = false;

function requestPersistentBrowserStorage(): void {
  if (persistenceRequested) return;
  persistenceRequested = true;
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      void navigator.storage.persist().catch(() => undefined);
    }
  } catch {
    // Ignore unsupported storage manager environments
  }
}

function cloneState<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function computeRichnessScore(state: FitnessAppState): number {
  return (
    state.meals.length +
    state.workouts.length * 2 +
    state.weighIns.length * 2 +
    (state.weeklyPlan ? 5 : 0) +
    Object.keys(state.weeklyPlan?.dailyStatusByDate ?? {}).length
  );
}

/**
 * Picks the freshest valid persisted state between IndexedDB and localStorage
 * so a stale copy in one store NEVER overwrites newer user data in the other.
 */
export function selectFresherState(
  candidates: ReadonlyArray<FitnessAppState | null | undefined>,
): FitnessAppState | null {
  const valid = candidates.filter(
    (s): s is FitnessAppState => Boolean(s && s.initialized === true),
  );
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0];

  return valid.reduce((best, candidate) => {
    const bestRev = best.stateRevision ?? 0;
    const candRev = candidate.stateRevision ?? 0;
    if (bestRev !== candRev) {
      return candRev > bestRev ? candidate : best;
    }

    const bestTs = best.lastModifiedAt ?? '';
    const candTs = candidate.lastModifiedAt ?? '';
    if (bestTs && candTs && bestTs !== candTs) {
      return candTs > bestTs ? candidate : best;
    }

    // Legacy fallback when revision/timestamp are missing: prefer the richer state
    const bestRichness = computeRichnessScore(best);
    const candRichness = computeRichnessScore(candidate);
    if (candRichness !== bestRichness) {
      return candRichness > bestRichness ? candidate : best;
    }

    return best;
  });
}

interface IdbReadOutcome {
  state: FitnessAppState | null;
  failed: boolean;
}

export class IndexedDbRepository implements FitnessStorageAdapter {
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly recordKey: string;
  private readonly backupRecordKey: string;
  private readonly localStorageKey: string;
  private readonly backupLocalStorageKey: string;
  private readonly initialStateFactory: () => FitnessAppState;
  private readonly enableSeedMigration: boolean;
  private memoryFallback: FitnessAppState | null = null;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: IndexedDbRepositoryOptions = {}) {
    this.dbName = options.dbName ?? DEFAULT_DB_NAME;
    this.storeName = options.storeName ?? DEFAULT_STORE_NAME;
    this.recordKey = options.recordKey ?? DEFAULT_RECORD_KEY;
    this.backupRecordKey = `${this.recordKey}_autobackup`;
    this.localStorageKey = options.localStorageKey ?? DEFAULT_LOCAL_STORAGE_KEY;
    this.backupLocalStorageKey = `${this.localStorageKey}_autobackup`;
    this.initialStateFactory =
      options.initialStateFactory ?? createInitialSeedState;
    this.enableSeedMigration = options.enableSeedMigration ?? true;
  }

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(op, op);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private hasIndexedDb(): boolean {
    return (
      typeof globalThis !== 'undefined' &&
      typeof globalThis.indexedDB !== 'undefined' &&
      globalThis.indexedDB !== null
    );
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      try {
        const request = globalThis.indexedDB.open(this.dbName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () =>
          reject(request.error ?? new Error('Failed to open IndexedDB.'));
        request.onblocked = () =>
          reject(new Error('IndexedDB open blocked by another tab.'));
      } catch (err) {
        reject(err);
      }
    });
  }

  private async readFromIndexedDbKey(key: string): Promise<IdbReadOutcome> {
    if (!this.hasIndexedDb()) {
      return { state: null, failed: false };
    }
    let db: IDBDatabase | null = null;
    try {
      db = await this.openDb();
      const database = db;
      const state = await new Promise<FitnessAppState | null>(
        (resolve, reject) => {
          const tx = database.transaction(this.storeName, 'readonly');
          const store = tx.objectStore(this.storeName);
          const req = store.get(key);
          req.onsuccess = () => {
            const result = req.result as FitnessAppState | undefined;
            resolve(result && result.initialized ? result : null);
          };
          req.onerror = () =>
            reject(req.error ?? new Error('Failed to read from IndexedDB.'));
        },
      );
      return { state, failed: false };
    } catch {
      return { state: null, failed: true };
    } finally {
      db?.close();
    }
  }

  private async writeToIndexedDbKey(
    key: string,
    state: FitnessAppState,
  ): Promise<boolean> {
    if (!this.hasIndexedDb()) {
      return false;
    }
    let db: IDBDatabase | null = null;
    try {
      db = await this.openDb();
      const database = db;
      await new Promise<void>((resolve, reject) => {
        const tx = database.transaction(this.storeName, 'readwrite');
        const store = tx.objectStore(this.storeName);
        const req = store.put(state, key);
        req.onsuccess = () => resolve();
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to write to IndexedDB.'));
      });
      return true;
    } catch {
      return false;
    } finally {
      db?.close();
    }
  }

  private readFromLocalStorageKey(key: string): FitnessAppState | null {
    try {
      if (typeof localStorage === 'undefined') {
        return null;
      }
      const raw = localStorage.getItem(key);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as FitnessAppState;
      if (parsed && parsed.initialized === true) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private writeToLocalStorageKey(
    key: string,
    state: FitnessAppState,
  ): boolean {
    try {
      if (typeof localStorage === 'undefined') {
        return false;
      }
      localStorage.setItem(key, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  private async readPersistedState(): Promise<{
    state: FitnessAppState | null;
    idbFailed: boolean;
  }> {
    const idbPrimary = await this.readFromIndexedDbKey(this.recordKey);
    const lsPrimary = this.readFromLocalStorageKey(this.localStorageKey);

    let winner = selectFresherState([
      idbPrimary.state,
      lsPrimary,
      this.memoryFallback,
    ]);

    // If primary stores are empty, check rolling auto-backup snapshots before ever re-seeding
    if (!winner) {
      const idbBackup = await this.readFromIndexedDbKey(this.backupRecordKey);
      const lsBackup = this.readFromLocalStorageKey(this.backupLocalStorageKey);
      winner = selectFresherState([idbBackup.state, lsBackup]);
    }

    if (winner) {
      const cloned = cloneState(winner);
      this.memoryFallback = cloned;

      // Heal whichever primary store was behind or missing — never downgrade a fresher store
      const lsIsStale =
        !lsPrimary ||
        selectFresherState([lsPrimary, cloned]) !== lsPrimary;
      if (lsIsStale) {
        this.writeToLocalStorageKey(this.localStorageKey, cloned);
      }

      const idbIsStale =
        !idbPrimary.failed &&
        (!idbPrimary.state ||
          selectFresherState([idbPrimary.state, cloned]) !== idbPrimary.state);
      if (idbIsStale) {
        await this.writeToIndexedDbKey(this.recordKey, cloned);
      }

      return { state: cloneState(cloned), idbFailed: idbPrimary.failed };
    }

    return { state: null, idbFailed: idbPrimary.failed };
  }

  private async writePersistedState(
    state: FitnessAppState,
    options?: { skipAutoBackup?: boolean },
  ): Promise<FitnessAppState> {
    const currentRev = Math.max(
      state.stateRevision ?? 0,
      this.memoryFallback?.stateRevision ?? 0,
    );
    const snapshot = cloneState<FitnessAppState>({
      ...state,
      initialized: true,
      stateRevision: currentRev + 1,
      lastModifiedAt: new Date().toISOString(),
    });
    this.memoryFallback = snapshot;
    this.writeToLocalStorageKey(this.localStorageKey, snapshot);
    await this.writeToIndexedDbKey(this.recordKey, snapshot);

    // Maintain a rolling auto-backup snapshot on user mutations (never overwritten by initial seed)
    if (!options?.skipAutoBackup) {
      this.writeToLocalStorageKey(this.backupLocalStorageKey, snapshot);
      await this.writeToIndexedDbKey(this.backupRecordKey, snapshot);
    }

    return cloneState(snapshot);
  }

  async initializeIfNeeded(): Promise<FitnessAppState> {
    requestPersistentBrowserStorage();
    return this.enqueue(async () => {
      const { state: existing, idbFailed } = await this.readPersistedState();
      if (existing && existing.initialized) {
        if (
          this.enableSeedMigration &&
          !existing.seedRemoved &&
          (existing.seedRevision ?? 1) < CURRENT_SEED_REVISION
        ) {
          const migrated = mergeSeedEntriesIntoState(
            existing,
            createInitialSeedState(),
          );
          return this.writePersistedState(migrated);
        }
        return existing;
      }

      // If IndexedDB threw a transient read error and no copy was found, do NOT
      // blindly overwrite IndexedDB with seed data — keep in memory/localStorage only.
      const seed = this.initialStateFactory();
      if (idbFailed) {
        const memorySeed = cloneState<FitnessAppState>({
          ...seed,
          initialized: true,
          stateRevision: 0,
          lastModifiedAt: new Date().toISOString(),
        });
        this.memoryFallback = memorySeed;
        return cloneState(memorySeed);
      }

      return this.writePersistedState(seed, { skipAutoBackup: true });
    });
  }

  async getState(): Promise<FitnessAppState> {
    return this.initializeIfNeeded();
  }

  private async readStateForMutation(): Promise<FitnessAppState> {
    const { state } = await this.readPersistedState();
    return state ?? this.initialStateFactory();
  }

  async saveProfile(profile: UserProfile): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.profile = cloneState(profile);
      await this.writePersistedState(state);
    });
  }

  async saveTargets(targets: MacroTargets): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.targets = cloneState(targets);
      await this.writePersistedState(state);
    });
  }

  async savePresets(presets: FoodPreset[]): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.presets = cloneState(presets);
      await this.writePersistedState(state);
    });
  }

  async upsertMeal(meal: MealEntry): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      const idx = state.meals.findIndex((m) => m.id === meal.id);
      if (idx >= 0) {
        state.meals[idx] = cloneState(meal);
      } else {
        state.meals.push(cloneState(meal));
      }
      await this.writePersistedState(state);
    });
  }

  async deleteMeal(mealId: string): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.meals = state.meals.filter((m) => m.id !== mealId);
      await this.writePersistedState(state);
    });
  }

  async upsertWorkout(workout: WorkoutSession): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      const idx = state.workouts.findIndex((w) => w.id === workout.id);
      if (idx >= 0) {
        state.workouts[idx] = cloneState(workout);
      } else {
        state.workouts.push(cloneState(workout));
      }
      await this.writePersistedState(state);
    });
  }

  async upsertWeighIn(weighIn: WeighInEntry): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      const idx = state.weighIns.findIndex((w) => w.id === weighIn.id);
      if (idx >= 0) {
        state.weighIns[idx] = cloneState(weighIn);
      } else {
        state.weighIns.push(cloneState(weighIn));
      }
      await this.writePersistedState(state);
    });
  }

  async deleteWeighIn(weighInId: string): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.weighIns = state.weighIns.filter((w) => w.id !== weighInId);
      await this.writePersistedState(state);
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.settings = cloneState(settings);
      await this.writePersistedState(state);
    });
  }

  async saveWeeklyPlan(plan: WeeklyWorkoutPlan | undefined): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.weeklyPlan = plan ? cloneState(plan) : undefined;
      await this.writePersistedState(state);
    });
  }

  async saveWorkoutPresets(presets: WorkoutPreset[]): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.workoutPresets = cloneState(presets);
      await this.writePersistedState(state);
    });
  }

  async saveDailyMetrics(
    dailyMetrics: Record<string, DailyMetrics>,
  ): Promise<void> {
    await this.enqueue(async () => {
      const state = await this.readStateForMutation();
      state.dailyMetrics = cloneState(dailyMetrics);
      await this.writePersistedState(state);
    });
  }

  async exportBackup(): Promise<FitnessBackupPayload> {
    const state = await this.getState();
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      ...(state.seedRemoved ? { seedRemoved: true } : {}),
      profile: cloneState(state.profile),
      targets: cloneState(state.targets),
      presets: cloneState(state.presets),
      meals: cloneState(state.meals),
      workouts: cloneState(state.workouts),
      weighIns: cloneState(state.weighIns),
      settings: {
        geminiApiEndpointMode: state.settings.geminiApiEndpointMode,
        ...(state.settings.geminiModelPreference
          ? { geminiModelPreference: state.settings.geminiModelPreference }
          : {}),
        notificationsEnabled: state.settings.notificationsEnabled,
        lastDailyReminderDate: state.settings.lastDailyReminderDate,
        lastWeeklyReminderDate: state.settings.lastWeeklyReminderDate,
        ...(state.settings.availableEquipment
          ? { availableEquipment: [...state.settings.availableEquipment] }
          : {}),
      },
      ...(state.weeklyPlan ? { weeklyPlan: cloneState(state.weeklyPlan) } : {}),
      ...(state.workoutPresets !== undefined
        ? { workoutPresets: cloneState(state.workoutPresets) }
        : {}),
      ...(state.dailyMetrics
        ? { dailyMetrics: cloneState(state.dailyMetrics) }
        : {}),
    };
  }

  async importBackup(rawPayload: unknown): Promise<FitnessAppState> {
    const validated = validateBackupPayload(rawPayload);
    const restored: FitnessAppState = {
      initialized: true,
      seedRevision: CURRENT_SEED_REVISION,
      ...(validated.seedRemoved ? { seedRemoved: true } : {}),
      profile: cloneState(validated.profile),
      targets: cloneState(validated.targets),
      presets: cloneState(validated.presets),
      meals: cloneState(validated.meals),
      workouts: cloneState(validated.workouts),
      weighIns: cloneState(validated.weighIns),
      settings: cloneState(validated.settings),
      ...(validated.weeklyPlan
        ? { weeklyPlan: cloneState(validated.weeklyPlan) }
        : {}),
      ...(validated.workoutPresets !== undefined
        ? { workoutPresets: cloneState(validated.workoutPresets) }
        : {}),
      ...(validated.dailyMetrics
        ? { dailyMetrics: cloneState(validated.dailyMetrics) }
        : {}),
    };
    return this.enqueue(async () => {
      return this.writePersistedState(restored);
    });
  }

  async saveSyncedState(
    state: FitnessAppState,
    targetRevision: number,
  ): Promise<FitnessAppState> {
    return this.enqueue(async () => {
      const nextRev = Math.max(
        targetRevision,
        state.stateRevision ?? 0,
        this.memoryFallback?.stateRevision ?? 0,
        1,
      );
      const snapshot = cloneState<FitnessAppState>({
        ...state,
        initialized: true,
        seedRevision: CURRENT_SEED_REVISION,
        stateRevision: nextRev,
        lastModifiedAt: state.lastModifiedAt ?? new Date().toISOString(),
      });
      this.memoryFallback = snapshot;
      this.writeToLocalStorageKey(this.localStorageKey, snapshot);
      await this.writeToIndexedDbKey(this.recordKey, snapshot);
      this.writeToLocalStorageKey(this.backupLocalStorageKey, snapshot);
      await this.writeToIndexedDbKey(this.backupRecordKey, snapshot);
      return cloneState(snapshot);
    });
  }

  async removeSeedData(): Promise<FitnessAppState> {
    return this.enqueue(async () => {
      const state = await this.readStateForMutation();
      const filteredMeals = state.meals.filter(
        (m) => m.source !== 'seed' && !m.id.startsWith('seed-'),
      );
      const filteredWorkouts = state.workouts.filter(
        (w) => !w.id.startsWith('seed-'),
      );
      const filteredWeighIns = state.weighIns.filter(
        (w) => !w.id.startsWith('seed-'),
      );
      const hasCycleWeighIn = filteredWeighIns.some(
        (w) => w.date >= state.profile.startDate,
      );
      const nextWeighIns = hasCycleWeighIn
        ? filteredWeighIns
        : [
            ...filteredWeighIns,
            {
              id: `baseline-weighin-${state.profile.startDate}`,
              date: state.profile.startDate,
              weightKg: state.profile.startWeightKg,
              isFasted: true,
              notes: 'Starting baseline',
              createdAt: new Date().toISOString(),
            },
          ];

      const cleaned: FitnessAppState = {
        ...state,
        seedRemoved: true,
        meals: filteredMeals,
        workouts: filteredWorkouts,
        weighIns: nextWeighIns,
      };
      return this.writePersistedState(cleaned);
    });
  }

  async resetToSeed(): Promise<FitnessAppState> {
    return this.enqueue(async () => {
      const { state: existing } = await this.readPersistedState();
      const seed = this.enableSeedMigration
        ? this.initialStateFactory()
        : existing
          ? {
              ...this.initialStateFactory(),
              profile: cloneState(existing.profile),
              targets: cloneState(existing.targets),
              weighIns: [
                {
                  id: `baseline-weighin-${existing.profile.startDate}`,
                  date: existing.profile.startDate,
                  weightKg: existing.profile.startWeightKg,
                  isFasted: true,
                  notes: 'Starting baseline',
                  createdAt: new Date().toISOString(),
                },
              ],
            }
          : this.initialStateFactory();
      // Preserve existing auto-backup when resetting, overwrite primary with fresh seed
      return this.writePersistedState(
        { ...seed, seedRemoved: false },
        { skipAutoBackup: true },
      );
    });
  }
}
