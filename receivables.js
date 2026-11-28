// Cuentas por cobrar: saldos por cliente, crédito a 30 días y estado de cuenta imprimible.
// Admin y secretaria ven todos los clientes; el vendedor solo los suyos (lo decide la base de datos).

const money = (lang, value) => new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'}).format(Number(value ?? 0));
const methodLabel = (t, m) => ({cash:t('Efectivo','Cash'), check:t('Cheque','Check'), zelle:'Zelle'})[m] ?? m;
const stateLabel = (t, s) => ({pending:t('Por verificar','Pending'), verified:t('Verificado','Verified'), rejected:t('Rechazado','Rejected')})[s] ?? s;

export async function creditSummary(ctx, customerId) {
  const {t2:t, lang} = ctx;
  const c = await ctx.db.rpc('lc_customer_credit', {p_customer_id: Number(customerId)});
  if (!c) return null;
  const parts = [c.tipo_pago === 'contado' ? t('Cliente de contado','Cash customer') : t('Cliente de crédito (30 días)','Credit customer (30 days)')];
  parts.push(t('Saldo: ','Balance: ') + money(lang, c.saldo));
  if (Number(c.vencido) > 0) parts.push(t('Vencido: ','Overdue: ') + money(lang, c.vencido));
  if (c.limite_credito != null) parts.push(t('Límite: ','Limit: ') + money(lang, c.limite_credito) + ' · ' + t('Disponible: ','Available: ') + money(lang, c.disponible));
  let warning = '';
  if (c.bloqueado) warning = Number(c.facturas_vencidas) > 0
    ? t('Tiene facturas vencidas: no se le puede vender a crédito hasta que pague.','Has overdue invoices: no credit sales until paid.')
    : t('Llegó a su límite de crédito.','Credit limit reached.');
  return {data: c, text: parts.join(' · '), warning};
}

function printStatement(ctx, s) {
  const {t2:t, lang} = ctx;
  const popup = window.open('', '_blank');
  if (!popup) { ctx.notify(t('Permite ventanas emergentes para imprimir.','Allow pop-ups to print.'), {error:true}); return; }
  const d = popup.document;
  const mk = (tag, text, attrs = {}) => { const n = d.createElement(tag); if (text != null) n.textContent = String(text); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const tableOf = (headers, rows) => {
    const tb = mk('table'); const hr = mk('tr'); headers.forEach(h => hr.append(mk('th', h))); tb.append(mk('thead')); tb.tHead.append(hr);
    const body = mk('tbody'); rows.forEach(r => { const tr = mk('tr'); r.forEach(c => tr.append(mk('td', c))); body.append(tr); }); tb.append(body); return tb;
  };
  d.title = t('Estado de cuenta','Account statement') + ' - ' + s.customer.nombre;
  const style = mk('style', 'body{font-family:system-ui,sans-serif;margin:24px;color:#1d1518}h1{color:#9b1c35;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin:12px 0 20px;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}th{background:#f7f3f4}.tot{font-size:16px;font-weight:700}.due{color:#9b1c35;font-weight:700}@media print{button{display:none}}');
  d.head.append(style);
  const open = s.facturas.filter(f => Number(f.saldo) > 0);
  const total = open.reduce((a, f) => a + Number(f.saldo), 0);
  const overdue = open.filter(f => f.vencida).reduce((a, f) => a + Number(f.saldo), 0);
  const btn = mk('button', t('Imprimir / Guardar PDF','Print / Save PDF')); btn.addEventListener('click', () => popup.print());
  d.body.append(btn, mk('h1', 'La Constancia'), mk('h2', t('Estado de cuenta','Account statement')),
    mk('p', s.customer.nombre + ' · #' + s.customer.id), mk('p', [s.customer.direccion, s.customer.telefono].filter(Boolean).join(' · ')),
    mk('p', t('Fecha: ','Date: ') + s.fecha + ' · ' + (s.customer.tipo_pago === 'contado' ? t('Contado','Cash') : t('Crédito a 30 días','30-day credit'))),
    mk('p', t('Saldo total: ','Total balance: ') + money(lang, total), {class:'tot'}),
    ...(overdue > 0 ? [mk('p', t('Vencido: ','Overdue: ') + money(lang, overdue), {class:'due'})] : []),
    mk('h3', t('Facturas pendientes','Open invoices')),
    tableOf([t('Factura','Invoice'), t('Fecha','Date'), t('Vence','Due'), t('Total','Total'), t('Saldo','Balance'), ''],
      open.map(f => ['#' + f.factura, f.fecha, f.vence, money(lang, f.total), money(lang, f.saldo), f.vencida ? t('VENCIDA','OVERDUE') : ''])),
    mk('h3', t('Pagos recibidos','Payments received')),
    tableOf([t('Fecha','Date'), t('Factura','Invoice'), t('Forma de pago','Method'), t('Referencia','Reference'), t('Monto','Amount'), t('Estado','Status')],
      s.pagos.map(p => [p.fecha, '#' + p.factura, methodLabel(t, p.metodo), p.referencia || '', money(lang, p.monto), stateLabel(t, p.estado)])));
  try { popup.setTimeout(() => popup.print(), 200); } catch {}
}

function creditEditor(ctx, row, done) {
  const {el, t2:t, db} = ctx;
  const tipo = el('select', {}, el('option', {value:'credito'}, t('Crédito a 30 días','30-day credit')), el('option', {value:'contado'}, t('Contado','Cash')));
  tipo.value = row.tipo_pago || 'credito';
  const limite = el('input', {type:'number', min:'0', step:'0.01', inputmode:'decimal', placeholder:t('Sin límite','No limit'), value: row.limite_credito ?? ''});
  const notas = el('textarea', {maxlength:'1000', rows:'3'}); notas.value = row.notas ?? '';
  const alert = el('p', {role:'alert', class:'notice error', hidden:true});
  const save = el('button', {type:'submit', class:'primary'}, t('Guardar','Save'));
  const cancel = el('button', {type:'button'}, t('Cancelar','Cancel'));
  const syncLimit = () => { limite.disabled = tipo.value === 'contado'; if (limite.disabled) limite.value = ''; };
  tipo.addEventListener('change', syncLimit); syncLimit();
  const form = el('form', {class:'panel stack'},
    el('h3', {}, t('Crédito de ','Credit for ') + row.nombre),
    el('label', {}, t('Forma de pago del cliente','Customer payment terms'), tipo),
    el('label', {}, t('Límite de crédito (USD, vacío = sin límite)','Credit limit (USD, empty = no limit)'), limite),
    el('label', {}, t('Notas','Notes'), notas), alert, el('div', {class:'actions'}, save, cancel));
  cancel.addEventListener('click', () => done(false));
  form.addEventListener('submit', async e => {
    e.preventDefault(); alert.hidden = true; save.disabled = true;
    try {
      const value = limite.value.trim() === '' ? null : Math.round(Number(limite.value) * 100) / 100;
      if (value !== null && !(value >= 0)) throw new Error('limit');
      await db.rpc('lc_set_customer_credit', {p_customer_id: Number(row.customer_id), p_tipo_pago: tipo.value, p_limite_credito: value, p_notas: notas.value});
      ctx.notify(t('Crédito actualizado.','Credit updated.')); done(true);
    } catch { alert.hidden = false; alert.textContent = t('No se pudo guardar. Revisa el límite y la conexión.','Could not save. Check the limit and your connection.'); }
    finally { save.disabled = false; }
  });
  return form;
}

export async function mountReceivables(ctx, host) {
  const {el, t2:t, db, lang, role} = ctx;
  const rows = await db.rpc('lc_receivables', {});
  const list = Array.isArray(rows) ? rows : [];
  const sum = key => list.reduce((a, r) => a + Number(r[key] ?? 0), 0);
  const stats = el('div', {class:'stats'},
    el('div', {class:'card'}, el('p', {class:'muted'}, t('Total por cobrar','Total receivable')), el('h2', {}, money(lang, sum('saldo')))),
    el('div', {class:'card stat-danger'}, el('p', {class:'muted'}, t('Vencido','Overdue')), el('h2', {}, money(lang, sum('vencido')))),
    el('div', {class:'card stat-gold'}, el('p', {class:'muted'}, t('Vence esta semana','Due this week')), el('h2', {}, money(lang, sum('vence_semana')))));
  const search = el('input', {type:'search', placeholder:t('Buscar cliente o teléfono','Search customer or phone')});
  const filter = el('select', {},
    el('option', {value:''}, t('Todos con saldo','All with balance')),
    el('option', {value:'overdue'}, t('Solo vencidos','Overdue only')),
    el('option', {value:'week'}, t('Vencen esta semana','Due this week')));
  const sellers = [...new Map(list.filter(r => r.vendedor_id).map(r => [r.vendedor_id, r.vendedor || ('#' + r.vendedor_id)])).entries()];
  const seller = el('select', {}, el('option', {value:''}, t('Todos los vendedores','All salespeople')), ...sellers.map(([id, name]) => el('option', {value:id}, name)));
  const editorHost = el('div');
  const tbody = el('tbody');
  const table = el('div', {class:'ops-scroll'}, el('table', {class:'ops-table'},
    el('thead', {}, el('tr', {}, ...[t('Cliente','Customer'), t('Tipo','Terms'), t('Saldo','Balance'), t('Vencido','Overdue'), t('Vence esta semana','Due this week'), t('Desde','Since'), t('Días vencido','Days overdue'), ''].map(h => el('th', {scope:'col'}, h)))),
    tbody));
  const empty = el('p', {class:'muted'}, t('No hay saldos pendientes.','No outstanding balances.'));
  const draw = () => {
    const q = search.value.trim().toLowerCase(), digits = q.replace(/\D/g, '');
    const shown = list.filter(r => (!q || String(r.nombre ?? '').toLowerCase().includes(q) || (digits.length >= 3 && String(r.telefono ?? '').replace(/\D/g, '').includes(digits)))
      && (!filter.value || (filter.value === 'overdue' ? Number(r.vencido) > 0 : Number(r.vence_semana) > 0))
      && (!seller.value || r.vendedor_id === seller.value));
    tbody.replaceChildren(...shown.map(r => {
      const statement = el('button', {type:'button', class:'small'}, t('Estado de cuenta','Statement'));
      statement.addEventListener('click', async () => {
        statement.disabled = true;
        try { printStatement(ctx, await db.rpc('lc_customer_statement', {p_customer_id: Number(r.customer_id)})); }
        catch { ctx.notify(t('No se pudo abrir el estado de cuenta.','Could not open the statement.'), {error:true}); }
        finally { statement.disabled = false; }
      });
      const actions = [statement];
      if (role === 'admin') {
        const edit = el('button', {type:'button', class:'small'}, t('Crédito','Credit'));
        edit.addEventListener('click', async () => {
          let details = r;
          try { const c = await db.rpc('lc_customer_credit', {p_customer_id: Number(r.customer_id)}); details = {...r, notas: c?.notas}; } catch {}
          editorHost.replaceChildren(creditEditor(ctx, details, changed => { editorHost.replaceChildren(); if (changed) ctx.refresh(); }));
          editorHost.scrollIntoView({behavior:'smooth'});
        });
        actions.push(edit);
      }
      const overdue = Number(r.vencido) > 0;
      return el('tr', {},
        el('td', {}, el('strong', {}, r.nombre ?? ('#' + r.customer_id)), el('div', {class:'muted'}, [r.telefono, r.vendedor].filter(Boolean).join(' · '))),
        el('td', {}, r.tipo_pago === 'contado' ? t('Contado','Cash') : t('Crédito','Credit')),
        el('td', {}, money(lang, r.saldo)),
        el('td', {class: overdue ? 'error' : ''}, overdue ? money(lang, r.vencido) : '—'),
        el('td', {}, Number(r.vence_semana) > 0 ? money(lang, r.vence_semana) : '—'),
        el('td', {}, r.desde ?? ''),
        el('td', {}, Number(r.dias_vencido) > 0 ? String(r.dias_vencido) : '—'),
        el('td', {}, el('div', {class:'actions'}, ...actions)));
    }));
    empty.hidden = shown.length > 0;
  };
  [search, filter, seller].forEach(n => n.addEventListener(n === search ? 'input' : 'change', draw));
  const printList = el('button', {type:'button'}, t('Imprimir reporte','Print report'));
  printList.addEventListener('click', () => window.print());
  host.append(stats,
    el('div', {class:'toolbar no-print'}, search, filter, ...(role === 'vendedor' ? [] : [seller]), printList),
    editorHost, table, empty);
  if (role === 'admin') {
    // Any customer (with or without balance) can be set to cash or credit here.
    let all = [];
    try { all = await db.list('Clientes', {select:'id,Nombre_cliente,tipo_pago,limite_credito', order:'Nombre_cliente.asc', limit:'2000'}); } catch {}
    if (Array.isArray(all) && all.length) {
      const pick = el('select', {}, el('option', {value:''}, t('Elegir cliente…','Choose customer…')),
        ...all.map(c => el('option', {value:String(c.id)}, (c.Nombre_cliente ?? '') + ' · ' + (c.tipo_pago === 'contado' ? t('Contado','Cash') : t('Crédito','Credit')))));
      const go = el('button', {type:'button'}, t('Configurar crédito','Set up credit'));
      go.addEventListener('click', async () => {
        const c = all.find(x => String(x.id) === pick.value); if (!c) return;
        let notas = null; try { notas = (await db.rpc('lc_customer_credit', {p_customer_id: Number(c.id)}))?.notas; } catch {}
        editorHost.replaceChildren(creditEditor(ctx, {customer_id:String(c.id), nombre:c.Nombre_cliente, tipo_pago:c.tipo_pago, limite_credito:c.limite_credito, notas},
          changed => { editorHost.replaceChildren(); if (changed) ctx.refresh(); }));
      });
      host.append(el('div', {class:'panel no-print'}, el('h3', {}, t('Contado o crédito por cliente','Cash or credit per customer')),
        el('p', {class:'muted'}, t('Los clientes de crédito con facturas vencidas o sobre su límite no pueden comprar a crédito; solo el administrador puede vender en ese caso.','Credit customers with overdue invoices or over their limit cannot buy on credit; only the administrator can sell in that case.')),
        el('div', {class:'toolbar'}, pick, go)));
    }
  }
  draw();
}
