const states = new Map();

export function isPublicKey(value) {
  if (typeof value !== 'string') return false;
  if (/^sb_publishable_[\w-]+$/.test(value)) return true;
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) return false;
  try {
    const payload = JSON.parse(atob(value.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')));
    return payload.role === 'anon';
  } catch { return false; }
}

function defaultStorage() {
  try { const s = globalThis.localStorage; s.setItem('lc.probe', '1'); s.removeItem('lc.probe'); return s; } catch { return globalThis.sessionStorage; }
}
// Read RPCs whose last answer is kept on the phone so screens open without internet.
const CACHED_RPCS = new Set(['lc_my_day','lc_receivables','lc_customer_credit','lc_sellers_day','lc_week_plan','lc_warehouse_stock','lc_list_staff','lc_customer_statement','lc_my_daily_sales','lc_weekly_report']);

export function createClient(config, { request = fetch.bind(globalThis), storage = defaultStorage(), clock = Date.now } = {}) {
  const url = new URL(config.supabaseUrl);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !isPublicKey(config.supabaseKey)) {
    throw new Error('Supabase requires a valid HTTPS project URL and a publishable key.');
  }
  const namespace = 'la-constancia.session.' + url.hostname;
  let session;
  try { session = JSON.parse(storage.getItem(namespace) || 'null'); } catch { session = null; }
  if (!session?.access_token || !session?.refresh_token) session = null;
  function save(value) {
    session = value;
    try { if (value) storage.setItem(namespace, JSON.stringify(value)); else storage.removeItem(namespace); } catch {}
    return value;
  }
  function normalize(data) {
    if (typeof data?.access_token !== 'string' || typeof data?.refresh_token !== 'string') throw new Error('Invalid authentication response');
    return { access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Number(data.expires_at) || Math.floor(clock() / 1000) + Number(data.expires_in || 3600) };
  }
  async function send(path, { method = 'GET', body, token, query, prefer } = {}) {
    const endpoint = new URL(path, url);
    for (const [key, value] of Object.entries(query || {})) {
      if (value !== undefined && value !== null) endpoint.searchParams.set(key, String(value));
    }
    const headers = { apikey: config.supabaseKey, Accept: 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const response = await request(endpoint, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    const raw = await response.text();
    let data;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    if (!response.ok) {
      const error = new Error(data?.message || data?.msg || data?.error_description || ('HTTP ' + response.status));
      error.status = response.status;
      error.code = data?.error_code || data?.code;
      error.details = data?.details || '';
      throw error;
    }
    return data;
  }
  const cacheStore = globalThis.localStorage;
  const who = () => { try { return JSON.parse(atob(session.access_token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).sub || 'x'; } catch { return 'x'; } };
  const cacheKey = (kind, name, args) => 'lc.cache.' + url.hostname + '.' + who() + '.' + kind + ':' + name + ':' + JSON.stringify(args ?? {});
  const offlineError = e => e instanceof TypeError || globalThis.navigator?.onLine === false && !e?.status;
  async function cached(kind, name, args, fn) {
    if (!session) return fn();
    const key = cacheKey(kind, name, args);
    try {
      const value = await fn();
      try { cacheStore?.setItem(key, JSON.stringify({at: Date.now(), value})); } catch {}
      return value;
    } catch (error) {
      if (!offlineError(error)) throw error;
      let hit = null; try { hit = JSON.parse(cacheStore?.getItem(key) || 'null'); } catch {}
      if (!hit) throw error;
      globalThis.dispatchEvent?.(new CustomEvent('lc-from-cache', {detail: {at: hit.at}}));
      return hit.value;
    }
  }
  function clearCache() {
    try { for (let i = cacheStore.length - 1; i >= 0; i--) { const k = cacheStore.key(i); if (k?.startsWith('lc.cache.' + url.hostname + '.')) cacheStore.removeItem(k); } } catch {}
  }
  let refreshInFlight = null;
  let generation = 0;
  function checkGeneration(expected) {
    if (generation !== expected) throw Object.assign(new Error('Session changed'), { status:401, code:'session_changed' });
  }
  function clearSetup() {
    states.delete(namespace);
    try { storage.removeItem(namespace + '.setup'); } catch {}
  }
  async function token(force = false, expected = generation) {
    checkGeneration(expected);
    if (!session) throw Object.assign(new Error('Session required'), { status: 401 });
    if (!force && session.expires_at > Math.floor(clock() / 1000) + 30) return session.access_token;
    if (!refreshInFlight || refreshInFlight.generation !== expected) {
      const previous = session;
      const refresh = { generation:expected, promise:null };
      refreshInFlight = refresh;
      refresh.promise = send('/auth/v1/token', { method: 'POST', body: { refresh_token: previous.refresh_token }, query: { grant_type: 'refresh_token' } })
        .then(data => {
          checkGeneration(expected);
          if (session !== previous) throw Object.assign(new Error('Session changed'), { status: 401, code:'session_changed' });
          return save(normalize(data)).access_token;
        })
        .catch(error => {
          if (generation === expected && session === previous && (error.status === 400 || error.status === 401)) save(null);
          throw error;
        })
        .finally(() => { if (refreshInFlight === refresh) refreshInFlight = null; });
    }
    return refreshInFlight.promise;
  }
  async function authorized(path, options = {}) {
    const expected = generation;
    const oldToken = await token(false,expected);
    checkGeneration(expected);
    try {
      const result = await send(path, { ...options, token:oldToken });
      checkGeneration(expected);
      return result;
    } catch (error) {
      checkGeneration(expected);
      if (error.status !== 401 || !session) throw error;
      const retryToken = session.access_token === oldToken ? await token(true,expected) : session.access_token;
      checkGeneration(expected);
      const result = await send(path, { ...options, token:retryToken });
      checkGeneration(expected);
      return result;
    }
  }
  const tablePath = table => '/rest/v1/' + encodeURIComponent(table);
  return {
    auth: {
      async signIn(email, password) {
        const expected = ++generation;
        save(null); clearSetup();
        const res = await send('/auth/v1/token', { method: 'POST', body: { email, password }, query: { grant_type: 'password' } });
        checkGeneration(expected);
        save(normalize(res));
        try { return await authorized('/auth/v1/user'); } catch (error) { if(generation===expected)save(null); throw error; }
      },
      async recover(email, redirectTo) {
        const destination = new URL(redirectTo);
        if (destination.protocol !== 'https:' || destination.origin !== globalThis.location?.origin || destination.hash || destination.search || destination.username || destination.password) throw new Error('Invalid recovery redirect');
        return send('/auth/v1/recover', { method:'POST', body:{email}, query:{redirect_to:destination.href} });
      },
      async importFragment(fragment) {
        const params = new URLSearchParams(fragment.replace(/^#/, ''));
        const type = params.get('type');
        if (!['invite', 'recovery'].includes(type) || !params.has('access_token') || !params.has('refresh_token')) return null;
        const expected = ++generation;
        const incoming = Object.fromEntries(params);
        clearSetup(); save(normalize(incoming));
        try { await authorized('/auth/v1/user'); } catch (error) { if(generation===expected)save(null); throw error; }
        checkGeneration(expected);
        try { storage.setItem(namespace + '.setup', type); } catch {}
        states.set(namespace, type);
        return type;
      },
      needsPassword() {
        try { return Boolean(states.get(namespace) || storage.getItem(namespace + '.setup')); } catch { return states.has(namespace); }
      },
      async setPassword(password) {
        const result = await authorized('/auth/v1/user', { method: 'PUT', body: { password } });
        clearSetup();
        return result;
      },
      user: () => session ? authorized('/auth/v1/user') : Promise.resolve(null),
      async signOut() {
        const previous = session;
        generation++;
        clearCache(); save(null); clearSetup();
        if (previous) {
          try { await send('/auth/v1/logout', { method: 'POST', token: previous.access_token, query: { scope: 'local' } }); } catch {}
        }
      },
    },
    list: (table, query = {}) => cached('list', table, query, () => authorized(tablePath(table), { query })),
    hasSession: () => Boolean(session),
    insert: (table, data) => authorized(tablePath(table), { method: 'POST', body: data, prefer: 'return=representation' }),
    update: (table, data, query) => {
      if (!query || !Object.keys(query).some(key => !['select', 'order', 'limit', 'offset'].includes(key))) throw new Error('Update requires an explicit filter');
      return authorized(tablePath(table), { method: 'PATCH', query, body: data, prefer: 'return=representation' });
    },
    rpc: (name, args = {}) => CACHED_RPCS.has(name)
      ? cached('rpc', name, args, () => authorized('/rest/v1/rpc/' + encodeURIComponent(name), { method: 'POST', body: args }))
      : authorized('/rest/v1/rpc/' + encodeURIComponent(name), { method: 'POST', body: args }),
    storage: {
      // Private-bucket upload; path segments are encoded one by one.
      async upload(bucket, path, blob) {
        const enc = String(path).split('/').map(encodeURIComponent).join('/');
        const access = await token();
        const response = await request(new URL('/storage/v1/object/' + encodeURIComponent(bucket) + '/' + enc, url), {
          method: 'POST', body: blob, cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
          headers: { apikey: config.supabaseKey, Authorization: 'Bearer ' + access, 'Content-Type': blob.type || 'application/octet-stream', 'x-upsert': 'false' } });
        if (!response.ok) { let data = null; try { data = await response.json(); } catch {} throw Object.assign(new Error(data?.message || ('HTTP ' + response.status)), { status: response.status }); }
        return path;
      },
      async signedUrl(bucket, path, expiresIn = 600) {
        const enc = String(path).split('/').map(encodeURIComponent).join('/');
        const data = await authorized('/storage/v1/object/sign/' + encodeURIComponent(bucket) + '/' + enc, { method: 'POST', body: { expiresIn } });
        const rel = data?.signedURL || data?.signedUrl;
        if (!rel) throw new Error('No signed URL');
        return new URL('/storage/v1' + (rel.startsWith('/') ? rel : '/' + rel), url).href;
      },
    },
  };
}
