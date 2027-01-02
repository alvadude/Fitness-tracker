import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Modal } from '../../components/Modal';
import { parseIsoDateLocal } from '../../domain/training';
import type {
  BodyCompositionMetrics,
  IsoDate,
  WeighInEntry,
} from '../../domain/types';

export interface WeighInModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate: IsoDate;
  initialWeightKg: number;
  existingEntry?: WeighInEntry | null;
  onSave: (
    entry: Omit<WeighInEntry, 'id' | 'createdAt'> & { id?: string },
  ) => Promise<unknown>;
}

function parseOptionalBounded(
  raw: string,
  min: number,
  max: number,
  decimals: 0 | 1 = 1,
): { valid: boolean; value?: number } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { valid: true, value: undefined };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { valid: false };
  }
  return {
    valid: true,
    value: decimals === 0 ? Math.round(num) : Math.round(num * 10) / 10,
  };
}

export function WeighInModal({
  isOpen,
  onClose,
  defaultDate,
  initialWeightKg,
  existingEntry,
  onSave,
}: WeighInModalProps) {
  const [date, setDate] = useState<IsoDate>(defaultDate);
  const [weightInput, setWeightInput] = useState<string>('');
  const [isFasted, setIsFasted] = useState<boolean>(true);
  const [waistInput, setWaistInput] = useState<string>('');
  const [hipsInput, setHipsInput] = useState<string>('');
  const [bodyScoreInput, setBodyScoreInput] = useState<string>('');
  const [bodyFatInput, setBodyFatInput] = useState<string>('');
  const [muscleMassInput, setMuscleMassInput] = useState<string>('');
  const [skeletalMuscleInput, setSkeletalMuscleInput] = useState<string>('');
  const [waterPctInput, setWaterPctInput] = useState<string>('');
  const [boneMassInput, setBoneMassInput] = useState<string>('');
  const [visceralFatInput, setVisceralFatInput] = useState<string>('');
  const [bmrInput, setBmrInput] = useState<string>('');
  const [proteinPctInput, setProteinPctInput] = useState<string>('');
  const [leanMassInput, setLeanMassInput] = useState<string>('');
  const [waistHipInput, setWaistHipInput] = useState<string>('');
  const [metabolicAgeInput, setMetabolicAgeInput] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const isSavingRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      isSavingRef.current = false;
      return;
    }
    isSavingRef.current = false;
    setDate(existingEntry?.date ?? defaultDate);
    setWeightInput(
      existingEntry ? String(existingEntry.weightKg) : '',
    );
    setIsFasted(existingEntry?.isFasted ?? true);
    setWaistInput(
      existingEntry?.waistCm !== undefined ? String(existingEntry.waistCm) : '',
    );
    setHipsInput(
      existingEntry?.hipsCm !== undefined ? String(existingEntry.hipsCm) : '',
    );
    const bc = existingEntry?.bodyComp;
    setBodyScoreInput(bc?.bodyScore !== undefined ? String(bc.bodyScore) : '');
    setBodyFatInput(bc?.bodyFatPct !== undefined ? String(bc.bodyFatPct) : '');
    setMuscleMassInput(bc?.muscleMassKg !== undefined ? String(bc.muscleMassKg) : '');
    setSkeletalMuscleInput(
      bc?.skeletalMuscleMassKg !== undefined ? String(bc.skeletalMuscleMassKg) : '',
    );
    setWaterPctInput(bc?.waterPct !== undefined ? String(bc.waterPct) : '');
    setBoneMassInput(bc?.boneMassKg !== undefined ? String(bc.boneMassKg) : '');
    setVisceralFatInput(bc?.visceralFat !== undefined ? String(bc.visceralFat) : '');
    setBmrInput(bc?.bmrKcal !== undefined ? String(bc.bmrKcal) : '');
    setProteinPctInput(bc?.proteinPct !== undefined ? String(bc.proteinPct) : '');
    setLeanMassInput(
      bc?.leanBodyMassKg !== undefined ? String(bc.leanBodyMassKg) : '',
    );
    setWaistHipInput(
      bc?.waistHipRatio !== undefined ? String(bc.waistHipRatio) : '',
    );
    setMetabolicAgeInput(
      bc?.metabolicAge !== undefined ? String(bc.metabolicAge) : '',
    );
    setNotes(existingEntry?.notes ?? '');
    setError(null);
    setIsSaving(false);
  }, [defaultDate, existingEntry, isOpen]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSavingRef.current || isSaving) {
      return;
    }
    setError(null);

    const trimmedDate = date.trim();
    try {
      parseIsoDateLocal(trimmedDate);
    } catch {
      setError('Please enter a valid calendar date (YYYY-MM-DD).');
      return;
    }

    const trimmedWeight = weightInput.trim();
    const parsedWeight = Number(trimmedWeight);
    if (
      trimmedWeight.length === 0 ||
      !Number.isFinite(parsedWeight) ||
      parsedWeight < 30 ||
      parsedWeight > 300
    ) {
      setError('Please enter a valid weight between 30 and 300 kg.');
      return;
    }

    const roundedWeight = Math.round(parsedWeight * 100) / 100;
    const trimmedNotes = notes.trim();

    let waistCm: number | undefined;
    if (waistInput.trim().length > 0) {
      const parsedWaist = Number(waistInput.trim());
      if (!Number.isFinite(parsedWaist) || parsedWaist < 30 || parsedWaist > 200) {
        setError('Waist measurement must be between 30 and 200 cm.');
        return;
      }
      waistCm = Math.round(parsedWaist * 10) / 10;
    }

    let hipsCm: number | undefined;
    if (hipsInput.trim().length > 0) {
      const parsedHips = Number(hipsInput.trim());
      if (!Number.isFinite(parsedHips) || parsedHips < 30 || parsedHips > 200) {
        setError('Hips measurement must be between 30 and 200 cm.');
        return;
      }
      hipsCm = Math.round(parsedHips * 10) / 10;
    }

    const bs = parseOptionalBounded(bodyScoreInput, 1, 100, 0);
    if (!bs.valid) {
      setError('Body score must be between 1 and 100.');
      return;
    }
    const bf = parseOptionalBounded(bodyFatInput, 2, 80, 1);
    if (!bf.valid) {
      setError('Body fat % must be between 2 and 80.');
      return;
    }
    const mm = parseOptionalBounded(muscleMassInput, 5, 140, 1);
    if (!mm.valid) {
      setError('Muscle mass must be between 5 and 140 kg.');
      return;
    }
    const smm = parseOptionalBounded(skeletalMuscleInput, 5, 100, 1);
    if (!smm.valid) {
      setError('Skeletal muscle mass must be between 5 and 100 kg.');
      return;
    }
    const wp = parseOptionalBounded(waterPctInput, 20, 85, 1);
    if (!wp.valid) {
      setError('Body water % must be between 20 and 85.');
      return;
    }
    const bm = parseOptionalBounded(boneMassInput, 0.5, 10, 1);
    if (!bm.valid) {
      setError('Bone mass must be between 0.5 and 10 kg.');
      return;
    }
    const vf = parseOptionalBounded(visceralFatInput, 1, 60, 0);
    if (!vf.valid) {
      setError('Visceral fat rating must be between 1 and 60.');
      return;
    }
    const bmr = parseOptionalBounded(bmrInput, 500, 6000, 0);
    if (!bmr.valid) {
      setError('BMR must be between 500 and 6000 kcal.');
      return;
    }
    const pp = parseOptionalBounded(proteinPctInput, 5, 40, 1);
    if (!pp.valid) {
      setError('Protein % must be between 5 and 40.');
      return;
    }
    const lbm = parseOptionalBounded(leanMassInput, 15, 150, 1);
    if (!lbm.valid) {
      setError('Fat-free weight must be between 15 and 150 kg.');
      return;
    }
    let whrVal: number | undefined;
    if (waistHipInput.trim().length > 0) {
      const parsedWhr = Number(waistHipInput.trim());
      if (!Number.isFinite(parsedWhr) || parsedWhr < 0.4 || parsedWhr > 2.0) {
        setError('Waist-to-hip ratio must be between 0.40 and 2.00.');
        return;
      }
      whrVal = Math.round(parsedWhr * 100) / 100;
    }
    const mage = parseOptionalBounded(metabolicAgeInput, 12, 100, 0);
    if (!mage.valid) {
      setError('Body age must be between 12 and 100.');
      return;
    }

    const bodyComp: BodyCompositionMetrics = {
      ...(existingEntry?.bodyComp ?? {}),
      ...(bs.value !== undefined ? { bodyScore: bs.value } : {}),
      ...(bf.value !== undefined ? { bodyFatPct: bf.value } : {}),
      ...(mm.value !== undefined ? { muscleMassKg: mm.value } : {}),
      ...(smm.value !== undefined ? { skeletalMuscleMassKg: smm.value } : {}),
      ...(wp.value !== undefined ? { waterPct: wp.value } : {}),
      ...(bm.value !== undefined ? { boneMassKg: bm.value } : {}),
      ...(vf.value !== undefined ? { visceralFat: vf.value } : {}),
      ...(bmr.value !== undefined ? { bmrKcal: bmr.value } : {}),
      ...(pp.value !== undefined ? { proteinPct: pp.value } : {}),
      ...(lbm.value !== undefined ? { leanBodyMassKg: lbm.value } : {}),
      ...(whrVal !== undefined ? { waistHipRatio: whrVal } : {}),
      ...(mage.value !== undefined ? { metabolicAge: mage.value } : {}),
    };
    const hasBodyComp = Object.keys(bodyComp).length > 0;

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      await onSave({
        id: existingEntry?.id,
        date: trimmedDate,
        weightKg: roundedWeight,
        isFasted,
        ...(waistCm !== undefined ? { waistCm } : {}),
        ...(hipsCm !== undefined ? { hipsCm } : {}),
        ...(hasBodyComp ? { bodyComp } : {}),
        notes: trimmedNotes.length > 0 ? trimmedNotes : undefined,
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save weigh-in.',
      );
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={existingEntry ? 'Edit Weigh-In' : 'Morning Weigh-In'}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <p className="text-xs text-slate-400">
          Log your Saturday 7:00 AM fasted morning weight (or any check-in) to
          track progress against your 65.0 kg June 2027 trajectory.
        </p>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="weighin-weight"
            className="block text-xs font-medium text-slate-300"
          >
            Weight (kg)
          </label>
          <input
            id="weighin-weight"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={30}
            max={300}
            value={weightInput}
            onChange={(e) => setWeightInput(e.target.value)}
            placeholder={`e.g. ${initialWeightKg.toFixed(1)}`}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="weighin-date"
            className="block text-xs font-medium text-slate-300"
          >
            Date
          </label>
          <input
            id="weighin-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-800/50 px-3 py-2">
          <input
            type="checkbox"
            checked={isFasted}
            onChange={(e) => setIsFasted(e.target.checked)}
            className="h-5 w-5 rounded border-slate-600 bg-slate-950 text-emerald-500 focus:ring-emerald-500"
          />
          <span className="text-sm text-slate-200">
            Fasted morning weigh-in (7:00 AM)
          </span>
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1.5">
            <label
              htmlFor="weighin-waist"
              className="block text-xs font-medium text-slate-300"
            >
              Waist (cm, optional)
            </label>
            <input
              id="weighin-waist"
              type="number"
              inputMode="decimal"
              step="0.5"
              min={30}
              max={200}
              value={waistInput}
              onChange={(e) => setWaistInput(e.target.value)}
              placeholder="e.g. 88"
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="weighin-hips"
              className="block text-xs font-medium text-slate-300"
            >
              Hips (cm, optional)
            </label>
            <input
              id="weighin-hips"
              type="number"
              inputMode="decimal"
              step="0.5"
              min={30}
              max={200}
              value={hipsInput}
              onChange={(e) => setHipsInput(e.target.value)}
              placeholder="e.g. 98"
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base tabular-nums text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <details
          open={Boolean(existingEntry?.bodyComp)}
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-3"
        >
          <summary className="cursor-pointer text-xs font-semibold text-cyan-300">
            Body Composition (Xiaomi Scale, optional)
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="weighin-bodyfat" className="block text-[11px] text-slate-400">
                Body Fat (%)
              </label>
              <input
                id="weighin-bodyfat"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={bodyFatInput}
                onChange={(e) => setBodyFatInput(e.target.value)}
                placeholder="e.g. 20.4"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-muscle" className="block text-[11px] text-slate-400">
                Muscle Mass (kg)
              </label>
              <input
                id="weighin-muscle"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={muscleMassInput}
                onChange={(e) => setMuscleMassInput(e.target.value)}
                placeholder="e.g. 57.5"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-water" className="block text-[11px] text-slate-400">
                Body Water (%)
              </label>
              <input
                id="weighin-water"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={waterPctInput}
                onChange={(e) => setWaterPctInput(e.target.value)}
                placeholder="e.g. 55.2"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-visceral" className="block text-[11px] text-slate-400">
                Visceral Fat
              </label>
              <input
                id="weighin-visceral"
                type="number"
                inputMode="numeric"
                step="1"
                value={visceralFatInput}
                onChange={(e) => setVisceralFatInput(e.target.value)}
                placeholder="e.g. 8"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-bone" className="block text-[11px] text-slate-400">
                Bone Mass (kg)
              </label>
              <input
                id="weighin-bone"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={boneMassInput}
                onChange={(e) => setBoneMassInput(e.target.value)}
                placeholder="e.g. 3.1"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-bmr" className="block text-[11px] text-slate-400">
                BMR (kcal)
              </label>
              <input
                id="weighin-bmr"
                type="number"
                inputMode="numeric"
                step="1"
                value={bmrInput}
                onChange={(e) => setBmrInput(e.target.value)}
                placeholder="e.g. 1680"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-protein" className="block text-[11px] text-slate-400">
                Protein (%)
              </label>
              <input
                id="weighin-protein"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={proteinPctInput}
                onChange={(e) => setProteinPctInput(e.target.value)}
                placeholder="e.g. 17.6"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-skeletal" className="block text-[11px] text-slate-400">
                Skeletal Muscle (kg)
              </label>
              <input
                id="weighin-skeletal"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={skeletalMuscleInput}
                onChange={(e) => setSkeletalMuscleInput(e.target.value)}
                placeholder="e.g. 31.7"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-lean" className="block text-[11px] text-slate-400">
                Fat-Free Weight (kg)
              </label>
              <input
                id="weighin-lean"
                type="number"
                inputMode="decimal"
                step="0.1"
                value={leanMassInput}
                onChange={(e) => setLeanMassInput(e.target.value)}
                placeholder="e.g. 62.2"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-score" className="block text-[11px] text-slate-400">
                Body Score (/100)
              </label>
              <input
                id="weighin-score"
                type="number"
                inputMode="numeric"
                step="1"
                value={bodyScoreInput}
                onChange={(e) => setBodyScoreInput(e.target.value)}
                placeholder="e.g. 80"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-whr" className="block text-[11px] text-slate-400">
                Waist-to-Hip Ratio
              </label>
              <input
                id="weighin-whr"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={waistHipInput}
                onChange={(e) => setWaistHipInput(e.target.value)}
                placeholder="e.g. 0.80"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="weighin-bodyage" className="block text-[11px] text-slate-400">
                Body Age (years)
              </label>
              <input
                id="weighin-bodyage"
                type="number"
                inputMode="numeric"
                step="1"
                value={metabolicAgeInput}
                onChange={(e) => setMetabolicAgeInput(e.target.value)}
                placeholder="e.g. 26"
                className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm tabular-nums text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </details>

        <div className="space-y-1.5">
          <label
            htmlFor="weighin-notes"
            className="block text-xs font-medium text-slate-300"
          >
            Notes (optional)
          </label>
          <input
            id="weighin-notes"
            type="text"
            maxLength={200}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Post-restroom, after good sleep"
            className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-base text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="min-h-[44px] flex-1 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-60"
          >
            {isSaving
              ? 'Saving...'
              : existingEntry
                ? 'Update Weigh-In'
                : 'Save Weigh-In'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
