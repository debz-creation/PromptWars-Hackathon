import type {
  DispersionClass,
  DominantPollutant,
  Forecast48hPoint,
  Forecast48hSummary,
  ForecastBacktestPoint,
  ForecastBlockSummary,
  ForecastDriverWeight,
  ForecastModelDiagnostics,
  HourlyPoint,
  NaqiCategory,
  StationForecast48h,
} from '../src/types/airQuality.ts';

type PollutantKey = 'pm25' | 'pm10' | 'no2' | 'so2' | 'o3' | 'co';

interface FeatureScaler {
  means: number[];
  stds: number[];
}

interface RidgeModel {
  intercept: number;
  weights: number[]; // on standardized features
  scaler: FeatureScaler;
  rSquared: number;
  rmseLog: number;
}

interface DiurnalProfile {
  hourlyMean: number[];
  hourlyStd: number[];
  globalMean: number;
}

export interface ComputeNaqiFn {
  (
    pm25: number,
    pm10: number,
    no2: number,
    so2: number,
    o3: number,
    coMg: number
  ): { aqi: number; category: NaqiCategory; dominant: DominantPollutant };
}

export interface ForecastBuildInput {
  historyHourly: HourlyPoint[]; // trailing up to 7 days ending at current hour
  futureHourly: HourlyPoint[];  // next up to 48 hours with forecasted meteorology & CAMS ref
  currentPoint: HourlyPoint;
  currentDateStr: string;
  computeNaqi: ComputeNaqiFn;
  classifyDispersion: (windSpeedKmh: number, boundaryLayerM: number) => DispersionClass;
  getNaqiCategory: (aqi: number) => NaqiCategory;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Physical wet-deposition washout rates per mm/hr of precipitation (log-space decay)
const WASHOUT_COEF: Record<PollutantKey, number> = {
  pm25: 0.085,
  pm10: 0.11,
  no2: 0.04,
  so2: 0.06,
  o3: 0.02,
  co: 0.005,
};

const POLLUTANT_CAPS: Record<PollutantKey, { min: number; max: number }> = {
  pm25: { min: 1.0, max: 500 },
  pm10: { min: 2.0, max: 700 },
  no2: { min: 1.0, max: 500 },
  so2: { min: 0.5, max: 400 },
  o3: { min: 1.0, max: 400 },
  co: { min: 0.05, max: 35 },
};

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function parseHourOfDay(isoTime: string): number {
  const timePart = isoTime.split('T')[1];
  if (!timePart) return 12;
  const h = Number(timePart.slice(0, 2));
  return Number.isFinite(h) ? clamp(h, 0, 23) : 12;
}

function formatDayLabel(dateStr: string, currentDateStr: string): string {
  if (dateStr === currentDateStr) return 'Today';
  const parts = dateStr.split('-');
  if (parts.length === 3) {
    const mIdx = Number(parts[1]) - 1;
    const dayNum = Number(parts[2]);
    return `${MONTHS[mIdx] ?? parts[1]} ${dayNum}`;
  }
  return dateStr.slice(5);
}

/**
 * Compute ventilation index (m²/s) combining wind advection and mixing height.
 */
function calcVentilation(windSpeedKmh: number, blhM: number): number {
  const windMs = Math.max(0.5, windSpeedKmh / 3.6);
  const safeBlh = Math.max(60, blhM);
  return Math.round(windMs * safeBlh);
}

/**
 * Build the 8-dimensional atmospheric driver vector for a given hour.
 * Index map:
 * 0: -ln(ventilation)  (positive => more stagnation / higher pollutant trapping)
 * 1: -ln(BLH)          (positive => shallower inversion layer)
 * 2: windSpeedKmh      (typically negative => faster advection clears air)
 * 3: humidityPct       (hygroscopic growth & aqueous aerosol chemistry)
 * 4: temperatureC      (thermal buoyancy / photochemical O3 driver)
 * 5: precipitationMm   (wet deposition washout)
 * 6: sin(2πh / 24)     (diurnal emission/chemistry cycle)
 * 7: cos(2πh / 24)     (diurnal emission/chemistry cycle)
 */
function extractFeatures(pt: HourlyPoint): number[] {
  const blh = Math.max(60, pt.boundaryLayerHeightM);
  const wind = Math.max(0.5, pt.windSpeedKmh);
  const vent = Math.max(50, (wind / 3.6) * blh);
  const h = parseHourOfDay(pt.time);
  const rad = (2 * Math.PI * h) / 24;
  return [
    -Math.log(vent),
    -Math.log(blh),
    wind,
    pt.humidityPct,
    pt.temperatureC,
    pt.precipitationMm ?? 0,
    Math.sin(rad),
    Math.cos(rad),
  ];
}

function fitScaler(matrix: number[][]): FeatureScaler {
  const cols = matrix[0]?.length ?? 0;
  const rows = matrix.length;
  const means = new Array<number>(cols).fill(0);
  const stds = new Array<number>(cols).fill(1);
  if (rows === 0) return { means, stds };

  for (let c = 0; c < cols; c++) {
    let sum = 0;
    for (let r = 0; r < rows; r++) {
      sum += matrix[r][c];
    }
    means[c] = sum / rows;

    let varSum = 0;
    for (let r = 0; r < rows; r++) {
      const diff = matrix[r][c] - means[c];
      varSum += diff * diff;
    }
    const sd = Math.sqrt(varSum / rows);
    stds[c] = sd > 1e-6 ? sd : 1;
  }

  return { means, stds };
}

function applyScaler(row: number[], scaler: FeatureScaler): number[] {
  return row.map((v, idx) => (v - scaler.means[idx]) / scaler.stds[idx]);
}

/**
 * Solve linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const absVal = Math.abs(M[r][col]);
      if (absVal > maxAbs) {
        maxAbs = absVal;
        pivotRow = r;
      }
    }

    if (maxAbs < 1e-10) continue;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      for (let k = col; k <= n; k++) {
        M[r][k] -= factor * M[col][k];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = M[i][n];
    for (let k = i + 1; k < n; k++) {
      sum -= M[i][k] * x[k];
    }
    const diag = M[i][i];
    x[i] = Math.abs(diag) > 1e-10 ? sum / diag : 0;
  }

  return x;
}

/**
 * Fit ridge regression on log(concentration) with recency weighting.
 * Log-space guarantees positive concentration predictions and matches
 * multiplicative dilution physics of urban airsheds.
 */
function fitRidgeLogModel(
  samples: HourlyPoint[],
  key: PollutantKey,
  lambda = 22.0
): RidgeModel {
  const n = samples.length;
  const rawX = samples.map(extractFeatures);
  const scaler = fitScaler(rawX);
  const p = rawX[0]?.length ?? 8;

  const y = samples.map((s) => Math.log(Math.max(POLLUTANT_CAPS[key].min * 0.5, s[key])));

  // Exponential recency weights (half-life ~ 96 hours = 4 days)
  const sampleWeights = samples.map((_, idx) => {
    const ageHours = n - 1 - idx;
    return Math.exp(-ageHours / 138);
  });
  const totalW = sampleWeights.reduce((a, b) => a + b, 0) || 1;

  let yMean = 0;
  for (let i = 0; i < n; i++) {
    yMean += sampleWeights[i] * y[i];
  }
  yMean /= totalW;

  const XtX: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const Xty: number[] = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i++) {
    const w = sampleWeights[i];
    const z = applyScaler(rawX[i], scaler);
    const yc = y[i] - yMean;
    for (let r = 0; r < p; r++) {
      Xty[r] += w * z[r] * yc;
      for (let c = r; c < p; c++) {
        XtX[r][c] += w * z[r] * z[c];
      }
    }
  }

  for (let r = 0; r < p; r++) {
    XtX[r][r] += lambda;
    for (let c = 0; c < r; c++) {
      XtX[r][c] = XtX[c][r];
    }
  }

  const weights = n >= 16 ? solveLinearSystem(XtX, Xty) : new Array<number>(p).fill(0);

  // Clamp extreme weights to prevent unphysical extrapolations during rare weather swings
  for (let j = 0; j < weights.length; j++) {
    weights[j] = clamp(weights[j], -0.85, 0.85);
  }

  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < n; i++) {
    const z = applyScaler(rawX[i], scaler);
    let pred = yMean;
    for (let j = 0; j < p; j++) {
      pred += z[j] * weights[j];
    }
    const err = y[i] - pred;
    ssRes += err * err;
    const tot = y[i] - yMean;
    ssTot += tot * tot;
  }

  const rSquared = ssTot > 1e-6 ? clamp(1 - ssRes / ssTot, 0, 0.99) : 0;
  const rmseLog = Math.sqrt(ssRes / Math.max(1, n - p));

  return {
    intercept: yMean,
    weights,
    scaler,
    rSquared,
    rmseLog: clamp(rmseLog, 0.08, 0.65),
  };
}

function predictRidgeLog(model: RidgeModel, pt: HourlyPoint): number {
  const z = applyScaler(extractFeatures(pt), model.scaler);
  let pred = model.intercept;
  for (let j = 0; j < model.weights.length; j++) {
    pred += z[j] * model.weights[j];
  }
  return pred;
}

/**
 * Compute recency-weighted 24-hour diurnal climatology from trailing 7-day observations.
 */
function buildDiurnalProfile(samples: HourlyPoint[], key: PollutantKey): DiurnalProfile {
  const n = samples.length;
  const sums = new Array<number>(24).fill(0);
  const wSums = new Array<number>(24).fill(0);
  let globalSum = 0;
  let globalW = 0;

  for (let i = 0; i < n; i++) {
    const h = parseHourOfDay(samples[i].time);
    const ageHours = n - 1 - i;
    const w = Math.exp(-ageHours / 120); // ~3.5 day half-life
    const val = Math.max(0, samples[i][key]);
    sums[h] += w * val;
    wSums[h] += w;
    globalSum += w * val;
    globalW += w;
  }

  const globalMean = globalW > 0 ? globalSum / globalW : 0;
  const hourlyMean = sums.map((s, h) => (wSums[h] > 0 ? s / wSums[h] : globalMean));

  const varSums = new Array<number>(24).fill(0);
  for (let i = 0; i < n; i++) {
    const h = parseHourOfDay(samples[i].time);
    const ageHours = n - 1 - i;
    const w = Math.exp(-ageHours / 120);
    const diff = samples[i][key] - hourlyMean[h];
    varSums[h] += w * diff * diff;
  }

  const hourlyStd = varSums.map((vs, h) =>
    wSums[h] > 0 ? Math.sqrt(vs / wSums[h]) : Math.max(1, globalMean * 0.2)
  );

  return { hourlyMean, hourlyStd, globalMean };
}

/**
 * Estimate multi-day linear percentage trend per day from trailing history.
 */
function estimateHistoricalTrendPerDay(samples: HourlyPoint[], key: PollutantKey): number {
  const n = samples.length;
  if (n < 36) return 0;

  let sw = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;

  for (let i = 0; i < n; i++) {
    const ageHours = n - 1 - i;
    const w = Math.exp(-ageHours / 96); // emphasize recent regime over week-old baseline
    const xDay = -ageHours / 24;
    const yLog = Math.log(Math.max(POLLUTANT_CAPS[key].min * 0.5, samples[i][key]));
    sw += w;
    sx += w * xDay;
    sy += w * yLog;
    sxx += w * xDay * xDay;
    sxy += w * xDay * yLog;
  }

  const denom = sw * sxx - sx * sx;
  if (Math.abs(denom) < 1e-6) return 0;
  const slopeLogPerDay = (sw * sxy - sx * sy) / denom;
  return clamp(slopeLogPerDay, -0.075, 0.075);
}

/**
 * Compute hybrid prediction for a single pollutant at a future hour.
 */
function predictHybridConcentration(
  pt: HourlyPoint,
  stepHour: number,
  key: PollutantKey,
  model: RidgeModel,
  profile: DiurnalProfile,
  currentResidualLog: number,
  trendLogPerDay: number
): number {
  const h = parseHourOfDay(pt.time);
  const rain = Math.max(0, pt.precipitationMm ?? 0);
  const caps = POLLUTANT_CAPS[key];

  // 1) Physics-informed ridge regression prediction in log space
  const metLog = predictRidgeLog(model, pt);

  // 2) Historical diurnal baseline + exponentially damped multi-day trend
  const histBase = Math.max(caps.min * 0.5, profile.hourlyMean[h] || profile.globalMean);
  const daysAhead = stepHour / 24;
  // Damp trend smoothly so 48h horizon avoids runaway extrapolation during regime reversals
  const dampedTrendLog = trendLogPerDay * daysAhead * Math.exp(-daysAhead * 0.9);
  const histLog = Math.log(histBase) + dampedTrendLog;

  // 3) Smooth persistence anchoring from current observed residual (decays with τ = 18h)
  const persistenceWeight = Math.exp(-stepHour / 18);

  // 4) Horizon-aware blend: leans slightly more on meteorology regression where
  //    historical weather shifts materially, anchored by diurnal climatology
  const metWeight = clamp(0.42 + model.rSquared * 0.25, 0.42, 0.65);
  const blendedLog =
    metWeight * metLog +
    (1 - metWeight) * histLog +
    currentResidualLog * persistenceWeight * 0.88 -
    WASHOUT_COEF[key] * rain;

  const val = Math.exp(blendedLog);
  return clamp(val, caps.min, caps.max);
}

function runOutOfSampleBacktest(
  historyHourly: HourlyPoint[],
  computeNaqi: ComputeNaqiFn
): {
  maeAqi: number;
  rawMaeAqi: number;
  rmsePm25: number;
  biasAqi: number;
  adaptiveBiasLogPm25: number;
  backtestHours: number;
  series: ForecastBacktestPoint[];
} {
  if (historyHourly.length < 72) {
    return {
      maeAqi: 18,
      rawMaeAqi: 18,
      rmsePm25: 12.5,
      biasAqi: 0,
      adaptiveBiasLogPm25: 0,
      backtestHours: 0,
      series: [],
    };
  }

  const splitIdx = historyHourly.length - 24;
  const trainSet = historyHourly.slice(0, splitIdx);
  const testSet = historyHourly.slice(splitIdx);
  const lastTrain = trainSet[trainSet.length - 1];

  const keys: PollutantKey[] = ['pm25', 'pm10', 'no2', 'so2', 'o3', 'co'];
  const models = {} as Record<PollutantKey, RidgeModel>;
  const profiles = {} as Record<PollutantKey, DiurnalProfile>;
  const residuals = {} as Record<PollutantKey, number>;
  const trends = {} as Record<PollutantKey, number>;

  for (const key of keys) {
    models[key] = fitRidgeLogModel(trainSet, key);
    profiles[key] = buildDiurnalProfile(trainSet, key);
    trends[key] = estimateHistoricalTrendPerDay(trainSet, key);
    const h = parseHourOfDay(lastTrain.time);
    const baseLog = Math.log(Math.max(POLLUTANT_CAPS[key].min * 0.5, profiles[key].hourlyMean[h] || lastTrain[key]));
    const predLog = 0.52 * predictRidgeLog(models[key], lastTrain) + 0.48 * baseLog;
    residuals[key] = clamp(
      Math.log(Math.max(POLLUTANT_CAPS[key].min * 0.5, lastTrain[key])) - predLog,
      -0.75,
      0.75
    );
  }

  let absErrAqi = 0;
  let rawAbsErrAqi = 0;
  let signedErrAqi = 0;
  let sqErrPm25 = 0;

  // Exponentially-weighted online residual tracker (EWMA adaptive bias correction)
  // Uses strictly past observed errors (t-1) to correct step t — zero future leakage!
  let ewmaLogBiasPm25 = 0;
  const ewmaAlpha = 0.34;
  const series: ForecastBacktestPoint[] = [];

  for (let i = 0; i < testSet.length; i++) {
    const pt = testSet[i];
    const step = i + 1;
    const rawPm25 = predictHybridConcentration(pt, step, 'pm25', models.pm25, profiles.pm25, residuals.pm25, trends.pm25);
    const rawPm10 = predictHybridConcentration(pt, step, 'pm10', models.pm10, profiles.pm10, residuals.pm10, trends.pm10);
    const rawNo2 = predictHybridConcentration(pt, step, 'no2', models.no2, profiles.no2, residuals.no2, trends.no2);
    const rawSo2 = predictHybridConcentration(pt, step, 'so2', models.so2, profiles.so2, residuals.so2, trends.so2);
    const rawO3 = predictHybridConcentration(pt, step, 'o3', models.o3, profiles.o3, residuals.o3, trends.o3);
    const rawCo = predictHybridConcentration(pt, step, 'co', models.co, profiles.co, residuals.co, trends.co);

    const rawNaqi = computeNaqi(rawPm25, rawPm10, rawNo2, rawSo2, rawO3, rawCo);

    // Apply causal adaptive bias correction learned strictly from hours 0..i-1
    const corrScale = Math.exp(clamp(ewmaLogBiasPm25, -0.55, 0.55));
    const corrPm25 = clamp(rawPm25 * corrScale, POLLUTANT_CAPS.pm25.min, POLLUTANT_CAPS.pm25.max);
    const corrPm10 = clamp(rawPm10 * Math.pow(corrScale, 0.85), POLLUTANT_CAPS.pm10.min, POLLUTANT_CAPS.pm10.max);
    const corrNaqi = computeNaqi(corrPm25, corrPm10, rawNo2, rawSo2, rawO3, rawCo);

    const rawErrAqi = rawNaqi.aqi - pt.aqi;
    const corrErrAqi = corrNaqi.aqi - pt.aqi;
    rawAbsErrAqi += Math.abs(rawErrAqi);
    absErrAqi += Math.abs(corrErrAqi);
    signedErrAqi += corrErrAqi;

    const errPm25 = corrPm25 - pt.pm25;
    sqErrPm25 += errPm25 * errPm25;

    series.push({
      time: pt.time,
      hourLabel: pt.hourLabel,
      observedAqi: pt.aqi,
      rawModelAqi: rawNaqi.aqi,
      correctedAqi: corrNaqi.aqi,
      observedPm25: round1(pt.pm25),
      rawModelPm25: round1(rawPm25),
      correctedPm25: round1(corrPm25),
      residualAqi: corrErrAqi,
    });

    // Update adaptive log-bias state after observing true hour pt
    const obsLogResidual = Math.log(Math.max(1, pt.pm25)) - Math.log(Math.max(1, rawPm25));
    ewmaLogBiasPm25 = ewmaAlpha * clamp(obsLogResidual, -0.8, 0.8) + (1 - ewmaAlpha) * ewmaLogBiasPm25;
  }

  return {
    maeAqi: round1(absErrAqi / testSet.length),
    rawMaeAqi: round1(rawAbsErrAqi / testSet.length),
    rmsePm25: round1(Math.sqrt(sqErrPm25 / testSet.length)),
    biasAqi: round1(signedErrAqi / testSet.length),
    adaptiveBiasLogPm25: clamp(ewmaLogBiasPm25, -0.45, 0.45),
    backtestHours: testSet.length,
    series,
  };
}

function classifyDirection(beta: number): 'Increases' | 'Reduces' | 'Neutral' {
  if (beta > 0.035) return 'Increases';
  if (beta < -0.035) return 'Reduces';
  return 'Neutral';
}

export function buildStationForecast48h(input: ForecastBuildInput): StationForecast48h {
  const {
    historyHourly,
    futureHourly,
    currentPoint,
    currentDateStr,
    computeNaqi,
    classifyDispersion,
    getNaqiCategory,
  } = input;

  const keys: PollutantKey[] = ['pm25', 'pm10', 'no2', 'so2', 'o3', 'co'];
  const models = {} as Record<PollutantKey, RidgeModel>;
  const profiles = {} as Record<PollutantKey, DiurnalProfile>;
  const currentResiduals = {} as Record<PollutantKey, number>;
  const trends = {} as Record<PollutantKey, number>;

  for (const key of keys) {
    models[key] = fitRidgeLogModel(historyHourly, key);
    profiles[key] = buildDiurnalProfile(historyHourly, key);
    trends[key] = estimateHistoricalTrendPerDay(historyHourly, key);

    const h = parseHourOfDay(currentPoint.time);
    const histLog = Math.log(
      Math.max(POLLUTANT_CAPS[key].min * 0.5, profiles[key].hourlyMean[h] || currentPoint[key])
    );
    const metWeight = clamp(0.45 + models[key].rSquared * 0.25, 0.45, 0.68);
    const baselinePredLog = metWeight * predictRidgeLog(models[key], currentPoint) + (1 - metWeight) * histLog;
    currentResiduals[key] = clamp(
      Math.log(Math.max(POLLUTANT_CAPS[key].min * 0.5, currentPoint[key])) - baselinePredLog,
      -0.8,
      0.8
    );
  }

  // Real out-of-sample 24h backtest on trailing history
  const backtest = runOutOfSampleBacktest(historyHourly, computeNaqi);

  // Build 48 hourly forecast points
  const horizonPts = futureHourly.slice(0, 48);
  const points: Forecast48hPoint[] = horizonPts.map((pt, idx) => {
    const stepHour = idx + 1;

    const pm25Raw = predictHybridConcentration(
      pt,
      stepHour,
      'pm25',
      models.pm25,
      profiles.pm25,
      currentResiduals.pm25,
      trends.pm25
    );
    const pm10Raw = predictHybridConcentration(
      pt,
      stepHour,
      'pm10',
      models.pm10,
      profiles.pm10,
      currentResiduals.pm10,
      trends.pm10
    );
    const no2Raw = predictHybridConcentration(
      pt,
      stepHour,
      'no2',
      models.no2,
      profiles.no2,
      currentResiduals.no2,
      trends.no2
    );
    const so2Raw = predictHybridConcentration(
      pt,
      stepHour,
      'so2',
      models.so2,
      profiles.so2,
      currentResiduals.so2,
      trends.so2
    );
    const o3Raw = predictHybridConcentration(
      pt,
      stepHour,
      'o3',
      models.o3,
      profiles.o3,
      currentResiduals.o3,
      trends.o3
    );
    const coRaw = predictHybridConcentration(
      pt,
      stepHour,
      'co',
      models.co,
      profiles.co,
      currentResiduals.co,
      trends.co
    );

    // Apply exponentially decayed adaptive bias correction from trailing 24h backtest
    const biasDecay = Math.exp(-stepHour / 26);
    const biasScale = Math.exp(backtest.adaptiveBiasLogPm25 * biasDecay * 0.72);
    const pm25 = round1(clamp(pm25Raw * biasScale, POLLUTANT_CAPS.pm25.min, POLLUTANT_CAPS.pm25.max));
    const pm10 = round1(Math.max(pm25 * 1.15, clamp(pm10Raw * Math.pow(biasScale, 0.8), POLLUTANT_CAPS.pm10.min, POLLUTANT_CAPS.pm10.max)));
    const no2 = round1(no2Raw);
    const so2 = round1(so2Raw);
    const o3 = round1(o3Raw);
    const co = round2(coRaw);

    const predNaqi = computeNaqi(pm25, pm10, no2, so2, o3, co);

    // Horizon-growing 80% uncertainty interval calibrated to station residual RMSE
    const horizonGrowth = Math.sqrt(1 + stepHour / 26);
    const sigmaLogPm25 = Math.min(0.45, models.pm25.rmseLog * 1.05 * horizonGrowth);
    const pm25Lower = round1(clamp(pm25 * Math.exp(-sigmaLogPm25), 0, pm25));
    const pm25Upper = round1(clamp(pm25 * Math.exp(sigmaLogPm25), pm25, 500));

    const aqiHalfSpread = Math.max(8, Math.round(backtest.maeAqi * 1.05 * horizonGrowth));
    const aqiLower = clamp(predNaqi.aqi - aqiHalfSpread, 0, predNaqi.aqi);
    const aqiUpper = clamp(predNaqi.aqi + aqiHalfSpread, predNaqi.aqi, 500);

    const dateStr = pt.time.slice(0, 10);
    const dayLabel = formatDayLabel(dateStr, currentDateStr);
    const rain = round1(pt.precipitationMm ?? 0);
    const pressure = round1(pt.surfacePressureHpa ?? 1013);
    const ventilationIndex = calcVentilation(pt.windSpeedKmh, pt.boundaryLayerHeightM);

    return {
      stepHour,
      time: pt.time,
      hourLabel: pt.hourLabel,
      dayLabel,
      shortLabel: `+${stepHour}h`,
      aqi: predNaqi.aqi,
      aqiLower,
      aqiUpper,
      naqiCategory: predNaqi.category,
      dominantPollutant: predNaqi.dominant,
      camsAqi: pt.aqi,
      camsPm25: pt.pm25,
      pm25,
      pm25Lower,
      pm25Upper,
      pm10,
      no2,
      so2,
      o3,
      co,
      temperatureC: pt.temperatureC,
      humidityPct: pt.humidityPct,
      windSpeedKmh: pt.windSpeedKmh,
      boundaryLayerHeightM: pt.boundaryLayerHeightM,
      precipitationMm: rain,
      surfacePressureHpa: pressure,
      ventilationIndex,
      dispersionClass: classifyDispersion(pt.windSpeedKmh, pt.boundaryLayerHeightM),
    };
  });

  // 4 x 12-hour outlook blocks
  const blockSpecs = [
    { label: 'Next 12h', rangeText: '+1h to +12h', start: 0, end: 12 },
    { label: '12–24h', rangeText: '+13h to +24h', start: 12, end: 24 },
    { label: '24–36h', rangeText: '+25h to +36h', start: 24, end: 36 },
    { label: '36–48h', rangeText: '+37h to +48h', start: 36, end: 48 },
  ];

  const blocks: ForecastBlockSummary[] = blockSpecs
    .map((spec) => {
      const slice = points.slice(spec.start, spec.end);
      if (slice.length === 0) return null;
      const avgAqi = Math.round(slice.reduce((s, p) => s + p.aqi, 0) / slice.length);
      const maxAqi = Math.max(...slice.map((p) => p.aqi));
      const avgPm25 = round1(slice.reduce((s, p) => s + p.pm25, 0) / slice.length);
      const avgWindKmh = round1(slice.reduce((s, p) => s + p.windSpeedKmh, 0) / slice.length);
      const avgBlhM = Math.round(slice.reduce((s, p) => s + p.boundaryLayerHeightM, 0) / slice.length);
      const totalRainMm = round1(slice.reduce((s, p) => s + p.precipitationMm, 0));
      return {
        label: spec.label,
        rangeText: spec.rangeText,
        avgAqi,
        maxAqi,
        avgPm25,
        avgWindKmh,
        avgBlhM,
        totalRainMm,
        dominantCategory: getNaqiCategory(avgAqi),
      };
    })
    .filter((b): b is ForecastBlockSummary => b !== null);

  // Summary metrics & best 3-hour outdoor window
  let peakPt = points[0];
  let minPt = points[0];
  let inversionHoursCount = 0;
  let rainWashoutHoursCount = 0;

  for (const pt of points) {
    if (pt.aqi > peakPt.aqi) peakPt = pt;
    if (pt.aqi < minPt.aqi) minPt = pt;
    if (pt.boundaryLayerHeightM < 350 && pt.windSpeedKmh < 8) inversionHoursCount++;
    if (pt.precipitationMm >= 0.4) rainWashoutHoursCount++;
  }

  let bestWindowStart = 0;
  let bestWindowAvgAqi = peakPt ? peakPt.aqi : 0;
  for (let i = 0; i <= points.length - 3; i++) {
    const avg3 = (points[i].aqi + points[i + 1].aqi + points[i + 2].aqi) / 3;
    if (avg3 < bestWindowAvgAqi) {
      bestWindowAvgAqi = avg3;
      bestWindowStart = i;
    }
  }
  const winStartPt = points[bestWindowStart];
  const winEndPt = points[Math.min(points.length - 1, bestWindowStart + 2)];
  const bestOutdoorWindow =
    winStartPt && winEndPt
      ? `${winStartPt.dayLabel} ${winStartPt.hourLabel}–${winEndPt.hourLabel}`
      : '—';

  const lastPt = points[points.length - 1] ?? peakPt;
  const netAqiChange = lastPt ? lastPt.aqi - currentPoint.aqi : 0;
  const netPm25Change = lastPt ? round1(lastPt.pm25 - currentPoint.pm25) : 0;

  // Compare average of hours 25-48 against current/early 12h for stability classification
  const earlyAvg =
    points.slice(0, Math.min(12, points.length)).reduce((s, p) => s + p.aqi, 0) /
    Math.max(1, Math.min(12, points.length));
  const lateSlice = points.slice(Math.max(0, points.length - 12));
  const lateAvg = lateSlice.reduce((s, p) => s + p.aqi, 0) / Math.max(1, lateSlice.length);
  const drift = lateAvg - earlyAvg;
  const trendDirection: 'Improving' | 'Stable' | 'Deteriorating' =
    drift <= -12 ? 'Improving' : drift >= 12 ? 'Deteriorating' : 'Stable';

  const pm25Model = models.pm25;
  const drivers: ForecastDriverWeight[] = [
    {
      key: 'ventilation',
      label: 'Ventilation Index',
      unitHint: 'BLH × Wind',
      beta: round3(pm25Model.weights[0]),
      direction: classifyDirection(pm25Model.weights[0]),
    },
    {
      key: 'boundaryLayer',
      label: 'Shallow Inversion',
      unitHint: 'Low BLH',
      beta: round3(pm25Model.weights[1]),
      direction: classifyDirection(pm25Model.weights[1]),
    },
    {
      key: 'windSpeed',
      label: 'Wind Advection',
      unitHint: 'km/h',
      beta: round3(pm25Model.weights[2]),
      direction: classifyDirection(pm25Model.weights[2]),
    },
    {
      key: 'humidity',
      label: 'Relative Humidity',
      unitHint: '% RH',
      beta: round3(pm25Model.weights[3]),
      direction: classifyDirection(pm25Model.weights[3]),
    },
    {
      key: 'temperature',
      label: 'Ambient Temp',
      unitHint: '°C',
      beta: round3(pm25Model.weights[4]),
      direction: classifyDirection(pm25Model.weights[4]),
    },
    {
      key: 'precipitation',
      label: 'Rain Washout',
      unitHint: 'mm/h',
      beta: round3(Math.min(pm25Model.weights[5], -WASHOUT_COEF.pm25)),
      direction: 'Reduces',
    },
  ];

  const summary: Forecast48hSummary = {
    trendDirection,
    netAqiChange,
    netPm25Change,
    peakAqi: peakPt?.aqi ?? currentPoint.aqi,
    peakAqiCategory: peakPt?.naqiCategory ?? getNaqiCategory(currentPoint.aqi),
    peakPm25: peakPt?.pm25 ?? currentPoint.pm25,
    peakTimeLabel: peakPt ? `${peakPt.dayLabel} ${peakPt.hourLabel}` : '—',
    minAqi: minPt?.aqi ?? currentPoint.aqi,
    minTimeLabel: minPt ? `${minPt.dayLabel} ${minPt.hourLabel}` : '—',
    bestOutdoorWindow,
    bestWindowAvgAqi: Math.round(bestWindowAvgAqi),
    inversionHoursCount,
    rainWashoutHoursCount,
    historicalTrendPctPerDay: round1((Math.exp(trends.pm25) - 1) * 100),
  };

  const diagnostics: ForecastModelDiagnostics = {
    modelName: 'Ridge Log-Linear Meteorology + Adaptive Bias Correction',
    trainingHours: historyHourly.length,
    backtestHours: backtest.backtestHours,
    backtestMaeAqi: backtest.maeAqi,
    rawBacktestMaeAqi: backtest.rawMaeAqi,
    backtestRmsePm25: backtest.rmsePm25,
    backtestBiasAqi: backtest.biasAqi,
    biasCorrectionAppliedPct: round1((Math.exp(backtest.adaptiveBiasLogPm25 * 0.72) - 1) * 100),
    rSquaredPm25: round2(pm25Model.rSquared),
    backtestSeries: backtest.series,
    drivers,
    sensitivity: {
      interceptLogPm25: round3(pm25Model.intercept),
      windMean: round2(pm25Model.scaler.means[2]),
      windStd: round2(pm25Model.scaler.stds[2]),
      windWeight: round3(pm25Model.weights[2]),
      blhMean: round2(pm25Model.scaler.means[1]),
      blhStd: round2(pm25Model.scaler.stds[1]),
      blhWeight: round3(pm25Model.weights[1]),
      ventMean: round2(pm25Model.scaler.means[0]),
      ventStd: round2(pm25Model.scaler.stds[0]),
      ventWeight: round3(pm25Model.weights[0]),
      rainWashoutCoef: WASHOUT_COEF.pm25,
    },
  };

  return {
    generatedAt: new Date().toISOString(),
    points,
    blocks,
    summary,
    diagnostics,
  };
}
