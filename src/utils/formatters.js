/**
 * Formatadores de datas, horas, temperaturas e valores meteorológicos em Português
 */

// Datas sem hora ("YYYY-MM-DD") são interpretadas pelo JS como UTC; forçar hora local
function parseDate(isoString) {
  return /^\d{4}-\d{2}-\d{2}$/.test(isoString) ? new Date(`${isoString}T00:00`) : new Date(isoString);
}

/**
 * Converte um instante UTC na chave "YYYY-MM-DDTHH" da hora local do sítio
 * (o mesmo formato das horas devolvidas pela Open-Meteo com timezone=auto)
 */
export function toLocalHourKey(utcIso, utcOffsetSeconds = 0) {
  const ms = Date.parse(utcIso);
  if (isNaN(ms)) return null;
  return new Date(ms + utcOffsetSeconds * 1000).toISOString().slice(0, 13);
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTime(isoString) {
  if (!isoString) return '--:--';
  const date = parseDate(isoString);
  return date.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

export function formatDayOfWeek(isoString, short = false) {
  if (!isoString) return '';
  const date = parseDate(isoString);
  const today = new Date();
  
  if (date.toDateString() === today.toDateString()) {
    return 'Hoje';
  }
  
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  if (date.toDateString() === tomorrow.toDateString()) {
    return 'Amanhã';
  }

  return date.toLocaleDateString('pt-PT', {
    weekday: short ? 'short' : 'long'
  }).replace(/^\w/, c => c.toUpperCase());
}

export function formatDateShort(isoString) {
  if (!isoString) return '';
  const date = parseDate(isoString);
  return date.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
}

export function formatProb(prob) {
  if (prob === null || prob === undefined || isNaN(prob)) return 'N/D';
  return `${prob}%`;
}

export function formatTemp(temp) {
  if (temp === null || temp === undefined || isNaN(temp)) return '--';
  return Math.round(temp);
}

export function formatWind(speedKmH, dir = '') {
  if (speedKmH === null || speedKmH === undefined) return '-- km/h';
  const s = Math.round(speedKmH);
  return dir ? `${s} km/h ${dir}` : `${s} km/h`;
}
