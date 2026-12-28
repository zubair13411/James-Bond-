import { X } from 'lucide-react';
import type { GameSettings, TextScale } from '../../shared/types/atlas';
import { GAME_BRAND } from '../../shared/constants/brand';

interface AccessibilityPanelProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

export function AccessibilityPanel({ settings, onChange, onClose }: AccessibilityPanelProps) {
  const scales: Array<{ key: TextScale; label: string }> = [
    { key: 'default', label: 'Default' },
    { key: 'large', label: 'Large' },
    { key: 'xl', label: 'Extra Large' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Accessibility"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[640px] max-h-[90vh] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Accessibility
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close accessibility settings"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll p-6 sm:p-8 flex flex-col gap-5 text-sm">
          <section>
            <div className="text-xs font-medium text-[#C6A667] mb-2">Text Scaling</div>
            <div className="grid grid-cols-3 gap-2">
              {scales.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => onChange({ ...settings, textScale: s.key })}
                  className={`py-2.5 text-xs border cursor-pointer ${
                    settings.textScale === s.key
                      ? 'bg-[#C6A667] text-[#08090B] border-[#C6A667] font-semibold'
                      : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/14'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </section>

          <label className="flex items-center justify-between gap-4 py-3 border-t border-[#F1ECE2]/10 cursor-pointer">
            <div>
              <div className="text-[#F1ECE2] font-medium">Dialogue Subtitles</div>
              <div className="text-xs text-[#8F8A7F]">Show written dialogue text during NPC conversations.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.subtitlesEnabled}
              onChange={(e) => onChange({ ...settings, subtitlesEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#C6A667]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 border-t border-[#F1ECE2]/10 cursor-pointer">
            <div>
              <div className="text-[#F1ECE2] font-medium">High Contrast Mode</div>
              <div className="text-xs text-[#8F8A7F]">Strengthens ivory, gold, and muted text contrast.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.highContrast}
              onChange={(e) => onChange({ ...settings, highContrast: e.target.checked })}
              className="w-4 h-4 accent-[#C6A667]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 border-t border-[#F1ECE2]/10 cursor-pointer">
            <div>
              <div className="text-[#F1ECE2] font-medium">Reduced Motion</div>
              <div className="text-xs text-[#8F8A7F]">Minimizes interface transitions across menus.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.reducedMotion}
              onChange={(e) => onChange({ ...settings, reducedMotion: e.target.checked })}
              className="w-4 h-4 accent-[#C6A667]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 py-3 border-t border-[#F1ECE2]/10 cursor-pointer">
            <div>
              <div className="text-[#F1ECE2] font-medium">On-Screen Touch Controls</div>
              <div className="text-xs text-[#8F8A7F]">Display virtual movement pad and look area for touchscreens.</div>
            </div>
            <input
              type="checkbox"
              checked={settings.touchControlsEnabled}
              onChange={(e) => onChange({ ...settings, touchControlsEnabled: e.target.checked })}
              className="w-4 h-4 accent-[#C6A667]"
            />
          </label>

          <label className="flex flex-col gap-1.5 py-3 border-t border-[#F1ECE2]/10">
            <div className="flex justify-between text-xs text-[#CFC7B8]">
              <span>Camera Look Sensitivity</span>
              <span className="tabular-nums text-[#F1ECE2]">{settings.mouseSensitivity.toFixed(1)}×</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.0}
              step={0.1}
              value={settings.mouseSensitivity}
              onChange={(e) => onChange({ ...settings, mouseSensitivity: Number(e.target.value) })}
              className="w-full accent-[#C6A667]"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
