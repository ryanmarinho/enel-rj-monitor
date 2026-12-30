import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function run(cmd, args, cwd = ROOT) {
  return execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

// Collect fresh Enel RJ data into a temp worktree on the `data` branch and push
async function main() {
  const tmpDir = path.join(ROOT, '.tmp-data-sync');
  fs.rmSync(tmpDir, { recursive: true, force: true });

  try {
    run('git', ['fetch', 'origin', 'data']);
    run('git', ['worktree', 'add', tmpDir, 'origin/data']);
  } catch {
    run('git', ['worktree', 'add', '--orphan', '-b', 'data', tmpDir]);
  }

  try {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'collect.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
      env: { ...process.env, ENEL_DATA_DIR: tmpDir }
    });
    run('git', ['add', '-A'], tmpDir);
    try {
      run('git', ['commit', '-m', `data: sync ${new Date().toISOString()}`], tmpDir);
      run('git', ['push', 'origin', 'HEAD:data', '--force-with-lease'], tmpDir);
      console.log('[sync-cloud] Dados atualizados publicados na nuvem!');
    } catch {
      console.log('[sync-cloud] Sem alterações para enviar.');
    }
  } finally {
    try { run('git', ['worktree', 'remove', '--force', tmpDir]); } catch {}
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch(err => {
  console.error('[sync-cloud] Erro:', err.message);
  process.exit(1);
});
