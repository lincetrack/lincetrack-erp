# NFS-e Padrão Nacional — Especificação de Requisitos

> Origem: `/sc:brainstorm` de 2026-12-13. Documento de **requisitos** (o quê e por quê).
> Arquitetura e modelo de dados ficam para o `/sc:design`.

## 1. Contexto e decisões já tomadas

| Tema | Decisão |
|---|---|
| Prestador | Lince Track, Simples Nacional (ME/EPP), sede em **Maringá/PR** |
| Situação atual | Emissão manual no **Emissor Nacional (web)**, ou seja, o município já está no padrão nacional |
| Integração | **Opção A: direto com a API SEFIN Nacional**, usando o certificado A1 da empresa (sem intermediário) |
| Volume | Até **~40 notas/mês**, uma por cliente |
| Serviço | **Um único serviço** para tudo (mensalidade + assistência). Modelo preparado para vários no futuro |
| Tomadores | **A maioria é pessoa física (CPF)**, alguns CNPJ |
| Momento da emissão | **Somente após o pagamento** da fatura |
| Entrega ao cliente | **Sob demanda**: disparo manual do PDF por WhatsApp, só para quem pedir |
| Contabilidade | **Exportação em lote** das notas do mês (PDF + XML) |

## 2. Objetivos

1. Emitir a NFS-e de cada fatura paga **em poucos cliques**, uma a uma ou em lote, sem redigitar dados no portal.
2. Manter **conformidade fiscal**: nota fiel ao pagamento, sem duplicidade, XML guardado, cancelamento rastreável.
3. Deixar as **regras fiscais configuráveis** (serviço, códigos, alíquotas, regime) sem mexer no código.
4. Entregar à contabilidade o **pacote mensal** com XML e PDF de cada nota.

## 3. Requisitos funcionais

### RF-01 Configuração fiscal (tela)
- Dados do prestador: CNPJ, razão social, inscrição municipal, município (IBGE 4115200 – Maringá), regime "Simples Nacional ME/EPP".
- **Certificado A1**: upload do .pfx + senha. Mostrar titular, CNPJ e validade. Alertar **30 dias antes do vencimento** e bloquear a emissão se estiver vencido.
- **Ambiente**: Produção Restrita (testes) ou Produção, com indicação visual clara do ambiente ativo.
- **Serviço**: descrição, item da LC 116, código de tributação nacional, NBS, alíquota de ISS e ISS retido (sim/não). Um serviço padrão, com estrutura que aceite outros.
- **Numeração da DPS**: série e próximo número, sem conflito com o que já foi emitido pela web.
- **Modelo de descrição** com variáveis, ex.: `Monitoramento veicular — competência {MM/AAAA} — {qtd} veículo(s) — Fatura nº {numero}`.

### RF-02 Registro do pagamento da fatura
- Ao marcar a fatura como **paga**, registrar a **data do pagamento** (hoje a fatura não tem esse campo).
- Só faturas **pagas e sem nota ativa** podem gerar NFS-e.

### RF-03 Emissão avulsa
- Botão **"Emitir NFS-e"** na fatura paga.
- Antes de enviar, mostrar uma prévia com tomador, CPF/CNPJ, valor, descrição e competência.
- Exibir o resultado: autorizada (com chave de acesso) ou rejeitada (com o motivo legível e o que corrigir).

### RF-04 Emissão em lote
- Tela "NFS-e do mês": lista as faturas **pagas no período** que ainda não têm nota.
- Pré-validação de todos os tomadores (RF-07), marcando as pendências antes de emitir.
- Selecionar todas ou algumas, emitir e ver o progresso item a item. Uma falha não interrompe as demais.
- Reprocessar apenas as rejeitadas, depois de corrigidas.

### RF-05 Gestão das notas
- Lista com número da NFS-e, chave, tomador, valor, competência, data de emissão, situação (emitida / rejeitada / cancelada) e a fatura de origem.
- Ações: ver/baixar o **PDF (DANFSe)**, baixar o **XML** e **cancelar** com justificativa.
- Vínculo nos dois sentidos: a fatura mostra a nota emitida, e a nota leva à fatura.

### RF-06 Envio ao cliente sob demanda
- Botão **"Enviar NFS-e por WhatsApp"** na nota, que envia o **PDF como documento** e uma mensagem curta, pelo Z-API que já está integrado.
- Também permitir envio para vários clientes selecionados.
- Registrar o envio (data, sucesso/erro), no mesmo padrão do `whatsapp_logs`.

### RF-07 Validação do cadastro do tomador
- CPF/CNPJ com dígito verificador válido. O campo `cnpj` hoje guarda os dois tipos e o sistema deve identificar qual é.
- Nome obrigatório. Endereço com CEP e código IBGE do município (o IBGE pode ser preenchido pelo CEP).
- Mostrar o que falta e oferecer um link direto para editar o cliente.

### RF-08 Exportação para a contabilidade
- Escolher o mês e gerar um **ZIP** com `xml/` (um XML por nota), `pdf/` (um DANFSe por nota) e um **resumo** (planilha/CSV: número, data, tomador, CPF/CNPJ, valor, situação).
- Notas canceladas aparecem no resumo marcadas como canceladas, junto com o XML do evento de cancelamento.

## 4. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-01 Segurança | O certificado e a senha ficam **só no servidor**, criptografados. Nunca vão para o navegador, para logs ou para o Git. Rotas de NFS-e só para usuário autenticado (`requireUser`) |
| RNF-02 Idempotência | Uma fatura nunca gera duas notas ativas, mesmo com duplo clique, timeout ou reenvio. Em caso de dúvida, **consultar antes de reemitir** |
| RNF-03 Guarda fiscal | XML autorizado e XML de eventos guardados de forma permanente (prazo legal de 5 anos ou mais) |
| RNF-04 Auditoria | Registrar quem emitiu, cancelou ou enviou, e quando |
| RNF-05 Infra | Funcionar na Vercel (rotas `/api`, runtime Node) dentro do limite de tempo por chamada. No volume de ~40 notas, o lote pode ser uma chamada por nota |
| RNF-06 Homologação | Todos os cenários testados em **Produção Restrita** antes de ativar a Produção |
| RNF-07 Manutenibilidade | Montagem do XML e das regras de layout isolada num módulo, para facilitar as atualizações de Notas Técnicas (reforma tributária, grupos IBS/CBS) |

## 5. Histórias de usuário e critérios de aceite

**H1. Emitir as notas do mês.** Como gestor, quero emitir de uma vez as notas das faturas pagas no mês.
- Dadas 30 faturas pagas sem nota, quando confirmo o lote, recebo 30 situações finais (emitida/rejeitada), e nenhuma fatura fica com duas notas.

**H2. Corrigir e reemitir.** Quando uma nota for rejeitada por cadastro incompleto, quero ver o motivo, corrigir o cliente e reemitir só essa.

**H3. Enviar a nota a quem pediu.** Na nota emitida, clico em "Enviar por WhatsApp" e o cliente recebe o PDF. O envio fica registrado.

**H4. Fechar o mês com a contabilidade.** Escolho "novembro/2026" e baixo um ZIP com os XML, os PDF e um resumo que bate com o total das notas emitidas no mês.

**H5. Cancelar uma nota.** Informo a justificativa, o cancelamento é registrado no governo, a nota fica "cancelada" e a fatura volta a poder gerar uma nova nota.

**H6. Configurar sem programador.** Altero a alíquota ou a descrição do serviço na tela de configuração, e as próximas notas já saem com o novo valor.

## 6. Fora do escopo (por enquanto)
- Emissão automática ao marcar a fatura como paga (pode entrar depois que o fluxo manual estiver estável).
- Envio por e-mail.
- Vários serviços por nota ou por cliente.
- Integração direta com o sistema do contador.

## 7. Pontos pendentes (validar antes ou durante o design)

| # | Pendência | Com quem |
|---|---|---|
| P1 | **Códigos do serviço único**: item LC 116, código de tributação nacional, NBS e alíquota de ISS. Pegar de uma nota emitida hoje no portal web | Contador / nota atual |
| P2 | **Competência x pagamento**: a data de competência da nota deve ser o mês do serviço ou o mês do pagamento? Emitir só após o pagamento tem implicações no ISS e no Simples (regime de caixa ou de competência) | **Contador (importante)** |
| P3 | Exportação mensal: filtrar por **data de emissão** ou por **competência**? | Contador |
| P4 | **Série/numeração da DPS** via API, para não colidir com as notas já emitidas pelo emissor web | Validar na documentação técnica |
| P5 | **DANFSe (PDF)**: baixar do governo ou gerar no próprio sistema (há indício de que agora cabe ao contribuinte gerar) | Validar na documentação técnica |
| P6 | Tomador PF: quais campos de endereço são obrigatórios para CPF na DPS | Validar na documentação técnica |
| P7 | Envio de documento PDF pelo Z-API (hoje só usamos texto) | Validar na documentação do Z-API |

## 8. Estimativa revisada

O volume baixo, o serviço único e o envio manual reduzem a complexidade (sem fila assíncrona, sem e-mail).

| Fase | Esforço |
|---|---|
| Dados: data de pagamento, ajustes no cliente, configuração fiscal, tabela de notas | 3–4 dias |
| Integração SEFIN: XML da DPS, assinatura, mTLS com A1, consulta, cancelamento | 6–9 dias |
| Emissão avulsa e em lote, validações, gestão das notas | 4–5 dias |
| PDF, envio por WhatsApp, exportação ZIP | 3–4 dias |
| Homologação na Produção Restrita e entrada em produção | 3–5 dias |
| **Total** | **~4–5 semanas** |
