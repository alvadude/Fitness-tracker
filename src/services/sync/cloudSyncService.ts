import { CURRENT_SEED_REVISION } from '../../domain/seed';
import type {
  DailyMetrics,
  FitnessAppState,
  FitnessBackupPayload,
  FoodPreset,
  MealEntry,
  ProfileSummary,
  WeeklyWorkoutPlan,
  WeighInEntry,
  WorkoutPreset,
  WorkoutSession,
} from '../../domain/types';
import { resolveApiUrl } from '../apiBase';
import {
  createRepositoryForProfile,
  loadProfiles,
  saveProfiles,
  validateBackupPayload,
  type FitnessStorageAdapter,
} from '../storage';

export const CLOUD_SYNC_CODE_STORAGE_KEY = 'fittrack_cloud_sync_code_v1';
export const CLOUD_SYNC_META_STORAGE_KEY = 'fittrack_cloud_sync_meta_v1';

export interface CloudSyncMeta {
  lastSyncedAt?: string;
  lastSyncedRevisionByProfile: Record<string, number>;
}

export interface CloudPulledProfile {
  summary: ProfileSummary;
  stateRevision: number;
  lastModifiedAt: string;
  updatedAt: string;
  backup: unknown;
}

export interface CloudSnapshotMetadata {
  id: number;
  stateRevision: number;
  mealCount: number;
  workoutCount: number;
  weighInCount: number;
  createdAt: string;
}

export interface MergeCloudResult {
  nextState: FitnessAppState;
  targetRevision: number;
  localChanged: boolean;
  needsPush: boolean;
}

export interface SyncAllResult {
  syncedAt: string;
  profiles: ProfileSummary[];
  activeProfileUpdated: boolean;
  pulledCount: number;
  pushedCount: number;
}

export function getStoredCloudSyncCode(): string {
  try {
    if (typeof localStorage === 'undefined') {
      return '';
    }
    return localStorage.getItem(CLOUD_SYNC_CODE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setStoredCloudSyncCode(code: string): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    const trimmed = code.trim();
    if (!trimmed) {
      localStorage.removeItem(CLOUD_SYNC_CODE_STORAGE_KEY);
    } else {
      localStorage.setItem(CLOUD_SYNC_CODE_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function clearStoredCloudSyncCode(): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    localStorage.removeItem(CLOUD_SYNC_CODE_STORAGE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

export function getCloudSyncMeta(): CloudSyncMeta {
  try {
    if (typeof localStorage === 'undefined') {
      return { lastSyncedRevisionByProfile: {} };
    }
    const raw = localStorage.getItem(CLOUD_SYNC_META_STORAGE_KEY);
    if (!raw) {
      return { lastSyncedRevisionByProfile: {} };
    }
    const parsed = JSON.parse(raw) as Partial<CloudSyncMeta>;
    return {
      lastSyncedAt:
        typeof parsed.lastSyncedAt === 'string'
          ? parsed.lastSyncedAt
          : undefined,
      lastSyncedRevisionByProfile:
        parsed.lastSyncedRevisionByProfile &&
        typeof parsed.lastSyncedRevisionByProfile === 'object'
          ? { ...parsed.lastSyncedRevisionByProfile }
          : {},
    };
  } catch {
    return { lastSyncedRevisionByProfile: {} };
  }
}

export function saveCloudSyncMeta(meta: CloudSyncMeta): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem(CLOUD_SYNC_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage restrictions
  }
}

export function generateRandomSyncCode(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(12);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `ft-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function isSeedMeal(m: MealEntry): boolean {
  return m.source === 'seed' || m.id.startsWith('seed-');
}

export function isSeedWorkout(w: WorkoutSession): boolean {
  return w.id.startsWith('seed-');
}

export function isSeedWeighIn(w: WeighInEntry): boolean {
  return w.id.startsWith('seed-');
}

export function isUnmodifiedInitialState(state: FitnessAppState): boolean {
  if (
    state.seedRemoved ||
    (state.stateRevision ?? 0) > 1 ||
    state.weeklyPlan ||
    state.workoutPresets !== undefined
  ) {
    return false;
  }
  const hasUserMeals = state.meals.some((m) => !isSeedMeal(m));
  if (hasUserMeals) {
    return false;
  }
  const hasUserWorkouts = state.workouts.some((w) => !isSeedWorkout(w));
  if (hasUserWorkouts) {
    return false;
  }
  const hasUserWeighIns = state.weighIns.some(
    (w) => !isSeedWeighIn(w) && !w.id.startsWith('baseline-weighin-'),
  );
  return !hasUserWeighIns;
}

function backupToAppState(
  backup: FitnessBackupPayload,
  stateRevision: number,
  lastModifiedAt: string,
): FitnessAppState {
  return {
    initialized: true,
    seedRevision: CURRENT_SEED_REVISION,
    ...(backup.seedRemoved ? { seedRemoved: true } : {}),
    stateRevision,
    lastModifiedAt,
    profile: backup.profile,
    targets: backup.targets,
    presets: backup.presets,
    meals: backup.meals,
    workouts: backup.workouts,
    weighIns: backup.weighIns,
    settings: backup.settings,
    ...(backup.weeklyPlan ? { weeklyPlan: backup.weeklyPlan } : {}),
    ...(backup.workoutPresets !== undefined
      ? { workoutPresets: backup.workoutPresets }
      : {}),
    ...(backup.dailyMetrics ? { dailyMetrics: backup.dailyMetrics } : {}),
  };
}

function countWorkoutActivityScore(workout: WorkoutSession): number {
  const completedSets = workout.exercises.reduce(
    (acc, ex) =>
      acc +
      ex.sets.filter((s) => s.completed || s.weightKg !== null || s.reps !== null)
        .length,
    0,
  );
  return (
    (workout.completed ? 100 : 0) +
    completedSets * 2 +
    workout.cardio.length * 5 +
    (workout.notes ? 1 : 0)
  );
}

function unionMeals(
  localMeals: readonly MealEntry[],
  cloudMeals: readonly MealEntry[],
): MealEntry[] {
  const byId = new Map<string, MealEntry>();
  for (const meal of cloudMeals) {
    byId.set(meal.id, meal);
  }
  for (const meal of localMeals) {
    byId.set(meal.id, meal);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const dateCmp = a.date.localeCompare(b.date);
    if (dateCmp !== 0) return dateCmp;
    const timeCmp = a.time.localeCompare(b.time);
    return timeCmp !== 0 ? timeCmp : a.createdAt.localeCompare(b.createdAt);
  });
}

function unionWorkouts(
  localWorkouts: readonly WorkoutSession[],
  cloudWorkouts: readonly WorkoutSession[],
): WorkoutSession[] {
  const byDate = new Map<string, WorkoutSession>();
  for (const w of cloudWorkouts) {
    byDate.set(w.date, w);
  }
  for (const w of localWorkouts) {
    const existing = byDate.get(w.date);
    if (
      !existing ||
      countWorkoutActivityScore(w) >= countWorkoutActivityScore(existing)
    ) {
      byDate.set(w.date, w);
    }
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

function unionWeighIns(
  localWeighIns: readonly WeighInEntry[],
  cloudWeighIns: readonly WeighInEntry[],
): WeighInEntry[] {
  const byDate = new Map<string, WeighInEntry>();
  for (const w of cloudWeighIns) {
    byDate.set(w.date, w);
  }
  for (const w of localWeighIns) {
    const existing = byDate.get(w.date);
    if (!existing) {
      byDate.set(w.date, w);
    } else {
      const preferLocal = w.createdAt >= existing.createdAt;
      const primary = preferLocal ? w : existing;
      const secondary = preferLocal ? existing : w;
      const mergedBodyComp =
        secondary.bodyComp || primary.bodyComp
          ? { ...(secondary.bodyComp ?? {}), ...(primary.bodyComp ?? {}) }
          : undefined;
      byDate.set(w.date, {
        ...secondary,
        ...primary,
        ...(primary.waistCm !== undefined
          ? { waistCm: primary.waistCm }
          : secondary.waistCm !== undefined
            ? { waistCm: secondary.waistCm }
            : {}),
        ...(primary.hipsCm !== undefined
          ? { hipsCm: primary.hipsCm }
          : secondary.hipsCm !== undefined
            ? { hipsCm: secondary.hipsCm }
            : {}),
        ...(mergedBodyComp && Object.keys(mergedBodyComp).length > 0
          ? { bodyComp: mergedBodyComp }
          : {}),
      });
    }
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

function unionPresets(
  localPresets: readonly FoodPreset[],
  cloudPresets: readonly FoodPreset[],
): FoodPreset[] {
  const byId = new Map<string, FoodPreset>();
  for (const p of cloudPresets) {
    byId.set(p.id, p);
  }
  for (const p of localPresets) {
    byId.set(p.id, p);
  }
  return Array.from(byId.values());
}

function unionWorkoutPresets(
  localPresets: readonly WorkoutPreset[] | undefined,
  cloudPresets: readonly WorkoutPreset[] | undefined,
): WorkoutPreset[] | undefined {
  if (localPresets === undefined && cloudPresets === undefined) {
    return undefined;
  }
  if (localPresets === undefined) {
    return cloudPresets ? [...cloudPresets] : undefined;
  }
  if (cloudPresets === undefined) {
    return [...localPresets];
  }
  const byId = new Map<string, WorkoutPreset>();
  for (const p of cloudPresets) {
    byId.set(p.id, p);
  }
  for (const p of localPresets) {
    const existing = byId.get(p.id);
    if (!existing) {
      byId.set(p.id, p);
    } else {
      const localTs = p.updatedAt ?? '';
      const cloudTs = existing.updatedAt ?? '';
      if (!cloudTs || (localTs && localTs >= cloudTs)) {
        byId.set(p.id, p);
      }
    }
  }
  return Array.from(byId.values());
}

function unionDailyMetrics(
  localMetrics: Record<string, DailyMetrics> | undefined,
  cloudMetrics: Record<string, DailyMetrics> | undefined,
): Record<string, DailyMetrics> | undefined {
  if (!localMetrics && !cloudMetrics) return undefined;
  const merged: Record<string, DailyMetrics> = {};
  const allDates = new Set([
    ...Object.keys(cloudMetrics ?? {}),
    ...Object.keys(localMetrics ?? {}),
  ]);
  for (const date of allDates) {
    const l = localMetrics?.[date];
    const c = cloudMetrics?.[date];
    const activeCaloriesKcal = Math.max(
      l?.activeCaloriesKcal ?? 0,
      c?.activeCaloriesKcal ?? 0,
    );
    const totalCaloriesBurnedKcal = Math.max(
      l?.totalCaloriesBurnedKcal ?? 0,
      c?.totalCaloriesBurnedKcal ?? 0,
    );
    merged[date] = {
      waterMl: Math.max(l?.waterMl ?? 0, c?.waterMl ?? 0),
      steps: Math.max(l?.steps ?? 0, c?.steps ?? 0),
      ...(activeCaloriesKcal > 0 ? { activeCaloriesKcal } : {}),
      ...(totalCaloriesBurnedKcal > 0 ? { totalCaloriesBurnedKcal } : {}),
    };
  }
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeWeeklyPlan(
  localPlan: WeeklyWorkoutPlan | undefined,
  cloudPlan: WeeklyWorkoutPlan | undefined,
  preferLocal: boolean,
): WeeklyWorkoutPlan | undefined {
  if (!localPlan && !cloudPlan) return undefined;
  if (!localPlan) return cloudPlan;
  if (!cloudPlan) return localPlan;
  const primary = preferLocal ? localPlan : cloudPlan;
  if (localPlan.id === cloudPlan.id) {
    return {
      ...primary,
      dailyStatusByDate: {
        ...cloudPlan.dailyStatusByDate,
        ...localPlan.dailyStatusByDate,
      },
    };
  }
  return primary;
}

export function mergeCloudAndLocalBackup(
  localState: FitnessAppState,
  rawCloudBackup: unknown,
  cloudRevision: number,
  cloudLastModifiedAt: string,
  lastSyncedRevision?: number,
): MergeCloudResult {
  const cloudBackup = validateBackupPayload(rawCloudBackup);
  const localRev = localState.stateRevision ?? 0;

  // Case A: Fresh unedited local state connecting for the first time -> adopt cloud cleanly
  if (isUnmodifiedInitialState(localState) && lastSyncedRevision === undefined) {
    return {
      nextState: backupToAppState(
        cloudBackup,
        cloudRevision,
        cloudLastModifiedAt,
      ),
      targetRevision: cloudRevision,
      localChanged: true,
      needsPush: false,
    };
  }

  // Case B: Local has no unsynced edits since last sync, cloud is ahead -> adopt cloud cleanly
  if (
    lastSyncedRevision !== undefined &&
    localRev <= lastSyncedRevision &&
    cloudRevision > localRev
  ) {
    return {
      nextState: backupToAppState(
        cloudBackup,
        cloudRevision,
        cloudLastModifiedAt,
      ),
      targetRevision: cloudRevision,
      localChanged: true,
      needsPush: false,
    };
  }

  // Case C: Cloud is identical or behind local while cloud had no concurrent edits -> keep local & push if ahead
  if (
    lastSyncedRevision !== undefined &&
    cloudRevision <= lastSyncedRevision
  ) {
    return {
      nextState: localState,
      targetRevision: Math.max(localRev, 1),
      localChanged: false,
      needsPush: localRev > cloudRevision,
    };
  }

  // Case D: Concurrent offline edits or two devices with distinct logs merging for first time
  const localTs = localState.lastModifiedAt ?? '';
  const preferLocal =
    localTs && cloudLastModifiedAt
      ? localTs >= cloudLastModifiedAt
      : localRev >= cloudRevision;
  const primary = preferLocal
    ? localState
    : backupToAppState(cloudBackup, cloudRevision, cloudLastModifiedAt);

  const mergedPlan = mergeWeeklyPlan(
    localState.weeklyPlan,
    cloudBackup.weeklyPlan,
    preferLocal,
  );
  const seedRemoved = Boolean(localState.seedRemoved || cloudBackup.seedRemoved);
  const mergedMeals = unionMeals(localState.meals, cloudBackup.meals);
  const mergedWorkouts = unionWorkouts(
    localState.workouts,
    cloudBackup.workouts,
  );
  const mergedWeighIns = unionWeighIns(
    localState.weighIns,
    cloudBackup.weighIns,
  );
  const mergedMetrics = unionDailyMetrics(
    localState.dailyMetrics,
    cloudBackup.dailyMetrics,
  );
  const mergedWorkoutPresets = unionWorkoutPresets(
    localState.workoutPresets,
    cloudBackup.workoutPresets,
  );
  const targetRevision = Math.max(localRev, cloudRevision) + 1;
  const nextState: FitnessAppState = {
    initialized: true,
    seedRevision: CURRENT_SEED_REVISION,
    ...(seedRemoved ? { seedRemoved: true } : {}),
    stateRevision: targetRevision,
    lastModifiedAt: new Date().toISOString(),
    profile: primary.profile,
    targets: primary.targets,
    presets: unionPresets(localState.presets, cloudBackup.presets),
    meals: seedRemoved
      ? mergedMeals.filter((m) => !isSeedMeal(m))
      : mergedMeals,
    workouts: seedRemoved
      ? mergedWorkouts.filter((w) => !isSeedWorkout(w))
      : mergedWorkouts,
    weighIns: seedRemoved
      ? mergedWeighIns.filter((w) => !isSeedWeighIn(w))
      : mergedWeighIns,
    settings: primary.settings,
    ...(mergedPlan ? { weeklyPlan: mergedPlan } : {}),
    ...(mergedWorkoutPresets !== undefined
      ? { workoutPresets: mergedWorkoutPresets }
      : {}),
    ...(mergedMetrics ? { dailyMetrics: mergedMetrics } : {}),
  };

  return {
    nextState,
    targetRevision,
    localChanged: true,
    needsPush: true,
  };
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(resolveApiUrl(url), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  if (!response.ok) {
    const errMsg =
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Cloud sync failed with status ${response.status}.`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export async function syncAllProfilesWithCloud(options: {
  syncCode: string;
  activeProfileId?: string;
  getRepositoryForProfile?: (profile: ProfileSummary) => FitnessStorageAdapter;
  forcePush?: boolean;
  reconcilePass?: boolean;
}): Promise<SyncAllResult> {
  const trimmedCode = options.syncCode.trim();
  if (trimmedCode.length < 6) {
    throw new Error('Sync code must be at least 6 characters.');
  }

  const getRepo =
    options.getRepositoryForProfile ??
    ((profile: ProfileSummary) => createRepositoryForProfile(profile));

  const pullRes = await postJson<{
    ok: boolean;
    serverTime: string;
    profiles: CloudPulledProfile[];
  }>('/api/sync/pull', { syncCode: trimmedCode });

  const meta = getCloudSyncMeta();
  let localProfiles = loadProfiles();
  const cloudById = new Map<string, CloudPulledProfile>(
    pullRes.profiles.map((p) => [p.summary.id, p]),
  );

  let activeProfileUpdated = false;
  let pulledCount = 0;
  const profilesToPush = new Set<string>();

  // 1. Merge or create profiles returned from cloud
  for (const cloudItem of pullRes.profiles) {
    const existsLocally = localProfiles.some(
      (p) => p.id === cloudItem.summary.id,
    );
    if (!existsLocally) {
      localProfiles = [...localProfiles, cloudItem.summary];
      saveProfiles(localProfiles);

      const repo = getRepo(cloudItem.summary);
      const validated = validateBackupPayload(cloudItem.backup);
      const hydrated = backupToAppState(
        validated,
        cloudItem.stateRevision,
        cloudItem.lastModifiedAt,
      );
      if (typeof repo.saveSyncedState === 'function') {
        await repo.saveSyncedState(hydrated, cloudItem.stateRevision);
      } else {
        await repo.importBackup(validated);
      }
      meta.lastSyncedRevisionByProfile[cloudItem.summary.id] =
        cloudItem.stateRevision;
      pulledCount += 1;
      if (cloudItem.summary.id === options.activeProfileId) {
        activeProfileUpdated = true;
      }
      continue;
    }

    const localSummary = localProfiles.find(
      (p) => p.id === cloudItem.summary.id,
    )!;
    const repo = getRepo(localSummary);
    const localState = await repo.getState();
    const lastSyncedRev = meta.lastSyncedRevisionByProfile[localSummary.id];

    const mergeResult = mergeCloudAndLocalBackup(
      localState,
      cloudItem.backup,
      cloudItem.stateRevision,
      cloudItem.lastModifiedAt,
      lastSyncedRev,
    );

    if (mergeResult.localChanged) {
      if (typeof repo.saveSyncedState === 'function') {
        await repo.saveSyncedState(
          mergeResult.nextState,
          mergeResult.targetRevision,
        );
      } else {
        const backupPayload = validateBackupPayload({
          schemaVersion: 1,
          exportedAt: new Date().toISOString(),
          ...(mergeResult.nextState.seedRemoved ? { seedRemoved: true } : {}),
          profile: mergeResult.nextState.profile,
          targets: mergeResult.nextState.targets,
          presets: mergeResult.nextState.presets,
          meals: mergeResult.nextState.meals,
          workouts: mergeResult.nextState.workouts,
          weighIns: mergeResult.nextState.weighIns,
          settings: mergeResult.nextState.settings,
          ...(mergeResult.nextState.weeklyPlan
            ? { weeklyPlan: mergeResult.nextState.weeklyPlan }
            : {}),
          ...(mergeResult.nextState.workoutPresets !== undefined
            ? { workoutPresets: mergeResult.nextState.workoutPresets }
            : {}),
          ...(mergeResult.nextState.dailyMetrics
            ? { dailyMetrics: mergeResult.nextState.dailyMetrics }
            : {}),
        });
        await repo.importBackup(backupPayload);
      }
      pulledCount += 1;
      if (localSummary.id === options.activeProfileId) {
        activeProfileUpdated = true;
      }
    }

    const nextDisplayName = mergeResult.nextState.profile.name?.trim();
    if (nextDisplayName && nextDisplayName !== localSummary.name) {
      localProfiles = localProfiles.map((p) =>
        p.id === localSummary.id ? { ...p, name: nextDisplayName } : p,
      );
      saveProfiles(localProfiles);
    }

    if (mergeResult.needsPush || options.forcePush) {
      profilesToPush.add(localSummary.id);
    } else {
      meta.lastSyncedRevisionByProfile[localSummary.id] =
        cloudItem.stateRevision;
    }
  }

  // 2. Queue any local-only profiles that do not exist on cloud yet
  for (const localSummary of localProfiles) {
    if (!cloudById.has(localSummary.id)) {
      profilesToPush.add(localSummary.id);
    }
  }

  let pushedCount = 0;
  let hasConflict = false;

  if (profilesToPush.size > 0) {
    const pushItems: Array<{
      summary: ProfileSummary;
      stateRevision: number;
      lastModifiedAt: string;
      backup: FitnessBackupPayload;
    }> = [];

    for (const profileId of profilesToPush) {
      const summary = localProfiles.find((p) => p.id === profileId);
      if (!summary) continue;
      const repo = getRepo(summary);
      const localState = await repo.getState();
      const backup = await repo.exportBackup();
      const revision = Math.max(1, localState.stateRevision ?? 1);
      pushItems.push({
        summary: {
          ...summary,
          name: localState.profile.name?.trim() || summary.name,
        },
        stateRevision: revision,
        lastModifiedAt:
          localState.lastModifiedAt ?? new Date().toISOString(),
        backup,
      });
    }

    if (pushItems.length > 0) {
      const pushRes = await postJson<{
        ok: boolean;
        serverTime: string;
        results: Array<{
          profileId: string;
          status: 'updated' | 'created' | 'unchanged' | 'conflict';
          stateRevision: number;
        }>;
      }>('/api/sync/push', {
        syncCode: trimmedCode,
        force: options.forcePush,
        profiles: pushItems,
      });

      for (const itemRes of pushRes.results) {
        if (itemRes.status === 'conflict') {
          hasConflict = true;
        } else {
          meta.lastSyncedRevisionByProfile[itemRes.profileId] =
            itemRes.stateRevision;
          if (itemRes.status === 'created' || itemRes.status === 'updated') {
            pushedCount += 1;
          }
        }
      }
    }
  }

  if (hasConflict && !options.reconcilePass) {
    saveCloudSyncMeta(meta);
    return syncAllProfilesWithCloud({
      ...options,
      reconcilePass: true,
    });
  }

  const syncedAt = new Date().toISOString();
  meta.lastSyncedAt = syncedAt;
  saveCloudSyncMeta(meta);

  return {
    syncedAt,
    profiles: localProfiles,
    activeProfileUpdated,
    pulledCount,
    pushedCount,
  };
}

export async function listCloudSnapshots(
  syncCode: string,
  profileId: string,
): Promise<CloudSnapshotMetadata[]> {
  const res = await postJson<{
    ok: boolean;
    snapshots: CloudSnapshotMetadata[];
  }>('/api/sync/snapshots', {
    syncCode: syncCode.trim(),
    profileId,
  });
  return res.snapshots;
}

export async function restoreCloudSnapshot(options: {
  syncCode: string;
  profileId: string;
  snapshotId: number;
  repo: FitnessStorageAdapter;
}): Promise<FitnessAppState> {
  const res = await postJson<{
    ok: boolean;
    stateRevision: number;
    lastModifiedAt: string;
    backup: unknown;
  }>('/api/sync/restore-snapshot', {
    syncCode: options.syncCode.trim(),
    profileId: options.profileId,
    snapshotId: options.snapshotId,
  });

  const validated = validateBackupPayload(res.backup);
  const restoredState = backupToAppState(
    validated,
    res.stateRevision,
    res.lastModifiedAt,
  );
  const saved =
    typeof options.repo.saveSyncedState === 'function'
      ? await options.repo.saveSyncedState(restoredState, res.stateRevision)
      : await options.repo.importBackup(validated);

  const meta = getCloudSyncMeta();
  meta.lastSyncedAt = new Date().toISOString();
  meta.lastSyncedRevisionByProfile[options.profileId] = res.stateRevision;
  saveCloudSyncMeta(meta);

  return saved;
}

export async function deleteProfileFromCloud(
  syncCode: string,
  profileId: string,
): Promise<void> {
  const trimmed = syncCode.trim();
  if (trimmed.length < 6 || profileId === 'default') {
    return;
  }
  await postJson<{ ok: boolean }>('/api/sync/delete-profile', {
    syncCode: trimmed,
    profileId,
  });
}
