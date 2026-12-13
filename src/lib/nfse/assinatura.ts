import { SignedXml } from 'xml-crypto'
import type { CertificadoA1 } from './certificado'

/**
 * Assinatura XMLDSig "enveloped" dos documentos enviados à SEFIN Nacional
 * (DPS -> infDPS, pedido de evento -> infPedReg).
 *
 * O manual não fixa o algoritmo; seguimos o padrão dos DF-e (NF-e/CT-e):
 * C14N 1.0 inclusivo + RSA-SHA1. Se a homologação recusar, defina
 * NFSE_ASSINATURA=sha256 (sem mudar código).
 */

export const DECLARACAO_XML = '<?xml version="1.0" encoding="UTF-8"?>'

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature'

const ALGORITMOS = {
  sha1: {
    assinatura: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  },
  sha256: {
    assinatura: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    digest: 'http://www.w3.org/2001/04/xmlenc#sha256',
  },
} as const

function algoritmo() {
  return process.env.NFSE_ASSINATURA === 'sha256' ? ALGORITMOS.sha256 : ALGORITMOS.sha1
}

/** Certificado em base64 puro (sem cabeçalhos PEM), para X509Certificate. */
function certBase64(pem: string): string {
  return pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '')
}

/**
 * Assina o elemento `elemento` (que precisa ter atributo Id) e insere a
 * <Signature> como último filho do elemento raiz.
 */
export function assinarXml(xml: string, elemento: 'infDPS' | 'infPedReg', cert: CertificadoA1): string {
  const alg = algoritmo()
  const sig = new SignedXml({
    privateKey: cert.chavePem,
    publicCert: cert.certPem,
    signatureAlgorithm: alg.assinatura,
    canonicalizationAlgorithm: C14N,
    getKeyInfoContent: () => `<X509Data><X509Certificate>${certBase64(cert.certPem)}</X509Certificate></X509Data>`,
  })
  sig.addReference({
    xpath: `//*[local-name(.)='${elemento}']`,
    transforms: [ENVELOPED, C14N],
    digestAlgorithm: alg.digest,
  })
  sig.computeSignature(xml.replace(/^<\?xml[^>]*\?>\s*/, ''), { location: { reference: '/*', action: 'append' } })
  // A SEFIN exige a declaração UTF-8 explícita (E1229). Fica fora da área assinada.
  return DECLARACAO_XML + sig.getSignedXml()
}

/** Verifica a assinatura (usado em testes e diagnóstico). */
export function verificarAssinatura(xmlAssinado: string, certPem: string): boolean {
  const alg = algoritmo()
  const sig = new SignedXml({
    publicCert: certPem,
    signatureAlgorithm: alg.assinatura,
    canonicalizationAlgorithm: C14N,
  })
  const m = xmlAssinado.match(/<Signature[\s\S]*<\/Signature>/)
  if (!m) return false
  sig.loadSignature(m[0])
  try {
    return sig.checkSignature(xmlAssinado)
  } catch {
    return false
  }
}
