/**
 * Canonical WGS84 validation, pluggable CoordinateProjection interface, and
 * pure-TypeScript British National Grid (EPSG:27700 / OSGB36 Airy 1830) <-> WGS84
 * Transverse Mercator transformation with 7-parameter Helmert datum shift.
 *
 * Uses zero external dependencies so it runs identically in browsers,
 * Cloudflare Workers, Node scripts, and unit tests.
 */

export interface GeoBoundsWgs84 {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ProjectedPoint {
  x: number; // Easting (meters)
  y: number; // Northing (meters)
}

export interface CoordinateProjection {
  readonly epsgCode: string;
  readonly name: string;
  readonly supportedBounds?: GeoBoundsWgs84;
  forward(lat: number, lon: number): ProjectedPoint;
  inverse(easting: number, northing: number): { lat: number; lon: number };
}

export function isValidWgs84LatLon(lat: number, lon: number): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

export function isValidGeoBounds(bounds: GeoBoundsWgs84): boolean {
  return (
    isValidWgs84LatLon(bounds.south, bounds.west) &&
    isValidWgs84LatLon(bounds.north, bounds.east) &&
    bounds.south <= bounds.north &&
    bounds.west <= bounds.east
  );
}

export const GREAT_BRITAIN_BOUNDS: GeoBoundsWgs84 = {
  south: 49.75,
  west: -8.75,
  north: 61.0,
  east: 1.95,
};

export function isInsideGreatBritain(lat: number, lon: number): boolean {
  return (
    isValidWgs84LatLon(lat, lon) &&
    lat >= GREAT_BRITAIN_BOUNDS.south &&
    lat <= GREAT_BRITAIN_BOUNDS.north &&
    lon >= GREAT_BRITAIN_BOUNDS.west &&
    lon <= GREAT_BRITAIN_BOUNDS.east
  );
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Ellipsoid parameters
const WGS84 = { a: 6378137.0, b: 6356752.314245 };
const AIRY1830 = { a: 6377563.396, b: 6356256.909 };

// Helmert 7-parameter transform constants (WGS84 -> OSGB36)
const HELMERT_WGS84_TO_OSGB36 = {
  tx: -446.448,
  ty: 125.157,
  tz: -542.06,
  s: 20.4894 * 1e-6,
  rx: (-0.1502 / 3600) * DEG2RAD,
  ry: (-0.247 / 3600) * DEG2RAD,
  rz: (-0.8421 / 3600) * DEG2RAD,
};

// OSGB36 National Grid Transverse Mercator parameters
const BNG_F0 = 0.9996012717;
const BNG_LAT0 = 49 * DEG2RAD;
const BNG_LON0 = -2 * DEG2RAD;
const BNG_N0 = -100000.0;
const BNG_E0 = 400000.0;

function helmertTransform(
  latDeg: number,
  lonDeg: number,
  h: number,
  from: { a: number; b: number },
  to: { a: number; b: number },
  params: typeof HELMERT_WGS84_TO_OSGB36
): { lat: number; lon: number } {
  const phi = latDeg * DEG2RAD;
  const lam = lonDeg * DEG2RAD;
  const eSqFrom = 1 - (from.b * from.b) / (from.a * from.a);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const nu = from.a / Math.sqrt(1 - eSqFrom * sinPhi * sinPhi);

  const x1 = (nu + h) * cosPhi * Math.cos(lam);
  const y1 = (nu + h) * cosPhi * Math.sin(lam);
  const z1 = ((1 - eSqFrom) * nu + h) * sinPhi;

  const { tx, ty, tz, s, rx, ry, rz } = params;
  const x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1;
  const y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1;
  const z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1;

  const eSqTo = 1 - (to.b * to.b) / (to.a * to.a);
  const p = Math.hypot(x2, y2);
  let lat = Math.atan2(z2, p * (1 - eSqTo));
  for (let i = 0; i < 6; i++) {
    const sLat = Math.sin(lat);
    const v = to.a / Math.sqrt(1 - eSqTo * sLat * sLat);
    lat = Math.atan2(z2 + eSqTo * v * sLat, p);
  }
  const lon = Math.atan2(y2, x2);
  return { lat: lat * RAD2DEG, lon: lon * RAD2DEG };
}

function meridionalArc(phi: number, b: number, n: number): number {
  const dPhi = phi - BNG_LAT0;
  const sPhi = phi + BNG_LAT0;
  const n2 = n * n;
  const n3 = n2 * n;
  return (
    b *
    BNG_F0 *
    ((1 + n + (5 / 4) * n2 + (5 / 4) * n3) * dPhi -
      (3 * n + 3 * n2 + (21 / 8) * n3) * Math.sin(dPhi) * Math.cos(sPhi) +
      ((15 / 8) * n2 + (15 / 8) * n3) * Math.sin(2 * dPhi) * Math.cos(2 * sPhi) -
      (35 / 24) * n3 * Math.sin(3 * dPhi) * Math.cos(3 * sPhi))
  );
}

/**
 * Great Britain OSGB36 / British National Grid projection (EPSG:27700).
 * Accurate to sub-meter across mainland Great Britain relative to OS transformations.
 */
export const BRITISH_NATIONAL_GRID: CoordinateProjection = {
  epsgCode: 'EPSG:27700',
  name: 'OSGB36 / British National Grid',
  supportedBounds: GREAT_BRITAIN_BOUNDS,

  forward(latDeg: number, lonDeg: number): ProjectedPoint {
    if (!isValidWgs84LatLon(latDeg, lonDeg)) {
      throw new RangeError(`Invalid WGS84 coordinates: (${latDeg}, ${lonDeg})`);
    }
    const osgb = helmertTransform(latDeg, lonDeg, 0, WGS84, AIRY1830, HELMERT_WGS84_TO_OSGB36);
    const phi = osgb.lat * DEG2RAD;
    const lam = osgb.lon * DEG2RAD;
    const a = AIRY1830.a;
    const b = AIRY1830.b;
    const e2 = 1 - (b * b) / (a * a);
    const n = (a - b) / (a + b);

    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const tanPhi = Math.tan(phi);
    const nu = (a * BNG_F0) / Math.sqrt(1 - e2 * sinPhi * sinPhi);
    const rho = (a * BNG_F0 * (1 - e2)) / Math.pow(1 - e2 * sinPhi * sinPhi, 1.5);
    const eta2 = nu / rho - 1;
    const M = meridionalArc(phi, b, n);

    const I = M + BNG_N0;
    const II = (nu / 2) * sinPhi * cosPhi;
    const III = (nu / 24) * sinPhi * Math.pow(cosPhi, 3) * (5 - tanPhi * tanPhi + 9 * eta2);
    const IIIA =
      (nu / 720) *
      sinPhi *
      Math.pow(cosPhi, 5) *
      (61 - 58 * tanPhi * tanPhi + Math.pow(tanPhi, 4));
    const IV = nu * cosPhi;
    const V = (nu / 6) * Math.pow(cosPhi, 3) * (nu / rho - tanPhi * tanPhi);
    const VI =
      (nu / 120) *
      Math.pow(cosPhi, 5) *
      (5 - 18 * tanPhi * tanPhi + Math.pow(tanPhi, 4) + 14 * eta2 - 58 * tanPhi * tanPhi * eta2);

    const dLon = lam - BNG_LON0;
    const dLon2 = dLon * dLon;
    const dLon3 = dLon2 * dLon;
    const dLon4 = dLon3 * dLon;
    const dLon5 = dLon4 * dLon;
    const dLon6 = dLon5 * dLon;

    const northing = I + II * dLon2 + III * dLon4 + IIIA * dLon6;
    const easting = BNG_E0 + IV * dLon + V * dLon3 + VI * dLon5;
    return { x: easting, y: northing };
  },

  inverse(easting: number, northing: number): { lat: number; lon: number } {
    if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
      throw new RangeError(`Invalid BNG coordinates: (${easting}, ${northing})`);
    }
    const a = AIRY1830.a;
    const b = AIRY1830.b;
    const e2 = 1 - (b * b) / (a * a);
    const n = (a - b) / (a + b);

    let phi = BNG_LAT0;
    let M = 0;
    for (let i = 0; i < 12; i++) {
      phi = (northing - BNG_N0 - M) / (a * BNG_F0) + phi;
      M = meridionalArc(phi, b, n);
      if (Math.abs(northing - BNG_N0 - M) < 1e-5) break;
    }

    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const tanPhi = Math.tan(phi);
    const secPhi = 1 / cosPhi;
    const nu = (a * BNG_F0) / Math.sqrt(1 - e2 * sinPhi * sinPhi);
    const rho = (a * BNG_F0 * (1 - e2)) / Math.pow(1 - e2 * sinPhi * sinPhi, 1.5);
    const eta2 = nu / rho - 1;

    const VII = tanPhi / (2 * rho * nu);
    const VIII =
      (tanPhi / (24 * rho * Math.pow(nu, 3))) *
      (5 + 3 * tanPhi * tanPhi + eta2 - 9 * tanPhi * tanPhi * eta2);
    const IX =
      (tanPhi / (720 * rho * Math.pow(nu, 5))) *
      (61 + 90 * tanPhi * tanPhi + 45 * Math.pow(tanPhi, 4));
    const X = secPhi / nu;
    const XI = (secPhi / (6 * Math.pow(nu, 3))) * (nu / rho + 2 * tanPhi * tanPhi);
    const XII =
      (secPhi / (120 * Math.pow(nu, 5))) *
      (5 + 28 * tanPhi * tanPhi + 24 * Math.pow(tanPhi, 4));
    const XIIA =
      (secPhi / (5040 * Math.pow(nu, 7))) *
      (61 + 662 * tanPhi * tanPhi + 1320 * Math.pow(tanPhi, 4) + 720 * Math.pow(tanPhi, 6));

    const dE = easting - BNG_E0;
    const dE2 = dE * dE;
    const dE3 = dE2 * dE;
    const dE4 = dE3 * dE;
    const dE5 = dE4 * dE;
    const dE6 = dE5 * dE;
    const dE7 = dE6 * dE;

    const osgbLat = (phi - VII * dE2 + VIII * dE4 - IX * dE6) * RAD2DEG;
    const osgbLon = (BNG_LON0 + X * dE - XI * dE3 + XII * dE5 - XIIA * dE7) * RAD2DEG;

    const invParams = {
      tx: -HELMERT_WGS84_TO_OSGB36.tx,
      ty: -HELMERT_WGS84_TO_OSGB36.ty,
      tz: -HELMERT_WGS84_TO_OSGB36.tz,
      s: -HELMERT_WGS84_TO_OSGB36.s,
      rx: -HELMERT_WGS84_TO_OSGB36.rx,
      ry: -HELMERT_WGS84_TO_OSGB36.ry,
      rz: -HELMERT_WGS84_TO_OSGB36.rz,
    };
    const wgs = helmertTransform(osgbLat, osgbLon, 0, AIRY1830, WGS84, invParams);
    return { lat: wgs.lat, lon: wgs.lon };
  },
};

/**
 * Reusable local tangential / ellipsoidal WGS84 metric projection (EPSG:4326 tangent plane)
 * used outside Great Britain so we never apply EPSG:27700 to unrelated countries.
 */
export function createLocalTangentProjection(originLat: number, originLon: number): CoordinateProjection {
  if (!isValidWgs84LatLon(originLat, originLon)) {
    throw new RangeError(`Invalid tangent origin: (${originLat}, ${originLon})`);
  }
  const phi = originLat * DEG2RAD;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const e2 = 1 - (WGS84.b * WGS84.b) / (WGS84.a * WGS84.a);
  const mRadius = (WGS84.a * (1 - e2)) / Math.pow(1 - e2 * sinPhi * sinPhi, 1.5);
  const nRadius = WGS84.a / Math.sqrt(1 - e2 * sinPhi * sinPhi);
  const metersPerDegLat = (mRadius * Math.PI) / 180;
  const metersPerDegLon = (nRadius * cosPhi * Math.PI) / 180;

  return {
    epsgCode: 'LOCAL_WGS84_TANGENT',
    name: `WGS84 Ellipsoidal Tangent Plane (${originLat.toFixed(4)}, ${originLon.toFixed(4)})`,
    forward(lat: number, lon: number): ProjectedPoint {
      return {
        x: (lon - originLon) * metersPerDegLon,
        y: (lat - originLat) * metersPerDegLat,
      };
    },
    inverse(easting: number, northing: number): { lat: number; lon: number } {
      return {
        lat: originLat + northing / metersPerDegLat,
        lon: originLon + easting / Math.max(1e-6, metersPerDegLon),
      };
    },
  };
}

/**
 * Selects the appropriate projection for the given coordinate origin:
 * British National Grid (EPSG:27700) for Great Britain, ellipsoidal tangent plane elsewhere.
 */
export function selectProjectionForLocation(lat: number, lon: number): CoordinateProjection {
  if (isInsideGreatBritain(lat, lon)) {
    return BRITISH_NATIONAL_GRID;
  }
  return createLocalTangentProjection(lat, lon);
}

/**
 * Converts a WGS84 point into local Three.js floating-origin metric coordinates
 * (+X = East, -Z = North) using the appropriate regional projection.
 */
export function projectToLocalMeters(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number,
  projection: CoordinateProjection = selectProjectionForLocation(originLat, originLon)
): { x: number; z: number } {
  const o = projection.forward(originLat, originLon);
  const p = projection.forward(lat, lon);
  return {
    x: p.x - o.x,
    z: -(p.y - o.y),
  };
}

/**
 * Converts local Three.js floating-origin coordinates back to WGS84 lat/lon
 * using the inverse of the selected regional projection.
 */
export function unprojectFromLocalMeters(
  x: number,
  z: number,
  originLat: number,
  originLon: number,
  projection: CoordinateProjection = selectProjectionForLocation(originLat, originLon)
): { lat: number; lon: number } {
  const o = projection.forward(originLat, originLon);
  const wgs = projection.inverse(o.x + x, o.y - z);
  return {
    lat: Number(wgs.lat.toFixed(6)),
    lon: Number(wgs.lon.toFixed(6)),
  };
}
