export const DIA = 24 * 60;

/** "13:30" -> 810 */
export function paraMinutos(hora) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hora);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) {
    throw new Error(`Horário inválido: "${hora}". Use o formato HH:MM.`);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

/** 810 -> "13:30". Depois da meia-noite volta para 00:00. */
export function paraHora(minutos) {
  const total = Math.round(minutos) % DIA;
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Converte { abre, fecha } em minutos. Se fecha <= abre, o lugar fecha no dia
 * seguinte (bar das 18:00 às 02:00). Horários iguais significam 24 horas.
 */
export function lerPeriodo({ abre, fecha }) {
  const inicio = paraMinutos(abre);
  let fim = paraMinutos(fecha);
  if (fim <= inicio) fim += DIA;
  return { inicio, fim };
}
