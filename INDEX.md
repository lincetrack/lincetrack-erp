# Lince Track ERP — Knowledge Base Index

> ERP financeiro para empresas de rastreamento veicular.
> Stack: Next.js 14 (Pages Router) · React 18 · TypeScript · Supabase (PostgreSQL) · Tailwind CSS

---

## Navegacao Rapida

- [Arquitetura Geral](#arquitetura-geral)
- [Estrutura de Arquivos](#estrutura-de-arquivos)
- [Modulos e Rotas](#modulos-e-rotas)
- [Tipos de Dados](#tipos-de-dados)
- [Servicos (API Layer)](#servicos-api-layer)
- [Componentes](#componentes)
- [Hooks](#hooks)
- [Utilitarios](#utilitarios)
- [Banco de Dados](#banco-de-dados)
- [Migrations](#migrations)
- [Dependencias](#dependencias)
- [Convencoes](#convencoes)

---

## Arquitetura Geral

```
Usuario → Next.js Pages Router
           ↓
     Componentes React
           ↓
     Services (src/services/)
           ↓
     Supabase Client (src/lib/supabase.ts)
           ↓
     Supabase/PostgreSQL (RLS habilitado)
```

**Autenticacao**: Supabase Auth — hook `useAuth` redireciona para `/login` se nao autenticado.

**Estado local**: `useState` / `useEffect` direto nas paginas (sem React Query em uso ativo — importado mas nao utilizado nas paginas principais).

**PDF**: `html2canvas` + `jsPDF` nos modais de fatura, contrato e proposta.

**Exportacao em lote**: `jszip` + `jsPDF` via `BatchExportModal`.

---

## Estrutura de Arquivos

```
lincetrack-erp/
├── src/
│   ├── components/
│   │   ├── Auth/
│   │   │   └── LoginForm.tsx           # Formulario de login Supabase Auth
│   │   ├── Clientes/
│   │   │   └── ClienteFormModal.tsx    # Modal criar/editar cliente + veiculos
│   │   ├── Contratos/
│   │   │   ├── ContratoFormModal.tsx   # Modal criar contrato
│   │   │   └── ContratoViewModal.tsx   # Modal visualizar/imprimir contrato PDF
│   │   ├── Dashboard/
│   │   │   └── StatsCard.tsx           # Card de metrica com icone e subtitulo
│   │   ├── Faturas/
│   │   │   ├── InvoiceModal.tsx        # Modal visualizar/imprimir fatura PDF
│   │   │   └── BatchExportModal.tsx    # Exportacao em lote faturas ZIP/PDF
│   │   ├── Layout/
│   │   │   └── MainLayout.tsx          # Layout principal: Sidebar + Navbar + main
│   │   ├── Navbar/
│   │   │   └── Navbar.tsx              # Barra superior
│   │   ├── Propostas/
│   │   │   └── PropostaModal.tsx       # Modal criar/visualizar proposta PDF
│   │   └── Sidebar/
│   │       └── Sidebar.tsx             # Menu lateral responsivo (hamburger mobile)
│   ├── hooks/
│   │   ├── useAuth.ts                  # Autenticacao + redirect automatico
│   │   └── useLocalStorage.ts          # Hook generico localStorage
│   ├── lib/
│   │   └── supabase.ts                 # Inicializacao do cliente Supabase
│   ├── pages/
│   │   ├── _app.tsx                    # Provider global da aplicacao
│   │   ├── index.tsx                   # Redirect para /dashboard
│   │   ├── login.tsx                   # Pagina de login
│   │   ├── dashboard/index.tsx         # Dashboard com metricas mensais
│   │   ├── faturas/index.tsx           # Gestao de faturas
│   │   ├── despesas/index.tsx          # Gestao de despesas
│   │   ├── clientes/index.tsx          # Cadastro de clientes
│   │   ├── contratos/index.tsx         # Gestao de contratos
│   │   ├── propostas/index.tsx         # Propostas comerciais
│   │   ├── aniversariantes/index.tsx   # Clientes aniversariantes do mes
│   │   ├── relatorios/index.tsx        # Relatorios com filtros e impressao
│   │   ├── vendas/index.tsx            # STUB — sem implementacao
│   │   ├── produtos/index.tsx          # STUB — sem implementacao
│   │   └── estoque/index.tsx           # STUB — sem implementacao
│   ├── services/
│   │   ├── clienteService.ts           # CRUD clientes + toggleAtivo
│   │   ├── veiculoService.ts           # CRUD veiculos por cliente
│   │   ├── faturaService.ts            # CRUD faturas + updateOverdue + WhatsApp
│   │   ├── despesaService.ts           # CRUD despesas + toggleStatus
│   │   ├── contratoService.ts          # CRUD contratos + updateOverdue
│   │   └── propostaService.ts          # CRUD propostas (Supabase + fallback localStorage)
│   ├── styles/
│   │   └── globals.css                 # Tailwind base + estilos @media print
│   ├── types/
│   │   └── index.ts                    # Todos os tipos TypeScript globais
│   └── utils/
│       └── formatters.ts               # Formatadores BRL, data, telefone, CNPJ, WhatsApp
├── supabase-schema.sql                 # Schema principal do banco
├── supabase-migration-*.sql            # Migrations incrementais (ver secao Migrations)
├── VALIDACAO-DATABASE.md               # Checklist de validacao do banco
├── CLAUDE.md                           # Instrucoes para Claude Code
└── INDEX.md                            # Este arquivo
```

---

## Modulos e Rotas

| Rota | Pagina | Status | Descricao |
|------|--------|--------|-----------|
| `/` | `pages/index.tsx` | Redirect | Redireciona para `/dashboard` |
| `/login` | `pages/login.tsx` | Completo | Login via Supabase Auth |
| `/dashboard` | `pages/dashboard/index.tsx` | Completo | KPIs mensais: receita, despesas, inadimplentes |
| `/faturas` | `pages/faturas/index.tsx` | Completo | CRUD faturas, geracao em lote, PDF, WhatsApp |
| `/despesas` | `pages/despesas/index.tsx` | Completo | CRUD despesas por categoria |
| `/clientes` | `pages/clientes/index.tsx` | Completo | CRUD clientes + veiculos aninhados |
| `/contratos` | `pages/contratos/index.tsx` | Completo | CRUD contratos, PDF, controle vencimento |
| `/propostas` | `pages/propostas/index.tsx` | Completo | Propostas comerciais com PDF |
| `/aniversariantes` | `pages/aniversariantes/index.tsx` | Completo | Filtra clientes por mes de nascimento |
| `/relatorios` | `pages/relatorios/index.tsx` | Completo | 6 tipos de relatorio com filtros e impressao |
| `/vendas` | `pages/vendas/index.tsx` | Stub | Pagina placeholder |
| `/produtos` | `pages/produtos/index.tsx` | Stub | Pagina placeholder |
| `/estoque` | `pages/estoque/index.tsx` | Stub | Pagina placeholder |

### Tipos de Relatorio (`/relatorios`)

| Tipo | Valor | Descricao |
|------|-------|-----------|
| Faturas | `faturas` | Filtro por data, cliente, status |
| Despesas | `despesas` | Filtro por data e categoria |
| Clientes | `clientes` | Lista clientes ativos/inativos |
| Financeiro | `financeiro` | Resumo receitas vs despesas |
| Assistencia | `assistencia` | Clientes com assistencia contratada |
| Inadimplentes | `inadimplentes` | Clientes com faturas atrasadas |

---

## Tipos de Dados

Arquivo: `src/types/index.ts`

### `Cliente`
```typescript
{
  id: string
  nome: string
  cnpj: string
  inscricao_estadual?: string
  data_nascimento?: string
  telefone: string
  email?: string
  endereco: string
  bairro: string
  cidade: string
  estado: string
  cep?: string
  valor_mensalidade: number
  dia_vencimento: string        // "1" a "31"
  ativo: boolean
  login_plataforma?: string
  possui_assistencia: boolean
  valor_assistencia?: number
  veiculos: Veiculo[]           // relacao eager-loaded
  created_at: string
  updated_at: string
}
```

### `Veiculo`
```typescript
{
  id: string
  cliente_id?: string
  veiculo: string               // descricao do veiculo
  placa: string
  tipo_rastreador: string
  imei: string
  com_bloqueio: boolean
  numero_chip: string
  local_ocultacao?: string
  created_at?: string
  updated_at?: string
}
```

### `Fatura`
```typescript
{
  id: string
  numero_fatura: number         // auto-increment no banco
  cliente_id: string
  cliente_nome: string          // desnormalizado para performance
  descricao: string
  valor: number
  quantidade_veiculos: number
  data_vencimento: string       // YYYY-MM-DD
  data_emissao: string          // YYYY-MM-DD
  status: 'pendente' | 'pago' | 'atrasado'
  enviado_whatsapp: boolean
  observacoes?: string
  created_at: string
  updated_at: string
}
```

### `Despesa`
```typescript
{
  id: string
  descricao: string
  categoria: string             // 11 categorias (ver banco)
  valor: number
  data_vencimento: string       // YYYY-MM-DD
  data_pagamento?: string       // preenchido ao marcar como pago
  status: 'pendente' | 'pago' | 'atrasado'
  fornecedor?: string
  observacoes?: string
  created_at: string
  updated_at: string
}
```

### `Contrato`
```typescript
{
  id: string
  numero_contrato: number       // auto-increment no banco
  cliente_id?: string
  cliente_nome: string
  cliente_cnpj: string
  cliente_endereco?: string
  cliente_bairro?: string
  cliente_cidade: string
  cliente_estado: string
  valor_mensalidade: number
  qtd_veiculos: number
  valor_assistencia?: number
  qtd_veiculos_assistencia?: number
  data_contrato: string         // YYYY-MM-DD
  data_vencimento: string       // YYYY-MM-DD
  status: 'ativo' | 'vencido' | 'rescindido'
  assinado: boolean
  created_at: string
  updated_at: string
}
```

### `PropostaComercial`
```typescript
{
  id: string
  numero_proposta: number
  tipo_pessoa: 'fisica' | 'juridica'
  prospect_nome: string
  prospect_contato: string
  prospect_email: string
  prospect_telefone: string
  prospect_documento: string    // CPF ou CNPJ
  prospect_cidade: string
  prospect_estado: string
  tipo_equipamento: string
  plano: string
  valor_mensal: number
  quantidade_veiculos: number
  instalacao_gratuita: boolean
  valor_instalacao?: number
  prazo_permanencia: number     // em meses
  observacoes?: string
  status: 'pendente' | 'enviada' | 'aprovada' | 'recusada'
  data_validade: string         // YYYY-MM-DD
  created_at: string
  updated_at: string
}
```

### `Usuario`
```typescript
{
  id: string
  email: string
  nome: string
  role: 'admin' | 'financeiro' | 'operacional'
  created_at: string
}
```

---

## Servicos (API Layer)

Todos os servicos usam o cliente Supabase de `src/lib/supabase.ts`.

### `clienteService` — `src/services/clienteService.ts`

| Metodo | Assinatura | Descricao |
|--------|-----------|-----------|
| `getAll()` | `() => Promise<Cliente[]>` | Busca todos os clientes com veiculos (JOIN eager) ordenados por nome |
| `getById(id)` | `(id: string) => Promise<Cliente \| null>` | Busca cliente + veiculos por ID |
| `create(cliente)` | `(Omit<Cliente, 'id'|'created_at'|'updated_at'>) => Promise<Cliente>` | Cria cliente (exclui veiculos do payload) |
| `update(id, cliente)` | `(string, Partial<Cliente>) => Promise<Cliente>` | Atualiza cliente (exclui veiculos do payload) |
| `delete(id)` | `(string) => Promise<void>` | Exclui cliente (CASCADE deleta veiculos) |
| `toggleAtivo(id)` | `(string) => Promise<Cliente>` | Alterna status ativo/inativo |

### `veiculoService` — `src/services/veiculoService.ts`

| Metodo | Assinatura | Descricao |
|--------|-----------|-----------|
| `getByClienteId(clienteId)` | `(string) => Promise<Veiculo[]>` | Lista veiculos de um cliente |
| `create(veiculo)` | `(Omit<Veiculo, 'id'|'created_at'|'updated_at'>) => Promise<Veiculo>` | Cria veiculo |
| `update(id, veiculo)` | `(string, Partial<Veiculo>) => Promise<Veiculo>` | Atualiza veiculo |
| `delete(id)` | `(string) => Promise<void>` | Exclui veiculo |

### `faturaService` — `src/services/faturaService.ts`

| Metodo | Assinatura | Descricao |
|--------|-----------|-----------|
| `getAll()` | `() => Promise<Fatura[]>` | Todas as faturas ordenadas por vencimento desc |
| `getByClienteId(clienteId)` | `(string) => Promise<Fatura[]>` | Faturas de um cliente |
| `getByMonth(year, month)` | `(number, number) => Promise<Fatura[]>` | Faturas do mes (range YYYY-MM-01 a 31) |
| `create(fatura)` | `(Omit<...>) => Promise<Fatura>` | Cria fatura |
| `createMany(faturas)` | `(Omit<...>[]) => Promise<Fatura[]>` | Cria multiplas faturas (batch) |
| `update(id, fatura)` | `(string, Partial<Fatura>) => Promise<Fatura>` | Atualiza fatura |
| `delete(id)` | `(string) => Promise<void>` | Exclui fatura |
| `toggleStatus(id)` | `(string) => Promise<Fatura>` | Alterna pago/pendente |
| `updateOverdue()` | `() => Promise<number>` | Marca como atrasado todas pendentes vencidas; retorna quantidade |
| `markWhatsappSent(id)` | `(string) => Promise<Fatura>` | Marca `enviado_whatsapp = true` |
| `checkExists(clienteId, dataVencimento)` | `(string, string) => Promise<boolean>` | Verifica se ja existe fatura para cliente+data |

### `despesaService` — `src/services/despesaService.ts`

| Metodo | Assinatura | Descricao |
|--------|-----------|-----------|
| `getAll()` | `() => Promise<Despesa[]>` | Todas as despesas ordenadas por vencimento desc |
| `getByMonth(year, month)` | `(number, number) => Promise<Despesa[]>` | Despesas do mes |
| `getByCategoria(categoria)` | `(string) => Promise<Despesa[]>` | Despesas por categoria |
| `create(despesa)` | `(Omit<...>) => Promise<Despesa>` | Cria despesa |
| `update(id, despesa)` | `(string, Partial<Despesa>) => Promise<Despesa>` | Atualiza despesa |
| `delete(id)` | `(string) => Promise<void>` | Exclui despesa |
| `toggleStatus(id)` | `(string) => Promise<Despesa>` | Alterna pago/pendente; preenche `data_pagamento` automaticamente |

### `contratoService` — `src/services/contratoService.ts`

| Metodo | Assinatura | Descricao |
|--------|-----------|-----------|
| `getAll()` | `() => Promise<Contrato[]>` | Todos os contratos ordenados por numero desc |
| `create(contrato)` | `(Omit<...>) => Promise<Contrato>` | Cria contrato |
| `updateStatus(id, status)` | `(string, Contrato['status']) => Promise<void>` | Atualiza status |
| `updateAssinado(id, assinado)` | `(string, boolean) => Promise<void>` | Marca contrato como assinado/nao assinado |
| `delete(id)` | `(string) => Promise<void>` | Exclui contrato |
| `updateOverdue()` | `() => Promise<void>` | Marca como vencido contratos ativos com data passada |

### `propostaService` — `src/services/propostaService.ts`

**Padrao especial**: classe `PropostaService` com fallback automatico para `localStorage` quando Supabase indisponivel.

| Metodo | Descricao |
|--------|-----------|
| `getAllPropostas()` | Busca todas (Supabase ou localStorage) |
| `getPropostaById(id)` | Busca por ID |
| `createProposta(proposta)` | Cria proposta; em localStorage gera ID por `Date.now()` e auto-incrementa `numero_proposta` |
| `updateProposta(id, data)` | Atualiza proposta |
| `deleteProposta(id)` | Exclui proposta; retorna `boolean` |
| `updateStatus(id, status)` | Atalho para `updateProposta` com apenas `status` |

---

## Componentes

### `MainLayout` — `src/components/Layout/MainLayout.tsx`
Wrapper de layout: `Sidebar` (esquerda) + `Navbar` (topo) + `<main>` scrollavel.

### `Sidebar` — `src/components/Sidebar/Sidebar.tsx`
Menu lateral com 8 itens. Responsivo: fixo em desktop (`lg:`), drawer com hamburger em mobile. Destaca rota ativa com borda direita e fundo primary.

**Menu items**: Dashboard, Faturas, Despesas, Clientes, Contratos, Aniversariantes, Propostas, Relatorios.

### `StatsCard` — `src/components/Dashboard/StatsCard.tsx`
Card de metrica com `title`, `value`, `icon`, `subtitle` opcional, e `highlight` (`'red' | 'green'`).

### `ClienteFormModal` — `src/components/Clientes/ClienteFormModal.tsx`
Modal completo para criar/editar cliente incluindo lista de veiculos (adicionar/editar/remover inline).

### `InvoiceModal` — `src/components/Faturas/InvoiceModal.tsx`
Modal para visualizar fatura com botao de impressao/PDF via `html2canvas` + `jsPDF`.

### `BatchExportModal` — `src/components/Faturas/BatchExportModal.tsx`
Exportacao em lote de faturas: gera PDF individual por fatura e empacota em ZIP via `jszip`.

### `ContratoFormModal` — `src/components/Contratos/ContratoFormModal.tsx`
Modal para criar contrato, com selecao de cliente existente ou dados manuais.

### `ContratoViewModal` — `src/components/Contratos/ContratoViewModal.tsx`
Visualizacao e impressao do contrato em PDF. Suporte a nova janela para impressao completa.

### `PropostaModal` — `src/components/Propostas/PropostaModal.tsx`
Modal para criar/visualizar proposta comercial com geracao de PDF.

### `LoginForm` — `src/components/Auth/LoginForm.tsx`
Formulario de login usando `supabase.auth.signInWithPassword`.

---

## Hooks

### `useAuth` — `src/hooks/useAuth.ts`
```typescript
const { user, loading } = useAuth()
```
- Busca usuario atual via `supabase.auth.getUser()`
- Escuta mudancas de sessao via `supabase.auth.onAuthStateChange`
- Redireciona para `/login` automaticamente se nao autenticado
- Retorna `User | null` do Supabase e estado `loading`

### `useLocalStorage` — `src/hooks/useLocalStorage.ts`
Hook generico para persistencia em localStorage com tipagem TypeScript.

---

## Utilitarios

Arquivo: `src/utils/formatters.ts`

| Funcao | Assinatura | Descricao |
|--------|-----------|-----------|
| `formatCurrency(value)` | `(number) => string` | Formata para R$ (pt-BR) via `Intl.NumberFormat` |
| `formatDate(dateString)` | `(string) => string` | Converte `YYYY-MM-DD` → `DD/MM/YYYY` (split sem Date, sem timezone) |
| `formatPhone(phone)` | `(string) => string` | Formata telefone 11 digitos: `(XX) XXXXX-XXXX` |
| `formatCNPJ(cnpj)` | `(string) => string` | Formata CNPJ 14 digitos: `XX.XXX.XXX/XXXX-XX` |
| `generateWhatsappLink(phone, name, dueDate, valor)` | `(string, string, string, number) => string` | Gera `https://wa.me/55...` com mensagem de cobranca pre-formatada |

**Chave PIX hardcoded** em `generateWhatsappLink`: `63.061.943/0001-44`

---

## Banco de Dados

Schema principal: `supabase-schema.sql`

### Tabelas

| Tabela | PK | Chaves Estrangeiras | Indices |
|--------|-----|---------------------|---------|
| `clientes` | UUID | — | cnpj, ativo, nome |
| `veiculos` | UUID | `cliente_id → clientes(id) CASCADE` | cliente_id, placa, imei |
| `faturas` | UUID | `cliente_id → clientes(id) CASCADE` | cliente_id, data_vencimento, status, data_emissao |
| `despesas` | UUID | — | data_vencimento, status, categoria |
| `propostas_comerciais` | UUID | — | (via migration) |
| `contratos` | UUID | — | (via migration) |

### Views disponíveis
- `v_clientes_resumo` — clientes + contagem de veiculos
- `v_faturas_detalhadas` — faturas + dados do cliente
- `v_resumo_financeiro_mensal` — resumo financeiro por mes
- `v_despesas_por_categoria` — despesas agrupadas por categoria

### Campos notaveis
- `faturas.status` CHECK: `pendente | pago | atrasado | cancelado` (cancelado existente no DB mas nao no tipo TS)
- `despesas.categoria`: campo livre (sem CHECK constraint no schema base)
- `clientes.valor_mensalidade` DEFAULT `79.90`
- `clientes.dia_vencimento` DEFAULT `'10'`

### Seguranca
RLS habilitado em todas as tabelas. Acesso apenas para usuarios autenticados via Supabase Auth.

---

## Migrations

| Arquivo | Descricao |
|---------|-----------|
| `supabase-migration-numero-fatura.sql` | Adiciona campo `numero_fatura` auto-increment |
| `supabase-migration-quantidade-veiculos.sql` | Adiciona `quantidade_veiculos` em faturas |
| `supabase-migration-possui-assistencia.sql` | Adiciona `possui_assistencia` e `valor_assistencia` em clientes |
| `supabase-migration-local-ocultacao.sql` | Adiciona `local_ocultacao` em veiculos |
| `supabase-migration-inscricao-estadual.sql` | Adiciona `inscricao_estadual` em clientes |
| `supabase-migration-data-nascimento.sql` | Adiciona `data_nascimento` em clientes |
| `supabase-migration-propostas-comerciais.sql` | Cria tabela `propostas_comerciais` |
| `supabase-migration-contratos.sql` | Cria tabela `contratos` |
| `supabase-migration-contratos-assinado.sql` | Adiciona campo `assinado` em contratos |

**Ordem de aplicacao**: aplicar migrations em ordem cronologica apos o schema base.

---

## Dependencias

### Producao

| Pacote | Versao | Uso |
|--------|--------|-----|
| `next` | 14.0.4 | Framework (Pages Router) |
| `react` / `react-dom` | 18.2.0 | UI |
| `@supabase/supabase-js` | ^2.39.0 | Banco de dados + auth |
| `@tanstack/react-query` | ^5.17.0 | Cache (importado, uso limitado) |
| `zustand` | ^4.4.7 | Estado global (importado, uso limitado) |
| `recharts` | ^2.10.3 | Graficos (dashboard) |
| `jspdf` | ^3.0.4 | Geracao de PDF |
| `html2canvas` | ^1.4.1 | Captura de tela para PDF |
| `jszip` | ^3.10.1 | Empacotamento ZIP para batch export |

### Desenvolvimento

| Pacote | Uso |
|--------|-----|
| `typescript` ^5 | Tipagem estatica |
| `tailwindcss` ^3.3.0 | Estilos utility-first |
| `eslint` + `eslint-config-next` | Linting |
| `autoprefixer` / `postcss` | Processamento CSS |

---

## Convencoes

### Nomenclatura
- **Componentes**: PascalCase, um arquivo por componente
- **Servicos**: camelCase, metodos assincronos com try/catch
- **Tipos**: definidos em `src/types/index.ts`, exportados globalmente
- **Path alias**: `@/*` → `./src/*`

### Estilizacao
- Tailwind utility-first; sem CSS modules
- Estilo `@media print` em `globals.css` para relatorios/faturas
- Cor primaria: classe `primary-*` (configurada em `tailwind.config.ts`)

### Dados
- Datas sempre em formato `YYYY-MM-DD` no banco e nos tipos
- Valores monetarios sempre em `number` (sem formatacao)
- IDs sempre `UUID` (string)

### Padroes de UI recorrentes
- Modais com `fixed inset-0 bg-black/60` como overlay
- Badges de status: `bg-green-100 text-green-800` (pago), `bg-yellow-100 text-yellow-800` (pendente), `bg-red-100 text-red-800` (atrasado)
- Botao primario: `bg-primary-600 hover:bg-primary-700 text-white`
- Loading state: spinner ou texto "Carregando..."

---

*Gerado em 2026-12-12 via /sc:index*
