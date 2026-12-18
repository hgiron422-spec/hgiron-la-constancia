// "Inicio": tablero del administrador al estilo de un programa de contabilidad.
// Facturas pendientes (vencidas / por vencer), pagos de los últimos 30 días, cheques sin depositar,
// gastos del mes por categoría, ganancia aproximada del mes, ventas de 6 meses y banco.
export async function mountHome(ctx, host) {
  const {el, t2:t, db, lang} = ctx;
  const usd = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD', maximumFractionDigits:0});
  const usd2 = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'});
  const ny = d => new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York'}).format(d);
  const now = new Date(), today = ny(now);
  const monthStart = today.slice(0, 8) + '01';
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevStart = ny(prev).slice(0, 8) + '01';
  const prevEnd = ny(new Date(now.getFullYear(), now.getMonth(), 0));
  const days30 = new Date(now.getTime() - 30 * 864e5).toISOString();
  const months6 = new Date(now.getFullYear(), now.getMonth() - 5, 1).toISOString();
  const safe = p => p.catch(() => null);
  const [recv, pays, checks, ledger, ledgerPrev, orders, settings] = await Promise.all([
    safe(db.rpc('lc_receivables', {})),
    safe(db.list('lc_payments', {select:'amount,status,recorded_at', recorded_at:'gte.' + days30, limit:'5000'})),
    safe(db.rpc('lc_checks_on_hand', {})),
    safe(db.rpc('lc_finance_ledger', {p_from: monthStart, p_to: today})),
    safe(db.rpc('lc_finance_ledger', {p_from: prevStart, p_to: prevEnd})),
    safe(db.list('lc_orders', {select:'created_at,total,status', created_at:'gte.' + months6, limit:'10000'})),
    safe(db.list('lc_settings', {select:'key,value'})),
  ]);
  const card = (cls, ...kids) => el('section', {class:'home-card ' + cls}, ...kids);
  const head = (eyebrow, title) => el('div', {class:'home-head'}, eyebrow && el('span', {class:'home-eyebrow'}, eyebrow), el('h2', {}, title));
  const goBtn = (label, section) => { const b = el('button', {type:'button', class:'home-link'}, label + ' →'); b.addEventListener('click', () => ctx.go(section)); return b; };
  const sum = (a, f) => (a ?? []).reduce((s, x) => s + Number(f(x) || 0), 0);

  // 1. Facturas pendientes
  const rec = Array.isArray(recv) ? recv : [];
  const owed = sum(rec, r => r.saldo), overdue = sum(rec, r => r.vencido), notDue = Math.max(0, owed - overdue);
  const nOverdue = rec.filter(r => Number(r.vencido) > 0).length;
  const worst = [...rec].sort((a, b) => Number(b.dias_vencido) - Number(a.dias_vencido) || Number(b.saldo) - Number(a.saldo)).slice(0, 4);
  const pct = owed > 0 ? Math.round(overdue / owed * 100) : 0;
  const pending = card('wide',
    head(t('Hoy','Today'), t('Facturas pendientes','Open invoices')),
    el('strong', {class:'home-big'}, usd.format(owed)),
    el('div', {class:'home-bar', role:'img', 'aria-label':pct + '% ' + t('vencido','overdue')}, el('span', {class:'over', style:{width:pct + '%'}}), el('span', {class:'ok', style:{width:(100 - pct) + '%'}})),
    el('div', {class:'home-split'},
      el('div', {}, el('strong', {class:'over-txt'}, '● ' + usd.format(overdue)), el('span', {class:'muted'}, nOverdue + ' ' + t('clientes con vencido','customers overdue'))),
      el('div', {class:'r'}, el('strong', {}, usd.format(notDue)), el('span', {class:'muted'}, t('aún no vence','not yet due')))),
    el('div', {class:'home-list'}, ...worst.map(r => el('div', {class:'home-row'},
      el('div', {}, el('strong', {}, r.nombre ?? '—'), el('span', {class:'muted'}, Number(r.dias_vencido) > 0 ? t('Vencido hace ','Overdue ') + r.dias_vencido + t(' días',' days') : t('Al corriente','Current'))),
      el('strong', {class: Number(r.vencido) > 0 ? 'over-txt' : ''}, usd.format(Number(r.saldo)))))),
    goBtn(t('Ver cuentas por cobrar','View receivables'), 'cobranza'));

  // 2. Pagos recibidos (30 días) y cheques sin depositar
  const paid = sum((pays ?? []).filter(p => p.status !== 'rejected'), p => p.amount);
  const undeposited = sum(checks, c => c.amount);
  const paidCard = card('',
    head(t('Últimos 30 días','Last 30 days'), t('Pagos recibidos','Payments received')),
    el('strong', {class:'home-big'}, usd.format(paid)),
    el('p', {class:'muted'}, undeposited > 0 ? usd.format(undeposited) + ' ' + t('en cheques sin depositar','in undeposited checks') : t('Todos los cheques depositados ✓','All checks deposited ✓')),
    goBtn(t('Depósitos','Deposits'), 'depositos'));

  // 3. Banco
  const conf = Object.fromEntries((settings ?? []).map(s => [s.key, s.value]));
  const bankName = conf.bank_name || 'Bank of America';
  const bankUrl = conf.bank_url || 'https://www.bankofamerica.com/';
  const bank = card('',
    head(t('Banco','Bank'), t('Cuenta bancaria','Bank account')),
    el('div', {class:'home-row bank-row'}, el('div', {}, el('strong', {}, '🏦 ' + bankName), el('span', {class:'muted'}, t('Depósitos y saldo en la app del banco','Deposits and balance in the bank app'))),
      el('a', {class:'home-link', href:bankUrl, target:'_blank', rel:'noopener'}, t('Abrir','Open') + ' ↗')),
    el('p', {class:'muted home-note'}, t('Para ver el saldo y los movimientos del banco aquí mismo se necesita un servicio de conexión bancaria (como el que usa QuickBooks). Por ahora el botón te lleva directo a tu banco.','Showing bank balance and transactions here needs a bank-connection service (like QuickBooks uses). For now the button takes you straight to your bank.')));

  // 4. Gastos del mes por categoría
  const catNames = {payroll:t('Nómina','Payroll'), rent:t('Alquiler','Rent'), marketing:t('Publicidad','Marketing'), utilities:t('Servicios','Utilities'), supplies:t('Suministros','Supplies'), maintenance:t('Mantenimiento','Maintenance'), transport:t('Transporte','Transport'), other:t('Otros','Other')};
  const exp = ledger?.expenses ?? [], buys = ledger?.purchases ?? [];
  const byCat = new Map();
  for (const e of exp) byCat.set(e.category, (byCat.get(e.category) ?? 0) + Number(e.amount || 0));
  const buyTotal = sum(buys, b => b.amount);
  if (buyTotal) byCat.set('__buys', buyTotal);
  const expTotal = [...byCat.values()].reduce((a, b) => a + b, 0);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const COLORS = ['#9b1c35', '#c9a45c', '#6e1226', '#8a6d2f', '#a8384f'];
  const expenses = card('',
    head(t('Este mes','This month'), t('Gastos','Expenses')),
    el('strong', {class:'home-big'}, usd.format(expTotal)),
    expTotal ? el('div', {class:'home-stack'}, ...cats.map(([k, v], i) => el('span', {style:{width:(v / expTotal * 100) + '%', background:COLORS[i]}, title:k}))) : el('div', {class:'home-stack empty'}),
    el('div', {class:'home-list'}, ...(cats.length ? cats.map(([k, v], i) => el('div', {class:'home-row'},
      el('div', {class:'cat'}, el('i', {style:{background:COLORS[i]}}), el('span', {}, k === '__buys' ? t('Compras de producto','Product purchases') : (catNames[k] ?? k))),
      el('strong', {}, Math.round(v / expTotal * 100) + '%'))) : [el('p', {class:'muted'}, t('Sin gastos registrados este mes.','No expenses recorded this month.'))])),
    goBtn(t('Registrar gastos','Record expenses'), 'resultados'));

  // 5. Ventas del mes y ganancia aproximada
  const live = (orders ?? []).filter(o => !['cancelled','canceled'].includes(o.status));
  const monthOf = o => ny(new Date(o.created_at)).slice(0, 7);
  const salesBy = new Map(); for (const o of live) salesBy.set(monthOf(o), (salesBy.get(monthOf(o)) ?? 0) + Number(o.total || 0));
  const salesNow = salesBy.get(today.slice(0, 7)) ?? 0, salesPrev = salesBy.get(prevStart.slice(0, 7)) ?? 0;
  const prevExp = sum(ledgerPrev?.expenses, e => e.amount) + sum(ledgerPrev?.purchases, b => b.amount);
  const profit = salesNow - expTotal, profitPrev = salesPrev - prevExp;
  const change = profitPrev !== 0 ? Math.round((profit - profitPrev) / Math.abs(profitPrev) * 100) : null;
  const pl = card('',
    head(t('Este mes','This month'), t('Pérdidas y ganancias','Profit & loss')),
    el('strong', {class:'home-big ' + (profit < 0 ? 'over-txt' : 'ok-txt')}, usd.format(profit)),
    el('p', {class:'muted'}, t('Ventas ','Sales ') + usd.format(salesNow) + ' − ' + t('gastos ','expenses ') + usd.format(expTotal)),
    change != null && el('p', {class: change >= 0 ? 'ok-txt' : 'over-txt'}, (change >= 0 ? '↑ ' : '↓ ') + Math.abs(change) + '% ' + t('vs. mes pasado','vs. last month')),
    el('p', {class:'muted home-note'}, t('Aproximado: ventas facturadas menos gastos y compras registrados.','Approximate: invoiced sales minus recorded expenses and purchases.')));

  // 6. Ventas de 6 meses (barras)
  const months = [...Array(6)].map((_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 15); return ny(d).slice(0, 7); });
  const maxM = Math.max(1, ...months.map(m => salesBy.get(m) ?? 0));
  const mName = m => new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'es-US', {month:'short', timeZone:'UTC'}).format(new Date(m + '-15T12:00:00Z'));
  const chart = card('wide',
    head(t('Últimos 6 meses','Last 6 months'), t('Ventas facturadas','Invoiced sales')),
    el('div', {class:'home-chart', role:'img', 'aria-label':t('Ventas por mes','Sales by month')}, ...months.map(m => {
      const v = salesBy.get(m) ?? 0;
      return el('div', {class:'col' + (m === today.slice(0, 7) ? ' now' : '')}, el('span', {class:'val'}, v ? usd.format(v) : ''), el('span', {class:'bar', style:{height: Math.max(2, v / maxM * 100) + '%'}}), el('span', {class:'lbl'}, mName(m)));
    })));

  host.append(el('div', {class:'home-grid'}, pending, paidCard, pl, bank, expenses, chart));
}
