const PLACES = 'https://places.googleapis.com/v1';
const ROUTES = 'https://routes.googleapis.com/directions/v2:computeRoutes';

// Peça só o que é usado: os campos definem a faixa de cobrança.
const CAMPOS_LUGAR = [
  'id', 'displayName', 'formattedAddress', 'location', 'primaryType', 'businessStatus',
  'utcOffsetMinutes', 'regularOpeningHours.periods',
  'currentOpeningHours.periods', 'currentOpeningHours.specialDays',
].join(',');

/**
 * Cliente das APIs do Google. No servidor, a chave fica escondida. No navegador ela fica
 * visível: use uma chave restrita ao endereço do site e só às APIs necessárias.
 * `uso` conta as chamadas feitas, para acompanhar o consumo da cota.
 */
export function criarClienteGoogle({
  chave,
  fetch: buscar = globalThis.fetch,
  idioma = 'pt-BR',
  regiao = 'BR',
  tempoLimiteMs = 10_000,
} = {}) {
  if (!chave) throw new Error('Informe a chave da API do Google (GOOGLE_API_KEY).');
  const uso = { buscas: 0, detalhes: 0, rotas: 0 };

  async function chamar(tipo, url, campos, corpo) {
    uso[tipo]++;
    const resposta = await buscar(url, {
      method: corpo ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': chave,
        'X-Goog-FieldMask': campos,
      },
      body: corpo && JSON.stringify(corpo),
      signal: AbortSignal.timeout(tempoLimiteMs),
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) {
      const motivo = dados.error?.message ?? 'sem detalhes';
      throw new Error(`Google respondeu ${resposta.status} em ${tipo}: ${motivo}`);
    }
    return dados;
  }

  async function rota(pontos, campos) {
    const local = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    const dados = await chamar('rotas', ROUTES, campos, {
      origin: local(pontos[0]),
      destination: local(pontos.at(-1)),
      intermediates: pontos.slice(1, -1).map(local),
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_UNAWARE',
    });
    const pernas = dados.routes?.[0]?.legs;
    if (pernas?.length !== pontos.length - 1) throw new Error('O Google não encontrou uma rota de carro.');
    return pernas;
  }

  return {
    uso,

    /** Sugestões para o usuário escolher. Guarde o placeId do escolhido. */
    async buscarLugares(texto, { perto, raioMetros = 30_000 } = {}) {
      if (!texto?.trim()) return [];
      const dados = await chamar(
        'buscas',
        `${PLACES}/places:autocomplete`,
        'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat',
        {
          input: texto,
          languageCode: idioma,
          includedRegionCodes: [regiao.toLowerCase()],
          ...(perto && {
            locationBias: {
              circle: { center: { latitude: perto.lat, longitude: perto.lng }, radius: raioMetros },
            },
          }),
        },
      );
      return (dados.suggestions ?? [])
        .filter((s) => s.placePrediction)
        .map(({ placePrediction: p }) => ({
          placeId: p.placeId,
          nome: p.structuredFormat?.mainText?.text ?? p.text?.text,
          endereco: p.structuredFormat?.secondaryText?.text ?? '',
        }));
    },

    /** Endereço, localização e horários de um lugar. */
    detalhes(placeId) {
      const parametros = new URLSearchParams({ languageCode: idioma, regionCode: regiao });
      return chamar('detalhes', `${PLACES}/places/${encodeURIComponent(placeId)}?${parametros}`, CAMPOS_LUGAR);
    },

    /**
     * Tempo e distância dos trechos de uma rota, na ordem dada. É uma única
     * chamada para a rota inteira, em vez de uma matriz cobrada por par.
     */
    async trechos(pontos) {
      const pernas = await rota(pontos, 'routes.legs.duration,routes.legs.distanceMeters');
      return pernas.map((l) => ({
        minutos: Math.ceil(parseFloat(l.duration ?? '0') / 60),
        km: (l.distanceMeters ?? 0) / 1000, // o Google omite valores zero
      }));
    },

    /** Desenho de cada trecho pelas ruas, no formato compacto do Google. Uma chamada. */
    async tracado(pontos) {
      const pernas = await rota(pontos, 'routes.legs.polyline.encodedPolyline');
      return pernas.map((l) => l.polyline?.encodedPolyline ?? '');
    },
  };
}
