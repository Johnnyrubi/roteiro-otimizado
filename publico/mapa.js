/**
 * Mapas com ruas. Os dois têm a mesma interface:
 *   mostrar({ pontos, trechos, passo, aoTocar }) e verTudo()
 * trechos: [{ caminho: [{lat, lng}], pe, feito, atual }]
 */
const COR = { rota: '#0a56a3', atual: '#d63c1c' };
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';

function carregar(tag, atributos) {
  return new Promise((ok, falha) => {
    const el = Object.assign(document.createElement(tag), atributos);
    el.onload = ok;
    el.onerror = () => falha(new Error('Não foi possível carregar o mapa.'));
    document.head.append(el);
  });
}

function bolinha(i, atual, rotulo) {
  const el = document.createElement('div');
  el.className = `pino${i ? '' : ' casa'}${atual ? ' atual' : ''}`;
  el.textContent = rotulo ?? (i || 'I');
  return el;
}

/** O que enquadrar: tudo no início e no fim, senão o trecho até a parada atual. */
function enquadrar(pontos, trechos, passo) {
  if (passo === 0 || passo === pontos.length) return trechos.flatMap((t) => t.caminho);
  return trechos[passo - 1].caminho;
}

/** OpenStreetMap, sem chave. Falha se nenhuma imagem do mapa puder ser carregada. */
export async function mapaLivre(alvo) {
  await Promise.all([
    carregar('link', { rel: 'stylesheet', href: `${LEAFLET}leaflet.css`, crossOrigin: 'anonymous', integrity: 'sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H' }),
    carregar('script', { src: `${LEAFLET}leaflet.js`, crossOrigin: 'anonymous', integrity: 'sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH' }),
  ]);
  const { L } = window;
  const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mapa = L.map(alvo, { zoomAnimation: !semMovimento, scrollWheelZoom: true }).setView([-8.063, -34.871], 13);
  const base = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">Colaboradores do OpenStreetMap</a>',
  });
  await new Promise((ok, falha) => {
    const relogio = setTimeout(() => falha(new Error('O mapa demorou para responder.')), 10_000);
    base.once('tileload', () => { clearTimeout(relogio); ok(); });
    let erros = 0;
    base.on('tileerror', () => { if (++erros >= 4) { clearTimeout(relogio); falha(new Error('Mapa indisponível.')); } });
    base.addTo(mapa);
  }).catch((erro) => { mapa.remove(); throw erro; });

  const camada = L.layerGroup().addTo(mapa);
  let ultimo = [];
  const ver = (caminho) => mapa.fitBounds(L.latLngBounds(caminho), { padding: [48, 48], maxZoom: 17, animate: !semMovimento });
  let enquadrado = [];
  new ResizeObserver(() => {
    mapa.invalidateSize();
    if (enquadrado.length) ver(enquadrado);
  }).observe(alvo);
  return {
    mostrar({ pontos, trechos, passo, aoTocar }) {
      camada.clearLayers();
      for (const t of trechos) {
        L.polyline(t.caminho, { color: '#fff', weight: 10, opacity: 0.9 }).addTo(camada);
      }
      for (const t of trechos) {
        L.polyline(t.caminho, {
          color: t.atual ? COR.atual : COR.rota, weight: t.atual ? 7 : 5,
          opacity: t.feito || t.atual ? 1 : 0.6, dashArray: t.pe ? '1 11' : null,
        }).addTo(camada);
      }
      pontos.forEach((p, i) => {
        L.marker(p, {
          icon: L.divIcon({ html: bolinha(i, i === passo % pontos.length, p.rotulo), className: '', iconSize: [36, 36] }),
          title: p.nome, alt: p.nome, zIndexOffset: i === passo % pontos.length ? 1000 : 0,
        }).on('click', () => aoTocar(i)).addTo(camada);
      });
      ultimo = trechos.flatMap((t) => t.caminho);
      enquadrado = enquadrar(pontos, trechos, passo);
      ver(enquadrado);
    },
    limpar() { camada.clearLayers(); ultimo = []; enquadrado = []; },
    verTudo() { enquadrado = ultimo; if (ultimo.length) ver(ultimo); },
  };
}

/** Google Maps. A chave do navegador deve ser restrita ao seu site e a esta API. */
export async function mapaGoogle(alvo, chave) {
  const parametros = new URLSearchParams({
    key: chave, loading: 'async', callback: '__mapaPronto', language: 'pt-BR', region: 'BR', v: 'weekly',
  });
  await new Promise((ok, falha) => {
    window.__mapaPronto = ok;
    window.gm_authFailure = () => {
      falha(new Error('O Google recusou a chave do mapa.'));
      window.dispatchEvent(new Event('mapa-recusado')); // a recusa costuma chegar depois de abrir
    };
    carregar('script', { src: `https://maps.googleapis.com/maps/api/js?${parametros}` }).catch(falha);
  });
  const { maps } = window.google;
  const [{ Map: Mapa, Polyline }, { AdvancedMarkerElement }, { LatLngBounds }] = await Promise.all([
    maps.importLibrary('maps'), maps.importLibrary('marker'), maps.importLibrary('core'),
  ]);
  const mapa = new Mapa(alvo, {
    center: { lat: -8.063, lng: -34.871 }, zoom: 13, mapId: 'DEMO_MAP_ID',
    mapTypeControl: false, streetViewControl: false, gestureHandling: 'cooperative',
  });
  let itens = [];
  let ultimo = [];
  const limpar = () => {
    for (const item of itens) (item instanceof AdvancedMarkerElement ? (item.map = null) : item.setMap(null));
    itens = [];
  };
  const ver = (caminho) => {
    const limites = new LatLngBounds();
    for (const p of caminho) limites.extend(p);
    mapa.fitBounds(limites, 56);
  };
  return {
    mostrar({ pontos, trechos, passo, aoTocar }) {
      limpar();
      for (const t of trechos) {
        const cor = t.atual ? COR.atual : COR.rota;
        const ponto = { path: maps.SymbolPath?.CIRCLE ?? 0, scale: 3.5, fillColor: cor, fillOpacity: 1, strokeOpacity: 0 };
        itens.push(new Polyline({
          map: mapa, path: t.caminho.map(({ lat, lng }) => ({ lat, lng })), strokeColor: cor,
          strokeWeight: t.atual ? 7 : 5, strokeOpacity: t.pe ? 0 : t.feito || t.atual ? 1 : 0.6,
          icons: t.pe ? [{ icon: ponto, offset: '0', repeat: '12px' }] : [], zIndex: t.atual ? 2 : 1,
        }));
      }
      pontos.forEach((p, i) => {
        const atual = i === passo % pontos.length;
        const pino = new AdvancedMarkerElement({
          map: mapa, position: { lat: p.lat, lng: p.lng }, title: p.nome, content: bolinha(i, atual, p.rotulo),
          gmpClickable: true, zIndex: atual ? 10 : 1,
        });
        pino.addEventListener('gmp-click', () => aoTocar(i));
        itens.push(pino);
      });
      ultimo = trechos.flatMap((t) => t.caminho);
      ver(enquadrar(pontos, trechos, passo));
    },
    limpar() { limpar(); ultimo = []; },
    verTudo() { if (ultimo.length) ver(ultimo); },
  };
}

/** Caminho pelas ruas no servidor público do OSRM: só para testes, sem fins comerciais. */
export async function tracarLivre(pontos) {
  const lista = pontos.map((p) => `${p.lng},${p.lat}`).join(';');
  const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${lista}?steps=true&overview=false&geometries=geojson`);
  const dados = await r.json().catch(() => ({}));
  if (!r.ok || !dados.routes?.length) throw new Error('Não foi possível traçar as ruas agora.');
  return dados.routes[0].legs.map((l) => l.steps.flatMap((s) => s.geometry.coordinates.map(([lng, lat]) => ({ lat, lng }))));
}

const TABELAS = {
  carro: 'https://router.project-osrm.org/table/v1/driving/',
  pe: 'https://routing.openstreetmap.de/routed-foot/table/v1/foot/',
};

/**
 * Mede distância e tempo entre todos os pontos, na ida e na volta. De carro,
 * respeita o sentido das ruas; o tempo é sem trânsito. Uma consulta por modo.
 * Devolve { carro, pe }, cada um uma matriz de { km, minutos } ou null se falhou.
 * Servidores públicos: só para uso leve e sem cobrança.
 */
export async function medirRuas(pontos) {
  const lista = pontos.map((p) => `${p.lng},${p.lat}`).join(';');
  const medir = async (modo) => {
    const r = await fetch(`${TABELAS[modo]}${lista}?annotations=duration,distance`, { signal: AbortSignal.timeout(12_000) });
    return r.ok ? lerTabela(await r.json()) : null;
  };
  const [carro, pe] = await Promise.all(['carro', 'pe'].map((m) => medir(m).catch(() => null)));
  return { carro, pe };
}

/** Converte a resposta do OSRM. Pares sem caminho viram null. */
export function lerTabela({ code, distances, durations }) {
  if (code !== 'Ok' || !distances || !durations) return null;
  return distances.map((linha, i) => linha.map((metros, j) => (metros === null || durations[i][j] === null
    ? null : { km: metros / 1000, minutos: durations[i][j] / 60 })));
}

/** Decodifica o formato compacto de linhas do Google. */
export function decodificarLinha(texto) {
  const pontos = [];
  let [i, lat, lng] = [0, 0, 0];
  const ler = () => {
    let [valor, desloca, byte] = [0, 0, 0];
    do {
      byte = texto.charCodeAt(i++) - 63;
      valor |= (byte & 31) << desloca;
      desloca += 5;
    } while (byte >= 32);
    return valor & 1 ? ~(valor >> 1) : valor >> 1;
  };
  while (i < texto.length) {
    lat += ler();
    lng += ler();
    pontos.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pontos;
}
