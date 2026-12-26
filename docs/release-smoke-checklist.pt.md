# Checklist manual de smoke da release

Sem Docker, em Windows, macOS e Linux, com dados de teste:

- [ ] Descarregar o bundle do SO, extrair e abrir pelo launcher; confirmar arranque e ecrã inicial.
- [ ] Confirmar que pedidos sem sessão são recusados e que o arranque 1-clique autentica.
- [ ] Criar conta, importar extrato de teste e reconciliar contagem e soma dos movimentos.
- [ ] Classificar um grupo em lote na triagem, desfazer e confirmar contagem/soma iguais.
- [ ] Descarregar backup encriptado e Kit de Recuperação; guardar fora da pasta da app.
- [ ] Numa instalação limpa, importar o Kit e restaurar; confirmar contagem/soma e integridade.
- [ ] Ativar o Cofre, bloquear, tentar palavra-passe errada, desbloquear e desativar.
- [ ] Atualizar uma cópia de dados v1.1.4; confirmar `.pre-v3.bak`, arranque e contagem/soma.
- [ ] Verificar ecrã mobile e desktop: navegação, texto legível e botões tocáveis.
- [ ] Confirmar `SHA256SUMS.txt` e avisos SmartScreen/Gatekeeper conforme o guia portátil.
