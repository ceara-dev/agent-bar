/* Agent Bar — indicador na barra superior do GNOME Shell 43/44.
 *
 * Lê $XDG_STATE_HOME/agent-bar/sources/*.json (escritos pelo Agent Bar e
 * pelo agent-bar-monitor; ver lib/livestatus.js) e mostra quem está
 * trabalhando e em qual projeto. Só leitura: não fala com o OpenCode.
 */
'use strict';

const { GObject, St, Clutter, Gio, GLib } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;

const SOURCES_DIR = GLib.build_filenamev([GLib.get_user_state_dir(), 'agent-bar', 'sources']);
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
const decoder = new TextDecoder('utf-8');

function pidAlive(pid) {
  return Number.isInteger(pid) && pid > 0 && GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS);
}

function basename(value) {
  if (!value) return null;
  const parts = String(value).split('/').filter(Boolean);
  return parts[parts.length - 1] || value;
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, '0')}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

function ellipsize(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** Mesma regra de readActive() em lib/livestatus.js. */
function readActive() {
  const agents = [];
  const now = Date.now();
  const dir = Gio.File.new_for_path(SOURCES_DIR);
  let enumerator;
  try {
    enumerator = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
  } catch (error) {
    return agents;
  }

  let info;
  while ((info = enumerator.next_file(null)) !== null) {
    const name = info.get_name();
    if (!name.endsWith('.json')) continue;
    try {
      const [, bytes] = dir.get_child(name).load_contents(null);
      const data = JSON.parse(decoder.decode(bytes));
      if (!data || !pidAlive(data.pid) || now - Number(data.updatedAt || 0) > MAX_AGE_MS) continue;
      for (const item of Array.isArray(data.agents) ? data.agents : []) {
        if (!item || !item.agent) continue;
        agents.push({
          agent: String(item.agent),
          projectName: basename(item.project) || 'projeto?',
          detail: item.detail || '',
          startedAt: Number(item.startedAt) || null,
          waiting: Boolean(item.waiting),
          source: data.source === 'interface' ? 'interface' : 'terminal',
        });
      }
    } catch (error) {
      // arquivo sendo trocado ou inválido: ignora nesta leitura
    }
  }
  enumerator.close(null);
  return agents.sort((a, b) => (a.startedAt || now) - (b.startedAt || now));
}

const AgentBarIndicator = GObject.registerClass(
  class AgentBarIndicator extends PanelMenu.Button {
    _init() {
      super._init(0.0, 'Agent Bar');
      this._items = [];

      const box = new St.BoxLayout({ style_class: 'panel-status-menu-box agent-bar-box' });
      this._dot = new St.Label({ text: '◇', y_align: Clutter.ActorAlign.CENTER, style_class: 'agent-bar-dot' });
      this._label = new St.Label({ text: '', y_align: Clutter.ActorAlign.CENTER, style_class: 'agent-bar-label' });
      box.add_child(this._dot);
      box.add_child(this._label);
      this.add_child(box);

      this.menu.connect('open-state-changed', (_menu, open) => {
        if (open) this._renderMenu();
      });

      this._watch();
      this._refresh();
      // Pids mortos e tempo decorrido no menu aberto.
      this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
        this._refresh();
        return GLib.SOURCE_CONTINUE;
      });
      this._clock = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
        if (this.menu.isOpen) this._renderMenu();
        return GLib.SOURCE_CONTINUE;
      });
    }

    _watch() {
      GLib.mkdir_with_parents(SOURCES_DIR, 0o700);
      try {
        this._monitor = Gio.File.new_for_path(SOURCES_DIR).monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this._monitorId = this._monitor.connect('changed', () => this._scheduleRefresh());
      } catch (error) {
        this._monitor = null;
      }
    }

    _scheduleRefresh() {
      if (this._debounce) return;
      this._debounce = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        this._debounce = 0;
        this._refresh();
        return GLib.SOURCE_REMOVE;
      });
    }

    _refresh() {
      this._items = readActive();
      const items = this._items;
      const waiting = items.find((item) => item.waiting);

      this.remove_style_class_name('agent-bar-active');
      this.remove_style_class_name('agent-bar-waiting');

      if (items.length === 0) {
        this._dot.text = '◇';
        this._label.text = '';
        this._label.visible = false;
      } else {
        const first = waiting || items[0];
        const extra = items.length > 1 ? ` +${items.length - 1}` : '';
        this._dot.text = waiting ? '⚠' : '●';
        this._label.text = ` ${ellipsize(first.agent, 16)} · ${ellipsize(first.projectName, 22)}${extra}`;
        this._label.visible = true;
        this.add_style_class_name(waiting ? 'agent-bar-waiting' : 'agent-bar-active');
      }
      if (this.menu.isOpen) this._renderMenu();
    }

    _renderMenu() {
      this.menu.removeAll();
      const now = Date.now();
      const items = this._items;

      const title = new PopupMenu.PopupMenuItem(
        items.length ? `Agentes trabalhando (${items.length})` : 'Nenhum agente trabalhando',
        { reactive: false, style_class: 'agent-bar-menu-title' },
      );
      this.menu.addMenuItem(title);

      for (const item of items) {
        const row = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'agent-bar-row' });
        const column = new St.BoxLayout({ vertical: true, x_expand: true });
        column.add_child(new St.Label({
          text: `${item.waiting ? '⚠' : '●'}  ${item.agent} — ${item.projectName}`,
          style_class: item.waiting ? 'agent-bar-row-title agent-bar-waiting-text' : 'agent-bar-row-title',
        }));
        const parts = [item.waiting ? 'aguardando sua permissão' : item.detail || 'trabalhando'];
        const elapsed = item.startedAt ? formatElapsed(now - item.startedAt) : '';
        if (elapsed) parts.push(elapsed);
        parts.push(item.source);
        column.add_child(new St.Label({ text: parts.join('  ·  '), style_class: 'agent-bar-row-sub' }));
        row.add_child(column);
        this.menu.addMenuItem(row);
      }

      this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
      const hint = new PopupMenu.PopupMenuItem('No terminal: agent-bar-status --watch', {
        reactive: false,
        style_class: 'agent-bar-hint',
      });
      this.menu.addMenuItem(hint);
    }

    destroy() {
      if (this._timer) GLib.source_remove(this._timer);
      if (this._clock) GLib.source_remove(this._clock);
      if (this._debounce) GLib.source_remove(this._debounce);
      this._timer = this._clock = this._debounce = 0;
      if (this._monitor) {
        this._monitor.disconnect(this._monitorId);
        this._monitor.cancel();
        this._monitor = null;
      }
      super.destroy();
    }
  },
);

class Extension {
  enable() {
    this._indicator = new AgentBarIndicator();
    Main.panel.addToStatusArea('agent-bar-indicator', this._indicator, 0, 'right');
  }

  disable() {
    if (this._indicator) {
      this._indicator.destroy();
      this._indicator = null;
    }
  }
}

function init() {
  return new Extension();
}
