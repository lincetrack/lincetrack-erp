# NFS-e Padrão Nacional: Design Técnico

> Base: [REQUISITOS-NFSE.md](./REQUISITOS-NFSE.md) · `/sc:design` de 2026-12-13
> Integração **direta** com a API SEFIN Nacional, usando o certificado A1 da empresa.
> Itens marcados ⚠️ devem ser conferidos no XSD e nos manuais oficiais durante a implementação.

---

## 1. Serviço fiscal: códigos candidatos

| Código trib. nacional | Item LC 116 | Descrição | Encaixe para a Lince Track | ISS devido em |
|---|---|---|---|---|
| **11.05.01** | 11.05 | Monitoramento e rastreamento a distância, em qualquer via ou local, de veículos, cargas, pessoas e semoventes (inclusive por empresas de Tecnologia da Informação Veicular) | **✅ Recomendado.** Descreve exatamente o serviço. É o subitem criado para rastreamento (LC 183/2021) | Prestador (Maringá) |
| 11.02.01 | 11.02 | Vigilância, segurança ou monitoramento de bens, pessoas e semoventes | Usado por algumas empresas antes da criação do 11.05. Hoje o 11.05 é mais específico | ⚠️ Confirmar |
| 14.06.xx | 14.06 | Instalação e montagem de aparelhos, máquinas e equipamentos | Apenas se a **taxa de instalação** for faturada separadamente no futuro | ⚠️ Local da prestação |
| 14.01.xx | 14.01 | Manutenção e conserto de máquinas, veículos, aparelhos, equipamentos… | Apenas para manutenção cobrada à parte | ⚠️ Confirmar |
| 01.05.01 | 1.05 | Licenciamento ou cessão de direito de uso de programas de computação | Apenas para venda isolada do acesso à plataforma, sem monitoramento | Prestador |

**Configuração inicial (serviço único):** `cTribNac = 110501`, item LC 116 `11.05`. A **NBS** e a **alíquota de ISS** ficam como campos em branco, a preencher pelo contador. A forma mais rápida de obtê-los é abrir uma nota já emitida no Emissor Nacional web, que mostra os códigos usados hoje. O sistema não deixa emitir em Produção enquanto esses campos estiverem vazios.

---

## 2. Arquitetura

```mermaid
flowchart LR
  subgraph Browser
    UI_F[Faturas] --> SVC[nfseService.ts<br/>apiFetch]
    UI_N[Notas Fiscais] --> SVC
    UI_C[Config Fiscal] --> SVC
  end
  SVC -->|Bearer token| API[/api/nfse/*<br/>requireUser/]
  subgraph "Servidor (Vercel, Node runtime)"
    API --> ORQ[lib/nfse/emissao.ts<br/>orquestração + idempotência]
    ORQ --> DPS[dps.ts<br/>monta XML]
    ORQ --> ASS[assinatura.ts<br/>XMLDSig]
    ORQ --> CLI[sefinClient.ts<br/>mTLS + gzip/b64]
    ORQ --> PDF[danfse.ts<br/>jsPDF + QR]
    CERT[certificado.ts<br/>AES-256-GCM] --> ASS
    CERT --> CLI
  end
  CLI -->|mTLS A1| SEFIN[(SEFIN Nacional)]
  ORQ --> DB[(Supabase<br/>nfses, nfse_config…)]
  PDF --> ST[(Supabase Storage<br/>bucket privado nfse)]
  API --> ZAPI[zapiService<br/>sendDocument]
```

**Princípios**
- Todo o código fiscal fica em `src/lib/nfse/` e roda **só no servidor**. O navegador nunca vê o certificado nem monta XML.
- `dps.ts` e `validacao.ts` são **funções puras** (entrada: dados → saída: XML ou erros). Isso facilita testar e atualizar quando sair uma Nota Técnica nova (reforma tributária, NT 007).
- Leituras de listagem vão direto pelo Supabase client, protegidas por RLS, como no resto do app. Ações fiscais (emitir, cancelar, certificado, PDF, exportar) passam por `/api/nfse/*`.

### Estrutura de arquivos

```
src/lib/nfse/
  tipos.ts          # tipos internos (DadosDps, RespostaSefin, ErroSefin…)
  certificado.ts    # parse .pfx (node-forge), cifra/decifra, metadados (titular, CNPJ, validade)
  config.ts         # carrega nfse_config + serviço + certificado (service role)
  validacao.ts      # CPF/CNPJ, tomador, pré-requisitos de emissão
  dps.ts            # monta XML da DPS + Id (puro)
  evento.ts         # monta XML do pedido de cancelamento (e101101)
  assinatura.ts     # XMLDSig enveloped (xml-crypto)
  sefinClient.ts    # https + Agent{pfx}, POST /nfse, GET /dps/{id}, GET /nfse/{chave}, POST eventos
  danfse.ts         # PDF da NFS-e (jsPDF server-side + QR code da consulta pública)
  emissao.ts        # emitir / reconciliar / cancelar
  exportacao.ts     # ZIP mensal (jszip)
src/services/nfseService.ts     # cliente (browser) das rotas /api/nfse
src/pages/notas-fiscais/index.tsx
src/pages/configuracoes/fiscal.tsx   (ou aba em /configuracoes)
src/components/NotasFiscais/{EmissaoLoteModal,NotaDetalheModal,CancelarNotaModal}.tsx
src/components/Configuracoes/{ConfigFiscalForm,CertificadoCard,ServicoFiscalForm}.tsx
```

### Dependências novas
| Pacote | Uso |
|---|---|
| `node-forge` | ler o .pfx (A1) e extrair chave e certificado em PEM para assinar |
| `xml-crypto` | assinatura XMLDSig da DPS e do evento |
| `qrcode` | QR code no DANFSe |
| (nativo) `https`, `zlib`, `crypto` | mTLS (`https.Agent({ pfx, passphrase })`), GZip, AES-GCM |

> O `fetch` nativo **não** aceita certificado de cliente. Por isso `sefinClient.ts` usa `https.request` com `Agent`.

---

## 3. Banco de dados

Migration `supabase-migration-nfse.sql`, no mesmo padrão das anteriores (idempotente, com RLS).

```mermaid
erDiagram
  clientes ||--o{ faturas : tem
  faturas ||--o{ nfses : "gera (1 ativa)"
  clientes ||--o{ nfses : tomador
  nfse_servicos ||--o{ nfses : usa
  nfse_config ||--|| nfse_certificado : "linha única"
  nfses ||--o{ whatsapp_logs : envios
```

### Alterações em tabelas existentes
```sql
ALTER TABLE faturas  ADD COLUMN IF NOT EXISTS data_pagamento DATE;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS codigo_ibge CHAR(7);      -- município do tomador
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS numero VARCHAR(20);       -- nº do endereço (DPS separa logradouro/número)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS complemento VARCHAR(100);
ALTER TABLE whatsapp_logs ADD COLUMN IF NOT EXISTS nfse_id UUID REFERENCES nfses(id);
```
- Faturas já pagas antes da migration recebem `data_pagamento = updated_at::date` como melhor estimativa, editável.
- Ao marcar como **pago**, o front pergunta a data, com hoje como padrão. Ao voltar para pendente, a data é apagada. Uma fatura **com nota emitida não pode voltar para pendente** sem cancelar a nota antes.

### `nfse_config` (linha única, `id = 1`)
| Coluna | Tipo | Observação |
|---|---|---|
| ambiente | `'producao_restrita' \| 'producao'` | padrão: producao_restrita |
| prestador_cnpj, prestador_razao_social, prestador_im | text | IM = inscrição municipal |
| prestador_codigo_ibge | char(7) | `4115200` (Maringá) |
| op_simples_nacional | smallint | 3 = ME/EPP ⚠️ |
| reg_apuracao_sn | smallint | 1 = tributos apurados pelo SN ⚠️ |
| reg_especial_trib | smallint | 0 = nenhum |
| serie_dps | varchar(5) | ⚠️ escolher série que não colida com o emissor web |
| proximo_numero_dps | bigint | reservado atomicamente (função SQL) |
| servico_padrao_id | uuid → nfse_servicos | |
| modelo_descricao | text | variáveis `{competencia} {qtd_veiculos} {numero_fatura} {cliente}` |
| competencia_base | `'vencimento' \| 'pagamento'` | **pendente com o contador (P2)** |
| cert_titular, cert_cnpj, cert_validade | text/date | metadados exibidos na tela |

### `nfse_certificado` (linha única, **sem policies de RLS**: só a service role acessa)
| Coluna | Tipo |
|---|---|
| pfx_cifrado | bytea (AES-256-GCM: iv + tag + dados) |
| senha_cifrada | bytea |
| atualizado_por, updated_at | uuid, timestamptz |

A chave de cifra fica em `NFSE_CERT_ENCRYPTION_KEY` (env, 32 bytes base64). Sem ela, um vazamento do banco não expõe o certificado.

### `nfse_servicos`
`id, nome, ctrib_nac (char 6), item_lc116, ctrib_mun (opcional), nbs, descricao_padrao, aliquota_iss numeric(5,2), iss_retido bool, ativo bool`

### `nfses`
| Coluna | Tipo | Observação |
|---|---|---|
| id | uuid PK | |
| fatura_id, cliente_id, servico_id | uuid FK | |
| ambiente | text | separa testes de produção |
| serie, numero_dps | text, bigint | |
| id_dps | varchar(45) UNIQUE | `DPS` + cMun(7) + tpInsc(1) + CNPJ(14) + série(5) + nDPS(15) ⚠️ |
| chave_acesso | varchar(50) UNIQUE NULL | retorno da SEFIN |
| numero_nfse | text | |
| situacao | `processando \| emitida \| rejeitada \| cancelada` | |
| competencia | date | 1º dia do mês |
| data_emissao | timestamptz | |
| valor_servico, aliquota_iss, valor_iss | numeric | snapshot |
| tomador_documento, tomador_nome | text | snapshot (o cliente pode mudar depois) |
| erros | jsonb | lista código/descrição da SEFIN |
| xml_dps, xml_nfse, xml_evento_cancelamento | text | **guarda fiscal** |
| pdf_path | text | caminho no bucket `nfse` |
| motivo_cancelamento | text | |
| emitido_por, cancelado_por | uuid | auditoria |
| created_at, updated_at | timestamptz | |

**Idempotência no banco:**
```sql
CREATE UNIQUE INDEX uq_nfse_fatura_ativa ON nfses(fatura_id, ambiente)
  WHERE situacao IN ('processando','emitida');
```
Duplo clique, duas abas ou dois usuários: o segundo INSERT falha e a API responde "já existe nota para esta fatura".

**Numeração:** a função `nfse_reservar_numero()` faz `UPDATE nfse_config SET proximo_numero_dps = proximo_numero_dps + 1 RETURNING …`, de forma atômica. Uma nota **rejeitada reaproveita o mesmo número** ao ser reprocessada, porque a SEFIN não a aceitou. Assim não ficam buracos.

**RLS:** `nfses`, `nfse_servicos` e `nfse_config` com SELECT para `authenticated`. Escrita em `nfses` e `nfse_config` só pela service role (API). `nfse_servicos` aceita CRUD por `authenticated`, como as demais tabelas.

**Storage:** bucket **privado** `nfse`, caminho `{ambiente}/{AAAA-MM}/{chave_acesso}.pdf`. O acesso é por URL assinada de curta duração.

---

## 4. API (`src/pages/api/nfse/`)

Todas as rotas usam `requireUser` e `Cache-Control: no-store`.

| Método | Rota | Corpo / query | Resposta |
|---|---|---|---|
| GET/PUT | `/api/nfse/config` | campos de `nfse_config` | config + metadados do certificado + `prontoParaEmitir` e pendências |
| POST | `/api/nfse/certificado` | `{ pfxBase64, senha }` | `{ titular, cnpj, validade }`; valida se o CNPJ bate com o prestador |
| POST | `/api/nfse/validar` | `{ faturaIds[] }` | por fatura: `ok` ou lista de pendências (prévia do lote) |
| POST | `/api/nfse/emitir` | `{ faturaId }` | `{ situacao, nfse }` ou `{ situacao:'rejeitada', erros[] }` |
| POST | `/api/nfse/[id]/reconciliar` | — | consulta a SEFIN para uma nota presa em `processando` |
| POST | `/api/nfse/[id]/cancelar` | `{ motivo }` | `{ situacao:'cancelada' }` |
| GET | `/api/nfse/[id]/pdf` | — | redirect para a URL assinada (gera o PDF se faltar) |
| GET | `/api/nfse/[id]/xml` | — | download do XML |
| POST | `/api/nfse/[id]/whatsapp` | — | envia o PDF ao cliente e registra em `whatsapp_logs` |
| GET | `/api/nfse/exportar` | `?mes=2026-11&base=emissao\|competencia` | `application/zip` |

**Lote:** não existe rota de lote. A tela chama `/api/nfse/emitir` **uma fatura por vez**, em sequência, e atualiza o progresso. Com ~40 notas de 2 a 5 s cada, isso fica longe do limite de tempo da Vercel, uma falha não derruba as outras e não é preciso fila.

---

## 5. Fluxos

### 5.1 Emissão (avulsa ou item do lote)
```mermaid
sequenceDiagram
  participant UI
  participant API as /api/nfse/emitir
  participant DB as Supabase
  participant S as SEFIN Nacional
  UI->>API: POST {faturaId}
  API->>DB: fatura paga? config pronta? certificado válido?
  API->>DB: validar tomador (CPF/CNPJ, nome, endereço)
  alt pendências
    API-->>UI: 422 {pendencias}
  end
  API->>DB: reservar nº DPS + INSERT nfses (processando)
  Note over API,DB: índice único bloqueia duplicidade
  API->>API: montar DPS → assinar → gzip → base64
  API->>S: POST /nfse {dpsXmlGZipB64} (mTLS A1)
  alt 201 autorizada
    S-->>API: NFS-e (xml gzip b64) + chave
    API->>DB: situacao=emitida, chave, xml_nfse
    API->>API: gerar DANFSe → Storage
    API-->>UI: emitida
  else 400 rejeitada
    S-->>API: erros[]
    API->>DB: situacao=rejeitada, erros
    API-->>UI: rejeitada + erros legíveis
  else timeout / 5xx
    API->>DB: mantém processando
    API-->>UI: "em processamento: reconciliar"
  end
```

### 5.2 Reconciliação (rede caiu no meio)
`GET /dps/{id_dps}`: se a SEFIN tem a nota, `GET /nfse/{chave}` e marca como emitida. Se não tem, marca como rejeitada (pode reemitir com o mesmo número). A tela de notas oferece "Verificar" para itens em `processando` há mais de 2 minutos. **Nunca se reemite uma nota em processamento sem reconciliar antes.**

### 5.3 Cancelamento
Monta o evento `e101101` (código do motivo + justificativa), assina e envia em `POST /nfse/{chave}/eventos`. Depois grava o XML do evento, marca a nota como `cancelada` e libera a fatura para uma nova emissão. ⚠️ Conferir prazo e condições de cancelamento no município.

### 5.4 Envio por WhatsApp
O sistema gera ou obtém o PDF, cria uma URL assinada do Storage válida por 1 h e chama `zapiService.sendDocument(phone, url, fileName, legenda)`. ⚠️ O app usa a **API Omni** da Z-API (`/v1/channels/{id}/messages`). É preciso confirmar o `content.type` de documento nessa API. A API clássica usa `send-document/pdf`.

### 5.5 Exportação para a contabilidade
O usuário escolhe mês e base (emissão ou competência). O servidor busca as notas, gera os PDFs que faltarem e monta com jszip:
```
NFS-e_2026-11.zip
├── xml/      {numero}_{tomador}.xml   (+ _cancelamento.xml quando houver)
├── pdf/      {numero}_{tomador}.pdf
└── resumo.csv  numero;data_emissao;competencia;tomador;cpf_cnpj;valor;iss;situacao;chave
```

---

## 6. Montagem da DPS (`dps.ts`)

Mapeamento a partir das entidades atuais:

| Grupo DPS | Origem |
|---|---|
| `infDPS@Id`, `tpAmb`, `dhEmi`, `verAplic`, `serie`, `nDPS`, `dCompet`, `tpEmit=1`, `cLocEmi` | config + reserva de número + competência |
| `prest` (CNPJ, IM, `regTrib`: opSimpNac, regApTribSN, regEspTrib) | `nfse_config` |
| `toma` (CPF **ou** CNPJ pelo tamanho, xNome, end{CEP, cMun, xLgr, nro, xBairro}, fone, email) | `clientes` (endereço só se completo ⚠️ P6) |
| `serv` (locPrest=cMun prestador, cServ{cTribNac, cTribMun?, xDescServ, cNBS}) | `nfse_servicos` + `modelo_descricao` |
| `valores` (vServPrest.vServ, trib.tribMun{tribISSQN=1, tpRetISSQN}, totTrib) | `faturas.valor` + serviço ⚠️ campos específicos do SN |
| Grupo IBS/CBS (NT 007) | ponto de extensão; opcional para o SN em 2026 ⚠️ |

---

## 7. Telas

**Configurações › Fiscal**
1. *Prestador*: CNPJ, razão social, IM, município, regime (somente leitura: Simples ME/EPP).
2. *Certificado A1*: upload do .pfx e senha. Mostra titular, CNPJ e validade com selo verde, amarelo (30 dias) ou vermelho.
3. *Serviço*: formulário com `cTribNac` (sugestão 11.05.01), NBS, alíquota, ISS retido, descrição e modelo da descrição com prévia ao vivo.
4. *Emissão*: ambiente (com faixa de aviso "PRODUÇÃO RESTRITA – notas sem valor fiscal"), série e próximo número.
5. Checklist "Pronto para emitir" com o que ainda falta.

**Faturas** (alterações)
- Ao marcar como pago: pequeno modal com a data de pagamento.
- Nova coluna **NFS-e**: `—` (não paga), `Emitir` (paga sem nota), `nº 123 ✓` (abre o detalhe), `⚠ rejeitada`.

**Notas Fiscais** (`/notas-fiscais`, novo item na sidebar)
- Filtros: mês, situação e cliente. Cards com total emitido, valor e ISS do mês.
- Botão **"Emitir notas do mês"**: modal com as faturas pagas sem nota e a pré-validação. O usuário seleciona, confirma e vê o progresso por linha (✓ / ✗ motivo / ⏳).
- Ações por nota: PDF, XML, WhatsApp, cancelar e verificar (se em processamento).
- Botão **"Exportar para contabilidade"**: mês + base → ZIP.

---

## 8. Segurança e operação

| Tema | Decisão |
|---|---|
| Certificado | Cifrado em repouso (AES-256-GCM). Decifrado só em memória, por requisição. Nunca é logado nem volta ao front |
| Senha do certificado | Cifrada como o .pfx. O upload trafega apenas por HTTPS para a rota autenticada |
| Ambiente | Padrão `producao_restrita`. A troca para produção exige confirmação explícita na tela |
| Logs | Guardar códigos de erro da SEFIN, nunca XML com dados do certificado |
| ⚠️ Região da Vercel | O projeto roda em `iad1` (EUA). Se a SEFIN bloquear IPs de fora do Brasil, mover as rotas `/api/nfse/*` para `gru1` (São Paulo). Testar no 1º dia |
| ⚠️ Validade do A1 | Certificados A1 valem 1 ano. O alerta de 30 dias evita parar a emissão |
| Novas envs | `NFSE_CERT_ENCRYPTION_KEY` |

---

## 9. Testes

O projeto não tem framework de testes. A proposta é adicionar **vitest** só para o núcleo fiscal puro:
- `validacao.ts`: CPF/CNPJ válidos e inválidos, tomador incompleto.
- `dps.ts`: snapshot do XML gerado e validação contra o **XSD oficial** (com `xmllint` em script).
- `certificado.ts`: cifra e decifra.

A integração é validada manualmente na **Produção Restrita** com um roteiro: emitir CPF, emitir CNPJ, rejeição proposital, timeout simulado e reconciliação, cancelamento, lote de 5 e exportação.

---

## 10. Plano de implementação (para `/sc:implement`)

| Fase | Entregas | Depende de |
|---|---|---|
| **1. Fundação** | migration, `data_pagamento` nas faturas, campos do cliente, tela Config Fiscal + upload do certificado | — |
| **2. Núcleo fiscal** | `validacao`, `dps`, `assinatura`, `sefinClient`, `emissao` + rota `emitir` | conferir XSD/manual ⚠️ |
| **3. Homologação** | 1ª nota na Produção Restrita, ajustes de layout, reconciliação, cancelamento | certificado A1 + série |
| **4. Operação** | tela Notas Fiscais, lote, DANFSe, WhatsApp, exportação ZIP | — |
| **5. Go-live** | NBS/alíquota do contador, troca para Produção, 1ª nota real acompanhada | contador (P1/P2) |

## 11. Pendências herdadas dos requisitos
- **P1** NBS + alíquota ISS (contador ou nota atual do emissor web). Código de tributação **sugerido: 11.05.01**.
- **P2** Competência = mês do vencimento ou do pagamento (contador). Já existe como configuração (`competencia_base`).
- **P3** Base da exportação: as duas opções estão disponíveis.
- **P4** Série da DPS via API × emissor web.
- **P5** DANFSe: o design gera localmente. Se houver endpoint oficial ativo, ele pode substituir.
- **P6** Endereço obrigatório para tomador CPF.
- **P7** Tipo de mensagem "documento" na API Omni da Z-API.
