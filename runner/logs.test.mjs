import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';

test('streams filtered logs before EOF, retries and keeps snapshots', {timeout: 8000}, async t => {
  const dir = mkdtempSync(tmpdir() + '/runner-logs-');
  const sources = new Map();
  const received = [];
  let retry = true;
  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    assert.equal(req.headers['coder-session-token'], 'test-agent');
    assert.doesNotMatch(raw, /test-agent|test-git/);
    const body = JSON.parse(raw);
    if (req.method === 'POST') {
      assert.equal(req.url, '/api/v2/workspaceagents/me/log-source');
      sources.set(body.id, body.display_name);
    } else {
      assert.equal(req.method, 'PATCH');
      assert.equal(req.url, '/api/v2/workspaceagents/me/logs');
      if (retry) {
        retry = false;
        res.writeHead(503).end();
        return;
      }
      received.push([sources.get(body.log_source_id), body.logs]);
    }
    res.writeHead(200).end();
    if (received.length === 1) server.emit('first');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const child = spawn(process.execPath, ['runner/logs.cjs'], {env: {
    TMPDIR: dir, AGENT_TOKEN: 'test-agent', GIT_TOKEN: 'test-git',
    CODER_AGENT_URL: 'http://127.0.0.1:' + server.address().port,
  }});
  t.after(() => {
    child.kill();
    server.close();
    server.closeAllConnections();
    rmSync(dir, {recursive:true});
  });
  child.stdin.write('[Git] test-agent test-git\n[Git] ready\n');
  await once(server, 'first');
  assert.equal(received[0][0], 'Git');
  assert.equal(received[0][1].length, 2);
  assert.match(received[0][1][0].output, /\*\*\* \*\*\*/);
  child.stdin.end('[Docker] up\n[Volumes] ok\n[Dev Containers] done\n');
  assert.equal((await once(child, 'exit'))[0], 0);
  assert.deepEqual(received.map(([name]) => name).sort(), ['Dev Containers','Docker','Git','Volumes']);
  assert.match(readFileSync(dir + '/coder-git.log', 'utf8'), /ready/);
});
