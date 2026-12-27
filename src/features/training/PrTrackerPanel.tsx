import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Dumbbell,
  Search,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {
  computeExercisePrRecords,
  type ExercisePrRecord,
} from '../../domain/prTracker';
import type { IsoDate } from '../../domain/types';
import { useFitness } from '../../state/FitnessContext';

export interface PrTrackerPanelProps {
  referenceDate: IsoDate;
  onSelectDate?: (date: IsoDate) => void;
}

type PrFilterMode = 'all' | 'ready' | 'barbell' | 'dumbbell' | 'bodyweight';

const FILTER_OPTIONS: { id: PrFilterMode; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'ready', label: 'Ready to Progress' },
  { id: 'barbell', label: 'Barbell' },
  { id: 'dumbbell', label: 'Dumbbell' },
  { id: 'bodyweight', label: 'Bodyweight' },
];

function formatKg(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? `${rounded}` : `${rounded}`;
}

function getFilteredRecords(
  records: readonly ExercisePrRecord[],
  filter: PrFilterMode,
  query: string,
): ExercisePrRecord[] {
  const normalizedQuery = query.trim().toLowerCase();
  return records.filter((record) => {
    if (filter === 'ready' && record.progressionStatus !== 'ready_to_progress') {
      return false;
    }
    if (
      (filter === 'barbell' ||
        filter === 'dumbbell' ||
        filter === 'bodyweight') &&
      record.equipment !== filter
    ) {
      return false;
    }
    if (normalizedQuery.length > 0) {
      const matchesName = record.name.toLowerCase().includes(normalizedQuery);
      const matchesEquipment = record.equipment
        .toLowerCase()
        .includes(normalizedQuery);
      return matchesName || matchesEquipment;
    }
    return true;
  });
}

export function PrTrackerPanel({
  referenceDate,
  onSelectDate,
}: PrTrackerPanelProps) {
  const { state } = useFitness();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<PrFilterMode>('all');
  const [expandedById, setExpandedById] = useState<Record<string, boolean>>({});

  const records = useMemo(
    () => computeExercisePrRecords(state.workouts, referenceDate),
    [state.workouts, referenceDate],
  );

  const readyToIncreaseCount = useMemo(
    () =>
      records.filter((r) => r.progressionStatus === 'ready_to_progress').length,
    [records],
  );

  const totalLoggedSessions = useMemo(() => {
    const dates = new Set<IsoDate>();
    for (const workout of state.workouts) {
      if (referenceDate && workout.date > referenceDate) continue;
      const hasQualifyingSet = workout.exercises.some((ex) =>
        ex.sets.some((set) => {
          if (!set.completed) return false;
          if (
            set.reps === null ||
            !Number.isFinite(set.reps) ||
            set.reps <= 0
          ) {
            return false;
          }
          if (ex.equipment === 'bodyweight') {
            return (
              set.weightKg === null ||
              (Number.isFinite(set.weightKg) && set.weightKg >= 0)
            );
          }
          return (
            set.weightKg !== null &&
            Number.isFinite(set.weightKg) &&
            set.weightKg > 0
          );
        }),
      );
      if (hasQualifyingSet) {
        dates.add(workout.date);
      }
    }
    return dates.size;
  }, [state.workouts, referenceDate]);

  const filteredRecords = useMemo(
    () => getFilteredRecords(records, activeFilter, searchQuery),
    [records, activeFilter, searchQuery],
  );

  const toggleHistory = (exerciseId: string) => {
    setExpandedById((prev) => ({
      ...prev,
      [exerciseId]: !prev[exerciseId],
    }));
  };

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-4">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300">
            <Trophy className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-base font-bold text-slate-100">
              PR Tracker &amp; Weight Progression
            </h2>
            <p className="text-xs text-slate-400">
              Hit the top of your target rep range on all sets to unlock your
              next weight bump (+2.5 kg barbell, +2 kg dumbbell).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] font-medium text-slate-400">
              Tracked Lifts
            </div>
            <div className="mt-1 text-lg font-bold text-slate-100">
              {records.length}
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div className="text-[11px] font-medium text-emerald-300">
              Ready to Increase
            </div>
            <div className="mt-1 text-lg font-bold text-emerald-300">
              {readyToIncreaseCount}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] font-medium text-slate-400">
              Total Logged Sessions
            </div>
            <div className="mt-1 text-lg font-bold text-slate-100">
              {totalLoggedSessions}
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search tracked lifts"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tracked lifts (e.g. Squat, Bench)..."
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-slate-950/80 pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filter tracked lifts"
          >
            {FILTER_OPTIONS.map((option) => {
              const isActive = activeFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setActiveFilter(option.id)}
                  className={`min-h-[36px] rounded-full border px-3 text-xs font-semibold transition-colors ${
                    isActive
                      ? option.id === 'ready'
                        ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                        : 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                      : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-600 hover:text-slate-100'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {records.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900/60 p-6 text-center space-y-2">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-800 text-slate-400">
            <Dumbbell className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-100">
            No PRs tracked yet
          </h3>
          <p className="mx-auto max-w-md text-xs text-slate-400">
            Log completed sets in Daily Log to track your personal records,
            estimated 1RMs, and automatic weight progression targets.
          </p>
        </div>
      ) : filteredRecords.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-center space-y-2.5">
          <p className="text-xs text-slate-400">
            No tracked lifts match your search or filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setActiveFilter('all');
            }}
            className="min-h-[36px] rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((record) => {
            const isReady = record.progressionStatus === 'ready_to_progress';
            const isExpanded = Boolean(expandedById[record.exerciseId]);
            const recentFive = [...record.recentHistory].slice(-5).reverse();

            return (
              <article
                key={record.exerciseId}
                className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                      <Dumbbell className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold text-slate-100">
                        {record.name}
                      </h3>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                        <span className="rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 capitalize text-slate-300">
                          {record.equipment}
                        </span>
                        <span>
                          {record.sessionsCount}{' '}
                          {record.sessionsCount === 1 ? 'session' : 'sessions'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {record.recentHistory.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleHistory(record.exerciseId)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-700 bg-slate-800/80 px-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                    >
                      <span>History ({record.recentHistory.length})</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  )}
                </div>

                {isReady ? (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                        Ready to Progress
                      </span>
                      {record.nextTargetWeightKg !== null &&
                        record.incrementKg > 0 && (
                          <span className="text-xs font-semibold text-emerald-200">
                            Next: {formatKg(record.nextTargetWeightKg)} kg (+
                            {formatKg(record.incrementKg)} kg)
                          </span>
                        )}
                    </div>
                    <p className="text-xs text-emerald-100/90">
                      {record.progressionCue}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-cyan-500/25 bg-slate-950/60 p-3 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-full bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                        {record.progressionStatus === 'first_log'
                          ? 'First Log'
                          : 'Build Reps'}
                      </span>
                      <span className="text-xs font-semibold text-slate-200">
                        {record.nextTargetWeightKg !== null &&
                        record.nextTargetWeightKg > 0
                          ? `Target: ${formatKg(record.nextTargetWeightKg)} kg`
                          : 'Bodyweight target'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      {record.progressionCue}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Best Weight
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-amber-300">
                      {record.bestWeightKg > 0
                        ? `${formatKg(record.bestWeightKg)} kg × ${record.bestWeightReps}`
                        : `${record.bestWeightReps} reps`}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {record.bestWeightDate}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Est. 1RM
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-100">
                      {record.bestEstOneRmKg > 0
                        ? `${formatKg(record.bestEstOneRmKg)} kg`
                        : 'Bodyweight'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {record.bestEstOneRmKg > 0
                        ? record.bestEstOneRmDate
                        : 'Rep-based'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="text-[11px] font-medium text-slate-400">
                      Last Logged
                    </div>
                    <div className="mt-0.5 text-sm font-bold text-slate-100">
                      {record.lastRepsSummary}
                    </div>
                    <div className="mt-0.5">
                      <button
                        type="button"
                        disabled={!onSelectDate}
                        onClick={() => onSelectDate?.(record.lastSessionDate)}
                        className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                          onSelectDate
                            ? 'text-cyan-300 hover:text-cyan-200 hover:underline'
                            : 'cursor-default text-slate-500'
                        }`}
                      >
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        <span>{record.lastSessionDate}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {isExpanded && recentFive.length > 0 && (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Recent Sessions
                    </div>
                    <ul className="divide-y divide-slate-800/80">
                      {recentFive.map((point) => (
                        <li
                          key={point.date}
                          className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-xs first:pt-0.5 last:pb-0"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-slate-400">
                              {point.date}
                            </span>
                            <span className="font-semibold text-slate-100">
                              {point.maxWeightKg > 0
                                ? `${formatKg(point.maxWeightKg)} kg × ${point.bestRepsAtMaxWeight}`
                                : `${point.bestRepsAtMaxWeight} reps`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="text-slate-400">
                              {point.estOneRmKg > 0
                                ? `Est. 1RM ${formatKg(point.estOneRmKg)} kg`
                                : 'Bodyweight'}
                            </span>
                            {point.hitAllTopReps && (
                              <CheckCircle2
                                className="h-3.5 w-3.5 text-emerald-400"
                                aria-label="Hit top reps on all sets"
                              />
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
