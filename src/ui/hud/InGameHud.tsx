import { useEffect, useRef, useState } from 'react';
import { BookOpen, Compass, Map as MapIcon, Pause, Eye, Save, MessageSquare, Car, DoorOpen, Sliders, Lightbulb, Search } from 'lucide-react';
import type {
  AppScreen,
  HudSnapshot,
  MissionRecord,
  WeatherMode,
} from '../../shared/types/atlas';
import { formatGameClock, getTimeOfDayLabel } from '../../game/state';
import { GAME_BRAND } from '../../shared/constants/brand';
import {
  VEHICLE_PAINT_OPTIONS,
  VEHICLE_TRIM_FINISHES,
  VEHICLE_WHEEL_FINISHES,
  type VehicleCustomizationConfig,
} from '../../game/vehicle/vehicleTypes';
import { PUBLIC_TRANSPORT_CONTRACTS } from '../../game/vehicle/vehicleManager';
import type { NpcDialogueSessionView } from '../../game/npc/npcTypes';

interface InGameHudProps {
  hud: HudSnapshot;
  activeMission: MissionRecord | null;
  incomingCount: number;
  paused: boolean;
  subtitlesEnabled: boolean;
  touchControlsEnabled: boolean;
  activeDialogue: { name: string; role: string; text: string } | null;
  dialogueSession?: NpcDialogueSessionView | null;
  statusBanner: string | null;
  interiorDisclaimer: string | null;
  interactKeyLabel?: string;
  rendererError?: string | null;
  onDismissDialogue: () => void;
  onSelectDialogueChoice?: (choiceId: string) => void;
  onInteract: () => void;
  onToggleCamera: () => void;
  onOpenScreen: (screen: AppScreen) => void;
  onResume: () => void;
  onSaveQuick: () => void;
  onReturnToTitle: () => void;
  onVirtualMove: (dx: number, dz: number) => void;
  onVirtualLook: (dx: number, dy: number) => void;
  onToggleVehicleLights?: () => void;
  onToggleVehicleIndicator?: (side: 'left' | 'right') => void;
  onCustomizeVehicle?: (
    patch: Partial<Pick<VehicleCustomizationConfig, 'paintId' | 'wheelFinishId' | 'trimFinishId' | 'spoilerEnabled'>>
  ) => void;
}

const WEATHER_LABELS: Record<WeatherMode, string> = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  overcast: 'Overcast',
  rain: 'Rain',
  fog: 'Fog',
  mist: 'Mist',
};

export function InGameHud({
  hud,
  activeMission,
  incomingCount,
  paused,
  subtitlesEnabled,
  touchControlsEnabled,
  activeDialogue,
  dialogueSession = null,
  statusBanner,
  interiorDisclaimer,
  interactKeyLabel = 'E',
  rendererError = null,
  onDismissDialogue,
  onSelectDialogueChoice,
  onInteract,
  onToggleCamera,
  onOpenScreen,
  onResume,
  onSaveQuick,
  onReturnToTitle,
  onVirtualMove,
  onVirtualLook,
  onToggleVehicleLights,
  onToggleVehicleIndicator,
  onCustomizeVehicle,
}: InGameHudProps) {
  const lookTouchRef = useRef<{ x: number; y: number } | null>(null);
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const nextObjective = activeMission?.objectives.find((o) => !o.completed);
  const veh = hud.vehicle;
  const isDriving = Boolean(veh?.active);

  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.code !== 'KeyB') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (isDriving || hud.interaction?.type === 'vehicle') {
        e.preventDefault();
        setWorkshopOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paused, isDriving, hud.interaction?.type]);

  const vehicleCamLabel =
    veh?.vehicleCameraMode === 'far-chase'
      ? 'Far Chase'
      : veh?.vehicleCameraMode === 'hood'
        ? 'Hood Cam'
        : 'Chase Cam';

  const interactIcon =
    hud.interaction?.type === 'npc' ? (
      <MessageSquare className="w-4 h-4 text-[#C6A667]" />
    ) : hud.interaction?.type === 'vehicle' ? (
      <Car className="w-4 h-4 text-[#C6A667]" />
    ) : hud.interaction?.type === 'prop' ? (
      <Search className="w-4 h-4 text-[#C6A667]" />
    ) : (
      <DoorOpen className="w-4 h-4 text-[#C6A667]" />
    );

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none text-[#F1ECE2]">
      {/* Subtle center crosshair reticle in first-person on-foot mode */}
      {!paused && !isDriving && hud.cameraMode === 'first-person' && !activeDialogue && (
        <div
          aria-hidden="true"
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-[#F1ECE2]/65"
        />
      )}

      {/* Top-Left minimal location, time, weather & coordinates */}
      <div className="fixed top-4 left-4 sm:top-6 sm:left-6 flex flex-col gap-1 max-w-[320px]">
        <div className="bg-[#0B0D11]/88 border border-[#F1ECE2]/14 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-sm font-medium text-[#F1ECE2]">
            <Compass className="w-3.5 h-3.5 text-[#C6A667] shrink-0" />
            <span className="truncate">{hud.locationLabel}</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-[11px] text-[#CFC7B8] tabular-nums">
            <span>{formatGameClock(hud.gameTimeMinutes)}</span>
            <span aria-hidden="true">·</span>
            <span>{getTimeOfDayLabel(hud.gameTimeMinutes)}</span>
            <span aria-hidden="true">·</span>
            <span>{WEATHER_LABELS[hud.weather]}</span>
            <span aria-hidden="true">·</span>
            <span>{hud.cameraMode === 'first-person' ? '1P' : '3P'}</span>
          </div>
          <div
            className="mt-1 text-[11px] text-[#8F8A7F] tabular-nums"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {hud.lat.toFixed(5)}°N, {Math.abs(hud.lon).toFixed(5)}°{hud.lon >= 0 ? 'E' : 'W'}
          </div>
        </div>

        {/* Optional interior authenticity note */}
        {interiorDisclaimer && (
          <div className="bg-[#101216]/90 border border-[#C6A667]/30 px-3 py-1.5 text-[11px] text-[#DFC389]">
            {interiorDisclaimer}
          </div>
        )}

        {/* Active objective or incoming notification */}
        {activeMission && nextObjective ? (
          <div className="bg-[#0B0D11]/82 border border-[#F1ECE2]/12 px-3.5 py-2 text-xs">
            <div className="text-[11px] text-[#C6A667] font-medium">{activeMission.title}</div>
            <div className="text-[#CFC7B8] mt-0.5">{nextObjective.label}</div>
          </div>
        ) : incomingCount > 0 ? (
          <button
            type="button"
            onClick={() => onOpenScreen('missions')}
            className="pointer-events-auto text-left bg-[#0B0D11]/82 border border-[#C6A667]/35 px-3.5 py-2 text-xs text-[#DFC389] hover:border-[#C6A667] transition-colors cursor-pointer"
          >
            {incomingCount} incoming mission{incomingCount > 1 ? 's' : ''} — Open Inbox
          </button>
        ) : null}
      </div>

      {/* Top-Right compact utility controls */}
      <div className="fixed top-4 right-4 sm:top-6 sm:right-6 flex items-center gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleCamera}
          title="Switch Camera (V)"
          aria-label="Switch camera view"
          className="flex items-center gap-1.5 px-3 h-10 bg-[#0B0D11]/88 border border-[#F1ECE2]/14 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667]/55 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">
            {isDriving ? vehicleCamLabel : hud.cameraMode === 'first-person' ? 'First Person' : 'Third Person'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => onOpenScreen('world-map')}
          title="World Map (Tab)"
          aria-label="Open world map"
          className="flex items-center justify-center w-10 h-10 bg-[#0B0D11]/88 border border-[#F1ECE2]/14 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667]/55 transition-colors cursor-pointer"
        >
          <MapIcon className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onOpenScreen('investigation')}
          title="Investigation Desk"
          aria-label="Open investigation desk"
          className="flex items-center justify-center w-10 h-10 bg-[#0B0D11]/88 border border-[#C6A667]/35 text-[#DFC389] hover:text-[#F1ECE2] hover:border-[#C6A667] transition-colors cursor-pointer"
        >
          <Search className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onOpenScreen('journal')}
          title="Journal"
          aria-label="Open journal"
          className="flex items-center justify-center w-10 h-10 bg-[#0B0D11]/88 border border-[#F1ECE2]/14 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667]/55 transition-colors cursor-pointer"
        >
          <BookOpen className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => (paused ? onResume() : onOpenScreen('paused'))}
          title="Pause (Esc)"
          aria-label="Pause game"
          className="flex items-center justify-center w-10 h-10 bg-[#0B0D11]/88 border border-[#F1ECE2]/14 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667]/55 transition-colors cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* Renderer recovery alert */}
      {rendererError && (
        <div role="alert" className="fixed top-4 left-1/2 -translate-x-1/2 bg-[#2B1612]/95 border border-[#D97757] px-4 py-2 text-xs text-[#F5D6CE]">
          {rendererError}
        </div>
      )}

      {/* Transient toast banner */}
      {statusBanner && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 bg-[#101216]/94 border border-[#C6A667]/45 px-4 py-2 text-xs text-[#F1ECE2] whitespace-nowrap">
          {statusBanner}
        </div>
      )}

      {/* Contextual Interaction Prompt */}
      {!paused && hud.interaction && !activeDialogue && (
        <div className="fixed bottom-16 sm:bottom-12 left-1/2 -translate-x-1/2 pointer-events-auto">
          <button
            type="button"
            onClick={onInteract}
            data-testid="interaction-prompt"
            className="flex items-center gap-3 px-4 py-2.5 bg-[#0B0D11]/92 border border-[#C6A667]/60 text-left hover:bg-[#14171D] transition-colors cursor-pointer"
          >
            <span
              className="flex items-center justify-center min-w-6 h-6 px-1.5 bg-[#C6A667] text-[#08090B] text-xs font-bold"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              {interactKeyLabel}
            </span>
            {interactIcon}
            <div>
              <div className="text-sm font-medium text-[#F1ECE2] whitespace-nowrap">{hud.interaction.label}</div>
              <div className="text-[11px] text-[#CFC7B8] whitespace-nowrap">{hud.interaction.detail}</div>
            </div>
          </button>
        </div>
      )}

      {/* NPC Subtitle / Branching Dialogue Box */}
      {(dialogueSession || activeDialogue) && (
        <div
          role="dialog"
          aria-label={`Dialogue with ${dialogueSession?.name ?? activeDialogue?.name}`}
          data-testid="npc-dialogue-box"
          className="fixed bottom-8 left-1/2 -translate-x-1/2 w-[min(660px,92vw)] bg-[#0B0D11]/95 border border-[#C6A667]/50 p-5 pointer-events-auto"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="text-sm font-semibold text-[#DFC389]">
                  {dialogueSession?.name ?? activeDialogue?.name}
                </span>
                {dialogueSession && (
                  <span className="text-[10px] tracking-[0.14em] uppercase text-[#C6A667] border border-[#C6A667]/35 px-1.5 py-0.5">
                    {dialogueSession.disposition}
                  </span>
                )}
              </div>
              <div className="text-xs text-[#8F8A7F] mt-0.5">
                {dialogueSession?.role ?? activeDialogue?.role}
                {dialogueSession?.activityLabel ? ` · ${dialogueSession.activityLabel}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={onDismissDialogue}
              className="px-3 py-1.5 text-xs border border-[#F1ECE2]/22 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer whitespace-nowrap"
            >
              Close
            </button>
          </div>
          {dialogueSession?.rememberedNote && (
            <div className="mt-2.5 text-[11px] text-[#CFC7B8]/80 border-l-2 border-[#C6A667]/55 pl-2.5">
              Remembers: {dialogueSession.rememberedNote}
            </div>
          )}
          {subtitlesEnabled && (
            <p className="mt-3 text-sm leading-relaxed text-[#F1ECE2]">
              {dialogueSession?.text ?? activeDialogue?.text}
            </p>
          )}
          {dialogueSession && dialogueSession.choices.length > 0 && onSelectDialogueChoice && (
            <div className="mt-4 flex flex-col gap-1.5 border-t border-[#F1ECE2]/12 pt-3">
              {dialogueSession.choices.map((choice, idx) => (
                <button
                  key={choice.id}
                  type="button"
                  data-testid={`dialogue-choice-${choice.id}`}
                  onClick={() => onSelectDialogueChoice(choice.id)}
                  className="flex items-center gap-2.5 w-full text-left px-3 py-2 text-xs bg-[#12151B] border border-[#F1ECE2]/14 text-[#F1ECE2] hover:border-[#C6A667] hover:bg-[#191D26] transition-colors cursor-pointer"
                >
                  <span
                    className="text-[11px] text-[#C6A667] font-semibold shrink-0"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {idx + 1}
                  </span>
                  <span>{choice.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Real-time Vehicle Driving Telemetry HUD */}
      {!paused && isDriving && veh && !activeDialogue && (
        <div
          data-testid="vehicle-hud"
          className="fixed bottom-12 right-4 sm:bottom-10 sm:right-6 w-[290px] bg-[#0B0D11]/92 border border-[#C6A667]/45 p-3.5 pointer-events-auto"
        >
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-[10px] tracking-[0.18em] uppercase text-[#C6A667]">Vehicle Active</div>
              <div className="text-sm font-semibold text-[#F1ECE2] truncate">{veh.vehicleName}</div>
            </div>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span
                data-testid="vehicle-speed-kmh"
                className="text-2xl font-semibold text-[#F1ECE2]"
                style={{ fontFamily: 'var(--font-mono)' }}
              >
                {veh.speedKmh}
              </span>
              <span className="text-[11px] text-[#8F8A7F]">km/h</span>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-[11px] tabular-nums">
            <div className="bg-[#12151C] border border-[#F1ECE2]/12 px-2 py-1 text-center">
              <div className="text-[9px] uppercase text-[#8F8A7F]">Gear</div>
              <div className="font-semibold text-[#DFC389]" style={{ fontFamily: 'var(--font-mono)' }}>
                {veh.gear}
              </div>
            </div>
            <div className="bg-[#12151C] border border-[#F1ECE2]/12 px-2 py-1 text-center">
              <div className="text-[9px] uppercase text-[#8F8A7F]">View</div>
              <div className="font-medium text-[#F1ECE2] truncate">{vehicleCamLabel.replace(' Cam', '')}</div>
            </div>
            <div className="bg-[#12151C] border border-[#F1ECE2]/12 px-2 py-1 text-center">
              <div className="text-[9px] uppercase text-[#8F8A7F]">Cond</div>
              <div className="font-medium text-[#F1ECE2]">{veh.condition}%</div>
            </div>
            <div className="bg-[#12151C] border border-[#F1ECE2]/12 px-2 py-1 text-center">
              <div className="text-[9px] uppercase text-[#8F8A7F]">Traffic</div>
              <div className="font-medium text-[#F1ECE2]">{veh.activeTrafficCount}</div>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              data-testid="vehicle-lights-btn"
              onClick={onToggleVehicleLights}
              className={`flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] border cursor-pointer ${
                veh.headlights
                  ? 'bg-[#C6A667] text-[#08090B] border-[#C6A667] font-semibold'
                  : 'bg-[#12151C] text-[#CFC7B8] border-[#F1ECE2]/16 hover:border-[#C6A667]'
              }`}
              title="Toggle Headlights (L)"
            >
              <Lightbulb className="w-3 h-3" />
              <span>Lights</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleVehicleIndicator?.('left')}
              className={`px-2 py-1.5 text-[11px] border cursor-pointer ${
                veh.leftIndicator
                  ? 'bg-[#D99B3C] text-[#08090B] border-[#D99B3C] font-semibold'
                  : 'bg-[#12151C] text-[#CFC7B8] border-[#F1ECE2]/16 hover:border-[#C6A667]'
              }`}
              title="Left Signal ([)"
            >
              ◀
            </button>
            <button
              type="button"
              onClick={() => onToggleVehicleIndicator?.('right')}
              className={`px-2 py-1.5 text-[11px] border cursor-pointer ${
                veh.rightIndicator
                  ? 'bg-[#D99B3C] text-[#08090B] border-[#D99B3C] font-semibold'
                  : 'bg-[#12151C] text-[#CFC7B8] border-[#F1ECE2]/16 hover:border-[#C6A667]'
              }`}
              title="Right Signal (])"
            >
              ▶
            </button>
            <button
              type="button"
              data-testid="vehicle-customize-btn"
              onClick={() => setWorkshopOpen((v) => !v)}
              className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-[11px] border cursor-pointer ${
                workshopOpen
                  ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                  : 'bg-[#12151C] text-[#CFC7B8] border-[#F1ECE2]/16 hover:border-[#C6A667]'
              }`}
              title="Customize Vehicle (B)"
            >
              <Sliders className="w-3 h-3" />
              <span>Workshop</span>
            </button>
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] text-[#8F8A7F]">
            <span>Surface: {veh.roadSurface}</span>
            <span>{veh.handbrake ? 'Handbrake Locked' : 'Drive Ready'}</span>
          </div>
        </div>
      )}

      {/* Nearby Parked Vehicle Workshop Shortcut */}
      {!paused && !isDriving && hud.interaction?.type === 'vehicle' && !activeDialogue && (
        <div className="fixed bottom-12 right-4 sm:bottom-10 sm:right-6 pointer-events-auto">
          <button
            type="button"
            data-testid="vehicle-customize-btn"
            onClick={() => setWorkshopOpen((v) => !v)}
            className="flex items-center gap-2 px-3.5 py-2 bg-[#0B0D11]/92 border border-[#F1ECE2]/18 text-xs text-[#CFC7B8] hover:border-[#C6A667] hover:text-[#F1ECE2] cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-[#C6A667]" />
            <span>Vehicle Workshop (B)</span>
          </button>
        </div>
      )}

      {/* Vehicle Customization & Transit Availability Drawer */}
      {!paused && workshopOpen && veh?.customization && (
        <div
          role="dialog"
          aria-label="Vehicle Customization Workshop"
          data-testid="vehicle-customizer"
          className={`fixed right-4 sm:right-6 w-[300px] bg-[#101216] border border-[#C6A667]/50 p-4 pointer-events-auto ${
            isDriving ? 'bottom-[236px]' : 'bottom-24'
          }`}
        >
          <div className="flex items-center justify-between border-b border-[#F1ECE2]/12 pb-2">
            <div>
              <div className="text-[10px] tracking-[0.18em] uppercase text-[#C6A667]">Garage Workshop</div>
              <div className="text-sm font-semibold text-[#F1ECE2]">
                {veh.vehicleName || 'Executive Sedan'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWorkshopOpen(false)}
              className="px-2 py-1 text-[11px] border border-[#F1ECE2]/20 text-[#CFC7B8] hover:border-[#C6A667] cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="mt-3">
            <div className="text-[10px] uppercase tracking-wider text-[#8F8A7F] mb-1.5">Coachwork Paint</div>
            <div className="grid grid-cols-5 gap-1.5">
              {VEHICLE_PAINT_OPTIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`paint-${p.id}`}
                  onClick={() => onCustomizeVehicle?.({ paintId: p.id })}
                  title={p.label}
                  className={`h-7 border cursor-pointer ${
                    veh.customization?.paintId === p.id
                      ? 'border-[#DFC389] ring-1 ring-[#DFC389]'
                      : 'border-[#F1ECE2]/20'
                  }`}
                  style={{ backgroundColor: `#${p.hex.toString(16).padStart(6, '0')}` }}
                />
              ))}
            </div>
          </div>

          <div className="mt-3">
            <div className="text-[10px] uppercase tracking-wider text-[#8F8A7F] mb-1.5">Wheel Alloy</div>
            <div className="grid grid-cols-3 gap-1.5">
              {VEHICLE_WHEEL_FINISHES.map((wf) => (
                <button
                  key={wf.id}
                  type="button"
                  data-testid={`wheel-${wf.id}`}
                  onClick={() => onCustomizeVehicle?.({ wheelFinishId: wf.id })}
                  className={`py-1.5 px-1 text-[10px] border cursor-pointer truncate ${
                    veh.customization?.wheelFinishId === wf.id
                      ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                      : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/16'
                  }`}
                >
                  {wf.label.split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            {VEHICLE_TRIM_FINISHES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => onCustomizeVehicle?.({ trimFinishId: tf.id })}
                className={`flex-1 py-1.5 text-[10px] border cursor-pointer ${
                  veh.customization?.trimFinishId === tf.id
                    ? 'bg-[#C6A667]/20 text-[#DFC389] border-[#C6A667]'
                    : 'bg-[#0B0D11] text-[#CFC7B8] border-[#F1ECE2]/16'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <label className="mt-3 flex items-center justify-between text-xs text-[#CFC7B8] cursor-pointer">
            <span>Rear Aero Spoiler</span>
            <input
              type="checkbox"
              checked={Boolean(veh.customization?.spoilerEnabled)}
              onChange={(e) => onCustomizeVehicle?.({ spoilerEnabled: e.target.checked })}
              className="accent-[#C6A667]"
            />
          </label>

          <div className="mt-3 pt-2 border-t border-[#F1ECE2]/10 text-[10px] text-[#8F8A7F]">
            <div>Rig Check: {veh.componentSummary}</div>
            <div className="mt-1">
              Public Transit:{' '}
              {PUBLIC_TRANSPORT_CONTRACTS.filter((c) => c.assetAvailable).length === 0
                ? 'Road vehicles active (bus/train/ferry routes await dedicated models)'
                : 'Active'}
            </div>
          </div>
        </div>
      )}

      {/* Minimal Bottom Control Bar */}
      {!paused && !activeDialogue && !touchControlsEnabled && (
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 hidden sm:flex items-center gap-3 text-[11px] text-[#CFC7B8]/85 bg-[#08090B]/70 px-3.5 py-1 whitespace-nowrap">
          {isDriving ? (
            <>
              <span>WASD Drive</span>
              <span aria-hidden="true">·</span>
              <span>Space Brake</span>
              <span aria-hidden="true">·</span>
              <span>L Lights</span>
              <span aria-hidden="true">·</span>
              <span>[ ] Signal</span>
              <span aria-hidden="true">·</span>
              <span>H Horn</span>
              <span aria-hidden="true">·</span>
              <span>V Camera</span>
              <span aria-hidden="true">·</span>
              <span>{interactKeyLabel} Exit</span>
            </>
          ) : (
            <>
              <span>WASD Move</span>
              <span aria-hidden="true">·</span>
              <span>Shift Run</span>
              <span aria-hidden="true">·</span>
              <span>Space Jump</span>
              <span aria-hidden="true">·</span>
              <span>Drag Look</span>
              <span aria-hidden="true">·</span>
              <span>{interactKeyLabel} Interact</span>
              <span aria-hidden="true">·</span>
              <span>V Camera</span>
              <span aria-hidden="true">·</span>
              <span>Tab Map</span>
            </>
          )}
        </div>
      )}

      {/* Responsive Mobile Touch Controls */}
      {!paused && touchControlsEnabled && !activeDialogue && (
        <div className="fixed inset-x-0 bottom-4 px-4 flex items-end justify-between pointer-events-none">
          {/* Movement pad */}
          <div className="grid grid-cols-3 gap-1.5 pointer-events-auto">
            <div />
            <button
              type="button"
              aria-label="Move forward"
              onPointerDown={() => onVirtualMove(0, 1)}
              onPointerUp={() => onVirtualMove(0, 0)}
              onPointerLeave={() => onVirtualMove(0, 0)}
              className="w-12 h-12 bg-[#0B0D11]/88 border border-[#F1ECE2]/22 text-[#F1ECE2] text-sm cursor-pointer"
            >
              ▲
            </button>
            <div />
            <button
              type="button"
              aria-label="Move left"
              onPointerDown={() => onVirtualMove(-1, 0)}
              onPointerUp={() => onVirtualMove(0, 0)}
              onPointerLeave={() => onVirtualMove(0, 0)}
              className="w-12 h-12 bg-[#0B0D11]/88 border border-[#F1ECE2]/22 text-[#F1ECE2] text-sm cursor-pointer"
            >
              ◀
            </button>
            <button
              type="button"
              aria-label="Move backward"
              onPointerDown={() => onVirtualMove(0, -1)}
              onPointerUp={() => onVirtualMove(0, 0)}
              onPointerLeave={() => onVirtualMove(0, 0)}
              className="w-12 h-12 bg-[#0B0D11]/88 border border-[#F1ECE2]/22 text-[#F1ECE2] text-sm cursor-pointer"
            >
              ▼
            </button>
            <button
              type="button"
              aria-label="Move right"
              onPointerDown={() => onVirtualMove(1, 0)}
              onPointerUp={() => onVirtualMove(0, 0)}
              onPointerLeave={() => onVirtualMove(0, 0)}
              className="w-12 h-12 bg-[#0B0D11]/88 border border-[#F1ECE2]/22 text-[#F1ECE2] text-sm cursor-pointer"
            >
              ▶
            </button>
          </div>

          {/* Right-side Look pad & Interact */}
          <div className="flex flex-col items-end gap-2 pointer-events-auto">
            {hud.interaction && (
              <button
                type="button"
                onClick={onInteract}
                className="px-4 h-11 bg-[#C6A667] text-[#08090B] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {hud.interaction.label}
              </button>
            )}
            <div
              onPointerDown={(e) => {
                lookTouchRef.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerMove={(e) => {
                if (!lookTouchRef.current) return;
                const dx = e.clientX - lookTouchRef.current.x;
                const dy = e.clientY - lookTouchRef.current.y;
                lookTouchRef.current = { x: e.clientX, y: e.clientY };
                onVirtualLook(dx * 1.4, dy * 1.4);
              }}
              onPointerUp={() => {
                lookTouchRef.current = null;
              }}
              className="w-28 h-24 bg-[#0B0D11]/65 border border-[#F1ECE2]/20 flex items-center justify-center text-[11px] text-[#CFC7B8]"
            >
              Drag to Look
            </div>
          </div>
        </div>
      )}

      {/* Focused Pause Menu */}
      {paused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pause Menu"
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/82 pointer-events-auto p-4"
        >
          <div className="w-full max-w-[380px] bg-[#101216] border border-[#F1ECE2]/16 p-7">
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2
              className="text-3xl font-semibold text-[#F1ECE2]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Paused
            </h2>
            <div className="mt-1 text-xs text-[#8F8A7F] tabular-nums">
              {hud.locationLabel} · {formatGameClock(hud.gameTimeMinutes)} · {WEATHER_LABELS[hud.weather]}
            </div>
            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 px-4 bg-[#C6A667] text-[#08090B] text-sm font-semibold hover:bg-[#DFC389] transition-colors cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={onSaveQuick}
                className="flex items-center justify-center gap-2 w-full py-2.5 px-4 border border-[#F1ECE2]/22 text-sm text-[#F1ECE2] hover:border-[#C6A667] transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Save Progress</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenScreen('world-map')}
                className="w-full py-2.5 px-4 text-sm text-[#CFC7B8] hover:text-[#F1ECE2] hover:bg-[#181B21] transition-colors cursor-pointer"
              >
                World Map
              </button>
              <button
                type="button"
                onClick={() => onOpenScreen('missions')}
                className="w-full py-2.5 px-4 text-sm text-[#CFC7B8] hover:text-[#F1ECE2] hover:bg-[#181B21] transition-colors cursor-pointer"
              >
                Mission Inbox
              </button>
              <button
                type="button"
                onClick={() => onOpenScreen('player')}
                className="w-full py-2.5 px-4 text-sm text-[#CFC7B8] hover:text-[#F1ECE2] hover:bg-[#181B21] transition-colors cursor-pointer"
              >
                Player Profile
              </button>
              <button
                type="button"
                onClick={() => onOpenScreen('settings')}
                className="w-full py-2.5 px-4 text-sm text-[#CFC7B8] hover:text-[#F1ECE2] hover:bg-[#181B21] transition-colors cursor-pointer"
              >
                Settings &amp; Accessibility
              </button>
              <div className="my-1 h-px bg-[#F1ECE2]/12" />
              <button
                type="button"
                onClick={onReturnToTitle}
                className="w-full py-2 px-4 text-xs text-[#8F8A7F] hover:text-[#F1ECE2] transition-colors cursor-pointer"
              >
                Return to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
