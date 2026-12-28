import { describe, it, expect, beforeAll } from 'vitest';
import { initI18n, setLocale, t } from '../src/i18n/index.js';
import { getApiBase, setApiBase } from '../src/services/runtimeConfig.js';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });

describe('segunda passagem frontend', () => {
  it('web ignora apiBase envenenado em localStorage', () => {
    localStorage.setItem('financas.apiBase', 'https://evil.example');
    expect(getApiBase()).toBe('');
    expect(setApiBase('https://evil.example')).toBe(false);
    localStorage.removeItem('financas.apiBase');
  });
  it('i18n substitui parâmetros numa só passagem', () => {
    expect(t('Eliminar {0}? {1}', ['{1}', 'sim'])).toContain('{1}');
  });
});
