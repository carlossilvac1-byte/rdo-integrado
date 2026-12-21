/** Interpreta linhas coladas de planilha: "número;tipo;latitude;longitude" (tab, ; ou ,). */
export interface TorreImportada { numero: string; tipo: string | null; latitude: number | null; longitude: number | null }
export interface ResultadoImportacao { torres: TorreImportada[]; erros: string[] }

const num = (s: string | undefined) => {
  if (!s?.trim()) return null;
  const n = Number(s.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

export function interpretarTorres(texto: string, existentes: string[] = []): ResultadoImportacao {
  const torres: TorreImportada[] = [];
  const erros: string[] = [];
  const vistos = new Set(existentes.map((e) => e.toUpperCase()));
  const linhas = texto.split(/\r?\n/);
  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i]!;
    if (!linha.trim()) continue;
    const partes = linha.includes('\t') ? linha.split('\t') : linha.includes(';') ? linha.split(';') : [linha];
    const numero = partes[0]!.trim();
    if (/^(n(u|ú)mero|torre|estrutura)$/i.test(numero)) continue; // cabeçalho
    const lat = num(partes[2]);
    const lng = num(partes[3]);
    if (!numero) { erros.push(`linha ${i + 1}: número vazio`); continue; }
    if (vistos.has(numero.toUpperCase())) { erros.push(`linha ${i + 1}: ${numero} repetida`); continue; }
    if (Number.isNaN(lat) || Number.isNaN(lng) || (lat !== null && Math.abs(lat) > 90) || (lng !== null && Math.abs(lng) > 180)) {
      erros.push(`linha ${i + 1}: coordenada inválida`); continue;
    }
    vistos.add(numero.toUpperCase());
    torres.push({ numero, tipo: partes[1]?.trim() || null, latitude: lat, longitude: lng });
  }
  return { torres, erros };
}
