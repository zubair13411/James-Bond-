import { useState } from 'react';
import { X, Check, Clock, Ban } from 'lucide-react';
import type { MissionRecord, MissionStatus } from '../../shared/types/atlas';
import { GAME_BRAND } from '../../shared/constants/brand';

interface MissionPanelProps {
  missions: MissionRecord[];
  onUpdateStatus: (missionId: string, status: MissionStatus) => void;
  onDeployToMission: (chunkId: string) => void;
  onClose: () => void;
}

type TabKey = 'incoming' | 'active' | 'history';

export function MissionPanel({ missions, onUpdateStatus, onDeployToMission, onClose }: MissionPanelProps) {
  const [tab, setTab] = useState<TabKey>('incoming');
  const [selectedId, setSelectedId] = useState<string>(missions[0]?.id ?? '');

  const filtered = missions.filter((m) => {
    if (tab === 'incoming') return m.status === 'incoming' || m.status === 'ignored';
    if (tab === 'active') return m.status === 'active';
    return m.status === 'completed' || m.status === 'declined' || m.status === 'expired';
  });

  const active = filtered.find((m) => m.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Mission Inbox"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[980px] h-[min(680px,90vh)] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Mission Inbox
            </h2>
            <p className="text-xs text-[#8F8A7F] mt-0.5">
              Original placeholder assignments for testing mission state transitions.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close mission inbox"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive segmented filter tabs */}
        <div className="flex items-center gap-2 px-6 py-3 border-b border-[#F1ECE2]/10 bg-[#0B0D11]">
          {(
            [
              ['incoming', 'Incoming'],
              ['active', 'Active'],
              ['history', 'History'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`px-4 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                tab === key
                  ? 'bg-[#C6A667] text-[#08090B]'
                  : 'text-[#CFC7B8] hover:text-[#F1ECE2] bg-[#181B21]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          <div className="w-full md:w-[320px] border-b md:border-b-0 md:border-r border-[#F1ECE2]/12 overflow-y-auto atlas-scroll divide-y divide-[#F1ECE2]/8">
            {filtered.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedId(m.id)}
                className={`w-full text-left p-5 transition-colors cursor-pointer ${
                  active?.id === m.id ? 'bg-[#181B21]' : 'hover:bg-[#14171C]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#8F8A7F]">
                  <span className="capitalize">{m.regionId}</span>
                  <span className="capitalize text-[#C6A667]">{m.status}</span>
                </div>
                <div className="mt-1.5 text-sm font-semibold text-[#F1ECE2]">{m.title}</div>
                <div className="mt-1 text-xs text-[#CFC7B8]">{m.locationLabel}</div>
              </button>
            ))}
            {filtered.length === 0 && (
              <div className="p-6 text-xs text-[#8F8A7F]">No missions in this folder.</div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto atlas-scroll p-6 sm:p-8">
            {active ? (
              <div className="max-w-[60ch]">
                <div className="text-xs text-[#C6A667]">
                  {active.sender} · {active.locationLabel} · Priority: {active.priority}
                </div>
                <h3
                  className="mt-2 text-3xl font-semibold text-[#F1ECE2]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {active.title}
                </h3>
                <p className="mt-4 text-sm leading-relaxed text-[#CFC7B8]">{active.briefing}</p>

                <div className="mt-6 border-t border-[#F1ECE2]/12 pt-5">
                  <div className="text-xs font-medium text-[#F1ECE2] mb-3">Objectives</div>
                  <ul className="flex flex-col gap-2.5">
                    {active.objectives.map((obj) => (
                      <li key={obj.id} className="flex items-start gap-2.5 text-sm text-[#CFC7B8]">
                        <span
                          className={`mt-0.5 flex items-center justify-center w-4 h-4 border shrink-0 ${
                            obj.completed ? 'border-[#C6A667] bg-[#C6A667] text-[#08090B]' : 'border-[#F1ECE2]/30'
                          }`}
                        >
                          {obj.completed && <Check className="w-3 h-3" />}
                        </span>
                        <span className={obj.completed ? 'line-through text-[#8F8A7F]' : ''}>{obj.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 text-xs text-[#8F8A7F] leading-relaxed">{active.context}</div>

                <div className="mt-7 flex flex-wrap gap-2.5">
                  {(active.status === 'incoming' || active.status === 'ignored' || active.status === 'declined') && (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(active.id, 'active')}
                      className="flex items-center gap-1.5 px-5 py-2.5 bg-[#C6A667] text-[#08090B] text-xs font-semibold hover:bg-[#DFC389] cursor-pointer whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept</span>
                    </button>
                  )}
                  {(active.status === 'incoming' || active.status === 'active') && (
                    <>
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(active.id, 'ignored')}
                        className="flex items-center gap-1.5 px-4 py-2.5 border border-[#F1ECE2]/22 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#F1ECE2]/45 cursor-pointer whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Ignore for Later</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(active.id, 'declined')}
                        className="flex items-center gap-1.5 px-4 py-2.5 border border-[#F1ECE2]/18 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] cursor-pointer whitespace-nowrap"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeployToMission(active.chunkId)}
                    className="px-4 py-2.5 border border-[#C6A667]/45 text-xs text-[#DFC389] hover:border-[#C6A667] cursor-pointer whitespace-nowrap"
                  >
                    Deploy to Sector
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-sm text-[#8F8A7F]">Select a mission to inspect its briefing.</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
