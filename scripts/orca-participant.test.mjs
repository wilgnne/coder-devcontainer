import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('offline quarantine requires independent evidence and restores the exact owner', t => {
  const root = mkdtempSync(tmpdir() + '/offline-');
  t.after(() => rmSync(root, { recursive: true }));
  const workspace = randomUUID(), token = randomUUID(), id = 'a'.repeat(64);
  const base = root + '/' + workspace;
  const repo = base + '/workspaces/repo';
  const state = repo + '/.git/coder-orca-web';
  const access = state + '/profile/.profile-state-access';
  const dir = access + '/participants/' + token;
  const file = dir + '/' + token + '.owner';
  mkdirSync(dir, { recursive: true });
  mkdirSync(access + '/candidates');
  for (const path of [base + '/.lock', state + '/start.lock', state + '/service.lock']) writeFileSync(path, '');
  const raw = JSON.stringify({ token, host: id.slice(0, 12), pid: process.pid, platform: 'linux',
    pidNamespace: 'pid:[123]', bootIdentity: randomUUID(), processStartIdentity: 'linux-start-ticks:456' });
  writeFileSync(file, raw);
  const digest = createHash('sha256').update(raw).digest('hex');
  const old = { Id: id, Config: { Hostname: id.slice(0, 12), Labels: { 'coder.direct.workspace': workspace } },
    HostConfig: { PidMode: '', RestartPolicy: { Name: 'no' } }, State: { Status: 'exited', Running: false, Pid: 0 },
    Mounts: [{ Type: 'bind', Source: repo }] };
  writeFileSync(root + '/docker', `#!/bin/sh
case "$3" in
  inspect) echo "$INSPECT" ;;
  ps) echo "$RUNNING" ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  const script = fileURLToPath(new URL('./orca-participant.mjs', import.meta.url));
  function run({ action = 'quarantine', confirmation = '--verified-offline-exclusive', inspect = old,
    running = '', sha = digest, locked = false } = {}) {
    const cmd = [process.execPath, script, action, repo, token, id, sha, confirmation];
    if (locked) cmd.unshift('flock', state + '/service.lock');
    return spawnSync(cmd[0], cmd.slice(1), { env: { PATH: root + ':' + process.env.PATH,
      INSPECT: JSON.stringify([inspect]), RUNNING: running } }).status;
  }
  for (const options of [{ confirmation: '' }, { inspect: null }, { sha: 'wrong' }, { locked: true },
    { running: id }, { inspect: { ...old, State: { Status: 'running', Running: true, Pid: 433 } } },
    { inspect: { ...old, Config: { ...old.Config, Labels: {} } } }]) {
    assert.equal(run(options), 1);
    assert.ok(existsSync(file));
  }
  const other = access + '/participants/' + randomUUID();
  mkdirSync(other);
  assert.equal(run(), 1);
  rmSync(other, { recursive: true });
  symlinkSync(file, access + '/maintenance');
  assert.equal(run(), 1);
  rmSync(access + '/maintenance');
  assert.equal(run(), 0);
  assert.ok(!existsSync(file));
  assert.equal(run({ action: 'restore' }), 0);
  assert.ok(existsSync(file));
});
