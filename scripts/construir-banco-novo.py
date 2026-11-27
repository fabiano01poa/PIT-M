"""
Constrói um BANCO NOVO do PIT-M (.xlsx) a partir do 'Sources Extração BD -
Lucas.xlsx' (o banco antigo do processo manual), sem tocar em nada do banco
atual. O arquivo gerado tem a estrutura exata que o app espera:
  linha 1 = nome da aba | linha 2 = descrição | linha 3 = vazia
  linha 4 = cabeçalho   | linha 5+ = dados

Histórico (agosto + setembro até hoje) vira lote FECHADO + parada +
acionamento, exatamente como o "Lançar histórico manual" faria — o formato
não carrega valor da peça, então essas paradas entram no custo mas não na
margem (mesma limitação de sempre).

Rodar com: python scripts/construir-banco-novo.py
"""
import os
from datetime import datetime, timezone

import pandas as pd

BASE = r'F:\Programação e Automações\DEV SISTEMAS\M-pós-reversa\Nova Versão Reestruturada'
FONTE = os.path.join(BASE, 'Sources Extração BD - Lucas.xlsx')
BANCO_ATUAL = os.path.join(BASE, 'BD PIT-M.xlsx')
SAIDA = os.path.join(BASE, 'BD PIT-M - NOVO.xlsx')

# Hash bcrypt de "Silva2002#" gerado com o bcryptjs do próprio projeto.
SENHA_HASH_ADMIN = '$2b$12$JTg2K0Gu1bKwPwekNFcjkOwHPVADJZnv.Sj0z9rGgLKMie97Ge93e'

AGORA = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')

# Espelha server/schema.ts — se mudar lá, mudar aqui.
COLUNAS = {
    'usuarios': ['usuario_id', 'nome', 'email', 'senha_hash', 'perfil', 'ativo',
                 'precisa_redefinir_senha', 'ultimo_acesso', 'criado_em', 'atualizado_em'],
    'clientes': ['cliente_id', 'nome', 'endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep',
                 'email', 'cod_seguranca', 'nivel', 'criado_em', 'atualizado_em'],
    'pedidos': ['pedido_id', 'cliente_id', 'criado_em'],
    'itens': ['item_id', 'origem', 'protocolo', 'pedido', 'cliente_id', 'pedido_id', 'oficina', 'nivel',
              'peca', 'marca', 'codigo_fabrica', 'motivo', 'descricao_motivo', 'status_solicitacao',
              'metodo_estorno', 'valor_solicitado', 'valor_estornado', 'data_solicitacao', 'endereco_coleta',
              'bairro', 'cidade', 'uf', 'cep', 'praca', 'modal', 'status_item', 'lote_id_atual',
              'qtd_tentativas', 'criado_em', 'atualizado_em', 'atualizado_por'],
    'lotes': ['lote_id', 'data_rota', 'tipo_rota', 'praca', 'provedor', 'status_lote', 'motoristas',
              'km_total', 'observacao', 'criado_em', 'atualizado_em', 'atualizado_por', 'data_roteirizacao'],
    'paradas': ['parada_id', 'lote_id', 'item_ids', 'endereco', 'bairro', 'cidade', 'uf', 'cep',
                'nome_cliente', 'cod_seguranca', 'email', 'numero_nota', 'descricao_itens', 'modal',
                'valor_corrida_total', 'data_finalizado', 'origem_historico', 'criado_em', 'codigo_lalamove',
                'valor_estimado_tarifa'],
    'acionamentos': ['acionamento_id', 'item_id', 'lote_id', 'parada_id', 'tentativa_numero', 'modal',
                     'data_acionamento', 'data_finalizado', 'valor_corrida', 'conciliacao_estoque',
                     'id_externo_provedor', 'origem_historico', 'criado_em'],
    'quarentena': ['quarentena_id', 'item_id', 'tipo_abertura', 'motivo_principal', 'primeira_observacao',
                   'cliente_nome', 'endereco', 'status', 'aberto_em', 'aberto_por', 'aceito_em', 'aceito_por',
                   'finalizado_em', 'resolucao_tipo', 'criado_em', 'atualizado_em'],
    'quarentena_eventos': ['evento_id', 'quarentena_id', 'autor', 'texto', 'criado_em'],
    'fornecedores': ['fornecedor_id', 'nome', 'endereco', 'numero', 'bairro', 'cidade', 'uf', 'cep',
                     'ativo', 'criado_em'],
    'devolucoes_fornecedor': ['devolucao_id', 'fornecedor_id', 'ordens_internas', 'notas',
                              'status_devolucao', 'lote_id', 'criado_em', 'atualizado_em', 'modal'],
    'tarifas': ['tarifa_id', 'modal', 'provedor', 'praca', 'valor', 'vigencia_inicio', 'vigencia_fim',
                'criado_em'],
    'estoque_ids': ['id_stock', 'criado_em'],
    'entrada_rota': ['Protocolo', 'Pedido', 'Item ID', 'Oficina', 'Nível', 'Peça', 'Marca',
                     'Código de Fábrica', 'Motivo', 'Descrição do Motivo', 'Status', 'Método de Estorno',
                     'Valor Solicitado', 'Valor Estornado', 'Data Solicitação', 'Endereço de Coleta', 'Bairro',
                     'Cidade', 'UF', 'CEP'],
    'entrada_rota_fornecedor': ['Fornecedor', 'O.I', 'Notas'],
    'solicitacoes_acesso': ['solicitacao_id', 'nome', 'email', 'justificativa', 'perfil_sugerido',
                            'status', 'criado_em', 'decidido_em', 'decidido_por'],
}

DESCRICOES = {
    'usuarios': 'Quem acessa o sistema. senha_hash é bcrypt — nunca digitar senha em texto puro aqui.',
    'clientes': 'Oficina/destinatário da coleta. Um item pertence a exatamente 1 cliente.',
    'pedidos': 'Pedido de origem da devolução, vindo da extração.',
    'itens': 'Um registro por item de devolução (Item ID), do import até a baixa final. status_item controla o ciclo de vida.',
    'lotes': 'Uma rota do dia (lote de execução). Criado APENAS quando "Salvar Rota" roda — já nasce FECHADO.',
    'paradas': 'Ponto de coleta agrupado por cliente+endereço dentro de um lote.',
    'acionamentos': 'Registro individual (fracionado) por item dentro de uma parada. Histórico append-only, nunca sobrescrito.',
    'quarentena': 'Cards de tratativa (pré-rota e pós-coleta).',
    'quarentena_eventos': 'Linha do tempo de cada card de quarentena.',
    'fornecedores': 'Fornecedores para devolução de compra.',
    'devolucoes_fornecedor': 'Devoluções pendentes/roteirizadas para fornecedor.',
    'tarifas': 'Valor da corrida por (modal, provedor, praça) e vigência. Nunca hardcode valor no código.',
    'estoque_ids': 'IDs de estoque para conciliação.',
    'entrada_rota': 'COLE AQUI a extração diária de solicitações aprovadas (cliente, SP ou MG). O import lê esta aba e não duplica Item ID já existente.',
    'entrada_rota_fornecedor': 'COLE AQUI o lote de devolução para fornecedor.',
    'solicitacoes_acesso': 'Fila de pedidos de acesso ao sistema (tela de login).',
}


def ident(prefixo, numero, largura):
    return f'{prefixo}{str(numero).zfill(largura)}'


def data_iso(valor):
    if pd.isna(valor):
        return ''
    if isinstance(valor, str):
        return valor[:10]
    return pd.Timestamp(valor).strftime('%Y-%m-%d')


def texto(valor):
    if pd.isna(valor):
        return ''
    return str(valor).strip()


print('Lendo fontes...')
hist_sp = pd.read_excel(FONTE, sheet_name='HISTORICO_AGRUPADO_SP').dropna(subset=['ID'])
hist_mg = pd.read_excel(FONTE, sheet_name='HISTORICO_MG').dropna(subset=['ID'])
rota_cliente = pd.read_excel(FONTE, sheet_name='Rota Cliente').dropna(subset=['Nome'])
entrada = pd.read_excel(FONTE, sheet_name='ENTRADA_ROTA').dropna(subset=['Item ID'])
entrada_forn = pd.read_excel(FONTE, sheet_name='ENTRADA_ROTA_FORNCEDOR').dropna(subset=['Fornecedor'])
estoque = pd.read_excel(FONTE, sheet_name='Estoque').dropna(subset=['ID STOCK'])
tarifas_atuais = pd.read_excel(BANCO_ATUAL, sheet_name='tarifas', header=3).dropna(subset=['tarifa_id'])

dados = {aba: [] for aba in COLUNAS}

# ─────────────────────────────────────────────────────── usuarios
dados['usuarios'].append({
    'usuario_id': ident('USR', 1, 5), 'nome': 'Lucas Pereira',
    'email': 'lucas.pereira@mecanizou.com', 'senha_hash': SENHA_HASH_ADMIN,
    'perfil': 'ADMIN', 'ativo': 'SIM', 'precisa_redefinir_senha': 'NAO',
    'ultimo_acesso': '', 'criado_em': AGORA, 'atualizado_em': AGORA,
})

# ─────────────────────────────────────────────────────── clientes
clientes_por_nome = {}
for _, linha in rota_cliente.iterrows():
    nome = texto(linha.get('Nome')) or texto(linha.get('Destinatario'))
    if not nome or nome.upper() in clientes_por_nome:
        continue
    cid = ident('CLI', len(clientes_por_nome) + 1, 6)
    clientes_por_nome[nome.upper()] = cid
    dados['clientes'].append({
        'cliente_id': cid, 'nome': nome,
        'endereco': texto(linha.get('Endereco')), 'numero': texto(linha.get('Numero')),
        'bairro': texto(linha.get('Bairro')), 'cidade': texto(linha.get('Municipio')),
        'uf': texto(linha.get('UF')), 'cep': texto(linha.get('CEP')),
        'email': '', 'cod_seguranca': '', 'nivel': '',
        'criado_em': AGORA, 'atualizado_em': AGORA,
    })
print(f'  clientes: {len(dados["clientes"])}')

# ─────────────────────────────────── histórico SP -> lotes/paradas/acionamentos
n_lote = n_parada = n_acion = 0
grupos_sp = {}
for _, linha in hist_sp.iterrows():
    data = data_iso(linha.get('Data/ Agendamento'))
    tipo = 'FORNECEDOR' if texto(linha.get('Tipo (F/C)')).upper().startswith('F') else 'CLIENTE'
    grupos_sp.setdefault((data, tipo), []).append(linha)

for (data, tipo), linhas in sorted(grupos_sp.items()):
    n_lote += 1
    lote_id = ident('LOTE', n_lote, 6)
    dados['lotes'].append({
        'lote_id': lote_id, 'data_rota': data, 'tipo_rota': tipo, 'praca': 'SP', 'provedor': 'EPJ',
        'status_lote': 'FECHADO', 'motoristas': '', 'km_total': '',
        'observacao': 'Histórico importado do banco antigo', 'criado_em': AGORA,
        'atualizado_em': AGORA, 'atualizado_por': 'migracao', 'data_roteirizacao': data,
    })
    for linha in linhas:
        n_parada += 1
        n_acion += 1
        pid = ident('PAR', n_parada, 6)
        modal = 'CARRO' if texto(linha.get('Modal')).upper().startswith('CARRO') else 'MOTO'
        valor = linha.get('Valor da corrida')
        valor = '' if pd.isna(valor) else valor
        finalizado = data_iso(linha.get('Finalizado'))
        dados['paradas'].append({
            'parada_id': pid, 'lote_id': lote_id, 'item_ids': texto(linha.get('ID')),
            'endereco': texto(linha.get('Endereco')), 'bairro': '', 'cidade': '', 'uf': 'SP', 'cep': '',
            'nome_cliente': texto(linha.get('Destinatario')), 'cod_seguranca': '', 'email': '',
            'numero_nota': texto(linha.get('Nota')), 'descricao_itens': texto(linha.get('Item a ser coletado')),
            'modal': modal, 'valor_corrida_total': valor, 'data_finalizado': finalizado,
            'origem_historico': 'MIGRACAO', 'criado_em': AGORA, 'codigo_lalamove': '',
            'valor_estimado_tarifa': valor,
        })
        dados['acionamentos'].append({
            'acionamento_id': ident('ACI', n_acion, 6), 'item_id': texto(linha.get('ID')),
            'lote_id': lote_id, 'parada_id': pid, 'tentativa_numero': 1, 'modal': modal,
            'data_acionamento': data, 'data_finalizado': finalizado, 'valor_corrida': valor,
            'conciliacao_estoque': '', 'id_externo_provedor': '', 'origem_historico': 'MIGRACAO',
            'criado_em': AGORA,
        })

# ─────────────────────────────────── histórico MG (Lalamove, com código do pedido)
grupos_mg = {}
for _, linha in hist_mg.iterrows():
    grupos_mg.setdefault(data_iso(linha.get('DATA_ACIONAMENTO')), []).append(linha)

for data, linhas in sorted(grupos_mg.items()):
    n_lote += 1
    lote_id = ident('LOTE', n_lote, 6)
    dados['lotes'].append({
        'lote_id': lote_id, 'data_rota': data, 'tipo_rota': 'CLIENTE', 'praca': 'MG',
        'provedor': 'LALAMOVE', 'status_lote': 'FECHADO', 'motoristas': '', 'km_total': '',
        'observacao': 'Histórico importado do banco antigo', 'criado_em': AGORA,
        'atualizado_em': AGORA, 'atualizado_por': 'migracao', 'data_roteirizacao': data,
    })
    for linha in linhas:
        n_parada += 1
        n_acion += 1
        pid = ident('PAR', n_parada, 6)
        modal = 'CARRO' if texto(linha.get('MODAL')).upper().startswith('CARRO') else 'MOTO'
        valor = linha.get('Valor_Corrida')
        valor = '' if pd.isna(valor) else valor
        codigo = texto(linha.get('ID_LALAMOVE'))
        tentativa = linha.get('QTD_Tentativa')
        tentativa = 1 if pd.isna(tentativa) else int(tentativa)
        dados['paradas'].append({
            'parada_id': pid, 'lote_id': lote_id, 'item_ids': texto(linha.get('ID')),
            'endereco': '', 'bairro': '', 'cidade': '', 'uf': 'MG', 'cep': '',
            'nome_cliente': texto(linha.get('Destinatario')), 'cod_seguranca': '', 'email': '',
            'numero_nota': '', 'descricao_itens': texto(linha.get('Item a ser coletado')),
            'modal': modal, 'valor_corrida_total': valor, 'data_finalizado': data,
            'origem_historico': 'MIGRACAO', 'criado_em': AGORA, 'codigo_lalamove': codigo,
            'valor_estimado_tarifa': valor,
        })
        dados['acionamentos'].append({
            'acionamento_id': ident('ACI', n_acion, 6), 'item_id': texto(linha.get('ID')),
            'lote_id': lote_id, 'parada_id': pid, 'tentativa_numero': tentativa, 'modal': modal,
            'data_acionamento': data, 'data_finalizado': data, 'valor_corrida': valor,
            'conciliacao_estoque': '', 'id_externo_provedor': codigo, 'origem_historico': 'MIGRACAO',
            'criado_em': AGORA,
        })
print(f'  lotes: {n_lote} | paradas: {n_parada} | acionamentos: {n_acion}')

# ─────────────────────────────────────────────────────── tarifas (preserva as atuais)
for _, linha in tarifas_atuais.iterrows():
    dados['tarifas'].append({c: texto(linha.get(c)) for c in COLUNAS['tarifas']})
print(f'  tarifas: {len(dados["tarifas"])}')

# ─────────────────────────────────────────────────────── estoque_ids
for _, linha in estoque.iterrows():
    dados['estoque_ids'].append({'id_stock': texto(linha.get('ID STOCK')), 'criado_em': AGORA})
print(f'  estoque_ids: {len(dados["estoque_ids"])}')

# ─────────────────────────────────────────────────────── entrada_rota (pendente pra importar)
for _, linha in entrada.iterrows():
    dados['entrada_rota'].append({c: texto(linha.get(c)) for c in COLUNAS['entrada_rota']})
print(f'  entrada_rota: {len(dados["entrada_rota"])}')

for _, linha in entrada_forn.iterrows():
    dados['entrada_rota_fornecedor'].append({c: texto(linha.get(c)) for c in COLUNAS['entrada_rota_fornecedor']})
print(f'  entrada_rota_fornecedor: {len(dados["entrada_rota_fornecedor"])}')

# ─────────────────────────────────────────────────────── grava o arquivo
print(f'Gravando {SAIDA}...')
with pd.ExcelWriter(SAIDA, engine='openpyxl') as writer:
    for aba, colunas in COLUNAS.items():
        linhas = dados[aba]
        # linha 1 = nome, linha 2 = descrição, linha 3 = vazia, linha 4 = cabeçalho
        cabecalho = pd.DataFrame([[aba] + [''] * (len(colunas) - 1),
                                  [DESCRICOES[aba]] + [''] * (len(colunas) - 1),
                                  [''] * len(colunas),
                                  colunas])
        cabecalho.to_excel(writer, sheet_name=aba, index=False, header=False, startrow=0)
        if linhas:
            corpo = pd.DataFrame(linhas, columns=colunas)
            corpo.to_excel(writer, sheet_name=aba, index=False, header=False, startrow=4)
        print(f'  {aba}: {len(linhas)} linha(s)')

print('Pronto.')
