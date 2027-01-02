import { Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AdherenceBarChart } from '../../components/AdherenceBarChart';
import { WeightTrendChart } from '../../components/WeightTrendChart';
import { WorkoutComplianceCalendar } from '../../components/WorkoutComplianceCalendar';
import {
  computeConsistencyStreaks,
  computeDailyAdherenceSeries,
  computeStrengthProgressionSummary,
  computeWeeklyReport,
  expectedTrajectoryWeight,
} from '../../domain/progress';
import { formatIsoDateLocal, getDayTypeForDate } from '../../domain/training';
import type { FitnessAppState, WeighInEntry } from '../../domain/types';
import {
  downloadCombinedRemindersIcs,
  downloadDailyCheckInIcs,
  downloadSaturdayWeighInIcs,
  evaluateForegroundReminders,
} from '../../services/notifications/reminderService';
import {
  getLocalStorageKeyForProfile,
  loadProfiles,
} from '../../services/storage';
import { useFitness } from '../../state/FitnessContext';
import { MiFitnessSyncModal } from '../integrations/MiFitnessSyncModal';
import { WeeklyReportCard } from './WeeklyReportCard';
import { WeighInModal } from './WeighInModal';

export interface ProgressViewProps {
  now?: Date;
  cloudSyncCode?: string;
  activeProfileId?: string;
}

export function ProgressView({
  now,
}: ProgressViewProps = {}) {
  const {
    state,
    selectedDate,
    currentWeightKg,
    addOrUpdateWeighIn,
    deleteWeighIn,
    updateTargets,
    updateSettings,
  } = useFitness();

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<WeighInEntry | null>(null);
  const [scaleSyncOpen, setScaleSyncOpen] = useState<boolean>(false);
  const [bannerDismissedForDate, setBannerDismissedForDate] = useState<
    string | null
  >(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
  const [historyFeedback, setHistoryFeedback] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const isDeletingRef = useRef<boolean>(false);

  useEffect(() => {
    if (!state.initialized || !state.settings.notificationsEnabled) {
      return;
    }
    void evaluateForegroundReminders({
      now,
      settings: state.settings,
      onUpdateSettings: updateSettings,
    });
  }, [
    now,
    state.initialized,
    state.settings,
    updateSettings,
  ]);

  const progressDate = now ? formatIsoDateLocal(now) : selectedDate;

  const isSaturday = useMemo(() => {
    try {
      return getDayTypeForDate(progressDate) === 'offday_sat_lower';
    } catch {
      return false;
    }
  }, [progressDate]);

  const todayWeighIn = useMemo(
    () => state.weighIns.find((w) => w.date === progressDate) ?? null,
    [progressDate, state.weighIns],
  );

  const expected = expectedTrajectoryWeight(progressDate, state.profile);

  const report = useMemo(
    () =>
      computeWeeklyReport({
        endDate: progressDate,
        profile: state.profile,
        targets: state.targets,
        meals: state.meals,
        workouts: state.workouts,
        weighIns: state.weighIns,
      }),
    [
      progressDate,
      state.meals,
      state.profile,
      state.targets,
      state.weighIns,
      state.workouts,
    ],
  );

  const adherenceSeries = useMemo(
    () =>
      computeDailyAdherenceSeries(
        state.meals,
        state.targets,
        progressDate,
        7,
      ),
    [progressDate, state.meals, state.targets],
  );

  const sortedHistory = useMemo(
    () =>
      [...state.weighIns].sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        return dateCmp !== 0 ? dateCmp : b.createdAt.localeCompare(a.createdAt);
      }),
    [state.weighIns],
  );

  const bodyCompHistory = useMemo(
    () =>
      sortedHistory.filter(
        (entry) => entry.bodyComp && Object.keys(entry.bodyComp).length > 0,
      ),
    [sortedHistory],
  );
  const latestBodyCompEntry = bodyCompHistory[0] ?? null;
  const previousBodyCompEntry = bodyCompHistory[1] ?? null;

  const streaks = useMemo(
    () =>
      computeConsistencyStreaks({
        meals: state.meals,
        workouts: state.workouts,
        weeklyPlan: state.weeklyPlan,
        endDate: progressDate,
      }),
    [state.meals, state.workouts, state.weeklyPlan, progressDate],
  );

  const strengthSummary = useMemo(
    () => computeStrengthProgressionSummary(state.workouts).slice(0, 5),
    [state.workouts],
  );

  const householdStreaks = useMemo(() => {
    const profiles = loadProfiles();
    if (profiles.length <= 1 || typeof localStorage === 'undefined') {
      return [];
    }
    return profiles
      .map((p) => {
        try {
          const raw = localStorage.getItem(getLocalStorageKeyForProfile(p.id));
          if (!raw) return null;
          const parsed = JSON.parse(raw) as FitnessAppState;
          if (!parsed?.initialized) return null;
          const s = computeConsistencyStreaks({
            meals: parsed.meals ?? [],
            workouts: parsed.workouts ?? [],
            weeklyPlan: parsed.weeklyPlan,
            endDate: progressDate,
          });
          return {
            id: p.id,
            name: parsed.profile?.name?.trim() || p.name,
            ...s,
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [progressDate]);

  const openAddModal = () => {
    setEditingEntry(null);
    setIsModalOpen(true);
  };

  const openEditModal = (entry: WeighInEntry) => {
    setEditingEntry(entry);
    setIsModalOpen(true);
  };

  const handleConfirmDelete = async (entry: WeighInEntry) => {
    if (isDeletingRef.current) {
      return;
    }
    isDeletingRef.current = true;
    setIsDeletingId(entry.id);
    setHistoryFeedback(null);
    setHistoryError(null);
    try {
      await deleteWeighIn(entry.id);
      setHistoryFeedback(`Deleted weigh-in for ${entry.date}.`);
    } catch (err: unknown) {
      setHistoryError(
        err instanceof Error ? err.message : 'Failed to delete weigh-in.',
      );
    } finally {
      isDeletingRef.current = false;
      setIsDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const showSaturdayPrompt =
    isSaturday && !todayWeighIn && bannerDismissedForDate !== progressDate;

  return (
    <section className="space-y-4">
      {/* Saturday 7:00 AM Fasted Weigh-In Banner */}
      {showSaturdayPrompt && (
        <div
          role="region"
          aria-label="Saturday 7:00 AM Weigh-In Prompt"
          className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-950/30 p-4"
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold uppercase tracking-wide text-amber-300">
              Saturday 7:00 AM Check-In
            </div>
            <p className="text-sm font-medium text-slate-100">
              Morning weigh-in &amp; weekly progress report ready.
            </p>
            <p className="text-xs text-slate-300">
              Log your fasted weight in kg to update your June 2027 trajectory
              and Week {state.targets.weekNumber + 1} targets.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[44px] flex-1 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
            >
              Log Weigh-In
            </button>
            <button
              type="button"
              onClick={() => setBannerDismissedForDate(progressDate)}
              className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800/80 px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-700"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {isSaturday && todayWeighIn && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-3">
          <div className="text-xs text-emerald-200">
            Saturday weigh-in logged:{' '}
            <strong className="tabular-nums text-emerald-300">
              {todayWeighIn.weightKg.toFixed(1)} kg
            </strong>
          </div>
          <button
            type="button"
            onClick={() => openEditModal(todayWeighIn)}
            className="min-h-[44px] rounded-xl border border-emerald-500/40 px-3 text-xs font-medium text-emerald-300 transition-colors hover:bg-emerald-500/15"
          >
            Edit Today&apos;s Weigh-In
          </button>
        </div>
      )}

      {/* Weight Trajectory & Trend Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Weight Trajectory
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setScaleSyncOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-200 transition-colors hover:bg-cyan-500/25"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Report
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[40px] rounded-xl bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              Log Weigh-In
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-slate-800/70 p-2">
            <div className="text-xs text-slate-400">Current</div>
            <div className="text-sm font-semibold tabular-nums text-slate-100">
              {currentWeightKg.toFixed(1)} kg
            </div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-2">
            <div className="text-xs text-slate-400">Trajectory</div>
            <div className="text-sm font-semibold tabular-nums text-cyan-400">
              {expected.toFixed(1)} kg
            </div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-2">
            <div className="text-xs text-slate-400">Goal</div>
            <div className="text-sm font-semibold tabular-nums text-emerald-400">
              {state.profile.targetWeightKg.toFixed(1)} kg
            </div>
          </div>
        </div>

        <WeightTrendChart
          profile={state.profile}
          weighIns={state.weighIns}
          referenceDate={progressDate}
        />
      </div>

      {/* Scale Body Composition Card */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              Body Composition
            </h2>
            <p className="text-[11px] text-slate-400">
              {latestBodyCompEntry
                ? `Latest scale report · ${latestBodyCompEntry.date}`
                : 'Upload your scale body composition report to track every metric'}
            </p>
          </div>
          {latestBodyCompEntry?.bodyComp && (
            <div className="flex flex-wrap items-center gap-1.5">
              {latestBodyCompEntry.bodyComp.bodyScore !== undefined && (
                <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-emerald-300">
                  Score {latestBodyCompEntry.bodyComp.bodyScore}/100
                </span>
              )}
              {latestBodyCompEntry.bodyComp.bodyType && (
                <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                  {latestBodyCompEntry.bodyComp.bodyType}
                </span>
              )}
            </div>
          )}
        </div>

        {latestBodyCompEntry?.bodyComp ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              {latestBodyCompEntry.bodyComp.bodyFatPct !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Body Fat</div>
                  <div className="text-sm font-semibold tabular-nums text-amber-300">
                    {latestBodyCompEntry.bodyComp.bodyFatPct.toFixed(1)}%
                  </div>
                  {latestBodyCompEntry.bodyComp.fatMassKg !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.fatMassKg.toFixed(1)} kg
                    </div>
                  )}
                  {previousBodyCompEntry?.bodyComp?.bodyFatPct !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.bodyFatPct -
                        previousBodyCompEntry.bodyComp.bodyFatPct >=
                      0
                        ? '+'
                        : ''}
                      {(
                        latestBodyCompEntry.bodyComp.bodyFatPct -
                        previousBodyCompEntry.bodyComp.bodyFatPct
                      ).toFixed(1)}
                      %
                    </div>
                  )}
                </div>
              )}
              {latestBodyCompEntry.bodyComp.muscleMassKg !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Muscle Mass</div>
                  <div className="text-sm font-semibold tabular-nums text-emerald-300">
                    {latestBodyCompEntry.bodyComp.muscleMassKg.toFixed(1)} kg
                  </div>
                  {latestBodyCompEntry.bodyComp.musclePct !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.musclePct.toFixed(1).replace(/\.0$/, '')}%
                    </div>
                  )}
                  {previousBodyCompEntry?.bodyComp?.muscleMassKg !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.muscleMassKg -
                        previousBodyCompEntry.bodyComp.muscleMassKg >=
                      0
                        ? '+'
                        : ''}
                      {(
                        latestBodyCompEntry.bodyComp.muscleMassKg -
                        previousBodyCompEntry.bodyComp.muscleMassKg
                      ).toFixed(1)}{' '}
                      kg
                    </div>
                  )}
                </div>
              )}
              {latestBodyCompEntry.bodyComp.skeletalMuscleMassKg !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Skeletal Muscle</div>
                  <div className="text-sm font-semibold tabular-nums text-emerald-200">
                    {latestBodyCompEntry.bodyComp.skeletalMuscleMassKg.toFixed(1)} kg
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.waterPct !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Body Water</div>
                  <div className="text-sm font-semibold tabular-nums text-cyan-300">
                    {latestBodyCompEntry.bodyComp.waterPct.toFixed(1)}%
                  </div>
                  {latestBodyCompEntry.bodyComp.waterMassKg !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.waterMassKg.toFixed(1)} kg
                    </div>
                  )}
                </div>
              )}
              {latestBodyCompEntry.bodyComp.proteinPct !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Protein</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.proteinPct.toFixed(1)}%
                  </div>
                  {latestBodyCompEntry.bodyComp.proteinMassKg !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.proteinMassKg.toFixed(1)} kg
                    </div>
                  )}
                </div>
              )}
              {latestBodyCompEntry.bodyComp.boneMassKg !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Bone Mineral</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.boneMassKg.toFixed(1)} kg
                  </div>
                  {latestBodyCompEntry.bodyComp.bonePct !== undefined && (
                    <div className="text-[10px] tabular-nums text-slate-400">
                      {latestBodyCompEntry.bodyComp.bonePct.toFixed(1).replace(/\.0$/, '')}%
                    </div>
                  )}
                </div>
              )}
              {latestBodyCompEntry.bodyComp.leanBodyMassKg !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Fat-Free Weight</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.leanBodyMassKg.toFixed(1)} kg
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.visceralFat !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Visceral Fat</div>
                  <div
                    className={`text-sm font-semibold tabular-nums ${
                      latestBodyCompEntry.bodyComp.visceralFat >= 10
                        ? 'text-amber-300'
                        : 'text-slate-100'
                    }`}
                  >
                    {latestBodyCompEntry.bodyComp.visceralFat}
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.bmrKcal !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">BMR</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.bmrKcal} kcal
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.bmi !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">BMI</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.bmi.toFixed(1)}
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.waistHipRatio !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Waist-to-Hip</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.waistHipRatio.toFixed(2)}
                  </div>
                </div>
              )}
              {latestBodyCompEntry.bodyComp.metabolicAge !== undefined && (
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2">
                  <div className="text-[10px] text-slate-400">Body Age</div>
                  <div className="text-sm font-semibold tabular-nums text-slate-100">
                    {latestBodyCompEntry.bodyComp.metabolicAge}y
                  </div>
                </div>
              )}
            </div>

            {(latestBodyCompEntry.bodyComp.standardWeightKg !== undefined ||
              latestBodyCompEntry.bodyComp.weightControlKg !== undefined ||
              latestBodyCompEntry.bodyComp.fatControlKg !== undefined ||
              latestBodyCompEntry.bodyComp.muscleControl !== undefined) && (
              <div className="space-y-2 rounded-xl border border-slate-800/90 bg-slate-950/60 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Scale Weight Suggestions
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {latestBodyCompEntry.bodyComp.standardWeightKg !== undefined && (
                    <div className="flex items-center justify-between rounded-lg bg-slate-900/80 px-2.5 py-1.5">
                      <span className="text-slate-400">Standard</span>
                      <span className="font-semibold tabular-nums text-slate-100">
                        {latestBodyCompEntry.bodyComp.standardWeightKg.toFixed(1)} kg
                      </span>
                    </div>
                  )}
                  {latestBodyCompEntry.bodyComp.weightControlKg !== undefined && (
                    <div className="flex items-center justify-between rounded-lg bg-slate-900/80 px-2.5 py-1.5">
                      <span className="text-slate-400">Weight ctrl</span>
                      <span className="font-semibold tabular-nums text-cyan-300">
                        {latestBodyCompEntry.bodyComp.weightControlKg > 0 ? '+' : ''}
                        {latestBodyCompEntry.bodyComp.weightControlKg.toFixed(1)} kg
                      </span>
                    </div>
                  )}
                  {latestBodyCompEntry.bodyComp.fatControlKg !== undefined && (
                    <div className="flex items-center justify-between rounded-lg bg-slate-900/80 px-2.5 py-1.5">
                      <span className="text-slate-400">Fat ctrl</span>
                      <span className="font-semibold tabular-nums text-amber-300">
                        {latestBodyCompEntry.bodyComp.fatControlKg > 0 ? '+' : ''}
                        {latestBodyCompEntry.bodyComp.fatControlKg.toFixed(1)} kg
                      </span>
                    </div>
                  )}
                  {latestBodyCompEntry.bodyComp.muscleControl !== undefined && (
                    <div className="flex items-center justify-between rounded-lg bg-slate-900/80 px-2.5 py-1.5">
                      <span className="text-slate-400">Muscle ctrl</span>
                      <span className="font-semibold text-emerald-300">
                        {latestBodyCompEntry.bodyComp.muscleControl}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : null}

        <button
          type="button"
          onClick={() => setScaleSyncOpen(true)}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
        >
          <Upload className="h-3.5 w-3.5" />
          Upload Scale Report
        </button>
      </div>

      {/* Automated Weekly Report Card */}
      <WeeklyReportCard
        report={report}
        profile={state.profile}
        currentTargets={state.targets}
        onApplyNextWeekTargets={updateTargets}
      />

      {/* Workout Plan Compliance Calendar */}
      <WorkoutComplianceCalendar
        todayIso={progressDate}
        activeDate={progressDate}
      />

      {/* Consistency Streaks & Strength Progress */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <h2 className="text-sm font-semibold text-slate-100">
          Streaks &amp; Strength Progress
        </h2>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl bg-slate-800/70 p-3">
            <div className="text-xs text-slate-400">Meal Logging Streak</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-emerald-400">
              {streaks.mealStreakDays}{' '}
              {streaks.mealStreakDays === 1 ? 'day' : 'days'}
            </div>
          </div>
          <div className="rounded-xl bg-slate-800/70 p-3">
            <div className="text-xs text-slate-400">7-Day Plan Compliance</div>
            <div className="mt-0.5 text-sm font-semibold tabular-nums text-cyan-400">
              {streaks.weeklyCompliantDays}/7 days
            </div>
          </div>
        </div>

        {householdStreaks.length > 1 && (
          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-xs font-semibold text-slate-200">
              Household Consistency
            </div>
            <div className="space-y-1 text-xs">
              {householdStreaks.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between text-slate-300"
                >
                  <span className="font-medium text-slate-100">
                    {member.name}
                  </span>
                  <span className="tabular-nums text-slate-400">
                    {member.mealStreakDays}d streak ·{' '}
                    {member.weeklyCompliantDays}/7 workouts
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {strengthSummary.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-xs font-semibold text-slate-200">
              Top Strength Lifts (Est. 1RM)
            </div>
            <ul className="space-y-1.5 text-xs">
              {strengthSummary.map((lift) => (
                <li
                  key={lift.exerciseId}
                  className="flex flex-wrap items-center justify-between gap-2 text-slate-300"
                >
                  <span className="font-medium text-slate-100">
                    {lift.name}
                  </span>
                  <span className="tabular-nums text-emerald-400">
                    {lift.startWeightKg} → {lift.bestWeightKg} kg · Est 1RM{' '}
                    {lift.bestEstOneRmKg} kg
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 7-Day Adherence Bar Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            7-Day Calorie &amp; Protein Adherence
          </h2>
          <span className="text-xs tabular-nums text-slate-400">
            Target {state.targets.calories} kcal · {state.targets.proteinG}g P
          </span>
        </div>
        <AdherenceBarChart
          series={adherenceSeries}
          targets={state.targets}
        />
      </div>

      {/* Weigh-In History */}
      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">
            Weigh-In History
          </h2>
          <span className="text-xs tabular-nums text-slate-400">
            {sortedHistory.length}{' '}
            {sortedHistory.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        {historyError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {historyError}
          </div>
        )}

        {historyFeedback && (
          <div
            role="status"
            className="rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs text-slate-200"
          >
            {historyFeedback}
          </div>
        )}

        {sortedHistory.length === 0 ? (
          <p className="text-xs text-slate-400">
            No weigh-ins recorded yet. Tap &ldquo;Log Morning Weigh-In&rdquo; to
            add your baseline weight.
          </p>
        ) : (
          <ul className="space-y-2">
            {sortedHistory.map((entry) => {
              const isConfirming = confirmDeleteId === entry.id;
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold tabular-nums text-slate-100">
                        {entry.weightKg.toFixed(1)} kg
                      </span>
                      <span className="text-xs tabular-nums text-slate-400">
                        {entry.date}
                      </span>
                      {entry.isFasted && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          Fasted
                        </span>
                      )}
                      {typeof entry.waistCm === 'number' && (
                        <span className="rounded-full bg-cyan-500/15 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                          Waist {entry.waistCm} cm
                        </span>
                      )}
                      {typeof entry.hipsCm === 'number' && (
                        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-300">
                          Hips {entry.hipsCm} cm
                        </span>
                      )}
                      {typeof entry.bodyComp?.bodyFatPct === 'number' && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium tabular-nums text-amber-300">
                          BF {entry.bodyComp.bodyFatPct.toFixed(1)}%
                        </span>
                      )}
                      {typeof entry.bodyComp?.muscleMassKg === 'number' && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium tabular-nums text-emerald-300">
                          Muscle {entry.bodyComp.muscleMassKg.toFixed(1)} kg
                        </span>
                      )}
                    </div>
                    {entry.notes && (
                      <p className="mt-1 truncate text-xs text-slate-400">
                        {entry.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Edit weigh-in ${entry.date}`}
                      onClick={() => openEditModal(entry)}
                      className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
                    >
                      Edit
                    </button>
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          disabled={isDeletingId === entry.id}
                          aria-label={`Confirm delete weigh-in ${entry.date}`}
                          onClick={() => void handleConfirmDelete(entry)}
                          className="min-h-[44px] rounded-xl bg-rose-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-rose-400 disabled:opacity-60"
                        >
                          {isDeletingId === entry.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingId === entry.id}
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-700 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete weigh-in ${entry.date}`}
                        onClick={() => {
                          setHistoryError(null);
                          setConfirmDeleteId(entry.id);
                        }}
                        className="min-h-[44px] rounded-xl border border-rose-500/35 bg-rose-950/30 px-3 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-950/60"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Quick .ics Calendar Reminders */}
      <div className="space-y-2.5 rounded-2xl border border-slate-800 bg-slate-900/80 p-4">
        <h2 className="text-sm font-semibold text-slate-100">
          Calendar Reminders (.ics)
        </h2>
        <p className="text-xs leading-relaxed text-slate-400">
          Add recurring alarms directly to Apple or Google Calendar for reliable
          reminders on iOS and Android PWAs.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={downloadCombinedRemindersIcs}
            className="min-h-[44px] flex-1 rounded-xl bg-cyan-500/15 px-3 text-xs font-semibold text-cyan-300 transition-colors hover:bg-cyan-500/25"
          >
            Combined Reminders (.ics)
          </button>
          <button
            type="button"
            onClick={downloadDailyCheckInIcs}
            className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
          >
            Daily 8:00 PM (.ics)
          </button>
          <button
            type="button"
            onClick={downloadSaturdayWeighInIcs}
            className="min-h-[44px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-700"
          >
            Saturday 7:00 AM (.ics)
          </button>
        </div>
      </div>

      <WeighInModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingEntry(null);
        }}
        defaultDate={progressDate}
        initialWeightKg={currentWeightKg}
        existingEntry={editingEntry}
        onSave={addOrUpdateWeighIn}
      />

      <MiFitnessSyncModal
        isOpen={scaleSyncOpen}
        onClose={() => setScaleSyncOpen(false)}
        mode="report_only"
        initialTab="report"
      />
    </section>
  );
}
