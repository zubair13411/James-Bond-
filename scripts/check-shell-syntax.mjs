import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shellFiles = [
  path.join(repoRoot, 'scripts/geography/process-full-region.sh'),
  path.join(repoRoot, 'scripts/geography/process-region-sequential.sh'),
];

const result = spawnSync('bash', ['-n', ...shellFiles], {
  cwd: repoRoot,
  encoding: 'utf8',
});

if (result.error?.code === 'ENOENT' && process.platform === 'win32') {
  console.warn('[shell:check] Bash is not on PATH; Dockerfile runs bash -n during the geography image build.');
  process.exit(0);
}
if (result.error) {
  console.error('[shell:check] Unable to start Bash:', result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  process.stderr.write(result.stdout ?? '');
  process.stderr.write(result.stderr ?? '');
  console.error('[shell:check] Bash syntax validation failed.');
  process.exit(result.status ?? 1);
}

console.log('[shell:check] Geography Bash scripts passed bash -n.');
