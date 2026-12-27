import { horariosNoDia } from './google/horarios.js';
import { DIA, lerPeriodo } from './horario.js';

const MS_DIA = 86_400_000;

/** Hora no relógio do lugar: { data: "2026-12-26", minutos: 810 }. */
function relogio(lugar, agora) {
  const local = new Date(agora.getTime() + (lugar.utcOffsetMinutes ?? 0) * 60_000);
  return { data: local.toISOString().slice(0, 10), minutos: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

/**
 * Horário de hoje e dos próximos seis dias, no relógio do lugar.
 * Cada dia: { data, horarios, especial }. horarios é null quando ninguém informou.
 */
export function proximosDias(lugar, agora = new Date()) {
  const hoje = Date.parse(relogio(lugar, agora).data);
  return Array.from({ length: 7 }, (_, i) => {
    const data = new Date(hoje + i * MS_DIA).toISOString().slice(0, 10);
    const { horarios, fonte } = horariosNoDia(lugar, data, agora);
    return { data, horarios, especial: fonte === 'especial' };
  });
}

/**
 * Situação agora: { aberto, muda }. `muda` é a hora em que fecha (se aberto) ou em
 * que abre ainda hoje; null se fica aberto direto ou não abre mais hoje.
 * Devolve null quando não há horário.
 */
export function situacao(lugar, agora = new Date()) {
  const [{ horarios }] = proximosDias(lugar, agora);
  if (!horarios) return null;
  const { minutos } = relogio(lugar, agora);
  for (const h of horarios) {
    const { inicio, fim } = lerPeriodo(h);
    if (minutos >= inicio && minutos < fim) return { aberto: true, muda: fim - inicio === DIA ? null : h.fecha };
    if (inicio > minutos) return { aberto: false, muda: h.abre };
  }
  return { aberto: false, muda: null };
}

/**
 * Todo lugar começa como se tivesse 50 avaliações de nota 4,0. Quem tem poucos votos
 * fica perto disso: um 5,0 com 3 votos não passa um 4,7 com mil. Valores escolhidos à mão.
 */
const VOTOS_INICIAIS = 50;
const NOTA_INICIAL = 4;

/**
 * Filtra e ordena índices de lugares. ordem: "nota", "votos", "perto" (usa `distancia`)
 * ou "google" (a original).
 */
export function classificar(lugares, { ordem = 'nota', minimo = 0, soAbertos = false, distancia, agora = new Date() } = {}) {
  const peso = ({ rating, userRatingCount: n = 0 }) => (rating ? (rating * n + NOTA_INICIAL * VOTOS_INICIAIS) / (n + VOTOS_INICIAIS) : 0);
  const indices = lugares.map((_, i) => i)
    .filter((i) => (lugares[i].rating ?? 0) >= minimo && (!soAbertos || situacao(lugares[i], agora)?.aberto));
  if (ordem === 'nota') indices.sort((a, b) => peso(lugares[b]) - peso(lugares[a]));
  if (ordem === 'votos') indices.sort((a, b) => (lugares[b].userRatingCount ?? 0) - (lugares[a].userRatingCount ?? 0));
  if (ordem === 'perto' && distancia) indices.sort((a, b) => distancia(lugares[a]) - distancia(lugares[b]));
  return indices;
}
