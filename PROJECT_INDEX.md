# Project Index: Lince Track ERP

Generated: 2026-12-13 · Next.js 14.2 (Pages Router) · React 18 · TS · Supabase · Tailwind · Vercel

## 📁 Structure
```
src/
  pages/        UI routes + api/ (serverless routes)
  components/   Auth, Clientes, Configuracoes, Contratos, Dashboard, Faturas, Layout, Navbar, Propostas, Sidebar
  services/     Supabase CRUD per entity + zapiService (WhatsApp)
  lib/          supabase, apiAuth, apiFetch, cobranca, pix
  hooks/        useAuth, useLocalStorage
  utils/        formatters.ts
  types/        index.ts (all domain types)
supabase-*.sql  schema + 13 migrations + pg_cron job
public/         logos, etiqueta-instalacao.html
```

## 🚀 Entry Points
- App shell: `src/pages/_app.tsx` (React Query + MainLayout) · `/` → `src/pages/index.tsx`
- UI routes: `/login`, `/dashboard`, `/clientes` (1152 LOC), `/faturas` (954), `/relatorios` (946), `/propostas`, `/despesas`, `/contratos`, `/aniversariantes`, `/configuracoes`, `/whatsapp-logs`; stubs: `/vendas`, `/produtos`, `/estoque`
- API (`src/pages/api/`):
  - `cron/cobranca-automatica` GET/POST — auto billing, `CRON_SECRET` auth, triggered by pg_cron `*/2 11-14 * * *` (UTC)
  - `whatsapp/send` POST · `whatsapp/batch-today` POST · `whatsapp/logs` GET · `whatsapp/status` GET/DELETE
  - `automacao/config` GET/PUT
  - API auth: `requireUser()` (`lib/apiAuth.ts`); client calls via `apiFetch()` (`lib/apiFetch.ts`, adds bearer token)

## 📦 Core Modules
- **services/** (object literals, async try/catch)
  - `clienteService` getAll/getById/create/update/delete/toggleAtivo
  - `veiculoService` getByClienteId/create/update/delete
  - `faturaService` getAll/getById/getByClienteId/getByMonth/create/createMany/update/delete/toggleStatus/updateOverdue/markWhatsappSent/checkExists
  - `despesaService` getAll/getByMonth/getByCategoria/create/update/delete/toggleStatus
  - `contratoService` getAll/create/updateStatus/updateAssinado/delete/updateOverdue
  - `propostaService` (class instance, localStorage fallback) get/create/update/delete/updateStatus
  - `zapiService` sendMessage/checkStatus/getQrCode/disconnect (Z-API WhatsApp)
- **lib/cobranca.ts** — `supabaseAdmin` (service role), `hojeBrasil`, `vencimentosDoDia`, `enviarMensagemFatura`, TZ America/Sao_Paulo
- **lib/pix.ts** — `gerarPixCopiaECola` (EMV + CRC16), `pixDaFatura`, `PIX_RECEBEDOR`
- **utils/formatters.ts** — formatCurrency/Date/Phone/CNPJ, generateWhatsappLink, generateBillingMessage, generateOverdueMessage
- **types/index.ts** — Veiculo, Cliente, Fatura, Despesa, Usuario, Contrato, PropostaComercial
- **Key components** — InvoiceModal, BatchExportModal (jszip PDFs), ClienteFormModal, ContratoForm/ViewModal, PropostaModal, AutomacaoCobrancaCard

## 🗄️ Database (Supabase, RLS on)
- Tables: clientes, veiculos, faturas, despesas, propostas_comerciais, contratos, whatsapp_logs, automacao_config
- Views: v_clientes_resumo, v_faturas_detalhadas, v_resumo_financeiro_mensal, v_despesas_por_categoria, v_aniversariantes_mes
- Base: `supabase-schema.sql`; migrations `supabase-migration-*.sql`; cron `supabase-cron-cobranca-automatica.sql`

## 🔧 Configuration
- `next.config.js`, `tsconfig.json` (`@/*` → `src/*`), `tailwind.config.ts`, `postcss.config.js`, `.eslintrc.json`, `vercel.json` (region iad1)
- Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `ZAPI_CHANNEL_ID`, `ZAPI_TOKEN`, `WHATSAPP_TEST_NUMBER`

## 📚 Documentation
- `CLAUDE.md` project guide · `INDEX.md` detailed KB · `README.md` setup · `VALIDACAO-DATABASE.md` DB checklist

## 🧪 Tests
- None (no test framework configured). Validation = `npm run lint` + `npm run build`.

## 🔗 Key Dependencies
next 14.2.35 · @supabase/supabase-js ^2.39 · @tanstack/react-query ^5.17 · zustand ^4.4 · recharts ^2.10 · jspdf ^4.2 · html2canvas ^1.4 · jszip ^3.10 · tailwindcss ^3.3

## 📝 Quick Start
1. `npm install` and set env vars in `.env.local`
2. Apply `supabase-schema.sql` then migrations in Supabase
3. `npm run dev` (port 3000) · `npm run lint` · `npm run build`
