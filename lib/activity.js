'use strict';

const path = require('node:path');

/** Texto curto, numa linha só. */
function shortText(value, max = 60) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Frase curta para o status ao vivo. Usa o nome real da ferramenta quando o
 * servidor o informou (session.tool.input.started).
 */
function inferToolDetail(input = {}, toolName = null) {
  const name = toolName ? String(toolName) : '';
  const lower = name.toLowerCase();
  const file = input.filePath || input.file_path || input.path || input.file;
  if (input.command) return `rodando ${shortText(input.command, 48)}`;
  if (file) {
    const base = path.basename(String(file));
    if (/^(read|view|cat)$/.test(lower)) return `lendo ${base}`;
    if (/^(write|create)$/.test(lower)) return `criando ${base}`;
    return `editando ${base}`;
  }
  if (input.pattern || input.query) {
    return `buscando ${shortText(input.pattern || input.query, 40)}`;
  }
  if (lower === 'task' || input.subagent_type || input.subagentType) {
    return `delegando a ${input.subagent_type || input.subagentType || 'subagente'}`;
  }
  if (input.url) return `acessando ${shortText(input.url, 48)}`;
  if (name) return `usando ${name}`;
  return 'usando ferramenta';
}

module.exports = { shortText, inferToolDetail };
