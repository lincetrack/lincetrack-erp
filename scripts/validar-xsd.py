"""Valida XMLs gerados (DPS / pedido de evento) contra os XSDs oficiais em docs/nfse/xsd.

Uso:
  NFSE_GERAR_AMOSTRAS=<pasta> npx vitest run src/lib/nfse/dps.test.ts
  python scripts/validar-xsd.py <pasta> [v1.02]
  python scripts/validar-xsd.py <pasta>/v1.01 v1.01   (leiaute de produção)
"""
import sys
from pathlib import Path
from lxml import etree

pasta = Path(sys.argv[1])
versao = sys.argv[2] if len(sys.argv) > 2 else 'v1.02'
xsd_dir = Path(__file__).resolve().parent.parent / 'docs' / 'nfse' / 'xsd' / versao
num = versao[1:]
schemas = {
    'DPS': xsd_dir / f'DPS_{"v" + num}.xsd',
    'pedRegEvento': xsd_dir / f'pedRegEvento_{"v" + num}.xsd',
}

def carregar_schema(caminho: Path) -> etree.XMLSchema:
    # Os XSDs oficiais usam '^...$' em alguns xs:pattern (ex.: TSSerieDPS). Em XSD essas
    # âncoras são literais e o libxml2 rejeitaria qualquer valor; o validador da SEFIN
    # (.NET) as trata como âncoras. Normalizamos para o comportamento da SEFIN.
    parser = etree.XMLParser()
    class Resolver(etree.Resolver):
        def resolve(self, url, pubid, ctx):
            alvo = (caminho.parent / Path(url).name)
            return self.resolve_string(ajustar(alvo.read_bytes()), ctx)
    parser.resolvers.add(Resolver())
    return etree.XMLSchema(etree.fromstring(ajustar(caminho.read_bytes()), parser, base_url=str(caminho)))

def ajustar(xsd: bytes) -> bytes:
    import re
    return re.sub(rb'(<xs:pattern value=")\^(.*?)\$(")', rb'\1\2\3', xsd)

falhas = 0
for arq in sorted(pasta.glob('*.xml')):
    doc = etree.parse(str(arq))
    raiz = etree.QName(doc.getroot()).localname
    schema = carregar_schema(schemas[raiz])
    if schema.validate(doc):
        print(f'OK    {arq.name} ({raiz})')
    else:
        falhas += 1
        print(f'ERRO  {arq.name} ({raiz})')
        for e in schema.error_log:
            print(f'      linha {e.line}: {e.message}')
sys.exit(1 if falhas else 0)
