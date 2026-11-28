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
const STOP = new Set(['de','del','la','el','los','las','y','con','para','por','a','al','en','un','una','unos','unas','libras','libra','lb','lbs','cajas','caja','piezas','pieza','unidades','unidad','of','and','the','pounds','boxes','pieces','units','cliente','customer','pedido','order']);
const words = s => customerSearchText(s).replace(/[^a-z0-9ñ.,\s]/g, ' ').split(/\s+/).filter(Boolean);
const keyWords = s => words(s).filter(w => w.length > 1 && !STOP.has(w) && !(w in NUMBER_WORDS));

// How well a name matches a list of spoken words (0..1).
function score(name, spoken) {
  const kw = keyWords(name);
  if (!kw.length) return 0;
  let hit = 0;
  for (const w of kw) if (spoken.some(s => s === w || (w.length > 3 && (s.startsWith(w.slice(0, 4)) || w.startsWith(s.slice(0, 4)))))) hit++;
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

// "Maya's latin store, 10 queso duro y 5 cremas, entrega hoy"
export function parseVoice(text, customers, products) {
  const tokens = words(String(text).replace(/(\d),(\d)/g, '$1.$2'));
  const isNum = w => /^\d+(\.\d+)?$/.test(w) || w in NUMBER_WORDS;
  const numVal = w => /^\d/.test(w) ? Number(w) : NUMBER_WORDS[w];
  const result = {customer: null, items: [], mode: null, unknown: []};
  const all = tokens.join(' ');
  if (/\b(bodega|almacen|warehouse)\b/.test(all)) result.mode = 'warehouse';
  else if (/\b(entrega hoy|hoy|today|ahorita)\b/.test(all)) result.mode = 'same_day';
  // Split into quantity groups: number(s) followed by words until the next number.
  const groups = []; let i = 0; const lead = [];
  while (i < tokens.length && !isNum(tokens[i])) lead.push(tokens[i++]);
  while (i < tokens.length) {
    let q = 0, any = false;
    while (i < tokens.length && isNum(tokens[i])) {
      const v = numVal(tokens[i]);
      if (tokens[i] === 'media' || tokens[i] === 'medio' || tokens[i] === 'half') q += 0.5; else if (v >= 100 && q > 0 && q < 100) q *= v; else q += v;
      any = true; i++;
      if (tokens[i] === 'y' && isNum(tokens[i + 1] ?? '')) i++;
    }
    const name = [];
    while (i < tokens.length && !isNum(tokens[i])) name.push(tokens[i++]);
    if (any) groups.push({q, name});
  }
  // Customer: from the words before the first quantity (or the whole phrase).
  result.customer = best(customers, c => c.name, lead.length ? lead : tokens, 0.5);
  for (const g of groups) {
    const p = best(products, p => p.name, g.name, 0.5);
    const q = Math.round(g.q * 1000) / 1000;
    if (p && q > 0) {
      const prev = result.items.find(x => x.product.id === p.id);
      if (prev) prev.quantity += q; else result.items.push({product: p, quantity: q});
    } else if (g.name.length) result.unknown.push(g.name.join(' '));
  }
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
  const help = el('p', {class:'muted voice-help'}, t('Ejemplo: "Maya\'s latin store, 10 queso duro, 5 crema, entrega hoy".','Example: "Maya\'s latin store, 10 queso duro, 5 crema, deliver today".'));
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
