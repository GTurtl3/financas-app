// Formatação PT-PT/EN e rótulos/âmbitos das métricas migradas no PR6B
// (previsão do Planeamento e resumo do perfil em Pessoas).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import {
  formatCents, formatSignedCents, parseEurosToCents, centsToEuroInput,
  formatLocaleNumber, formatDatePt, getTransactionTypeMeta
} from '../src/utils/formatters.js';
import PlanningForecastPanel from '../src/components/planning/PlanningForecastPanel.vue';
import PersonSummaryCards from '../src/components/people/PersonSummaryCards.vue';

const norm = (s) => s.replace(/[\u00a0\u202f]/g, ' ');

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
afterAll(async () => { await setLocale('pt'); });

describe('formatação PT-PT', () => {
  it('moeda, sinal explícito e input monetário', () => {
    expect(norm(formatCents(1234567))).toBe('12 345,67 €');
    expect(norm(formatCents(-1299))).toBe('-12,99 €');
    expect(norm(formatSignedCents(500))).toBe('+5,00 €');
    expect(norm(formatSignedCents(0))).toBe('0,00 €');
    expect(norm(centsToEuroInput(1234567))).toBe('12 345,67');
  });

  it('parse de euros PT e percentagem/data localizadas', () => {
    expect(parseEurosToCents('1.234,56')).toBe(123456);
    expect(parseEurosToCents('-12,99')).toBe(-1299);
    expect(parseEurosToCents('abc')).toBeNull();
    expect(formatLocaleNumber(82.5, 1)).toBe('82,5');
    expect(formatDatePt('2026-12-31')).toBe('31/12/2026');
    expect(getTransactionTypeMeta('EXPENSE').label).toBe('Despesa');
  });
});

describe('formatação EN', () => {
  it('moeda e parse seguem o idioma ativo', async () => {
    await setLocale('en');
    expect(norm(formatCents(123456))).toContain('1,234.56');
    expect(parseEurosToCents('1,234.56')).toBe(123456);
    expect(getTransactionTypeMeta('INCOME').label).toBe('Income');
    await setLocale('pt');
  });
});

describe('rótulos e âmbitos das métricas', () => {
  it('previsão: cartões com período e horizonte emite dias', async () => {
    const forecast = {
      from: '2026-12-23', to: '2027-03-23', days: 90,
      start_balance: 100000, min_balance: -5000, min_balance_date: '2027-01-15',
      end_balance: 80000, alerts: [], events: []
    };
    const w = mount(PlanningForecastPanel, { props: { forecast, horizonDays: 90 } });
    const text = norm(w.text());
    expect(text).toContain('Âmbito: todas as contas ativas');
    expect(text).toContain('Saldo atual (todas as contas)');
    expect(text).toContain(norm(formatCents(100000)));
    expect(text).toContain('Saldo mínimo previsto');
    expect(text).toContain('-50,00 €');
    expect(text).toContain('em 15/01/2027');
    expect(text).toContain('Saldo no fim do horizonte');
    const radios = w.findAll('[role="radio"]');
    expect(radios.map((r) => r.text())).toEqual(['30 dias', '90 dias']);
    await radios[0].trigger('click');
    expect(w.emitted('horizon')).toEqual([[30]]);
  });

  it('resumo pessoa: saldo rotulado e âmbito desde sempre', () => {
    const person = {
      type: 'PERSON', net_balance: 2500, owed_to_me_total: 4000,
      paid_me_total: 1500, i_owe_total: 0, i_paid_total: 500,
      activity_summary: null
    };
    const w = mount(PersonSummaryCards, { props: { person, isEntity: false } });
    const text = norm(w.text());
    expect(text).toContain('Deve-te no total');
    expect(text).toContain('25,00 €');
    expect(text).toContain('Devem-me');
    expect(text).toContain('Já me pagaram');
    expect(text.match(/Desde sempre/g)).toHaveLength(5);
  });

  it('resumo entidade: gasto/recebido/balanço desde sempre', () => {
    const person = {
      type: 'ENTITY', net_balance: 0,
      activity_summary: {
        total_spent: 30000, total_received: 10000,
        net_flow: -20000, transaction_count: 7
      }
    };
    const w = mount(PersonSummaryCards, { props: { person, isEntity: true } });
    const text = norm(w.text());
    expect(text).toContain('Total Gasto');
    expect(text).toContain('300,00 €');
    expect(text).toContain('Total Recebido');
    expect(text).toContain('Balanço Líquido');
    expect(text).toContain('-200,00 €');
    expect(text).toContain('N.º de Movimentos');
    expect(text.match(/Desde sempre/g)).toHaveLength(4);
  });
});
