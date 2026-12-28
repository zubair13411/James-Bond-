/**
 * Central Brand & Licensing Gate Configuration — Single Source of Truth
 *
 * Player-facing branding uses "JAMES BOND" as requested for the private
 * development prototype. Internal engineering identifiers (e.g., AtlasEngine,
 * ATLAS_DB, ATLAS_WORLD_BUCKET) remain intact to avoid risky churn.
 *
 * Licensing Gate:
 * Public release using franchise-specific names, logos, dialogue, likenesses,
 * or film content requires formal authorization. Keep
 * LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false until legal rights are granted.
 */

export const LICENSED_FRANCHISE_RIGHTS_CONFIRMED = false;

export const GAME_BRAND = {
  displayName: 'JAMES BOND',
  shortName: 'JAMES BOND',
  wordmarkLines: ['JAMES', 'BOND'] as const,
  developmentCodename: 'atlas-core',
  applicationDescription:
    'Private development prototype of a geographically grounded 3D open-world exploration game across England and Scotland using real OpenStreetMap geometry.',
  buildEnvironment: 'development',
  brandingVersion: '0.2.3',
  prototypeNotice:
    'Private development prototype · Original placeholder missions & interiors · Not an officially licensed release',
  licensedRightsConfirmed: LICENSED_FRANCHISE_RIGHTS_CONFIRMED,
} as const;

export const DATA_MODE_LABELS = {
  sampleOsm: 'SAMPLE OSM MODE',
  localFullData: 'LOCAL FULL-DATA MODE',
  publishedWorld: 'PUBLISHED WORLD DATA',
  localCacheSave: 'LOCAL CACHE MODE',
  localCloudflareSave: 'LOCAL CLOUDFLARE MODE',
  remoteCloudflareSave: 'REMOTE CLOUDFLARE MODE',
} as const;
