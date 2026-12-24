// Offline Docker host administration only. Never run from a workspace lifecycle hook.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, lstatSync, openSync, readFileSync, readdirSync, realpathSync, renameSync } from 'node:fs';
import { basename, dirname, isAbsolute, resolve } from 'node:path';

function requireProof(condition, reason) {
  if (!condition) throw Error(reason);
}
function absent(path) {
  return !lstatSync(path, { throwIfNoEntry: false });
}
function lock(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  requireProof(lstatSync(path).isFile(), 'Invalid lock');
  // The parent retains the locked open file description until process exit.
  execFileSync('flock', ['-n', '3'], { stdio: ['ignore', 'ignore', 'ignore', fd] });
}
function docker(...args) {
  return execFileSync('docker', ['--host', 'unix:///var/run/docker.sock', ...args],
    { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
function overlaps(a, b) {
  return a === b || a.startsWith(b + '/') || b.startsWith(a + '/') || a === '/';
}
function main() {
  const [action, repo, token, id, digest, confirmation] = process.argv.slice(2);
  const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  requireProof(['quarantine', 'restore'].includes(action) && uuid.test(token) &&
    /^[a-f0-9]{64}$/.test(id) && confirmation === '--verified-offline-exclusive',
    'Specify action, absolute checkout, participant UUID, full container ID, owner SHA-256 and confirmation');
  const base = dirname(dirname(repo));
  const workspace = basename(base);
  const state = repo + '/.git/coder-orca-web';
  const profile = state + '/profile';
  const access = profile + '/.profile-state-access';
  const participants = access + '/participants';
  requireProof(uuid.test(workspace) && basename(dirname(repo)) === 'workspaces' &&
    realpathSync(participants) === participants, 'Unexpected workspace layout or symlink');
  for (const path of [base + '/.lock', state + '/start.lock', state + '/service.lock']) lock(path);
  const restore = action === 'restore';
  const target = participants + '/' + token;
  const backup = state + '/quarantined-' + token;
  const [from, to] = restore ? [backup, target] : [target, backup];
  const entry = token + '.owner';
  const file = from + '/' + entry;
  function verify() {
    requireProof(absent(profile + '/orcad.lock') && absent(access + '/maintenance') &&
      realpathSync(access + '/candidates') === access + '/candidates' &&
      readdirSync(access + '/candidates').length === 0 &&
      readdirSync(participants).join() === (restore ? '' : token), 'Concurrent or uncertain profile owner');
    requireProof(absent(to) && lstatSync(from).isDirectory() && readdirSync(from).join() === entry &&
      lstatSync(file).isFile() && lstatSync(file).nlink === 1 && lstatSync(file).size < 8192, 'Unexpected owner layout');
    const raw = readFileSync(file);
    requireProof(createHash('sha256').update(raw).digest('hex') === digest, 'Owner changed');
    const o = JSON.parse(raw);
    requireProof(o.token === token && o.host === id.slice(0, 12) && o.platform === 'linux' &&
      Number.isSafeInteger(o.pid) && o.pid > 0 && /^pid:\[\d+\]$/.test(o.pidNamespace) &&
      uuid.test(o.bootIdentity) && /^linux-start-ticks:\d+$/.test(o.processStartIdentity), 'Unverified identity');
  }
  verify();
  const inspect = cid => JSON.parse(docker('inspect', '--type', 'container', cid))[0];
  const old = inspect(id);
  requireProof(old.Id === id && old.Config.Hostname === id.slice(0, 12) &&
    old.Config.Labels['coder.direct.workspace'] === workspace &&
    ['', 'private'].includes(old.HostConfig.PidMode) && old.State.Status === 'exited' &&
    old.State.Running === false && old.State.Pid === 0 && ['', 'no'].includes(old.HostConfig.RestartPolicy.Name) &&
    old.Mounts.some(m => m.Type === 'bind' && m.Source === repo), 'Cannot prove stopped workspace container');
  for (const cid of docker('ps', '--no-trunc', '--quiet').split('\n').filter(Boolean)) {
    const c = inspect(cid);
    requireProof(c.Config.Labels?.['coder.direct.workspace'] !== workspace &&
      c.Config.Labels?.['com.docker.compose.project'] !== 'coder-' + workspace &&
      !c.Mounts.some(m => m.Type !== 'tmpfs' && (!isAbsolute(m.Source) || overlaps(realpathSync(m.Source), repo))),
    'Possible active consumer');
  }
  verify();
  renameSync(from, to);
  console.log(restore ? 'Participant restored.' : 'Participant quarantined.');
}
try { main(); } catch (error) {
  console.error('Recovery refused.', error.name === 'Error' && !error.code && !error.cmd ? error.message : 'Check storage, locks and Docker evidence.');
  process.exitCode = 1;
}
