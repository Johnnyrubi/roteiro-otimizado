/** Busca de lugares sem chave: OpenStreetMap e links copiados do Google Maps. */
const SEMANA = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const TIPOS = {
  restaurant: 'restaurant', fast_food: 'restaurant', cafe: 'cafe', bar: 'bar', pub: 'bar', bakery: 'bakery',
  museum: 'museum', gallery: 'art_gallery', arts_centre: 'cultural_center', zoo: 'zoo', aquarium: 'aquarium',
  theme_park: 'amusement_park', park: 'park', beach: 'beach', marketplace: 'market', mall: 'shopping_mall',
  place_of_worship: 'church', square: 'plaza', attraction: 'tourist_attraction', viewpoint: 'tourist_attraction',
};

/**
 * Lê os casos comuns de opening_hours do OpenStreetMap ("Mo-Fr 08:00-18:00; Sa 09:00-13:00").
 * Devolve períodos no formato do Google, ou null se houver algo que não entende.
 */
export function lerHorarioOsm(texto) {
  if (!texto) return null;
  if (texto.trim() === '24/7') return [{ open: { day: 0, hour: 0, minute: 0 } }];
  const dias = new Map();
  for (const regra of texto.split(';').map((r) => r.trim()).filter(Boolean)) {
    const m = /^(?:((?:Mo|Tu|We|Th|Fr|Sa|Su)(?:[-,](?:Mo|Tu|We|Th|Fr|Sa|Su))*)\s+)?(off|closed|\d{1,2}:\d{2}-\d{1,2}:\d{2}(?:\s*,\s*\d{1,2}:\d{2}-\d{1,2}:\d{2})*)$/.exec(regra);
    if (!m) {
      if (/^(PH|SH)\b/.test(regra)) continue; // feriado: o usuário confirma
      return null;
    }
    const quais = new Set();
    for (const parte of (m[1] ?? 'Mo-Su').split(',')) {
      const [de, ate = de] = parte.split('-').map((d) => SEMANA.indexOf(d));
      for (let d = de; ; d = (d + 1) % 7) { quais.add(d); if (d === ate) break; }
    }
    const horas = /off|closed/.test(m[2]) ? [] : m[2].split(',').map((h) => h.trim().split('-').map((x) => x.split(':').map(Number)));
    if (horas.flat().some(([h, min]) => h > 24 || min > 59)) return null;
    for (const d of quais) dias.set(d, horas);
  }
  return [...dias].flatMap(([d, horas]) => horas.map(([[h1, m1], [h2, m2]]) => {
    const dia = (d + 1) % 7; // o Google começa no domingo
    const vira = h2 * 60 + m2 <= h1 * 60 + m1 || h2 === 24;
    return { open: { day: dia, hour: h1, minute: m1 }, close: { day: vira ? (dia + 1) % 7 : dia, hour: h2 % 24, minute: m2 } };
  }));
}

/** Nome e posição de um link completo do Google Maps, ou null se não for um. */
export function lerLinkDoMaps(texto) {
  let url;
  try { url = new URL(texto.trim()); } catch { return null; }
  if (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(url.hostname)) return { curto: true };
  if (!/^(www\.|maps\.)?google\.(com|[a-z]{2})(\.[a-z]{2})?$/.test(url.hostname) || !url.pathname.startsWith('/maps')) return null;
  const nome = /\/place\/([^/@]+)/.exec(url.pathname)?.[1];
  // !3d!4d é o ponto do lugar; @ é só o centro da tela.
  const ponto = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url.href) ?? /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(url.href);
  if (!nome || !ponto) return { incompleto: true };
  let limpo = nome.replace(/\+/g, ' ');
  try { limpo = decodeURIComponent(limpo); } catch { /* mantém como veio */ }
  return { nome: limpo, lat: Number(ponto[1]), lng: Number(ponto[2]) };
}

const lugar = ({ id, nome, endereco, lat, lng, tipo, periodos }) => ({
  id, displayName: { text: nome }, formattedAddress: endereco, location: { latitude: lat, longitude: lng },
  primaryType: tipo, businessStatus: 'OPERATIONAL', utcOffsetMinutes: -180,
  ...(periodos && { regularOpeningHours: { periods: periodos } }),
});

/** Resultado de busca que já leva os dados do lugar, para não consultar de novo. */
const resultado = (dados) => ({
  placeId: dados.id, nome: dados.displayName.text, endereco: dados.formattedAddress, dados,
  semHorario: !dados.regularOpeningHours,
});

export function resultadoDoLink({ nome, lat, lng, endereco = 'Link do Google Maps' }) {
  return resultado(lugar({ id: `link-${lat}_${lng}`, nome, endereco, lat, lng }));
}

let filaDeNomes = Promise.resolve();
/** Rua ou lugar mais próximo de um ponto, ou null. Uma consulta por vez, com pausa, como pede o Nominatim. */
export function nomeDoPonto({ lat, lng }) {
  const consulta = filaDeNomes.then(async () => {
    const parametros = new URLSearchParams({ lat, lon: lng, format: 'jsonv2', zoom: '18', 'accept-language': 'pt-BR' });
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?${parametros}`, { signal: AbortSignal.timeout(8_000) });
    if (!r.ok) return null;
    const { name, address: a = {} } = await r.json();
    return name || [a.road, a.house_number].filter(Boolean).join(', ') || null;
  }).catch(() => null);
  filaDeNomes = consulta.then(() => new Promise((ok) => { setTimeout(ok, 1100); }));
  return consulta;
}

const cache = new Map();
/** Só por clique: a política do Nominatim proíbe sugestões a cada tecla e mais de 1 busca por segundo. */
export async function buscarNoOsm(texto, perto) {
  const chave = texto.trim().toLowerCase();
  if (cache.has(chave)) return cache.get(chave);
  const parametros = new URLSearchParams({
    q: texto, format: 'jsonv2', extratags: '1', addressdetails: '1', limit: '8', countrycodes: 'br', 'accept-language': 'pt-BR',
  });
  if (perto) parametros.set('viewbox', [perto.lng - 0.3, perto.lat + 0.3, perto.lng + 0.3, perto.lat - 0.3].join(','));
  const r = await fetch(`https://nominatim.openstreetmap.org/search?${parametros}`, { signal: AbortSignal.timeout(12_000) });
  if (!r.ok) throw new Error('A busca do OpenStreetMap não respondeu agora.');
  const lista = (await r.json())
    .filter((x) => x.name && x.type !== 'bus_stop')
    .map((x) => {
      const a = x.address ?? {};
      return resultado(lugar({
        id: `osm-${x.osm_type}-${x.osm_id}`, nome: x.name, lat: Number(x.lat), lng: Number(x.lon), tipo: TIPOS[x.type],
        endereco: [[a.road, a.house_number].filter(Boolean).join(', '), a.suburb, a.city ?? a.town].filter(Boolean).join(' - '),
        periodos: lerHorarioOsm(x.extratags?.opening_hours),
      }));
    });
  cache.set(chave, lista);
  return lista;
}
