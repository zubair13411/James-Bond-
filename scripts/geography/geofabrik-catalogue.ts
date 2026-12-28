/**
 * Project Atlas Phase 02.2 — Dynamic Geofabrik Regional Catalogue Parser
 *
 * Parses the official Geofabrik England and Scotland HTML catalogues dynamically
 * so regional extract lists, sizes, timestamps, and Shortbread packages never
 * rely on outdated hard-coded snapshots.
 *
 * Security: Strictly restricts discovered download URLs to HTTPS on
 * `download.geofabrik.de`.
 */

import fs from 'node:fs';
import path from 'node:path';

export interface RegionalExtractEntry {
  slug: string;
  name: string;
  downloadUrl: string;
  md5Url: string;
  reportedSizeText: string;
  reportedSizeBytesApprox: number | null;
  lastModified: string | null;
  sha256: string | null;
  status: 'pending' | 'downloading' | 'processing' | 'completed' | 'failed' | 'skipped-valid';
}

export interface ShortbreadPackageEntry {
  regionId: 'england' | 'scotland';
  url: string;
  format: 'mbtiles' | 'tar-gz' | 'tile-directory' | 'unknown';
  reportedSizeText: string;
  lastModified: string | null;
  experimental: boolean;
  md5Url: string | null;
  usage: 'maplibre-visual-only';
  note: string;
}

export interface EnglandRegionalCatalogue {
  sourcePageUrl: string;
  fetchedAt: string;
  regionCount: number;
  regions: RegionalExtractEntry[];
  shortbread: ShortbreadPackageEntry | null;
  coverageNote: string;
}

export interface ScotlandSourceCatalogue {
  sourcePageUrl: string;
  fetchedAt: string;
  authoritativePbf: {
    url: string;
    md5Url: string;
    reportedSizeText: string;
    lastModified: string | null;
    fileSizeBytes: number | null;
  };
  shortbread: ShortbreadPackageEntry | null;
  bboxJobPlan: Array<{ jobId: string; label: string; bbox: string }>;
}

const ALLOWED_HOST = 'download.geofabrik.de';

export function isAllowedGeofabrikUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && u.hostname === ALLOWED_HOST;
  } catch {
    return false;
  }
}

export function parseSizeTextToBytes(sizeText: string): number | null {
  const cleaned = sizeText.replace(/&nbsp;/gi, ' ').trim();
  const m = cleaned.match(/^(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)$/i);
  if (!m) return null;
  const val = Number(m[1]);
  const unit = m[2].toUpperCase();
  if (!Number.isFinite(val)) return null;
  switch (unit) {
    case 'B':
      return Math.round(val);
    case 'KB':
      return Math.round(val * 1024);
    case 'MB':
      return Math.round(val * 1024 * 1024);
    case 'GB':
      return Math.round(val * 1024 * 1024 * 1024);
    default:
      return null;
  }
}

function slugToDisplayName(slug: string): string {
  return slug
    .split('-')
    .map((part) => (part === 'and' || part === 'of' || part === 'with' ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ');
}

function parseShortbreadFromHtml(html: string, regionId: 'england' | 'scotland'): ShortbreadPackageEntry | null {
  const re = new RegExp(
    `href="(?:https://download\\.geofabrik\\.de/europe/united-kingdom/${regionId}/)?(${regionId}-shortbread-[^"]+)"`,
    'gi'
  );
  const fullRe = new RegExp(
    `href="(https://download\\.geofabrik\\.de/europe/united-kingdom/${regionId}/${regionId}-shortbread-[^"]+)"`,
    'gi'
  );

  const candidates: Array<{ url: string; index: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = fullRe.exec(html)) !== null) {
    if (isAllowedGeofabrikUrl(match[1])) {
      candidates.push({ url: match[1], index: match.index });
    }
  }
  while ((match = re.exec(html)) !== null) {
    const absUrl = `https://download.geofabrik.de/europe/united-kingdom/${regionId}/${match[1]}`;
    if (isAllowedGeofabrikUrl(absUrl)) {
      candidates.push({ url: absUrl, index: match.index });
    }
  }

  if (candidates.length === 0) return null;

  let chosenUrl = candidates[0].url;
  let reportedSizeText = 'unknown';
  let lastModified: string | null = null;
  let experimental = false;

  for (const cand of candidates) {
    const context = html.slice(Math.max(0, cand.index - 250), cand.index + 250);
    if (/experimental/i.test(context)) experimental = true;

    const rowIdx = html.lastIndexOf('<tr', cand.index);
    const rowEnd = html.indexOf('</tr>', cand.index);
    const rowHtml = rowIdx !== -1 && rowEnd !== -1 && rowEnd - rowIdx < 4000 ? html.slice(rowIdx, rowEnd) : '';

    const sizeMatch = rowHtml.match(/(\d+(?:\.\d+)?)(?:&nbsp;|\s)*(B|KB|MB|GB)/i);
    const dtMatch = rowHtml.match(/datetime="([^"]+)"/i);

    if (sizeMatch || dtMatch) {
      chosenUrl = cand.url;
      if (sizeMatch) reportedSizeText = `${sizeMatch[1]} ${sizeMatch[2].toUpperCase()}`;
      if (dtMatch) lastModified = dtMatch[1];
      if (/experimental/i.test(rowHtml)) experimental = true;
      break;
    }
  }

  // Fallback: inspect each individual <tr>...</tr> block containing the filename
  if (reportedSizeText === 'unknown') {
    const fileName = chosenUrl.split('/').pop() ?? '';
    if (fileName) {
      const trLoop = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let trMatch: RegExpExecArray | null;
      while ((trMatch = trLoop.exec(html)) !== null) {
        if (!trMatch[1].toLowerCase().includes(fileName.toLowerCase())) continue;
        const sizeMatch = trMatch[1].match(/(\d+(?:\.\d+)?)(?:&nbsp;|\s)*(B|KB|MB|GB)/i);
        const dtMatch = trMatch[1].match(/datetime="([^"]+)"/i);
        if (sizeMatch) reportedSizeText = `${sizeMatch[1]} ${sizeMatch[2].toUpperCase()}`;
        if (dtMatch) lastModified = dtMatch[1];
        if (/experimental/i.test(trMatch[1])) experimental = true;
        if (sizeMatch || dtMatch) break;
      }
    }
  }

  const format: ShortbreadPackageEntry['format'] = chosenUrl.endsWith('.mbtiles')
    ? 'mbtiles'
    : chosenUrl.endsWith('.tar.gz')
      ? 'tar-gz'
      : 'unknown';

  return {
    regionId,
    url: chosenUrl,
    format,
    reportedSizeText,
    lastModified,
    experimental,
    md5Url: null,
    usage: 'maplibre-visual-only',
    note: 'Experimental Geofabrik Shortbread vector tiles for MapLibre visualization ONLY; not a replacement for canonical OSM gameplay records.',
  };
}

/**
 * Parses the official Geofabrik England HTML page (`#subregions` table) into a
 * sorted regional extract manifest. Rejects any non-Geofabrik URLs.
 */
export function parseEnglandCatalogueHtml(
  html: string,
  sourcePageUrl = 'https://download.geofabrik.de/europe/united-kingdom/england.html'
): EnglandRegionalCatalogue {
  const tableMatch =
    html.match(/<table[^>]*id="subregions"[^>]*>([\s\S]*?)<\/table>/i) ??
    html.match(/Sub\s+Regions[\s\S]*?(<table[\s\S]*?<\/table>)/i);

  const tableHtml = tableMatch ? tableMatch[1] : html;
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const seen = new Set<string>();
  const regions: RegionalExtractEntry[] = [];

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
    const row = rowMatch[1];
    const pbfMatch = row.match(
      /href="(?:https:\/\/download\.geofabrik\.de\/europe\/united-kingdom\/)?(england\/([a-z0-9-]+)\/\2-latest\.osm\.pbf)"/i
    );
    if (!pbfMatch) continue;
    const relPath = pbfMatch[1];
    const slug = pbfMatch[2].toLowerCase();
    if (seen.has(slug)) continue;

    const downloadUrl = `https://download.geofabrik.de/europe/united-kingdom/${relPath}`;
    if (!isAllowedGeofabrikUrl(downloadUrl)) continue;
    seen.add(slug);

    const md5Url = `${downloadUrl}.md5`;
    const sizeMatch = row.match(/(\d+(?:\.\d+)?)(?:&nbsp;|\s)*(B|KB|MB|GB)/i);
    const reportedSizeText = sizeMatch ? `${sizeMatch[1]} ${sizeMatch[2].toUpperCase()}` : 'unknown';

    const nameMatch = row.match(/<a[^>]+>([^<]+)<\/a>/i);
    const rawName = nameMatch ? nameMatch[1].replace(/&amp;/g, '&').trim() : '';
    const name = rawName && !rawName.endsWith('.pbf') ? rawName : slugToDisplayName(slug);

    const dtMatch = row.match(/datetime="([^"]+)"/i);

    regions.push({
      slug,
      name,
      downloadUrl,
      md5Url,
      reportedSizeText,
      reportedSizeBytesApprox: parseSizeTextToBytes(reportedSizeText),
      lastModified: dtMatch ? dtMatch[1] : null,
      sha256: null,
      status: 'pending',
    });
  }

  regions.sort((a, b) => a.slug.localeCompare(b.slug));

  return {
    sourcePageUrl,
    fetchedAt: new Date().toISOString(),
    regionCount: regions.length,
    regions,
    shortbread: parseShortbreadFromHtml(html, 'england'),
    coverageNote:
      'Geofabrik sub-region extracts are county/ceremonial-style cuts and must be validated against the official England boundary for gaps and deduplicated by osmId across borders.',
  };
}

export interface CoverageBoundaryCheckResult {
  regionId: 'england' | 'scotland';
  targetBounds: { south: number; west: number; north: number; east: number };
  totalExpectedRegions: number;
  completedRegions: number;
  missingRegions: string[];
  failedRegions: string[];
  overlapRiskPairs: Array<[string, string]>;
  complete: boolean;
  status: 'COMPLETE' | 'PARTIAL_COVERAGE' | 'EMPTY';
}

/**
 * Validates that every required regional extract is completed before claiming
 * country-level coverage. Flags missing/failed regions honestly and reports
 * any declared bounding-box overlap pairs requiring osmId deduplication.
 */
export function validateCountryCoverage(
  regionId: 'england' | 'scotland',
  targetBounds: { south: number; west: number; north: number; east: number },
  expectedSlugs: string[],
  completedSlugs: string[],
  failedSlugs: string[],
  regionBounds?: Record<string, { south: number; west: number; north: number; east: number }>
): CoverageBoundaryCheckResult {
  const completedSet = new Set(completedSlugs);
  const failedSet = new Set(failedSlugs);
  const missingRegions = expectedSlugs.filter((s) => !completedSet.has(s));
  const failedRegions = expectedSlugs.filter((s) => failedSet.has(s));

  const overlapRiskPairs: Array<[string, string]> = [];
  if (regionBounds) {
    const keys = Object.keys(regionBounds).sort();
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const a = regionBounds[keys[i]];
        const b = regionBounds[keys[j]];
        const overlaps = !(a.east < b.west || b.east < a.west || a.north < b.south || b.north < a.south);
        if (overlaps) overlapRiskPairs.push([keys[i], keys[j]]);
      }
    }
  }

  const complete = expectedSlugs.length > 0 && missingRegions.length === 0 && failedRegions.length === 0;
  const status: CoverageBoundaryCheckResult['status'] =
    completedSet.size === 0 ? 'EMPTY' : complete ? 'COMPLETE' : 'PARTIAL_COVERAGE';

  return {
    regionId,
    targetBounds,
    totalExpectedRegions: expectedSlugs.length,
    completedRegions: expectedSlugs.filter((s) => completedSet.has(s)).length,
    missingRegions,
    failedRegions,
    overlapRiskPairs,
    complete,
    status,
  };
}

/**
 * Deterministic sequential bounding-box bands for Scotland so the 317 MB PBF
 * can be processed in low-RAM jobs with `--strategy=complete_ways` and full
 * osmId deduplication across band boundaries.
 */
export const SCOTLAND_SEQUENTIAL_BBOX_PLAN: ScotlandSourceCatalogue['bboxJobPlan'] = [
  { jobId: 'scotland-01-borders', label: 'Scottish Borders & Dumfries', bbox: '-5.50,54.60,-1.80,55.80' },
  { jobId: 'scotland-02-central-belt', label: 'Glasgow, Edinburgh & Central Belt', bbox: '-5.50,55.75,-2.10,56.35' },
  { jobId: 'scotland-03-tayside-aberdeen', label: 'Fife, Dundee & Aberdeenshire', bbox: '-4.20,56.30,-1.40,57.80' },
  { jobId: 'scotland-04-highlands-west', label: 'West Highlands & Inner Hebrides', bbox: '-8.70,55.50,-4.15,57.80' },
  { jobId: 'scotland-05-north-islands', label: 'Inverness, North Highlands, Orkney & Shetland', bbox: '-8.70,57.40,-0.65,60.95' },
];

async function runCli() {
  const args = process.argv.slice(2);
  const shouldWrite = args.includes('--write');

  const engUrl = 'https://download.geofabrik.de/europe/united-kingdom/england.html';
  const scoUrl = 'https://download.geofabrik.de/europe/united-kingdom/scotland.html';
  const [engRes, scoRes] = await Promise.all([fetch(engUrl), fetch(scoUrl)]);
  if (!engRes.ok || !scoRes.ok) {
    throw new Error(`Geofabrik catalogue fetch failed: eng=${engRes.status} sco=${scoRes.status}`);
  }
  const [engHtml, scoHtml] = await Promise.all([engRes.text(), scoRes.text()]);

  const englandCat = parseEnglandCatalogueHtml(engHtml, engUrl);

  const scoPbfUrl = 'https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-latest.osm.pbf';
  let scoBytes: number | null = null;
  let scoLastMod: string | null = null;
  try {
    const head = await fetch(scoPbfUrl, { method: 'HEAD', redirect: 'follow' });
    if (head.ok) {
      scoBytes = Number(head.headers.get('content-length') ?? 0) || null;
      scoLastMod = head.headers.get('last-modified');
    }
  } catch {
    // HEAD optional
  }

  const scotlandCat: ScotlandSourceCatalogue = {
    sourcePageUrl: scoUrl,
    fetchedAt: new Date().toISOString(),
    authoritativePbf: {
      url: scoPbfUrl,
      md5Url: `${scoPbfUrl}.md5`,
      reportedSizeText: scoBytes ? `${(scoBytes / (1024 * 1024)).toFixed(1)} MiB` : 'unknown',
      lastModified: scoLastMod,
      fileSizeBytes: scoBytes,
    },
    shortbread: parseShortbreadFromHtml(scoHtml, 'scotland'),
    bboxJobPlan: SCOTLAND_SEQUENTIAL_BBOX_PLAN,
  };

  if (shouldWrite) {
    const engDir = path.resolve(process.cwd(), 'processing/england/manifests');
    const scoDir = path.resolve(process.cwd(), 'processing/scotland/manifests');
    fs.mkdirSync(engDir, { recursive: true });
    fs.mkdirSync(scoDir, { recursive: true });
    fs.writeFileSync(path.join(engDir, 'regional_catalogue.json'), JSON.stringify(englandCat, null, 2));
    fs.writeFileSync(path.join(scoDir, 'source_catalogue.json'), JSON.stringify(scotlandCat, null, 2));
  }

  console.log(
    JSON.stringify(
      {
        englandRegionsDiscovered: englandCat.regionCount,
        englandSmallest: [...englandCat.regions]
          .filter((r) => r.reportedSizeBytesApprox !== null)
          .sort((a, b) => (a.reportedSizeBytesApprox ?? 0) - (b.reportedSizeBytesApprox ?? 0))
          .slice(0, 5)
          .map((r) => ({ slug: r.slug, size: r.reportedSizeText })),
        englandShortbread: englandCat.shortbread,
        scotlandShortbread: scotlandCat.shortbread,
        scotlandBboxJobs: scotlandCat.bboxJobPlan.length,
        wroteFiles: shouldWrite,
      },
      null,
      2
    )
  );
}

const isEntry = process.argv[1]?.includes('geofabrik-catalogue');
if (isEntry) {
  runCli().catch((err) => {
    console.error('Catalogue error:', err);
    process.exit(1);
  });
}
