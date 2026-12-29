import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { criarClienteGoogle, fotoValida, MAX_LUGARES } from './src/index.js';
import { lerPedidoDeLista } from './src/google/area.js';

try { process.loadEnvFile(); } catch { /* sem .env */ }

const porta = Number(process.env.PORT ?? 3000);
const raiz = import.meta.dirname ?? process.cwd();
const google = process.env.GOOGLE_API_KEY ? criarClienteGoogle({ chave: process.env.GOOGLE_API_KEY }) : null;
const enderecos = [`localhost:${porta}`, `127.0.0.1:${porta}`];
// No GitHub Codespaces, a tela abre em um endereço próprio, privado por padrão.
const { CODESPACE_NAME: codespace, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: dominio } = process.env;
if (codespace && dominio) enderecos.push(`${codespace}-${porta}.${dominio}`);
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const servidor = createServer(async (req, res) => {
  const json = (status, dados) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(dados));
  };
  try {
    const url = new URL(req.url, `http://localhost:${porta}`);
    if (req.method !== 'GET') return json(405, { erro: 'Método não permitido.' });

    if (url.pathname.startsWith('/api/')) {
      // Impede que outros sites abertos no navegador gastem a sua cota.
      const local = enderecos.includes(req.headers.host);
      if (!local || req.headers['sec-fetch-site'] === 'cross-site') return json(403, { erro: 'Acesso negado.' });
      if (url.pathname === '/api/estado') return json(200, { google: Boolean(google), chaveDoMapa: google ? process.env.GOOGLE_MAPS_BROWSER_KEY || null : null });
      if (!google) return json(503, { erro: 'Falta GOOGLE_API_KEY no servidor.' });
      if (url.pathname === '/api/buscar') {
        const texto = (url.searchParams.get('q') ?? '').slice(0, 120);
        return json(200, await google.buscarLugares(texto));
      }
      if (url.pathname === '/api/listar') {
        const pedido = lerPedidoDeLista(url.searchParams);
        if (!pedido) return json(400, { erro: 'Busca inválida.' });
        return json(200, await google.listar(pedido.texto, pedido));
      }
      if (url.pathname === '/api/detalhes' || url.pathname === '/api/completo') {
        const id = url.searchParams.get('id') ?? '';
        if (!/^[\w-]{10,400}$/.test(id)) return json(400, { erro: 'Lugar inválido.' });
        return json(200, await google[url.pathname.slice(5)](id));
      }
      if (url.pathname === '/api/foto') {
        const nome = url.searchParams.get('nome');
        if (!fotoValida(nome)) return json(400, { erro: 'Foto inválida.' });
        return json(200, await google.foto(nome));
      }
      if (url.pathname === '/api/tracado') {
        const pontos = (url.searchParams.get('pontos') ?? '').split(';').map((p) => {
          const [lat, lng, sobra] = p.split(',').map(Number);
          return { lat, lng, valido: sobra === undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 };
        });
        if (pontos.length < 2 || pontos.length > MAX_LUGARES + 2 || !pontos.every((p) => p.valido)) {
          return json(400, { erro: 'Pontos inválidos.' });
        }
        return json(200, await google.tracado(pontos));
      }
      return json(404, { erro: 'Não encontrado.' });
    }

    const pedido = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    const pasta = pedido.startsWith('/src/') ? join(raiz, 'src') : join(raiz, 'publico');
    const arquivo = resolve(pasta, `.${pedido.replace(/^\/src(?=\/)/, '')}`);
    const tipo = TIPOS[extname(arquivo)];
    if (!arquivo.startsWith(pasta + sep) || !tipo) return json(404, { erro: 'Não encontrado.' });
    const conteudo = await readFile(arquivo);
    res.writeHead(200, { 'Content-Type': `${tipo}; charset=utf-8`, 'Cache-Control': 'no-cache' });
    res.end(conteudo);
  } catch (erro) {
    if (erro.code === 'ENOENT') return json(404, { erro: 'Não encontrado.' });
    console.error(erro.message);
    json(502, { erro: 'Não foi possível consultar os dados agora.' });
  }
});

servidor.listen(porta, '127.0.0.1', () => {
  console.log(`Tela em http://localhost:${porta} (${google ? 'Google Maps' : 'dados de exemplo'})`);
});
