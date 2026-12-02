#!/usr/bin/env node
'use strict';

/**
 * Instala no Linux (usuário atual, sem sudo):
 *  - extensão do GNOME Shell (barra superior) em ~/.local/share/gnome-shell/extensions/
 *  - serviço systemd do usuário agent-bar-monitor (agentes do terminal)
 *  - comando ~/.local/bin/agent-bar-status
 *
 * Usa o caminho absoluto do Node que roda este script: o systemd e a barra
 * não carregam o nvm do shell.
 *
 *   node scripts/install-linux.js            instala e mostra os próximos passos
 *   node scripts/install-linux.js --remove   desinstala
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const UUID = 'agent-bar@agent-bar.local';
const HOME = os.homedir();
const DATA = process.env.XDG_DATA_HOME || path.join(HOME, '.local', 'share');
const CONFIG = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');

const targets = {
  extension: path.join(DATA, 'gnome-shell', 'extensions', UUID),
  unit: path.join(CONFIG, 'systemd', 'user', 'agent-bar-monitor.service'),
  cli: path.join(HOME, '.local', 'bin', 'agent-bar-status'),
};

function opencodeBin() {
  if (process.env.OPENCODE_BIN) return process.env.OPENCODE_BIN;
  const local = path.join(HOME, '.opencode', 'bin', 'opencode');
  return fs.existsSync(local) ? local : 'opencode';
}

function remove() {
  fs.rmSync(targets.extension, { recursive: true, force: true });
  fs.rmSync(targets.unit, { force: true });
  fs.rmSync(targets.cli, { force: true });
  console.log('Removido. Rode também:');
  console.log('  systemctl --user disable --now agent-bar-monitor.service; systemctl --user daemon-reload');
  console.log(`  gnome-extensions disable ${UUID}`);
}

function install() {
  fs.rmSync(targets.extension, { recursive: true, force: true });
  fs.mkdirSync(targets.extension, { recursive: true });
  for (const file of fs.readdirSync(path.join(ROOT, 'gnome-extension', UUID))) {
    fs.copyFileSync(path.join(ROOT, 'gnome-extension', UUID, file), path.join(targets.extension, file));
  }

  fs.mkdirSync(path.dirname(targets.unit), { recursive: true });
  fs.writeFileSync(
    targets.unit,
    `[Unit]
Description=Agent Bar: agentes do OpenCode no terminal (para a barra e o agent-bar-status)

[Service]
ExecStart=${process.execPath} ${path.join(ROOT, 'bin', 'agent-bar-monitor.js')}
Environment=OPENCODE_BIN=${opencodeBin()}
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`,
  );

  fs.mkdirSync(path.dirname(targets.cli), { recursive: true });
  fs.writeFileSync(
    targets.cli,
    `#!/bin/sh\nexec "${process.execPath}" "${path.join(ROOT, 'bin', 'agent-bar-status.js')}" "$@"\n`,
    { mode: 0o755 },
  );

  console.log('Instalado:');
  for (const [nome, alvo] of Object.entries(targets)) console.log(`  ${nome.padEnd(9)} ${alvo}`);
  console.log('\nPróximos passos:');
  console.log('  systemctl --user daemon-reload && systemctl --user enable --now agent-bar-monitor.service');
  console.log(`  gnome-extensions enable ${UUID}`);
  console.log('  (Wayland: a extensão nova só aparece depois de sair e entrar na sessão)');
}

if (process.argv.includes('--remove')) remove();
else install();
