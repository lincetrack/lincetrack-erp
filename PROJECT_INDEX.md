# Project Index: Lince Track ERP

Updated: 2026-12-13 · Next.js 14.2 (Pages Router) · React 18 · TS · Supabase · Tailwind · Vercel (iad1)

## 📁 Structure
```
src/
  pages/        UI routes + api/ (serverless)
  components/   Auth, Clientes, Configuracoes, Contratos, Dashboard, Faturas, Layout, Navbar, NotasFiscais, Propostas, Sidebar
  services/     Supabase CRUD per entity + zapiService (WhatsApp) + nfseService (NFS-e client)
  lib/          supabase, apiAuth, apiFetch, cobranca, pix, nfse/ (server-only fiscal module)
  hooks/        useAuth, useLocalStorage, useViaCep
  utils/        formatters, documento (CPF/CNPJ)
  types/        index.ts (all domain types)
docs/nfse/      requisitos, design, workflow, REFERENCIA-SEFIN + official XSDs v1.01/v1.02
scripts/        validar-xsd.py (lxml, validates DPS/event samples)
supabase-*.sql  schema + migrations (incl. nfse, nfse-whatsapp) + pg_cron job
```

## 🚀 Entry Points
- App shell: `src/pages/_app.tsx` · UI: `/dashboard`, `/clientes`, `/faturas`, `/notas-fiscais`, `/relatorios`, `/propostas`, `/despesas`, `/contratos`, `/aniversariantes`, `/configuracoes`, `/configuracoes/fiscal`, `/whatsapp-logs`; stubs `/vendas`, `/produtos`, `/estoque`
- API (`src/pages/api/`, auth `requireUser()`; client via `apiFetch()`):
  - `cron/cobranca-automatica` (CRON_SECRET, pg_cron) · `automacao/config`
  - `whatsapp/send|batch-today|logs|status` · `whatsapp/simulador` (test sends: cobrança/recobrança/NFS-e)
  - `nfse/config|certificado|diagnostico|validar|emitir|exportar` · `nfse/[id]/reconciliar|cancelar|xml|pdf|whatsapp`

## 🧾 NFS-e module (`src/lib/nfse/`, Padrão Nacional, leiaute 1.02)
- `certificado` A1 .pfx parse + AES-256-GCM at rest · `db` service-role client · `config` fiscal config/pendências
- `sefinClient` mTLS to SEFIN + ADN (enviarDps, consultarDps w/o "DPS" prefix, consultarNfse, registrarEvento, testarConexao)
- `dps` DPS XML builder (finNFSe/indDest, cNBS before xDescServ) · `assinatura` XMLDSig + UTF-8 declaration · `evento` cancel e101101
- `validacao` tomador/fatura checks, competência · `emissao` emit/reconcile/cancel (idempotent, reuses rejected DPS number)
- `danfse` local DANFSe v2.1 PDF (jsPDF+QR) · `pdf` storage bucket `nfse` · `exportacao` monthly ZIP (xml/pdf/resumo.csv)
- `mensagem` WhatsApp caption · `exemplo` fictional NFS-e for simulator · `fixtures` test data
- Docs: `docs/nfse/REFERENCIA-SEFIN.md` (endpoints, homologation findings E1229/E1235/E0715)

## 📦 Core Modules
- **services/**: cliente, veiculo, fatura (marcarPago/marcarPendente), despesa, contrato, proposta (localStorage fallback), zapi (sendMessage, sendDocument, status), nfse (listarNotas, notasPorFaturas, referenciaNota, emitir/cancelar/exportar)
- **lib/cobranca.ts** — supabaseAdmin, `montarMensagensCobranca`, `enviarMensagemFatura`, TZ helpers
- **lib/pix.ts** — `gerarPixCopiaECola` (EMV+CRC16), `pixDaFatura`
- **Key components** — InvoiceModal, BatchExportModal, ClienteFormModal (+CamposEnderecoNfse), EmissaoLoteModal, CancelarNotaModal, AutomacaoCobrancaCard, SimuladorWhatsappCard, CertificadoCard, ConfigFiscalForm, ServicoFiscalCard

## 🗄️ Database (Supabase, RLS on)
- Tables: clientes, veiculos, faturas (+data_pagamento), despesas, propostas_comerciais, contratos, whatsapp_logs (+nfse_id, tipo nfse), automacao_config, nfse_config, nfse_servicos, nfse_certificado, nfses
- Function `nfse_reservar_numero()` · unique `uq_nfse_fatura_ativa` (no duplicate active note per fatura) · bucket `nfse`

## 🔧 Configuration
- `next.config.js`, `tsconfig.json` (`@/*`→`src/*`), `vitest.config.ts`, `tailwind.config.ts`, `.eslintrc.json`, `vercel.json`
- Env: SUPABASE URL/ANON/SERVICE_ROLE, `CRON_SECRET`, `ZAPI_CHANNEL_ID`, `ZAPI_TOKEN`, `WHATSAPP_TEST_NUMBER`, `NFSE_CERT_ENCRYPTION_KEY`, optional `NFSE_ASSINATURA=sha256`

## 📚 Documentation
- `CLAUDE.md` project guide · `INDEX.md` detailed KB · `README.md` setup · `VALIDACAO-DATABASE.md` DB checklist
- `docs/nfse/`: REQUISITOS, DESIGN, WORKFLOW (phases), REFERENCIA-SEFIN (API + homologation findings), `xsd/` official schemas

## 🧪 Tests (vitest, 26)
- `lib/nfse/dps.test.ts` (14) · `certificado.test.ts` (5) · `danfse.test.ts` (3) · `utils/documento.test.ts` (4)
- XSD check: `NFSE_GERAR_AMOSTRAS=<dir> npm test` then `python scripts/validar-xsd.py <dir>`

## 🔗 Key Dependencies
next 14.2.35 · supabase-js ^2.39 · react-query ^5.17 · jspdf ^4.2 · jszip ^3.10 · node-forge ^1.4 · xml-crypto ^6.4 · @xmldom/xmldom ^0.9 · qrcode ^1.5 · vitest ^3.2

## 📝 Quick Start
1. `npm install`; set `.env.local` · 2. apply schema + migrations in Supabase
3. `npm run dev` · `npm test` · `npm run lint` · `npm run build`
4. Workflow: branch → PR → merge to main → Vercel deploys production
