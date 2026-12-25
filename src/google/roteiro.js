import { montarRoteiro } from '../roteiro.js';
import { precoDaCorrida, trajetosPorCoordenadas } from '../trajetos.js';
import { horariosNoDia, numeroDoDia } from './horarios.js';

const DURACAO_PADRAO = 60;
// Tempo de visita, em minutos, quando o usuário não informa. São palpites iniciais.
const DURACAO_POR_TIPO = {
  cafe: 45, coffee_shop: 45, bakery: 30, restaurant: 90, bar: 120,
  museum: 90, art_gallery: 60, cultural_center: 90, zoo: 180, aquarium: 120,
  amusement_park: 300, park: 90, beach: 180, market: 60, shopping_mall: 90,
  church: 30, plaza: 45, tourist_attraction: 60,
};
const duracaoPorTipo = (tipo) => DURACAO_POR_TIPO[tipo] ?? (tipo?.endsWith('_restaurant') ? 90 : DURACAO_PADRAO);
const MAX_ROTAS = 3;

/**
 * Lê hotel e lugares e separa os que abrem na data. Uma consulta por lugar.
 * `cliente` pode ser qualquer objeto com detalhes(placeId) no formato do Google.
 */
export async function lerLugares({ cliente, data, hotel, lugares, agora = new Date() }) {
  const dia = numeroDoDia(data);
  const pontoHotel = temCoordenadas(hotel)
    ? { nome: 'Hotel', ...hotel, id: hotel.placeId ?? 'hotel' }
    : resumir(await cliente.detalhes(exigirId(hotel)));

  const foraDoRoteiro = [];
  const avisos = [];
  // Fora de cartaz é descartado antes, para não gastar consulta.
  const emCartaz = lugares.filter((l) => {
    exigirId(l);
    if (!l.emCartaz) return true;
    const dentro = dia >= numeroDoDia(l.emCartaz.de) && dia <= numeroDoDia(l.emCartaz.ate);
    if (!dentro) foraDoRoteiro.push({ id: l.placeId, nome: l.nome ?? null, motivo: 'fora de cartaz' });
    return dentro;
  });

  const lidos = await Promise.all(
    emCartaz.map(async (pedido) => ({ pedido, google: await cliente.detalhes(pedido.placeId) })),
  );
  const candidatos = [];
  for (const { pedido, google } of lidos) {
    const ponto = resumir(google);
    const { horarios, fonte } = pedido.horarios
      ? { horarios: pedido.horarios, fonte: 'manual' }
      : horariosNoDia(google, data, agora);
    const motivo = motivoParaExcluir(google.businessStatus, horarios);
    if (motivo) {
      foraDoRoteiro.push({ id: ponto.id, nome: ponto.nome, motivo });
      continue;
    }
    if (fonte === 'semanal') {
      avisos.push(`${ponto.nome}: horário da semana normal; confirme se a data for feriado.`);
    }
    candidatos.push({
      ...ponto,
      horarios,
      fonteDoHorario: fonte,
      duracao: pedido.duracao ?? duracaoPorTipo(google.primaryType),
      prioridade: pedido.prioridade,
    });
  }
  return { hotel: pontoHotel, candidatos, foraDoRoteiro, avisos };
}

/**
 * Lê os lugares no Google e monta o roteiro de uma data.
 *
 * Modo econômico (padrão): uma consulta por lugar, e corridas estimadas pela
 * distância. Com usarRoutes, o Google mede só os trechos do roteiro escolhido;
 * se os tempos reais mudarem a ordem, mede de novo, até MAX_ROTAS chamadas.
 *
 * @param {object} p
 * @param {ReturnType<import('./cliente.js').criarClienteGoogle>} p.cliente
 * @param {string} p.data AAAA-MM-DD
 * @param {{placeId?: string, nome?: string, lat?: number, lng?: number}} p.hotel
 *   com lat e lng, não gasta consulta
 * @param {Array<{placeId: string, duracao?: number, prioridade?: number,
 *   horarios?: Array<{abre: string, fecha: string}>,
 *   emCartaz?: {de: string, ate: string}}>} p.lugares
 *   horarios substitui o que vem do Google
 * @param {boolean} [p.usarRoutes]
 * @param {object} [p.tarifas] ver trajetosPorCoordenadas
 * As demais opções são as de montarRoteiro.
 */
export async function montarRoteiroComGoogle({
  cliente, data, hotel, lugares, usarRoutes = false, tarifas, agora = new Date(), ...opcoes
}) {
  const { hotel: pontoHotel, candidatos, foraDoRoteiro, avisos } = await lerLugares({
    cliente, data, hotel, lugares, agora,
  });

  if (candidatos.length === 0) {
    return { data, hotel: pontoHotel, roteiro: null, foraDoRoteiro, avisos, tempos: null };
  }

  const estimar = trajetosPorCoordenadas(tarifas);
  const medidos = new Map();
  const chave = (de, para) => JSON.stringify([de.id, para.id]);
  const calcular = () => montarRoteiro({
    ...opcoes,
    hotel: pontoHotel,
    lugares: candidatos,
    trajetos: (de, para) => medidos.get(chave(de, para)) ?? estimar(de, para),
  });
  const porId = new Map(candidatos.map((c) => [c.id, c]));
  const pares = (r) => {
    const pontos = [pontoHotel, ...r.etapas.map((e) => porId.get(e.id)), pontoHotel];
    return pontos.slice(1).map((para, i) => [pontos[i], para]);
  };
  const faltaMedir = (r) => r.etapas.length > 0 && pares(r).some(([a, b]) => !medidos.has(chave(a, b)));

  let roteiro = calcular();
  if (usarRoutes) {
    for (let i = 0; i < MAX_ROTAS && faltaMedir(roteiro); i++) {
      const trechos = pares(roteiro);
      const medidas = await cliente.trechos([pontoHotel, ...trechos.map(([, para]) => para)]);
      trechos.forEach(([de, para], j) => {
        const { minutos, km } = medidas[j];
        medidos.set(chave(de, para), { minutos, preco: precoDaCorrida(km, minutos, tarifas) });
      });
      roteiro = calcular();
    }
  }

  for (const id of roteiro.naoCouberam) {
    foraDoRoteiro.push({ id, nome: porId.get(id).nome, motivo: 'não coube no dia' });
  }
  return {
    data,
    hotel: pontoHotel,
    roteiro: {
      ...roteiro,
      etapas: roteiro.etapas.map((e) => {
        const { nome, endereco, fonteDoHorario } = porId.get(e.id);
        return { ...e, nome, endereco, fonteDoHorario, link: linkDeNavegacao(porId.get(e.id)) };
      }),
    },
    foraDoRoteiro,
    avisos,
    tempos: usarRoutes && !faltaMedir(roteiro) ? 'medidos' : 'estimados',
  };
}

/** Abre a navegação no Google Maps do usuário, sem usar a API. */
export function linkDeNavegacao({ id, nome }) {
  const parametros = new URLSearchParams({ api: '1', destination: nome, destination_place_id: id });
  return `https://www.google.com/maps/dir/?${parametros}`;
}

function motivoParaExcluir(status, horarios) {
  if (status === 'CLOSED_PERMANENTLY') return 'fechado permanentemente';
  if (status === 'CLOSED_TEMPORARILY') return 'fechado temporariamente';
  if (status === 'FUTURE_OPENING') return 'ainda não inaugurou';
  if (horarios === null) return 'sem horário no Google; informe manualmente';
  if (horarios.length === 0) return 'fechado nesse dia';
  return null;
}

const temCoordenadas = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);

function exigirId(p) {
  if (!p?.placeId) throw new Error('Todo lugar precisa de placeId.');
  return p.placeId;
}

function resumir(g) {
  return {
    id: g.id,
    nome: g.displayName?.text ?? g.id,
    endereco: g.formattedAddress ?? '',
    lat: g.location?.latitude,
    lng: g.location?.longitude,
  };
}
