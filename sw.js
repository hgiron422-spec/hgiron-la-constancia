const CACHE = 'la-constancia-shell-2026-12-18a';
const ROOT = new URL('./', self.location.href);
// Only static frontend assets; never cache auth requests or database responses.
const known = /^(?:|index\.html|[a-z][a-z0-9_.-]*\.(?:js|css|svg|png|webmanifest))$/;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(["./", "./api.js", "./app.js", "./config.js", "./customer-number.js", "./customers.js", "./delivery-mode.js", "./finance.js", "./icon.svg", "./invoice-fonts.js", "./invoice-layout.js", "./invoice-logo.js", "./invoice-offerings.js", "./invoice-pdf.js", "./manifest.webmanifest", "./measured-weight.js", "./offline.js", "./operations.css", "./operations.js", "./order-edit.js", "./payment-status.js", "./product-credit.js", "./quantities.js", "./receivables.js", "./receipts.js", "./order-quick.js", "./catalog.js", "./depositos.js", "./precios.js", "./midia.js", "./inicio.js", "./camiones.js", "./sales-routes.js", "./secretary.js", "./seller-sales.js", "./staff.js", "./style.css", "./theme.css", "./theme-init.js"].map(p=>new URL(p,ROOT).href))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate', event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('la-constancia-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch', event=>{
  const request=event.request, url=new URL(request.url);
  if(request.method!=='GET' || url.origin!==ROOT.origin || !url.pathname.startsWith(ROOT.pathname) || url.search || !known.test(url.pathname.slice(ROOT.pathname.length))) return;
  if(request.headers.has('authorization')) return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const early=await cache.match(request)||(request.mode==='navigate'?await cache.match(ROOT.href):null);
    try {
      // With weak signal, use the saved copy after 4 s instead of waiting.
      const res=early?await Promise.race([fetch(request),new Promise((_,no)=>setTimeout(()=>no(new Error('slow')),4000))]):await fetch(request);
      if(res.ok && res.type==='basic' && !/no-store/i.test(res.headers.get('cache-control')??'')) {
        await cache.put(request,res.clone()).catch(()=>{});
      }
      return res;
    } catch (error) {
      const hit=await cache.match(request);
      if(hit) return hit;
      if(request.mode==='navigate') {
        const shell=await cache.match(ROOT.href);
        if(shell) return shell;
      }
      throw error;
    }
  })());
});
