import { FormEvent, useRef, useState } from 'react'
import FiscalCard, { Campo, Feedback, inputCls, useSalvar } from './FiscalCard'
import { CertificadoInfo, DiagnosticoResposta, enviarCertificado, testarConexao } from '@/services/nfseService'
import { formatarDocumento } from '@/utils/documento'
import { formatDate } from '@/utils/formatters'

interface Props {
  certificado: CertificadoInfo
  onAtualizar: () => void | Promise<void>
}

function selo(c: CertificadoInfo): { texto: string; cls: string; dot: string } {
  if (!c.instalado) return { texto: 'Nenhum certificado', cls: 'bg-gray-100 text-gray-700 border-gray-200', dot: 'bg-gray-400' }
  const d = c.diasParaVencer
  if (d !== null && d < 0) return { texto: 'Vencido', cls: 'bg-red-100 text-red-800 border-red-200', dot: 'bg-red-500' }
  if (d !== null && d <= 30) {
    return { texto: `Vence em ${d} dia${d === 1 ? '' : 's'}`, cls: 'bg-yellow-100 text-yellow-800 border-yellow-200', dot: 'bg-yellow-500' }
  }
  return { texto: 'Válido', cls: 'bg-green-100 text-green-800 border-green-200', dot: 'bg-green-500' }
}

export default function CertificadoCard({ certificado, onAtualizar }: Props) {
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [senha, setSenha] = useState('')
  const inputArquivo = useRef<HTMLInputElement>(null)
  const { saving, erro, ok, executar, setErro } = useSalvar()
  const [testando, setTestando] = useState(false)
  const [diag, setDiag] = useState<DiagnosticoResposta | null>(null)
  const [erroDiag, setErroDiag] = useState<string | null>(null)

  const s = selo(certificado)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!arquivo) {
      setErro('Selecione o arquivo do certificado (.pfx ou .p12).')
      return
    }
    const senhaEnvio = senha
    setSenha('') // nunca manter a senha em estado após o envio
    await executar(async () => {
      await enviarCertificado(arquivo, senhaEnvio)
      setArquivo(null)
      if (inputArquivo.current) inputArquivo.current.value = ''
      await onAtualizar()
    }, 'Certificado enviado com sucesso.')
  }

  const testar = async () => {
    setTestando(true)
    setDiag(null)
    setErroDiag(null)
    try {
      setDiag(await testarConexao())
    } catch (e) {
      setErroDiag(e instanceof Error ? e.message : 'Erro ao testar conexão')
    } finally {
      setTestando(false)
    }
  }

  return (
    <FiscalCard
      icone="🔐"
      titulo="Certificado digital A1"
      subtitulo="Necessário para assinar e transmitir as notas"
      badge={
        <span className={`flex items-center gap-2 px-3 py-1 rounded-full border text-sm font-medium ${s.cls}`}>
          <span className={`w-2 h-2 rounded-full ${s.dot}`} />
          {s.texto}
        </span>
      }
    >
      {certificado.instalado && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div className="p-3 bg-gray-50 border rounded-lg">
            <p className="text-gray-500 text-xs uppercase tracking-wider">Titular</p>
            <p className="text-gray-800 mt-1 break-words">{certificado.titular || '-'}</p>
          </div>
          <div className="p-3 bg-gray-50 border rounded-lg">
            <p className="text-gray-500 text-xs uppercase tracking-wider">CNPJ</p>
            <p className="text-gray-800 mt-1">{certificado.cnpj ? formatarDocumento(certificado.cnpj) : '-'}</p>
          </div>
          <div className="p-3 bg-gray-50 border rounded-lg">
            <p className="text-gray-500 text-xs uppercase tracking-wider">Validade</p>
            <p className="text-gray-800 mt-1">{certificado.validade ? formatDate(certificado.validade.slice(0, 10)) : '-'}</p>
          </div>
        </div>
      )}

      <form onSubmit={enviar} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Campo label="Arquivo do certificado (.pfx / .p12)">
            <input
              ref={inputArquivo}
              type="file"
              accept=".pfx,.p12"
              className={inputCls}
              onChange={e => setArquivo(e.target.files?.[0] ?? null)}
            />
          </Campo>
          <Campo label="Senha do certificado">
            <input
              type="password"
              autoComplete="off"
              className={inputCls}
              value={senha}
              onChange={e => setSenha(e.target.value)}
            />
          </Campo>
        </div>
        <Feedback erro={erro} ok={ok} />
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors text-sm disabled:opacity-50"
        >
          {saving ? 'Enviando...' : 'Enviar certificado'}
        </button>
      </form>

      <div className="border-t pt-4 space-y-3">
        <button
          type="button"
          onClick={testar}
          disabled={testando}
          className="px-4 py-2 border border-teal-600 text-teal-700 rounded-lg hover:bg-teal-50 transition-colors text-sm disabled:opacity-50"
        >
          {testando ? 'Testando...' : '🔌 Testar conexão'}
        </button>
        {erroDiag && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{erroDiag}</div>}
        {diag && (
          <div
            className={`p-3 border rounded-lg text-sm space-y-1 ${
              diag.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            <p className="font-medium">{diag.mensagem}</p>
            <p className="text-xs">
              Status HTTP: {diag.status ?? '-'} · Duração: {diag.duracaoMs} ms · Região: {diag.regiao ?? '-'}
              {diag.timeout ? ' · Tempo esgotado' : ''}
            </p>
            {!diag.ok && diag.regiao?.startsWith('iad') && (diag.timeout || diag.status === 401 || diag.status === 403 || diag.status == null) && (
              <p className="text-xs">
                A Vercel está nos EUA; se a SEFIN bloquear IPs estrangeiros, mova as rotas /api/nfse para gru1.
              </p>
            )}
          </div>
        )}
      </div>
    </FiscalCard>
  )
}
