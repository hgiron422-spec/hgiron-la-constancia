// Precios por cliente: cada cliente es una "carpeta" con todos los productos y su precio especial.
// El administrador edita (se guarda solo); el vendedor solo consulta los de sus clientes.
import {customerSearchText} from './customer-number.js';

export async function mountPrices(ctx, host) {
  const {el, t2:t, db, role, lang} = ctx;
  const canEdit = role === 'admin';
  const usd = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'});
  const [customers, products, prices] = await Promise.all([
    db.list('Clientes', {select:'id,Nombre_cliente,Direccion_cliente,Telefono_cliente,id_text:id::text', order:'Nombre_cliente.asc', limit:'2000'}),
    db.list('lc_products', {select:'id,name,price,active', order:'name.asc', limit:'1000'}),
    db.list('lc_customer_prices', {select:'customer_id,product_id,price', limit:'10000'}),
  ]);
  const active = (products ?? []).filter(p => p.active !== false);
  const special = new Map(); // customerId -> Map(productId -> price)
  for (const r of prices ?? []) {
    const c = String(r.customer_id); if (!special.has(c)) special.set(c, new Map());
    special.get(c).set(String(r.product_id), Number(r.price));
  }
  const view = el('div', {});
  const pct = (sp, base) => base > 0 ? Math.round((sp - base) / base * 1000) / 10 : null;

  // ---------- Lista de carpetas ----------
  function showFolders() {
    const search = el('input', {type:'search', autocomplete:'off', placeholder:t('Buscar cliente…','Search customer…'), 'aria-label':t('Buscar cliente','Search customer')});
    const only = el('select', {}, el('option', {value:'all'}, t('Todos los clientes','All customers')), el('option', {value:'with'}, t('Solo con precios especiales','Only with special prices')));
    const grid = el('div', {class:'folder-grid'});
    const draw = () => {
      const q = customerSearchText(search.value);
      const rows = (customers ?? []).filter(c => (!q || customerSearchText([c.Nombre_cliente, c.Direccion_cliente, c.Telefono_cliente].join(' ')).includes(q))
        && (only.value === 'all' || special.get(String(c.id))?.size))
        .sort((a, b) => (special.get(String(b.id))?.size ?? 0) - (special.get(String(a.id))?.size ?? 0) || String(a.Nombre_cliente).localeCompare(String(b.Nombre_cliente), lang));
      grid.replaceChildren(...rows.map(c => {
        const n = special.get(String(c.id))?.size ?? 0;
        const card = el('button', {type:'button', class:'folder' + (n ? ' has' : '')},
          el('span', {class:'folder-icon', 'aria-hidden':'true'}, n ? '📂' : '📁'),
          el('span', {class:'folder-name'}, c.Nombre_cliente ?? ('#' + c.id)),
          el('span', {class:'muted folder-sub'}, c.Direccion_cliente ?? ''),
          el('span', {class:'folder-count' + (n ? '' : ' zero')}, n ? n + ' ' + (n === 1 ? t('precio especial','special price') : t('precios especiales','special prices')) : t('Precios base','Base prices')));
        card.addEventListener('click', () => showFolder(c));
        return card;
      }));
      if (!rows.length) grid.append(el('p', {class:'muted'}, t('No hay clientes con ese nombre.','No customers with that name.')));
    };
    search.addEventListener('input', draw); only.addEventListener('change', draw);
    const withCount = [...special.values()].filter(m => m.size).length;
    view.replaceChildren(
      el('div', {class:'kpis'},
        el('div', {class:'kpi'}, el('div', {class:'kpi-text'}, el('span', {class:'kpi-label'}, t('Clientes con precios especiales','Customers with special prices')), el('strong', {class:'kpi-value'}, String(withCount)))),
        el('div', {class:'kpi'}, el('div', {class:'kpi-text'}, el('span', {class:'kpi-label'}, t('Precios especiales','Special prices')), el('strong', {class:'kpi-value'}, String([...special.values()].reduce((a, m) => a + m.size, 0)))))),
      el('div', {class:'cat-tools'}, el('div', {class:'cust-search'}, search), only),
      grid);
    draw(); search.focus();
  }

  // ---------- Carpeta de un cliente ----------
  function showFolder(c) {
    const cid = String(c.id);
    if (!special.has(cid)) special.set(cid, new Map());
    const mine = special.get(cid);
    const back = el('button', {type:'button', class:'folder-back'}, '← ' + t('Todas las carpetas','All folders'));
    back.addEventListener('click', showFolders);
    const search = el('input', {type:'search', autocomplete:'off', placeholder:t('Buscar producto…','Search product…'), 'aria-label':t('Buscar producto','Search product')});
    const only = el('select', {}, el('option', {value:'all'}, t('Todos los productos','All products')), el('option', {value:'with'}, t('Solo con precio especial','Only special prices')));
    const list = el('div', {class:'price-list'});
    const count = el('span', {class:'folder-count'});
    const paintCount = () => { count.textContent = mine.size + ' ' + (mine.size === 1 ? t('precio especial','special price') : t('precios especiales','special prices')); count.classList.toggle('zero', !mine.size); };
    const save = async (p, input, badge, status, reset) => {
      const raw = input.value.trim().replace(',', '.');
      const base = Number(p.price ?? 0);
      const value = raw === '' ? null : Math.round(Number(raw) * 100) / 100;
      if (value !== null && !(value >= 0)) { status.textContent = '⚠️'; status.title = t('Precio no válido','Invalid price'); return; }
      const current = mine.has(String(p.id)) ? mine.get(String(p.id)) : null;
      if (value === current || (value === base && current === null)) { status.textContent = ''; return; }
      status.textContent = '…';
      try {
        await db.rpc('lc_set_customer_price', {p_customer_id: Number(c.id), p_product_id: Number(p.id), p_price: value === base ? null : value});
        if (value === null || value === base) { mine.delete(String(p.id)); input.value = ''; } else { mine.set(String(p.id), value); input.value = value.toFixed(2); }
        status.textContent = '✓'; setTimeout(() => { if (status.textContent === '✓') status.textContent = ''; }, 1800);
        paintRow(p, input, badge, reset); paintCount();
      } catch { status.textContent = '⚠️'; ctx.notify(t('No se pudo guardar el precio. Revisa la conexión.','Could not save the price. Check your connection.'), {error:true}); }
    };
    const paintRow = (p, input, badge, reset) => {
      const sp = mine.get(String(p.id)), base = Number(p.price ?? 0);
      const row = input.closest('.price-row');
      row?.classList.toggle('special', sp != null);
      if (sp == null) { badge.textContent = t('Precio base','Base price'); badge.className = 'price-badge'; if (reset) reset.hidden = true; return; }
      const d = pct(sp, base);
      badge.textContent = d == null ? t('Especial','Special') : (d > 0 ? '+' : '') + d + '%';
      badge.className = 'price-badge ' + (d != null && d < 0 ? 'down' : 'up');
      if (reset) reset.hidden = false;
    };
    const draw = () => {
      const q = customerSearchText(search.value);
      const rows = active.filter(p => (!q || customerSearchText(p.name).includes(q)) && (only.value === 'all' || mine.has(String(p.id))))
        .sort((a, b) => (mine.has(String(b.id)) ? 1 : 0) - (mine.has(String(a.id)) ? 1 : 0) || a.name.localeCompare(b.name, lang));
      list.replaceChildren(...rows.map(p => {
        const sp = mine.get(String(p.id)), base = Number(p.price ?? 0);
        const input = el('input', {type:'text', inputmode:'decimal', placeholder:base.toFixed(2), value: sp != null ? sp.toFixed(2) : '', 'aria-label':t('Precio de ','Price of ') + p.name, readonly: !canEdit});
        const badge = el('span', {class:'price-badge'});
        const status = el('span', {class:'price-status', 'aria-live':'polite'});
        const reset = canEdit ? el('button', {type:'button', class:'price-reset', title:t('Volver al precio base','Back to base price')}, '↺') : null;
        if (canEdit) {
          input.addEventListener('change', () => save(p, input, badge, status, reset));
          input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
          reset.addEventListener('click', () => { input.value = ''; save(p, input, badge, status, reset); });
        }
        const row = el('div', {class:'price-row'},
          el('div', {class:'price-info'}, el('strong', {}, p.name), el('span', {class:'muted'}, t('Base: ','Base: ') + usd.format(base))),
          badge,
          el('div', {class:'price-input'}, el('span', {'aria-hidden':'true'}, '$'), input, status),
          reset);
        paintRow(p, input, badge, reset);
        return row;
      }));
      if (!rows.length) list.append(el('p', {class:'muted'}, only.value === 'with' ? t('Este cliente todavía no tiene precios especiales.','This customer has no special prices yet.') : t('No hay productos con ese nombre.','No products with that name.')));
    };
    search.addEventListener('input', draw); only.addEventListener('change', draw);
    const printBtn = el('button', {type:'button'}, '🖨 ' + t('Lista de precios','Price list'));
    printBtn.addEventListener('click', () => printList(ctx, c, active, mine, usd));
    const extra = [printBtn];
    if (canEdit) {
      const others = (customers ?? []).filter(x => String(x.id) !== cid && special.get(String(x.id))?.size);
      if (others.length) {
        const from = el('select', {'aria-label':t('Copiar precios de','Copy prices from')}, el('option', {value:''}, t('Copiar precios de otro cliente…','Copy prices from another customer…')),
          ...others.map(x => el('option', {value:String(x.id)}, x.Nombre_cliente + ' (' + special.get(String(x.id)).size + ')')));
        from.addEventListener('change', async () => {
          const src = special.get(from.value); const name = from.selectedOptions[0]?.textContent;
          if (!src || !confirm(t('¿Copiar los ','Copy the ') + src.size + t(' precios especiales de ',' special prices from ') + name + t(' a este cliente? Los precios que ya tenga se reemplazan.',' to this customer? Existing ones are replaced.'))) { from.value = ''; return; }
          from.disabled = true;
          try { for (const [pid, price] of src) { await db.rpc('lc_set_customer_price', {p_customer_id: Number(c.id), p_product_id: Number(pid), p_price: price}); mine.set(pid, price); }
            ctx.notify(t('Precios copiados.','Prices copied.')); paintCount(); draw(); }
          catch { ctx.notify(t('No se pudieron copiar todos los precios.','Could not copy all prices.'), {error:true}); }
          finally { from.disabled = false; from.value = ''; }
        });
        extra.push(from);
      }
    }
    paintCount();
    view.replaceChildren(
      back,
      el('section', {class:'panel folder-open'},
        el('header', {class:'folder-head'}, el('span', {class:'folder-icon big', 'aria-hidden':'true'}, '📂'),
          el('div', {}, el('h2', {}, c.Nombre_cliente), el('p', {class:'muted'}, [c.Direccion_cliente, c.Telefono_cliente].filter(Boolean).join(' · ')), count)),
        el('p', {class:'muted'}, canEdit ? t('Escribe el precio especial y toca fuera o Enter: se guarda solo. Vacío = precio base. ↺ vuelve al precio base.','Type the special price and tap outside or Enter: it saves automatically. Empty = base price. ↺ returns to base.')
          : t('Precios que se le cobran a este cliente.','Prices charged to this customer.')),
        el('div', {class:'cat-tools'}, el('div', {class:'cust-search'}, search), only),
        el('div', {class:'actions'}, ...extra),
        list));
    draw(); window.scrollTo({top:0, behavior:'smooth'});
  }

  host.append(view);
  showFolders();
}

function printList(ctx, c, products, mine, usd) {
  const {t2:t} = ctx;
  const w = window.open('', '_blank'); if (!w) { ctx.notify(t('Permite ventanas emergentes.','Allow pop-ups.'), {error:true}); return; }
  const d = w.document, mk = (tag, text, cls) => { const n = d.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  d.title = t('Lista de precios','Price list') + ' - ' + c.Nombre_cliente;
  d.head.append(mk('style', 'body{font-family:system-ui,sans-serif;margin:24px;color:#1d1518}h1{color:#9b1c35;margin:0}table{width:100%;border-collapse:collapse;margin-top:14px;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}th{background:#f7f3f4}td.r,th.r{text-align:right}tr.sp td{font-weight:700}@media print{button{display:none}}'));
  const tb = mk('table'); const hr = mk('tr'); [t('Producto','Product'), t('Precio','Price')].forEach((h, i) => { const th = mk('th', h); if (i) th.className = 'r'; hr.append(th); }); tb.append(hr);
  for (const p of products) { const sp = mine.get(String(p.id)); const tr = mk('tr', null, sp != null ? 'sp' : ''); const a = mk('td', p.name), b = mk('td', usd.format(sp ?? Number(p.price ?? 0)), 'r'); tr.append(a, b); tb.append(tr); }
  const btn = mk('button', t('Imprimir','Print')); btn.addEventListener('click', () => w.print());
  d.body.append(btn, mk('h1', 'La Constancia'), mk('h2', t('Lista de precios','Price list')), mk('p', c.Nombre_cliente + ' · ' + new Date().toLocaleDateString(ctx.lang === 'en' ? 'en-US' : 'es-US')), tb);
  try { w.setTimeout(() => w.print(), 200); } catch {}
}
