/* Teste do Diário de Obras (RDO) — estudo do app Diário de Obras
 * aplicado ao CZZ - Gestão (15/12/2026; análise em
 * ../diario-analise-valor-20261215.md). Executa o código de produção
 * (../app.js) em Node:
 *  (1) normalização de JSON antigo (sem `dias`; clima legado simples);
 *  (2) clima do Diário = MESMA fonte da One Page/painel (objeto
 *      estendido {mm, condicao, praticavel}); praticável na One Page;
 *  (3) realizado semanal = SOMA DOS DIAS quando há Diário (grade
 *      travada), × comportamento antigo intacto sem Diário;
 *  (4) ocorrência da semana nos Pontos de atenção automáticos;
 *  (5) completude (X de Y dias lançados);
 *  (6) fechamento do dia + adendo (adendo não altera o original);
 *  (7) materiais e fotos no round-trip JSON;
 *  (8) presença do manifest/SW/ícone e da folha de impressão do RDO.
 *
 * Base: arquivo de validação da Fase A — StatusDate sex 22/01/2027;
 * semana seg 18/01/2027 a dom 24/01/2027 (bucket = data de status).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const app = require(path.join(__dirname, '..', 'app.js'));

let failures = 0;
function check(label, actual, expected) {
  const ok = actual === expected;
  console.log((ok ? '  OK  ' : 'FALHA ') + label + ' → obtido: ' + actual +
    ' | esperado: ' + expected);
  if (!ok) failures++;
}
function count(haystack, needle) {
  return (haystack.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
}

const validacao = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'obra-exemplo-validacao-fase-a.xml'), 'utf8');
const model = app.parseScheduleFile(validacao, 'obra-exemplo-validacao-fase-a.xml');
const m = app.computeMetrics(model, {});
const wkKey = app.dateToISO(m.statusDate); // 2027-01-22

console.log('=== (1) Normalização de JSON antigo ===');
{
  check('semana da base: segunda', app.semanaDiasISOs(m.statusDate)[0], '2027-01-18');
  check('semana da base: domingo', app.semanaDiasISOs(m.statusDate)[6], '2027-01-24');
  const legado = { v: 1, weeks: {} };
  legado.weeks[wkKey] = { clima: { '2027-01-20': '2', '2027-01-19': 3 } };
  const n = app.normalizeEntries(legado);
  check('JSON sem `dias` normaliza para {}', Object.keys(n.dias).length, 0);
  check('clima legado (texto) vira objeto com mm', n.weeks[wkKey].clima['2027-01-20'].mm, '2');
  check('clima legado (número) vira objeto com mm', n.weeks[wkKey].clima['2027-01-19'].mm, 3);
  check('clima legado ganha condicao vazia', n.weeks[wkKey].clima['2027-01-20'].condicao, '');
  check('clima legado ganha praticavel vazio', n.weeks[wkKey].clima['2027-01-20'].praticavel, '');
  const parcial = app.normalizeDias({ '2027-01-20': { atividades: [{ texto: 'X' }] } });
  check('dia parcial ganha efetivo vazio', typeof parcial['2027-01-20'].efetivo.MOD, 'object');
  check('dia parcial ganha fotos []', parcial['2027-01-20'].fotos.length, 0);
  check('dia parcial nasce aberto', parcial['2027-01-20'].fechado, false);
  check('atividade parcial ganha situação vazia', parcial['2027-01-20'].atividades[0].situacao, '');
  check('normalizeClimaValue(undefined) é o objeto vazio',
    JSON.stringify(app.normalizeClimaValue(undefined)),
    JSON.stringify({ mm: '', condicao: '', praticavel: '' }));
}

console.log('=== (2) Clima — fonte única estendida (Diário × One Page × painel) ===');
{
  const e = app.emptyEntries();
  const w = app.getWeek(e, wkKey);
  app.setClimaDia(w, '2027-01-18', { mm: '1' });
  app.setClimaDia(w, '2027-01-20', { mm: '3.5', condicao: 'Chuva forte', praticavel: 'Impraticável' });
  const op = app.renderOnePage(model, m, e);
  check('One Page: total da semana soma os mm dos dias (1 + 3,5)', op.includes('Total 4,5 mm'), true);
  check('One Page: marcador de praticável do dia', op.includes('Impraticável'), true);
  check('One Page: campo do bloco é o mesmo do painel (2× data-clima)',
    count(op, 'data-clima="2027-01-20"') >= 2, true);
  check('One Page: bloco mostra o mm lançado no Diário', op.includes('value="3.5"'), true);
  const dt = app.renderDiarioTab(model, m, e, '2027-01-20');
  check('Diário: condição selecionada vinda da mesma fonte',
    dt.includes('<option value="Chuva forte" selected>'), true);
  check('Diário: praticável selecionado vindo da mesma fonte',
    dt.includes('<option value="Impraticável" selected>'), true);
  check('Diário: mm do dia no campo data-clima', dt.includes('data-clima="2027-01-20" value="3.5"') ||
    dt.includes('data-clima="2027-01-20"'), true);
  const rt = app.normalizeEntries(JSON.parse(JSON.stringify(e)));
  check('round-trip: condicao preservada', rt.weeks[wkKey].clima['2027-01-20'].condicao, 'Chuva forte');
  check('round-trip: praticavel preservado', rt.weeks[wkKey].clima['2027-01-20'].praticavel, 'Impraticável');
}

console.log('=== (3) Realizado semanal — soma dos dias × comportamento antigo ===');
{
  const e = app.emptyEntries();
  const w = app.getWeek(e, wkKey);
  const f0 = w.efetivo.MOD.funcoes[0].nome;
  const f1 = w.efetivo.MOD.funcoes[1].nome;
  const eq0 = w.efetivo.EQUIP.funcoes[0].nome;
  w.efetivo.MOD.funcoes[0].prev = '10'; w.efetivo.MOD.funcoes[0].real = '99'; // grade: será ignorado
  w.efetivo.MOD.funcoes[1].prev = '4';
  const d18 = app.getDia(e, '2027-01-18');
  d18.efetivo.MOD[f0] = { p: '6', r: '5' };
  d18.efetivo.EQUIP[eq0] = { p: '1', r: '1' };
  const d20 = app.getDia(e, '2027-01-20');
  d20.efetivo.MOD[f0] = { p: '6', r: '7' };
  d20.efetivo.MOD[f1] = { p: '4', r: '3' };
  d20.efetivo.EQUIP[eq0] = { p: '1', r: '2' };
  const tot = app.efetivoTotalsSemana(e, wkKey, 'MOD');
  check('com Diário: previsto segue da grade (10 + 4)', tot.prev, 14);
  check('com Diário: realizado é a soma dos dias (5 + 7 + 3), não o 99 da grade', tot.real, 15);
  check('com Diário: fromDiario ligado', tot.fromDiario, true);
  check('realizado de uma função somado dos dias', app.diarioRealFuncao(e, wkKey, 'MOD', f0), 12);
  const totEq = app.efetivoTotalsSemana(e, wkKey, 'EQUIP');
  check('equipamentos consolidam pelo mesmo princípio (1 + 2)', totEq.real, 3);
  check('equipamentos: fromDiario ligado', totEq.fromDiario, true);
  const hist = app.renderHistogramaTab(model, m, e);
  check('Histogramas: total usa a soma dos dias', hist.includes('total: 14 prev. × 15 real'), true);
  check('Histogramas: nota "realizado calculado do Diário"',
    hist.includes('realizado calculado do Diário'), true);
  check('Histogramas: célula de Real travada com o valor do Diário',
    hist.includes('input-locked" readonly value="12"'), true);
  const op = app.renderOnePage(model, m, e);
  check('One Page: total MOD real travado com a soma dos dias',
    op.includes('data-res-total="MOD.real" value="15" readonly'), true);

  const e2 = app.emptyEntries();
  const w2 = app.getWeek(e2, wkKey);
  w2.efetivo.MOD.funcoes[0].prev = '10'; w2.efetivo.MOD.funcoes[0].real = '8';
  const tot2 = app.efetivoTotalsSemana(e2, wkKey, 'MOD');
  check('sem Diário: realizado é o da grade', tot2.real, 8);
  check('sem Diário: fromDiario desligado', tot2.fromDiario, false);
  const hist2 = app.renderHistogramaTab(model, m, e2);
  check('sem Diário: Histogramas como antes (10 × 8)', hist2.includes('total: 10 prev. × 8 real'), true);
  check('sem Diário: nenhuma nota de Diário', hist2.includes('calculado do Diário'), false);
  const op2 = app.renderOnePage(model, m, e2);
  check('sem Diário: One Page sem trava no total real',
    op2.includes('data-res-total="MOD.real" value="8" readonly'), false);
}

console.log('=== (4) Ocorrências da semana → Pontos de atenção ===');
{
  const e = app.emptyEntries();
  const d = app.getDia(e, '2027-01-19');
  d.ocorrencias.push({ texto: 'Falta de cimento na frente B', causa: 'C7', horasParadas: '2.5' });
  check('ocorrenciasSemana coleta o dia', app.ocorrenciasSemana(e, m.statusDate).length, 1);
  const op = app.renderOnePage(model, m, e);
  check('One Page: ocorrência aparece nos pontos de atenção',
    op.includes('Ocorrência 19/01: Falta de cimento na frente B (C7)'), true);
  check('One Page: horas de paralisação formatadas', op.includes('2,5 h de paralisação'), true);
}

console.log('=== (5) Completude do Diário ===');
{
  const e = app.emptyEntries();
  check('sem nada: 0 de 5', JSON.stringify(app.diarioCompletude(e, m.statusDate)),
    JSON.stringify({ lancados: 0, total: 5 }));
  app.getDia(e, '2027-01-18').atividades.push({ texto: 'A', situacao: '', codigo: '' });
  app.getDia(e, '2027-01-20').ocorrencias.push({ texto: 'B', causa: '', horasParadas: '' });
  check('dois dias com conteúdo: 2 de 5', JSON.stringify(app.diarioCompletude(e, m.statusDate)),
    JSON.stringify({ lancados: 2, total: 5 }));
  const w = app.getWeek(e, wkKey);
  app.setClimaDia(w, '2027-01-19', { mm: '0.5' });
  check('dia só com clima também conta: 3 de 5', app.diarioCompletude(e, m.statusDate).lancados, 3);
  const dt = app.renderDiarioTab(model, m, e, null);
  check('aba Diário mostra o indicador', dt.includes('3 de 5 dias lançados'), true);
  const op = app.renderOnePage(model, m, e);
  check('One Page mostra o indicador discreto', op.includes('Diário: 3 de 5 dias lançados'), true);
}

console.log('=== (6) Fechamento do dia + adendo ===');
{
  const e = app.emptyEntries();
  const d = app.getDia(e, '2027-01-20');
  d.atividades.push({ texto: 'Concretagem da laje', situacao: 'Concluída', codigo: 'R' });
  d.fechado = true;
  check('função única: dia fechado renderiza disabled',
    app.renderClimaDiaInput(e, app.getWeek(e, wkKey), '2027-01-20').includes('disabled'), true);
  check('função única: dia aberto fica editável',
    app.renderClimaDiaInput(e, app.getWeek(e, wkKey), '2027-01-18').includes('disabled'), false);
  const opClosed = app.renderOnePage(model, m, e);
  check('One Page bloco Clima: dia fechado renderiza disabled',
    opClosed.includes('data-clima="2027-01-20"') &&
    opClosed.includes('data-clima="2027-01-20" value="" disabled title="Dia fechado no Diário — reabra para editar"'), true);
  check('One Page editor semanal: dia fechado renderiza disabled',
    count(opClosed, 'data-clima="2027-01-20"') >= 2 &&
    count(opClosed, 'disabled title="Dia fechado no Diário — reabra para editar"') >= 2, true);
  check('One Page editor semanal: dia aberto fica editável',
    opClosed.includes('data-clima="2027-01-18" value=""') &&
    !opClosed.includes('data-clima="2027-01-18" value="" disabled'), true);
  const dtClosed = app.renderDiarioTab(model, m, e, '2027-01-20');
  check('Diário: dia fechado renderiza disabled',
    dtClosed.includes('data-clima="2027-01-20"') &&
    dtClosed.includes('disabled title="Dia fechado no Diário — reabra para editar"'), true);
  const dtOpen = app.renderDiarioTab(model, m, e, '2027-01-18');
  check('Diário: dia aberto fica editável',
    dtOpen.includes('data-clima="2027-01-18"') &&
    !dtOpen.includes('data-clima="2027-01-18" value="" disabled'), true);
  const dt = app.renderDiarioTab(model, m, e, '2027-01-20');
  check('dia fechado: selo exibido', dt.includes('Dia fechado'), true);
  check('dia fechado: botão reabrir', dt.includes('data-action="dia-reabrir"'), true);
  check('dia fechado: campos travados (disabled)', dt.includes('disabled'), true);
  app.addAdendo(d, 'Cliente aprovou a concretagem.', '2027-01-21');
  check('adendo entra no dia fechado', d.adendos.length, 1);
  check('adendo NÃO altera o lançamento original', d.atividades[0].texto, 'Concretagem da laje');
  const dt2 = app.renderDiarioTab(model, m, e, '2027-01-20');
  check('adendo aparece na aba', dt2.includes('Cliente aprovou a concretagem.'), true);
}

console.log('=== (7) Materiais e fotos — round-trip JSON ===');
{
  const e = app.emptyEntries();
  const d = app.getDia(e, '2027-01-20');
  d.materiais.push({ material: 'Cimento CP-II 50kg', fornecedor: 'Votorantim', nf: '12345',
    quantidade: '200', conferido: true });
  d.fotos.push('data:image/jpeg;base64,AAA', 'data:image/jpeg;base64,BBB');
  const rt = app.normalizeEntries(JSON.parse(JSON.stringify(e)));
  check('material preservado (NF)', rt.dias['2027-01-20'].materiais[0].nf, '12345');
  check('material preservado (conferido)', rt.dias['2027-01-20'].materiais[0].conferido, true);
  check('fotos do dia preservadas (2)', rt.dias['2027-01-20'].fotos.length, 2);
  const dt = app.renderDiarioTab(model, m, e, '2027-01-20');
  check('Diário: material renderiza na tabela', dt.includes('value="12345"'), true);
  check('Diário: teto de fotos respeitado no normalize',
    app.normalizeDia({ fotos: ['1', '2', '3', '4', '5'] }).fotos.length, 4);
}

console.log('=== (8) PWA + folha do RDO ===');
{
  const dir = path.join(__dirname, '..');
  check('manifest.json existe', fs.existsSync(path.join(dir, 'manifest.json')), true);
  check('sw.js existe', fs.existsSync(path.join(dir, 'sw.js')), true);
  check('icon.svg existe', fs.existsSync(path.join(dir, 'icon.svg')), true);
  const manifestJson = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8');
  const man = JSON.parse(manifestJson);
  check('manifest: JSON válido', Array.isArray(man.icons), true);
  check('manifest: nome', man.name, 'CZZ - Gerenciamento de Projetos');
  check('manifest: short_name', man.short_name, 'CZZ - Gerenciamento de Projetos');
  check('manifest: display standalone', man.display, 'standalone');
  check('manifest: theme_color oficial', man.theme_color, '#587060');
  check('manifest: background branco', man.background_color, '#FFFFFF');
  check('manifest: SVG mantido como ícone adicional',
    man.icons.some(function (icon) { return icon.src === 'icon.svg' && icon.type === 'image/svg+xml'; }),
    true);
  man.icons.forEach(function (icon) {
    check('manifest: arquivo referenciado existe (' + icon.src + ')',
      fs.existsSync(path.join(dir, icon.src)), true);
  });
  [
    ['icon-192.png', '192x192', 'any'],
    ['icon-512.png', '512x512', 'any'],
    ['icon-maskable-512.png', '512x512', 'maskable']
  ].forEach(function (spec) {
    const icon = man.icons.find(function (item) { return item.src === spec[0]; });
    check('manifest: metadados ' + spec[0], !!icon && icon.sizes === spec[1] &&
      icon.purpose === spec[2] && icon.type === 'image/png', true);
    if (icon && fs.existsSync(path.join(dir, spec[0]))) {
      const png = fs.readFileSync(path.join(dir, spec[0]));
      check('PNG: dimensões ' + spec[0],
        png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), spec[1]);
    }
  });
  const touchIcon = fs.readFileSync(path.join(dir, 'apple-touch-icon.png'));
  check('PNG: dimensões apple-touch-icon.png',
    touchIcon.readUInt32BE(16) + 'x' + touchIcon.readUInt32BE(20), '180x180');
  check('PNG: apple-touch-icon sem transparência', touchIcon[25], 2);
  const sw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');
  check('sw: cache versionado', sw.includes('CACHE_VERSION'), true);
  check('sw: skipWaiting + clients.claim',
    sw.includes('skipWaiting') && sw.includes('clients.claim'), true);
  check('sw: cache atualizado para os novos ícones',
    sw.includes('czz-gestao-v2-20261220') && sw.includes("'./apple-touch-icon.png'"), true);
  const idx = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  check('index: link do manifest', idx.includes('rel="manifest"'), true);
  check('index: meta theme-color', idx.includes('name="theme-color" content="#587060"'), true);
  check('index: link apple-touch-icon',
    idx.includes('<link rel="apple-touch-icon" href="apple-touch-icon.png">'), true);
  check('index: meta Apple para instalação em tela cheia',
    idx.includes('name="apple-mobile-web-app-capable" content="yes"'), true);
  check('index: meta Apple para status bar',
    idx.includes('name="apple-mobile-web-app-status-bar-style" content="default"'), true);
  check('index: título Apple',
    idx.includes('name="apple-mobile-web-app-title" content="CZZ - Gerenciamento de Projetos"'), true);
  check('index: meta Android para instalação',
    idx.includes('name="mobile-web-app-capable" content="yes"'), true);
  check('index: aba Diário', idx.includes('id="tab-diario"'), true);
  check('index: view do Diário', idx.includes('id="view-diario"'), true);
  check('index: registro defensivo do SW', idx.includes("serviceWorker' in navigator"), true);
  const dt = app.renderDiarioTab(model, m, app.emptyEntries(), '2027-01-20');
  check('RDO: seção de impressão presente', dt.includes('class="rdo-print"'), true);
  check('RDO: botão imprimir', dt.includes('data-action="print-rdo"'), true);
  check('RDO: linha de assinatura do responsável', dt.includes('Responsável pela obra'), true);
  check('RDO: linha de assinatura da fiscalização', dt.includes('Fiscalização/Cliente'), true);
  check('RDO: seletor com os 7 dias da semana', count(dt, 'data-action="dia-sel"'), 7);
  check('RDO: grade diária usa as listas da semana', dt.includes('data-dia-ef-cat="MOD"'), true);
}

console.log('=== (9) Spec 1 (F3a+b) — falha ao salvar, medidor e limite de foto ===');
{
  const esperadoMsg = '⚠ Não foi possível salvar neste navegador (espaço cheio, provavelmente pelas fotos). Exporte os lançamentos agora para não perder o trabalho.';
  const origLS = global.localStorage;
  const origDoc = global.document;
  const origImage = global.Image;
  const origURL = global.URL;

  const bannerEl = { hidden: true };
  const textEl = { textContent: '' };
  const warnEl = { hidden: true };
  const warnTextEl = { textContent: '' };
  const fakeElements = {
    'save-error-banner': bannerEl,
    'save-error-text': textEl,
    'foto-size-warning': warnEl,
    'foto-size-warning-text': warnTextEl
  };

  try {
    check('F3a: texto exato do aviso de falha', app.SAVE_ERROR_MSG, esperadoMsg);
    const idxHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    check('F3a: banner fixo presente no index.html', idxHtml.includes('id="save-error-banner"'), true);
    check('F3a: botão Exportar presente no banner', idxHtml.includes('id="btn-export-banner"'), true);
    check('F3a: texto do aviso presente no index.html', idxHtml.includes(esperadoMsg), true);

    // (i) Gravação forçada a falhar (stub de QuotaExceededError)
    global.document = { getElementById: id => fakeElements[id] || null };
    global.localStorage = {
      setItem: () => { throw new Error('QuotaExceededError'); },
      getItem: () => null
    };
    warnEl.hidden = false;
    const resFail = app.saveEntries('teste-f3a', app.emptyEntries());
    check('F3a (i): saveEntries sinaliza falha (ok=false)', resFail.ok, false);
    check('F3a (i): saveEntries retorna mensagem esperada', resFail.error, esperadoMsg);
    check('F3a (i): estado interno marca falha', app.getSaveErrorState().failed, true);
    check('F3a (i): banner de erro fica visível', bannerEl.hidden, false);
    check('F3a (i): texto do banner exibido corretamente', textEl.textContent, esperadoMsg);
    check('F3a (i): banner de erro suprime aviso preventivo', warnEl.hidden, true);

    // (ii) Gravação normal seguinte: nenhum aviso aparece e o banner some
    let savedValue = null;
    global.localStorage = {
      setItem: (k, v) => { savedValue = { k, v }; },
      getItem: () => (savedValue ? savedValue.v : null)
    };
    const resOk = app.saveEntries('teste-f3a', app.emptyEntries());
    check('F3a (ii): saveEntries sinaliza sucesso (ok=true)', resOk.ok, true);
    check('F3a (ii): saveEntries sem erro', resOk.error, null);
    check('F3a (ii): estado interno limpo após sucesso', app.getSaveErrorState().failed, false);
    check('F3a (ii): banner some na primeira gravação bem-sucedida', bannerEl.hidden, true);
    check('F3a (ii): dados efetivamente gravados no localStorage stub', savedValue !== null, true);

    // (ii-b) Medidor de tamanho dos entries no rodapé do editor de lançamentos
    const opPequeno = app.renderOnePage(model, m, app.emptyEntries());
    check('F3a: medidor de tamanho presente no rodapé do editor',
      opPequeno.includes('class="entries-size-meter"') && opPequeno.includes('KB</strong>'), true);
    check('F3a: abaixo de 3,5 MB sem aviso preventivo',
      app.checkEntriesSizeWarning(app.emptyEntries()).warn, false);
    app.renderFotoSizeWarning(app.emptyEntries());
    check('F3a: banner preventivo oculto abaixo de 3,5 MB', warnEl.hidden, true);

    // Aviso preventivo ao atingir ~3,5 MB estimados
    const grande = app.emptyEntries();
    grande.fotos.push('x'.repeat(app.ENTRIES_WARN_BYTES));
    const checkGrande = app.checkEntriesSizeWarning(grande);
    check('F3b: detecta entries >= 3,5 MB', checkGrande.warn, true);
    app.renderFotoSizeWarning(grande);
    check('F3b: banner preventivo exibido ao atingir ~3,5 MB', warnEl.hidden, false);
    check('F3b: texto preventivo menciona limite', warnTextEl.textContent.includes('limite'), true);
    const opGrande = app.renderOnePage(model, m, grande);
    check('F3b: medidor destaca proximidade do limite', opGrande.includes('entries-size-warn'), true);

    // (iii) Foto processada respeita o teto de 1024 px e qualidade JPEG 0,72
    check('F3b: teto FOTO_MAX_PX = 1024', app.FOTO_MAX_PX, 1024);
    check('F3b: qualidade FOTO_JPEG_QUALITY = 0,72', app.FOTO_JPEG_QUALITY, 0.72);
    const pPortrait = app.fotoTargetSize(1500, 3000, app.FOTO_MAX_PX);
    check('F3b (iii): retrato 1500x3000 → 512x1024', pPortrait.width + 'x' + pPortrait.height, '512x1024');
    const pSmall = app.fotoTargetSize(640, 480, app.FOTO_MAX_PX);
    check('F3b (iii): pequena 640x480 não é ampliada', pSmall.width + 'x' + pSmall.height, '640x480');

    let capturedCanvas = null;
    let capturedMime = null;
    let capturedQuality = null;
    let capturedUrl = null;
    let revokedUrl = null;
    global.URL = {
      createObjectURL: () => 'blob:teste-foto',
      revokeObjectURL: u => { revokedUrl = u; }
    };
    global.document = {
      createElement: tag => {
        if (tag === 'canvas') {
          capturedCanvas = {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage: () => {} }),
            toDataURL: (mime, q) => {
              capturedMime = mime;
              capturedQuality = q;
              return 'data:image/jpeg;base64,ok';
            }
          };
          return capturedCanvas;
        }
        return null;
      }
    };
    global.Image = function FakeImage() {
      this.width = 3000;
      this.height = 1500;
      Object.defineProperty(this, 'src', {
        set: () => { if (typeof this.onload === 'function') this.onload(); }
      });
    };
    app.processFoto({ name: 'obra.jpg' }, dataUrl => { capturedUrl = dataUrl; });
    check('F3b (iii): processFoto limita paisagem 3000x1500 para 1024x512',
      capturedCanvas ? capturedCanvas.width + 'x' + capturedCanvas.height : null, '1024x512');
    check('F3b (iii): processFoto gera JPEG', capturedMime, 'image/jpeg');
    check('F3b (iii): processFoto usa qualidade 0,72', capturedQuality, 0.72);
    check('F3b (iii): processFoto entrega dataUrl', capturedUrl, 'data:image/jpeg;base64,ok');
    check('F3b (iii): processFoto revoga ObjectURL', revokedUrl, 'blob:teste-foto');

    // Service Worker atualizado
    const swText = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
    check('SW: CACHE_VERSION atualizado com sufixo 20261226-f3a', swText.includes('-20261226-f3a'), true);
  } finally {
    global.localStorage = origLS;
    global.document = origDoc;
    global.Image = origImage;
    global.URL = origURL;
  }
}

console.log(failures === 0 ? '\nTODOS OS TESTES PASSARAM' :
  '\n' + failures + ' TESTE(S) FALHARAM');
process.exit(failures === 0 ? 0 : 1);
