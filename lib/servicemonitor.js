'use strict';

/**
 * Acompanha as sessões do serviço de fundo do OpenCode (o que o TUI e o
 * `opencode run` do terminal usam) e diz quem está trabalhando agora.
 *
 * Recebe os eventos de GET /api/event e mantém, por sessão: agente, projeto
 * (location.directory), ação atual, início e permissões pendentes. Sessão
 * que ainda não apareceu em session.created é completada pela API.
 */

const { inferToolDetail, shortText } = require('./activity');

const RUNNING_EVENTS = new Set([
  'session.execution.started',
  'session.step.started',
  'session.reasoning.started',
  'session.text.delta',
  'session.tool.input.started',
  'session.tool.called',
  'session.retry.scheduled',
  'permission.asked',
]);

const STOP_EVENTS = new Set([
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.idle',
]);

class ServiceMonitor {
  /**
   * @param {object} options
   * @param {(id: string) => Promise<object|null>} [options.fetchSession] dados da sessão pela API
   * @param {() => void} [options.onChange] chamado quando a lista de quem trabalha muda
   * @param {() => number} [options.now]
   */
  constructor({ fetchSession = async () => null, onChange = () => {}, now = () => Date.now() } = {}) {
    this.fetchSession = fetchSession;
    this.onChange = onChange;
    this.now = now;
    this.sessions = new Map();
    this.toolNames = new Map();
    this.pending = new Set();
  }

  session(id) {
    if (!this.sessions.has(id)) {
      this.sessions.set(id, {
        id,
        agent: null,
        project: null,
        parentID: null,
        running: false,
        detail: '',
        startedAt: null,
        waiting: new Set(),
      });
    }
    return this.sessions.get(id);
  }

  /** Busca agente e projeto de uma sessão que começou antes do monitor. */
  completar(info) {
    if ((info.agent && info.project) || this.pending.has(info.id)) return;
    this.pending.add(info.id);
    Promise.resolve(this.fetchSession(info.id))
      .then((data) => {
        if (!data) return;
        info.agent = info.agent || data.agent || null;
        info.project = info.project || data.location?.directory || data.directory || null;
        info.parentID = info.parentID || data.parentID || null;
        this.onChange();
      })
      .catch(() => {})
      .finally(() => this.pending.delete(info.id));
  }

  handleEvent(event) {
    if (!event || !event.type) return;
    const data = event.data || {};
    const id = data.sessionID || event.durable?.aggregateID || null;
    if (!id) return;

    if (event.type === 'session.deleted') {
      if (this.sessions.delete(id)) this.onChange();
      return;
    }

    const info = this.session(id);

    if (event.type === 'session.created') {
      info.agent = data.agent || info.agent;
      info.project = data.location?.directory || info.project;
      info.parentID = data.parentID || info.parentID;
      return;
    }

    if (event.type === 'session.agent.selected') {
      info.agent = data.agent || info.agent;
      if (info.running) this.onChange();
      return;
    }

    if (event.type === 'session.status') {
      const type = data.status?.type;
      if (type === 'idle') this.stop(info);
      else if (type === 'busy' || type === 'retry') this.start(info, type === 'retry' ? 'nova tentativa' : null);
      return;
    }

    if (event.type === 'permission.replied') {
      info.waiting.delete(data.requestID);
      this.onChange();
      return;
    }

    if (STOP_EVENTS.has(event.type)) {
      this.stop(info);
      return;
    }

    if (!RUNNING_EVENTS.has(event.type)) return;

    let detail = null;
    if (event.type === 'session.tool.input.started') {
      if (data.id && data.name) this.toolNames.set(data.id, String(data.name));
      detail = `preparando ${data.name || 'ferramenta'}`;
    } else if (event.type === 'session.tool.called') {
      detail = inferToolDetail(data.input || {}, this.toolNames.get(data.id) || null);
      this.toolNames.delete(data.id);
    } else if (event.type === 'session.reasoning.started') {
      detail = 'pensando';
    } else if (event.type === 'session.step.started') {
      detail = 'processando';
    } else if (event.type === 'session.text.delta') {
      detail = 'respondendo';
    } else if (event.type === 'session.retry.scheduled') {
      detail = `nova tentativa ${Number(data.attempt) || 1}: ${shortText(data.error?.message || '', 40)}`.replace(/: $/, '');
    } else if (event.type === 'permission.asked') {
      if (data.id) info.waiting.add(data.id);
      detail = 'aguardando permissão';
    }
    this.start(info, detail);
  }

  start(info, detail) {
    const mudou = !info.running || (detail && detail !== info.detail);
    if (!info.running) {
      info.running = true;
      info.startedAt = this.now();
      info.detail = '';
    }
    if (detail) info.detail = detail;
    this.completar(info);
    if (mudou) this.onChange();
  }

  stop(info) {
    if (!info.running) return;
    info.running = false;
    info.detail = '';
    info.startedAt = null;
    info.waiting.clear();
    this.onChange();
  }

  /** Sem conexão não dá para saber quem continua trabalhando. */
  clear() {
    if (this.sessions.size === 0) return;
    this.sessions.clear();
    this.toolNames.clear();
    this.onChange();
  }

  /** Agentes trabalhando agora, no formato de lib/livestatus. */
  snapshot() {
    return [...this.sessions.values()]
      .filter((info) => info.running)
      .map((info) => ({
        agent: info.agent || 'agente',
        project: info.project,
        state: 'running',
        detail: info.detail,
        startedAt: info.startedAt,
        sessionId: info.id,
        parentSessionId: info.parentID,
        waiting: info.waiting.size > 0,
      }));
  }
}

module.exports = { ServiceMonitor };
