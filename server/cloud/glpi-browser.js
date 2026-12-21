/* ═══ GLPI pela sessão do navegador (login feito em outra aba: SSO, MFA, captcha…) ═══
 * Sem token de API e sem senha no Book Técnico:
 *   1. o favorito "Book Técnico ← GLPI" roda NA ABA DO GLPI e exporta os chamados com a sessão dela
 *      (a mesma exportação CSV da busca de chamados: front/report.dynamic.php, últimos 13 meses + os não solucionados);
 *   2. ele abre uma janelinha do Book Técnico (receiverHtml) e entrega os chamados por postMessage —
 *      a janelinha só aceita mensagens da origem do GLPI cadastrada na conexão;
 *   3. a janelinha grava no servidor do Book Técnico (mesma origem, com o login do app): kv "glpi_drops".
 * O cookie do GLPI nunca sai da aba do GLPI. A sincronização (manual ou book automático) usa a última entrega.
 */

const MAX_TICKETS = 40000;

/** Parâmetros da exportação CSV da busca de chamados (front/report.dynamic.php): abertos desde `since` OU ainda não solucionados. */
function exportQuery(since) {
  const q = new URLSearchParams({ item_type: 'Ticket', itemtype: 'Ticket', display_type: '3', export_all: '1', is_deleted: '0',
    'criteria[0][link]': 'AND', 'criteria[0][field]': '15', 'criteria[0][searchtype]': 'morethan', 'criteria[0][value]': since,
    'criteria[1][link]': 'OR', 'criteria[1][field]': '12', 'criteria[1][searchtype]': 'equals', 'criteria[1][value]': 'notold' });
  [2, 1, 12, 3, 14, 15, 7, 17, 80, 18].forEach((f, i) => q.set('forcedisplay[' + i + ']', String(f)));
  return q.toString();
}
/** Início da coleta: dia 1 de 13 meses atrás. */
function sinceOf(now) {
  const d = new Date(now); d.setMonth(d.getMonth() - 13); d.setDate(1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01 00:00:00';
}
/** CSV exportado pelo GLPI → chamados no formato da API. Sem dependências: roda na aba do GLPI (favorito), na janela de login e no servidor. */
function csvTickets(txt) {
  if (/^\s*</.test(txt)) throw new Error('O GLPI devolveu uma página em vez do CSV. Confira se você está logado no GLPI e se o seu perfil pode ver e exportar chamados.');
  // CSV do GLPI: ";" (ou ","), aspas duplas, BOM opcional
  const parse = (txt) => {
    txt = txt.replace(/^﻿/, '');
    const first = txt.slice(0, txt.indexOf('\n') > 0 ? txt.indexOf('\n') : txt.length);
    const sep = (first.split(';').length >= first.split(',').length) ? ';' : ',';
    const rows = []; let row = []; let cell = ''; let quoted = false;
    for (let i = 0; i < txt.length; i++) {
      const ch = txt[i];
      if (quoted) { if (ch === '"' && txt[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
      else if (ch === '"') quoted = true;
      else if (ch === sep) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((c) => c !== '')) rows.push(row); row = []; }
      else cell += ch;
    }
    row.push(cell); if (row.some((c) => c !== '')) rows.push(row);
    return rows;
  };
  const low = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const COLS = { id: /^id$/, name: /^(titulo|title|titre|nombre|nome)$/, status: /^(status|statut|estado)$/, priority: /^(prioridade|priority|priorite|prioridad)$/,
    type: /^(tipo|type)$/, date: /(abertura|opening|ouverture|apertura)/, solvedate: /(solucao|resolution|solve|resolucion)/, cat: /(categoria|category|categorie)/, ent: /(entidade|entity|entite|entidad)/,
    due: /(tempo para (a )?solu|time to resolve|temps de resolution|tiempo (para|de) (la )?resolu)/ };
  // "Tempo para solução" (prazo do SLA) não é a data de solução
  const NOT = { solvedate: /tempo|time to|temps|tiempo|prazo/ };
  const status = (v) => { v = low(v); return /atribu|assign|attribu|asignad|processing|andamento/.test(v) ? 2 : /planej|plann|planifi/.test(v) ? 3 : /pend|attente|espera|waiting/.test(v) ? 4 : /soluc|solved|resolu|resuelt|resolv/.test(v) ? 5 : /fech|clos|cerrad/.test(v) ? 6 : /nov|new|nouv|nuev/.test(v) ? 1 : 0; };
  const prio = (v) => { v = low(v); const very = /muito|very|tres|muy/.test(v); return /crit|major|majeur/.test(v) ? 6 : /baix|low|bass|baj/.test(v) ? (very ? 1 : 2) : /alt|high|haut/.test(v) ? (very ? 5 : 4) : /med|moyen/.test(v) ? 3 : 0; };
  const type = (v) => { v = low(v); return /incid/.test(v) ? 1 : /requis|request|demand|solicit/.test(v) ? 2 : 0; };
  const date = (v) => {
    v = String(v || '').trim(); if (!v) return '';
    let m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) return m[1] + '-' + m[2] + '-' + m[3] + ' ' + String(m[4] || '0').padStart(2, '0') + ':' + (m[5] || '00') + ':00';
    m = v.match(/^(\d{2})[-/.](\d{2})[-/.](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return '';
    const dd = Number(m[2]) > 12 ? m[2] : m[1]; const mm = Number(m[2]) > 12 ? m[1] : m[2]; // DD-MM (padrão) ou MM-DD
    return m[3] + '-' + mm + '-' + dd + ' ' + String(m[4] || '0').padStart(2, '0') + ':' + (m[5] || '00') + ':00';
  };
  const rows = parse(txt); const head = (rows.shift() || []).map(low);
  const at = {}; Object.keys(COLS).forEach((k) => { at[k] = head.findIndex((x) => COLS[k].test(x) && !(NOT[k] && NOT[k].test(x))); });
  if (at.id < 0 || at.date < 0 || at.status < 0) throw new Error('A exportação do GLPI não trouxe as colunas esperadas (ID, Status, Data de abertura). Colunas recebidas: ' + head.join(', '));
  const g = (r, k) => (at[k] >= 0 ? r[at[k]] || '' : '');
  const tickets = rows.map((r) => ({ id: Number(String(g(r, 'id')).replace(/\D/g, '')) || 0, name: g(r, 'name'), status: status(g(r, 'status')), priority: prio(g(r, 'priority')),
    type: type(g(r, 'type')), date: date(g(r, 'date')), solvedate: date(g(r, 'solvedate')), itilcategories_id: g(r, 'cat').replace(/\s*>\s*/g, ' > '), entities_id: g(r, 'ent'), time_to_resolve: date(g(r, 'due')) })).filter((t) => t.id && t.date);
  return tickets;
}

/** Roda na aba do GLPI. B = endereço do Book Técnico, C = cliente, K = conexão; P, Q, S = csvTickets, exportQuery, sinceOf (embutidos no favorito). */
function collector(B, C, K, P, Q, S) {
  const W = window.open(B + '/api/cloud/glpi/receber?cliente=' + encodeURIComponent(C) + '&provider=' + encodeURIComponent(K), 'bt_glpi', 'width=560,height=460');
  if (!W) { alert('Book Técnico: o navegador bloqueou a janela. Libere pop-ups deste site e clique no favorito de novo.'); return; }
  let ready = false; let queue = [];
  const send = (m) => { m.type = 'bt-glpi'; if (ready) W.postMessage(m, B); else queue.push(m); };
  window.addEventListener('message', (e) => {
    if (e.source !== W || e.origin !== B || e.data !== 'bt-glpi-ready') return;
    ready = true; queue.forEach((m) => W.postMessage(m, B)); queue = [];
  });
  const root = rootOf(window);
  const since = S(Date.now());
  send({ status: 'Exportando os chamados do GLPI…' });
  fetch(root + '/front/report.dynamic.php?' + Q(since), { credentials: 'same-origin' })
    .then((r) => { if (!r.ok) throw new Error('O GLPI respondeu ' + r.status + ' à exportação de chamados.'); return r.text(); })
    .then((txt) => send({ tickets: P(txt), since, root, method: 'csv' }))
    .catch((e) => send({ error: e.message }));
  function rootOf(w) {
    const cfg = w.CFG_GLPI || {};
    return w.location.origin + (typeof cfg.root_doc === 'string' ? cfg.root_doc : w.location.pathname.replace(/\/(front|ajax|plugins|marketplace|src)\/.*$/, '').replace(/\/[^/]*\.php$/, '')).replace(/\/+$/, '');
  }
}

/** Código do favorito: o coletor com o endereço do Book Técnico, o cliente e a conexão. */
function bookmarklet(bookOrigin, cliente, provider) {
  const min = (f) => f.toString().replace(/\n\s*\/\/[^\n]*/g, '\n').replace(/\n\s+/g, '\n');
  return 'javascript:(' + encodeURIComponent(`(${min(collector)})(${JSON.stringify(bookOrigin)},${JSON.stringify(cliente)},${JSON.stringify(provider)},${min(csvTickets)},${min(exportQuery)},${min(sinceOf)})`) + ')';
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Janelinha que recebe os chamados da aba do GLPI e grava no servidor. Só aceita a origem do GLPI da conexão. */
function receiverHtml({ glpiOrigin, cliente, provider, nome, error }) {
  const conf = JSON.stringify({ glpi: glpiOrigin, cliente, provider }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Book Técnico ← GLPI</title>
<style>body{font:14px/1.5 Inter,'Segoe UI',Arial,sans-serif;margin:0;padding:28px;color:#171c37;background:#f6f7fb}h1{font-size:17px;margin:0 0 14px}
.box{background:#fff;border:1px solid #e2e5f0;border-radius:12px;padding:16px 18px}.ok{color:#00845f}.err{color:#c23b6c}small{color:#6b7194}</style></head>
<body><h1>📥 Book Técnico ← GLPI${nome ? ' · ' + esc(nome) : ''}</h1><div class="box" id="msg">${error ? '<b class="err">✕ ' + esc(error) + '</b>' : 'Aguardando a aba do GLPI…'}</div>
<p><small>Os chamados vêm da aba do GLPI, com a sessão que já está aberta nela. A senha e o cookie do GLPI não passam por aqui.</small></p>
<script>(function(){var C=${conf};var msg=document.getElementById('msg');var show=function(h){msg.innerHTML=h;};
var e=function(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
${error ? '' : `if(!window.opener){show('<b class="err">✕ Abra pelo favorito "Book Técnico ← GLPI", clicando nele na aba do GLPI.</b>');return;}
var got=false;setTimeout(function(){if(!got)show('<b class="err">✕ Nada chegou da aba do GLPI.</b><br>O favorito precisa ser clicado numa aba de <b>'+e(C.glpi)+'</b> (o endereço do GLPI da conexão). Se o GLPI abre por outro endereço, corrija a URL em 🔑 Conexões › GLPI.');},20000);
window.addEventListener('message',function(ev){
  if(ev.origin!==C.glpi||!ev.data||ev.data.type!=='bt-glpi')return; got=true; var d=ev.data;
  if(d.status)show(e(d.status));
  if(d.error)show('<b class="err">✕ '+e(d.error)+'</b>');
  if(d.tickets){show('Gravando '+d.tickets.length+' chamado(s) no Book Técnico…');
    fetch('/api/cloud/glpi/drop?cliente='+encodeURIComponent(C.cliente)+'&provider='+encodeURIComponent(C.provider),{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',
      body:JSON.stringify({tickets:d.tickets,since:d.since,root:d.root,method:d.method})})
    .then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||('Erro '+r.status));return j;});})
    .then(function(j){show('<b class="ok">✓ '+j.count+' chamado(s) recebidos.</b><br>Volte ao Book Técnico e sincronize. Esta janela fecha sozinha.');setTimeout(function(){window.close();},6000);})
    .catch(function(x){show('<b class="err">✕ '+e(x.message)+'</b>');});}
});
window.opener.postMessage('bt-glpi-ready',C.glpi);`}
})();</script></body></html>`;
}

/** O que chegou da aba: só os campos usados, com tamanhos limitados. */
function clean(body) {
  const list = Array.isArray(body.tickets) ? body.tickets : null;
  if (!list) throw Object.assign(new Error('Nenhum chamado recebido.'), { status: 400 });
  if (list.length > MAX_TICKETS) throw Object.assign(new Error(`Chamados demais (${list.length}); o limite é ${MAX_TICKETS}.`), { status: 413 });
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const int = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n <= max ? n : 0; };
  const dt = (v) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(v || '')) ? String(v) : '');
  const tickets = list.filter((t) => t && typeof t === 'object').map((t) => ({ id: int(t.id, 1e12), name: str(t.name, 300), status: int(t.status, 6), priority: int(t.priority, 6), type: int(t.type, 2),
    date: dt(t.date), solvedate: dt(t.solvedate), itilcategories_id: str(t.itilcategories_id, 200), entities_id: str(t.entities_id, 200), time_to_resolve: dt(t.time_to_resolve) })).filter((t) => t.id && t.date);
  return { at: Date.now(), count: tickets.length, since: dt(body.since), root: str(body.root, 300), method: str(body.method, 20), tickets };
}

const originOf = (url) => { try { return new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url).origin; } catch (e) { return ''; } };

module.exports = { collector, csvTickets, exportQuery, sinceOf, bookmarklet, receiverHtml, clean, originOf, MAX_TICKETS };
