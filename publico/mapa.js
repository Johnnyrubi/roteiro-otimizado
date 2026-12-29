/**
 * Mapas com ruas. Os dois têm a mesma interface:
 *   mostrar({ pontos, trechos, passo, aoTocar, outros }) e verTudo(); outros: { trechos, pontos } dos demais dias, ao fundo
 *   aoTocarVazio(f) avisa o ponto { lat, lng } tocado fora dos alfinetes
 *   eu(ponto) marca onde a pessoa está; aoMover(f) avisa quando o mapa para de se mover
 *   achados({ lugares: [{ id, nome, lat, lng, nota, icone, ativo }], aoTocar }), enquadrar(pontos), ir(ponto), area()
 * trechos: [{ caminho: [{lat, lng}], pe, feito, atual }]
 */
// Cada dia tem sua cor; a pé é pontilhado. O trecho atual fica mais grosso.
const cor = (t) => t.cor ?? '#0a56a3';
const LEAFLET = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';

function carregar(tag, atributos) {
  return new Promise((ok, falha) => {
    const el = Object.assign(document.createElement(tag), atributos);
    el.onload = ok;
    el.onerror = () => falha(new Error('Não foi possível carregar o mapa.'));
    document.head.append(el);
  });
}

/** Alfinete com o número da parada. O da parada atual mostra também o nome. */
function alfinete(i, atual, { nome, rotulo, cor: fundo }) {
  const el = document.createElement('div');
  el.className = `pino${i ? '' : ' casa'}${atual ? ' atual' : ''}`;
  const numero = document.createElement('span');
  numero.textContent = rotulo ?? (i || 'I');
  el.append(document.createElement('i'), numero);
  if (fundo && i) el.style.setProperty('--pino', fundo);
  if (atual) el.append(Object.assign(document.createElement('b'), { textContent: nome }));
  return el;
}

/** Etiqueta de um resultado da busca: ícone da categoria e nota, ou um ponto se não houver nenhum. Com ordem, é um ponto marcado. */
function etiqueta({ nota, icone, ativo, ordem }) {
  if (ordem) return Object.assign(document.createElement('div'), { className: 'achado marcado', textContent: ordem });
  const el = document.createElement('div');
  el.className = `achado${ativo ? ' ativo' : ''}${nota || icone ? '' : ' sem'}`;
  el.textContent = [icone ?? (nota && '★'), nota].filter(Boolean).join(' ');
  return el;
}

/** Ponto azul: onde a pessoa está. */
const pontoDaPessoa = () => Object.assign(document.createElement('div'), { className: 'eu' });

/** Diz quando mover o mapa: a parada mudou, ou a rota mudou e ninguém está olhando resultados. */
function criarVigia() {
  let antes = {};
  return ({ pontos, passo, explorando }) => {
    const rota = pontos.map((p) => `${p.lat},${p.lng}`).join(';');
    const mover = passo !== antes.passo || (rota !== antes.rota && !explorando);
    antes = { passo, rota };
    return mover;
  };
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
  const mapa = L.map(alvo, { zoomAnimation: !semMovimento, scrollWheelZoom: true, zoomControl: false }).setView([-8.063, -34.871], 13);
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

  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar' }).addTo(mapa);
  const camada = L.layerGroup().addTo(mapa);
  const camadaDosAchados = L.layerGroup().addTo(mapa);
  const deveMover = criarVigia();
  let ultimo = [];
  let marcaDaPessoa = null;
  // Sem largura, o mapa está na tela escondida do celular: enquadra quando ela abrir.
  const ver = (caminho) => alvo.clientWidth && mapa.fitBounds(L.latLngBounds(caminho), { paddingTopLeft: [48, 120], paddingBottomRight: [56, 60], maxZoom: 17, animate: !semMovimento });
  let enquadrado = [];
  new ResizeObserver(() => {
    if (!alvo.clientWidth) return;
    mapa.invalidateSize();
    if (enquadrado.length) ver(enquadrado);
  }).observe(alvo);
  return {
    mostrar({ pontos, trechos, passo, aoTocar, explorando, outros = { trechos: [], pontos: [] } }) {
      camada.clearLayers();
      for (const t of outros.trechos) L.polyline(t.caminho, { color: cor(t), weight: 4, opacity: 0.45, dashArray: t.pe ? '1 9' : null }).addTo(camada);
      for (const p of outros.pontos) {
        L.marker(p, { icon: L.divIcon({ html: alfinete(1, false, p), className: 'de-outro-dia', iconSize: [36, 36], iconAnchor: [18, 43] }), title: p.nome, alt: p.nome, zIndexOffset: -500 })
          .on('click', p.aoTocar).addTo(camada);
      }
      for (const t of trechos) {
        L.polyline(t.caminho, { color: '#fff', weight: t.atual ? 13 : 9, opacity: 0.9 }).addTo(camada);
      }
      for (const t of trechos) {
        L.polyline(t.caminho, {
          color: cor(t), weight: t.atual ? 8 : 5,
          opacity: t.feito || t.atual ? 1 : 0.6, dashArray: t.pe ? '1 11' : null,
        }).addTo(camada);
      }
      pontos.forEach((p, i) => {
        L.marker(p, {
          icon: L.divIcon({ html: alfinete(i, i === passo % pontos.length, p), className: '', iconSize: [36, 36], iconAnchor: [18, 43] }),
          title: p.nome, alt: p.nome, zIndexOffset: i === passo % pontos.length ? 1000 : 0,
        }).on('click', () => aoTocar(i)).addTo(camada);
      });
      ultimo = [...trechos, ...outros.trechos].flatMap((t) => t.caminho);
      if (deveMover({ pontos, passo, explorando })) {
        enquadrado = passo === 0 ? ultimo : enquadrar(pontos, trechos, passo);
        ver(enquadrado);
      }
    },
    achados({ lugares, aoTocar }) {
      camadaDosAchados.clearLayers();
      for (const l of lugares) {
        L.marker(l, { icon: L.divIcon({ html: etiqueta(l), className: '', iconSize: [0, 0] }), title: l.nome, alt: l.nome, zIndexOffset: l.ativo || l.ordem ? 900 : 500 })
          .on('click', () => aoTocar(l.id)).addTo(camadaDosAchados);
      }
    },
    enquadrar(pontos) { enquadrado = pontos; ver(pontos); },
    aoTocarVazio(f) { mapa.on('click', ({ latlng }) => f({ lat: latlng.lat, lng: latlng.lng })); },
    aoMover(f) { mapa.on('moveend', f); },
    eu(ponto) {
      marcaDaPessoa?.remove();
      marcaDaPessoa = L.marker(ponto, { icon: L.divIcon({ html: pontoDaPessoa(), className: '', iconSize: [20, 20] }), title: 'Você está aqui', alt: 'Você está aqui', interactive: false }).addTo(mapa);
    },
    ir(ponto) { enquadrado = []; mapa.panTo(ponto, { animate: !semMovimento }); },
    area() {
      const b = mapa.getBounds();
      return { sul: b.getSouth(), oeste: b.getWest(), norte: b.getNorth(), leste: b.getEast() };
    },
    limpar() { camada.clearLayers(); ultimo = []; enquadrado = []; },
    verTudo() { enquadrado = ultimo; if (ultimo.length) ver(ultimo); },
  };
}

/** Google Maps. A chave do navegador deve ser restrita ao seu site e a esta API. */
export async function mapaGoogle(alvo, chave, aoTocarLugar) {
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
    renderingType: 'VECTOR', colorScheme: 'FOLLOW_SYSTEM', streetViewControl: false, cameraControl: false,
    zoomControl: true, fullscreenControl: false, clickableIcons: true,
    mapTypeControl: true, mapTypeControlOptions: { position: maps.ControlPosition.LEFT_BOTTOM, mapTypeIds: ['roadmap', 'hybrid'] },
    // No celular o mapa divide a rolagem com a página; na tela larga ele fica fixo ao lado.
    gestureHandling: matchMedia('(min-width:900px)').matches ? 'greedy' : 'cooperative',
  });
  let tocarVazio = () => {};
  mapa.addListener('click', (e) => {
    if (!e.placeId) { tocarVazio(e.latLng.toJSON()); return; }
    e.stop(); // no lugar do balão do Google, abre a ficha do app
    aoTocarLugar(e.placeId);
  });
  const deveMover = criarVigia();
  let etiquetas = [];
  let itens = [];
  let ultimo = [];
  let marcaDaPessoa = null;
  let enquadrado = [];
  const limpar = () => {
    for (const item of itens) (item instanceof AdvancedMarkerElement ? (item.map = null) : item.setMap(null));
    itens = [];
  };
  const ver = (caminho) => {
    if (!alvo.clientWidth) return; // tela escondida no celular
    const limites = new LatLngBounds();
    for (const p of caminho) limites.extend(p);
    mapa.fitBounds(limites, { top: 120, right: 64, bottom: 70, left: 48 });
    maps.event.addListenerOnce(mapa, 'idle', () => { if (mapa.getZoom() > 17) mapa.setZoom(17); });
  };
  let largura = 0;
  new ResizeObserver(() => {
    if (!alvo.clientWidth || alvo.clientWidth === largura) return;
    largura = alvo.clientWidth;
    if (enquadrado.length) ver(enquadrado);
  }).observe(alvo);
  return {
    mostrar({ pontos, trechos, passo, aoTocar, explorando, outros = { trechos: [], pontos: [] } }) {
      limpar();
      const simples = ({ lat, lng }) => ({ lat, lng });
      for (const t of outros.trechos) itens.push(new Polyline({ map: mapa, path: t.caminho.map(simples), strokeColor: cor(t), strokeWeight: 4, strokeOpacity: 0.45, zIndex: 0 }));
      for (const p of outros.pontos) {
        const content = alfinete(1, false, p);
        content.classList.add('de-outro-dia');
        const pino = new AdvancedMarkerElement({ map: mapa, position: simples(p), title: p.nome, content, gmpClickable: true, zIndex: 0 });
        pino.addEventListener('gmp-click', p.aoTocar);
        itens.push(pino);
      }
      for (const t of trechos) { // borda branca, para a rota aparecer sobre qualquer rua
        itens.push(new Polyline({ map: mapa, path: t.caminho.map(({ lat, lng }) => ({ lat, lng })), strokeColor: '#fff', strokeWeight: t.atual ? 13 : 9, strokeOpacity: 0.9, zIndex: 0 }));
      }
      for (const t of trechos) {
        const ponto = { path: maps.SymbolPath?.CIRCLE ?? 0, scale: 3.5, fillColor: cor(t), fillOpacity: 1, strokeOpacity: 0 };
        itens.push(new Polyline({
          map: mapa, path: t.caminho.map(({ lat, lng }) => ({ lat, lng })), strokeColor: cor(t),
          strokeWeight: t.atual ? 8 : 5, strokeOpacity: t.pe ? 0 : t.feito || t.atual ? 1 : 0.6,
          icons: t.pe ? [{ icon: ponto, offset: '0', repeat: '12px' }] : [], zIndex: t.atual ? 2 : 1,
        }));
      }
      pontos.forEach((p, i) => {
        const atual = i === passo % pontos.length;
        const pino = new AdvancedMarkerElement({
          map: mapa, position: { lat: p.lat, lng: p.lng }, title: p.nome, content: alfinete(i, atual, p),
          gmpClickable: true, zIndex: atual ? 10 : 1,
        });
        pino.addEventListener('gmp-click', () => aoTocar(i));
        itens.push(pino);
      });
      ultimo = [...trechos, ...outros.trechos].flatMap((t) => t.caminho);
      if (deveMover({ pontos, passo, explorando })) {
        enquadrado = passo === 0 ? ultimo : enquadrar(pontos, trechos, passo);
        ver(enquadrado);
      }
    },
    achados({ lugares, aoTocar }) {
      for (const e of etiquetas) e.map = null;
      etiquetas = lugares.map((l) => {
        const e = new AdvancedMarkerElement({
          map: mapa, position: { lat: l.lat, lng: l.lng }, title: l.nome, content: etiqueta(l), gmpClickable: true, zIndex: l.ativo || l.ordem ? 9 : 5,
        });
        e.addEventListener('gmp-click', () => aoTocar(l.id));
        return e;
      });
    },
    enquadrar(pontos) { enquadrado = pontos; ver(pontos); },
    aoTocarVazio(f) { tocarVazio = f; },
    aoMover(f) { mapa.addListener('idle', f); },
    eu({ lat, lng }) {
      if (marcaDaPessoa) marcaDaPessoa.map = null;
      marcaDaPessoa = new AdvancedMarkerElement({ map: mapa, position: { lat, lng }, title: 'Você está aqui', content: pontoDaPessoa(), zIndex: 4 });
    },
    ir(ponto) { enquadrado = []; mapa.panTo(ponto); },
    area() {
      const b = mapa.getBounds()?.toJSON();
      return b ? { sul: b.south, oeste: b.west, norte: b.north, leste: b.east } : null;
    },
    limpar() { limpar(); ultimo = []; enquadrado = []; },
    verTudo() { enquadrado = ultimo; if (ultimo.length) ver(ultimo); },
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

/**
 * Mede de carro a distância e o tempo entre todos os pontos, na ida e na volta,
 * respeitando o sentido das ruas; o tempo é sem trânsito. Uma única consulta.
 * Devolve uma matriz de { km, minutos }, ou null se o serviço não respondeu.
 * Servidor público: só para uso leve e sem cobrança.
 *
 * O perfil a pé do mesmo serviço foi testado e descartado: prende pontos à beira
 * do cais em caminhos internos e criou uma volta de 1 km entre vizinhos.
 */
export async function medirRuas(pontos) {
  const lista = pontos.map((p) => `${p.lng},${p.lat}`).join(';');
  try {
    const r = await fetch(`https://router.project-osrm.org/table/v1/driving/${lista}?annotations=duration,distance`, { signal: AbortSignal.timeout(12_000) });
    return r.ok ? lerTabela(await r.json()) : null;
  } catch {
    return null;
  }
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
