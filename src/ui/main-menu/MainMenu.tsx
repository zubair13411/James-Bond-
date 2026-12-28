import type { AppScreen, SaveSlotPayload } from '../../shared/types/atlas';
import { GAME_BRAND } from '../../shared/constants/brand';
import { formatGameClock } from '../../game/state';

interface MainMenuProps {
  latestSave: SaveSlotPayload | null;
  incomingMissionCount: number;
  onNewGame: () => void;
  onContinue: () => void;
  onNavigate: (screen: AppScreen) => void;
}

const HERO_IMG = '/src/assets/images/atlas_london_twilight_1798408754253.jpg';

export function MainMenu({
  latestSave,
  incomingMissionCount,
  onNewGame,
  onContinue,
  onNavigate,
}: MainMenuProps) {
  const secondaryLinks: Array<{ screen: AppScreen; label: string; meta?: string }> = [
    { screen: 'world-map', label: 'World Map', meta: 'England & Scotland' },
    {
      screen: 'missions',
      label: 'Mission Inbox',
      meta: incomingMissionCount > 0 ? `${incomingMissionCount} new` : undefined,
    },
    { screen: 'player', label: 'Player Profile' },
    { screen: 'journal', label: 'Journal' },
    { screen: 'settings', label: 'Settings' },
    { screen: 'accessibility', label: 'Accessibility' },
    { screen: 'credits', label: 'Credits' },
  ];

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between bg-[#08090B] text-[#F1ECE2] overflow-y-auto atlas-scroll">
      {/* Cinematic Westminster key-art backdrop with seamless left-third negative-space scrim */}
      <img
        src={HERO_IMG}
        alt="Westminster Thames embankment at twilight"
        referrerPolicy="no-referrer"
        className="pointer-events-none fixed inset-0 h-full w-full object-cover object-center opacity-85"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(90deg, #08090B 0%, #08090B 28%, rgba(8,9,11,0.88) 40%, rgba(8,9,11,0.34) 68%, rgba(8,9,11,0.52) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(8,9,11,0.68) 0%, rgba(8,9,11,0) 22%, rgba(8,9,11,0) 76%, rgba(8,9,11,0.92) 100%)',
        }}
      />

      {/* Top quiet hairline identifier */}
      <div className="relative z-10 flex items-center justify-between px-6 sm:px-12 pt-8">
        <div className="flex items-center gap-3 text-xs tracking-[0.26em] text-[#CFC7B8] uppercase">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="2.5" y="2.5" width="19" height="19" stroke="#C6A667" strokeWidth="1.2" />
            <line x1="7" y1="12" x2="17" y2="12" stroke="#C6A667" strokeWidth="1.2" />
            <circle cx="12" cy="12" r="2" fill="#C6A667" />
          </svg>
          <span>{GAME_BRAND.displayName}</span>
        </div>
        <div className="text-xs text-[#CFC7B8] tabular-nums hidden sm:block">
          England &amp; Scotland · OpenStreetMap Prototype
        </div>
      </div>

      {/* Left-third editorial title lockup & menu column */}
      <main className="relative z-10 flex-1 flex items-center px-6 sm:px-12 py-8">
        <div className="w-full max-w-[380px]">
          <h1
            className="font-serif text-[clamp(3.2rem,6vw,4.9rem)] font-semibold leading-[0.94] tracking-[0.12em] text-[#F1ECE2] uppercase"
            style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
          >
            {GAME_BRAND.wordmarkLines[0]}
            <br />
            <span className="text-[#DFC389]">{GAME_BRAND.wordmarkLines[1]}</span>
          </h1>
          <div className="mt-4 h-px w-20 bg-[#C6A667]/75" />
          <p className="mt-4 text-sm leading-relaxed text-[#CFC7B8] max-w-[34ch]">
            Real-world England and Scotland street geometry, enterable procedural interiors, and living city sectors.
          </p>
          {!GAME_BRAND.licensedRightsConfirmed && (
            <p className="mt-2 text-[11px] leading-snug text-[#8F8A7F]" data-testid="licensing-gate-notice">
              {GAME_BRAND.prototypeNotice}
            </p>
          )}

          {/* Primary actions */}
          <div className="mt-8 flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onNewGame}
              className="group flex items-center justify-between w-full px-5 py-3.5 bg-[#C6A667] text-[#08090B] text-sm font-semibold tracking-wide transition-colors hover:bg-[#DFC389] cursor-pointer whitespace-nowrap"
            >
              <span>New Game</span>
              <span aria-hidden="true" className="text-xs transition-transform group-hover:translate-x-1">
                →
              </span>
            </button>

            <button
              type="button"
              onClick={onContinue}
              disabled={!latestSave}
              className={`flex items-center justify-between w-full px-5 py-3 text-sm font-medium border transition-colors whitespace-nowrap ${
                latestSave
                  ? 'border-[#F1ECE2]/28 bg-[#101216]/90 text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer'
                  : 'border-[#F1ECE2]/12 bg-[#101216]/55 text-[#8F8A7F] cursor-not-allowed'
              }`}
            >
              <span>Continue</span>
              <span className="text-xs text-[#CFC7B8] tabular-nums">
                {latestSave ? `${latestSave.label} · ${formatGameClock(latestSave.gameTimeMinutes)}` : 'No save yet'}
              </span>
            </button>
          </div>

          {/* Secondary editorial navigation */}
          <nav aria-label="Main menu" className="mt-7 border-t border-[#F1ECE2]/14 pt-4">
            <ul className="flex flex-col">
              {secondaryLinks.map((item) => (
                <li key={item.screen}>
                  <button
                    type="button"
                    onClick={() => onNavigate(item.screen)}
                    className="flex items-center justify-between w-full py-2 text-left text-sm text-[#CFC7B8] hover:text-[#F1ECE2] transition-colors cursor-pointer group"
                  >
                    <span className="group-hover:translate-x-1 transition-transform">{item.label}</span>
                    {item.meta && (
                      <span className="text-xs text-[#C6A667] whitespace-nowrap">{item.meta}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </main>

      {/* Bottom quiet attribution & control hint */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-6 sm:px-12 pb-6 pt-3 text-xs text-[#8F8A7F]">
        <span>WASD Move · Mouse Drag Look · Shift Run · E Interact · V Camera · Tab Map</span>
        <span>
          ©{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="text-[#CFC7B8] hover:text-[#DFC389] underline underline-offset-2"
          >
            OpenStreetMap contributors
          </a>
        </span>
      </footer>
    </div>
  );
}
