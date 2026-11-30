const API_BASE = import.meta.env.VITE_API_URL || '';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const fetchDashboard = () => request('/api/dashboard');

export const parseVoiceTranscript = (transcript) =>
  request('/api/voice/parse', {
    method: 'POST',
    body: JSON.stringify({ transcript }),
  });

export const confirmTransaction = (payload) =>
  request('/api/transactions/confirm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const undoTransaction = (id) =>
  request(`/api/transactions/${id}/undo`, { method: 'POST' });