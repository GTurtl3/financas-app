// Sessões, emparelhamento e PIN de bloqueio (ADR 006): extraído de
// SystemBackupPanel.vue. Dependências injetadas (emit/runBusy do painel).
import { onUnmounted, ref } from 'vue';
import { useI18n } from '../i18n/index.js';
import { authService } from '../services/authService.js';
import { confirmDanger } from '../services/confirmDialog.js';

export function useSystemAuth({ emit, runBusy }) {
  const { t } = useI18n();
  const authSessions = ref([]);
  const pairingCode = ref('');
  const pairingSecondsLeft = ref(0);
  let pairingTimer = null;
  const newPin = ref('');
  const pinSet = ref(null);
  const autoLockMinutes = ref(0);
  const savedAutoLockMinutes = ref(0);
  const pinFeedback = ref('');
  const pinFeedbackError = ref(false);

  async function loadAuthTab() {
    try {
      authSessions.value = (await authService.sessions()).sessions;
    } catch (error) {
      emit('error', t('Não foi possível carregar as sessões: {0}', [error.message]));
    }
    let status = null;
    try {
      status = await authService.status();
    } catch (error) {
      emit('error', t('Não foi possível carregar o estado de segurança: {0}', [error.message]));
    }
    if (status) {
      pinSet.value = Boolean(status.pin_set);
      autoLockMinutes.value = Number(status.auto_lock_minutes) || 0;
      savedAutoLockMinutes.value = autoLockMinutes.value;
    }
  }

  async function generatePairingCode() {
    await runBusy('pairing-code', async () => {
      try {
        pairingCode.value = (await authService.pairingCode()).code;
        pairingSecondsLeft.value = 120;
        clearInterval(pairingTimer);
        pairingTimer = setInterval(() => {
          pairingSecondsLeft.value -= 1;
          if (pairingSecondsLeft.value <= 0) {
            pairingSecondsLeft.value = 0;
            pairingCode.value = '';
            clearInterval(pairingTimer);
          }
        }, 1000);
      } catch (error) { emit('error', error.message); }
    });
  }
  async function copyPairingCode() {
    try {
      await navigator.clipboard.writeText(pairingCode.value);
      emit('success', t('Código de emparelhamento copiado.'));
    } catch {
      emit('error', t('Não foi possível copiar automaticamente. Copia o código manualmente.'));
    }
  }

  async function revokeAuthSession(session) {
    const warning = session.current
      ? t('Revogar ESTA sessão? Vais ser desligado neste dispositivo e terás de emparelhar outra vez.')
      : t('Revogar a sessão "{0}"?', [session.label]);
    if (!await confirmDanger(warning)) return;
    await runBusy(`revoke:${session.id}`, async () => {
      try {
        await authService.revokeSession(session.id);
        await loadAuthTab();
      } catch (error) { emit('error', error.message); }
    });
  }

  async function savePin() {
    await runBusy('pin-save', async () => {
    try {
      await authService.setPin(newPin.value, autoLockMinutes.value);
      newPin.value = '';
      await loadAuthTab();
      pinFeedbackError.value = false;
      pinFeedback.value = autoLockMinutes.value > 0
        ? t('PIN guardado. A sessão bloqueia após {0} minutos sem atividade.', [autoLockMinutes.value])
        : t('PIN guardado. O bloqueio automático está desligado (0 minutos).');
    } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
    });
  }

  const AUTO_LOCK_PRESETS = [0, 5, 15, 30, 60];
  async function saveAutoLock() {
    await runBusy('auto-lock-save', async () => {
      try {
        // PIN vazio = mudar só o tempo, mantendo o PIN atual.
        await authService.setPin('', autoLockMinutes.value);
        await loadAuthTab();
        pinFeedbackError.value = false;
        pinFeedback.value = autoLockMinutes.value > 0
          ? t('Tempo guardado. A sessão bloqueia após {0} minutos sem atividade.', [autoLockMinutes.value])
          : t('Tempo guardado. O bloqueio automático está desligado: nunca bloqueia sozinho.');
      } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
    });
  }

  async function removePin() {
    if (!await confirmDanger(t('Remover o PIN de bloqueio?'))) return;
    await runBusy('pin-remove', async () => {
    try {
      await authService.removePin();
      await loadAuthTab();
      pinFeedbackError.value = false;
      pinFeedback.value = t('PIN removido.');
    } catch (error) { pinFeedbackError.value = true; pinFeedback.value = error.message; }
    });
  }

  onUnmounted(() => clearInterval(pairingTimer));

  return {
    authSessions, pairingCode, pairingSecondsLeft, newPin, pinSet,
    autoLockMinutes, savedAutoLockMinutes, pinFeedback, pinFeedbackError,
    AUTO_LOCK_PRESETS, loadAuthTab, generatePairingCode, copyPairingCode,
    revokeAuthSession, savePin, saveAutoLock, removePin
  };
}
