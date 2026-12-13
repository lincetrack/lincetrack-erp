import crypto from 'crypto'
import forge from 'node-forge'

/**
 * Certificado digital A1 (ICP-Brasil, e-CNPJ) usado para assinar a DPS e
 * autenticar a conexão mTLS com a SEFIN Nacional.
 *
 * USO EXCLUSIVO NO SERVIDOR. O .pfx e a senha ficam cifrados no banco
 * (tabela nfse_certificado) com AES-256-GCM e só são decifrados em memória.
 */

export interface CertificadoA1 {
  chavePem: string
  certPem: string
  /** Certificados intermediários presentes no .pfx (podem ser vazios) */
  cadeiaPem: string[]
  titular: string
  cnpj: string | null
  validadeInicio: Date
  validade: Date
}

export class CertificadoErro extends Error {}

// OID ICP-Brasil do CNPJ da pessoa jurídica no SubjectAltName (otherName)
const OID_CNPJ_ICP = '2.16.76.1.3.3'

function decodificarAtributo(attr: { value: any; valueTagClass?: number }): string {
  const v = String(attr.value ?? '')
  try {
    // UTF8String vem como bytes UTF-8 crus
    if (attr.valueTagClass === forge.asn1.Type.UTF8) return forge.util.decodeUtf8(v)
  } catch {
    /* mantém o valor bruto */
  }
  return v
}

function extrairCnpj(cert: forge.pki.Certificate, titular: string): string | null {
  // 1) Padrão e-CNPJ: CN = "RAZAO SOCIAL:12345678000199"
  const doCn = titular.match(/:(\d{14})\s*$/)
  if (doCn) return doCn[1]

  // 2) SubjectAltName otherName 2.16.76.1.3.3
  try {
    const ext: any = cert.getExtension('subjectAltName')
    const der = ext?.value ? forge.asn1.fromDer(ext.value) : null
    const procurar = (node: any): string | null => {
      if (!node) return null
      if (Array.isArray(node.value)) {
        for (let i = 0; i < node.value.length; i++) {
          const filho = node.value[i]
          if (filho?.type === forge.asn1.Type.OID && forge.asn1.derToOid(filho.value) === OID_CNPJ_ICP) {
            const bruto = JSON.stringify(node.value.slice(i + 1).map((n: any) => n.value))
            const m = bruto.match(/\d{14}/)
            if (m) return m[0]
          }
          const achou = procurar(filho)
          if (achou) return achou
        }
      }
      return null
    }
    const achou = procurar(der)
    if (achou) return achou
  } catch {
    /* sem SAN legível */
  }

  // 3) Último recurso: 14 dígitos em qualquer lugar do CN
  const qualquer = titular.match(/\d{14}/)
  return qualquer ? qualquer[0] : null
}

/** Abre o .pfx com a senha e extrai chave, certificado e metadados. */
export function lerPfx(pfx: Buffer, senha: string): CertificadoA1 {
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString('binary')))
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha)
  } catch {
    throw new CertificadoErro('Não foi possível abrir o certificado. Verifique o arquivo .pfx e a senha.')
  }

  const keyBags = {
    ...p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag }),
    ...p12.getBags({ bagType: forge.pki.oids.keyBag }),
  } as Record<string, forge.pkcs12.Bag[] | undefined>
  const chaveBag =
    keyBags[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0] || keyBags[forge.pki.oids.keyBag]?.[0]
  if (!chaveBag?.key) throw new CertificadoErro('O arquivo .pfx não contém a chave privada.')

  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []
  const certs = certBags.map(b => b.cert).filter((c): c is forge.pki.Certificate => !!c)
  if (!certs.length) throw new CertificadoErro('O arquivo .pfx não contém certificado.')

  // Certificado do titular = o que corresponde à chave privada
  const chavePublica = forge.pki.setRsaPublicKey(
    (chaveBag.key as forge.pki.rsa.PrivateKey).n,
    (chaveBag.key as forge.pki.rsa.PrivateKey).e
  )
  const modulo = forge.pki.publicKeyToPem(chavePublica)
  const titularCert =
    certs.find(c => forge.pki.publicKeyToPem(c.publicKey as forge.pki.rsa.PublicKey) === modulo) || certs[0]

  const cnAttr = titularCert.subject.attributes.find(a => a.shortName === 'CN' || a.name === 'commonName')
  const titular = cnAttr ? decodificarAtributo(cnAttr as any) : 'Titular desconhecido'

  return {
    chavePem: forge.pki.privateKeyToPem(chaveBag.key),
    certPem: forge.pki.certificateToPem(titularCert),
    cadeiaPem: certs.filter(c => c !== titularCert).map(c => forge.pki.certificateToPem(c)),
    titular,
    cnpj: extrairCnpj(titularCert, titular),
    validadeInicio: titularCert.validity.notBefore,
    validade: titularCert.validity.notAfter,
  }
}

// ---------------------------------------------------------------------------
// Cifra em repouso (AES-256-GCM). Formato: base64( iv[12] | tag[16] | dados )
// ---------------------------------------------------------------------------

function chaveCifra(): Buffer {
  const b64 = process.env.NFSE_CERT_ENCRYPTION_KEY || ''
  const chave = Buffer.from(b64, 'base64')
  if (chave.length !== 32) {
    throw new CertificadoErro(
      'NFSE_CERT_ENCRYPTION_KEY ausente ou inválida (precisa ser 32 bytes em base64).'
    )
  }
  return chave
}

export function cifrar(dados: Buffer | string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', chaveCifra(), iv)
  const corpo = Buffer.concat([cipher.update(typeof dados === 'string' ? Buffer.from(dados, 'utf8') : dados), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), corpo]).toString('base64')
}

export function decifrar(cifrado: string): Buffer {
  const buf = Buffer.from(cifrado, 'base64')
  if (buf.length < 29) throw new CertificadoErro('Dado cifrado inválido.')
  const decipher = crypto.createDecipheriv('aes-256-gcm', chaveCifra(), buf.subarray(0, 12))
  decipher.setAuthTag(buf.subarray(12, 28))
  try {
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()])
  } catch {
    throw new CertificadoErro('Não foi possível decifrar o certificado (chave NFSE_CERT_ENCRYPTION_KEY mudou?).')
  }
}

/** Dias até o vencimento (negativo = vencido). */
export function diasParaVencer(validade: Date | string, agora: Date = new Date()): number {
  const v = typeof validade === 'string' ? new Date(validade) : validade
  return Math.floor((v.getTime() - agora.getTime()) / 86_400_000)
}
