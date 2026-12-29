import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code; }
}
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body && JSON.stringify(body) });
  } catch { throw new ApiError(0, 'Could not reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error || 'Something went wrong.', data?.code);
  return data;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const del = (p) => api(p, { method: 'DELETE' });

/** Loads a path. Keeps old data while reloading; `every` polls while the tab is visible. */
export function useApi(path, every) {
  const [state, set] = useState({ path: null, data: null, error: null });
  const load = useCallback(async () => {
    if (!path) return;
    try { const data = await api(path); set({ path, data, error: null }); }
    catch (error) { set((s) => ({ path, data: s.path === path ? s.data : null, error })); }
  }, [path]);
  useEffect(() => {
    let live = true;
    if (path) api(path).then((data) => live && set({ path, data, error: null }), (error) => live && set({ path, data: null, error }));
    const id = every && setInterval(() => document.visibilityState === 'visible' && load(), every);
    return () => { live = false; clearInterval(id); };
  }, [path, every, load]);
  const fresh = state.path === path;
  return { loaded: fresh, data: fresh ? state.data : null, error: fresh ? state.error : null, reload: load };
}

export const Me = createContext(null);
export const useMe = () => useContext(Me);
