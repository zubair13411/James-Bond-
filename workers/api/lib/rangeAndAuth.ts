/**
 * Project Atlas Phase 02 — Pure Worker Helpers (Byte-Range, R2 Keys, Auth, Saves)
 *
 * Uses only Web Standard APIs (Web Crypto, URL, Headers) so it executes
 * identically inside Cloudflare Workers and Node 22 unit tests.
 */

export type ParsedByteRange =
  | { kind: 'full' }
  | { kind: 'partial'; start: number; end: number; length: number }
  | { kind: 'invalid' };

/**
 * Parses a single-range HTTP `Range: bytes=...` header strictly per RFC 9110.
 * Multi-range requests return `invalid` (or callers can ignore and return 200).
 */
export function parseByteRange(rangeHeader: string | null, totalSize: number): ParsedByteRange {
  if (!rangeHeader) return { kind: 'full' };
  if (!Number.isInteger(totalSize) || totalSize <= 0) return { kind: 'invalid' };

  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'invalid' };

  const spec = trimmed.slice(6).trim();
  if (!spec || spec.includes(',')) return { kind: 'invalid' };

  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) return { kind: 'invalid' };

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  if (startStr === '' && endStr === '') return { kind: 'invalid' };

  // Suffix range: bytes=-N (last N bytes)
  if (startStr === '') {
    if (!/^\d+$/.test(endStr)) return { kind: 'invalid' };
    const suffix = Number(endStr);
    if (suffix <= 0) return { kind: 'invalid' };
    const start = Math.max(0, totalSize - suffix);
    const end = totalSize - 1;
    return { kind: 'partial', start, end, length: end - start + 1 };
  }

  if (!/^\d+$/.test(startStr)) return { kind: 'invalid' };
  const start = Number(startStr);
  if (start >= totalSize || start < 0) return { kind: 'invalid' };

  // Open-ended range: bytes=N-
  if (endStr === '') {
    const end = totalSize - 1;
    return { kind: 'partial', start, end, length: end - start + 1 };
  }

  if (!/^\d+$/.test(endStr)) return { kind: 'invalid' };
  const rawEnd = Number(endStr);
  if (rawEnd < start) return { kind: 'invalid' };
  const end = Math.min(rawEnd, totalSize - 1);
  return { kind: 'partial', start, end, length: end - start + 1 };
}

/**
 * RFC 9110 If-Range check: returns true if Range should still be honored.
 */
export function shouldHonorIfRange(ifRangeHeader: string | null, currentEtag: string | null): boolean {
  if (!ifRangeHeader) return true;
  if (!currentEtag) return false;
  const normalizedHeader = ifRangeHeader.trim().replace(/^W\//, '');
  const normalizedEtag = currentEtag.trim().replace(/^W\//, '');
  return normalizedHeader === normalizedEtag;
}

/**
 * Validates and confines an R2 object path segment against traversal, backslashes,
 * control characters, and disallowed file extensions.
 */
export function sanitizeR2Key(rawPath: string, allowedExtensions: string[]): string | null {
  if (!rawPath || rawPath.length > 256) return null;
  if (rawPath.startsWith('/') || rawPath.includes('\\') || rawPath.includes('\0')) return null;
  if (rawPath.includes('..') || rawPath.includes('//')) return null;
  if (!/^[a-zA-Z0-9._\-/]+$/.test(rawPath)) return null;

  const lower = rawPath.toLowerCase();
  const hasAllowedExt = allowedExtensions.some((ext) => lower.endsWith(ext.toLowerCase()));
  if (!hasAllowedExt) return null;

  return rawPath;
}

export function inferAssetContentType(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.pmtiles')) return 'application/vnd.pmtiles';
  if (lower.endsWith('.json')) return 'application/json; charset=utf-8';
  if (lower.endsWith('.geojson')) return 'application/geo+json; charset=utf-8';
  if (lower.endsWith('.glb')) return 'model/gltf-binary';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  return 'application/octet-stream';
}

export function buildCorsHeaders(
  requestOrigin: string | null,
  requestHost: string | null,
  configuredOrigins: string[],
  allowCredentials: boolean
): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Range, If-Range, X-Requested-With',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, Content-Length, ETag, Cache-Control',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };

  if (!allowCredentials) {
    headers['Access-Control-Allow-Origin'] = requestOrigin ?? '*';
    return headers;
  }

  // Never emit wildcard CORS on authenticated endpoints
  if (requestOrigin) {
    let originHost = '';
    try {
      originHost = new URL(requestOrigin).host;
    } catch {
      originHost = '';
    }
    const isSameHost = Boolean(requestHost && originHost && originHost === requestHost);
    const isAllowlisted = configuredOrigins.includes(requestOrigin);
    if (isSameHost || isAllowlisted) {
      headers['Access-Control-Allow-Origin'] = requestOrigin;
      headers['Access-Control-Allow-Credentials'] = 'true';
    }
  }
  return headers;
}

export async function sha256HexWeb(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateOpaqueToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const SESSION_COOKIE_NAME = 'atlas_guest_session';

export function buildSessionCookie(token: string, maxAgeSeconds = 60 * 60 * 24 * 30): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/api; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/api; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`;
}

export function parseSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      try {
        return value ? decodeURIComponent(value) : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractAuthToken(request: Request): { token: string | null; source: 'bearer' | 'cookie' | 'none' } {
  const auth = request.headers.get('Authorization');
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token.length >= 16 && token.length <= 256) {
      return { token, source: 'bearer' };
    }
  }
  const cookieToken = parseSessionCookie(request.headers.get('Cookie'));
  if (cookieToken && cookieToken.length >= 16 && cookieToken.length <= 256) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: 'none' };
}

export function verifyCookieMutationCsrf(request: Request, configuredOrigins: string[]): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (request.headers.get('X-Requested-With')) return true;
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  if (configuredOrigins.includes(origin)) return true;
  const expectedHost = request.headers.get('X-Forwarded-Host') ?? request.headers.get('Host') ?? new URL(request.url).host;
  try {
    return new URL(origin).host === expectedHost;
  } catch {
    return false;
  }
}

export const MAX_SAVE_PAYLOAD_BYTES = 128 * 1024; // 128 KB max save payload

export interface ValidatedSaveInput {
  slotNumber: number;
  label: string;
  regionId: 'england' | 'scotland';
  chunkId: string;
  expectedVersion: number | null;
  schemaVersion: string;
  payloadJson: string;
  payloadBytes: number;
}

export function validateSavePayload(raw: unknown): { ok: true; value: ValidatedSaveInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'INVALID_JSON_BODY' };
  }
  const obj = raw as Record<string, unknown>;

  const slotNumber = obj.slotNumber;
  if (typeof slotNumber !== 'number' || !Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 5) {
    return { ok: false, error: 'INVALID_SLOT_NUMBER' };
  }

  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 80) : '';
  if (!label) {
    return { ok: false, error: 'INVALID_LABEL' };
  }

  const regionId = obj.regionId;
  if (regionId !== 'england' && regionId !== 'scotland') {
    return { ok: false, error: 'INVALID_REGION_ID' };
  }

  const chunkId = obj.chunkId;
  if (typeof chunkId !== 'string' || !/^[a-z0-9\-_]{3,80}$/.test(chunkId)) {
    return { ok: false, error: 'INVALID_CHUNK_ID' };
  }

  const position = obj.position as Record<string, unknown> | undefined;
  if (
    !position ||
    typeof position.x !== 'number' ||
    typeof position.y !== 'number' ||
    typeof position.z !== 'number' ||
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !Number.isFinite(position.z) ||
    Math.abs(position.x) > 10000 ||
    Math.abs(position.y) > 5000 ||
    Math.abs(position.z) > 10000
  ) {
    return { ok: false, error: 'INVALID_COORDINATES' };
  }

  const expectedVersion =
    obj.expectedVersion === undefined || obj.expectedVersion === null
      ? null
      : typeof obj.expectedVersion === 'number' && Number.isInteger(obj.expectedVersion) && obj.expectedVersion >= 0
        ? obj.expectedVersion
        : -1;
  if (expectedVersion === -1) {
    return { ok: false, error: 'INVALID_EXPECTED_VERSION' };
  }

  const schemaVersion = typeof obj.schemaVersion === 'string' && obj.schemaVersion.length <= 16 ? obj.schemaVersion : '2.0.0';
  const payloadObj = obj.payload && typeof obj.payload === 'object' ? obj.payload : obj;
  const payloadJson = JSON.stringify(payloadObj);
  const payloadBytes = new TextEncoder().encode(payloadJson).byteLength;

  if (payloadBytes > MAX_SAVE_PAYLOAD_BYTES) {
    return { ok: false, error: 'PAYLOAD_TOO_LARGE' };
  }

  return {
    ok: true,
    value: {
      slotNumber,
      label,
      regionId,
      chunkId,
      expectedVersion,
      schemaVersion,
      payloadJson,
      payloadBytes,
    },
  };
}
