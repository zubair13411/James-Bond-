import { X } from 'lucide-react';
import { WORLD_MANIFEST } from '../../geospatial/worldRegistry';
import { GAME_BRAND } from '../../shared/constants/brand';

interface CreditsPanelProps {
  onClose: () => void;
}

export function CreditsPanel({ onClose }: CreditsPanelProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${GAME_BRAND.displayName} Credits and Licences`}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08090B]/88 p-4 sm:p-8"
    >
      <div className="w-full max-w-[680px] max-h-[90vh] bg-[#101216] border border-[#F1ECE2]/14 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#F1ECE2]/12">
          <div>
            <div className="text-[11px] tracking-[0.22em] text-[#C6A667] uppercase">{GAME_BRAND.displayName}</div>
            <h2 className="text-3xl font-semibold text-[#F1ECE2]" style={{ fontFamily: 'var(--font-display)' }}>
              Credits &amp; Licences
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close credits"
            className="flex items-center justify-center w-9 h-9 border border-[#F1ECE2]/18 text-[#CFC7B8] hover:text-[#F1ECE2] hover:border-[#C6A667] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto atlas-scroll p-6 sm:p-8 flex flex-col gap-6 text-sm text-[#CFC7B8] leading-relaxed">
          <section>
            <h3 className="text-xs font-medium text-[#C6A667] mb-1.5">Geographic Data Attribution</h3>
            <p className="text-[#F1ECE2] font-medium">© OpenStreetMap contributors</p>
            <p className="mt-1 text-xs text-[#8F8A7F]">
              Licensed under the Open Database License (ODbL 1.0).{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="text-[#DFC389] underline underline-offset-2"
              >
                openstreetmap.org/copyright
              </a>
            </p>
          </section>

          <section className="border-t border-[#F1ECE2]/12 pt-5">
            <h3 className="text-xs font-medium text-[#C6A667] mb-2">Verified Regional Sources</h3>
            <div className="flex flex-col gap-2 text-xs">
              <div>
                <span className="text-[#F1ECE2]">England Extract:</span>{' '}
                {WORLD_MANIFEST.regionalSources.england.geofabrikUrl} (verified remotely, 2026-12-26)
              </div>
              <div>
                <span className="text-[#F1ECE2]">Scotland Extract:</span>{' '}
                {WORLD_MANIFEST.regionalSources.scotland.geofabrikUrl} (verified remotely, 2026-12-26)
              </div>
            </div>
          </section>

          <section className="border-t border-[#F1ECE2]/12 pt-5">
            <h3 className="text-xs font-medium text-[#C6A667] mb-1.5">Engine &amp; Cloud Architecture</h3>
            <p className="text-xs text-[#8F8A7F]">
              Map visualization powered by MapLibre GL JS and PMTiles. Real-time 3D rendering powered by Three.js
              with procedural Web Audio API soundscapes and procedural CanvasTexture materials. Cloud architecture
              targets Cloudflare Workers, Workers Static Assets, D1, and R2 exclusively. No Firebase, Supabase, or
              alternative backend services are included.
            </p>
          </section>

          <section className="border-t border-[#F1ECE2]/12 pt-5 text-xs text-[#8F8A7F]">
            <div className="text-[#DFC389] font-medium mb-1">
              Release Licensing Gate: LICENSED_FRANCHISE_RIGHTS_CONFIRMED={String(GAME_BRAND.licensedRightsConfirmed)}
            </div>
            All interior layouts, missions, NPC names, wordmark graphics, and dialogue are original non-franchise
            placeholders created for private development prototype validation. Public distribution using protected
            franchise titles or materials requires formal rights authorization.
          </section>
        </div>
      </div>
    </div>
  );
}
