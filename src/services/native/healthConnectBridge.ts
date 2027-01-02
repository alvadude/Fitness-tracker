import { registerPlugin } from '@capacitor/core';
import { normalizeHealthPayload } from '../../domain/miFitnessSync';
import type { HealthSyncBundle, IsoDate } from '../../domain/types';
import { isNativeAndroidApp } from '../apiBase';

export interface NativeHealthConnectStatus {
  available: boolean;
  status: 'available' | 'provider_update_required' | 'unavailable';
  grantedPermissions: string[];
  allGranted: boolean;
  hasAnyPermission?: boolean;
}

export interface NativeHealthConnectPermissionResult {
  grantedPermissions: string[];
  allGranted: boolean;
  hasAnyPermission?: boolean;
}

export interface NativeHealthConnectSyncPayload {
  dailySteps?: Array<{ date: string; steps: number }>;
  dailyActiveCalories?: Array<{ date: string; activeCaloriesKcal: number }>;
  dailyTotalCalories?: Array<{ date: string; totalCaloriesBurnedKcal: number }>;
  sleep?: Array<{ date: string; sleepHours: number }>;
  cardio?: Array<{
    date: string;
    mode: string;
    activityLabel: string;
    durationMin: number;
    estimatedCaloriesBurned: number;
    externalId?: string;
    notes?: string;
  }>;
  weighIns?: Array<{
    date: string;
    weightKg: number;
    isFasted?: boolean;
    bodyComp?: Record<string, unknown>;
    notes?: string;
  }>;
  syncedAt?: string;
}

export interface FitTrackHealthConnectPluginContract {
  getStatus(): Promise<NativeHealthConnectStatus>;
  requestPermissions(): Promise<NativeHealthConnectPermissionResult>;
  openHealthConnectSettings(): Promise<{ opened: boolean }>;
  syncRecentData(options?: {
    days?: number;
  }): Promise<NativeHealthConnectSyncPayload>;
}

const FitTrackHealthConnect =
  registerPlugin<FitTrackHealthConnectPluginContract>('FitTrackHealthConnect');

export function isNativeHealthConnectSupported(): boolean {
  return isNativeAndroidApp();
}

export async function getNativeHealthConnectStatus(): Promise<NativeHealthConnectStatus> {
  if (!isNativeAndroidApp()) {
    return {
      available: false,
      status: 'unavailable',
      grantedPermissions: [],
      allGranted: false,
      hasAnyPermission: false,
    };
  }
  return FitTrackHealthConnect.getStatus();
}

export async function requestNativeHealthConnectPermissions(): Promise<NativeHealthConnectPermissionResult> {
  if (!isNativeAndroidApp()) {
    throw new Error('Native Health Connect is only available in the FitTrack Android APK.');
  }
  return FitTrackHealthConnect.requestPermissions();
}

export async function openNativeHealthConnectSettings(): Promise<void> {
  if (!isNativeAndroidApp()) {
    return;
  }
  await FitTrackHealthConnect.openHealthConnectSettings();
}

export async function syncNativeHealthConnectData(options: {
  days?: number;
  fallbackDate: IsoDate;
}): Promise<{ bundle: HealthSyncBundle; syncedAt: string }> {
  if (!isNativeAndroidApp()) {
    throw new Error('Native Health Connect is only available in the FitTrack Android APK.');
  }
  const raw = await FitTrackHealthConnect.syncRecentData({
    days: options.days ?? 14,
  });
  const bundle = normalizeHealthPayload(
    raw,
    options.fallbackDate,
    'mi_fitness_webhook',
  );
  return {
    bundle,
    syncedAt: raw.syncedAt ?? new Date().toISOString(),
  };
}
