# FinançasApp no telemóvel (PWA via Tailscale)

🌐 [English](phone.md) · **Português (PT-PT)**

Os dados vivem no teu PC/servidor de casa. O telemóvel acede-lhes por uma
rede privada (Tailscale) — **nunca** exponhas a app à internet aberta nem
faças port-forwarding no router.

## Limites honestos

- O PC/servidor tem de estar **ligado** (e o Docker a correr) para veres
  dados. Offline, a PWA mostra só a interface, sem dados — por desenho, o
  service worker nunca guarda respostas da API nem dados financeiros.
- A autenticação é a tua tailnet: só dispositivos da tua conta Tailscale
  chegam à app. Não partilhes a tailnet com quem não deve ver as tuas
  finanças.

## Passo a passo

### 1. Tailscale nos dois lados
1. Instala o [Tailscale](https://tailscale.com/download) no PC e no
   telemóvel (Android/iOS), **na mesma conta** (plano pessoal gratuito).
2. Confirma que ambos aparecem ligados na app/consola Tailscale.
3. Anota o nome do PC, ex.: `o-meu-pc.tail1234.ts.net`
   (consola Tailscale → Machines, ou `tailscale status` no PC).

### 2. Permitir esse nome na app
Na pasta da instalação (`FinancasApp`), cria/edita o ficheiro `.env`:

```ini
ALLOWED_HOSTS=o-meu-pc.tail1234.ts.net
CORS_ORIGIN=https://o-meu-pc.tail1234.ts.net
```

`ALLOWED_HOSTS` é uma lista exata (separada por vírgulas), sem wildcard:
qualquer outro Host/Origin recebe 403 do guard local. Reinicia a app:

```powershell
docker compose -f compose.release.yml up -d
```

### 3. Publicar só dentro da tailnet (HTTPS)
No PC:

```powershell
tailscale serve --bg 3001
```

Isto serve `https://o-meu-pc.tail1234.ts.net` → `localhost:3001`, visível
**só** dentro da tua tailnet (não é internet pública). Para desligar:
`tailscale serve --https=443 off`.

### 4. Instalar a PWA no telemóvel
1. Abre `https://o-meu-pc.tail1234.ts.net` no browser do telemóvel.
2. **Android/Chrome:** menu ⋮ → "Instalar app" / "Adicionar ao ecrã principal".
3. **iOS/Safari:** Partilhar → "Adicionar ao ecrã principal".

Ficas com ícone próprio e ecrã inteiro, como uma app nativa.

## Problemas comuns

- **403:** o nome em `ALLOWED_HOSTS` não bate certo com o URL (sem
  `https://`, sem porta), ou não reiniciaste a app depois do `.env`.
- **Não abre:** PC desligado/suspenso, Docker parado, ou Tailscale
  desligado num dos lados. Testa primeiro `http://localhost:3001` no PC.
- **Sem dados offline:** esperado — dados nunca ficam em cache no telemóvel.
