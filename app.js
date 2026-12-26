/*
 * CZZ - Gestão · Gestão de Obras (Fase A — núcleo do cronograma)
 * App web estático, 100% no navegador: o arquivo importado nunca sai da máquina.
 * Formatos: MS Project XML, Primavera P6 XML e XER.
 * Fórmulas conforme spec da Fase A (14/12/2026):
 *  - % real: média dos % das atividades-folha ponderada pela duração;
 *  - % previsto: distribuição linear do baseline pelos dias úteis, mesma ponderação;
 *  - aderência = real / previsto; desvio = real - previsto (p.p.);
 *  - atrasada: folha não concluída com real < previsto ou fim > fim baseline;
 *  - prazo consumido: dias úteis decorridos / dias úteis totais do baseline;
 *  - sem linha de base: avisa e NÃO calcula previsto/aderência/atrasadas/prazo consumido.
 *  - data contratual (término): ao importar, é preenchida com a data final do
 *    projeto importado (ver defaultContractualDate); depois fica editável e
 *    nenhum recálculo a sobrescreve.
 *
 * Fase B — controle semanal (modelos Lyon/Santos Brasil, estudo de 14/12/2026):
 *  - aba One Page (principal): os 16 blocos do estudo §2.6 sobre a mesma base;
 *  - Curva S com série Reprogramado (dupla linha de base, padrão da aba DADOS);
 *  - status PS das grades: =IF(%Prev=%Exec,"OK",SE %Exec>%Prev "Adiantado",
 *    SENÃO "Atrasado"), com os faróis #D9E1F2 / #00B050 / #FF0000;
 *  - Resumo por disciplina refeito sem o #REF! da fonte; desvio ≤ −2 p.p.
 *    sinaliza "PLANO DE AÇÃO" (regra da aba Resumo);
 *  - plano de ação com o status automático da Base e Matriz (datas) e os
 *    contadores COUNTIF; farol PFM pela Matriz PFM (faixas fiéis à grade);
 *  - causas de desvio C1–C13 (aba AUXILIAR) como catálogo;
 *  - lançamentos semanais (pendências, ações, efetivo, clima, econômico,
 *    pontos de atenção, fotos, recursos) salvos no navegador (localStorage)
 *    e exportáveis/importáveis em JSON — nada sai da máquina.
 *
 * Etapa 1 — Dados do projeto (correção de fluxo, 14/12/2026): a entrada de
 * dados começa num formulário preenchido pelo usuário (PROJETO, CONTRATO Nº,
 * OBRA, INÍCIO DA OBRA, TÉRMINO DA OBRA, DATA — sem os campos Semana e
 * Intervalo da Semana da aba Entrada do modelo; o nº da semana é cálculo
 * interno). A importação do cronograma é a Etapa 2. Os dados do formulário
 * ficam nos lançamentos (entries.projeto) e prevalecem no cabeçalho da
 * One Page: TÉRMINO DA OBRA pré-preenche a data contratual e DATA é o
 * valor inicial da data de status (ver loadFile/initApp).
 *
 * Correções da One Page (pedido do Marcos, 14/12/2026, sobre o print dele)
 * + refino de FONTE ÚNICA (mesma data): o que já existe em etapa anterior
 * vem importado e TRAVADO nas telas seguintes; só é editável o que não
 * tem etapa anterior. E o mesmo dado nunca existe em dois campos:
 *  - Contrato nº: fonte = Etapa 1 (entries.projeto). No painel de
 *    lançamentos ele aparece importado e travado; o antigo campo
 *    meta.contrato (versões anteriores do JSON) é ignorado;
 *  - Recursos da semana: o bloco é alimentado pelos totais dos
 *    histogramas (fonte única); editar o total no bloco grava na própria
 *    grade dos histogramas, na linha "Ajuste (One Page)" — o total é
 *    sempre a soma da grade, nos dois lugares. Terceirizadas: o bloco
 *    edita a MESMA tabela de subcontratadas da aba Histogramas;
 *  - Clima e SSMA: bloco da One Page e painel de lançamentos editam o
 *    MESMO lançamento da semana (week.clima / week.ssma). O SSMA segue o
 *    modelo: card de registro/KPI livre, sem campos numéricos definidos;
 *  - Programação: horizonte de 15 dias (a quinzenal era 14) e atividades
 *    MANUAIS (nome, início, fim, recurso, farol de risco dos modelos:
 *    Baixo #00B050 / Moderado #FFFF00 / Alto #FF0000) lançáveis no app,
 *    exibidas junto às do cronograma com a marca "manual".
 *
 * Diário de Obras (RDO) — estudo do app Diário de Obras aplicado em
 * 15/12/2026 (análise em ../diario-analise-valor-20261215.md): o fato
 * passa a NASCER NO DIA e a semana vira consolidação, sem segunda fonte:
 *  - o clima do dia continua sendo week.clima[ISO] — o objeto foi
 *    ESTENDIDO para {mm, condicao, praticavel} (JSONs antigos com valor
 *    simples normalizam); NÃO há campo de clima dentro de entries.dias;
 *  - entries.dias[ISO] guarda o restante do dia: efetivo por função
 *    {p, r}, atividades, ocorrências (causa C1–C13 + horas paradas),
 *    materiais recebidos, fotos (até 4), fechamento e adendos;
 *  - com dias de Diário com efetivo na semana, o REALIZADO semanal da
 *    grade de histogramas é a SOMA DOS DIAS (cálculo, células travadas);
 *    sem Diário na semana, vale o comportamento anterior, intacto;
 *  - as ocorrências da semana alimentam os Pontos de atenção da One Page;
 *  - dia fechado trava a edição (correção só por adendo datado);
 *  - impressão do RDO do dia (assinatura física) e PWA básico
 *    (manifest.json + sw.js + icon.svg) completam a rodada.
 */
'use strict';

/* ============================ Utilidades de data ============================ */

var DAY_MS = 86400000;

function toDay(d) { // Date -> Date à meia-noite UTC do mesmo dia
  if (!d) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
function addDays(d, n) { return new Date(d.getTime() + n * DAY_MS); }
function isWeekday(d) { var w = d.getUTCDay(); return w >= 1 && w <= 5; }

/* Dias úteis (seg–sex) de a até b, inclusive nas duas pontas. a,b: Date (dia). */
function countWeekdays(a, b) {
  a = toDay(a); b = toDay(b);
  if (!a || !b || b < a) return 0;
  var days = Math.round((b - a) / DAY_MS) + 1;
  var weeks = Math.floor(days / 7);
  var count = weeks * 5;
  var dow = a.getUTCDay();
  for (var i = weeks * 7; i < days; i++) {
    var d = (dow + i) % 7;
    if (d >= 1 && d <= 5) count++;
  }
  return count;
}

/* Soma n dias úteis a uma data (n pode ser fracionário: arredonda para cima). */
function addWorkingDays(date, n) {
  var d = toDay(date);
  var remaining = Math.ceil(n);
  while (remaining > 0) {
    d = addDays(d, 1);
    if (isWeekday(d)) remaining--;
  }
  return d;
}

/* "2027-01-18T08:00:00", "2027-01-18 08:00", "2027-01-18" -> Date (UTC) ou null */
function parseDateLoose(s) {
  if (!s) return null;
  s = String(s).trim();
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
  }
  var d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function fmtDate(d) {
  if (!d) return '—';
  var dd = String(d.getUTCDate()).padStart(2, '0');
  var mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return dd + '/' + mm + '/' + d.getUTCFullYear();
}
function fmtPct(v, dec) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  return v.toFixed(dec === undefined ? 1 : dec).replace('.', ',') + '%';
}
function fmtPP(v) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  var s = v.toFixed(1).replace('.', ',');
  return (v > 0 ? '+' : '') + s + ' p.p.';
}
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* Duração ISO 8601 do MS Project ("PT80H", "PT7H30M", "P2D") -> horas */
function parseIsoDurationH(s) {
  if (!s) return 0;
  var m = String(s).trim().match(/^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/);
  if (!m) return 0;
  return (parseFloat(m[1] || 0) * 8) + parseFloat(m[2] || 0) +
         parseFloat(m[3] || 0) / 60 + parseFloat(m[4] || 0) / 3600;
}

/* ============================ Parser XML mínimo ============================
 * Sem dependências (o mesmo código roda no navegador e no Node, para o
 * teste executar exatamente o parser de produção). Suporta prólogo,
 * comentários, CDATA, atributos, entidades e namespaces (casa por nome local).
 */
function decodeEntities(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, function (all, ent) {
    if (ent[0] === '#') {
      var code = (ent[1] === 'x' || ent[1] === 'X')
        ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return isNaN(code) ? all : String.fromCodePoint(code);
    }
    switch (ent) {
      case 'amp': return '&'; case 'lt': return '<'; case 'gt': return '>';
      case 'quot': return '"'; case 'apos': return "'";
      default: return all;
    }
  });
}

function parseXML(text) {
  var pos = 0, len = text.length;
  var stack = [];
  var root = null;
  function localName(tag) {
    var i = tag.indexOf(':');
    return i === -1 ? tag : tag.slice(i + 1);
  }
  while (pos < len) {
    var lt = text.indexOf('<', pos);
    if (lt === -1) lt = len;
    if (lt > pos && stack.length) {
      var chunk = text.slice(pos, lt);
      if (chunk.trim() !== '') stack[stack.length - 1].text += decodeEntities(chunk);
    }
    if (lt >= len) break;
    if (text.startsWith('<!--', lt)) {
      var endC = text.indexOf('-->', lt + 4);
      pos = endC === -1 ? len : endC + 3;
    } else if (text.startsWith('<![CDATA[', lt)) {
      var endD = text.indexOf(']]>', lt + 9);
      if (stack.length) stack[stack.length - 1].text += text.slice(lt + 9, endD === -1 ? len : endD);
      pos = endD === -1 ? len : endD + 3;
    } else if (text.startsWith('<?', lt)) {
      var endP = text.indexOf('?>', lt + 2);
      pos = endP === -1 ? len : endP + 2;
    } else if (text.startsWith('<!', lt)) {
      var endB = text.indexOf('>', lt + 2);
      pos = endB === -1 ? len : endB + 1;
    } else if (text.startsWith('</', lt)) {
      var endE = text.indexOf('>', lt + 2);
      if (endE === -1) break;
      stack.pop();
      pos = endE + 1;
    } else {
      // tag de abertura: acha o '>' respeitando aspas de atributos
      var i = lt + 1, quote = null;
      while (i < len) {
        var c = text[i];
        if (quote) { if (c === quote) quote = null; }
        else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
        i++;
      }
      if (i >= len) break;
      var inside = text.slice(lt + 1, i);
      var selfClosing = /\/\s*$/.test(inside);
      if (selfClosing) inside = inside.replace(/\/\s*$/, '');
      var sp = inside.search(/[\s]/);
      var tag = (sp === -1 ? inside : inside.slice(0, sp)).trim();
      var attrs = {};
      if (sp !== -1) {
        var attrRe = /([^\s=\/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, am;
        var rest = inside.slice(sp);
        while ((am = attrRe.exec(rest)) !== null) {
          attrs[am[1]] = decodeEntities(am[2] !== undefined ? am[2] : am[3]);
        }
      }
      var node = { tag: tag, local: localName(tag), attrs: attrs, children: [], text: '' };
      if (stack.length) stack[stack.length - 1].children.push(node);
      else if (!root) root = node;
      if (!selfClosing) stack.push(node);
      pos = i + 1;
    }
  }
  return root;
}

function xmlChildren(node, local) {
  if (!node) return [];
  return node.children.filter(function (c) { return c.local === local; });
}
function xmlChild(node, local) {
  var cs = xmlChildren(node, local);
  return cs.length ? cs[0] : null;
}
function xmlText(node, local) {
  var c = xmlChild(node, local);
  return c ? c.text.trim() : null;
}
function xmlFindAll(node, local, out) {
  out = out || [];
  if (!node) return out;
  for (var i = 0; i < node.children.length; i++) {
    var c = node.children[i];
    if (c.local === local) out.push(c);
    xmlFindAll(c, local, out);
  }
  return out;
}
function numOr(v, fallback) {
  var n = parseFloat(v);
  return isNaN(n) ? (fallback || 0) : n;
}

/* ============================ Modelo interno ============================
 * project: { format, fileName, name, statusDate, projectFinish, activities: [], warnings: [] }
 *   projectFinish: término da tarefa-raiz/projeto, quando o formato a expõe
 *   (MS Project: tarefa de nível 0); null nos demais formatos.
 * activity: { uid, code, name, level, isMilestone, start, finish,
 *             baselineStart, baselineFinish, actualStart, actualFinish,
 *             durationH, percent (0–100), predecessors: [uid],
 *             parentUid, children: [uid], isSummary, isLeaf, groupKey, groupName }
 */

function finalizeHierarchy(activities) {
  // Pais/filhos pela ordem do documento + nível (outline)
  var byUid = {};
  activities.forEach(function (a) { byUid[a.uid] = a; a.children = []; a.parentUid = null; });
  var stack = [];
  activities.forEach(function (a) {
    while (stack.length && stack[stack.length - 1].level >= a.level) stack.pop();
    if (stack.length) {
      a.parentUid = stack[stack.length - 1].uid;
      stack[stack.length - 1].children.push(a.uid);
    }
    stack.push(a);
  });
  activities.forEach(function (a) {
    a.isSummary = a.children.length > 0;
    a.isLeaf = !a.isSummary;
    a.resources = a.resources || [];
    // sucessoras
    a.successors = [];
  });
  activities.forEach(function (a) {
    (a.predecessors || []).forEach(function (p) {
      if (byUid[p]) byUid[p].successors.push(a.uid);
    });
  });
  // Frente (grupo nível 1): ancestral de nível 1 que é resumo; folha de nível 1
  // sem filhos cai em "Sem grupo no nível 1" (comportamento observado na KSP).
  activities.forEach(function (a) {
    if (!a.isLeaf) return;
    var cur = a, group = null;
    while (cur) {
      if (cur.level === 1 && cur.isSummary) { group = cur; break; }
      cur = cur.parentUid ? byUid[cur.parentUid] : null;
    }
    if (group) { a.groupKey = 'g:' + group.uid; a.groupName = group.name; a.groupCode = group.code; }
    else { a.groupKey = 'g:sem-grupo'; a.groupName = 'Sem grupo no nível 1'; a.groupCode = ''; }
  });
  return byUid;
}

/* ------------------------- MS Project XML ------------------------- */
function parseMSProjectXML(text, fileName) {
  var root = parseXML(text);
  if (!root || root.local !== 'Project') throw new Error('XML não reconhecido como MS Project.');
  var warnings = [];
  var name = xmlText(root, 'Name') || xmlText(root, 'Title') || 'Projeto sem nome';
  var statusDate = parseDateLoose(xmlText(root, 'StatusDate')) ||
                   parseDateLoose(xmlText(root, 'CurrentDate'));
  var projectFinish = null;
  var tasksNode = xmlChild(root, 'Tasks');
  var taskNodes = tasksNode ? xmlChildren(tasksNode, 'Task') : xmlFindAll(root, 'Task');
  var activities = [];
  taskNodes.forEach(function (t) {
    if (xmlText(t, 'IsNull') === '1') return;
    var level = parseInt(xmlText(t, 'OutlineLevel') || '1', 10);
    var uid = xmlText(t, 'UID');
    if (uid === null || uid === '') uid = 'id-' + (xmlText(t, 'ID') || activities.length);
    if (level === 0) { // resumo do projeto: não entra como atividade
      if (!name || name === 'Projeto sem nome') name = xmlText(t, 'Name') || name;
      // Término da tarefa-raiz = data final do projeto (pré-preenche a contratual)
      if (!projectFinish) projectFinish = parseDateLoose(xmlText(t, 'Finish'));
      return;
    }
    var baselines = xmlChildren(t, 'Baseline');
    var bl = null;
    baselines.forEach(function (b) { if (xmlText(b, 'Number') === '0') bl = b; });
    if (!bl && baselines.length) bl = baselines[0];
    var preds = xmlChildren(t, 'PredecessorLink').map(function (p) {
      return xmlText(p, 'PredecessorUID');
    }).filter(Boolean);
    activities.push({
      uid: String(uid),
      code: xmlText(t, 'WBS') || '',
      name: xmlText(t, 'Name') || '(sem nome)',
      level: isNaN(level) ? 1 : level,
      isMilestone: xmlText(t, 'Milestone') === '1',
      start: parseDateLoose(xmlText(t, 'Start')),
      finish: parseDateLoose(xmlText(t, 'Finish')),
      baselineStart: bl ? parseDateLoose(xmlText(bl, 'Start')) : null,
      baselineFinish: bl ? parseDateLoose(xmlText(bl, 'Finish')) : null,
      actualStart: parseDateLoose(xmlText(t, 'ActualStart')),
      actualFinish: parseDateLoose(xmlText(t, 'ActualFinish')),
      durationH: parseIsoDurationH(xmlText(t, 'Duration')),
      percent: clamp(numOr(xmlText(t, 'PercentComplete')), 0, 100),
      predecessors: preds.map(String)
    });
  });
  // Recursos e atribuições (quando o arquivo os traz): Resources + Assignments
  var resNames = {};
  var resNode = xmlChild(root, 'Resources');
  (resNode ? xmlChildren(resNode, 'Resource') : []).forEach(function (r) {
    var rid = xmlText(r, 'UID');
    var rname = xmlText(r, 'Name');
    if (rid !== null && rname) resNames[String(rid)] = rname;
  });
  var assignNode = xmlChild(root, 'Assignments');
  var resByTask = {};
  (assignNode ? xmlChildren(assignNode, 'Assignment') : []).forEach(function (asg) {
    var tuid = xmlText(asg, 'TaskUID'), ruid = xmlText(asg, 'ResourceUID');
    if (tuid !== null && ruid !== null && resNames[String(ruid)]) {
      (resByTask[String(tuid)] = resByTask[String(tuid)] || []).push(resNames[String(ruid)]);
    }
  });
  activities.forEach(function (a) { a.resources = resByTask[a.uid] || []; });

  if (!activities.length) throw new Error('Nenhuma atividade encontrada no arquivo MS Project.');
  finalizeHierarchy(activities);
  return { format: 'msproject', formatLabel: 'MS Project XML', fileName: fileName,
           name: name, statusDate: statusDate, projectFinish: projectFinish,
           activities: activities, warnings: warnings };
}

/* ------------------------- Primavera P6 XML ------------------------- */
function parseP6XML(text, fileName) {
  var root = parseXML(text);
  if (!root) throw new Error('XML inválido.');
  var warnings = [];
  var projectNode = xmlFindAll(root, 'Project')[0] || root;
  var name = xmlText(projectNode, 'Name') || xmlText(projectNode, 'Id') || 'Projeto P6';
  var statusDate = parseDateLoose(xmlText(projectNode, 'DataDate'));

  // Árvore de WBS
  var wbsNodes = xmlFindAll(root, 'WBS');
  var wbsById = {};
  wbsNodes.forEach(function (w) {
    var id = xmlText(w, 'ObjectId');
    if (!id) return;
    wbsById[id] = {
      id: id,
      code: xmlText(w, 'Code') || '',
      name: xmlText(w, 'Name') || '',
      parent: xmlText(w, 'ParentObjectId') || null
    };
  });
  function wbsDepth(id, seen) {
    seen = seen || {};
    var w = wbsById[id];
    if (!w || !w.parent || !wbsById[w.parent] || seen[id]) return 0;
    seen[id] = true;
    return 1 + wbsDepth(w.parent, seen);
  }
  function wbsPath(id) {
    var parts = [], seen = {}, cur = wbsById[id];
    while (cur && !seen[cur.id]) {
      seen[cur.id] = true;
      if (cur.code) parts.unshift(cur.code);
      cur = cur.parent ? wbsById[cur.parent] : null;
    }
    return parts.join('.');
  }
  var wbsIds = Object.keys(wbsById);
  var roots = wbsIds.filter(function (id) {
    var p = wbsById[id].parent;
    return !p || !wbsById[p];
  });
  // Se há um único WBS raiz (o próprio projeto), ele não vira linha: filhos sobem um nível.
  var skipRoot = (roots.length === 1 && wbsIds.length > 1) ? roots[0] : null;

  var activities = [];
  // Linhas-resumo da WBS (para a árvore da aba Cronograma)
  wbsIds.forEach(function (id) {
    if (id === skipRoot) return;
    var depth = wbsDepth(id) + (skipRoot ? 0 : 1);
    if (skipRoot && wbsById[id].parent === skipRoot) depth = 1;
    activities.push({
      uid: 'wbs:' + id, code: wbsPath(id), name: wbsById[id].name || wbsById[id].code,
      level: Math.max(1, depth), isMilestone: false,
      start: null, finish: null, baselineStart: null, baselineFinish: null,
      actualStart: null, actualFinish: null, durationH: 0, percent: 0,
      predecessors: [], synthetic: true, sortKey: 'w' + id
    });
  });

  var actNodes = xmlFindAll(root, 'Activity');
  if (!actNodes.length) throw new Error('Nenhuma atividade (Activity) encontrada no XML do P6.');
  var actByObjectId = {};
  actNodes.forEach(function (a) {
    var oid = xmlText(a, 'ObjectId') || xmlText(a, 'Id');
    var type = (xmlText(a, 'Type') || '');
    var wbsId = xmlText(a, 'WBSObjectId');
    var depth = wbsId && wbsById[wbsId] ? wbsDepth(wbsId) + (skipRoot ? 1 : 2) : 1;
    if (skipRoot && wbsId === skipRoot) depth = 1;
    var act = {
      uid: String(oid),
      code: xmlText(a, 'Id') || '',
      name: xmlText(a, 'Name') || '(sem nome)',
      level: Math.max(1, depth),
      isMilestone: /milestone/i.test(type),
      start: parseDateLoose(xmlText(a, 'StartDate')),
      finish: parseDateLoose(xmlText(a, 'FinishDate')),
      // No P6, Planned* são as datas planejadas (referência de baseline quando
      // há baseline atribuída); ver limites no README.
      baselineStart: parseDateLoose(xmlText(a, 'PlannedStartDate')),
      baselineFinish: parseDateLoose(xmlText(a, 'PlannedFinishDate')),
      actualStart: parseDateLoose(xmlText(a, 'ActualStartDate')),
      actualFinish: parseDateLoose(xmlText(a, 'ActualFinishDate')),
      durationH: numOr(xmlText(a, 'PlannedDuration')),
      percent: clamp(numOr(xmlText(a, 'PercentComplete')), 0, 100),
      predecessors: [],
      wbsId: wbsId || null
    };
    if (!act.start) act.start = act.baselineStart;
    if (!act.finish) act.finish = act.baselineFinish;
    actByObjectId[act.uid] = act;
    activities.push(act);
  });
  // Relações (predecessoras)
  xmlFindAll(root, 'Relationship').forEach(function (r) {
    var pred = xmlText(r, 'PredecessorActivityObjectId');
    var succ = xmlText(r, 'SuccessorActivityObjectId');
    if (pred && succ && actByObjectId[succ]) actByObjectId[succ].predecessors.push(String(pred));
  });
  // Recursos e atribuições (Resource + ResourceAssignment), quando presentes
  var p6ResNames = {};
  xmlFindAll(root, 'Resource').forEach(function (r) {
    var rid = xmlText(r, 'ObjectId');
    var rname = xmlText(r, 'Name');
    if (rid && rname) p6ResNames[String(rid)] = rname;
  });
  xmlFindAll(root, 'ResourceAssignment').forEach(function (ra) {
    var aid = xmlText(ra, 'ActivityObjectId');
    var rid = xmlText(ra, 'ResourceObjectId');
    var rname = xmlText(ra, 'ResourceName') || (rid ? p6ResNames[String(rid)] : null);
    if (aid && rname && actByObjectId[String(aid)]) {
      actByObjectId[String(aid)].resources = actByObjectId[String(aid)].resources || [];
      actByObjectId[String(aid)].resources.push(rname);
    }
  });
  // Ordena: WBS e atividades intercaladas pela hierarquia (DFS simples por código)
  activities.sort(function (x, y) {
    var kx = (x.synthetic ? x.code : (wbsPath(x.wbsId) || '') + '.' + x.code);
    var ky = (y.synthetic ? y.code : (wbsPath(y.wbsId) || '') + '.' + y.code);
    return kx < ky ? -1 : kx > ky ? 1 : 0;
  });
  finalizeHierarchy(activities);
  if (!wbsIds.length) warnings.push('XML do P6 sem estrutura WBS: atividades listadas sem agrupamento por frente.');
  return { format: 'p6xml', formatLabel: 'Primavera P6 XML', fileName: fileName,
           name: name, statusDate: statusDate, projectFinish: null,
           activities: activities, warnings: warnings };
}

/* ------------------------- Primavera XER ------------------------- */
function parseXER(text, fileName) {
  var warnings = [];
  var tables = {};
  var current = null, fields = null;
  text.split(/\r\n|\r|\n/).forEach(function (line) {
    if (!line) return;
    var parts = line.split('\t');
    var tag = parts[0];
    if (tag === '%T') { current = parts[1]; tables[current] = tables[current] || []; fields = null; }
    else if (tag === '%F') { fields = parts.slice(1); }
    else if (tag === '%R' && current && fields) {
      var row = {};
      fields.forEach(function (f, i) { row[f] = parts[i + 1] !== undefined ? parts[i + 1] : ''; });
      tables[current].push(row);
    }
  });
  if (!tables.TASK || !tables.TASK.length) {
    throw new Error('Arquivo XER sem tabela TASK (atividades). Verifique se é um XER de projeto do Primavera P6.');
  }
  var projects = tables.PROJECT || [];
  var mainProj = null;
  projects.forEach(function (p) { if (!mainProj && p.base_proj_id) mainProj = p; });
  if (!mainProj) mainProj = projects[0] || null;
  var mainProjId = mainProj ? mainProj.proj_id : null;
  var baselineProjId = mainProj && mainProj.base_proj_id ? mainProj.base_proj_id : null;
  if (projects.length > 1 && !baselineProjId) {
    warnings.push('XER com ' + projects.length + ' projetos: usando o primeiro (' +
      (mainProj ? mainProj.proj_short_name : '?') + ').');
  }
  var name = mainProj ? (mainProj.proj_short_name || 'Projeto P6') : 'Projeto P6';
  var statusDate = mainProj ? parseDateLoose(mainProj.last_recalc_date) : null;

  // Baseline: tarefas do projeto-base, casadas pelo task_code
  var baselineByCode = {};
  if (baselineProjId) {
    tables.TASK.forEach(function (t) {
      if (t.proj_id === baselineProjId) baselineByCode[t.task_code] = t;
    });
  }
  // WBS
  var wbsRows = (tables.PROJWBS || []).filter(function (w) {
    return !mainProjId || w.proj_id === mainProjId;
  });
  var wbsById = {};
  wbsRows.forEach(function (w) {
    wbsById[w.wbs_id] = {
      id: w.wbs_id, code: w.wbs_short_name || '', name: w.wbs_name || '',
      parent: w.parent_wbs_id || null, isProjectNode: w.proj_node_flag === 'Y'
    };
  });
  function wbsDepth(id, seen) {
    seen = seen || {};
    var w = wbsById[id];
    if (!w || !w.parent || !wbsById[w.parent] || seen[id]) return 0;
    seen[id] = true;
    return 1 + wbsDepth(w.parent, seen);
  }
  function wbsPath(id) {
    var parts = [], seen = {}, cur = wbsById[id];
    while (cur && !seen[cur.id]) {
      seen[cur.id] = true;
      if (!cur.isProjectNode && cur.code) parts.unshift(cur.code);
      cur = cur.parent ? wbsById[cur.parent] : null;
    }
    return parts.join('.');
  }
  var activities = [];
  Object.keys(wbsById).forEach(function (id) {
    var w = wbsById[id];
    if (w.isProjectNode) return;
    activities.push({
      uid: 'wbs:' + id, code: wbsPath(id), name: w.name || w.code,
      level: Math.max(1, wbsDepth(id)), isMilestone: false,
      start: null, finish: null, baselineStart: null, baselineFinish: null,
      actualStart: null, actualFinish: null, durationH: 0, percent: 0,
      predecessors: [], synthetic: true
    });
  });
  var missingPct = 0;
  tables.TASK.forEach(function (t) {
    if (mainProjId && t.proj_id !== mainProjId) return;
    var pctRaw = (t.phys_complete_pct !== undefined && t.phys_complete_pct !== '')
      ? t.phys_complete_pct : t.complete_pct;
    if (pctRaw === undefined || pctRaw === '') missingPct++;
    var bl = baselineByCode[t.task_code];
    activities.push({
      uid: String(t.task_id),
      code: t.task_code || '',
      name: t.task_name || '(sem nome)',
      level: t.wbs_id && wbsById[t.wbs_id] ? Math.max(1, wbsDepth(t.wbs_id) + 1) : 1,
      isMilestone: /TT_(Fin|Start)?Mile/.test(t.task_type || ''),
      start: parseDateLoose(t.target_start_date),
      finish: parseDateLoose(t.target_end_date),
      baselineStart: bl ? parseDateLoose(bl.target_start_date) : null,
      baselineFinish: bl ? parseDateLoose(bl.target_end_date) : null,
      actualStart: parseDateLoose(t.act_start_date),
      actualFinish: parseDateLoose(t.act_end_date),
      durationH: numOr(t.target_drtn_hr_cnt),
      percent: clamp(numOr(pctRaw), 0, 100),
      predecessors: [],
      wbsId: t.wbs_id || null
    });
  });
  var actById = {};
  activities.forEach(function (a) { actById[a.uid] = a; });
  (tables.TASKPRED || []).forEach(function (r) {
    if (actById[r.task_id] && actById[r.pred_task_id]) {
      actById[r.task_id].predecessors.push(String(r.pred_task_id));
    }
  });
  // Recursos e atribuições (RSRC + TASKRSRC), quando presentes
  var xerResNames = {};
  (tables.RSRC || []).forEach(function (r) {
    if (r.rsrc_id && r.rsrc_name) xerResNames[String(r.rsrc_id)] = r.rsrc_name;
  });
  (tables.TASKRSRC || []).forEach(function (r) {
    var t = actById[String(r.task_id)];
    var rname = xerResNames[String(r.rsrc_id)];
    if (t && rname) { t.resources = t.resources || []; t.resources.push(rname); }
  });
  activities.sort(function (x, y) {
    var kx = x.synthetic ? x.code : ((wbsPath(x.wbsId) || '') + '.' + x.code);
    var ky = y.synthetic ? y.code : ((wbsPath(y.wbsId) || '') + '.' + y.code);
    return kx < ky ? -1 : kx > ky ? 1 : 0;
  });
  finalizeHierarchy(activities);
  if (missingPct) warnings.push(missingPct + ' atividade(s) sem percentual de avanço no XER (considerado 0%).');
  if (!baselineProjId) warnings.push('XER sem projeto de baseline associado: previsto/atrasadas não serão calculados.');
  return { format: 'xer', formatLabel: 'Primavera P6 XER', fileName: fileName,
           name: name, statusDate: statusDate, projectFinish: null,
           activities: activities, warnings: warnings };
}

/* Detecção de formato e entrada única de parsing */
function parseScheduleFile(text, fileName) {
  var head = text.slice(0, 4000);
  var lowerName = (fileName || '').toLowerCase();
  if (/^\s*ERMHDR/.test(head) || lowerName.endsWith('.xer')) return parseXER(text, fileName);
  if (/<Project[\s>]/.test(head) && /microsoft\.com\/project/i.test(head)) {
    return parseMSProjectXML(text, fileName);
  }
  if (/APIBusinessObjects/.test(head) || /<Activity[\s>]/.test(text.slice(0, 200000))) {
    return parseP6XML(text, fileName);
  }
  if (lowerName.endsWith('.xml')) {
    // Última tentativa: tenta MS Project e, se falhar, P6
    try { return parseMSProjectXML(text, fileName); }
    catch (e) { return parseP6XML(text, fileName); }
  }
  throw new Error('Formato não reconhecido. Envie um XML do MS Project, XML do Primavera P6 ou XER do P6.');
}

/* Arquivos .mpp (MS Project nativo) ainda não têm parser no navegador.
 * Em vez do erro genérico, o app orienta a salvar como XML no Project —
 * a conversão preserva tarefas, predecessoras e a linha de base. */
var MPP_MESSAGE = 'Arquivos .mpp (MS Project nativo) ainda não são lidos direto aqui. ' +
  'No Microsoft Project, use Arquivo → Salvar como → XML (*.xml) e importe o XML — ' +
  'a conversão preserva tarefas, predecessoras e a linha de base. ' +
  'Se preferir, a Alia converte o .mpp para você.';

function mppGuidanceFor(fileName) {
  return /\.mpp$/i.test(fileName || '') ? MPP_MESSAGE : null;
}

/* Data contratual (término) padrão ao importar: a data final do projeto
 * importado, nesta ordem —
 *   1. término da tarefa-raiz/projeto, quando o formato a expõe
 *      (MS Project: tarefa de nível 0);
 *   2. maior término da linha de base, quando houver baseline;
 *   3. maior término planejado das atividades.
 * O valor só pré-preenche o campo na importação: o campo continua editável
 * e nenhum recálculo (ex.: troca da data de status) o sobrescreve. */
function defaultContractualDate(model) {
  if (!model) return null;
  if (model.projectFinish) return toDay(model.projectFinish);
  var baselineMax = null, plannedMax = null;
  (model.activities || []).forEach(function (a) {
    if (a.baselineFinish && (!baselineMax || a.baselineFinish > baselineMax)) {
      baselineMax = a.baselineFinish;
    }
    if (a.finish && (!plannedMax || a.finish > plannedMax)) plannedMax = a.finish;
  });
  return toDay(baselineMax || plannedMax);
}

/* ============================ Cálculos (spec Fase A) ============================ */

/* % previsto de uma atividade na data, pela baseline, linear em dias úteis.
 * Retorna fração 0–1, ou null sem baseline. */
function plannedFractionAt(act, date) {
  if (!act.baselineStart || !act.baselineFinish || !date) return null;
  var bs = toDay(act.baselineStart), bf = toDay(act.baselineFinish), d = toDay(date);
  if (d < bs) return 0;
  if (act.isMilestone || act.durationH === 0) return d >= bs ? 1 : 0;
  var total = countWeekdays(bs, bf);
  if (total === 0) return d >= bs ? 1 : 0;
  var elapsed = countWeekdays(bs, d > bf ? bf : d);
  return clamp(elapsed / total, 0, 1);
}

/* Fração do % realizado já apropriada até a data t (para a Curva S):
 * o avanço atual da atividade é distribuído linearmente, em dias úteis,
 * do início até o menor entre término e data de status — de modo que na
 * data de status o realizado acumulado fecha com o % real do painel. */
function realizedFractionAt(act, t, statusDate) {
  if (!act.percent || !act.start) return 0;
  var start = toDay(act.start);
  var end = act.finish ? toDay(act.finish) : start;
  var status = toDay(statusDate);
  var windowEnd = end < status ? end : status;
  if (toDay(t) < start) return 0;
  if (windowEnd <= start) return 1; // marco ou janela degenerada: apropria no início
  var total = countWeekdays(start, windowEnd);
  if (total === 0) return 1;
  var upto = toDay(t) > windowEnd ? windowEnd : toDay(t);
  return clamp(countWeekdays(start, upto) / total, 0, 1);
}

function weightedPct(leaves, valueFn) {
  var num = 0, den = 0;
  leaves.forEach(function (a) {
    var v = valueFn(a);
    if (v === null || v === undefined) return;
    num += a.durationH * v;
    den += a.durationH;
  });
  return den > 0 ? num / den : null;
}

function computeMetrics(model, opts) {
  opts = opts || {};
  var statusDate = opts.statusDate || model.statusDate || new Date();
  var contractualDate = opts.contractualDate || null;
  var acts = model.activities;
  var byUid = {};
  acts.forEach(function (a) { byUid[a.uid] = a; });
  var leaves = acts.filter(function (a) { return a.isLeaf && !a.isMilestone; });
  var milestones = acts.filter(function (a) { return a.isLeaf && a.isMilestone; });
  var calcLeaves = leaves; // ponderação: folhas sem marco (spec)
  var totalDurationH = calcLeaves.reduce(function (s, a) { return s + a.durationH; }, 0);

  var withBaseline = calcLeaves.filter(function (a) { return a.baselineStart && a.baselineFinish; });
  var hasBaseline = calcLeaves.length > 0 && withBaseline.length === calcLeaves.length;
  var partialBaseline = withBaseline.length > 0 && !hasBaseline;

  var realPct = weightedPct(calcLeaves, function (a) { return a.percent; });
  var plannedPct = hasBaseline || partialBaseline
    ? weightedPct(withBaseline, function (a) { return plannedFractionAt(a, statusDate) * 100; })
    : null;
  var adherence = (plannedPct && plannedPct > 0 && realPct !== null)
    ? (realPct / plannedPct) * 100 : null;
  var deviationPP = (plannedPct !== null && realPct !== null) ? realPct - plannedPct : null;

  function maxDate(list, field) {
    var m = null;
    list.forEach(function (a) { if (a[field] && (!m || a[field] > m)) m = a[field]; });
    return m;
  }
  function minDate(list, field) {
    var m = null;
    list.forEach(function (a) { if (a[field] && (!m || a[field] < m)) m = a[field]; });
    return m;
  }
  var entregaPrevista = maxDate(acts.filter(function (a) { return a.isLeaf; }), 'finish');
  // Período do baseline do projeto inclui o marco de entrega
  var baselineActs = calcLeaves.concat(milestones)
    .filter(function (a) { return a.baselineStart && a.baselineFinish; });
  var entregaBaseline = baselineActs.length ? maxDate(baselineActs, 'baselineFinish') : null;
  var inicioBaseline = baselineActs.length ? minDate(baselineActs, 'baselineStart') : null;
  var inicioProjeto = minDate(acts.filter(function (a) { return a.isLeaf; }), 'start');

  // Prazo consumido (dias úteis) — só com baseline ou data contratual
  var prazoConsumido = null;
  if (inicioBaseline && entregaBaseline) {
    var tot = countWeekdays(inicioBaseline, entregaBaseline);
    var ela = countWeekdays(inicioBaseline, statusDate);
    if (tot > 0) prazoConsumido = { pct: clamp(ela / tot, 0, 1) * 100, elapsedWD: Math.min(ela, tot), totalWD: tot };
  } else if (contractualDate && inicioProjeto) {
    var tot2 = countWeekdays(inicioProjeto, contractualDate);
    var ela2 = countWeekdays(inicioProjeto, statusDate);
    if (tot2 > 0) prazoConsumido = { pct: clamp(ela2 / tot2, 0, 1) * 100, elapsedWD: Math.min(ela2, tot2), totalWD: tot2 };
  }

  // Tendência de entrega: aderência sobre o prazo restante do baseline
  var tendenciaDate = null;
  if (hasBaseline && adherence && adherence > 0 && inicioBaseline && entregaBaseline) {
    var totalWD = countWeekdays(inicioBaseline, entregaBaseline);
    var elapsedWD = Math.min(countWeekdays(inicioBaseline, statusDate), totalWD);
    var remainingWD = Math.max(0, totalWD - elapsedWD);
    tendenciaDate = addWorkingDays(statusDate, remainingWD / (adherence / 100));
  }

  // Status por atividade
  var perActivity = {};
  var counts = { finalizadas: 0, emExecucao: 0, atrasadas: 0, futuras: 0, marcos: milestones.length };
  calcLeaves.forEach(function (a) {
    var planned = (hasBaseline || partialBaseline) && a.baselineStart
      ? plannedFractionAt(a, statusDate) * 100 : null;
    var late = false;
    if (planned !== null && a.percent < 100) {
      if (a.percent < planned - 0.01) late = true;
      if (a.finish && a.baselineFinish && toDay(a.finish) > toDay(a.baselineFinish)) late = true;
    }
    var status;
    if (a.percent >= 100) { status = 'finalizada'; counts.finalizadas++; }
    else if (a.percent > 0 || a.actualStart) { status = 'em-execucao'; counts.emExecucao++; }
    else { status = 'futura'; counts.futuras++; }
    if (late) counts.atrasadas++;
    perActivity[a.uid] = {
      plannedPct: planned,
      deviationPP: planned !== null ? a.percent - planned : null,
      status: status, late: late
    };
  });
  milestones.forEach(function (a) {
    var planned = (hasBaseline || partialBaseline) && a.baselineStart
      ? plannedFractionAt(a, statusDate) * 100 : null;
    var late = planned !== null && a.percent < 100 && a.percent < planned - 0.01;
    perActivity[a.uid] = {
      plannedPct: planned,
      deviationPP: planned !== null ? a.percent - planned : null,
      status: a.percent >= 100 ? 'finalizada' : 'marco', late: late
    };
  });
  // Roll-up dos resumos (para exibição na tabela)
  acts.filter(function (a) { return a.isSummary; }).forEach(function (s) {
    var desc = [];
    (function walk(uid) {
      byUid[uid].children.forEach(function (c) {
        if (byUid[c].isLeaf && !byUid[c].isMilestone) desc.push(byUid[c]);
        walk(c);
      });
    })(s.uid);
    var real = weightedPct(desc, function (a) { return a.percent; });
    var planned = (hasBaseline || partialBaseline)
      ? weightedPct(desc.filter(function (a) { return a.baselineStart; }),
          function (a) { return plannedFractionAt(a, statusDate) * 100; })
      : null;
    perActivity[s.uid] = {
      plannedPct: planned, realPct: real,
      deviationPP: planned !== null && real !== null ? real - planned : null,
      status: 'resumo', late: false
    };
    s._rollupStart = minDate(desc, 'start');
    s._rollupFinish = maxDate(desc, 'finish');
    s._rollupDurationH = desc.reduce(function (sum, a) { return sum + a.durationH; }, 0);
  });

  // Frentes (EAP nível 1)
  var groupMap = {}, groupOrder = [];
  calcLeaves.concat(milestones).forEach(function (a) {
    if (!groupMap[a.groupKey]) {
      groupMap[a.groupKey] = { key: a.groupKey, name: a.groupName, code: a.groupCode, leaves: [] };
      groupOrder.push(a.groupKey);
    }
    if (!a.isMilestone) groupMap[a.groupKey].leaves.push(a);
    else groupMap[a.groupKey].milestone = a;
  });
  var groups = groupOrder.map(function (k) {
    var g = groupMap[k];
    var all = g.leaves.concat(g.milestone ? [g.milestone] : []);
    g.start = minDate(all, 'start');
    g.finish = maxDate(all, 'finish');
    g.baselineStart = minDate(g.leaves, 'baselineStart');
    g.baselineFinish = maxDate(g.leaves, 'baselineFinish');
    g.realPct = weightedPct(g.leaves, function (a) { return a.percent; });
    g.plannedPct = (hasBaseline || partialBaseline)
      ? weightedPct(g.leaves.filter(function (a) { return a.baselineStart; }),
          function (a) { return plannedFractionAt(a, statusDate) * 100; })
      : null;
    g.deviationPP = g.plannedPct !== null && g.realPct !== null ? g.realPct - g.plannedPct : null;
    g.durationH = g.leaves.reduce(function (s, a) { return s + a.durationH; }, 0);
    return g;
  }).filter(function (g) { return g.leaves.length || g.milestone; });

  // Curva S (pontos semanais)
  var curveStart = inicioBaseline || inicioProjeto;
  var curveEnd = entregaBaseline || entregaPrevista;
  if (tendenciaDate && tendenciaDate > curveEnd) curveEnd = tendenciaDate;
  if (entregaPrevista && entregaPrevista > curveEnd) curveEnd = entregaPrevista;
  var curvePoints = [];
  if (curveStart && curveEnd && curveEnd >= curveStart) {
    var dates = [];
    var d = toDay(curveStart);
    var end = toDay(curveEnd);
    while (d <= end) { dates.push(new Date(d)); d = addDays(d, 7); }
    if (dates[dates.length - 1] < end) dates.push(end);
    var sd = toDay(statusDate);
    if (sd >= toDay(curveStart) && sd <= end &&
        !dates.some(function (x) { return x.getTime() === sd.getTime(); })) {
      dates.push(sd);
      dates.sort(function (a, b) { return a - b; });
    }
    curvePoints = dates.map(function (date) {
      var planned = (hasBaseline || partialBaseline)
        ? weightedPct(withBaseline, function (a) { return plannedFractionAt(a, date) * 100; })
        : null;
      var realized = date <= sd
        ? weightedPct(calcLeaves, function (a) { return a.percent * realizedFractionAt(a, date, statusDate); })
        : null;
      return { date: date, planned: planned, realized: realized };
    });
  }

  return {
    statusDate: statusDate, contractualDate: contractualDate,
    leaves: calcLeaves, milestones: milestones, totalDurationH: totalDurationH,
    hasBaseline: hasBaseline, partialBaseline: partialBaseline,
    realPct: realPct, plannedPct: plannedPct, adherence: adherence,
    deviationPP: deviationPP,
    entregaPrevista: entregaPrevista, entregaBaseline: entregaBaseline,
    tendenciaDate: tendenciaDate, prazoConsumido: prazoConsumido,
    inicioProjeto: inicioProjeto, inicioBaseline: inicioBaseline,
    counts: counts, perActivity: perActivity, groups: groups,
    curvePoints: curvePoints
  };
}

function computeEvmMetrics(metrics) {
  if (!metrics || !metrics.hasBaseline || !metrics.totalDurationH ||
      metrics.plannedPct === null || metrics.plannedPct === undefined ||
      metrics.realPct === null || metrics.realPct === undefined) {
    return { available: false };
  }
  var bac = metrics.totalDurationH;
  var vp = bac * metrics.plannedPct / 100;
  var va = bac * metrics.realPct / 100;
  var spi = vp > 0 ? va / vp : null;
  var forecastDate = null;
  if (spi > 0 && metrics.inicioBaseline && metrics.entregaBaseline) {
    var totalWD = countWeekdays(metrics.inicioBaseline, metrics.entregaBaseline);
    var elapsedWD = Math.min(
      countWeekdays(metrics.inicioBaseline, metrics.statusDate), totalWD);
    var remainingWD = Math.max(0, totalWD - elapsedWD);
    forecastDate = addWorkingDays(metrics.statusDate, remainingWD / spi);
  }
  return {
    available: true,
    vp: vp,
    va: va,
    scheduleVariance: va - vp,
    scheduleVariancePct: vp > 0 ? ((va - vp) / vp) * 100 : null,
    spi: spi,
    light: spi === null ? null
      : spi >= 0.95 ? 'green'
      : spi >= 0.85 ? 'yellow' : 'red',
    forecastDate: forecastDate
  };
}

/* ============================ Fase B — helpers ============================
 * Controle semanal (modelos Lyon/Santos Brasil). Funções puras, testáveis
 * em Node; as regras reproduzem as fórmulas dos modelos (ver estudo).
 */

function dateToISO(d) {
  if (!d) return '';
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') +
    '-' + String(d.getUTCDate()).padStart(2, '0');
}
function isoToDate(s) {
  if (!s) return null;
  var p = String(s).split('-');
  if (p.length !== 3) return null;
  return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
}
/* Segunda-feira da semana da data (semana brasileira seg–dom). */
function weekStartMonday(d) {
  var day = toDay(d);
  var diff = (day.getUTCDay() + 6) % 7;
  return addDays(day, -diff);
}
/* Nº da semana do projeto (semana 1 = a do início), como a aba Entrada/AUXILIAR. */
function weekNumberAt(start, date) {
  if (!start || !date) return null;
  var n = Math.floor((toDay(date) - toDay(start)) / (7 * DAY_MS)) + 1;
  return n < 1 ? 1 : n;
}
function fmtMoney(v) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '—';
  return 'R$ ' + Number(v).toLocaleString('pt-BR',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtHours(v, signed) {
  if (v === null || v === undefined || isNaN(v)) return '—';
  var value = Number(v).toFixed(1);
  if (signed && v > 0) value = '+' + value;
  return value.replace('.', ',') + ' h';
}

/* Catálogo oficial de causas de desvio (aba AUXILIAR do Relatório Semanal) */
var CAUSAS_DESVIO = [
  ['C1', 'Alteração de prioridade'], ['C2', 'Alteração de projeto'],
  ['C3', 'Erro de sequenciamento'], ['C4', 'Modificação do projeto'],
  ['C5', 'Falha no planejamento'], ['C6', 'Falta de mão de obra'],
  ['C7', 'Falta de material'], ['C8', 'Interferência de outra atividade'],
  ['C9', 'Problema com clima'], ['C10', 'Problema com segurança do trabalho'],
  ['C11', 'Projeto executivo não concluído'],
  ['C12', 'Qualidade em desacordo / retrabalho (RNC)'],
  ['C13', 'Tarefa anterior não concluída']
];

/* Status das grades PS (PS_Corrente/PS_Justificada):
 * =IF(%Prev=%Exec,"OK",IF(%Exec>%Prev,"Adiantado","Atrasado")).
 * Faróis do modelo: OK #D9E1F2 · Adiantado #00B050 · Atrasado #FF0000. */
var PS_FAROL = { ok: '#D9E1F2', adiantado: '#00B050', atrasado: '#FF0000' };
function psStatus(prevPct, realPct) {
  if (prevPct === null || prevPct === undefined || realPct === null || realPct === undefined) return null;
  var p = Math.round(prevPct * 10) / 10, r = Math.round(realPct * 10) / 10;
  if (r === p) return { key: 'ok', label: 'OK' };
  return r > p ? { key: 'adiantado', label: 'Adiantado' } : { key: 'atrasado', label: 'Atrasado' };
}
/* Farol do avanço físico (Quadro/slides): Concluído / No Prazo / Adiantado / Atrasado */
function farolFisico(realPct, prevPct) {
  if (realPct === null || realPct === undefined) return null;
  if (realPct >= 100) return { key: 'concluido', label: 'Concluído' };
  var st = psStatus(prevPct, realPct);
  if (!st) return null;
  return st.key === 'ok' ? { key: 'ok', label: 'No Prazo' } : st;
}

/* Plano de ação — status automático da Base e Matriz (aba Plano de Ação):
 * com conclusão → "Concluída"; sem conclusão: necessidade ≥ tendência →
 * "No prazo", necessidade < tendência → "Atrasada". Override manual do
 * modelo ("Cancelada"/"Rotina") tem prioridade. */
function acaoStatus(a) {
  if (!a) return '';
  if (a.statusManual) return a.statusManual;
  if (a.conclusao) return 'Concluída';
  if (!a.necessidade) return '';
  var tend = a.tendencia || a.necessidade;
  return a.necessidade >= tend ? 'No prazo' : 'Atrasada';
}
function acaoCounters(acoes) {
  var c = { 'Atrasada': 0, 'No prazo': 0, 'Concluída': 0, 'Cancelada': 0, 'Rotina': 0, total: 0 };
  (acoes || []).forEach(function (a) {
    var s = acaoStatus(a);
    if (s && c[s] !== undefined) c[s]++;
    c.total++;
  });
  return c;
}

/* Ações vivas dos desvios: ficam no registro da obra, não no bucket semanal.
 * Mantemos as ações legadas da aba Pendências no mesmo array para preservar
 * JSONs e fluxos existentes; os registros novos são identificados por `id`. */
function isWeeklyPlanAction(action) {
  return !!action && (Object.prototype.hasOwnProperty.call(action, 'id') ||
    Object.prototype.hasOwnProperty.call(action, 'texto') ||
    Object.prototype.hasOwnProperty.call(action, 'origem'));
}
function createWeeklyAction(texto, responsavel, prazo, origem) {
  return {
    id: 'acao-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
    texto: String(texto || '').trim(),
    responsavel: String(responsavel || '').trim(),
    prazo: String(prazo || ''),
    origem: String(origem || ''),
    status: 'aberta',
    concluidaEm: ''
  };
}
function normalizeWeeklyActions(actions) {
  if (!Array.isArray(actions)) return [];
  return actions.map(function (action) {
    if (!isWeeklyPlanAction(action)) return action;
    action = action || {};
    return {
      id: String(action.id || ('acao-' + Date.now().toString(36) +
        '-' + Math.random().toString(36).slice(2))),
      texto: String(action.texto || ''),
      responsavel: String(action.responsavel || ''),
      prazo: String(action.prazo || ''),
      origem: String(action.origem || ''),
      status: action.status === 'concluida' ? 'concluida' : 'aberta',
      concluidaEm: String(action.concluidaEm || '')
    };
  });
}
function completeWeeklyAction(action, concluidaEm) {
  if (!isWeeklyPlanAction(action) || action.status === 'concluida') return action;
  action.status = 'concluida';
  action.concluidaEm = String(concluidaEm || '');
  return action;
}

/* Matriz PFM (Base e Matriz): nota 1–5 por lookup bidimensional
 * (linha = aderência econômica, coluna = aderência física; MATCH aproximado
 * sobre aderências arredondadas a 2 casas, como o =ROUND do Portfólio).
 * As faixas abaixo são a grade real 101×100 do modelo, comprimida em
 * run-length (8 padrões de linha) a partir do arquivo — reprodução fiel.
 * Fora da faixa da matriz (0,50–1,50), usa-se a faixa extrema (na planilha,
 * o MATCH retornaria erro abaixo de 0,50). */
var PFM_GROUPS = [
  { econFrom: 0.50, runs: [[0.50, 1], [0.80, 2], [0.85, 3], [0.90, 4], [0.98, 5]] },
  { econFrom: 0.85, runs: [[0.50, 1], [0.80, 2], [0.85, 3], [0.90, 4], [1.00, 5]] },
  { econFrom: 0.90, runs: [[0.50, 1], [0.80, 2], [0.85, 3], [0.95, 4], [1.00, 5]] },
  { econFrom: 0.95, runs: [[0.50, 1], [0.80, 2], [0.85, 3], [0.95, 4], [1.02, 5]] },
  { econFrom: 0.97, runs: [[0.50, 1], [0.80, 2], [0.90, 3], [0.98, 4]] },
  { econFrom: 1.00, runs: [[0.50, 1], [0.85, 2], [0.95, 3]] },
  { econFrom: 1.05, runs: [[0.50, 1], [0.90, 2]] },
  { econFrom: 1.15, runs: [[0.50, 1]] }
];
var PFM_LABELS = { 1: 'Ruim', 2: 'Regular', 3: 'Bom', 4: 'Ótimo', 5: 'Excelente' };
function pfmNote(aderFis, aderEcon) {
  if (aderFis === null || aderFis === undefined || aderEcon === null || aderEcon === undefined ||
      isNaN(aderFis) || isNaN(aderEcon)) return null;
  var f = Math.round(aderFis * 100) / 100, e = Math.round(aderEcon * 100) / 100;
  var group = PFM_GROUPS[0];
  PFM_GROUPS.forEach(function (g) { if (e >= g.econFrom) group = g; });
  var note = group.runs[0][1];
  group.runs.forEach(function (r) { if (f >= r[0]) note = r[1]; });
  return note;
}

/* % previsto acumulado do projeto numa data qualquer (mesma ponderação da
 * Fase A: folhas sem marco com baseline, distribuição linear em dias úteis). */
function plannedPctAt(model, date) {
  var leaves = model.activities.filter(function (a) {
    return a.isLeaf && !a.isMilestone && a.baselineStart && a.baselineFinish;
  });
  if (!leaves.length) return null;
  return weightedPct(leaves, function (a) { return plannedFractionAt(a, date) * 100; });
}

/* Série REPROGRAMADO ACUM. (aba DADOS): pontos acumulados (%) por data.
 * Geração padrão: até a data de status, cola no realizado acumulado; depois,
 * avança linearmente (dias úteis) do % real até 100% no término reprogramado
 * (campo do usuário ou a tendência da Fase A). Pontos lançados pelo usuário
 * (reprog.points) substituem a geração naquelas datas. */
function generateReprogramPoints(model, metrics, reprog) {
  reprog = reprog || {};
  var finish = isoToDate(reprog.finishDate) || metrics.tendenciaDate;
  if (!finish) return [];
  finish = toDay(finish);
  var sd = toDay(metrics.statusDate);
  var real = metrics.realPct || 0;
  var realizedByDate = {};
  metrics.curvePoints.forEach(function (p) {
    realizedByDate[p.date.getTime()] = p.realized;
  });
  var dateSet = {};
  metrics.curvePoints.forEach(function (p) { dateSet[p.date.getTime()] = p.date; });
  dateSet[sd.getTime()] = sd;
  dateSet[finish.getTime()] = finish;
  Object.keys(reprog.points || {}).forEach(function (iso) {
    var d = isoToDate(iso);
    if (d) dateSet[d.getTime()] = d;
  });
  var totalWD = countWeekdays(sd, finish);
  var dates = Object.keys(dateSet).map(function (k) { return dateSet[k]; })
    .sort(function (a, b) { return a - b; });
  return dates.map(function (date) {
    var iso = dateToISO(date);
    if (reprog.points && reprog.points[iso] !== undefined && reprog.points[iso] !== '') {
      return { date: date, value: clamp(numOr(reprog.points[iso]), 0, 100) };
    }
    var v;
    if (date <= sd) {
      var rv = realizedByDate[date.getTime()];
      v = (rv === null || rv === undefined) ? 0 : rv;
    } else if (date >= finish) {
      v = 100;
    } else if (totalWD <= 0) {
      v = 100;
    } else {
      v = real + (100 - real) * (countWeekdays(sd, date) / totalWD);
    }
    return { date: date, value: clamp(v, 0, 100) };
  });
}
/* Valor reprogramado acumulado numa data (interpolação linear no tempo). */
function reprogrammedAt(points, date) {
  if (!points || !points.length) return null;
  var d = toDay(date);
  if (d <= points[0].date) return points[0].value;
  if (d >= points[points.length - 1].date) return points[points.length - 1].value;
  for (var i = 1; i < points.length; i++) {
    if (d <= points[i].date) {
      var a = points[i - 1], b = points[i];
      var span = b.date - a.date;
      if (!span) return b.value;
      return a.value + (b.value - a.value) * ((d - a.date) / span);
    }
  }
  return points[points.length - 1].value;
}
/* Curva completa da Fase B: previsto (baseline) × reprogramado × realizado. */
function buildCurveData(model, metrics, reprog) {
  var rp = generateReprogramPoints(model, metrics, reprog);
  var byTime = {};
  metrics.curvePoints.forEach(function (p) { byTime[p.date.getTime()] = p; });
  var dateSet = {};
  metrics.curvePoints.forEach(function (p) { dateSet[p.date.getTime()] = p.date; });
  rp.forEach(function (p) { dateSet[p.date.getTime()] = p.date; });
  var dates = Object.keys(dateSet).map(function (k) { return dateSet[k]; })
    .sort(function (a, b) { return a - b; });
  return dates.map(function (date) {
    var base = byTime[date.getTime()];
    return {
      date: date,
      planned: base ? base.planned : plannedPctAt(model, date),
      realized: base ? base.realized : null,
      reprog: rp.length ? reprogrammedAt(rp, date) : null
    };
  });
}

/* Resumo por disciplina/frente (a lógica da aba Resumo, refeita sem #REF!):
 * Prev × Real × Desvio × Farol PS; desvio ≤ −2 p.p. → "PLANO DE AÇÃO".
 * O previsto reprogramado por disciplina usa o reescalonamento proporcional
 * do projeto (fator = reprogramado ÷ previsto do projeto na data de status),
 * pois a série reprogramada do modelo (DADOS) é do projeto, não por disciplina. */
/* Resumo por disciplina MANUAL da One Page (resumo curado do relatório):
 * linhas lançadas pelo usuário, por semana — Disciplina/Frente, % Prev. e
 * % Real editáveis; Desvio (Real − Prev, em p.p.) e Farol (regra PS) são
 * CALCULADOS, nunca digitados. É coisa distinta da análise calculada por
 * disciplina a partir do cronograma (disciplineRows, aba Previsto ×
 * Realizado e Desvio), que continua automática — fontes diferentes, sem
 * duplicar. */
function emptyResumoDiscRow() {
  return { disciplina: '', prev: '', real: '', acao: '' };
}
function normalizeResumoDisc(list) {
  if (!Array.isArray(list)) return [emptyResumoDiscRow()];
  var rows = list.map(function (x) {
    x = x || {};
    return {
      disciplina: x.disciplina || '',
      prev: (x.prev === null || x.prev === undefined) ? '' : String(x.prev),
      real: (x.real === null || x.real === undefined) ? '' : String(x.real),
      acao: x.acao || ''
    };
  });
  return rows.length ? rows : [emptyResumoDiscRow()];
}
function resumoDiscComputed(row) {
  var p = (row.prev === '' || row.prev === null || row.prev === undefined)
    ? null : numOr(row.prev);
  var r = (row.real === '' || row.real === null || row.real === undefined)
    ? null : numOr(row.real);
  return {
    prev: p, real: r,
    deviationPP: (p !== null && r !== null) ? r - p : null,
    farol: psStatus(p, r)
  };
}

function disciplineRows(model, metrics, reprog) {
  var rp = generateReprogramPoints(model, metrics, reprog);
  var reprogStatus = rp.length ? reprogrammedAt(rp, metrics.statusDate) : null;
  var factor = (reprogStatus !== null && metrics.plannedPct) ? reprogStatus / metrics.plannedPct : null;
  var rows = metrics.groups.map(function (g) {
    var reprogPrev = (factor !== null && g.plannedPct !== null)
      ? clamp(g.plannedPct * factor, 0, 100) : null;
    return {
      key: g.key, name: g.name, code: g.code,
      planned: g.plannedPct, real: g.realPct, deviationPP: g.deviationPP,
      reprogPrev: reprogPrev,
      deviationReprogPP: (reprogPrev !== null && g.realPct !== null) ? g.realPct - reprogPrev : null,
      farol: psStatus(g.plannedPct, g.realPct),
      needsPlan: g.deviationPP !== null && g.deviationPP <= -2
    };
  });
  return { rows: rows, reprogStatus: reprogStatus };
}

/* ==================== Dados do projeto (Etapa 1) ====================
 * Formulário inicial, preenchido pelo usuário ANTES da importação
 * (Etapa 2). Campos fiéis à aba Entrada do Relatório Semanal, SOMENTE
 * estes 6 — SEMANA e INTERVALO DA SEMANA ficaram de fora por decisão do
 * Marcos (não são relevantes e podem atrapalhar); o nº da semana segue
 * como cálculo interno (weekNumberAt), nunca como campo.
 * Os valores vivem nos lançamentos do projeto (entries.projeto), com o
 * mesmo mecanismo de persistência (localStorage + exportar/importar
 * JSON), e alimentam o cabeçalho da One Page / relatório impresso. */
var PROJETO_FIELDS = [
  { key: 'projeto', label: 'PROJETO', type: 'text' },
  { key: 'contratoNumero', label: 'CONTRATO Nº', type: 'text' },
  { key: 'obra', label: 'OBRA', type: 'text' },
  { key: 'inicioObra', label: 'INÍCIO DA OBRA', type: 'date' },
  { key: 'terminoObra', label: 'TÉRMINO DA OBRA', type: 'date' },
  { key: 'dataRelatorio', label: 'DATA', type: 'date' }
];
function emptyProjeto() {
  return { projeto: '', contratoNumero: '', obra: '',
    inicioObra: '', terminoObra: '', dataRelatorio: '' };
}
function normalizeProjeto(p) {
  var base = emptyProjeto();
  if (!p || typeof p !== 'object') return base;
  PROJETO_FIELDS.forEach(function (f) {
    if (p[f.key] !== undefined && p[f.key] !== null) base[f.key] = String(p[f.key]);
  });
  return base;
}
function projetoHasValues(p) {
  if (!p) return false;
  return PROJETO_FIELDS.some(function (f) {
    return String(p[f.key] || '').trim() !== '';
  });
}
/* Formulário da Etapa 1: rótulos à esquerda e campos à direita, no
 * espírito da aba Entrada do modelo, mas na paleta oficial Concretizze
 * (style.css). Datas como 'AAAA-MM-DD' (valor de input type=date). */
function renderProjectForm(projeto, editing, configuredGoals) {
  var p = normalizeProjeto(projeto);
  var rows = PROJETO_FIELDS.map(function (f) {
    return '<div class="pj-row"><label for="pj-' + f.key + '">' + f.label + '</label>' +
      '<input type="' + f.type + '" id="pj-' + f.key + '" data-projeto="' + f.key +
      '" value="' + esc(p[f.key]) + '"></div>';
  }).join('');
  var okrRows = '';
  if (editing) {
    var goals = normalizeOkrGoals(configuredGoals);
    okrRows = '<h3>Resultados-chave (OKR) da obra</h3>' +
      '<p class="muted">Configure até 4 metas. O progresso é calculado automaticamente pelas métricas da One Page. ' +
      'Para desvio físico, o alvo é o limite tolerado em pontos percentuais.</p>' +
      goals.concat(Array(Math.max(0, 4 - goals.length)).fill(null)).map(function (goal, i) {
        return '<div class="pj-row"><label for="pj-okr-metric-' + i + '">Resultado-chave ' + (i + 1) + '</label>' +
          '<div class="pj-okr-fields"><select id="pj-okr-metric-' + i + '" data-okr-metric>' +
          '<option value="">Sem meta</option>' +
          OKR_METRICS.map(function (metric) {
            return '<option value="' + metric.key + '"' +
              (goal && goal.metric === metric.key ? ' selected' : '') + '>' +
              esc(metric.label) + '</option>';
          }).join('') + '</select>' +
          '<label class="sr-only" for="pj-okr-target-' + i + '">Alvo numérico da meta ' + (i + 1) + '</label>' +
          '<input type="number" min="0.01" step="any" id="pj-okr-target-' + i +
          '" data-okr-target placeholder="Alvo" value="' + (goal ? esc(goal.target) : '') + '">' +
          '</div></div>';
      }).join('');
  }
  return '<div class="pj-form">' +
    '<p class="step-tag">Etapa 1 de 2 · Dados do projeto</p>' +
    '<h2>Dados do projeto</h2>' +
    '<p class="muted">' + (editing
      ? 'Editando os dados do projeto. Ao salvar, eles voltam a valer no ' +
        'cabeçalho da One Page e do relatório impresso.'
      : 'Preencha os dados do projeto. Na etapa seguinte, você importa o ' +
        'cronograma (XML ou XER).') + '</p>' +
    rows + okrRows +
    '<div class="pj-actions"><span></span>' +
    '<button type="button" id="btn-continue" class="btn-primary">' +
    (editing ? 'Salvar e voltar' : 'Continuar') + '</button></div>' +
    '</div>';
}

/* Rascunho da Etapa 1: enquanto o projeto ainda não foi importado (não há
 * chave de lançamentos), o formulário fica guardado neste navegador. */
var PROJETO_DRAFT_KEY = 'czz-gestao:projeto-form:draft';
function loadProjetoDraft() {
  try {
    if (typeof localStorage === 'undefined') return emptyProjeto();
    var raw = localStorage.getItem(PROJETO_DRAFT_KEY);
    return raw ? normalizeProjeto(JSON.parse(raw)) : emptyProjeto();
  } catch (err) { return emptyProjeto(); }
}
function saveProjetoDraft(p) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROJETO_DRAFT_KEY, JSON.stringify(normalizeProjeto(p)));
    }
  } catch (err) { /* sem persistência: mantém em memória */ }
}

/* ==================== Lançamentos semanais (Fase B) ====================
 * O que não vem do cronograma importado é lançado no app e fica salvo no
 * navegador (localStorage), por projeto. Exportação/importação em JSON.
 * Estrutura: { v, projeto{6 campos da Etapa 1}, okrs[], meta, economico, rev,
 *   weeks{ 'AAAA-MM-DD': {...} },
 *   pendencias[], acoes[], desvios{uid}, riscos{uid}, marcosTendencia{uid},
 *   recursos{uid}, reprog{finishDate, points{}}, subcontratadas[], fotos[],
 *   progManual[]{nome, inicio, fim, recurso, risco} }
 */
var ENTRIES_PREFIX = 'czz-gestao:lancamentos:v1:';
/* OKRs suportam apenas métricas já calculadas pela aplicação. */
var OKR_METRICS = [
  { key: 'monthly-physical', label: 'Avanço físico realizado × previsto do mês' },
  { key: 'weekly-rdo', label: '% de dias com RDO lançado na semana' },
  { key: 'physical-deviation', label: 'Desvio físico atual dentro do tolerado' }
];
function normalizeOkrGoals(goals) {
  if (!Array.isArray(goals)) return [];
  var validKeys = OKR_METRICS.map(function (metric) { return metric.key; });
  return goals.map(function (goal) {
    goal = goal || {};
    var target = Number(goal.target);
    if (validKeys.indexOf(goal.metric) < 0 || !Number.isFinite(target) || target <= 0) return null;
    return { metric: goal.metric, target: target };
  }).filter(Boolean).slice(0, 4);
}
/* Regra única do farol OKR: verde ≥ 90% do alvo; amarelo ≥ 70% e < 90%;
 * vermelho < 70%. O progresso é relativo ao alvo, não um campo digitável. */
function okrFarol(progressPct) {
  if (progressPct === null || progressPct === undefined || !Number.isFinite(progressPct)) return null;
  if (progressPct >= 90) return { key: 'green', label: 'Verde' };
  if (progressPct >= 70) return { key: 'yellow', label: 'Amarelo' };
  return { key: 'red', label: 'Vermelho' };
}
function okrMetricValue(goal, model, metrics, entries) {
  if (goal.metric === 'monthly-physical') {
    var date = metrics.statusDate;
    var monthStart = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
    var baselineLeaves = metrics.leaves.filter(function (activity) {
      return activity.baselineStart && activity.baselineFinish;
    });
    var plannedStart = weightedPct(baselineLeaves, function (activity) {
      return plannedFractionAt(activity, monthStart) * 100;
    });
    var plannedEnd = weightedPct(baselineLeaves, function (activity) {
      return plannedFractionAt(activity, date) * 100;
    });
    var realizedStart = weightedPct(baselineLeaves, function (activity) {
      return activity.percent * realizedFractionAt(activity, monthStart, date);
    });
    var realizedEnd = weightedPct(baselineLeaves, function (activity) {
      return activity.percent * realizedFractionAt(activity, date, date);
    });
    var plannedDelta = plannedEnd - plannedStart;
    return plannedDelta > 0 ? ((realizedEnd - realizedStart) / plannedDelta) * 100 : null;
  }
  if (goal.metric === 'weekly-rdo') {
    var completeness = diarioCompletude(entries, metrics.statusDate);
    return completeness.total > 0 ? (completeness.lancados / completeness.total) * 100 : null;
  }
  if (goal.metric === 'physical-deviation') return metrics.deviationPP;
  return null;
}
function okrProgress(goal, value) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (goal.metric === 'physical-deviation') {
    return value === 0 ? 100 : Math.min(100, (goal.target / Math.abs(value)) * 100);
  }
  return Math.max(0, (value / goal.target) * 100);
}
function renderOkrStrip(model, metrics, entries) {
  var goals = normalizeOkrGoals(entries.okrs);
  if (!goals.length) return '';
  var cards = goals.map(function (goal) {
    var metric = OKR_METRICS.find(function (item) { return item.key === goal.metric; });
    var value = okrMetricValue(goal, model, metrics, entries);
    var progress = okrProgress(goal, value);
    var light = okrFarol(progress);
    var valueText = value === null || value === undefined
      ? '—' : goal.metric === 'physical-deviation' ? fmtPP(value) : fmtPct(value);
    var targetText = goal.metric === 'physical-deviation' ? fmtPP(goal.target) : fmtPct(goal.target);
    return '<article class="okr-card" data-okr="' + goal.metric + '">' +
      '<h3>' + esc(metric.label) + '</h3>' +
      '<p class="okr-value">' + valueText + ' <small>alvo ' + targetText + '</small></p>' +
      '<div class="okr-progress-row"><span data-okr-progress="' +
      (progress === null ? '' : progress.toFixed(1)) + '">Progresso: ' +
      (progress === null ? '—' : progress.toFixed(1).replace('.', ',') + '%') + '</span>' +
      (light ? '<span class="okr-light okr-' + light.key + '">' + light.label + '</span>' :
        '<span class="okr-light okr-none">Sem dados</span>') + '</div>' +
      (progress === null ? '' : '<div class="okr-progress-track"><span style="width:' +
        Math.min(100, progress).toFixed(1) + '%"></span></div>') +
      '</article>';
  }).join('');
  return '<section class="okr-strip" aria-label="Metas da obra">' +
    '<h2>Metas da obra · OKR</h2><div class="okr-grid">' + cards + '</div></section>';
}
/* Funções-semente dos histogramas: as 16 funções reais do quadro MÃO DE OBRA
 * da Programação Semanal, classificadas pela regra do estudo de classificação
 * (MOD = executa; MOI = apoia/supervisiona) + os 10 equipamentos reais da
 * aba Histograma_EQUIP. Editáveis no app (a grade dos modelos é livre). */
var FUNCOES_SEED = {
  MOD: ['Carpinteiro', 'Pedreiro', 'Ajudante', 'Montador', 'Eletricista',
    'Armador', 'Operador de munck', 'Topógrafo', 'Motorista'],
  MOI: ['Engenheiro Eletricista', 'Técnico de Segurança do Trabalho',
    'Técnico de Meio Ambiente/Qualidade', 'Supervisor de obra',
    'Encarregado Civil', 'Encarregado Montagem', 'Auxiliar Administrativo',
    'Auxiliar de Limpeza', 'Almoxarife'],
  EQUIP: ['Retroescavadeira', 'Caminhão Caçamba', 'Perfuratriz',
    'Caminhão Munck', 'Ônibus', 'Carro Apoio', 'Mini Escavadeira',
    'Rolo Compactador', 'Escavadeira Hidráulica', 'Prancha']
};
var HIST_CATS = [
  { key: 'MOD', label: 'Mão de Obra Direta (MOD)' },
  { key: 'MOI', label: 'Mão de Obra Indireta (MOI)' },
  { key: 'EQUIP', label: 'Equipamentos' }
];
function projectKeyOf(model) {
  return (model.name || '') + '|' + (model.fileName || '');
}
function weekKeyOf(date) { return dateToISO(date); }
function emptyWeek() {
  var ef = {};
  HIST_CATS.forEach(function (c) {
    ef[c.key] = {
      funcoes: FUNCOES_SEED[c.key].map(function (n) { return { nome: n, prev: '', real: '' }; })
    };
  });
  return { pontos: [], fatos: '', ssma: '', clima: {}, efetivo: ef,
    resumoDisc: [emptyResumoDiscRow()] };
}
function emptyEntries() {
  return {
    v: 1,
    projeto: emptyProjeto(),
    meta: { contrato: '', contratada: '', etapa: '', responsavel: '' },
    economico: { plan: null, real: null, capexOrcado: null, capexForecast: null },
    rev: 0, weeks: {}, pendencias: [], acoes: [], desvios: {}, riscos: {},
    marcosTendencia: {}, recursos: {},
    reprog: { finishDate: '', points: {} },
    subcontratadas: [], fotos: [], progManual: [],
    dias: {}, okrs: [], baselines: [], baselineVigenteId: ''
  };
}
function normalizeBaselines(baselines) {
  if (!Array.isArray(baselines)) return [];
  return baselines.filter(function (baseline) {
    return baseline && typeof baseline === 'object';
  }).map(function (baseline) {
    return {
      id: String(baseline.id || ''),
      nome: String(baseline.nome || ''),
      criadaEm: String(baseline.criadaEm || ''),
      motivo: String(baseline.motivo || ''),
      aprovadaPor: String(baseline.aprovadaPor || ''),
      atividades: Array.isArray(baseline.atividades)
        ? baseline.atividades.map(function (activity) {
            return {
              uid: String(activity && activity.uid || ''),
              codigo: String(activity && activity.codigo || ''),
              nome: String(activity && activity.nome || ''),
              inicio: activity && activity.inicio ? String(activity.inicio) : null,
              termino: activity && activity.termino ? String(activity.termino) : null
            };
          }) : []
    };
  });
}
function snapshotActivities(model, plannedDates) {
  return model.activities.map(function (activity) {
    var dates = plannedDates
      ? { inicio: activity.start, termino: activity.finish }
      : { inicio: activity.baselineStart, termino: activity.baselineFinish };
    return {
      uid: String(activity.uid),
      codigo: String(activity.code || ''),
      nome: String(activity.name || ''),
      inicio: dates.inicio ? dateToISO(dates.inicio) : null,
      termino: dates.termino ? dateToISO(dates.termino) : null
    };
  });
}
function applyCurrentBaseline(entries, model) {
  var active = entries.baselines.find(function (baseline) {
    return baseline.id === entries.baselineVigenteId;
  });
  if (!active) return;
  var byUid = Object.create(null);
  active.atividades.forEach(function (activity) {
    byUid[activity.uid] = activity;
  });
  model.activities.forEach(function (activity) {
    if (!Object.prototype.hasOwnProperty.call(byUid, String(activity.uid))) return;
    var dates = byUid[String(activity.uid)];
    activity.baselineStart = isoToDate(dates.inicio);
    activity.baselineFinish = isoToDate(dates.termino);
  });
}
function ensureBaselines(entries, model, createdAt) {
  entries.baselines = normalizeBaselines(entries.baselines);
  if (!entries.baselines.length) {
    entries.baselines.push({
      id: 'LB0',
      nome: 'Baseline inicial',
      criadaEm: createdAt || dateToISO(new Date()),
      motivo: 'Baseline atual importada',
      aprovadaPor: 'Importação inicial',
      atividades: snapshotActivities(model, false)
    });
    entries.baselineVigenteId = 'LB0';
  } else if (!entries.baselines.some(function (baseline) {
    return baseline.id === entries.baselineVigenteId;
  })) {
    entries.baselineVigenteId = entries.baselines[entries.baselines.length - 1].id;
  }
  applyCurrentBaseline(entries, model);
  return entries;
}
function createBaseline(entries, model, motivo, aprovadaPor, createdAt) {
  motivo = String(motivo || '').trim();
  aprovadaPor = String(aprovadaPor || '').trim();
  if (!motivo || !aprovadaPor) {
    throw new Error('Informe o motivo e quem aprovou a nova baseline.');
  }
  ensureBaselines(entries, model, createdAt);
  var nextNumber = entries.baselines.reduce(function (max, baseline) {
    var match = /^LB(\d+)$/.exec(baseline.id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, -1) + 1;
  var id = 'LB' + nextNumber;
  var baseline = {
    id: id,
    nome: 'Baseline ' + id,
    criadaEm: createdAt || dateToISO(new Date()),
    motivo: motivo,
    aprovadaPor: aprovadaPor,
    atividades: snapshotActivities(model, true)
  };
  entries.baselines.push(baseline);
  entries.baselineVigenteId = id;
  applyCurrentBaseline(entries, model);
  return baseline;
}
function normalizeProgManual(list) {
  if (!Array.isArray(list)) return [];
  return list.map(function (x) {
    x = x || {};
    return {
      nome: x.nome || '', inicio: x.inicio || '', fim: x.fim || '',
      recurso: x.recurso || '', risco: x.risco || ''
    };
  });
}
function normalizeEntries(e) {
  var base = emptyEntries();
  if (!e || typeof e !== 'object') return base;
  base.projeto = normalizeProjeto(e.projeto);
  base.meta = Object.assign(base.meta, e.meta || {});
  base.economico = Object.assign(base.economico, e.economico || {});
  base.rev = e.rev || 0;
  base.weeks = e.weeks || {};
  base.pendencias = e.pendencias || [];
  base.acoes = normalizeWeeklyActions(e.acoes);
  base.desvios = e.desvios || {};
  base.riscos = e.riscos || {};
  base.marcosTendencia = e.marcosTendencia || {};
  base.recursos = e.recursos || {};
  base.reprog = Object.assign(base.reprog, e.reprog || {});
  base.reprog.points = (e.reprog && e.reprog.points) || {};
  base.subcontratadas = e.subcontratadas || [];
  base.fotos = e.fotos || [];
  base.progManual = normalizeProgManual(e.progManual);
  base.okrs = normalizeOkrGoals(e.okrs);
  /* Diário de Obras: JSON sem o bloco `dias` vira {} (sem perda) — e o
   * clima de cada semana é normalizado para o objeto estendido
   * {mm, condicao, praticavel} (valores legados simples viram mm). */
  base.dias = normalizeDias(e.dias);
  base.baselines = normalizeBaselines(e.baselines);
  base.baselineVigenteId = String(e.baselineVigenteId || '');
  Object.keys(base.weeks).forEach(function (k) {
    if (base.weeks[k] && base.weeks[k].clima) {
      base.weeks[k].clima = normalizeClimaMap(base.weeks[k].clima);
    }
  });
  return base;
}
function loadEntries(key) {
  try {
    if (typeof localStorage === 'undefined') return emptyEntries();
    var raw = localStorage.getItem(ENTRIES_PREFIX + key);
    return raw ? normalizeEntries(JSON.parse(raw)) : emptyEntries();
  } catch (err) { return emptyEntries(); }
}
var SAVE_ERROR_MSG = '⚠ Não foi possível salvar neste navegador (espaço cheio, provavelmente pelas fotos). Exporte os lançamentos agora para não perder o trabalho.';
var FOTO_MAX_PX = 1024;
var FOTO_JPEG_QUALITY = 0.72;
var ENTRIES_WARN_BYTES = Math.round(3.5 * 1024 * 1024); // ~3,5 MB estimados
var saveErrorState = { failed: false, message: '' };

function entriesSizeBytes(entries) {
  try {
    var json = JSON.stringify(entries || {});
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length;
    return json.length;
  } catch (err) { return 0; }
}
function formatSizeKB(bytes) {
  return (bytes / 1024).toFixed(1).replace('.', ',') + ' KB';
}
function checkEntriesSizeWarning(entries) {
  var bytes = entriesSizeBytes(entries);
  var warn = bytes >= ENTRIES_WARN_BYTES;
  return {
    warn: warn,
    bytes: bytes,
    kb: Math.round((bytes / 1024) * 10) / 10,
    message: warn
      ? '⚠ Os lançamentos atingiram ' + formatSizeKB(bytes) + ' (~' +
        (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') +
        ' MB) neste navegador, próximo do limite de espaço (provavelmente pelas fotos). Exporte os lançamentos para não perder o trabalho.'
      : ''
  };
}
function renderSaveErrorBanner(show) {
  saveErrorState.failed = !!show;
  saveErrorState.message = show ? SAVE_ERROR_MSG : '';
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  var banner = document.getElementById('save-error-banner');
  if (!banner) return;
  var textEl = document.getElementById('save-error-text');
  if (textEl) textEl.textContent = show ? SAVE_ERROR_MSG : '';
  banner.hidden = !show;
  if (show) {
    var warnBanner = document.getElementById('foto-size-warning');
    if (warnBanner) warnBanner.hidden = true;
  }
}
function getSaveErrorState() {
  return { failed: saveErrorState.failed, message: saveErrorState.message };
}
function renderFotoSizeWarning(entries) {
  var check = checkEntriesSizeWarning(entries);
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return check;
  var warnBanner = document.getElementById('foto-size-warning');
  if (!warnBanner) return check;
  if (!check.warn || saveErrorState.failed) {
    warnBanner.hidden = true;
    return check;
  }
  var textEl = document.getElementById('foto-size-warning-text');
  if (textEl) textEl.textContent = check.message;
  warnBanner.hidden = false;
  return check;
}
function fotoTargetSize(width, height, maxPx) {
  var max = maxPx || FOTO_MAX_PX;
  var scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale)
  };
}
/* Redução de foto no navegador (máx. 1024 px, JPEG 0,72) — o MESMO
 * mecanismo das fotos da semana (One Page) e das fotos do dia
 * (Diário, até 4/dia). */
function processFoto(file, onReady) {
  var img = new Image();
  var url = URL.createObjectURL(file);
  img.onload = function () {
    URL.revokeObjectURL(url);
    var size = fotoTargetSize(img.width, img.height, FOTO_MAX_PX);
    var canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    onReady(canvas.toDataURL('image/jpeg', FOTO_JPEG_QUALITY));
  };
  img.onerror = function () { URL.revokeObjectURL(url); };
  img.src = url;
}
function saveEntries(key, entries) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ENTRIES_PREFIX + key, JSON.stringify(entries));
    }
    renderSaveErrorBanner(false);
    return { ok: true, error: null };
  } catch (err) {
    /* cota cheia (fotos grandes): mantém em memória e exibe banner fixo */
    renderSaveErrorBanner(true);
    return { ok: false, error: SAVE_ERROR_MSG };
  }
}
function getWeek(entries, wk) {
  if (!entries.weeks[wk]) entries.weeks[wk] = emptyWeek();
  var w = entries.weeks[wk];
  if (!w.efetivo) w.efetivo = emptyWeek().efetivo;
  HIST_CATS.forEach(function (c) {
    if (!w.efetivo[c.key]) w.efetivo[c.key] = emptyWeek().efetivo[c.key];
  });
  if (!w.clima) w.clima = {};
  w.clima = normalizeClimaMap(w.clima);
  if (!w.pontos) w.pontos = [];
  /* Resumo manual por disciplina: JSONs antigos (sem o campo) abrem com
   * 1 linha vazia, sem perda. */
  w.resumoDisc = normalizeResumoDisc(w.resumoDisc);
  return w;
}
/* Totais do histograma: soma de todas as funções da classe na semana
 * (o SUMIFS dos modelos: classe × série × semana, sem nível intermediário). */
function efetivoTotals(catData) {
  var p = 0, r = 0;
  ((catData && catData.funcoes) || []).forEach(function (f) {
    p += numOr(f.prev); r += numOr(f.real);
  });
  return { prev: p, real: r };
}
/* FONTE ÚNICA dos Recursos da semana: o total exibido no bloco da One Page
 * É a soma da grade de histogramas da semana — não existe cópia do bloco.
 * Editar o total no bloco grava a diferença nesta linha da própria grade
 * (visível e editável também na aba Histogramas), de modo que a soma da
 * grade passe a ser o total digitado. */
var EFETIVO_AJUSTE_NOME = 'Ajuste (One Page)';
function setEfetivoTotal(week, catKey, field, valor) {
  var cat = week.efetivo[catKey];
  if (!cat || !cat.funcoes) return;
  var outros = 0, ajuste = null;
  cat.funcoes.forEach(function (f) {
    if (f.nome === EFETIVO_AJUSTE_NOME) ajuste = f;
    else outros += numOr(f[field]);
  });
  var delta = numOr(valor) - outros;
  if (!ajuste) {
    if (delta === 0) return;
    ajuste = { nome: EFETIVO_AJUSTE_NOME, prev: '', real: '' };
    cat.funcoes.push(ajuste);
  }
  ajuste[field] = delta === 0 ? '' : String(delta);
  if (ajuste.prev === '' && ajuste.real === '') {
    cat.funcoes.splice(cat.funcoes.indexOf(ajuste), 1);
  }
}
/* Total de terceirizadas mobilizadas: soma da tabela de subcontratadas
 * (a MESMA tabela editada na aba Histogramas e no bloco da One Page). */
function tercTotal(entries) {
  return (entries.subcontratadas || []).reduce(function (s, x) {
    return s + numOr(x.efetivo);
  }, 0);
}

/* ================= Diário de Obras (RDO) =================
 * O fato nasce no dia; a semana é consolidação. FONTE ÚNICA:
 *  - o CLIMA do dia é week.clima[ISO], estendido para
 *    {mm, condicao, praticavel} — editado no Diário, no bloco Clima
 *    da One Page e no painel (sempre o mesmo objeto);
 *  - o REALIZADO semanal, havendo dias de Diário com efetivo na
 *    semana, é a SOMA DOS DIAS (cálculo — a grade exibe, travada);
 *  - entries.dias[ISO] guarda o restante do dia (efetivo diário,
 *    atividades, ocorrências, materiais, fotos, fechamento, adendos).
 */
var CLIMA_CONDICOES = ['Sol', 'Nublado', 'Chuva fraca', 'Chuva forte'];
var CLIMA_PRATICAVEL = ['Praticável', 'Parcial', 'Impraticável'];
var DIA_SITUACOES = ['Iniciada', 'Em andamento', 'Concluída'];
var DIA_CODIGOS = ['P', 'R', 'F', 'N', 'PA'];

function normalizeClimaValue(v) {
  if (v && typeof v === 'object') {
    return {
      mm: (v.mm === null || v.mm === undefined) ? '' : v.mm,
      condicao: v.condicao || '',
      praticavel: v.praticavel || ''
    };
  }
  if (v === null || v === undefined || v === '') {
    return { mm: '', condicao: '', praticavel: '' };
  }
  return { mm: v, condicao: '', praticavel: '' };
}
function normalizeClimaMap(clima) {
  var out = {};
  Object.keys(clima || {}).forEach(function (iso) {
    out[iso] = normalizeClimaValue(clima[iso]);
  });
  return out;
}
/* Clima de um dia (objeto normalizado, sem gravar). */
function climaDia(week, iso) {
  return normalizeClimaValue(week && week.clima ? week.clima[iso] : undefined);
}
function setClimaDia(week, iso, patch) {
  var cur = climaDia(week, iso);
  Object.keys(patch).forEach(function (k) { cur[k] = patch[k]; });
  week.clima[iso] = cur;
  return cur;
}
/* Renderização única do campo de chuva: respeita o fechamento do dia. */
function renderClimaDiaInput(entries, week, iso, options) {
  var opts = options || {};
  var fechado = !!(entries && entries.dias && entries.dias[iso] &&
    entries.dias[iso].fechado);
  var cd = climaDia(week, iso);
  var out = '<input type="number" min="0" step="0.1"';
  if (opts.className) out += ' class="' + esc(opts.className) + '"';
  out += ' data-clima="' + iso + '" value="' + esc(cd.mm) + '"';
  if (fechado) {
    out += ' disabled title="Dia fechado no Diário — reabra para editar"';
  } else if (opts.title) {
    out += ' title="' + esc(opts.title) + '"';
  }
  out += '>';
  return out;
}

function emptyDia() {
  return {
    efetivo: { MOD: {}, MOI: {}, EQUIP: {} },
    atividades: [], ocorrencias: [], materiais: [], fotos: [],
    fechado: false, fechado_por: '', fechado_em: '', editado_por: '', atualizado_em: '',
    adendos: []
  };
}
function normalizeDia(d) {
  var base = emptyDia();
  if (!d || typeof d !== 'object') return base;
  HIST_CATS.forEach(function (c) {
    var src = (d.efetivo && d.efetivo[c.key]) || {};
    Object.keys(src).forEach(function (nome) {
      var v = src[nome] || {};
      base.efetivo[c.key][nome] = {
        p: (v.p === null || v.p === undefined) ? '' : String(v.p),
        r: (v.r === null || v.r === undefined) ? '' : String(v.r)
      };
    });
  });
  base.atividades = (Array.isArray(d.atividades) ? d.atividades : []).map(function (x) {
    x = x || {};
    return { texto: x.texto || '', situacao: x.situacao || '', codigo: x.codigo || '' };
  });
  base.ocorrencias = (Array.isArray(d.ocorrencias) ? d.ocorrencias : []).map(function (x) {
    x = x || {};
    return {
      texto: x.texto || '', causa: x.causa || '',
      horasParadas: (x.horasParadas === null || x.horasParadas === undefined) ? '' : String(x.horasParadas)
    };
  });
  base.materiais = (Array.isArray(d.materiais) ? d.materiais : []).map(function (x) {
    x = x || {};
    return {
      material: x.material || '', fornecedor: x.fornecedor || '', nf: x.nf || '',
      quantidade: (x.quantidade === null || x.quantidade === undefined) ? '' : String(x.quantidade),
      conferido: !!x.conferido
    };
  });
  base.fotos = Array.isArray(d.fotos) ? d.fotos.slice(0, 4) : [];
  base.fechado = !!d.fechado;
  base.fechado_por = d.fechado_por || '';
  base.fechado_em = d.fechado_em || '';
  base.editado_por = d.editado_por || '';
  base.atualizado_em = d.atualizado_em || '';
  base.adendos = (Array.isArray(d.adendos) ? d.adendos : []).map(function (x) {
    x = x || {};
    return { quando: x.quando || '', texto: x.texto || '' };
  });
  return base;
}
function normalizeDias(dias) {
  var out = {};
  if (!dias || typeof dias !== 'object') return out;
  Object.keys(dias).forEach(function (iso) { out[iso] = normalizeDia(dias[iso]); });
  return out;
}
function getDia(entries, iso) {
  if (!entries.dias) entries.dias = {};
  if (!entries.dias[iso]) entries.dias[iso] = emptyDia();
  return entries.dias[iso];
}
/* Os 7 dias (seg–dom) da semana que contém a data dada. */
function semanaDiasISOs(refDate) {
  var start = weekStartMonday(refDate);
  var out = [];
  for (var i = 0; i < 7; i++) out.push(dateToISO(addDays(start, i)));
  return out;
}
function diaTemConteudo(dia, climaObj) {
  if (climaObj && (String(climaObj.mm === null || climaObj.mm === undefined ? '' : climaObj.mm) !== '' ||
      climaObj.condicao || climaObj.praticavel)) return true;
  if (!dia) return false;
  if (dia.fechado) return true;
  var tem = false;
  HIST_CATS.forEach(function (c) {
    var cat = (dia.efetivo || {})[c.key] || {};
    Object.keys(cat).forEach(function (nome) {
      var v = cat[nome] || {};
      if (String(v.p || '') !== '' || String(v.r || '') !== '') tem = true;
    });
  });
  return tem || (dia.atividades || []).length > 0 || (dia.ocorrencias || []).length > 0 ||
    (dia.materiais || []).length > 0 || (dia.fotos || []).length > 0 ||
    (dia.adendos || []).length > 0;
}
/* M6 — "sem dia em branco": dias com conteúdo ÷ dias de segunda até a
 * data de status da semana corrente. */
function diarioCompletude(entries, statusDate) {
  var wk = weekKeyOf(statusDate);
  var week = entries.weeks ? entries.weeks[wk] : null;
  var start = weekStartMonday(statusDate);
  var total = Math.round((toDay(statusDate) - start) / DAY_MS) + 1;
  var lancados = 0;
  for (var i = 0; i < total; i++) {
    var iso = dateToISO(addDays(start, i));
    var dia = entries.dias ? entries.dias[iso] : null;
    if (diaTemConteudo(dia, climaDia(week, iso))) lancados++;
  }
  return { lancados: lancados, total: total };
}
/* Ocorrências lançadas nos dias da semana (consolidação automática
 * para os Pontos de atenção da One Page). */
function ocorrenciasSemana(entries, statusDate) {
  var out = [];
  semanaDiasISOs(statusDate).forEach(function (iso) {
    var dia = entries.dias ? entries.dias[iso] : null;
    ((dia && dia.ocorrencias) || []).forEach(function (o) {
      if (!o || !o.texto) return;
      out.push({ iso: iso, texto: o.texto, causa: o.causa || '', horasParadas: o.horasParadas || '' });
    });
  });
  return out;
}
/* Adendo: nota datada ACRESCENTADA ao dia — nunca edita o lançamento
 * original (é a correção possível do dia fechado). */
function addAdendo(dia, texto, quando) {
  if (!dia || !texto) return dia;
  if (!dia.adendos) dia.adendos = [];
  dia.adendos.push({ quando: quando || '', texto: texto });
  return dia;
}
/* A semana (bucket wk) tem dias de Diário com efetivo realizado na
 * classe? Se sim, o realizado semanal passa a ser a soma dos dias. */
function semanaTemDiario(entries, wk, catKey) {
  var tem = false;
  semanaDiasISOs(isoToDate(wk)).forEach(function (iso) {
    var dia = entries.dias ? entries.dias[iso] : null;
    var cat = dia && dia.efetivo ? dia.efetivo[catKey] : null;
    if (!cat) return;
    Object.keys(cat).forEach(function (nome) {
      if (String((cat[nome] || {}).r || '') !== '') tem = true;
    });
  });
  return tem;
}
/* Realizado semanal de UMA função/equipamento somado dos dias. */
function diarioRealFuncao(entries, wk, catKey, nome) {
  var soma = 0;
  semanaDiasISOs(isoToDate(wk)).forEach(function (iso) {
    var dia = entries.dias ? entries.dias[iso] : null;
    var v = dia && dia.efetivo && dia.efetivo[catKey] ? dia.efetivo[catKey][nome] : null;
    if (v) soma += numOr(v.r);
  });
  return soma;
}
/* Totais da semana com a regra do Diário: Previsto sempre da grade;
 * Realizado = grade (sem Diário) ou SOMA DOS DIAS (com Diário). */
function efetivoTotalsSemana(entries, wk, catKey) {
  var week = getWeek(entries, wk);
  var base = efetivoTotals(week.efetivo[catKey]);
  if (!semanaTemDiario(entries, wk, catKey)) {
    return { prev: base.prev, real: base.real, fromDiario: false };
  }
  var real = 0;
  semanaDiasISOs(isoToDate(wk)).forEach(function (iso) {
    var dia = entries.dias ? entries.dias[iso] : null;
    var cat = dia && dia.efetivo ? dia.efetivo[catKey] : null;
    if (!cat) return;
    Object.keys(cat).forEach(function (nome) { real += numOr(cat[nome].r); });
  });
  return { prev: base.prev, real: real, fromDiario: true };
}
/* Farol de risco da Programação Semanal (cores oficiais dos modelos):
 * Baixo Risco #00B050 · Risco Moderado #FFFF00 · Alto Risco #FF0000. */
var RISCO_FAROL = {
  baixo: { label: 'Baixo risco', bg: '#00B050', fg: '#fff' },
  moderado: { label: 'Risco moderado', bg: '#FFFF00', fg: '#333' },
  alto: { label: 'Alto risco', bg: '#FF0000', fg: '#fff' }
};
function riscoChip(risco) {
  var r = RISCO_FAROL[risco];
  if (!r) return '<span class="muted">—</span>';
  return '<span class="farol" style="background:' + r.bg + ';color:' + r.fg + '">' +
    r.label + '</span>';
}
function riscoOptions(selected) {
  return [['', '—'], ['baixo', 'Baixo risco'], ['moderado', 'Risco moderado'],
    ['alto', 'Alto risco']].map(function (o) {
    return '<option value="' + o[0] + '"' + (selected === o[0] ? ' selected' : '') +
      '>' + o[1] + '</option>';
  }).join('');
}
/* Atividade manual da programação × janela (datas ISO lançadas no app). */
function manualOverlaps(item, win) {
  var ini = isoToDate(item.inicio), fim = isoToDate(item.fim) || ini;
  if (!ini) return false;
  return toDay(fim) >= win.start && toDay(ini) <= win.end;
}

/* Janela da Programação: horizonte de 15 dias corridos a partir da
 * segunda-feira da semana da data de status (a quinzenal era de 14 dias;
 * o Marcos pediu 15 em 14/12/2026). mid = início da 2ª semana. */
function fortnightWindow(statusDate) {
  var start = weekStartMonday(statusDate);
  return { start: start, mid: addDays(start, 7), end: addDays(start, 14) };
}
/* Período efetivo de uma atividade p/ exibição (resumo usa o roll-up). */
function activitySpan(act, metrics) {
  var info = (metrics && metrics.perActivity[act.uid]) || {};
  return {
    start: act.start || act._rollupStart || null,
    finish: act.finish || act._rollupFinish || null,
    baselineStart: act.baselineStart || null,
    baselineFinish: act.baselineFinish || null,
    real: act.isSummary ? info.realPct : act.percent
  };
}
function overlapsWindow(act, metrics, win) {
  var s = activitySpan(act, metrics);
  if (act.isMilestone) {
    var d = s.finish || s.start;
    return !!d && toDay(d) >= win.start && toDay(d) <= win.end;
  }
  if (!s.start || !s.finish) return false;
  return toDay(s.finish) >= win.start && toDay(s.start) <= win.end;
}

/* ============================ Renderização ============================ */

var STATUS_LABEL = {
  'finalizada': 'Finalizada', 'em-execucao': 'Em execução',
  'futura': 'Futura', 'marco': 'Marco', 'resumo': 'Resumo'
};

/* Curva S em SVG (previsto × realizado + tendência) */
function renderCurveSVG(metrics) {
  var pts = metrics.curvePoints;
  if (!pts.length) return '<p class="muted">Curva S indisponível para este arquivo.</p>';
  var W = 880, H = 340, padL = 46, padR = 16, padT = 18, padB = 38;
  var iw = W - padL - padR, ih = H - padT - padB;
  var t0 = pts[0].date.getTime(), t1 = pts[pts.length - 1].date.getTime();
  if (t1 <= t0) t1 = t0 + DAY_MS;
  function X(d) { return padL + ((d.getTime() - t0) / (t1 - t0)) * iw; }
  function Y(v) { return padT + ih - (clamp(v, 0, 100) / 100) * ih; }
  var s = '';
  s += '<svg viewBox="0 0 ' + W + ' ' + H + '" class="curve" role="img" aria-label="Curva S">';
  // grade horizontal 0–100
  for (var g = 0; g <= 100; g += 25) {
    s += '<line x1="' + padL + '" y1="' + Y(g) + '" x2="' + (W - padR) + '" y2="' + Y(g) + '" class="grid"/>';
    s += '<text x="' + (padL - 6) + '" y="' + (Y(g) + 4) + '" class="axis" text-anchor="end">' + g + '%</text>';
  }
  // rótulos de mês
  var seenMonths = {};
  pts.forEach(function (p) {
    var key = p.date.getUTCFullYear() + '-' + p.date.getUTCMonth();
    if (seenMonths[key]) return;
    seenMonths[key] = true;
    var label = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][p.date.getUTCMonth()] +
      '/' + String(p.date.getUTCFullYear()).slice(2);
    s += '<text x="' + X(p.date) + '" y="' + (H - 12) + '" class="axis" text-anchor="middle">' + label + '</text>';
  });
  function polyline(values, cls) {
    var coords = values.filter(function (v) { return v.y !== null && v.y !== undefined; })
      .map(function (v) { return X(v.date).toFixed(1) + ',' + Y(v.y).toFixed(1); });
    return coords.length > 1
      ? '<polyline points="' + coords.join(' ') + '" class="' + cls + '" fill="none"/>'
      : '';
  }
  s += polyline(pts.map(function (p) { return { date: p.date, y: p.planned }; }), 'line-planned');
  s += polyline(pts.map(function (p) { return { date: p.date, y: p.realized }; }), 'line-realized');
  // tendência: da data de status (real atual) até 100% na data de tendência
  if (metrics.tendenciaDate && metrics.realPct !== null) {
    var sd = metrics.statusDate;
    s += '<line x1="' + X(sd) + '" y1="' + Y(metrics.realPct) + '" x2="' +
      X(metrics.tendenciaDate) + '" y2="' + Y(100) + '" class="line-trend"/>';
    s += '<circle cx="' + X(sd) + '" cy="' + Y(metrics.realPct) + '" r="4" class="dot-realized"/>';
  }
  // linha da data de status
  var sdX = X(metrics.statusDate);
  if (sdX >= padL && sdX <= W - padR) {
    s += '<line x1="' + sdX + '" y1="' + padT + '" x2="' + sdX + '" y2="' + (padT + ih) + '" class="line-status"/>';
    s += '<text x="' + sdX + '" y="' + (padT - 5) + '" class="axis" text-anchor="middle">status ' +
      fmtDate(metrics.statusDate) + '</text>';
  }
  s += '</svg>';
  s += '<div class="legend">' +
    (metrics.hasBaseline || metrics.partialBaseline
      ? '<span><i class="sw planned"></i>Previsto acumulado (baseline)</span>' : '') +
    '<span><i class="sw realized"></i>Realizado acumulado</span>' +
    (metrics.tendenciaDate ? '<span><i class="sw trend"></i>Tendência</span>' : '') +
    '</div>';
  if (!metrics.hasBaseline && !metrics.partialBaseline) {
    s += '<p class="warn">Sem linha de base no arquivo: a curva prevista e a tendência não são calculadas. ' +
      'Exporte o cronograma incluindo a baseline para habilitar previsto, aderência e atrasadas.</p>';
  }
  return s;
}

/* Gantt por frente (EAP nível 1) */
function renderGantt(metrics) {
  var groups = metrics.groups;
  if (!groups.length) return '<p class="muted">Sem frentes para exibir.</p>';
  var starts = [], finishes = [];
  groups.forEach(function (g) {
    if (g.start) starts.push(g.start);
    if (g.baselineStart) starts.push(g.baselineStart);
    if (g.finish) finishes.push(g.finish);
    if (g.baselineFinish) finishes.push(g.baselineFinish);
  });
  if (metrics.entregaPrevista) finishes.push(metrics.entregaPrevista);
  var t0 = Math.min.apply(null, starts.map(function (d) { return toDay(d).getTime(); }));
  var t1 = Math.max.apply(null, finishes.map(function (d) { return toDay(d).getTime(); }));
  if (t1 <= t0) t1 = t0 + 30 * DAY_MS;
  function pct(d) { return ((toDay(d).getTime() - t0) / (t1 - t0)) * 100; }
  // cabeçalho de meses
  var months = '';
  var cur = new Date(t0);
  cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), 1));
  while (cur.getTime() <= t1) {
    var left = clamp(((cur.getTime() - t0) / (t1 - t0)) * 100, 0, 100);
    var label = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][cur.getUTCMonth()] +
      '/' + String(cur.getUTCFullYear()).slice(2);
    months += '<span class="gantt-month" style="left:' + left.toFixed(2) + '%">' + label + '</span>';
    cur = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
  }
  var statusLeft = clamp(pct(metrics.statusDate), 0, 100);
  var rows = groups.map(function (g) {
    var bar = '', baseBar = '';
    if (g.start && g.finish) {
      var l = pct(g.start), w = Math.max(0.6, pct(g.finish) - l);
      var fill = g.realPct === null ? 0 : clamp(g.realPct, 0, 100);
      bar = '<div class="gantt-bar" style="left:' + l.toFixed(2) + '%;width:' + w.toFixed(2) + '%">' +
        '<div class="gantt-fill" style="width:' + fill.toFixed(1) + '%"></div></div>';
    }
    if (g.baselineStart && g.baselineFinish) {
      var bl = pct(g.baselineStart), bw = Math.max(0.6, pct(g.baselineFinish) - bl);
      baseBar = '<div class="gantt-baseline" style="left:' + bl.toFixed(2) + '%;width:' + bw.toFixed(2) + '%"></div>';
    }
    var info = 'Real ' + fmtPct(g.realPct) +
      (g.plannedPct !== null ? ' · Prev ' + fmtPct(g.plannedPct) + ' · Desvio ' + fmtPP(g.deviationPP) : '') +
      (g.start && g.finish ? ' · ' + fmtDate(g.start) + ' a ' + fmtDate(g.finish) : '');
    return '<div class="gantt-row">' +
      '<div class="gantt-label"><strong>' + esc(g.name) + '</strong><span>' + esc(info) + '</span></div>' +
      '<div class="gantt-track">' + baseBar + bar +
      '<div class="gantt-status" style="left:' + statusLeft.toFixed(2) + '%"></div></div></div>';
  }).join('');
  return '<div class="gantt"><div class="gantt-months"><div class="gantt-label"></div>' +
    '<div class="gantt-track months">' + months + '</div></div>' + rows + '</div>' +
    '<div class="legend"><span><i class="sw realized"></i>Realizado</span>' +
    '<span><i class="sw bar-rest"></i>Período previsto</span>' +
    (metrics.hasBaseline || metrics.partialBaseline
      ? '<span><i class="sw baseline"></i>Linha de base</span>' : '') +
    '<span><i class="sw status-line"></i>Data de status</span></div>';
}

/* Painel da obra (cards) */
function renderPanel(model, metrics) {
  var m = metrics;
  var seal = '';
  if (!m.hasBaseline && !m.partialBaseline) seal = '<span class="seal seal-warn">SEM LINHA DE BASE</span>';
  else if (m.partialBaseline) seal = '<span class="seal seal-warn">LINHA DE BASE PARCIAL</span>';
  else seal = '<span class="seal seal-ok">COM LINHA DE BASE</span>';

  var entregaInfo = '';
  if (m.entregaBaseline) entregaInfo += 'baseline ' + fmtDate(m.entregaBaseline);
  if (m.tendenciaDate) entregaInfo += (entregaInfo ? ' · ' : '') + 'tendência ' + fmtDate(m.tendenciaDate);
  if (m.contractualDate && m.entregaPrevista) {
    var diffDays = Math.round((toDay(m.entregaPrevista) - toDay(m.contractualDate)) / DAY_MS);
    entregaInfo += (entregaInfo ? ' · ' : '') + 'contratual ' + fmtDate(m.contractualDate) +
      ' (' + (diffDays > 0 ? '+' + diffDays + ' dias' : diffDays < 0 ? diffDays + ' dias' : 'no prazo') + ')';
  }
  var prazo = m.prazoConsumido
    ? fmtPct(m.prazoConsumido.pct) + '<small>' + m.prazoConsumido.elapsedWD + ' de ' +
      m.prazoConsumido.totalWD + ' dias úteis</small>'
    : '—<small>' + (m.hasBaseline ? '' : 'requer linha de base ou data contratual') + '</small>';

  var aderencia = m.adherence !== null
    ? fmtPct(m.adherence) + '<small>desvio ' + fmtPP(m.deviationPP) + '</small>'
    : '—<small>sem linha de base</small>';

  var cards =
    '<div class="cards">' +
    '<div class="card"><span class="card-title">Avanço real × previsto</span>' +
      '<span class="card-value">' + fmtPct(m.realPct) +
      (m.plannedPct !== null ? ' <span class="vs">× ' + fmtPct(m.plannedPct) + '</span>' : '') + '</span>' +
      '<small>' + m.leaves.length + ' atividades no cálculo · ' + Math.round(m.totalDurationH) + ' h</small></div>' +
    '<div class="card"><span class="card-title">Aderência</span>' +
      '<span class="card-value">' + aderencia + '</span></div>' +
    '<div class="card"><span class="card-title">Entrega prevista</span>' +
      '<span class="card-value">' + fmtDate(m.entregaPrevista) + '</span>' +
      '<small>' + esc(entregaInfo) + '</small></div>' +
    '<div class="card"><span class="card-title">Prazo consumido</span>' +
      '<span class="card-value">' + prazo + '</span></div>' +
    '</div>';

  var c = m.counts;
  var totalAtiv = m.leaves.length;
  function statusCard(key, label, n, cls) {
    var pctTxt = totalAtiv ? ' (' + Math.round((n / totalAtiv) * 100) + '%)' : '';
    return '<button type="button" class="status-card ' + cls + '" data-status-filter="' + key + '">' +
      '<strong>' + n + '</strong><span>' + label + pctTxt + '</span></button>';
  }
  var statusCards = '<div class="status-cards">' +
    statusCard('finalizada', 'Finalizadas', c.finalizadas, 'st-done') +
    statusCard('em-execucao', 'Em execução', c.emExecucao, 'st-run') +
    (m.hasBaseline || m.partialBaseline
      ? statusCard('atrasada', 'Atrasadas', c.atrasadas, 'st-late')
      : '<div class="status-card st-off"><strong>—</strong><span>Atrasadas (sem baseline)</span></div>') +
    statusCard('futura', 'Futuras', c.futuras, 'st-future') +
    (c.marcos ? statusCard('marco', 'Marcos', c.marcos, 'st-mile') : '') +
    '</div>';

  return '<section class="panel-head">' +
    '<h2>' + esc(model.name) + '</h2>' +
    '<p class="muted">Avanço em ' + fmtDate(m.statusDate) + ' · ' + esc(model.formatLabel) +
    ' · ' + esc(model.fileName || '') + ' ' + seal + '</p>' +
    (model.warnings && model.warnings.length
      ? '<div class="warnings">' + model.warnings.map(function (w) {
          return '<p class="warn">' + esc(w) + '</p>';
        }).join('') + '</div>'
      : '') +
    '</section>' + cards +
    '<h3>Status das atividades</h3>' + statusCards +
    '<h3>Curva S</h3>' + renderCurveSVG(m) +
    '<h3>Gantt por frente (EAP nível 1)</h3>' + renderGantt(m);
}

/* Tabela do cronograma */
function activityRowHTML(model, metrics, act, opts) {
  var info = metrics.perActivity[act.uid] || {};
  var isSummary = act.isSummary;
  var real = isSummary ? info.realPct : act.percent;
  var start = act.start || act._rollupStart;
  var finish = act.finish || act._rollupFinish;
  var durH = isSummary ? (act._rollupDurationH || 0) : act.durationH;
  var durTxt = act.isMilestone ? '0 d' : (durH / 8).toFixed(durH % 8 === 0 ? 0 : 1).replace('.', ',') + ' d';
  var statusTxt = STATUS_LABEL[info.status] || '';
  if (info.late) statusTxt += ' · Atrasada';
  var toggle = isSummary
    ? '<button type="button" class="toggle" data-toggle="' + esc(act.uid) + '" aria-label="Expandir/recolher">' +
      (opts.collapsed.has(act.uid) ? '▸' : '▾') + '</button>'
    : '<span class="toggle-spacer"></span>';
  var indent = (act.level - 1) * 18;
  return '<tr data-uid="' + esc(act.uid) + '" class="' +
      (isSummary ? 'row-summary' : '') + (info.late ? ' row-late' : '') + '">' +
    '<td class="col-eap">' + esc(act.code) + '</td>' +
    '<td class="col-name" style="padding-left:' + (8 + indent) + 'px">' + toggle +
      (act.isMilestone ? '<span class="mile">◆</span> ' : '') + esc(act.name) + '</td>' +
    '<td>' + fmtDate(start) + '</td>' +
    '<td>' + fmtDate(finish) + '</td>' +
    '<td class="num">' + durTxt + '</td>' +
    '<td class="num">' + fmtPct(info.plannedPct) + '</td>' +
    '<td class="num">' + fmtPct(real) + '</td>' +
    '<td class="num">' + fmtPP(info.deviationPP) + '</td>' +
    '<td><span class="badge st-' + esc(info.status || '') + (info.late ? ' is-late' : '') + '">' +
      esc(statusTxt) + '</span></td></tr>';
}

function renderScheduleTable(model, metrics, view) {
  // view: { search, statusFilter, maxLevel, collapsed:Set }
  var acts = model.activities;
  var byUid = {};
  acts.forEach(function (a) { byUid[a.uid] = a; });
  var search = (view.search || '').trim().toLowerCase();
  function matches(a) {
    var info = metrics.perActivity[a.uid] || {};
    if (view.statusFilter && view.statusFilter !== 'todas') {
      if (view.statusFilter === 'atrasada') { if (!info.late) return false; }
      else if (info.status !== view.statusFilter) return false;
    }
    if (search) {
      var hay = (a.name + ' ' + a.code).toLowerCase();
      if (hay.indexOf(search) === -1) return false;
    }
    return true;
  }
  var filtering = search || (view.statusFilter && view.statusFilter !== 'todas');
  var visible = {};
  acts.forEach(function (a) {
    if (filtering) {
      if (matches(a)) {
        visible[a.uid] = true;
        var p = a.parentUid;
        while (p) { visible[p] = true; p = byUid[p] ? byUid[p].parentUid : null; }
      }
    } else {
      if (view.maxLevel && a.level > view.maxLevel) return;
      // oculto se algum ancestral estiver recolhido
      var anc = a.parentUid, hidden = false;
      while (anc) {
        if (view.collapsed.has(anc)) { hidden = true; break; }
        anc = byUid[anc] ? byUid[anc].parentUid : null;
      }
      if (!hidden) visible[a.uid] = true;
    }
  });
  var rows = acts.filter(function (a) { return visible[a.uid]; })
    .map(function (a) { return activityRowHTML(model, metrics, a, view); }).join('');
  if (!rows) rows = '<tr><td colspan="9" class="muted center">Nenhuma atividade para os filtros atuais.</td></tr>';
  return '<div class="table-wrap"><table class="schedule"><thead><tr>' +
    '<th>EAP</th><th>Atividade</th><th>Início</th><th>Término</th><th class="num">Duração</th>' +
    '<th class="num">% Previsto</th><th class="num">% Real</th><th class="num">Desvio</th><th>Status</th>' +
    '</tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function renderBaselineManager(entries) {
  var activeId = entries.baselineVigenteId;
  var history = entries.baselines.map(function (baseline) {
    var dates = baseline.atividades.map(function (activity) {
      return '<li>' + esc((activity.codigo ? activity.codigo + ' · ' : '') +
        (activity.nome || activity.uid)) + ': ' + fmtDate(isoToDate(activity.inicio)) +
        ' a ' + fmtDate(isoToDate(activity.termino)) + '</li>';
    }).join('');
    return '<li><strong>' + esc(baseline.id) + ' · ' + esc(baseline.nome) +
      (baseline.id === activeId ? ' <span class="baseline-current">(vigente)</span>' : '') +
      '</strong><span>Criada em ' + fmtDate(isoToDate(baseline.criadaEm)) +
      ' · Motivo: ' + esc(baseline.motivo) +
      ' · Aprovada por: ' + esc(baseline.aprovadaPor) + '</span>' +
      '<details><summary>Ver datas congeladas (' + baseline.atividades.length +
      ' atividades)</summary><ol>' + (dates || '<li>Sem datas de atividades registradas.</li>') +
      '</ol></details></li>';
  }).join('');
  return '<section class="baseline-manager" aria-label="Histórico de baselines">' +
    '<div><h3>Baseline vigente: ' + esc(activeId || '—') + '</h3>' +
    '<p class="muted">As baselines anteriores ficam preservadas e somente para leitura.</p></div>' +
    '<button type="button" class="btn-primary" data-action="new-baseline">Nova baseline</button>' +
    '<ol>' + history + '</ol></section>';
}

function renderActivityDetail(model, metrics, uid) {
  var byUid = {};
  model.activities.forEach(function (a) { byUid[a.uid] = a; });
  var a = byUid[uid];
  if (!a) return '';
  var info = metrics.perActivity[uid] || {};
  function names(list) {
    if (!list || !list.length) return '—';
    return list.map(function (id) {
      var t = byUid[id];
      return t ? esc((t.code ? t.code + ' ' : '') + t.name) : esc(id);
    }).join('; ');
  }
  var real = a.isSummary ? info.realPct : a.percent;
  return '<div class="detail"><h4>' + esc((a.code ? a.code + ' · ' : '') + a.name) + '</h4>' +
    '<dl>' +
    '<dt>Status</dt><dd>' + esc(STATUS_LABEL[info.status] || '') + (info.late ? ' · Atrasada' : '') + '</dd>' +
    '<dt>Previsto (atual)</dt><dd>' + fmtDate(a.start || a._rollupStart) + ' a ' + fmtDate(a.finish || a._rollupFinish) + '</dd>' +
    '<dt>Linha de base</dt><dd>' + (a.baselineStart
      ? fmtDate(a.baselineStart) + ' a ' + fmtDate(a.baselineFinish) : '—') + '</dd>' +
    '<dt>Real</dt><dd>' + (a.actualStart
      ? fmtDate(a.actualStart) + (a.actualFinish ? ' a ' + fmtDate(a.actualFinish) : ' (em andamento)')
      : '—') + '</dd>' +
    '<dt>Avanço</dt><dd>real ' + fmtPct(real) + ' · previsto ' + fmtPct(info.plannedPct) +
      ' · desvio ' + fmtPP(info.deviationPP) + '</dd>' +
    '<dt>Predecessoras</dt><dd>' + names(a.predecessors) + '</dd>' +
    '<dt>Sucessoras</dt><dd>' + names(a.successors) + '</dd>' +
    '</dl></div>';
}

/* ==================== Fase B — renderização ==================== */

/* Chip de farol com as cores oficiais das grades PS / status. */
function farolChip(st) {
  if (!st) return '<span class="muted">—</span>';
  var bg = st.key === 'ok' || st.key === 'concluido' ? PS_FAROL.ok
    : st.key === 'adiantado' ? PS_FAROL.adiantado : PS_FAROL.atrasado;
  var fg = st.key === 'ok' || st.key === 'concluido' ? '#1f3864' : '#fff';
  return '<span class="farol" style="background:' + bg + ';color:' + fg + '">' +
    esc(st.label) + '</span>';
}

/* Caminho SVG suavizado (Catmull-Rom → Bézier), como o smooth dos gráficos
 * do Relatório Semanal (chart4: linhas do acumulado com smooth=1). */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  var d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
  for (var i = 0; i < pts.length - 1; i++) {
    var p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1],
      p3 = pts[Math.min(pts.length - 1, i + 2)];
    var c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    var c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += 'C' + c1x.toFixed(1) + ',' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ',' +
      c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
  }
  return d;
}

/* Curva S completa da Fase B, na linguagem gráfica do Relatório Semanal
 * (chart4/DADOS): barras claras do período ao fundo (escala 0–40%, como o
 * eixo secundário do original), linhas do acumulado suavizadas de 2,5 px,
 * marcadores círculo no Previsto, legenda embaixo, grade só horizontal.
 * Cores adaptadas à paleta oficial: previsto = dourado, realizado = verde,
 * reprogramado = sálvia tracejado, tendência = verde tracejado. */
function renderCurveFull(model, metrics, reprog, opts) {
  opts = opts || {};
  var data = buildCurveData(model, metrics, reprog);
  if (!data.length) return '<p class="muted">Curva S indisponível para este arquivo.</p>';
  var W = 880, H = opts.mini ? 240 : 360, padL = 46, padR = 16, padT = 18, padB = 38;
  var iw = W - padL - padR, ih = H - padT - padB;
  var t0 = data[0].date.getTime(), t1 = data[data.length - 1].date.getTime();
  if (t1 <= t0) t1 = t0 + DAY_MS;
  function X(d) { return padL + ((d.getTime() - t0) / (t1 - t0)) * iw; }
  function Y(v) { return padT + ih - (clamp(v, 0, 100) / 100) * ih; }
  function YP(v) { return padT + ih - (clamp(v, 0, 40) / 40) * ih; } // período: eixo 0–40%
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="curve" role="img" aria-label="Curva S">';
  for (var g = 0; g <= 100; g += 25) {
    s += '<line x1="' + padL + '" y1="' + Y(g) + '" x2="' + (W - padR) + '" y2="' + Y(g) + '" class="grid"/>';
    s += '<text x="' + (padL - 6) + '" y="' + (Y(g) + 4) + '" class="axis" text-anchor="end">' + g + '%</text>';
  }
  var seenMonths = {};
  data.forEach(function (p) {
    var key = p.date.getUTCFullYear() + '-' + p.date.getUTCMonth();
    if (seenMonths[key]) return;
    seenMonths[key] = true;
    var label = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][p.date.getUTCMonth()] +
      '/' + String(p.date.getUTCFullYear()).slice(2);
    s += '<text x="' + X(p.date) + '" y="' + (H - 12) + '" class="axis" text-anchor="middle">' + label + '</text>';
  });
  // barras do período (fundo): diferenças semanais do acumulado
  var bw = Math.max(3, (iw / Math.max(data.length, 1)) * 0.62);
  for (var i = 1; i < data.length; i++) {
    var prevP = data[i - 1], curP = data[i];
    if (curP.planned !== null && prevP.planned !== null) {
      var pp = curP.planned - prevP.planned;
      if (pp > 0) s += '<rect x="' + (X(curP.date) - bw / 2).toFixed(1) + '" y="' + YP(pp).toFixed(1) +
        '" width="' + bw.toFixed(1) + '" height="' + (YP(0) - YP(pp)).toFixed(1) + '" class="bar-period-planned"/>';
    }
    if (curP.realized !== null && prevP.realized !== null) {
      var pr = curP.realized - prevP.realized;
      if (pr > 0) s += '<rect x="' + (X(curP.date) - bw / 2 + 1).toFixed(1) + '" y="' + YP(pr).toFixed(1) +
        '" width="' + Math.max(2, bw - 2).toFixed(1) + '" height="' + (YP(0) - YP(pr)).toFixed(1) + '" class="bar-period-realized"/>';
    }
  }
  function linePath(key, smooth) {
    var pts = data.filter(function (p) { return p[key] !== null && p[key] !== undefined; })
      .map(function (p) { return [X(p.date), Y(p[key])]; });
    if (pts.length < 2) return '';
    var d = smooth ? smoothPath(pts)
      : 'M' + pts.map(function (pt) { return pt[0].toFixed(1) + ',' + pt[1].toFixed(1); }).join('L');
    return '<path d="' + d + '" class="line-' + key + '" fill="none"/>';
  }
  s += linePath('planned', true);
  s += linePath('reprog', false); // reprogramado: segmentos retos (instância real: smooth=0)
  s += linePath('realized', true);
  // marcadores círculo no Previsto (como o chart4)
  data.forEach(function (p) {
    if (p.planned !== null && p.planned !== undefined) {
      s += '<circle cx="' + X(p.date).toFixed(1) + '" cy="' + Y(p.planned).toFixed(1) + '" r="3.2" class="dot-planned"/>';
    }
  });
  if (metrics.tendenciaDate && metrics.realPct !== null) {
    s += '<line x1="' + X(metrics.statusDate) + '" y1="' + Y(metrics.realPct) + '" x2="' +
      X(metrics.tendenciaDate) + '" y2="' + Y(100) + '" class="line-trend"/>';
  }
  var sdX = X(metrics.statusDate);
  if (sdX >= padL && sdX <= W - padR) {
    s += '<line x1="' + sdX + '" y1="' + padT + '" x2="' + sdX + '" y2="' + (padT + ih) + '" class="line-status"/>';
    s += '<text x="' + sdX + '" y="' + (padT - 5) + '" class="axis" text-anchor="middle">status ' +
      fmtDate(metrics.statusDate) + '</text>';
    if (metrics.realPct !== null) {
      s += '<circle cx="' + sdX + '" cy="' + Y(metrics.realPct) + '" r="4" class="dot-realized"/>';
    }
  }
  s += '</svg>';
  s += '<div class="legend">' +
    ((metrics.hasBaseline || metrics.partialBaseline)
      ? '<span><i class="sw planned"></i>' +
        (opts.baselineId ? 'Previsto (' + esc(opts.baselineId) + ')' : 'Previsto acumulado (baseline)') +
        '</span>' : '') +
    '<span><i class="sw reprog"></i>Reprogramado acumulado</span>' +
    '<span><i class="sw realized"></i>Realizado acumulado</span>' +
    (metrics.tendenciaDate ? '<span><i class="sw trend"></i>Tendência</span>' : '') +
    '<span><i class="sw bar-period-planned"></i>Previsto no período</span>' +
    '<span><i class="sw bar-period-realized"></i>Realizado no período</span></div>';
  return s;
}

/* Gráfico de colunas agrupadas (linguagem dos histogramas do Relatório:
 * Prev. × Real. por semana, contorno escuro fino, grade horizontal). */
function renderBarChartSVG(pairs) {
  if (!pairs.length) return '<p class="muted">Sem lançamentos de efetivo ainda. Lance a primeira semana abaixo.</p>';
  var W = 880, H = 250, padL = 40, padR = 12, padT = 14, padB = 34;
  var iw = W - padL - padR, ih = H - padT - padB;
  var max = 0;
  pairs.forEach(function (p) { max = Math.max(max, p.prev || 0, p.real || 0); });
  max = max <= 0 ? 1 : Math.ceil(max * 1.15);
  function Y(v) { return padT + ih - (v / max) * ih; }
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="curve" role="img" aria-label="Histograma">';
  var steps = 4;
  for (var i = 0; i <= steps; i++) {
    var gv = Math.round((max / steps) * i);
    s += '<line x1="' + padL + '" y1="' + Y(gv) + '" x2="' + (W - padR) + '" y2="' + Y(gv) + '" class="grid"/>';
    s += '<text x="' + (padL - 6) + '" y="' + (Y(gv) + 4) + '" class="axis" text-anchor="end">' + gv + '</text>';
  }
  var slot = iw / pairs.length;
  var bw = Math.min(26, slot * 0.32);
  pairs.forEach(function (p, idx) {
    var cx = padL + slot * idx + slot / 2;
    if (p.prev) s += '<rect x="' + (cx - bw - 1).toFixed(1) + '" y="' + Y(p.prev).toFixed(1) +
      '" width="' + bw.toFixed(1) + '" height="' + (Y(0) - Y(p.prev)).toFixed(1) + '" class="bar-prev"/>';
    if (p.real) s += '<rect x="' + (cx + 1).toFixed(1) + '" y="' + Y(p.real).toFixed(1) +
      '" width="' + bw.toFixed(1) + '" height="' + (Y(0) - Y(p.real)).toFixed(1) + '" class="bar-real"/>';
    s += '<text x="' + cx + '" y="' + (H - 18) + '" class="axis" text-anchor="middle">' + esc(p.label) + '</text>';
    s += '<text x="' + cx + '" y="' + (H - 5) + '" class="axis" text-anchor="middle">' +
      (p.prev || 0) + ' × ' + (p.real || 0) + '</text>';
  });
  s += '</svg><div class="legend"><span><i class="sw bar-prev"></i>Previsto</span>' +
    '<span><i class="sw bar-real"></i>Realizado</span></div>';
  return s;
}

/* ==================== Aba One Page (principal) ==================== */
function renderOnePage(model, metrics, entries) {
  var m = metrics, e = entries;
  var evm = computeEvmMetrics(m);
  var wk = weekKeyOf(m.statusDate);
  var week = getWeek(e, wk);
  var win = fortnightWindow(m.statusDate);
  var weekNo = weekNumberAt(m.inicioProjeto, m.statusDate);
  var econ = e.economico;
  var econAder = (econ.plan && econ.real !== null && econ.real !== undefined && econ.plan > 0)
    ? (econ.real / econ.plan) * 100 : null;
  var pfm = (m.adherence !== null && econAder !== null)
    ? pfmNote(m.adherence / 100, econAder / 100) : null;
  var farolFis = farolFisico(m.realPct, m.plannedPct);
  var diasPerc = (m.inicioProjeto)
    ? Math.max(0, Math.round((toDay(m.statusDate) - toDay(m.inicioProjeto)) / DAY_MS)) : null;
  var refEnd = m.tendenciaDate || m.entregaPrevista;
  var diasConcl = refEnd ? Math.round((toDay(refEnd) - toDay(m.statusDate)) / DAY_MS) : null;

  var h = '<div class="onepage">';
  // Bloco 1 — Cabeçalho (dados da Etapa 1 prevalecem sobre os do arquivo)
  var pj = normalizeProjeto(e.projeto);
  /* FONTE ÚNICA: o contrato é o da Etapa 1. O antigo meta.contrato
   * (digitado no painel em versões anteriores) é ignorado. */
  var contratoTxt = pj.contratoNumero;
  var compOP = diarioCompletude(e, m.statusDate);
  h += '<section class="op-head"><div><h2>' + esc(pj.projeto || model.name) + '</h2>' +
    '<p class="muted">' +
    (contratoTxt ? 'Contrato ' + esc(contratoTxt) + ' · ' : '') +
    (pj.obra ? 'Obra: ' + esc(pj.obra) + ' · ' : '') +
    (e.meta.contratada ? 'Contratada: ' + esc(e.meta.contratada) + ' · ' : '') +
    (e.meta.etapa ? 'Etapa: ' + esc(e.meta.etapa) + ' · ' : '') +
    'Semana ' + (weekNo || '—') + ' (' + fmtDate(win.start) + ' a ' + fmtDate(addDays(win.start, 6)) + ')' +
    '</p>' +
    '<p class="muted">' +
    'Início da obra: ' + fmtDate(isoToDate(pj.inicioObra) || m.inicioProjeto) +
    ' · Término da obra: ' + fmtDate(isoToDate(pj.terminoObra) || m.contractualDate) +
    ' · Data: ' + fmtDate(m.statusDate) +
    ' · Atualizado em ' + fmtDate(new Date()) +
    ' · Diário: ' + compOP.lancados + ' de ' + compOP.total + ' dias lançados</p></div>' +
    (pfm !== null
      ? '<div class="op-pfm"><span class="pfm-note pfm-' + pfm + '">' + pfm + '</span>' +
        '<small>PFM · ' + PFM_LABELS[pfm] + '</small></div>'
      : '<div class="op-pfm"><span class="pfm-note pfm-none">—</span>' +
        '<small>PFM (lance o avanço econômico)</small></div>') +
    '</section>';

  h += renderOkrStrip(model, m, e);

  // Blocos 3, 5, 6 — cards físicos/prazo/econômico (+ farol físico no bloco 3)
  h += '<div class="cards">' +
    '<div class="card"><span class="card-title">Avanço físico (BL × Real)</span>' +
    '<span class="card-value">' + fmtPct(m.plannedPct) + ' <span class="vs">×</span> ' + fmtPct(m.realPct) + '</span>' +
    '<small>aderência ' + fmtPct(m.adherence) + ' · desvio ' + fmtPP(m.deviationPP) + '</small>' +
    '<div class="op-farol">' + farolChip(farolFis) + '</div></div>' +
    '<div class="card"><span class="card-title">Prazo</span>' +
    '<span class="card-value">' + fmtDate(refEnd) + '</span>' +
    '<small>início ' + fmtDate(m.inicioProjeto) + ' · contratual ' + fmtDate(m.contractualDate) +
    '<br>prevista ' + fmtDate(m.entregaPrevista) +
    (m.tendenciaDate ? ' · tendência ' + fmtDate(m.tendenciaDate) : '') +
    '<br>' + (diasPerc !== null ? diasPerc + ' dias percorridos' : '') +
    (diasConcl !== null ? ' · ' + diasConcl + ' dias para concluir' : '') + '</small></div>' +
    '<div class="card"><span class="card-title">Avanço econômico</span>' +
    (econ.plan !== null && econ.plan !== undefined
      ? '<span class="card-value">' + fmtPct(econAder) + '</span>' +
        '<small>plan. ' + fmtMoney(econ.plan) + ' · real ' + fmtMoney(econ.real) +
        '<br>CapEx orçado ' + fmtMoney(econ.capexOrcado) + ' · forecast ' + fmtMoney(econ.capexForecast) + '</small>'
      : '<span class="card-value">—</span><small>não lançado — preencha em "Dados da semana e do projeto" abaixo</small>') +
    '</div></div>';

  h += '<section class="evm-block"><h3>Indicadores de valor agregado (EVM)</h3>';
  if (evm.available) {
    var evmLight = evm.light
      ? '<span class="evm-light evm-' + evm.light + '">' +
        (evm.light === 'green' ? 'Verde' : evm.light === 'yellow' ? 'Amarelo' : 'Vermelho') +
        '</span>'
      : '—';
    h += '<div class="cards evm-grid">' +
      '<div class="card"><span class="card-title">VP · valor planejado</span>' +
      '<span class="card-value">' + fmtHours(evm.vp) + '</span></div>' +
      '<div class="card"><span class="card-title">VA · valor agregado</span>' +
      '<span class="card-value">' + fmtHours(evm.va) + '</span></div>' +
      '<div class="card"><span class="card-title">Variação de prazo · VA − VP</span>' +
      '<span class="card-value">' + fmtHours(evm.scheduleVariance, true) + '</span>' +
      '<small>' + fmtPct(evm.scheduleVariancePct) + ' do VP</small></div>' +
      '<div class="card"><span class="card-title">IDP · índice de desempenho de prazo</span>' +
      '<span class="card-value">' + (evm.spi === null ? '—' : evm.spi.toFixed(2).replace('.', ',')) +
      '</span><small>' + evmLight + ' · verde ≥ 0,95; amarelo ≥ 0,85 e &lt; 0,95; vermelho &lt; 0,85</small></div>' +
      '<div class="card"><span class="card-title">Término projetado</span>' +
      '<span class="card-value">' + fmtDate(evm.forecastDate) + '</span>' +
      '<small>Estimativa pelo IDP; não é dado lançado</small></div>' +
      '<div class="card"><span class="card-title">Custo</span>' +
      '<span class="card-value">custo real não lançado</span></div></div>' +
      '<p class="muted evm-note">Unidade de VP/VA: horas planejadas do cronograma, ponderadas pela duração das atividades. ' +
      'O importador não fornece custo real; avanço econômico lançado à parte não é usado neste cálculo.</p>';
  } else {
    h += '<p class="muted">Indicadores indisponíveis: é necessária uma baseline vigente completa e duração planejada.</p>' +
      '<p class="muted evm-note">Custo real não lançado.</p>';
  }
  h += '</section>';

  // Bloco 4 — Curva S mini
  h += '<h3>Curva S</h3>' + renderCurveFull(model, m, e.reprog, { mini: true });

  // Bloco 7 — Principais marcos
  var mileRows = m.milestones.map(function (a) {
    var tend = e.marcosTendencia[a.uid] ? isoToDate(e.marcosTendencia[a.uid]) : a.finish;
    var diff = (a.baselineFinish && tend)
      ? Math.round((toDay(tend) - toDay(a.baselineFinish)) / DAY_MS) : null;
    var st = diff === null ? null
      : diff > 3 ? { key: 'atrasado', label: 'Atrasado' }
      : diff < 0 ? { key: 'adiantado', label: 'Adiantado' } : { key: 'ok', label: 'No Prazo' };
    return '<tr><td>◆ ' + esc(a.name) + '</td><td>' + fmtDate(a.baselineFinish) + '</td>' +
      '<td><input type="date" class="mini-input" data-marco-tend="' + esc(a.uid) + '" value="' +
      (e.marcosTendencia[a.uid] || dateToISO(a.finish)) + '"></td>' +
      '<td>' + (a.percent >= 100 ? fmtDate(a.actualFinish || a.finish) : '—') + '</td>' +
      '<td>' + farolChip(st) + (diff !== null ? ' <small>' + (diff > 0 ? '+' : '') + diff + ' d</small>' : '') + '</td></tr>';
  }).join('');
  h += '<h3>Principais marcos</h3>' + (mileRows
    ? '<div class="table-wrap"><table class="schedule op-table"><thead><tr><th>Marco</th><th>Data base</th>' +
      '<th>Tendência</th><th>Real</th><th>Status</th></tr></thead><tbody>' + mileRows + '</tbody></table></div>'
    : '<p class="muted">Sem marcos no cronograma importado.</p>');

  // Bloco 8 — Resumo por disciplina (MANUAL: resumo curado do relatório,
  // lançado por semana; Desvio e Farol calculados. A análise calculada por
  // disciplina a partir do cronograma — com o gatilho ≤ −2 p.p. → PLANO DE
  // AÇÃO — fica na aba Previsto × Realizado e Desvio, sem duplicar fonte.)
  var discManual = week.resumoDisc.map(function (r, i) {
    var c = resumoDiscComputed(r);
    return '<tr><td>' +
      '<input type="text" class="mini-input wide no-print" data-disc-field="disciplina" data-idx="' +
      i + '" value="' + esc(r.disciplina) + '" placeholder="Disciplina / frente">' +
      '<span class="print-only">' + esc(r.disciplina || '—') + '</span></td>' +
      '<td class="num"><input type="number" min="0" max="100" step="0.1" class="mini-input num no-print" ' +
      'data-disc-field="prev" data-idx="' + i + '" value="' + esc(r.prev) + '">' +
      '<span class="print-only">' + fmtPct(c.prev) + '</span></td>' +
      '<td class="num"><input type="number" min="0" max="100" step="0.1" class="mini-input num no-print" ' +
      'data-disc-field="real" data-idx="' + i + '" value="' + esc(r.real) + '">' +
      '<span class="print-only">' + fmtPct(c.real) + '</span></td>' +
      '<td class="num">' + fmtPP(c.deviationPP) + '</td>' +
      '<td>' + farolChip(c.farol) + '</td>' +
      '<td><input type="text" class="mini-input wide no-print" data-disc-field="acao" data-idx="' +
      i + '" value="' + esc(r.acao) + '" placeholder="Ação a tomar para a disciplina">' +
      '<span class="print-only">' + esc(r.acao || '—') + '</span></td>' +
      '<td class="no-print"><button type="button" class="btn-mini" data-action="del-disc" data-idx="' +
      i + '">remover</button></td></tr>';
  }).join('');
  h += '<h3>Resumo por disciplina</h3><div class="table-wrap"><table class="schedule op-table">' +
    '<thead><tr><th>Disciplina / Frente</th><th class="num">% Prev.</th><th class="num">% Real</th>' +
    '<th class="num">Desvio</th><th>Farol</th><th>Ação</th><th class="no-print"></th></tr></thead>' +
    '<tbody>' + discManual + '</tbody></table></div>' +
    '<p class="no-print"><button type="button" class="btn-secondary" data-action="add-disc">' +
    'Adicionar linha</button> <span class="muted">Resumo curado da semana (lançamento manual): ' +
    'desvio e farol são calculados. A análise por disciplina calculada do cronograma está na aba ' +
    'Previsto × Realizado e Desvio.</span></p>';

  // Blocos 9 + 10 — Pontos de atenção e Plano de ação (resumo)
  var lateActs = m.leaves.filter(function (a) {
    return m.perActivity[a.uid] && m.perActivity[a.uid].late;
  });
  var autoPontos = lateActs.slice(0, 5).map(function (a) {
    var dz = e.desvios[a.uid] || {};
    return 'Atividade atrasada: ' + a.name + (dz.causa ? ' (' + dz.causa + ')' : '');
  });
  /* Ocorrências do Diário da semana (consolidação automática — o fato
   * nasceu no dia, com causa e horas de paralisação). */
  var ocorrPontos = ocorrenciasSemana(e, m.statusDate).map(function (o) {
    return 'Ocorrência ' + fmtDate(isoToDate(o.iso)).slice(0, 5) + ': ' + o.texto +
      (o.causa ? ' (' + o.causa + ')' : '') +
      (String(o.horasParadas) !== ''
        ? ' — ' + String(o.horasParadas).replace('.', ',') + ' h de paralisação' : '');
  });
  var acoesLegadas = e.acoes.filter(function (a) { return !isWeeklyPlanAction(a); });
  var counters = acaoCounters(acoesLegadas);
  var acoesTop = acoesLegadas.slice(0, 5).map(function (a) {
    var st = acaoStatus(a);
    return '<tr><td>' + esc(a.acao) + '</td><td>' + esc(a.responsavel || '') + '</td>' +
      '<td>' + (st ? farolChip(st === 'No prazo' ? { key: 'ok', label: st }
        : st === 'Concluída' ? { key: 'concluido', label: st }
        : st === 'Atrasada' ? { key: 'atrasado', label: st } : { key: 'ok', label: st }) : '—') + '</td></tr>';
  }).join('');
  var liveActions = e.acoes.map(function (action, idx) {
    return { action: action, idx: idx };
  }).filter(function (item) { return isWeeklyPlanAction(item.action); });
  var liveOpen = liveActions.filter(function (item) {
    return item.action.status === 'aberta';
  });
  var liveDone = liveActions.filter(function (item) {
    return item.action.status === 'concluida';
  });
  var statusISO = dateToISO(m.statusDate);
  var liveRows = liveOpen.map(function (item) {
    var action = item.action;
    var overdue = action.prazo && action.prazo < statusISO;
    return '<li class="live-action-row"><div><strong>' + esc(action.texto) + '</strong>' +
      (overdue ? ' <span class="seal seal-warn">VENCIDA</span>' : '') +
      '<small>Responsável: ' + esc(action.responsavel || '—') +
      ' · Prazo: ' + fmtDate(isoToDate(action.prazo)) +
      ' · Origem: ' + fmtDate(isoToDate(action.origem)) + '</small></div>' +
      '<button type="button" class="btn-mini no-print" data-action="complete-live-acao" data-idx="' +
      item.idx + '">Marcar concluída</button></li>';
  }).join('');
  var liveHistory = liveDone.map(function (item) {
    return '<li><strong>' + esc(item.action.texto) + '</strong> — concluída em ' +
      fmtDate(isoToDate(item.action.concluidaEm)) + '</li>';
  }).join('');
  h += '<div class="op-cols"><div><h3>Pontos de atenção</h3>' +
    ((week.pontos.length || autoPontos.length || ocorrPontos.length)
      ? '<ul class="op-list">' + week.pontos.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') +
        autoPontos.map(function (p) { return '<li class="muted">' + esc(p) + '</li>'; }).join('') +
        ocorrPontos.map(function (p) { return '<li class="muted">' + esc(p) + '</li>'; }).join('') + '</ul>'
      : '<p class="muted">Nenhum ponto lançado nesta semana.</p>') +
    (week.fatos ? '<p><strong>Fatos relevantes:</strong> ' + esc(week.fatos) + '</p>' : '') +
    '</div><div><h3>Plano de ação</h3>' +
    '<p class="op-counters"><span class="cnt cnt-late">' + counters['Atrasada'] + ' atrasadas</span>' +
    '<span class="cnt cnt-ok">' + counters['No prazo'] + ' no prazo</span>' +
    '<span class="cnt cnt-done">' + counters['Concluída'] + ' concluídas</span>' +
    '<span class="cnt">total ' + counters.total + '</span></p>' +
    (acoesTop ? '<table class="schedule op-table"><tbody>' + acoesTop + '</tbody></table>'
      : '<p class="muted">Nenhuma ação cadastrada — aba Pendências.</p>') +
    '<h4>Ações abertas dos desvios</h4>' +
    '<ul class="live-action-list" data-live-acao-open-list>' +
    (liveRows || '<li class="muted">Nenhuma ação aberta.</li>') + '</ul>' +
    '<div class="live-action-form no-print">' +
    '<label>Ação<input type="text" data-live-acao="texto" required></label>' +
    '<label>Responsável<input type="text" data-live-acao="responsavel" required></label>' +
    '<label>Prazo<input type="date" data-live-acao="prazo" required></label>' +
    '<button type="button" class="btn-secondary" data-action="add-live-acao">Adicionar ação</button>' +
    '<p class="error live-action-error" data-live-acao-error role="alert" hidden>' +
    'Preencha ação, responsável e prazo.</p></div>' +
    '<details class="live-action-history"><summary>Histórico de ações concluídas (' +
    liveDone.length + ')</summary><ul>' +
    (liveHistory || '<li class="muted">Nenhuma ação concluída.</li>') + '</ul></details>' +
    '</div></div>';

  // Blocos 11 + 12 — Recursos e clima (FONTE ÚNICA: os valores são os
  // totais da grade de histogramas da semana e a tabela de subcontratadas;
  // editar aqui grava na mesma fonte — ver setEfetivoTotal e data-field)
  var totMOD = efetivoTotalsSemana(e, wk, 'MOD'), totMOI = efetivoTotalsSemana(e, wk, 'MOI'),
    totEQ = efetivoTotalsSemana(e, wk, 'EQUIP');
  function resBar(label, catKey, t) {
    var mx = Math.max(t.prev, t.real, 1);
    return '<div class="res-row"><span>' + label + '</span>' +
      '<div class="res-bars"><div class="res-bar prev" style="width:' + (t.prev / mx * 100).toFixed(0) + '%"></div>' +
      '<div class="res-bar real" style="width:' + (t.real / mx * 100).toFixed(0) + '%"></div></div>' +
      '<span class="res-edit no-print">' +
      '<input type="number" min="0" class="mini-input num" data-res-total="' + catKey + '.prev" value="' +
      t.prev + '" title="Previsto — total da grade de histogramas (editar grava na grade)">' +
      ' × ' +
      (t.fromDiario
        ? '<input type="number" min="0" class="mini-input num input-locked" data-res-total="' + catKey +
          '.real" value="' + t.real + '" readonly title="Realizado calculado do Diário (soma dos dias) — edite os dias na aba Diário">'
        : '<input type="number" min="0" class="mini-input num" data-res-total="' + catKey + '.real" value="' +
          t.real + '" title="Realizado — total da grade de histogramas (editar grava na grade)">') +
      '</span>' +
      '<small class="print-only">' + t.prev + ' × ' + t.real + '</small></div>';
  }
  var tercRows = e.subcontratadas.map(function (x, i) {
    return '<div class="terc-row"><span>' + esc(x.empresa || 'Empresa') +
      (x.atividade ? ' — ' + esc(x.atividade) : '') + '</span>' +
      '<input type="number" min="0" class="mini-input num no-print" data-field="subcontratadas.efetivo" data-idx="' +
      i + '" value="' + esc(x.efetivo || '') + '" title="Efetivo mobilizado (mesma tabela da aba Histogramas)">' +
      '<small class="print-only">' + numOr(x.efetivo) + ' pessoas</small></div>';
  }).join('');
  var climaDias = [];
  var totalChuva = 0, diasChuva = 0;
  for (var ci = 0; ci < 7; ci++) {
    var cday = addDays(win.start, ci);
    var cIso = dateToISO(cday);
    var cdia = climaDia(week, cIso);
    var mm = numOr(cdia.mm);
    totalChuva += mm; if (mm > 0) diasChuva++;
    var pratCls = cdia.praticavel === 'Praticável' ? 'prat-ok'
      : cdia.praticavel === 'Parcial' ? 'prat-parcial'
      : cdia.praticavel === 'Impraticável' ? 'prat-nao' : '';
    climaDias.push('<td><small>' + ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][ci] + ' ' +
      fmtDate(cday).slice(0, 5) + '</small><br>' +
      renderClimaDiaInput(e, week, cIso, {
        className: 'mini-input num clima-input no-print',
        title: 'Chuva do dia (mm) — mesmo lançamento do Diário e do painel'
      }) +
      '<span class="print-only">' + (mm ? String(mm).replace('.', ',') + ' mm' : '—') + '</span>' +
      (cdia.praticavel
        ? '<br><small class="clima-prat ' + pratCls + '">' + esc(cdia.praticavel) + '</small>' : '') +
      '</td>');
  }
  h += '<div class="op-cols"><div><h3>Recursos da semana (prev. × real)</h3>' +
    resBar('MOD', 'MOD', totMOD) + resBar('MOI', 'MOI', totMOI) +
    resBar('Equipamentos', 'EQUIP', totEQ) +
    '<p class="muted">Fonte: totais da aba Histogramas — editar aqui ou lá é o ' +
    'mesmo lançamento (a diferença entra na grade como "' + EFETIVO_AJUSTE_NOME + '").</p>' +
    '<p class="terc-head">Terceirizadas: <strong>' + tercTotal(e) +
    ' pessoas mobilizadas</strong></p>' +
    (tercRows || '<p class="muted">Nenhuma subcontratada lançada (aba Histogramas).</p>') +
    '</div>' +
    '<div><h3>Clima da semana</h3><table class="clima"><tr>' + climaDias.join('') + '</tr></table>' +
    '<p class="muted">Total ' + totalChuva.toFixed(1).replace('.', ',') + ' mm · ' +
    diasChuva + ' dia(s) com chuva</p></div></div>';

  // Bloco 13 — Fotos; Bloco 14 — SSMA
  h += '<div class="op-cols"><div><h3>Fotos da semana</h3><div class="op-fotos">' +
    e.fotos.map(function (f, i) {
      return '<figure><img src="' + f + '" alt="Foto da obra ' + (i + 1) + '">' +
        '<button type="button" class="btn-mini" data-action="foto-del" data-idx="' + i + '">remover</button></figure>';
    }).join('') +
    (e.fotos.length < 2
      ? '<button type="button" class="btn-secondary" data-action="foto-add">Adicionar foto</button>' : '') +
    '</div></div>' +
    '<div><h3>SSMA</h3>' +
    '<textarea rows="3" class="op-ssma no-print" data-week-bind="ssma" ' +
    'placeholder="Registro/KPI de SSMA da semana (opcional) — mesmo lançamento do painel">' +
    esc(week.ssma) + '</textarea>' +
    (week.ssma
      ? '<p class="print-only">' + esc(week.ssma) + '</p>'
      : '<p class="muted print-only">Sem registro de SSMA nesta semana.</p>') +
    '</div></div>';

  // Bloco 15 — Programação dos próximos 15 dias (cronograma + manuais)
  var progItems = [];
  m.leaves.forEach(function (a) {
    if (!overlapsWindow(a, m, win)) return;
    var sp = activitySpan(a, m);
    progItems.push({
      nome: a.name, origem: a.groupName || '', manual: false,
      inicio: sp.start, fim: sp.finish, risco: e.riscos[a.uid] || '', uid: a.uid
    });
  });
  e.progManual.forEach(function (x, i) {
    if (!manualOverlaps(x, win)) return;
    progItems.push({
      nome: x.nome, origem: x.recurso || '', manual: true, idx: i,
      inicio: isoToDate(x.inicio), fim: isoToDate(x.fim), risco: x.risco || ''
    });
  });
  progItems.sort(function (p, q) {
    var a = p.inicio ? p.inicio.getTime() : 0, b = q.inicio ? q.inicio.getTime() : 0;
    return a - b;
  });
  var progRows = progItems.slice(0, 8).map(function (p) {
    var riscoSel = p.manual
      ? '<select class="mini-input no-print" data-manual-field="risco" data-idx="' + p.idx + '">' +
        riscoOptions(p.risco) + '</select>'
      : '<select class="mini-input no-print" data-risco="' + esc(p.uid) + '">' +
        riscoOptions(p.risco) + '</select>';
    return '<tr><td>' + esc(p.nome) +
      (p.manual ? ' <span class="badge-manual">manual</span>' : '') + '</td>' +
      '<td>' + esc(p.origem) + '</td>' +
      '<td>' + fmtDate(p.inicio) + '</td><td>' + fmtDate(p.fim) + '</td>' +
      '<td>' + riscoSel + '<span class="print-only">' + riscoChip(p.risco) + '</span></td></tr>';
  }).join('');
  h += '<h3>Programação dos próximos 15 dias</h3>' + (progRows
    ? '<div class="table-wrap"><table class="schedule op-table"><thead><tr><th>Atividade</th>' +
      '<th>Frente / Recurso</th><th>Início</th><th>Fim</th><th>Farol de risco</th></tr></thead>' +
      '<tbody>' + progRows + '</tbody></table></div>' +
      '<p class="muted">Detalhe completo e lançamento de atividades manuais ' +
      'na aba Programação Quinzenal.</p>'
    : '<p class="muted">Sem atividades previstas para os próximos 15 dias.</p>');

  // Lançamentos — dados da semana e do projeto (editor da One Page)
  var dayNames = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
  var climaInputs = '';
  for (var cj = 0; cj < 7; cj++) {
    var cday2 = addDays(win.start, cj);
    var iso2 = dateToISO(cday2);
    climaInputs += '<label>' + dayNames[cj] + ' ' + fmtDate(cday2).slice(0, 5) +
      renderClimaDiaInput(e, week, iso2) + '</label>';
  }
  var sizeCheck = checkEntriesSizeWarning(e);
  var sizeClass = 'entries-size-meter' + (sizeCheck.warn ? ' entries-size-warn' : '');
  h += '<details class="op-editor"><summary>Dados da semana e do projeto (lançamentos)</summary>' +
    '<div class="form-grid">' +
    '<label>Contrato nº (Etapa 1 — travado)<input type="text" readonly class="input-locked" value="' +
    esc(pj.contratoNumero) + '" title="Fonte única: Etapa 1 (Dados do projeto)">' +
    (pj.contratoNumero ? '' : '<small class="muted">não preenchido — preencha na Etapa 1, ' +
      'pelo botão "Dados do projeto"</small>') + '</label>' +
    '<label>Contratada<input type="text" data-bind="meta.contratada" value="' + esc(e.meta.contratada) + '"></label>' +
    '<label>Etapa atual<input type="text" data-bind="meta.etapa" value="' + esc(e.meta.etapa) + '"></label>' +
    '<label>Elaborado por<input type="text" data-bind="meta.responsavel" value="' + esc(e.meta.responsavel) + '"></label>' +
    '<label>Econômico — planejado (R$)<input type="number" step="0.01" data-bind="economico.plan" value="' +
    (e.economico.plan !== null && e.economico.plan !== undefined ? e.economico.plan : '') + '"></label>' +
    '<label>Econômico — real (R$)<input type="number" step="0.01" data-bind="economico.real" value="' +
    (e.economico.real !== null && e.economico.real !== undefined ? e.economico.real : '') + '"></label>' +
    '<label>CapEx orçado (R$)<input type="number" step="0.01" data-bind="economico.capexOrcado" value="' +
    (e.economico.capexOrcado !== null && e.economico.capexOrcado !== undefined ? e.economico.capexOrcado : '') + '"></label>' +
    '<label>CapEx forecast (R$)<input type="number" step="0.01" data-bind="economico.capexForecast" value="' +
    (e.economico.capexForecast !== null && e.economico.capexForecast !== undefined ? e.economico.capexForecast : '') + '"></label>' +
    '</div>' +
    '<label class="form-wide">Pontos de atenção (um por linha)<textarea rows="3" data-week-bind="pontos-text">' +
    esc(week.pontos.join('\n')) + '</textarea></label>' +
    '<label class="form-wide">Fatos relevantes da semana<textarea rows="2" data-week-bind="fatos">' +
    esc(week.fatos) + '</textarea></label>' +
    '<label class="form-wide">SSMA (indicador/registro da semana)<textarea rows="2" data-week-bind="ssma">' +
    esc(week.ssma) + '</textarea></label>' +
    '<fieldset class="clima-edit"><legend>Pluviometria da semana (mm por dia)</legend>' +
    '<div class="form-grid clima-grid">' + climaInputs + '</div></fieldset>' +
    '<p class="muted op-editor-foot"><span>Tudo fica salvo neste navegador. Use Exportar/Importar (barra superior) ' +
    'para levar os lançamentos a outro computador.</span>' +
    '<span class="' + sizeClass + '" data-entries-size="' + sizeCheck.kb + '">' +
    'Tamanho dos lançamentos: <strong>' + formatSizeKB(sizeCheck.bytes) + '</strong>' +
    (sizeCheck.warn ? ' · próximo do limite do navegador' : '') + '</span></p></details>';

  // Bloco 16 — Rodapé
  h += '<p class="op-foot">Elaborado por: ' + esc(e.meta.responsavel || '—') +
    ' · Revisão ' + (e.rev || 0) + ' · Emissão: ' + fmtDate(new Date()) +
    ' · Semana ' + (weekNo || '—') + ' · CZZ - Gerenciamento de Projetos</p>' +
    '<p class="no-print"><button type="button" class="btn-primary" data-action="print-onepage">' +
    'Imprimir One Page (relatório semanal)</button> ' +
    '<button type="button" class="btn-secondary" data-action="bump-rev">Registrar revisão</button></p>';
  h += '</div>';
  return h;
}

/* ==================== Aba Curva S ==================== */
function renderCurveTab(model, metrics, entries) {
  var m = metrics, e = entries;
  var baselineId = e.baselineVigenteId || '';
  var data = buildCurveData(model, m, e.reprog);
  var disc = disciplineRows(model, m, e.reprog);
  var desvioReprog = (disc.reprogStatus !== null && m.realPct !== null)
    ? m.realPct - disc.reprogStatus : null;
  var h = '<h2>Curva S — previsto (' + esc(baselineId || 'baseline') +
    ') × reprogramado × realizado</h2>' +
    '<p class="muted">Desvio contra a baseline (P0): <strong>' + fmtPP(m.deviationPP) + '</strong>' +
    ' · Desvio contra o reprogramado: <strong>' + fmtPP(desvioReprog) + '</strong>' +
    ' · Aderência: <strong>' + fmtPct(m.adherence) + '</strong></p>' +
    renderCurveFull(model, m, e.reprog, { baselineId: baselineId });
  // Tabela DADOS (acumulados lançados → períodos calculados)
  var rows = data.map(function (p, i) {
    var pp = (i > 0 && p.planned !== null && data[i - 1].planned !== null)
      ? p.planned - data[i - 1].planned : null;
    var pr = (i > 0 && p.realized !== null && data[i - 1].realized !== null)
      ? p.realized - data[i - 1].realized : null;
    return '<tr><td>' + fmtDate(p.date) + '</td><td class="num">' + fmtPct(p.planned) + '</td>' +
      '<td class="num">' + fmtPct(p.reprog) + '</td><td class="num">' + fmtPct(p.realized) + '</td>' +
      '<td class="num">' + fmtPct(pp) + '</td><td class="num">' + fmtPct(pr) + '</td></tr>';
  }).join('');
  h += '<h3>Dados da curva (acumulado)</h3><div class="table-wrap"><table class="schedule">' +
    '<thead><tr><th>Data</th><th class="num">Previsto acum.</th><th class="num">Reprogramado acum.</th>' +
    '<th class="num">Realizado acum.</th><th class="num">Previsto período</th>' +
    '<th class="num">Realizado período</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
  // Editor da reprogramação
  var rp = generateReprogramPoints(model, m, e.reprog);
  var pointRows = data.map(function (p) {
    var iso = dateToISO(p.date);
    var gen = rp.length ? reprogrammedAt(rp, p.date) : null;
    return '<tr><td>' + fmtDate(p.date) + '</td><td class="num">' +
      (gen !== null ? fmtPct(gen) : '—') + '</td>' +
      '<td><input type="number" min="0" max="100" step="0.1" class="mini-input" data-reprog-point="' +
      iso + '" value="' + (e.reprog.points[iso] !== undefined ? esc(e.reprog.points[iso]) : '') +
      '" placeholder="auto"></td></tr>';
  }).join('');
  h += '<h3>Reprogramação</h3><div class="form-grid">' +
    '<label>Término reprogramado<input type="date" data-bind="reprog.finishDate" value="' +
    esc(e.reprog.finishDate || '') + '"></label>' +
    '<div><button type="button" class="btn-secondary" data-action="gen-reprog">Usar a tendência como término</button> ' +
    '<button type="button" class="btn-secondary" data-action="clear-reprog">Limpar pontos lançados</button></div></div>' +
    '<p class="muted">Sem pontos lançados, a série reprogramada cola no realizado até a data de status ' +
    'e avança até 100% no término reprogramado. Lançar um ponto substitui a geração naquela data.</p>' +
    (pointRows ? '<div class="table-wrap"><table class="schedule"><thead><tr><th>Data</th>' +
      '<th class="num">Gerado</th><th>Lançado (%)</th></tr></thead><tbody>' + pointRows +
      '</tbody></table></div>' : '');
  return h;
}

/* ==================== Aba Previsto × Realizado e Desvio ==================== */
function renderDeviationTab(model, metrics, entries, devFilter) {
  var m = metrics, e = entries;
  var disc = disciplineRows(model, m, e.reprog);
  var h = '<h2>Previsto × Realizado e Desvio</h2>' +
    '<p class="muted">Dupla linha de base: desvio contra o P0 (baseline) e contra o reprogramado. ' +
    'Desvio ≤ −2 p.p. por disciplina exige <strong>PLANO DE AÇÃO</strong> (regra do Resumo).</p>';
  var drows = disc.rows.map(function (r) {
    return '<tr' + (r.needsPlan ? ' class="row-late"' : '') + '><td>' + esc(r.name) + '</td>' +
      '<td class="num">' + fmtPct(r.planned) + '</td><td class="num">' + fmtPct(r.real) + '</td>' +
      '<td class="num">' + fmtPP(r.deviationPP) + '</td>' +
      '<td class="num">' + fmtPct(r.reprogPrev) + '</td>' +
      '<td class="num">' + fmtPP(r.deviationReprogPP) + '</td>' +
      '<td>' + farolChip(r.farol) + '</td>' +
      '<td>' + (r.needsPlan
        ? '<span class="plan-tag">PLANO DE AÇÃO</span> <button type="button" class="btn-mini" ' +
          'data-action="plan-from-disc" data-name="' + esc(r.name) + '">criar ação</button>'
        : '—') + '</td></tr>';
  }).join('');
  h += '<h3>Por disciplina / frente</h3><div class="table-wrap"><table class="schedule">' +
    '<thead><tr><th>Disciplina</th><th class="num">% Prev. (P0)</th><th class="num">% Real</th>' +
    '<th class="num">Desvio P0</th><th class="num">% Prev. Reprog.</th><th class="num">Desvio Reprog.</th>' +
    '<th>Farol</th><th></th></tr></thead><tbody>' + drows + '</tbody></table></div>';

  var leaves = m.leaves.filter(function (a) {
    var info = m.perActivity[a.uid] || {};
    if (devFilter === 'todas') return true;
    return info.late || info.status === 'em-execucao';
  }).sort(function (a, b) {
    var da = (m.perActivity[a.uid] || {}).deviationPP, db = (m.perActivity[b.uid] || {}).deviationPP;
    return (da === null || da === undefined ? 999 : da) - (db === null || db === undefined ? 999 : db);
  });
  var causaOpts = ['<option value="">Causa…</option>'].concat(CAUSAS_DESVIO.map(function (c) {
    return '<option value="' + c[0] + '">' + c[0] + ' — ' + esc(c[1]) + '</option>';
  })).join('');
  var arows = leaves.slice(0, 200).map(function (a) {
    var info = m.perActivity[a.uid] || {};
    var st = psStatus(info.plannedPct, a.percent);
    var dz = e.desvios[a.uid] || {};
    return '<tr' + (info.late ? ' class="row-late"' : '') + '><td>' + esc(a.name) + '</td>' +
      '<td>' + esc(a.groupName || '') + '</td>' +
      '<td class="num">' + fmtPct(info.plannedPct) + '</td>' +
      '<td class="num">' + fmtPct(a.percent) + '</td>' +
      '<td class="num">' + fmtPP(info.deviationPP) + '</td>' +
      '<td>' + farolChip(st) + '</td>' +
      '<td><select class="mini-input" data-desvio-causa="' + esc(a.uid) + '">' +
      causaOpts.replace('value="' + esc(dz.causa || '') + '"',
        'value="' + esc(dz.causa || '') + '" selected') + '</select></td>' +
      '<td><input type="text" class="mini-input wide" data-desvio-obs="' + esc(a.uid) +
      '" value="' + esc(dz.obs || '') + '" placeholder="Problema/observação"></td></tr>';
  }).join('');
  h += '<h3>Por atividade</h3><div class="filters"><select id="dev-filter" aria-label="Filtro de atividades">' +
    '<option value="atrasadas"' + (devFilter !== 'todas' ? ' selected' : '') + '>Atrasadas e em execução</option>' +
    '<option value="todas"' + (devFilter === 'todas' ? ' selected' : '') + '>Todas as atividades-folha</option>' +
    '</select><span class="muted">' + leaves.length + ' atividade(s) no filtro' +
    (leaves.length > 200 ? ' (exibindo as 200 de maior desvio)' : '') + '</span></div>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Atividade</th><th>Frente</th>' +
    '<th class="num">% Prev.</th><th class="num">% Real</th><th class="num">Desvio</th><th>Status</th>' +
    '<th>Causa (C1–C13)</th><th>Problema / Observação</th></tr></thead><tbody>' +
    (arows || '<tr><td colspan="8" class="muted center">Nenhuma atividade no filtro.</td></tr>') +
    '</tbody></table></div>';
  return h;
}

/* ==================== Aba Pendências (restrições + plano de ação) ==================== */
function renderPendenciasTab(model, metrics, entries) {
  var e = entries;
  var disc = disciplineRows(model, metrics, e.reprog);
  var needDisc = disc.rows.filter(function (r) { return r.needsPlan; });
  var h = '<h2>Pendências e Plano de Ação</h2>';
  if (needDisc.length) {
    h += '<div class="warnings">' + needDisc.map(function (r) {
      return '<p class="warn">Disciplina <strong>' + esc(r.name) + '</strong> com desvio de ' +
        fmtPP(r.deviationPP) + ' — exige PLANO DE AÇÃO (regra ≤ −2 p.p.).</p>';
    }).join('') + '</div>';
  }
  var statusOpts = ['Aberta', 'Em andamento', 'Concluída', 'Cancelada'];
  var prows = e.pendencias.map(function (p, i) {
    return '<tr><td><input type="text" class="mini-input wide" data-field="pendencias.tema" data-idx="' + i +
      '" value="' + esc(p.tema || '') + '" placeholder="Tema / restrição"></td>' +
      '<td><input type="date" class="mini-input" data-field="pendencias.prazo" data-idx="' + i +
      '" value="' + esc(p.prazo || '') + '"></td>' +
      '<td><select class="mini-input" data-field="pendencias.status" data-idx="' + i + '">' +
      statusOpts.map(function (o) {
        return '<option' + (p.status === o ? ' selected' : '') + '>' + o + '</option>';
      }).join('') + '</select></td>' +
      '<td><input type="text" class="mini-input wide" data-field="pendencias.anotacao" data-idx="' + i +
      '" value="' + esc(p.anotacao || '') + '" placeholder="Última anotação"></td>' +
      '<td><button type="button" class="btn-mini" data-action="del-pend" data-idx="' + i + '">excluir</button></td></tr>';
  }).join('');
  h += '<h3>Lista de pendências / restrições</h3>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Tema</th><th>Prazo</th>' +
    '<th>Status</th><th>Última anotação</th><th></th></tr></thead><tbody>' +
    (prows || '<tr><td colspan="5" class="muted center">Nenhuma pendência lançada.</td></tr>') +
    '</tbody></table></div>' +
    '<p><button type="button" class="btn-secondary" data-action="add-pend">Adicionar pendência</button></p>';

  var acoesLegadas = e.acoes.map(function (acao, idx) {
    return { acao: acao, idx: idx };
  }).filter(function (item) { return !isWeeklyPlanAction(item.acao); });
  var counters = acaoCounters(acoesLegadas.map(function (item) { return item.acao; }));
  var arows = acoesLegadas.map(function (item) {
    var a = item.acao, i = item.idx;
    var st = acaoStatus(a);
    var chip = st === 'Atrasada' ? farolChip({ key: 'atrasado', label: st })
      : st === 'Concluída' ? farolChip({ key: 'concluido', label: st })
      : st ? farolChip({ key: 'ok', label: st }) : '—';
    return '<tr><td><input type="text" class="mini-input wide" data-field="acoes.acao" data-idx="' + i +
      '" value="' + esc(a.acao || '') + '" placeholder="Ação / atividade"></td>' +
      '<td><input type="text" class="mini-input" data-field="acoes.responsavel" data-idx="' + i +
      '" value="' + esc(a.responsavel || '') + '"></td>' +
      '<td><input type="date" class="mini-input" data-field="acoes.necessidade" data-idx="' + i +
      '" value="' + esc(a.necessidade || '') + '"></td>' +
      '<td><input type="date" class="mini-input" data-field="acoes.tendencia" data-idx="' + i +
      '" value="' + esc(a.tendencia || '') + '"></td>' +
      '<td><input type="date" class="mini-input" data-field="acoes.conclusao" data-idx="' + i +
      '" value="' + esc(a.conclusao || '') + '"></td>' +
      '<td><select class="mini-input" data-field="acoes.statusManual" data-idx="' + i + '">' +
      '<option value="">automático</option>' +
      '<option' + (a.statusManual === 'Cancelada' ? ' selected' : '') + '>Cancelada</option>' +
      '<option' + (a.statusManual === 'Rotina' ? ' selected' : '') + '>Rotina</option></select></td>' +
      '<td>' + chip + '</td>' +
      '<td><button type="button" class="btn-mini" data-action="del-acao" data-idx="' + i + '">excluir</button></td></tr>';
  }).join('');
  h += '<h3>Plano de ação (controle de ações)</h3>' +
    '<p class="op-counters"><span class="cnt cnt-late">' + counters['Atrasada'] + ' atrasadas</span>' +
    '<span class="cnt cnt-ok">' + counters['No prazo'] + ' no prazo</span>' +
    '<span class="cnt cnt-done">' + counters['Concluída'] + ' concluídas</span>' +
    '<span class="cnt">' + counters['Cancelada'] + ' canceladas</span>' +
    '<span class="cnt">' + counters['Rotina'] + ' de rotina</span>' +
    '<span class="cnt">total ' + counters.total + '</span></p>' +
    '<p class="muted">Status automático (Base e Matriz): com conclusão → Concluída; ' +
    'necessidade ≥ tendência → No prazo; necessidade &lt; tendência → Atrasada.</p>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Ação</th><th>Responsável</th>' +
    '<th>Necessidade</th><th>Tendência</th><th>Conclusão</th><th>Manual</th><th>Status</th><th></th></tr></thead><tbody>' +
    (arows || '<tr><td colspan="8" class="muted center">Nenhuma ação cadastrada.</td></tr>') +
    '</tbody></table></div>' +
    '<p><button type="button" class="btn-secondary" data-action="add-acao">Adicionar ação</button></p>';
  return h;
}

/* ==================== Aba Histogramas ==================== */
function renderHistogramaTab(model, metrics, entries) {
  var e = entries, m = metrics;
  var wk = weekKeyOf(m.statusDate);
  var week = getWeek(e, wk);
  var weekKeys = Object.keys(e.weeks).sort();
  var h = '<h2>Histogramas — efetivo por semana</h2>' +
    '<p class="muted">Classificação (estudo dos modelos): efetivo de outra empresa é ' +
    '<strong>Terceirizada</strong> e fica fora dos histogramas; no efetivo próprio, quem ' +
    '<strong>executa</strong> o serviço é MOD e quem <strong>apoia/supervisiona</strong> é MOI. ' +
    'Totais = soma das funções da classe na semana (o SUMIFS dos modelos).</p>';
  HIST_CATS.forEach(function (cat) {
    var pairs = weekKeys.map(function (k) {
      var t = efetivoTotalsSemana(e, k, cat.key);
      return { label: fmtDate(isoToDate(k)).slice(0, 5), prev: t.prev, real: t.real };
    });
    h += '<h3>' + cat.label + '</h3>' + renderBarChartSVG(pairs);
    var tot = efetivoTotalsSemana(e, wk, cat.key);
    var frows = week.efetivo[cat.key].funcoes.map(function (f, i) {
      var realCell = tot.fromDiario
        ? '<input type="number" min="0" class="mini-input num input-locked" readonly value="' +
          diarioRealFuncao(e, wk, cat.key, f.nome) +
          '" title="Realizado calculado do Diário (soma dos dias) — edite os dias na aba Diário">'
        : '<input type="number" min="0" class="mini-input num" data-func-field="real" data-cat="' +
          cat.key + '" data-idx="' + i + '" value="' + esc(f.real) + '">';
      return '<tr><td><input type="text" class="mini-input wide" data-func-field="nome" data-cat="' +
        cat.key + '" data-idx="' + i + '" value="' + esc(f.nome) + '"></td>' +
        '<td><input type="number" min="0" class="mini-input num" data-func-field="prev" data-cat="' +
        cat.key + '" data-idx="' + i + '" value="' + esc(f.prev) + '"></td>' +
        '<td>' + realCell + '</td>' +
        '<td><button type="button" class="btn-mini" data-action="del-func" data-cat="' + cat.key +
        '" data-idx="' + i + '">excluir</button></td></tr>';
    }).join('');
    h += '<p class="muted">Lançamento da semana de ' + fmtDate(m.statusDate) + ' — total: ' +
      tot.prev + ' prev. × ' + tot.real + ' real' +
      (tot.fromDiario
        ? ' · <strong>realizado calculado do Diário</strong> (soma dos dias lançados — ' +
          'para corrigir, edite os dias na aba Diário)'
        : '') + '</p>' +
      '<div class="table-wrap"><table class="schedule"><thead><tr><th>Função / Equipamento</th>' +
      '<th class="num">Previsto</th><th class="num">Realizado</th><th></th></tr></thead><tbody>' +
      frows + '</tbody></table></div>' +
      '<p><button type="button" class="btn-secondary" data-action="add-func" data-cat="' + cat.key +
      '">Adicionar função/equipamento</button></p>';
  });
  // Terceirizada (Sub-Contratada): sem série semanal no modelo — controle por empresa
  var srows = e.subcontratadas.map(function (x, i) {
    function cell(field, type, val) {
      return '<td><input type="' + type + '" class="mini-input' + (type === 'text' ? ' wide' : '') +
        '" data-field="subcontratadas.' + field + '" data-idx="' + i + '" value="' + esc(val || '') + '"></td>';
    }
    return '<tr>' + cell('empresa', 'text', x.empresa) + cell('atividade', 'text', x.atividade) +
      cell('efetivo', 'number', x.efetivo) + cell('mobPrev', 'date', x.mobPrev) +
      cell('mobReal', 'date', x.mobReal) + cell('desmobPrev', 'date', x.desmobPrev) +
      cell('desmobReal', 'date', x.desmobReal) +
      '<td><button type="button" class="btn-mini" data-action="del-sub" data-idx="' + i + '">excluir</button></td></tr>';
  }).join('');
  var totTER = tercTotal(e);
  h += '<h3>Terceirizada (Sub-Contratada)</h3>' +
    '<p class="muted">No modelo, a terceirizada não tem histograma semanal: controla-se empresa, ' +
    'atividade, efetivo mobilizado e o ciclo mobilização → desmobilização (prev. × real). ' +
    'Efetivo total mobilizado: <strong>' + totTER + '</strong>.</p>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Empresa</th><th>Atividade</th>' +
    '<th>Efetivo</th><th>Mob. prev.</th><th>Mob. real</th><th>Desmob. prev.</th><th>Desmob. real</th>' +
    '<th></th></tr></thead><tbody>' +
    (srows || '<tr><td colspan="8" class="muted center">Nenhuma subcontratada lançada.</td></tr>') +
    '</tbody></table></div>' +
    '<p><button type="button" class="btn-secondary" data-action="add-sub">Adicionar subcontratada</button></p>';
  return h;
}

/* ==================== Aba Diário (RDO do dia) ====================
 * O fato nasce no dia; a semana é consolidação (ver bloco de helpers
 * "Diário de Obras"). O clima editado aqui é o MESMO week.clima[ISO]
 * do bloco Clima da One Page e do painel; o efetivo do dia alimenta o
 * realizado semanal (soma dos dias) na grade de Histogramas. */
function diaOpts(list, selected, emptyLabel) {
  var out = '<option value="">' + (emptyLabel || '—') + '</option>';
  list.forEach(function (v) {
    out += '<option value="' + esc(v) + '"' + (v === selected ? ' selected' : '') + '>' +
      esc(v) + '</option>';
  });
  return out;
}
function renderDiarioTab(model, metrics, entries, diaISO) {
  var e = entries, m = metrics;
  var wk = weekKeyOf(m.statusDate);
  var week = getWeek(e, wk);
  var start = weekStartMonday(m.statusDate);
  var sel = (diaISO && isoToDate(diaISO)) ? diaISO : dateToISO(m.statusDate);
  var selDate = isoToDate(sel);
  if (selDate < start || selDate > addDays(start, 6)) sel = dateToISO(m.statusDate);
  var dia = getDia(e, sel);
  var cd = climaDia(week, sel);
  var comp = diarioCompletude(e, m.statusDate);
  var fechado = !!dia.fechado;
  var dis = fechado ? ' disabled' : '';
  var dayNames = ['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira',
    'sexta-feira', 'sábado', 'domingo'];
  var dayShort = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

  var h = '<div class="diario-ui">';
  h += '<h2>Diário de Obra (RDO) — ' + dayNames[(selDate.getDay() + 6) % 7] + ', ' +
    fmtDate(selDate) + '</h2>' +
    '<p class="muted">Diário: <strong>' + comp.lancados + ' de ' + comp.total +
    ' dias lançados</strong> nesta semana (segunda até a data de status). ' +
    'O fato nasce no dia: clima, efetivo, atividades, ocorrências e materiais lançados aqui ' +
    'consolidam a semana — sem redigitação.</p>';

  // Seletor de dia (seg–dom da semana corrente)
  var selBtns = '';
  for (var bi = 0; bi < 7; bi++) {
    var bIso = dateToISO(addDays(start, bi));
    var bDia = e.dias ? e.dias[bIso] : null;
    var tem = diaTemConteudo(bDia, climaDia(week, bIso));
    selBtns += '<button type="button" class="dia-btn' + (bIso === sel ? ' active' : '') +
      '" data-action="dia-sel" data-dia="' + bIso + '">' + dayShort[bi] + ' ' +
      fmtDate(addDays(start, bi)).slice(0, 5) +
      (bDia && bDia.fechado ? ' ✓' : tem ? ' ●' : '') + '</button>';
  }
  h += '<div class="dia-selector">' + selBtns + '</div>';
  if (dia.editado_por || dia.atualizado_em) {
    h += '<p class="rdo-authorship muted">Editado por ' +
      esc(dia.editado_por || 'usuário') +
      (dia.atualizado_em ? ' em ' + esc(String(dia.atualizado_em).replace('T', ' ').slice(0, 16)) : '') +
      '</p>';
  }
  h += '<p>' +
    (fechado
      ? '<span class="cnt cnt-done">Dia fechado</span>' +
        (dia.fechado_por || dia.fechado_em
          ? ' <small>Fechado por ' + esc(dia.fechado_por || 'usuário') +
            (dia.fechado_em ? ' em ' + esc(String(dia.fechado_em).replace('T', ' ').slice(0, 16)) : '') +
            '</small>'
          : '') +
        (pode('excluir-consolidado')
          ? ' <button type="button" class="btn-secondary" data-action="dia-reabrir" data-dia="' +
            sel + '">Reabrir dia</button>'
          : ' <small>Fechado: só por adendo</small>')
      : '<button type="button" class="btn-secondary" data-action="dia-fechar" data-dia="' + sel +
        '">Fechar o dia</button><small> Depois de fechado, só por adendo.</small>') +
    ' <button type="button" class="btn-secondary" data-action="print-rdo" data-dia="' + sel +
    '">Imprimir RDO do dia</button></p>';

  // Clima do dia — MESMA fonte do bloco Clima da One Page e do painel
  h += '<h3>Clima do dia</h3><div class="form-grid">' +
    '<label>Chuva (mm)' + renderClimaDiaInput(e, week, sel) + '</label>' +
    '<label>Condição do tempo<select data-dia-clima="condicao" data-dia="' + sel + '"' + dis + '>' +
    diaOpts(CLIMA_CONDICOES, cd.condicao) + '</select></label>' +
    '<label>Dia praticável<select data-dia-clima="praticavel" data-dia="' + sel + '"' + dis + '>' +
    diaOpts(CLIMA_PRATICAVEL, cd.praticavel) + '</select></label></div>';

  // Efetivo e equipamentos do dia (listas-semente = as da grade semanal)
  HIST_CATS.forEach(function (cat) {
    var rows = week.efetivo[cat.key].funcoes.map(function (f) {
      var v = (dia.efetivo[cat.key] || {})[f.nome] || { p: '', r: '' };
      return '<tr><td>' + esc(f.nome) + '</td>' +
        '<td><input type="number" min="0" class="mini-input num" data-dia-ef-cat="' + cat.key +
        '" data-dia-ef-nome="' + esc(f.nome) + '" data-dia-ef-field="p" data-dia="' + sel +
        '" value="' + esc(v.p) + '"' + dis + '></td>' +
        '<td><input type="number" min="0" class="mini-input num" data-dia-ef-cat="' + cat.key +
        '" data-dia-ef-nome="' + esc(f.nome) + '" data-dia-ef-field="r" data-dia="' + sel +
        '" value="' + esc(v.r) + '"' + dis + '></td></tr>';
    }).join('');
    h += '<h3>' + (cat.key === 'EQUIP' ? 'Equipamentos do dia' : 'Efetivo do dia — ' + cat.label) +
      '</h3>' +
      (rows
        ? '<div class="table-wrap"><table class="schedule"><thead><tr><th>' +
          (cat.key === 'EQUIP' ? 'Equipamento' : 'Função') +
          '</th><th class="num">Programado</th><th class="num">Realizado</th></tr></thead><tbody>' +
          rows + '</tbody></table></div>'
        : '<p class="muted">Nenhuma função/equipamento na lista da semana (aba Histogramas).</p>');
  });
  h += '<p class="muted">Com dias de Diário lançados, o <strong>realizado da semana</strong> na aba ' +
    'Histogramas (e no bloco Recursos da One Page) passa a ser a soma dos dias — calculado e ' +
    'travado lá. O programado da semana continua na grade semanal.</p>';

  // Atividades do dia
  var arows = dia.atividades.map(function (a, i) {
    return '<tr><td><input type="text" class="mini-input wide" data-dia-field="texto" ' +
      'data-dia-list="atividades" data-dia="' + sel + '" data-idx="' + i + '" value="' +
      esc(a.texto) + '"' + dis + '></td>' +
      '<td><select data-dia-field="situacao" data-dia-list="atividades" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>' + diaOpts(DIA_SITUACOES, a.situacao) + '</select></td>' +
      '<td><select data-dia-field="codigo" data-dia-list="atividades" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>' + diaOpts(DIA_CODIGOS, a.codigo) + '</select></td>' +
      '<td><button type="button" class="btn-mini" data-action="dia-del-atividade" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>excluir</button></td></tr>';
  }).join('');
  h += '<h3>Atividades do dia</h3>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Atividade</th><th>Situação</th>' +
    '<th>Código</th><th></th></tr></thead><tbody>' +
    (arows || '<tr><td colspan="4" class="muted center">Nenhuma atividade lançada neste dia.</td></tr>') +
    '</tbody></table></div>' +
    '<p class="muted">Códigos da Programação Semanal (RETA): P · R · F · N · PA. Este é o registro ' +
    'do dia — a programação de 15 dias segue na aba Programação Quinzenal.</p>' +
    '<p><button type="button" class="btn-secondary" data-action="dia-add-atividade" data-dia="' +
    sel + '"' + dis + '>Adicionar atividade</button></p>';

  // Ocorrências do dia
  var orows = dia.ocorrencias.map(function (o, i) {
    var causaOpts = '<option value="">—</option>' + CAUSAS_DESVIO.map(function (c) {
      return '<option value="' + c.code + '"' + (c.code === o.causa ? ' selected' : '') + '>' +
        c.code + ' — ' + esc(c.label) + '</option>';
    }).join('');
    return '<tr><td><input type="text" class="mini-input wide" data-dia-field="texto" ' +
      'data-dia-list="ocorrencias" data-dia="' + sel + '" data-idx="' + i + '" value="' +
      esc(o.texto) + '"' + dis + '></td>' +
      '<td><select data-dia-field="causa" data-dia-list="ocorrencias" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>' + causaOpts + '</select></td>' +
      '<td><input type="number" min="0" step="0.5" class="mini-input num" data-dia-field="horasParadas" ' +
      'data-dia-list="ocorrencias" data-dia="' + sel + '" data-idx="' + i + '" value="' +
      esc(o.horasParadas) + '"' + dis + '></td>' +
      '<td><button type="button" class="btn-mini" data-action="dia-del-ocorrencia" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>excluir</button></td></tr>';
  }).join('');
  h += '<h3>Ocorrências do dia</h3>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Ocorrência</th><th>Causa</th>' +
    '<th class="num">Horas paradas</th><th></th></tr></thead><tbody>' +
    (orows || '<tr><td colspan="4" class="muted center">Nenhuma ocorrência lançada neste dia.</td></tr>') +
    '</tbody></table></div>' +
    '<p class="muted">As ocorrências da semana aparecem automaticamente nos Pontos de atenção ' +
    'da One Page.</p>' +
    '<p><button type="button" class="btn-secondary" data-action="dia-add-ocorrencia" data-dia="' +
    sel + '"' + dis + '>Adicionar ocorrência</button></p>';

  // Materiais recebidos no dia
  var mrows = dia.materiais.map(function (mt, i) {
    function mcell(field, type, val, cls) {
      return '<td><input type="' + type + '" class="mini-input' + (cls ? ' ' + cls : '') +
        '" data-dia-field="' + field + '" data-dia-list="materiais" data-dia="' + sel +
        '" data-idx="' + i + '" value="' + esc(val || '') + '"' + dis + '></td>';
    }
    return '<tr>' + mcell('material', 'text', mt.material, 'wide') +
      mcell('fornecedor', 'text', mt.fornecedor, 'wide') + mcell('nf', 'text', mt.nf) +
      mcell('quantidade', 'text', mt.quantidade, 'num') +
      '<td><input type="checkbox" data-dia-field="conferido" data-dia-list="materiais" data-dia="' +
      sel + '" data-idx="' + i + '"' + (mt.conferido ? ' checked' : '') + dis + '></td>' +
      '<td><button type="button" class="btn-mini" data-action="dia-del-material" data-dia="' + sel +
      '" data-idx="' + i + '"' + dis + '>excluir</button></td></tr>';
  }).join('');
  h += '<h3>Materiais recebidos no dia</h3>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Material</th><th>Fornecedor</th>' +
    '<th>NF</th><th>Quantidade</th><th>Conferido</th><th></th></tr></thead><tbody>' +
    (mrows || '<tr><td colspan="6" class="muted center">Nenhum material recebido neste dia.</td></tr>') +
    '</tbody></table></div>' +
    '<p><button type="button" class="btn-secondary" data-action="dia-add-material" data-dia="' +
    sel + '"' + dis + '>Adicionar material</button></p>';

  // Fotos do dia (até 4 — mesmo mecanismo de redução da One Page)
  h += '<h3>Fotos do dia</h3><div class="op-fotos">' +
    dia.fotos.map(function (f, i) {
      return '<figure><img src="' + f + '" alt="Foto do dia ' + (i + 1) + '">' +
        '<button type="button" class="btn-mini" data-action="foto-dia-del" data-dia="' + sel +
        '" data-idx="' + i + '"' + dis + '>remover</button></figure>';
    }).join('') +
    (dia.fotos.length < 4 && !fechado
      ? '<button type="button" class="btn-secondary" data-action="foto-dia-add" data-dia="' + sel +
        '">Adicionar foto</button>' : '') +
    '</div>' +
    (dia.fotos.length >= 4 ? '<p class="muted">Limite de 4 fotos por dia.</p>' : '');

  // Adendos (sempre abertos — é a correção do dia fechado)
  h += '<h3>Adendos</h3>' +
    (dia.adendos.length
      ? '<ul class="op-list">' + dia.adendos.map(function (a) {
          return '<li><strong>' + (a.quando ? fmtDate(isoToDate(a.quando)) : '') + ':</strong> ' +
            esc(a.texto) + '</li>';
        }).join('') + '</ul>'
      : '<p class="muted">Nenhum adendo. O adendo acrescenta uma nota datada sem alterar o ' +
        'lançamento original — é a forma de corrigir um dia já fechado.</p>') +
    '<p><textarea id="adendo-texto" rows="2" placeholder="Texto do adendo"></textarea> ' +
    '<button type="button" class="btn-secondary" data-action="adendo-add" data-dia="' + sel +
    '">Adicionar adendo</button></p>';
  h += '</div>'; // .diario-ui

  /* ===== Folha do RDO (impressão) — padrão print-only da One Page ===== */
  var pj = normalizeProjeto(e.projeto);
  function rdoLinhas(catKey) {
    return week.efetivo[catKey].funcoes.map(function (f) {
      var v = (dia.efetivo[catKey] || {})[f.nome] || { p: '', r: '' };
      if (String(v.p) === '' && String(v.r) === '') return '';
      return '<tr><td>' + esc(f.nome) + '</td><td class="num">' + esc(v.p || '—') +
        '</td><td class="num">' + esc(v.r || '—') + '</td></tr>';
    }).join('');
  }
  var rdoEf = rdoLinhas('MOD') + rdoLinhas('MOI');
  var rdoEq = rdoLinhas('EQUIP');
  h += '<section class="rdo-print">' +
    '<h2>Diário de Obra (RDO)</h2>' +
    '<p><strong>' + esc(pj.projeto || model.name) + '</strong>' +
    (pj.contratoNumero ? ' · Contrato ' + esc(pj.contratoNumero) : '') +
    (pj.obra ? ' · Obra: ' + esc(pj.obra) : '') + '</p>' +
    '<p>Data: <strong>' + fmtDate(selDate) + '</strong> (' + dayNames[(selDate.getDay() + 6) % 7] + ')' +
    (e.meta.responsavel ? ' · Responsável: ' + esc(e.meta.responsavel) : '') + '</p>' +
    '<h3>Clima</h3><p>Condição: ' + esc(cd.condicao || '—') + ' · Chuva: ' +
    (String(cd.mm) !== '' ? String(cd.mm).replace('.', ',') + ' mm' : '—') +
    ' · Dia: ' + esc(cd.praticavel || '—') + '</p>' +
    '<h3>Efetivo (MOD + MOI)</h3>' +
    (rdoEf
      ? '<table class="schedule"><thead><tr><th>Função</th><th class="num">Programado</th>' +
        '<th class="num">Realizado</th></tr></thead><tbody>' + rdoEf + '</tbody></table>'
      : '<p>Sem efetivo lançado.</p>') +
    '<h3>Equipamentos</h3>' +
    (rdoEq
      ? '<table class="schedule"><thead><tr><th>Equipamento</th><th class="num">Programado</th>' +
        '<th class="num">Realizado</th></tr></thead><tbody>' + rdoEq + '</tbody></table>'
      : '<p>Sem equipamentos lançados.</p>') +
    '<h3>Atividades do dia</h3>' +
    (dia.atividades.length
      ? '<ul>' + dia.atividades.map(function (a) {
          return '<li>' + esc(a.texto) + (a.situacao ? ' — ' + esc(a.situacao) : '') +
            (a.codigo ? ' (' + esc(a.codigo) + ')' : '') + '</li>';
        }).join('') + '</ul>'
      : '<p>Sem atividades lançadas.</p>') +
    '<h3>Ocorrências</h3>' +
    (dia.ocorrencias.length
      ? '<ul>' + dia.ocorrencias.map(function (o) {
          return '<li>' + esc(o.texto) + (o.causa ? ' (' + o.causa + ')' : '') +
            (String(o.horasParadas) !== '' ? ' — ' + String(o.horasParadas).replace('.', ',') +
              ' h de paralisação' : '') + '</li>';
        }).join('') + '</ul>'
      : '<p>Sem ocorrências.</p>') +
    '<h3>Materiais recebidos</h3>' +
    (dia.materiais.length
      ? '<table class="schedule"><thead><tr><th>Material</th><th>Fornecedor</th><th>NF</th>' +
        '<th>Quantidade</th><th>Conferido</th></tr></thead><tbody>' +
        dia.materiais.map(function (mt) {
          return '<tr><td>' + esc(mt.material) + '</td><td>' + esc(mt.fornecedor) + '</td><td>' +
            esc(mt.nf) + '</td><td>' + esc(mt.quantidade) + '</td><td>' +
            (mt.conferido ? 'Sim' : 'Não') + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '<p>Nenhum material recebido.</p>') +
    (dia.fotos.length
      ? '<h3>Fotos</h3><div class="rdo-fotos">' + dia.fotos.map(function (f) {
          return '<img src="' + f + '" alt="Foto do dia">';
        }).join('') + '</div>'
      : '') +
    (dia.adendos.length
      ? '<h3>Adendos</h3><ul>' + dia.adendos.map(function (a) {
          return '<li><strong>' + (a.quando ? fmtDate(isoToDate(a.quando)) : '') + ':</strong> ' +
            esc(a.texto) + '</li>';
        }).join('') + '</ul>'
      : '') +
    '<div class="rdo-sign"><div>Responsável pela obra</div><div>Fiscalização/Cliente</div></div>' +
    '<p class="op-foot">CZZ - Gerenciamento de Projetos · Diário de ' + fmtDate(selDate) + ' · ' +
    (fechado ? 'dia fechado' : 'dia em lançamento') + '</p></section>';
  return h;
}

/* ==================== Aba Programação Quinzenal ==================== */
function renderQuinzenalTab(model, metrics, entries, view) {
  var m = metrics, e = entries;
  var win = fortnightWindow(m.statusDate);
  var byUid = {};
  model.activities.forEach(function (a) { byUid[a.uid] = a; });
  var inWin = {};
  model.activities.forEach(function (a) { if (overlapsWindow(a, m, win)) inWin[a.uid] = true; });
  var visible = {};
  model.activities.forEach(function (a) {
    if (!inWin[a.uid]) return;
    visible[a.uid] = true;
    var p = a.parentUid;
    while (p) { visible[p] = true; p = byUid[p] ? byUid[p].parentUid : null; }
  });
  // oculta descendentes de resumos recolhidos
  function isHidden(a) {
    var anc = a.parentUid;
    while (anc) {
      if (view.qCollapsed.has(anc)) return true;
      anc = byUid[anc] ? byUid[anc].parentUid : null;
    }
    return false;
  }
  var totalMs = 15 * DAY_MS;
  function pctOf(d) { return clamp((toDay(d) - win.start) / totalMs * 100, 0, 100); }
  var dayHead = '';
  for (var di = 0; di < 15; di++) {
    var dd = addDays(win.start, di);
    dayHead += '<span class="q-day" style="left:' + (di / 15 * 100) + '%">' +
      ['s', 't', 'q', 'q', 's', 's', 'd'][di % 7] + ' ' + dd.getUTCDate() + '</span>';
  }
  var statusPct = pctOf(m.statusDate);
  var rows = model.activities.filter(function (a) { return visible[a.uid] && !isHidden(a); })
    .map(function (a) {
      var span = activitySpan(a, m);
      var toggle = a.isSummary
        ? '<button type="button" class="toggle" data-qtoggle="' + esc(a.uid) + '">' +
          (view.qCollapsed.has(a.uid) ? '▸' : '▾') + '</button>'
        : '<span class="toggle-spacer"></span>';
      var indent = (a.level - 1) * 18;
      var bars = '';
      function bar(s0, s1, cls, fillPct) {
        if (!s0 || !s1) return '';
        var l = pctOf(s0), r = pctOf(s1);
        if (r <= 0 || l >= 100) return '';
        var inner = fillPct !== null && fillPct !== undefined
          ? '<div class="q-fill" style="width:' + clamp(fillPct, 0, 100).toFixed(1) + '%"></div>' : '';
        return '<div class="' + cls + '" style="left:' + l.toFixed(2) + '%;width:' +
          Math.max(0.8, r - l).toFixed(2) + '%">' + inner + '</div>';
      }
      if (a.isMilestone) {
        var md = span.finish || span.start;
        if (md) bars = '<div class="q-mile" style="left:' + pctOf(md).toFixed(2) + '%">◆</div>';
      } else {
        bars = bar(span.baselineStart, span.baselineFinish, 'q-bar prog', null) +
          bar(span.start, span.finish, 'q-bar real', span.real);
      }
      var res = (a.resources && a.resources.length)
        ? esc(a.resources.join('; '))
        : '<input type="text" class="mini-input wide" data-recurso="' + esc(a.uid) +
          '" value="' + esc(e.recursos[a.uid] || '') + '" placeholder="lançar recurso">';
      return '<tr data-uid="' + esc(a.uid) + '" class="' + (a.isSummary ? 'row-summary' : '') + '">' +
        '<td class="col-eap">' + esc(a.code) + '</td>' +
        '<td class="col-name" style="padding-left:' + (8 + indent) + 'px">' + toggle +
        (a.isMilestone ? '<span class="mile">◆</span> ' : '') + esc(a.name) + '</td>' +
        '<td class="q-res">' + res + '</td>' +
        '<td class="q-track-cell"><div class="q-track">' + bars +
        '<div class="q-status" style="left:' + statusPct.toFixed(2) + '%"></div></div></td></tr>';
    }).join('');
  // Atividades MANUAIS da programação (lançadas no app, sem cronograma):
  // entram na grade com barra própria e a marca "manual".
  var manualRows = e.progManual.map(function (x) {
    if (!manualOverlaps(x, win)) return '';
    var ini = isoToDate(x.inicio), fim = isoToDate(x.fim) || ini;
    var l = pctOf(ini), r = pctOf(fim);
    var barHtml = '<div class="q-bar manual" style="left:' + l.toFixed(2) + '%;width:' +
      Math.max(0.8, r - l).toFixed(2) + '%"></div>';
    return '<tr class="row-manual"><td class="col-eap">—</td>' +
      '<td class="col-name" style="padding-left:26px">' + esc(x.nome || '(sem nome)') +
      ' <span class="badge-manual">manual</span></td>' +
      '<td class="q-res">' + esc(x.recurso || '') + '</td>' +
      '<td class="q-track-cell"><div class="q-track">' + barHtml +
      '<div class="q-status" style="left:' + statusPct.toFixed(2) + '%"></div></div></td></tr>';
  }).join('');
  // Editor das atividades manuais (a mesma lista exibida na grade/One Page)
  var manualEditRows = e.progManual.map(function (x, i) {
    function cell(field, type, val, cls) {
      return '<td><input type="' + type + '" class="mini-input ' + (cls || '') +
        '" data-manual-field="' + field + '" data-idx="' + i + '" value="' +
        esc(val || '') + '"></td>';
    }
    return '<tr>' + cell('nome', 'text', x.nome, 'wide') + cell('inicio', 'date', x.inicio) +
      cell('fim', 'date', x.fim) + cell('recurso', 'text', x.recurso, 'wide') +
      '<td><select class="mini-input" data-manual-field="risco" data-idx="' + i + '">' +
      riscoOptions(x.risco) + '</select></td>' +
      '<td><button type="button" class="btn-mini" data-action="del-manual" data-idx="' + i +
      '">excluir</button></td></tr>';
  }).join('');
  return '<h2>Programação Quinzenal — horizonte de 15 dias</h2>' +
    '<p class="muted">Horizonte de 15 dias (' + fmtDate(win.start) + ' a ' + fmtDate(win.end) +
    '): semana atual (' + fmtDate(win.start) + ' a ' + fmtDate(addDays(win.mid, -1)) +
    ') e os 8 dias seguintes. ' +
    'Barra clara = programado (baseline); barra verde = período atual com o % real preenchido; ' +
    'barra sálvia = atividade manual; linha tracejada = data de status.</p>' +
    '<div class="table-wrap"><table class="schedule quinzenal"><thead><tr><th>EAP</th><th>Tarefa</th>' +
    '<th>Recursos</th><th class="q-track-cell"><div class="q-track q-head">' + dayHead +
    '<div class="q-status" style="left:' + statusPct.toFixed(2) + '%"></div></div></th></tr></thead>' +
    '<tbody>' + ((rows + manualRows) ||
      '<tr><td colspan="4" class="muted center">Nenhuma tarefa no horizonte de 15 dias.</td></tr>') +
    '</tbody></table></div>' +
    '<div class="legend"><span><i class="sw prog"></i>Programado (baseline)</span>' +
    '<span><i class="sw realized"></i>Período atual / % real</span>' +
    '<span><i class="sw manual"></i>Atividade manual</span>' +
    '<span><i class="sw status-line"></i>Data de status</span></div>' +
    '<h3>Atividades manuais da programação</h3>' +
    '<p class="muted">Atividades que não estão no cronograma importado (frentes, ' +
    'serviços pontuais, esperas): preencha nome, início, fim, recurso/responsável e o ' +
    'farol de risco. Elas aparecem na grade acima e no bloco da One Page com a marca ' +
    '"manual".</p>' +
    '<div class="table-wrap"><table class="schedule"><thead><tr><th>Atividade</th>' +
    '<th>Início</th><th>Fim</th><th>Recurso / Responsável</th><th>Farol de risco</th><th></th>' +
    '</tr></thead><tbody>' +
    (manualEditRows ||
      '<tr><td colspan="6" class="muted center">Nenhuma atividade manual lançada.</td></tr>') +
    '</tbody></table></div>' +
    '<p><button type="button" class="btn-secondary" data-action="add-manual">' +
    'Adicionar atividade manual</button></p>';
}

/* ============================ Interface (navegador) ============================ */

var USUARIO_ATUAL = null;

function pode(acao) {
  if (typeof window === 'undefined' || !window.CZZSupabase) return true;
  var usuario = window.USUARIO_ATUAL || USUARIO_ATUAL;
  if (!usuario) return false;
  var permissoes = {
    'gerenciar-usuarios': ['mestre'],
    'excluir-consolidado': ['mestre'],
    'criar-obra': ['mestre', 'gestor'],
    'editar-obra': ['mestre', 'gestor'],
    arquivar: ['mestre', 'gestor'],
    restaurar: ['mestre', 'gestor'],
    'importar-cronograma': ['mestre', 'gestor'],
    'lancar-rdo': ['mestre', 'gestor', 'operador'],
    'editar-semana': ['mestre', 'gestor', 'operador'],
    ver: ['mestre', 'gestor', 'operador', 'consulta']
  };
  return Object.prototype.hasOwnProperty.call(permissoes, acao) &&
    permissoes[acao].indexOf(usuario.papel) !== -1;
}

function obrasAtivas(obras) {
  if (!Array.isArray(obras)) return [];
  return obras.filter(function (obra) { return obra.status !== 'arquivada'; });
}

function filtrarObras(obras, busca) {
  if (!Array.isArray(obras)) return [];
  var termo = String(busca || '').trim().toLowerCase();
  if (!termo) return obras.slice();
  return obras.filter(function (obra) {
    return [obra.projeto, obra.obra, obra.contrato_numero].some(function (valor) {
      return String(valor || '').toLowerCase().indexOf(termo) !== -1;
    });
  });
}

function ordenarObras(obras, criterio) {
  var lista = Array.isArray(obras) ? obras.slice() : [];
  if (criterio === 'nome') {
    return lista.sort(function (a, b) {
      return String(a.projeto || '').localeCompare(String(b.projeto || ''), 'pt-BR');
    });
  }
  return lista.sort(function (a, b) {
    return String(b.atualizado_em || '').localeCompare(String(a.atualizado_em || ''));
  });
}

function obraParaProjetoLocal(obra) {
  obra = obra || {};
  return {
    projeto: obra.projeto || '',
    contratoNumero: obra.contrato_numero || '',
    obra: obra.obra || '',
    inicioObra: obra.inicio_obra || '',
    terminoObra: obra.termino_obra || '',
    dataRelatorio: obra.data_relatorio || ''
  };
}

function projetoLocalParaObra(projeto, status) {
  projeto = normalizeProjeto(projeto);
  return {
    projeto: projeto.projeto,
    contrato_numero: projeto.contratoNumero,
    obra: projeto.obra,
    cliente: projeto.cliente || '',
    inicio_obra: projeto.inicioObra || null,
    termino_obra: projeto.terminoObra || null,
    data_relatorio: projeto.dataRelatorio || null,
    status: status || 'ativa'
  };
}

var SYNC_QUEUE_PREFIX = 'czz-gestao:sync-fila:v1:';
var SYNC_WARNINGS_PREFIX = 'czz-gestao:sync-sobreposicoes:v1:';

function syncQueueKey(obraId) {
  return SYNC_QUEUE_PREFIX + String(obraId || '');
}

function syncWarningsKey(obraId) {
  return SYNC_WARNINGS_PREFIX + String(obraId || '');
}

function syncQueueNow(obraId) {
  if (typeof localStorage === 'undefined') return [];
  try {
    var raw = localStorage.getItem(syncQueueKey(obraId));
    return raw ? JSON.parse(raw) : [];
  } catch (err) { return []; }
}

function saveSyncQueue(obraId, queue) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(syncQueueKey(obraId), JSON.stringify(queue));
}

function syncNomeRegistro(item) {
  if (!item) return 'Registro da obra';
  if (item.tabela === 'obra_dias') return 'Diário de ' +
    String((item.payload && item.payload.data) || '').split('-').reverse().join('/');
  if (item.tabela === 'obra_semanas') return 'Semana de ' +
    String((item.payload && item.payload.semana) || '');
  if (item.tabela === 'obra_itens') return 'Item da obra';
  if (item.tabela === 'obra_registros') return 'Lançamentos gerais da obra';
  return 'Registro da obra';
}

function detectarSobreposicao(local, remoto, nome) {
  if (!local || !remoto) return null;
  var localAt = String(local.atualizado_em || local.updated_at || '');
  var remoteAt = String(remoto.atualizado_em || remoto.updated_at || '');
  var localBy = String(local.editado_por || '');
  var remoteBy = String(remoto.editado_por || '');
  if (!remoteAt || remoteAt <= localAt || localBy === remoteBy) return null;
  return {
    nome: nome || 'Registro da obra',
    vencedor: remoteBy || 'Outro usuário',
    quando: remoteAt
  };
}

function marcarSyncPendente(obraId, tabela, payload, chave) {
  var queue = syncQueueNow(obraId);
  var usuario = (typeof window !== 'undefined' && window.USUARIO_ATUAL) || null;
  var editadoPor = usuario && usuario.usuario_id ? usuario.usuario_id : 'usuario-local';
  var at = new Date().toISOString();
  var item = {
    tabela: tabela,
    payload: payload,
    chave: chave || {},
    atualizado_em: at,
    editado_por: editadoPor,
    tentativas: 0
  };
  var identify = JSON.stringify([item.tabela, item.chave]);
  var found = -1;
  queue.some(function (old, index) {
    if (JSON.stringify([old.tabela, old.chave]) === identify) {
      found = index;
      return true;
    }
    return false;
  });
  if (found >= 0) queue[found] = item;
  else queue.push(item);
  saveSyncQueue(obraId, queue);
  return item;
}

function montarEstadoObra(dadosRemotos, cacheLocal) {
  var entries = normalizeEntries(cacheLocal || emptyEntries());
  var remote = dadosRemotos || {};
  (remote.obra_semanas || []).forEach(function (row) {
    if (!row || !row.semana) return;
    entries.weeks[row.semana] = normalizeEntries(
      Object.assign({}, emptyEntries(), { weeks: entries.weeks })
    ).weeks[row.semana] || {};
    entries.weeks[row.semana] = Object.assign(entries.weeks[row.semana] || {}, row.dados || {});
    entries.weeks[row.semana].consolidada = !!row.consolidada;
    entries.weeks[row.semana].editado_por = row.editado_por || '';
    entries.weeks[row.semana].atualizado_em = row.atualizado_em || '';
  });
  (remote.obra_dias || []).forEach(function (row) {
    if (!row || !row.data) return;
    entries.dias[row.data] = Object.assign(entries.dias[row.data] || {}, row.dados || {});
    entries.dias[row.data].fechado = !!row.fechado;
    entries.dias[row.data].fechado_por = row.fechado_por || '';
    entries.dias[row.data].fechado_em = row.fechado_em || '';
    entries.dias[row.data].editado_por = row.editado_por || '';
    entries.dias[row.data].atualizado_em = row.atualizado_em || '';
  });
  (remote.obra_itens || []).forEach(function (row) {
    if (!row || !row.tipo || !row.dados) return;
    var data = row.dados;
    data.editado_por = row.editado_por || '';
    data.atualizado_em = row.atualizado_em || '';
    var listKey = row.tipo === 'pendencia' ? 'pendencias'
      : row.tipo === 'acao' ? 'acoes'
      : row.tipo === 'subcontratada' ? 'subcontratadas'
      : row.tipo === 'atividade_manual' ? 'progManual' : null;
    if (!listKey) return;
    if (Array.isArray(data)) entries[listKey] = data;
    else if (row.id) {
      var found = entries[listKey].findIndex(function (item) { return item && item.id === row.id; });
      if (found >= 0) entries[listKey][found] = data;
      else entries[listKey].push(data);
    }
  });
  (remote.obra_registros || []).forEach(function (row) {
    if (!row || !row.dados) return;
    var dados = row.dados;
    ['projeto', 'okrs', 'meta', 'economico', 'rev', 'reprog', 'desvios', 'riscos',
      'marcosTendencia', 'recursos', 'fotos', 'baselines', 'baselineVigenteId'].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(dados, key)) entries[key] = dados[key];
    });
  });
  return normalizeEntries(entries);
}

function syncEstadoObra(obraId, dadosRemotos) {
  var key = 'remoto:' + String(obraId);
  var cache = loadEntries(key);
  var entries = montarEstadoObra(dadosRemotos, cache);
  saveEntries(key, entries);
  return entries;
}

function initAuthUi() {
  var supabase = typeof window !== 'undefined' && window.CZZSupabase;
  var login = document.getElementById('login-screen');
  var shell = document.getElementById('app-shell');
  if (!supabase) {
    USUARIO_ATUAL = null;
    if (typeof window !== 'undefined') window.USUARIO_ATUAL = null;
    if (login) login.hidden = true;
    if (shell) shell.hidden = false;
    return;
  }

  var form = document.getElementById('login-form');
  var errorBox = document.getElementById('login-error');
  var submit = document.getElementById('login-submit');
  var userBox = document.getElementById('auth-user');
  var userLabel = document.getElementById('auth-user-label');
  var email = document.getElementById('login-email');
  var password = document.getElementById('login-password');
  var passwordToggle = document.getElementById('login-password-toggle');

  function showError(message) {
    errorBox.textContent = message || '';
    errorBox.hidden = !message;
  }

  function showLogin() {
    USUARIO_ATUAL = null;
    window.USUARIO_ATUAL = null;
    document.documentElement.classList.add('auth-configured');
    shell.hidden = true;
    login.hidden = false;
    userBox.hidden = true;
    email.focus();
  }

  function enterApp(profile) {
    USUARIO_ATUAL = profile;
    window.USUARIO_ATUAL = profile;
    userLabel.textContent = profile.nome + ' · ' + profile.papel;
    userBox.hidden = false;
    login.hidden = true;
    shell.hidden = false;
    document.documentElement.classList.remove('auth-configured');
    if (typeof window.mostrarTelaProjetos === 'function') {
      window.mostrarTelaProjetos();
    }
  }

  function rejectMissingProfile() {
    return supabase.sair().then(function () {
      showLogin();
      showError('Usuário autenticado sem perfil cadastrado. Acesso recusado.');
    });
  }

  function loadProfile() {
    return supabase.perfil().then(function (profile) {
      if (!profile) return rejectMissingProfile();
      enterApp(profile);
    });
  }

  function displayAuthError(err) {
    if (err && [400, 401, 422].indexOf(err.status) !== -1) {
      showError('E-mail ou senha inválidos.');
    } else {
      showError('Falha de rede ou do serviço de autenticação. Tente novamente.');
    }
  }

  login.hidden = false;
  shell.hidden = true;
  email.focus();
  passwordToggle.addEventListener('click', function () {
    var showPassword = password.type === 'password';
    password.type = showPassword ? 'text' : 'password';
    passwordToggle.setAttribute('aria-label', showPassword ? 'Ocultar senha' : 'Mostrar senha');
  });
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    showError('');
    submit.textContent = 'Entrando…';
    submit.disabled = true;
    supabase.entrar(email.value, password.value).then(loadProfile).catch(function (err) {
      if (err && err.status === 404) return rejectMissingProfile();
      displayAuthError(err);
    }).finally(function () {
      submit.textContent = 'Entrar';
      submit.disabled = false;
      password.value = '';
    });
  });
  document.getElementById('btn-logout').addEventListener('click', function () {
    supabase.sair().then(function () {
      showLogin();
      showError('');
      password.value = '';
    });
  });

  supabase.sessaoAtual().then(function (session) {
    if (!session) return;
    return loadProfile();
  }).catch(displayAuthError);
}

function decodeFileText(buffer) {
  var utf8 = new TextDecoder('utf-8').decode(buffer);
  // XER antigo costuma vir em Windows-1252: se o UTF-8 gerar muitos �, tenta 1252
  var bad = (utf8.match(/�/g) || []).length;
  if (bad > 5) {
    try { return new TextDecoder('windows-1252').decode(buffer); } catch (e) { /* mantém UTF-8 */ }
  }
  return utf8;
}

function initApp() {
  initAuthUi();
  var TABS = ['onepage', 'diario', 'painel', 'cronograma', 'curvas', 'desvios',
    'pendencias', 'histogramas', 'quinzenal'];
  var state = {
    model: null, metrics: null,
    statusDate: null, contractualDate: null,
    tab: 'onepage',
    entries: null, projectKey: '',
    projetoForm: loadProjetoDraft(), editingProjeto: false,
    devFilter: 'atrasadas', editorOpen: false,
    diarioDia: null, fotoDia: null,
    view: { search: '', statusFilter: 'todas', maxLevel: 0, collapsed: new Set(), qCollapsed: new Set() },
    detailUid: null
  };
  var el = function (id) { return document.getElementById(id); };
  var projectsScreen = el('projects-screen');
  var projectsContent = el('projects-content');
  var remoteProjectUi = {
    view: 'ativos',
    search: '',
    sort: 'atualizado',
    expandedId: null,
    obras: [],
    loading: false,
    loadError: '',
    notice: null,
    lastSaved: null,
    openedProjectName: '',
    openedObra: null
  };
  var supabase = typeof window !== 'undefined' && window.CZZSupabase;
  var syncTimers = {};
  var syncUi = { mode: 'synced', pending: 0, error: '' };

  function projetoDbPayload(projeto, status) {
    var payload = projetoLocalParaObra(projeto, status);
    var clienteInput = projectsContent &&
      projectsContent.querySelector('[data-projeto-ficha="cliente"]');
    var statusInput = projectsContent &&
      projectsContent.querySelector('[data-projeto-ficha="status"]');
    if (clienteInput) payload.cliente = String(clienteInput.value || '').trim();
    if (statusInput) payload.status = String(statusInput.value || status || 'ativa');
    return payload;
  }

  function formatProjectDate(value) {
    if (!value) return 'não informada';
    var raw = String(value);
    var parts = raw.slice(0, 10).split('-');
    if (parts.length !== 3) return raw;
    var date = parts[2] + '/' + parts[1] + '/' + parts[0];
    var time = raw.match(/T(\d{2}:\d{2})/);
    return date + (time ? ' ' + time[1] : '');
  }

  function setProjectsError(message) {
    var box = projectsContent && projectsContent.querySelector('[data-project-error]');
    if (!box) return;
    box.textContent = message || '';
    box.hidden = !message;
  }

  function renderProjectFicha(obra) {
    var editable = pode('editar-obra');
    var p = obraParaProjetoLocal(obra);
    var identityFields = [
      ['projeto', 'PROJETO', 'text', p.projeto],
      ['contrato_numero', 'CONTRATO Nº', 'text', obra.contrato_numero || p.contratoNumero],
      ['obra', 'OBRA', 'text', p.obra],
      ['cliente', 'CLIENTE', 'text', obra.cliente || '']
    ];
    var scheduleFields = [
      ['inicio_obra', 'INÍCIO', 'date', p.inicioObra],
      ['termino_obra', 'TÉRMINO', 'date', p.terminoObra],
      ['data_relatorio', 'DATA DO RELATÓRIO', 'date', p.dataRelatorio]
    ];
    function renderFields(fields) {
      return fields.map(function (field) {
        return '<label>' + field[1] +
          '<input type="' + field[2] + '" data-projeto-ficha="' + field[0] + '"' +
          ' value="' + esc(field[3]) + '"' + (editable ? '' : ' readonly') + '></label>';
      }).join('');
    }
    var status = '<label>STATUS' +
      '<select data-projeto-ficha="status"' + (editable ? '' : ' disabled') + '>' +
      ['ativa', 'pausada', 'concluida'].map(function (valor) {
        return '<option value="' + valor + '"' +
          (String(obra.status || 'ativa') === valor ? ' selected' : '') + '>' +
          valor.charAt(0).toUpperCase() + valor.slice(1) + '</option>';
      }).join('') + '</select></label>';
    var savedLabel = remoteProjectUi.lastSaved && remoteProjectUi.lastSaved.id === obra.id
      ? '<span class="project-saved" role="status">Salvo às ' +
        remoteProjectUi.lastSaved.time + '</span>'
      : '';
    var actions = '<div class="project-expand-top">' +
      '<button type="button" class="btn-primary" data-project-action="open" data-project-id="' +
      esc(obra.id) + '">Abrir projeto</button></div>';
    var footerActions = '';
    if (editable) {
      footerActions += '<button type="button" class="btn-primary" data-project-action="save" data-project-id="' +
        esc(obra.id) + '">Salvar</button>' + savedLabel;
    }
    if (remoteProjectUi.view === 'arquivados' && pode('restaurar')) {
      footerActions += '<button type="button" class="btn-secondary" data-project-action="restore" data-project-id="' +
        esc(obra.id) + '">Restaurar</button>';
    }
    if (remoteProjectUi.view === 'ativos' && pode('arquivar')) {
      footerActions += '<button type="button" class="btn-tertiary" data-project-action="archive" data-project-id="' +
        esc(obra.id) + '">Arquivar</button>';
    }
    return '<div class="project-expand">' + actions +
      '<h3 class="project-group-title">Identificação</h3>' +
      '<div class="project-form-grid">' + renderFields(identityFields) + '</div>' +
      '<h3 class="project-group-title">Prazos e status</h3>' +
      '<div class="project-form-grid">' + renderFields(scheduleFields) + status + '</div>' +
      '<div class="project-expand-actions">' + footerActions + '</div></div>';
  }

  function renderProjects() {
    if (!projectsContent) return;
    var viewArchived = remoteProjectUi.view === 'arquivados';
    var filtered = filtrarObras(remoteProjectUi.obras, remoteProjectUi.search);
    filtered = ordenarObras(filtered, remoteProjectUi.sort);
    var statusClasses = {
      ativa: 'status-ativa',
      pausada: 'status-pausada',
      concluida: 'status-concluida',
      arquivada: 'status-arquivada'
    };
    var cards = filtered.map(function (obra) {
      var expanded = remoteProjectUi.expandedId === obra.id;
      return '<article class="project-card' + (viewArchived ? ' project-status-archived' : '') + '">' +
        '<div class="project-card-head"><div class="project-card-title">' +
        '<h2>' + esc(obra.projeto || 'Projeto sem nome') + '</h2>' +
        '<span class="project-status-badge ' + (statusClasses[obra.status] || 'status-arquivada') + '">' +
        esc(obra.status || 'ativa') + '</span>' +
        '<p>Obra: ' + esc(obra.obra || 'não informada') +
        ' · Cliente: ' + esc(obra.cliente || 'não informado') + '</p>' +
        '<p>Contrato: ' + esc(obra.contrato_numero || 'não informado') + '</p>' +
        '<div class="project-meta"><span>Relatório: ' + formatProjectDate(obra.data_relatorio) +
        '</span><span>Atualizado: ' + formatProjectDate(obra.atualizado_em) +
        '</span></div></div><div class="project-card-actions">' +
        '<button type="button" class="btn-primary" data-project-action="open" data-project-id="' +
        esc(obra.id) + '">Abrir</button>' +
        (expanded
          ? '<button type="button" class="btn-secondary" data-project-action="toggle" data-project-id="' + esc(obra.id) + '">Fechar</button>'
          : '<button type="button" class="btn-secondary" data-project-action="toggle" data-project-id="' + esc(obra.id) + '">Detalhes</button>') +
        '</div></div>' + (expanded ? renderProjectFicha(obra) : '') + '</article>';
    }).join('');
    if (remoteProjectUi.loading) {
      cards = '<div class="projects-empty" role="status">Carregando projetos…</div>';
    } else if (remoteProjectUi.loadError) {
      cards = '<div class="projects-empty"><p class="error">' + esc(remoteProjectUi.loadError) + '</p>' +
        '<button type="button" class="btn-secondary" data-project-action="retry">Tentar de novo</button></div>';
    } else if (!cards) {
      cards = '<div class="projects-empty"><p>' +
        (viewArchived ? 'Nenhum projeto arquivado' : 'Nenhum projeto ativo ainda') +
        '</p>' + (!viewArchived && pode('criar-obra')
          ? '<button type="button" class="btn-primary" data-project-action="new">Criar o primeiro projeto</button>'
          : '') + '</div>';
    }
    var novoButton = pode('criar-obra')
      ? '<button type="button" class="btn-primary" data-project-action="new">Novo Projeto</button>'
      : '';
    var resultCount = remoteProjectUi.search.trim()
      ? '<p class="project-result-count" role="status">' + filtered.length + ' resultados</p>'
      : '';
    var notice = remoteProjectUi.notice
      ? '<p class="project-notice" role="status">' + esc(remoteProjectUi.notice.message) +
        '<button type="button" class="btn-secondary" data-project-action="undo">Desfazer</button></p>'
      : '';
    var title = viewArchived
      ? 'Projetos Arquivados · ' + remoteProjectUi.obras.length
      : 'Projetos · ' + remoteProjectUi.obras.length + ' ativos';
    projectsContent.innerHTML =
      '<div class="projects-head"><h1>' + title + '</h1>' +
      '<div class="projects-actions">' +
      (viewArchived
        ? '<button type="button" class="btn-secondary" data-project-action="active-view">← Projetos</button>'
        : '<button type="button" class="btn-secondary" data-project-action="archived-view">Projetos Arquivados</button>') +
      novoButton + '</div></div>' +
      '<p class="error" data-project-error hidden></p>' +
      notice +
      '<div class="projects-toolbar">' +
      '<input type="search" data-project-search placeholder="Buscar por projeto, obra ou contrato" value="' +
      esc(remoteProjectUi.search) + '">' +
      '<select data-project-sort aria-label="Ordenação">' +
      '<option value="atualizado"' + (remoteProjectUi.sort === 'atualizado' ? ' selected' : '') +
      '>Atualização (mais recente)</option>' +
      '<option value="nome"' + (remoteProjectUi.sort === 'nome' ? ' selected' : '') +
      '>Nome do projeto</option></select></div>' +
      resultCount + '<div class="project-list">' + cards + '</div>';
  }

  function carregarObras() {
    if (!supabase) return;
    setProjectsError('');
    remoteProjectUi.loading = true;
    remoteProjectUi.loadError = '';
    renderProjects();
    var promise;
    if (remoteProjectUi.view === 'arquivados') {
      promise = supabase.listarObras('arquivada');
    } else {
      promise = Promise.all([
        supabase.listarObras('ativa'),
        supabase.listarObras('pausada'),
        supabase.listarObras('concluida')
      ]).then(function (grupos) { return grupos[0].concat(grupos[1], grupos[2]); });
    }
    promise.then(function (obras) {
      remoteProjectUi.loading = false;
      remoteProjectUi.obras = obrasAtivas(obras);
      if (remoteProjectUi.view === 'arquivados') {
        remoteProjectUi.obras = Array.isArray(obras)
          ? obras.filter(function (obra) { return obra.status === 'arquivada'; })
          : [];
      }
      renderProjects();
      if (typeof sessionStorage !== 'undefined') {
        try {
          var context = JSON.parse(sessionStorage.getItem('czz-gestao:obra-remota-contexto') || 'null');
          if (context && context.obra_id && !state.model) {
            var obraContexto = remoteProjectUi.obras.filter(function (obra) {
              return obra.id === context.obra_id;
            })[0];
            if (obraContexto) abrirProjetoRemoto(obraContexto);
          }
        } catch (err) { /* mantém a Tela 02 sem contexto restaurado */ }
      }
    }).catch(function (err) {
      remoteProjectUi.loading = false;
      remoteProjectUi.loadError = err && err.message
        ? err.message
        : 'Não foi possível carregar os projetos.';
      renderProjects();
    });
  }

  function mostrarTelaProjetos() {
    if (!supabase) return;
    remoteProjectUi.view = 'ativos';
    remoteProjectUi.expandedId = null;
    if (projectsScreen) projectsScreen.hidden = false;
    if (importScreen) importScreen.hidden = true;
    if (appScreen) appScreen.hidden = true;
    var remoteBack = el('remote-back-row');
    var remoteBackApp = el('remote-project-toolbar-context');
    if (remoteBack) remoteBack.hidden = true;
    if (remoteBackApp) remoteBackApp.hidden = true;
    carregarObras();
  }
  if (typeof window !== 'undefined') window.mostrarTelaProjetos = mostrarTelaProjetos;

  function readNewProjectForm() {
    return {
      projeto: String(el('np-projeto') ? el('np-projeto').value : '').trim(),
      contratoNumero: String(el('np-contrato') ? el('np-contrato').value : '').trim(),
      obra: String(el('np-obra') ? el('np-obra').value : '').trim(),
      inicioObra: String(el('np-inicio') ? el('np-inicio').value : '').trim(),
      terminoObra: String(el('np-termino') ? el('np-termino').value : '').trim(),
      dataRelatorio: String(el('np-data') ? el('np-data').value : '').trim(),
      cliente: String(el('np-cliente') ? el('np-cliente').value : '').trim()
    };
  }

  function renderNovoProjeto() {
    var fields = [
      ['np-projeto', 'PROJETO', 'text', ''],
      ['np-contrato', 'CONTRATO Nº', 'text', ''],
      ['np-obra', 'OBRA', 'text', ''],
      ['np-cliente', 'CLIENTE', 'text', ''],
      ['np-inicio', 'INÍCIO', 'date', ''],
      ['np-termino', 'TÉRMINO', 'date', ''],
      ['np-data', 'DATA DO RELATÓRIO', 'date', '']
    ];
    projectsContent.innerHTML =
      '<div class="projects-head"><h1>Novo Projeto</h1>' +
      '<button type="button" class="btn-secondary" data-project-action="active-view">← Projetos</button></div>' +
      '<p class="error" data-project-error hidden></p>' +
      '<div class="pj-form"><div class="project-form-grid">' +
      fields.map(function (field) {
        return '<label for="' + field[0] + '">' + field[1] +
          '<input type="' + field[2] + '" id="' + field[0] + '" value="' + field[3] + '"></label>';
      }).join('') + '</div>' +
      '<div class="project-expand-actions">' +
      '<button type="button" class="btn-primary" data-project-action="create">Salvar</button>' +
      '<button type="button" class="btn-secondary" data-project-action="import-new">Importar cronograma/planilha</button>' +
      '</div></div>';
  }

  function formatSyncTime(date) {
    var d = date || new Date();
    return String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0');
  }

  function renderSyncStatus() {
    var pending = syncUi.pending;
    var text = pending > 0
      ? (typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'Offline — sincroniza ao reconectar · ' + pending +
          (pending === 1 ? ' registro aguardando' : ' registros aguardando')
        : syncUi.mode === 'syncing'
          ? 'Sincronizando…'
          : pending + (pending === 1 ? ' registro aguardando' : ' registros aguardando'))
      : syncUi.mode === 'syncing'
        ? 'Sincronizando…'
        : 'Sincronizado às ' + formatSyncTime(syncUi.syncedAt || new Date());
    ['import', 'app'].forEach(function (where) {
      var span = el('remote-sync-' + where);
      if (!span) return;
      span.textContent = text;
      span.className = 'remote-sync ' +
        (pending > 0 ? 'sync-offline' : syncUi.mode === 'syncing' ? 'sync-pending' : 'sync-online');
    });
    var retry = el('remote-sync-retry');
    if (retry) retry.hidden = !syncUi.error;
  }

  function syncErrorMessage(err) {
    if (!err) return 'Falha no sincronismo.';
    if (err.status === 403) return 'Acesso negado pelo servidor (RLS).';
    if (err.status === 401) return 'Sua sessão expirou. Entre novamente.';
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'Sem conexão. O registro permanece pendente.';
    }
    return err.message ? err.message : 'Falha de rede ao sincronizar.';
  }

  function obterObraIdRemota() {
    if (!state.projectKey || state.projectKey.indexOf('remoto:') !== 0) return null;
    return state.projectKey.slice('remoto:'.length);
  }

  function syncQueueStatus(obraId) {
    syncUi.pending = syncQueueNow(obraId).length;
    renderSyncStatus();
  }

  function registrarSobreposicao(obraId, item) {
    if (typeof localStorage === 'undefined') return;
    var key = syncWarningsKey(obraId);
    var warnings = [];
    try { warnings = JSON.parse(localStorage.getItem(key) || '[]'); } catch (err) { warnings = []; }
    warnings.push({
      nome: syncNomeRegistro(item),
      vencedor: (item.payload && item.payload.editado_por) || 'Outro usuário',
      quando: item.atualizado_em || new Date().toISOString()
    });
    localStorage.setItem(key, JSON.stringify(warnings));
  }

  function mostrarSobreposicoes(obraId) {
    if (typeof localStorage === 'undefined') return;
    var key = syncWarningsKey(obraId);
    var warnings = [];
    try { warnings = JSON.parse(localStorage.getItem(key) || '[]'); } catch (err) { warnings = []; }
    if (!warnings.length) return;
    var box = el('remote-sync-warning');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = warnings.map(function (warning, index) {
      var when = String(warning.quando || '').replace('T', ' ').slice(0, 16);
      return '<p><strong>' + esc(warning.nome) + '</strong><br>' +
        'A edição anterior foi substituída por ' + esc(warning.vencedor) +
        ' em ' + esc(when) + '.</p>' +
        '<button type="button" class="btn-secondary" data-sync-dismiss="' +
        index + '">Marcar como conferido</button>';
    }).join('');
  }

  function flushSyncQueue() {
    var obraId = obterObraIdRemota();
    if (!obraId || !supabase) return Promise.resolve(false);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      syncUi.mode = 'offline';
      syncQueueStatus(obraId);
      return Promise.resolve(false);
    }
    var queue = syncQueueNow(obraId);
    syncUi.pending = queue.length;
    if (!queue.length) {
      syncUi.mode = 'synced';
      syncUi.syncedAt = new Date();
      syncUi.error = '';
      renderSyncStatus();
      return Promise.resolve(true);
    }
    syncUi.mode = 'syncing';
    renderSyncStatus();
    var chain = Promise.resolve();
    queue.forEach(function (item) {
      chain = chain.then(function () {
        if (item.tabela === 'excluir') {
          return supabase.excluirRegistro(item.payload.tabela, item.chave);
        }
        return supabase.upsertRegistro(item.tabela, item.payload);
      });
    });
    return chain.then(function () {
      saveSyncQueue(obraId, []);
      syncUi.mode = 'synced';
      syncUi.pending = 0;
      syncUi.syncedAt = new Date();
      syncUi.error = '';
      renderSyncStatus();
      return supabase.baixarObraCompleta(obraId).then(function (remote) {
        state.entries = syncEstadoObra(obraId, remote);
        render();
        return true;
      });
    }).catch(function (err) {
      syncUi.mode = 'offline';
      syncUi.error = syncErrorMessage(err);
      syncQueueStatus(obraId);
      var box = el('remote-sync-error');
      if (box) {
        box.textContent = syncUi.error + ' Os registros continuam pendentes.';
        box.hidden = false;
      }
      return false;
    });
  }

  function agendarSyncRegistro(tabela, payload, chave, delay) {
    var obraId = obterObraIdRemota();
    if (!obraId || !supabase) return;
    marcarSyncPendente(obraId, tabela, payload, chave);
    syncQueueStatus(obraId);
    var timerKey = tabela + ':' + JSON.stringify(chave || {});
    if (syncTimers[timerKey]) clearTimeout(syncTimers[timerKey]);
    syncTimers[timerKey] = setTimeout(function () {
      flushSyncQueue();
    }, delay === undefined ? 600 : delay);
  }

  function syncRegistroAlterado(tipo, id) {
    var obraId = obterObraIdRemota();
    if (!obraId || !supabase || !state.entries) return;
    var usuario = window.USUARIO_ATUAL || USUARIO_ATUAL;
    var editadoPor = usuario && usuario.usuario_id ? usuario.usuario_id : null;
    var at = new Date().toISOString();
    if (tipo === 'semana') {
      var semana = state.entries.weeks[id] || getWeek(state.entries, id);
      agendarSyncRegistro('obra_semanas', {
        obra_id: obraId, semana: id, dados: semana,
        consolidada: !!semana.consolidada, editado_por: editadoPor,
        atualizado_em: at
      }, { obra_id: obraId, semana: id });
    } else if (tipo === 'dia') {
      var dia = state.entries.dias[id] || getDia(state.entries, id);
      agendarSyncRegistro('obra_dias', {
        obra_id: obraId, data: id, dados: dia,
        fechado: !!dia.fechado,
        fechado_por: dia.fechado ? editadoPor : null,
        fechado_em: dia.fechado ? at : null,
        editado_por: editadoPor, atualizado_em: at
      }, { obra_id: obraId, data: id });
    } else if (tipo === 'obra_registros') {
      var dados = {
        projeto: state.entries.projeto, okrs: state.entries.okrs,
        meta: state.entries.meta, economico: state.entries.economico,
        rev: state.entries.rev, reprog: state.entries.reprog,
        desvios: state.entries.desvios, riscos: state.entries.riscos,
        marcosTendencia: state.entries.marcosTendencia,
        recursos: state.entries.recursos, fotos: state.entries.fotos,
        baselines: state.entries.baselines,
        baselineVigenteId: state.entries.baselineVigenteId
      };
      agendarSyncRegistro('obra_registros', {
        obra_id: obraId, dados: dados,
        editado_por: editadoPor, atualizado_em: at
      }, { obra_id: obraId });
    }
  }

  function renderNoSchedulePanel() {
    if (state.model) {
      recompute();
      return;
    }
    var view = el('view-onepage');
    if (view) {
      view.innerHTML =
        '<div class="remote-empty-panel" role="status">' +
        '<h2>One Page</h2>' +
        '<p>Este projeto ainda não possui cronograma carregado nesta sessão.</p>' +
        '<p class="muted">Curva S e previsto × realizado ficam indisponíveis até a importação.</p>' +
        '<button type="button" class="btn-primary" data-action="remote-import-empty">Importar cronograma</button>' +
        '</div>';
    }
  }

  function renderRemoteProjectData() {
    var section = el('remote-project-data');
    if (!section || !remoteProjectUi.openedObra) return;
    var obra = remoteProjectUi.openedObra;
    var pj = state.entries ? normalizeProjeto(state.entries.projeto) : obraParaProjetoLocal(obra);
    var responsavel = state.entries && state.entries.meta
      ? String(state.entries.meta.responsavel || '') : '';
    if (!pode('editar-obra')) section.innerHTML =
      '<h2>Dados do projeto</h2><p class="muted">Seu perfil permite visualizar esta obra, mas não editar os dados.</p>';
    else section.innerHTML =
      '<h2>Dados do projeto</h2><div class="project-form-grid">' +
      '<label>PROJETO<input type="text" data-remote-project-field="projeto" value="' + esc(pj.projeto) + '"></label>' +
      '<label>CONTRATO Nº<input type="text" data-remote-project-field="contrato_numero" value="' + esc(pj.contratoNumero) + '"></label>' +
      '<label>OBRA<input type="text" data-remote-project-field="obra" value="' + esc(pj.obra) + '"></label>' +
      '<label>CLIENTE<input type="text" data-remote-project-field="cliente" value="' + esc(obra.cliente || '') + '"></label>' +
      '<label>INÍCIO DA OBRA<input type="date" data-remote-project-field="inicio_obra" value="' + esc(pj.inicioObra) + '"></label>' +
      '<label>TÉRMINO DA OBRA<input type="date" data-remote-project-field="termino_obra" value="' + esc(pj.terminoObra) + '"></label>' +
      '<label>DATA DO RELATÓRIO<input type="date" data-remote-project-field="data_relatorio" value="' + esc(pj.dataRelatorio) + '"></label>' +
      '<label>RESPONSÁVEL<input type="text" data-remote-project-field="responsavel" value="' + esc(responsavel) + '"></label>' +
      '<label>STATUS<select data-remote-project-field="status">' +
      ['ativa', 'pausada', 'concluida'].map(function (valor) {
        return '<option value="' + valor + '"' +
          (String(obra.status || 'ativa') === valor ? ' selected' : '') + '>' +
          valor.charAt(0).toUpperCase() + valor.slice(1) + '</option>';
      }).join('') + '</select></label></div>' +
      '<div class="project-expand-actions"><button type="button" class="btn-primary" data-action="remote-save-project">Salvar dados</button></div>';
  }

  function startRemoteImport() {
    if (!pode('importar-cronograma')) return;
    appScreen.hidden = true;
    importScreen.hidden = false;
    showError('');
    showStep(2);
  }

  function abrirProjetoRemoto(obra) {
    var projeto = obraParaProjetoLocal(obra);
    projeto.cliente = obra.cliente || '';
    state.projectKey = 'remoto:' + obra.id;
    state.projetoForm = projeto;
    state.editingProjeto = false;
    state.entries = loadEntries(state.projectKey);
    state.entries.projeto = normalizeProjeto(projeto);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('czz-gestao:obra-remota-contexto',
        JSON.stringify({ obra_id: obra.id }));
    }
    remoteProjectUi.openedProjectName = obra.obra || obra.projeto || 'Projeto sem nome';
    remoteProjectUi.openedObra = obra;
    el('remote-context-import').textContent = remoteProjectUi.openedProjectName;
    el('remote-context-app').textContent = remoteProjectUi.openedProjectName;
    projectsScreen.hidden = true;
    importScreen.hidden = true;
    appScreen.hidden = false;
    state.tab = 'onepage';
    var remoteBack = el('remote-back-row');
    var remoteBackApp = el('remote-project-toolbar-context');
    if (remoteBack) remoteBack.hidden = true;
    if (remoteBackApp) remoteBackApp.hidden = false;
    renderRemoteProjectData();
    renderNoSchedulePanel();
    syncUi.mode = 'syncing';
    syncUi.error = '';
    renderSyncStatus();
    if (supabase) {
      var obraId = obra.id;
      syncQueueStatus(obraId);
      supabase.baixarObraCompleta(obraId).then(function (remote) {
        state.entries = syncEstadoObra(obraId, remote);
        state.entries.projeto = normalizeProjeto(projeto);
        saveEntries(state.projectKey, state.entries);
        syncUi.mode = 'synced';
        syncUi.syncedAt = new Date();
        renderSyncStatus();
        mostrarSobreposicoes(obraId);
        flushSyncQueue();
      }).catch(function (err) {
        syncUi.mode = 'offline';
        syncUi.error = syncErrorMessage(err);
        syncQueueStatus(obraId);
        var box = el('remote-sync-error');
        if (box) {
          box.textContent = syncUi.error + ' Os dados em cache continuam disponíveis.';
          box.hidden = false;
        }
      });
    }
  }

  if (projectsContent) {
    projectsContent.addEventListener('click', function (ev) {
      var button = ev.target.closest ? ev.target.closest('[data-project-action]') : null;
      if (!button) return;
      var action = button.getAttribute('data-project-action');
      var id = button.getAttribute('data-project-id');
      if (action === 'retry') {
        carregarObras();
        return;
      }
      if (action === 'undo' && remoteProjectUi.notice) {
        var undo = remoteProjectUi.notice;
        supabase.atualizarObra(undo.id, { status: undo.status }).then(function () {
          remoteProjectUi.notice = null;
          carregarObras();
        }).catch(function (err) {
          setProjectsError(err && err.message ? err.message : 'Não foi possível desfazer a alteração.');
        });
        return;
      }
      if (action === 'new') {
        renderNovoProjeto();
        return;
      }
      if (action === 'active-view') {
        mostrarTelaProjetos();
        return;
      }
      if (action === 'archived-view') {
        remoteProjectUi.view = 'arquivados';
        remoteProjectUi.expandedId = null;
        carregarObras();
        return;
      }
      if (action === 'toggle') {
        remoteProjectUi.expandedId = remoteProjectUi.expandedId === id ? null : id;
        renderProjects();
        return;
      }
      if (action === 'open') {
        var obraToOpen = remoteProjectUi.obras.filter(function (obra) { return obra.id === id; })[0];
        if (obraToOpen) abrirProjetoRemoto(obraToOpen);
        return;
      }
      if (action === 'import-new') {
        state.projetoForm = normalizeProjeto(readNewProjectForm());
        el('file-input').click();
        return;
      }
      if (action === 'create') {
        if (!pode('criar-obra')) return;
        var novo = readNewProjectForm();
        if (!String(novo.projeto || '').trim()) {
          setProjectsError('Informe o campo principal PROJETO para salvar.');
          return;
        }
        var payload = projetoLocalParaObra(normalizeProjeto(novo), 'ativa');
        payload.cliente = novo.cliente;
        setProjectsError('');
        supabase.criarObra(payload).then(function () {
          mostrarTelaProjetos();
        }).catch(function (err) {
          setProjectsError(err && err.message ? err.message : 'Não foi possível criar o projeto.');
        });
        return;
      }
      if (action === 'save') {
        if (!pode('editar-obra')) return;
        var projeto = {
          projeto: String(projectsContent.querySelector('[data-projeto-ficha="projeto"]').value || '').trim(),
          contratoNumero: String(projectsContent.querySelector('[data-projeto-ficha="contrato_numero"]').value || '').trim(),
          obra: String(projectsContent.querySelector('[data-projeto-ficha="obra"]').value || '').trim(),
          inicioObra: String(projectsContent.querySelector('[data-projeto-ficha="inicio_obra"]').value || '').trim(),
          terminoObra: String(projectsContent.querySelector('[data-projeto-ficha="termino_obra"]').value || '').trim(),
          dataRelatorio: String(projectsContent.querySelector('[data-projeto-ficha="data_relatorio"]').value || '').trim()
        };
        var campos = projetoDbPayload(projeto);
        setProjectsError('');
        supabase.atualizarObra(id, campos).then(function () {
          var now = new Date();
          remoteProjectUi.lastSaved = {
            id: id,
            time: String(now.getHours()).padStart(2, '0') + ':' +
              String(now.getMinutes()).padStart(2, '0')
          };
          carregarObras();
        }).catch(function (err) {
          setProjectsError(err && err.message ? err.message : 'Não foi possível salvar o projeto.');
        });
        return;
      }
      if (action === 'archive') {
        if (!pode('arquivar')) return;
        var archived = remoteProjectUi.obras.filter(function (obra) { return obra.id === id; })[0];
        if (!archived) return;
        supabase.atualizarObra(id, { status: 'arquivada' }).then(function () {
          remoteProjectUi.expandedId = null;
          remoteProjectUi.notice = {
            message: 'Projeto arquivado.',
            id: id,
            status: archived.status || 'ativa'
          };
          carregarObras();
        }).catch(function (err) {
          setProjectsError(err && err.message ? err.message : 'Não foi possível arquivar o projeto.');
        });
        return;
      }
      if (action === 'restore') {
        if (!pode('restaurar')) return;
        supabase.atualizarObra(id, { status: 'ativa' }).then(function () {
          remoteProjectUi.expandedId = null;
          remoteProjectUi.notice = {
            message: 'Projeto restaurado.',
            id: id,
            status: 'arquivada'
          };
          carregarObras();
        }).catch(function (err) {
          setProjectsError(err && err.message ? err.message : 'Não foi possível restaurar o projeto.');
        });
      }
    });
    projectsContent.addEventListener('input', function (ev) {
      if (ev.target.getAttribute('data-project-search') !== null) {
        remoteProjectUi.search = ev.target.value;
        renderProjects();
        ev.target.focus();
      }
    });
    projectsContent.addEventListener('change', function (ev) {
      if (ev.target.getAttribute('data-project-sort') !== null) {
        remoteProjectUi.sort = ev.target.value;
        renderProjects();
      }
    });
  }

  var importScreen = el('import-screen');
  var appScreen = el('app-screen');
  var errorBox = el('import-error');

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = !msg;
  }
  var remoteBackImport = el('btn-back-projects-import');
  var remoteBackApp = el('btn-back-projects');
  if (remoteBackImport) {
    remoteBackImport.addEventListener('click', mostrarTelaProjetos);
  }
  if (remoteBackApp) {
    remoteBackApp.addEventListener('click', mostrarTelaProjetos);
  }
  var syncRetry = el('remote-sync-retry');
  if (syncRetry) {
    syncRetry.addEventListener('click', function () { flushSyncQueue(); });
  }
  var remoteEdit = el('remote-edit-project');
  if (remoteEdit) {
    remoteEdit.addEventListener('click', function () {
      var section = el('remote-project-data');
      if (!section) return;
      section.hidden = !section.hidden;
    });
  }
  var remoteImport = el('remote-import-cronograma');
  if (remoteImport) remoteImport.addEventListener('click', startRemoteImport);
  if (typeof window !== 'undefined') {
    window.addEventListener('online', function () { flushSyncQueue(); });
    window.addEventListener('offline', function () {
      var obraId = obterObraIdRemota();
      if (obraId) syncQueueStatus(obraId);
    });
  }
  function toInputDate(d) {
    if (!d) return '';
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') +
      '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function fromInputDate(v) {
    if (!v) return null;
    var p = v.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function saveAndRender(tipo, id) {
    if (state.entries) saveEntries(state.projectKey, state.entries);
    if (obterObraIdRemota()) {
      if (tipo === 'dia') syncRegistroAlterado('dia', id);
      else if (tipo === 'semana') syncRegistroAlterado('semana', id);
      else if (tipo === 'item') syncRegistroAlterado('obra_registros');
      else syncRegistroAlterado('obra_registros');
    }
    render();
  }
  function currentWeek() {
    return getWeek(state.entries, weekKeyOf(state.statusDate));
  }

  /* -------- Etapa 1 (Dados do projeto) × Etapa 2 (importação) -------- */
  function fillForm() {
    el('step-projeto').innerHTML =
      renderProjectForm(state.projetoForm, state.editingProjeto,
        state.entries && state.editingProjeto ? state.entries.okrs : []);
  }
  function showStep(n) {
    el('step-projeto').hidden = n !== 1;
    el('step-import').hidden = n !== 2;
    if (n === 1) fillForm();
  }
  function readForm() {
    var p = emptyProjeto();
    PROJETO_FIELDS.forEach(function (f) {
      var input = el('pj-' + f.key);
      p[f.key] = input ? String(input.value || '').trim() : '';
    });
    return p;
  }
  function onContinue() {
    state.projetoForm = readForm();
    if (state.editingProjeto && state.model && state.entries) {
      // Edição posterior (botão "Dados do projeto"): salva nos lançamentos
      // e reaplica a precedência das datas sobre a barra superior.
      state.entries.projeto = normalizeProjeto(state.projetoForm);
      state.entries.okrs = normalizeOkrGoals(
        Array.prototype.map.call(el('step-projeto').querySelectorAll('[data-okr-metric]'),
          function (select, i) {
            var targets = el('step-projeto').querySelectorAll('[data-okr-target]');
            return { metric: select.value, target: targets[i] ? targets[i].value : '' };
          }));
      var pj = state.entries.projeto;
      if (pj.terminoObra && isoToDate(pj.terminoObra)) {
        state.contractualDate = isoToDate(pj.terminoObra);
        el('contractual-date').value = pj.terminoObra;
      }
      if (pj.dataRelatorio && isoToDate(pj.dataRelatorio)) {
        state.statusDate = isoToDate(pj.dataRelatorio);
        el('status-date').value = pj.dataRelatorio;
        state.diarioDia = dateToISO(state.statusDate);
      }
      saveEntries(state.projectKey, state.entries);
      state.editingProjeto = false;
      importScreen.hidden = true;
      appScreen.hidden = false;
      recompute();
      return;
    }
    saveProjetoDraft(state.projetoForm);
    showStep(2);
  }
  importScreen.addEventListener('click', function (ev) {
    var id = ev.target && ev.target.id;
    if (id === 'btn-continue') onContinue();
    else if (id === 'btn-back') showStep(1);
  });

  function recompute() {
    state.metrics = computeMetrics(state.model, {
      statusDate: state.statusDate,
      contractualDate: state.contractualDate
    });
    render();
  }
  function render() {
    if (!state.model) return;
    var vop = el('view-onepage');
    var ed = (vop && typeof vop.querySelector === 'function')
      ? vop.querySelector('.op-editor') : null;
    if (ed) state.editorOpen = ed.open;
    TABS.forEach(function (t) {
      el('tab-' + t).classList.toggle('active', state.tab === t);
      el('view-' + t).hidden = state.tab !== t;
    });
    var m = state.model, mt = state.metrics, e = state.entries;
    if (e && !checkEntriesSizeWarning(e).warn) {
      var wbAuto = el('foto-size-warning');
      if (wbAuto) wbAuto.hidden = true;
    }
    if (state.tab === 'onepage') {
      el('view-onepage').innerHTML = renderOnePage(m, mt, e);
      var ed2 = (vop && typeof vop.querySelector === 'function')
        ? vop.querySelector('.op-editor') : null;
      if (ed2 && state.editorOpen) ed2.open = true;
    } else if (state.tab === 'diario') {
      el('view-diario').innerHTML = renderDiarioTab(m, mt, e, state.diarioDia);
    } else if (state.tab === 'painel') {
      el('view-painel').innerHTML = renderPanel(m, mt);
      Array.prototype.forEach.call(
        el('view-painel').querySelectorAll('[data-status-filter]'),
        function (btn) {
          btn.addEventListener('click', function () {
            state.view.statusFilter = btn.getAttribute('data-status-filter');
            el('filter-status').value = state.view.statusFilter;
            state.tab = 'cronograma';
            render();
          });
        });
    } else if (state.tab === 'curvas') {
      el('view-curvas').innerHTML = renderCurveTab(m, mt, e);
    } else if (state.tab === 'desvios') {
      el('view-desvios').innerHTML = renderDeviationTab(m, mt, e, state.devFilter);
      var df = el('dev-filter');
      if (df) df.addEventListener('change', function () {
        state.devFilter = df.value; render();
      });
    } else if (state.tab === 'pendencias') {
      el('view-pendencias').innerHTML = renderPendenciasTab(m, mt, e);
    } else if (state.tab === 'histogramas') {
      el('view-histogramas').innerHTML = renderHistogramaTab(m, mt, e);
    } else if (state.tab === 'quinzenal') {
      el('view-quinzenal').innerHTML = renderQuinzenalTab(m, mt, e, state.view);
      Array.prototype.forEach.call(
        el('view-quinzenal').querySelectorAll('[data-qtoggle]'),
        function (btn) {
          btn.addEventListener('click', function () {
            var uid = btn.getAttribute('data-qtoggle');
            if (state.view.qCollapsed.has(uid)) state.view.qCollapsed.delete(uid);
            else state.view.qCollapsed.add(uid);
            render();
          });
        });
    } else {
      el('schedule-table').innerHTML = renderBaselineManager(e) +
        renderScheduleTable(m, mt, state.view);
      el('activity-detail').innerHTML = state.detailUid
        ? renderActivityDetail(m, mt, state.detailUid) : '';
      Array.prototype.forEach.call(
        el('schedule-table').querySelectorAll('[data-toggle]'),
        function (btn) {
          btn.addEventListener('click', function (ev) {
            ev.stopPropagation();
            var uid = btn.getAttribute('data-toggle');
            if (state.view.collapsed.has(uid)) state.view.collapsed.delete(uid);
            else state.view.collapsed.add(uid);
            render();
          });
        });
      Array.prototype.forEach.call(
        el('schedule-table').querySelectorAll('tbody tr[data-uid]'),
        function (row) {
          row.addEventListener('click', function () {
            state.detailUid = row.getAttribute('data-uid');
            render();
          });
        });
    }
  }

  /* -------- Lançamentos (Fase B): delegação de eventos -------- */
  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
    cur[parts[parts.length - 1]] = value;
  }
  appScreen.addEventListener('change', function (ev) {
    var t = ev.target;
    if (!state.entries || !t.getAttribute) return;
    var wk = currentWeek();
    var bind = t.getAttribute('data-bind');
    if (bind) {
      var val = t.value;
      if (bind.indexOf('economico.') === 0) val = val === '' ? null : parseFloat(val);
      setPath(state.entries, bind, val);
      return saveAndRender('obra_registros');
    }
    var wbind = t.getAttribute('data-week-bind');
    if (wbind) {
      if (wbind === 'pontos-text') {
        wk.pontos = t.value.split('\n').map(function (s) { return s.trim(); })
          .filter(function (s) { return s; });
      } else {
        wk[wbind] = t.value;
      }
      return saveAndRender('semana', weekKeyOf(state.statusDate));
    }
    var field = t.getAttribute('data-field');
    if (field) {
      var parts = field.split('.');
      var item = state.entries[parts[0]][+t.getAttribute('data-idx')];
      if (item) item[parts[1]] = t.value;
      return saveAndRender();
    }
    var ff = t.getAttribute('data-func-field');
    if (ff) {
      var fn = wk.efetivo[t.getAttribute('data-cat')].funcoes[+t.getAttribute('data-idx')];
      if (fn) fn[ff] = t.value;
      return saveAndRender('semana', weekKeyOf(state.statusDate));
    }
    var clima = t.getAttribute('data-clima');
    if (clima) {
      setClimaDia(wk, clima, { mm: t.value });
      return saveAndRender('dia', clima);
    }
    var dclima = t.getAttribute('data-dia-clima');
    if (dclima) {
      // Condição/praticável do dia: MESMO objeto de clima da semana
      // (fonte única — o mm é o data-clima acima)
      var dcp = {}; dcp[dclima] = t.value;
      setClimaDia(wk, t.getAttribute('data-dia'), dcp);
      return saveAndRender('dia', t.getAttribute('data-dia'));
    }
    var defc = t.getAttribute('data-dia-ef-cat');
    if (defc) {
      var diaEf = getDia(state.entries, t.getAttribute('data-dia'));
      if (!diaEf.efetivo[defc]) diaEf.efetivo[defc] = {};
      var cellEf = diaEf.efetivo[defc][t.getAttribute('data-dia-ef-nome')];
      if (!cellEf) cellEf = diaEf.efetivo[defc][t.getAttribute('data-dia-ef-nome')] = { p: '', r: '' };
      cellEf[t.getAttribute('data-dia-ef-field')] = t.value;
      return saveAndRender('dia', t.getAttribute('data-dia'));
    }
    var dfield = t.getAttribute('data-dia-field');
    if (dfield) {
      var diaF = getDia(state.entries, t.getAttribute('data-dia'));
      var listF = diaF[t.getAttribute('data-dia-list')];
      var itemDia = listF ? listF[+t.getAttribute('data-idx')] : null;
      if (itemDia) itemDia[dfield] = (t.type === 'checkbox') ? t.checked : t.value;
      return saveAndRender('dia', t.getAttribute('data-dia'));
    }
    var rt = t.getAttribute('data-res-total');
    if (rt) {
      // Recursos da semana: editar o total grava na grade de histogramas
      // da semana (fonte única — linha de ajuste), nunca numa cópia do bloco
      var rtp = rt.split('.');
      setEfetivoTotal(wk, rtp[0], rtp[1], t.value);
      return saveAndRender('semana', weekKeyOf(state.statusDate));
    }
    var mf = t.getAttribute('data-manual-field');
    if (mf) {
      var mi = state.entries.progManual[+t.getAttribute('data-idx')];
      if (mi) mi[mf] = t.value;
      return saveAndRender('obra_registros');
    }
    var df = t.getAttribute('data-disc-field');
    if (df) {
      var dr = wk.resumoDisc[+t.getAttribute('data-idx')];
      if (dr) dr[df] = t.value;
      return saveAndRender('semana', weekKeyOf(state.statusDate));
    }
    var rp = t.getAttribute('data-reprog-point');
    if (rp) { state.entries.reprog.points[rp] = t.value; return saveAndRender(); }
    var dc = t.getAttribute('data-desvio-causa');
    if (dc) {
      var dz = state.entries.desvios[dc] || (state.entries.desvios[dc] = {});
      dz.causa = t.value; return saveAndRender();
    }
    var dobs = t.getAttribute('data-desvio-obs');
    if (dobs) {
      var dz2 = state.entries.desvios[dobs] || (state.entries.desvios[dobs] = {});
      dz2.obs = t.value; return saveAndRender();
    }
    var risco = t.getAttribute('data-risco');
    if (risco) { state.entries.riscos[risco] = t.value; return saveAndRender(); }
    var mt2 = t.getAttribute('data-marco-tend');
    if (mt2) { state.entries.marcosTendencia[mt2] = t.value; return saveAndRender(); }
    var rec = t.getAttribute('data-recurso');
    if (rec) { state.entries.recursos[rec] = t.value; return saveAndRender(); }
  });
  appScreen.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!state.entries || !t.getAttribute) return;
    var dismissIndex = t.getAttribute('data-sync-dismiss');
    if (dismissIndex !== null) {
      var obraIdWarning = obterObraIdRemota();
      if (obraIdWarning && typeof localStorage !== 'undefined') {
        var warningKey = syncWarningsKey(obraIdWarning);
        var warningList = [];
        try { warningList = JSON.parse(localStorage.getItem(warningKey) || '[]'); } catch (err) {}
        warningList.splice(+dismissIndex, 1);
        localStorage.setItem(warningKey, JSON.stringify(warningList));
        mostrarSobreposicoes(obraIdWarning);
        if (!warningList.length) el('remote-sync-warning').hidden = true;
      }
      return;
    }
    var action = t.getAttribute('data-action');
    if (!action) return;
    var idx = +t.getAttribute('data-idx');
    var wk = currentWeek();
    if (action === 'remote-import-empty') {
      startRemoteImport();
      return;
    } else if (action === 'remote-save-project') {
      if (!pode('editar-obra') || !remoteProjectUi.openedObra) return;
      var section = el('remote-project-data');
      var getField = function (name) {
        var input = section && section.querySelector('[data-remote-project-field="' + name + '"]');
        return input ? String(input.value || '').trim() : '';
      };
      var projetoEditado = normalizeProjeto({
        projeto: getField('projeto'),
        contratoNumero: getField('contrato_numero'),
        obra: getField('obra'),
        inicioObra: getField('inicio_obra'),
        terminoObra: getField('termino_obra'),
        dataRelatorio: getField('data_relatorio')
      });
      state.entries.projeto = projetoEditado;
      state.entries.meta.responsavel = getField('responsavel');
      var payload = projetoLocalParaObra(projetoEditado, getField('status') || 'ativa');
      payload.cliente = getField('cliente');
      var obraId = remoteProjectUi.openedObra.id;
      supabase.atualizarObra(obraId, payload).then(function (obraAtualizada) {
        remoteProjectUi.openedObra = obraAtualizada || Object.assign({}, remoteProjectUi.openedObra, payload);
        remoteProjectUi.openedProjectName = remoteProjectUi.openedObra.obra || remoteProjectUi.openedObra.projeto || 'Projeto sem nome';
        el('remote-context-app').textContent = remoteProjectUi.openedProjectName;
        saveEntries(state.projectKey, state.entries);
        syncRegistroAlterado('obra_registros');
        renderRemoteProjectData();
        render();
      }).catch(function (err) {
        alert(err && err.message ? err.message : 'Não foi possível salvar os dados do projeto.');
      });
      return;
    } else if (action === 'add-live-acao') {
      var liveForm = appScreen.querySelector('.live-action-form');
      var liveText = liveForm.querySelector('[data-live-acao="texto"]');
      var liveOwner = liveForm.querySelector('[data-live-acao="responsavel"]');
      var liveDue = liveForm.querySelector('[data-live-acao="prazo"]');
      var liveError = liveForm.querySelector('[data-live-acao-error]');
      if (!liveText.value.trim() || !liveOwner.value.trim() || !liveDue.value) {
        liveError.hidden = false;
        if (!liveText.value.trim()) liveText.focus();
        else if (!liveOwner.value.trim()) liveOwner.focus();
        else liveDue.focus();
        return;
      }
      state.entries.acoes.push(createWeeklyAction(
        liveText.value, liveOwner.value, liveDue.value, dateToISO(state.statusDate)));
    } else if (action === 'complete-live-acao') {
      completeWeeklyAction(state.entries.acoes[idx], dateToISO(state.statusDate));
    } else if (action === 'new-baseline') {
      var motivo = window.prompt('Motivo da nova baseline:');
      if (motivo === null) return;
      var aprovadaPor = window.prompt('Aprovada por:');
      if (aprovadaPor === null) return;
      try {
        createBaseline(state.entries, state.model, motivo, aprovadaPor);
      } catch (err) {
        window.alert(err.message);
        return;
      }
      state.metrics = computeMetrics(state.model, {
        statusDate: state.statusDate, contractualDate: state.contractualDate
      });
      saveAndRender();
      return;
    } else if (action === 'add-pend') {
      state.entries.pendencias.push({ tema: '', prazo: '', status: 'Aberta', anotacao: '' });
    } else if (action === 'del-pend') {
      state.entries.pendencias.splice(idx, 1);
    } else if (action === 'add-acao') {
      state.entries.acoes.push({ acao: '', responsavel: '', necessidade: '', tendencia: '', conclusao: '', statusManual: '' });
    } else if (action === 'del-acao') {
      state.entries.acoes.splice(idx, 1);
    } else if (action === 'add-sub') {
      state.entries.subcontratadas.push({ empresa: '', atividade: '', efetivo: '', mobPrev: '', mobReal: '', desmobPrev: '', desmobReal: '' });
    } else if (action === 'del-sub') {
      state.entries.subcontratadas.splice(idx, 1);
    } else if (action === 'add-func') {
      wk.efetivo[t.getAttribute('data-cat')].funcoes.push({ nome: '', prev: '', real: '' });
    } else if (action === 'del-func') {
      wk.efetivo[t.getAttribute('data-cat')].funcoes.splice(idx, 1);
    } else if (action === 'add-manual') {
      var iniM = weekStartMonday(state.statusDate);
      state.entries.progManual.push({
        nome: '', inicio: dateToISO(iniM), fim: dateToISO(addDays(iniM, 6)),
        recurso: '', risco: ''
      });
    } else if (action === 'del-manual') {
      state.entries.progManual.splice(idx, 1);
    } else if (action === 'add-disc') {
      wk.resumoDisc.push(emptyResumoDiscRow());
    } else if (action === 'del-disc') {
      wk.resumoDisc.splice(idx, 1);
      if (!wk.resumoDisc.length) wk.resumoDisc.push(emptyResumoDiscRow());
    } else if (action === 'plan-from-disc') {
      state.entries.acoes.push({
        acao: 'Plano de ação — ' + (t.getAttribute('data-name') || ''),
        responsavel: '', necessidade: '', tendencia: '', conclusao: '', statusManual: ''
      });
      state.tab = 'pendencias';
    } else if (action === 'gen-reprog') {
      if (state.metrics.tendenciaDate) {
        state.entries.reprog.finishDate = toInputDate(state.metrics.tendenciaDate);
      }
    } else if (action === 'clear-reprog') {
      state.entries.reprog.points = {};
    } else if (action === 'bump-rev') {
      state.entries.rev = (state.entries.rev || 0) + 1;
    } else if (action === 'print-onepage') {
      state.tab = 'onepage'; render(); window.print(); return;
    } else if (action === 'dia-sel') {
      state.diarioDia = t.getAttribute('data-dia');
      render(); return;
    } else if (action === 'dia-add-atividade') {
      getDia(state.entries, t.getAttribute('data-dia')).atividades.push(
        { texto: '', situacao: '', codigo: '' });
    } else if (action === 'dia-del-atividade') {
      getDia(state.entries, t.getAttribute('data-dia')).atividades.splice(idx, 1);
    } else if (action === 'dia-add-ocorrencia') {
      getDia(state.entries, t.getAttribute('data-dia')).ocorrencias.push(
        { texto: '', causa: '', horasParadas: '' });
    } else if (action === 'dia-del-ocorrencia') {
      getDia(state.entries, t.getAttribute('data-dia')).ocorrencias.splice(idx, 1);
    } else if (action === 'dia-add-material') {
      getDia(state.entries, t.getAttribute('data-dia')).materiais.push(
        { material: '', fornecedor: '', nf: '', quantidade: '', conferido: false });
    } else if (action === 'dia-del-material') {
      getDia(state.entries, t.getAttribute('data-dia')).materiais.splice(idx, 1);
    } else if (action === 'dia-fechar') {
      var fecharId = t.getAttribute('data-dia');
      getDia(state.entries, fecharId).fechado = true;
      saveAndRender('dia', fecharId);
      flushSyncQueue();
      return;
    } else if (action === 'dia-reabrir') {
      var reabrirId = t.getAttribute('data-dia');
      getDia(state.entries, reabrirId).fechado = false;
      saveAndRender('dia', reabrirId);
      flushSyncQueue();
      return;
    } else if (action === 'adendo-add') {
      var atx = el('adendo-texto');
      if (atx && atx.value.trim()) {
        addAdendo(getDia(state.entries, t.getAttribute('data-dia')), atx.value.trim(),
          dateToISO(new Date()));
      }
    } else if (action === 'foto-dia-add') {
      state.fotoDia = t.getAttribute('data-dia');
      el('foto-diario-input').click(); return;
    } else if (action === 'foto-dia-del') {
      getDia(state.entries, t.getAttribute('data-dia')).fotos.splice(idx, 1);
    } else if (action === 'print-rdo') {
      state.diarioDia = t.getAttribute('data-dia');
      state.tab = 'diario'; render();
      document.body.classList.add('printing-rdo');
      window.print();
      document.body.classList.remove('printing-rdo');
      return;
    } else if (action === 'foto-add') {
      el('foto-input').click(); return;
    } else if (action === 'foto-del') {
      state.entries.fotos.splice(idx, 1);
    } else {
      return;
    }
    saveAndRender();
  });
  el('foto-input').addEventListener('change', function () {
    var file = el('foto-input').files[0];
    el('foto-input').value = '';
    if (!file || !state.entries) return;
    processFoto(file, function (dataUrl) {
      if (state.entries.fotos.length < 2) {
        state.entries.fotos.push(dataUrl);
        saveAndRender();
        renderFotoSizeWarning(state.entries);
      }
    });
  });
  el('foto-diario-input').addEventListener('change', function () {
    var file = el('foto-diario-input').files[0];
    el('foto-diario-input').value = '';
    if (!file || !state.entries || !state.fotoDia) return;
    var diaFoto = getDia(state.entries, state.fotoDia);
    processFoto(file, function (dataUrl) {
      if (diaFoto.fotos.length < 4) {
        diaFoto.fotos.push(dataUrl);
        saveAndRender();
        renderFotoSizeWarning(state.entries);
      }
    });
  });
  var bannerExportBtn = el('btn-export-banner');
  if (bannerExportBtn) {
    bannerExportBtn.addEventListener('click', function () {
      var exportBtn = el('btn-export');
      if (exportBtn) exportBtn.click();
    });
  }
  var warnExportBtn = el('btn-export-warn');
  if (warnExportBtn) {
    warnExportBtn.addEventListener('click', function () {
      var exportBtn = el('btn-export');
      if (exportBtn) exportBtn.click();
    });
  }
  var warnDismissBtn = el('btn-dismiss-warn');
  if (warnDismissBtn) {
    warnDismissBtn.addEventListener('click', function () {
      var wb = el('foto-size-warning');
      if (wb) wb.hidden = true;
    });
  }
  el('btn-export').addEventListener('click', function () {
    if (!state.entries) return;
    var payload = {
      app: 'CZZ - Gerenciamento de Projetos', tipo: 'lancamentos-fase-b', versao: 1,
      projeto: state.model ? state.model.name : '',
      exportadoEm: new Date().toISOString(),
      entries: state.entries
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'czz-lancamentos-' + (state.model ? state.model.name : 'projeto')
      .replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  });
  var jsonInput = el('json-input');
  el('btn-import').addEventListener('click', function () { jsonInput.click(); });
  jsonInput.addEventListener('change', function () {
    var file = jsonInput.files[0];
    jsonInput.value = '';
    if (!file || !state.model) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(String(reader.result));
        var raw = data && data.entries ? data.entries : data;
        state.entries = normalizeEntries(raw);
        ensureBaselines(state.entries, state.model);
        state.metrics = computeMetrics(state.model, {
          statusDate: state.statusDate, contractualDate: state.contractualDate
        });
        saveAndRender();
      } catch (err) {
        alert('Arquivo de lançamentos inválido: ' + err.message);
      }
    };
    reader.readAsText(file);
  });

  function loadFile(file) {
    if (!file) return;
    var mppMsg = mppGuidanceFor(file.name);
    if (mppMsg) { showError(mppMsg); return; }
    showError('');
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var text = decodeFileText(reader.result);
        var model = parseScheduleFile(text, file.name);
        state.model = model;
        state.view = { search: '', statusFilter: 'todas', maxLevel: 0, collapsed: new Set(), qCollapsed: new Set() };
        state.detailUid = null;
        state.devFilter = 'atrasadas';
        // Lançamentos (localStorage, por projeto) — aba inicial: One Page
        var obraIdRemota = obterObraIdRemota();
        if (!obraIdRemota) state.projectKey = projectKeyOf(model);
        state.entries = loadEntries(state.projectKey);
        ensureBaselines(state.entries, model);
        saveEntries(state.projectKey, state.entries);
        // Etapa 1 (Dados do projeto) prevalece sobre os dados do arquivo:
        // o que o usuário preencheu no formulário é gravado nos lançamentos
        // deste projeto; se o formulário estiver vazio e o projeto já tiver
        // dados salvos, eles voltam a preencher o formulário.
        var formPj = normalizeProjeto(state.projetoForm);
        if (projetoHasValues(formPj)) {
          state.entries.projeto = formPj;
          saveEntries(state.projectKey, state.entries);
        } else if (projetoHasValues(state.entries.projeto)) {
          state.projetoForm = normalizeProjeto(state.entries.projeto);
        }
        var pjNow = state.entries.projeto;
        // DATA do formulário é o valor inicial da data de status; vazia,
        // vale a StatusDate do arquivo (comportamento anterior).
        state.statusDate = (pjNow.dataRelatorio && isoToDate(pjNow.dataRelatorio)) ||
          model.statusDate || new Date();
        // TÉRMINO DA OBRA do formulário pré-preenche a data contratual;
        // vazio, vale a regra da data final do projeto importado
        // (defaultContractualDate). Depois, só muda por edição do usuário.
        state.contractualDate = (pjNow.terminoObra && isoToDate(pjNow.terminoObra)) ||
          defaultContractualDate(model);
        state.editingProjeto = false;
        state.tab = 'onepage';
        state.diarioDia = dateToISO(state.statusDate);
        el('status-date').value = toInputDate(state.statusDate);
        el('contractual-date').value = toInputDate(state.contractualDate);
        el('filter-search').value = '';
        el('filter-status').value = 'todas';
        el('filter-level').value = '0';
        importScreen.hidden = true;
        appScreen.hidden = false;
        if (supabase) {
          var remoteBackToolbar = el('remote-project-toolbar-context');
          if (remoteBackToolbar) remoteBackToolbar.hidden = false;
        }
        recompute();
        if (obraIdRemota && supabase) {
          var usuario = window.USUARIO_ATUAL || USUARIO_ATUAL;
          var usuarioId = usuario && usuario.usuario_id ? usuario.usuario_id : null;
          var cronogramaPayload = {
            obra_id: obraIdRemota,
            arquivo_nome: file.name,
            formato: String(file.name).toLowerCase().split('.').pop(),
            importado_por: usuarioId,
            importado_em: new Date().toISOString(),
            data_status: state.statusDate ? toInputDate(state.statusDate) : null,
            data_contratual: state.contractualDate ? toInputDate(state.contractualDate) : null,
            editado_por: usuarioId
          };
          marcarSyncPendente(obraIdRemota, 'cronogramas', cronogramaPayload, { obra_id: obraIdRemota });
          ['semana', 'dia', 'obra_registros'].forEach(function (tipo) {
            if (tipo === 'semana') syncRegistroAlterado(tipo, weekKeyOf(state.statusDate));
            else if (tipo === 'dia') syncRegistroAlterado(tipo, dateToISO(state.statusDate));
            else syncRegistroAlterado(tipo);
          });
          flushSyncQueue();
        }
      } catch (err) {
        showError('Não foi possível ler o arquivo: ' + err.message);
      }
    };
    reader.onerror = function () { showError('Erro ao ler o arquivo selecionado.'); };
    reader.readAsArrayBuffer(file);
  }

  var fileInput = el('file-input');
  el('btn-choose').addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    loadFile(fileInput.files[0]);
    fileInput.value = '';
  });
  var drop = el('drop-zone');
  ['dragenter', 'dragover'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('dragging'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('dragging'); });
  });
  drop.addEventListener('drop', function (e) {
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    loadFile(f);
  });
  drop.addEventListener('click', function (e) {
    if (e.target.id !== 'btn-choose') fileInput.click();
  });

  el('btn-other').addEventListener('click', function () {
    state.model = null; state.metrics = null; state.entries = null;
    state.editingProjeto = false;
    appScreen.hidden = true;
    importScreen.hidden = false;
    showError('');
    showStep(1);
  });
  el('btn-projeto').addEventListener('click', function () {
    if (!state.entries) return;
    state.editingProjeto = true;
    state.projetoForm = normalizeProjeto(state.entries.projeto);
    // O formulário reflete o estado atual da barra superior: se o usuário
    // ajustou as datas depois da importação, é esse valor que aparece —
    // salvar o formulário nunca reverte um ajuste manual das datas.
    if (state.contractualDate) {
      state.projetoForm.terminoObra = toInputDate(state.contractualDate);
    }
    if (state.statusDate) {
      state.projetoForm.dataRelatorio = toInputDate(state.statusDate);
    }
    appScreen.hidden = true;
    importScreen.hidden = false;
    showStep(1);
  });
  el('status-date').addEventListener('change', function (e) {
    state.statusDate = fromInputDate(e.target.value) || state.statusDate;
    state.diarioDia = dateToISO(state.statusDate);
    recompute();
  });
  el('contractual-date').addEventListener('change', function (e) {
    state.contractualDate = fromInputDate(e.target.value);
    recompute();
  });
  TABS.forEach(function (t) {
    el('tab-' + t).addEventListener('click', function () { state.tab = t; render(); });
  });
  el('filter-search').addEventListener('input', function (e) {
    state.view.search = e.target.value; render();
  });
  el('filter-status').addEventListener('change', function (e) {
    state.view.statusFilter = e.target.value; render();
  });
  el('filter-level').addEventListener('change', function (e) {
    state.view.maxLevel = parseInt(e.target.value, 10) || 0; render();
  });
  el('btn-expand').addEventListener('click', function () {
    state.view.collapsed.clear(); render();
  });
  el('btn-collapse').addEventListener('click', function () {
    state.model.activities.forEach(function (a) {
      if (a.isSummary) state.view.collapsed.add(a.uid);
    });
    render();
  });

  // Tela inicial: Etapa 1 (Dados do projeto); a importação é a Etapa 2.
  showStep(1);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}

/* Exportações para o teste em Node (mesmo código de produção) */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    pode: pode,
    obrasAtivas: obrasAtivas,
    filtrarObras: filtrarObras,
    ordenarObras: ordenarObras,
    obraParaProjetoLocal: obraParaProjetoLocal,
    projetoLocalParaObra: projetoLocalParaObra,
    montarEstadoObra: montarEstadoObra,
    marcarSyncPendente: marcarSyncPendente,
    syncQueueNow: syncQueueNow,
    syncNomeRegistro: syncNomeRegistro,
    detectarSobreposicao: detectarSobreposicao,
    parseXML: parseXML,
    parseScheduleFile: parseScheduleFile,
    defaultContractualDate: defaultContractualDate,
    mppGuidanceFor: mppGuidanceFor,
    MPP_MESSAGE: MPP_MESSAGE,
    parseMSProjectXML: parseMSProjectXML,
    parseP6XML: parseP6XML,
    parseXER: parseXER,
    computeMetrics: computeMetrics,
    plannedFractionAt: plannedFractionAt,
    countWeekdays: countWeekdays,
    addWorkingDays: addWorkingDays,
    renderPanel: renderPanel,
    renderScheduleTable: renderScheduleTable,
    computeEvmMetrics: computeEvmMetrics,
    /* Fase B */
    psStatus: psStatus,
    farolFisico: farolFisico,
    acaoStatus: acaoStatus,
    acaoCounters: acaoCounters,
    isWeeklyPlanAction: isWeeklyPlanAction,
    createWeeklyAction: createWeeklyAction,
    completeWeeklyAction: completeWeeklyAction,
    pfmNote: pfmNote,
    PFM_LABELS: PFM_LABELS,
    CAUSAS_DESVIO: CAUSAS_DESVIO,
    plannedPctAt: plannedPctAt,
    generateReprogramPoints: generateReprogramPoints,
    reprogrammedAt: reprogrammedAt,
    buildCurveData: buildCurveData,
    disciplineRows: disciplineRows,
    emptyResumoDiscRow: emptyResumoDiscRow,
    normalizeResumoDisc: normalizeResumoDisc,
    resumoDiscComputed: resumoDiscComputed,
    emptyEntries: emptyEntries,
    normalizeEntries: normalizeEntries,
    normalizeBaselines: normalizeBaselines,
    ensureBaselines: ensureBaselines,
    createBaseline: createBaseline,
    applyCurrentBaseline: applyCurrentBaseline,
    /* Etapa 1 — Dados do projeto */
    PROJETO_FIELDS: PROJETO_FIELDS,
    emptyProjeto: emptyProjeto,
    normalizeProjeto: normalizeProjeto,
    projetoHasValues: projetoHasValues,
    renderProjectForm: renderProjectForm,
    OKR_METRICS: OKR_METRICS,
    normalizeOkrGoals: normalizeOkrGoals,
    okrFarol: okrFarol,
    okrMetricValue: okrMetricValue,
    okrProgress: okrProgress,
    renderOkrStrip: renderOkrStrip,
    getWeek: getWeek,
    efetivoTotals: efetivoTotals,
    setEfetivoTotal: setEfetivoTotal,
    EFETIVO_AJUSTE_NOME: EFETIVO_AJUSTE_NOME,
    tercTotal: tercTotal,
    riscoChip: riscoChip,
    riscoOptions: riscoOptions,
    manualOverlaps: manualOverlaps,
    weekNumberAt: weekNumberAt,
    weekStartMonday: weekStartMonday,
    fortnightWindow: fortnightWindow,
    overlapsWindow: overlapsWindow,
    activitySpan: activitySpan,
    dateToISO: dateToISO,
    isoToDate: isoToDate,
    projectKeyOf: projectKeyOf,
    renderOnePage: renderOnePage,
    renderCurveFull: renderCurveFull,
    renderCurveTab: renderCurveTab,
    renderBaselineManager: renderBaselineManager,
    renderDeviationTab: renderDeviationTab,
    renderPendenciasTab: renderPendenciasTab,
    renderHistogramaTab: renderHistogramaTab,
    renderQuinzenalTab: renderQuinzenalTab,
    /* Diário de Obras (RDO) */
    CLIMA_CONDICOES: CLIMA_CONDICOES,
    CLIMA_PRATICAVEL: CLIMA_PRATICAVEL,
    DIA_SITUACOES: DIA_SITUACOES,
    DIA_CODIGOS: DIA_CODIGOS,
    normalizeClimaValue: normalizeClimaValue,
    normalizeClimaMap: normalizeClimaMap,
    climaDia: climaDia,
    setClimaDia: setClimaDia,
    renderClimaDiaInput: renderClimaDiaInput,
    emptyDia: emptyDia,
    normalizeDia: normalizeDia,
    normalizeDias: normalizeDias,
    getDia: getDia,
    semanaDiasISOs: semanaDiasISOs,
    diaTemConteudo: diaTemConteudo,
    diarioCompletude: diarioCompletude,
    ocorrenciasSemana: ocorrenciasSemana,
    addAdendo: addAdendo,
    semanaTemDiario: semanaTemDiario,
    diarioRealFuncao: diarioRealFuncao,
    efetivoTotalsSemana: efetivoTotalsSemana,
    renderDiarioTab: renderDiarioTab,
    /* Persistência local e tamanho dos lançamentos (F3a+b) */
    SAVE_ERROR_MSG: SAVE_ERROR_MSG,
    FOTO_MAX_PX: FOTO_MAX_PX,
    FOTO_JPEG_QUALITY: FOTO_JPEG_QUALITY,
    ENTRIES_WARN_BYTES: ENTRIES_WARN_BYTES,
    saveEntries: saveEntries,
    getSaveErrorState: getSaveErrorState,
    renderSaveErrorBanner: renderSaveErrorBanner,
    entriesSizeBytes: entriesSizeBytes,
    formatSizeKB: formatSizeKB,
    checkEntriesSizeWarning: checkEntriesSizeWarning,
    renderFotoSizeWarning: renderFotoSizeWarning,
    fotoTargetSize: fotoTargetSize,
    processFoto: processFoto,
    fmtDate: fmtDate, fmtPct: fmtPct, fmtPP: fmtPP
  };
}
