const fs = require("node:fs");
const readline = require("node:readline");
const { stripVTControlCharacters } = require("node:util");

const secrets = [process.env.AGENT_TOKEN, process.env.GIT_TOKEN];
if (process.env.GIT_TOKEN) {
  secrets.push(Buffer.from("x-access-token:" + process.env.GIT_TOKEN).toString("base64"));
}

const logs = {
  git: { lines: [], bytes: 0, omitted: 0, limit: 32000 },
  devcontainer: { lines: [], bytes: 0, omitted: 0, limit: 160000 },
  docker: { lines: [], bytes: 0, omitted: 0, limit: 192000 },
  volumes: { lines: [], bytes: 0, omitted: 0, limit: 32000 },
};
// Each source has one in-flight request. Keep snapshots independently so a
// slow or unavailable API cannot block the build or grow memory indefinitely.
const sources = {
  git: ["Git", "git.svg"],
  devcontainer: ["Dev Containers", "devcontainers.svg"],
  docker: ["Docker", "docker.png"],
  volumes: ["Volumes", "database.svg"],
};
const api = process.env.CODER_AGENT_URL?.replace(/\/$/, "") + "/api/v2/workspaceagents/me";
async function send(path, method, body) {
  const response = await fetch(api + path, {
    method, redirect: "error", signal: AbortSignal.timeout(2500),
    headers: {"Content-Type": "application/json", "Coder-Session-Token": process.env.AGENT_TOKEN},
    body: JSON.stringify(body),
  });
  await response.body?.cancel();
  if (!response.ok) throw Error("HTTP " + response.status);
}

async function flush(source, log) {
  if (log.busy || !log.pending.length) return;
  log.busy = true;
  try {
    if (!log.id) {
      const [display_name, icon] = sources[source];
      const id = require("node:crypto").randomUUID();
      await send("/log-source", "POST", {id, display_name, icon: "/icon/" + icon});
      log.id = id;
    }
    while (log.pending.length && (!closing || Date.now() < deadline)) {
      const batch = log.pending.slice(0, 64);
      await send("/logs", "PATCH", {
        log_source_id: log.id,
        logs: batch.map(output => ({output, level: output.includes("[Erro]") ? "error" : "info"})),
      });
      log.pending.splice(0, batch.length);
    }
  } catch {
    // Retry on the next tick. Never print request headers or response bodies.
  } finally {
    log.busy = false;
  }
}

let closing = false;
let deadline;
const timer = setInterval(() => {
  let active = false;
  for (const [source, log] of Object.entries(logs)) {
    if (log.pending.length) {
      active = true;
      void flush(source, log);
    }
  }
  if (closing && (!active || Date.now() >= deadline)) {
    clearInterval(timer);
    if (active) console.error("Envio incompleto. Consulte /tmp/coder-*.log no Dev Container.");
  }
}, 400);
for (const log of Object.values(logs)) {
  log.pending = [];
  log.remaining = log.limit;
}

let stage = "git";

function sourceFor(line) {
  if (line.startsWith("[Volumes]")) return "volumes";
  if (line.startsWith("[Git]")) stage = "git";
  if (line.startsWith("[Docker]")) stage = "docker";
  if (line.startsWith("[Dev Containers]")) stage = "devcontainer";
  if (stage !== "devcontainer") return stage;

  // The CLI interleaves its own messages with BuildKit and Compose output.
  const message = line.replace(/^\[\d{4}-[^\]]+\]\s*/, "");
  if (/^(?:#\d+\b|(?:Start|Stop): Run: docker\b|(?:Container|Network|Volume|Image) |\S+ (?:Pulling|Pulled|Downloading|Extracting|Pull complete)|Error response from daemon|docker:|failed to solve:)/i.test(message)) {
    return "docker";
  }
  return stage;
}

let previous = "";
const input = readline.createInterface({input: process.stdin, crlfDelay: Infinity});
input.on("line", raw => {
  let line = stripVTControlCharacters(raw).trim().replace(/[\x00-\x1f]/g, " ");
  // coder gitssh prints the owner's public key on SSH failures.
  if (/\b(?:ssh-(?:rsa|ed25519)|ecdsa-sha2-\S+)\s+[A-Za-z0-9+/]{32}/.test(line)) return;
  if (!line || line === previous) return;
  previous = line;
  const source = sourceFor(line);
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
  const log = logs[source];
  if (log.remaining > 0) {
    log.remaining -= Buffer.byteLength(line);
    log.pending.push(line.trimEnd());
    if (log.remaining <= 0) log.pending.push("Limite de transmissão atingido. Consulte /tmp/coder-" + source + ".log no Dev Container.");
  }
  log.lines.push(line);
  log.bytes += Buffer.byteLength(line);
  while (log.bytes > log.limit) {
    log.bytes -= Buffer.byteLength(log.lines.splice(5, 1)[0]);
    log.omitted++;
  }
});
input.on("close", () => {
  closing = true;
  deadline = Date.now() + 3500;
  for (const [source, log] of Object.entries(logs)) {
    if (log.omitted) log.lines.splice(5, 0, "[… " + log.omitted + " linhas intermediárias omitidas …]\n");
    fs.writeFileSync(require("node:os").tmpdir() + "/coder-" + source + ".log", log.lines.join(""), {mode: 0o644});
  }
});
