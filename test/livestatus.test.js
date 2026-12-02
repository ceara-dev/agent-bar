'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  writeSource,
  removeSource,
  readActive,
  formatLine,
  formatSummary,
  sourcesDir,
} = require('../lib/livestatus');
const { ServiceMonitor } = require('../lib/servicemonitor');

function tempEnv(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-bar-live-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { AGENT_BAR_STATE_DIR: dir };
}

test('junta as fontes vivas e ignora processo morto', (t) => {
  const env = tempEnv(t);
  writeSource('interface-1', {
    source: 'interface',
    pid: process.pid,
    agents: [{ agent: 'atlas', project: '/x/CAJUEIRO-DA-PRAIA', detail: 'editando a.md', startedAt: 2000 }],
  }, env);
  writeSource('terminal', {
    source: 'terminal',
    pid: process.pid,
    agents: [{ agent: 'build', project: '/y/BURITI', detail: 'pensando', startedAt: 1000, waiting: true }],
  }, env);
  writeSource('morto', { source: 'terminal', pid: 999999, agents: [{ agent: 'fantasma', project: '/z' }] }, env);

  const items = readActive({ env, isAlive: (pid) => pid === process.pid });
  assert.deepEqual(items.map((item) => [item.agent, item.projectName, item.source]), [
    ['build', 'BURITI', 'terminal'],
    ['atlas', 'CAJUEIRO-DA-PRAIA', 'interface'],
  ]);
  assert.equal(formatSummary(items), 'build aguarda você · BURITI +1');
  assert.match(formatLine(items[1], 62_000), /^● atlas {2}· {2}CAJUEIRO-DA-PRAIA {2}· {2}editando a\.md {2}· {2}1m 00s {2}· {2}\[interface\]$/);

  removeSource('interface-1', env);
  assert.equal(readActive({ env, isAlive: () => true }).some((item) => item.agent === 'atlas'), false);
  assert.ok(fs.existsSync(sourcesDir(env)));
});

test('arquivo inválido ou sem pasta não quebra a leitura', (t) => {
  const env = tempEnv(t);
  assert.deepEqual(readActive({ env }), []);
  fs.mkdirSync(sourcesDir(env), { recursive: true });
  fs.writeFileSync(path.join(sourcesDir(env), 'quebrado.json'), '{ pela metade');
  assert.deepEqual(readActive({ env }), []);
});

test('monitor do serviço: sessão do terminal do início ao fim', async () => {
  let mudancas = 0;
  let agora = 10_000;
  const monitor = new ServiceMonitor({
    fetchSession: async () => null,
    onChange: () => { mudancas += 1; },
    now: () => agora,
  });

  monitor.handleEvent({ type: 'session.created', data: { sessionID: 's1', agent: 'atlas', location: { directory: '/p/CAJUEIRO-DA-PRAIA' } } });
  assert.deepEqual(monitor.snapshot(), []);

  monitor.handleEvent({ type: 'session.reasoning.started', data: { sessionID: 's1' } });
  monitor.handleEvent({ type: 'session.tool.input.started', data: { sessionID: 's1', id: 't1', name: 'read' } });
  agora = 15_000;
  monitor.handleEvent({ type: 'session.tool.called', data: { sessionID: 's1', id: 't1', input: { filePath: '/p/lib/main.dart' } } });
  let [item] = monitor.snapshot();
  assert.equal(item.agent, 'atlas');
  assert.equal(item.project, '/p/CAJUEIRO-DA-PRAIA');
  assert.equal(item.detail, 'lendo main.dart');
  assert.equal(item.startedAt, 10_000);

  monitor.handleEvent({ type: 'permission.asked', data: { sessionID: 's1', id: 'p1' } });
  assert.equal(monitor.snapshot()[0].waiting, true);
  monitor.handleEvent({ type: 'permission.replied', data: { sessionID: 's1', requestID: 'p1' } });
  assert.equal(monitor.snapshot()[0].waiting, false);

  monitor.handleEvent({ type: 'session.execution.succeeded', data: { sessionID: 's1' } });
  assert.deepEqual(monitor.snapshot(), []);
  assert.ok(mudancas >= 4);
});

test('monitor completa pela API a sessão aberta antes dele', async () => {
  const monitor = new ServiceMonitor({
    fetchSession: async (id) => ({ id, agent: 'prometeu', location: { directory: '/p/APP' } }),
  });
  monitor.handleEvent({ type: 'session.text.delta', data: { sessionID: 'velha', delta: 'oi' } });
  assert.equal(monitor.snapshot()[0].agent, 'agente');
  await new Promise((resolve) => setImmediate(resolve));
  const [item] = monitor.snapshot();
  assert.equal(item.agent, 'prometeu');
  assert.equal(item.project, '/p/APP');
  assert.equal(item.detail, 'respondendo');
});

test('monitor: status idle encerra e queda de conexão limpa', () => {
  const monitor = new ServiceMonitor();
  monitor.handleEvent({ type: 'session.status', data: { sessionID: 'a', status: { type: 'busy' } } });
  monitor.handleEvent({ type: 'session.status', data: { sessionID: 'b', status: { type: 'busy' } } });
  assert.equal(monitor.snapshot().length, 2);
  monitor.handleEvent({ type: 'session.status', data: { sessionID: 'a', status: { type: 'idle' } } });
  assert.deepEqual(monitor.snapshot().map((item) => item.sessionId), ['b']);
  monitor.clear();
  assert.deepEqual(monitor.snapshot(), []);
});
