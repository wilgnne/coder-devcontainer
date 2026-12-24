import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

test('stop keeps the service lock while the supervisor drains', { timeout: 10000 }, async t => {
  const dir = mkdtempSync(tmpdir() + '/orca-stop-');
  const wrapper = readFileSync(new URL('./orca-web.sh', import.meta.url), 'utf8')
    .replace('$(cat /etc/orca-web-state)', dir)
    .replaceAll('/opt/orca-web/resources/bin/orca-ide', dir + '/supervisor');
  function put(name, content) {
    writeFileSync(dir + '/' + name, content, { mode: 0o700 });
  }
  put('wrapper', wrapper);
  put('orca-web-init.sh', '#!/bin/bash\nexit 0');
  put('orca-web-lock.mjs', '');
  put('orca-web-gateway.mjs', 'setInterval(() => {}, 500)');
  put('supervisor', `#!/bin/bash
if [[ $2 == --help ]]; then echo --supervise; exit; fi
trap 'touch draining; sleep .6; touch released; exit 0' TERM
touch ready
while :; do sleep .05; done
`);
  const launch = arg => spawn('bash', ['wrapper', arg], {
    cwd: dir, detached: true, env: { PATH: process.env.PATH, HOME: dir }, stdio: 'ignore',
  });
  const run = launch('run');
  t.after(() => {
    if (run.exitCode === null) { try { process.kill(-run.pid, 'SIGKILL'); } catch {} }
    rmSync(dir, { recursive: true, force: true });
  });
  async function until(name) {
    for (let i = 0; i < 150 && !existsSync(dir + '/' + name); i++) await sleep(20);
    assert.ok(existsSync(dir + '/' + name));
  }
  await until('ready');
  const stop = launch('stop');
  const done = new Promise(resolve => stop.once('exit', resolve));
  await until('draining');
  assert.equal(spawnSync('flock', ['-n', dir + '/service.lock', 'true']).status, 1);
  assert.equal(await done, 0);
  assert.ok(existsSync(dir + '/released'));
  assert.equal(existsSync(dir + '/service.pid'), false);
});
