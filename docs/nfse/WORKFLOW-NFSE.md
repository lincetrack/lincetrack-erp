# NFS-e Padrão Nacional: Plano de Implementação

> Base: [REQUISITOS-NFSE.md](./REQUISITOS-NFSE.md) · [DESIGN-NFSE.md](./DESIGN-NFSE.md) · `/sc:workflow` de 2026-12-13
> Estratégia: **risco primeiro**. Conexão com a SEFIN e certificado são validados antes de construir telas.
> Uma **branch e um PR por fase** (padrão dos PRs #4–#6). A migration roda manualmente no SQL Editor do Supabase.

## Visão geral

```mermaid
flowchart LR
  F0[Fase 0<br/>Pesquisa técnica] --> F1[Fase 1<br/>Fundação]
  F1 --> CP1{{Checkpoint 1<br/>conexão SEFIN OK}}
  CP1 --> F2[Fase 2<br/>Núcleo fiscal]
  F2 --> F3[Fase 3<br/>Homologação]
  F3 --> CP3{{Checkpoint 3<br/>1ª nota na Prod. Restrita}}
  CP3 --> F4[Fase 4<br/>Operação]
  F4 --> F5[Fase 5<br/>Go-live]
  C[Contador: NBS, alíquota, competência] -.-> F5
```

| Fase | Branch | Esforço | Bloqueia |
|---|---|---|---|
| 0. Pesquisa técnica | (sem código) | 0,5–1 dia | 2 |
| 1. Fundação | `feat/nfse-fundacao` | 3–4 dias | 2 |
| 2. Núcleo fiscal | `feat/nfse-nucleo` | 5–7 dias | 3 |
| 3. Homologação | `feat/nfse-homologacao` | 2–4 dias | 4, 5 |
| 4. Operação | `feat/nfse-operacao` | 4–5 dias | 5 |
| 5. Go-live | `chore/nfse-go-live` | 1–2 dias | — |
| **Total** | | **~4–5 semanas** | |

---

## Fase 0: Pesquisa técnica (resolver os ⚠️ do design)

Objetivo: sair com respostas documentadas e com o XSD oficial no repositório. Sem código de produto.

| ID | Tarefa | Saída |
|---|---|---|
| 0.1 | Baixar o **XSD da DPS/NFS-e** e eventos (versão vigente, incluindo NT 007) do gov.br/nfse | `docs/nfse/xsd/` |
| 0.2 | Confirmar no Manual de Contribuintes: URLs base (produção e prod. restrita), formato de `Id` da DPS, algoritmo de assinatura, respostas de erro | seção "Referência API" em `docs/nfse/REFERENCIA-SEFIN.md` |
| 0.3 | **Série da DPS** para aplicativo próprio × emissor web (P4) | decisão registrada |
| 0.4 | **DANFSe**: existe endpoint oficial ativo ou o contribuinte gera? Leiaute exigido (NT 008?) (P5) | decisão registrada |
| 0.5 | Campos obrigatórios do tomador **CPF** (endereço?) (P6) | regra para `validacao.ts` |
| 0.6 | Campos do Simples Nacional na DPS (`opSimpNac`, `regApTribSN`, `totTrib`/`pTotTribSN`) | mapeamento final da seção 6 do design |
| 0.7 | Z-API Omni: tipo de conteúdo **documento** (P7) | payload confirmado |
| 0.8 | Context7: APIs atuais de `node-forge`, `xml-crypto`, `qrcode`, `jszip` | notas de uso |

✅ **Pronto quando:** todo ⚠️ do design tem resposta ou é aceito como risco, e `REFERENCIA-SEFIN.md` existe.

---

## Fase 1: Fundação (dados, configuração e certificado)

### 1A. Banco de dados
| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 1.1 | Migration: `faturas.data_pagamento` (+ backfill com `updated_at` das pagas), `clientes.codigo_ibge/numero/complemento`, `nfse_config`, `nfse_certificado`, `nfse_servicos`, `nfses`, índice único parcial, `whatsapp_logs.nfse_id`, função `nfse_reservar_numero()`, RLS, bucket `nfse` | `supabase-migration-nfse.sql` | 0 |
| 1.2 | Seed: serviço padrão `110501` / LC `11.05` (NBS e alíquota vazios), config com Maringá `4115200`, ambiente `producao_restrita` | idem | 1.1 |
| 1.3 | Tipos: `NfseConfig`, `NfseServico`, `Nfse`, `SituacaoNfse`; adicionar `data_pagamento` em `Fatura` e campos novos em `Cliente` | `src/types/index.ts` | 1.1 |

### 1B. Data de pagamento e cadastro do cliente
| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 1.4 | `toggleStatus` → `marcarPago(id, data)` / `marcarPendente(id)`. Ao voltar para pendente, limpar a data e **bloquear se houver nota emitida** | `faturaService.ts` | 1.3 |
| 1.5 | Modal "Data do pagamento" (padrão: hoje) ao marcar como pago. Mostrar a data na lista | `pages/faturas/index.tsx` | 1.4 |
| 1.6 | Cliente: campos número, complemento e IBGE. Preencher IBGE e endereço pelo CEP (ViaCEP). Rótulo "CPF/CNPJ" | `ClienteFormModal.tsx` | 1.3 |
| 1.7 | `src/utils/documento.ts`: `validarCPF`, `validarCNPJ`, `tipoDocumento`, `somenteDigitos` | novo | — |

### 1C. Configuração fiscal e certificado (servidor)
| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 1.8 | Adicionar deps `node-forge`, `@types/node-forge` | `package.json` | 0.8 |
| 1.9 | `certificado.ts`: `lerPfx(buffer, senha)` → `{ chavePem, certPem, titular, cnpj, validade }`; `cifrar`/`decifrar` AES-256-GCM com `NFSE_CERT_ENCRYPTION_KEY` | `src/lib/nfse/certificado.ts` | 1.8 |
| 1.10 | `config.ts`: `carregarConfigFiscal()` (service role) + `pendenciasEmissao(config)` (checklist) | `src/lib/nfse/config.ts` | 1.1, 1.9 |
| 1.11 | Rota `GET/PUT /api/nfse/config` | `pages/api/nfse/config.ts` | 1.10 |
| 1.12 | Rota `POST /api/nfse/certificado`: valida senha, CNPJ = prestador e validade; grava cifrado e metadados | `pages/api/nfse/certificado.ts` | 1.9 |
| 1.13 | `sefinClient.ts` (mínimo): `criarAgente(pfx, senha)` + `testarConexao(ambiente)` | `src/lib/nfse/sefinClient.ts` | 1.9 |
| 1.14 | Rota `POST /api/nfse/diagnostico`: testa mTLS com a SEFIN e mostra status, latência e região | `pages/api/nfse/diagnostico.ts` | 1.13 |

### 1D. Tela Configurações › Fiscal
| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 1.15 | `nfseService.ts` (cliente) com `apiFetch` | `src/services/nfseService.ts` | 1.11 |
| 1.16 | Seções Prestador, **Certificado** (upload, selo de validade), Serviço (sugestão 11.05.01, prévia da descrição), Emissão (ambiente, série, nº), checklist "Pronto para emitir" e botão **Testar conexão** | `components/Configuracoes/{ConfigFiscalForm,CertificadoCard,ServicoFiscalForm}.tsx`, `pages/configuracoes/fiscal.tsx` | 1.15 |
| 1.17 | Link na sidebar e no `/configuracoes` | `Sidebar.tsx`, `configuracoes/index.tsx` | 1.16 |
| 1.18 | Env `NFSE_CERT_ENCRYPTION_KEY` na Vercel e no `.env.local`; documentar no `CLAUDE.md` | — | 1.9 |

### 🚩 Checkpoint 1 (antes da Fase 2)
- [ ] `npm run lint` e `npm run build` limpos
- [ ] Migration aplicada; faturas antigas pagas têm `data_pagamento`
- [ ] Certificado A1 enviado; tela mostra titular, CNPJ e validade corretos
- [ ] **"Testar conexão" na Vercel** (não só local) retorna sucesso na Produção Restrita. **Se falhar por região, mover as rotas `/api/nfse/*` para `gru1` antes de seguir**
- [ ] PR da fase revisado e mergeado

---

## Fase 2: Núcleo fiscal (emitir, consultar, cancelar)

| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 2.1 | Adicionar `vitest` (devDep) + script `test`, só para `src/lib/nfse` e `src/utils` | `package.json`, `vitest.config.ts` | — |
| 2.2 | Testes de `documento.ts` (CPF/CNPJ) | `*.test.ts` | 1.7, 2.1 |
| 2.3 | `validacao.ts`: `validarTomador(cliente)`, `validarEmissao(fatura, config, notasAtivas)` → lista de pendências legíveis + testes | `src/lib/nfse/validacao.ts` | 0.5, 1.7 |
| 2.4 | `dps.ts`: `montarIdDps()`, `montarDps(dados)` → XML (puro) + `descricaoServico(modelo, vars)` + testes de snapshot | `src/lib/nfse/dps.ts` | 0.1, 0.6 |
| 2.5 | Validação do XML gerado contra o **XSD** em teste (`xmllint` via script ou lib) | `scripts/validar-xsd.*` | 2.4 |
| 2.6 | `assinatura.ts`: `assinarXml(xml, refId, chavePem, certPem)` (enveloped, algoritmos do manual) + teste de verificação | `src/lib/nfse/assinatura.ts` | 0.2, 0.8 |
| 2.7 | `sefinClient.ts` completo: `enviarDps`, `consultarDps(idDps)`, `consultarNfse(chave)`, `registrarEvento(chave, xml)`; gzip/base64; timeout 30 s; erros SEFIN normalizados | `src/lib/nfse/sefinClient.ts` | 1.13 |
| 2.8 | `evento.ts`: XML do cancelamento `e101101` + teste | `src/lib/nfse/evento.ts` | 0.1 |
| 2.9 | `emissao.ts`: `emitir(faturaId, userId)` (reserva nº → INSERT `processando` → montar/assinar/enviar → emitida/rejeitada/mantém processando); `reemitirRejeitada` (mesmo nº); `reconciliar(nfseId)`; `cancelar(nfseId, motivo, userId)` | `src/lib/nfse/emissao.ts` | 2.3–2.8 |
| 2.10 | Rotas `POST /api/nfse/validar`, `/emitir`, `/[id]/reconciliar`, `/[id]/cancelar`, `GET /[id]/xml` | `pages/api/nfse/**` | 2.9 |

✅ **Pronto quando:** testes unitários passam, o XML valida no XSD, e as rotas respondem a chamadas manuais (curl/Thunder) em Produção Restrita.

---

## Fase 3: Homologação na Produção Restrita

Roteiro manual. Registrar o resultado de cada item no PR.

| ID | Cenário | Esperado |
|---|---|---|
| 3.1 | Emitir para cliente **CPF** | `emitida`, chave e XML gravados |
| 3.2 | Emitir para cliente **CNPJ** | `emitida` |
| 3.3 | Emitir com cadastro incompleto | bloqueado **antes** de chamar a SEFIN, com a pendência legível |
| 3.4 | Forçar rejeição (ex.: série/código inválido) | `rejeitada` com erros; reprocessar com o **mesmo nº** funciona |
| 3.5 | Duplo clique / duas abas | só uma nota; a segunda chamada recebe "já existe" |
| 3.6 | Timeout simulado (timeout de 1 ms) → reconciliar | nota encontrada e marcada `emitida`, sem duplicar |
| 3.7 | Cancelar nota | `cancelada`, XML do evento gravado, fatura liberada |
| 3.8 | Voltar fatura com nota emitida para pendente | bloqueado |
| 3.9 | Ajustes de layout que a SEFIN apontar | corrigidos em `dps.ts` com teste novo |

### 🚩 Checkpoint 3
- [ ] Todos os cenários 3.1–3.8 ✓
- [ ] Nenhum dado do certificado nos logs da Vercel
- [ ] PR mergeado

---

## Fase 4: Operação (telas, lote, PDF, WhatsApp, exportação)

| ID | Tarefa | Arquivos | Dep. |
|---|---|---|---|
| 4.1 | `danfse.ts`: PDF server-side (jsPDF + `qrcode`) no leiaute definido em 0.4 → upload no bucket `nfse` | `src/lib/nfse/danfse.ts` | 0.4, F3 |
| 4.2 | Gerar o PDF automaticamente após `emitida` (falha no PDF **não** desfaz a nota); rota `GET /api/nfse/[id]/pdf` (gera se faltar → URL assinada) | `emissao.ts`, rota | 4.1 |
| 4.3 | Página **/notas-fiscais**: filtros (mês, situação, cliente), cards (qtd, valor, ISS), tabela, ações (PDF, XML, cancelar, verificar) | `pages/notas-fiscais/index.tsx`, `components/NotasFiscais/*` | F3 |
| 4.4 | **EmissaoLoteModal**: faturas pagas no mês sem nota → `/validar` → seleção → emissão sequencial com progresso por linha → "reprocessar rejeitadas" | `EmissaoLoteModal.tsx` | 4.3 |
| 4.5 | **CancelarNotaModal** (motivo + justificativa mín. de caracteres) | `CancelarNotaModal.tsx` | 4.3 |
| 4.6 | Faturas: coluna **NFS-e** (`—` / Emitir / nº ✓ / ⚠) + emissão avulsa com prévia | `pages/faturas/index.tsx` | 4.3 |
| 4.7 | `zapiService.sendDocument(phone, url, fileName, legenda)` (payload de 0.7) | `zapiService.ts` | 0.7 |
| 4.8 | Rota `POST /api/nfse/[id]/whatsapp` + log com `nfse_id`; botão por nota e envio em massa para os selecionados | rota, `notas-fiscais` | 4.2, 4.7 |
| 4.9 | `exportacao.ts` + `GET /api/nfse/exportar?mes&base` → ZIP (`xml/`, `pdf/`, `resumo.csv`; canceladas com XML do evento) | `src/lib/nfse/exportacao.ts`, rota | 4.2 |
| 4.10 | Sidebar: item "Notas Fiscais"; atualizar `CLAUDE.md` e `PROJECT_INDEX.*` | — | 4.3 |

### 🚩 Checkpoint 4 (em Produção Restrita)
- [ ] Lote de 5 faturas: 4 emitidas + 1 rejeitada proposital → reprocessada
- [ ] PDF abre, QR code leva à consulta pública
- [ ] WhatsApp entregue no `WHATSAPP_TEST_NUMBER`
- [ ] ZIP do mês confere com a tela (quantidade e soma)
- [ ] lint e build limpos; PR mergeado

---

## Fase 5: Go-live

| ID | Tarefa | Dep. |
|---|---|---|
| 5.1 | **Contador:** NBS, alíquota ISS, regra de competência (P1, P2), base da exportação (P3) | — |
| 5.2 | Preencher o serviço e `competencia_base`; o checklist "Pronto para emitir" fica todo verde | 5.1 |
| 5.3 | Ajustar série e próximo nº da DPS de produção (após a última nota do emissor web) | 0.3 |
| 5.4 | Trocar ambiente → **Produção** (com confirmação) | 5.2, 5.3 |
| 5.5 | **1ª nota real** acompanhada: conferir no Emissor Nacional web que aparece igual | 5.4 |
| 5.6 | 1º fechamento mensal real: lote + ZIP enviado ao contador, com retorno dele | 5.5 |

---

## Caminho crítico e paralelismo

**Caminho crítico:** 0.1/0.2 → 1.1 → 1.9 → 1.13 → **Checkpoint 1** → 2.4 → 2.6 → 2.9 → **Fase 3** → 4.1 → 4.9 → 5.4

Pode andar em paralelo:
- **5.1 (contador)**: pedir **agora**, porque é a dependência externa mais lenta.
- 1.5–1.7 (pagamento e cliente) em paralelo com 1.8–1.14 (certificado).
- 4.7 (Z-API documento) em qualquer momento após 0.7.

## Riscos e mitigação

| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| SEFIN bloqueia IP fora do Brasil (Vercel `iad1`) | Média | Alto | Teste no Checkpoint 1; plano B: rotas em `gru1` |
| Divergência de leiaute/assinatura | Alta | Médio | XSD no teste (2.5); Fase 3 dedicada a ajustes |
| Layout muda por NT da reforma tributária | Média | Médio | `dps.ts` isolado e com testes; acompanhar gov.br/nfse |
| Nota duplicada por timeout | Baixa | Alto | Índice único + reconciliação obrigatória (3.5, 3.6) |
| Contador demora | Média | Bloqueia go-live | Pedir já; Fases 1–4 não dependem dele |
| A1 vence | Certa (anual) | Alto | Alerta de 30 dias + bloqueio |

## Definição de pronto (feature)
- RF-01 a RF-08 dos requisitos atendidos
- Uma fatura nunca gera duas notas ativas (testado)
- XMLs guardados; ZIP mensal aceito pelo contador
- `CLAUDE.md`, `PROJECT_INDEX.*` e `.env` de exemplo atualizados
