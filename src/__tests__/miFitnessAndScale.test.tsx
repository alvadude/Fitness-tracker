import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  computeDailyActivityBurn,
  estimateStepCaloriesBurned,
} from '../domain/nutrition';
import {
  mergeHealthSyncBundleIntoState,
  normalizeHealthPayload,
  parseMiFitnessExportText,
} from '../domain/miFitnessSync';
import { createInitialSeedState } from '../domain/seed';
import { MiFitnessSyncHub } from '../features/integrations/MiFitnessSyncHub';
import { ProgressView } from '../features/progress/ProgressView';
import { TodayView } from '../features/today/TodayView';
import { IndexedDbRepository } from '../services/storage';
import { FitnessProvider } from '../state/FitnessContext';
import {
  workerHandler,
  type WorkerD1Database,
  type WorkerD1PreparedStatement,
} from '../../worker/index';

function createMemoryD1(): WorkerD1Database {
  const healthRows: Array<{
    id: number;
    sync_key_hash: string;
    profile_id: string;
    source: string;
    payload_json: string;
    received_at: string;
    consumed_at: string | null;
  }> = [];
  let autoId = 1;

  return {
    prepare(query: string): WorkerD1PreparedStatement {
      let bound: unknown[] = [];
      const stmt: WorkerD1PreparedStatement = {
        bind(...values: unknown[]) {
          bound = values;
          return stmt;
        },
        async first<T = Record<string, unknown>>() {
          return null as T | null;
        },
        async all<T = Record<string, unknown>>() {
          if (query.includes('FROM health_ingest_records')) {
            const [hash, profileId] = bound as [string, string];
            const includeConsumed = !query.includes('consumed_at IS NULL');
            const filtered = healthRows
              .filter(
                (r) =>
                  r.sync_key_hash === hash &&
                  r.profile_id === profileId &&
                  (includeConsumed || r.consumed_at === null),
              )
              .sort((a, b) =>
                query.includes('ORDER BY id DESC') ? b.id - a.id : a.id - b.id,
              );
            return { results: filtered as unknown as T[] };
          }
          return { results: [] as T[] };
        },
        async run() {
          if (query.startsWith('INSERT INTO health_ingest_records')) {
            const [hash, profileId, source, payloadJson, receivedAt] = bound as [
              string,
              string,
              string,
              string,
              string,
            ];
            const id = autoId++;
            healthRows.push({
              id,
              sync_key_hash: hash,
              profile_id: profileId,
              source,
              payload_json: payloadJson,
              received_at: receivedAt,
              consumed_at: null,
            });
            return { success: true, meta: { last_row_id: id } };
          }
          if (query.startsWith('UPDATE health_ingest_records')) {
            const [consumedAt, id, hash, profileId] = bound as [
              string,
              number,
              string,
              string,
            ];
            const row = healthRows.find(
              (r) =>
                r.id === id &&
                r.sync_key_hash === hash &&
                r.profile_id === profileId,
            );
            if (row) {
              row.consumed_at = consumedAt;
            }
            return { success: true };
          }
          if (query.startsWith('DELETE FROM health_ingest_records')) {
            const [id] = bound as [number];
            const idx = healthRows.findIndex((r) => r.id === id);
            if (idx >= 0) healthRows.splice(idx, 1);
            return { success: true };
          }
          return { success: true };
        },
      };
      return stmt;
    },
  };
}

describe('Xiaomi Home Scale Body Composition Report normalization', () => {
  it('parses DD/MM/YYYY report timestamps and preserves all Xiaomi Home scale report metrics', () => {
    const bundle = normalizeHealthPayload(
      {
        date: '21/02/2026 12:36',
        weightKg: 83.0,
        bodyComp: {
          bodyScore: 80,
          bmi: 27.1,
          bodyFatPct: 25.1,
          fatMassKg: 20.8,
          waterMassKg: 43.6,
          boneMassKg: 3.3,
          proteinMassKg: 14.6,
          muscleMassKg: 58.9,
          musclePct: 71,
          waterPct: 52.5,
          proteinPct: 17.6,
          bonePct: 4,
          skeletalMuscleMassKg: 31.7,
          visceralFat: 11,
          bmrKcal: 1714,
          waistHipRatio: 0.8,
          metabolicAge: 26,
          leanBodyMassKg: 62.2,
          bodyType: 'Obese',
          standardWeightKg: 66.5,
          weightControlKg: -16.5,
          fatControlKg: -10.8,
          muscleControl: 'Keep it up',
        },
      },
      '2027-01-02',
      'mi_fitness_screenshot',
    );

    expect(bundle.weighIns).toHaveLength(1);
    expect(bundle.weighIns[0].date).toBe('2026-02-21');
    expect(bundle.weighIns[0].weightKg).toBe(83);
    expect(bundle.weighIns[0].bodyComp).toEqual({
      bodyScore: 80,
      bmi: 27.1,
      bodyFatPct: 25.1,
      fatMassKg: 20.8,
      waterMassKg: 43.6,
      boneMassKg: 3.3,
      proteinMassKg: 14.6,
      muscleMassKg: 58.9,
      musclePct: 71,
      waterPct: 52.5,
      proteinPct: 17.6,
      bonePct: 4,
      skeletalMuscleMassKg: 31.7,
      visceralFat: 11,
      bmrKcal: 1714,
      waistHipRatio: 0.8,
      metabolicAge: 26,
      leanBodyMassKg: 62.2,
      bodyType: 'Obese',
      standardWeightKg: 66.5,
      weightControlKg: -16.5,
      fatControlKg: -10.8,
      muscleControl: 'Keep it up',
    });
  });
});

describe('Mi Fitness CSV/JSON export parser & idempotent state merge', () => {
  it('parses official Mi Fitness Uid,Sid,Key,Time,Value CSV rows for steps, sleep, body comp, and workouts', () => {
    const csv = [
      'Uid,Sid,Key,Time,Value',
      '1001,band9,steps,2027-01-02,"{""steps"":9450,""distance"":6800}"',
      '1001,band9,sleep,2027-01-02,"{""sleep_duration"":450}"',
      '1001,s400,weight,2027-01-02,"{""weight"":75.8,""bfp"":19.6,""muscle"":57.8,""water"":56.1,""bone"":3.1,""visceral_fat"":8,""bmr"":1695,""bmi"":24.7}"',
      '1001,band9,sport_record,2027-01-02,"{""sport_type"":""Outdoor Run"",""duration"":1800,""calories"":310}"',
    ].join('\n');

    const bundle = parseMiFitnessExportText(
      csv,
      '2027-01-02',
      'hlth_center_aggregated_fitness_data.csv',
    );

    expect(bundle.dailySteps).toEqual([{ date: '2027-01-02', steps: 9450 }]);
    expect(bundle.sleep).toEqual([{ date: '2027-01-02', sleepHours: 7.5 }]);
    expect(bundle.weighIns).toHaveLength(1);
    expect(bundle.weighIns[0].weightKg).toBe(75.8);
    expect(bundle.weighIns[0].bodyComp?.bodyFatPct).toBe(19.6);
    expect(bundle.weighIns[0].bodyComp?.muscleMassKg).toBe(57.8);
    expect(bundle.cardio).toHaveLength(1);
    expect(bundle.cardio[0]).toMatchObject({
      date: '2027-01-02',
      mode: 'interval_run',
      activityLabel: 'Outdoor Run',
      durationMin: 30,
      estimatedCaloriesBurned: 310,
    });
  });

  it('normalizes Android Health Connect records[] JSON payload cleanly', () => {
    const bundle = normalizeHealthPayload(
      {
        records: [
          { type: 'StepsRecord', date: '2027-01-02', count: 8120 },
          {
            type: 'SleepSessionRecord',
            startTime: '2027-01-01T23:00:00Z',
            endTime: '2027-01-02T06:30:00Z',
          },
          {
            type: 'WeightRecord',
            date: '2027-01-02',
            weight: { inKilograms: 76.1 },
          },
          {
            type: 'BodyFatRecord',
            date: '2027-01-02',
            percentage: 20.2,
          },
          {
            type: 'ExerciseSessionRecord',
            date: '2027-01-02',
            title: 'Incline Treadmill Walk',
            durationMin: 35,
            activeCalories: 245,
          },
        ],
      },
      '2027-01-02',
      'mi_fitness_webhook',
    );

    expect(bundle.dailySteps[0].steps).toBe(8120);
    expect(bundle.sleep[0].sleepHours).toBe(7.5);
    expect(bundle.weighIns[0].weightKg).toBe(76.1);
    expect(bundle.weighIns[0].bodyComp?.bodyFatPct).toBe(20.2);
    expect(bundle.cardio[0].mode).toBe('incline_walk');
    expect(bundle.cardio[0].durationMin).toBe(35);
  });

  it('merges synced data idempotently without clobbering waterMl or duplicating cardio', () => {
    const base = createInitialSeedState();
    base.dailyMetrics = { '2027-01-02': { waterMl: 1500, steps: 3000 } };

    const bundle = normalizeHealthPayload(
      {
        date: '2027-01-02',
        steps: 8800,
        sleepHours: 7.6,
        weightKg: 75.5,
        bodyComp: { bodyFatPct: 19.8, muscleMassKg: 57.9 },
        workouts: [
          {
            activityLabel: 'Outdoor Walk',
            durationMin: 40,
            estimatedCaloriesBurned: 210,
          },
        ],
      },
      '2027-01-02',
      'mi_fitness_webhook',
    );

    const first = mergeHealthSyncBundleIntoState(base, bundle);
    expect(first.summary.updatedStepDays).toBe(1);
    expect(first.summary.updatedSleepDays).toBe(1);
    expect(first.summary.addedWorkouts).toBe(1);
    expect(first.summary.upsertedWeighIns).toBe(1);
    expect(first.nextState.dailyMetrics?.['2027-01-02']).toEqual({
      waterMl: 1500,
      steps: 8800,
    });
    expect(
      first.nextState.workouts.find((w) => w.date === '2027-01-02')?.sleepHours,
    ).toBe(7.6);

    // Re-applying the same bundle skips duplicate workouts
    const second = mergeHealthSyncBundleIntoState(first.nextState, bundle);
    expect(second.summary.addedWorkouts).toBe(0);
    expect(second.summary.skippedDuplicateWorkouts).toBe(1);
  });
});

describe('Cloudflare Worker Health Connect webhook & screenshot endpoints', () => {
  it('ingests, pulls, and acknowledges Health Connect payloads in D1', async () => {
    const db = createMemoryD1();
    const env = { DB: db };
    const syncCode = 'ft-mi-test-9921';

    const ingestReq = new Request(
      'https://fitness-tracker.ajlacuesta-sites.workers.dev/api/health/ingest',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${syncCode}`,
        },
        body: JSON.stringify({
          source: 'health_connect',
          date: '2027-01-02',
          steps: 9100,
          sleepHours: 7.8,
          weightKg: 75.4,
          bodyComp: { bodyFatPct: 19.5, muscleMassKg: 58.1 },
        }),
      },
    );
    const ingestRes = await workerHandler.fetch(ingestReq, env);
    expect(ingestRes.status).toBe(200);
    const ingestJson = (await ingestRes.json()) as { ok: boolean; id: number };
    expect(ingestJson.ok).toBe(true);
    expect(ingestJson.id).toBeGreaterThan(0);

    const pullReq = new Request(
      'https://fitness-tracker.ajlacuesta-sites.workers.dev/api/health/pull',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncCode, profileId: 'default' }),
      },
    );
    const pullRes = await workerHandler.fetch(pullReq, env);
    expect(pullRes.status).toBe(200);
    const pullJson = (await pullRes.json()) as {
      ok: boolean;
      records: Array<{ id: number; payload: Record<string, unknown> }>;
    };
    expect(pullJson.records).toHaveLength(1);
    expect(pullJson.records[0].payload.steps).toBe(9100);

    const ackReq = new Request(
      'https://fitness-tracker.ajlacuesta-sites.workers.dev/api/health/ack',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode,
          profileId: 'default',
          recordIds: [ingestJson.id],
        }),
      },
    );
    const ackRes = await workerHandler.fetch(ackReq, env);
    expect(ackRes.status).toBe(200);

    // Subsequent pull returns empty queue
    const pullAfterAck = await workerHandler.fetch(
      new Request(
        'https://fitness-tracker.ajlacuesta-sites.workers.dev/api/health/pull',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ syncCode, profileId: 'default' }),
        },
      ),
      env,
    );
    const pullAfterJson = (await pullAfterAck.json()) as {
      records: unknown[];
    };
    expect(pullAfterJson.records).toHaveLength(0);
  });

  it('extracts Xiaomi scale + Mi Fitness metrics via /api/analyze-health-screenshot', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      date: '2027-01-02',
                      steps: 10200,
                      weightKg: 75.3,
                      bodyComp: { bodyFatPct: 19.4, muscleMassKg: 58.2 },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const req = new Request(
      'https://fitness-tracker.ajlacuesta-sites.workers.dev/api/analyze-health-screenshot',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: 'ZmFrZQ==',
          mimeType: 'image/png',
        }),
      },
    );
    const res = await workerHandler.fetch(req, { GEMINI_API_KEY: 'test-key' });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      extracted: { steps: number; weightKg: number };
    };
    expect(json.ok).toBe(true);
    expect(json.extracted.steps).toBe(10200);
    expect(json.extracted.weightKg).toBe(75.3);
    fetchSpy.mockRestore();
  });
});

describe('MiFitnessSyncHub & ProgressView Body Composition UI', () => {
  it('uploads a Xiaomi Home scale report image and displays all report metrics in ProgressView without BLE/webhook clutter', async () => {
    const storageKey = `fittrack-test-scale-report-${Date.now()}`;
    const seed = createInitialSeedState();
    const repo = new IndexedDbRepository({
      localStorageKey: storageKey,
      dbName: storageKey,
      initialStateFactory: () => ({
        ...seed,
        profile: { ...seed.profile, targetWeightKg: 66.2 },
        settings: { ...seed.settings, geminiApiEndpointMode: 'proxy' },
      }),
    });

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-report');
    URL.revokeObjectURL = vi.fn();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          extracted: {
            date: '2026-02-21',
            weightKg: 83.0,
            bodyComp: {
              bodyScore: 80,
              bmi: 27.1,
              bodyFatPct: 25.1,
              fatMassKg: 20.8,
              waterMassKg: 43.6,
              boneMassKg: 3.3,
              proteinMassKg: 14.6,
              muscleMassKg: 58.9,
              musclePct: 71,
              waterPct: 52.5,
              proteinPct: 17.6,
              bonePct: 4,
              skeletalMuscleMassKg: 31.7,
              visceralFat: 11,
              bmrKcal: 1714,
              waistHipRatio: 0.8,
              metabolicAge: 26,
              leanBodyMassKg: 62.2,
              bodyType: 'Obese',
              standardWeightKg: 66.5,
              weightControlKg: -16.5,
              fatControlKg: -10.8,
              muscleControl: 'Keep it up',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    try {
      render(
        <FitnessProvider repository={repo} initialDate="2027-01-02">
          <MiFitnessSyncHub initialTab="report" />
          <ProgressView />
        </FitnessProvider>,
      );

      // Wait for FitnessProvider to finish hydrating proxy mode
      await screen.findByText('66.2 kg');

      // Unneeded BLE / third-party webhook controls are removed
      expect(screen.queryByText(/Connect Scale \(BLE\)/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Scale BLE/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/Test Webhook/i)).not.toBeInTheDocument();

      const fileInput = screen.getByLabelText(
        'Upload Scale Report Image',
      ) as HTMLInputElement;
      const reportFile = new File(['fake-png'], 'xiaomi_scale_report.png', {
        type: 'image/png',
      });
      fireEvent.change(fileInput, { target: { files: [reportFile] } });

      const saveBtn = await screen.findByRole('button', {
        name: /Save Scale Report to FitTrack/i,
      });
      fireEvent.click(saveBtn);

      await waitFor(() => {
        expect(screen.getByText(/Synced 1 scale report/i)).toBeInTheDocument();
      });

      // ProgressView Body Composition card reflects full Xiaomi Home scale report
      expect(screen.getByText('Score 80/100')).toBeInTheDocument();
      expect(screen.getByText('Obese')).toBeInTheDocument();
      expect(screen.getByText('25.1%')).toBeInTheDocument();
      expect(screen.getByText('20.8 kg')).toBeInTheDocument();
      expect(screen.getByText('58.9 kg')).toBeInTheDocument();
      expect(screen.getByText('31.7 kg')).toBeInTheDocument();
      expect(screen.getByText('52.5%')).toBeInTheDocument();
      expect(screen.getByText('43.6 kg')).toBeInTheDocument();
      expect(screen.getByText('17.6%')).toBeInTheDocument();
      expect(screen.getByText('14.6 kg')).toBeInTheDocument();
      expect(screen.getByText('3.3 kg')).toBeInTheDocument();
      expect(screen.getByText('62.2 kg')).toBeInTheDocument();
      expect(screen.getByText('1714 kcal')).toBeInTheDocument();
      expect(screen.getByText('0.80')).toBeInTheDocument();
      expect(screen.getByText('26y')).toBeInTheDocument();
      expect(screen.getByText('66.5 kg')).toBeInTheDocument();
      expect(screen.getByText('-16.5 kg')).toBeInTheDocument();
      expect(screen.getByText('-10.8 kg')).toBeInTheDocument();
      expect(screen.getByText('Keep it up')).toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });

  it('still supports optional Mi Fitness CSV export import inside Mi Fitness Watch tab', async () => {
    const storageKey = `fittrack-test-mifit-csv-${Date.now()}`;
    const repo = new IndexedDbRepository({
      localStorageKey: storageKey,
      dbName: storageKey,
    });

    render(
      <FitnessProvider repository={repo} initialDate="2027-01-02">
        <MiFitnessSyncHub initialTab="health_connect" />
        <ProgressView />
      </FitnessProvider>,
    );

    const csvContent = [
      'date,steps,sleep_hours,weight,fatRate,muscle,bodyWaterRate,visceralFat,bmr',
      '2027-01-02,9200,7.5,75.6,19.7,58.0,55.9,8,1690',
    ].join('\n');

    const fileInput = document.querySelector(
      'input[type="file"][accept*=".csv"]',
    ) as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    const csvFile = new File([csvContent], 'mi_fitness_body.csv', {
      type: 'text/csv',
    });
    fireEvent.change(fileInput, { target: { files: [csvFile] } });

    const importBtn = await screen.findByRole('button', {
      name: /Merge into FitTrack History/i,
    });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(screen.getByText(/Synced 1 step day/i)).toBeInTheDocument();
    });

    expect(screen.getByText('19.7%')).toBeInTheDocument();
    expect(screen.getByText('58.0 kg')).toBeInTheDocument();
    expect(screen.getByText('BF 19.7%')).toBeInTheDocument();
    expect(screen.getByText('Muscle 58.0 kg')).toBeInTheDocument();
  });
});

describe('Smartwatch & Step Calorie Burn Integration', () => {
  it('calculates daily activity burn without double-counting watch calories vs cardio or steps', () => {
    expect(estimateStepCaloriesBurned(8000, 80)).toBe(352);

    // Watch active calories supersede smaller cardio & step estimates
    const watchPrimary = computeDailyActivityBurn({
      watchActiveCaloriesKcal: 480,
      cardioCaloriesKcal: 210,
      steps: 8000,
      bodyWeightKg: 80,
    });
    expect(watchPrimary.totalBurnKcal).toBe(480);
    expect(watchPrimary.sourceLabel).toBe('Smartwatch');

    // Logged cardio supersedes smaller watch active calories
    const cardioPrimary = computeDailyActivityBurn({
      watchActiveCaloriesKcal: 180,
      cardioCaloriesKcal: 520,
      steps: 6000,
      bodyWeightKg: 80,
    });
    expect(cardioPrimary.totalBurnKcal).toBe(520);
    expect(cardioPrimary.sourceLabel).toBe('Workouts');

    // Steps fallback when watch only synced steps without active calories
    const stepsFallback = computeDailyActivityBurn({
      watchActiveCaloriesKcal: 0,
      cardioCaloriesKcal: 0,
      steps: 8000,
      bodyWeightKg: 80,
    });
    expect(stepsFallback.totalBurnKcal).toBe(352);
    expect(stepsFallback.sourceLabel).toBe('Steps (est.)');
  });

  it('normalizes and merges native Health Connect dailyActiveCalories & dailyTotalCalories without losing steps or water', () => {
    const base = createInitialSeedState();
    base.dailyMetrics = { '2027-01-02': { waterMl: 1250, steps: 2000 } };

    const bundle = normalizeHealthPayload(
      {
        dailySteps: [{ date: '2027-01-02', steps: 9500 }],
        dailyActiveCalories: [{ date: '2027-01-02', activeCaloriesKcal: 420 }],
        dailyTotalCalories: [{ date: '2027-01-02', totalCaloriesBurnedKcal: 2180 }],
        sleep: [{ date: '2027-01-02', sleepHours: 7.4 }],
      },
      '2027-01-02',
      'mi_fitness_webhook',
    );

    const merged = mergeHealthSyncBundleIntoState(base, bundle);
    expect(merged.summary.updatedStepDays).toBe(1);
    expect(merged.summary.updatedActiveCalorieDays).toBe(1);
    expect(merged.summary.updatedSleepDays).toBe(1);
    expect(merged.nextState.dailyMetrics?.['2027-01-02']).toEqual({
      waterMl: 1250,
      steps: 9500,
      activeCaloriesKcal: 420,
      totalCaloriesBurnedKcal: 2180,
    });
  });

  it('applies synced smartwatch active calories and sleep directly into TodayView Calorie Budget', async () => {
    const storageKey = `fittrack-test-watch-today-${Date.now()}`;
    const seed = createInitialSeedState();
    const repo = new IndexedDbRepository({
      localStorageKey: storageKey,
      dbName: storageKey,
      initialStateFactory: () => ({
        ...seed,
        targets: {
          calories: 1900,
          proteinG: 150,
          carbsG: 180,
          fatG: 60,
          weekNumber: 2,
        },
        meals: [
          {
            id: 'meal-watch-1',
            date: '2027-01-02',
            time: '12:30',
            name: 'Chicken Rice Bowl',
            calories: 1000,
            proteinG: 80,
            carbsG: 100,
            fatG: 25,
            source: 'manual',
            isCaffeinated: false,
            createdAt: '2027-01-02T04:30:00Z',
          },
        ],
        workouts: [
          {
            id: 'workout-watch-1',
            date: '2027-01-02',
            dayType: 'workday_recovery',
            title: 'Rest & Recovery',
            completed: false,
            sleepHours: 7.5,
            exercises: [],
            cardio: [],
          },
        ],
        dailyMetrics: {
          '2027-01-02': {
            waterMl: 1500,
            steps: 8500,
            activeCaloriesKcal: 420,
            totalCaloriesBurnedKcal: 2150,
          },
        },
      }),
    });

    render(
      <FitnessProvider repository={repo} initialDate="2027-01-02">
        <TodayView />
      </FitnessProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2027-01-02')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Burned 420 kcal · Net 580 kcal/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Smartwatch')).toBeInTheDocument();
    expect(
      screen.getByText(/1320 net kcal left · Budget 2320 kcal/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Watch Active: 420 kcal')).toBeInTheDocument();
    expect(screen.getByText('Watch Total: 2,150 kcal')).toBeInTheDocument();
    expect(screen.getByText('Sleep: 7.5h')).toBeInTheDocument();
  });

  it('estimates and applies step burn in TodayView when only steps are synced', async () => {
    const storageKey = `fittrack-test-steps-burn-${Date.now()}`;
    const seed = createInitialSeedState();
    const repo = new IndexedDbRepository({
      localStorageKey: storageKey,
      dbName: storageKey,
      initialStateFactory: () => ({
        ...seed,
        profile: { ...seed.profile, startWeightKg: 80 },
        weighIns: [
          {
            id: 'w-steps-1',
            date: '2027-01-02',
            weightKg: 80,
            isFasted: true,
            createdAt: '2027-01-02T00:00:00Z',
          },
        ],
        targets: {
          calories: 1900,
          proteinG: 150,
          carbsG: 180,
          fatG: 60,
          weekNumber: 2,
        },
        meals: [],
        workouts: [],
        dailyMetrics: {
          '2027-01-02': {
            waterMl: 500,
            steps: 8000,
          },
        },
      }),
    });

    render(
      <FitnessProvider repository={repo} initialDate="2027-01-02">
        <TodayView />
      </FitnessProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Daily Macros · 2027-01-02')).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Burned 352 kcal · Net -352 kcal/i),
    ).toBeInTheDocument();
    expect(screen.getByText('Steps (est.)')).toBeInTheDocument();
    expect(
      screen.getByText(/~352 kcal est\. applied to budget/i),
    ).toBeInTheDocument();
  });
});
