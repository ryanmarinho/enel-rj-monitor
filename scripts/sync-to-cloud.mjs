import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const LOCK_FILE = path.join(ROOT, 'data', '.sync-cloud.lock');
const LOG_FILE = path.join(ROOT, 'data', 'sync-cloud.log');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    // Keep log file trimmed under ~100 KB
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 100_000) {
      const tail = fs.readFileSync(LOG_FILE, 'utf8').split('\n').slice(-200).join('\n');
      fs.writeFileSync(LOG_FILE, tail + '\n');
    }
    fs.appendFileSync(LOG_FILE, line + '\n');
  } catch {}
}

function run(cmd, args, cwd = ROOT, extraEnv = {}) {
  return execFileSync(cmd, args, {
    cwd,
    env: { ...process.env, ...extraEnv },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

async function main() {
  fs.mkdirSync(path.dirname(LOCK_FILE), { recursive: true });

  // Prevent overlapping runs (ignore stale locks older than 4 min)
  if (fs.existsSync(LOCK_FILE)) {
    const ageMs = Date.now() - fs.statSync(LOCK_FILE).mtimeMs;
    if (ageMs < 4 * 60 * 1000) {
      log('Sync already in progress; skipping.');
      return;
    }
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enel-rj-data-'));
  try {
    const remoteUrl = run('git', ['remote', 'get-url', 'origin'], ROOT).trim();
    if (!remoteUrl) throw new Error('Git remote origin não configurado.');

    // 1. Pull latest existing history files from origin/data (shallow, zero workspace impact)
    try {
      run('git', ['fetch', 'origin', 'data', '--depth=1'], ROOT);
      for (const f of ['history-24h.json', 'history-daily.json', 'latest.json']) {
        try {
          const content = run('git', ['show', `origin/data:${f}`], ROOT);
          fs.writeFileSync(path.join(tmpDir, f), content);
        } catch {}
      }
    } catch {
      // First sync or offline fallback to local public/data
      for (const f of ['history-24h.json', 'history-daily.json']) {
        const src = path.join(ROOT, 'public', 'data', f);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmpDir, f));
      }
    }

    // 2. Run live Enel RJ + INMET + Open-Meteo collector into tmpDir
    const collectOut = run(process.execPath, [path.join(ROOT, 'scripts', 'collect.mjs')], ROOT, {
      ENEL_DATA_DIR: tmpDir
    });
    log(collectOut.trim().split('\n').pop() || 'Collected.');

    // 3. Publish single clean orphan commit to `data` branch (keeps repo compact forever)
    run('git', ['init', '-b', 'data'], tmpDir);
    run('git', ['config', 'user.name', 'Enel RJ Monitor Sync'], tmpDir);
    run('git', ['config', 'user.email', 'enel-rj-monitor@users.noreply.github.com'], tmpDir);
    run('git', ['add', 'latest.json', 'occurrences.json', 'history-24h.json', 'history-daily.json'], tmpDir);
    run('git', ['commit', '-m', `data: sync ${new Date().toISOString()}`], tmpDir);
    run('git', ['remote', 'add', 'origin', remoteUrl], tmpDir);
    run('git', ['push', '--force', 'origin', 'data'], tmpDir);
    log('Publicado na branch data do GitHub com sucesso!');
  } catch (err) {
    log(`ERRO sync-to-cloud: ${err.stderr || err.message}`);
    process.exitCode = 1;
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    try { fs.unlinkSync(LOCK_FILE); } catch {}
  }
}

main();
