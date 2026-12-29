import test from 'node:test';
import assert from 'node:assert/strict';
import { decodificarLinha } from '../publico/mapa.js';
import { criarClienteGoogle, horariosNoDia, montarRoteiroComGoogle } from '../src/index.js';

// Sexta, 25/12/2026, 18:00 em Recife
const agora = new Date('2026-12-25T21:00:00Z');
const semana = (dias, abre, fecha) => dias.map((day) => ({ open: { day, hour: abre }, close: { day, hour: fecha } }));
const naData = (dia, abre, fecha, extra = {}) => {
  const date = { year: 2026, month: 12, day: dia };
  const day = new Date(Date.UTC(2026, 11, dia)).getUTCDay();
  return { open: { day, hour: abre, date }, close: { day, hour: fecha, date, ...extra } };
};
const h = (abre, fecha) => ({ abre, fecha });

const caixa = {
  id: 'caixa', displayName: { text: 'Caixa Cultural' }, formattedAddress: 'Av. Alfredo Lisboa, 505',
  location: { latitude: -8.0626, longitude: -34.8713 }, primaryType: 'cultural_center',
  businessStatus: 'OPERATIONAL', utcOffsetMinutes: -180,
  regularOpeningHours: { periods: [...semana([0], 10, 18), ...semana([2, 3, 4, 5, 6], 10, 20)] },
  currentOpeningHours: {
    periods: [naData(25, 10, 18), naData(26, 10, 20), naData(27, 10, 18), naData(29, 10, 20)],
    specialDays: [{ date: { year: 2026, month: 12, day: 25 } }],
  },
};
const sertao = {
  ...caixa, id: 'sertao', displayName: { text: 'Cais do Sertão' }, primaryType: 'museum',
  location: { latitude: -8.0603, longitude: -34.87 },
  regularOpeningHours: { periods: semana([2, 3, 4, 5], 10, 16) },
  currentOpeningHours: { periods: [naData(29, 10, 16)] },
};
const hotel = { nome: 'Hotel', lat: -8.12, lng: -34.9 };

function googleFalso(lugares, { trechoSegundos = 600 } = {}) {
  const chamadas = [];
  const fetch = async (url, init) => {
    chamadas.push({ url: String(url), ...init, body: init.body && JSON.parse(init.body) });
    const ok = (dados) => new Response(JSON.stringify(dados));
    if (url.includes('computeRoutes')) {
      const n = JSON.parse(init.body).intermediates.length + 1;
      return ok({ routes: [{ legs: Array(n).fill({ duration: `${trechoSegundos}s`, distanceMeters: 5000 }) }] });
    }
    const id = /places\/([^?]+)/.exec(url)?.[1];
    const lugar = lugares.find((l) => l.id === id);
    return lugar ? ok(lugar) : new Response('{"error":{"message":"Not found"}}', { status: 404 });
  };
  return { chamadas, cliente: criarClienteGoogle({ chave: 'segredo', fetch }) };
}

test('feriado dentro de sete dias usa o horário especial, não o da sexta normal', () => {
  assert.deepEqual(horariosNoDia(caixa, '2026-12-25', agora), { horarios: [h('10:00', '18:00')], fonte: 'especial' });
  assert.deepEqual(horariosNoDia(caixa, '2026-12-26', agora), { horarios: [h('10:00', '20:00')], fonte: 'data' });
  assert.deepEqual(horariosNoDia(caixa, '2026-12-28', agora), { horarios: [], fonte: 'data' }); // segunda
});

test('fora da janela de sete dias usa a grade semanal', () => {
  assert.equal(horariosNoDia(caixa, '2026-12-31', agora).fonte, 'data');
  assert.deepEqual(horariosNoDia(caixa, '2027-01-01', agora), { horarios: [h('10:00', '20:00')], fonte: 'semanal' });
  assert.deepEqual(horariosNoDia(caixa, '2027-01-04', agora), { horarios: [], fonte: 'semanal' });
});

test('"hoje" segue o fuso do lugar', () => {
  // 01:00 UTC do dia 26 ainda é dia 25 em Recife
  assert.equal(horariosNoDia(caixa, '2026-12-25', new Date('2026-12-26T01:00:00Z')).fonte, 'especial');
});

test('bar que vira a noite, inclusive de sábado para domingo', () => {
  const bar = { regularOpeningHours: { periods: [
    { open: { day: 6, hour: 18 }, close: { day: 0, hour: 2 } },
    { open: { day: 0, hour: 17 }, close: { day: 0, hour: 23, minute: 30 } },
  ] } };
  assert.deepEqual(horariosNoDia(bar, '2027-01-09', agora).horarios, [h('18:00', '02:00')]);
  assert.deepEqual(horariosNoDia(bar, '2027-01-10', agora).horarios, [h('00:00', '02:00'), h('17:00', '23:30')]);
});

test('aberto 24 horas nas duas formas do Google', () => {
  const date = (day) => ({ year: 2026, month: 12, day });
  const sempre = {
    utcOffsetMinutes: -180,
    regularOpeningHours: { periods: [{ open: { day: 0, hour: 0, minute: 0 } }] },
    currentOpeningHours: { periods: [{
      open: { day: 5, hour: 0, minute: 0, date: date(25), truncated: true },
      close: { day: 4, hour: 23, minute: 59, date: date(31), truncated: true },
    }] },
  };
  for (const data of ['2026-12-25', '2026-12-28', '2026-12-31', '2027-02-10']) {
    assert.deepEqual(horariosNoDia(sempre, data, agora).horarios, [h('00:00', '00:00')], data);
  }
});

test('sem horário no Google e data inválida', () => {
  assert.deepEqual(horariosNoDia({}, '2026-12-26', agora), { horarios: null, fonte: null });
  assert.throws(() => horariosNoDia(caixa, '2026-02-30', agora), /Data inválida/);
});

test('modo econômico: uma consulta por lugar e nenhuma rota', async () => {
  const { cliente, chamadas } = googleFalso([caixa, sertao]);
  const r = await montarRoteiroComGoogle({
    cliente, agora, data: '2026-12-29', hotel, saida: '09:30',
    lugares: [{ placeId: 'caixa' }, { placeId: 'sertao', duracao: 60 }],
  });
  assert.equal(r.roteiro.etapas.length, 2);
  assert.equal(r.tempos, 'estimados');
  assert.deepEqual(cliente.uso, { buscas: 0, listas: 0, detalhes: 2, completos: 0, fotos: 0, rotas: 0 });
  const [c] = chamadas;
  assert.equal(c.headers['X-Goog-Api-Key'], 'segredo');
  assert.ok(!c.url.includes('segredo'));
  assert.doesNotMatch(c.headers['X-Goog-FieldMask'], /\s|\*/);
  const etapa = r.roteiro.etapas.find((e) => e.id === 'caixa');
  assert.equal(etapa.nome, 'Caixa Cultural');
  assert.match(etapa.link, /destination_place_id=caixa/);
});

test('usarRoutes mede só o roteiro final', async () => {
  const { cliente, chamadas } = googleFalso([caixa, sertao]);
  const r = await montarRoteiroComGoogle({
    cliente, agora, data: '2026-12-29', hotel, saida: '09:30', usarRoutes: true,
    lugares: [{ placeId: 'caixa' }, { placeId: 'sertao' }],
  });
  assert.equal(r.tempos, 'medidos');
  assert.ok(cliente.uso.rotas >= 1 && cliente.uso.rotas <= 3);
  assert.equal(r.roteiro.deslocamentoMinutos, 30); // 3 trechos de 10 min
  assert.equal(r.roteiro.precoTotal, 54); // 3 x (5 + 5 km x 2 + 10 min x 0,30)
  const rota = chamadas.find((c) => c.url.includes('computeRoutes'));
  assert.equal(rota.body.intermediates.length, 2);
  assert.equal(rota.body.routingPreference, 'TRAFFIC_UNAWARE');
});

test('explica por que cada lugar ficou de fora', async () => {
  const { cliente } = googleFalso([
    caixa,
    { ...caixa, id: 'extinto', businessStatus: 'CLOSED_PERMANENTLY' },
    { ...caixa, id: 'semhora', regularOpeningHours: undefined, currentOpeningHours: undefined },
  ]);
  const pedir = (data, lugares) => montarRoteiroComGoogle({ cliente, agora, data, hotel, lugares });
  const motivos = async (...a) => (await pedir(...a)).foraDoRoteiro.map((f) => f.motivo);

  assert.deepEqual(await motivos('2026-12-28', [{ placeId: 'caixa' }]), ['fechado nesse dia']);
  assert.deepEqual(await motivos('2026-12-29', [{ placeId: 'extinto' }]), ['fechado permanentemente']);
  assert.deepEqual(await motivos('2026-12-29', [{ placeId: 'semhora' }]), ['sem horário no Google; informe manualmente']);
  assert.deepEqual(await motivos('2026-12-29', [{ placeId: 'semhora', horarios: [h('10:00', '18:00')] }]), []);
  assert.deepEqual(await motivos('2026-12-29', [{ placeId: 'caixa', duracao: 900 }]), ['não coube no dia']);

  const antes = cliente.uso.detalhes;
  const emCartaz = { de: '2026-12-18', ate: '2027-01-17' };
  assert.deepEqual(await motivos('2027-01-19', [{ placeId: 'caixa', emCartaz }]), ['fora de cartaz']);
  assert.equal(cliente.uso.detalhes, antes); // não gastou consulta
  assert.equal((await pedir('2027-01-17', [{ placeId: 'caixa', emCartaz }])).roteiro.etapas.length, 1);
});

test('avisa quando só há a grade semanal', async () => {
  const { cliente } = googleFalso([caixa]);
  const r = await montarRoteiroComGoogle({ cliente, agora, data: '2027-01-01', hotel, lugares: [{ placeId: 'caixa' }] });
  assert.match(r.avisos[0], /feriado/);
});

test('busca devolve sugestões e limita ao país', async () => {
  let corpo;
  const cliente = criarClienteGoogle({ chave: 'x', fetch: async (_, init) => {
    corpo = JSON.parse(init.body);
    return new Response(JSON.stringify({ suggestions: [{ placePrediction: {
      placeId: 'abc', text: { text: 'Caixa Cultural, Recife' },
      structuredFormat: { mainText: { text: 'Caixa Cultural' }, secondaryText: { text: 'Recife - PE' } },
    } }] }));
  } });
  assert.deepEqual(await cliente.buscarLugares('caixa'), [{ placeId: 'abc', nome: 'Caixa Cultural', endereco: 'Recife - PE' }]);
  assert.deepEqual(corpo.includedRegionCodes, ['br']);
  assert.deepEqual(await cliente.buscarLugares('  '), []);
  assert.equal(cliente.uso.buscas, 1);
});

test('erros do Google e falta de chave são claros e não vazam a chave', async () => {
  assert.throws(() => criarClienteGoogle({}), /GOOGLE_API_KEY/);
  const { cliente } = googleFalso([]);
  await assert.rejects(cliente.detalhes('nada'), (e) => /404.*Not found/.test(e.message) && !e.message.includes('segredo'));
});

test('tracado pede só a linha dos trechos, em uma chamada', async () => {
  let campos;
  const cliente = criarClienteGoogle({ chave: 'x', fetch: async (_, init) => {
    campos = init.headers['X-Goog-FieldMask'];
    return new Response(JSON.stringify({ routes: [{ legs: [{ polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@' } }] }] }));
  } });
  const [linha] = await cliente.tracado([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]);
  assert.equal(campos, 'routes.legs.polyline.encodedPolyline');
  assert.equal(cliente.uso.rotas, 1);
  // Exemplo da documentação do formato
  assert.deepEqual(decodificarLinha(linha), [
    { lat: 38.5, lng: -120.2 }, { lat: 40.7, lng: -120.95 }, { lat: 43.252, lng: -126.453 },
  ]);
});
