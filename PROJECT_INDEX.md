# Project Index: Lince Track ERP

Updated: 2026-12-13 (PR #30) · Next.js 14.2 (Pages Router) · React 18 · TS · Supabase · Tailwind · Vercel (iad1)

## 📁 Structure
```
src/
  pages/        UI routes + api/ (serverless)
  components/   Auth, Clientes, Configuracoes, Contratos, Dashboard, Faturas, Layout, Navbar, NotasFiscais, Propostas, Sidebar
  services/     Supabase CRUD per entity + zapiService (WhatsApp) + nfseService (NFS-e client)
  lib/          supabase, apiAuth, apiFetch, cobranca, pix, paginacao, ibge, nfse/ (server-only fiscal module)
  hooks/        useAuth, useLocalStorage, useViaCep
  utils/        formatters, documento (CPF/CNPJ)
  types/        index.ts (all domain types)
docs/nfse/      requisitos, design, workflow, REFERENCIA-SEFIN + official XSDs v1.01/v1.02
scripts/        validar-xsd.py (lxml, validates DPS/event samples)
supabase-*.sql  schema + migrations (nfse*, cobranca-*, whatsapp-*) + pg_cron job (run manually in SQL Editor)
```

## 🚀 Entry Points
- App shell: `src/pages/_app.tsx` · UI: `/dashboard`, `/clientes`, `/faturas`, `/notas-fiscais`, `/relatorios`, `/propostas`, `/despesas`, `/contratos`, `/aniversariantes`, `/configuracoes`, `/configuracoes/fiscal`, `/whatsapp-logs`; stubs `/vendas`, `/produtos`, `/estoque`
- API (`src/pages/api/`, auth `requireUser()`; client via `apiFetch()`):
  - `cron/cobranca-automatica` (CRON_SECRET, pg_cron) · `automacao/config`
  - `whatsapp/send|batch-today|logs|status` · `whatsapp/simulador` (test sends: cobrança/recobrança/NFS-e)
  - `nfse/config|certificado|diagnostico|validar|emitir|exportar` · `nfse/[id]/reconciliar|cancelar|xml|pdf|whatsapp`

## 🧾 NFS-e module (`src/lib/nfse/`, Padrão Nacional)
- Leiaute per environment: produção 1.01 (SEFIN 1.6.0), restrita 1.02; configurable (`leiaute_producao|restrita`), auto-retry other version on E1235
- DPS counters per environment (`nfse_reservar_numero_ambiente`), unique (ambiente, id_dps) · NEVER live-test in produção
- `certificado` A1 .pfx parse + AES-256-GCM at rest · `db` service-role client · `config` fiscal config/pendências
- `sefinClient` mTLS to SEFIN + ADN (enviarDps, consultarDps w/o "DPS" prefix, consultarNfse, registrarEvento, testarConexao)
- `dps` DPS XML builder (1.01/1.02 variants, `informarAliquota` E0625, `leiauteConfigurado`) · `assinatura` XMLDSig + UTF-8 declaration · `evento` cancel e101101
- `validacao` tomador/fatura checks, competência · `emissao` emit/reconcile/cancel (idempotent; dup only E0014; CPF E0245 → resend w/o address)
- `danfse` DANFSe portal layout v2.0 PDF (jsPDF+QR) · `pdf` storage bucket `nfse` · `exportacao` monthly ZIP (xml/pdf/resumo.csv)
- `mensagem` WhatsApp caption · `exemplo` fictional NFS-e for simulator · `fixtures` test data
- Docs: `docs/nfse/REFERENCIA-SEFIN.md` (endpoints, homologation findings E1229/E1235/E0715)

## 📦 Core Modules
- **services/**: cliente, veiculo, fatura (marcarPago/marcarPendente), despesa, contrato, proposta (localStorage fallback), zapi (sendMessage, sendDocument, status), nfse (listarNotas, notasPorFaturas, referenciaNota, emitir/cancelar/exportar)
- **lib/cobranca.ts** — supabaseAdmin, `janelasDoDia` (cobrança D-`dias_antes` w/ catch-up; recobrança D+4 +3 days), messages, WhatsApp pacing (1 client/cron run, jitter, ≥40 s auto / ≥20 s manual → 429, `limite_diario`)
- **lib/paginacao.ts** — `buscarTodasPaginas` (Supabase 1000-row cap; used by fatura/cliente/despesa getAll)
- **lib/pix.ts** — `gerarPixCopiaECola` (EMV+CRC16), `pixDaFatura`
- **Key components** — InvoiceModal, BatchExportModal, ClienteFormModal (+CamposEnderecoNfse), EmissaoLoteModal, CancelarNotaModal, AutomacaoCobrancaCard, SimuladorWhatsappCard, CertificadoCard, ConfigFiscalForm, ServicoFiscalCard

## 🗄️ Database (Supabase, RLS on)
- Tables: clientes, veiculos, faturas (+data_pagamento), despesas, propostas_comerciais, contratos, whatsapp_logs (+nfse_id, tipo nfse), automacao_config, nfse_config, nfse_servicos, nfse_certificado, nfses
- automacao_config: ativo, data_inicio, dias_recobranca, dias_antes_cobranca, limite_diario · pg_cron `* 11-14 * * *` UTC
- `nfse_reservar_numero_ambiente()` · `uq_nfse_fatura_ativa` (fatura_id, ambiente) · `uq_nfses_ambiente_id_dps` · bucket `nfse`

## 🔧 Configuration
- `next.config.js`, `tsconfig.json` (`@/*`→`src/*`), `vitest.config.ts`, `tailwind.config.ts`, `.eslintrc.json`, `vercel.json`
- Env: SUPABASE URL/ANON/SERVICE_ROLE, `CRON_SECRET`, `ZAPI_CHANNEL_ID`, `ZAPI_TOKEN`, `WHATSAPP_TEST_NUMBER`, `NFSE_CERT_ENCRYPTION_KEY`, optional `NFSE_ASSINATURA=sha256`

## 📚 Documentation
- `CLAUDE.md` project guide · `INDEX.md` detailed KB · `README.md` setup · `VALIDACAO-DATABASE.md` DB checklist
- `docs/nfse/`: REQUISITOS, DESIGN, WORKFLOW (phases), REFERENCIA-SEFIN (API + homologation findings), `xsd/` official schemas

## 🧪 Tests (vitest, 44)
- `lib/nfse/dps.test.ts` (18) · `certificado` (5) · `danfse` (5) · `lib/cobranca` (6) · `paginacao` (3) · `ibge` (2) · `utils/documento` (5)
- XSD check: `NFSE_GERAR_AMOSTRAS=<dir> npm test` then `python scripts/validar-xsd.py <dir>`

## 🔗 Key Dependencies
next 14.2.35 · supabase-js ^2.39 · react-query ^5.17 · jspdf ^4.2 · jszip ^3.10 · node-forge ^1.4 · xml-crypto ^6.4 · @xmldom/xmldom ^0.9 · qrcode ^1.5 · vitest ^3.2

## 📝 Quick Start
1. `npm install`; set `.env.local` · 2. apply schema + migrations in Supabase
3. `npm run dev` · `npm test` · `npm run lint` · `npm run build`
4. Workflow: branch → PR → merge to main (always, no asking) → Vercel deploys production
