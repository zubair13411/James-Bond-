import { useState } from 'react';
import { X, Check, Clock, Ban, Lock, MapPin, Film, ChevronRight } from 'lucide-react';
import type { MissionRecord, MissionStatus } from '../../shared/types/atlas';
import { isMissionUnlocked } from '../../game/state';
import { GAME_BRAND } from '../../shared/constants/brand';

interface MissionPanelProps {
  missions: MissionRecord[];
  onUpdateStatus: (missionId: string, status: MissionStatus) => void;
  onSelectChoice: (missionId: string, choiceId: string) => void;
  onDeployToMission: (chunkId: string) => void;
  onClose: () => void;
}

type TabKey = 'incoming' | 'active' | 'history';

export function MissionPanel({ missions, onUpdateStatus, onSelectChoice, onDeployToMission, onClose }: MissionPanelProps) {
  const [tab, setTab] = useState<TabKey>('incoming');
  const [cinematicOpen, setCinematicOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(missions[0]?.id ?? '');

  const filtered = missions.filter((mission) => {
    if (tab === 'incoming') return mission.status === 'incoming' || mission.status === 'ignored';
    if (tab === 'active') return mission.status === 'active';
    return mission.status === 'completed' || mission.status === 'declined' || mission.status === 'expired';
  });
  const active = filtered.find((mission) => mission.id === selectedId) ?? filtered[0] ?? null;
  const completedCount = missions.filter((mission) => mission.status === 'completed').length;
  const unlockedCount = missions.filter((mission) => isMissionUnlocked(mission, missions)).length;
  const progress = missions.length ? Math.round((completedCount / missions.length) * 100) : 0;
  const available = active ? isMissionUnlocked(active, missions) : false;
  const objectiveCount = active?.objectives.length ?? 0;
  const objectiveDone = active?.objectives.filter((objective) => objective.completed).length ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Original story campaign"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/90 p-3 sm:p-8"
    >
      <div className="w-full max-w-[1080px] h-[min(760px,94vh)] bg-[#101216] border border-[#C6A667]/30 flex flex-col overflow-hidden shadow-2xl">
        <header className="flex items-start justify-between gap-4 px-5 py-5 sm:px-7 border-b border-[#F1ECE2]/12 bg-[#0B0D11]">
          <div className="min-w-0">
            <div className="text-[10px] tracking-[0.25em] text-[#C6A667] uppercase">{GAME_BRAND.displayName} · Original Story</div>
            <h2 className="text-3xl sm:text-4xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              The Glass Meridian
            </h2>
            <p className="text-xs text-[#9B968B] mt-1">A six-chapter investigation across London and Edinburgh.</p>
            <div className="mt-4 max-w-md">
              <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[#A9A294] mb-1.5">
                <span>Campaign progress</span><span>{completedCount} / {missions.length} chapters</span>
              </div>
              <div className="h-1 bg-[#282B30] overflow-hidden">
                <div className="h-full bg-[#C6A667] transition-all" style={{ width: `${progress}%` }} />
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close campaign"
            className="shrink-0 flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </header>

        <nav className="flex items-center gap-2 px-5 sm:px-7 py-3 border-b border-[#F1ECE2]/10 bg-[#0D0F13]">
          {([
            ['incoming', 'Briefings'],
            ['active', 'Active'],
            ['history', 'Completed / History'],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => setTab(key)}
              className={`px-3 sm:px-4 py-2 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${tab === key ? 'bg-[#C6A667] text-[#08090B]' : 'text-[#CFC7B8] hover:text-[#F1ECE2] bg-[#181B21]'}`}>
              {label}
            </button>
          ))}
          <span className="ml-auto hidden sm:block text-[10px] tracking-widest text-[#77736C] uppercase">{unlockedCount} / {missions.length} available</span>
        </nav>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          <aside className="w-full md:w-[340px] shrink-0 border-b md:border-b-0 md:border-r border-[#F1ECE2]/12 overflow-y-auto atlas-scroll divide-y divide-[#F1ECE2]/8 max-h-[34%] md:max-h-none">
            {missions.map((mission) => {
              const unlocked = isMissionUnlocked(mission, missions);
              const inTab = tab === 'incoming'
                ? mission.status === 'incoming' || mission.status === 'ignored'
                : tab === 'active' ? mission.status === 'active'
                : mission.status === 'completed' || mission.status === 'declined' || mission.status === 'expired';
              if (!inTab) return null;
              return (
                <button key={mission.id} type="button" onClick={() => setSelectedId(mission.id)}
                  className={`w-full text-left px-5 py-4 transition-colors cursor-pointer ${active?.id === mission.id ? 'bg-[#202127] border-l-2 border-[#C6A667]' : 'hover:bg-[#17191E] border-l-2 border-transparent'}`}>
                  <div className="flex items-center justify-between gap-2 text-[10px] tracking-widest uppercase text-[#8F8A7F]">
                    <span>Chapter {String(mission.chapter).padStart(2, '0')}</span>
                    <span className={unlocked ? 'text-[#C6A667]' : 'text-[#77736C]'}>{unlocked ? mission.status : 'Locked'}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-[#F1ECE2]">
                    {!unlocked && <Lock className="w-3.5 h-3.5 text-[#77736C] shrink-0" />}
                    {mission.title}
                  </div>
                  <div className="mt-1 text-xs text-[#A7A195]">{mission.locationLabel}</div>
                </button>
              );
            })}
            {filtered.length === 0 && <div className="p-6 text-xs text-[#8F8A7F]">No chapters in this folder.</div>}
          </aside>

          <main className="flex-1 min-w-0 overflow-y-auto atlas-scroll p-5 sm:p-8">
            {active ? (
              <article className="max-w-[66ch]">
                <div className="flex flex-wrap items-center gap-2 text-[10px] tracking-[0.17em] uppercase text-[#C6A667]">
                  <span>Chapter {String(active.chapter).padStart(2, '0')}</span>
                  <span className="text-[#5F5B54]">/</span>
                  <span>{active.regionId}</span>
                  <span className="text-[#5F5B54]">/</span>
                  <span>{active.priority} priority</span>
                </div>
                <h3 className="mt-2 text-3xl sm:text-4xl font-semibold leading-tight text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
                  {active.title}
                </h3>
                <div className="mt-3 flex items-center gap-2 text-xs text-[#B8B0A2]">
                  <MapPin className="w-3.5 h-3.5 text-[#C6A667]" />{active.locationLabel}
                  <span className="text-[#5F5B54]">·</span>{active.sender}
                </div>

                <section className="mt-6 border border-[#C6A667]/30 bg-[#17191E] p-5 sm:p-6">
                  <div className="flex items-center gap-2 text-[10px] tracking-[0.2em] uppercase text-[#C6A667]">
                    <Film className="w-3.5 h-3.5" /> Cinematic briefing
                  </div>
                  <p className="mt-3 text-sm sm:text-base leading-relaxed text-[#E0D9CC]" style={{ fontFamily: 'var(--font-display)' }}>
                    {active.cinematicIntro}
                  </p>
                  <button type="button" onClick={() => setCinematicOpen(true)}
                    className="mt-4 flex items-center gap-2 border border-[#C6A667]/45 px-4 py-2.5 text-[10px] font-bold tracking-[0.16em] uppercase text-[#DFC389] hover:bg-[#C6A667]/10 cursor-pointer">
                    <Film className="w-3.5 h-3.5" /> Play opening sequence
                  </button>
                </section>

                <section className="mt-6">
                  <div className="text-[10px] tracking-[0.2em] uppercase text-[#C6A667] mb-2">Mission briefing</div>
                  <p className="text-sm leading-7 text-[#D0C9BD]">{active.briefing}</p>
                  <p className="mt-3 text-xs leading-6 text-[#918B80]">{active.context}</p>
                </section>

                <section className="mt-7 border-t border-[#F1ECE2]/12 pt-5">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="text-xs font-semibold tracking-wide text-[#F1ECE2]">Objectives</div>
                    <div className="text-[10px] tabular-nums text-[#A7A195]">{objectiveDone} / {objectiveCount} complete</div>
                  </div>
                  <div className="h-1 bg-[#282B30] mb-4">
                    <div className="h-full bg-[#C6A667]" style={{ width: objectiveCount ? `${(objectiveDone / objectiveCount) * 100}%` : '0%' }} />
                  </div>
                  <ul className="flex flex-col gap-3">
                    {active.objectives.map((objective) => (
                      <li key={objective.id} className="flex items-start gap-3 text-sm text-[#CFC7B8]">
                        <span className={`mt-0.5 flex items-center justify-center w-5 h-5 border shrink-0 ${objective.completed ? 'border-[#C6A667] bg-[#C6A667] text-[#08090B]' : 'border-[#F1ECE2]/30'}`}>
                          {objective.completed && <Check className="w-3 h-3" />}
                        </span>
                        <span className={objective.completed ? 'line-through text-[#858078]' : ''}>{objective.label}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                {active.status === 'completed' && (
                  <section className="mt-6 border-l-2 border-[#C6A667] pl-4 py-1">
                    <div className="text-[10px] tracking-[0.2em] uppercase text-[#C6A667]">Chapter debrief</div>
                    <p className="mt-2 text-sm leading-6 text-[#D0C9BD]">{active.debrief}</p>
                    {active.choices && (
                      <div className="mt-5">
                        <div className="text-[10px] tracking-[0.18em] uppercase text-[#C6A667] mb-3">Final decision</div>
                        <div className="flex flex-col gap-2">
                          {active.choices.map((choice) => (
                            <button key={choice.id} type="button" onClick={() => onSelectChoice(active.id, choice.id)}
                              disabled={Boolean(active.selectedChoiceId)}
                              className={`text-left border p-3 transition-colors ${active.selectedChoiceId === choice.id ? 'border-[#C6A667] bg-[#C6A667]/10' : 'border-[#F1ECE2]/18 hover:border-[#C6A667]/60'} ${active.selectedChoiceId ? 'cursor-default' : 'cursor-pointer'}`}>
                              <div className="text-xs font-semibold text-[#F1ECE2]">{choice.label}</div>
                              <div className="mt-1 text-[11px] leading-5 text-[#A7A195]">{choice.description}</div>
                              {active.selectedChoiceId === choice.id && <div className="mt-2 text-xs leading-5 text-[#DFC389]">{choice.outcome}</div>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </section>
                )}

                {!available && active.status !== 'completed' && (
                  <div className="mt-6 flex items-start gap-3 border border-[#6D685E]/30 bg-[#17191E] p-4 text-xs leading-5 text-[#A7A195]">
                    <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>Classified. Complete “{missions.find((mission) => mission.id === active.prerequisiteMissionId)?.title ?? 'the previous chapter'}” to unlock this briefing.</span>
                  </div>
                )}

                <div className="mt-7 flex flex-wrap gap-2.5">
                  {available && (active.status === 'incoming' || active.status === 'ignored' || active.status === 'declined') && (
                    <button type="button" onClick={() => onUpdateStatus(active.id, 'active')}
                      className="flex items-center gap-2 px-5 py-3 bg-[#C6A667] text-[#08090B] text-xs font-bold hover:bg-[#DFC389] cursor-pointer">
                      <Check className="w-3.5 h-3.5" /> Accept Chapter
                    </button>
                  )}
                  {available && (active.status === 'incoming' || active.status === 'active') && (
                    <>
                      <button type="button" onClick={() => onUpdateStatus(active.id, 'ignored')}
                        className="flex items-center gap-2 px-4 py-3 border border-[#F1ECE2]/22 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] cursor-pointer">
                        <Clock className="w-3.5 h-3.5" /> Hold
                      </button>
                      <button type="button" onClick={() => onUpdateStatus(active.id, 'declined')}
                        className="flex items-center gap-2 px-4 py-3 border border-[#F1ECE2]/18 text-xs text-[#CFC7B8] hover:text-[#F1ECE2] cursor-pointer">
                        <Ban className="w-3.5 h-3.5" /> Decline
                      </button>
                    </>
                  )}
                  {available && active.status !== 'completed' && (
                    <button type="button" onClick={() => onDeployToMission(active.chunkId)}
                      className="flex items-center gap-2 px-4 py-3 border border-[#C6A667]/45 text-xs text-[#DFC389] hover:border-[#C6A667] cursor-pointer">
                      Deploy to Sector <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </article>
            ) : (
              <div className="text-sm text-[#8F8A7F]">Select a chapter to inspect its briefing.</div>
            )}
          </main>
        </div>
      </div>
      {cinematicOpen && active && (
        <div role="dialog" aria-modal="true" aria-label={`Cinematic briefing: ${active.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 px-6 py-10">
          <div className="w-full max-w-3xl text-center text-[#F1ECE2]">
            <div className="h-1 w-full bg-[#C6A667]/70 mb-10" />
            <div className="text-[10px] tracking-[0.35em] uppercase text-[#C6A667]">{GAME_BRAND.displayName} · Original Story · Chapter {String(active.chapter).padStart(2, '0')}</div>
            <h3 className="mt-5 text-4xl sm:text-6xl font-semibold" style={{ fontFamily: 'var(--font-display)' }}>{active.title}</h3>
            <p className="mt-8 text-base sm:text-xl leading-relaxed text-[#D8D1C5]" style={{ fontFamily: 'var(--font-display)' }}>{active.cinematicIntro}</p>
            <div className="mx-auto mt-8 max-w-2xl border-t border-b border-[#F1ECE2]/15 py-6 text-sm leading-7 text-[#AFA99E]">{active.briefing}</div>
            <button type="button" onClick={() => setCinematicOpen(false)}
              className="mt-9 border border-[#C6A667] px-7 py-3 text-[10px] font-bold tracking-[0.2em] uppercase text-[#DFC389] hover:bg-[#C6A667]/10 cursor-pointer">
              Return to mission file
            </button>
            <div className="h-1 w-full bg-[#C6A667]/70 mt-10" />
          </div>
        </div>
      )}
    </div>
  );
}
