import https from 'https'
import { gunzipSync, gzipSync } from 'zlib'
import type { AmbienteNfse } from '@/types'
import type { CertificadoA1 } from './certificado'

/**
 * Cliente HTTP da API SEFIN Nacional (Emissor Público Nacional).
 *
 * Autenticação por mTLS com o certificado A1 do prestador. O fetch nativo não
 * aceita certificado de cliente, por isso usamos https.request + Agent.
 * A chave/cert vão em PEM (extraídos com node-forge) porque muitos .pfx
 * ICP-Brasil usam cifras legadas que o OpenSSL 3 do Node recusa no `pfx`.
 *
 * Referência: docs/nfse/REFERENCIA-SEFIN.md
 */

export const SEFIN_BASE_URL: Record<AmbienteNfse, string> = {
  producao: 'https://sefin.nfse.gov.br/SefinNacional',
  producao_restrita: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
}

const TIMEOUT_PADRAO_MS = 30_000

export interface RespostaSefin<T = any> {
  status: number
  ok: boolean
  corpo: T | string | null
  duracaoMs: number
}

export class SefinErroRede extends Error {
  constructor(mensagem: string, public readonly timeout = false) {
    super(mensagem)
  }
}

export function criarAgente(cert: CertificadoA1): https.Agent {
  return new https.Agent({
    key: cert.chavePem,
    cert: [cert.certPem, ...cert.cadeiaPem].join('\n'),
    keepAlive: false,
  })
}

export async function requisicaoSefin<T = any>(
  ambiente: AmbienteNfse,
  cert: CertificadoA1,
  metodo: 'GET' | 'POST' | 'HEAD',
  caminho: string,
  corpo?: unknown,
  timeoutMs = TIMEOUT_PADRAO_MS
): Promise<RespostaSefin<T>> {
  const url = new URL(SEFIN_BASE_URL[ambiente] + caminho)
  const payload = corpo === undefined ? undefined : JSON.stringify(corpo)
  const inicio = Date.now()

  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: metodo,
        agent: criarAgente(cert),
        headers: {
          Accept: 'application/json',
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
        },
      },
      res => {
        const partes: Buffer[] = []
        res.on('data', (c: Buffer) => partes.push(c))
        res.on('end', () => {
          const texto = Buffer.concat(partes).toString('utf8')
          let json: any = null
          try {
            json = texto ? JSON.parse(texto) : null
          } catch {
            json = texto
          }
          const status = res.statusCode || 0
          resolve({ status, ok: status >= 200 && status < 300, corpo: json, duracaoMs: Date.now() - inicio })
        })
      }
    )
    req.setTimeout(timeoutMs, () => {
      req.destroy(new SefinErroRede(`Tempo esgotado após ${timeoutMs / 1000}s aguardando a SEFIN.`, true))
    })
    req.on('error', err =>
      reject(err instanceof SefinErroRede ? err : new SefinErroRede(`Falha de conexão com a SEFIN: ${err.message}`))
    )
    if (payload) req.write(payload)
    req.end()
  })
}

// ---------------------------------------------------------------------------
// Documentos: XML -> GZip -> Base64 (e o inverso nas respostas)
// ---------------------------------------------------------------------------

export function compactarXml(xml: string): string {
  return gzipSync(Buffer.from(xml, 'utf8')).toString('base64')
}

export function descompactarXml(b64: string): string {
  return gunzipSync(Buffer.from(b64, 'base64')).toString('utf8')
}

export interface ErroSefin {
  codigo: string
  descricao: string
  complemento?: string
}

/** Lê um campo ignorando maiúsculas/minúsculas (a API mistura "Codigo"/"codigo"). */
function campo(obj: any, nome: string): any {
  if (!obj || typeof obj !== 'object') return undefined
  const k = Object.keys(obj).find(k => k.toLowerCase() === nome.toLowerCase())
  return k ? obj[k] : undefined
}

/** Normaliza a lista de erros/alertas de qualquer resposta da SEFIN. */
export function extrairErros(corpo: unknown, chave: 'erros' | 'alertas' = 'erros'): ErroSefin[] {
  if (typeof corpo === 'string') return corpo.trim() ? [{ codigo: 'HTTP', descricao: corpo.slice(0, 500) }] : []
  const lista = campo(corpo, chave) ?? (chave === 'erros' ? campo(corpo, 'erro') : undefined)
  const arr = Array.isArray(lista) ? lista : lista ? [lista] : []
  const erros: ErroSefin[] = arr.map((e: any) => ({
    codigo: String(campo(e, 'codigo') ?? campo(e, 'code') ?? ''),
    descricao: String(campo(e, 'descricao') ?? campo(e, 'mensagem') ?? campo(e, 'message') ?? JSON.stringify(e)),
    complemento: campo(e, 'complemento') ? String(campo(e, 'complemento')) : undefined,
  }))
  if (!erros.length && chave === 'erros') {
    const msg = campo(corpo, 'message') ?? campo(corpo, 'mensagem') ?? campo(corpo, 'title')
    if (msg) erros.push({ codigo: '', descricao: String(msg) })
  }
  return erros
}

export interface RetornoEmissao {
  chaveAcesso?: string
  xmlNfse?: string
  idDps?: string
  alertas: ErroSefin[]
}

/** POST /nfse — envia a DPS assinada. Lança SefinErroRede em falha de rede/timeout. */
export async function enviarDps(ambiente: AmbienteNfse, cert: CertificadoA1, dpsAssinada: string) {
  const r = await requisicaoSefin(ambiente, cert, 'POST', '/nfse', { dpsXmlGZipB64: compactarXml(dpsAssinada) })
  const retorno: RetornoEmissao = { alertas: extrairErros(r.corpo, 'alertas') }
  if (r.ok && r.corpo && typeof r.corpo === 'object') {
    const b64 = campo(r.corpo, 'nfseXmlGZipB64')
    retorno.xmlNfse = b64 ? descompactarXml(String(b64)) : undefined
    retorno.chaveAcesso = campo(r.corpo, 'chaveAcesso') ?? (retorno.xmlNfse ? chaveDoXmlNfse(retorno.xmlNfse) : undefined)
    retorno.idDps = campo(r.corpo, 'idDps')
  }
  return { ...r, retorno, erros: r.ok ? [] : extrairErros(r.corpo) }
}

/** GET /dps/{id} — chave de acesso da NFS-e gerada a partir da DPS (reconciliação). */
export async function consultarDps(ambiente: AmbienteNfse, cert: CertificadoA1, idDps: string) {
  const r = await requisicaoSefin(ambiente, cert, 'GET', `/dps/${idDps}`)
  const chaveAcesso: string | undefined = r.ok ? campo(r.corpo, 'chaveAcesso') : undefined
  return { ...r, chaveAcesso }
}

/** GET /nfse/{chave} — XML da NFS-e. */
export async function consultarNfse(ambiente: AmbienteNfse, cert: CertificadoA1, chave: string) {
  const r = await requisicaoSefin(ambiente, cert, 'GET', `/nfse/${chave}`)
  const b64 = r.ok ? campo(r.corpo, 'nfseXmlGZipB64') : undefined
  return { ...r, xmlNfse: b64 ? descompactarXml(String(b64)) : undefined }
}

/** POST /nfse/{chave}/eventos — registra um evento (ex.: cancelamento). */
export async function registrarEvento(ambiente: AmbienteNfse, cert: CertificadoA1, chave: string, pedidoAssinado: string) {
  const r = await requisicaoSefin(ambiente, cert, 'POST', `/nfse/${chave}/eventos`, {
    pedidoRegistroEventoXmlGZipB64: compactarXml(pedidoAssinado),
  })
  const b64 = r.ok ? campo(r.corpo, 'eventoXmlGZipB64') : undefined
  return { ...r, xmlEvento: b64 ? descompactarXml(String(b64)) : undefined, erros: r.ok ? [] : extrairErros(r.corpo) }
}

// ---------------------------------------------------------------------------
// Leitura de campos do XML da NFS-e autorizada
// ---------------------------------------------------------------------------

function valorTag(xml: string, nome: string): string | undefined {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${nome}>([^<]*)</(?:\\w+:)?${nome}>`))
  return m ? m[1].trim() : undefined
}

/** Id do infNFSe = "NFS" + chave de acesso (50 dígitos). */
export function chaveDoXmlNfse(xml: string): string | undefined {
  return xml.match(/<(?:\w+:)?infNFSe[^>]*\sId="NFS(\d{50})"/)?.[1]
}

export function dadosDoXmlNfse(xml: string) {
  return {
    chaveAcesso: chaveDoXmlNfse(xml),
    numeroNfse: valorTag(xml, 'nNFSe'),
    dataProcessamento: valorTag(xml, 'dhProc'),
  }
}

/**
 * Teste de conectividade: consulta os parâmetros do convênio do município
 * (GET /parametros_municipais/{codigoMunicipio}/convenio). Valida ao mesmo
 * tempo a rede, o mTLS com o certificado e o convênio do município.
 */
export function testarConexao(ambiente: AmbienteNfse, cert: CertificadoA1, codigoIbge: string) {
  return requisicaoSefin(ambiente, cert, 'GET', `/parametros_municipais/${codigoIbge}/convenio`, undefined, 15_000)
}
