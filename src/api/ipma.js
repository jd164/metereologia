/**
 * API Client para o IPMA (Instituto Português do Mar e da Atmosfera)
 * Fornece dados oficiais de previsão diária, tipos de tempo e estações de superfície em tempo real.
 */

const BASE_URL = 'https://api.ipma.pt/open-data';

// Cache em memória para evitar chamadas redundantes
let districtsCache = null;
let weatherTypesCache = null;
let surfaceStationsCache = null;
let surfaceStationsCacheTime = 0;
let observationsPromise = null;
let observationsTime = 0;
let warningsPromise = null;
let warningsTime = 0;
const aggregateCache = new Map();

const CACHE_TTL_MS = 10 * 60 * 1000;
const HOUR_MS = 3600 * 1000;
// Leituras de estação mais antigas do que isto não servem para validar a previsão
const MAX_OBS_AGE_MS = 2 * HOUR_MS;

// O IPMA usa -99 como código de "sem dados" nas observações
function cleanObs(value) {
  return value === null || value === undefined || value === -99 ? null : value;
}

// As horas das observações do IPMA vêm em UTC sem sufixo de fuso horário
function toUtcIso(time) {
  if (!time || /Z$|[+-]\d{2}:\d{2}$/.test(time)) return time;
  return `${time}Z`;
}

function fetchAggregate(globalIdLocal) {
  const cached = aggregateCache.get(globalIdLocal);
  if (cached && Date.now() - cached.time < CACHE_TTL_MS) return cached.promise;

  const promise = fetch(`https://api.ipma.pt/public-data/forecast/aggregate/${globalIdLocal}.json`)
    .then(res => {
      if (!res.ok) throw new Error(`IPMA aggregate error: ${res.status}`);
      return res.json();
    });
  aggregateCache.set(globalIdLocal, { promise, time: Date.now() });
  promise.catch(() => aggregateCache.delete(globalIdLocal));
  return promise;
}

function fetchObservations() {
  if (!observationsPromise || Date.now() - observationsTime > CACHE_TTL_MS) {
    observationsTime = Date.now();
    observationsPromise = fetch(`${BASE_URL}/observation/meteorology/stations/observations.json`)
      .then(res => {
        if (!res.ok) throw new Error(`IPMA observations error: ${res.status}`);
        return res.json();
      });
    observationsPromise.catch(() => { observationsPromise = null; });
  }
  return observationsPromise;
}

function fetchWarnings() {
  if (!warningsPromise || Date.now() - warningsTime > CACHE_TTL_MS) {
    warningsTime = Date.now();
    warningsPromise = fetch(`${BASE_URL}/forecast/warnings/warnings_www.json`)
      .then(res => {
        if (!res.ok) throw new Error(`IPMA warnings error: ${res.status}`);
        return res.json();
      });
    warningsPromise.catch(() => { warningsPromise = null; });
  }
  return warningsPromise;
}

/**
 * Obtém a lista de distritos e concelhos com coordenadas e globalIdLocal (cobertura total de 400+ locais)
 */
export async function getIpmaLocations() {
  if (districtsCache) return districtsCache;
  try {
    const res = await fetch('https://api.ipma.pt/public-data/forecast/locations.json');
    if (res.ok) {
      const json = await res.json();
      districtsCache = json.map(item => ({
        globalIdLocal: item.globalIdLocal,
        name: item.local || item.name,
        latitude: parseFloat(item.latitude),
        longitude: parseFloat(item.longitude),
        idDistrict: item.idDistrito,
        idConcelho: item.idConcelho,
        idAreaAviso: item.idAreaAviso,
        isIpma: true,
        country: 'Portugal'
      }));
      return districtsCache;
    }
  } catch (e) {
    console.warn('Erro ao carregar locais completos do IPMA, a tentar fallback:', e);
  }

  try {
    const res = await fetch(`${BASE_URL}/distrits-islands.json`);
    if (!res.ok) throw new Error(`IPMA districts error: ${res.status}`);
    const json = await res.json();
    districtsCache = json.data.map(item => ({
      globalIdLocal: item.globalIdLocal,
      name: item.local,
      latitude: parseFloat(item.latitude),
      longitude: parseFloat(item.longitude),
      idDistrict: item.idDistrito,
      idAreaAviso: item.idAreaAviso,
      isIpma: true,
      country: 'Portugal'
    }));
    return districtsCache;
  } catch (err) {
    console.warn('Erro ao carregar locais do IPMA:', err);
    return [];
  }
}

/**
 * Obtém o dicionário de tipos de tempo do IPMA (id -> descrição PT e ícone)
 */
export async function getIpmaWeatherTypes() {
  if (weatherTypesCache) return weatherTypesCache;
  try {
    const res = await fetch(`${BASE_URL}/weather-type-classe.json`);
    if (!res.ok) throw new Error(`IPMA weather types error: ${res.status}`);
    const json = await res.json();
    weatherTypesCache = {};
    json.data.forEach(item => {
      weatherTypesCache[item.idWeatherType] = {
        descPT: item.descWeatherTypePT,
        descEN: item.descWeatherTypeEN
      };
    });
    return weatherTypesCache;
  } catch (err) {
    console.warn('Erro ao carregar tipos de tempo do IPMA:', err);
    return {};
  }
}

/**
 * Obtém a previsão diária oficial do IPMA a 10 dias para um globalIdLocal
 * Suporta os mais de 400 concelhos via endpoint agregado e capitais via fallback
 */
export async function getIpmaDailyForecast(globalIdLocal) {
  if (!globalIdLocal) return null;
  // 1. Tentar primeiro o endpoint agregado público que cobre todos os 423 concelhos
  try {
    const json = await fetchAggregate(globalIdLocal);
    const dailyItems = json
      .filter(item => item.idPeriodo === 24)
      .map(item => ({
        forecastDate: item.dataPrev.split('T')[0],
        tMin: item.tMin,
        tMax: item.tMax,
        precipitaProb: (item.probabilidadePrecipita !== undefined && parseFloat(item.probabilidadePrecipita) >= 0)
          ? item.probabilidadePrecipita
          : null,
        idWeatherType: item.idTipoTempo,
        iUv: item.iUv,
        predWindDir: item.ddVento
      }));
    if (dailyItems.length > 0) {
      return dailyItems;
    }
  } catch (err) {
    console.warn(`Tentativa de previsão agregada diária falhou para ${globalIdLocal}:`, err);
  }

  // 2. Fallback para o endpoint de capitais de distrito
  try {
    const res = await fetch(`${BASE_URL}/forecast/meteorology/cities/daily/${globalIdLocal}.json`);
    if (!res.ok) return null;
    const json = await res.json();
    return json.data || [];
  } catch (err) {
    console.warn(`Erro ao carregar previsão do IPMA para ${globalIdLocal}:`, err);
    return null;
  }
}

/**
 * Obtém a previsão horária oficial do IPMA (modelo AROME / NWP com resolução horária) para um globalIdLocal
 * Fornece a previsão hora a hora oficial exata usada no site oficial www.ipma.pt
 */
export async function getIpmaHourlyForecast(globalIdLocal) {
  if (!globalIdLocal) return [];
  try {
    const json = await fetchAggregate(globalIdLocal);

    // idPeriodo 1 = horário (~72h); idPeriodo 3 = tri-horário, usado a partir do fim da série horária.
    // dataPrev vem em UTC sem sufixo (as mesmas horas no Continente, Madeira e Açores).
    const toPoint = (item) => {
      const rawProb = parseFloat(item.probabilidadePrecipita);
      return {
        timeMs: Date.parse(toUtcIso(item.dataPrev)),
        temperature: parseFloat(item.tMed),
        humidity: item.hR ? parseFloat(item.hR) : null,
        windSpeed: item.ffVento ? parseFloat(item.ffVento) : null,
        windDirection: item.ddVento,
        weatherCode: item.idTipoTempo,
        prob: !isNaN(rawProb) && rawProb >= 0 ? Math.round(rawProb) : null
      };
    };

    const hourlyPoints = json
      .filter(item => item.idPeriodo === 1 && item.tMed !== undefined)
      .map(toPoint)
      .filter(p => !isNaN(p.timeMs) && !isNaN(p.temperature));
    const lastHourlyMs = hourlyPoints.length ? Math.max(...hourlyPoints.map(p => p.timeMs)) : -Infinity;
    const triHourlyPoints = json
      .filter(item => item.idPeriodo === 3 && item.tMed !== undefined)
      .map(toPoint)
      .filter(p => !isNaN(p.timeMs) && !isNaN(p.temperature) && p.timeMs > lastHourlyMs);

    const points = [...hourlyPoints, ...triHourlyPoints].sort((a, b) => a.timeMs - b.timeMs);
    if (points.length === 0) return [];

    // No IPMA a probabilidade de precipitação é calculada em blocos tri-horários
    // (00h, 03h, ..., 21h); as horas intermédias chegam com "-99.0". O valor de cada
    // bloco refere-se às 3 horas que terminam nessa hora (ex.: o das 12h cobre 10h,
    // 11h e 12h), tal como na app e no site do IPMA.
    const validProbs = points.filter(p => p.prob !== null);
    const blockProbAt = (timeMs) => {
      const block = validProbs.find(vp => vp.timeMs >= timeMs && vp.timeMs - timeMs < 3 * HOUR_MS);
      return block ? block.prob : null;
    };

    const series = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      series.push({
        time: new Date(p.timeMs).toISOString(),
        temperature: p.temperature,
        humidity: p.humidity,
        windSpeed: p.windSpeed,
        windDirection: p.windDirection,
        weatherCode: p.weatherCode,
        precipitationProbability: p.prob ?? blockProbAt(p.timeMs),
        isInterpolated: false
      });

      // Preencher as horas em falta dentro dos blocos tri-horários por interpolação linear
      const next = points[i + 1];
      if (!next || next.timeMs - p.timeMs > 3 * HOUR_MS) continue;
      for (let t = p.timeMs + HOUR_MS; t < next.timeMs; t += HOUR_MS) {
        const f = (t - p.timeMs) / (next.timeMs - p.timeMs);
        const nearest = f < 0.5 ? p : next;
        const lerp = (a, b) => (a === null || b === null ? null : Math.round((a + (b - a) * f) * 10) / 10);
        series.push({
          time: new Date(t).toISOString(),
          temperature: lerp(p.temperature, next.temperature),
          humidity: lerp(p.humidity, next.humidity),
          windSpeed: lerp(p.windSpeed, next.windSpeed),
          windDirection: nearest.windDirection,
          weatherCode: nearest.weatherCode,
          precipitationProbability: blockProbAt(t),
          isInterpolated: true
        });
      }
    }
    return series;
  } catch (err) {
    console.warn(`Erro ao carregar previsão horária agregada do IPMA para ${globalIdLocal}:`, err);
    return [];
  }
}

/**
 * Obtém as observações em tempo real das 500+ estações de superfície do IPMA
 */
export async function getIpmaSurfaceObservations() {
  const now = Date.now();
  // Cache por 10 minutos
  if (surfaceStationsCache && now - surfaceStationsCacheTime < 10 * 60 * 1000) {
    return surfaceStationsCache;
  }

  try {
    const res = await fetch(`${BASE_URL}/observation/meteorology/stations/obs-surface.geojson`);
    if (!res.ok) throw new Error(`IPMA surface error: ${res.status}`);
    const json = await res.json();
    
    // Deduplicar estações pelo idEstacao, mantendo sempre o registo mais recente (última hora reportada)
    const stationMap = new Map();
    for (const f of json.features) {
      const p = f.properties;
      if (!p || p.temperatura === null || p.temperatura === -99) continue;

      const existing = stationMap.get(p.idEstacao);
      if (!existing || new Date(p.time) > new Date(existing.time)) {
        stationMap.set(p.idEstacao, {
          id: p.idEstacao,
          name: p.localEstacao,
          latitude: f.geometry.coordinates[1],
          longitude: f.geometry.coordinates[0],
          temperature: p.temperatura,
          humidity: cleanObs(p.humidade),
          windSpeed: cleanObs(p.intensidadeVentoKM),
          windDirection: /^[A-Z]{1,3}$/.test(p.descDirVento) ? p.descDirVento : null,
          pressure: cleanObs(p.pressao),
          precipitation: cleanObs(p.precAcumulada),
          time: toUtcIso(p.time)
        });
      }
    }

    surfaceStationsCache = Array.from(stationMap.values());
    surfaceStationsCacheTime = now;
    return surfaceStationsCache;
  } catch (err) {
    console.warn('Erro ao carregar observações do IPMA:', err);
    return [];
  }
}

/**
 * Fórmula de Haversine para calcular distância em km entre dois pontos geográficos
 */
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Raio da Terra em km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Encontra a estação de superfície do IPMA mais próxima das coordenadas indicadas,
 * dando prioridade às estações com leituras recentes
 */
export async function findNearestIpmaStation(lat, lon) {
  const stations = await getIpmaSurfaceObservations();
  if (!stations || stations.length === 0) return null;

  const isFresh = (s) => Date.now() - Date.parse(s.time) <= MAX_OBS_AGE_MS;
  const freshStations = stations.filter(isFresh);
  const candidates = freshStations.length > 0 ? freshStations : stations;

  let nearest = null;
  let minDistance = Infinity;

  for (const station of candidates) {
    const dist = calculateDistanceKm(lat, lon, station.latitude, station.longitude);
    if (dist < minDistance) {
      minDistance = dist;
      nearest = { ...station, distanceKm: Math.round(dist * 10) / 10 };
    }
  }

  // Enriquecer com a observação horária mais recente disponível em observations.json
  if (nearest?.id) {
    try {
      const hourly = await getIpmaHourlyStationReadings(nearest.id);
      if (hourly && hourly.length > 0) {
        const latest = hourly[hourly.length - 1];
        if (latest && latest.temperature !== null && latest.temperature !== -99) {
          if (!nearest.time || new Date(latest.time) >= new Date(nearest.time)) {
            nearest.temperature = latest.temperature;
            if (latest.humidity !== null) {
              nearest.humidity = latest.humidity;
            }
            if (latest.windSpeed !== null) {
              nearest.windSpeed = latest.windSpeed;
            }
            nearest.time = latest.time;
          }
        }
      }
    } catch (e) {
      console.warn('Erro ao verificar última leitura horária da estação:', e);
    }
    nearest.isStale = !isFresh(nearest);
  }

  return nearest;
}

/**
 * Obtém o histórico horário (hora a hora) das últimas 24 horas da estação do IPMA
 */
export async function getIpmaHourlyStationReadings(stationId) {
  if (!stationId) return [];
  try {
    const json = await fetchObservations();
    const timestamps = Object.keys(json).sort();
    
    return timestamps.map(ts => {
      const reading = json[ts]?.[stationId];
      if (!reading || reading.temperatura === null || reading.temperatura === -99) return null;
      return {
        time: toUtcIso(ts),
        temperature: reading.temperatura,
        humidity: cleanObs(reading.humidade),
        windSpeed: cleanObs(reading.intensidadeVentoKM),
        precipitation: cleanObs(reading.precAcumulada) || 0,
        radiation: cleanObs(reading.radiacao)
      };
    }).filter(Boolean);
  } catch (err) {
    console.warn(`Erro ao carregar leituras horárias da estação ${stationId}:`, err);
    return [];
  }
}

/**
 * Encontra o local oficial do IPMA mais próximo para obter sempre globalIdLocal em Portugal
 */
export async function getNearestIpmaLocation(lat, lon) {
  const locations = await getIpmaLocations();
  if (!locations || locations.length === 0) return null;

  let nearest = null;
  let minDist = Infinity;

  for (const loc of locations) {
    const d = calculateDistanceKm(lat, lon, loc.latitude, loc.longitude);
    if (d < minDist) {
      minDist = d;
      nearest = loc;
    }
  }

  // Se estiver a menos de 70 km de um concelho do IPMA, associar
  return minDist < 70 ? nearest : null;
}

const WARNING_LEVEL_RANK = { yellow: 1, orange: 2, red: 3 };

/**
 * Obtém os avisos meteorológicos do IPMA (amarelo, laranja e vermelho, até 3 dias)
 * em vigor ou previstos para a área de aviso (distrito ou ilha) do local.
 * Devolve null se os avisos não puderem ser obtidos.
 */
export async function getIpmaWarnings(globalIdLocal, lat, lon) {
  try {
    const locations = await getIpmaLocations();
    const location = locations.find(l => l.globalIdLocal === globalIdLocal)
      ?? await getNearestIpmaLocation(lat, lon);
    const areaId = location?.idAreaAviso;
    if (!areaId) return null;

    const json = await fetchWarnings();
    const now = Date.now();
    const warnings = json
      .filter(w => w.idAreaAviso === areaId && WARNING_LEVEL_RANK[w.awarenessLevelID])
      .map(w => ({
        type: w.awarenessTypeName,
        level: w.awarenessLevelID,
        levelRank: WARNING_LEVEL_RANK[w.awarenessLevelID],
        // As horas dos avisos vêm em UTC sem sufixo, tal como indicado no site do IPMA
        start: toUtcIso(w.startTime),
        end: toUtcIso(w.endTime),
        text: (w.text || '').trim()
      }))
      .filter(w => Date.parse(w.end) > now)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

    return { areaId, warnings };
  } catch (err) {
    console.warn('Erro ao carregar avisos meteorológicos do IPMA:', err);
    return null;
  }
}

