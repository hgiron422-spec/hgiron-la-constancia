// Pedido rápido: buscador de productos con atajos, y dictado por voz.
import {customerSearchText} from './customer-number.js';

const NUMBER_WORDS = {
  cero:0, un:1, uno:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, siete:7, ocho:8, nueve:9, diez:10,
  once:11, doce:12, trece:13, catorce:14, quince:15, dieciseis:16, diecisiete:17, dieciocho:18, diecinueve:19,
  veinte:20, veintiuno:21, veintidos:22, veinticinco:25, treinta:30, cuarenta:40, cincuenta:50, sesenta:60,
  setenta:70, ochenta:80, noventa:90, cien:100, ciento:100, doscientos:200, trescientos:300, quinientos:500, mil:1000,
  one:1, two:2, three:3, four:4, five:5, six:6, seven:7, eight:8, nine:9, ten:10, twelve:12, fifteen:15, twenty:20, thirty:30, fifty:50, hundred:100,
  media:0.5, medio:0.5, half:0.5, docena:12, dozen:12,
};
const STOP = new Set(['de','del','la','el','los','las','y','con','para','por','a','al','en','un','una','unos','unas','libras','libra','lb','lbs','cajas','caja','piezas','pieza','unidades','unidad','of','and','the','pounds','boxes','pieces','units','cliente','customer','pedido','order','entrega','hoy','bodega','almacen','warehouse','today','ahorita','enviar','send']);
const words = s => customerSearchText(s).replace(/(\d)[.,](\d)/g, '$1\u0001$2').replace(/[^a-z0-9ñ\u0001\s]/g, ' ').replace(/\u0001/g, '.').split(/\s+/).filter(Boolean);
const keyWords = s => words(s).filter(w => w.length > 1 && !STOP.has(w) && !(w in NUMBER_WORDS));

// How well a name matches a list of spoken words (0..1).
function score(name, spoken) {
  const kw = keyWords(name);
  if (!kw.length) return 0;
  let hit = 0;
  for (const w of kw) if (spoken.some(s => s === w || (w.length > 3 && s.length >= 3 && (s.startsWith(w.slice(0, 4)) || w.startsWith(s.slice(0, 4)))))) hit++;
  return hit / kw.length;
}

function best(rows, nameOf, spoken, min = 0.5) {
  let top = null, topScore = 0;
  for (const r of rows) {
    const s = score(nameOf(r), spoken);
    if (s > topScore || (s === topScore && top && keyWords(nameOf(r)).length > keyWords(nameOf(top)).length)) { top = r; topScore = s; }
  }
  return topScore >= min ? top : null;
}

const WEIGHT_WORDS = new Set(['peso','pesos','pesa','pesan','pesando','pesó','weight','weights','weighs']);
const LB_WORDS = new Set(['libras','libra','lb','lbs','pounds','pound']);
const DEC_WORDS = new Set(['punto','coma','point']);
const isNumTok = w => /^\d+(\.\d+)?$/.test(w) || (w in NUMBER_WORDS);
const numOf = w => /^\d/.test(w) ? Number(w) : NUMBER_WORDS[w];

// Reads one number starting at i. Returns {value, next}. "dos punto tres siete" -> 2.37, "dos y medio" -> 2.5 (only when allowHalf).
function readNumber(tokens, i, {single = false} = {}) {
  let value = 0, j = i, used = false;
  if (/^\d/.test(tokens[j])) { value = Number(tokens[j]); j++; used = true; }
  else {
    while (j < tokens.length && (tokens[j] in NUMBER_WORDS) && !['media','medio','half','docena','dozen'].includes(tokens[j])) {
      const v = NUMBER_WORDS[tokens[j]];
      if (v >= 100 && value > 0 && value < 100) value *= v; else value += v;
      j++; used = true;
      if (single) break;
      if (tokens[j] === 'y' && (tokens[j + 1] in NUMBER_WORDS) && NUMBER_WORDS[tokens[j + 1]] < 10 && value % 10 === 0 && value >= 20) j++;
      else break;
    }
  }
  if (!used) return {value: null, next: i};
  // Decimal part: "punto 3 7 5" / "punto tres siete cinco" / "punto 375"
  if (DEC_WORDS.has(tokens[j]) && j + 1 < tokens.length && isNumTok(tokens[j + 1])) {
    j++; let digits = '';
    while (j < tokens.length && isNumTok(tokens[j]) && digits.length < 3) {
      if (digits && DEC_WORDS.has(tokens[j + 1])) break; // "…punto cinco, tres punto uno": "tres" starts a new number
      if (digits && /^\d/.test(tokens[j]) !== /^\d/.test(tokens[j - 1])) break; // don't mix spoken digits with written numbers
      if (digits && /^\d/.test(tokens[j])) break; // a written decimal comes as one token ("2.375")
      const v = numOf(tokens[j]); if (!Number.isInteger(v)) break;
      digits += String(v); j++;
      if (/^\d{2,}$/.test(tokens[j - 1])) break;
    }
    if (digits) value = Number(String(Math.trunc(value)) + '.' + digits.slice(0, 3));
  }
  // "dos y medio" / "2 y media"
  if (!single && tokens[j] === 'y' && ['medio','media','half'].includes(tokens[j + 1])) { value += 0.5; j += 2; }
  else if (['medio','media','half'].includes(tokens[j]) && tokens[j - 1] !== 'y') { /* "media" alone handled elsewhere */ }
  return {value, next: j};
}

// "Maya's latin store, 10 queso duro y 5 cremas, entrega hoy"
// "La Ceiba, queso duro pesos 2.5, 3.1 y 2.8, quesillo 4 libras, 3 libras"
export function parseVoice(text, customers, products) {
  const tokens = words(String(text).replace(/(\d),(\d)/g, '$1.$2'));
  const result = {customer: null, items: [], mode: null, unknown: []};
  const all = tokens.join(' ');
  if (/\b(bodega|almacen|warehouse)\b/.test(all)) result.mode = 'warehouse';
  else if (/\b(entrega hoy|hoy|today|ahorita)\b/.test(all)) result.mode = 'same_day';
  let i = 0; const lead = [];
  while (i < tokens.length && !isNumTok(tokens[i]) && !WEIGHT_WORDS.has(tokens[i])) lead.push(tokens[i++]);
  let name = [], pendingQty = null, current = null, weightMode = false;
  const flush = () => {
    if (!name.length) { if (pendingQty != null && current && !weightMode) { /* trailing number with no name */ } return; }
    const p = best(products, x => x.name, name, 0.5);
    if (p) {
      let item = result.items.find(x => x.product.id === p.id);
      if (!item) { item = {product: p, quantity: null, weights: []}; result.items.push(item); }
      if (pendingQty != null) item.quantity = (item.quantity ?? 0) + pendingQty;
      current = item;
    } else result.unknown.push(name.join(' '));
    name = []; pendingQty = null;
  };
  // Lead words may already contain a product ("queso duro pesos 2.5" with no customer): keep them for the customer match
  // unless the customer match fails and a product matches.
  // The customer is the shortest prefix of the lead that matches best; the rest are product words.
  let leadCustomer = null, cut = 0, topScore = 0;
  for (let k = 1; k <= lead.length; k++) {
    const c = best(customers, x => x.name, lead.slice(0, k), 0.5);
    if (c) { const sc = score(c.name, lead.slice(0, k)); if (sc > topScore + 1e-9) { topScore = sc; leadCustomer = c; cut = k; } }
  }
  if (!lead.length) leadCustomer = best(customers, c => c.name, tokens, 0.5);
  result.customer = leadCustomer;
  name = lead.slice(leadCustomer ? cut : 0).filter((w, idx, arr) => !(STOP.has(w) && idx === 0));
  while (i < tokens.length) {
    const w = tokens[i];
    if (WEIGHT_WORDS.has(w)) { flush(); weightMode = true; i++; continue; }
    if (isNumTok(w) && !(['media','medio','half'].includes(w) && !weightMode)) {
      const {value, next} = readNumber(tokens, i);
      if (value == null || next === i) { i++; continue; }
      let j = next;
      const lb = LB_WORDS.has(tokens[j]);
      let k = j; while (tokens[k] === 'y' || tokens[k] === 'and') k++;
      const followedByName = k < tokens.length && !isNumTok(tokens[k]) && !LB_WORDS.has(tokens[k]) && !WEIGHT_WORDS.has(tokens[k]) && !STOP.has(tokens[k]);
      const inWeights = weightMode && !name.length && current && !followedByName;
      if (lb || inWeights) {
        if (name.length) flush();
        if (current && value > 0) current.weights.push(Math.round(value * 1000) / 1000);
        if (lb) j++;
        weightMode = true;
        while (tokens[j] === 'y' || tokens[j] === 'and') { if (isNumTok(tokens[j + 1] ?? '')) j++; else break; }
        i = j; continue;
      }
      flush(); weightMode = false;
      pendingQty = (pendingQty ?? 0) + value;
      i = j;
      if (tokens[i] === 'y' && isNumTok(tokens[i + 1] ?? '')) i++;
      continue;
    }
    if (['media','medio','half'].includes(w) && !weightMode) { flush(); pendingQty = 0.5; i++; continue; }
    if (weightMode && !STOP.has(w)) { weightMode = false; }
    if (!STOP.has(w) || name.length) name.push(w);
    i++;
  }
  if (!name.length && pendingQty != null && current) { current.quantity = pendingQty; pendingQty = null; }
  flush();
  result.items = result.items.filter(it => it.quantity != null || it.weights.length || true).map(it => {
    const sum = it.weights.reduce((a, b) => a + b, 0);
    return {...it, quantity: Math.round((it.weights.length ? sum : (it.quantity ?? 1)) * 1000) / 1000};
  });
  return result;
}

export function voiceSupported() {
  return Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
}

// Mic button: listens once, shows the transcript, calls onText(finalText).
export function voiceButton(ctx, onText) {
  const {el, t2:t} = ctx;
  const Rec = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  const btn = el('button', {type:'button', class:'voice-btn'}, el('span', {class:'mic', 'aria-hidden':'true'}, '🎤'), el('span', {}, t('Dictar pedido','Dictate order')));
  const live = el('p', {class:'voice-live', role:'status', 'aria-live':'polite', hidden:true});
  const help = el('p', {class:'muted voice-help'}, t('Ejemplos: "Maya\'s latin store, 10 queso duro, 5 crema, entrega hoy" · Quesos con peso: "queso duro pesos 2.5, 3.1 y 2.8" o "queso blando 2.375 libras, 3.125 libras".',
    'Examples: "Maya\'s latin store, 10 queso duro, 5 crema, deliver today" · Cheese by weight: "queso duro weights 2.5, 3.1 and 2.8" or "queso blando 2.375 pounds".'));
  if (!Rec) { btn.disabled = true; help.textContent = t('Tu navegador no permite dictado. Usa Chrome en Android o Safari en iPhone.','Your browser does not support dictation. Use Chrome on Android or Safari on iPhone.'); }
  let rec = null;
  btn.addEventListener('click', () => {
    if (!Rec) return;
    if (rec) { rec.stop(); return; }
    rec = new Rec();
    rec.lang = ctx.lang === 'en' ? 'en-US' : 'es-US';
    rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = false;
    let finalText = '';
    btn.classList.add('listening'); btn.lastChild.textContent = t('Escuchando… toca para terminar','Listening… tap to finish');
    live.hidden = false; live.textContent = '…';
    rec.onresult = e => {
      let interim = '';
      for (let k = e.resultIndex; k < e.results.length; k++) {
        if (e.results[k].isFinal) finalText += e.results[k][0].transcript + ' '; else interim += e.results[k][0].transcript;
      }
      live.textContent = '“' + (finalText + interim).trim() + '”';
    };
    rec.onerror = e => { live.textContent = e.error === 'not-allowed' ? t('Permite el micrófono para dictar.','Allow the microphone to dictate.') : e.error === 'no-speech' ? t('No se escuchó nada. Intenta otra vez.','Nothing was heard. Try again.') : t('No se pudo usar el micrófono (se necesita internet).','Could not use the microphone (internet needed).'); };
    rec.onend = () => {
      btn.classList.remove('listening'); btn.lastChild.textContent = t('Dictar pedido','Dictate order'); rec = null;
      if (finalText.trim()) onText(finalText.trim(), live);
    };
    try { rec.start(); } catch { rec = null; btn.classList.remove('listening'); }
  });
  return {node: el('div', {class:'voice-box'}, btn, live, help)};
}

// Product search + shortcuts. onPick(product) adds it to the order.
export function productQuickBar(ctx, products, favorites, onPick) {
  const {el, t2:t} = ctx;
  const search = el('input', {type:'search', autocomplete:'off', enterkeyhint:'done', placeholder:t('Buscar producto…','Search product…'), 'aria-label':t('Buscar producto','Search product')});
  const results = el('div', {class:'prod-results'});
  const chips = el('div', {class:'prod-chips'});
  const fav = favorites.filter(Boolean).slice(0, 10);
  const chip = p => { const b = el('button', {type:'button', class:'prod-chip'}, '＋ ' + p.name); b.addEventListener('click', () => onPick(p)); return b; };
  chips.append(...(fav.length ? [el('span', {class:'cust-label'}, t('Más vendidos','Best sellers')), ...fav.map(chip)] : []));
  const draw = () => {
    const q = customerSearchText(search.value);
    if (!q) { results.replaceChildren(); chips.hidden = false; return; }
    chips.hidden = true;
    const m = products.filter(p => customerSearchText(p.name).includes(q) || keyWords(p.name).some(w => w.startsWith(q)))
      .sort((a, b) => (customerSearchText(a.name).startsWith(q) ? 0 : 1) - (customerSearchText(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name));
    results.replaceChildren(...m.slice(0, 8).map(p => {
      const b = el('button', {type:'button', class:'cust-row'}, el('strong', {}, p.name), el('span', {class:'muted'}, p.priceLabel ?? ''));
      b.addEventListener('click', () => { onPick(p); search.value = ''; draw(); search.focus(); });
      return b;
    }), ...(m.length ? [] : [el('p', {class:'muted cust-hint'}, t('No hay productos con ese nombre.','No products with that name.'))]));
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('.cust-row')?.click(); } });
  return {node: el('div', {class:'prod-quick'}, el('div', {class:'cust-search prod-search'}, search), results, chips)};
}

// Barra fija para agregar productos: buscar → cantidad → Agregar. No crece ni se mueve;
// los resultados salen flotando encima del pedido. onAdd(product, qty) agrega o suma la línea.
export function productAddBar(ctx, products, favorites, onAdd) {
  const {el, t2:t} = ctx;
  const fmt = new Intl.NumberFormat(ctx.lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'});
  let chosen = null;
  const search = el('input', {type:'search', autocomplete:'off', enterkeyhint:'search', placeholder:t('Buscar producto…','Search product…'), 'aria-label':t('Buscar producto','Search product')});
  const qty = el('input', {type:'text', inputmode:'decimal', value:'1', 'aria-label':t('Cantidad','Quantity'), class:'addbar-qty'});
  const minus = el('button', {type:'button', class:'step-btn', 'aria-label':t('Menos','Less')}, '−');
  const plus = el('button', {type:'button', class:'step-btn', 'aria-label':t('Más','More')}, '+');
  const add = el('button', {type:'button', class:'addbar-add', disabled:true}, t('Agregar','Add'));
  const pop = el('div', {class:'addbar-pop', hidden:true, role:'listbox'});
  const chipBox = el('div', {class:'addbar-fav'});
  const num = () => { const v = Number(String(qty.value).replace(',', '.')); return Number.isFinite(v) ? v : 0; };
  const step = d => { qty.value = String(Math.max(0, Math.round((num() + d) * 1000) / 1000) || 1); };
  minus.addEventListener('click', () => step(-1));
  plus.addEventListener('click', () => step(1));
  const choose = p => {
    chosen = p; pop.hidden = true;
    search.value = p.name; search.classList.add('picked');
    add.disabled = false; qty.focus(); qty.select?.();
  };
  const reset = () => { chosen = null; search.value = ''; search.classList.remove('picked'); qty.value = '1'; add.disabled = true; pop.hidden = true; };
  const doAdd = () => {
    if (!chosen) { search.focus(); return; }
    const q = Math.round(num() * 1000) / 1000;
    if (!(q > 0)) { qty.focus(); return; }
    onAdd(chosen, q);
    reset(); search.focus();
  };
  add.addEventListener('click', doAdd);
  qty.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
  const draw = () => {
    const q = customerSearchText(search.value);
    if (chosen && search.value !== chosen.name) { chosen = null; add.disabled = true; search.classList.remove('picked'); }
    if (!q || chosen) { pop.hidden = true; return; }
    const m = products.filter(p => customerSearchText(p.name).includes(q) || keyWords(p.name).some(w => w.startsWith(q)))
      .sort((a, b) => (customerSearchText(a.name).startsWith(q) ? 0 : 1) - (customerSearchText(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name));
    pop.replaceChildren(...(m.length ? m.slice(0, 8).map(p => {
      const b = el('button', {type:'button', class:'addbar-opt'}, el('strong', {}, p.name), el('span', {class:'muted'}, fmt.format(Number(p.price ?? 0))));
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', () => choose(p));
      return b;
    }) : [el('p', {class:'muted addbar-none'}, t('No hay productos con ese nombre.','No products with that name.'))]));
    pop.hidden = false;
  };
  search.addEventListener('input', draw);
  search.addEventListener('focus', () => { if (search.value && !chosen) draw(); });
  search.addEventListener('blur', () => setTimeout(() => { pop.hidden = true; }, 150));
  search.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const first = pop.querySelector('.addbar-opt'); if (first) first.click(); else if (chosen) qty.focus(); } });
  chipBox.append(...favorites.filter(Boolean).slice(0, 8).map(p => { const b = el('button', {type:'button', class:'prod-chip'}, p.name); b.addEventListener('click', () => choose(p)); return b; }));
  const node = el('div', {class:'addbar'},
    el('div', {class:'addbar-row'},
      el('div', {class:'addbar-search cust-search'}, search, pop),
      el('div', {class:'stepper-box addbar-stepper'}, minus, qty, plus),
      add),
    favorites.length ? el('div', {class:'addbar-favwrap'}, el('span', {class:'cust-label'}, t('Más vendidos','Best sellers')), chipBox) : null);
  return {node, reset};
}
