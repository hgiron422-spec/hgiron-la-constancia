// Catálogo: el vendedor toca un producto, pone la cantidad y se va armando la factura.
// Al terminar, "Hacer factura" abre Pedidos con las líneas (y el cliente, si se eligió) ya puestas.
import {customerSearchText} from './customer-number.js';
import {isMeasuredCheese} from './measured-weight.js';
import {shrink} from './receipts.js';

const cartKey = ctx => 'lc.cart.' + (ctx.user?.id ?? 'x');
export function readCart(ctx) {
  try { const c = JSON.parse(localStorage.getItem(cartKey(ctx)) || 'null'); return c && Array.isArray(c.items) ? c : {items: [], customerId: null}; }
  catch { return {items: [], customerId: null}; }
}
export function writeCart(ctx, cart) { try { localStorage.setItem(cartKey(ctx), JSON.stringify(cart)); } catch {} }
export function clearCart(ctx) { try { localStorage.removeItem(cartKey(ctx)); } catch {} }

export const CATEGORIES = [
  ['pan', '🥖', 'Pan', 'Bread'], ['quesos', '🧀', 'Quesos y lácteos', 'Cheese & dairy'],
  ['bebidas', '🧃', 'Bebidas', 'Drinks'], ['otros', '📦', 'Otros', 'Other'],
];
export function categoryOf(p) {
  if (['pan','quesos','bebidas','otros'].includes(p.category)) return p.category;
  const n = customerSearchText(p.name);
  if (/queso|quesillo|cuajada|reques|crema|poroso|mantequilla|yogur/.test(n)) return 'quesos';
  if (/jugo|bebida|soda|refresco|agua|leche/.test(n)) return 'bebidas';
  if (/pan|semita|quesadilla|galleta|conteiner|container|pastel|cake|dona|concha|cuerno|yema|arrecha|zapato|torta|budin|marquesote|salpor|vitrina|frances|bolillo|canela|guaracha|margarita|maria ?luisa|luisa|ra(y|ll|l)ado|baguette|telera|cemita|empanada|pastelito|polvoron|cachito|bizcocho|pan dulce/.test(n)) return 'pan';
  return 'otros';
}
const PALETTE = ['#9b1c35', '#b08d3e', '#6e1226', '#8a6d2f', '#a8384f', '#5e4a1f'];
const emojiFor = name => {
  const n = customerSearchText(name);
  if (/queso|quesillo|cuajada|requeson/.test(n)) return '🧀';
  if (/crema|leche|yogur/.test(n)) return '🥛';
  if (/jugo|bebida|soda/.test(n)) return '🧃';
  if (/pan|semita|quesadilla|galleta|pastel|cake|dona|concha|cuerno/.test(n)) return '🥖';
  if (/frijol|arroz|maiz/.test(n)) return '🫘';
  return '📦';
};

export async function mountCatalog(ctx, host) {
  const {el, t2:t, db, lang} = ctx;
  const usd = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'});
  const qtyFmt = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {maximumFractionDigits:3});
  const [products, items, day] = await Promise.all([
    db.list('lc_products', {select:'*', order:'name.asc', limit:'1000'}),
    db.list('lc_order_items', {select:'product_id', limit:'2000'}).catch(() => []),
    ctx.role === 'vendedor' ? db.rpc('lc_my_day', {}).catch(() => null) : Promise.resolve(null),
  ]);
  const active = (products ?? []).filter(p => p.active !== false);
  const sold = new Map(); for (const it of items ?? []) sold.set(String(it.product_id), (sold.get(String(it.product_id)) ?? 0) + 1);
  const truck = new Map((day?.truck ?? []).map(l => [String(l.product_id), Number(l.loaded) - Number(l.sold)]));
  const priceOf = p => Number(p.price ?? 0);
  const photoUrl = path => new URL('/storage/v1/object/public/productos/' + String(path).split('/').map(encodeURIComponent).join('/'), ctx.supabaseUrl).href;
  // Foto y sección (solo admin; aparece cuando la base de datos ya tiene esas columnas).
  const canPhoto = ctx.role === 'admin' && active.some(p => 'image_path' in p);
  let cart = readCart(ctx);
  cart.items = cart.items.filter(i => active.some(p => String(p.id) === String(i.product_id)));
  const save = () => { writeCart(ctx, cart); drawCart(); drawGrid(); };

  // ----- buscador y orden -----
  const search = el('input', {type:'search', autocomplete:'off', placeholder:t('Buscar en el catálogo…','Search the catalog…'), 'aria-label':t('Buscar producto','Search product')});
  const sortSel = el('select', {'aria-label':t('Ordenar','Sort')},
    el('option', {value:'top'}, t('Más vendidos primero','Best sellers first')),
    el('option', {value:'name'}, t('Nombre A–Z','Name A–Z')),
    el('option', {value:'price'}, t('Precio menor a mayor','Price low to high')));
  const grid = el('div', {class:'cat-groups'});
  let tab = 'all';
  try { tab = localStorage.getItem('lc.catTab') || 'all'; } catch {}
  const tabs = el('div', {class:'cat-tabs', role:'tablist'});
  const drawTabs = () => {
    const count = k => active.filter(p => k === 'all' || categoryOf(p) === k).length;
    tabs.replaceChildren(...[['all', '✨', 'Todo', 'All'], ...CATEGORIES].map(([k, icon, es, en]) => {
      const b = el('button', {type:'button', role:'tab', class:'cat-tab' + (tab === k ? ' on' : ''), 'aria-selected':String(tab === k)}, icon + ' ' + t(es, en), el('small', {}, String(count(k))));
      b.addEventListener('click', () => { tab = k; try { localStorage.setItem('lc.catTab', k); } catch {} drawTabs(); drawGrid(); });
      return b;
    }));
  };

  // ----- hoja para la cantidad (teclado) -----
  const sheet = el('dialog', {class:'qty-sheet'});
  let current = null, entry = '', weights = [], cheese = false;
  const sumW = () => Math.round(weights.reduce((a, b) => a + b, 0) * 1000) / 1000;
  const weightList = el('div', {class:'weight-chips'});
  const addWeight = el('button', {type:'button', class:'add-weight'}, '＋ ' + t('Sumar peso','Add weight'));
  const weightBox = el('div', {class:'weight-box', hidden:true},
    el('p', {class:'muted weight-help'}, t('Escribe el peso de cada pieza y toca "＋ Sumar peso". La cantidad es la suma de los pesos.','Type each piece’s weight and tap "＋ Add weight". The quantity is the sum of the weights.')),
    weightList, addWeight);
  const drawWeights = () => {
    weightList.replaceChildren(...weights.map((w, i) => {
      const chip = el('button', {type:'button', class:'weight-chip', 'aria-label':t('Quitar peso ','Remove weight ') + w}, el('span', {}, (i + 1) + '. ' + qtyFmt.format(w) + ' lb'), el('b', {}, '✕'));
      chip.addEventListener('click', () => { weights.splice(i, 1); drawWeights(); paint(); });
      return chip;
    }));
  };
  addWeight.addEventListener('click', () => {
    const v = Math.round(Number(entry || 0) * 1000) / 1000;
    if (!(v > 0)) return;
    weights.push(v); entry = ''; drawWeights(); paint();
  });
  const shName = el('h3', {}), shPrice = el('p', {class:'muted'}), shQty = el('div', {class:'qty-display'}, '0'), shLine = el('p', {class:'qty-line'});
  const shStock = el('p', {class:'muted qty-stock'});
  const paint = () => {
    shQty.textContent = entry || '0';
    if (cheese) {
      const pending = Number(entry || 0) > 0 ? Number(entry) : 0;
      const total = Math.round((sumW() + pending) * 1000) / 1000;
      shQty.dataset.unit = 'lb';
      shLine.textContent = weights.length || pending
        ? (weights.length ? weights.map(w => qtyFmt.format(w)).join(' + ') + (pending ? ' + ' + qtyFmt.format(pending) : '') + ' = ' : '') + qtyFmt.format(total) + ' lb · ' + t('Total: ','Total: ') + usd.format(Math.round(total * priceOf(current) * 100) / 100)
        : t('Escribe el peso de la primera pieza','Type the weight of the first piece');
      addWeight.disabled = !(pending > 0);
      addBtn.disabled = !(total > 0);
    } else {
      delete shQty.dataset.unit;
      const q = Number(entry || 0);
      shLine.textContent = q > 0 ? t('Total de la línea: ','Line total: ') + usd.format(Math.round(q * priceOf(current) * 100) / 100) : t('Escribe la cantidad que quiere el cliente','Enter the quantity the customer wants');
      addBtn.disabled = !(q > 0);
    }
  };
  const press = k => {
    if (k === '⌫') entry = entry.slice(0, -1);
    else if (k === '.') { if (!entry.includes('.')) entry = (entry || '0') + '.'; }
    else if (/^\+\d+$/.test(k)) entry = String(Math.round((Number(entry || 0) + Number(k.slice(1))) * 1000) / 1000);
    else { if (entry === '0') entry = ''; const next = entry + k; if (/^\d{0,6}(\.\d{0,3})?$/.test(next)) entry = next; }
    paint();
  };
  const keys = el('div', {class:'keypad'}, ...['1','2','3','4','5','6','7','8','9','.','0','⌫'].map(k => {
    const b = el('button', {type:'button', class:'key' + (k === '⌫' ? ' key-back' : '')}, k); b.addEventListener('click', () => press(k)); return b; }));
  const quick = el('div', {class:'quick-add'}, ...['+1','+5','+10','+12'].map(k => { const b = el('button', {type:'button'}, k); b.addEventListener('click', () => press(k)); return b; }));
  const addBtn = el('button', {type:'button', class:'primary sheet-add'}, t('Agregar a la factura','Add to invoice'));
  const removeBtn = el('button', {type:'button', class:'sheet-remove'}, t('Quitar de la factura','Remove from invoice'));
  const closeBtn = el('button', {type:'button', class:'sheet-close', 'aria-label':t('Cerrar','Close')}, '✕');
  addBtn.addEventListener('click', () => {
    if (cheese && Number(entry || 0) > 0) { weights.push(Math.round(Number(entry) * 1000) / 1000); entry = ''; }
    const q = cheese && weights.length ? sumW() : Math.round(Number(entry || 0) * 1000) / 1000; if (!(q > 0)) return;
    const found = cart.items.find(i => String(i.product_id) === String(current.id));
    const item = {product_id: String(current.id), quantity: q, ...(cheese && weights.length ? {weights: weights.slice()} : {})};
    if (found) Object.assign(found, item, cheese && weights.length ? {} : {weights: undefined}); else cart.items.push(item);
    sheet.close(); save(); ctx.notify(current.name + ' · ' + qtyFmt.format(q) + ' ' + t('agregado','added'));
  });
  removeBtn.addEventListener('click', () => { cart.items = cart.items.filter(i => String(i.product_id) !== String(current.id)); sheet.close(); save(); });
  closeBtn.addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  document.addEventListener('keydown', e => { if (!sheet.open) return; if (/^[0-9.]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('⌫'); else if (e.key === 'Enter') addBtn.click(); });
  const photoIn = el('input', {type:'file', accept:'image/*'});
  const catSel = el('select', {}, ...CATEGORIES.map(([k, icon, es, en]) => el('option', {value:k}, icon + ' ' + t(es, en))));
  const saveMeta = el('button', {type:'button', class:'small primary'}, t('Guardar foto y sección','Save photo & section'));
  const metaBox = el('details', {class:'sheet-meta', hidden:!canPhoto}, el('summary', {}, '📷 ' + t('Foto y sección del producto','Product photo & section')),
    el('label', {}, t('Sección','Section'), catSel), el('label', {}, t('Foto','Photo'), photoIn), saveMeta);
  saveMeta.addEventListener('click', async () => {
    saveMeta.disabled = true;
    try {
      let path = null; const f = photoIn.files?.[0];
      if (f) { const blob = await shrink(f); path = 'p' + current.id + '-' + Date.now() + '.jpg'; await db.storage.upload('productos', path, blob); }
      await db.rpc('lc_set_product_catalog', {p_product_id: Number(current.id), p_category: catSel.value, p_image_path: path, p_clear_image: false});
      current.category = catSel.value; if (path) current.image_path = path;
      photoIn.value = ''; ctx.notify(t('Guardado.','Saved.')); drawTabs(); drawGrid();
    } catch { ctx.notify(t('No se pudo guardar la foto.','Could not save the photo.'), {error:true}); }
    finally { saveMeta.disabled = false; }
  });
  sheet.append(el('div', {class:'sheet-head'}, el('div', {}, shName, shPrice), closeBtn), shStock, shQty, shLine, weightBox, quick, keys, addBtn, removeBtn, metaBox);
  const open = p => {
    current = p;
    const inCart = cart.items.find(i => String(i.product_id) === String(p.id));
    cheese = isMeasuredCheese(p.name);
    catSel.value = categoryOf(p); metaBox.open = false;
    weights = cheese ? (inCart?.weights?.slice() ?? []) : [];
    entry = inCart && !(cheese && weights.length) ? String(inCart.quantity) : '';
    weightBox.hidden = !cheese; quick.hidden = cheese; drawWeights();
    shPrice.textContent = usd.format(priceOf(p)) + (cheese ? ' ' + t('por libra','per pound') : ' ' + t('c/u (precio base)','each (base price)'));
    shName.textContent = emojiFor(p.name) + ' ' + p.name;
    const left = truck.get(String(p.id));
    shStock.textContent = left != null ? '🚚 ' + t('En tu camión: ','On your truck: ') + qtyFmt.format(left) : '';
    shStock.hidden = left == null;
    removeBtn.hidden = !inCart;
    addBtn.textContent = inCart ? t('Cambiar cantidad','Update quantity') : t('Agregar a la factura','Add to invoice');
    paint(); sheet.showModal();
  };

  function drawGrid() {
    const q = customerSearchText(search.value);
    let list = active.filter(p => (!q || customerSearchText(p.name).includes(q)) && (tab === 'all' || q || categoryOf(p) === tab));
    list = list.sort(sortSel.value === 'name' ? (a, b) => a.name.localeCompare(b.name, lang)
      : sortSel.value === 'price' ? (a, b) => priceOf(a) - priceOf(b)
      : (a, b) => (sold.get(String(b.id)) ?? 0) - (sold.get(String(a.id)) ?? 0) || a.name.localeCompare(b.name, lang));
    const cardFor = (p, i) => {
      const inCart = cart.items.find(x => String(x.product_id) === String(p.id));
      const left = truck.get(String(p.id));
      const card = el('button', {type:'button', class:'cat-card' + (inCart ? ' in-cart' : '')},
        p.image_path ? el('span', {class:'cat-art photo'}, el('img', {src: photoUrl(p.image_path), alt:'', loading:'lazy'}))
          : el('span', {class:'cat-art', style:{background:'linear-gradient(135deg,' + PALETTE[i % PALETTE.length] + ',#1a1417)'}}, emojiFor(p.name)),
        inCart && el('span', {class:'cat-badge'}, qtyFmt.format(inCart.quantity)),
        el('span', {class:'cat-name'}, p.name),
        el('span', {class:'cat-price'}, usd.format(priceOf(p))),
        left != null && el('span', {class:'cat-stock' + (left <= 0 ? ' out' : '')}, '🚚 ' + qtyFmt.format(left)));
      card.addEventListener('click', () => open(p));
      return card;
    };
    const groups = tab === 'all' && !q ? CATEGORIES.map(([k, icon, es, en]) => [icon + ' ' + t(es, en), list.filter(p => categoryOf(p) === k)]).filter(g => g[1].length) : [[null, list]];
    grid.replaceChildren(...groups.map(([title, items]) => el('section', {class:'cat-group'}, title && el('h3', {class:'cat-group-title'}, title, el('small', {}, String(items.length))), el('div', {class:'cat-grid'}, ...items.map(cardFor)))));
    if (!list.length) grid.append(el('p', {class:'muted'}, t('No hay productos con ese nombre.','No products with that name.')));
  }

  // ----- factura en formación -----
  const cartList = el('div', {class:'cart-list'});
  const cartBar = el('div', {class:'cart-bar'});
  function drawCart() {
    const rows = cart.items.map(i => ({...i, p: active.find(p => String(p.id) === String(i.product_id))})).filter(r => r.p);
    const total = rows.reduce((a, r) => a + Math.round(r.quantity * priceOf(r.p) * 100) / 100, 0);
    cartList.replaceChildren(...(rows.length ? rows.map(r => {
      const edit = el('button', {type:'button', class:'cart-row'},
        el('span', {class:'cart-qty'}, qtyFmt.format(r.quantity) + (r.weights?.length ? ' lb' : '')),
        el('span', {class:'cart-name'}, r.p.name, el('small', {class:'muted'}, r.weights?.length ? r.weights.length + ' ' + t('piezas: ','pieces: ') + r.weights.map(w => qtyFmt.format(w)).join(' + ') : usd.format(priceOf(r.p)) + ' c/u')),
        el('strong', {}, usd.format(Math.round(r.quantity * priceOf(r.p) * 100) / 100)));
      edit.addEventListener('click', () => open(r.p));
      return edit;
    }) : [el('p', {class:'muted cart-empty'}, t('Toca un producto del catálogo para empezar la factura.','Tap a catalog product to start the invoice.'))]));
    const go = el('button', {type:'button', class:'cart-go', disabled: !rows.length}, t('Hacer factura →','Make invoice →'));
    go.addEventListener('click', () => { writeCart(ctx, cart); ctx.go('orders', cart.customerId ? {customerId: cart.customerId} : {}); });
    const clear = el('button', {type:'button', class:'cart-clear', hidden: !rows.length}, t('Vaciar','Clear'));
    clear.addEventListener('click', () => { if (confirm(t('¿Vaciar la factura en formación?','Clear the invoice in progress?'))) { cart = {items: [], customerId: cart.customerId}; save(); } });
    cartBar.replaceChildren(el('div', {class:'cart-sum'}, el('span', {}, rows.length + ' ' + (rows.length === 1 ? t('producto','product') : t('productos','products'))), el('strong', {}, usd.format(total))), clear, go);
  }

  search.addEventListener('input', drawGrid);
  sortSel.addEventListener('change', drawGrid);
  drawTabs(); drawGrid(); drawCart();
  host.append(
    el('div', {class:'cat-tools'}, el('div', {class:'cust-search'}, search), sortSel),
    tabs,
    el('div', {class:'cat-layout'},
      el('section', {class:'cat-main'}, grid),
      el('aside', {class:'panel cart-panel'}, el('h2', {}, '🧾 ' + t('Factura en formación','Invoice in progress')),
        el('p', {class:'muted'}, t('Precios base. Al hacer la factura se aplican los precios especiales del cliente.','Base prices. Customer special prices apply when you make the invoice.')),
        cartList)),
    cartBar, sheet);
}
