'use strict';

/**
 * Categorias de agentes.
 *
 * A categoria de cada agente é resolvida nesta ordem:
 *   1. `category` no agents.json do Agent Bar (manual);
 *   2. `category` no frontmatter ou no opencode.json (arquivo);
 *   3. agentes embutidos do OpenCode ficam em "opencode";
 *   4. palavras-chave no nome/descrição (inferida);
 *   5. "outros".
 *
 * O valor pode ser o id de uma categoria do catálogo ("qa") ou um rótulo
 * livre ("Infra & Deploy"), que vira uma categoria própria.
 */

// Palavras-chave são comparadas sem acento e sem caixa. Um espaço no início
// exige começo de palavra (" tema" não casa com "sistema"); no fim, palavra
// inteira (" qa ").
const CATALOG = [
  {
    id: 'planejamento',
    label: 'Planejamento',
    icon: '🧭',
    order: 10,
    keywords: [' planej', ' plano', ' roadmap', ' backlog', ' sprint', ' arquitet', ' estrateg', ' priorid', ' spec ', ' specs ', ' requisito'],
  },
  {
    id: 'analise',
    label: 'Análise e documentação',
    icon: '📚',
    order: 20,
    keywords: [' document', ' regras', ' mapa de ', ' levanta', ' dominio', ' analise', ' auditoria', ' revis'],
  },
  {
    id: 'desenvolvimento',
    label: 'Desenvolvimento',
    icon: '🛠',
    order: 30,
    keywords: [' implement', ' codigo', ' refator', ' backend', ' endpoint', ' laravel', ' migracao', ' build '],
  },
  {
    id: 'ui',
    label: 'Design e UI',
    icon: '🎨',
    order: 40,
    keywords: [' ui ', ' ux ', ' design', ' interface', ' tela', ' widget', ' layout', ' tema ', ' temas ', ' visual', ' acessibilidade'],
  },
  {
    id: 'qa',
    label: 'QA e testes',
    icon: '🧪',
    order: 50,
    keywords: [' qa ', ' teste', ' test ', ' tests ', ' bug', ' exploratori', ' cenario', ' evidenc', ' reproduz'],
  },
  {
    id: 'dados',
    label: 'Dados e consultas',
    icon: '📊',
    order: 60,
    keywords: [' consulta', ' relatorio', ' dados ', ' sql ', ' banco de dados', ' protocolo', ' somente leitura', ' metrica'],
  },
  {
    id: 'opencode',
    label: 'OpenCode (embutidos)',
    icon: '⚙',
    order: 90,
    keywords: [],
  },
  {
    id: 'outros',
    label: 'Outros',
    icon: '◆',
    order: 99,
    keywords: [],
  },
];

const BY_ID = new Map(CATALOG.map((category) => [category.id, category]));

function fold(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function normalize(value) {
  return fold(value).trim();
}

/** Texto pesquisável: pontuação vira espaço e há espaço nas pontas. */
function searchable(value) {
  return ` ${fold(value).replace(/[^a-z0-9]+/g, ' ')} `;
}

function slug(value) {
  return normalize(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

/** Procura no catálogo por id ou rótulo (sem acento/caixa). */
function findCatalogEntry(value) {
  const key = normalize(value);
  if (!key) return null;
  if (BY_ID.has(key)) return BY_ID.get(key);
  return CATALOG.find((category) => normalize(category.label) === key) || null;
}

function fromValue(value, source) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  const known = findCatalogEntry(raw);
  if (known) return { id: known.id, label: known.label, icon: known.icon, order: known.order, source };
  const id = slug(raw);
  if (!id) return null;
  return { id, label: raw.slice(0, 60), icon: '◆', order: 80, source };
}

/**
 * Pontua cada categoria pelas palavras-chave encontradas no nome e na
 * descrição. Empate fica com a primeira do catálogo.
 */
function inferCategory(agent) {
  const haystack = searchable(`${agent.name || ''} ${agent.description || ''}`);
  let best = null;
  let bestScore = 0;
  for (const category of CATALOG) {
    let score = 0;
    for (const keyword of category.keywords) {
      if (haystack.includes(fold(keyword))) score += 1;
    }
    if (score > bestScore) {
      best = category;
      bestScore = score;
    }
  }
  return best;
}

function resolveCategory(agent, overrideValue) {
  const manual = fromValue(overrideValue, 'manual');
  if (manual) return manual;

  const declared = fromValue(agent.category, 'arquivo');
  if (declared) return declared;

  if (agent.origin === 'builtin') {
    const builtin = BY_ID.get('opencode');
    return { id: builtin.id, label: builtin.label, icon: builtin.icon, order: builtin.order, source: 'embutido' };
  }

  const inferred = inferCategory(agent);
  if (inferred) {
    return { id: inferred.id, label: inferred.label, icon: inferred.icon, order: inferred.order, source: 'inferida' };
  }

  const fallback = BY_ID.get('outros');
  return { id: fallback.id, label: fallback.label, icon: fallback.icon, order: fallback.order, source: 'padrão' };
}

/** Lista ordenada das categorias em uso, com contagem de agentes visíveis. */
function summarizeCategories(agents) {
  const map = new Map();
  for (const agent of agents) {
    if (agent.hidden) continue;
    const current = map.get(agent.category) || {
      id: agent.category,
      label: agent.categoryLabel,
      icon: agent.categoryIcon,
      order: agent.categoryOrder,
      count: 0,
    };
    current.count += 1;
    map.set(agent.category, current);
  }
  return Array.from(map.values()).sort(
    (a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'),
  );
}

module.exports = {
  CATALOG,
  resolveCategory,
  inferCategory,
  summarizeCategories,
  _private: { normalize, searchable, slug, findCatalogEntry },
};
