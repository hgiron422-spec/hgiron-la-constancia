// "Mi día": todo el día del vendedor en una sola pantalla.
// Ruta de hoy en orden, camión (cargado / vendido / queda), ventas y cobros, y cierre con diferencias.
// También lo usa "Camiones" (oficina) para ver el día de cualquier vendedor.

const DAYS_ES = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const DAYS_EN = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function fmt(ctx) {
  const lang = ctx.lang === 'en' ? 'en-US' : 'es-US';
  const usd = new Intl.NumberFormat(lang, {style:'currency', currency:'USD'});
  const qty = new Intl.NumberFormat(lang, {maximumFractionDigits:3});
  return {
    money: v => usd.format(Number(v ?? 0)),
    qty: v => qty.format(Number(v ?? 0)),
    longDate: iso => { const s = new Intl.DateTimeFormat(lang, {weekday:'long', day:'numeric', month:'long', timeZone:'UTC'}).format(new Date(iso + 'T12:00:00Z')); return s.charAt(0).toUpperCase() + s.slice(1); },
    dayName: n => (ctx.lang === 'en' ? DAYS_EN : DAYS_ES)[n] ?? '',
  };
}

export function todayNY() {
  const p = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
  return p; // YYYY-MM-DD
}

const mapUrl = s => (s.latitude != null && s.longitude != null)
  ? 'https://www.google.com/maps/search/?api=1&query=' + s.latitude + ',' + s.longitude
  : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.direccion || '');

function greeting(t) {
  const h = Number(new Intl.DateTimeFormat('en-US', {hour:'numeric', hour12:false, timeZone:'America/New_York'}).format(new Date()));
  return h < 12 ? t('Buenos días','Good morning') : h < 19 ? t('Buenas tardes','Good afternoon') : t('Buenas noches','Good evening');
}

function ring(el, value, total) {
  const pct = total > 0 ? Math.min(1, value / total) : 0;
  const r = 26, c = 2 * Math.PI * r;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('class', 'ring'); svg.setAttribute('aria-hidden', 'true');
  const mk = (cls, extra = {}) => { const n = document.createElementNS(ns, 'circle'); n.setAttribute('cx', '32'); n.setAttribute('cy', '32'); n.setAttribute('r', String(r)); n.setAttribute('class', cls); for (const [k, v] of Object.entries(extra)) n.setAttribute(k, v); return n; };
  svg.append(mk('ring-track'), mk('ring-value', {'stroke-dasharray': String(c), 'stroke-dashoffset': String(c * (1 - pct)), transform:'rotate(-90 32 32)'}));
  return el('div', {class:'ring-wrap'}, svg, el('span', {class:'ring-label'}, Math.round(pct * 100) + '%'));
}

export function kpis(ctx, day) {
  const {el, t2:t} = ctx, f = fmt(ctx);
  const route = day.route ?? [];
  const visited = route.filter(s => s.visited).length;
  const paid = Number(day.payments?.cash ?? 0) + Number(day.payments?.check ?? 0) + Number(day.payments?.zelle ?? 0);
  const loaded = (day.truck ?? []).reduce((a, l) => a + Number(l.loaded), 0);
  const sold = (day.truck ?? []).reduce((a, l) => a + Number(l.sold), 0);
  const tile = (label, value, sub, extra) => el('div', {class:'kpi'}, el('div', {class:'kpi-text'}, el('span', {class:'kpi-label'}, label), el('strong', {class:'kpi-value'}, value), sub && el('span', {class:'kpi-sub'}, sub)), extra);
  return el('div', {class:'kpis'},
    tile(t('Ventas de hoy','Sales today'), f.money(day.sales?.total), (day.sales?.orders ?? 0) + ' ' + t('pedidos','orders')),
    tile(t('Cobrado hoy','Collected today'), f.money(paid), (day.payments?.count ?? 0) + ' ' + t('cobros','payments')),
    tile(t('Visitas','Visits'), visited + ' / ' + route.length, t('clientes de hoy','customers today'), ring(el, visited, route.length)),
    tile(t('Camión','Truck'), loaded ? f.qty(loaded - sold) : '—', loaded ? t('quedan de ','left of ') + f.qty(loaded) : t('sin carga','not loaded'), loaded ? ring(el, sold, loaded) : null));
}

function stepper(ctx, day) {
  const {el, t2:t} = ctx;
  const route = day.route ?? [];
  const steps = [
    [t('Carga del camión','Truck load'), day.truck_loaded ? 'done' : 'todo', day.truck_loaded ? t('Lista','Ready') : t('Pendiente en oficina','Pending at office')],
    [t('Ruta y ventas','Route & sales'), route.length && route.every(s => s.visited) ? 'done' : route.some(s => s.visited) ? 'doing' : 'todo',
      route.filter(s => s.visited).length + ' ' + t('de','of') + ' ' + route.length + ' ' + t('visitados','visited')],
    [t('Cobros','Payments'), day.cash_close ? 'done' : (day.payments?.count ? 'doing' : 'todo'), day.cash_close ? t('Cuadrados','Reconciled') : t('Cuadrar en Cobros','Reconcile in Payments')],
    [t('Cierre del camión','Truck close'), day.truck_close ? 'done' : 'todo', day.truck_close ? t('Cerrado','Closed') : t('Al final del día','End of day')],
  ];
  return el('ol', {class:'stepper'}, ...steps.map(([name, state, note], i) =>
    el('li', {class:'step ' + state}, el('span', {class:'step-dot'}, state === 'done' ? '✓' : String(i + 1)), el('div', {}, el('strong', {}, name), el('span', {class:'muted'}, note)))));
}

function routeTimeline(ctx, day, {readOnly = false} = {}) {
  const {el, t2:t} = ctx, f = fmt(ctx);
  const route = day.route ?? [];
  if (!route.length) {
    return el('div', {class:'empty-state'}, el('div', {class:'empty-icon', 'aria-hidden':'true'}, '🗺️'),
      el('h3', {}, t('Hoy no hay clientes en la ruta','No customers on today’s route')),
      el('p', {class:'muted'}, t('El administrador asigna a cada cliente un día de visita (lunes a viernes) en Camiones → Plan semanal. Mientras tanto, abajo están tus clientes sin día fijo.',
        'The administrator assigns each customer a visit day (Mon–Fri) in Trucks → Weekly plan. Meanwhile, your customers without a fixed day are listed below.')));
  }
  const next = route.findIndex(s => !s.visited);
  return el('ol', {class:'timeline'}, ...route.map((s, i) => {
    const state = s.sold ? 'sold' : s.visited ? 'visited' : i === next ? 'next' : 'pending';
    const stateLabel = {sold: (s.delivered ? t('Entregado ✓','Delivered ✓') : (s.to_deliver ?? []).length ? t('Vendido · por entregar','Sold · to deliver') : t('Con venta','Sold')) + (Number(s.order_total) ? ' · ' + f.money(s.order_total) : ''), visited: t('Visitado sin venta','Visited, no sale'), next: t('Siguiente','Next'), pending: t('Pendiente','Pending')}[state];
    const phone = String(s.telefono ?? '').replace(/[^\d+]/g, '');
    const actions = el('div', {class:'stop-actions'},
      phone.length >= 7 && el('a', {href:'tel:' + phone}, '📞 ' + t('Llamar','Call')),
      (s.direccion || s.latitude != null) && el('a', {href:mapUrl(s), target:'_blank', rel:'noopener'}, '📍 ' + t('Mapa','Map')));
    if (!readOnly && (s.to_deliver ?? []).length) {
      const deliver = el('button', {type:'button', class:'deliver-btn'}, '✅ ' + t('Entregado','Delivered'));
      deliver.addEventListener('click', async () => {
        const n = s.to_deliver.length;
        if (!confirm(t('¿Confirmas que ya entregaste ','Confirm you delivered ') + (n > 1 ? n + t(' pedidos a ',' orders to ') : t('el pedido a ','the order to ')) + s.nombre + '?')) return;
        deliver.disabled = true;
        try { for (const o of s.to_deliver) await ctx.db.rpc('lc_mark_delivered', {p_order_id: Number(o.id)}); ctx.notify(t('Entregado: ','Delivered: ') + s.nombre); ctx.refresh(); }
        catch { deliver.disabled = false; ctx.notify(t('No se pudo marcar como entregado. Revisa la señal.','Could not mark as delivered. Check your signal.'), {error:true}); }
      });
      actions.append(deliver);
    }
    if (!readOnly) {
      const order = el('button', {type:'button', class:'soft-primary'}, '🧾 ' + t('Pedido','Order'));
      order.addEventListener('click', () => ctx.go('orders', {customerId: s.customer_id}));
      const visit = el('button', {type:'button'}, '✔ ' + t('Visita','Visit'));
      visit.addEventListener('click', () => ctx.go('visits'));
      actions.append(order, visit);
    }
    const owes = Number(s.vencido) > 0 ? el('span', {class:'tag tag-danger'}, t('Vencido ','Overdue ') + f.money(s.vencido))
      : Number(s.saldo) > 0 ? el('span', {class:'tag tag-gold'}, t('Debe ','Owes ') + f.money(s.saldo)) : null;
    return el('li', {class:'stop ' + state},
      el('span', {class:'stop-dot'}, s.sold ? '✓' : String(i + 1)),
      el('article', {class:'stop-card'},
        el('div', {class:'stop-head'}, el('h3', {}, s.nombre ?? ('#' + s.customer_id)), el('span', {class:'tag tag-' + state}, stateLabel)),
        el('p', {class:'meta'}, [s.ruta && t('Ruta ','Route ') + s.ruta, s.parada != null && t('Parada ','Stop ') + s.parada].filter(Boolean).join(' · ') || t('Sin ruta con nombre','No named route')),
        s.direccion && el('p', {class:'meta'}, s.direccion),
        el('div', {class:'stop-tags'}, el('span', {class:'tag'}, s.tipo_pago === 'contado' ? t('Contado','Cash') : t('Crédito 30 días','30-day credit')), owes),
        s.notas && el('p', {class:'stop-note'}, '📝 ' + s.notas),
        actions));
  }));
}

export function truckView(ctx, day) {
  const {el, t2:t} = ctx, f = fmt(ctx);
  const lines = day.truck ?? [];
  if (!lines.length) {
    return el('div', {class:'empty-state'}, el('div', {class:'empty-icon', 'aria-hidden':'true'}, '🚚'),
      el('h3', {}, t('El camión todavía no tiene carga','The truck has no load yet')),
      el('p', {class:'muted'}, t('En la mañana, la oficina registra lo que llevas en el camión. Desde ese momento, cada venta "Entrega hoy" lo descuenta solo y aquí ves cuánto te queda.',
        'Each morning the office records what you carry. From then on, every "Deliver today" sale deducts it automatically and you see what is left here.')));
  }
  return el('div', {class:'truck-list'}, ...lines.map(l => {
    const loaded = Number(l.loaded), sold = Number(l.sold), left = loaded - sold;
    const pct = loaded > 0 ? Math.min(100, Math.round(sold / loaded * 100)) : 100;
    const diff = l.difference == null ? null : Number(l.difference);
    return el('div', {class:'truck-line' + (left <= 0 ? ' empty' : left / Math.max(loaded, 1) < .2 ? ' low' : '')},
      el('div', {class:'truck-top'}, el('strong', {}, l.name), el('span', {class:'truck-left'}, left > 0 ? t('Quedan ','Left ') + f.qty(left) : t('Agotado','Sold out'))),
      el('div', {class:'bar', role:'progressbar', 'aria-valuemin':'0', 'aria-valuemax':String(loaded), 'aria-valuenow':String(sold)}, el('span', {style:{width:pct + '%'}})),
      el('div', {class:'truck-sub muted'}, t('Vendido ','Sold ') + f.qty(sold) + t(' de ',' of ') + f.qty(loaded) + t(' cargados',' loaded'),
        l.returned != null ? ' · ' + t('Regresó ','Returned ') + f.qty(l.returned) : '',
        diff != null ? el('span', {class: diff === 0 ? 'diff-ok' : 'diff-bad'}, ' · ' + (diff === 0 ? t('Cuadra ✓','Balanced ✓') : t('Diferencia ','Difference ') + f.qty(diff))) : ''));
  }));
}

export function closeForm(ctx, day, {sellerId = null, onDone}) {
  const {el, t2:t, db} = ctx, f = fmt(ctx);
  const lines = day.truck ?? [];
  if (day.truck_close) {
    const total = Number(day.truck_close.total_difference ?? 0);
    return el('div', {class:'close-done ' + (total === 0 ? 'ok' : 'bad')},
      el('div', {class:'empty-icon', 'aria-hidden':'true'}, total === 0 ? '🏁' : '⚠️'),
      el('h3', {}, total === 0 ? t('Día cerrado: todo cuadra','Day closed: everything balances') : t('Día cerrado con diferencias','Day closed with differences')),
      el('p', {class:'muted'}, total === 0 ? t('Lo que salió = lo vendido + lo que regresó.','Loaded = sold + returned.')
        : t('Las diferencias quedaron marcadas para que la oficina las revise. Están en cada producto arriba.','Differences were flagged for the office to review. See each product above.')),
      day.truck_close.notes && el('p', {}, '📝 ' + day.truck_close.notes));
  }
  if (!lines.length) return el('p', {class:'muted'}, t('Cuando haya carga en el camión podrás cerrar el día aquí.','Once the truck is loaded you can close the day here.'));
  const rows = lines.map(l => {
    const expected = Number(l.loaded) - Number(l.sold);
    const input = el('input', {type:'number', min:'0', step:'0.001', inputmode:'decimal', value:String(Math.max(expected, 0)), 'aria-label':t('Regresó de ','Returned of ') + l.name});
    const diff = el('span', {class:'diff-ok'}, t('Cuadra ✓','Balanced ✓'));
    const update = () => {
      const r = Number(input.value || 0), d = Math.round((expected - r) * 1000) / 1000;
      diff.className = d === 0 ? 'diff-ok' : 'diff-bad';
      diff.textContent = d === 0 ? t('Cuadra ✓','Balanced ✓') : d > 0 ? t('Faltan ','Missing ') + f.qty(d) : t('Sobran ','Extra ') + f.qty(-d);
    };
    input.addEventListener('input', update);
    return {l, input, row: el('div', {class:'close-row'},
      el('div', {}, el('strong', {}, l.name), el('span', {class:'muted'}, t('Debe regresar ','Should return ') + f.qty(Math.max(expected, 0)))),
      el('label', {class:'close-input'}, t('Regresó','Returned'), input), diff)};
  });
  const notes = el('textarea', {rows:'2', maxlength:'1000', placeholder:t('Notas (opcional): producto dañado, cambios, etc.','Notes (optional): damaged product, exchanges, etc.')});
  const alert = el('p', {role:'alert', class:'notice error', hidden:true});
  const submit = el('button', {type:'submit', class:'primary'}, t('Cerrar el día del camión','Close the truck day'));
  const form = el('form', {class:'close-form'},
    el('p', {class:'muted'}, t('Cuenta lo que regresa en el camión. La app compara: salió − vendido − regresó. Si algo no cuadra, queda marcado para la oficina. Lo que regresa vuelve al inventario de bodega.',
      'Count what comes back on the truck. The app compares: loaded − sold − returned. Anything that does not balance is flagged for the office. Returned product goes back to warehouse stock.')),
    ...rows.map(r => r.row), notes, alert, submit);
  form.addEventListener('submit', async e => {
    e.preventDefault(); alert.hidden = true;
    if (!globalThis.confirm?.(t('¿Cerrar el día? Después ya no se puede cambiar la carga ni vender con este camión hoy.','Close the day? Afterwards the load cannot change and no more truck sales today.'))) return;
    submit.disabled = true;
    try {
      await db.rpc('lc_truck_close', {p_day: day.day, p_returns: rows.map(r => ({product_id: r.l.product_id, returned: Number(r.input.value || 0)})), p_notes: notes.value, p_seller_id: sellerId});
      ctx.notify(t('Día cerrado.','Day closed.')); onDone?.();
    } catch (error) {
      alert.hidden = false;
      alert.textContent = error?.code === 'P0031' ? t('Este día ya estaba cerrado.','This day was already closed.') : t('No se pudo cerrar. Revisa las cantidades y la conexión.','Could not close. Check the quantities and your connection.');
    } finally { submit.disabled = false; }
  });
  return form;
}

function moneyBlock(ctx, day) {
  const {el, t2:t} = ctx, f = fmt(ctx);
  const p = day.payments ?? {};
  const go = el('button', {type:'button'}, t('Ir a Cobros','Go to Payments'));
  go.addEventListener('click', () => ctx.go('payments'));
  return el('div', {class:'money-block'},
    el('div', {class:'money-row'}, el('span', {}, '💵 ' + t('Efectivo','Cash')), el('strong', {}, f.money(p.cash))),
    el('div', {class:'money-row'}, el('span', {}, '🧾 ' + t('Cheques','Checks')), el('strong', {}, f.money(p.check))),
    el('div', {class:'money-row'}, el('span', {}, '📱 Zelle'), el('strong', {}, f.money(p.zelle))),
    el('div', {class:'money-row sub'}, el('span', {}, t('Ventas a crédito hoy','Credit sales today')), el('strong', {}, f.money(day.sales?.credit))),
    Number(day.sales?.discounts) > 0 && el('div', {class:'money-row sub'}, el('span', {}, t('Descuentos dados','Discounts given')), el('strong', {}, f.money(day.sales?.discounts))),
    el('p', {class:'muted'}, day.cash_close ? '✓ ' + t('Efectivo y cheques ya cuadrados hoy.','Cash and checks reconciled today.')
      : t('Al terminar, cuadra el efectivo y los cheques en Cobros → Cierre del día.','When you finish, reconcile cash and checks in Payments → Daily close.')),
    !day.cash_close && ctx.role === 'vendedor' && go);
}

function section(ctx, icon, title, subtitle, ...body) {
  const {el} = ctx;
  return el('section', {class:'panel day-section'}, el('header', {class:'section-head'}, el('span', {class:'section-icon', 'aria-hidden':'true'}, icon),
    el('div', {}, el('h2', {}, title), subtitle && el('p', {class:'muted'}, subtitle))), ...body);
}

export function renderDay(ctx, host, day, {readOnly = false, sellerId = null, onChange} = {}) {
  const {el, t2:t} = ctx, f = fmt(ctx);
  const name = day.seller?.name ? String(day.seller.name).split(/[.\s_]/)[0] : '';
  const unscheduled = day.unscheduled ?? [];
  const head = el('div', {class:'day-head'},
    el('div', {}, el('p', {class:'eyebrow-gold'}, f.longDate(day.day)),
      el('h2', {class:'day-title'}, readOnly ? t('El día de ','Day of ') + (day.seller?.name ?? '') : greeting(t) + (name ? ', ' + name.charAt(0).toUpperCase() + name.slice(1) : '')),
      el('p', {class:'muted'}, (day.route?.length ? (day.route.length + ' ' + t('clientes en la ruta de hoy','customers on today’s route')) : t('Sin clientes programados hoy','No customers scheduled today')))),
    el('div', {class:'day-chips'},
      el('span', {class:'tag ' + (day.truck_loaded ? 'tag-sold' : 'tag-pending')}, day.truck_loaded ? '🚚 ' + t('Camión cargado','Truck loaded') : '🚚 ' + t('Sin carga','Not loaded')),
      day.truck_close && el('span', {class:'tag tag-sold'}, '🏁 ' + t('Día cerrado','Day closed'))));
  const week = day.week_counts ? el('div', {class:'week-strip'}, ...[1, 2, 3, 4, 5].map(n => el('span', {class:'week-day' + (Number(day.weekday) === n ? ' today' : '')},
    el('b', {}, f.dayName(n).slice(0, 3)), el('small', {}, String(day.week_counts[n] ?? 0))))) : null;
  host.append(head, kpis(ctx, day), stepper(ctx, day),
    section(ctx, '🗺️', t('Ruta de hoy','Today’s route'), t('En orden de visita. El siguiente cliente está resaltado; los atendidos se marcan solos al hacer el pedido o registrar la visita.','In visit order. The next customer is highlighted; served customers are marked automatically when you place an order or log a visit.'),
      week, routeTimeline(ctx, day, {readOnly}),
      unscheduled.length ? el('details', {class:'unscheduled'}, el('summary', {}, t('Clientes sin día fijo','Customers without a fixed day') + ' (' + unscheduled.length + ')'),
        el('ul', {}, ...unscheduled.map(c => el('li', {}, el('strong', {}, c.nombre), el('span', {class:'muted'}, [c.ruta, c.direccion].filter(Boolean).join(' · ')))))) : null),
    section(ctx, '🚚', t('Mi camión','My truck'), t('Lo que salió en la mañana, lo vendido y lo que queda. Se actualiza con cada pedido "Entrega hoy".','What left this morning, what sold, and what is left. Updates with every "Deliver today" order.'), truckView(ctx, day)),
    section(ctx, '💰', t('Dinero del día','Today’s money'), t('Cobros registrados hoy por forma de pago.','Payments recorded today by method.'), moneyBlock(ctx, day)),
    (!readOnly || ctx.role === 'admin') && section(ctx, '🏁', t('Cierre del camión','Truck close'), t('Último paso del día.','Last step of the day.'), closeForm(ctx, day, {sellerId, onDone:onChange})));
}

export async function mountMyDay(ctx, host) {
  const day = await ctx.db.rpc('lc_my_day', {});
  renderDay(ctx, host, day, {onChange: ctx.refresh});
}
