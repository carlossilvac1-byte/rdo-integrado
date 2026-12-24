// Falha se o build contiver uma chave secreta do Supabase.
// Procura chaves reais (sb_secret_… ou JWT com role service_role),
// não a palavra "service_role", que aparece em comentários da biblioteca.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const raiz = process.argv[2] ?? 'dist';
const achados = [];

function arquivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? arquivos(p) : [p];
  });
}

function papelDoJwt(token) {
  try {
    const carga = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(carga, 'base64').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
}

for (const arq of arquivos(raiz)) {
  const texto = readFileSync(arq, 'utf8');
  if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(texto)) achados.push(`${arq}: chave sb_secret_`);
  for (const [jwt] of texto.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g)) {
    if (papelDoJwt(jwt) === 'service_role') achados.push(`${arq}: JWT service_role`);
  }
}

if (achados.length) {
  console.error('Chave secreta encontrada no build:\n' + achados.join('\n'));
  process.exit(1);
}
console.log('Nenhuma chave secreta no build.');
