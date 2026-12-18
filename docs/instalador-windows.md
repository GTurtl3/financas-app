# Instalador Windows — avaliação e caminho

🌐 [English](windows-installer.md) · **Português (PT-PT)**

Objetivo: duplo clique, sem Node/npm, dados em `%APPDATA%\FinancasApp`,
updates sem perder dados. Restrição real no PC do David: **Smart App
Control (SAC)** bloqueia binários não assinados e não tem exceção por app.
Não prometemos contornar o SAC nem recomendamos desligá-lo (depois de
desligado, só volta com reset do Windows).

| Via | Tamanho | Assinatura/SAC | Esforço | Veredicto |
|---|---|---|---|---|
| **Docker** (entregue) | imagem ~200 MB | não aplicável | feito | **via garantida hoje** |
| Bundle portátil Node oficial + app | ~80–120 MB zip | `node.exe` assinado, mas `better-sqlite3.node` não → SAC pode bloquear | scaffold entregue (`scripts/package-windows.mjs`) | testar no PC; se bloquear, não é via |
| Electron | ~150 MB+ | instalador/app não assinados → SAC/SmartScreen bloqueiam | médio | só com certificado |
| Tauri | ~10–20 MB + sidecar Node | idem sem certificado; sidecar nativo igual | alto (Rust) | só com certificado |
| Certificado de assinatura (OV/EV ou Azure Trusted Signing) | — | resolve SAC/SmartScreen | custo anual + identidade | decisão do David se quiser instalador a sério |
| Migrar `better-sqlite3` → `node:sqlite` (Node ≥22) | bundle sem módulos nativos | só binários assinados da Microsoft/Node | refactor + testes | **melhor caminho futuro** para bundle/instalador sem certificado |

## O que está entregue

- `scripts/package-windows.mjs`: monta `dist-windows/FinancasApp/`
  (runtime Node, backend, frontend compilado, `Financas.bat`, BD em
  `%APPDATA%\FinancasApp`, loopback, abre o browser).
- `packaging/windows/ci-windows.yml`: workflow de CI (build + bundle + zip
  como artefato). A integração atual não tem permissão `workflows`, por isso
  o ficheiro vai fora de `.github/workflows/`; para ativar, mover para
  `.github/workflows/windows-bundle.yml` (um commit manual ou permissão nova).
- Desinstalação = apagar a pasta; dados em `%APPDATA%` ficam até apagares
  à mão (propositado: nunca perder finanças num uninstall).
- Auto-update: não incluído; atualizar = extrair zip novo por cima
  (dados fora da pasta da app).

## Próximo passo recomendado

Testar o bundle no PC (SAC decide em 1 minuto). Se bloquear: Docker fica a
via oficial e o investimento seguinte é a migração para `node:sqlite`,
que remove o único binário nativo e torna bundle/instalador viáveis.
