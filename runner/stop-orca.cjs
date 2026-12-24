// The agent runs via docker exec, so Docker may stop PID 1 without signalling it.
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');

function stopOrca(result, workspace, docker) {
  const { containerId, remoteUser } = result;
  if (!/^[a-f0-9]{64}$/.test(containerId) || typeof remoteUser !== 'string' || !remoteUser) {
    throw Error('Invalid Dev Container identity');
  }
  const running = docker(['ps', '--no-trunc', '--quiet', '--filter', 'label=coder.direct.workspace=' + workspace]);
  if (!running.trim().split('\n').includes(containerId)) return;
  docker(['exec', '--user', remoteUser, containerId, '/usr/local/bin/orca-web', 'stop']);
}

if (require.main === module) {
  try {
    stopOrca(JSON.parse(readFileSync(process.argv[2], 'utf8')), process.env.WORKSPACE_ID,
      args => execFileSync('docker', args, { encoding: 'utf8', timeout: 50000, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    // A failed or partial installation must not prevent a workspace stop.
    console.error('Graceful Orca shutdown failed. Check profile ownership before updating Orca.');
  }
}
module.exports = { stopOrca };
