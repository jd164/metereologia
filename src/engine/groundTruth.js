/**
 * Ground Truth Engine - Validação e Ranking de Precisão com Estações Reais do IPMA
 */

// Gradiente térmico vertical da atmosfera padrão (°C por metro)
const LAPSE_RATE_C_PER_M = 0.0065;
// Abaixo desta diferença de altitude a correção é menor do que o erro do próprio sensor
const MIN_ELEVATION_DIFF_M = 50;

/**
 * Avalia o desempenho dos modelos em relação à estação real mais próxima
 * @param {Object} nearestStation - Objeto com dados em tempo real da estação do IPMA
 * @param {Object} currentConsensusHour - Dados do consenso e de cada modelo para a hora da medição
 * @param {Object} options - locationElevation: altitude (m) do local pesquisado
 */
export function evaluateModelAccuracy(nearestStation, currentConsensusHour, { locationElevation = null } = {}) {
  if (!nearestStation || !currentConsensusHour || nearestStation.temperature === undefined) {
    return null;
  }

  // Trazer a temperatura medida para a altitude do local, que é a altitude prevista pelos modelos
  const measuredTemp = nearestStation.temperature;
  let elevationDiff = null;
  let altitudeCorrection = 0;
  if (Number.isFinite(nearestStation.elevation) && Number.isFinite(locationElevation)) {
    elevationDiff = Math.round(nearestStation.elevation - locationElevation);
    if (Math.abs(elevationDiff) >= MIN_ELEVATION_DIFF_M) {
      altitudeCorrection = Math.round(elevationDiff * LAPSE_RATE_C_PER_M * 10) / 10;
    }
  }
  const realTemp = Math.round((measuredTemp + altitudeCorrection) * 10) / 10;
  const realWind = nearestStation.windSpeed;
  const models = currentConsensusHour.models || {};

  const evaluations = [];

  // Avaliar o próprio Consenso
  const consensusError = Math.abs(currentConsensusHour.temperature - realTemp);
  evaluations.push({
    id: 'consensus',
    name: 'Consenso Multimodelo',
    isConsensus: true,
    color: '#06b6d4',
    predictedTemp: currentConsensusHour.temperature,
    realTemp,
    errorTemp: Math.round(consensusError * 10) / 10,
    accuracyScore: calculateAccuracyScore(consensusError)
  });

  // Avaliar cada modelo individualmente
  for (const [key, data] of Object.entries(models)) {
    if (data.temperature === null || data.temperature === undefined) continue;
    const error = Math.abs(data.temperature - realTemp);
    evaluations.push({
      id: key,
      name: data.name,
      isConsensus: false,
      color: data.color,
      predictedTemp: data.temperature,
      realTemp,
      errorTemp: Math.round(error * 10) / 10,
      accuracyScore: calculateAccuracyScore(error)
    });
  }

  // Ordenar do menor erro para o maior (mais preciso primeiro)
  evaluations.sort((a, b) => a.errorTemp - b.errorTemp);

  return {
    station: nearestStation,
    realTemp,
    measuredTemp,
    altitudeCorrection,
    elevationDiff,
    locationElevation,
    observedHourTime: currentConsensusHour.time,
    realWind,
    ranking: evaluations,
    winner: evaluations[0],
    isConsensusLeader: evaluations[0]?.isConsensus || evaluations[1]?.isConsensus
  };
}

/**
 * Converte um erro térmico em percentagem de precisão aproximada (0-100%)
 * Erro de 0.0°C = 100%
 * Erro de 1.0°C = 90%
 * Erro de 2.0°C = 78%
 * Erro de 4.0°C = 50%
 */
function calculateAccuracyScore(error) {
  const score = 100 * Math.exp(-0.15 * error);
  return Math.max(10, Math.min(100, Math.round(score)));
}
