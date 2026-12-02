#!/usr/bin/env node
'use strict';

/**
 * Monitor do serviço de fundo do OpenCode (sessões do terminal).
 *
 * O TUI e o `opencode run` usam o serviço de fundo (`opencode service`);
 * o Agent Bar usa um servidor próprio e publica o próprio status. Este
 * processo escuta o serviço e grava o status em
 * $XDG_STATE_HOME/agent-bar/sources/terminal.json para a barra do GNOME e
 * o `agent-bar-status`.
 *
 * Roda como serviço do systemd do usuário (ver scripts/install-linux.js).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const { EventStream, basicAuth } = require('../lib/server');
const { OpenCodeApi } = require('../lib/api');
const { ServiceMonitor } = require('../lib/servicemonitor');
const { writeSource, removeSource } = require('../lib/livestatus');

const execFileAsync = promisify(execFile);
const SOURCE = 'terminal';
const HEARTBEAT_MS = 15_000;
const REDISCOVER_MS = 10_000;

function opencodeBin() {
  if (process.env.OPENCODE_BIN) return process.env.OPENCODE_BIN;
  const local = path.join(os.homedir(), '.opencode', 'bin', 'opencode');
  return fs.existsSync(local) ? local : 'opencode';
}

function configDir() {
  if (process.env.OPENCODE_CONFIG_DIR) return path.resolve(process.env.OPENCODE_CONFIG_DIR);
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'opencode');
}

function log(message) {
  console.log(`[agent-bar-monitor] ${message}`);
}

/** URL e senha do serviço de fundo; null se ele não estiver rodando. */
async function discover() {
  let url = null;
  try {
    const { stdout } = await execFileAsync(opencodeBin(), ['service', 'status'], { timeout: 15_000 });
    url = (stdout.match(/https?:\/\/[^\s]+/) || [])[0] || null;
  } catch {
    return null;
  }
  if (!url) return null;

  let password = null;
  try {
    password = JSON.parse(fs.readFileSync(path.join(configDir(), 'service.json'), 'utf8')).password || null;
  } catch {
    // serviço sem senha
  }
  return { baseUrl: url.replace(/\/+$/, ''), authorization: password ? basicAuth(password) : null };
}

let stream = null;
let current = null;
let writeTimer = null;
let rediscoverTimer = null;
let avisouAusencia = false;
const api = new OpenCodeApi();

const monitor = new ServiceMonitor({
  fetchSession: async (id) => {
    if (!api.configured) return null;
    const result = await api.getSession(id);
    return result?.data || result || null;
  },
  onChange: () => scheduleWrite(),
});

function publish() {
  writeSource(SOURCE, {
    source: SOURCE,
    pid: process.pid,
    service: current ? current.baseUrl : null,
    agents: monitor.snapshot(),
  });
}

function scheduleWrite() {
  clearTimeout(writeTimer);
  writeTimer = setTimeout(publish, 150);
}

async function connect() {
  const found = await discover();
  if (!found) {
    if (!avisouAusencia) {
      log(`serviço de fundo do OpenCode não encontrado (${opencodeBin()} service status); tentando a cada ${REDISCOVER_MS / 1000}s`);
      avisouAusencia = true;
    }
    current = null;
    monitor.clear();
    scheduleRediscover();
    return;
  }
  avisouAusencia = false;
  if (current && current.baseUrl === found.baseUrl && stream) return;

  log(`serviço encontrado em ${found.baseUrl}${found.authorization ? ' (com senha)' : ''}`);
  if (stream) stream.stop();
  current = found;
  api.configure(found);
  stream = new EventStream(found);
  stream.on('connected', () => {
    log(`conectado a ${found.baseUrl}`);
    scheduleWrite();
  });
  stream.on('event', (event) => monitor.handleEvent(event));
  stream.on('disconnected', ({ reason }) => {
    log(`desconectado (${reason})`);
    monitor.clear();
    // O serviço pode ter voltado em outra porta.
    scheduleRediscover();
  });
  stream.start();
}

function scheduleRediscover() {
  clearTimeout(rediscoverTimer);
  rediscoverTimer = setTimeout(() => {
    connect().catch((error) => log(`erro ao conectar: ${error.message}`));
  }, REDISCOVER_MS);
}

function shutdown() {
  if (stream) stream.stop();
  removeSource(SOURCE);
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Batimento: mantém o processo vivo (os timers do EventStream usam unref)
// e renova updatedAt para quem lê.
setInterval(publish, HEARTBEAT_MS);
publish();
connect().catch((error) => {
  log(`erro ao conectar: ${error.message}`);
  scheduleRediscover();
});
