/** Lê "sul,oeste,norte,leste". Devolve null se não for uma área válida. */
export function lerArea(texto) {
  const partes = (texto ?? '').split(',');
  const [sul, oeste, norte, leste] = partes.map(Number);
  const valida = partes.length === 4 && partes.every((x) => x.trim()) && [sul, oeste, norte, leste].every(Number.isFinite)
    && sul < norte && oeste < leste && sul >= -90 && norte <= 90 && oeste >= -180 && leste <= 180;
  return valida ? { sul, oeste, norte, leste } : null;
}
