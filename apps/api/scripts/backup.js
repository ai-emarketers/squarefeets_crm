// Saves a copy of the database (and, on your own PC, the uploaded files) into apps/api/backups/<date>/. Keeps the latest 14.
// Run in apps/api:  npm run backup        See docs/RAILWAY.md → Backups for the live server and for restoring.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const KEEP = 14;
const root = path.resolve(__dirname, '..');
const stop = (msg) => { console.error('[backup] ' + msg); process.exit(1); };

// settings: the environment first, then apps/api/.env
const env = {};
try {
  for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^#]*))/);
    if (m) env[m[1]] = (m[2] ?? m[3] ?? m[4] ?? '').trim();
  }
} catch { /* no .env file */ }
const remote = process.env.BACKUP_URL || '';
const address = remote || process.env.DATABASE_URL || env.DATABASE_URL;
if (!address) stop('DATABASE_URL is not set.');

// the address without Prisma's own options, which pg_dump does not know; the password goes by environment, not on the command line
let url;
try { url = new URL(address); } catch { stop('The database address is not valid.'); }
const ssl = url.searchParams.get('sslmode');
const conn = { PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), ...(ssl ? { PGSSLMODE: ssl } : {}) };

// pg_dump: on the PATH, or the newest PostgreSQL installed on Windows
function findDump() {
  const names = ['pg_dump'];
  const base = 'C:\\Program Files\\PostgreSQL';
  try { names.push(...fs.readdirSync(base).sort((a, b) => Number(b) - Number(a)).map((v) => path.join(base, v, 'bin', 'pg_dump.exe'))); } catch { /* not Windows */ }
  return names.find((n) => { const r = spawnSync(n, ['--version']); return !r.error && r.status === 0; });
}
const dump = findDump();
if (!dump) stop('pg_dump was not found. Install PostgreSQL (the command line tools are enough).');

const stamp = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
const all = path.join(root, 'backups');
const dir = path.join(all, stamp);
fs.mkdirSync(dir, { recursive: true });

const r = spawnSync(dump, ['--format=custom', '--no-owner', '--file', path.join(dir, 'database.dump')], { env: { ...process.env, ...conn }, stdio: ['ignore', 'inherit', 'inherit'] });
if (r.error || r.status !== 0) { fs.rmSync(dir, { recursive: true, force: true }); stop('The backup failed. See the message above.'); }

let files = '';
const uploads = path.resolve(root, process.env.UPLOAD_DIR || env.UPLOAD_DIR || './uploads');
if (!remote && fs.existsSync(uploads)) { fs.cpSync(uploads, path.join(dir, 'uploads'), { recursive: true }); files = ' and uploaded files'; }

// keep the latest ones; only folders named by this script are ever removed
const old = fs.readdirSync(all).filter((n) => /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(n)).sort().slice(0, -KEEP);
for (const n of old) fs.rmSync(path.join(all, n), { recursive: true, force: true });
console.log(`[backup] Saved the database${files} in ${dir}`);
