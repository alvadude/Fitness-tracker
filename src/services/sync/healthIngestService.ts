import {
  combineHealthSyncBundles,
  normalizeHealthPayload,
} from '../../domain/miFitnessSync';
import type { HealthSyncBundle, IsoDate } from '../../domain/types';
import {
  DEFAULT_NATIVE_API_ORIGIN,
  isNativeApp,
  resolveApiUrl,
} from '../apiBase';

export interface PulledHealthIngestRow {
  id: number;
  source: string;
  receivedAt: string;
  consumedAt: string | null;
  payload: unknown;
}

export interface PullHealthIngestResult {
  records: PulledHealthIngestRow[];
  bundle: HealthSyncBundle;
  recordIds: number[];
}

async function postHealthApi<T>(url: string, body: unknown): Promise<T> {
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
        : `Health sync request failed (${response.status}).`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export function getHealthWebhookUrl(): string {
  if (!isNativeApp() && typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/health/ingest`;
  }
  return `${DEFAULT_NATIVE_API_ORIGIN}/api/health/ingest`;
}

export async function pullPendingHealthRecords(options: {
  syncCode: string;
  profileId?: string;
  fallbackDate: IsoDate;
  includeConsumed?: boolean;
}): Promise<PullHealthIngestResult> {
  const trimmedCode = options.syncCode.trim();
  if (trimmedCode.length < 6) {
    throw new Error('Enable Cloud Sync (6+ char sync code) to use Health Connect webhook sync.');
  }

  const res = await postHealthApi<{
    ok: boolean;
    records: PulledHealthIngestRow[];
  }>('/api/health/pull', {
    syncCode: trimmedCode,
    profileId: options.profileId ?? 'default',
    includeConsumed: Boolean(options.includeConsumed),
  });

  const normalizedBundles = res.records.map((row) =>
    normalizeHealthPayload(
      row.payload,
      row.receivedAt.slice(0, 10) || options.fallbackDate,
      'mi_fitness_webhook',
    ),
  );

  return {
    records: res.records,
    bundle: combineHealthSyncBundles(normalizedBundles, 'mi_fitness_webhook'),
    recordIds: res.records.map((r) => r.id),
  };
}

export async function acknowledgeHealthRecords(options: {
  syncCode: string;
  profileId?: string;
  recordIds: number[];
}): Promise<void> {
  if (options.recordIds.length === 0) {
    return;
  }
  await postHealthApi<{ ok: boolean }>('/api/health/ack', {
    syncCode: options.syncCode.trim(),
    profileId: options.profileId ?? 'default',
    recordIds: options.recordIds,
  });
}

export async function sendTestHealthWebhook(options: {
  syncCode: string;
  profileId?: string;
  date: IsoDate;
  steps?: number;
  sleepHours?: number;
  weightKg?: number;
}): Promise<{ id: number; receivedAt: string }> {
  const trimmedCode = options.syncCode.trim();
  if (trimmedCode.length < 6) {
    throw new Error('Enable Cloud Sync first to test the webhook.');
  }
  const response = await fetch(resolveApiUrl('/api/health/ingest'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${trimmedCode}`,
      'X-Profile-Id': options.profileId ?? 'default',
    },
    body: JSON.stringify({
      source: 'test_ping',
      date: options.date,
      steps: options.steps ?? 6500,
      sleepHours: options.sleepHours ?? 7.5,
      ...(options.weightKg !== undefined ? { weightKg: options.weightKg } : {}),
    }),
  });
  const parsed = (await response.json()) as {
    ok?: boolean;
    id?: number;
    receivedAt?: string;
    error?: string;
  };
  if (!response.ok || !parsed.ok) {
    throw new Error(parsed.error || `Test webhook failed (${response.status}).`);
  }
  return {
    id: parsed.id ?? 0,
    receivedAt: parsed.receivedAt ?? new Date().toISOString(),
  };
}
