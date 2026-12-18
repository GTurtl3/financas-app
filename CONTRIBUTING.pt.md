# Contribuir

🌐 [English](CONTRIBUTING.md) · **Português (PT-PT)**

Obrigado pelo interesse! A FinançasApp é local-first: os dados de cada
pessoa vivem no computador dela. Contribuições devem preservar isso.

## Começar

```bash
git clone https://github.com/GTurtl3/financas-app.git
cd financas-app
npm run setup   # backend + frontend (Node >= 20)
npm run dev     # backend 127.0.0.1:3001 + frontend 5173
npm test        # testes backend
npm run build   # build frontend
```

Ou via Docker: `docker compose up -d --build` → http://localhost:3001

## Regras da casa

- **Nunca** commits com dados pessoais, extratos, bases de dados, `.env`
  ou segredos. O `.gitignore` bloqueia os padrões conhecidos; o CI também
  verifica. Dados de teste: sintéticos e óbvios.
- **Local-only por desenho:** sem chamadas externas, sem telemetria, sem
  contas. Funcionalidades que precisem de rede devem ser opt-in explícito
  e discutidas numa issue primeiro.
- **Segurança:** não enfraquecer o guard local (Host/Origin/token) nem
  expor a app à rede por omissão. Vulnerabilidades: ver `SECURITY.md`.
- **Dinheiro em cêntimos** (inteiros), SQL parametrizado, uploads com
  limite e validação.
- **Acessibilidade:** WCAG 2.2 AA (contraste, foco visível, labels,
  alvos ≥ 40 px). Sem dependências de UI novas sem discussão.
- Testes para lógica nova (`backend/tests/`), build verde.

## Fluxo

1. Abre uma issue a descrever o problema/proposta (ou comenta numa existente).
2. Cria uma branch a partir de `main`: `feat/...`, `fix/...`, `docs/...`.
3. PR pequeno e focado, com o template preenchido. CI tem de passar.
4. Reviews podem pedir ajustes — normal e bem-vindo.

Ao contribuir, aceitas que o teu contributo fica sob a licença MIT do projeto.
