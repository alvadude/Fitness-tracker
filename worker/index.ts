export interface WorkerD1PreparedStatement {
  bind(...values: unknown[]): WorkerD1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: Record<string, unknown> }>;
}

export interface WorkerD1Database {
  prepare(query: string): WorkerD1PreparedStatement;
}

export interface WorkerEnv {
  DB?: WorkerD1Database;
  GEMINI_API_KEY?: string;
  ASSETS?: {
    fetch(request: Request): Promise<Response>;
  };
}

interface SyncProfileRow {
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

interface SyncSnapshotRow {
  id: number;
  state_revision: number;
  meal_count: number;
  workout_count: number;
  weigh_in_count: number;
  payload_json?: string;
  created_at: string;
}

const GEMINI_FALLBACK_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
] as const;

const MAX_BASE64_LENGTH = 8_000_000;
const MAX_PROFILES_PER_PUSH = 20;
const MAX_PROFILE_PAYLOAD_BYTES = 2_000_000;
const MAX_SNAPSHOTS_PER_PROFILE = 10;
const MAX_HEALTH_INGEST_BYTES = 512_000;
const MAX_HEALTH_RECORDS_PER_PROFILE = 100;

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['mealName', 'items'],
  properties: {
    mealName: { type: 'STRING' },
    notes: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'name',
          'portion',
          'calories',
          'proteinG',
          'carbsG',
          'fatG',
        ],
        properties: {
          name: { type: 'STRING' },
          portion: { type: 'STRING' },
          calories: { type: 'NUMBER' },
          proteinG: { type: 'NUMBER' },
          carbsG: { type: 'NUMBER' },
          fatG: { type: 'NUMBER' },
        },
      },
    },
  },
};

const HEALTH_SCREENSHOT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    date: { type: 'STRING' },
    steps: { type: 'NUMBER' },
    sleepHours: { type: 'NUMBER' },
    weightKg: { type: 'NUMBER' },
    bodyComp: {
      type: 'OBJECT',
      properties: {
        bodyScore: { type: 'NUMBER' },
        bodyFatPct: { type: 'NUMBER' },
        fatMassKg: { type: 'NUMBER' },
        muscleMassKg: { type: 'NUMBER' },
        musclePct: { type: 'NUMBER' },
        skeletalMuscleMassKg: { type: 'NUMBER' },
        waterPct: { type: 'NUMBER' },
        waterMassKg: { type: 'NUMBER' },
        boneMassKg: { type: 'NUMBER' },
        bonePct: { type: 'NUMBER' },
        visceralFat: { type: 'NUMBER' },
        bmrKcal: { type: 'NUMBER' },
        bmi: { type: 'NUMBER' },
        proteinPct: { type: 'NUMBER' },
        proteinMassKg: { type: 'NUMBER' },
        leanBodyMassKg: { type: 'NUMBER' },
        waistHipRatio: { type: 'NUMBER' },
        metabolicAge: { type: 'NUMBER' },
        bodyType: { type: 'STRING' },
        standardWeightKg: { type: 'NUMBER' },
        weightControlKg: { type: 'NUMBER' },
        fatControlKg: { type: 'NUMBER' },
        muscleControl: { type: 'STRING' },
        heartRateBpm: { type: 'NUMBER' },
      },
    },
    workouts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['activityLabel', 'durationMin', 'estimatedCaloriesBurned'],
        properties: {
          activityLabel: { type: 'STRING' },
          mode: { type: 'STRING' },
          durationMin: { type: 'NUMBER' },
          estimatedCaloriesBurned: { type: 'NUMBER' },
          notes: { type: 'STRING' },
        },
      },
    },
    notes: { type: 'STRING' },
  },
};

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS sync_profiles (
    sync_key_hash TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    profile_name TEXT NOT NULL,
    is_seeded_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    state_revision INTEGER NOT NULL DEFAULT 1,
    last_modified_at TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (sync_key_hash, profile_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sync_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_key_hash TEXT NOT NULL,
    profile_id TEXT NOT NULL,
    state_revision INTEGER NOT NULL,
    meal_count INTEGER NOT NULL DEFAULT 0,
    workout_count INTEGER NOT NULL DEFAULT 0,
    weigh_in_count INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sync_snapshots_lookup ON sync_snapshots (sync_key_hash, profile_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS health_ingest_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sync_key_hash TEXT NOT NULL,
    profile_id TEXT NOT NULL DEFAULT 'default',
    source TEXT NOT NULL DEFAULT 'health_connect',
    payload_json TEXT NOT NULL,
    received_at TEXT NOT NULL,
    consumed_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_health_ingest_lookup ON health_ingest_records (sync_key_hash, profile_id, id DESC)`,
] as const;

const initializedDbs = new WeakSet<WorkerD1Database>();

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Code, X-Profile-Id',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function ensureSchema(db: WorkerD1Database): Promise<void> {
  if (initializedDbs.has(db)) {
    return;
  }
  for (const sql of SCHEMA_STATEMENTS) {
    await db.prepare(sql).run();
  }
  initializedDbs.add(db);
}

async function normalizeAndHashSyncCode(
  rawSyncCode: unknown,
): Promise<{ ok: true; hash: string } | { ok: false; response: Response }> {
  if (typeof rawSyncCode !== 'string') {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'syncCode must be a string.', code: 'INVALID_SYNC_CODE' },
        400,
      ),
    };
  }
  const normalized = rawSyncCode.trim().toLowerCase();
  if (normalized.length < 6 || normalized.length > 128) {
    return {
      ok: false,
      response: jsonResponse(
        {
          error: 'Sync code must be between 6 and 128 characters.',
          code: 'INVALID_SYNC_CODE',
        },
        400,
      ),
    };
  }
  const bytes = new TextEncoder().encode(`fittrack-sync-v1:${normalized}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { ok: true, hash };
}

function countBackupEntries(backup: unknown): {
  mealCount: number;
  workoutCount: number;
  weighInCount: number;
  hasUserLogs: boolean;
} {
  if (!isRecord(backup)) {
    return { mealCount: 0, workoutCount: 0, weighInCount: 0, hasUserLogs: false };
  }
  const meals = Array.isArray(backup.meals) ? backup.meals : [];
  const workouts = Array.isArray(backup.workouts) ? backup.workouts : [];
  const weighIns = Array.isArray(backup.weighIns) ? backup.weighIns : [];

  const hasNonSeedMeals = meals.some(
    (m) =>
      isRecord(m) &&
      m.source !== 'seed' &&
      (typeof m.id !== 'string' || !m.id.startsWith('seed-')),
  );
  const hasNonSeedWorkouts = workouts.some(
    (w) => isRecord(w) && (typeof w.id !== 'string' || !w.id.startsWith('seed-')),
  );
  const hasNonSeedWeighIns = weighIns.some(
    (w) =>
      isRecord(w) &&
      (typeof w.id !== 'string' ||
        (!w.id.startsWith('seed-') && !w.id.startsWith('baseline-weighin-'))),
  );

  return {
    mealCount: meals.length,
    workoutCount: workouts.length,
    weighInCount: weighIns.length,
    hasUserLogs: hasNonSeedMeals || hasNonSeedWorkouts || hasNonSeedWeighIns,
  };
}

async function archiveSnapshotAndPrune(
  db: WorkerD1Database,
  syncKeyHash: string,
  profileId: string,
  row: { state_revision: number; payload_json: string },
  createdAt: string,
): Promise<void> {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.payload_json);
  } catch {
    parsed = null;
  }
  const counts = countBackupEntries(parsed);

  await db
    .prepare(
      `INSERT INTO sync_snapshots (
        sync_key_hash,
        profile_id,
        state_revision,
        meal_count,
        workout_count,
        weigh_in_count,
        payload_json,
        created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      syncKeyHash,
      profileId,
      row.state_revision,
      counts.mealCount,
      counts.workoutCount,
      counts.weighInCount,
      row.payload_json,
      createdAt,
    )
    .run();

  const { results } = await db
    .prepare(
      `SELECT id FROM sync_snapshots
       WHERE sync_key_hash = ? AND profile_id = ?
       ORDER BY id DESC`,
    )
    .bind(syncKeyHash, profileId)
    .all<{ id: number }>();

  if (results.length > MAX_SNAPSHOTS_PER_PROFILE) {
    const stale = results.slice(MAX_SNAPSHOTS_PER_PROFILE);
    for (const item of stale) {
      await db
        .prepare(`DELETE FROM sync_snapshots WHERE id = ?`)
        .bind(item.id)
        .run();
    }
  }
}

async function parseJsonObject(
  request: Request,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'Invalid JSON request body.' }, 400),
    };
  }
  if (!isRecord(body)) {
    return {
      ok: false,
      response: jsonResponse({ error: 'Request body must be a JSON object.' }, 400),
    };
  }
  return { ok: true, data: body };
}

function buildMealPrompt(contextText?: string): string {
  const base =
    'Analyze the meal in this photo and estimate every visible food or drink item. Return realistic portion sizes and macros (calories, proteinG, carbsG, fatG) for each item as valid JSON.';
  const trimmed = contextText?.trim();
  return trimmed ? `${base} Additional user context: ${trimmed}` : base;
}

function buildTextMealPrompt(textDescription: string): string {
  return `Estimate every food or drink item in this meal description with realistic portion sizes and macros (calories, proteinG, carbsG, fatG) as valid JSON: ${textDescription.trim()}`;
}

function buildNutritionLabelPrompt(contextText?: string): string {
  const base =
    'Read the Nutrition Facts label in this photo. Set mealName to the product name (or "Packaged Food"), and return 1 item in items with portion set to the exact serving size from the label and calories, proteinG, carbsG, fatG per serving as valid JSON.';
  const trimmed = contextText?.trim();
  return trimmed ? `${base} Additional user context: ${trimmed}` : base;
}

async function handleAnalyzeMeal(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'Server GEMINI_API_KEY is not configured.',
        code: 'MISSING_SERVER_KEY',
      },
      500,
    );
  }

  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const record = parsedBody.data;
  const mode =
    record.mode === 'text' || record.mode === 'label' ? record.mode : 'photo';
  const contextText =
    typeof record.contextText === 'string' ? record.contextText : undefined;
  const textDescription =
    typeof record.textDescription === 'string'
      ? record.textDescription.trim()
      : '';
  const imageBase64 =
    typeof record.imageBase64 === 'string' ? record.imageBase64.trim() : '';

  let parts: unknown[];
  if (mode === 'text') {
    if (!textDescription) {
      return jsonResponse({ error: 'textDescription is required.' }, 400);
    }
    if (textDescription.length > 4000) {
      return jsonResponse(
        { error: 'textDescription exceeds maximum allowed length.' },
        413,
      );
    }
    parts = [{ text: buildTextMealPrompt(textDescription) }];
  } else {
    if (!imageBase64) {
      return jsonResponse({ error: 'imageBase64 is required.' }, 400);
    }
    if (imageBase64.length > MAX_BASE64_LENGTH) {
      return jsonResponse(
        { error: 'Image payload exceeds maximum allowed size.' },
        413,
      );
    }
    const rawMime =
      typeof record.mimeType === 'string' && record.mimeType.trim()
        ? record.mimeType.trim().toLowerCase()
        : 'image/jpeg';
    const mimeType = ALLOWED_MIME_TYPES.has(rawMime) ? rawMime : 'image/jpeg';
    parts = [
      {
        text:
          mode === 'label'
            ? buildNutritionLabelPrompt(contextText)
            : buildMealPrompt(contextText),
      },
      {
        inlineData: {
          mimeType,
          data: imageBase64,
        },
      },
    ];
  }

  const preferred =
    typeof record.modelPreference === 'string' ? record.modelPreference : 'auto';
  const modelOrder =
    preferred &&
    preferred !== 'auto' &&
    (GEMINI_FALLBACK_MODELS as readonly string[]).includes(preferred)
      ? [preferred, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== preferred)]
      : [...GEMINI_FALLBACK_MODELS];

  let geminiRes: Response | null = null;
  try {
    for (const model of modelOrder) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      });
      geminiRes = res;
      if (res.ok) {
        break;
      }
      if (
        res.status !== 404 &&
        res.status !== 429 &&
        res.status !== 500 &&
        res.status !== 502 &&
        res.status !== 503 &&
        res.status !== 504
      ) {
        break;
      }
    }
  } catch {
    return jsonResponse(
      { error: 'Failed to connect to Gemini API.', code: 'NETWORK_ERROR' },
      502,
    );
  }

  if (!geminiRes || !geminiRes.ok) {
    const rawStatus = geminiRes?.status ?? 502;
    const status =
      rawStatus === 401 || rawStatus === 403 || rawStatus === 429
        ? rawStatus
        : 502;
    return jsonResponse(
      {
        error: `Gemini API returned status ${rawStatus}.`,
        code: status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
      },
      status,
    );
  }

  try {
    const data = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => p.thought !== true)
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim() ?? '';

    const cleaned = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as {
      mealName?: unknown;
      items?: unknown;
      notes?: unknown;
    };

    if (!Array.isArray(parsed.items) || parsed.items.length === 0) {
      return jsonResponse(
        { error: 'No food items detected.', code: 'EMPTY_RESULT' },
        502,
      );
    }

    return jsonResponse(
      {
        mealName:
          typeof parsed.mealName === 'string' && parsed.mealName.trim()
            ? parsed.mealName.trim()
            : 'Estimated Meal',
        items: parsed.items,
        notes: typeof parsed.notes === 'string' ? parsed.notes : undefined,
      },
      200,
    );
  } catch {
    return jsonResponse(
      { error: 'Malformed JSON from Gemini API.', code: 'MALFORMED_RESPONSE' },
      502,
    );
  }
}

async function handleGenerateWeeklyPlan(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'Server GEMINI_API_KEY is not configured.',
        code: 'MISSING_SERVER_KEY',
      },
      500,
    );
  }

  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const prompt =
    typeof parsedBody.data.prompt === 'string'
      ? parsedBody.data.prompt.trim()
      : '';
  const responseSchema = parsedBody.data.responseSchema;
  if (!prompt || !isRecord(responseSchema)) {
    return jsonResponse(
      { error: 'prompt and responseSchema are required.' },
      400,
    );
  }

  const preferred =
    typeof parsedBody.data.modelPreference === 'string'
      ? parsedBody.data.modelPreference
      : 'auto';
  const modelOrder =
    preferred &&
    preferred !== 'auto' &&
    (GEMINI_FALLBACK_MODELS as readonly string[]).includes(preferred)
      ? [preferred, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== preferred)]
      : [...GEMINI_FALLBACK_MODELS];

  let geminiRes: Response | null = null;
  let modelUsed = modelOrder[0] ?? 'gemini-3.8-flash';
  try {
    for (const model of modelOrder) {
      modelUsed = model;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json',
            responseSchema,
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      });
      geminiRes = res;
      if (res.ok) break;
      if (
        res.status !== 404 &&
        res.status !== 429 &&
        res.status !== 500 &&
        res.status !== 502 &&
        res.status !== 503 &&
        res.status !== 504
      ) {
        break;
      }
    }
  } catch {
    return jsonResponse(
      { error: 'Failed to connect to Gemini API.', code: 'NETWORK_ERROR' },
      502,
    );
  }

  if (!geminiRes || !geminiRes.ok) {
    const rawStatus = geminiRes?.status ?? 502;
    const status =
      rawStatus === 401 || rawStatus === 403 || rawStatus === 429
        ? rawStatus
        : 502;
    return jsonResponse(
      {
        error: `Gemini API returned status ${rawStatus}.`,
        code: status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
      },
      status,
    );
  }

  try {
    const data = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => p.thought !== true)
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim() ?? '';
    const cleaned = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const plan = JSON.parse(cleaned) as unknown;
    return jsonResponse({ ok: true, modelUsed, plan }, 200);
  } catch {
    return jsonResponse(
      { error: 'Malformed JSON from Gemini API.', code: 'MALFORMED_RESPONSE' },
      502,
    );
  }
}

async function handleSyncPull(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const { results } = await db
    .prepare(
      `SELECT
         sync_key_hash,
         profile_id,
         profile_name,
         is_seeded_default,
         created_at,
         state_revision,
         last_modified_at,
         payload_json,
         updated_at
       FROM sync_profiles
       WHERE sync_key_hash = ?
       ORDER BY is_seeded_default DESC, created_at ASC`,
    )
    .bind(keyResult.hash)
    .all<SyncProfileRow>();

  const profiles = results
    .map((row) => {
      try {
        const backup = JSON.parse(row.payload_json) as unknown;
        return {
          summary: {
            id: row.profile_id,
            name: row.profile_name,
            isSeededDefault: Boolean(row.is_seeded_default),
            createdAt: row.created_at,
          },
          stateRevision: row.state_revision,
          lastModifiedAt: row.last_modified_at,
          updatedAt: row.updated_at,
          backup,
        };
      } catch {
        return null;
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return jsonResponse({
    ok: true,
    serverTime: new Date().toISOString(),
    profiles,
  });
}

async function handleSyncPush(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const rawProfiles = parsedBody.data.profiles;
  if (!Array.isArray(rawProfiles)) {
    return jsonResponse({ error: '"profiles" must be an array.' }, 400);
  }
  if (rawProfiles.length > MAX_PROFILES_PER_PUSH) {
    return jsonResponse(
      { error: `Maximum ${MAX_PROFILES_PER_PUSH} profiles per sync push.` },
      413,
    );
  }

  const force = Boolean(parsedBody.data.force);
  const nowIso = new Date().toISOString();
  const results: Array<{
    profileId: string;
    status: 'updated' | 'created' | 'unchanged' | 'conflict';
    stateRevision: number;
  }> = [];

  for (const item of rawProfiles) {
    if (!isRecord(item) || !isRecord(item.summary) || !isRecord(item.backup)) {
      return jsonResponse(
        { error: 'Each profile item must include summary and backup objects.' },
        400,
      );
    }
    const profileId =
      typeof item.summary.id === 'string' ? item.summary.id.trim() : '';
    const profileName =
      typeof item.summary.name === 'string' ? item.summary.name.trim() : '';
    if (!profileId || !profileName) {
      return jsonResponse(
        { error: 'Profile summary must include non-empty id and name.' },
        400,
      );
    }

    const backup = item.backup;
    if (
      backup.schemaVersion !== 1 ||
      !Array.isArray(backup.meals) ||
      !Array.isArray(backup.workouts) ||
      !Array.isArray(backup.weighIns)
    ) {
      return jsonResponse(
        { error: `Invalid backup schema for profile "${profileId}".` },
        400,
      );
    }

    const payloadJson = JSON.stringify(backup);
    if (payloadJson.length > MAX_PROFILE_PAYLOAD_BYTES) {
      return jsonResponse(
        { error: `Payload for profile "${profileId}" exceeds 2 MB limit.` },
        413,
      );
    }

    const incomingRevision =
      typeof item.stateRevision === 'number' &&
      Number.isFinite(item.stateRevision) &&
      item.stateRevision >= 0
        ? Math.round(item.stateRevision)
        : 1;
    const lastModifiedAt =
      typeof item.lastModifiedAt === 'string' && item.lastModifiedAt.trim()
        ? item.lastModifiedAt.trim()
        : nowIso;
    const createdAt =
      typeof item.summary.createdAt === 'string' && item.summary.createdAt.trim()
        ? item.summary.createdAt.trim()
        : nowIso;
    const isSeededDefault = item.summary.isSeededDefault ? 1 : 0;

    const existing = await db
      .prepare(
        `SELECT state_revision, payload_json
         FROM sync_profiles
         WHERE sync_key_hash = ? AND profile_id = ?`,
      )
      .bind(keyResult.hash, profileId)
      .first<{ state_revision: number; payload_json: string }>();

    if (existing) {
      if (!force) {
        if (existing.state_revision > incomingRevision) {
          results.push({
            profileId,
            status: 'conflict',
            stateRevision: existing.state_revision,
          });
          continue;
        }

        // Extra anti-clobber guard: never let an unedited seed payload wipe real cloud logs
        if (incomingRevision <= 1) {
          let existingParsed: unknown = null;
          try {
            existingParsed = JSON.parse(existing.payload_json);
          } catch {
            existingParsed = null;
          }
          const existingCounts = countBackupEntries(existingParsed);
          const incomingCounts = countBackupEntries(backup);
          if (existingCounts.hasUserLogs && !incomingCounts.hasUserLogs) {
            results.push({
              profileId,
              status: 'conflict',
              stateRevision: existing.state_revision,
            });
            continue;
          }
        }
      }

      if (
        existing.state_revision === incomingRevision &&
        existing.payload_json === payloadJson
      ) {
        results.push({
          profileId,
          status: 'unchanged',
          stateRevision: existing.state_revision,
        });
        continue;
      }

      if (existing.payload_json !== payloadJson) {
        await archiveSnapshotAndPrune(
          db,
          keyResult.hash,
          profileId,
          existing,
          nowIso,
        );
      }
    }

    const storedRevision = Math.max(1, incomingRevision);
    await db
      .prepare(
        `INSERT INTO sync_profiles (
          sync_key_hash,
          profile_id,
          profile_name,
          is_seeded_default,
          created_at,
          state_revision,
          last_modified_at,
          payload_json,
          updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(sync_key_hash, profile_id) DO UPDATE SET
          profile_name = excluded.profile_name,
          is_seeded_default = excluded.is_seeded_default,
          state_revision = excluded.state_revision,
          last_modified_at = excluded.last_modified_at,
          payload_json = excluded.payload_json,
          updated_at = excluded.updated_at`,
      )
      .bind(
        keyResult.hash,
        profileId,
        profileName,
        isSeededDefault,
        createdAt,
        storedRevision,
        lastModifiedAt,
        payloadJson,
        nowIso,
      )
      .run();

    results.push({
      profileId,
      status: existing ? 'updated' : 'created',
      stateRevision: storedRevision,
    });
  }

  return jsonResponse({
    ok: true,
    serverTime: nowIso,
    results,
  });
}

async function handleSyncSnapshots(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    typeof parsedBody.data.profileId === 'string'
      ? parsedBody.data.profileId.trim()
      : '';
  if (!profileId) {
    return jsonResponse({ error: 'profileId is required.' }, 400);
  }

  const { results } = await db
    .prepare(
      `SELECT id, state_revision, meal_count, workout_count, weigh_in_count, created_at
       FROM sync_snapshots
       WHERE sync_key_hash = ? AND profile_id = ?
       ORDER BY id DESC
       LIMIT ${MAX_SNAPSHOTS_PER_PROFILE}`,
    )
    .bind(keyResult.hash, profileId)
    .all<SyncSnapshotRow>();

  return jsonResponse({
    ok: true,
    snapshots: results.map((row) => ({
      id: row.id,
      stateRevision: row.state_revision,
      mealCount: row.meal_count,
      workoutCount: row.workout_count,
      weighInCount: row.weigh_in_count,
      createdAt: row.created_at,
    })),
  });
}

async function handleRestoreSnapshot(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    typeof parsedBody.data.profileId === 'string'
      ? parsedBody.data.profileId.trim()
      : '';
  const snapshotId = parsedBody.data.snapshotId;
  if (
    !profileId ||
    typeof snapshotId !== 'number' ||
    !Number.isInteger(snapshotId) ||
    snapshotId <= 0
  ) {
    return jsonResponse(
      { error: 'Valid profileId and snapshotId are required.' },
      400,
    );
  }

  const snapshot = await db
    .prepare(
      `SELECT id, state_revision, payload_json, created_at
       FROM sync_snapshots
       WHERE id = ? AND sync_key_hash = ? AND profile_id = ?`,
    )
    .bind(snapshotId, keyResult.hash, profileId)
    .first<{
      id: number;
      state_revision: number;
      payload_json: string;
      created_at: string;
    }>();

  if (!snapshot) {
    return jsonResponse({ error: 'Snapshot not found.' }, 404);
  }

  let parsedBackup: unknown;
  try {
    parsedBackup = JSON.parse(snapshot.payload_json);
  } catch {
    return jsonResponse({ error: 'Snapshot payload is corrupted.' }, 500);
  }

  const nowIso = new Date().toISOString();
  const currentRow = await db
    .prepare(
      `SELECT state_revision, payload_json
       FROM sync_profiles
       WHERE sync_key_hash = ? AND profile_id = ?`,
    )
    .bind(keyResult.hash, profileId)
    .first<{ state_revision: number; payload_json: string }>();

  if (currentRow && currentRow.payload_json !== snapshot.payload_json) {
    await archiveSnapshotAndPrune(
      db,
      keyResult.hash,
      profileId,
      currentRow,
      nowIso,
    );
  }

  const newRevision =
    Math.max(currentRow?.state_revision ?? 0, snapshot.state_revision) + 1;

  const existingProfileName =
    isRecord(parsedBackup) &&
    isRecord(parsedBackup.profile) &&
    typeof parsedBackup.profile.name === 'string' &&
    parsedBackup.profile.name.trim()
      ? parsedBackup.profile.name.trim()
      : profileId === 'default'
        ? 'AJ'
        : profileId;

  await db
    .prepare(
      `INSERT INTO sync_profiles (
        sync_key_hash,
        profile_id,
        profile_name,
        is_seeded_default,
        created_at,
        state_revision,
        last_modified_at,
        payload_json,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(sync_key_hash, profile_id) DO UPDATE SET
        state_revision = excluded.state_revision,
        last_modified_at = excluded.last_modified_at,
        payload_json = excluded.payload_json,
        updated_at = excluded.updated_at`,
    )
    .bind(
      keyResult.hash,
      profileId,
      existingProfileName,
      profileId === 'default' ? 1 : 0,
      nowIso,
      newRevision,
      nowIso,
      snapshot.payload_json,
      nowIso,
    )
    .run();

  return jsonResponse({
    ok: true,
    stateRevision: newRevision,
    lastModifiedAt: nowIso,
    backup: parsedBackup,
  });
}

async function handleDeleteCloudProfile(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    typeof parsedBody.data.profileId === 'string'
      ? parsedBody.data.profileId.trim()
      : '';
  if (!profileId) {
    return jsonResponse({ error: 'profileId is required.' }, 400);
  }
  if (profileId === 'default') {
    return jsonResponse(
      { error: 'Cannot delete the default seeded profile.' },
      400,
    );
  }

  const nowIso = new Date().toISOString();
  const currentRow = await db
    .prepare(
      `SELECT state_revision, payload_json
       FROM sync_profiles
       WHERE sync_key_hash = ? AND profile_id = ?`,
    )
    .bind(keyResult.hash, profileId)
    .first<{ state_revision: number; payload_json: string }>();

  if (currentRow) {
    await archiveSnapshotAndPrune(
      db,
      keyResult.hash,
      profileId,
      currentRow,
      nowIso,
    );
    await db
      .prepare(
        `DELETE FROM sync_profiles WHERE sync_key_hash = ? AND profile_id = ?`,
      )
      .bind(keyResult.hash, profileId)
      .run();
  }

  return jsonResponse({ ok: true });
}

interface HealthIngestRow {
  id: number;
  source: string;
  payload_json: string;
  received_at: string;
  consumed_at: string | null;
}

function buildHealthScreenshotPrompt(contextText?: string): string {
  const base = [
    'Read this body composition scale report or fitness screenshot (such as a Xiaomi Home / Xiaomi Body Composition Scale S400 / Mi Scale exported report image).',
    'Extract ONLY metrics clearly visible in the image as valid JSON:',
    'date (YYYY-MM-DD if visible; convert DD/MM/YYYY HH:mm such as "21/02/2026 12:36" to "2026-02-21"), weightKg (kg, converting lbs to kg if needed),',
    'bodyComp (bodyScore, bmi, bodyFatPct %, fatMassKg kg, waterMassKg kg, waterPct %, boneMassKg kg, bonePct %, proteinMassKg kg, proteinPct %, muscleMassKg kg, musclePct %, skeletalMuscleMassKg kg, leanBodyMassKg [Fat-free body weight] kg, visceralFat, bmrKcal, waistHipRatio, metabolicAge [Body age], bodyType [highlighted cell in Body type chart], standardWeightKg, weightControlKg [signed kg], fatControlKg [signed kg], muscleControl [e.g. "Keep it up"], heartRateBpm),',
    'and steps, sleepHours, or workouts ONLY if present in the image.',
    'Carefully distinguish mass (kg) vs percentage (%) fields. Omit any fields not shown in the image. Do not invent numbers.',
  ].join(' ');
  const trimmed = contextText?.trim();
  return trimmed ? `${base} Additional user context: ${trimmed}` : base;
}

async function handleAnalyzeHealthScreenshot(
  request: Request,
  env: WorkerEnv,
): Promise<Response> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'Server GEMINI_API_KEY is not configured.',
        code: 'MISSING_SERVER_KEY',
      },
      500,
    );
  }

  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const record = parsedBody.data;
  const imageBase64 =
    typeof record.imageBase64 === 'string' ? record.imageBase64.trim() : '';
  if (!imageBase64) {
    return jsonResponse({ error: 'imageBase64 is required.' }, 400);
  }
  if (imageBase64.length > MAX_BASE64_LENGTH) {
    return jsonResponse(
      { error: 'Image payload exceeds maximum allowed size.' },
      413,
    );
  }

  const rawMime =
    typeof record.mimeType === 'string' && record.mimeType.trim()
      ? record.mimeType.trim().toLowerCase()
      : 'image/jpeg';
  const mimeType = ALLOWED_MIME_TYPES.has(rawMime) ? rawMime : 'image/jpeg';
  const contextText =
    typeof record.contextText === 'string' ? record.contextText : undefined;

  const preferred =
    typeof record.modelPreference === 'string' ? record.modelPreference : 'auto';
  const modelOrder =
    preferred &&
    preferred !== 'auto' &&
    (GEMINI_FALLBACK_MODELS as readonly string[]).includes(preferred)
      ? [preferred, ...GEMINI_FALLBACK_MODELS.filter((m) => m !== preferred)]
      : [...GEMINI_FALLBACK_MODELS];

  const parts = [
    { text: buildHealthScreenshotPrompt(contextText) },
    {
      inlineData: {
        mimeType,
        data: imageBase64,
      },
    },
  ];

  let geminiRes: Response | null = null;
  let modelUsed = modelOrder[0] ?? 'gemini-3.8-flash';
  try {
    for (const model of modelOrder) {
      modelUsed = model;
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: HEALTH_SCREENSHOT_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      });
      geminiRes = res;
      if (res.ok) break;
      if (
        res.status !== 404 &&
        res.status !== 429 &&
        res.status !== 500 &&
        res.status !== 502 &&
        res.status !== 503 &&
        res.status !== 504
      ) {
        break;
      }
    }
  } catch {
    return jsonResponse(
      { error: 'Failed to connect to Gemini API.', code: 'NETWORK_ERROR' },
      502,
    );
  }

  if (!geminiRes || !geminiRes.ok) {
    const rawStatus = geminiRes?.status ?? 502;
    const status =
      rawStatus === 401 || rawStatus === 403 || rawStatus === 429
        ? rawStatus
        : 502;
    return jsonResponse(
      {
        error: `Gemini API returned status ${rawStatus}.`,
        code: status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
      },
      status,
    );
  }

  try {
    const data = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };
    const text =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => p.thought !== true)
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim() ?? '';
    const cleaned = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const extracted = JSON.parse(cleaned) as unknown;
    if (!isRecord(extracted)) {
      return jsonResponse(
        { error: 'Malformed JSON from Gemini API.', code: 'MALFORMED_RESPONSE' },
        502,
      );
    }
    return jsonResponse({ ok: true, modelUsed, extracted }, 200);
  } catch {
    return jsonResponse(
      { error: 'Malformed JSON from Gemini API.', code: 'MALFORMED_RESPONSE' },
      502,
    );
  }
}

function extractSyncCodeFromRequest(
  request: Request,
  url: URL,
  body: Record<string, unknown>,
): unknown {
  const authHeader = request.headers.get('Authorization')?.trim();
  if (authHeader) {
    const bearer = /^Bearer\s+(.+)$/i.exec(authHeader);
    if (bearer?.[1]?.trim()) {
      return bearer[1].trim();
    }
  }
  const headerCode = request.headers.get('X-Sync-Code')?.trim();
  if (headerCode) {
    return headerCode;
  }
  const queryCode = url.searchParams.get('syncCode')?.trim();
  if (queryCode) {
    return queryCode;
  }
  return body.syncCode;
}

async function handleHealthIngest(
  request: Request,
  url: URL,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const rawSyncCode = extractSyncCodeFromRequest(request, url, parsedBody.data);
  const keyResult = await normalizeAndHashSyncCode(rawSyncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    request.headers.get('X-Profile-Id')?.trim() ||
    url.searchParams.get('profileId')?.trim() ||
    (typeof parsedBody.data.profileId === 'string' &&
    parsedBody.data.profileId.trim()
      ? parsedBody.data.profileId.trim()
      : 'default');

  const source =
    typeof parsedBody.data.source === 'string' && parsedBody.data.source.trim()
      ? parsedBody.data.source.trim().slice(0, 64)
      : 'health_connect';

  // Strip syncCode before persisting payload in D1
  const payloadToStore: Record<string, unknown> = { ...parsedBody.data };
  delete payloadToStore.syncCode;

  const payloadJson = JSON.stringify(payloadToStore);
  if (payloadJson.length > MAX_HEALTH_INGEST_BYTES) {
    return jsonResponse(
      { error: 'Health ingest payload exceeds 512 KB limit.' },
      413,
    );
  }

  const nowIso = new Date().toISOString();
  const insertRes = await db
    .prepare(
      `INSERT INTO health_ingest_records (
        sync_key_hash,
        profile_id,
        source,
        payload_json,
        received_at,
        consumed_at
      ) VALUES (?, ?, ?, ?, ?, NULL)`,
    )
    .bind(keyResult.hash, profileId, source, payloadJson, nowIso)
    .run();

  const lastRowId =
    typeof insertRes.meta?.last_row_id === 'number'
      ? insertRes.meta.last_row_id
      : 0;

  const { results } = await db
    .prepare(
      `SELECT id FROM health_ingest_records
       WHERE sync_key_hash = ? AND profile_id = ?
       ORDER BY id DESC`,
    )
    .bind(keyResult.hash, profileId)
    .all<{ id: number }>();

  if (results.length > MAX_HEALTH_RECORDS_PER_PROFILE) {
    const stale = results.slice(MAX_HEALTH_RECORDS_PER_PROFILE);
    for (const item of stale) {
      await db
        .prepare(`DELETE FROM health_ingest_records WHERE id = ?`)
        .bind(item.id)
        .run();
    }
  }

  return jsonResponse({
    ok: true,
    id: lastRowId,
    profileId,
    source,
    receivedAt: nowIso,
  });
}

async function handleHealthPull(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    typeof parsedBody.data.profileId === 'string' &&
    parsedBody.data.profileId.trim()
      ? parsedBody.data.profileId.trim()
      : 'default';
  const includeConsumed = Boolean(parsedBody.data.includeConsumed);
  const limit =
    typeof parsedBody.data.limit === 'number' &&
    Number.isInteger(parsedBody.data.limit) &&
    parsedBody.data.limit >= 1 &&
    parsedBody.data.limit <= 100
      ? parsedBody.data.limit
      : 50;

  const sql = includeConsumed
    ? `SELECT id, source, payload_json, received_at, consumed_at
       FROM health_ingest_records
       WHERE sync_key_hash = ? AND profile_id = ?
       ORDER BY id ASC
       LIMIT ?`
    : `SELECT id, source, payload_json, received_at, consumed_at
       FROM health_ingest_records
       WHERE sync_key_hash = ? AND profile_id = ? AND consumed_at IS NULL
       ORDER BY id ASC
       LIMIT ?`;

  const { results } = await db
    .prepare(sql)
    .bind(keyResult.hash, profileId, limit)
    .all<HealthIngestRow>();

  const records = results
    .map((row) => {
      try {
        return {
          id: row.id,
          source: row.source,
          receivedAt: row.received_at,
          consumedAt: row.consumed_at,
          payload: JSON.parse(row.payload_json) as unknown,
        };
      } catch {
        return null;
      }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return jsonResponse({
    ok: true,
    serverTime: new Date().toISOString(),
    records,
  });
}

async function handleHealthAck(
  request: Request,
  db: WorkerD1Database,
): Promise<Response> {
  const parsedBody = await parseJsonObject(request);
  if (!parsedBody.ok) {
    return parsedBody.response;
  }

  const keyResult = await normalizeAndHashSyncCode(parsedBody.data.syncCode);
  if (!keyResult.ok) {
    return keyResult.response;
  }

  const profileId =
    typeof parsedBody.data.profileId === 'string' &&
    parsedBody.data.profileId.trim()
      ? parsedBody.data.profileId.trim()
      : 'default';

  const rawIds = parsedBody.data.recordIds;
  if (!Array.isArray(rawIds)) {
    return jsonResponse({ error: '"recordIds" must be an array.' }, 400);
  }

  const ids = rawIds
    .filter(
      (id): id is number =>
        typeof id === 'number' && Number.isInteger(id) && id > 0,
    )
    .slice(0, 100);

  const nowIso = new Date().toISOString();
  for (const id of ids) {
    await db
      .prepare(
        `UPDATE health_ingest_records
         SET consumed_at = ?
         WHERE id = ? AND sync_key_hash = ? AND profile_id = ?`,
      )
      .bind(nowIso, id, keyResult.hash, profileId)
      .run();
  }

  return jsonResponse({ ok: true, acknowledgedCount: ids.length });
}

export const workerHandler = {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith('/api/')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      if (pathname === '/api/health' && request.method === 'GET') {
        return jsonResponse({
          ok: true,
          d1Bound: Boolean(env.DB),
          serverGeminiConfigured: Boolean(env.GEMINI_API_KEY?.trim()),
        });
      }

      if (pathname === '/api/analyze-meal' && request.method === 'POST') {
        return handleAnalyzeMeal(request, env);
      }

      if (
        pathname === '/api/analyze-health-screenshot' &&
        request.method === 'POST'
      ) {
        return handleAnalyzeHealthScreenshot(request, env);
      }

      if (
        pathname === '/api/generate-weekly-plan' &&
        request.method === 'POST'
      ) {
        return handleGenerateWeeklyPlan(request, env);
      }

      if (!env.DB) {
        return jsonResponse(
          { error: 'Cloudflare D1 database binding (DB) is not configured.' },
          500,
        );
      }

      await ensureSchema(env.DB);

      if (pathname === '/api/sync/pull' && request.method === 'POST') {
        return handleSyncPull(request, env.DB);
      }
      if (pathname === '/api/sync/push' && request.method === 'POST') {
        return handleSyncPush(request, env.DB);
      }
      if (pathname === '/api/sync/snapshots' && request.method === 'POST') {
        return handleSyncSnapshots(request, env.DB);
      }
      if (
        pathname === '/api/sync/restore-snapshot' &&
        request.method === 'POST'
      ) {
        return handleRestoreSnapshot(request, env.DB);
      }
      if (
        pathname === '/api/sync/delete-profile' &&
        request.method === 'POST'
      ) {
        return handleDeleteCloudProfile(request, env.DB);
      }
      if (pathname === '/api/health/ingest' && request.method === 'POST') {
        return handleHealthIngest(request, url, env.DB);
      }
      if (pathname === '/api/health/pull' && request.method === 'POST') {
        return handleHealthPull(request, env.DB);
      }
      if (pathname === '/api/health/ack' && request.method === 'POST') {
        return handleHealthAck(request, env.DB);
      }

      return jsonResponse({ error: 'API route not found.' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};

export default workerHandler;
