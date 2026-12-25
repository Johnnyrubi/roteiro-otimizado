import { parseArgs } from 'node:util';
import { criarClienteGoogle, montarRoteiroComGoogle } from '../src/index.js';

try { process.loadEnvFile(); } catch { /* sem .env: usa as variáveis do ambiente */ }

const { values: op, positionals: nomes } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: 'string' },
    cidade: { type: 'string', default: '' },
    hotel: { type: 'string' },
    saida: { type: 'string' },
    routes: { type: 'boolean', default: false },
  },
});
if (!op.data || !op.hotel || nomes.length === 0) {
  console.error('Uso: npm run google -- --data AAAA-MM-DD --cidade Recife --hotel "Nome" "Lugar 1" "Lugar 2" [--saida 09:00] [--routes]');
  process.exit(1);
}

const reais = (v) => `R$ ${v.toFixed(2).replace('.', ',')}`;

try {
  const cliente = criarClienteGoogle({ chave: process.env.GOOGLE_API_KEY });
  const escolher = async (nome) => {
    const [primeiro] = await cliente.buscarLugares([nome, op.cidade].filter(Boolean).join(', '));
    if (!primeiro) throw new Error(`Não encontrei "${nome}".`);
    console.log(`${nome} -> ${primeiro.nome}, ${primeiro.endereco}`);
    return { placeId: primeiro.placeId };
  };
  const hotel = await escolher(op.hotel);
  const lugares = [];
  for (const nome of nomes) lugares.push(await escolher(nome));

  const r = await montarRoteiroComGoogle({
    cliente, hotel, lugares, data: op.data, usarRoutes: op.routes, ...(op.saida && { saida: op.saida }),
  });

  console.log(`\nRoteiro de ${r.data} (tempos ${r.tempos ?? '-'}, preços estimados)`);
  if (r.roteiro?.etapas.length) {
    console.log(`${r.roteiro.saidaDoHotel}  Saída do hotel`);
    for (const e of r.roteiro.etapas) {
      console.log(`${e.entrada}  ${e.nome} até ${e.saida} (corrida ${reais(e.corrida.preco)})`);
    }
    console.log(`${r.roteiro.voltaAoHotel}  Volta ao hotel (corrida ${reais(r.roteiro.corridaDeVolta.preco)})`);
    console.log(`Corridas: ${reais(r.roteiro.precoTotal)}`);
  }
  for (const f of r.foraDoRoteiro) console.log(`Fora: ${f.nome} (${f.motivo})`);
  for (const a of r.avisos) console.log(`Aviso: ${a}`);
  console.log('Consultas:', cliente.uso, '| Dados de lugares: Google Maps');
} catch (erro) {
  console.error(erro.message);
  process.exit(1);
}
