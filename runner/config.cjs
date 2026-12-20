const fs = require('node:fs');
const path = require('node:path');
const {parse} = require('jsonc-parser');

const [file, state] = process.argv.slice(2);
const errors = [];
const config = parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), errors, {allowTrailingComma:true});
if (errors.length || !config) throw Error('devcontainer.json inválido');
require("./volumes.cjs").prepare(config, file, state);
if (config.dockerComposeFile) {
  if (!config.service) throw Error('Falta service na configuração Compose');
  const files = [].concat(config.dockerComposeFile);
  const extra = path.join(state, 'hardware.json');
  const hardware = {devices: ['/dev/kvm:/dev/kvm:rw'], gpus: 'all'};
  fs.writeFileSync(extra, JSON.stringify({services: {[config.service]: hardware}}));
  config.dockerComposeFile = [...files, extra, path.join(state, 'volumes.json')];
} else {
  const args = config.runArgs || [];
  if (!args.some(arg => /^--gpus(=|$)/.test(arg)) && !config.hostRequirements?.gpu)
    args.push('--gpus=all');
  if (!args.some(arg => arg.includes('/dev/kvm'))) args.push('--device=/dev/kvm:rw');
  config.runArgs = args;
}
fs.writeFileSync(path.join(state, 'override.json'), JSON.stringify(config));
