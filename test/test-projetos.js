/* Testes da Tela 02 — Projetos, clientes de obras e regras de status/papéis. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const app = require(path.join(__dirname, '..', 'app.js'));
const clientSource = fs.readFileSync(path.join(__dirname, '..', 'supabase-client.js'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const styleSource = fs.readFileSync(path.join(__dirname, '..', 'style.css'), 'utf8');
const htmlSource = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

let checks = 0;
function check(label, actual, expected) {
  assert.deepStrictEqual(actual, expected, label);
  checks++;
  console.log('  OK  ' + label);
}
function storage() {
  const data = {};
  return {
    getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem: function (key, value) { data[key] = String(value); },
    removeItem: function (key) { delete data[key]; }
  };
}
function response(data, status) {
  return {
    ok: status === undefined || (status >= 200 && status < 300),
    status: status || 200,
    text: function () { return Promise.resolve(data === null ? '' : JSON.stringify(data)); }
  };
}
function setup(fetchImpl) {
  const win = {
    CZZ_GESTAO_CONFIG: { SUPABASE_URL: 'https://example.supabase.co/', SUPABASE_ANON_KEY: 'public-key' },
    localStorage: storage(),
    fetch: fetchImpl
  };
  vm.runInNewContext(clientSource, { window: win, Promise: Promise, Object: Object, JSON: JSON, Date: Date });
  win.localStorage.setItem('czz-gestao-sessao-remota', JSON.stringify({
    access_token: 'access-original', refresh_token: 'refresh-original',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: 'user-123' }
  }));
  return { win: win, api: win.CZZSupabase };
}

async function run() {
  console.log('=== Cliente — métodos de obras ===');
  {
    const calls = [];
    const ctx = setup(function (url, options) {
      calls.push({ url: url, options: options });
      if (url.indexOf('/perfis') !== -1) {
        return Promise.resolve(response([{ usuario_id: 'p-1', nome: 'Ana', papel: 'gestor' }]));
      }
      if (options.method === 'POST') return Promise.resolve(response([{ id: 'obra-nova', projeto: 'Nova' }]));
      if (options.method === 'PATCH') return Promise.resolve(response([{ id: 'obra-1', status: 'arquivada' }]));
      return Promise.resolve(response([{ id: 'obra-1', projeto: 'A', status: 'ativa' }]));
    });
    const listed = await ctx.api.listarObras('ativa');
    check('listarObras usa status e ordenação',
      calls[0].url,
      'https://example.supabase.co/rest/v1/obras?status=eq.ativa&order=atualizado_em.desc');
    check('listarObras retorna array', listed[0].projeto, 'A');

    const criada = await ctx.api.criarObra({ projeto: 'Nova', status: 'ativa' });
    check('criarObra usa POST', calls.find(function (call) { return call.options.method === 'POST'; }).options.method, 'POST');
    check('criarObra adiciona criado_por',
      JSON.parse(calls.find(function (call) { return call.options.method === 'POST'; }).options.body).criado_por,
      'p-1');
    check('criarObra gera id estável',
      typeof criada.id === 'string', true);
    const payloadId = JSON.parse(calls.find(function (call) {
      return call.options.method === 'POST';
    }).options.body);
    check('criarObra envia payload com id',
      typeof payloadId.id === 'string', true);

    await ctx.api.atualizarObra('obra-1', { status: 'arquivada' });
    const patch = calls.find(function (call) { return call.options.method === 'PATCH'; });
    check('atualizarObra usa PATCH no id',
      patch.url, 'https://example.supabase.co/rest/v1/obras?id=eq.obra-1');
    check('atualizarObra adiciona editado_por',
      JSON.parse(patch.options.body).editado_por, 'p-1');
    check('nenhum DELETE é emitido',
      calls.some(function (call) { return call.options.method === 'DELETE'; }), false);
  }
  {
    const ctx = setup(function () { return Promise.reject(new Error('offline')); });
    let networkError = '';
    try { await ctx.api.listarObras('ativa'); } catch (err) { networkError = err.message; }
    check('erro de rede é tratável', networkError.indexOf('offline') !== -1 || networkError.length > 0, true);
  }
  {
    const ctx = setup(function () { return Promise.resolve(response({ msg: 'RLS negou operação' }, 403)); });
    let rlsError = '';
    try { await ctx.api.listarObras('ativa'); } catch (err) { rlsError = err.message; }
    check('erro RLS é retornado em português claro',
      rlsError, 'RLS negou operação');
  }

  console.log('=== Regras da Tela 02 ===');
  const obras = [
    { id: '1', projeto: 'Beta', obra: 'Fundação Sul', contrato_numero: 'CT-2', status: 'ativa', atualizado_em: '2026-12-20T10:00:00Z' },
    { id: '2', projeto: 'Alfa', obra: 'Linha Norte', contrato_numero: 'CT-1', status: 'pausada', atualizado_em: '2026-12-25T10:00:00Z' },
    { id: '3', projeto: 'Concluída', obra: 'Antiga', contrato_numero: 'CT-9', status: 'arquivada', atualizado_em: '2026-12-24T10:00:00Z' }
  ];
  check('ativos excluem arquivada',
    app.obrasAtivas(obras).map(function (obra) { return obra.id; }), ['1', '2']);
  check('arquivada fica fora da lista ativa',
    app.obrasAtivas(obras).some(function (obra) { return obra.status === 'arquivada'; }), false);
  check('busca por projeto',
    app.filtrarObras(obras, 'alfa').length, 1);
  check('busca por obra',
    app.filtrarObras(obras, 'fundação').length, 1);
  check('busca por contrato',
    app.filtrarObras(obras, 'CT-1')[0].projeto, 'Alfa');
  check('ordenação por nome',
    app.ordenarObras(obras, 'nome').map(function (obra) { return obra.projeto; }),
    ['Alfa', 'Beta', 'Concluída']);
  check('ordenação por atualização',
    app.ordenarObras(obras, 'atualizado').map(function (obra) { return obra.id; }),
    ['2', '3', '1']);
  check('mapeamento banco → ficha local',
    app.obraParaProjetoLocal({
      projeto: 'Canopus', contrato_numero: 'CT-77', obra: '4G',
      inicio_obra: '2026-01-01', termino_obra: '2026-12-31', data_relatorio: '2026-06-01'
    }).contratoNumero, 'CT-77');

  global.window = { CZZSupabase: {} };
  global.window.USUARIO_ATUAL = { papel: 'consulta' };
  check('consulta não cria obra', app.pode('criar-obra'), false);
  check('consulta não edita obra', app.pode('editar-obra'), false);
  check('consulta não arquiva', app.pode('arquivar'), false);
  check('consulta não restaura', app.pode('restaurar'), false);
  global.window.USUARIO_ATUAL = { papel: 'operador' };
  check('operador não cria obra', app.pode('criar-obra'), false);
  check('operador não edita obra', app.pode('editar-obra'), false);
  global.window.USUARIO_ATUAL = { papel: 'gestor' };
  check('gestor cria obra', app.pode('criar-obra'), true);
  check('gestor edita obra', app.pode('editar-obra'), true);
  check('gestor arquiva', app.pode('arquivar'), true);
  check('gestor restaura', app.pode('restaurar'), true);
  global.window.USUARIO_ATUAL = { papel: 'mestre' };
  check('mestre arquiva', app.pode('arquivar'), true);
  check('mestre restaura', app.pode('restaurar'), true);
  delete global.window;

  console.log('=== Emendas de apresentação da revisão ===');
  check('E4: arquivar/restaurar sem modal e com Desfazer',
    !appSource.includes("window.confirm('Arquivar") &&
      !appSource.includes("window.confirm('Restaurar") &&
      appSource.includes('data-project-action="undo"') &&
      appSource.includes('supabase.atualizarObra(undo.id, { status: undo.status })'),
    true);
  check('E1: título exibe contagem de ativos/arquivados',
    appSource.includes("'Projetos · ' + remoteProjectUi.obras.length + ' ativos'") &&
      appSource.includes("'Projetos Arquivados · ' + remoteProjectUi.obras.length"),
    true);
  check('E2: selo por status colorido e card mostra Cliente com Obra',
    appSource.includes('project-status-badge') &&
      appSource.includes(' · Cliente: ') &&
      styleSource.includes('.status-ativa') &&
      styleSource.includes('.status-pausada') &&
      styleSource.includes('.status-concluida') &&
      styleSource.includes('.status-arquivada'),
    true);
  check('E3: carregamento, erro e botão Tentar de novo',
    appSource.includes('Carregando projetos…') &&
      appSource.includes('Tentar de novo') &&
      appSource.includes("if (action === 'retry')"),
    true);
  check('E5: ficha separa Identificação de Prazos e status',
    appSource.includes('Identificação') &&
      appSource.includes('Prazos e status'),
    true);
  check('E6: Abrir projeto primário no topo e Salvo às HH:MM; Arquivar discreto',
    appSource.includes('project-expand-top') &&
      appSource.includes('Salvo às ') &&
      appSource.includes('class="btn-tertiary" data-project-action="archive"'),
    true);
  check('E7: busca sticky, contador de resultados e alvos de 44px',
    styleSource.includes('position: sticky') &&
      appSource.includes("' resultados</p>'") &&
      styleSource.includes('min-height: 44px'),
    true);
  check('E9: faixa contextual mostra nome da obra no import e no app',
    htmlSource.includes('id="remote-context-import"') &&
      htmlSource.includes('id="remote-context-app"') &&
      appSource.includes("el('remote-context-import').textContent") &&
      appSource.includes("el('remote-context-app').textContent"),
    true);
  check('Issue 39: Abrir vira ação primária e Detalhes só expandir',
    appSource.includes('data-project-action="open"') &&
      appSource.includes('>Abrir</button>') &&
      appSource.includes('>Detalhes</button>') &&
      appSource.includes("action === 'toggle'"),
    true);
  check('Issue 39: entrada remota usa o painel com ou sem cronograma',
    appSource.includes('function abrirProjetoRemoto(obra)') &&
      appSource.includes('appScreen.hidden = false') &&
      appSource.includes('renderNoSchedulePanel') &&
      appSource.includes('importScreen.hidden = true'),
    true);
  check('Issue 39: painel oferece dados editáveis e importação',
    htmlSource.includes('id="remote-edit-project"') &&
      htmlSource.includes('id="remote-import-cronograma"') &&
      appSource.includes('function renderRemoteProjectData') &&
      appSource.includes('Importar cronograma'),
    true);
  check('Issue 39: cache novo e regra de bump',
    fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8').includes('abrir-projeto-20261225') &&
      fs.readFileSync(path.join(__dirname, '..', 'AGENTS.md'), 'utf8').includes('Toda entrega que altera arquivos do app'),
    true);

  console.log('\nTODOS OS TESTES PASSARAM (' + checks + ' verificacoes)');
}

run().catch(function (err) {
  console.error(err.stack || err);
  process.exitCode = 1;
});
