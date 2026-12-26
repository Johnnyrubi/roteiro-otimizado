import { DIA, paraHora } from '../horario.js';

const SEMANA = 7 * DIA;
const MS_DIA = 86_400_000;

/** Número do dia para "2026-12-25". Recusa datas que não existem. */
export function numeroDoDia(data) {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(data ?? '') ? Date.parse(`${data}T00:00:00Z`) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== data) {
    throw new Error(`Data inválida: "${data}". Use o formato AAAA-MM-DD.`);
  }
  return ms / MS_DIA;
}

/**
 * Períodos em que o lugar abre na data, no formato usado por montarRoteiro.
 *
 * fonte:
 *  - "data":     horário do Google para esse dia (hoje e os próximos seis)
 *  - "especial": idem, em um dia que o Google marca como exceção (feriado)
 *  - "semanal":  grade normal; o Google só informa exceções para sete dias
 *  - null:       o Google não tem horário desse lugar (horarios também é null)
 */
export function horariosNoDia(lugar, data, agora = new Date()) {
  const dia = numeroDoDia(data);
  const hoje = Math.floor((agora.getTime() + (lugar.utcOffsetMinutes ?? 0) * 60_000) / MS_DIA);
  const atual = lugar.currentOpeningHours;

  if (atual && dia >= hoje && dia <= hoje + 6) {
    const especial = (atual.specialDays ?? []).some((s) => s.date && diaDe(s.date) === dia);
    const minutos = (p) => (diaDe(p.date) - dia) * DIA + minutoDoDia(p);
    const intervalos = (atual.periods ?? []).map(({ open, close }) => [
      open.date ? minutos(open) : -Infinity,
      // Cortado no fim da janela, o Google informa 23:59 no lugar de meia-noite.
      close ? minutos(close) + (close.truncated ? 1 : 0) : Infinity,
    ]);
    return { horarios: recortar(intervalos), fonte: especial ? 'especial' : 'data' };
  }

  if (lugar.regularOpeningHours) {
    const diaDaSemana = new Date(dia * MS_DIA).getUTCDay();
    const minutos = (p) => ((p.day ?? 0) - diaDaSemana) * DIA + minutoDoDia(p);
    const intervalos = (lugar.regularOpeningHours.periods ?? []).flatMap(({ open, close }) => {
      if (!close) return [[-Infinity, Infinity]]; // aberto sempre
      const inicio = minutos(open);
      let fim = minutos(close);
      if (fim <= inicio) fim += SEMANA; // sábado à noite até domingo
      return [-SEMANA, 0, SEMANA].map((s) => [inicio + s, fim + s]);
    });
    return { horarios: recortar(intervalos), fonte: 'semanal' };
  }

  return { horarios: null, fonte: null };
}

const diaDe = ({ year, month, day }) => Date.UTC(year, month - 1, day) / MS_DIA;
const minutoDoDia = (p) => (p.hour ?? 0) * 60 + (p.minute ?? 0); // o Google omite zeros

/** Mantém o que toca o dia, inclusive o bar que abriu na véspera. */
function recortar(intervalos) {
  return intervalos
    .filter(([inicio, fim]) => inicio < DIA && fim > 0)
    .map(([inicio, fim]) => {
      const abre = Math.max(0, inicio);
      return { abre, fecha: Math.min(fim, abre + DIA) };
    })
    .sort((a, b) => a.abre - b.abre)
    .map(({ abre, fecha }) => ({ abre: paraHora(abre), fecha: paraHora(fecha) }));
}
