// UiConfirmModal + confirmDialog: substitui os 55 window.confirm
// (inventário 2027-01-02) sem mudar semântica — cancelar/Escape é
// no-op (false), confirmar resolve true uma vez, destrutivo foca
// Cancelar. Inclui fluxo migrado representativo (undoWithForce) e a
// asserção grep de que não resta nenhum window.confirm( em src/.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { initI18n, setLocale } from '../src/i18n/index.js';
import UiConfirmModal from '../src/components/ui/UiConfirmModal.vue';
import { confirmDanger, confirmDialog } from '../src/services/confirmDialog.js';
import { undoWithForce } from '../src/services/undoWithForce.js';

beforeAll(async () => { await initI18n(); await setLocale('pt'); });
let host;
afterEach(() => { host?.unmount(); host = null; document.body.innerHTML = ''; });

function mountHost() {
  host = mount(UiConfirmModal, { attachTo: document.body });
  return host;
}
const dialog = () => document.querySelector('[role="alertdialog"]');
const button = (label) => [...document.querySelectorAll('button')]
  .find((b) => b.textContent.trim() === label);

describe('confirmDialog + UiConfirmModal', () => {
  it('confirmar resolve true; alertdialog rotulado e descrito', async () => {
    mountHost();
    const promise = confirmDialog('Aplicar as regras?');
    await nextTick();
    expect(dialog()).toBeTruthy();
    expect(dialog().getAttribute('aria-modal')).toBe('true');
    const title = document.getElementById(dialog().getAttribute('aria-labelledby'));
    const message = document.getElementById(dialog().getAttribute('aria-describedby'));
    expect(title.textContent).toContain('Confirmar');
    expect(message.textContent).toContain('Aplicar as regras?');
    button('Confirmar').click();
    await expect(promise).resolves.toBe(true);
    await nextTick();
    expect(dialog()).toBeNull();
  });

  it('cancelar e Escape resolvem false (no-op)', async () => {
    mountHost();
    const first = confirmDialog('Continuar?');
    await nextTick();
    button('Cancelar').click();
    await expect(first).resolves.toBe(false);

    const second = confirmDialog('Continuar outra vez?');
    await nextTick();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await expect(second).resolves.toBe(false);
    await nextTick();
    expect(dialog()).toBeNull();
  });

  it('destrutivo: foco inicial em Cancelar e botão danger; normal foca Confirmar', async () => {
    mountHost();
    const danger = confirmDanger('Eliminar a conta "Exemplo"?');
    await nextTick(); await nextTick();
    expect(document.activeElement).toBe(button('Cancelar'));
    expect(button('Confirmar').className).toContain('btn-danger');
    button('Cancelar').click();
    await expect(danger).resolves.toBe(false);

    const normal = confirmDialog('Ligar os pares?');
    await nextTick(); await nextTick();
    expect(document.activeElement).toBe(button('Confirmar'));
    expect(button('Confirmar').className).toContain('btn-primary');
    button('Confirmar').click();
    await expect(normal).resolves.toBe(true);
  });

  it('devolve o foco a quem abriu e faz fila de pedidos concorrentes', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Eliminar';
    document.body.appendChild(opener);
    opener.focus();
    mountHost();
    const first = confirmDanger('Primeiro?');
    const second = confirmDialog('Segundo?');
    await nextTick(); await nextTick();
    expect(dialog().textContent).toContain('Primeiro?');
    button('Confirmar').focus();
    button('Confirmar').click();
    await expect(first).resolves.toBe(true);
    await nextTick(); await nextTick();
    expect(dialog().textContent).toContain('Segundo?');
    // Fila: foco inicial reposto (Confirmar, não-destrutivo).
    expect(document.activeElement).toBe(button('Confirmar'));
    button('Cancelar').click();
    await expect(second).resolves.toBe(false);
    await nextTick(); await nextTick();
    expect(document.activeElement).toBe(opener);
  });

  it('fluxo migrado undoWithForce: cancelar não força, confirmar força uma vez', async () => {
    mountHost();
    const conflict = Object.assign(new Error('conflito'), { code: 'UNDO_CONFLICT' });
    const undoFn = vi.fn(async (force) => { if (!force) throw conflict; return 'forçado'; });

    const cancelled = undoWithForce(undoFn);
    cancelled.catch(() => {}); // handler já: rejeição esperada abaixo
    await flushPromises();
    expect(dialog().textContent).toContain('Forçar mesmo assim?');
    button('Cancelar').click();
    await expect(cancelled).rejects.toBe(conflict);
    expect(undoFn).toHaveBeenCalledTimes(1);

    const forced = undoWithForce(undoFn);
    await flushPromises();
    button('Confirmar').click();
    await expect(forced).resolves.toBe('forçado');
    expect(undoFn.mock.calls).toEqual([[false], [false], [true]]);
  });

  it('grep: zero window.confirm( em src/ e 55 sítios migrados', () => {
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(vue|js|ts)$/.test(name)) files.push(path);
      }
    };
    walk('src');
    const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(all.match(/window\.confirm\(/g) || []).toHaveLength(0);
    // 54 com await + confirmBulk devolve a promise ao caller (await lá).
    expect(all.match(/await confirm(?:Dialog|Danger)\(/g)).toHaveLength(54);
    expect(all).toContain('return confirmDialog(');
  });
});
