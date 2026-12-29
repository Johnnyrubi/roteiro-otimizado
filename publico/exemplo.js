// Lugares reais do Recife com posições e horários aproximados, só para demonstração.
// Seguem o formato da Places API para passar pelo mesmo código do modo Google.
const h = (dias, abre, fecha) => dias.map((day) => ({
  open: { day, hour: abre }, close: { day, hour: Math.floor(fecha), minute: (fecha % 1) * 60 },
}));
const SEMPRE = [{ open: { day: 0, hour: 0, minute: 0 } }];
const UTEIS = [1, 2, 3, 4, 5];

const linhas = [
  ['hotel-bv', 'Hotel em Boa Viagem', 'Boa Viagem', -8.119, -34.899, 'lodging', SEMPRE],
  ['hotel-ra', 'Hotel no Recife Antigo', 'Bairro do Recife', -8.0655, -34.8745, 'lodging', SEMPRE],
  ['marco-zero', 'Marco Zero', 'Bairro do Recife', -8.0631, -34.8711, 'tourist_attraction', SEMPRE],
  ['caixa', 'Caixa Cultural Recife', 'Bairro do Recife', -8.0626, -34.8713, 'cultural_center', [...h([0], 10, 18), ...h([2, 3, 4, 5, 6], 10, 20)]],
  ['frevo', 'Paço do Frevo', 'Bairro do Recife', -8.0613, -34.8714, 'museum', [...h([2, 3, 4, 5], 10, 17), ...h([0, 6], 11, 18)]],
  ['sertao', 'Cais do Sertão', 'Bairro do Recife', -8.0603, -34.87, 'museum', [...h([2, 3, 4, 5], 10, 16), ...h([0, 6], 13, 18)]],
  ['sao-jose', 'Mercado de São José', 'São José', -8.0685, -34.8777, 'market', [...h([...UTEIS, 6], 6, 17.5), ...h([0], 6, 12)]],
  ['casa-cultura', 'Casa da Cultura', 'Santo Antônio', -8.0664, -34.8834, 'cultural_center', [...h([...UTEIS, 6], 9, 17), ...h([0], 9, 14)]],
  ['ricardo', 'Instituto Ricardo Brennand', 'Várzea', -8.0653, -34.9638, 'museum', h([0, 2, 3, 4, 5, 6], 13, 17)],
  ['oficina', 'Oficina Francisco Brennand', 'Várzea', -8.0517, -34.9766, 'museum', h([0, 2, 3, 4, 5, 6], 10, 17)],
  ['soto', 'Soto Café', 'Pina', -8.0973, -34.8845, 'cafe', h([0, ...UTEIS, 6], 7, 20)],
  ['tasquinha', 'Tasquinha do Tio', 'Pina', -8.0964, -34.8834, 'restaurant', [
    ...h([0, 1, 2, 3, 4], 12, 23), ...[5, 6].map((day) => ({ open: { day, hour: 12 }, close: { day: (day + 1) % 7, hour: 0 } })),
  ]],
  ['praca-bv', 'Praça de Boa Viagem', 'Boa Viagem', -8.132, -34.9002, 'plaza', SEMPRE],
  ['vila-amizade', 'Vila Amizade', 'Graças', -8.0507, -34.9, 'bakery', h([0, ...UTEIS, 6], 8, 20)],
  ['vila-amizade-cf', 'Vila Amizade (Casa Forte)', 'Casa Forte', -8.0341, -34.9195, 'cafe', h([0, ...UTEIS, 6], 8, 20)],
  ['alto-se', 'Alto da Sé', 'Olinda', -8.0137, -34.85, 'tourist_attraction', SEMPRE],
];

const lugares = new Map(linhas.map(([id, nome, bairro, latitude, longitude, primaryType, periods]) => [id, {
  id, displayName: { text: nome }, formattedAddress: bairro, location: { latitude, longitude },
  primaryType, businessStatus: 'OPERATIONAL', utcOffsetMinutes: -180, regularOpeningHours: { periods },
}]));

const semAcento = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const clienteDeExemplo = {
  async buscarLugares(texto) {
    return linhas
      .filter(([, nome, bairro]) => semAcento(`${nome} ${bairro}`).includes(semAcento(texto.trim())))
      .map(([placeId, nome, endereco, , , tipo]) => ({ placeId, nome, endereco, hotel: tipo === 'lodging' }));
  },
  tem: (id) => lugares.has(id),
  dados: (id) => lugares.get(id),
  async detalhes(id) { return lugares.get(id); },
};

const montar = (nome, partida, ids) => ({
  nome,
  partida: { placeId: partida, nome: lugares.get(partida).displayName.text },
  escolhidos: ids.map((placeId) => ({ placeId, nome: lugares.get(placeId).displayName.text })),
});
export const roteirosDeExemplo = [
  montar('Recife Antigo e centro', 'hotel-bv', ['caixa', 'sertao', 'sao-jose', 'casa-cultura']),
  { ...montar('Recife em 2 dias', 'hotel-bv', ['caixa', 'soto', 'frevo', 'tasquinha', 'sao-jose', 'praca-bv', 'marco-zero', 'vila-amizade']), fimDeSemana: true },
  montar('Cafés e Boa Viagem', 'hotel-bv', ['soto', 'tasquinha', 'praca-bv', 'vila-amizade']),
];
