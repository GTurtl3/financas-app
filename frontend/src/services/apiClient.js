import { t } from '../i18n/index.js';
// Variables
const BASE_URL = '/api';

// Helper Methods
async function handleResponse(response) {
  if (response.status === 204) {
    return null;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data.error ? t(data.error) : null) || t("Erro HTTP {0}", [response.status]));
  }

  return data;
}

function buildQueryString(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') {
      searchParams.append(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
}

// Main Logic
export const apiClient = {
  get(path, params) {
    return fetch(`${BASE_URL}${path}${buildQueryString(params)}`).then(handleResponse);
  },

  patch(path, body) {
    return fetch(`${BASE_URL}${path}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(handleResponse);
  },
  
  post(path, body) {
    return fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(handleResponse);
  },

  put(path, body) {
    return fetch(`${BASE_URL}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(handleResponse);
  },

  delete(path) {
    return fetch(`${BASE_URL}${path}`, { method: 'DELETE' }).then(handleResponse);
  },

  uploadFormData(path, formData) {
    return fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      body: formData
    }).then(handleResponse);
  }
};