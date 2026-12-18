/**
 * Componente de Avisos Meteorológicos Oficiais do IPMA
 */

import { escapeHtml } from '../utils/formatters.js';

const AREA_NAMES = {
  AVR: 'Distrito de Aveiro',
  BJA: 'Distrito de Beja',
  BRG: 'Distrito de Braga',
  BGC: 'Distrito de Bragança',
  CBO: 'Distrito de Castelo Branco',
  CBR: 'Distrito de Coimbra',
  EVR: 'Distrito de Évora',
  FAR: 'Distrito de Faro',
  GDA: 'Distrito da Guarda',
  LRA: 'Distrito de Leiria',
  LSB: 'Distrito de Lisboa',
  PTG: 'Distrito de Portalegre',
  PTO: 'Distrito do Porto',
  STM: 'Distrito de Santarém',
  STB: 'Distrito de Setúbal',
  VCT: 'Distrito de Viana do Castelo',
  VRL: 'Distrito de Vila Real',
  VIS: 'Distrito de Viseu',
  MCN: 'Madeira - Costa Norte',
  MCS: 'Madeira - Costa Sul',
  MRM: 'Madeira - Regiões Montanhosas',
  MPS: 'Porto Santo',
  AOR: 'Açores - Grupo Oriental',
  ACE: 'Açores - Grupo Central',
  AOC: 'Açores - Grupo Ocidental'
};

const TYPE_ICONS = {
  'Precipitação': '🌧️',
  'Vento': '💨',
  'Agitação Marítima': '🌊',
  'Nevoeiro': '🌫️',
  'Neve': '❄️',
  'Trovoada': '⛈️',
  'Tempo Frio': '🥶',
  'Tempo Quente': '🌡️'
};

const LEVEL_LABELS = { yellow: 'Amarelo', orange: 'Laranja', red: 'Vermelho' };
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const DAY_MS = 24 * 3600 * 1000;

// Formata um instante UTC na hora local do sítio ("Hoje 18:00", "Amanhã 09:00", "Dom 21:00")
function formatWarningTime(utcIso, utcOffsetSeconds) {
  const offsetMs = utcOffsetSeconds * 1000;
  const local = new Date(Date.parse(utcIso) + offsetMs);
  const today = new Date(Date.now() + offsetMs);
  const dayDiff = Math.round(
    (Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) -
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / DAY_MS
  );
  const dayLabels = { '-1': 'Ontem', 0: 'Hoje', 1: 'Amanhã' };
  const day = dayLabels[dayDiff] ?? WEEKDAYS[local.getUTCDay()];
  return `${day} ${local.toISOString().slice(11, 16)}`;
}

function groupByType(warnings, now) {
  const groups = new Map();
  for (const w of warnings) {
    if (!groups.has(w.type)) groups.set(w.type, []);
    groups.get(w.type).push(w);
  }

  return Array.from(groups, ([type, periods]) => {
    const worst = periods.reduce((a, b) => (b.levelRank > a.levelRank ? b : a));
    const current = periods.find(p => Date.parse(p.start) <= now && Date.parse(p.end) > now) || null;
    return { type, periods, worst, current };
  }).sort((a, b) =>
    (!!b.current - !!a.current) ||
    (b.worst.levelRank - a.worst.levelRank) ||
    (Date.parse(a.periods[0].start) - Date.parse(b.periods[0].start))
  );
}

function renderDetails(text) {
  if (!text) return '';
  const [description, impacts] = text.split(/\s*Impactos?:\s*/i);
  return `
    <details class="alert-details">
      <summary>O que esperar</summary>
      ${description ? `<p>${escapeHtml(description)}</p>` : ''}
      ${impacts ? `<p><strong>Impactos:</strong> ${escapeHtml(impacts)}</p>` : ''}
    </details>
  `;
}

function renderGroup(group, utcOffsetSeconds) {
  const { type, periods, worst, current } = group;
  const time = (iso) => formatWarningTime(iso, utcOffsetSeconds);
  const status = current
    ? `Em vigor: aviso ${LEVEL_LABELS[current.level].toLowerCase()} até ${time(current.end)}`
    : `A partir de ${time(periods[0].start)}`;

  const periodRows = periods.map(p => `
    <li class="alert-period ${p === current ? 'is-current' : ''}">
      <span class="alert-dot level-${p.level}"></span>
      <span class="alert-period-level">${LEVEL_LABELS[p.level]}</span>
      <span class="alert-period-time">${time(p.start)} → ${time(p.end)}</span>
    </li>
  `).join('');

  return `
    <article class="alert-card level-${worst.level}">
      <div class="alert-card-head">
        <span class="alert-type-icon">${TYPE_ICONS[type] || '⚠️'}</span>
        <div class="alert-card-title">
          <strong>${escapeHtml(type)}</strong>
          <span class="alert-status">${status}</span>
        </div>
        <span class="alert-level-badge level-${worst.level}">${LEVEL_LABELS[worst.level]}</span>
      </div>
      <ul class="alert-periods">${periodRows}</ul>
      ${renderDetails(worst.text)}
    </article>
  `;
}

export function renderWeatherAlerts(container, { alerts, utcOffsetSeconds = 0 }) {
  if (!alerts) {
    container.innerHTML = '';
    container.classList.add('hidden');
    return;
  }

  container.classList.remove('hidden');
  const areaName = AREA_NAMES[alerts.areaId] || alerts.areaId;
  const ipmaLink = `https://www.ipma.pt/pt/otempo/prev-sam/?p=${encodeURIComponent(alerts.areaId)}`;

  if (alerts.warnings.length === 0) {
    container.innerHTML = `
      <div class="alerts-none">
        <span class="alert-dot level-green"></span>
        <span>Sem avisos meteorológicos do IPMA para <strong>${escapeHtml(areaName)}</strong> nos próximos 3 dias.</span>
        <a class="alerts-source-link" href="${ipmaLink}" target="_blank" rel="noopener">Ver no IPMA ↗</a>
      </div>
    `;
    return;
  }

  const groups = groupByType(alerts.warnings, Date.now());
  const worstLevel = groups.reduce((a, b) => (b.worst.levelRank > a.worst.levelRank ? b : a)).worst.level;

  container.innerHTML = `
    <section class="section-container alerts-section level-${worstLevel}">
      <div class="alerts-header">
        <div class="alerts-title-block">
          <span class="alerts-title-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/>
              <line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
          </span>
          <div>
            <h3 class="section-title">Avisos Meteorológicos</h3>
            <p class="section-subtitle">IPMA • ${escapeHtml(areaName)} • próximos 3 dias (hora local)</p>
          </div>
        </div>
        <a class="alerts-source-link" href="${ipmaLink}" target="_blank" rel="noopener">Ver no IPMA ↗</a>
      </div>
      <div class="alerts-grid">
        ${groups.map(g => renderGroup(g, utcOffsetSeconds)).join('')}
      </div>
    </section>
  `;
}
