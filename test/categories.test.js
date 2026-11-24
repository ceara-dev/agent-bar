'use strict';

process.env.OPENCODE_BIN = '/bin/true';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveCategory, inferCategory, summarizeCategories } = require('../lib/categories');
const { discoverAll } = require('../lib/discovery');

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

test('infere a categoria pelas palavras-chave da descrição', () => {
  const cases = [
    ['prometeu', 'QA mobile autônomo em dispositivos reais; reproduz bugs e coleta evidências.', 'qa'],
    ['atlas', 'Mapeia o app e produz o plano de desenvolvimento, backlog e sprints.', 'planejamento'],
    ['flux', 'Especialista em UI/UX mobile com Flutter: telas, widgets e design system.', 'ui'],
    ['cajueiro', 'Consulta somente leitura: lista protocolos e gera relatórios.', 'dados'],
    ['dedalo', 'Mapeia regras de CRUD e documenta o domínio da API.', 'analise'],
  ];
  for (const [name, description, expected] of cases) {
    assert.equal(inferCategory({ name, description })?.id, expected, name);
  }
});

test('palavras curtas não casam dentro de outras palavras', () => {
  // "especialista" não é "spec"; "sistema" não é "tema"; "build" não é "ui".
  assert.notEqual(inferCategory({ name: 'x', description: 'Especialista do sistema' })?.id, 'planejamento');
  assert.equal(inferCategory({ name: 'x', description: 'Atende o sistema inteiro' }), null);
  assert.equal(inferCategory({ name: 'rebuild', description: '' }), null);
});

test('prioridade: agents.json > frontmatter > embutido > inferida > outros', () => {
  const agent = { name: 'qa-bot', description: 'Roda testes', origin: 'project', category: 'dados' };
  assert.deepEqual(
    [resolveCategory(agent, 'ui').id, resolveCategory(agent, 'ui').source],
    ['ui', 'manual'],
  );
  assert.equal(resolveCategory(agent, null).id, 'dados');
  assert.equal(resolveCategory(agent, null).source, 'arquivo');
  assert.equal(resolveCategory({ ...agent, category: null }, null).id, 'qa');
  assert.equal(resolveCategory({ ...agent, category: null }, null).source, 'inferida');
  assert.equal(resolveCategory({ name: 'build', description: 'Executa testes', origin: 'builtin' }).id, 'opencode');
  assert.equal(resolveCategory({ name: 'z', description: '', origin: 'project' }).id, 'outros');
});

test('aceita rótulo do catálogo sem acento e rótulo livre', () => {
  assert.equal(resolveCategory({ name: 'a' }, 'Analise e documentacao').id, 'analise');
  const custom = resolveCategory({ name: 'a' }, 'Infra & Deploy');
  assert.equal(custom.id, 'infra-deploy');
  assert.equal(custom.label, 'Infra & Deploy');
});

test('resume categorias em uso, ignorando ocultos, na ordem do catálogo', () => {
  const agents = [
    { name: 'a', hidden: false, category: 'qa', categoryLabel: 'QA e testes', categoryIcon: '🧪', categoryOrder: 50 },
    { name: 'b', hidden: false, category: 'qa', categoryLabel: 'QA e testes', categoryIcon: '🧪', categoryOrder: 50 },
    { name: 'c', hidden: false, category: 'planejamento', categoryLabel: 'Planejamento', categoryIcon: '🧭', categoryOrder: 10 },
    { name: 'd', hidden: true, category: 'dados', categoryLabel: 'Dados e consultas', categoryIcon: '📊', categoryOrder: 60 },
  ];
  assert.deepEqual(
    summarizeCategories(agents).map((item) => [item.id, item.count]),
    [['planejamento', 1], ['qa', 2]],
  );
});

test('descoberta aplica categoria do agents.json, do frontmatter e dos embutidos', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-bar-cat-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectDir = path.join(root, 'project');
  const atlasDir = path.join(root, 'agent-bar');
  process.env.OPENCODE_CONFIG_DIR = path.join(root, 'global');

  write(
    path.join(projectDir, '.opencode', 'agents', 'ariadne.md'),
    '---\ndescription: Sessões de teste exploratório\nmode: all\n---\nx\n',
  );
  write(
    path.join(projectDir, '.opencode', 'agents', 'flux.md'),
    '---\ndescription: Telas Flutter\ncategory: Infra & Deploy\nmode: all\n---\nx\n',
  );
  write(
    path.join(projectDir, '.opencode', 'agents', 'atlas.md'),
    '---\ndescription: Qualquer coisa\nmode: all\n---\nx\n',
  );
  write(
    path.join(atlasDir, 'agents.json'),
    JSON.stringify({
      atlas: { category: 'planejamento', mascot: { shape: 'blob', accessory: 'antenna' } },
      flux: { mascot: ['inválido'] },
    }),
  );

  const snapshot = await discoverAll({ projectDir, atlasDir });
  const byName = new Map(snapshot.agents.map((agent) => [agent.name, agent]));

  assert.equal(byName.get('atlas').category, 'planejamento');
  assert.equal(byName.get('atlas').categorySource, 'manual');
  assert.equal(byName.get('flux').category, 'infra-deploy');
  assert.equal(byName.get('flux').categorySource, 'arquivo');
  assert.equal(byName.get('ariadne').category, 'qa');
  assert.equal(byName.get('ariadne').categorySource, 'inferida');
  assert.equal(byName.get('build').category, 'opencode');
  assert.equal('categoryOverride' in byName.get('atlas'), false);
  assert.deepEqual(byName.get('atlas').mascot, { shape: 'blob', accessory: 'antenna' });
  assert.equal(byName.get('flux').mascot, undefined);

  const ids = snapshot.categories.map((item) => item.id);
  assert.deepEqual(ids, ['planejamento', 'qa', 'infra-deploy', 'opencode']);
});
