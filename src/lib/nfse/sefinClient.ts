import https from 'https'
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

/**
 * Teste de conectividade: consulta os parâmetros do convênio do município
 * (GET /parametros_municipais/{codigoMunicipio}/convenio). Valida ao mesmo
 * tempo a rede, o mTLS com o certificado e o convênio do município.
 */
export function testarConexao(ambiente: AmbienteNfse, cert: CertificadoA1, codigoIbge: string) {
  return requisicaoSefin(ambiente, cert, 'GET', `/parametros_municipais/${codigoIbge}/convenio`, undefined, 15_000)
}
