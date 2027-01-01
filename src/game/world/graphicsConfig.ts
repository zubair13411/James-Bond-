import type {
  EnvironmentDetailLevel,
  GameSettings,
  GraphicsPreset,
  LightingQuality,
  ShadowQuality,
  TextureQuality,
  WeatherMode,
} from '../../shared/types/atlas';

export interface GraphicsHardwareProfile {
  isSoftwareGl: boolean;
  maxTextureSize: number;
  devicePixelRatio: number;
  viewportWidth: number;
  viewportHeight: number;
  observedFps?: number;
  currentPreset?: Exclude<GraphicsPreset, 'AUTO'>;
}

export interface ResolvedGraphicsProfile {
  effectivePreset: Exclude<GraphicsPreset, 'AUTO'>;
  shadowQuality: ShadowQuality;
  textureQuality: TextureQuality;
  renderScale: number;
  viewDistance: number;
  environmentDetail: EnvironmentDetailLevel;
  lightingQuality: LightingQuality;
  weatherEffectsEnabled: boolean;
  pixelRatioCap: number;
  shadowMapSize: number;
  anisotropyTarget: number;
  exposure: number;
}

export interface AtmosphereParams {
  timePeriod: 'night' | 'sunrise' | 'morning' | 'day' | 'afternoon' | 'sunset' | 'evening';
  sunElevation: number; // -1..1
  sunAzimuth: number;
  dayFactor: number; // 0..1
  nightFactor: number; // 0..1
  twilightFactor: number; // 0..1
  skyTopHex: number;
  skyMidHex: number;
  skyHorizonHex: number;
  fogHex: number;
  fogDensity: number;
  sunHex: number;
  sunIntensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  rimHex: number;
  rimIntensity: number;
  cloudCoverage: number; // 0..1
  cloudDarkness: number; // 0..1
  wetness: number; // 0..1
  windowEmissiveIntensity: number;
  lampEmissiveIntensity: number;
  lampLightIntensity: number;
  exposure: number;
  precipKind: 'none' | 'rain' | 'mist';
}

export interface WetSurfaceMaterialParams {
  asphaltRoughness: number;
  asphaltMetalness: number;
  asphaltClearcoat: number;
  asphaltClearcoatRoughness: number;
  pavementRoughness: number;
  pavementClearcoat: number;
  pavementClearcoatRoughness: number;
  kerbRoughness: number;
  asphaltTintHex: number;
  pavementTintHex: number;
}

const VALID_WEATHERS: readonly WeatherMode[] = ['clear', 'cloudy', 'overcast', 'rain', 'fog', 'mist'];

export function isValidWeatherMode(value: unknown): value is WeatherMode {
  return typeof value === 'string' && VALID_WEATHERS.includes(value as WeatherMode);
}

export function resolveAutoGraphicsPreset(profile: GraphicsHardwareProfile): Exclude<GraphicsPreset, 'AUTO'> {
  // Software renderers are intended for compatibility, not a 90 FPS target.
  if (profile.isSoftwareGl) return 'LOW';
  const pixels = Math.max(1, profile.viewportWidth * profile.viewportHeight);
  const fps = profile.observedFps;
  // AUTO is tuned to preserve frame time for a 90 Hz display. Upgrade and
  // downgrade thresholds differ so visual quality does not oscillate around 90 FPS.
  if (typeof fps === 'number' && Number.isFinite(fps) && fps > 0) {
    if (fps < 78) return 'LOW';
    if (profile.currentPreset === 'LOW' && fps < 90) return 'LOW';
    if (profile.currentPreset === 'HIGH' && fps < 90) return 'MEDIUM';
    if (fps < 105) return 'MEDIUM';
    if (profile.maxTextureSize >= 8192 && pixels <= 2560 * 1600) return 'HIGH';
    return 'MEDIUM';
  }
  return 'LOW';
}

export function getPresetDefaults(
  preset: Exclude<GraphicsPreset, 'AUTO'>
): Pick<
  GameSettings,
  'shadowQuality' | 'textureQuality' | 'renderScale' | 'viewDistance' | 'environmentDetail' | 'lightingQuality'
> {
  switch (preset) {
    case 'LOW':
      return {
        shadowQuality: 'off',
        textureQuality: 'low',
        renderScale: 0.68,
        viewDistance: 250,
        environmentDetail: 'low',
        lightingQuality: 'low',
      };
    case 'MEDIUM':
      return {
        shadowQuality: 'off',
        textureQuality: 'medium',
        renderScale: 0.75,
        viewDistance: 320,
        environmentDetail: 'medium',
        lightingQuality: 'medium',
      };
    case 'ULTRA':
      return {
        shadowQuality: 'high',
        textureQuality: 'high',
        renderScale: 1.0,
        viewDistance: 780,
        environmentDetail: 'high',
        lightingQuality: 'high',
      };
    case 'HIGH':
    default:
      return {
        shadowQuality: 'medium',
        textureQuality: 'high',
        renderScale: 1.0,
        viewDistance: 600,
        environmentDetail: 'high',
        lightingQuality: 'high',
      };
  }
}

export function resolveEffectiveGraphics(
  settings: GameSettings,
  hw: GraphicsHardwareProfile,
  maxAnisotropy: number
): ResolvedGraphicsProfile {
  const effectivePreset: Exclude<GraphicsPreset, 'AUTO'> =
    settings.graphicsPreset === 'AUTO' ? resolveAutoGraphicsPreset(hw) : settings.graphicsPreset;
  const presetDefaults = getPresetDefaults(effectivePreset);
  const usePresetAuto = settings.graphicsPreset === 'AUTO';

  const shadowQuality: ShadowQuality = hw.isSoftwareGl
    ? 'off'
    : usePresetAuto
      ? presetDefaults.shadowQuality
      : settings.shadowQuality;
  const textureQuality: TextureQuality = usePresetAuto ? presetDefaults.textureQuality : settings.textureQuality;
  const renderScale = clamp(usePresetAuto ? presetDefaults.renderScale : settings.renderScale, 0.5, 1.5);
  const viewDistance = clamp(usePresetAuto ? presetDefaults.viewDistance : settings.viewDistance, 240, 850);
  const environmentDetail: EnvironmentDetailLevel = usePresetAuto
    ? presetDefaults.environmentDetail
    : settings.environmentDetail;
  const lightingQuality: LightingQuality = usePresetAuto ? presetDefaults.lightingQuality : settings.lightingQuality;

  const pixelRatioCap = hw.isSoftwareGl
    ? 1.0
    : effectivePreset === 'LOW'
      ? 1.0
      : effectivePreset === 'MEDIUM'
        ? 1.0
        : effectivePreset === 'HIGH'
          ? 1.25
          : 1.5;

  const shadowMapSize = shadowQuality === 'high' ? 2048 : shadowQuality === 'medium' ? 1024 : 512;
  const anisotropyTarget =
    textureQuality === 'low' ? 1 : textureQuality === 'medium' ? Math.min(4, maxAnisotropy) : Math.min(8, maxAnisotropy);

  return {
    effectivePreset,
    shadowQuality,
    textureQuality,
    renderScale,
    viewDistance,
    environmentDetail,
    lightingQuality,
    weatherEffectsEnabled: settings.weatherEffectsEnabled,
    pixelRatioCap,
    shadowMapSize,
    anisotropyTarget: Math.max(1, anisotropyTarget),
    exposure: lightingQuality === 'low' ? 1.05 : lightingQuality === 'medium' ? 1.1 : 1.14,
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function lerpHex(hexA: number, hexB: number, t: number): number {
  const k = clamp(t, 0, 1);
  const rA = (hexA >> 16) & 0xff;
  const gA = (hexA >> 8) & 0xff;
  const bA = hexA & 0xff;
  const rB = (hexB >> 16) & 0xff;
  const gB = (hexB >> 8) & 0xff;
  const bB = hexB & 0xff;
  const r = Math.round(rA + (rB - rA) * k);
  const g = Math.round(gA + (gB - gA) * k);
  const b = Math.round(bA + (bB - bA) * k);
  return (r << 16) | (g << 8) | b;
}

/** Game clock advances 0.6 in-game minutes per real second (one full day in 40 minutes). */
export const GAME_MINUTES_PER_REAL_SECOND = 0.6;

export function advanceGameTimeMinutes(currentMinutes: number, deltaSeconds: number): number {
  const current = Number.isFinite(currentMinutes) ? currentMinutes : 0;
  const delta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
  return ((current + delta * GAME_MINUTES_PER_REAL_SECOND) % 1440 + 1440) % 1440;
}

export function computeAtmosphereState(minutes: number, weather: WeatherMode): AtmosphereParams {
  const normMin = ((minutes % 1440) + 1440) % 1440;
  const hr = normMin / 60;
  const sunAngle = ((hr - 6) / 12) * Math.PI;
  const sunElevation = Math.sin(sunAngle);
  const sunAzimuth = Math.cos(sunAngle);

  const dayFactor = clamp((sunElevation + 0.18) / 0.92, 0, 1);
  const nightFactor = clamp(1 - dayFactor * 1.15, 0, 1);
  const dawnPeak = Math.exp(-Math.pow((hr - 6.6) / 1.15, 2));
  const duskPeak = Math.exp(-Math.pow((hr - 18.0) / 1.25, 2));
  const twilightFactor = clamp(Math.max(dawnPeak, duskPeak), 0, 1);

  let timePeriod: AtmosphereParams['timePeriod'] = 'day';
  if (hr < 5 || hr >= 21) timePeriod = 'night';
  else if (hr < 7) timePeriod = 'sunrise';
  else if (hr < 10.5) timePeriod = 'morning';
  else if (hr < 14.5) timePeriod = 'day';
  else if (hr < 17) timePeriod = 'afternoon';
  else if (hr < 19.2) timePeriod = 'sunset';
  else timePeriod = 'evening';

  // Base sky colors across time-of-day
  let skyTopHex = lerpHex(0x0b1322, 0x386ba3, dayFactor);
  let skyMidHex = lerpHex(0x162236, 0x6c96c2, dayFactor);
  let skyHorizonHex = lerpHex(0x233044, 0xb6cadc, dayFactor);
  let sunHex = lerpHex(0x7c97c2, 0xfff1d8, dayFactor);

  // Warm sunrise / sunset scattering (cinematic slate-amber dusk)
  if (twilightFactor > 0.05) {
    skyTopHex = lerpHex(skyTopHex, 0x26324d, twilightFactor * 0.72);
    skyMidHex = lerpHex(skyMidHex, 0x4b5369, twilightFactor * 0.68);
    skyHorizonHex = lerpHex(skyHorizonHex, 0x9c7b67, twilightFactor * 0.72);
    sunHex = lerpHex(sunHex, 0xffad68, twilightFactor * 0.92);
  }

  // Weather coverage & tint modulation
  let cloudCoverage = 0.14;
  let cloudDarkness = 0.08;
  let fogDensity = 0.002;
  let wetness = 0.0;
  let precipKind: AtmosphereParams['precipKind'] = 'none';

  switch (weather) {
    case 'clear':
      cloudCoverage = 0.16;
      cloudDarkness = 0.06;
      fogDensity = 0.0017;
      wetness = 0.0;
      break;
    case 'cloudy':
      cloudCoverage = 0.54;
      cloudDarkness = 0.24;
      fogDensity = 0.0025;
      wetness = 0.04;
      break;
    case 'overcast':
      cloudCoverage = 0.85;
      cloudDarkness = 0.45;
      fogDensity = 0.0036;
      wetness = 0.14;
      break;
    case 'rain':
      cloudCoverage = 0.95;
      cloudDarkness = 0.68;
      fogDensity = 0.0052;
      wetness = 0.95;
      precipKind = 'rain';
      break;
    case 'fog':
      cloudCoverage = 0.78;
      cloudDarkness = 0.34;
      fogDensity = 0.0056;
      wetness = 0.22;
      break;
    case 'mist':
      cloudCoverage = 0.68;
      cloudDarkness = 0.3;
      fogDensity = 0.0048;
      wetness = 0.48;
      precipKind = 'mist';
      break;
  }

  // Cool down & blend sky under heavy cloud/rain/fog
  const overcastGrey = lerpHex(0x1f2835, 0x7e8a96, dayFactor);
  skyTopHex = lerpHex(skyTopHex, overcastGrey, cloudCoverage * 0.58);
  skyMidHex = lerpHex(skyMidHex, lerpHex(0x283242, 0x8e9aa6, dayFactor), cloudCoverage * 0.55);
  skyHorizonHex = lerpHex(skyHorizonHex, lerpHex(0x343f4d, 0x9aa6b2, dayFactor), cloudCoverage * 0.5);

  const fogHex = skyHorizonHex;

  const sunIntensity =
    (0.14 + dayFactor * lerp(1.85, 0.85, cloudDarkness)) * (weather === 'fog' ? 0.78 : 1.0) +
    twilightFactor * 0.42;
  const hemiSkyHex = lerpHex(0x283a59, lerpHex(0xa8c2dd, 0x949fa9, cloudCoverage), dayFactor);
  const hemiGroundHex = lerpHex(0x0f1216, 0x35322c, dayFactor);
  const hemiIntensity = lerp(0.26, 0.78, dayFactor) + (weather === 'fog' ? 0.05 : 0);
  const rimHex = lerpHex(0x46638f, 0x9db4cc, dayFactor);
  const rimIntensity = lerp(0.22, 0.44, dayFactor);

  // Night architectural & street illumination ramps smoothly after sunset
  const nightGlow = clamp(nightFactor * 0.98 + twilightFactor * 0.65, 0, 1);
  const windowEmissiveIntensity = lerp(0.08, 1.85, nightGlow);
  const lampEmissiveIntensity = lerp(0.22, 2.8, clamp(nightGlow + cloudDarkness * 0.25, 0, 1));
  const lampLightIntensity = lerp(0, 52, clamp(nightGlow + cloudDarkness * 0.15, 0, 1));
  const exposure = lerp(0.92, 1.05, dayFactor) + (weather === 'rain' ? -0.04 : 0);

  return {
    timePeriod,
    sunElevation,
    sunAzimuth,
    dayFactor,
    nightFactor,
    twilightFactor,
    skyTopHex,
    skyMidHex,
    skyHorizonHex,
    fogHex,
    fogDensity,
    sunHex,
    sunIntensity,
    hemiSkyHex,
    hemiGroundHex,
    hemiIntensity,
    rimHex,
    rimIntensity,
    cloudCoverage,
    cloudDarkness,
    wetness,
    windowEmissiveIntensity,
    lampEmissiveIntensity,
    lampLightIntensity,
    exposure,
    precipKind,
  };
}

export function computeWetnessMaterialParams(wetness: number): WetSurfaceMaterialParams {
  const w = clamp(wetness, 0, 1);
  return {
    // Dry asphalt stays matte; rain pushes it toward a darker, smoother clear-coated surface.
    asphaltRoughness: lerp(0.94, 0.34, w),
    asphaltMetalness: lerp(0.02, 0.08, w),
    asphaltClearcoat: lerp(0.0, 0.82, w),
    asphaltClearcoatRoughness: lerp(0.9, 0.14, w),
    pavementRoughness: lerp(0.95, 0.42, w),
    pavementClearcoat: lerp(0.0, 0.38, w),
    pavementClearcoatRoughness: lerp(0.92, 0.2, w),
    kerbRoughness: lerp(0.94, 0.54, w),
    asphaltTintHex: lerpHex(0x52575e, 0x20252c, w),
    pavementTintHex: lerpHex(0x666460, 0x363a40, w),
  };
}
