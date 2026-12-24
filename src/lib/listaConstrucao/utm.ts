/** UTM → latitude/longitude (elipsoide GRS80/SIRGAS 2000, equivalente ao WGS84 para este uso). */
export function utmParaLatLon(leste: number, norte: number, fuso: number, hemisferio: 'N' | 'S'): { latitude: number; longitude: number } {
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const x = leste - 500000;
  const y = hemisferio === 'S' ? norte - 10000000 : norte;
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const phi1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const sen = Math.sin(phi1), cos = Math.cos(phi1), tan = Math.tan(phi1);
  const N1 = a / Math.sqrt(1 - e2 * sen ** 2);
  const T1 = tan ** 2, C1 = ep2 * cos ** 2;
  const R1 = (a * (1 - e2)) / (1 - e2 * sen ** 2) ** 1.5;
  const D = x / (N1 * k0);
  const lat = phi1 - (N1 * tan / R1) * (D ** 2 / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6 / 720);
  const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5 / 120) / cos;
  const meridiano = ((fuso - 1) * 6 - 180 + 3) * Math.PI / 180;
  return { latitude: (lat * 180) / Math.PI, longitude: ((meridiano + lon) * 180) / Math.PI };
}

/** Fusos UTM que cobrem o Brasil (18 a 25, hemisfério sul na maior parte). */
export const FUSOS_BRASIL = ['18S', '19S', '20S', '21S', '22S', '23S', '24S', '25S', '18N', '19N', '20N', '21N', '22N'] as const;

/** Ponto dentro do território brasileiro (conferência de fuso errado). */
export const noBrasil = (lat: number, lon: number) => lat >= -34 && lat <= 5.5 && lon >= -74.5 && lon <= -28.5;
