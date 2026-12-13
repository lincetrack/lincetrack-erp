import crypto from 'crypto'
import forge from 'node-forge'
import { beforeAll, describe, expect, it } from 'vitest'
import { CertificadoErro, cifrar, decifrar, diasParaVencer, lerPfx } from './certificado'

/** Gera um .pfx autoassinado no padrão e-CNPJ (CN = "RAZÃO:CNPJ"). */
function gerarPfx(cn: string, senha: string, diasValidade = 365): Buffer {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + diasValidade * 86_400_000)
  const attrs = [{ shortName: 'CN', value: cn }, { shortName: 'C', value: 'BR' }]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], senha, { algorithm: '3des' })
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary')
}

describe('certificado A1', () => {
  let pfx: Buffer

  beforeAll(() => {
    process.env.NFSE_CERT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')
    pfx = gerarPfx('EMPRESA TESTE LTDA:11222333000181', 'senha123')
  })

  it('abre o .pfx e extrai titular, CNPJ e PEMs', () => {
    const c = lerPfx(pfx, 'senha123')
    expect(c.titular).toBe('EMPRESA TESTE LTDA:11222333000181')
    expect(c.cnpj).toBe('11222333000181')
    expect(c.chavePem).toContain('PRIVATE KEY')
    expect(c.certPem).toContain('BEGIN CERTIFICATE')
    expect(diasParaVencer(c.validade)).toBeGreaterThan(360)
  })

  it('recusa senha errada com erro amigável', () => {
    expect(() => lerPfx(pfx, 'errada')).toThrow(CertificadoErro)
  })

  it('cifra e decifra (AES-256-GCM)', () => {
    expect(decifrar(cifrar(pfx)).equals(pfx)).toBe(true)
    expect(decifrar(cifrar('s3nh@')).toString('utf8')).toBe('s3nh@')
    expect(cifrar('x')).not.toBe(cifrar('x')) // IV aleatório
  })

  it('detecta adulteração do dado cifrado', () => {
    const c = Buffer.from(cifrar('segredo'), 'base64')
    c[c.length - 1] ^= 0xff
    expect(() => decifrar(c.toString('base64'))).toThrow(CertificadoErro)
  })

  it('exige chave de cifra válida', () => {
    const antes = process.env.NFSE_CERT_ENCRYPTION_KEY
    process.env.NFSE_CERT_ENCRYPTION_KEY = 'curta'
    expect(() => cifrar('x')).toThrow(/NFSE_CERT_ENCRYPTION_KEY/)
    process.env.NFSE_CERT_ENCRYPTION_KEY = antes
  })
})
