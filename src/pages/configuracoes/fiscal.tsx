import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import MainLayout from '@/components/Layout/MainLayout'
import { ConfigFiscalResposta, getConfig } from '@/services/nfseService'
import { PrestadorCard, AliquotasCard, EmissaoCard } from '@/components/Configuracoes/ConfigFiscalForm'
import CertificadoCard from '@/components/Configuracoes/CertificadoCard'
import ServicoFiscalCard from '@/components/Configuracoes/ServicoFiscalCard'

export default function ConfiguracoesFiscalPage() {
  const [dados, setDados] = useState<ConfigFiscalResposta | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  // Incrementa para remontar os formulários com os valores salvos
  const [versao, setVersao] = useState(0)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      setDados(await getConfig())
      setVersao(v => v + 1)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  // Atualização silenciosa (sem desmontar os cards, preservando feedback de sucesso)
  const atualizar = useCallback(async () => {
    try {
      setDados(await getConfig())
    } catch {
      // mantém dados atuais
    }
  }, [])

  const producao = dados?.config.ambiente === 'producao'

  return (
    <MainLayout>
      <div className="space-y-6 max-w-3xl">
        <div>
          <Link href="/configuracoes" className="text-sm text-teal-600 hover:text-teal-700 underline">
            ← Configurações
          </Link>
          <h1 className="text-3xl font-bold text-gray-800 mt-1">Fiscal / NFS-e</h1>
        </div>

        {loading && !dados ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-teal-600" />
          </div>
        ) : erro ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {erro}
            <button onClick={carregar} className="ml-3 underline">Tentar novamente</button>
          </div>
        ) : dados ? (
          <>
            {producao ? (
              <div className="px-4 py-3 rounded-lg border border-red-300 bg-green-50 border-l-4 border-l-red-500 text-sm font-semibold text-green-800">
                PRODUÇÃO — notas com valor fiscal
              </div>
            ) : (
              <div className="px-4 py-3 rounded-lg border border-yellow-300 bg-yellow-50 text-sm font-semibold text-yellow-800">
                PRODUÇÃO RESTRITA — notas emitidas aqui não têm valor fiscal
              </div>
            )}

            <div className="bg-white rounded-lg shadow-md overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3">
                <span className="text-2xl">✅</span>
                <h2 className="text-lg font-semibold text-gray-800">Pronto para emitir</h2>
              </div>
              <div className="p-6">
                {dados.pendencias.length === 0 ? (
                  <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-700 font-medium">
                    Tudo pronto
                  </div>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {dados.pendencias.map(p => (
                      <li key={`${p.campo}-${p.mensagem}`} className="flex items-start gap-2">
                        <span className={p.somenteProducao ? 'text-yellow-500' : 'text-red-500'}>●</span>
                        <span className="text-gray-700">
                          {p.mensagem}
                          {p.somenteProducao && (
                            <span className="ml-2 px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-800 text-xs">
                              necessário para Produção
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <PrestadorCard key={`p${versao}`} dados={dados} onAtualizar={atualizar} />
            <AliquotasCard key={`a${versao}-${dados.servico?.id ?? ""}-${dados.servico?.updated_at ?? ""}`} dados={dados} onAtualizar={atualizar} />
            <CertificadoCard certificado={dados.certificado} onAtualizar={atualizar} />
            <ServicoFiscalCard servicoPadraoId={dados.config.servico_padrao_id} onAtualizar={atualizar} />
            <EmissaoCard key={`e${versao}`} dados={dados} onAtualizar={atualizar} />
          </>
        ) : null}
      </div>
    </MainLayout>
  )
}
