// Privacidade real (não blur): com o modo ligado, montantes, descrições,
// nomes e contas não existem no HTML renderizado — só •••• de largura fixa.
// Fixtures 100% sintéticas.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { initI18n, setLocale } from '../src/i18n/index.js';
import { usePrivacyMode } from '../src/composables/usePrivacyMode.ts';
import { formatCents, formatSignedCents, maskSensitiveText } from '../src/utils/formatters.js';
import TransactionsTable from '../src/components/transactions/TransactionsTable.vue';
import TransactionMobileCard from '../src/components/transactions/TransactionMobileCard.vue';
import UiMetricCard from '../src/components/ui/UiMetricCard.vue';
import { cancelReauth, reauthState, requestPin } from '../src/services/reauthService.js';

vi.mock('../src/services/backupService.js', () => ({
  backupService: {
    getSettings: vi.fn(async () => null),
    getSecurityStatus: vi.fn(async () => null),
    getAudit: vi.fn(async () => [])
  }
}));
vi.mock('../src/services/authService.js', () => ({
  authService: {
    sessions: vi.fn(async () => ({ sessions: [] })),
    // Estado PIN desconhecido: status falha, pinSet fica null.
    status: vi.fn(async () => { throw new Error('offline sintético'); }),
    apiTokens: vi.fn(async () => ({ tokens: [] })),
    vaultStatus: vi.fn(async () => ({ enabled: false }))
  }
}));
vi.mock('../src/services/vaultService.js', () => ({
  vaultService: { status: vi.fn(async () => ({ enabled: false, locked: false })) }
}));

const norm = (s) => s.replace(/[  ]/g, ' ');
const TX = {
  id: 1, date: '2026-12-01', description: 'Loja Sintética XYZ', notes: 'Nota sintética secreta',
  account_name: 'Conta Sintética 9876', person_name: 'Pessoa Sintética',
  category_id: null, type: 'EXPENSE', amount: -1234567, tags: []
};

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
afterEach(() => { usePrivacyMode().setPrivacyBlur(false); localStorage.clear(); });

describe('formatadores partilhados mascaram na fonte', () => {
  it('formatCents/formatSignedCents/maskSensitiveText devolvem •••• e restauram', () => {
    const visible = norm(formatCents(1234567));
    expect(visible).toContain('12 345,67');
    usePrivacyMode().setPrivacyBlur(true);
    expect(formatCents(1234567)).toBe('••••');
    expect(formatCents(0)).toBe('••••');
    expect(formatSignedCents(-1234567)).toBe('••••');
    expect(maskSensitiveText('Loja Sintética XYZ')).toBe('••••');
    expect(maskSensitiveText('')).toBe('');
    expect(maskSensitiveText(null)).toBe('');
    usePrivacyMode().setPrivacyBlur(false);
    expect(norm(formatCents(1234567))).toBe(visible);
    expect(maskSensitiveText('Loja Sintética XYZ')).toBe('Loja Sintética XYZ');
  });
});

describe('HTML renderizado sem valor nem descrição (privacidade ON)', () => {
  it('TransactionsTable + TransactionMobileCard + UiMetricCard', async () => {
    const formatted = norm(formatSignedCents(TX.amount));
    usePrivacyMode().setPrivacyBlur(true);
    const table = mount(TransactionsTable, {
      props: {
        transactions: [TX], categories: [], isSelected: () => false,
        pagination: { offset: 0, limit: 20 }, totalCount: 1
      }
    });
    const card = mount(TransactionMobileCard, { props: { tx: TX, categories: [] } });
    const metric = mount(UiMetricCard, {
      props: { title: 'Saldo', value: formatted, subtitle: `Âmbito sintético ${formatted}` }
    });
    for (const w of [table, card, metric]) {
      const html = norm(w.html());
      expect(html).toContain('••••');
      expect(html).not.toContain('Loja Sintética XYZ');
      expect(html).not.toContain('Nota sintética secreta');
      expect(html).not.toContain('Conta Sintética 9876');
      expect(html).not.toContain('Pessoa Sintética');
      expect(html).not.toContain('12 345,67');
      expect(html).not.toContain('Âmbito sintético');
      w.unmount();
    }
    // Desligar restaura sem recarregar (reatividade via ref partilhada).
    usePrivacyMode().setPrivacyBlur(false);
    const card2 = mount(TransactionMobileCard, { props: { tx: TX, categories: [] } });
    expect(card2.html()).toContain('Loja Sintética XYZ');
    card2.unmount();
  });
});

describe('gate PIN Sistema', () => {
  it('cancelar o PIN rejeita e não executa a operação destrutiva', async () => {
    let executed = false;
    const pending = (async () => {
      await requestPin();
      executed = true;
    })();
    expect(reauthState.open).toBe(true);
    cancelReauth();
    await expect(pending).rejects.toMatchObject({ code: 'REAUTH_CANCELLED' });
    expect(executed).toBe(false);
    expect(reauthState.open).toBe(false);
  });

  it('estado PIN desconhecido (null) não mostra controlos PIN ativos', async () => {
    const { default: SystemBackupPanel } = await import('../src/components/maintenance/SystemBackupPanel.vue');
    const w = mount(SystemBackupPanel, { attachTo: document.body });
    await flushPromises();
    expect(w.text()).toContain('A carregar estado de segurança');
    for (const id of ['#new-pin', '#auto-lock']) {
      expect(w.get(id).attributes('disabled')).toBeDefined();
    }
    const buttons = w.findAll('button');
    const byText = (label) => buttons.find((b) => b.text().trim() === label);
    for (const label of ['Nunca', '5 min', 'Guardar tempo de bloqueio', 'Guardar PIN', 'Remover PIN']) {
      expect(byText(label)?.attributes('disabled'), label).toBeDefined();
    }
    w.unmount();
  });
});
