/* ═══ Tela "Capa & Cliente": dados da capa, logo do cliente e rodapé de governança ═══ */
(function (BT) {
  const h = BT.h;
  const U = BT.core.utils;

  function render(view) {
    const st = BT.store.state;
    const m = st.meta;
    m.governanca = m.governanca || {};
    const preview = h('div', { class: 'cover-preview' });
    const refreshPreview = U.debounce(() => {
      const tmp = h('div', { html: BT.book.render(st) });
      const book = tmp.querySelector('.book');
      [...book.children].forEach((c) => { if (!c.classList.contains('bcov') && !c.classList.contains('bgbar')) c.remove(); });
      preview.innerHTML = ''; preview.appendChild(book);
    }, 200);

    const set = (key) => (e) => { m[key] = e.target.value; BT.store.touch(); refreshPreview(); document.getElementById('tb-doc').textContent = (m.cliente || 'Book Técnico') + ' › Capa & Cliente'; };
    const field = (label, key, attrs = {}) => h('div', { class: 'fd' + (attrs.span ? ' span-all' : '') }, [h('label', {}, label), h('input', Object.assign({ value: m[key] || '', oninput: set(key) }, attrs, { span: null }))]);
    const GOV = BT.data.blockDefaults.GOV, D = BT.data.defaults;
    const govEmpty = () => GOV.every(([k]) => !String(m.governanca[k] || '').trim());
    const std = D.blocks().cover.governanca; // padrão do usuário ou da equipe
    const gov = ([key, label]) => h('div', { class: 'fd' }, [h('label', {}, label), h('input', { value: m.governanca[key] || '', placeholder: std[key], 'data-gov': key, oninput: (e) => {
      m.governanca[key] = e.target.value;
      if (govEmpty()) m.govVazia = true; else delete m.govVazia; // apagou tudo: a cópia para o próximo mês também fica sem
      BT.store.touch();
    } })]);
    const govBtn = (label, title, fn) => h('button', { type: 'button', class: 'btn btn-ghost btn-xs', title, onclick: () => { fn(); BT.store.touch(); render(view); } }, label);

    const months = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

    const logoIn = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
      const f = e.target.files[0]; if (!f || !U.isImage(f)) return;
      setLogo(await U.readAsDataURL(f));
    } });
    // o book pode ter sido trocado enquanto a imagem baixava: nesse caso não grava nada
    const setLogo = async (src) => {
      src = await U.compressImage(src, 600); if (BT.store.state !== st || BT.store.readOnly) return false;
      m.logoCliente = src; BT.store.touch(); if (view.querySelector('.logo-url')) render(view); // ainda na capa
      return true;
    };
    // logo por link: a imagem é baixada e fica guardada no book (sai igual em PDF, Word e apresentação, mesmo se o link sair do ar)
    const urlIn = h('input', { class: 'inp inp-sm', type: 'url', placeholder: 'ou cole o link da imagem: https://…', 'aria-label': 'Link da imagem do logo', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); urlBtn.click(); } } });
    const urlBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: () => {
      if (!urlIn.value.trim()) return urlIn.focus();
      return BT.ui.opt.busy(urlBtn, async () => { const ok = await setLogo(await U.imageFromUrl(urlIn.value)); BT.ui.toast(ok ? 'Logo guardado no book ✓' : 'O book mudou enquanto a imagem baixava: o logo não foi guardado.', { type: ok ? 'ok' : 'err' }); });
    } }, 'Usar link');

    const autoAmb = [...new Set(BT.book.collect(st).filter((p) => p.group.provider).map((p) => BT.data.providers[p.group.provider].label + (p.group.account ? ' ' + p.group.account : '')))].join(', ');

    view.innerHTML = '';
    view.append(
      h('div', { class: 'crumb' }, 'Book › Capa & Cliente'),
      h('div', { class: 'sec-head' }, [h('div', { class: 'sec-icon' }, '📘'), h('div', { style: { flex: 1 } }, [h('div', { class: 'section-title' }, 'Capa & Cliente'), h('div', { class: 'section-sub' }, 'Informações da capa, período de referência e rodapé de governança do book.')]),
        h('button', { class: 'btn btn-ghost btn-sm', onclick: () => { const k = BT.api.keyOf(BT.store.sessionId); BT.editor.nav.show({ cliente: k.cliente, ano: k.ano }); } }, '🗂 Outros books')]),
      h('div', { class: 'card', style: { marginTop: '18px' } }, [
        h('div', { class: 'fg fg2' }, [
          field('Nome do cliente (como aparece na capa)', 'cliente', { placeholder: 'ex.: ACME, Empresa X…' }),
          h('div', { class: 'fd' }, [h('label', {}, 'Período · time (identificação do book)'), h('div', { class: 'inp', style: { opacity: '.8' }, title: 'Para outro período ou time, crie um novo book (⧉ próximo mês)' }, `${months[Number(m.mes) - 1] || '—'}/${m.ano || '—'} · ${m.area || '—'}`)]),
          field('Responsável', 'responsavel', { placeholder: 'ex.: Luiz Silva — Tech Lead' }),
          field('Área técnica (como aparece na capa)', 'areaTecnica', { value: BT.book.coverArea(m), list: 'dl-cover-area', placeholder: 'ex.: MSP, Governança, Segurança' }),
          field('Time (como aparece na capa)', 'time', { value: BT.book.coverTime(m), list: 'dl-cover-time', placeholder: m.area || 'ex.: InfraCloud', span: true }),
          h('datalist', { id: 'dl-cover-time' }, BT.session.AREAS.map((a) => h('option', { value: a }))),
          h('datalist', { id: 'dl-cover-area' }, ['MSP', 'Governança', 'Segurança'].map((a) => h('option', { value: a }))),

          field('Subtítulo da capa', 'subtitulo', { placeholder: 'Relatório Mensal de Infraestrutura e Operações', span: true }),
          field('Ambientes (deixe vazio para preencher automaticamente)', 'ambientes', { placeholder: autoAmb ? 'Automático: ' + autoAmb : 'ex.: OCI, Azure', span: true })
        ]),
        h('div', { class: 'subt' }, '🏷️ Logo do cliente (opcional)'),
        h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } }, [
          m.logoCliente ? h('span', { class: 'logo-prev', title: 'Como aparece na capa' }, h('img', { src: m.logoCliente })) : h('span', { class: 'muted' }, 'Nenhum logo enviado.'),
          h('button', { class: 'btn btn-ghost btn-sm', onclick: () => logoIn.click() }, m.logoCliente ? 'Trocar logo' : 'Enviar logo'),
          m.logoCliente ? h('button', { class: 'btn btn-danger btn-sm', onclick: () => { m.logoCliente = ''; BT.store.touch(); render(view); } }, 'Remover') : null,
          h('div', { class: 'logo-url' }, [urlIn, urlBtn]),
          logoIn
        ]),
        h('div', { class: 'subt gov-h' }, [h('span', {}, ['🏛️ Rodapé de governança ', h('small', { class: 'muted', style: { fontWeight: 400 } }, '(aparece no rodapé do book)')]),
          GOV.some(([k]) => std[k] && !String(m.governanca[k] || '').trim()) ? govBtn('Preencher com o padrão', 'Completa só os campos vazios. O padrão muda em ⚙️ Configurações › Indicadores e capa', () => { delete m.govVazia; D.fillGov(m); }) : null,
          govEmpty() ? null : govBtn('Limpar', 'Book sem rodapé de governança', () => { GOV.forEach(([k]) => (m.governanca[k] = '')); m.govVazia = true; })]),
        h('div', { class: 'fg fg4' }, GOV.map(gov)),
        h('div', { class: 'subt' }, '⚙️ Opções'),
        BT.ui.opt.toggle(!!m.mostrarSumario, 'Incluir sumário após a capa', (on) => { m.mostrarSumario = on; BT.store.touch(); })
      ]),
      h('div', { class: 'subt' }, '👁 Prévia da capa'),
      preview,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '18px', flexWrap: 'wrap' } }, [
        h('button', { class: 'btn btn-sec btn-sm', title: 'Escreve um texto curto nas seções com dados. O que você escreveu não é trocado.', onclick: () => {
          const c = BT.importer.autoText.apply(st);
          if (c) BT.store.commit(null, 'auto-text');
          BT.ui.toast(c ? `✓ ${c} seção(ões) com texto novo ou atualizado` : 'Nenhum texto novo: as seções com dados já têm texto.', { type: c ? 'ok' : '' });
        } }, '📝 Gerar textos breves'),

        h('button', { class: 'btn btn-primary btn-sm', onclick: () => BT.exporters.dialog.open() }, '⬇ Exportar')
      ])
    );
    view.querySelectorAll('.fd > select, .fd select').forEach((s) => s.classList.add('inp'));
    refreshPreview();
  }

  BT.editor.cover = { render };
})(window.BT);
