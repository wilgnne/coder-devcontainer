import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stopOrca } from './stop-orca.cjs';

test('only request graceful shutdown for the recorded running workspace as remoteUser', () => {
  const containerId = 'a'.repeat(64);
  const result = { containerId, remoteUser: 'dev' };
  const calls = [];
  const docker = args => { calls.push(args); return containerId + '\n'; };
  stopOrca(result, 'workspace-id', docker);
  assert.deepEqual(calls, [
    ['ps', '--no-trunc', '--quiet', '--filter', 'label=coder.direct.workspace=workspace-id'],
    ['exec', '--user', 'dev', containerId, '/usr/local/bin/orca-web', 'stop'],
  ]);
  stopOrca({ ...result, containerId: 'b'.repeat(64) }, 'workspace-id', docker);
  assert.equal(calls.length, 3);
  assert.throws(() => stopOrca({ containerId }, 'workspace-id', docker));
  assert.throws(() => stopOrca({ ...result, containerId: 'short' }, 'workspace-id', docker));
});
