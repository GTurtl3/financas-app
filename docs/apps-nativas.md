# Apps desktop e mobile

A mesma UI Vue gera três clientes: web/PWA, desktop (Tauri) e mobile
(Capacitor). A base de dados continua no PC/servidor caseiro; as apps
nativas são clientes emparelhados, não cópias da base de dados.

## Servidor

1. Mantém a app a correr no PC (Docker ou instalador).
2. Para o telemóvel, expõe só por Tailscale HTTPS
   (`https://o-teu-pc.ts.net`), nunca por port-forwarding público.
3. Gera um código em **Mais → Sistema → Gerar código de emparelhamento**.
4. Na app nativa, escreve o endereço do servidor e o código (2 minutos).

Desktop no mesmo PC pode usar `http://localhost:3001`. Endereços HTTP
públicos são recusados pela app.

## Desktop (Tauri)

Requer Rust e as dependências Tauri da plataforma.

```bash
npm install --prefix apps/desktop
npm run build --prefix apps/desktop
```

## Mobile (Capacitor)

Requer Android Studio (Android) ou Xcode/macOS (iOS). Os projetos
`android/` e `ios/` são gerados localmente e não ficam no repositório.

```bash
npm install --prefix apps/mobile
npm run sync --prefix apps/mobile
npm run add:android --prefix apps/mobile
npm run open:android --prefix apps/mobile
```

## Segurança e limites

- Emparelhamento continua de uso único; a sessão nativa dura 30 dias,
  é revogável e respeita o PIN/auto-lock.
- O token de sessão nativo fica no armazenamento da WebView da app;
  no servidor só fica o hash. Não partilhes o dispositivo desbloqueado.
- Sem PC/servidor ligado não há dados: sincronização encriptada é uma
  decisão separada, ainda não implementada.
- Instaladores assinados/lojas ainda não estão configurados.
