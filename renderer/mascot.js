'use strict';

/**
 * Mascotes dos agentes: rostos em SVG, originais, gerados a partir do agente.
 *
 * - Corpo e acessório vêm da categoria (ou de `mascot` no agents.json).
 * - A cor vem de `color` do agente; sem cor, de um hash do nome.
 * - A expressão mostra o estado real: ocioso, trabalhando, pensando,
 *   esperando permissão, concluído, erro ou interrompido. O rosto não
 *   "promete" nada que o status não diga.
 *
 * O SVG é decorativo (aria-hidden): nome e status continuam em texto.
 */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#1d1922';
  const SHAPES = ['circle', 'squircle', 'hex', 'pill', 'square', 'blob'];
  const ACCESSORIES = ['antenna', 'flag', 'sparkle', 'sprout', 'headset', 'glasses', 'bolt', 'none'];
  const BY_CATEGORY = {
    planejamento: { shape: 'squircle', accessory: 'flag' },
    analise: { shape: 'hex', accessory: 'glasses' },
    desenvolvimento: { shape: 'square', accessory: 'sprout' },
    ui: { shape: 'blob', accessory: 'sparkle' },
    qa: { shape: 'circle', accessory: 'antenna' },
    dados: { shape: 'pill', accessory: 'headset' },
    opencode: { shape: 'square', accessory: 'bolt' },
    outros: { shape: 'circle', accessory: 'none' },
  };
  // Todas as animações têm período que divide 4800 ms: a fase calculada pelo
  // relógio continua de onde estava quando o chip é redesenhado.
  const PHASE_MS = 4800;

  function hash(text) {
    let value = 2166136261;
    for (const char of String(text || '')) {
      value ^= char.codePointAt(0);
      value = Math.imul(value, 16777619);
    }
    return value >>> 0;
  }

  function node(tag, attrs = {}, parent = null) {
    const element = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value !== null && value !== undefined) element.setAttribute(key, String(value));
    }
    if (parent) parent.appendChild(element);
    return element;
  }

  function hexToHsl(hex) {
    const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!match) return null;
    let digits = match[1];
    if (digits.length === 3) digits = digits.split('').map((d) => d + d).join('');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return { h: 0, s: 0, l };
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: h * 60, s, l };
  }

  function palette(agent) {
    const hsl = hexToHsl(agent.color) || { h: hash(agent.name) % 360, s: 0.6, l: 0.5 };
    const sat = Math.round(Math.min(Math.max(hsl.s, 0.35), 0.75) * 100);
    const hue = Math.round(hsl.h);
    return {
      body: `hsl(${hue} ${sat}% 74%)`,
      accent: `hsl(${hue} ${sat}% 46%)`,
      shadow: 'rgba(0, 0, 0, 0.38)',
    };
  }

  /** Estado do agente → expressão. */
  function moodFor({ status, detail = '', waiting = false } = {}) {
    if (waiting) return 'waiting';
    const text = String(detail || '').toLowerCase();
    if (status === 'running') {
      if (text.includes('permiss')) return 'waiting';
      if (text.includes('pensando') || text.includes('processando') || text.includes('nova tentativa')) {
        return 'thinking';
      }
      return 'working';
    }
    if (status === 'done' || status === 'succeeded') return 'happy';
    if (status === 'error' || status === 'failed') return 'sad';
    if (status === 'interrupted') return 'tired';
    return 'idle';
  }

  function design(agent) {
    const custom = agent.mascot && typeof agent.mascot === 'object' ? agent.mascot : {};
    const base = BY_CATEGORY[agent.category] || BY_CATEGORY.outros;
    return {
      shape: SHAPES.includes(custom.shape) ? custom.shape : base.shape,
      accessory: ACCESSORIES.includes(custom.accessory) ? custom.accessory : base.accessory,
    };
  }

  /** Contorno levemente ondulado e estável (mesmo agente, mesma forma). */
  function blobPath(seed) {
    const points = [];
    const count = 10;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count - Math.PI / 2;
      const wobble = (((seed >>> (i * 3)) & 7) / 7 - 0.5) * 3.6;
      const radius = 21 + wobble;
      points.push([32 + Math.cos(angle) * radius, 36 + Math.sin(angle) * radius]);
    }
    // Catmull-Rom fechado → Bézier cúbica.
    let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;
    for (let i = 0; i < count; i += 1) {
      const p0 = points[(i - 1 + count) % count];
      const p1 = points[i];
      const p2 = points[(i + 1) % count];
      const p3 = points[(i + 2) % count];
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return `${d} Z`;
  }

  function hexPoints() {
    const points = [];
    for (let i = 0; i < 6; i += 1) {
      const angle = (Math.PI / 3) * i - Math.PI / 2;
      points.push(`${(32 + Math.cos(angle) * 23).toFixed(1)},${(36 + Math.sin(angle) * 23).toFixed(1)}`);
    }
    return points.join(' ');
  }

  /** Desenha o corpo; devolve o topo (y) para posicionar o acessório. */
  function drawBody(group, shape, seed, attrs) {
    switch (shape) {
      case 'squircle':
        node('rect', { x: 11, y: 15, width: 42, height: 42, rx: 15, ...attrs }, group);
        return 15;
      case 'hex':
        node('polygon', { points: hexPoints(), 'stroke-linejoin': 'round', ...attrs }, group);
        return 13;
      case 'pill':
        node('rect', { x: 14, y: 13, width: 36, height: 45, rx: 18, ...attrs }, group);
        return 13;
      case 'square':
        node('rect', { x: 12, y: 16, width: 40, height: 40, rx: 9, ...attrs }, group);
        return 16;
      case 'blob':
        node('path', { d: blobPath(seed), ...attrs }, group);
        return 14;
      default:
        node('circle', { cx: 32, cy: 36, r: 21, ...attrs }, group);
        return 15;
    }
  }

  function drawAccessory(svg, accessory, top, colors) {
    const stroke = { stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    const group = node('g', { class: 'm-accessory' }, svg);
    switch (accessory) {
      case 'antenna':
        node('line', { x1: 32, y1: top, x2: 32, y2: top - 8, ...stroke }, group);
        node('circle', { class: 'm-bulb', cx: 32, cy: top - 10, r: 3, fill: colors.accent, ...stroke }, group);
        break;
      case 'flag':
        node('line', { x1: 41, y1: top + 1, x2: 41, y2: top - 11, ...stroke }, group);
        node('polygon', { points: `41,${top - 11} 51,${top - 8} 41,${top - 5}`, fill: colors.accent, ...stroke }, group);
        break;
      case 'sparkle':
        node('path', {
          d: `M49,${top - 8} L50.6,${top - 3.6} L55,${top - 2} L50.6,${top - 0.4} L49,${top + 4} L47.4,${top - 0.4} L43,${top - 2} L47.4,${top - 3.6} Z`,
          fill: '#ffd35c',
          ...stroke,
          'stroke-width': 1.5,
        }, group);
        break;
      case 'sprout':
        node('path', { d: `M32,${top} L32,${top - 6}`, ...stroke }, group);
        node('path', { d: `M32,${top - 6} Q25,${top - 13} 22,${top - 7} Q27,${top - 4} 32,${top - 6} Z`, fill: '#7bd88f', ...stroke, 'stroke-width': 1.5 }, group);
        node('path', { d: `M32,${top - 6} Q39,${top - 13} 42,${top - 7} Q37,${top - 4} 32,${top - 6} Z`, fill: '#7bd88f', ...stroke, 'stroke-width': 1.5 }, group);
        break;
      case 'headset':
        node('path', { d: `M12,35 Q12,${top - 5} 32,${top - 5} Q52,${top - 5} 52,35`, fill: 'none', ...stroke, 'stroke-width': 2.4 }, group);
        node('rect', { x: 7, y: 30, width: 7, height: 11, rx: 3, fill: colors.accent, ...stroke }, group);
        node('rect', { x: 50, y: 30, width: 7, height: 11, rx: 3, fill: colors.accent, ...stroke }, group);
        break;
      case 'bolt':
        node('polygon', {
          points: `34,${top - 13} 27,${top - 4} 31.5,${top - 4} 29.5,${top + 1} 37,${top - 8} 32.5,${top - 8}`,
          fill: '#ffd35c',
          ...stroke,
          'stroke-width': 1.6,
        }, group);
        break;
      default:
        break;
    }
  }

  function drawFace(svg, mood, accessory) {
    const face = node('g', { class: 'm-face' }, svg);
    const ink = { stroke: INK, 'stroke-width': 2, 'stroke-linecap': 'round', fill: 'none' };
    const L = 25;
    const R = 39;
    const Y = 34;

    if (mood !== 'sad') {
      const blush = mood === 'tired' ? 0.3 : 0.55;
      node('ellipse', { cx: 19.5, cy: 40.5, rx: 3.4, ry: 2.1, fill: '#ff8fa3', opacity: blush }, face);
      node('ellipse', { cx: 44.5, cy: 40.5, rx: 3.4, ry: 2.1, fill: '#ff8fa3', opacity: blush }, face);
    }

    const eyes = node('g', { class: 'm-eyes' }, face);
    const dotEye = (cx, cy, r) => {
      node('circle', { cx, cy, r, fill: INK }, eyes);
      node('circle', { cx: cx + r * 0.35, cy: cy - r * 0.35, r: r * 0.32, fill: '#fff' }, eyes);
    };

    switch (mood) {
      case 'happy':
        node('path', { d: `M${L - 3},${Y + 1} Q${L},${Y - 3} ${L + 3},${Y + 1}`, ...ink }, eyes);
        node('path', { d: `M${R - 3},${Y + 1} Q${R},${Y - 3} ${R + 3},${Y + 1}`, ...ink }, eyes);
        node('path', { d: 'M27,40.5 Q32,47.5 37,40.5 Z', fill: INK, stroke: INK, 'stroke-width': 1.2, 'stroke-linejoin': 'round' }, face);
        break;
      case 'tired':
        node('path', { d: `M${L - 3},${Y + 0.5} L${L + 3},${Y + 0.5}`, ...ink }, eyes);
        node('path', { d: `M${R - 3},${Y + 0.5} L${R + 3},${Y + 0.5}`, ...ink }, eyes);
        node('path', { d: 'M29,42.5 L35,42.5', ...ink }, face);
        break;
      case 'thinking':
        dotEye(L + 1.2, Y - 1.4, 2.4);
        dotEye(R + 1.2, Y - 1.4, 2.4);
        node('path', { d: 'M29.5,42.8 L34.5,42', ...ink }, face);
        {
          const bubble = node('g', { class: 'm-dots' }, svg);
          // Canto superior esquerdo: os acessórios ficam no centro ou à direita.
          node('circle', { cx: 14, cy: 14, r: 1.6, fill: '#e8e4ee' }, bubble);
          node('circle', { cx: 10, cy: 10, r: 1.9, fill: '#e8e4ee' }, bubble);
          node('circle', { cx: 5.5, cy: 5.5, r: 2.3, fill: '#e8e4ee' }, bubble);
        }
        break;
      case 'waiting':
        dotEye(L, Y, 3);
        dotEye(R, Y, 3);
        node('path', { d: `M${L - 3},${Y - 6} L${L + 3},${Y - 7}`, ...ink, 'stroke-width': 1.6 }, face);
        node('path', { d: `M${R - 3},${Y - 7} L${R + 3},${Y - 6}`, ...ink, 'stroke-width': 1.6 }, face);
        node('ellipse', { cx: 32, cy: 42.8, rx: 2, ry: 2.4, fill: INK }, face);
        break;
      case 'sad':
        dotEye(L, Y + 0.5, 2.4);
        dotEye(R, Y + 0.5, 2.4);
        node('path', { d: `M${L - 3},${Y - 4.5} L${L + 3},${Y - 6.5}`, ...ink, 'stroke-width': 1.6 }, face);
        node('path', { d: `M${R - 3},${Y - 6.5} L${R + 3},${Y - 4.5}`, ...ink, 'stroke-width': 1.6 }, face);
        node('path', { d: 'M28,44.5 Q32,40.5 36,44.5', ...ink }, face);
        break;
      case 'working':
        dotEye(L + 0.8, Y, 2.6);
        dotEye(R + 0.8, Y, 2.6);
        node('path', { d: 'M28.5,41.5 Q32,44.2 35.5,41.5', ...ink }, face);
        break;
      default:
        dotEye(L, Y, 2.6);
        dotEye(R, Y, 2.6);
        node('path', { d: 'M28,41 Q32,44.8 36,41', ...ink }, face);
        break;
    }

    if (accessory === 'glasses') {
      const frame = { stroke: INK, 'stroke-width': 1.7, fill: 'rgba(255,255,255,0.22)' };
      node('circle', { cx: L, cy: Y, r: 5.6, ...frame }, face);
      node('circle', { cx: R, cy: Y, r: 5.6, ...frame }, face);
      node('path', { d: `M${L + 5.6},${Y} L${R - 5.6},${Y}`, stroke: INK, 'stroke-width': 1.7 }, face);
    }
  }

  /**
   * @param {object} agent  agente da descoberta (name, color, category, mascot)
   * @param {object} state  { status, detail, waiting }
   * @returns {SVGSVGElement}
   */
  function create(agent, state = {}) {
    const mood = moodFor(state);
    const { shape, accessory } = design(agent);
    const colors = palette(agent);
    const seed = hash(agent.name);

    const svg = node('svg', {
      class: `mascot ${mood}`,
      viewBox: '0 0 64 64',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    // Deslocamento por agente: os rostos não piscam todos juntos.
    svg.style.setProperty('--mascot-phase', `-${(Date.now() + seed) % PHASE_MS}ms`);
    svg.dataset.mood = mood;

    // Ordem de pintura: sombra, corpo, acessório, rosto.
    drawBody(node('g', { transform: 'translate(2.2 2.4)' }, svg), shape, seed, { fill: colors.shadow });
    const top = drawBody(node('g', { class: 'm-body' }, svg), shape, seed, {
      fill: colors.body,
      stroke: INK,
      'stroke-width': 2.4,
    });
    drawAccessory(svg, accessory, top, colors);
    drawFace(svg, mood, accessory);
    return svg;
  }

  window.AgentMascot = { create, moodFor, SHAPES, ACCESSORIES };
})();
