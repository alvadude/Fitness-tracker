import {
  Check,
  Clock,
  Dumbbell,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../components/Modal';
import type {
  IsoDate,
  WorkoutFocusSubtype,
  WorkoutPreset,
  WorkoutPresetCategory,
} from '../../domain/types';
import {
  WORKOUT_FOCUS_SUBTYPES,
  WORKOUT_PRESET_CATEGORIES,
} from '../../domain/workoutPresets';
import { useFitness } from '../../state/FitnessContext';

export interface PresetPickerModalProps {
  isOpen: boolean;
  targetDate: IsoDate;
  onClose: () => void;
  onSelectPreset: (preset: WorkoutPreset) => void | Promise<void>;
  onCreateCustomPreset?: () => void;
}

type CategoryFilter = 'all' | WorkoutPresetCategory;
type FocusFilter = 'all' | WorkoutFocusSubtype;

const CATEGORY_PILL_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-300',
  lower_body: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  accessories: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
};

const CATEGORY_ACTIVE_TAB_STYLES: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-400/60 bg-cyan-500 text-slate-950',
  lower_body: 'border-emerald-400/60 bg-emerald-500 text-slate-950',
  accessories: 'border-violet-400/60 bg-violet-500 text-slate-950',
};

const CATEGORY_CARD_ACCENT: Record<WorkoutPresetCategory, string> = {
  upper_body: 'border-cyan-500/25 hover:border-cyan-500/45',
  lower_body: 'border-emerald-500/25 hover:border-emerald-500/45',
  accessories: 'border-violet-500/25 hover:border-violet-500/45',
};

function getCategoryLabel(category: WorkoutPresetCategory): string {
  return (
    WORKOUT_PRESET_CATEGORIES.find((c) => c.id === category)?.label ?? category
  );
}

function getFocusMeta(focus: WorkoutFocusSubtype) {
  return WORKOUT_FOCUS_SUBTYPES.find((f) => f.id === focus);
}

function formatRepRange(min: number, max: number): string {
  return min === max ? `${min}` : `${min}–${max}`;
}

export function PresetPickerModal({
  isOpen,
  targetDate,
  onClose,
  onSelectPreset,
  onCreateCustomPreset,
}: PresetPickerModalProps) {
  const { workoutPresets } = useFitness();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [focusFilter, setFocusFilter] = useState<FocusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setCategoryFilter('all');
      setFocusFilter('all');
      setSearchQuery('');
      setSelectingId(null);
      setSelectError(null);
    }
  }, [isOpen]);

  const filteredPresets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return workoutPresets.filter((preset) => {
      if (categoryFilter !== 'all' && preset.category !== categoryFilter) {
        return false;
      }
      if (focusFilter !== 'all' && preset.focus !== focusFilter) {
        return false;
      }
      if (!query) {
        return true;
      }
      const categoryLabel = getCategoryLabel(preset.category).toLowerCase();
      const focusLabel = (getFocusMeta(preset.focus)?.label ?? '').toLowerCase();
      const matchesMeta =
        preset.name.toLowerCase().includes(query) ||
        (preset.description ?? '').toLowerCase().includes(query) ||
        categoryLabel.includes(query) ||
        focusLabel.includes(query);
      if (matchesMeta) {
        return true;
      }
      return preset.exercises.some((ex) =>
        ex.name.toLowerCase().includes(query),
      );
    });
  }, [workoutPresets, categoryFilter, focusFilter, searchQuery]);

  const handleUsePreset = async (preset: WorkoutPreset) => {
    setSelectError(null);
    setSelectingId(preset.id);
    try {
      await onSelectPreset(preset);
      onClose();
    } catch (err: unknown) {
      setSelectError(
        err instanceof Error
          ? err.message
          : 'Failed to load workout preset.',
      );
    } finally {
      setSelectingId(null);
    }
  };

  const handleClearFilters = () => {
    setCategoryFilter('all');
    setFocusFilter('all');
    setSearchQuery('');
  };

  const hasActiveFilters =
    categoryFilter !== 'all' ||
    focusFilter !== 'all' ||
    searchQuery.trim().length > 0;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Pick Workout · ${targetDate}`}
    >
      <div className="space-y-3.5">
        {onCreateCustomPreset && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2">
            <p className="text-[11px] text-slate-400">
              Choose a preset to load into {targetDate} or build your own.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onCreateCustomPreset();
              }}
              className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
            >
              + Create Custom Preset
            </button>
          </div>
        )}

        {/* Search input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search presets or exercises..."
            aria-label="Search workout presets"
            className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 py-2 pl-9 pr-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Category filter tabs */}
        <div
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
          role="group"
          aria-label="Filter by workout type"
        >
          <button
            type="button"
            aria-pressed={categoryFilter === 'all'}
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
              categoryFilter === 'all'
                ? 'border-slate-200 bg-slate-100 text-slate-950'
                : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/80'
            }`}
          >
            All
          </button>
          {WORKOUT_PRESET_CATEGORIES.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => setCategoryFilter(cat.id)}
                className={`min-h-[36px] rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                  active
                    ? CATEGORY_ACTIVE_TAB_STYLES[cat.id]
                    : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:bg-slate-800/80'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Focus subtype filter chips */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Focus subtype</span>
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-300/90">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Suggested focuses
            </span>
          </div>
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Filter by focus subtype"
          >
            <button
              type="button"
              aria-pressed={focusFilter === 'all'}
              onClick={() => setFocusFilter('all')}
              className={`inline-flex min-h-[32px] items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                focusFilter === 'all'
                  ? 'border-slate-200 bg-slate-100 text-slate-950'
                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-slate-100'
              }`}
            >
              All Focuses
            </button>
            {WORKOUT_FOCUS_SUBTYPES.map((subtype) => {
              const active = focusFilter === subtype.id;
              return (
                <button
                  key={subtype.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFocusFilter(subtype.id)}
                  className={`inline-flex min-h-[32px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                    active
                      ? subtype.isSuggested
                        ? 'border-amber-400 bg-amber-400 text-slate-950'
                        : 'border-cyan-400 bg-cyan-400 text-slate-950'
                      : subtype.isSuggested
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-200 hover:border-amber-400/50 hover:bg-amber-500/20'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  {subtype.isSuggested && (
                    <Sparkles
                      className={`h-3 w-3 ${active ? 'text-slate-950' : 'text-amber-300'}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>{subtype.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {selectError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            {selectError}
          </div>
        )}

        {/* Result count */}
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>
            Showing {filteredPresets.length} of {workoutPresets.length} presets
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="font-medium text-cyan-400 hover:text-cyan-300"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Preset list */}
        {filteredPresets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 bg-slate-950/60 px-4 py-8 text-center">
            <Dumbbell
              className="mx-auto mb-2 h-6 w-6 text-slate-600"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-300">
              No matching workout presets
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try a different category, focus subtype, or search term.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-3 inline-flex min-h-[36px] items-center rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-700"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <ul className="space-y-2.5" aria-label="Matching workout presets">
            {filteredPresets.map((preset) => {
              const focusMeta = getFocusMeta(preset.focus);
              const isSelecting = selectingId === preset.id;
              return (
                <li
                  key={preset.id}
                  className={`rounded-2xl border bg-slate-950/75 p-3 transition-colors ${CATEGORY_CARD_ACCENT[preset.category]}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-slate-100">
                          {preset.name}
                        </h3>
                        {!preset.isBuiltIn && (
                          <span className="rounded-full border border-fuchsia-500/35 bg-fuchsia-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-fuchsia-300">
                            Custom
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${CATEGORY_PILL_STYLES[preset.category]}`}
                        >
                          {getCategoryLabel(preset.category)}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-200">
                          {focusMeta?.isSuggested && (
                            <Sparkles
                              className="h-2.5 w-2.5 text-amber-300"
                              aria-hidden="true"
                            />
                          )}
                          {focusMeta?.label ?? preset.focus}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="h-3 w-3" aria-hidden="true" />~
                          {preset.estimatedDurationMin} min
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={selectingId !== null}
                      onClick={() => void handleUsePreset(preset)}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-3 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSelecting ? 'Loading...' : 'Use Preset'}</span>
                    </button>
                  </div>

                  {preset.description && (
                    <p className="mt-2 text-xs leading-relaxed text-slate-400">
                      {preset.description}
                    </p>
                  )}

                  {preset.exercises.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {preset.exercises.map((ex, idx) => (
                        <span
                          key={`${preset.id}-${ex.exerciseId}-${idx}`}
                          className="rounded-lg border border-slate-800 bg-slate-900/90 px-2 py-0.5 text-[11px] text-slate-300"
                        >
                          {ex.name}{' '}
                          <span className="text-slate-400">
                            {ex.sets}×
                            {formatRepRange(
                              ex.targetRepsMin,
                              ex.targetRepsMax,
                            )}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Modal>
  );
}
