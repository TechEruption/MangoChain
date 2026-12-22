const KEY = "mango_session";

export const session = {
  get() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } },
  set(v) { sessionStorage.setItem(KEY, JSON.stringify(v)); },
  clear() { sessionStorage.removeItem(KEY); },
};

export async function api(path, { method = "GET", body } = {}) {
  const s = session.get();
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", ...(s ? { Authorization: `Bearer ${s.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Cannot reach the backend (is it running on port 4000?)");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && s) {
    session.clear();
    window.location.reload();
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.consensus = data.consensus;
    throw err;
  }
  return data;
}
