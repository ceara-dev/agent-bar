#!/usr/bin/env node
'use strict';

/**
 * Quem está trabalhando agora: agentes do Agent Bar (interface) e do
 * terminal (serviço de fundo do OpenCode), com o projeto de cada um.
 *
 *   agent-bar-status            uma linha por agente
 *   agent-bar-status --watch    atualiza a cada segundo (Ctrl+C sai)
 *   agent-bar-status --short    só o resumo (prompt do shell, tmux)
 *   agent-bar-status --json     para scripts
 */

const { readActive, formatLine, formatSummary, sourcesDir } = require('../lib/livestatus');

const args = new Set(process.argv.slice(2));

if (args.has('--help') || args.has('-h')) {
  console.log('Uso: agent-bar-status [--watch | --short | --json]');
  console.log(`Fontes: ${sourcesDir()}`);
  process.exit(0);
}

function render() {
  const items = readActive();
  if (args.has('--json')) return JSON.stringify(items, null, 2);
  if (args.has('--short')) return items.length ? `● ${formatSummary(items)}` : '';
  if (items.length === 0) return 'Nenhum agente trabalhando.';
  const now = Date.now();
  return items.map((item) => formatLine(item, now)).join('\n');
}

if (args.has('--watch')) {
  const tty = process.stdout.isTTY;
  const draw = () => {
    const stamp = new Date().toLocaleTimeString('pt-BR');
    const body = render();
    if (tty) process.stdout.write('\x1b[2J\x1b[H');
    process.stdout.write(`Agent Bar · ${stamp}\n\n${body}\n`);
  };
  draw();
  setInterval(draw, 1000);
} else {
  const out = render();
  if (out) console.log(out);
}
