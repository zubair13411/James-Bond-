import type { PointerEvent as ReactPointerEvent, UIEvent } from 'react';
import type { AppScreen, SaveSlotPayload } from '../../shared/types/atlas';
import { GAME_BRAND } from '../../shared/constants/brand';
import { formatGameClock } from '../../game/state';

interface MainMenuProps {
  latestSave: SaveSlotPayload | null;
  incomingMissionCount: number;
  onNewGame: () => void;
  onContinue: () => void;
  onNavigate: (screen: AppScreen) => void;
  onScrollProgress: (progress: number) => void;
}

export function MainMenu({
  latestSave,
  incomingMissionCount,
  onNewGame,
  onContinue,
  onNavigate,
  onScrollProgress,
}: MainMenuProps) {
  const secondaryLinks: Array<{ screen: AppScreen; label: string; meta?: string; number: string }> = [
    { screen: 'world-map', label: 'World map', meta: 'England & Scotland', number: '01' },
    {
      screen: 'missions',
      label: 'Mission inbox',
      meta: incomingMissionCount > 0 ? `${incomingMissionCount} new` : 'Case files',
      number: '02',
    },
    { screen: 'player', label: 'Player profile', meta: 'Identity & saves', number: '03' },
    { screen: 'journal', label: 'Journal', meta: 'Field records', number: '04' },
    { screen: 'settings', label: 'Settings', meta: 'Graphics & controls', number: '05' },
    { screen: 'accessibility', label: 'Accessibility', meta: 'Display & motion', number: '06' },
    { screen: 'credits', label: 'Credits', meta: 'Project notes', number: '07' },
  ];

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    const range = Math.max(1, element.scrollHeight - element.clientHeight);
    const progress = Math.max(0, Math.min(1, element.scrollTop / range));
    element.style.setProperty('--menu-scroll-progress', progress.toFixed(4));
    onScrollProgress(progress);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const y = 1 - ((event.clientY - rect.top) / Math.max(1, rect.height)) * 2;
    event.currentTarget.style.setProperty('--menu-pointer-x', Math.max(-1, Math.min(1, x)).toFixed(3));
    event.currentTarget.style.setProperty('--menu-pointer-y', Math.max(-1, Math.min(1, y)).toFixed(3));
  };

  const handleMagneticMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left - rect.width / 2) / Math.max(1, rect.width / 2);
    const y = (event.clientY - rect.top - rect.height / 2) / Math.max(1, rect.height / 2);
    event.currentTarget.style.setProperty('--magnet-x', `${x * 7}px`);
    event.currentTarget.style.setProperty('--magnet-y', `${y * 5}px`);
  };

  const clearMagnet = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.style.setProperty('--magnet-x', '0px');
    event.currentTarget.style.setProperty('--magnet-y', '0px');
  };

  return (
    <div
      className="main-menu-shell fixed inset-0 z-30 overflow-y-auto atlas-scroll text-[#F1F0EB]"
      onScroll={handleScroll}
      onPointerMove={handlePointerMove}
    >
      <div aria-hidden="true" className="main-menu-vignette fixed inset-0 pointer-events-none" />

      <header className="main-menu-topbar sticky top-0 z-40 flex items-center justify-between px-6 sm:px-10 lg:px-14">
        <div className="flex items-center gap-3">
          <span className="menu-insignia" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.28em] text-[#E5E2DA]">
            {GAME_BRAND.displayName}
          </span>
          <span className="hidden sm:inline-block ml-2 h-px w-8 bg-white/20" />
          <span className="hidden sm:inline text-[9px] tracking-[0.2em] uppercase text-white/38">Field dossier 001</span>
        </div>
        <div className="hidden md:flex items-center gap-5 text-[9px] uppercase tracking-[0.2em] text-white/48">
          <span>England</span>
          <span className="h-1 w-1 rounded-full bg-[#C6A667]" />
          <span>Scotland</span>
          <span className="ml-3 border-l border-white/15 pl-5 tabular-nums">51°30′N / 0°07′W</span>
        </div>
      </header>

      <main>
        <section className="menu-hero-section relative flex min-h-[calc(100svh-68px)] items-center px-6 sm:px-10 lg:px-14 xl:px-[8vw]">
          <div className="menu-copy-layer relative z-10 w-full max-w-[650px] pb-16 pt-14 sm:pt-10">
            <div className="menu-eyebrow flex items-center gap-3 text-[9px] sm:text-[10px] uppercase tracking-[0.26em] text-white/48">
              <span className="inline-block h-px w-7 bg-[#C6A667]" />
              <span>Licensed universe not represented · Original prototype</span>
            </div>

            <h1 className="menu-title mt-8 sm:mt-10" aria-label="James Bond">
              <span className="menu-title-line">JAMES</span>
              <span className="menu-title-line menu-title-second">BOND<span className="menu-title-period">.</span></span>
            </h1>

            <div className="menu-title-rule mt-7 flex items-center gap-4">
              <span className="h-px w-16 bg-[#C6A667]/90" />
              <span className="text-[9px] uppercase tracking-[0.24em] text-white/36">The world is your cover</span>
            </div>

            <p className="mt-5 max-w-[39ch] text-[13px] sm:text-[14px] leading-[1.85] text-[#D1D0CA]/72">
              Move unseen through living streets, enter the places behind the map, and uncover the stories hidden in plain sight.
            </p>

            {!GAME_BRAND.licensedRightsConfirmed && (
              <p className="mt-3 max-w-[47ch] text-[9px] sm:text-[10px] leading-relaxed text-white/35" data-testid="licensing-gate-notice">
                {GAME_BRAND.prototypeNotice}
              </p>
            )}

            <div className="menu-primary-actions mt-8 flex flex-col sm:flex-row gap-2.5 sm:gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onNewGame}
                onPointerMove={handleMagneticMove}
                onPointerLeave={clearMagnet}
                className="menu-magnetic-button menu-primary-button group flex min-h-[54px] min-w-[205px] items-center justify-between gap-8 px-5 sm:px-6 text-left text-[11px] font-semibold uppercase tracking-[0.17em] cursor-pointer"
              >
                <span>New game</span>
                <span aria-hidden="true" className="menu-button-arrow text-lg font-light">↗</span>
              </button>
              <button
                type="button"
                onClick={onContinue}
                disabled={!latestSave}
                className={`menu-secondary-button flex min-h-[54px] min-w-[205px] items-center justify-between gap-6 px-5 sm:px-6 text-left text-[11px] font-medium uppercase tracking-[0.15em] border transition-all duration-300 ${
                  latestSave
                    ? 'border-white/22 text-white/85 hover:border-white/65 hover:bg-white/[0.045] cursor-pointer'
                    : 'border-white/10 text-white/30 cursor-not-allowed'
                }`}
              >
                <span>Continue</span>
                <span className="max-w-[135px] truncate text-[9px] normal-case tracking-normal text-white/42 tabular-nums">
                  {latestSave ? `${latestSave.label} · ${formatGameClock(latestSave.gameTimeMinutes)}` : 'No save yet'}
                </span>
              </button>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-[9px] uppercase tracking-[0.16em] text-white/34">
              <span>WASD move</span>
              <span>Mouse look</span>
              <span>Shift run</span>
              <span>E interact</span>
              <span>V camera</span>
              <span>Tab map</span>
            </div>
          </div>

          <div className="menu-stage-label absolute right-7 sm:right-10 lg:right-14 top-1/2 z-10 hidden md:flex -translate-y-1/2 flex-col items-end gap-2 text-right pointer-events-none">
            <span className="text-[9px] uppercase tracking-[0.24em] text-white/45">Field vehicle / GT-01</span>
            <span className="h-px w-14 bg-white/28" />
            <span className="text-[8px] uppercase tracking-[0.18em] text-white/28">PMREM studio reflections</span>
          </div>

          <div className="menu-scroll-cue absolute bottom-7 sm:bottom-9 right-6 sm:right-10 lg:right-14 flex items-center gap-3 text-[8px] uppercase tracking-[0.24em] text-white/44">
            <span>Scroll to disassemble</span>
            <span className="menu-scroll-line" aria-hidden="true" />
            <span className="menu-scroll-arrow" aria-hidden="true">↓</span>
          </div>
          <div className="menu-frame-index absolute bottom-8 left-6 sm:left-10 lg:left-14 hidden sm:flex items-center gap-3 text-[8px] uppercase tracking-[0.22em] text-white/30">
            <span>01</span><span className="h-px w-8 bg-white/20" /><span>Briefing</span>
          </div>
        </section>

        <section className="menu-dossier-section relative min-h-[88svh] px-6 sm:px-10 lg:px-14 xl:px-[8vw] py-20 sm:py-24">
          <div className="mx-auto max-w-[1380px]">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5 border-b border-white/14 pb-7">
              <div>
                <div className="menu-eyebrow flex items-center gap-3 text-[9px] uppercase tracking-[0.26em] text-white/42">
                  <span className="h-px w-7 bg-[#C6A667]" /> Field index / 07
                </div>
                <h2 className="mt-4 font-serif text-[clamp(2.5rem,5vw,5.25rem)] leading-[0.9] tracking-[-0.035em] text-[#E9E7E0]">
                  OPEN THE DOSSIER
                </h2>
              </div>
              <p className="max-w-[34ch] text-[11px] leading-relaxed text-white/43">
                Intelligence, locations and field records. Every route starts with a decision.
              </p>
            </div>

            <nav aria-label="Main menu" className="menu-index-grid mt-8 grid grid-cols-1 md:grid-cols-2">
              {secondaryLinks.map((item) => (
                <button
                  key={item.screen}
                  type="button"
                  onClick={() => onNavigate(item.screen)}
                  className="menu-index-item group flex items-center justify-between gap-6 border-b border-white/12 py-5 sm:py-6 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-5 sm:gap-7 min-w-0">
                    <span className="menu-index-number tabular-nums text-[10px] text-[#C6A667]/76">{item.number}</span>
                    <span className="min-w-0">
                      <span className="block text-[17px] sm:text-[19px] font-light tracking-[0.015em] text-white/82 group-hover:text-white transition-colors">
                        {item.label}
                      </span>
                      <span className="mt-1 block text-[9px] uppercase tracking-[0.16em] text-white/34">{item.meta}</span>
                    </span>
                  </span>
                  <span aria-hidden="true" className="menu-index-arrow shrink-0 text-xl text-white/35 transition-colors">↗</span>
                </button>
              ))}
            </nav>

            <footer className="mt-14 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[9px] uppercase tracking-[0.15em] text-white/34">
              <span>Prototype build · England & Scotland · 3D world in development</span>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="text-white/48 hover:text-white underline underline-offset-4 decoration-white/25 transition-colors"
              >
                © OpenStreetMap contributors
              </a>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}
