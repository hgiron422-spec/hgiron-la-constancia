// "Camiones": la oficina carga el camión de cada vendedor, ve el día de todos (reporte diario)
// y el administrador arma el plan semanal de visitas (lunes a viernes).
import {fmt, todayNY, renderDay, truckView} from './midia.js';

function loadEditor(ctx, day, products, sellerId, onSaved, stock = null) {
  const {el, t2:t, db} = ctx, f = fmt(ctx);
  if (day.truck_close) return el('p', {class:'notice'}, t('Este día ya se cerró; la carga no se puede cambiar.','This day is closed; the load cannot change.'));
  const byId = new Map((day.truck ?? []).map(l => [String(l.product_id), l]));
  const search = el('input', {type:'search', placeholder:t('Buscar producto…','Search product…')});
  const rows = products.map(p => {
    const cur = byId.get(String(p.id));
    const input = el('input', {type:'number', min:'0', step:'0.001', inputmode:'decimal', value: cur ? String(Number(cur.loaded)) : '', placeholder:'0', 'aria-label':t('Cantidad de ','Quantity of ') + p.name});
    const sold = cur ? Number(cur.sold) : 0;
    const tracked = stock && Object.prototype.hasOwnProperty.call(stock, String(p.id));
    const inStock = tracked ? Number(stock[String(p.id)] ?? 0) + (cur ? Number(cur.loaded) : 0) : null;
    const stockNote = tracked ? el('span', {class: inStock > 0 ? 'muted' : 'diff-bad'}, '🏬 ' + t('Disponible en bodega: ','Available in warehouse: ') + f.qty(inStock)) : null;
    if (tracked) input.max = String(inStock);
    const row = el('div', {class:'load-row'}, el('div', {}, el('strong', {}, p.name), stockNote, sold ? el('span', {class:'muted'}, t('Ya vendido: ','Already sold: ') + f.qty(sold)) : null), input);
    return {p, input, row, sold};
  });
  search.addEventListener('input', () => { const q = search.value.trim().toLowerCase(); rows.forEach(r => { r.row.hidden = q && !r.p.name.toLowerCase().includes(q); }); });
  const total = el('p', {class:'ops-estimate'});
  const recount = () => { const n = rows.reduce((a, r) => a + Number(r.input.value || 0), 0); total.textContent = t('Total cargado: ','Total loaded: ') + f.qty(n) + ' ' + t('unidades','units'); };
  rows.forEach(r => r.input.addEventListener('input', recount)); recount();
  const alert = el('p', {role:'alert', class:'notice error', hidden:true});
  const save = el('button', {type:'submit', class:'primary'}, t('Guardar carga del camión','Save truck load'));
  const form = el('form', {class:'load-form'},
    el('p', {class:'muted'}, t('Escribe cuánto lleva de cada producto. Deja vacío lo que no lleva. Puedes corregir durante el día (no puede quedar menos de lo ya vendido). Los productos con inventario en bodega se descuentan de bodega al guardar, y lo que regresa al cerrar el día vuelve a bodega.',
      'Enter how much of each product goes on the truck. Leave blank what is not carried. You can correct it during the day (never below what was already sold). Products tracked in the warehouse are deducted when you save, and what comes back at close returns to the warehouse.')),
    search, el('div', {class:'load-list'}, ...rows.map(r => r.row)), total, alert, save);
  form.addEventListener('submit', async e => {
    e.preventDefault(); alert.hidden = true; save.disabled = true;
    try {
      const items = rows.filter(r => Number(r.input.value || 0) > 0).map(r => ({product_id: String(r.p.id), quantity: String(Math.round(Number(r.input.value) * 1000) / 1000)}));
      await db.rpc('lc_truck_set_load', {p_seller_id: Number(sellerId), p_day: day.day, p_items: items});
      ctx.notify(t('Carga guardada.','Load saved.')); onSaved();
    } catch (error) {
      alert.hidden = false;
      alert.textContent = error?.code === 'P0033' ? t('No hay suficiente en bodega (producto vigente). Disponible → ','Not enough in the warehouse (unexpired stock). Available → ') + (error.details || '')
        : error?.code === 'P0032' ? t('No puede quedar menos de lo que ya se vendió. Revisa los productos marcados con "Ya vendido".','The load cannot be below what was already sold. Check products marked "Already sold".')
        : error?.code === 'P0031' ? t('Este día ya se cerró.','This day is already closed.') : t('No se pudo guardar. Revisa las cantidades y la conexión.','Could not save. Check quantities and your connection.');
    } finally { save.disabled = false; }
  });
  return form;
}

function weekPlanner(ctx, sellers) {
  const {el, t2:t, db} = ctx, f = fmt(ctx);
  const pick = el('select', {}, el('option', {value:''}, t('Elige un vendedor…','Choose a salesperson…')), ...sellers.map(s => el('option', {value:s.seller.id}, s.seller.name)));
  const board = el('div', {class:'week-board'});
  const draw = async () => {
    board.replaceChildren();
    if (!pick.value) return;
    board.append(el('p', {class:'muted'}, t('Cargando…','Loading…')));
    let plan = [];
    try { plan = await db.rpc('lc_week_plan', {p_seller_id: Number(pick.value)}); } catch { board.replaceChildren(el('p', {class:'notice error'}, t('No se pudo cargar el plan.','Could not load the plan.'))); return; }
    const cols = [1, 2, 3, 4, 5, null].map(d => ({d, items: plan.filter(c => (c.weekday ?? null) === d || (d === null && (c.weekday == null || c.weekday > 5)))}));
    board.replaceChildren(...cols.map(col => el('div', {class:'week-col' + (col.d === null ? ' none' : '')},
      el('header', {}, el('strong', {}, col.d ? f.dayName(col.d) : t('Sin día','No day')), el('span', {class:'tag'}, String(col.items.length))),
      ...col.items.map(c => {
        const sel = el('select', {'aria-label':t('Día de ','Day for ') + c.nombre},
          el('option', {value:''}, t('Sin día','No day')), ...[1, 2, 3, 4, 5, 6].map(n => el('option', {value:String(n)}, f.dayName(n))));
        sel.value = c.weekday ? String(c.weekday) : '';
        sel.addEventListener('change', async () => {
          sel.disabled = true;
          try { await db.rpc('lc_set_customer_weekday', {p_customer_id: Number(c.customer_id), p_weekday: sel.value ? Number(sel.value) : null}); ctx.notify(t('Día actualizado: ','Day updated: ') + c.nombre); await draw(); }
          catch { ctx.notify(t('No se pudo cambiar el día.','Could not change the day.'), {error:true}); sel.disabled = false; }
        });
        return el('div', {class:'week-item'}, el('strong', {}, c.nombre), el('span', {class:'muted'}, [c.ruta, c.parada != null && '#' + c.parada].filter(Boolean).join(' · ')), sel);
      }),
      !col.items.length && el('p', {class:'muted small-note'}, t('Nadie este día','Nobody this day')))));
  };
  pick.addEventListener('change', draw);
  return el('div', {}, el('p', {class:'muted'}, t('Elige el día de visita de cada cliente. Al abrir la app, el vendedor ve automáticamente los clientes de ese día, en el orden de su ruta.',
    'Choose each customer’s visit day. When the salesperson opens the app, they automatically see that day’s customers in route order.')), pick, board);
}

export async function mountTrucks(ctx, host) {
  const {el, t2:t, db, role} = ctx, f = fmt(ctx);
  const dayInput = el('input', {type:'date', value: todayNY(), 'aria-label':t('Día','Day')});
  const top = el('div', {class:'toolbar no-print'}, el('label', {}, t('Día','Day'), dayInput),
    el('button', {type:'button', onclick:() => window.print()}, '🖨 ' + t('Imprimir reporte del día','Print daily report')));
  const overview = el('div', {class:'seller-grid'});
  const detail = el('div', {});
  const totals = el('div', {});
  let products = [];
  try { products = (await db.list('lc_products', {select:'id,name,active', order:'name.asc', limit:'1000'})).filter(p => p.active !== false); } catch {}

  async function openSeller(s) {
    detail.replaceChildren(el('p', {class:'muted'}, t('Cargando…','Loading…')));
    const [day, stock] = await Promise.all([db.rpc('lc_my_day', {p_day: dayInput.value, p_seller_id: Number(s.seller.id)}), db.rpc('lc_warehouse_stock', {}).catch(() => null)]);
    const wrap = el('div', {class:'seller-detail'});
    const back = el('button', {type:'button', class:'no-print'}, '← ' + t('Todos los vendedores','All salespeople'));
    back.addEventListener('click', () => { detail.replaceChildren(); overview.scrollIntoView({behavior:'smooth'}); });
    wrap.append(back);
    if (products.length) wrap.append(el('section', {class:'panel day-section'},
      el('header', {class:'section-head'}, el('span', {class:'section-icon', 'aria-hidden':'true'}, '📦'),
        el('div', {}, el('h2', {}, t('Cargar el camión de ','Load the truck of ') + s.seller.name), el('p', {class:'muted'}, f.longDate(day.day)))),
      loadEditor(ctx, day, products, s.seller.id, () => openSeller(s).then(load), stock)));
    renderDay(ctx, wrap, day, {readOnly:true, sellerId:Number(s.seller.id), onChange:() => openSeller(s).then(load)});
    detail.replaceChildren(wrap);
    wrap.scrollIntoView({behavior:'smooth'});
  }

  async function load() {
    overview.replaceChildren(el('p', {class:'muted'}, t('Cargando…','Loading…')));
    const data = await db.rpc('lc_sellers_day', {p_day: dayInput.value});
    const sellers = data?.sellers ?? [];
    const sum = k => sellers.reduce((a, s) => a + Number(k(s) ?? 0), 0);
    totals.replaceChildren(el('div', {class:'kpis'},
      ...[[t('Ventas del día','Day’s sales'), f.money(sum(s => s.sales?.total))],
          [t('Efectivo','Cash'), f.money(sum(s => s.payments?.cash))],
          [t('Cheques','Checks'), f.money(sum(s => s.payments?.check))],
          [t('Zelle','Zelle'), f.money(sum(s => s.payments?.zelle))],
          [t('A crédito','On credit'), f.money(sum(s => s.sales?.credit))],
          [t('Descuentos','Discounts'), f.money(sum(s => s.sales?.discounts))]]
        .map(([label, value]) => el('div', {class:'kpi'}, el('div', {class:'kpi-text'}, el('span', {class:'kpi-label'}, label), el('strong', {class:'kpi-value'}, value))))));
    overview.replaceChildren(...sellers.map(s => {
      const loaded = (s.truck ?? []).reduce((a, l) => a + Number(l.loaded), 0), sold = (s.truck ?? []).reduce((a, l) => a + Number(l.sold), 0);
      const diff = Number(s.truck_close?.total_difference ?? 0);
      const paid = Number(s.payments?.cash ?? 0) + Number(s.payments?.check ?? 0) + Number(s.payments?.zelle ?? 0);
      const open = el('button', {type:'button', class:'soft-primary no-print'}, role === 'admin' || role === 'secretaria' || role === 'bodega' ? t('Ver día y cargar camión','View day & load truck') : t('Ver','View'));
      open.addEventListener('click', () => openSeller(s).catch(() => ctx.notify(t('No se pudo abrir.','Could not open.'), {error:true})));
      return el('article', {class:'card seller-card'},
        el('div', {class:'seller-top'}, el('div', {class:'avatar', 'aria-hidden':'true'}, String(s.seller.name ?? '?').charAt(0).toUpperCase()),
          el('div', {}, el('h3', {}, s.seller.name), el('span', {class:'muted'}, s.stops + ' ' + t('clientes hoy','customers today')))),
        el('div', {class:'stop-tags'},
          el('span', {class:'tag ' + (s.truck_loaded ? 'tag-sold' : 'tag-pending')}, s.truck_loaded ? '🚚 ' + t('Cargado','Loaded') : '🚚 ' + t('Sin carga','Not loaded')),
          s.truck_close ? el('span', {class:'tag ' + (diff === 0 ? 'tag-sold' : 'tag-danger')}, diff === 0 ? '🏁 ' + t('Cerrado, cuadra','Closed, balanced') : '⚠️ ' + t('Diferencia ','Difference ') + f.qty(diff)) : el('span', {class:'tag'}, t('Sin cerrar','Not closed')),
          s.cash_close ? el('span', {class:'tag tag-sold'}, '💵 ' + t('Cobros cuadrados','Cash reconciled')) : null),
        el('dl', {class:'seller-stats'},
          el('div', {}, el('dt', {}, t('Ventas','Sales')), el('dd', {}, f.money(s.sales?.total))),
          el('div', {}, el('dt', {}, t('Cobrado','Collected')), el('dd', {}, f.money(paid))),
          el('div', {}, el('dt', {}, t('Visitas','Visits')), el('dd', {}, s.visited + '/' + s.stops)),
          el('div', {}, el('dt', {}, t('Producto','Product')), el('dd', {}, loaded ? f.qty(sold) + '/' + f.qty(loaded) : '—'))),
        open);
    }));
    if (!sellers.length) overview.append(el('p', {class:'muted'}, t('Todavía no hay vendedores.','No salespeople yet.')));
    return sellers;
  }

  dayInput.addEventListener('change', () => { detail.replaceChildren(); load().catch(() => {}); });
  host.append(top,
    el('section', {class:'panel day-section'}, el('header', {class:'section-head'}, el('span', {class:'section-icon', 'aria-hidden':'true'}, '📊'),
      el('div', {}, el('h2', {}, t('Reporte del día','Daily report')), el('p', {class:'muted'}, t('Ventas, cobros por forma de pago, crédito, descuentos, producto y diferencias de todos los vendedores.','Sales, payments by method, credit, discounts, product and differences for every salesperson.')))),
      totals, overview),
    detail);
  const sellers = await load();
  if (role === 'admin') host.append(el('section', {class:'panel day-section no-print'}, el('header', {class:'section-head'}, el('span', {class:'section-icon', 'aria-hidden':'true'}, '🗓️'),
    el('div', {}, el('h2', {}, t('Plan semanal de rutas','Weekly route plan')), el('p', {class:'muted'}, t('Lunes a viernes, cliente por cliente.','Monday to Friday, customer by customer.')))),
    weekPlanner(ctx, sellers)));
}
