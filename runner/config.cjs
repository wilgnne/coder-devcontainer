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
  config.dockerComposeFile = [...files, path.join(state, 'volumes.json')];
}
fs.writeFileSync(path.join(state, 'override.json'), JSON.stringify(config));
