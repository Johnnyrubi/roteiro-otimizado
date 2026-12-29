import test from 'node:test';
import assert from 'node:assert/strict';
import { criarServico, LIMITES } from '../supabase/functions/google/servico.js';
import { criarConta } from '../publico/conta.js';

function montar(extra = {}) {
  const feitas = [];
  const google = {
    buscarLugares: async (t) => { feitas.push(t); return [{ nome: t }]; },
    listar: async (t, o) => { feitas.push([t, o.dentro]); return { lugares: [{ id: 'a' }], proxima: o.pagina ?? 'tk' }; },
    detalhes: async (id) => { feitas.push(id); return { id }; },
    completo: async (id) => ({ id, reviews: [] }),
    foto: async (nome) => ({ url: `https://foto/${nome.length}` }),
    tracado: async (p) => { feitas.push(p.length); return ['x']; },
  };
  const servico = criarServico({
    google, chaveDoMapa: 'mapa', registrar() {},
    usuarioDe: async (t) => (t === 'bom' ? 'u1' : null), consumir: async () => 'ok', ...extra,
  });
  const pedir = (c, { token = 'bom', origem = 'https://johnnyrubi.github.io', metodo = 'GET' } = {}) =>
    servico(new Request(`https://x.supabase.co/functions/v1/google/${c}`, {
      method: metodo, headers: { origin: origem, ...(token && { authorization: `Bearer ${token}` }) },
    }));
  return { pedir, feitas };
}

test('servidor: sem login ou com login inválido não consulta o Google', async () => {
  const { pedir, feitas } = montar();
  for (const token of ['', 'ruim']) {
    for (const c of ['estado', 'buscar?q=praia']) assert.equal((await pedir(c, { token })).status, 401);
  }
  assert.deepEqual(feitas, []);
});

test('servidor: cada abertura reserva um mapa e a chave só sai com a reserva', async () => {
  const reservas = [];
  const { pedir } = montar({ consumir: async (_, tipo) => { reservas.push(tipo); return reservas.length > 1 ? 'mes' : 'ok'; } });
  assert.deepEqual(await (await pedir('estado')).json(), { google: true, chaveDoMapa: 'mapa' });
  const negado = await pedir('estado');
  assert.equal(negado.status, 429);
  assert.doesNotMatch(await negado.text(), /chaveDoMapa/);
  assert.deepEqual(reservas, ['mapas', 'mapas']);
});

test('servidor: reserva a consulta com o limite certo antes de chamar o Google', async () => {
  const reservas = [];
  const { pedir, feitas } = montar({ consumir: async (...a) => { reservas.push(a); return 'ok'; } });
  assert.deepEqual(await (await pedir('buscar?q=praia')).json(), [{ nome: 'praia' }]);
  await pedir('listar?q=padarias&dentro=1&area=-8.1,-34.9,-8,-34.8');
  await pedir('detalhes?id=ChIJabcdefghij');
  await pedir('tracado?pontos=-8,-34;-8.1,-34.9');
  assert.deepEqual(reservas, [['u1', 'buscas', LIMITES.buscas], ['u1', 'listas', LIMITES.listas], ['u1', 'detalhes', LIMITES.detalhes], ['u1', 'rotas', LIMITES.rotas]]);
  assert.deepEqual(feitas, ['praia', ['padarias', true], 'ChIJabcdefghij', 2]);
});

test('servidor: limite atingido, falha no controle ou pedido inválido não gastam o Google', async () => {
  for (const [consumir, status] of [
    [async () => 'pessoa', 429], [async () => 'dia', 429], [async () => 'mes', 429], [async () => null, 502],
    [async () => { throw new Error('banco'); }, 502],
  ]) {
    const { pedir, feitas } = montar({ consumir });
    assert.equal((await pedir('buscar?q=praia')).status, status);
    assert.deepEqual(feitas, []);
  }
  const { pedir, feitas } = montar();
  for (const c of ['listar?q=padarias', 'listar?area=0,0,1,1', 'detalhes?id=../x', 'tracado?pontos=1,2', 'tracado?pontos=,;,', 'tracado?pontos=99,1;1,1']) {
    assert.equal((await pedir(c)).status, 400, c);
  }
  assert.equal((await pedir('outra')).status, 404);
  assert.deepEqual(feitas, []);
});

test('servidor: só o site do app recebe permissão de leitura e o erro não expõe detalhes', async () => {
  const { pedir } = montar({ consumir: async () => { throw new Error('segredo'); } });
  assert.equal((await pedir('estado', { metodo: 'OPTIONS', token: '' })).headers.get('access-control-allow-origin'), 'https://johnnyrubi.github.io');
  assert.equal((await pedir('estado', { origem: 'https://outro.com' })).headers.get('access-control-allow-origin'), null);
  assert.doesNotMatch(await (await pedir('buscar?q=a')).text(), /segredo/);
});

test('conta: entra sem cadastro, reaproveita, renova uma vez e recria se a entrada sumiu', async () => {
  const dados = new Map();
  const guarda = { getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, v), removeItem: (k) => dados.delete(k) };
  let hora = 0;
  let renova = true;
  let n = 0;
  const chamadas = [];
  const conta = criarConta({ url: 'https://x', chavePublica: 'p' }, {
    guarda, agora: () => hora,
    fetch: async (url, o) => {
      const caminho = url.replace('https://x/', '').split('?')[0];
      chamadas.push(caminho);
      if (caminho.startsWith('functions')) return Response.json({ acesso: o.headers.Authorization });
      if (caminho.endsWith('token') && !renova) return Response.json({}, { status: 400 });
      return Response.json({ access_token: `a${++n}`, refresh_token: 'r', expires_in: 3600 });
    },
  });
  const quantas = (fim) => chamadas.filter((c) => c.endsWith(fim)).length;
  assert.equal(conta.entrou(), false);
  await conta.entrar();
  assert.equal(conta.entrou(), true);
  assert.deepEqual(await conta.pedir('estado'), { acesso: 'Bearer a1' });
  assert.equal(quantas('signup'), 1);
  hora = 3_590_000;
  await Promise.all([conta.pedir('estado'), conta.pedir('estado')]);
  assert.equal(quantas('token'), 1);
  hora = 9_000_000;
  renova = false;
  assert.deepEqual(await conta.pedir('estado'), { acesso: 'Bearer a3' });
  assert.equal(quantas('signup'), 2);
});

test('servidor: a lista traz a próxima página só para quem pede', async () => {
  const { pedir } = montar();
  const q = 'listar?q=cafeterias&area=-8.1,-34.9,-8,-34.8';
  assert.deepEqual(await (await pedir(q)).json(), [{ id: 'a' }]);
  assert.deepEqual(await (await pedir(`${q}&paginas=1&pagina=p2`)).json(), { lugares: [{ id: 'a' }], proxima: 'p2' });
  assert.equal((await pedir(`${q}&pagina=${'x'.repeat(4001)}`)).status, 400);
});

test('servidor: dados completos e fotos têm limite próprio, e a foto só aceita nomes do Google', async () => {
  const reservas = [];
  const { pedir } = montar({ consumir: async (_, tipo, limite) => { reservas.push([tipo, limite]); return 'ok'; } });
  assert.deepEqual(await (await pedir('completo?id=ChIJabcdefghij')).json(), { id: 'ChIJabcdefghij', reviews: [] });
  const nome = `places/ChIJabcdefghij/photos/${'A'.repeat(300)}`;
  assert.match((await (await pedir(`foto?nome=${nome}`)).json()).url, /^https:/);
  assert.deepEqual(reservas, [['completos', LIMITES.completos], ['fotos', LIMITES.fotos]]);
  for (const ruim of ['', 'places/x/photos/y', `${nome}/../../outro`, `${nome}?key=1`, 'https://outro.com/foto']) {
    assert.equal((await pedir(`foto?nome=${encodeURIComponent(ruim)}`)).status, 400, ruim);
  }
  assert.equal((await pedir('completo?id=../x')).status, 400);
  assert.equal(reservas.length, 2);
});
