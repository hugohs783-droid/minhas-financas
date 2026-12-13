/* ==========================================================================
   Minhas Finanças — Planejamento Financeiro Pessoal
   Orçamento Mensal, Cartões Parcelados, Metas, Contas Fixas e Google Planilhas
   ========================================================================== */

(() => {
  'use strict';

  const STORAGE_KEY = 'minhas_financas_pessoais_v1';
  const SHEETS_CONFIG_KEY = 'minhas_financas_sheets_v1';

  const DEFAULT_EXPENSE_CATS = [
    'Alimentação',
    'Moradia',
    'Transporte',
    'Saúde',
    'Lazer',
    'Educação',
    'Assinaturas',
    'Compras Pessoais',
    'Contas Fixas',
    'Outros'
  ];

  const DEFAULT_INCOME_CATS = [
    'Salário',
    'Retirada Queijaria',
    'Renda Extra',
    'Investimentos',
    'Outros'
  ];

  const CATEGORY_COLORS = [
    '#e11d48', '#d97706', '#2563eb', '#7c3aed',
    '#0d9488', '#ea580c', '#0f294d', '#15803d', '#db2777', '#64748b'
  ];

  const TAB_TITLES = {
    dashboard: 'Visão Geral',
    lancamentos: 'Lançamentos',
    orcamento: 'Orçamento Mensal',
    metas: 'Metas Financeiras',
    contas: 'Contas e Alertas'
  };

  const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const MONTH_FULL = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  /* Utilitários */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const pad2 = (n) => String(n).padStart(2, '0');

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function currentMonthStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function parseLocalDate(str) {
    if (!str) return new Date();
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function formatDateISO(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function addMonthsToDate(str, months) {
    const d = parseLocalDate(str);
    const day = d.getDate();
    d.setMonth(d.getMonth() + months);
    if (d.getDate() < day) d.setDate(0);
    return formatDateISO(d);
  }

  function nextCardDueDate(purchaseDateStr, dueDay) {
    const d = parseLocalDate(purchaseDateStr || todayStr());
    let y = d.getFullYear();
    let m = d.getMonth();
    if (d.getDate() >= dueDay) m += 1;
    return formatDateISO(new Date(y, m, dueDay));
  }

  function shiftMonthStr(monthStr, delta) {
    const [y, m] = monthStr.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function diffDaysFromToday(dateStr) {
    return Math.round((parseLocalDate(dateStr) - parseLocalDate(todayStr())) / 86400000);
  }

  function formatDateBR(str) {
    if (!str) return '--/--/----';
    const [y, m, d] = str.split('-');
    return y && m && d ? `${d}/${m}/${y}` : str;
  }

  function formatMonthLabel(monthStr) {
    const [y, m] = monthStr.split('-').map(Number);
    return `${MONTH_FULL[(m || 1) - 1]} de ${y}`;
  }

  function formatMonthPill(monthStr) {
    const [y, m] = monthStr.split('-').map(Number);
    return `${MONTH_FULL[(m || 1) - 1]} ${y}`;
  }

  function formatCurrency(val) {
    return (Number(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function getRelativeDayBadge(diff) {
    if (diff < 0) return { status: 'red', pillClass: 'pill-coral', label: Math.abs(diff) === 1 ? 'Atrasado 1 dia' : `Atrasado ${Math.abs(diff)} dias` };
    if (diff === 0) return { status: 'red', pillClass: 'pill-coral', label: 'Vence hoje' };
    if (diff === 1) return { status: 'yellow', pillClass: 'pill-amber', label: 'Amanhã' };
    if (diff <= 3) return { status: 'yellow', pillClass: 'pill-amber', label: `Em ${diff} dias` };
    return { status: 'green', pillClass: 'pill-green', label: `Em ${diff} dias` };
  }

  /* Estado */
  let state = loadState();
  let selectedMonth = currentMonthStr();
  let sheetsSyncTimer = null;

  function normalizeState(raw) {
    return {
      categoriasDespesa: Array.isArray(raw.categoriasDespesa) && raw.categoriasDespesa.length ? raw.categoriasDespesa : [...DEFAULT_EXPENSE_CATS],
      categoriasReceita: Array.isArray(raw.categoriasReceita) && raw.categoriasReceita.length ? raw.categoriasReceita : [...DEFAULT_INCOME_CATS],
      lancamentos: Array.isArray(raw.lancamentos) ? raw.lancamentos : [],
      orcamentos: raw.orcamentos && typeof raw.orcamentos === 'object' ? raw.orcamentos : {},
      metas: Array.isArray(raw.metas) ? raw.metas : []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalizeState(JSON.parse(raw));
    } catch (e) {}
    const empty = normalizeState({});
    saveState(empty, false);
    return empty;
  }

  function saveState(next = state, triggerSync = true) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      if (triggerSync) scheduleAutoSheetsSync();
    } catch (e) {
      showToast('Erro ao salvar localmente.', 'error');
    }
  }

  function showToast(msg, type = 'default') {
    const c = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2800);
  }

  /* Navegação & Modais */
  function switchTab(tabId) {
    if (!TAB_TITLES[tabId]) return;
    document.getElementById('page-title').textContent = TAB_TITLES[tabId];
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabId}`));
    document.querySelectorAll('.nav-item, .bottom-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabId));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openModal(id) {
    const bd = document.getElementById('modal-backdrop');
    bd.classList.remove('hidden');
    bd.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
    const t = document.getElementById(id);
    if (t) t.classList.remove('hidden');
  }

  function closeAllModals() {
    const bd = document.getElementById('modal-backdrop');
    bd.classList.add('hidden');
    bd.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
  }

  /* Cartões e Alertas */
  function isCreditCard(pag) {
    return /cartão|cartao/i.test(String(pag || '')) && !/débito|debito/i.test(String(pag || ''));
  }

  function parseCardInfo(l) {
    const fp = String(l.formaPagamento || '');
    if (!isCreditCard(fp)) return null;
    let cardName = fp.split('(')[0].trim();
    if (/bradesco/i.test(fp)) cardName = 'Cartão Bradesco (Dia 8)';
    else if (/mercado pago/i.test(fp)) cardName = 'Cartão Mercado Pago (Dia 10)';
    else if (/nubank/i.test(fp)) cardName = 'Cartão Nubank';
    const parcelas = Math.max(1, Number(l.parcelas) || 1);
    return { cardName, parcelas };
  }

  function getUpcomingAlerts() {
    const items = [];

    // 1. Contas/despesas pendentes vencendo em até 7 dias ou atrasadas
    state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.status === 'pendente')
      .forEach((l) => {
        const due = l.dataVencimento || l.data;
        const diff = diffDaysFromToday(due);
        if (diff <= 7) {
          items.push({
            title: l.descricao,
            date: due,
            diff,
            subtitle: `${l.formaPagamento || l.categoria} • ${formatCurrency(l.valor)}`,
            badge: getRelativeDayBadge(diff)
          });
        }
      });

    // 2. Categorias de orçamento >= 85% do limite no mês atual
    const currMonth = currentMonthStr();
    const spentByCat = {};
    state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.data.startsWith(currMonth))
      .forEach((l) => {
        spentByCat[l.categoria] = (spentByCat[l.categoria] || 0) + (Number(l.valor) || 0);
      });

    Object.entries(state.orcamentos || {}).forEach(([cat, limit]) => {
      const lim = Number(limit) || 0;
      const spent = spentByCat[cat] || 0;
      if (lim > 0 && spent / lim >= 0.85) {
        const pct = Math.round((spent / lim) * 100);
        const over = spent >= lim;
        items.push({
          title: over ? `Orçamento estourado: ${cat}` : `Atenção no orçamento: ${cat}`,
          date: todayStr(),
          diff: over ? -1 : 1,
          subtitle: `Gasto ${formatCurrency(spent)} de ${formatCurrency(lim)} (${pct}%)`,
          badge: {
            status: over ? 'red' : 'yellow',
            pillClass: over ? 'pill-coral' : 'pill-amber',
            label: `${pct}% do limite`
          }
        });
      }
    });

    items.sort((a, b) => a.diff - b.diff);
    return items;
  }

  /* Renderização */
  function renderAll() {
    const ml = document.getElementById('global-month-label');
    if (ml) ml.textContent = formatMonthPill(selectedMonth);
    syncCategoryFilters();
    renderAlertBadges();
    renderDashboard();
    renderLancamentos();
    renderOrcamento();
    renderMetas();
    renderContas();
  }

  function renderAlertBadges() {
    const urgent = getUpcomingAlerts().filter((a) => a.diff <= 3).length;
    ['sidebar-alert-badge', 'bottom-alert-badge'].forEach((id) => {
      const el = document.getElementById(id);
      if (urgent > 0) { el.textContent = urgent; el.classList.remove('hidden'); }
      else el.classList.add('hidden');
    });
  }

  function syncCategoryFilters() {
    const allCats = [...new Set([...state.categoriasDespesa, ...state.categoriasReceita])];
    const filterSel = document.getElementById('lanc-filter-category');
    const prev = filterSel.value || 'all';
    filterSel.innerHTML = '<option value="all">Todas</option>' +
      allCats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    filterSel.value = allCats.includes(prev) ? prev : 'all';

    const orcSel = document.getElementById('orc-categoria');
    const prevOrc = orcSel.value || state.categoriasDespesa[0];
    orcSel.innerHTML = state.categoriasDespesa.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (state.categoriasDespesa.includes(prevOrc)) orcSel.value = prevOrc;
  }

  function renderAlertItemHtml(a) {
    return `
      <div class="alert-item status-${a.badge.status}">
        <div>
          <div class="alert-title">${escapeHtml(a.title)}</div>
          <div class="alert-meta">${formatDateBR(a.date)} • ${escapeHtml(a.subtitle)}</div>
        </div>
        <span class="pill ${a.badge.pillClass}">${escapeHtml(a.badge.label)}</span>
      </div>
    `;
  }

  /* ABA 1: DASHBOARD */
  function renderDashboard() {
    const alerts = getUpcomingAlerts();
    const dashAlerts = document.getElementById('dashboard-alerts-list');
    const verMais = document.getElementById('btn-ver-mais-alertas');

    if (!alerts.length) {
      dashAlerts.innerHTML = `<div class="alert-empty"><span>✓</span><span>Tudo em dia! Nenhuma conta vencendo ou limite estourado nos próximos 7 dias.</span></div>`;
      verMais.textContent = 'Ver contas →';
    } else {
      dashAlerts.innerHTML = renderAlertItemHtml(alerts[0]);
      const extra = alerts.length - 1;
      verMais.textContent = extra > 0 ? `Visualizar mais (+${extra}) →` : 'Visualizar mais →';
    }

    const monthItems = state.lancamentos.filter((l) => l.data.startsWith(selectedMonth));
    const receitas = monthItems.filter((l) => l.tipo === 'receita');
    const despesas = monthItems.filter((l) => l.tipo === 'despesa');

    const totRec = receitas.reduce((s, l) => s + (Number(l.valor) || 0), 0);
    const totDesp = despesas.reduce((s, l) => s + (Number(l.valor) || 0), 0);
    const saldo = totRec - totDesp;
    const totMetas = state.metas.reduce((s, m) => s + (Number(m.atual) || 0), 0);

    document.getElementById('kpi-receitas-valor').textContent = formatCurrency(totRec);
    document.getElementById('kpi-receitas-meta').textContent = `${receitas.length} entrada(s) no mês`;
    document.getElementById('kpi-despesas-valor').textContent = formatCurrency(totDesp);
    document.getElementById('kpi-despesas-meta').textContent = `${despesas.length} saída(s) no mês`;

    const saldoCard = document.getElementById('kpi-saldo-card');
    document.getElementById('kpi-saldo-valor').textContent = formatCurrency(saldo);
    saldoCard.classList.toggle('positive', saldo >= 0);
    saldoCard.classList.toggle('negative', saldo < 0);
    document.getElementById('kpi-saldo-meta').textContent = saldo >= 0 ? 'Saldo positivo' : 'Atenção: saldo negativo';

    document.getElementById('kpi-metas-valor').textContent = formatCurrency(totMetas);
    document.getElementById('kpi-metas-meta').textContent = `${state.metas.length} meta(s) ativa(s)`;

    renderCardInvoices();
    renderBarChart();
    renderDonutChart(despesas);
  }

  function renderCardInvoices() {
    const container = document.getElementById('dashboard-invoices-list');
    const byCard = {};

    state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.status === 'pendente')
      .forEach((l) => {
        const info = parseCardInfo(l);
        if (!info) return;
        const firstDue = l.dataVencimento || l.data;
        const parcelaVal = (Number(l.valor) || 0) / info.parcelas;
        if (!byCard[info.cardName]) byCard[info.cardName] = {};

        for (let i = 0; i < info.parcelas; i++) {
          const dueDate = addMonthsToDate(firstDue, i);
          const mk = dueDate.slice(0, 7);
          if (!byCard[info.cardName][mk]) byCard[info.cardName][mk] = { dueDate, total: 0, count: 0 };
          byCard[info.cardName][mk].total += parcelaVal;
          byCard[info.cardName][mk].count += 1;
        }
      });

    const cards = Object.keys(byCard).sort();
    if (!cards.length) {
      container.innerHTML = `<div class="chart-empty" style="padding:18px;">Nenhuma fatura de cartão pendente no momento.</div>`;
      return;
    }

    container.innerHTML = cards.map((cardName) => {
      const mObj = byCard[cardName];
      const sortedM = Object.keys(mObj).sort();
      const totalCard = sortedM.reduce((s, mk) => s + mObj[mk].total, 0);
      const monthsHtml = sortedM.map((mk) => {
        const m = mObj[mk];
        return `
          <div class="invoice-month-box">
            <span class="invoice-month-name">${escapeHtml(formatMonthLabel(mk))}</span>
            <span class="invoice-month-val">${formatCurrency(m.total)}</span>
            <span class="invoice-month-meta">Vence ${formatDateBR(m.dueDate)} • ${m.count} ${m.count === 1 ? 'parcela' : 'parcelas'}</span>
          </div>
        `;
      }).join('');
      return `
        <div class="invoice-card-group">
          <div class="invoice-card-title">
            <span>💳 ${escapeHtml(cardName)}</span>
            <span class="pill pill-coral">Total: ${formatCurrency(totalCard)}</span>
          </div>
          <div class="invoice-months-row">${monthsHtml}</div>
        </div>
      `;
    }).join('');
  }

  function renderBarChart() {
    const container = document.getElementById('chart-bar-container');
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const mStr = shiftMonthStr(selectedMonth, -i);
      const [y, m] = mStr.split('-').map(Number);
      const rec = state.lancamentos.filter((l) => l.tipo === 'receita' && l.data.startsWith(mStr)).reduce((s, l) => s + (Number(l.valor) || 0), 0);
      const desp = state.lancamentos.filter((l) => l.tipo === 'despesa' && l.data.startsWith(mStr)).reduce((s, l) => s + (Number(l.valor) || 0), 0);
      months.push({ label: `${MONTH_SHORT[m - 1]}/${String(y).slice(2)}`, rec, desp, isSelected: mStr === selectedMonth });
    }

    const maxVal = Math.max(100, ...months.flatMap((m) => [m.rec, m.desp]));
    const W = 520, H = 220, padL = 56, padR = 14, padT = 20, padB = 32;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const groupW = plotW / months.length;
    const barW = Math.min(22, groupW * 0.3);

    const grid = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const y = padT + plotH * (1 - t);
      const val = Math.round(maxVal * t);
      return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="${t === 0 ? '' : '3 3'}" />
              <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#64748b">R$${val >= 1000 ? (val / 1000).toFixed(1) + 'k' : val}</text>`;
    }).join('');

    const bars = months.map((m, idx) => {
      const cx = padL + groupW * idx + groupW / 2;
      const rH = (m.rec / maxVal) * plotH;
      const dH = (m.desp / maxVal) * plotH;
      const bg = m.isSelected ? `<rect x="${cx - groupW * 0.44}" y="${padT - 6}" width="${groupW * 0.88}" height="${plotH + 32}" rx="8" fill="#e8eef7" />` : '';
      return `${bg}
        <rect x="${cx - barW - 2}" y="${padT + plotH - rH}" width="${barW}" height="${Math.max(2, rH)}" rx="4" fill="#15803d" opacity="${m.isSelected ? '1' : '0.78'}"><title>${m.label} — Receitas: ${formatCurrency(m.rec)}</title></rect>
        <rect x="${cx + 2}" y="${padT + plotH - dH}" width="${barW}" height="${Math.max(2, dH)}" rx="4" fill="#e11d48" opacity="${m.isSelected ? '1' : '0.78'}"><title>${m.label} — Despesas: ${formatCurrency(m.desp)}</title></rect>
        <text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="11" font-weight="${m.isSelected ? '700' : '500'}" fill="${m.isSelected ? '#0b1f3a' : '#64748b'}">${m.label}</text>`;
    }).join('');

    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Receitas vs Despesas">${grid}${bars}</svg>`;
  }

  function renderDonutChart(despesas) {
    const container = document.getElementById('chart-donut-container');
    document.getElementById('chart-donut-subtitle').textContent = `Distribuição em ${formatMonthLabel(selectedMonth)}`;
    if (!despesas.length) {
      container.innerHTML = `<div class="chart-empty">Nenhuma despesa em ${escapeHtml(formatMonthLabel(selectedMonth))}.</div>`;
      return;
    }

    const byCat = {};
    despesas.forEach((d) => { byCat[d.categoria] = (byCat[d.categoria] || 0) + (Number(d.valor) || 0); });
    const entries = Object.entries(byCat).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const total = entries.reduce((s, e) => s + e.value, 0);
    const r = 64, circ = 2 * Math.PI * r;
    let offset = 0;

    const slices = entries.map((e, i) => {
      const color = CATEGORY_COLORS[i % CATEGORY_COLORS.length];
      const dash = (e.value / total) * circ;
      const html = `<circle cx="85" cy="85" r="${r}" fill="transparent" stroke="${color}" stroke-width="26" stroke-dasharray="${dash} ${circ - dash}" stroke-dashoffset="${-offset}" transform="rotate(-90 85 85)"><title>${escapeHtml(e.name)}: ${formatCurrency(e.value)}</title></circle>`;
      offset += dash;
      return html;
    }).join('');

    const legend = entries.map((e, i) => {
      const color = CATEGORY_COLORS[i % CATEGORY_COLORS.length];
      const pct = Math.round((e.value / total) * 100);
      return `<div class="donut-legend-item"><div class="donut-legend-left"><span class="donut-color" style="background:${color}"></span><span class="donut-cat-name">${escapeHtml(e.name)} (${pct}%)</span></div><span class="donut-cat-val">${formatCurrency(e.value)}</span></div>`;
    }).join('');

    container.innerHTML = `
      <div class="donut-svg-wrap"><svg viewBox="0 0 170 170"><circle cx="85" cy="85" r="${r}" fill="transparent" stroke="#f1f5f9" stroke-width="26"/>${slices}<text x="85" y="81" text-anchor="middle" font-size="11" fill="#64748b">Total</text><text x="85" y="99" text-anchor="middle" font-size="13.5" font-weight="800" fill="#0b1f3a">${formatCurrency(total)}</text></svg></div>
      <div class="donut-legend">${legend}</div>`;
  }

  /* ABA 2: LANÇAMENTOS */
  function renderLancamentos() {
    const period = document.getElementById('lanc-filter-period').value;
    const tipo = document.getElementById('lanc-filter-tipo').value;
    const cat = document.getElementById('lanc-filter-category').value;
    const status = document.getElementById('lanc-filter-status').value;

    const filtered = state.lancamentos
      .filter((l) => (period === 'month' ? l.data.startsWith(selectedMonth) : true))
      .filter((l) => (tipo === 'all' ? true : l.tipo === tipo))
      .filter((l) => (cat === 'all' ? true : l.categoria === cat))
      .filter((l) => (status === 'all' ? true : l.status === status))
      .sort((a, b) => b.data.localeCompare(a.data));

    const totRec = filtered.filter((l) => l.tipo === 'receita').reduce((s, l) => s + (Number(l.valor) || 0), 0);
    const totDesp = filtered.filter((l) => l.tipo === 'despesa').reduce((s, l) => s + (Number(l.valor) || 0), 0);
    const totPend = filtered.filter((l) => l.tipo === 'despesa' && l.status === 'pendente').reduce((s, l) => s + (Number(l.valor) || 0), 0);

    document.getElementById('lanc-stat-receitas').textContent = formatCurrency(totRec);
    document.getElementById('lanc-stat-despesas').textContent = formatCurrency(totDesp);
    document.getElementById('lanc-stat-pendentes').textContent = formatCurrency(totPend);

    const listEl = document.getElementById('lancamentos-list');
    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state"><strong>Nenhum lançamento encontrado</strong><p>Use os botões "+ Receita" ou "+ Despesa" acima para começar.</p></div>`;
      return;
    }

    listEl.innerHTML = filtered.map((l) => {
      const isRec = l.tipo === 'receita';
      const isPago = l.status === 'pago';
      return `
        <article class="record-card">
          <div class="record-main">
            <div class="record-top-line">
              <span class="record-title">${escapeHtml(l.descricao)}</span>
              <span class="pill pill-gray">${escapeHtml(l.categoria)}</span>
              ${l.formaPagamento ? `<span class="pill pill-navy">${escapeHtml(l.formaPagamento)}</span>` : ''}
              ${l.fixa ? '<span class="pill pill-blue">🔁 Fixa</span>' : ''}
              <span class="pill ${isPago ? 'pill-green' : 'pill-coral'}">${isPago ? (isRec ? 'Recebido' : 'Pago') : 'Pendente'}</span>
            </div>
            <div class="record-meta">
              <span>📅 ${formatDateBR(l.data)}</span>
              ${!isPago && l.dataVencimento ? `<span>⏰ Vence: <strong>${formatDateBR(l.dataVencimento)}</strong></span>` : ''}
            </div>
            ${l.obs ? `<div class="record-obs">${escapeHtml(l.obs)}</div>` : ''}
          </div>
          <div class="record-right">
            <div class="record-amount">
              <div class="record-price ${isRec ? 'green' : 'coral'}">${isRec ? '+' : '-'} ${formatCurrency(l.valor)}</div>
            </div>
            <div class="record-actions">
              ${!isPago ? `<button class="btn btn-green btn-sm" data-action="mark-pago" data-id="${l.id}" type="button">✓ Pago</button>` : ''}
              <button class="btn btn-outline btn-sm" data-action="edit-lanc" data-id="${l.id}" type="button">Editar</button>
              <button class="btn btn-danger-outline btn-sm" data-action="delete-lanc" data-id="${l.id}" type="button">Excluir</button>
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  /* ABA 3: ORÇAMENTO MENSAL */
  function renderOrcamento() {
    const spentByCat = {};
    state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.data.startsWith(selectedMonth))
      .forEach((l) => { spentByCat[l.categoria] = (spentByCat[l.categoria] || 0) + (Number(l.valor) || 0); });

    const entries = Object.entries(state.orcamentos || {}).filter(([, v]) => Number(v) > 0);
    const totalLimit = entries.reduce((s, [, v]) => s + Number(v), 0);
    const totalSpent = entries.reduce((s, [cat]) => s + (spentByCat[cat] || 0), 0);
    const totalRest = totalLimit - totalSpent;
    const totalPct = totalLimit > 0 ? Math.min(100, Math.round((totalSpent / totalLimit) * 100)) : 0;

    const totalEl = document.getElementById('budget-total-card');
    if (!entries.length) {
      totalEl.innerHTML = `<strong>Nenhum limite definido ainda.</strong><p class="card-subtitle" style="margin-top:4px;">Clique em "+ Definir Limite" para planejar quanto quer gastar por categoria em ${escapeHtml(formatMonthLabel(selectedMonth))}.</p>`;
    } else {
      const fillCls = totalSpent >= totalLimit ? 'coral' : totalSpent / totalLimit >= 0.75 ? 'amber' : 'green';
      totalEl.innerHTML = `
        <div class="record-top-line" style="justify-content:space-between; margin-bottom:8px;">
          <strong>Planejamento de ${escapeHtml(formatMonthLabel(selectedMonth))}</strong>
          <span class="pill ${fillCls === 'coral' ? 'pill-coral' : fillCls === 'amber' ? 'pill-amber' : 'pill-green'}">${totalPct}% utilizado</span>
        </div>
        <div class="record-meta" style="margin-bottom:10px;">
          <span>Orçamento Total: <strong>${formatCurrency(totalLimit)}</strong></span>
          <span>Gasto: <strong>${formatCurrency(totalSpent)}</strong></span>
          <span>${totalRest >= 0 ? `Disponível: <strong style="color:var(--green)">${formatCurrency(totalRest)}</strong>` : `Estourou: <strong style="color:var(--coral)">${formatCurrency(Math.abs(totalRest))}</strong>`}</span>
        </div>
        <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${totalPct}%"></div></div>
      `;
    }

    const listEl = document.getElementById('budget-list');
    if (!entries.length) {
      listEl.innerHTML = '';
      return;
    }

    listEl.innerHTML = entries.map(([cat, limit]) => {
      const lim = Number(limit);
      const spent = spentByCat[cat] || 0;
      const pct = Math.round((spent / lim) * 100);
      const barPct = Math.min(100, pct);
      const cls = spent >= lim ? 'over' : spent / lim >= 0.75 ? 'warn' : 'ok';
      const fillCls = cls === 'over' ? 'coral' : cls === 'warn' ? 'amber' : 'green';
      const rest = lim - spent;

      return `
        <article class="budget-card ${cls}">
          <div class="record-top-line" style="justify-content:space-between;">
            <strong>${escapeHtml(cat)}</strong>
            <span class="pill ${fillCls === 'coral' ? 'pill-coral' : fillCls === 'amber' ? 'pill-amber' : 'pill-green'}">${pct}%</span>
          </div>
          <div class="record-meta">
            <span>Gasto: <strong>${formatCurrency(spent)}</strong></span>
            <span>Limite: <strong>${formatCurrency(lim)}</strong></span>
          </div>
          <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${barPct}%"></div></div>
          <div class="card-subtitle">${rest >= 0 ? `Ainda pode gastar ${formatCurrency(rest)}` : `Passou ${formatCurrency(Math.abs(rest))} do limite`}</div>
          <div class="record-actions">
            <button class="btn btn-outline btn-sm" data-action="edit-orc" data-cat="${escapeHtml(cat)}" type="button">Editar limite</button>
            <button class="btn btn-danger-outline btn-sm" data-action="delete-orc" data-cat="${escapeHtml(cat)}" type="button">Remover</button>
          </div>
        </article>
      `;
    }).join('');
  }

  /* ABA 4: METAS FINANCEIRAS */
  function renderMetas() {
    const totGuardado = state.metas.reduce((s, m) => s + (Number(m.atual) || 0), 0);
    const totObjetivo = state.metas.reduce((s, m) => s + (Number(m.objetivo) || 0), 0);
    const totFalta = Math.max(0, totObjetivo - totGuardado);

    document.getElementById('metas-stat-guardado').textContent = formatCurrency(totGuardado);
    document.getElementById('metas-stat-objetivo').textContent = formatCurrency(totObjetivo);
    document.getElementById('metas-stat-falta').textContent = formatCurrency(totFalta);

    const listEl = document.getElementById('metas-list');
    if (!state.metas.length) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><strong>Nenhuma meta criada ainda</strong><p>Crie sua Reserva de Emergência ou objetivos clicando em "+ Nova Meta".</p></div>`;
      return;
    }

    listEl.innerHTML = state.metas.map((m) => {
      const atual = Number(m.atual) || 0;
      const obj = Math.max(1, Number(m.objetivo) || 1);
      const pct = Math.min(100, Math.round((atual / obj) * 100));
      const falta = Math.max(0, obj - atual);

      let prazoTxt = '';
      if (m.prazo && falta > 0) {
        const diffDays = diffDaysFromToday(m.prazo);
        const meses = Math.max(1, Math.ceil(diffDays / 30));
        prazoTxt = `📅 Prazo: ${formatDateBR(m.prazo)} • Guardar ~<strong>${formatCurrency(falta / meses)}/mês</strong>`;
      } else if (falta <= 0) {
        prazoTxt = '🎉 Meta alcançada!';
      }

      return `
        <article class="goal-card">
          <div class="record-top-line" style="justify-content:space-between;">
            <strong>🏆 ${escapeHtml(m.nome)}</strong>
            <span class="pill ${pct >= 100 ? 'pill-green' : 'pill-navy'}">${pct}%</span>
          </div>
          <div class="record-meta">
            <span>Guardado: <strong style="color:var(--green)">${formatCurrency(atual)}</strong></span>
            <span>Objetivo: <strong>${formatCurrency(obj)}</strong></span>
          </div>
          <div class="progress-track"><div class="progress-fill ${pct >= 100 ? 'green' : 'gold'}" style="width:${pct}%"></div></div>
          ${prazoTxt ? `<div class="card-subtitle">${prazoTxt}</div>` : ''}
          <div class="record-actions">
            <button class="btn btn-green btn-sm" data-action="aportar-meta" data-id="${m.id}" type="button">+ Aportar</button>
            <button class="btn btn-outline btn-sm" data-action="edit-meta" data-id="${m.id}" type="button">Editar</button>
            <button class="btn btn-danger-outline btn-sm" data-action="delete-meta" data-id="${m.id}" type="button">Excluir</button>
          </div>
        </article>
      `;
    }).join('');
  }

  /* ABA 5: CONTAS E ALERTAS */
  function renderContas() {
    const alerts = getUpcomingAlerts();
    document.getElementById('contas-alerts-count').textContent = alerts.length;
    const alertsEl = document.getElementById('contas-alerts-list');
    alertsEl.innerHTML = alerts.length
      ? alerts.map(renderAlertItemHtml).join('')
      : `<div class="alert-empty"><span>✓</span><span>Tudo em dia nos próximos 7 dias!</span></div>`;

    const pendentes = state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.status === 'pendente')
      .sort((a, b) => (a.dataVencimento || a.data).localeCompare(b.dataVencimento || b.data));

    const pagas = state.lancamentos
      .filter((l) => l.tipo === 'despesa' && l.status === 'pago' && l.data.startsWith(selectedMonth))
      .sort((a, b) => b.data.localeCompare(a.data));

    document.getElementById('contas-pendentes-count').textContent = pendentes.length;
    document.getElementById('contas-pagas-count').textContent = pagas.length;

    const pendEl = document.getElementById('contas-pendentes-list');
    pendEl.innerHTML = !pendentes.length
      ? `<div class="empty-state"><p>Nenhuma conta pendente!</p></div>`
      : pendentes.map((l) => {
          const due = l.dataVencimento || l.data;
          const badge = getRelativeDayBadge(diffDaysFromToday(due));
          return `
            <article class="record-card">
              <div class="record-main">
                <div class="record-top-line">
                  <span class="record-title">${escapeHtml(l.descricao)}</span>
                  <span class="pill ${badge.pillClass}">${escapeHtml(badge.label)}</span>
                </div>
                <div class="record-meta">
                  <span>⏰ Vence ${formatDateBR(due)}</span>
                  <span>${escapeHtml(l.formaPagamento || l.categoria)}</span>
                </div>
              </div>
              <div class="record-right">
                <div class="record-price coral">${formatCurrency(l.valor)}</div>
                <button class="btn btn-green btn-sm" data-action="mark-pago" data-id="${l.id}" type="button">✓ Pagar</button>
              </div>
            </article>
          `;
        }).join('');

    const pagasEl = document.getElementById('contas-pagas-list');
    pagasEl.innerHTML = !pagas.length
      ? `<div class="empty-state"><p>Nenhuma conta paga neste mês.</p></div>`
      : pagas.map((l) => `
          <article class="record-card">
            <div class="record-main">
              <div class="record-top-line">
                <span class="record-title">${escapeHtml(l.descricao)}</span>
                <span class="pill pill-green">Pago</span>
              </div>
              <div class="record-meta"><span>📅 ${formatDateBR(l.data)}</span><span>${escapeHtml(l.categoria)}</span></div>
            </div>
            <div class="record-right"><div class="record-price">${formatCurrency(l.valor)}</div></div>
          </article>
        `).join('');
  }

  /* Formulários */
  function populateLancCategories(tipo, selected = null) {
    const cats = tipo === 'receita' ? state.categoriasReceita : state.categoriasDespesa;
    const sel = document.getElementById('lanc-categoria');
    sel.innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    sel.value = selected && cats.includes(selected) ? selected : cats[0];
  }

  function syncLancPaymentUI() {
    const tipo = document.getElementById('lanc-tipo').value;
    const pag = document.getElementById('lanc-pagamento').value;
    const status = document.getElementById('lanc-status').value;
    const isDesp = tipo === 'despesa';
    const isCard = isDesp && isCreditCard(pag);

    document.getElementById('lanc-pagamento-row').classList.toggle('hidden', !isDesp);
    document.getElementById('lanc-fixa-box').classList.toggle('hidden', !isDesp);
    document.getElementById('lanc-parcelas-wrap').classList.toggle('hidden', !isCard);
    const showVenc = isDesp && status === 'pendente';
    document.getElementById('lanc-vencimento-wrap').classList.toggle('hidden', !showVenc);
    document.getElementById('lanc-vencimento').required = showVenc;
  }

  function applyPaymentDefaults() {
    const pag = document.getElementById('lanc-pagamento').value;
    const data = document.getElementById('lanc-data').value || todayStr();
    const st = document.getElementById('lanc-status');
    const venc = document.getElementById('lanc-vencimento');

    if (pag === 'Pix' || pag === 'Débito' || pag === 'Dinheiro') {
      st.value = 'pago';
      venc.value = '';
    } else if (pag === 'Cartão Bradesco') {
      st.value = 'pendente';
      venc.value = nextCardDueDate(data, 8);
    } else if (pag === 'Cartão Mercado Pago') {
      st.value = 'pendente';
      venc.value = nextCardDueDate(data, 10);
    } else {
      st.value = 'pendente';
      if (!venc.value) venc.value = data;
    }
    syncLancPaymentUI();
  }

  function openLancForm(tipo = 'despesa', item = null, defaultFixa = false) {
    const t = item ? item.tipo : tipo;
    document.getElementById('lanc-id').value = item ? item.id : '';
    document.getElementById('lanc-tipo').value = t;
    document.getElementById('modal-lanc-title').textContent = item
      ? (t === 'receita' ? 'Editar Receita' : 'Editar Despesa')
      : (t === 'receita' ? 'Nova Receita' : 'Nova Despesa');

    const valInput = document.getElementById('lanc-valor');
    valInput.className = `input ${t === 'receita' ? 'input-highlight-green' : 'input-highlight-coral'}`;
    document.getElementById('btn-submit-lanc').className = `btn ${t === 'receita' ? 'btn-green' : 'btn-coral'}`;

    populateLancCategories(t, item ? item.categoria : null);
    document.getElementById('lanc-descricao').value = item ? item.descricao : '';
    valInput.value = item ? item.valor : '';
    document.getElementById('lanc-data').value = item ? item.data : todayStr();

    const basePag = item && item.formaPagamento ? item.formaPagamento.split('(')[0].trim() : (defaultFixa ? 'Boleto / Conta Fixa' : 'Pix');
    const pagSel = document.getElementById('lanc-pagamento');
    pagSel.value = [...pagSel.options].some((o) => o.value === basePag) ? basePag : 'Pix';
    document.getElementById('lanc-parcelas').value = item && item.parcelas ? String(item.parcelas) : '1';
    document.getElementById('lanc-status').value = item ? item.status : (defaultFixa ? 'pendente' : 'pago');
    document.getElementById('lanc-vencimento').value = item && item.dataVencimento ? item.dataVencimento : (defaultFixa ? todayStr() : '');
    document.getElementById('lanc-fixa').checked = item ? Boolean(item.fixa) : defaultFixa;
    document.getElementById('lanc-obs').value = item ? (item.obs || '') : '';
    document.getElementById('new-cat-box').classList.add('hidden');
    syncLancPaymentUI();
    openModal('modal-lancamento');
  }

  /* Google Sheets Sync, .ics, CSV & Backup JSON */
  function loadSheetsConfig() {
    try {
      const raw = localStorage.getItem(SHEETS_CONFIG_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return { url: String(p.url || '').trim(), autoSync: p.autoSync !== false, lastSync: p.lastSync || '' };
      }
    } catch (e) {}
    return { url: '', autoSync: true, lastSync: '' };
  }

  function saveSheetsConfig(cfg) {
    localStorage.setItem(SHEETS_CONFIG_KEY, JSON.stringify(cfg));
    renderSheetsStatus();
  }

  function renderSheetsStatus() {
    const cfg = loadSheetsConfig();
    const u = document.getElementById('sheets-webhook-url');
    const a = document.getElementById('sheets-auto-sync');
    const s = document.getElementById('sheets-sync-status');
    if (u && document.activeElement !== u) u.value = cfg.url;
    if (a) a.checked = cfg.autoSync;
    if (s) {
      s.textContent = !cfg.url
        ? 'Status: não configurado'
        : cfg.lastSync
          ? `Status: conectado • Última sincronização: ${cfg.lastSync}`
          : 'Status: conectado • Pronto para sincronizar';
    }
  }

  function scheduleAutoSheetsSync() {
    const cfg = loadSheetsConfig();
    if (!cfg.url || !cfg.autoSync) return;
    if (sheetsSyncTimer) clearTimeout(sheetsSyncTimer);
    sheetsSyncTimer = setTimeout(() => syncToGoogleSheets(false), 2000);
  }

  async function syncToGoogleSheets(manual = false) {
    const cfg = loadSheetsConfig();
    if (!cfg.url) {
      if (manual) showToast('Cole a URL do Google Apps Script primeiro.', 'error');
      return;
    }
    try {
      await fetch(cfg.url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ app: 'minhas-financas', syncedAt: new Date().toLocaleString('pt-BR'), data: state })
      });
      cfg.lastSync = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
      saveSheetsConfig(cfg);
      localStorage.setItem('minhas_financas_last_23h', todayStr());
      if (manual) showToast('Planilha atualizada no Google Drive!', 'success');
    } catch (e) {
      if (manual) showToast('Erro de conexão ao sincronizar.', 'error');
    }
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCSV(onlyMonth) {
    const list = onlyMonth ? state.lancamentos.filter((l) => l.data.startsWith(selectedMonth)) : state.lancamentos;
    const rows = [
      ['RELATÓRIO — MINHAS FINANÇAS'],
      ['Período', onlyMonth ? formatMonthLabel(selectedMonth) : 'Completo'],
      [],
      ['Data', 'Tipo', 'Descrição', 'Categoria', 'Valor (R$)', 'Forma de Pagamento', 'Parcelas', 'Status', 'Vencimento', 'Observações']
    ];
    list.slice().sort((a, b) => b.data.localeCompare(a.data)).forEach((l) => {
      rows.push([
        formatDateBR(l.data),
        l.tipo === 'receita' ? 'Receita' : 'Despesa',
        l.descricao,
        l.categoria,
        (Number(l.valor) || 0).toFixed(2).replace('.', ','),
        l.formaPagamento || '',
        l.parcelas || 1,
        l.status === 'pago' ? 'Pago' : 'Pendente',
        l.dataVencimento ? formatDateBR(l.dataVencimento) : '',
        l.obs || ''
      ]);
    });
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
    downloadFile(csv, `minhas-financas-${onlyMonth ? selectedMonth : 'completo'}.csv`, 'text/csv;charset=utf-8;');
    showToast('Relatório CSV exportado!', 'success');
  }

  function exportContasICS() {
    const pendentes = state.lancamentos.filter((l) => l.tipo === 'despesa' && l.status === 'pendente');
    if (!pendentes.length) { showToast('Nenhuma conta pendente para sincronizar.', 'error'); return; }
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Minhas Financas//PT-BR', 'CALSCALE:GREGORIAN'];
    pendentes.forEach((l) => {
      const ymd = (l.dataVencimento || l.data).replace(/-/g, '');
      const sum = `Pagar: ${l.descricao} (${formatCurrency(l.valor)})`.replace(/,/g, '\\,');
      lines.push('BEGIN:VEVENT', `UID:${l.id}@minhasfinancas.app`, `DTSTART:${ymd}T060000`, `DTEND:${ymd}T061500`, `SUMMARY:${sum}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${sum}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    downloadFile(lines.join('\r\n'), 'contas-minhas-financas-06h.ics', 'text/calendar;charset=utf-8');
    showToast(`${pendentes.length} conta(s) prontas p/ Calendário do iPhone!`, 'success');
  }

  /* Eventos */
  function bindEvents() {
    document.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
    document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.goto)));

    const mi = document.getElementById('global-month-input');
    mi.value = selectedMonth;
    mi.addEventListener('change', () => { if (mi.value) { selectedMonth = mi.value; renderAll(); } });
    document.getElementById('btn-prev-month').addEventListener('click', () => { selectedMonth = shiftMonthStr(selectedMonth, -1); mi.value = selectedMonth; renderAll(); });
    document.getElementById('btn-next-month').addEventListener('click', () => { selectedMonth = shiftMonthStr(selectedMonth, 1); mi.value = selectedMonth; renderAll(); });

    document.getElementById('btn-nova-receita').addEventListener('click', () => openLancForm('receita'));
    document.getElementById('btn-nova-despesa').addEventListener('click', () => openLancForm('despesa'));
    document.getElementById('btn-nova-conta-fixa').addEventListener('click', () => openLancForm('despesa', null, true));
    document.getElementById('btn-novo-limite').addEventListener('click', () => {
      syncCategoryFilters();
      document.getElementById('orc-limite').value = '';
      openModal('modal-orcamento');
    });
    document.getElementById('btn-nova-meta').addEventListener('click', () => {
      document.getElementById('modal-meta-title').textContent = 'Nova Meta Financeira';
      document.getElementById('meta-id').value = '';
      document.getElementById('meta-nome').value = '';
      document.getElementById('meta-objetivo').value = '';
      document.getElementById('meta-atual').value = '0';
      document.getElementById('meta-prazo').value = '';
      openModal('modal-meta');
    });

    ['btn-open-data-desktop', 'btn-open-data-mobile'].forEach((id) => {
      document.getElementById(id).addEventListener('click', () => { renderSheetsStatus(); openModal('modal-data'); });
    });

    document.querySelectorAll('.modal-close').forEach((b) => b.addEventListener('click', closeAllModals));
    document.getElementById('modal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'modal-backdrop') closeAllModals(); });

    document.getElementById('lanc-pagamento').addEventListener('change', applyPaymentDefaults);
    document.getElementById('lanc-data').addEventListener('change', () => {
      const p = document.getElementById('lanc-pagamento').value;
      if (p === 'Cartão Bradesco' || p === 'Cartão Mercado Pago') applyPaymentDefaults();
    });
    document.getElementById('lanc-status').addEventListener('change', syncLancPaymentUI);

    document.getElementById('btn-toggle-new-cat').addEventListener('click', () => {
      document.getElementById('new-cat-box').classList.toggle('hidden');
    });
    document.getElementById('btn-save-new-cat').addEventListener('click', () => {
      const inp = document.getElementById('new-cat-input');
      const name = inp.value.trim();
      if (!name) return;
      const tipo = document.getElementById('lanc-tipo').value;
      const arr = tipo === 'receita' ? state.categoriasReceita : state.categoriasDespesa;
      if (!arr.includes(name)) { arr.push(name); saveState(); }
      populateLancCategories(tipo, name);
      inp.value = '';
      document.getElementById('new-cat-box').classList.add('hidden');
      showToast(`Categoria "${name}" criada!`, 'success');
    });

    // Submit Lançamento
    document.getElementById('form-lancamento').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('lanc-id').value;
      const tipo = document.getElementById('lanc-tipo').value;
      const valor = parseFloat(document.getElementById('lanc-valor').value);
      const rawPag = document.getElementById('lanc-pagamento').value;
      const card = tipo === 'despesa' && isCreditCard(rawPag);
      const parcelas = card ? (parseInt(document.getElementById('lanc-parcelas').value, 10) || 1) : 1;
      const formaPagamento = tipo === 'receita' ? '' : (card && parcelas > 1 ? `${rawPag} (${parcelas}x de ${formatCurrency(valor / parcelas)})` : rawPag);
      const status = document.getElementById('lanc-status').value;

      const rec = {
        id: id || uid(),
        tipo,
        descricao: document.getElementById('lanc-descricao').value.trim(),
        categoria: document.getElementById('lanc-categoria').value,
        valor,
        data: document.getElementById('lanc-data').value,
        formaPagamento,
        parcelas,
        status,
        dataVencimento: tipo === 'despesa' && status === 'pendente' ? document.getElementById('lanc-vencimento').value : '',
        fixa: tipo === 'despesa' && document.getElementById('lanc-fixa').checked,
        obs: document.getElementById('lanc-obs').value.trim()
      };

      if (id) state.lancamentos = state.lancamentos.map((l) => (l.id === id ? rec : l));
      else state.lancamentos.push(rec);

      saveState(); closeAllModals(); renderAll();
      showToast(id ? 'Lançamento atualizado!' : 'Lançamento salvo!', 'success');
    });

    // Submit Orçamento
    document.getElementById('form-orcamento').addEventListener('submit', (e) => {
      e.preventDefault();
      const cat = document.getElementById('orc-categoria').value;
      const lim = parseFloat(document.getElementById('orc-limite').value);
      if (cat && lim > 0) {
        state.orcamentos[cat] = lim;
        saveState(); closeAllModals(); renderAll();
        showToast(`Limite de ${cat} salvo!`, 'success');
      }
    });

    // Submit Meta
    document.getElementById('form-meta').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('meta-id').value;
      const rec = {
        id: id || uid(),
        nome: document.getElementById('meta-nome').value.trim(),
        objetivo: parseFloat(document.getElementById('meta-objetivo').value),
        atual: parseFloat(document.getElementById('meta-atual').value) || 0,
        prazo: document.getElementById('meta-prazo').value
      };
      if (id) state.metas = state.metas.map((m) => (m.id === id ? rec : m));
      else state.metas.push(rec);
      saveState(); closeAllModals(); renderAll();
      showToast('Meta salva!', 'success');
    });

    // Submit Aporte
    document.getElementById('form-aporte').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = document.getElementById('aporte-meta-id').value;
      const val = parseFloat(document.getElementById('aporte-valor').value) || 0;
      const m = state.metas.find((x) => x.id === id);
      if (m && val > 0) {
        m.atual = Number(((Number(m.atual) || 0) + val).toFixed(2));
        saveState(); closeAllModals(); renderAll();
        showToast(`+${formatCurrency(val)} guardado em "${m.nome}"!`, 'success');
      }
    });

    // Filtros
    ['lanc-filter-period', 'lanc-filter-tipo', 'lanc-filter-category', 'lanc-filter-status'].forEach((id) => {
      document.getElementById(id).addEventListener('change', renderLancamentos);
    });

    // Delegação de ações
    document.querySelector('.content-area').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const { action, id, cat } = btn.dataset;

      if (action === 'mark-pago') {
        const item = state.lancamentos.find((l) => l.id === id);
        if (!item) return;
        item.status = 'pago';
        if (item.fixa && item.tipo === 'despesa') {
          const nextDue = addMonthsToDate(item.dataVencimento || item.data, 1);
          state.lancamentos.push({ ...item, id: uid(), data: nextDue, dataVencimento: nextDue, status: 'pendente' });
          showToast(`Conta paga! Próxima gerada para ${formatDateBR(nextDue)}.`, 'success');
        } else {
          showToast('Marcado como Pago!', 'success');
        }
        saveState(); renderAll();
      } else if (action === 'edit-lanc') {
        const item = state.lancamentos.find((l) => l.id === id);
        if (item) openLancForm(item.tipo, item);
      } else if (action === 'delete-lanc') {
        if (confirm('Deseja excluir este lançamento?')) {
          state.lancamentos = state.lancamentos.filter((l) => l.id !== id);
          saveState(); renderAll(); showToast('Excluído.');
        }
      } else if (action === 'edit-orc') {
        syncCategoryFilters();
        document.getElementById('orc-categoria').value = cat;
        document.getElementById('orc-limite').value = state.orcamentos[cat] || '';
        openModal('modal-orcamento');
      } else if (action === 'delete-orc') {
        delete state.orcamentos[cat];
        saveState(); renderAll(); showToast('Limite removido.');
      } else if (action === 'aportar-meta') {
        const m = state.metas.find((x) => x.id === id);
        if (m) {
          document.getElementById('aporte-meta-id').value = m.id;
          document.getElementById('aporte-meta-desc').textContent = `Meta: ${m.nome} (Guardado: ${formatCurrency(m.atual)} de ${formatCurrency(m.objetivo)})`;
          document.getElementById('aporte-valor').value = '';
          openModal('modal-aporte');
        }
      } else if (action === 'edit-meta') {
        const m = state.metas.find((x) => x.id === id);
        if (m) {
          document.getElementById('modal-meta-title').textContent = 'Editar Meta';
          document.getElementById('meta-id').value = m.id;
          document.getElementById('meta-nome').value = m.nome;
          document.getElementById('meta-objetivo').value = m.objetivo;
          document.getElementById('meta-atual').value = m.atual;
          document.getElementById('meta-prazo').value = m.prazo || '';
          openModal('modal-meta');
        }
      } else if (action === 'delete-meta') {
        if (confirm('Excluir esta meta?')) {
          state.metas = state.metas.filter((m) => m.id !== id);
          saveState(); renderAll(); showToast('Meta excluída.');
        }
      }
    });

    // Notificações, .ics, CSV, Backup, Sheets
    document.getElementById('btn-export-ics-contas').addEventListener('click', exportContasICS);
    document.getElementById('btn-enable-notifs').addEventListener('click', async () => {
      if (!('Notification' in window)) { showToast('Use o botão ".ics" para alertas na tela bloqueada!', 'default'); return; }
      const perm = await Notification.requestPermission();
      showToast(perm === 'granted' ? 'Avisos ativados!' : 'Permissão negada.', perm === 'granted' ? 'success' : 'error');
    });
    document.getElementById('btn-export-csv-month').addEventListener('click', () => exportCSV(true));
    document.getElementById('btn-export-csv-all').addEventListener('click', () => exportCSV(false));
    document.getElementById('btn-backup-json').addEventListener('click', () => {
      downloadFile(JSON.stringify({ app: 'minhas-financas', version: 1, exportedAt: new Date().toISOString(), data: state }, null, 2), `backup-financas-${todayStr()}.json`, 'application/json');
      showToast('Backup JSON baixado!', 'success');
    });
    document.getElementById('input-restore-json').addEventListener('change', (e) => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const p = JSON.parse(String(r.result));
          state = normalizeState(p.data || p);
          saveState(); renderAll(); closeAllModals();
          showToast('Backup restaurado!', 'success');
        } catch (err) { showToast('Arquivo JSON inválido.', 'error'); }
      };
      r.readAsText(f); e.target.value = '';
    });
    document.getElementById('btn-save-sheets-url').addEventListener('click', () => {
      const url = document.getElementById('sheets-webhook-url').value.trim();
      const autoSync = document.getElementById('sheets-auto-sync').checked;
      if (url && !url.startsWith('https://script.google.com/')) { showToast('URL deve começar com https://script.google.com/...', 'error'); return; }
      const prev = loadSheetsConfig();
      saveSheetsConfig({ url, autoSync, lastSync: prev.lastSync || '' });
      showToast(url ? 'Conexão salva!' : 'Conexão removida.', 'success');
      if (url) syncToGoogleSheets(true);
    });
    document.getElementById('btn-sync-sheets-now').addEventListener('click', () => syncToGoogleSheets(true));
    document.getElementById('btn-clear-all').addEventListener('click', () => {
      if (confirm('Apagar TODOS os dados financeiros?')) {
        state = normalizeState({}); saveState(); renderAll(); closeAllModals(); showToast('Dados zerados.');
      }
    });
  }

  // Pré-preenchimento rápido via Apple Pay / Atalhos do iPhone
  // Exemplo: ?novo=despesa&valor=45,90&loja=Supermercado&cartao=Bradesco
  function parseBRCurrencyParam(raw) {
    if (!raw) return '';
    let cleaned = String(raw).replace(/[^\d.,]/g, '').trim();
    if (!cleaned) return '';
    if (cleaned.includes(',') && cleaned.includes('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(',', '.');
    }
    const num = parseFloat(cleaned);
    return Number.isNaN(num) || num <= 0 ? '' : num.toFixed(2);
  }

  function guessCategoryFromMerchant(merchant) {
    const m = String(merchant || '').toLowerCase();
    if (/supermercado|mercado|padaria|a[çc]ougue|ifood|restaurante|lanchonete|pizza|caf[eé]|hortifruti|atacad/.test(m)) return 'Alimentação';
    if (/posto|combust|gasolina|etanol|uber|99|estacionamento|ped[aá]gio|oficina|auto/.test(m)) return 'Transporte';
    if (/farm[aá]cia|drogaria|drogasil|raia|pacheco|cl[ií]nica|hospital|m[eé]dico|odonto|lab/.test(m)) return 'Saúde';
    if (/netflix|spotify|amazon|apple|google|youtube|globoplay|disney|prime/.test(m)) return 'Assinaturas';
    if (/cinema|bar|show|viagem|hotel|pousada|ingresso/.test(m)) return 'Lazer';
    if (/curso|escola|faculdade|livro|livraria/.test(m)) return 'Educação';
    return state.categoriasDespesa[0] || 'Outros';
  }

  function matchCardFromParam(cardParam) {
    const c = String(cardParam || '').toLowerCase();
    if (!c) return 'Outro Cartão';
    if (c.includes('bradesco')) return 'Cartão Bradesco';
    if (c.includes('mercado')) return 'Cartão Mercado Pago';
    if (c.includes('nubank') || c.includes('nu ')) return 'Cartão Nubank';
    if (c.includes('d[eé]bito') || c.includes('debito')) return 'Débito';
    if (c.includes('pix')) return 'Pix';
    return 'Outro Cartão';
  }

  function checkApplePayShortcutParams() {
    const params = new URLSearchParams(window.location.search);
    const novo = params.get('novo');
    const valorRaw = params.get('valor');
    const lojaRaw = params.get('loja');
    const cartaoRaw = params.get('cartao');

    if (!novo && !valorRaw && !lojaRaw) return;

    const tipo = novo === 'receita' ? 'receita' : 'despesa';
    switchTab('lancamentos');
    openLancForm(tipo);

    if (lojaRaw) {
      document.getElementById('lanc-descricao').value = lojaRaw.trim();
      if (tipo === 'despesa') {
        const guessed = guessCategoryFromMerchant(lojaRaw);
        if (state.categoriasDespesa.includes(guessed)) {
          document.getElementById('lanc-categoria').value = guessed;
        }
      }
    }

    const parsedVal = parseBRCurrencyParam(valorRaw);
    if (parsedVal) {
      document.getElementById('lanc-valor').value = parsedVal;
    }

    if (tipo === 'despesa' && cartaoRaw) {
      document.getElementById('lanc-pagamento').value = matchCardFromParam(cartaoRaw);
      applyPaymentDefaults();
    }

    // Limpa os parâmetros da URL para não reabrir ao recarregar
    if (window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
    showToast('Dados do Apple Pay preenchidos! Confira e toque em Salvar.', 'success');
  }

  // Inicialização
  bindEvents();
  renderAll();
  checkApplePayShortcutParams();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  const params = new URLSearchParams(window.location.search);
  if (params.get('backup') === '1' || (new Date().getHours() >= 23 && localStorage.getItem('minhas_financas_last_23h') !== todayStr())) {
    syncToGoogleSheets(params.get('backup') === '1');
  }
})();
