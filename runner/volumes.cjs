const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');

function docker(...args) {
  return execFileSync('docker', args, {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit']
  }).trim();
}

function directory(parent, key) {
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(key)) {
    throw Error('Nome de volume inválido: ' + key);
  }
  const target = path.join(parent, key);
  fs.mkdirSync(target, {recursive: true});
  if (fs.realpathSync(target) !== target) throw Error('Caminho com link simbólico: ' + target);
  return target;
}

function checkVolume(name, device) {
  const volume = JSON.parse(docker('volume', 'inspect', name))[0];
  const options = volume.Options || {};
  if (volume.Driver !== 'local' || options.type !== 'none' ||
      options.o !== 'bind' || options.device !== device) {
    throw Error('O volume ' + name + ' já usa outro armazenamento. Migre os dados antes de atualizar o workspace.');
  }
}

function prepare(config, file, state, profile) {
  const project = process.env.COMPOSE_PROJECT_NAME;
  const root = directory(path.dirname(state), 'volumes');
  const existing = new Set(docker('volume', 'ls', '-q').split('\n'));
  const planned = new Map();
  const compose = Object.create(null);
  const excluded = new Set();
  const required = new Set();

  function plan(key, name) {
    const device = directory(root, key);
    if (existing.has(name)) checkVolume(name, device);
    planned.set(name, device);
    console.log('[Volumes] ' + name + ' → ' + device);
    return device;
  }

  const overrides = {volumes: compose};
  if (config.dockerComposeFile) {
    const files = [].concat(config.dockerComposeFile).flatMap(value =>
      ['-f', path.resolve(path.dirname(file), value)]);
    const model = JSON.parse(docker('compose', '--profile', '*', ...files,
      'config', '--format', 'json', '--no-env-resolution'));
    const opts = model.services[config.service]?.security_opt || [];
    if (profile && !opts.some(arg => /^seccomp[=:]/.test(arg))) {
      overrides.services = {[config.service]: {security_opt: ['seccomp=' + profile]}};
    }
    for (const [key, settings] of Object.entries(model.volumes || {})) {
      const volume = settings || {};
      if (volume.external || (volume.driver && volume.driver !== 'local') ||
          Object.keys(volume.driver_opts || {}).length) {
        excluded.add(key);
        console.log('[Volumes] Configuração própria preservada: ' + key);
        continue;
      }
      const name = project + '_' + key;
      if (volume.name && volume.name !== name && existing.has(volume.name)) {
        throw Error('Volume com nome explícito existente: ' + volume.name + '. Migre os dados antes de atualizar.');
      }
      const device = plan(key, name);
      compose[key] = {name, driver: 'local', driver_opts: {type: 'none', o: 'bind', device}};
    }
  }

  function rewrite(mount) {
    const string = typeof mount === 'string';
    const spec = string ? Object.fromEntries(mount.split(',').map(item => {
      const [key, ...parts] = item.trim().split('=');
      return [key, parts.join('=')];
    })) : mount;
    const source = spec.source || spec.src;
    if (spec.type !== 'volume' || !source || spec.external ||
        spec['volume-driver'] || spec['volume-opt'] || excluded.has(source)) return mount;
    const key = source.replaceAll('${localWorkspaceFolderBasename}', path.basename(process.cwd()))
      .replaceAll('${devcontainerId}', process.env.WORKSPACE_ID);
    const name = project + '_' + key;
    required.add(name);
    if (!compose[key] && existing.has(key) && !existing.has(name) && !config.dockerComposeFile) {
      throw Error('Volume global existente: ' + key + '. Verifique os dados antes de criar uma cópia isolada.');
    }
    if (!planned.has(name)) {
      const device = plan(key, name);
      if (config.dockerComposeFile) {
        compose[key] = {name, driver: 'local', driver_opts: {type: 'none', o: 'bind', device}};
      } else {
        docker('volume', 'create', '--driver', 'local', '--opt', 'type=none',
          '--opt', 'o=bind', '--opt', 'device=' + device, name);
        checkVolume(name, device);
      }
    }
    // Compose prefixes the source with its project name when resolving a mount.
    const mountName = config.dockerComposeFile ? key : name;
    if (string) return mount.replace(/(^|,)(\s*(?:src|source)=)[^,]+/, '$1$2' + mountName);
    return {...mount, source: mountName};
  }

  if (config.mounts) config.mounts = config.mounts.map(rewrite);
  if (config.workspaceMount) config.workspaceMount = rewrite(config.workspaceMount);
  fs.writeFileSync(path.join(state, 'volumes.json'), JSON.stringify(overrides));
  fs.writeFileSync(path.join(state, 'planned.json'), JSON.stringify({entries: [...planned], required: [...required]}));
  console.log('[Volumes] Volumes gerenciados: ' + planned.size);
}

function verify(state, ids) {
  const {entries, required} = JSON.parse(fs.readFileSync(path.join(state, 'planned.json')));
  const planned = new Map(entries);
  const checked = new Set();
  for (const id of ids) {
    const mounts = JSON.parse(docker('inspect', '--format', '{{json .Mounts}}', id));
    for (const mount of mounts) {
      if (!planned.has(mount.Name)) continue;
      checkVolume(mount.Name, planned.get(mount.Name));
      console.log('[Volumes] Montagem verificada: ' + mount.Name + ' → ' + mount.Destination);
      checked.add(mount.Name);
    }
  }
  for (const name of required) {
    if (!checked.has(name)) throw Error('Montagem ausente: ' + name);
  }
  for (const name of planned.keys()) {
    if (!checked.has(name)) console.log('[Volumes] Sem montagem ativa: ' + name);
  }
}

module.exports = {prepare};
if (require.main === module) verify(process.argv[2], process.argv.slice(3));
