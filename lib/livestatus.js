'use strict';

/**
 * Status ao vivo compartilhado fora do app: a barra do GNOME (extensão) e o
 * comando `agent-bar-status` leem os arquivos que o Agent Bar e o monitor do
 * serviço do OpenCode escrevem.
 *
 *   $XDG_STATE_HOME/agent-bar/sources/<fonte>.json   (padrão ~/.local/state)
 *
 * Cada fonte grava só os agentes que estão trabalhando agora:
 *   { source, pid, updatedAt, agents: [{ agent, project, state, detail,
 *     startedAt, sessionId, waiting }] }
 *
 * Fonte de processo que morreu é ignorada (o pid não existe mais).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Fonte sem atualização há mais tempo que isso é descartada mesmo com o pid
// vivo (o pid pode ter sido reaproveitado por outro processo).
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function stateDir(env = process.env) {
  if (env.AGENT_BAR_STATE_DIR) return path.resolve(env.AGENT_BAR_STATE_DIR);
  const base = env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, 'agent-bar');
}

function sourcesDir(env = process.env) {
  return path.join(stateDir(env), 'sources');
}

function sourceFile(name, env = process.env) {
  const safe = String(name).replace(/[^A-Za-z0-9._-]+/g, '_');
  return path.join(sourcesDir(env), `${safe}.json`);
}

/** Escrita atômica: quem lê nunca vê o arquivo pela metade. */
function writeSource(name, payload, env = process.env) {
  const file = sourceFile(name, env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ ...payload, updatedAt: Date.now() }));
  fs.renameSync(tmp, file);
  return file;
}

function removeSource(name, env = process.env) {
  try {
    fs.unlinkSync(sourceFile(name, env));
  } catch {
    // já não existe
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Agentes trabalhando agora, de todas as fontes vivas, mais antigos primeiro. */
function readActive({ env = process.env, now = Date.now(), isAlive = pidAlive } = {}) {
  let names = [];
  try {
    names = fs.readdirSync(sourcesDir(env)).filter((name) => name.endsWith('.json'));
  } catch {
    return [];
  }

  const agents = [];
  for (const name of names) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(sourcesDir(env), name), 'utf8'));
    } catch {
      continue;
    }
    if (!data || !isAlive(data.pid) || now - Number(data.updatedAt || 0) > MAX_AGE_MS) continue;
    for (const item of Array.isArray(data.agents) ? data.agents : []) {
      if (!item || !item.agent) continue;
      agents.push({
        agent: String(item.agent),
        project: item.project || null,
        projectName: item.project ? path.basename(item.project) : null,
        state: item.state || 'running',
        detail: item.detail || '',
        startedAt: Number(item.startedAt) || null,
        sessionId: item.sessionId || null,
        waiting: Boolean(item.waiting),
        source: data.source || 'desconhecido',
      });
    }
  }

  return agents.sort((a, b) => (a.startedAt || now) - (b.startedAt || now));
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

const SOURCE_LABEL = { interface: 'interface', terminal: 'terminal' };

/** Uma linha por agente, para o terminal. */
function formatLine(item, now = Date.now()) {
  const parts = [
    `${item.waiting ? '!' : '●'} ${item.agent}`,
    item.projectName || 'projeto?',
    item.waiting ? 'aguardando sua permissão' : item.detail || 'trabalhando',
  ];
  const elapsed = item.startedAt ? formatElapsed(now - item.startedAt) : '';
  if (elapsed) parts.push(elapsed);
  parts.push(`[${SOURCE_LABEL[item.source] || item.source}]`);
  return parts.join('  ·  ');
}

/** Texto curto da barra: "atlas · CAJUEIRO-DA-PRAIA +2". */
function formatSummary(items) {
  if (items.length === 0) return 'nenhum agente trabalhando';
  const waiting = items.find((item) => item.waiting);
  const first = waiting || items[0];
  const extra = items.length > 1 ? ` +${items.length - 1}` : '';
  const what = waiting ? `${first.agent} aguarda você` : first.agent;
  return `${what} · ${first.projectName || 'projeto?'}${extra}`;
}

module.exports = {
  stateDir,
  sourcesDir,
  sourceFile,
  writeSource,
  removeSource,
  readActive,
  pidAlive,
  formatElapsed,
  formatLine,
  formatSummary,
  MAX_AGE_MS,
};
