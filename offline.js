// Write-behind for idempotent operations, isolated by project and authenticated user.
const methods = new Set(['lc_create_order','lc_record_visit','lc_record_payment']);
const storeName = 'outbox';
export const orderFailureReason=error=>error?.message==='Product is archived'?'product-archived':null;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value==='object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])) : value;
function openStore() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('la-constancia-offline-v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore(storeName, {keyPath:['scope','id']}).createIndex('scope','scope');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Outbox database is blocked'));
  });
}

export function makeQueue({scope, db}) {
  if (!scope || !db || typeof db.rpc !== 'function') throw new Error('Outbox requires a signed-in scope and database');
  let ongoing;
  const tx = async (mode, op) => {
    const handle = await openStore();
    try {
      return await new Promise((resolve, reject) => {
        const t = handle.transaction(storeName, mode);
        let request;
        t.oncomplete = () => resolve(request.result);
        t.onabort = t.onerror = () => reject(t.error ?? request?.error ?? new Error('Outbox transaction failed'));
        try { request = op(t.objectStore(storeName)); } catch(err) { reject(err); }
      });
    } finally { handle.close(); }
  };
  const all = () => tx('readonly', s=>s.index('scope').getAll(scope));
  const put = record => tx('readwrite', s=>s.put(record));
  const add = record => tx('readwrite', s=>s.add(record));
  const get = id => tx('readonly', s=>s.get([scope,id]));
  const remove = id => tx('readwrite', s=>s.delete([scope,id]));
  const announce = () => globalThis.dispatchEvent?.(new CustomEvent('lc-outbox-changed'));
  const allowed = {
    lc_create_order: ['p_customer_id','p_items','p_notes','p_request_id','p_delivery_mode'],
    lc_record_visit: ['p_customer_id','p_notes','p_order_placed','p_no_order_reason','p_latitude','p_longitude','p_request_id'],
    lc_record_payment: ['p_order_id','p_amount','p_method','p_reference','p_request_id','p_bank'],
  };
  const enqueue = async (rpc,args) => {
    if (!methods.has(rpc) || !args || Object.keys(args).some(k=>!allowed[rpc].includes(k))) {
      throw new Error('Operation is not permitted in the offline queue');
    }
    const id = args.p_request_id ?? crypto.randomUUID();
    if (typeof id!=='string' || !uuid.test(id)) throw new Error('Invalid operation ID');
    const operation={scope,id,rpc,args:{...structuredClone(args),p_request_id:id},queuedAt:Date.now(),state:'pending'};
    try { await add(operation); }
    catch (error) {
      if (error?.name!=='ConstraintError') throw error;
      const previous=await get(id);
      if (!previous || previous.rpc!==rpc || JSON.stringify(canonical(previous.args))!==JSON.stringify(canonical(operation.args))) {
        throw new Error('This operation ID is already used for different data');
      }
    }
    announce();
    return {id};
  };
  const sync = async () => {
    const pending = (await all()).filter(r=>r.state==='pending').sort((a,b)=>a.queuedAt-b.queuedAt);
    let sent=0;
    for (const rec of pending) {
      if (!methods.has(rec.rpc)) { await put({...rec,state:'failed'}); continue; }
      if (globalThis.navigator?.onLine === false) break;
      let result;
      try { result = await db.rpc(rec.rpc, rec.args); } catch { break; }
      if (!result || typeof result!=='object' || !('error' in result)) break;
      if (!result.error) { await remove(rec.id); sent++; continue; }
      const status=Number(result.status ?? result.error.status ?? 0);
      if (!status || status===401 || status===408 || status===429 || status>=500) break;
      await put({...rec,state:'failed',reason:orderFailureReason(result.error)});
    }
    announce();
    const remaining=await all();
    return {sent,pending:remaining.filter(r=>r.state==='pending').length,failed:remaining.filter(r=>r.state==='failed').length};
  };
  const flush = () => ongoing ??= (async () => {
    try {
      if (globalThis.navigator?.locks) return await navigator.locks.request('lc-outbox:'+scope,sync);
      return await sync();
    } finally { ongoing=undefined; }
  })();
  const status = async () => {
    const records=await all();
    return {pending:records.filter(r=>r.state==='pending').length,failed:records.filter(r=>r.state==='failed').length};
  };
  const discard = async id => { await remove(id); announce(); };
  const entries = async () => (await all()).map(({id,rpc,state,queuedAt,reason})=>({id,rpc,state,queuedAt,reason}));
  return {enqueue,flush,status,entries,discard};
}
