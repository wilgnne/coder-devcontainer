const fs = require("node:fs");
const readline = require("node:readline");
const { stripVTControlCharacters } = require("node:util");

const secrets = [process.env.AGENT_TOKEN, process.env.GIT_TOKEN];
if (process.env.GIT_TOKEN) {
  secrets.push(Buffer.from("x-access-token:" + process.env.GIT_TOKEN).toString("base64"));
}

const lines = [];
let bytes = 0;
let omitted = 0;
let previous = "";
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
input.on("line", raw => {
  let line = stripVTControlCharacters(raw).trim().replace(/[\x00-\x1f]/g, " ");
  if (!line || line === previous) return;
  previous = line;
  if (/^\[.*?\] Start: Run: docker (inspect|ps|version|volume ls|buildx version)/.test(line)) return;
  if (/\b(Receiving objects|Resolving deltas|Compressing objects|Counting objects):/.test(line)
      && !/\b(?:0|25|50|75|100)%/.test(line)) return;
  for (const secret of secrets.filter(Boolean)) line = line.replaceAll(secret, "***");
  line = line.replace(/(https?:\/\/)[^\s/]+@/gi, "$1***@")
    .replace(/(authorization|password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)\b["']?\s*[:=].*/gi, "$1=***")
    .replace(/(--(?:build-arg|env|secret|password)|-e)\s+\S+/g, "$1 ***")
    .replace(/\b(?:gh[pousr]_|github_pat_)[\w-]+/g, "***");
  if (Buffer.byteLength(line) > 1800) line = Buffer.from(line).subarray(0, 1760).toString() + " …";
  line = new Date().toISOString().slice(11,23) + " UTC " + line + "\n";
  process.stdout.write(line);
  lines.push(line);
  bytes += Buffer.byteLength(line);
  while (bytes > 384000) {
    bytes -= Buffer.byteLength(lines.splice(12, 1)[0]);
    omitted++;
  }
});
input.on("close", () => {
  if (omitted) lines.splice(12, 0, "[… " + omitted + " linhas intermediárias omitidas …]\n");
  fs.writeFileSync("/tmp/provision.log", lines.join(""), {mode: 0o644});
});
