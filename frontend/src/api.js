const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api';

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try { message = (await response.json()).detail || message; } catch { /* keep fallback */ }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

export const getTransactions = () => request('/transactions?limit=100');
export const getSummary = () => request('/summary');
export const getCustomers = () => request('/customers');
export const createCustomer = (customer) => request('/customers', { method: 'POST', body: JSON.stringify(customer) });
export const getReports = (period = 'week') => request(`/reports?period=${period}`);
export const getSettings = () => request('/settings');
export const updateSettings = (settings) => request('/settings', { method: 'PUT', body: JSON.stringify(settings) });
export const interpretEntry = (text, language, speech_confidence) => request('/interpret', {
  method: 'POST', body: JSON.stringify({ text, language, speech_confidence }),
});
export const askQuestion = (question, language) => request('/ask', {
  method: 'POST', body: JSON.stringify({ question, language }),
});
export const createTransaction = (entry) => request('/transactions', {
  method: 'POST', body: JSON.stringify(entry),
});
export const updateTransaction = (id, changes) => request(`/transactions/${id}`, {
  method: 'PUT', body: JSON.stringify(changes),
});
export const deleteTransaction = (id) => request(`/transactions/${id}`, { method: 'DELETE' });
