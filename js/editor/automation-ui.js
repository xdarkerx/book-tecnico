/* ═══ 🤖 Book automático (por cliente) e ⚙️ Administrador › ✉️ E-mail e automação ═══
 * Cliente: liga/desliga, dia e hora do mês, formatos (PDF/Word/HTML; mais de um vira ZIP), pasta da rede,
 *          caixa(s) de e-mail, assunto/mensagem, "Gerar agora" e o resultado da última geração.
 * Admin: método de envio (SMTP ou Microsoft 365), credenciais, remetente, e-mail de teste e pasta base.
 * Servidor: server/automation.js, server/mail.js.
 */
(function (BT) {
  const h = BT.h;
  const $ = (id) => document.getElementById(id);
  const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const fld = (label, el, hint) => h('div', { class: 'fd' }, [h('label', {}, label), el, hint ? h('small', { class: 'auth-hint' }, hint) : null]);
  const when = (t) => (t ? new Date(t).toLocaleString('pt-BR') : '');

  const pad = (n) => String(n).padStart(2, '0');
  const monthName = (k) => { const [y, m] = String(k || '').split('-'); return `${(MESES[Number(m) - 1] || '').toLowerCase()} de ${y}`; };
  const DEF_SUBJECT = 'Book Técnico — {cliente} — {mes}';
  const DEF_MSG = 'Olá,\n\nSegue o Book Técnico de {cliente} referente a {mes}.\n\nAtenciosamente,\nEquipe inventCloud';
  const card = (ic, title, desc, body, cls = '') => h('section', { class: 'tp-card au-card ' + cls }, [
    h('div', { class: 'tp-card-hd' }, [h('span', { class: 'tp-card-ic', 'aria-hidden': 'true' }, ic), h('div', {}, [h('b', {}, title), desc ? h('small', {}, desc) : null])]),
    h('div', { class: 'tp-card-bd' }, body)]);
  /** Data no relógio do servidor (a agenda roda nele), mesmo com o navegador em outro fuso. */
  const srvDate = (ms, off) => { const d = new Date(ms + off * 60000); return { d: d.getUTCDate(), m: d.getUTCMonth() + 1, y: d.getUTCFullYear(), h: d.getUTCHours(), min: d.getUTCMinutes() }; };
  const fmtDate = (x) => `${pad(x.d)}/${pad(x.m)}/${x.y} às ${pad(x.h)}:${pad(x.min)}`;

  /** Modal do cliente. */
  async function open(client) {
    let c;
    try { c = await BT.api.automation(client.slug); } catch (e) { return BT.ui.toast(e.message, { type: 'err' }); }
    const admin = BT.auth.isAdmin, off = { disabled: !admin };
    const touch = () => { dirty = true; mark(); plan(); };
    let dirty = false;
    const on = BT.ui.opt.toggle(c.enabled, h('span', {}, [h('b', {}, 'Gerar todo mês automaticamente'), h('small', {}, 'Desligado, só o ▶ Gerar agora funciona')]), touch, off);
    on.classList.add('au-switch');
    const sel = (value, opts, label) => h('select', Object.assign({ class: 'inp', 'aria-label': label, onchange: touch }, off), opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
    const day = sel(c.day, Array.from({ length: 28 }, (_, i) => [i + 1, `Dia ${i + 1}`]), 'Dia do mês');
    const hour = sel(c.hour, Array.from({ length: 24 }, (_, i) => [i, `${pad(i)}:00`]), 'Hora');
    const fmts = new Set(c.formats);
    const fmtNote = h('small', { class: 'auth-hint' });
    const drawFmt = () => { fmtNote.textContent = !fmts.size ? '⚠️ Escolha ao menos um formato.' : fmts.size > 1 ? 'Mais de um formato: vai tudo num ZIP.' : 'Um arquivo só. Com mais de um formato, vai tudo num ZIP.'; };
    const fmtBox = h('div', { class: 'cprow' }, [['pdf', '📄 PDF'], ['word', '📝 Word'], ['html', '🌐 HTML']].map(([k, l]) =>
      BT.ui.opt.check(fmts.has(k), l, (x) => { if (x) fmts.add(k); else fmts.delete(k); drawFmt(); touch(); }, off)));
    drawFmt();
    // área: as que existem no cliente (digitada à mão, um erro de letra fazia a geração falhar)
    const areas = c.areas || [], cur = areas.find((a) => a.slug === c.area || a.name === c.area);
    const area = sel(cur ? cur.slug : c.area || '', [['', 'A do book mais recente'], ...areas.map((a) => [a.slug, a.name]), ...(c.area && !cur ? [[c.area, `${c.area} (não existe neste cliente)`]] : [])], 'Área do book');
    const text = (attrs) => h('input', Object.assign({ class: 'inp', oninput: touch }, off, attrs));
    const folder = text({ value: c.folder || '', placeholder: c.baseFolder ? 'Automática: pasta base + nome do cliente' : '\\\\servidor\\books\\' + client.nome });
    const emails = text({ value: c.emails || '', placeholder: 'ti@cliente.com.br, gestor@cliente.com.br' });
    const subject = text({ value: c.subject || '', placeholder: DEF_SUBJECT });
    const message = h('textarea', Object.assign({ class: 'inp au-msg', rows: 7, placeholder: DEF_MSG, oninput: touch }, off), c.message || '');
    const nextEl = h('div', { class: 'au-next', 'aria-live': 'polite' }), folderEl = h('small', { class: 'auth-hint' }), clock = h('small', { class: 'auth-hint' });
    const mailWarn = h('div'), prev = h('div', { class: 'au-prev' }), status = h('div'), profEl = h('div');
    const dirtyEl = h('span', { class: 'au-dirty', hidden: true }, '● Alterações não salvas');
    const mark = () => { dirtyEl.hidden = !dirty; };

    const nextMonth = () => (c.next && c.next.month) || (() => { const s = srvDate(c.server.now, c.server.offset); const d = new Date(Date.UTC(s.y, s.m - 2, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; })();
    const nowMonth = () => { const s = srvDate(c.server.now, c.server.offset), d = new Date(Date.UTC(s.y, s.m - 2, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; }; // mês do "Gerar agora": o anterior, já fechado

    /** Próxima geração, pasta final, relógio do servidor e prévia do e-mail. */
    function drawPlan() {
      const n = c.next, o = c.server.offset;
      nextEl.className = 'au-next ' + (!n ? 'off' : n.noBook ? 'warn' : n.soon ? 'now' : 'on');
      nextEl.replaceChildren(...(!n ? [h('b', {}, 'Agendamento desligado'), h('span', {}, 'Nada é gerado sozinho.')]
        : n.noBook ? [h('b', {}, '⚠️ Falta o primeiro book'), h('span', {}, 'A geração copia o último book do cliente. Crie o primeiro à mão nesta área.')]
          : n.soon ? [h('b', {}, `⏱ Book de ${monthName(n.month)}: ${n.retry ? 'nova tentativa' : 'sai'} ${n.retry && n.at > c.server.now + 600000 ? 'em até 1 hora' : 'em até 10 minutos'}`), h('span', {}, `${dirty ? 'Se você salvar assim: o' : 'O'} dia ${day.value} deste mês já passou e esse book ainda não foi gerado${emails.value.trim() ? '. O e-mail também será enviado' : ''}.`)]
            : [h('b', {}, `Próxima: ${fmtDate(srvDate(n.at, o))}`), h('span', {}, `Book de ${monthName(n.month)}${dirty ? ' (depois de salvar)' : ''}`)]));
      const s = srvDate(c.server.now, o), mine = -new Date().getTimezoneOffset(), diff = (mine - o) / 60;
      clock.textContent = `No relógio do servidor (agora ${pad(s.h)}:${pad(s.min)}).` + (diff ? ` No seu horário: ${pad((Number(hour.value) + Math.floor(diff) + 48) % 24)}:${pad(Math.round((diff - Math.floor(diff)) * 60))}${Number(hour.value) + diff < 0 ? ' do dia anterior' : Number(hour.value) + diff >= 24 ? ' do dia seguinte' : ''}.` : '');
      folderEl.replaceChildren(...(c.target ? ['Vai salvar em ', h('code', {}, c.target)] : ['⚠️ Sem pasta de destino a geração falha. Informe o caminho completo ou defina a pasta base em ⚙️ Configurações › E-mail e automação.']));
      const to = emails.value.trim();
      mailWarn.replaceChildren(...(to && !c.mailConfigured ? [h('div', { class: 'db-result err' }, '✉️ O envio de e-mail ainda não está configurado: ⚙️ Configurações › Administrador › E-mail e automação.')] : []));
      const fill = (t) => t.replace(/\{cliente\}/g, () => client.nome).replace(/\{mes\}/g, () => { const x = monthName(nextMonth()); return x.charAt(0).toUpperCase() + x.slice(1); });
      prev.replaceChildren(h('div', { class: 'au-prev-h' }, [h('small', {}, 'Prévia do e-mail'), h('b', {}, fill(subject.value.trim() || DEF_SUBJECT)), h('small', {}, to ? 'Para: ' + to : 'Sem destinatário: só salva na pasta')]),
        h('div', { class: 'au-prev-b' }, fill(message.value.trim() || DEF_MSG)), h('div', { class: 'au-prev-a' }, `📎 Book Técnico - ${client.nome} - ${fill('{mes}')}.${fmts.size > 1 ? 'zip' : ({ pdf: 'pdf', word: 'docx', html: 'html' })[[...fmts][0]] || 'pdf'}`));
    }
    // o servidor calcula com o que está na tela (sem salvar): mesma regra do agendador
    let planTurn = 0;
    const ask = BT.core.utils.debounce(async () => {
      const t = ++planTurn;
      try { const x = await BT.api.automation(client.slug, { enabled: on.input.checked ? 1 : 0, day: day.value, hour: hour.value, area: area.value, folder: folder.value }); if (t === planTurn) { Object.assign(c, { next: x.next, target: x.target, server: x.server }); drawPlan(); } } catch (e) { /* mantém o último */ }
    }, 300);
    const plan = () => { drawPlan(); ask(); };

    const drawStatus = () => {
      const l = c.last, lines = [];
      if (c.running) lines.push(h('div', { class: 'db-result au-run' }, '⏳ Gerando agora: abre o book, sincroniza, exporta, salva e envia. Pode levar alguns minutos; você pode fechar esta janela.'));
      else if (c.queued) lines.push(h('div', { class: 'db-result au-run' }, '⏳ Na fila: outro cliente está sendo gerado. Este começa em seguida.'));
      if (l) lines.push(h('div', { class: 'db-result ' + (l.ok ? 'ok' : 'err') }, [
        h('b', {}, l.ok ? `✓ Última geração: ${monthName(l.month)}` : `✕ A última geração falhou (${monthName(l.month)})`),
        h('div', {}, `${when(l.at)} · ${l.by || ''}${l.ms ? ` · ${Math.round(l.ms / 1000)} s` : ''}`),
        l.ok ? h('div', {}, `${(l.files || []).join(', ')} (${((l.size || 0) / 1048576).toFixed(1)} MB) em ${l.folder}`) : null,
        l.emailed ? h('div', {}, `Enviado para: ${l.emailed}`) : null,
        l.error ? h('div', {}, l.error) : null,
        (l.warnings || []).length ? h('div', { class: 'auth-hint' }, 'Avisos: ' + l.warnings.join(' | ')) : null]));
      status.replaceChildren(...lines);
      runBtn.disabled = !admin || !!c.running || !!c.queued;
    };
    const drawProfile = () => {
      const x = c.profile, P = BT.data.providers || {}, K = (BT.importer.cloud && BT.importer.cloud.KINDS) || [];
      const chips = (l) => h('div', { class: 'au-chips' }, l.map((t) => h('span', {}, t)));
      const src = x && [...new Set((x.sources || []).map((s) => { const k = String(s).split('~')[0]; return (P[k] && (P[k].label || P[k].display)) || k; }))];
      profEl.replaceChildren(...(!x ? [h('div', { class: 'muted au-note' }, 'Ninguém sincronizou este cliente ainda. Sincronize um book uma vez: a geração repete as mesmas escolhas.')]
        : [chips([...(src.length ? src : ['Todas as conexões']), ...((x.kinds || []).length ? x.kinds.map((k) => ((K.find((y) => y[0] === k) || [k, k])[1]).replace(/ \(.*\)$/, '')) : ['Todos os tipos'])]),
          h('small', { class: 'auth-hint' }, `Backup: ${({ both: 'feitos e políticas', jobs: 'só os feitos', policies: 'só as políticas' })[x.backupMode] || 'feitos e políticas'}${x.risks ? ` · Riscos: ${x.risks.map((r) => ((BT.data.levels.LEVELS.risks.find((l) => l[0] === r) || [r, r])[1])).join(', ')}` : ''}. Escolhas da sincronização de ${when(x.savedAt)}; para mudar, sincronize um book do jeito que quer.`)]));
    };
    let poll = null;
    const stopPoll = () => { if (poll) clearInterval(poll); poll = null; };
    const startPoll = () => { stopPoll(); poll = setInterval(async () => {
      try { const x = await BT.api.automation(client.slug); Object.assign(c, { running: x.running, queued: x.queued, last: x.last }); if (!dirty) Object.assign(c, { next: x.next, target: x.target, server: x.server }); drawStatus(); drawPlan(); if (!x.running && !x.queued) stopPoll(); } catch (e) { /* tenta na próxima */ }
    }, 4000); };

    const save = async (quiet) => {
      try {
        const r = await BT.api.saveAutomation(client.slug, { enabled: on.input.checked, day: Number(day.value), hour: Number(hour.value), formats: [...fmts], area: area.value, folder: folder.value, emails: emails.value, subject: subject.value, message: message.value });
        planTurn++; Object.assign(c, r); dirty = false; mark(); drawPlan(); drawStatus();
        if (!quiet) BT.ui.toast('Book automático salvo ✓', { type: 'ok' });
        return true;
      } catch (e) { BT.ui.toast(e.message, { type: 'err', ms: 7000 }); return false; }
    };
    const runBtn = h('button', { class: 'btn btn-sec btn-sm', onclick: async () => {
      const to = emails.value.trim();
      if (!(await BT.ui.modal.confirm(`Gerar agora o book de ${monthName(nowMonth())} de ${client.nome}? Ele é criado a partir do último book (se ainda não existir), sincronizado e salvo na pasta${to ? `, e enviado por e-mail para ${to}` : ''}.${dirty ? ' As alterações desta tela serão salvas antes.' : ''}`, { okText: 'Gerar agora', title: 'Gerar book' }))) return;
      if (dirty && !(await save(true))) return;
      try { await BT.api.runAutomation(client.slug); c.running = true; drawStatus(); status.scrollIntoView({ block: 'nearest' }); startPoll(); }
      catch (e) { BT.ui.toast(e.message, { type: 'err', ms: 7000 }); }
    } }, '▶ Gerar agora');
    const insert = (tag) => h('button', { type: 'button', class: 'btn btn-ghost btn-xs', disabled: !admin, title: `Coloca ${tag} na mensagem`, onclick: () => {
      if (!message.value) message.value = DEF_MSG;
      const a = message.selectionStart, b = message.selectionEnd; message.setRangeText(tag, a, b, 'end'); message.focus(); touch();
    } }, `＋ ${tag}`);

    const m = BT.ui.modal.open({
      title: BT.editor.client.title(client), size: 'lg cl-win', onClose: stopPoll,
      body: [BT.editor.client.bar(client, 'auto'),
        h('div', { class: 'au-hero' }, [on, nextEl]),
        !admin ? h('div', { class: 'auth-hint' }, 'Somente administradores alteram a geração automática.') : null,
        status,
        h('div', { class: 'au-grid' }, [
          card('📅', 'Quando', 'Sempre o book do mês anterior, já fechado', [h('div', { class: 'au-two' }, [fld('Dia do mês', day), fld('Hora', hour)]), clock]),
          card('📦', 'O que gerar', 'Copia menus e textos do último book e sincroniza', [fld('Área do book', area), fmtBox, fmtNote]),
          card('📁', 'Onde salvar', 'Pasta do servidor ou da rede', [folder, folderEl]),
          card('🔄', 'Dados que entram', 'Iguais aos da última sincronização manual', profEl),
          card('✉️', 'Enviar por e-mail', 'Opcional: vazio, só salva na pasta', [h('div', { class: 'au-mail' }, [
            h('div', {}, [fld('Para (separe por vírgula)', emails), mailWarn, fld('Assunto', subject), fld('Mensagem', message), h('div', { class: 'au-tags' }, [insert('{cliente}'), insert('{mes}'), h('small', {}, 'trocados pelo nome e pelo mês')])]),
            prev])], 'au-wide')
        ])
      ],
      footer: [runBtn, h('span', { class: 'spacer' }), dirtyEl, h('button', { class: 'btn btn-ghost btn-sm', onclick: () => m.close() }, 'Fechar'),
        admin ? h('button', { class: 'btn btn-primary btn-sm', onclick: () => save() }, 'Salvar') : null].filter(Boolean)
    });
    drawPlan(); drawStatus(); drawProfile();
    if (c.running || c.queued) startPoll();
  }

  /** Administrador › ✉️ E-mail e automação */
  async function renderAdmin() {
    const box = $('set-mail'); if (!box) return; box.innerHTML = '';
    let c, b;
    try { [c, b] = await Promise.all([BT.api.mailConfig(), BT.api.automationBase()]); } catch (e) { box.appendChild(h('div', { class: 'db-result err' }, e.message)); return; }
    let method = c.method;
    const from = h('input', { class: 'inp', value: c.from, placeholder: 'books@suaempresa.com.br' });
    const host = h('input', { class: 'inp', value: c.smtp.host, placeholder: 'smtp.office365.com' });
    const port = h('input', { class: 'inp', type: 'number', value: c.smtp.port });
    const secure = h('input', { type: 'checkbox', checked: c.smtp.secure });
    const user = h('input', { class: 'inp', value: c.smtp.user, autocomplete: 'off' });
    const pass = h('input', { class: 'inp', type: 'password', value: c.smtp.pass, autocomplete: 'new-password' });
    const tenant = h('input', { class: 'inp', value: c.graph.tenantId, placeholder: '00000000-0000-0000-0000-000000000000' });
    const cid = h('input', { class: 'inp', value: c.graph.clientId });
    const secret = h('input', { class: 'inp', type: 'password', value: c.graph.clientSecret, autocomplete: 'new-password' });
    const baseF = h('input', { class: 'inp', value: b.baseFolder || '', placeholder: '\\\\servidor\\books   ou   /exports (no container)' });
    const testTo = h('input', { class: 'inp inp-sm', type: 'email', placeholder: 'seu@email.com', 'aria-label': 'Enviar o teste para' });
    const msg = h('div');
    const smtpBox = h('div', {}, [h('div', { class: 'fg fg2' }, [fld('Servidor SMTP', host), fld('Porta', port, '587 (STARTTLS) ou 465 (SSL)')]),
      h('label', { class: 'switch', style: { margin: '8px 0' } }, [secure, 'Conexão SSL direta (porta 465)']),
      h('div', { class: 'fg fg2' }, [fld('Usuário', user), fld('Senha / app password', pass)])]);
    const graphBox = h('div', {}, [h('div', { class: 'set-help' }, ['App Registration no Entra ID com a permissão de ', h('b', {}, 'aplicativo'), ' Microsoft Graph › ', h('code', {}, 'Mail.Send'), ' (com consentimento do admin). O e-mail sai da caixa do remetente acima.']),
      h('div', { class: 'fg fg2' }, [fld('Tenant ID', tenant), fld('Client (application) ID', cid)]), fld('Client secret', secret)]);
    const tabs = BT.ui.opt.group('Método', BT.ui.opt.radios([['smtp', '📮 SMTP'], ['graph', '🟦 Microsoft 365 (Graph)']], method, (k) => { method = k; smtpBox.hidden = k !== 'smtp'; graphBox.hidden = k !== 'graph'; }, 'mail-method'));
    smtpBox.hidden = method !== 'smtp'; graphBox.hidden = method !== 'graph';
    const save = async () => {
      msg.innerHTML = '';
      try {
        c = await BT.api.saveMailConfig({ method, from: from.value, smtp: { host: host.value, port: Number(port.value), secure: secure.checked, user: user.value, pass: pass.value }, graph: { tenantId: tenant.value, clientId: cid.value, clientSecret: secret.value } });
        await BT.api.saveAutomationBase({ baseFolder: baseF.value });
        pass.value = c.smtp.pass; secret.value = c.graph.clientSecret;
        BT.ui.toast('E-mail e automação salvos ✓', { type: 'ok' }); return true;
      } catch (e) { msg.appendChild(h('div', { class: 'db-result err' }, e.message)); return false; }
    };
    box.append(
      h('div', { class: 'card set-card' }, [
        h('div', { class: 'subt', style: { marginTop: 0 } }, '✉️ Envio de e-mail'),
        h('div', { class: 'set-help' }, 'Usado pelos books automáticos (🤖 Book automático, na página de cada cliente).'),
        tabs,
        h('div', { style: { marginTop: '10px' } }, fld('Remetente (caixa que envia)', from)),
        h('div', { style: { marginTop: '8px' } }, [smtpBox, graphBox]),
        h('div', { style: { marginTop: '12px' } }, BT.ui.opt.group('Testar o envio', [testTo,
          h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: (e) => BT.ui.opt.busy(e.currentTarget, async () => {
            if (!testTo.value.trim()) return BT.ui.toast('Informe o e-mail que vai receber o teste.', { type: 'err' });
            if (!(await save())) return;
            try { await BT.api.mailTest(testTo.value); BT.ui.toast(`E-mail de teste enviado para ${testTo.value} ✓`, { type: 'ok', ms: 6000 }); }
            catch (x) { msg.innerHTML = ''; msg.appendChild(h('div', { class: 'db-result err' }, x.message)); }
          }) }, '✉️ Enviar e-mail de teste')]))
      ]),
      h('div', { class: 'card set-card' }, [
        h('div', { class: 'subt', style: { marginTop: 0 } }, '🤖 Pasta base dos books automáticos'),
        h('div', { class: 'set-help' }, 'Cada cliente salva em <pasta base>/<nome do cliente>, ou na pasta definida no próprio cliente. No container, a pasta precisa estar montada (veja BOOK_EXPORT_DIR no README).'),
        fld('Pasta base', baseF),
        BT.ui.opt.saveBar(save, { msg })
      ]));
  }

  BT.editor = BT.editor || {};
  BT.editor.automation = { open, renderAdmin };
})(window.BT);
