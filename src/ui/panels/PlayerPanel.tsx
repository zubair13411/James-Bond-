import { X, Save, RotateCcw, Cloud, Trash2 } from 'lucide-react';
import type { EngineTelemetry, HudSnapshot, SaveSlotPayload } from '../../shared/types/atlas';
import type { BackendHealthStatus, CloudSaveSummary } from '../../backend/api/cloudSaveClient';
import { formatGameClock } from '../../game/state';
import { DATA_MODE_LABELS, GAME_BRAND } from '../../shared/constants/brand';

interface PlayerPanelProps {
  hud: HudSnapshot;
  saves: SaveSlotPayload[];
  cloudSaves: CloudSaveSummary[];
  backendHealth: BackendHealthStatus;
  localStorageBackend?: 'indexeddb' | 'localstorage';
  discoveredCount: number;
  telemetry: EngineTelemetry;
  onSaveSlot: (slotNumber: number) => void;
  onLoadSlot: (slot: SaveSlotPayload) => void;
  onDeleteLocalSlot: (slotNumber: number) => void;
  onSyncCloudSlot: (slot: SaveSlotPayload) => void;
  onDeleteCloudSlot: (slotId: string) => void;
  onClose: () => void;
}

export function PlayerPanel({
  hud,
  saves,
  cloudSaves,
  backendHealth,
  localStorageBackend = 'indexeddb',
  discoveredCount,
  telemetry,
  onSaveSlot,
  onLoadSlot,
  onDeleteLocalSlot,
  onSyncCloudSlot,
  onDeleteCloudSlot,
  onClose,
}: PlayerPanelProps) {
  const slots = [1, 2, 3, 4, 5];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Player Profile and Saves"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[820px] max-h-[90vh] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Player Profile
            </h2>
            <p className="text-xs text-[#8F8A7F] mt-0.5">
              Field status, discovered sectors, and validated save slots.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close player profile"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll p-6 sm:p-8 flex flex-col gap-7">
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-[#F1ECE2]/12">
            <div>
              <div className="text-[11px] text-[#8F8A7F]">Current Sector</div>
              <div className="mt-1 text-sm font-semibold text-[#F1ECE2]">{hud.city}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8F8A7F]">Region</div>
              <div className="mt-1 text-sm font-semibold text-[#F1ECE2] capitalize">{hud.regionId}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8F8A7F]">Discovered Interiors</div>
              <div className="mt-1 text-sm font-semibold text-[#C6A667] tabular-nums">{discoveredCount}</div>
            </div>
            <div>
              <div className="text-[11px] text-[#8F8A7F]">Active NPCs</div>
              <div className="mt-1 text-sm font-semibold text-[#F1ECE2] tabular-nums">{telemetry.activeNpcs}</div>
            </div>
          </section>

          <section>
            <div className="text-xs font-medium text-[#C6A667] mb-3">Inventory Foundation</div>
            <div className="grid sm:grid-cols-2 gap-3 text-xs text-[#CFC7B8]">
              <div className="p-3.5 bg-[#0B0D11] border border-[#F1ECE2]/12">
                <div className="text-[#F1ECE2] font-medium">Transit Pass (England &amp; Scotland)</div>
                <div className="text-[#8F8A7F] mt-1">Unlocks fast travel across all 8 real OSM test districts via World Map.</div>
              </div>
              <div className="p-3.5 bg-[#0B0D11] border border-[#F1ECE2]/12">
                <div className="text-[#F1ECE2] font-medium">Field Notebook</div>
                <div className="text-[#8F8A7F] mt-1">Stores journal entries, discoveries, and personal notes.</div>
              </div>
            </div>
          </section>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <span className="text-xs font-medium text-[#C6A667]">Save Slots</span>
              <span className="text-[11px] text-[#8F8A7F]" data-testid="save-backend-status">
                {backendHealth.d1Bound
                  ? backendHealth.environment === 'local'
                    ? `${DATA_MODE_LABELS.localCloudflareSave} — Local Wrangler D1 + ${localStorageBackend === 'indexeddb' ? 'IndexedDB' : 'localStorage'}`
                    : `${DATA_MODE_LABELS.remoteCloudflareSave} — Cloudflare D1 + ${localStorageBackend === 'indexeddb' ? 'IndexedDB' : 'localStorage'}`
                  : `${DATA_MODE_LABELS.localCacheSave} — Local ${localStorageBackend === 'indexeddb' ? 'IndexedDB' : 'localStorage'} (Cloud D1 not active)`}
              </span>
            </div>
            <div className="flex flex-col gap-2.5">
              {slots.map((num) => {
                const save = saves.find((s) => s.slotNumber === num) ?? null;
                const cloud = cloudSaves.find((cs) => cs.slot_number === num) ?? null;
                return (
                  <div
                    key={num}
                    className="flex flex-wrap items-center justify-between gap-4 p-4 bg-[#0B0D11] border border-[#F1ECE2]/12"
                  >
                    <div>
                      <div className="text-sm font-medium text-[#F1ECE2]">
                        Slot {num} {save ? `· ${save.label}` : '· Empty'}
                      </div>
                      <div className="text-[11px] text-[#8F8A7F] tabular-nums mt-0.5">
                        {save
                          ? `${save.regionId} · ${formatGameClock(save.gameTimeMinutes)} · Saved ${save.savedAt.slice(0, 16).replace('T', ' ')}`
                          : 'No saved state recorded'}
                      </div>
                      {cloud && (
                        <div className="text-[11px] text-[#C6A667] tabular-nums mt-0.5">
                          Cloud v{cloud.version} · {cloud.updated_at.slice(0, 16).replace('T', ' ')}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSaveSlot(num)}
                        className="flex items-center gap-1.5 px-3.5 py-2 text-xs bg-[#C6A667] text-[#08090B] font-semibold hover:bg-[#DFC389] cursor-pointer whitespace-nowrap"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        disabled={!save}
                        onClick={() => save && onLoadSlot(save)}
                        className={`flex items-center gap-1.5 px-3.5 py-2 text-xs border whitespace-nowrap ${
                          save
                            ? 'border-[#F1ECE2]/22 text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer'
                            : 'border-[#F1ECE2]/10 text-[#8F8A7F] cursor-not-allowed'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Load</span>
                      </button>
                      {save && (
                        <button
                          type="button"
                          onClick={() => onDeleteLocalSlot(num)}
                          aria-label={`Delete local save slot ${num}`}
                          className="flex items-center justify-center p-2 text-xs border border-[#F1ECE2]/16 text-[#CFC7B8] hover:border-[#D97757] hover:text-[#D97757] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {backendHealth.d1Bound && save && (
                        <button
                          type="button"
                          onClick={() => onSyncCloudSlot(save)}
                          className="flex items-center gap-1.5 px-3 py-2 text-xs border border-[#C6A667]/45 text-[#DFC389] hover:bg-[#C6A667]/15 cursor-pointer whitespace-nowrap"
                        >
                          <Cloud className="w-3.5 h-3.5" />
                          <span>Sync Cloud</span>
                        </button>
                      )}
                      {backendHealth.d1Bound && cloud && (
                        <button
                          type="button"
                          onClick={() => onDeleteCloudSlot(cloud.slot_id)}
                          aria-label={`Delete cloud save slot ${num}`}
                          className="flex items-center justify-center p-2 text-xs border border-[#F1ECE2]/16 text-[#CFC7B8] hover:border-[#D97757] hover:text-[#D97757] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
