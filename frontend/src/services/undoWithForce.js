// Desfazer com deteção de conflito: se o lote foi editado depois de
// aplicado, o servidor responde 409 UNDO_CONFLICT e só força após
// confirmação explícita do utilizador.
import { t } from '../i18n/index.js';
import { confirmDanger } from './confirmDialog.js';

export async function undoWithForce(undoFn) {
  try {
    return await undoFn(false);
  } catch (error) {
    if (error?.code !== 'UNDO_CONFLICT') throw error;
    const confirmed = await confirmDanger(t(
      'Este lote já foi editado depois de aplicado. Desfazer apaga essa edição. Forçar mesmo assim?'));
    if (!confirmed) throw error;
    return undoFn(true);
  }
}
