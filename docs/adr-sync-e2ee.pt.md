# ADR: Sincronização E2EE — pausada

**Estado:** pausada (2026-12-25). Não abrir o PR 1 do sync neste ciclo;
o foco é fechar a release `v1.2.0`.

## Contexto

Foi desenhada uma sincronização end-to-end encriptada (E2EE) opt-in:
snapshot encriptado + registo de operações (op-log) com relógio lógico
híbrido (HLC), servidor cego que guarda apenas blobs ilegíveis e chaves
apenas nos dispositivos.

A auditoria prévia (Regra Zero) confirmou uma lacuna de âmbito: desktop
(Tauri) e mobile (Capacitor) são clientes sem base de dados local. Tal
como desenhado, o sync ligaria apenas instâncias com SQLite local
(PC↔PC / PC↔servidor) e não daria, por si só, acesso no telemóvel com
o PC desligado.

## Decisão

- Pausar o sync E2EE. O acesso no telemóvel resolve-se com um segundo
  portátil Linux sempre ligado + Tailscale Serve, sem complexidade
  distribuída nova.
- Retomar apenas quando fizer sentido o âmbito PC↔PC, ou na v2.0 com
  base de dados local no telemóvel a usar o mesmo protocolo.

## Desenho registado para retomar

- **Âmbito fase 1:** instâncias com SQLite local (PC↔PC / PC↔servidor).
  BD local mobile é requisito da v2.0, não desta fase.
- **Captura de operações:** triggers SQLite genéricos por tabela, com
  guarda anti-eco obrigatória — só disparam com
  `WHEN (SELECT is_applying FROM sync_state WHERE id = 1) = 0`, dentro
  de transação — e sem funções JS (UDFs) nos triggers: gravam apenas
  staging leve (`entity_type`, `entity_sync_id`, `op_type`,
  `payload_json`) e o JS atribui `op_id` + HLC. Mantém compatibilidade
  com SQLite puro e um futuro `node:sqlite`.
- **Desfazer (undo):** desfazer uma operação já sincronizada emite uma
  operação inversa com novo HLC superior; nunca reescreve o passado,
  senão os dispositivos divergem. O mesmo vale para resolução de
  conflitos.
- **Criptografia:** herdar de `vaultCrypto.js` (AES-256-GCM, envelope
  KEK/DEK, scrypt), acrescentando HKDF por `epoch` e AAD estrito.
  Não herdar de `backupCrypto.js` (parâmetros mais fracos, sem AAD).
  Código criptográfico nunca é delegado e exige revisão linha a linha
  antes de merge.
- **Conflitos:** último a escrever vence por campo, com o valor preterido
  preservado para revisão; `is_locked = 1` vence sempre classificações
  automáticas; conflitos em montante, conta ou data são sempre
  sinalizados.
- **Tombstones** retidos 90 dias; dispositivo offline além da janela
  faz rebase a partir do último snapshot.
- Sync não é backup: os backups encriptados locais mantêm-se
  independentes.
