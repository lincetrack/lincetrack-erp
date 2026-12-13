import { FormEvent, useState } from 'react'
import { modeloDescricaoNota } from '@/lib/nfse/dps'
import FiscalCard, { BotaoSalvar, Campo, Feedback, inputCls, pctParaTexto, textoParaPct, useSalvar } from './FiscalCard'
import { ConfigFiscalResposta, salvarConfig, salvarServico } from '@/services/nfseService'
import { formatarDocumento } from '@/utils/documento'
import type { AmbienteNfse } from '@/types'

interface Props {
  dados: ConfigFiscalResposta
  onAtualizar: (d?: ConfigFiscalResposta) => void | Promise<void>
}

const MUNICIPIOS: Record<string, string> = { '4115200': 'Maringá/PR' }

const OP_SIMP_NAC = [
  [1, '1 - Não optante'],
  [2, '2 - MEI'],
  [3, '3 - ME/EPP'],
] as const
const REG_AP_SN = [
  [1, '1 - Tributos federais e municipal apurados pelo Simples Nacional'],
  [2, '2 - Federais pelo Simples Nacional e ISSQN fora do Simples Nacional'],
  [3, '3 - Federais e municipal fora do Simples Nacional'],
] as const
const REG_ESP = [
  [0, '0 - Nenhum'],
  [1, '1 - Ato Cooperado (Cooperativa)'],
  [2, '2 - Estimativa'],
  [3, '3 - Microempresa Municipal'],
  [4, '4 - Notário ou Registrador'],
  [5, '5 - Profissional Autônomo'],
  [6, '6 - Sociedade de Profissionais'],
] as const

/* ------------------------------ Prestador ------------------------------ */
export function PrestadorCard({ dados, onAtualizar }: Props) {
  const c = dados.config
  const [cnpj, setCnpj] = useState(formatarDocumento(c.prestador_cnpj ?? ''))
  const [razao, setRazao] = useState(c.prestador_razao_social ?? '')
  const [im, setIm] = useState(c.prestador_im ?? '')
  const [tel, setTel] = useState(c.prestador_telefone ?? '')
  const [email, setEmail] = useState(c.prestador_email ?? '')
  const [ibge, setIbge] = useState(c.prestador_codigo_ibge || '4115200')
  const [opSn, setOpSn] = useState(String(c.op_simples_nacional))
  const [regAp, setRegAp] = useState(String(c.reg_apuracao_sn))
  const [regEsp, setRegEsp] = useState(String(c.reg_especial_trib))
  const { saving, erro, ok, executar } = useSalvar()

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    executar(async () => {
      const r = await salvarConfig({
        prestador_cnpj: cnpj,
        prestador_razao_social: razao,
        prestador_im: im,
        prestador_telefone: tel,
        prestador_email: email,
        prestador_codigo_ibge: ibge,
        op_simples_nacional: Number(opSn),
        reg_apuracao_sn: Number(regAp),
        reg_especial_trib: Number(regEsp),
      })
      await onAtualizar(r)
    })
  }

  return (
    <FiscalCard icone="🏢" titulo="Prestador" subtitulo="Dados da empresa que emite a NFS-e">
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Campo label="CNPJ">
            <input
              className={inputCls}
              value={cnpj}
              onChange={e => setCnpj(e.target.value)}
              onBlur={() => setCnpj(formatarDocumento(cnpj))}
              placeholder="00.000.000/0000-00"
            />
          </Campo>
          <Campo label="Razão social">
            <input className={inputCls} value={razao} onChange={e => setRazao(e.target.value)} />
          </Campo>
          <Campo label="Inscrição municipal">
            <input className={inputCls} value={im} onChange={e => setIm(e.target.value)} />
          </Campo>
          <Campo label="Telefone">
            <input className={inputCls} value={tel} onChange={e => setTel(e.target.value)} placeholder="(44) 99999-9999" />
          </Campo>
          <Campo label="E-mail">
            <input type="email" className={inputCls} value={email} onChange={e => setEmail(e.target.value)} />
          </Campo>
          <Campo
            label="Código IBGE do município"
            hint={MUNICIPIOS[ibge] ? `Município: ${MUNICIPIOS[ibge]}` : '7 dígitos (padrão 4115200 – Maringá/PR)'}
          >
            <input
              className={inputCls}
              value={ibge}
              maxLength={7}
              inputMode="numeric"
              onChange={e => setIbge(e.target.value.replace(/\D/g, ''))}
            />
          </Campo>
        </div>

        <div className="p-3 bg-gray-50 border rounded-lg text-sm text-gray-700">
          <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">Regime tributário</span>
          Simples Nacional – ME/EPP
        </div>

        <details className="border rounded-lg p-3 text-sm">
          <summary className="cursor-pointer font-medium text-gray-700">Avançado</summary>
          <div className="grid grid-cols-1 gap-4 mt-4">
            <Campo label="Optante pelo Simples Nacional (opSimpNac)">
              <select className={inputCls} value={opSn} onChange={e => setOpSn(e.target.value)}>
                {OP_SIMP_NAC.map(([v, t]) => (
                  <option key={v} value={v}>{t}</option>
                ))}
              </select>
            </Campo>
            <Campo label="Regime de apuração dos tributos (regApTribSN)">
              <select className={inputCls} value={regAp} onChange={e => setRegAp(e.target.value)}>
                {REG_AP_SN.map(([v, t]) => (
                  <option key={v} value={v}>{t}</option>
                ))}
              </select>
            </Campo>
            <Campo label="Regime especial de tributação (regEspTrib)">
              <select className={inputCls} value={regEsp} onChange={e => setRegEsp(e.target.value)}>
                {REG_ESP.map(([v, t]) => (
                  <option key={v} value={v}>{t}</option>
                ))}
              </select>
            </Campo>
          </div>
        </details>

        <Feedback erro={erro} ok={ok} />
        <BotaoSalvar saving={saving} />
      </form>
    </FiscalCard>
  )
}

/* ------------------------------ Alíquotas ------------------------------ */
export function AliquotasCard({ dados, onAtualizar }: Props) {
  const c = dados.config
  const servico = dados.servico
  const [sn, setSn] = useState(pctParaTexto(c.aliquota_simples_nacional))
  const [fed, setFed] = useState(pctParaTexto(c.trib_aprox_federal))
  const [est, setEst] = useState(pctParaTexto(c.trib_aprox_estadual))
  const [mun, setMun] = useState(pctParaTexto(c.trib_aprox_municipal))
  const [iss, setIss] = useState(pctParaTexto(servico?.aliquota_iss))
  const { saving, erro, ok, executar } = useSalvar()

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    executar(async () => {
      const valores = { sn: textoParaPct(sn), fed: textoParaPct(fed), est: textoParaPct(est), mun: textoParaPct(mun), iss: textoParaPct(iss) }
      for (const v of Object.values(valores)) {
        if (v !== null && (Number.isNaN(v) || v < 0 || v > 100)) throw new Error('Informe percentuais válidos entre 0 e 100.')
      }
      const r = await salvarConfig({
        aliquota_simples_nacional: valores.sn,
        trib_aprox_federal: valores.fed,
        trib_aprox_estadual: valores.est,
        trib_aprox_municipal: valores.mun,
      })
      if (servico) {
        const { created_at, updated_at, ...resto } = servico
        void created_at
        void updated_at
        await salvarServico({ ...resto, aliquota_iss: valores.iss })
      }
      await onAtualizar(servico ? undefined : r)
    })
  }

  return (
    <FiscalCard
      icone="📊"
      titulo="Alíquotas e tributos"
      subtitulo="Use os percentuais informados pelo contador"
    >
      <form onSubmit={enviar} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Campo label="Alíquota efetiva do Simples Nacional (%)">
            <input className={inputCls} inputMode="decimal" value={sn} onChange={e => setSn(e.target.value)} placeholder="ex.: 6,00" />
          </Campo>
          <Campo
            label="ISS do serviço padrão (%)"
            hint={servico ? `Serviço: ${servico.nome}` : 'Selecione um serviço padrão no card "Serviço padrão"'}
          >
            <input
              className={inputCls}
              inputMode="decimal"
              value={iss}
              onChange={e => setIss(e.target.value)}
              disabled={!servico}
              placeholder="ex.: 2,00"
            />
          </Campo>
          <Campo label="Tributos aproximados – federal (%)">
            <input className={inputCls} inputMode="decimal" value={fed} onChange={e => setFed(e.target.value)} />
          </Campo>
          <Campo label="Tributos aproximados – estadual (%)">
            <input className={inputCls} inputMode="decimal" value={est} onChange={e => setEst(e.target.value)} />
          </Campo>
          <Campo label="Tributos aproximados – municipal (%)">
            <input className={inputCls} inputMode="decimal" value={mun} onChange={e => setMun(e.target.value)} />
          </Campo>
        </div>
        <p className="text-xs text-gray-500">Use os percentuais informados pelo contador. Campo vazio = não informado.</p>
        <Feedback erro={erro} ok={ok} />
        <BotaoSalvar saving={saving} />
      </form>
    </FiscalCard>
  )
}

/* ------------------------------- Emissão ------------------------------- */
export function EmissaoCard({ dados, onAtualizar }: Props) {
  const c = dados.config
  const [ambiente, setAmbiente] = useState<AmbienteNfse>(c.ambiente)
  const [serie, setSerie] = useState(c.serie_dps)
  const [numero, setNumero] = useState(String(c.proximo_numero_dps))
  const temContadorProducao = c.proximo_numero_dps_producao != null
  const [numeroProducao, setNumeroProducao] = useState(String(c.proximo_numero_dps_producao ?? 1))
  const temLeiaute = c.leiaute_producao != null
  const [leiauteProducao, setLeiauteProducao] = useState<'auto' | '1.01' | '1.02'>(c.leiaute_producao ?? 'auto')
  const [leiauteRestrita, setLeiauteRestrita] = useState<'auto' | '1.01' | '1.02'>(c.leiaute_restrita ?? 'auto')
  const [base, setBase] = useState<'vencimento' | 'pagamento'>(c.competencia_base)
  const [modelo, setModelo] = useState(c.modelo_descricao)
  const { saving, erro, ok, executar, setErro } = useSalvar()

  const descServico = dados.servico?.descricao_padrao?.trim() || ''
  const preview = modeloDescricaoNota(descServico, modelo)
    .replace(/\{competencia\}/g, '11/2026')
    .replace(/\{qtd_veiculos\}/g, '2')
    .replace(/\{numero_fatura\}/g, '123')
    .replace(/\{cliente\}/g, 'João da Silva')

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const mudouParaProducao = ambiente === 'producao' && c.ambiente !== 'producao'
    if (mudouParaProducao) {
      const confirmado = window.confirm(
        'ATENÇÃO: no ambiente de PRODUÇÃO as notas emitidas têm valor fiscal e geram obrigações tributárias reais.\n\nDeseja mesmo trocar para Produção?'
      )
      if (!confirmado) {
        setErro('Troca para Produção cancelada.')
        return
      }
    }
    executar(async () => {
      const n = Number(numero)
      if (!Number.isInteger(n) || n < 1) throw new Error('Próximo número da DPS (homologação) inválido.')
      const np = Number(numeroProducao)
      if (temContadorProducao && (!Number.isInteger(np) || np < 1)) throw new Error('Próximo número da DPS (produção) inválido.')
      if (ambiente === 'producao' && !temContadorProducao) {
        throw new Error('Antes de usar Produção, rode a migration supabase-migration-nfse-numeracao-ambiente.sql no Supabase (numeração separada por ambiente).')
      }
      const r = await salvarConfig({
        ambiente,
        ...(mudouParaProducao ? { confirmarProducao: true } : {}),
        serie_dps: serie,
        proximo_numero_dps: n,
        ...(temContadorProducao ? { proximo_numero_dps_producao: np } : {}),
        ...(temLeiaute ? { leiaute_producao: leiauteProducao, leiaute_restrita: leiauteRestrita } : {}),
        competencia_base: base,
        modelo_descricao: modelo,
      })
      await onAtualizar(r)
    })
  }

  return (
    <FiscalCard icone="🧾" titulo="Emissão" subtitulo="Ambiente, numeração da DPS e descrição da nota">
      <form onSubmit={enviar} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-700 mb-1">Ambiente</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="ambiente" checked={ambiente === 'producao_restrita'} onChange={() => setAmbiente('producao_restrita')} />
            Produção restrita (testes, sem valor fiscal)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="ambiente" checked={ambiente === 'producao'} onChange={() => setAmbiente('producao')} />
            Produção (notas com valor fiscal)
          </label>
        </fieldset>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Campo label="Série da DPS" hint="1 a 5 dígitos">
            <input className={inputCls} value={serie} maxLength={5} inputMode="numeric" onChange={e => setSerie(e.target.value.replace(/\D/g, ''))} />
          </Campo>
          <Campo label="Próximo nº da DPS — Produção" hint={temContadorProducao ? 'Notas com valor fiscal' : 'Rode a migration de numeração por ambiente'}>
            <input
              className={inputCls}
              value={numeroProducao}
              inputMode="numeric"
              disabled={!temContadorProducao}
              onChange={e => setNumeroProducao(e.target.value.replace(/\D/g, ''))}
            />
          </Campo>
          <Campo label="Próximo nº da DPS — Homologação" hint="Produção restrita (testes)">
            <input className={inputCls} value={numero} inputMode="numeric" onChange={e => setNumero(e.target.value.replace(/\D/g, ''))} />
          </Campo>
          <Campo
            label="Leiaute da DPS — Produção"
            hint={temLeiaute ? 'Automático = 1.01 (SEFIN de produção 1.6)' : 'Rode a migration supabase-migration-nfse-leiaute.sql'}
          >
            <select className={inputCls} value={leiauteProducao} disabled={!temLeiaute} onChange={e => setLeiauteProducao(e.target.value as 'auto' | '1.01' | '1.02')}>
              <option value="auto">Automático (recomendado)</option>
              <option value="1.01">1.01</option>
              <option value="1.02">1.02 (NT 009)</option>
            </select>
          </Campo>
          <Campo
            label="Leiaute da DPS — Homologação"
            hint={temLeiaute ? 'Automático = 1.02 (SEFIN de homologação 1.8)' : 'Rode a migration supabase-migration-nfse-leiaute.sql'}
          >
            <select className={inputCls} value={leiauteRestrita} disabled={!temLeiaute} onChange={e => setLeiauteRestrita(e.target.value as 'auto' | '1.01' | '1.02')}>
              <option value="auto">Automático (recomendado)</option>
              <option value="1.01">1.01</option>
              <option value="1.02">1.02 (NT 009)</option>
            </select>
          </Campo>
          <p className="sm:col-span-2 text-xs text-gray-500 -mt-2">
            Se a SEFIN recusar a versão escolhida (erro E1235 de versão), o sistema reenvia a mesma DPS na outra versão
            automaticamente. Use estes campos quando a Receita atualizar o ambiente.
          </p>
          <Campo label="Base da competência" hint="Confirme com o contador.">
            <select className={inputCls} value={base} onChange={e => setBase(e.target.value as 'vencimento' | 'pagamento')}>
              <option value="vencimento">Mês do vencimento da fatura</option>
              <option value="pagamento">Mês do pagamento</option>
            </select>
          </Campo>
        </div>

        <Campo
          label="Modelo da descrição (geral)"
          hint={descServico
            ? 'Não está em uso: o serviço padrão tem "Descrição padrão" própria, que tem prioridade (veja a prévia).'
            : 'Usado quando o serviço não tem "Descrição padrão". Variáveis: {competencia}, {qtd_veiculos}, {numero_fatura}, {cliente}'}
        >
          <textarea className={inputCls} rows={4} value={modelo} onChange={e => setModelo(e.target.value)} />
        </Campo>
        <div className="p-3 bg-gray-50 border rounded-lg text-sm text-gray-700">
          <span className="text-gray-500 text-xs uppercase tracking-wider block mb-1">
            Prévia da descrição na nota {descServico ? `(do serviço "${dados.servico?.nome}")` : '(modelo geral)'}
          </span>
          <p className="whitespace-pre-wrap">{preview}</p>
        </div>

        <Feedback erro={erro} ok={ok} />
        <BotaoSalvar saving={saving} />
      </form>
    </FiscalCard>
  )
}
