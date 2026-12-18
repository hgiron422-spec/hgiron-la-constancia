import { config } from './config.js';
import { createClient, isPublicKey } from './api.js';
import { mountCustomers } from './customers.js';
import { mountOperations } from './operations.js';
import { makeQueue } from './offline.js';

const labels = {
  inicio: ['Inicio','Home','Cuánto te deben, cuánto cobraste, tus gastos y la ganancia del mes, de un vistazo.','What you are owed, what you collected, expenses and this month’s profit at a glance.'],
  midia: ['Mi día','My day','Tu ruta de hoy, tu camión, tus ventas y el cierre, todo en un lugar.','Your route, truck, sales and close for today, all in one place.'],
  precios: ['Precios por cliente','Customer prices','Una carpeta por cliente con todos los productos y su precio especial.','One folder per customer with every product and its special price.'],
  depositos: ['Depósitos de cheques','Check deposits','Cheques cobrados: entrega a oficina, depósito en el banco y confirmación.','Collected checks: hand-in to the office, bank deposit and confirmation.'],
  catalogo: ['Catálogo','Catalog','Toca un producto, pon la cantidad que quiere el cliente y la factura se arma sola.','Tap a product, enter the quantity the customer wants and the invoice builds itself.'],
  camiones: ['Camiones y día','Trucks & day','Carga los camiones, mira el día de cada vendedor y arma las rutas de la semana.','Load trucks, follow each salesperson’s day and plan the weekly routes.'],
  customers: ['Clientes y rutas','Customers and routes','Registra tus clientes y organiza sus días de visita.','Create customers and organize their visit days.'],
  salesRoutes: ['Rutas de venta','Sales routes','Agrupa clientes en rutas y asigna cada ruta a un vendedor.','Group customers in routes and assign each route to a salesperson.'],
  visits: ['Visitas','Visits','Registra el resultado de cada visita a tus clientes.','Log the outcome of each customer visit.'],
  orders: ['Pedidos','Orders','Consulta y prepara pedidos según tu rol.','View and prepare orders available to your role.'],
  inventory: ['Productos e inventario','Products and inventory','Controla productos, lotes y movimientos.','Manage products, lots, and stock movements.'],
  deliveries: ['Entregas','Deliveries','Organiza y actualiza las entregas de pedidos.','Organize and update order deliveries.'],
  payments: ['Cobros','Payments','Registra efectivo, cheque y Zelle.','Record cash, check, and Zelle payments.'],
  reports: ['Reportes','Reports','Consulta el resumen semanal de tu operación.','Review your weekly operations summary.'],
  resultados: ['Resultados','Income statement','Consulta ventas, costos y gastos operativos por período.','Review sales, costs, and operating expenses by period.'],
  empleados: ['Empleados','Employee payments','Registra pagos ya realizados al personal.','Record payments already made to staff.'],
  compras: ['Compras','Purchases','Registra compras con entrada de productos por lote.','Record purchases and receive product batches.'],
  cobranza: ['Cuentas por cobrar','Receivables','Saldos, facturas vencidas y estados de cuenta de tus clientes.','Balances, overdue invoices and customer statements.'],
  facturas: ['Facturas','Invoices','Consulta facturas y registra pagos ya recibidos.','View invoices and record payments already received.'],
  equipo: ['Equipo','Staff','Organiza el acceso y los roles de tu equipo.','Manage team access and roles.'],
};
const roleTabs={
  admin:Object.keys(labels).filter(id=>id!=='midia'),
  secretaria:['camiones','depositos','facturas','cobranza'],
  vendedor:['catalogo','orders','midia','customers','salesRoutes','visits','payments','depositos','precios','cobranza','reports'],
  bodega:['camiones','inventory','orders','deliveries'],
  produccion:['inventory'],
  chofer:['deliveries'],
};
const roleName={secretaria:['Secretaría','Secretary'],admin:['Administración','Administration'],vendedor:['Ventas','Sales'],bodega:['Bodega','Warehouse'],produccion:['Producción','Production'],chofer:['Reparto','Delivery']};
const allowedQueue=new Set(['lc_create_order','lc_record_visit','lc_record_payment']);

export function el(tag, attrs={}, ...children) {
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(attrs)){
    if(value===false||value===null||value===undefined)continue;
    if(key==='class')node.className=value;
    else if(key==='on' && typeof value==='object') for(const [event,callback] of Object.entries(value)) node.addEventListener(event,callback);
    else if(/^on[A-Za-z]+$/.test(key) && typeof value==='function')node.addEventListener(key.slice(2).toLowerCase(),value);
    else if(key==='style' && typeof value==='object')Object.assign(node.style,value);
    else if(typeof value==='boolean')node.setAttribute(key,'');
    else node.setAttribute(key,String(value));
  }
  for(const child of children.flat(Infinity)){
    if(child===null||child===undefined||child===false||child===true)continue;
    node.append(child instanceof Node?child:document.createTextNode(String(child)));
  }
  return node;
}

const $=selector=>document.querySelector(selector);
const content=$('#content'), nav=$('#nav'), notice=$('#notice'), connection=$('#connection');
let lang='es';
try { if (localStorage.getItem('lc.language')==='en') lang='en'; } catch {}
const t2=(es,en)=>lang==='en'?en:es;
const translate=arr=>t2(arr[0],arr[1]);
let db, user, profile, queue, scope, section, renderVersion=0;
let enableQueue=false;
let statusText=null;
let loginPending=false, authIssue=null;
const isOnline=()=>globalThis.navigator?.onLine!==false;

let noticeTimer=null;
function notify(message,{error=false}={}) {
  statusText=message||null;
  notice.hidden=!statusText;notice.textContent=statusText||'';
  notice.classList.toggle('error',Boolean(error));
  clearTimeout(noticeTimer);
  if(statusText&&!error)noticeTimer=setTimeout(()=>{if(notice.textContent===statusText)notify(null);},6000);
}
notice.addEventListener('click',()=>notify(null));

function setChrome(){
  document.documentElement.lang=lang;
  $('#tagline').textContent=t2('Operaciones y ventas','Operations and sales');
  $('#locale').textContent=t2('English','Español');
  $('#locale').setAttribute('aria-label',t2('Cambiar a inglés','Switch to Spanish'));
  $('#logout').textContent=t2('Cerrar sesión','Sign out');
  $('#logout').hidden=!user;
  if(typeof paintThemeButton==='function')try{paintThemeButton();}catch{}
  nav.setAttribute('aria-label',t2('Módulos','Modules'));
}

function message(title,description,extra=[]){
  content.replaceChildren(el('section',{class:'panel compact'},el('h1',{id:'page-title'},title),el('p',{class:'muted'},description),...extra));
}

function accountErr(error){
  if(error.status===400||error.status===401)return t2('No se pudo iniciar sesión. Revisa el correo y la contraseña.','Could not sign in. Check your email and password.');
  return t2('No se pudo conectar con el servidor. Intenta nuevamente cuando tengas conexión.','Could not reach the server. Try again when connected.');
}

function renderAccount(){
  nav.hidden=true;connection.hidden=true;setChrome();
  if(!db){message(t2('Aplicación sin configurar','App not configured'),t2('Falta la clave pública de conexión de La Constancia. El administrador debe configurar la aplicación.','La Constancia’s public connection key has not been configured. An administrator must configure the app.'));return;}
  if(authIssue==='offline'&&!user){
    const retry=el('button',{type:'button',class:'primary'},t2('Reintentar','Retry'));retry.addEventListener('click',initialize);
    message(t2('Sin conexión','Offline'),t2('Conéctate para comprobar tu sesión. Si ya tienes la app abierta en otra pestaña, no la cierres.','Reconnect to verify your session. If the app is open in another tab, keep that tab open.'),[retry]);return;
  }
  if(user && db.auth.needsPassword()){
    const pass=el('input',{type:'password',minlength:10,required:true,autocomplete:'new-password'});
    const feedback=el('p',{role:'alert',class:'error',hidden:true});
    const button=el('button',{type:'submit',class:'primary'},t2('Guardar contraseña','Save password'));
    const form=el('form',{class:'stack'},el('label',{},t2('Nueva contraseña','New password'),pass),el('p',{class:'muted'},t2('Usa al menos 10 caracteres.','Use at least 10 characters.')),feedback,button);
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(loginPending)return;loginPending=true;button.disabled=true;feedback.hidden=true;
      try{await db.auth.setPassword(pass.value);await startForUser(user);}catch(error){feedback.hidden=false;feedback.textContent=t2('No se pudo guardar la contraseña; puede que el enlace haya vencido.','Could not save the password; the link may have expired.');}
      finally{loginPending=false;button.disabled=false;}
    });
    message(t2('Configura tu acceso','Set up your access'),t2('Establece la contraseña de tu cuenta.','Choose a password for your account.'),[form]);return;
  }
  if(user&&!profile){
    const retry=el('button',{type:'button',class:'primary'},t2('Comprobar acceso','Check access'));
    retry.addEventListener('click',()=>startForUser(user));
    message(t2('Acceso pendiente','Access pending'),authIssue==='profile-network'
      ? t2('No pudimos comprobar tu perfil por ahora. Vuelve a intentarlo con conexión.','Your profile could not be verified right now. Try again when connected.')
      : t2('Tu cuenta está registrada, pero necesita un perfil autorizado en La Constancia. Pide al administrador que revise tu acceso.','Your account is registered but needs an authorized La Constancia profile. Ask the administrator to check your access.'),[retry]);return;
  }
  const email=el('input',{type:'email',required:true,autocomplete:'username'});
  const password=el('input',{type:'password',required:true,autocomplete:'current-password'});
  const feedback=el('p',{role:'alert',class:'notice error',hidden:!authIssue});
  if(authIssue==='expired')feedback.textContent=t2('La sesión o el enlace venció. Inicia sesión de nuevo.','The session or link expired. Sign in again.');
  const submit=el('button',{type:'submit',class:'primary'},t2('Iniciar sesión','Sign in'));
  const recovery=el('button',{type:'button'},t2('Restablecer contraseña','Reset password'));
  recovery.addEventListener('click',async()=>{
    if(loginPending||!email.reportValidity())return;
    if(!confirm(t2('¿Enviar un enlace para restablecer la contraseña al correo que escribiste?', 'Send a password reset link to the email you entered?')))return;
    loginPending=true;recovery.disabled=true;submit.disabled=true;feedback.hidden=true;
    try{
      const destination=new URL('./',location.href);
      await db.auth.recover(email.value.trim(),destination.href);
      notify(t2('Si la cuenta existe, recibirás un correo con el enlace.','If the account exists, you will receive an email with the link.'));
    }catch(error){
      feedback.hidden=false;feedback.textContent=t2('No se pudo solicitar el enlace. Intenta nuevamente más tarde.','Could not request a link. Try again later.');
    }finally{loginPending=false;recovery.disabled=false;submit.disabled=false;}
  });
  recovery.className='link-button';
  const form=el('form',{class:'stack'},el('label',{},t2('Correo','Email'),email),el('label',{},t2('Contraseña','Password'),password),feedback,submit,recovery);
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(loginPending)return;loginPending=true;submit.disabled=true;feedback.hidden=true;
    try{await startForUser(await db.auth.signIn(email.value.trim(),password.value));}
    catch(error){feedback.hidden=false;feedback.textContent=accountErr(error);}
    finally{password.value='';loginPending=false;submit.disabled=false;}
  });
  content.replaceChildren(el('section',{class:'login-card'},
    el('div',{class:'login-logo','aria-hidden':'true'},'LC'),
    el('h1',{id:'page-title'},'La Constancia'),
    el('p',{class:'login-sub'},t2('Operaciones y ventas','Operations and sales')),
    el('p',{class:'muted'},t2('Entra con la cuenta que te asignó tu administrador.','Sign in with the account provided by your administrator.')),
    form));
}

function retryable(error){
  return error instanceof TypeError || Number(error?.status)===408;
}
async function submitQueued(name,args){
  if(!allowedQueue.has(name))return {queued:false,data:await db.rpc(name,args)};
  const available=Boolean(queue&&enableQueue);
  if(!isOnline()&&available){await queue.enqueue(name,args);return {queued:true};}
  try{return {queued:false,data:await db.rpc(name,args)};}
  catch(error){if(!available||!retryable(error))throw error;await queue.enqueue(name,args);return {queued:true};}
}

function queuePreference(value){
  enableQueue=value;
  try{const key='lc.queue.allowed.'+scope;if(value)sessionStorage.setItem(key,'yes');else sessionStorage.removeItem(key);}catch{}
}

let connectionVersion=0;
async function updateConnection(){
  const generation=++connectionVersion;
  const current=queue;
  if(!profile){connection.hidden=true;return;}
  const online=isOnline();
  let entries=[];
  try{entries=current?await current.entries():[];}catch{}
  if(generation!==connectionVersion||current!==queue||!profile)return;
  const items=[];
  if(!online)items.push(el('p',{},'📴 '+t2('Sin conexión. Puedes seguir viendo tus datos y guardar pedidos, cobros y visitas: se envían solos cuando vuelva la señal.','Offline. You can keep viewing your data and save orders, payments and visits: they are sent automatically when the signal returns.')));
  if(entries.length){
    const pending=entries.filter(entry=>entry.state==='pending').length;
    const failed=entries.filter(entry=>entry.state==='failed').length;
    const sync=el('button',{type:'button',class:'small',disabled:!online},t2('Sincronizar pendientes','Sync pending'));
    sync.addEventListener('click',()=>syncPending());
    items.push(el('div',{class:'actions'},el('span',{},t2('Pendientes: ','Pending: ')+pending+' · '+t2('Por revisar: ','Needs review: ')+failed),pending>0&&sync));
    if(failed)items.push(el('p',{class:'muted'},t2('Hay operaciones rechazadas. Revisa las transacciones en la app antes de volver a ingresarlas.','Some operations were rejected. Check the transactions in the app before entering them again.')));
    for(const item of entries.filter(entry=>entry.state==='failed')){
      const del=el('button',{type:'button',class:'small'},t2('Retirar de pendientes','Remove from queue'));
      del.addEventListener('click',async()=>{
        if(!confirm(t2('¿Retirar este elemento local? No se borrará nada del servidor.','Remove this local entry? Nothing will be deleted from the server.')))return;
        try{await current.discard(item.id);}catch{notify(t2('No se pudo retirar.','Could not remove.'),{error:true});}
      });
      items.push(el('div',{class:'actions'},el('span',{},new Date(item.queuedAt).toLocaleString(lang)+' · '+(item.rpc==='lc_create_order'?t2('Pedido','Order'):item.rpc==='lc_record_visit'?t2('Visita','Visit'):t2('Cobro','Payment'))+(item.reason==='product-archived'?' · '+t2('Producto archivado. No se guardó el pedido.','Archived product. Order was not saved.') : '')),del));
    }
  }
  connection.replaceChildren(...items);connection.hidden=!items.length;
}
async function syncPending(){
  const current=queue;
  if(!current||!profile||!isOnline())return;
  try{const result=await current.flush();if(result.sent)notify(result.sent+' '+t2('operaciones sincronizadas.','operations synced.'));}
  catch { notify(t2('No se pudo sincronizar.','Could not sync.'),{error:true}); }
  finally {updateConnection();}
}

function startOffline(){
  let saved=null;
  try{saved=JSON.parse(localStorage.getItem('lc.identity')||'null');}catch{}
  if(!saved?.user?.id||!saved?.profile||!roleTabs[saved.profile.roll]||!db?.hasSession?.())return false;
  const seq=++accessVersion;
  user=saved.user;profile=saved.profile;scope=saved.scope;authIssue=null;startedOffline=true;
  enableQueue=['vendedor','admin'].includes(profile.roll);
  try{if(globalThis.indexedDB)queue=makeQueue({scope,db:{rpc:async(name,args)=>{
    if(seq!==accessVersion||!profile)return {error:{status:401},status:401};
    try{return {data:await db.rpc(name,args),error:null};}catch(error){return {error,status:error.status};}
  }}});}catch{}
  renderApp();return true;
}
let startedOffline=false;
let accessVersion=0;
async function startForUser(nextUser){
  const seq=++accessVersion;
  user=nextUser;profile=null;queue=null;enableQueue=false;authIssue=null;setChrome();
  if(!user||db.auth.needsPassword()){renderAccount();return;}
  try{
    const profiles=await db.list('perfiles',{select:'id,roll',usuario_id:'eq.'+user.id,limit:2});
    if(seq!==accessVersion)return;
    if(!Array.isArray(profiles)||profiles.length!==1||!roleTabs[profiles[0].roll]) {renderAccount();return;}
    profile=profiles[0];
    scope=new URL(config.supabaseUrl).hostname+'|'+user.id;
    try{
      enableQueue=['vendedor','admin'].includes(profile.roll)||sessionStorage.getItem('lc.queue.allowed.'+scope)==='yes';
      if(globalThis.indexedDB)queue=makeQueue({scope,db:{rpc:async(name,args)=>{
        if(seq!==accessVersion||!profile)return {error:{status:401},status:401};
        try{return {data:await db.rpc(name,args),error:null};}
        catch(error){return {error,status:error.status};}
      }}});
    }catch{}
    try{localStorage.setItem('lc.identity',JSON.stringify({user:{id:user.id,email:user.email},profile,scope,at:Date.now()}));}catch{}
    renderApp();if(enableQueue)syncPending();
  }catch(error){
    if(seq!==accessVersion)return;
    if(error.status===401){authIssue='expired';await db.auth.signOut();user=null;notify(null);}
    else authIssue='profile-network';
    renderAccount();
  }
}

let sectionOptions={};
function go(id,options={}){
  if(!profile||!roleTabs[profile.roll]?.includes(id))return;
  section=id;
  sectionOptions=id==='payments'&&/^\d{1,19}$/.test(options.orderId??'')?{orderId:options.orderId}:
    id==='customers'&&typeof options.salesRouteId==='string'&&/^[1-9]\d{0,18}$/.test(options.salesRouteId)?{salesRouteId:options.salesRouteId}:
    id==='orders'&&/^[1-9]\d{0,18}$/.test(String(options.customerId??''))?{customerId:String(options.customerId)}:{};
  notify(null);renderApp();
}

const mainTabs={
  admin:['inicio','camiones','customers','orders','payments'],
  vendedor:['catalogo','orders','midia','customers','payments'],
};
let closeMoreMenu=null;
document.addEventListener('click',event=>{if(closeMoreMenu&&!event.target.closest?.('.nav'))closeMoreMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&closeMoreMenu)closeMoreMenu();});
addEventListener('resize',()=>closeMoreMenu?.());
addEventListener('scroll',()=>closeMoreMenu?.(),{passive:true});
function renderNav(){
  const tabs=roleTabs[profile.roll];
  if(!tabs.includes(section))section=tabs[0];
  const navButton=(id,extra={})=>{
    const button=el('button',{type:'button','aria-current':id===section?'page':null,...extra},translate(labels[id]));
    button.addEventListener('click',()=>{closeMoreMenu?.();if(section!==id||Object.keys(sectionOptions).length)go(id);});
    return button;
  };
  const primary=tabs.length>6&&mainTabs[profile.roll]?mainTabs[profile.roll].filter(id=>tabs.includes(id)):tabs;
  const rest=tabs.filter(id=>!primary.includes(id));
  const items=primary.map(id=>navButton(id));
  closeMoreMenu=null;
  if(rest.length){
    const inMore=rest.includes(section);
    const more=el('button',{type:'button',class:'nav-more','aria-haspopup':'true','aria-expanded':'false','aria-current':inMore?'page':null},
      (inMore?translate(labels[section])+' · ':'')+t2('Más ▾','More ▾'));
    const menu=el('div',{class:'nav-menu',role:'menu',hidden:true},...rest.map(id=>navButton(id,{role:'menuitem'})));
    closeMoreMenu=()=>{menu.hidden=true;more.setAttribute('aria-expanded','false');};
    more.addEventListener('click',event=>{
      event.stopPropagation();
      const open=menu.hidden;menu.hidden=!open;more.setAttribute('aria-expanded',String(open));
      if(open){const r=more.getBoundingClientRect();menu.style.top=(r.bottom+6)+'px';menu.style.left=Math.max(8,Math.min(r.left,innerWidth-menu.offsetWidth-8))+'px';}
    });
    items.push(more,menu);
  }
  nav.replaceChildren(...items);nav.hidden=false;
}

async function renderApp(){
  const generation=++renderVersion;
  if(!profile){renderAccount();return;}
  setChrome();renderNav();updateConnection();
  const module=section==='reports'&&profile.roll==='vendedor'?['Reportes','Reports','Consulta tus ventas facturadas por día.','Review your invoiced sales by day.']:labels[section];
  const intro=el('div',{class:'hero'},el('p',{class:'eyebrow'},translate(roleName[profile.roll])),el('h1',{id:'page-title'},translate(module)),el('p',{},t2(module[2],module[3])));
  const body=el('div',{class:'module-content'});
  const loading=el('p',{class:'muted',role:'status'},t2('Cargando…','Loading…'));
  const refresh=()=>{if(generation===renderVersion)renderApp();};
  const ctx={db,el,lang,role:profile.roll,notify,refresh,profile,user,t2,submitQueued,supabaseUrl:config.supabaseUrl,go,sectionOptions};
  content.replaceChildren(intro,loading,body);
  try{
    if(section==='customers'||section==='visits') await mountCustomers(section,ctx,body);
    else if(section==='salesRoutes') await (await import('./sales-routes.js')).mountSalesRoutes(ctx,body);
    else if(section==='inicio') await (await import('./inicio.js')).mountHome(ctx,body);
    else if(section==='midia') await (await import('./midia.js')).mountMyDay(ctx,body);
    else if(section==='precios') await (await import('./precios.js')).mountPrices(ctx,body);
    else if(section==='depositos') await (await import('./depositos.js')).mountDeposits(ctx,body);
    else if(section==='catalogo') await (await import('./catalog.js')).mountCatalog(ctx,body);
    else if(section==='camiones') await (await import('./camiones.js')).mountTrucks(ctx,body);
    else if(section==='cobranza') await (await import('./receivables.js')).mountReceivables(ctx,body);
    else if(section==='facturas') await (await import('./secretary.js')).mountSecretary(ctx,body);
    else if(section==='equipo') await (await import('./staff.js')).mountStaff(ctx,body);
    else await mountOperations(section,ctx,body);
    if(generation!==renderVersion)return;
    loading.remove();
  }catch(error){
    if(generation!==renderVersion)return;
    loading.remove();
    if(error.status===401){await signOut(true);return;}
    const retry=el('button',{type:'button',class:'primary'},t2('Volver a intentar','Try again'));
    retry.addEventListener('click',refresh);
    body.replaceChildren(el('div',{class:'panel'},el('p',{},t2('No se pudo cargar el módulo. Comprueba la conexión y que esté instalada su configuración de Supabase.','Could not load this module. Check your connection and that the module is configured in Supabase.')),retry));
  }
}

async function signOut(expired=false){
  accessVersion++;renderVersion++;user=null;profile=null;queue=null;section=null;sectionOptions={};
  for(const modal of document.querySelectorAll('dialog')){if(modal.open)modal.close();modal.remove();}
  try{localStorage.removeItem('lc.identity');}catch{}startedOffline=false;
  notify(null);authIssue=expired?'expired':null;const pending=db?.auth.signOut();renderAccount();await pending;
}

async function initialize(){
  setChrome();authIssue=null;
  if(!isPublicKey(config.supabaseKey)){renderAccount();return;}
  try{db??=createClient(config);}catch{renderAccount();return;}
  const fragment=location.hash;
  if(fragment&&/(?:^#|&)(?:access_token|refresh_token|error|error_description)=/.test(fragment)){
    history.replaceState(null,'',location.pathname+location.search);
    try { if(!await db.auth.importFragment(fragment))authIssue='expired'; } catch { authIssue='expired'; }
  }
  if(!isOnline()){
    if(startOffline())return;
    authIssue='offline';renderAccount();return;
  }
  try {
    const verified=await db.auth.user();
    if(verified)await startForUser(verified);
    else renderAccount();
  }catch(error){
    if(error.status===401||error.status===400){await db.auth.signOut();authIssue='expired';}
    else authIssue='offline';
    renderAccount();
  }
}

$('#locale').addEventListener('click',()=>{
  lang=lang==='es'?'en':'es';
  try{localStorage.setItem('lc.language',lang);}catch{}
  if(profile){notify(null);renderApp();}else renderAccount();
});
$('#logout').addEventListener('click',()=>signOut());
function paintThemeButton(){
  const dark=document.documentElement.dataset.theme!=='light';
  const b=$('#theme');b.textContent=dark?'☀':'☾';
  b.setAttribute('aria-label',dark?t2('Cambiar a modo claro','Switch to light mode'):t2('Cambiar a modo oscuro','Switch to dark mode'));
  b.title=b.getAttribute('aria-label');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',dark?'#0f0b0d':'#f7f3f4');
}
$('#theme').addEventListener('click',()=>{
  const next=document.documentElement.dataset.theme==='light'?'dark':'light';
  document.documentElement.dataset.theme=next;
  try{localStorage.setItem('lc.theme',next);}catch{}
  paintThemeButton();
});
paintThemeButton();
window.addEventListener('online',async()=>{
  updateConnection();
  if(startedOffline&&db){startedOffline=false;try{const verified=await db.auth.user();if(!verified){await signOut(true);return;}}catch(error){if(error.status===401){await signOut(true);return;}}}
  if(enableQueue)await syncPending();
  if(profile)renderApp();
});
let cacheNoticeShown=0;
window.addEventListener('lc-from-cache',event=>{
  if(Date.now()-cacheNoticeShown<4000)return;cacheNoticeShown=Date.now();
  const at=new Date(event.detail?.at||Date.now());
  notify(t2('Sin conexión: mostrando lo guardado en el teléfono (','Offline: showing data saved on this phone (')+at.toLocaleString(lang,{dateStyle:'short',timeStyle:'short'})+').');
});
window.addEventListener('offline',updateConnection);
window.addEventListener('lc-outbox-changed',updateConnection);
if('serviceWorker' in navigator && location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
initialize();
