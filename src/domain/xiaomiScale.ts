import type { BodyCompositionMetrics, UserProfile } from './types';

export const XIAOMI_BODY_COMP_SERVICE = 0x181b;
export const XIAOMI_BODY_COMP_CHAR = 0x2a9c;
export const WEIGHT_SCALE_SERVICE = 0x181d;
export const WEIGHT_MEASUREMENT_CHAR = 0x2a9d;

export interface XiaomiScaleReading {
  weightKg: number;
  unit: 'kg' | 'lbs' | 'catty';
  isStabilized: boolean;
  isWeightRemoved: boolean;
  hasImpedance: boolean;
  impedanceOhm?: number;
  timestampIso?: string;
}

export interface BodyCompCalculationInput {
  weightKg: number;
  impedanceOhm?: number;
  heightCm: number;
  age: number;
  sex: UserProfile['sex'];
}

export type ScaleConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'waiting_step_on'
  | 'measuring'
  | 'stabilized'
  | 'disconnected'
  | 'error';

interface WebBluetoothCharacteristic {
  value?: DataView;
  startNotifications(): Promise<WebBluetoothCharacteristic>;
  stopNotifications(): Promise<WebBluetoothCharacteristic>;
  addEventListener(
    type: 'characteristicvaluechanged',
    listener: (event: Event) => void,
  ): void;
  removeEventListener(
    type: 'characteristicvaluechanged',
    listener: (event: Event) => void,
  ): void;
}

interface WebBluetoothService {
  getCharacteristic(uuid: number | string): Promise<WebBluetoothCharacteristic>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect(): Promise<WebBluetoothGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: number | string): Promise<WebBluetoothService>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
  removeEventListener(
    type: 'gattserverdisconnected',
    listener: () => void,
  ): void;
}

interface WebBluetoothNavigator {
  bluetooth?: {
    requestDevice(options: {
      filters?: Array<{
        services?: Array<number | string>;
        namePrefix?: string;
      }>;
      optionalServices?: Array<number | string>;
    }): Promise<WebBluetoothDevice>;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function isWebBluetoothSupported(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const nav = navigator as unknown as WebBluetoothNavigator;
  return Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
}

/**
 * Decodes the 13-byte GATT notification packet from Xiaomi Mi Body Composition Scale 2
 * (MIBFS / XMTZC05HM / XMTZC02HM) on service 0x181B / characteristic 0x2A9C.
 */
export function parseXiaomiBodyCompPacket(
  view: DataView,
): XiaomiScaleReading | null {
  if (view.byteLength < 13) {
    return null;
  }

  const ctrlByte0 = view.getUint8(0);
  const ctrlByte1 = view.getUint8(1);

  const isLbs = (ctrlByte0 & 0x01) !== 0;
  const isCatty = (ctrlByte1 & 0x40) !== 0;
  const isStabilized = (ctrlByte1 & 0x20) !== 0;
  const isWeightRemoved = (ctrlByte1 & 0x80) !== 0;
  const hasImpedance = (ctrlByte1 & 0x02) !== 0;

  const year = view.getUint16(2, true);
  const month = view.getUint8(4);
  const day = view.getUint8(5);
  const hour = view.getUint8(6);
  const minute = view.getUint8(7);
  const second = view.getUint8(8);

  const rawImpedance = view.getUint16(9, true);
  const rawWeight = view.getUint16(11, true);

  let weightKg: number;
  let unit: XiaomiScaleReading['unit'] = 'kg';
  if (isLbs) {
    unit = 'lbs';
    weightKg = (rawWeight / 100) * 0.45359237;
  } else if (isCatty) {
    unit = 'catty';
    weightKg = (rawWeight / 100) * 0.5;
  } else {
    weightKg = rawWeight / 200;
  }

  let timestampIso: string | undefined;
  if (year >= 2015 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
    const dt = new Date(year, month - 1, day, hour, minute, second);
    if (!Number.isNaN(dt.getTime())) {
      timestampIso = dt.toISOString();
    }
  }

  const validImpedance =
    hasImpedance && rawImpedance >= 100 && rawImpedance <= 2500
      ? rawImpedance
      : undefined;

  return {
    weightKg: round2(weightKg),
    unit,
    isStabilized,
    isWeightRemoved,
    hasImpedance: validImpedance !== undefined,
    ...(validImpedance !== undefined ? { impedanceOhm: validImpedance } : {}),
    ...(timestampIso ? { timestampIso } : {}),
  };
}

/**
 * Decodes standard Bluetooth SIG Weight Measurement characteristic (0x2A9D)
 * used by Mi Smart Scale 1/2 (XMTZC01HM / XMTZC04HM) and generic BLE scales.
 */
export function parseStandardWeightPacket(
  view: DataView,
): XiaomiScaleReading | null {
  if (view.byteLength < 3) {
    return null;
  }

  const flags = view.getUint8(0);
  const isImperial = (flags & 0x01) !== 0;
  const rawWeight = view.getUint16(1, true);
  const weightKg = isImperial
    ? rawWeight * 0.01 * 0.45359237
    : rawWeight * 0.005;

  if (!Number.isFinite(weightKg) || weightKg <= 0) {
    return null;
  }

  return {
    weightKg: round2(weightKg),
    unit: isImperial ? 'lbs' : 'kg',
    isStabilized: true,
    isWeightRemoved: false,
    hasImpedance: false,
  };
}

/**
 * Calculates body composition metrics using the Xiaomi Mi Scale 2 / Zepp Life BIA model.
 * Requires valid weight, height, age, sex, and (for BIA metrics) impedance in Ohms.
 */
export function calculateXiaomiBodyComposition(
  input: BodyCompCalculationInput,
): BodyCompositionMetrics {
  const weight = clamp(input.weightKg, 20, 300);
  const heightCm = clamp(input.heightCm, 90, 250);
  const age = clamp(input.age, 10, 110);
  const heightM = heightCm / 100;

  const bmi = round1(clamp(weight / (heightM * heightM), 10, 90));

  // Fallback Mifflin-St Jeor BMR when impedance is unavailable
  const fallbackBmr = Math.round(
    input.sex === 'male'
      ? 10 * weight + 6.25 * heightCm - 5 * age + 5
      : 10 * weight + 6.25 * heightCm - 5 * age - 161,
  );

  const impedance = input.impedanceOhm;
  if (
    typeof impedance !== 'number' ||
    !Number.isFinite(impedance) ||
    impedance < 100 ||
    impedance > 2500
  ) {
    return {
      bmi,
      bmrKcal: clamp(fallbackBmr, 500, 5000),
    };
  }

  // Xiaomi / Huami LBM coefficient model (matches Zepp Life / openScale / bodymiscale)
  let lbm = ((heightCm * 9.058) / 100) * (heightCm / 100);
  lbm += weight * 0.32 + 12.226;
  lbm -= impedance * 0.0068;
  lbm -= age * 0.0542;

  let constOffset = 0.8;
  if (input.sex === 'female' && age <= 49) {
    constOffset = 9.25;
  } else if (input.sex === 'female' && age > 49) {
    constOffset = 7.25;
  }

  let lbmSub = lbm;
  let coeff = 1.0;
  if (input.sex === 'male' && weight < 61) {
    coeff = 0.98;
  } else if (input.sex === 'female' && weight > 60) {
    coeff = 0.96;
    if (heightCm > 160) {
      coeff *= 1.03;
    }
  } else if (input.sex === 'female' && weight < 50) {
    coeff = 1.02;
    if (heightCm > 160) {
      coeff *= 1.03;
    }
  }

  let bodyFatPct = (1.0 - ((lbmSub - constOffset) * coeff) / weight) * 100;
  if (bodyFatPct > 63) {
    bodyFatPct = 75;
  }
  bodyFatPct = round1(clamp(bodyFatPct, 5, 75));

  // Water percentage
  const rawWater = (100 - bodyFatPct) * 0.7;
  const waterCoeff = rawWater <= 50 ? 1.02 : 0.98;
  let waterPct = rawWater * waterCoeff;
  if (waterPct * waterCoeff >= 65) {
    waterPct = 75;
  }
  waterPct = round1(clamp(waterPct, 35, 75));

  // Bone mass (kg)
  const boneBase = input.sex === 'female' ? 0.245691014 : 0.18016894;
  let boneMass = (boneBase - lbm * 0.05158) * -1;
  if (boneMass > 2.2) {
    boneMass += 0.1;
  } else {
    boneMass -= 0.1;
  }
  if (input.sex === 'female' && boneMass > 5.1) {
    boneMass = 8;
  } else if (input.sex === 'male' && boneMass > 5.2) {
    boneMass = 8;
  }
  boneMass = round1(clamp(boneMass, 0.5, 8));

  // Muscle mass (kg)
  let muscleMass = weight - (bodyFatPct * 0.01) * weight - boneMass;
  if (input.sex === 'female' && muscleMass >= 84) {
    muscleMass = 120;
  } else if (input.sex === 'male' && muscleMass >= 93.5) {
    muscleMass = 120;
  }
  muscleMass = round1(clamp(muscleMass, 10, 120));

  const leanBodyMassKg = round1(clamp(weight * (1 - bodyFatPct / 100), 15, 130));

  // Visceral fat rating
  let visceralFat: number;
  if (input.sex === 'female') {
    if (weight > (13 - heightCm * 0.5) * -1) {
      const subsubcalc = heightCm * 1.45 + heightCm * 0.1158 * heightCm - 120;
      const subcalc = (weight * 500) / subsubcalc;
      visceralFat = subcalc - 6 + age * 0.07;
    } else {
      const subcalc = 0.691 + heightCm * -0.0024 + heightCm * -0.0024;
      visceralFat = (heightCm * 0.027 - subcalc * weight) * -1 + age * 0.07 - age;
    }
  } else if (heightCm < weight * 1.6) {
    const subcalc = (heightCm * 0.4 - heightCm * (heightCm * 0.0826)) * -1;
    visceralFat = (weight * 305) / (subcalc + 48) - 2.9 + age * 0.15;
  } else {
    const subcalc = 0.765 + heightCm * -0.0015;
    visceralFat = (heightCm * 0.143 - weight * subcalc) * -1 + age * 0.15 - 5.0;
  }
  visceralFat = Math.round(clamp(visceralFat, 1, 50));

  // BMR (Xiaomi/Zepp Life formula)
  let bmr: number;
  if (input.sex === 'female') {
    bmr = 864.6 + weight * 10.2036;
    bmr -= heightCm * 0.39336;
    bmr -= age * 6.204;
  } else {
    bmr = 877.8 + weight * 14.916;
    bmr -= heightCm * 0.726;
    bmr -= age * 8.976;
  }
  const bmrKcal = Math.round(clamp(bmr, 500, 5000));

  // Protein %
  const proteinPct = round1(
    clamp(100 - Math.floor(bodyFatPct * 100) / 100 - Math.floor(waterPct * 100) / 100 - (boneMass / weight) * 100, 5, 32),
  );

  // Metabolic age
  let metabolicAge =
    input.sex === 'female'
      ? heightCm * -1.1165 +
        weight * 1.5784 +
        age * 0.4615 +
        impedance * 0.0415 +
        83.2548
      : heightCm * -0.7471 +
        weight * 0.9161 +
        age * 0.4184 +
        impedance * 0.0517 +
        54.2267;
  metabolicAge = Math.round(clamp(metabolicAge, 15, 80));

  return {
    bodyFatPct,
    muscleMassKg: muscleMass,
    waterPct,
    boneMassKg: boneMass,
    visceralFat,
    bmrKcal,
    bmi,
    proteinPct,
    leanBodyMassKg,
    metabolicAge,
    impedanceOhm: Math.round(impedance),
  };
}

export interface ConnectXiaomiScaleOptions {
  onStatus: (status: ScaleConnectionStatus, message: string) => void;
  onReading: (reading: XiaomiScaleReading) => void;
}

export interface XiaomiScaleSession {
  deviceName: string;
  disconnect: () => void;
}

/**
 * Connects directly to a Xiaomi Body Composition Scale (MIBFS / Scale 2) or standard
 * BLE weight scale from Chrome on Android/Desktop via Web Bluetooth GATT notifications.
 */
export async function connectXiaomiScale(
  options: ConnectXiaomiScaleOptions,
): Promise<XiaomiScaleSession> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Web Bluetooth is not supported in this browser. Open FitTrack in Chrome on Android (or desktop Chrome/Edge) to connect directly to a Xiaomi scale.',
    );
  }

  const nav = navigator as unknown as WebBluetoothNavigator;
  options.onStatus('connecting', 'Select your Xiaomi scale in the Bluetooth chooser...');

  const device = await nav.bluetooth!.requestDevice({
    filters: [
      { services: [XIAOMI_BODY_COMP_SERVICE] },
      { services: [WEIGHT_SCALE_SERVICE] },
      { namePrefix: 'MIBFS' },
      { namePrefix: 'MIBCS' },
      { namePrefix: 'MI_SCALE' },
      { namePrefix: 'MI SCALE' },
      { namePrefix: 'XMTZC' },
    ],
    optionalServices: [XIAOMI_BODY_COMP_SERVICE, WEIGHT_SCALE_SERVICE],
  });

  if (!device.gatt) {
    throw new Error('Selected Bluetooth device does not expose a GATT server.');
  }

  const deviceName = device.name?.trim() || 'Xiaomi Scale';
  options.onStatus('connecting', `Connecting to ${deviceName}...`);
  const server = await device.gatt.connect();

  let activeChar: WebBluetoothCharacteristic | null = null;
  let charHandler: ((event: Event) => void) | null = null;

  const onDisconnected = () => {
    options.onStatus('disconnected', `${deviceName} disconnected.`);
  };
  device.addEventListener('gattserverdisconnected', onDisconnected);

  try {
    const bodyService = await server.getPrimaryService(XIAOMI_BODY_COMP_SERVICE);
    activeChar = await bodyService.getCharacteristic(XIAOMI_BODY_COMP_CHAR);
    charHandler = (event: Event) => {
      const target = event.target as unknown as WebBluetoothCharacteristic | null;
      if (!target?.value) return;
      const reading = parseXiaomiBodyCompPacket(target.value);
      if (!reading || reading.weightKg <= 0) return;
      options.onReading(reading);
      if (reading.isStabilized && reading.hasImpedance) {
        options.onStatus(
          'stabilized',
          `Locked in ${reading.weightKg.toFixed(2)} kg with body composition (${reading.impedanceOhm} Ω).`,
        );
      } else if (reading.isStabilized) {
        options.onStatus(
          'measuring',
          `Weight stabilized at ${reading.weightKg.toFixed(2)} kg — keep bare feet on electrodes for body composition...`,
        );
      } else {
        options.onStatus(
          'measuring',
          `Measuring ${reading.weightKg.toFixed(2)} kg...`,
        );
      }
    };
  } catch {
    // Fallback to standard Weight Scale service (0x181D / 0x2A9D)
    const weightService = await server.getPrimaryService(WEIGHT_SCALE_SERVICE);
    activeChar = await weightService.getCharacteristic(WEIGHT_MEASUREMENT_CHAR);
    charHandler = (event: Event) => {
      const target = event.target as unknown as WebBluetoothCharacteristic | null;
      if (!target?.value) return;
      const reading = parseStandardWeightPacket(target.value);
      if (!reading) return;
      options.onReading(reading);
      options.onStatus(
        'stabilized',
        `Received ${reading.weightKg.toFixed(2)} kg from ${deviceName}.`,
      );
    };
  }

  activeChar.addEventListener('characteristicvaluechanged', charHandler);
  await activeChar.startNotifications();
  options.onStatus(
    'waiting_step_on',
    `Connected to ${deviceName}. Step onto the scale barefoot now.`,
  );

  return {
    deviceName,
    disconnect: () => {
      if (activeChar && charHandler) {
        try {
          activeChar.removeEventListener('characteristicvaluechanged', charHandler);
          void activeChar.stopNotifications().catch(() => undefined);
        } catch {
          // Ignore cleanup errors
        }
      }
      device.removeEventListener('gattserverdisconnected', onDisconnected);
      if (device.gatt?.connected) {
        device.gatt.disconnect();
      }
    },
  };
}
