const fs = require('node:fs');
const path = require('node:path');
const {parse} = require('jsonc-parser');

const [file, state] = process.argv.slice(2);
const errors = [];
const config = parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), errors, {allowTrailingComma:true});
if (errors.length || !config) throw Error('devcontainer.json inválido');
const profile = path.join(__dirname, 'seccomp.json');
// Only opt-in starts receive this file through the Docker archive API.
const sandbox = fs.existsSync(profile);
if (sandbox && !config.dockerComposeFile) {
  const options = config.securityOpt || [];
  if (![...options, ...(config.runArgs || [])].some(arg => /seccomp[=:]/.test(arg))) {
    config.runArgs = [...(config.runArgs || []), '--security-opt', 'seccomp=' + profile];
  }
}
require("./volumes.cjs").prepare(config, file, state, sandbox ? profile : null);
if (config.dockerComposeFile) {
  if (!config.service) throw Error('Falta service na configuração Compose');
  const files = [].concat(config.dockerComposeFile);
  config.dockerComposeFile = [...files, path.join(state, 'volumes.json')];
}
fs.writeFileSync(path.join(state, 'override.json'), JSON.stringify(config));
