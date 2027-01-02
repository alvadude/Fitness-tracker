import { ChevronDown, Cloud, CloudOff, RefreshCw, User } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { formatIsoDateLocal } from './domain/training';
import type {
  IsoDate,
  MacroTargets,
  ProfileSummary,
  TabId,
  UserProfile,
} from './domain/types';
import { ProfileSwitcherModal } from './features/profiles/ProfileSwitcherModal';
import { ProgressView } from './features/progress/ProgressView';
import { WeighInModal } from './features/progress/WeighInModal';
import {
  SettingsView,
  type SettingsCloudSyncProps,
} from './features/settings/SettingsView';
import { TodayView } from './features/today/TodayView';
import { TrainingView } from './features/training/TrainingView';
import { evaluateForegroundReminders } from './services/notifications/reminderService';
import {
  clearStoredCloudSyncCode,
  deleteProfileFromCloud,
  getCloudSyncMeta,
  getStoredCloudSyncCode,
  listCloudSnapshots,
  restoreCloudSnapshot,
  setStoredCloudSyncCode,
  syncAllProfilesWithCloud,
} from './services/sync/cloudSyncService';
import {
  getNativeHealthConnectStatus,
  isNativeHealthConnectSupported,
  syncNativeHealthConnectData,
} from './services/native/healthConnectBridge';
import {
  acknowledgeHealthRecords,
  pullPendingHealthRecords,
} from './services/sync/healthIngestService';
import {
  createNewProfileWithState,
  createRepositoryForProfile,
  deleteProfileFromRegistry,
  getActiveProfileId,
  loadProfiles,
  renameProfileInRegistry,
  setActiveProfileId,
  type FitnessStorageAdapter,
} from './services/storage';
import { FitnessProvider, useFitness } from './state/FitnessContext';

export interface AppProps {
  repository?: FitnessStorageAdapter;
  initialTab?: TabId;
  initialDate?: IsoDate;
}

const TAB_TITLES: Record<TabId, string> = {
  today: 'Today',
  training: 'Training',
  progress: 'Progress',
  settings: 'Settings',
};

function hasSetupQueryFlag(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('setup') === '1' || params.get('newProfile') === '1';
  } catch {
    return false;
  }
}

function clearSetupQueryFlag(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('setup') || url.searchParams.has('newProfile')) {
      url.searchParams.delete('setup');
      url.searchParams.delete('newProfile');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  } catch {
    // Ignore history API restrictions
  }
}

interface AppShellProps {
  initialTab?: TabId;
  profiles: readonly ProfileSummary[];
  activeProfileId: string;
  activeProfileSummary: ProfileSummary;
  hasCustomRepository: boolean;
  cloudSyncCode: string;
  cloudSyncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  cloudLastSyncedAt: string | null;
  cloudSyncError: string | null;
  onRunCloudSync: (codeOverride?: string) => Promise<void>;
  onConnectCloudSync: (code: string) => Promise<void>;
  onDisconnectCloudSync: () => void;
  onListCloudSnapshots: () => Promise<
    import('./services/sync/cloudSyncService').CloudSnapshotMetadata[]
  >;
  onRestoreCloudSnapshot: (snapshotId: number) => Promise<void>;
  onOpenProfileModal: (mode: 'list' | 'create') => void;
  onSyncProfileName: (profileId: string, name: string) => void;
}

function AppShell({
  initialTab = 'today',
  activeProfileId,
  activeProfileSummary,
  hasCustomRepository,
  cloudSyncCode,
  cloudSyncStatus,
  cloudLastSyncedAt,
  cloudSyncError,
  onRunCloudSync,
  onConnectCloudSync,
  onDisconnectCloudSync,
  onListCloudSnapshots,
  onRestoreCloudSnapshot,
  onOpenProfileModal,
  onSyncProfileName,
}: AppShellProps) {
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const {
    isLoading,
    error,
    currentWeightKg,
    state,
    addOrUpdateWeighIn,
    applyHealthSyncBundle,
    updateSettings,
    reloadFromStorage,
  } = useFitness();
  const [satModalDismissedDate, setSatModalDismissedDate] = useState<
    string | null
  >(null);
  const lastSyncedRevisionRef = useRef<number | null>(null);
  const mountedAutoSyncDoneRef = useRef<boolean>(false);

  const triggerSyncAndReload = useCallback(
    async (codeOverride?: string) => {
      await onRunCloudSync(codeOverride);
      await reloadFromStorage();
      const effectiveCode = (codeOverride ?? cloudSyncCode).trim();
      if (!hasCustomRepository && effectiveCode.length >= 6) {
        try {
          const pulled = await pullPendingHealthRecords({
            syncCode: effectiveCode,
            profileId: activeProfileId,
            fallbackDate: formatIsoDateLocal(new Date()),
          });
          if (pulled.recordIds.length > 0) {
            await applyHealthSyncBundle(pulled.bundle);
            await acknowledgeHealthRecords({
              syncCode: effectiveCode,
              profileId: activeProfileId,
              recordIds: pulled.recordIds,
            });
          }
        } catch {
          // Non-fatal: webhook pull failure should not block normal cloud sync
        }
      }
    },
    [
      onRunCloudSync,
      reloadFromStorage,
      cloudSyncCode,
      hasCustomRepository,
      activeProfileId,
      applyHealthSyncBundle,
    ],
  );

  // Automatic background cloud sync on launch, focus, online & visibility (only when sync code is set and no custom test repo is injected)
  useEffect(() => {
    if (hasCustomRepository || cloudSyncCode.trim().length < 6 || !state.initialized) {
      return;
    }

    if (!mountedAutoSyncDoneRef.current) {
      mountedAutoSyncDoneRef.current = true;
      lastSyncedRevisionRef.current = state.stateRevision ?? 0;
      void triggerSyncAndReload();
    }

    const handleResumeSync = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      void triggerSyncAndReload();
    };

    window.addEventListener('focus', handleResumeSync);
    window.addEventListener('online', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);
    return () => {
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('online', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
    };
  }, [
    hasCustomRepository,
    cloudSyncCode,
    state.initialized,
    state.stateRevision,
    triggerSyncAndReload,
  ]);

  // Automatic native Android Health Connect sync on launch & resume when installed as APK
  const lastHealthConnectSyncAtRef = useRef<number>(0);
  useEffect(() => {
    if (
      hasCustomRepository ||
      !state.initialized ||
      !isNativeHealthConnectSupported()
    ) {
      return;
    }

    const runNativeHealthSync = async () => {
      const nowMs = Date.now();
      if (nowMs - lastHealthConnectSyncAtRef.current < 120_000) {
        return;
      }
      lastHealthConnectSyncAtRef.current = nowMs;
      try {
        const status = await getNativeHealthConnectStatus();
        if (!status.available || (!status.allGranted && !status.hasAnyPermission)) {
          return;
        }
        const pulled = await syncNativeHealthConnectData({
          days: 7,
          fallbackDate: formatIsoDateLocal(new Date()),
        });
        await applyHealthSyncBundle(pulled.bundle);
      } catch {
        // Non-fatal: background Health Connect sync errors do not block app usage
      }
    };

    void runNativeHealthSync();

    const handleResumeHealth = () => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden'
      ) {
        return;
      }
      void runNativeHealthSync();
    };

    window.addEventListener('focus', handleResumeHealth);
    document.addEventListener('visibilitychange', handleResumeHealth);
    return () => {
      window.removeEventListener('focus', handleResumeHealth);
      document.removeEventListener('visibilitychange', handleResumeHealth);
    };
  }, [hasCustomRepository, state.initialized, applyHealthSyncBundle]);

  // Debounced auto-push whenever local stateRevision advances
  useEffect(() => {
    if (hasCustomRepository || cloudSyncCode.trim().length < 6 || !state.initialized) {
      return;
    }
    const rev = state.stateRevision ?? 0;
    if (lastSyncedRevisionRef.current === null) {
      lastSyncedRevisionRef.current = rev;
      return;
    }
    if (rev <= lastSyncedRevisionRef.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastSyncedRevisionRef.current = rev;
      void triggerSyncAndReload();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [
    hasCustomRepository,
    cloudSyncCode,
    state.initialized,
    state.stateRevision,
    triggerSyncAndReload,
  ]);

  const settingsCloudSync = useMemo<SettingsCloudSyncProps>(
    () => ({
      syncCode: cloudSyncCode,
      status: cloudSyncStatus,
      lastSyncedAt: cloudLastSyncedAt,
      error: cloudSyncError,
      onConnectAndSync: async (code: string) => {
        await onConnectCloudSync(code);
        await reloadFromStorage();
      },
      onSyncNow: async () => {
        await triggerSyncAndReload();
      },
      onDisconnect: onDisconnectCloudSync,
      onListSnapshots: onListCloudSnapshots,
      onRestoreSnapshot: async (snapshotId: number) => {
        await onRestoreCloudSnapshot(snapshotId);
        await reloadFromStorage();
      },
    }),
    [
      cloudSyncCode,
      cloudSyncStatus,
      cloudLastSyncedAt,
      cloudSyncError,
      onConnectCloudSync,
      reloadFromStorage,
      triggerSyncAndReload,
      onDisconnectCloudSync,
      onListCloudSnapshots,
      onRestoreCloudSnapshot,
    ],
  );

  // Keep profile registry display name synced if edited in Settings
  useEffect(() => {
    const profileName = state.profile.name?.trim();
    if (
      state.initialized &&
      profileName &&
      profileName !== activeProfileSummary.name
    ) {
      onSyncProfileName(activeProfileId, profileName);
    }
  }, [
    state.initialized,
    state.profile.name,
    activeProfileId,
    activeProfileSummary.name,
    onSyncProfileName,
  ]);

  // Evaluate client-side foreground reminders (Daily 8:00 PM & Saturday 7:00 AM) on app launch/focus
  useEffect(() => {
    if (!state.initialized || !state.settings.notificationsEnabled) {
      return;
    }
    void evaluateForegroundReminders({
      settings: state.settings,
      onUpdateSettings: updateSettings,
    });
  }, [state.initialized, state.settings, updateSettings]);

  const now = new Date();
  const todayIso = formatIsoDateLocal(now);
  const isSaturdayMorning =
    now.getDay() === 6 && now.getHours() >= 7 && now.getHours() < 12;
  const hasTodayWeighIn = state.weighIns.some((w) => w.date === todayIso);
  const showAutoSaturdayWeighIn =
    !hasCustomRepository &&
    !isLoading &&
    !error &&
    state.initialized &&
    isSaturdayMorning &&
    !hasTodayWeighIn &&
    satModalDismissedDate !== todayIso;

  const displayName =
    state.profile.name?.trim() || activeProfileSummary.name || 'AJ';

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-hidden bg-[#090d16] text-slate-100 pb-24">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090d16]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-sm font-bold text-emerald-400">
              FT
            </span>
            <div className="min-w-0">
              <h1 className="text-base font-semibold leading-tight text-slate-50">
                {TAB_TITLES[activeTab]}
              </h1>
              <p className="truncate text-xs text-slate-400">
                Week {state.targets.weekNumber} · {currentWeightKg.toFixed(1)} kg
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {cloudSyncCode.trim().length >= 6 && (
              <span
                aria-label="Cloud sync status"
                title={
                  cloudSyncError ??
                  (cloudLastSyncedAt
                    ? `Cloud synced at ${cloudLastSyncedAt}`
                    : 'Cloud sync enabled')
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[10px] font-medium ${
                  cloudSyncStatus === 'error'
                    ? 'border-rose-500/40 bg-rose-950/40 text-rose-300'
                    : cloudSyncStatus === 'syncing'
                      ? 'border-cyan-500/40 bg-cyan-950/40 text-cyan-300'
                      : 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300'
                }`}
              >
                {cloudSyncStatus === 'syncing' ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : cloudSyncStatus === 'error' ? (
                  <CloudOff className="h-3 w-3" />
                ) : (
                  <Cloud className="h-3 w-3" />
                )}
                <span className="hidden sm:inline">
                  {cloudSyncStatus === 'syncing'
                    ? 'Syncing'
                    : cloudSyncStatus === 'error'
                      ? 'Offline'
                      : 'Synced'}
                </span>
              </span>
            )}
            <button
              type="button"
              aria-label="Switch or add profile"
              onClick={() => onOpenProfileModal('list')}
              className="inline-flex min-h-[36px] max-w-[110px] items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300"
            >
              <User className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate">{displayName}</span>
              <ChevronDown className="h-3 w-3 shrink-0 text-slate-400" />
            </button>
            <span className="rounded-full border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-emerald-400">
              Goal {state.profile.targetWeightKg} kg
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md px-4 pt-4">
        {isLoading ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-sm text-slate-400">
            Loading fitness data...
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200"
          >
            {error}
          </div>
        ) : (
          <>
            {activeTab === 'today' && (
              <TodayView
                cloudSyncCode={cloudSyncCode}
                activeProfileId={activeProfileId}
              />
            )}
            {activeTab === 'training' && <TrainingView />}
            {activeTab === 'progress' && (
              <ProgressView
                cloudSyncCode={cloudSyncCode}
                activeProfileId={activeProfileId}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsView
                activeProfileId={activeProfileId}
                activeProfileName={displayName}
                isSeededDefaultProfile={activeProfileSummary.isSeededDefault}
                onOpenProfileSwitcher={onOpenProfileModal}
                cloudSync={settingsCloudSync}
              />
            )}
          </>
        )}
      </main>

      <BottomNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <WeighInModal
        isOpen={showAutoSaturdayWeighIn}
        onClose={() => setSatModalDismissedDate(todayIso)}
        defaultDate={todayIso}
        initialWeightKg={currentWeightKg}
        onSave={addOrUpdateWeighIn}
      />
    </div>
  );
}

export function App({ repository, initialTab = 'today', initialDate }: AppProps) {
  const [profiles, setProfiles] = useState<ProfileSummary[]>(() =>
    loadProfiles(),
  );
  const [activeProfileId, setActiveProfileIdState] = useState<string>(() =>
    getActiveProfileId(loadProfiles()),
  );
  const [profileModalOpen, setProfileModalOpen] = useState<boolean>(() =>
    hasSetupQueryFlag(),
  );
  const [profileModalMode, setProfileModalMode] = useState<'list' | 'create'>(
    () => (hasSetupQueryFlag() ? 'create' : 'list'),
  );
  const [cloudSyncCode, setCloudSyncCode] = useState<string>(() =>
    getStoredCloudSyncCode(),
  );
  const [cloudSyncStatus, setCloudSyncStatus] = useState<
    'idle' | 'syncing' | 'synced' | 'error'
  >(() => (getStoredCloudSyncCode().trim().length >= 6 ? 'synced' : 'idle'));
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<string | null>(
    () => getCloudSyncMeta().lastSyncedAt ?? null,
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  const repoCacheRef = useRef<Map<string, FitnessStorageAdapter>>(new Map());

  const activeProfileSummary = useMemo(
    () =>
      profiles.find((p) => p.id === activeProfileId) ??
      profiles[0] ?? {
        id: 'default',
        name: 'AJ',
        isSeededDefault: true,
        createdAt: '2026-11-24T00:00:00.000Z',
      },
    [profiles, activeProfileId],
  );

  const resolvedRepository = useMemo<FitnessStorageAdapter | undefined>(() => {
    if (repository) {
      return repository;
    }
    const existing = repoCacheRef.current.get(activeProfileSummary.id);
    if (existing) {
      return existing;
    }
    const created = createRepositoryForProfile(activeProfileSummary);
    repoCacheRef.current.set(activeProfileSummary.id, created);
    return created;
  }, [repository, activeProfileSummary]);

  const handleOpenProfileModal = useCallback((mode: 'list' | 'create') => {
    setProfileModalMode(mode);
    setProfileModalOpen(true);
  }, []);

  const handleCloseProfileModal = useCallback(() => {
    setProfileModalOpen(false);
    clearSetupQueryFlag();
  }, []);

  const handleSelectProfile = useCallback((profileId: string) => {
    setActiveProfileId(profileId);
    setActiveProfileIdState(profileId);
  }, []);

  const handleCreateProfile = useCallback(
    async (profile: UserProfile, targets: MacroTargets) => {
      const {
        summary,
        profiles: nextProfiles,
        repository: createdRepo,
      } = await createNewProfileWithState(profile, targets);
      repoCacheRef.current.set(summary.id, createdRepo);
      setProfiles(nextProfiles);
      setActiveProfileIdState(summary.id);
      clearSetupQueryFlag();
    },
    [],
  );

  const handleDeleteProfile = useCallback(
    (profileId: string) => {
      const { profiles: nextProfiles, nextActiveId } =
        deleteProfileFromRegistry(profileId);
      repoCacheRef.current.delete(profileId);
      setProfiles(nextProfiles);
      setActiveProfileIdState(nextActiveId);
      if (!repository && cloudSyncCode.trim().length >= 6) {
        void deleteProfileFromCloud(cloudSyncCode, profileId).catch(
          () => undefined,
        );
      }
    },
    [repository, cloudSyncCode],
  );

  const getRepoForSync = useCallback(
    (profile: ProfileSummary): FitnessStorageAdapter => {
      if (repository && profile.id === activeProfileSummary.id) {
        return repository;
      }
      const existing = repoCacheRef.current.get(profile.id);
      if (existing) {
        return existing;
      }
      const created = createRepositoryForProfile(profile);
      repoCacheRef.current.set(profile.id, created);
      return created;
    },
    [repository, activeProfileSummary.id],
  );

  const handleRunCloudSync = useCallback(
    async (codeOverride?: string) => {
      const code = (codeOverride ?? cloudSyncCode).trim();
      if (code.length < 6) {
        return;
      }
      if (syncInFlightRef.current) {
        await syncInFlightRef.current;
        return;
      }
      const task = (async () => {
        setCloudSyncStatus('syncing');
        setCloudSyncError(null);
        try {
          const result = await syncAllProfilesWithCloud({
            syncCode: code,
            activeProfileId: activeProfileSummary.id,
            getRepositoryForProfile: getRepoForSync,
          });
          setProfiles(result.profiles);
          setCloudLastSyncedAt(result.syncedAt);
          setCloudSyncStatus('synced');
        } catch (err: unknown) {
          setCloudSyncStatus('error');
          setCloudSyncError(
            err instanceof Error ? err.message : 'Cloud sync failed.',
          );
          throw err;
        } finally {
          syncInFlightRef.current = null;
        }
      })();
      syncInFlightRef.current = task;
      await task.catch(() => undefined);
    },
    [cloudSyncCode, activeProfileSummary.id, getRepoForSync],
  );

  const handleConnectCloudSync = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (trimmed.length < 6) {
        throw new Error('Sync code must be at least 6 characters.');
      }
      setStoredCloudSyncCode(trimmed);
      setCloudSyncCode(trimmed);
      setCloudSyncStatus('syncing');
      setCloudSyncError(null);
      try {
        const result = await syncAllProfilesWithCloud({
          syncCode: trimmed,
          activeProfileId: activeProfileSummary.id,
          getRepositoryForProfile: getRepoForSync,
        });
        setProfiles(result.profiles);
        setCloudLastSyncedAt(result.syncedAt);
        setCloudSyncStatus('synced');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Cloud sync failed.';
        setCloudSyncStatus('error');
        setCloudSyncError(msg);
        throw err;
      }
    },
    [activeProfileSummary.id, getRepoForSync],
  );

  const handleDisconnectCloudSync = useCallback(() => {
    clearStoredCloudSyncCode();
    setCloudSyncCode('');
    setCloudSyncStatus('idle');
    setCloudSyncError(null);
  }, []);

  const handleListCloudSnapshots = useCallback(async () => {
    const code = cloudSyncCode.trim();
    if (code.length < 6) {
      throw new Error('Enable Cloud Sync first to view snapshots.');
    }
    return listCloudSnapshots(code, activeProfileSummary.id);
  }, [cloudSyncCode, activeProfileSummary.id]);

  const handleRestoreCloudSnapshot = useCallback(
    async (snapshotId: number) => {
      const code = cloudSyncCode.trim();
      if (code.length < 6) {
        throw new Error('Enable Cloud Sync first to restore snapshots.');
      }
      const repo = resolvedRepository ?? getRepoForSync(activeProfileSummary);
      await restoreCloudSnapshot({
        syncCode: code,
        profileId: activeProfileSummary.id,
        snapshotId,
        repo,
      });
      setCloudLastSyncedAt(new Date().toISOString());
      setCloudSyncStatus('synced');
      setCloudSyncError(null);
    },
    [cloudSyncCode, resolvedRepository, getRepoForSync, activeProfileSummary],
  );

  const handleSyncProfileName = useCallback(
    (profileId: string, name: string) => {
      if (repository) return;
      const updated = renameProfileInRegistry(profileId, name);
      setProfiles(updated);
    },
    [repository],
  );

  return (
    <FitnessProvider
      repository={resolvedRepository}
      initialDate={initialDate}
    >
      <AppShell
        initialTab={initialTab}
        profiles={profiles}
        activeProfileId={activeProfileSummary.id}
        activeProfileSummary={activeProfileSummary}
        hasCustomRepository={Boolean(repository)}
        cloudSyncCode={cloudSyncCode}
        cloudSyncStatus={cloudSyncStatus}
        cloudLastSyncedAt={cloudLastSyncedAt}
        cloudSyncError={cloudSyncError}
        onRunCloudSync={handleRunCloudSync}
        onConnectCloudSync={handleConnectCloudSync}
        onDisconnectCloudSync={handleDisconnectCloudSync}
        onListCloudSnapshots={handleListCloudSnapshots}
        onRestoreCloudSnapshot={handleRestoreCloudSnapshot}
        onOpenProfileModal={handleOpenProfileModal}
        onSyncProfileName={handleSyncProfileName}
      />
      <ProfileSwitcherModal
        isOpen={profileModalOpen}
        initialMode={profileModalMode}
        profiles={profiles}
        activeProfileId={activeProfileSummary.id}
        onClose={handleCloseProfileModal}
        onSelectProfile={handleSelectProfile}
        onCreateProfile={handleCreateProfile}
        onDeleteProfile={handleDeleteProfile}
      />
    </FitnessProvider>
  );
}

export default App;
