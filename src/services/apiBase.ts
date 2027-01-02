import { Capacitor } from '@capacitor/core';

export const DEFAULT_NATIVE_API_ORIGIN =
  'https://fitness-tracker.ajlacuesta-sites.workers.dev';

export function isNativeAndroidApp(): boolean {
  try {
    return (
      Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getApiBaseOrigin(): string {
  const configured =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_API_BASE_URL === 'string'
      ? import.meta.env.VITE_API_BASE_URL.trim().replace(/\/+$/, '')
      : '';
  if (configured) {
    return configured;
  }
  if (isNativeApp()) {
    return DEFAULT_NATIVE_API_ORIGIN;
  }
  return '';
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const origin = getApiBaseOrigin();
  return origin ? `${origin}${normalizedPath}` : normalizedPath;
}
