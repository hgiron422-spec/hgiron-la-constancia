// Depósitos de cheques: el vendedor entrega sus cheques a la secretaria; ella los recibe,
// arma el depósito, lo hace en el banco (botón 🏦) y registra la confirmación.
import {shrink, openReceipt} from './receipts.js';

export async function mountDeposits(ctx, host) {
  const {el, t2:t, db, role, lang} = ctx;
  const usd = new Intl.NumberFormat(lang === 'en' ? 'en-US' : 'es-US', {style:'currency', currency:'USD'});
  const office = role === 'admin' || role === 'secretaria';
  const todayIso = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York'}).format(new Date());
  const [checks, settings, deposits] = await Promise.all([
    db.rpc('lc_checks_on_hand', {}),
    db.list('lc_settings', {select:'key,value'}).catch(() => []),
    office ? db.rpc('lc_deposits', {p_limit: 30}).catch(() => []) : Promise.resolve([]),
  ]);
  const list = Array.isArray(checks) ? checks : [];
  const conf = Object.fromEntries((settings ?? []).map(s => [s.key, s.value]));
  // Banco predeterminado de La Constancia (se puede cambiar en "Banco para depositar").
  if (!conf.bank_name) conf.bank_name = 'Bank of America';
  if (!conf.bank_url) conf.bank_url = 'https://www.bankofamerica.com/online-banking/mobile-and-online-banking-features/deposit-checks/';
  const sum = arr => arr.reduce((a, c) => a + Number(c.amount || 0), 0);
  const ago = d => d <= 0 ? t('hoy','today') : d === 1 ? t('ayer','yesterday') : t('hace ','') + d + t(' días',' days ago');
  const checkRow = (c, selectable) => {
    const box = selectable ? el('input', {type:'checkbox', value:c.id, 'aria-label':t('Elegir cheque ','Select check ') + (c.number || '')}) : null;
    const late = !c.handed_at && Number(c.days) >= 2;
    const photo = c.receipt_path ? el('button', {type:'button', class:'small'}, '📷') : null;
    photo?.addEventListener('click', e => { e.preventDefault(); openReceipt(ctx, c.receipt_path).catch(() => ctx.notify(t('No se pudo abrir la foto.','Could not open the photo.'), {error:true})); });
    return el('label', {class:'check-row' + (late ? ' late' : '')}, box,
      el('div', {class:'check-info'},
        el('strong', {}, c.customer ?? '—'),
        el('span', {class:'muted'}, [t('Cheque #','Check #') + (c.number || '—'), c.bank, t('Factura ','Invoice ') + (c.invoice ?? '—')].filter(Boolean).join(' · ')),
        el('span', {class:'muted'}, (office ? (c.seller ?? '') + ' · ' : '') + t('Cobrado ','Collected ') + ago(Number(c.days)) + (c.handed_at ? ' · ✅ ' + t('en oficina','at the office') : late ? ' · ⚠️ ' + t('sin entregar','not handed in') : ''))),
      photo, el('strong', {class:'check-amt'}, usd.format(Number(c.amount))));
  };
  const section = (icon, title, sub, ...body) => el('section', {class:'panel day-section'},
    el('header', {class:'section-head'}, el('span', {class:'section-icon', 'aria-hidden':'true'}, icon), el('div', {}, el('h2', {}, title), sub && el('p', {class:'muted'}, sub))), ...body);
  const kpi = (label, value, sub, cls = '') => el('div', {class:'kpi ' + cls}, el('div', {class:'kpi-text'}, el('span', {class:'kpi-label'}, label), el('strong', {class:'kpi-value'}, value), sub && el('span', {class:'kpi-sub'}, sub)));

  // ===== Vendedor =====
  if (!office) {
    const mine = list.filter(c => !c.handed_at), atOffice = list.filter(c => c.handed_at);
    host.append(el('div', {class:'kpis'},
        kpi(t('Cheques en tu poder','Checks you hold'), String(mine.length), usd.format(sum(mine)), mine.some(c => c.days >= 2) ? 'kpi-alert' : ''),
        kpi(t('Entregados a oficina','Handed to office'), String(atOffice.length), usd.format(sum(atOffice)))),
      section('🧾', t('Cheques para entregar a la secretaria','Checks to hand to the secretary'),
        t('Entrega estos cheques en la oficina. Cuando la secretaria los reciba, pasan a "Entregados".','Hand these checks in at the office. Once the secretary receives them they move to "Handed in".'),
        ...(mine.length ? mine.map(c => checkRow(c, false)) : [el('p', {class:'muted'}, t('No tienes cheques pendientes de entregar. 👍','You have no checks to hand in. 👍'))]),
        mine.length ? el('button', {type:'button', class:'no-print', onclick:() => window.print()}, '🖨 ' + t('Imprimir lista para entregar','Print hand-in list')) : null),
      atOffice.length ? section('🏢', t('Entregados, esperando depósito','Handed in, awaiting deposit'), '', ...atOffice.map(c => checkRow(c, false))) : null);
    return;
  }

  // ===== Oficina (secretaria / admin) =====
  const withSellers = list.filter(c => !c.handed_at), inOffice = list.filter(c => c.handed_at);
  host.append(el('div', {class:'kpis'},
    kpi(t('Con vendedores','With salespeople'), usd.format(sum(withSellers)), withSellers.length + ' ' + t('cheques','checks'), withSellers.some(c => c.days >= 2) ? 'kpi-alert' : ''),
    kpi(t('En oficina por depositar','At office to deposit'), usd.format(sum(inOffice)), inOffice.length + ' ' + t('cheques','checks')),
    kpi(t('Depositado este mes','Deposited this month'), usd.format((deposits ?? []).filter(d => String(d.deposited_on).slice(0, 7) === todayIso.slice(0, 7)).reduce((a, d) => a + Number(d.total), 0)), (deposits ?? []).length + ' ' + t('depósitos','deposits'))));

  // 1. Recibir cheques de vendedores
  const recvBoxes = [];
  const bySeller = new Map(); for (const c of withSellers) { const k = c.seller ?? '—'; if (!bySeller.has(k)) bySeller.set(k, []); bySeller.get(k).push(c); }
  const recvBtn = el('button', {type:'button', class:'primary'}, '✅ ' + t('Recibí los cheques marcados','I received the checked ones'));
  recvBtn.addEventListener('click', async () => {
    const ids = recvBoxes.filter(b => b.checked).map(b => Number(b.value));
    if (!ids.length) { ctx.notify(t('Marca los cheques que recibiste.','Check the ones you received.'), {error:true}); return; }
    recvBtn.disabled = true;
    try { const n = await db.rpc('lc_receive_checks', {p_payment_ids: ids}); ctx.notify(n + ' ' + t('cheques recibidos en oficina.','checks received at the office.')); ctx.refresh(); }
    catch { recvBtn.disabled = false; ctx.notify(t('No se pudo guardar. Revisa la conexión.','Could not save. Check your connection.'), {error:true}); }
  });
  host.append(section('📥', t('1. Recibir cheques de los vendedores','1. Receive checks from salespeople'),
    t('Cuando un vendedor te entregue sus cheques, márcalos y toca "Recibí". En rojo, los que tienen 2 días o más sin entregar.','When a salesperson hands you checks, mark them and tap "Received". In red: 2+ days not handed in.'),
    ...(withSellers.length ? [...bySeller.entries()].map(([name, cs]) => el('div', {class:'seller-checks'},
      el('h3', {}, '👤 ' + name + ' · ' + usd.format(sum(cs))),
      ...cs.map(c => { const row = checkRow(c, true); recvBoxes.push(row.querySelector('input')); return row; }))).concat([recvBtn])
      : [el('p', {class:'muted'}, t('Ningún vendedor tiene cheques pendientes de entregar. 👍','No salesperson has checks to hand in. 👍'))])));

  // 2. Preparar y registrar depósito
  const depBoxes = [];
  const totalLine = el('p', {class:'deposit-total'});
  const recount = () => { const sel = inOffice.filter(c => depBoxes.find(b => b.value === c.id)?.checked); totalLine.textContent = sel.length + ' ' + t('cheques · Total a depositar: ','checks · Total to deposit: ') + usd.format(sum(sel)); return sel; };
  const all = el('button', {type:'button', class:'small'}, t('Marcar todos','Select all'));
  all.addEventListener('click', () => { const on = !depBoxes.every(b => b.checked); depBoxes.forEach(b => { b.checked = on; }); recount(); });
  const slip = el('button', {type:'button'}, '🖨 ' + t('Hoja de depósito','Deposit slip'));
  slip.addEventListener('click', () => printSlip(ctx, recount(), conf, usd));
  const bankUrl = conf.bank_url, bankName = conf.bank_name || t('tu banco','your bank');
  const bankBtn = bankUrl ? el('div', {class:'bank-box'},
      el('a', {class:'bank-btn', href:bankUrl, target:'_blank', rel:'noopener'}, '🏦 ' + t('Depositar en ','Deposit at ') + bankName),
      el('p', {class:'muted bank-steps'}, t('En la app de Bank of America: Deposit Checks (Depositar cheques) → foto del frente y del reverso de cada cheque → confirmar. Después anota aquí el número de confirmación.','In the Bank of America app: Deposit Checks → photo of the front and back of each check → confirm. Then write the confirmation number here.')))
    : el('p', {class:'notice'}, role === 'admin' ? t('Configura tu banco abajo para activar el botón 🏦.','Set up your bank below to enable the 🏦 button.') : t('Pide al administrador que configure el banco para el botón 🏦.','Ask the administrator to set up the bank for the 🏦 button.'));
  const date = el('input', {type:'date', value:todayIso, max:todayIso});
  const confirmation = el('input', {type:'text', maxlength:'80', placeholder:t('Número de confirmación del banco','Bank confirmation number')});
  const notes = el('input', {type:'text', maxlength:'500', placeholder:t('Notas (opcional)','Notes (optional)')});
  const photo = el('input', {type:'file', accept:'image/*', capture:'environment'});
  const save = el('button', {type:'button', class:'primary'}, '💾 ' + t('Registrar depósito','Record deposit'));
  save.addEventListener('click', async () => {
    const sel = recount();
    if (!sel.length) { ctx.notify(t('Marca los cheques que depositaste.','Check the deposited checks.'), {error:true}); return; }
    if (!confirm(t('¿Registrar el depósito de ','Record the deposit of ') + sel.length + t(' cheques por ',' checks for ') + usd.format(sum(sel)) + t('? Los cheques quedarán como depositados y verificados.','? Checks will be marked deposited and verified.'))) return;
    save.disabled = true;
    try {
      const dep = await db.rpc('lc_create_check_deposit', {p_payment_ids: sel.map(c => Number(c.id)), p_deposited_on: date.value, p_bank: conf.bank_name || '', p_confirmation: confirmation.value, p_notes: notes.value});
      const f = photo.files?.[0];
      if (f) {
        try { const blob = await shrink(f); const path = ctx.user.id + '/deposito-' + dep.id + '-' + Date.now() + '.jpg'; await db.storage.upload('comprobantes', path, blob); await db.rpc('lc_attach_deposit_receipt', {p_deposit_id: Number(dep.id), p_path: path}); }
        catch { ctx.notify(t('El depósito se guardó, pero la foto del recibo no se pudo subir.','The deposit was saved, but the receipt photo could not be uploaded.'), {error:true}); }
      }
      ctx.notify(t('Depósito registrado: ','Deposit recorded: ') + usd.format(Number(dep.total)) + ' · ' + dep.checks + ' ' + t('cheques','checks'));
      ctx.refresh();
    } catch (e) { save.disabled = false; ctx.notify(e?.code === 'P0050' ? t('Algún cheque ya estaba depositado. Actualiza la pantalla.','A check was already deposited. Refresh the screen.') : t('No se pudo registrar el depósito.','Could not record the deposit.'), {error:true}); }
  });
  host.append(section('🏦', t('2. Depositar en el banco','2. Deposit at the bank'),
    t('Marca los cheques, imprime la hoja si la necesitas, haz el depósito con el botón 🏦 (app del banco) o en ventanilla, y registra la confirmación.','Mark the checks, print the slip if needed, deposit with the 🏦 button (bank app) or at the branch, and record the confirmation.'),
    ...(inOffice.length ? [el('div', {class:'actions'}, all, slip),
      ...inOffice.map(c => { const row = checkRow(c, true); const b = row.querySelector('input'); b.addEventListener('change', recount); depBoxes.push(b); return row; }),
      totalLine, bankBtn,
      el('div', {class:'deposit-form'},
        el('label', {}, t('Fecha del depósito','Deposit date'), date),
        el('label', {}, t('Confirmación del banco','Bank confirmation'), confirmation),
        el('label', {}, '📷 ' + t('Foto del recibo (opcional)','Receipt photo (optional)'), photo),
        el('label', {}, t('Notas','Notes'), notes)), save]
      : [el('p', {class:'muted'}, t('No hay cheques en oficina por depositar.','No checks at the office to deposit.')), bankBtn])));
  recount();

  // 3. Depósitos hechos
  host.append(section('📚', t('Depósitos hechos','Deposits made'), '',
    ...((deposits ?? []).length ? deposits.map(d => {
      const view = d.receipt_path ? el('button', {type:'button', class:'small'}, '📷 ' + t('Recibo','Receipt')) : null;
      view?.addEventListener('click', () => openReceipt(ctx, d.receipt_path).catch(() => {}));
      return el('details', {class:'deposit-item'},
        el('summary', {}, el('span', {}, d.deposited_on + ' · ' + d.checks + ' ' + t('cheques','checks') + (d.confirmation ? ' · #' + d.confirmation : '')), el('strong', {}, usd.format(Number(d.total)))),
        el('p', {class:'muted'}, [d.bank, d.by && t('Registró: ','By: ') + d.by, d.notes].filter(Boolean).join(' · ')), view,
        ...(d.items ?? []).map(i => el('div', {class:'check-row compact'}, el('div', {class:'check-info'}, el('strong', {}, i.customer), el('span', {class:'muted'}, t('Cheque #','Check #') + (i.number || '—') + (i.bank ? ' · ' + i.bank : '') + ' · ' + t('Factura ','Invoice ') + (i.invoice ?? '—'))), el('strong', {class:'check-amt'}, usd.format(Number(i.amount))))));
    }) : [el('p', {class:'muted'}, t('Todavía no hay depósitos registrados.','No deposits recorded yet.'))])));

  // Ajustes del banco (admin)
  if (role === 'admin') {
    const name = el('input', {type:'text', maxlength:'80', value:conf.bank_name ?? '', placeholder:'Ej. Bank of America'});
    const url = el('input', {type:'url', maxlength:'500', value:conf.bank_url ?? '', placeholder:'https://www.bankofamerica.com'});
    const saveBank = el('button', {type:'button', class:'small primary'}, t('Guardar banco','Save bank'));
    saveBank.addEventListener('click', async () => {
      try { await db.rpc('lc_set_setting', {p_key:'bank_name', p_value:name.value}); await db.rpc('lc_set_setting', {p_key:'bank_url', p_value:url.value}); ctx.notify(t('Banco guardado.','Bank saved.')); ctx.refresh(); }
      catch (e) { ctx.notify(/https/.test(e?.message || '') ? t('El link debe empezar con https://','The link must start with https://') : t('No se pudo guardar.','Could not save.'), {error:true}); }
    });
    host.append(el('details', {class:'panel fold no-print'}, el('summary', {}, '⚙️ ' + t('Banco para depositar','Bank for deposits')),
      el('p', {class:'muted'}, t('Escribe el nombre de tu banco y el link de su página. En el celular, ese link abre la app del banco si está instalada, para usar "Depósito móvil".','Enter your bank’s name and website link. On the phone it opens the bank app if installed, to use "Mobile deposit".')),
      el('div', {class:'fields'}, el('label', {}, t('Banco','Bank'), name), el('label', {}, t('Link','Link'), url)), saveBank));
  }
}

function printSlip(ctx, sel, conf, usd) {
  const {t2:t} = ctx;
  if (!sel.length) { ctx.notify(t('Marca los cheques para la hoja.','Mark the checks for the slip.'), {error:true}); return; }
  const w = window.open('', '_blank'); if (!w) { ctx.notify(t('Permite ventanas emergentes.','Allow pop-ups.'), {error:true}); return; }
  const d = w.document, mk = (tag, text, cls) => { const n = d.createElement(tag); if (text != null) n.textContent = String(text); if (cls) n.className = cls; return n; };
  d.title = t('Hoja de depósito','Deposit slip');
  d.head.append(mk('style', 'body{font-family:system-ui,sans-serif;margin:24px;color:#1d1518}h1{color:#9b1c35;margin:0}table{width:100%;border-collapse:collapse;margin:14px 0;font-size:13px}th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}th{background:#f7f3f4}td.r,th.r{text-align:right}.tot{font-size:18px;font-weight:800;text-align:right}.sig{margin-top:40px;display:flex;gap:40px}.sig div{flex:1;border-top:1px solid #000;padding-top:4px;font-size:11px;text-align:center}@media print{button{display:none}}'));
  const tb = mk('table'); const hr = mk('tr'); ['#', t('Cliente','Customer'), t('Cheque #','Check #'), t('Banco','Bank'), t('Factura','Invoice'), t('Monto','Amount')].forEach((h, i) => { const th = mk('th', h); if (i === 5) th.className = 'r'; hr.append(th); }); tb.append(hr);
  sel.forEach((c, i) => { const tr = mk('tr'); [i + 1, c.customer, c.number || '—', c.bank || '', c.invoice || '', usd.format(Number(c.amount))].forEach((v, k) => { const td = mk('td', v); if (k === 5) td.className = 'r'; tr.append(td); }); tb.append(tr); });
  const btn = mk('button', t('Imprimir','Print')); btn.addEventListener('click', () => w.print());
  const sig = mk('div', null, 'sig'); sig.append(mk('div', t('Preparó','Prepared by')), mk('div', t('Depositó','Deposited by')));
  d.body.append(btn, mk('h1', 'La Constancia'), mk('h2', t('Hoja de depósito de cheques','Check deposit slip')),
    mk('p', (conf.bank_name ? conf.bank_name + ' · ' : '') + new Date().toLocaleDateString(ctx.lang === 'en' ? 'en-US' : 'es-US')), tb,
    mk('p', sel.length + ' ' + t('cheques · Total: ','checks · Total: ') + usd.format(sel.reduce((a, c) => a + Number(c.amount), 0)), 'tot'), sig);
  try { w.setTimeout(() => w.print(), 200); } catch {}
}
