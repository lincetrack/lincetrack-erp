# Referência técnica: API SEFIN Nacional (Fase 0)

> Levantado em 2026-12-13. Fontes: Manual dos Contribuintes, Emissor Público Nacional API v1.0 (17/03/2025),
> XSDs oficiais em [`xsd/`](./xsd) e índice de documentação técnica do gov.br/nfse.
> ✅ = confirmado em documento oficial · 🔎 = fonte secundária ou inferência, validar em homologação.

## Versões de leiaute

O gov.br mantém **dois ambientes de produção em paralelo**:

| Leiaute | Base Sefin | XSD |
|---|---|---|
| **1.01** (NT004 + NT007) | `https://sefin.nfse.gov.br/SefinNacional` | [`xsd/v1.01`](./xsd/v1.01) (pacote 2026-02-09) |
| 1.02 (NT009) | `https://sefin.nfse.gov.br/v2` 🔎 | [`xsd/v1.02`](./xsd/v1.02) (pacote 2026-12-08) |

**Decisão:** começar pela **v1.01**, que é estável e tem mais material de referência. A v1.02 saiu há 5 dias. O módulo `dps.ts` fica preparado para trocar de versão depois.

## Endpoints

| Ambiente | Base |
|---|---|
| Produção | `https://sefin.nfse.gov.br/SefinNacional` ✅ (responde 403 sem certificado) |
| Produção restrita | `https://sefin.producaorestrita.nfse.gov.br/SefinNacional` ✅ (responde 403 sem certificado) |
| ADN produção / restrita | `https://adn.nfse.gov.br` / `https://adn.producaorestrita.nfse.gov.br` ✅ |

Erros da Sefin vêm como `{"tipoAmbiente", "dataHoraProcessamento", "erro": {"codigo", "descricao"}}` ✅ (ex.: E2401 chave não encontrada). A Vercel (`iad1`, EUA) **acessa normalmente** (testado 13/12/2026).

| Método | Caminho | Uso |
|---|---|---|
| GET | **ADN** `/parametrizacao/{cMun}/convenio` | Convênio do município. Usado no **Testar conexão** ✅ (testado: 200, Maringá aderente). **Não** está no host da Sefin (lá dá 404 HTML) |
| POST | `/nfse` | Emissão **síncrona** a partir da DPS ✅. Corpo `{"dpsXmlGZipB64": "..."}` 🔎 |
| GET | `/nfse/{chaveAcesso}` | Consulta NFS-e ✅ |
| GET/HEAD | `/dps/{id}` | Chave de acesso a partir do Id da DPS ✅. **Sem o prefixo "DPS"** (42 dígitos; com prefixo → E2400). Não gerada → 404 E2404 |
| POST | `/nfse/{chaveAcesso}/eventos` | Registro de evento (cancelamento) ✅ |
| GET | `/nfse/{chave}/eventos[/{tipo}[/{seq}]]` | Consulta eventos ✅ |

**Autenticação:** mTLS com o certificado ICP-Brasil do prestador. Mensagens em JSON e documentos (DPS, evento) em XML assinado ✅. A DPS vai compactada com GZip e codificada em Base64 🔎.

**Substituição:** uma DPS que informa `chNFSeRej`/chave substituída gera automaticamente o cancelamento por substituição ✅.

## DPS: regras confirmadas no XSD v1.01

- **Id** (`infDPS@Id`, 45 posições) = `"DPS"` + cMun(7) + tipo de inscrição(1) + inscrição(14, CPF completado com zeros à esquerda) + série(5) + nDPS(15) ✅
- **série:** até 5 dígitos (`^0{0,4}\d{1,5}$`) ✅
- **nDPS:** 1 a 15 dígitos, sem zero à esquerda (`[1-9][0-9]{0,14}`) ✅
- Ordem de `infDPS`: `tpAmb, dhEmi, verAplic, serie, nDPS, dCompet, tpEmit, [cMotivoEmisTI], [chNFSeRej], cLocEmi, …` ✅
- **Tomador** (`TCInfoPessoa`): CPF **ou** CNPJ (choice), `xNome` obrigatório. **`end`, `fone` e `email` são opcionais** ✅. Tomador CPF sem endereço é aceito pelo schema (P6 resolvida no XSD; confirmar as regras de negócio na homologação).
- **Regime** (`TCRegTrib`): `opSimpNac` (obrigatório), `regApTribSN` (opcional), `regEspTrib` (obrigatório) ✅
- **Tributos municipais** (`TCTribMunicipal`): `tribISSQN`, `tpRetISSQN` obrigatórios; `pAliq` opcional ✅
- **Total de tributos** (`TCTribTotal`, choice): `vTotTrib` | `pTotTrib`(Fed/Est/Mun) | `indTotTrib` | **`pTotTribSN`** ✅. Para o Simples, o natural é `pTotTribSN` = alíquota efetiva do SN (campo configurável `aliquota_simples_nacional`).

## Pendências que seguem para a Fase 2/3

| # | Tema | Situação |
|---|---|---|
| P4 | Série para aplicativo próprio × emissor web | Sem regra de faixa encontrada no XSD/manual. Usar **série distinta** da usada no emissor web e conferir na homologação |
| P5 | DANFSe | Não há endpoint de DANFSe no manual da Sefin. Gerar localmente (Fase 4); checar o manual do ADN v1.1 |
| — | Algoritmo de assinatura (SHA1 × SHA256, C14N) | Ler o Anexo I (xlsx) e conferir com uma DPS aceita na homologação |
| — | Códigos de motivo do cancelamento (e101101) | Anexo II (xlsx, v1.01) baixado. Extrair na Fase 2 |
| P7 | Z-API Omni: envio de documento | Não documentado publicamente para a API Omni. A API clássica usa `send-document/pdf`. Testar na Fase 4 |


## Achados da homologação (13/12/2026)

- **Leiaute:** a Sefin (produção restrita) só aceita `versao="1.02"` (NT 009). 1.00 e 1.01 → E1235 no tipo `TVerNFSe`.
  Mudanças que afetam a DPS: `finNFSe` (0 = regular) após `tpEmit`; `indDest` (0 = destinatário é o tomador) após `toma`; em `cServ`, `cNBS` vem **antes** de `xDescServ`.
- **E1229:** o XML precisa começar com `<?xml version="1.0" encoding="UTF-8"?>`.
- **Erros:** `complemento` traz a mensagem do validador .NET (útil para E1235).
- **E0715 com `OfflineRevocation` / `RevocationStatusUnknown`** na "AC Secretaria da Receita Federal do Brasil v4": o servidor da Sefin não conseguiu checar a LCR da cadeia. As LCRs estavam acessíveis e válidas no mesmo momento → problema do lado da Sefin; o XML já passou pelo esquema.
- **E0625:** ME/EPP do Simples (`opSimpNac=3`) com ISS apurado pelo SN (`regApTribSN=1`) e sem retenção **não** informa `pAliq`.
- **Primeira NFS-e autorizada** (homologação, 13/12/2026, série 999): HTTP 201. A chave de acesso é **alfanumérica** (`[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]`, ex.: `...0999DRF35`), não só dígitos. A NFS-e traz `xNBS`, `procEmi`, `nDFSe` e o `emit` completo (nome/endereço do cadastro nacional).
- **E0014** é o único código tratado como "DPS já processada" (o texto livre gerava falso positivo).
- **E0245** (tomador CPF): a SEFIN compara o `cMun` do endereço com o município do CPF na Receita Federal. O endereço do tomador é opcional; ao receber E0245 o sistema reenvia a mesma DPS sem `<end>` e grava um aviso na nota (validado em homologação: HTTP 201).
- **Numeração da DPS por ambiente:** `proximo_numero_dps` (produção restrita) e `proximo_numero_dps_producao` (produção), reservados por `nfse_reservar_numero_ambiente(p_ambiente)` — migration `supabase-migration-nfse-numeracao-ambiente.sql`. A unicidade já era `(ambiente, serie, numero_dps)` e a nota ativa por fatura já era por ambiente.
- **Id da DPS é igual nos dois ambientes** (não contém tpAmb): unicidade no banco por `(ambiente, id_dps)` — migration `supabase-migration-nfse-id-dps-ambiente.sql`.
- **Leiaute por ambiente (13/12/2026):** Produção Restrita = SEFIN 1.8.0, só aceita **1.02**; Produção = SEFIN 1.6.0, só aceita **1.01** (E1235 em `TVerNFSe` ao mandar 1.02; confirmado pelas NFS-e reais 1.01 no ADN). `LEIAUTE_POR_AMBIENTE` em `dps.ts`; 1.01 não tem `finNFSe`/`indDest` e o `cNBS` vem depois de `xDescServ`. Se a SEFIN recusar a versão, a emissão e o cancelamento reenviam automaticamente no outro leiaute (cobre a futura atualização da produção para 1.02).
- **Leiaute configurável:** Configurações › Fiscal › Emissão — `leiaute_producao` / `leiaute_restrita` (`auto` | `1.01` | `1.02`), migration `supabase-migration-nfse-leiaute.sql`. `auto` usa `LEIAUTE_POR_AMBIENTE`; o reenvio na outra versão após E1235 continua ativo.
