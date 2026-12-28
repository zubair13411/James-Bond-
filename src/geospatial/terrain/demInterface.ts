/**
 * Project Atlas Phase 02 — Future Digital Elevation Model (DEM) Contract
 *
 * Defines the provider interface for OS Terrain 50 / Copernicus GLO-30 /
 * Mapzen Terrarium elevation tiles stored on Cloudflare R2.
 *
 * Honesty note: No real DEM raster tiles are bundled or imported yet.
 * Callers MUST check `available === true` before treating elevations as real.
 */

export interface DemTileMetadata {
  provider: string;
  licence: string;
  resolutionMeters: number;
  datum: 'WGS84' | 'OSDN' | 'EGM96';
  zoomRange: [number, number];
  r2Prefix: string;
  version: string;
}

export interface DemElevationSample {
  lat: number;
  lon: number;
  elevationMeters: number;
  source: string;
  isEstimated: boolean;
}

export interface DemElevationProvider {
  readonly available: boolean;
  readonly metadata: DemTileMetadata | null;
  sampleElevation(lat: number, lon: number): Promise<DemElevationSample | null>;
}

/**
 * Default flat-plane stub used until real England & Scotland DEM tiles are
 * imported and published to Cloudflare R2.
 */
export class UnavailableDemProvider implements DemElevationProvider {
  readonly available = false;
  readonly metadata = null;

  async sampleElevation(_lat: number, _lon: number): Promise<DemElevationSample | null> {
    return null;
  }
}

export const defaultDemProvider: DemElevationProvider = new UnavailableDemProvider();
