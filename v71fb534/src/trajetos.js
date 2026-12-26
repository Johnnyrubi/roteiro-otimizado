/**
 * Trajetos informados em uma tabela [de, para, minutos, preco].
 * A volta usa os mesmos valores da ida, a menos que também seja informada.
 */
export function trajetosDaTabela(linhas) {
  const mapa = new Map();
  const chave = (de, para) => JSON.stringify([de, para]);
  for (const [de, para, minutos, preco] of linhas) {
    mapa.set(chave(de, para), { minutos, preco });
  }
  return (de, para) => {
    const t = mapa.get(chave(de.id, para.id)) ?? mapa.get(chave(para.id, de.id));
    if (!t) throw new Error(`Falta o trajeto entre "${de.id}" e "${para.id}".`);
    return t;
  };
}

// Valores só ilustrativos: ajuste para a sua cidade.
const TARIFAS = { tarifaBase: 5, precoPorKm: 2, precoPorMinuto: 0.3, precoMinimo: 8 };

/** Preço estimado de uma corrida. Não considera tarifa dinâmica. */
export function precoDaCorrida(km, minutos, tarifas) {
  const t = { ...TARIFAS, ...tarifas };
  const preco = Math.max(t.precoMinimo, t.tarifaBase + km * t.precoPorKm + minutos * t.precoPorMinuto);
  return Math.round(preco * 100) / 100;
}

/**
 * Estima os trajetos pela distância em linha reta entre { lat, lng }.
 * Aceita as tarifas acima, velocidadeKmH e fatorDeRua (ruas são mais longas
 * que a linha reta).
 */
export function trajetosPorCoordenadas({ velocidadeKmH = 25, fatorDeRua = 1.3, ...tarifas } = {}) {
  return (de, para) => {
    const km = distanciaKm(de, para) * fatorDeRua;
    const minutos = Math.ceil((km / velocidadeKmH) * 60);
    return { minutos, preco: precoDaCorrida(km, minutos, tarifas) };
  };
}

/** Trajeto a pé estimado: sem custo, a 4,5 km/h. */
export function trajetoAPe(de, para, { fatorDeRua = 1.3, velocidadeKmH = 4.5 } = {}) {
  const km = distanciaKm(de, para) * fatorDeRua;
  return { minutos: Math.ceil((km / velocidadeKmH) * 60), km, preco: 0 };
}

function distanciaKm(a, b) {
  for (const p of [a, b]) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) {
      throw new Error(`"${p.id}" precisa de lat e lng.`);
    }
  }
  const rad = (g) => (g * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
