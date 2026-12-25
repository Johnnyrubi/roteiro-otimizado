import { montarRoteiro } from '../src/index.js';
import { exemplo } from './dados.js';

const r = montarRoteiro(exemplo);
const reais = (v) => `R$ ${v.toFixed(2).replace('.', ',')}`;

console.log(`${r.saidaDoHotel}  Saída do hotel`);
for (const e of r.etapas) {
  const espera = e.esperaMinutos ? `, espera de ${e.esperaMinutos} min` : '';
  console.log(`${e.entrada}  ${e.id} até ${e.saida} (corrida ${reais(e.corrida.preco)}${espera})`);
}
console.log(`${r.voltaAoHotel}  Volta ao hotel (corrida ${reais(r.corridaDeVolta.preco)})`);
console.log(`\nCorridas: ${reais(r.precoTotal)} | Deslocamento: ${r.deslocamentoMinutos} min | Espera: ${r.esperaMinutos} min`);
if (r.naoCouberam.length) console.log(`Não couberam: ${r.naoCouberam.join(', ')}`);
