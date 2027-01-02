import {
  normalizeHealthPayload,
  sanitizeBodyComposition,
} from '../../domain/miFitnessSync';
import type {
  BodyCompositionMetrics,
  CardioMode,
  GeminiModelPreference,
  HealthSyncBundle,
  IsoDate,
} from '../../domain/types';
import { resolveApiUrl } from '../apiBase';
import { fetchGeminiWithFallback } from './geminiClient';
import { isAbortError, resolveGeminiApiKey } from './mealEstimator';

export const HEALTH_SCREENSHOT_PROXY_ENDPOINT = '/api/analyze-health-screenshot';

export interface ExtractedHealthScreenshot {
  date: IsoDate;
  steps?: number;
  sleepHours?: number;
  weightKg?: number;
  bodyComp?: BodyCompositionMetrics;
  workouts: Array<{
    activityLabel: string;
    mode: CardioMode;
    durationMin: number;
    estimatedCaloriesBurned: number;
    notes?: string;
  }>;
  notes?: string;
  modelUsed?: string;
}

export interface AnalyzeHealthScreenshotInput {
  imageBase64: string;
  mimeType: string;
  fallbackDate: IsoDate;
  contextText?: string;
  apiKey?: string;
  endpointMode?: 'direct' | 'proxy';
  modelPreference?: GeminiModelPreference;
  signal?: AbortSignal;
}

export const GEMINI_HEALTH_SCREENSHOT_SCHEMA = {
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
} as const;

export function buildHealthScreenshotPrompt(contextText?: string): string {
  const base = [
    'Read this body composition scale report or fitness screenshot (such as a Xiaomi Home / Xiaomi Body Composition Scale S400 / Mi Scale exported report image).',
    'Extract ONLY metrics clearly visible in the image as valid JSON:',
    '- date in YYYY-MM-DD if shown (NOTE: Xiaomi Home reports often show DD/MM/YYYY HH:mm such as "21/02/2026 12:36" -> convert to "2026-02-21"; omit if unclear).',
    '- weightKg: body weight in kilograms (convert lbs to kg if shown in lb).',
    '- bodyComp: extract ALL visible scale report metrics accurately, distinguishing kg mass vs % values:',
    '  * bodyScore (points out of 100), bmi, bodyFatPct (Body fat percentage %), fatMassKg (Fat mass kg),',
    '  * waterMassKg (Body water mass kg), waterPct (Body water %),',
    '  * boneMassKg (Bone mineral content kg), bonePct (Bone mineral percentage %),',
    '  * proteinMassKg (Protein mass kg), proteinPct (Protein percentage %),',
    '  * muscleMassKg (Muscle mass kg), musclePct (Muscle percentage %), skeletalMuscleMassKg (Skeletal muscle mass kg),',
    '  * leanBodyMassKg (Fat-free body weight kg), visceralFat (Visceral fat rating), bmrKcal (Basal metabolic rate kcal),',
    '  * waistHipRatio (Estimated waist-to-hip ratio, e.g. 0.8), metabolicAge (Body age in years),',
    '  * bodyType (highlighted cell in Body type chart, e.g. "Obese", "Overweight", "Fit", "Athletic", "Slim"),',
    '  * standardWeightKg (Standard weight kg), weightControlKg (signed Weight control kg, e.g. -16.5), fatControlKg (signed Fat control kg, e.g. -10.8), muscleControl (Muscle control label, e.g. "Keep it up" or "+1.2 kg").',
    '- Also include steps, sleepHours, or workouts ONLY if present in the image.',
    'Omit fields that are not shown in the image. Do not invent numbers.',
  ].join(' ');
  const trimmed = contextText?.trim();
  return trimmed ? `${base} Extra context: ${trimmed}` : base;
}

function parseRawGeminiJson(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    throw new Error('AI response was not a JSON object.');
  }

  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const rec = raw as Record<string, unknown>;
    if (Array.isArray(rec.candidates)) {
      const first = rec.candidates[0] as
        | { content?: { parts?: Array<{ text?: unknown; thought?: unknown }> } }
        | undefined;
      const text =
        first?.content?.parts
          ?.filter((p) => p?.thought !== true)
          .map((p) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim() ?? '';
      if (!text) {
        throw new Error('Gemini returned an empty screenshot analysis.');
      }
      return parseRawGeminiJson(text);
    }
    if (rec.extracted && typeof rec.extracted === 'object' && !Array.isArray(rec.extracted)) {
      return rec.extracted as Record<string, unknown>;
    }
    return rec;
  }

  throw new Error('Unexpected screenshot analysis response.');
}

export function extractedScreenshotToBundle(
  extracted: ExtractedHealthScreenshot,
): HealthSyncBundle {
  return {
    source: 'mi_fitness_screenshot',
    dailySteps:
      extracted.steps && extracted.steps > 0
        ? [{ date: extracted.date, steps: Math.round(extracted.steps) }]
        : [],
    sleep:
      extracted.sleepHours && extracted.sleepHours > 0
        ? [{ date: extracted.date, sleepHours: extracted.sleepHours }]
        : [],
    cardio: extracted.workouts.map((w) => ({
      date: extracted.date,
      mode: w.mode,
      activityLabel: w.activityLabel,
      durationMin: w.durationMin,
      estimatedCaloriesBurned: w.estimatedCaloriesBurned,
      notes: w.notes ?? 'Imported from Mi Fitness screenshot',
    })),
    weighIns:
      extracted.weightKg && extracted.weightKg >= 20
        ? [
            {
              date: extracted.date,
              weightKg: extracted.weightKg,
              isFasted: true,
              bodyComp: extracted.bodyComp,
              source: 'mi_fitness_screenshot',
              notes: extracted.notes,
            },
          ]
        : [],
  };
}

export async function analyzeHealthScreenshot(
  input: AnalyzeHealthScreenshotInput,
): Promise<ExtractedHealthScreenshot> {
  const mode = input.endpointMode ?? 'proxy';
  const mimeType = input.mimeType?.trim() || 'image/jpeg';

  let response: Response;
  let modelUsed: string | undefined;

  if (mode === 'proxy') {
    try {
      response = await fetch(resolveApiUrl(HEALTH_SCREENSHOT_PROXY_ENDPOINT), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: input.imageBase64,
          mimeType,
          contextText: input.contextText?.trim() || undefined,
          modelPreference: input.modelPreference,
        }),
        signal: input.signal,
      });
    } catch (err: unknown) {
      if (isAbortError(err)) throw err;
      throw new Error('Unable to reach the Mi Fitness screenshot scanner.');
    }
  } else {
    const apiKey = resolveGeminiApiKey(input.apiKey);
    if (!apiKey) {
      throw new Error(
        'No Gemini API key configured. Add one in Settings or switch AI mode to Cloudflare Proxy.',
      );
    }
    try {
      const result = await fetchGeminiWithFallback({
        apiKey,
        modelPreference: input.modelPreference,
        contents: [
          {
            parts: [
              { text: buildHealthScreenshotPrompt(input.contextText) },
              { inlineData: { mimeType, data: input.imageBase64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_HEALTH_SCREENSHOT_SCHEMA,
        },
        signal: input.signal,
      });
      response = result.response;
      modelUsed = result.modelUsed;
    } catch (err: unknown) {
      if (isAbortError(err)) throw err;
      throw new Error('Unable to connect to Gemini API for screenshot scan.');
    }
  }

  if (!response.ok) {
    let errMsg = `Screenshot scan failed with status ${response.status}.`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (typeof errBody.error === 'string' && errBody.error.trim()) {
        errMsg = errBody.error.trim();
      }
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  const rawJson = (await response.json()) as unknown;
  const parsed = parseRawGeminiJson(rawJson);
  const bundle = normalizeHealthPayload(
    parsed,
    input.fallbackDate,
    'mi_fitness_screenshot',
  );

  const primaryDate =
    bundle.weighIns[0]?.date ??
    bundle.dailySteps[0]?.date ??
    bundle.sleep[0]?.date ??
    bundle.cardio[0]?.date ??
    input.fallbackDate;

  const bodyComp =
    bundle.weighIns[0]?.bodyComp ??
    sanitizeBodyComposition(parsed.bodyComp ?? parsed);

  const extracted: ExtractedHealthScreenshot = {
    date: primaryDate,
    ...(bundle.dailySteps[0] ? { steps: bundle.dailySteps[0].steps } : {}),
    ...(bundle.sleep[0] ? { sleepHours: bundle.sleep[0].sleepHours } : {}),
    ...(bundle.weighIns[0] ? { weightKg: bundle.weighIns[0].weightKg } : {}),
    ...(bodyComp ? { bodyComp } : {}),
    workouts: bundle.cardio.map((c) => ({
      activityLabel: c.activityLabel,
      mode: c.mode,
      durationMin: c.durationMin,
      estimatedCaloriesBurned: c.estimatedCaloriesBurned,
      notes: c.notes,
    })),
    ...(typeof parsed.notes === 'string' && parsed.notes.trim()
      ? { notes: parsed.notes.trim() }
      : {}),
    ...(modelUsed ? { modelUsed } : {}),
  };

  if (
    extracted.steps === undefined &&
    extracted.sleepHours === undefined &&
    extracted.weightKg === undefined &&
    extracted.workouts.length === 0
  ) {
    throw new Error(
      'No steps, sleep, workouts, or Xiaomi scale readings were detected in this screenshot.',
    );
  }

  return extracted;
}
