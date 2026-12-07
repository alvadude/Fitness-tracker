import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  workerHandler,
  type WorkerD1Database,
  type WorkerD1PreparedStatement,
  type WorkerEnv,
} from '../../worker/index';
import { App } from '../App';
import { createInitialSeedState } from '../domain/seed';
import type { FitnessAppState } from '../domain/types';
import { mergeCloudAndLocalBackup } from '../services/sync/cloudSyncService';

interface MockProfileRow {
  sync_key_hash: string;
  profile_id: string;
  profile_name: string;
  is_seeded_default: number;
  created_at: string;
  state_revision: number;
  last_modified_at: string;
  payload_json: string;
  updated_at: string;
}

interface MockSnapshotRow {
  id: number;
  sync_key_hash: string;
  profile_id: string;
  state_revision: number;
  meal_count: number;
  workout_count: number;
  weigh_in_count: number;
  payload_json: string;
  created_at: string;
}

class InMemoryD1Database implements WorkerD1Database {
  public profiles: MockProfileRow[] = [];
  public snapshots: MockSnapshotRow[] = [];
  private nextSnapshotId = 1;

  prepare(query: string): WorkerD1PreparedStatement {
    const db = this;
    let boundArgs: unknown[] = [];
    const normalized = query.replace(/\s+/g, ' ').trim();

    const stmt: WorkerD1PreparedStatement = {
      bind(...values: unknown[]) {
        boundArgs = values;
        return stmt;
      },
      async first<T = Record<string, unknown>>(): Promise<T | null> {
        const res = await stmt.all<T>();
        return res.results[0] ?? null;
      },
      async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
        if (
          normalized.startsWith('SELECT') &&
          normalized.includes('FROM sync_profiles')
        ) {
          if (normalized.includes('AND profile_id = ?')) {
            const [hash, profileId] = boundArgs as [string, string];
            const found = db.profiles.filter(
              (r) => r.sync_key_hash === hash && r.profile_id === profileId,
            );
            return { results: found.map((r) => ({ ...r })) as T[] };
          }
          const [hash] = boundArgs as [string];
          const found = db.profiles
            .filter((r) => r.sync_key_hash === hash)
            .sort((a, b) => {
              if (b.is_seeded_default !== a.is_seeded_default) {
                return b.is_seeded_default - a.is_seeded_default;
              }
              return a.created_at.localeCompare(b.created_at);
            });
          return { results: found.map((r) => ({ ...r })) as T[] };
        }

        if (
          normalized.startsWith('SELECT') &&
          normalized.includes('FROM sync_snapshots')
        ) {
          if (normalized.includes('WHERE id = ?')) {
            const [id, hash, profileId] = boundArgs as [number, string, string];
            const found = db.snapshots.filter(
              (s) =>
                s.id === id &&
                s.sync_key_hash === hash &&
                s.profile_id === profileId,
            );
            return { results: found.map((r) => ({ ...r })) as T[] };
          }
          const [hash, profileId] = boundArgs as [string, string];
          const found = db.snapshots
            .filter(
              (s) => s.sync_key_hash === hash && s.profile_id === profileId,
            )
            .sort((a, b) => b.id - a.id);
          const limitMatch = /LIMIT (\d+)/.exec(normalized);
          const limited = limitMatch
            ? found.slice(0, Number(limitMatch[1]))
            : found;
          return { results: limited.map((r) => ({ ...r })) as T[] };
        }

        return { results: [] };
      },
      async run(): Promise<{ success: boolean }> {
        if (
          normalized.startsWith('CREATE TABLE') ||
          normalized.startsWith('CREATE INDEX')
        ) {
          return { success: true };
        }

        if (normalized.startsWith('INSERT INTO sync_profiles')) {
          const [
            sync_key_hash,
            profile_id,
            profile_name,
            is_seeded_default,
            created_at,
            state_revision,
            last_modified_at,
            payload_json,
            updated_at,
          ] = boundArgs as [
            string,
            string,
            string,
            number,
            string,
            number,
            string,
            string,
            string,
          ];
          const existingIdx = db.profiles.findIndex(
            (r) =>
              r.sync_key_hash === sync_key_hash && r.profile_id === profile_id,
          );
          if (existingIdx >= 0) {
            db.profiles[existingIdx] = {
              ...db.profiles[existingIdx],
              profile_name,
              is_seeded_default,
              state_revision,
              last_modified_at,
              payload_json,
              updated_at,
            };
          } else {
            db.profiles.push({
              sync_key_hash,
              profile_id,
              profile_name,
              is_seeded_default,
              created_at,
              state_revision,
              last_modified_at,
              payload_json,
              updated_at,
            });
          }
          return { success: true };
        }

        if (normalized.startsWith('INSERT INTO sync_snapshots')) {
          const [
            sync_key_hash,
            profile_id,
            state_revision,
            meal_count,
            workout_count,
            weigh_in_count,
            payload_json,
            created_at,
          ] = boundArgs as [
            string,
            string,
            number,
            number,
            number,
            number,
            string,
            string,
          ];
          db.snapshots.push({
            id: db.nextSnapshotId++,
            sync_key_hash,
            profile_id,
            state_revision,
            meal_count,
            workout_count,
            weigh_in_count,
            payload_json,
            created_at,
          });
          return { success: true };
        }

        if (normalized.startsWith('DELETE FROM sync_snapshots WHERE id = ?')) {
          const [id] = boundArgs as [number];
          db.snapshots = db.snapshots.filter((s) => s.id !== id);
          return { success: true };
        }

        if (normalized.startsWith('DELETE FROM sync_profiles')) {
          const [hash, profileId] = boundArgs as [string, string];
          db.profiles = db.profiles.filter(
            (r) => !(r.sync_key_hash === hash && r.profile_id === profileId),
          );
          return { success: true };
        }

        return { success: true };
      },
    };
    return stmt;
  }
}

function makeBackupFromSeed(overrides?: {
  name?: string;
  extraMeals?: number;
}) {
  const seed = createInitialSeedState();
  const extra = Array.from({ length: overrides?.extraMeals ?? 0 }, (_, i) => ({
    id: `user-meal-${i + 1}`,
    date: '2026-11-26',
    time: '19:00',
    name: `User Meal ${i + 1}`,
    calories: 400,
    proteinG: 35,
    carbsG: 40,
    fatG: 10,
    source: 'manual' as const,
    isCaffeinated: false,
    createdAt: `2026-11-26T11:0${i}:00.000Z`,
  }));

  return {
    schemaVersion: 1 as const,
    exportedAt: '2026-11-26T12:00:00.000Z',
    profile: {
      ...seed.profile,
      ...(overrides?.name ? { name: overrides.name } : {}),
    },
    targets: seed.targets,
    presets: seed.presets,
    meals: [...seed.meals, ...extra],
    workouts: seed.workouts,
    weighIns: seed.weighIns,
    settings: seed.settings,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Cloudflare Worker D1 Sync API', () => {
  it('supports health check, multi-profile push/pull with hashed keys, anti-clobber protection, and 10-snapshot recovery', async () => {
    const db = new InMemoryD1Database();
    const env: WorkerEnv = { DB: db };
    const syncCode = 'ft-test-1234-5678';

    // 1. Health check
    const healthRes = await workerHandler.fetch(
      new Request('https://fittrack.test/api/health'),
      env,
    );
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({
      ok: true,
      d1Bound: true,
      serverGeminiConfigured: false,
    });

    // 2. Push AJ (default) + Maria (secondary)
    const pushRes = await workerHandler.fetch(
      new Request('https://fittrack.test/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode,
          profiles: [
            {
              summary: {
                id: 'default',
                name: 'AJ',
                isSeededDefault: true,
                createdAt: '2026-11-24T00:00:00.000Z',
              },
              stateRevision: 5,
              lastModifiedAt: '2026-11-26T12:00:00.000Z',
              backup: makeBackupFromSeed({ name: 'AJ', extraMeals: 1 }),
            },
            {
              summary: {
                id: 'maria-1',
                name: 'Maria',
                isSeededDefault: false,
                createdAt: '2026-11-26T00:00:00.000Z',
              },
              stateRevision: 2,
              lastModifiedAt: '2026-11-26T12:00:00.000Z',
              backup: makeBackupFromSeed({ name: 'Maria', extraMeals: 1 }),
            },
          ],
        }),
      }),
      env,
    );
    expect(pushRes.status).toBe(200);
    const pushJson = (await pushRes.json()) as {
      ok: boolean;
      results: Array<{ profileId: string; status: string }>;
    };
    expect(pushJson.ok).toBe(true);
    expect(pushJson.results).toEqual([
      expect.objectContaining({ profileId: 'default', status: 'created' }),
      expect.objectContaining({ profileId: 'maria-1', status: 'created' }),
    ]);

    // Verify raw syncCode is never stored in D1
    expect(db.profiles.every((p) => p.sync_key_hash !== syncCode)).toBe(true);
    expect(db.profiles[0].sync_key_hash).toHaveLength(64);

    // 3. Anti-clobber guard: pushing stale seed rev 1 over rev 5 returns conflict and preserves cloud logs
    const clobberRes = await workerHandler.fetch(
      new Request('https://fittrack.test/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode,
          profiles: [
            {
              summary: {
                id: 'default',
                name: 'AJ',
                isSeededDefault: true,
                createdAt: '2026-11-24T00:00:00.000Z',
              },
              stateRevision: 1,
              lastModifiedAt: '2026-11-26T13:00:00.000Z',
              backup: makeBackupFromSeed({ name: 'AJ', extraMeals: 0 }),
            },
          ],
        }),
      }),
      env,
    );
    const clobberJson = (await clobberRes.json()) as {
      results: Array<{
        profileId: string;
        status: string;
        stateRevision: number;
      }>;
    };
    expect(clobberJson.results[0]).toEqual({
      profileId: 'default',
      status: 'conflict',
      stateRevision: 5,
    });

    // 4. Push 11 more revisions to verify snapshot archiving & pruning to max 10
    for (let i = 1; i <= 11; i += 1) {
      await workerHandler.fetch(
        new Request('https://fittrack.test/api/sync/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            syncCode,
            profiles: [
              {
                summary: {
                  id: 'default',
                  name: 'AJ',
                  isSeededDefault: true,
                  createdAt: '2026-11-24T00:00:00.000Z',
                },
                stateRevision: 5 + i,
                lastModifiedAt: `2026-11-26T13:${String(i).padStart(2, '0')}:00.000Z`,
                backup: makeBackupFromSeed({ name: 'AJ', extraMeals: 1 + i }),
              },
            ],
          }),
        }),
        env,
      );
    }

    const snapsRes = await workerHandler.fetch(
      new Request('https://fittrack.test/api/sync/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ syncCode, profileId: 'default' }),
      }),
      env,
    );
    const snapsJson = (await snapsRes.json()) as {
      ok: boolean;
      snapshots: Array<{
        id: number;
        stateRevision: number;
        mealCount: number;
      }>;
    };
    expect(snapsJson.ok).toBe(true);
    expect(snapsJson.snapshots).toHaveLength(10);

    // Restore oldest retained snapshot (lowest revision in list)
    const targetSnap = snapsJson.snapshots[snapsJson.snapshots.length - 1];
    const restoreRes = await workerHandler.fetch(
      new Request('https://fittrack.test/api/sync/restore-snapshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          syncCode,
          profileId: 'default',
          snapshotId: targetSnap.id,
        }),
      }),
      env,
    );
    expect(restoreRes.status).toBe(200);
    const restoreJson = (await restoreRes.json()) as {
      ok: boolean;
      stateRevision: number;
      backup: { meals: unknown[] };
    };
    expect(restoreJson.ok).toBe(true);
    expect(restoreJson.stateRevision).toBe(17);
    expect(restoreJson.backup.meals).toHaveLength(targetSnap.mealCount);
  });
});

describe('mergeCloudAndLocalBackup', () => {
  it('adopts cloud backup cleanly when local is unmodified seed data', () => {
    const localSeed: FitnessAppState = {
      ...createInitialSeedState(),
      stateRevision: 1,
    };
    const cloudBackup = makeBackupFromSeed({ name: 'AJ', extraMeals: 2 });

    const merged = mergeCloudAndLocalBackup(
      localSeed,
      cloudBackup,
      8,
      '2026-11-26T15:00:00.000Z',
      undefined,
    );

    expect(merged.targetRevision).toBe(8);
    expect(merged.needsPush).toBe(false);
    expect(merged.nextState.meals).toHaveLength(cloudBackup.meals.length);
  });

  it('unions distinct meals and weigh-ins without data loss when both devices edited offline', () => {
    const seed = createInitialSeedState();
    const localState: FitnessAppState = {
      ...seed,
      stateRevision: 4,
      lastModifiedAt: '2026-11-26T14:00:00.000Z',
      meals: [
        ...seed.meals,
        {
          id: 'meal-phone-a',
          date: '2026-11-26',
          time: '12:00',
          name: 'Phone A Lunch',
          calories: 500,
          proteinG: 40,
          carbsG: 50,
          fatG: 15,
          source: 'manual',
          isCaffeinated: false,
          createdAt: '2026-11-26T04:00:00.000Z',
        },
      ],
    };

    const cloudBackup = {
      ...makeBackupFromSeed({ name: 'AJ' }),
      meals: [
        ...seed.meals,
        {
          id: 'meal-pc-b',
          date: '2026-11-26',
          time: '18:30',
          name: 'PC B Dinner',
          calories: 620,
          proteinG: 48,
          carbsG: 60,
          fatG: 18,
          source: 'manual',
          isCaffeinated: false,
          createdAt: '2026-11-26T10:30:00.000Z',
        },
      ],
    };

    const merged = mergeCloudAndLocalBackup(
      localState,
      cloudBackup,
      5,
      '2026-11-26T14:30:00.000Z',
      2,
    );

    expect(merged.needsPush).toBe(true);
    expect(merged.targetRevision).toBe(6);
    expect(merged.nextState.meals.some((m) => m.id === 'meal-phone-a')).toBe(
      true,
    );
    expect(merged.nextState.meals.some((m) => m.id === 'meal-pc-b')).toBe(true);
  });

  it('strips local seed entries during offline merge when cloudBackup has seedRemoved=true', () => {
    const seed = createInitialSeedState();
    const localState: FitnessAppState = {
      ...seed,
      stateRevision: 3,
      lastModifiedAt: '2026-12-07T04:00:00.000Z',
      meals: [
        ...seed.meals,
        {
          id: 'meal-phone-new',
          date: '2026-12-07',
          time: '12:15',
          name: 'Phone Snack',
          calories: 180,
          proteinG: 12,
          carbsG: 20,
          fatG: 5,
          source: 'manual',
          isCaffeinated: false,
          createdAt: '2026-12-07T04:15:00.000Z',
        },
      ],
    };

    const cloudBackup = {
      ...makeBackupFromSeed({ name: 'AJ', extraMeals: 1 }),
      seedRemoved: true,
      meals: [
        {
          id: 'meal-cloud-lunch',
          date: '2026-12-07',
          time: '12:05',
          name: 'Cloud Lunch',
          calories: 490,
          proteinG: 32,
          carbsG: 46,
          fatG: 19,
          source: 'manual' as const,
          isCaffeinated: false,
          createdAt: '2026-12-07T04:05:00.000Z',
        },
      ],
      workouts: [],
      weighIns: [
        {
          id: 'baseline-weighin-2026-12-07',
          date: '2026-12-07',
          weightKg: 82.7,
          isFasted: true,
          notes: 'Starting baseline',
          createdAt: '2026-12-07T04:10:00.000Z',
        },
      ],
    };

    const merged = mergeCloudAndLocalBackup(
      localState,
      cloudBackup,
      11,
      '2026-12-07T04:11:00.000Z',
      2,
    );

    expect(merged.nextState.seedRemoved).toBe(true);
    expect(merged.nextState.meals.some((m) => m.id.startsWith('seed-'))).toBe(
      false,
    );
    expect(merged.nextState.workouts.some((w) => w.id.startsWith('seed-'))).toBe(
      false,
    );
    expect(merged.nextState.weighIns.some((w) => w.id.startsWith('seed-'))).toBe(
      false,
    );
    expect(merged.nextState.meals.some((m) => m.id === 'meal-phone-new')).toBe(
      true,
    );
    expect(merged.nextState.meals.some((m) => m.id === 'meal-cloud-lunch')).toBe(
      true,
    );
  });
});

describe('Starting point alignment & Remove Seed Data', () => {
  it('updates baseline weigh-in, Progress chart start date/weight, and strips seed data via Settings', async () => {
    const user = userEvent.setup();
    render(<App initialTab="settings" initialDate="2026-12-07" />);

    await waitFor(() => {
      expect(screen.getByText('Profile & Targets')).toBeInTheDocument();
    });

    // Update Start Weight to 82.7 and Start Date to 2026-12-07
    const startWeightInput = screen.getByLabelText('Start Weight (kg)');
    await user.clear(startWeightInput);
    await user.type(startWeightInput, '82.7');
    const startDateInput = screen.getByLabelText('Start Date');
    await user.clear(startDateInput);
    await user.type(startDateInput, '2026-12-07');
    await user.click(
      screen.getByRole('button', { name: 'Save Profile & Targets' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Profile & targets saved.')).toBeInTheDocument();
    });

    // Remove Seed Data button is visible and strips Nov 24-26 seed entries
    const removeSeedBtn = screen.getByRole('button', {
      name: 'Remove Seed Data',
    });
    await user.click(removeSeedBtn);

    await waitFor(() => {
      expect(
        screen.getByText(
          'Removed Nov 24–26 seed data and aligned baseline weight.',
        ),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Remove Seed Data' }),
    ).not.toBeInTheDocument();

    // Switch to Progress tab -> Current Weight & chart start date reflect 82.7 kg & 12-07 (not 84.0 kg / 11-24)
    await user.click(screen.getByRole('button', { name: 'Progress' }));
    await waitFor(() => {
      expect(screen.getByText('Weight Trajectory')).toBeInTheDocument();
    });

    const chart = screen.getByRole('img', {
      name: 'Weight trend versus target trajectory chart',
    });
    expect(chart).toHaveTextContent('12-07');
    expect(chart).not.toHaveTextContent('11-24');
    expect(screen.queryByText('2026-11-24')).not.toBeInTheDocument();
    expect(screen.getByText(/start 82\.7 kg/i)).toBeInTheDocument();
  });
});

describe('End-to-end Cloud Sync across simulated Device A & Device B', () => {
  it('backs up logged meals from Device A to D1 and syncs them to a fresh Device B via sync code', async () => {
    const db = new InMemoryD1Database();
    const env: WorkerEnv = { DB: db };

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const fullUrl = url.startsWith('http')
          ? url
          : `https://fittrack.test${url}`;
        return workerHandler.fetch(new Request(fullUrl, init), env);
      },
    );

    const user = userEvent.setup();
    const sharedSyncCode = 'ft-ajmaria-9988';

    // Device A: Enable cloud sync & log a new meal
    const deviceA = render(
      <App initialTab="settings" initialDate="2026-11-26" />,
    );

    await waitFor(() => {
      expect(
        screen.getByText('Cloud Backup & Cross-Device Sync'),
      ).toBeInTheDocument();
    });

    const codeInputA = screen.getByLabelText('Household Sync Code');
    await user.clear(codeInputA);
    await user.type(codeInputA, sharedSyncCode);
    await user.click(
      screen.getByRole('button', { name: 'Enable & Sync Now' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Cloud Sync Active')).toBeInTheDocument();
    });

    // Switch to Today tab and add a meal
    await user.click(screen.getByRole('button', { name: 'Today' }));
    await user.click(screen.getByRole('button', { name: /Manual/i }));
    const dialog = screen.getByRole('dialog', { name: 'Quick Add Meal' });
    await user.type(
      within(dialog).getByLabelText('Meal Name'),
      'Cloud Synced Lunch',
    );
    await user.type(within(dialog).getByLabelText('Calories (kcal)'), '540');
    await user.type(within(dialog).getByLabelText('Protein (g)'), '42');
    await user.type(within(dialog).getByLabelText('Carbs (g)'), '55');
    await user.type(within(dialog).getByLabelText('Fat (g)'), '16');
    await user.click(within(dialog).getByRole('button', { name: 'Save Meal' }));

    await waitFor(() => {
      expect(screen.getByText('Cloud Synced Lunch')).toBeInTheDocument();
    });

    // Trigger immediate Sync Now from Settings so we don't wait 1.5s debounce
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByRole('button', { name: 'Sync Now' }));
    await waitFor(() => {
      expect(screen.getByText('Cloud sync completed.')).toBeInTheDocument();
    });

    // Unmount Device A and wipe localStorage to simulate a brand new Device B
    deviceA.unmount();
    localStorage.clear();

    render(<App initialTab="settings" initialDate="2026-11-26" />);
    await waitFor(() => {
      expect(
        screen.getByText('Cloud Backup & Cross-Device Sync'),
      ).toBeInTheDocument();
    });

    const codeInputB = screen.getByLabelText('Household Sync Code');
    await user.type(codeInputB, sharedSyncCode);
    await user.click(
      screen.getByRole('button', { name: 'Enable & Sync Now' }),
    );

    await waitFor(() => {
      expect(screen.getByText('Cloud Sync Active')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => {
      expect(screen.getByText('Cloud Synced Lunch')).toBeInTheDocument();
    });
  });
});
