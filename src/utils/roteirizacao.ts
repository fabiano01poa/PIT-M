/**
 * Sugestão de ordem por endereço sem geocodificação/API paga — usa o CEP
 * como proxy de proximidade. Os Correios distribuem CEP por setor
 * geográfico (mesmo bairro/região tende a compartilhar o prefixo), então
 * ordenar numericamente por CEP agrupa pontos vizinhos na prática, mesmo
 * sem coordenada real. Bairro e endereço só desempatam CEP igual/ausente.
 */

const SEM_CEP = Number.MAX_SAFE_INTEGER;

function cepNumerico(cep: string): number {
  const digitos = (cep || '').replace(/\D/g, '');
  return digitos ? Number(digitos) : SEM_CEP;
}

export interface PontoEnderecavel {
  cep: string;
  bairro: string;
  endereco: string;
}

/** Não muda a seleção — só reordena os pontos recebidos pela proximidade aproximada (CEP). */
export function sugerirOrdemPorEndereco<T extends PontoEnderecavel>(pontos: T[]): T[] {
  return [...pontos].sort((a, b) => {
    const cepA = cepNumerico(a.cep);
    const cepB = cepNumerico(b.cep);
    if (cepA !== cepB) return cepA - cepB;
    const bairroCmp = (a.bairro || '').localeCompare(b.bairro || '', 'pt-BR');
    if (bairroCmp !== 0) return bairroCmp;
    return (a.endereco || '').localeCompare(b.endereco || '', 'pt-BR');
  });
}
