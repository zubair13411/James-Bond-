import { useEffect, useState } from 'react';
import { X, RotateCcw } from 'lucide-react';
import type {
  EnvironmentDetailLevel,
  GameSettings,
  GraphicsPreset,
  InputDeviceStatus,
  KeyBindings,
  LightingQuality,
  RendererCapabilitiesInfo,
  ShadowQuality,
  TextureQuality,
  WeatherMode,
} from '../../shared/types/atlas';
import { DEFAULT_KEY_BINDINGS, DEFAULT_SETTINGS, formatGameClock, formatKeyCode } from '../../game/state';
import { getPresetDefaults, resolveAutoGraphicsPreset } from '../../game/world/graphicsConfig';
import { GAME_BRAND } from '../../shared/constants/brand';

interface SettingsPanelProps {
  settings: GameSettings;
  capabilities?: RendererCapabilitiesInfo | null;
  inputDevice?: InputDeviceStatus | null;
  onChange: (next: GameSettings) => void;
  onOpenAccessibility: () => void;
  onClose: () => void;
}

const KEY_LABELS: Array<[keyof KeyBindings, string]> = [
  ['forward', 'Move Forward'],
  ['backward', 'Move Backward'],
  ['left', 'Move Left'],
  ['right', 'Move Right'],
  ['sprint', 'Sprint'],
  ['jump', 'Jump'],
  ['interact', 'Interact'],
  ['cameraToggle', 'Camera View'],
  ['mapToggle', 'World Map'],
  ['pause', 'Pause Menu'],
  ['handbrake', 'Handbrake'],
  ['lightsToggle', 'Headlights'],
  ['horn', 'Vehicle Horn'],
];

export function SettingsPanel({
  settings,
  capabilities,
  inputDevice,
  onChange,
  onOpenAccessibility,
  onClose,
}: SettingsPanelProps) {
  const presets: GraphicsPreset[] = ['AUTO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'];
  const shadows: ShadowQuality[] = ['off', 'low', 'medium', 'high'];
  const textures: TextureQuality[] = ['low', 'medium', 'high'];
  const detailLevels: EnvironmentDetailLevel[] = ['low', 'medium', 'high'];
  const lightLevels: LightingQuality[] = ['low', 'medium', 'high'];
  const weathers: WeatherMode[] = ['clear', 'cloudy', 'overcast', 'rain', 'fog', 'mist'];
  const [rebinding, setRebinding] = useState<keyof KeyBindings | null>(null);

  useEffect(() => {
    if (!rebinding) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape' && rebinding !== 'pause') {
        setRebinding(null);
        return;
      }
      onChange({
        ...settings,
        keyBindings: {
          ...settings.keyBindings,
          [rebinding]: e.code,
        },
      });
      setRebinding(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onChange, rebinding, settings]);

  const handlePreset = (p: GraphicsPreset) => {
    const resolved =
      p === 'AUTO'
        ? resolveAutoGraphicsPreset({
            isSoftwareGl: Boolean(capabilities?.isSoftwareGl),
            maxTextureSize: capabilities?.maxTextureSize ?? 2048,
            devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
            viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1280,
            viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 720,
          })
        : p;
    const defs = getPresetDefaults(resolved);
    onChange({
      ...settings,
      graphicsPreset: p,
      ...defs,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[780px] max-h-[90vh] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll p-6 sm:p-8 flex flex-col gap-7 text-sm">
          {/* Graphics Preset & Advanced Renderer Controls */}
          <section className="flex flex-col gap-4">
            <div>
              <div className="text-xs font-medium text-[#C6A667] mb-2.5">Graphics Preset</div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handlePreset(p)}
                    className={`py-2.5 text-xs font-semibold border cursor-pointer ${
                      settings.graphicsPreset === p
                        ? 'bg-[#C6A667] text-[#08090B] border-[#C6A667]'
                        : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14 hover:border-[#F1ECE2]/40'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              {capabilities && (
                <p className="text-[11px] text-[#8F8A7F] mt-2">
                  Renderer: {capabilities.webGpuSupported ? 'WebGPU detected (WebGL 2 active)' : 'WebGL 2 active'}
                  {capabilities.isSoftwareGl ? ' · Software GL mode (shadows disabled for stability)' : ` · Max anisotropy ${capabilities.maxAnisotropy}×`}
                </p>
              )}
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5 text-xs text-[#CFC7B8]">
                <span className="flex justify-between">
                  <span>Render Scale</span>
                  <span className="tabular-nums text-[#F1ECE2]">{Math.round(settings.renderScale * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.1}
                  value={settings.renderScale}
                  onChange={(e) => onChange({ ...settings, renderScale: Number(e.target.value) })}
                  className="w-full accent-[#C6A667]"
                />
              </label>

              <div>
                <div className="text-xs text-[#CFC7B8] mb-1.5">Shadow Quality</div>
                <div className="grid grid-cols-4 gap-1">
                  {shadows.map((sq) => (
                    <button
                      key={sq}
                      type="button"
                      disabled={Boolean(capabilities?.isSoftwareGl && sq !== 'off')}
                      onClick={() => onChange({ ...settings, shadowQuality: sq })}
                      className={`py-1.5 text-[11px] uppercase border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        settings.shadowQuality === sq
                          ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                          : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                      }`}
                    >
                      {sq}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#CFC7B8] mb-1.5">Texture Filtering</div>
                <div className="grid grid-cols-3 gap-1">
                  {textures.map((tq) => (
                    <button
                      key={tq}
                      type="button"
                      onClick={() => onChange({ ...settings, textureQuality: tq })}
                      className={`py-1.5 text-[11px] uppercase border cursor-pointer ${
                        settings.textureQuality === tq
                          ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                          : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                      }`}
                    >
                      {tq}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1.5 text-xs text-[#CFC7B8]">
                <span className="flex justify-between">
                  <span>View Distance</span>
                  <span className="tabular-nums text-[#F1ECE2]">{Math.round(settings.viewDistance)}m</span>
                </span>
                <input
                  type="range"
                  min={240}
                  max={850}
                  step={20}
                  value={settings.viewDistance}
                  onChange={(e) => onChange({ ...settings, viewDistance: Number(e.target.value) })}
                  className="w-full accent-[#C6A667]"
                />
              </label>

              <div>
                <div className="text-xs text-[#CFC7B8] mb-1.5">Environment Detail</div>
                <div className="grid grid-cols-3 gap-1">
                  {detailLevels.map((dl) => (
                    <button
                      key={dl}
                      type="button"
                      onClick={() => onChange({ ...settings, environmentDetail: dl })}
                      className={`py-1.5 text-[11px] uppercase border cursor-pointer ${
                        settings.environmentDetail === dl
                          ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                          : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                      }`}
                    >
                      {dl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#CFC7B8] mb-1.5">Lighting Quality</div>
                <div className="grid grid-cols-3 gap-1">
                  {lightLevels.map((ll) => (
                    <button
                      key={ll}
                      type="button"
                      onClick={() => onChange({ ...settings, lightingQuality: ll })}
                      className={`py-1.5 text-[11px] uppercase border cursor-pointer ${
                        settings.lightingQuality === ll
                          ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                          : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                      }`}
                    >
                      {ll}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-[#CFC7B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.weatherEffectsEnabled}
                  onChange={(e) => onChange({ ...settings, weatherEffectsEnabled: e.target.checked })}
                  className="accent-[#C6A667]"
                />
                <span>Rain &amp; Mist Particles</span>
              </label>

              <label className="flex items-center gap-2 text-xs text-[#CFC7B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.antialiasing}
                  disabled={Boolean(capabilities?.isSoftwareGl)}
                  onChange={(e) => onChange({ ...settings, antialiasing: e.target.checked })}
                  className="accent-[#C6A667]"
                />
                <span>
                  Antialiasing {capabilities?.isSoftwareGl ? '(Software GL off)' : '(takes effect on reload)'}
                </span>
              </label>
            </div>
          </section>

          {/* Weather & Time */}
          <section className="grid sm:grid-cols-2 gap-6 border-t border-[#F1ECE2]/12 pt-6">
            <div>
              <div className="text-xs font-medium text-[#C6A667] mb-2.5">Weather</div>
              <div className="grid grid-cols-3 gap-2">
                {weathers.map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onChange({ ...settings, weather: w })}
                    className={`py-2 text-xs capitalize border cursor-pointer ${
                      settings.weather === w
                        ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                        : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-[#C6A667] mb-2.5">
                <span>Automatic Day &amp; Night Cycle</span>
                <span className="tabular-nums text-[#F1ECE2]">{formatGameClock(settings.gameTimeMinutes)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={1439}
                step={10}
                value={Math.floor(settings.gameTimeMinutes)}
                onChange={(e) => onChange({ ...settings, gameTimeMinutes: Number(e.target.value) })}
                className="w-full accent-[#C6A667]"
              />
              <p className="mt-2 text-[11px] leading-relaxed text-[#8F8A7F]">
                Morning, midday, afternoon, sunset and night transition automatically. One full in-game day takes about 60 real-time minutes.
              </p>
              <label className="mt-2.5 flex items-center gap-2 text-xs text-[#CFC7B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.timePaused}
                  onChange={(e) => onChange({ ...settings, timePaused: e.target.checked })}
                  className="accent-[#C6A667]"
                />
                <span>Freeze day/night cycle</span>
              </label>
            </div>
          </section>

          {/* Controls & Gamepad */}
          <section className="border-t border-[#F1ECE2]/12 pt-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#C6A667]">Controls &amp; Controller</span>
              <span className="text-[11px] text-[#8F8A7F]">
                {inputDevice?.gamepadConnected
                  ? `Controller connected: ${inputDevice.gamepadName ?? 'Gamepad'}`
                  : 'No controller detected'}
              </span>
            </div>

            <div className="grid sm:grid-cols-3 gap-4">
              <label className="flex flex-col gap-1 text-xs text-[#CFC7B8]">
                <span className="flex justify-between">
                  <span>Mouse Sensitivity</span>
                  <span className="tabular-nums text-[#F1ECE2]">{settings.mouseSensitivity.toFixed(1)}×</span>
                </span>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  value={settings.mouseSensitivity}
                  onChange={(e) => onChange({ ...settings, mouseSensitivity: Number(e.target.value) })}
                  className="w-full accent-[#C6A667]"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[#CFC7B8]">
                <span className="flex justify-between">
                  <span>Controller Look</span>
                  <span className="tabular-nums text-[#F1ECE2]">{settings.gamepadSensitivity.toFixed(1)}×</span>
                </span>
                <input
                  type="range"
                  min={0.3}
                  max={2.5}
                  step={0.1}
                  value={settings.gamepadSensitivity}
                  onChange={(e) => onChange({ ...settings, gamepadSensitivity: Number(e.target.value) })}
                  className="w-full accent-[#C6A667]"
                />
              </label>

              <label className="flex items-center gap-2 text-xs text-[#CFC7B8] cursor-pointer pt-4">
                <input
                  type="checkbox"
                  checked={settings.invertY}
                  onChange={(e) => onChange({ ...settings, invertY: e.target.checked })}
                  className="accent-[#C6A667]"
                />
                <span>Invert Look Y-Axis</span>
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs text-[#CFC7B8]">Key Bindings (click to rebind)</span>
                <button
                  type="button"
                  onClick={() => onChange({ ...settings, keyBindings: { ...DEFAULT_KEY_BINDINGS } })}
                  className="text-[11px] text-[#DFC389] hover:underline cursor-pointer"
                >
                  Reset keys
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {KEY_LABELS.map(([action, label]) => {
                  const isWaiting = rebinding === action;
                  return (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setRebinding(isWaiting ? null : action)}
                      className={`flex flex-col items-start px-2.5 py-2 border text-left cursor-pointer ${
                        isWaiting
                          ? 'bg-[#C6A667]/20 border-[#C6A667] text-[#DFC389]'
                          : 'bg-[#0B0D11] border-[#F1ECE2]/14 text-[#CFC7B8] hover:border-[#F1ECE2]/35'
                      }`}
                    >
                      <span className="text-[10px] text-[#8F8A7F]">{label}</span>
                      <span className="text-xs font-semibold text-[#F1ECE2] mt-0.5" style={{ fontFamily: 'var(--font-mono)' }}>
                        {isWaiting ? 'Press key…' : formatKeyCode(settings.keyBindings[action] ?? DEFAULT_KEY_BINDINGS[action] ?? '')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Audio Channels */}
          <section className="border-t border-[#F1ECE2]/12 pt-6">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-[#C6A667]">Audio Channels (Procedural Web Audio)</span>
              <label className="flex items-center gap-2 text-xs text-[#CFC7B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.audio.muted}
                  onChange={(e) =>
                    onChange({ ...settings, audio: { ...settings.audio, muted: e.target.checked } })
                  }
                  className="accent-[#C6A667]"
                />
                <span>Mute all</span>
              </label>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              {(
                [
                  ['master', 'Master Volume'],
                  ['environment', 'Environment & Weather'],
                  ['effects', 'Footsteps & Doors'],
                  ['dialogue', 'Dialogue Level'],
                  ['music', 'Music Level'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex flex-col gap-1 text-xs text-[#CFC7B8]">
                  <span className="flex justify-between">
                    <span>{label}</span>
                    <span className="tabular-nums text-[#8F8A7F]">
                      {Math.round(settings.audio[key] * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.audio[key]}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        audio: { ...settings.audio, [key]: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-[#C6A667]"
                  />
                </label>
              ))}
            </div>
          </section>

          <div className="border-t border-[#F1ECE2]/12 pt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={onOpenAccessibility}
                className="text-xs text-[#DFC389] hover:underline cursor-pointer"
              >
                Open Accessibility Options →
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...DEFAULT_SETTINGS,
                    keyBindings: { ...DEFAULT_KEY_BINDINGS },
                    audio: { ...DEFAULT_SETTINGS.audio },
                  })
                }
                className="flex items-center gap-1.5 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 bg-[#C6A667] text-[#08090B] text-xs font-semibold hover:bg-[#DFC389] cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
