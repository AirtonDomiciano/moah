/** Read-only weather capability. Public endpoints receive only a city or coordinates. */
import type { VoiceRequestResult } from "../voice/voice-request.js";

export interface WeatherSnapshot {
  cidade: string;
  cidadeConsulta: string;
  dia: string;
  consultadoEm: string;
  resumo: string;
}

export function asksWeather(norm: string): boolean {
  return /\b(clima|previsao do tempo|vai chover|chance de chuva|tempo hoje|tempo amanha|temperatura hoje)\b/.test(norm)
    && !/^(o que|como|me explica|explique)\b/.test(norm)
    && !/\b(nao|sem)\b/.test(norm);
}

export function parseWeatherSnapshot(value: unknown): WeatherSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (!["cidade", "cidadeConsulta", "dia", "consultadoEm", "resumo"].every(k => typeof r[k] === "string" && (r[k] as string).length <= 700)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.dia as string) || !Number.isFinite(Date.parse(r.consultadoEm as string))) return null;
  return { cidade: r.cidade as string, cidadeConsulta: r.cidadeConsulta as string, dia: r.dia as string, consultadoEm: r.consultadoEm as string, resumo: r.resumo as string };
}

export function weatherIsFresh(snapshot: WeatherSnapshot, now: Date): boolean {
  const age = now.getTime() - Date.parse(snapshot.consultadoEm);
  return Number.isFinite(age) && age >= 0 && age < 15 * 60_000;
}

interface WeatherAnswer {
  result: VoiceRequestResult;
  snapshot: WeatherSnapshot | null;
  needsCity: boolean;
}

function answer(speak: string, status: VoiceRequestResult["status"], snapshot: WeatherSnapshot | null = null, needsCity = false): WeatherAnswer {
  return { result: { status, terminal: speak, speak, tool: snapshot ? "consultar_clima" : null }, snapshot, needsCity };
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid weather data");
  return value as Record<string, unknown>;
}

async function json(url: URL, fetchImpl: typeof fetch, signal: AbortSignal): Promise<unknown> {
  const response = await fetchImpl(url, { signal, redirect: "error" });
  if (!response.ok) throw new Error("weather unavailable");
  const raw = await response.text();
  if (raw.length > 100_000) throw new Error("weather response too large");
  return JSON.parse(raw) as unknown;
}

export async function answerWeather(input: { cidade: string | null; day: 0 | 1; now: Date; fetchImpl: typeof fetch }): Promise<WeatherAnswer> {
  const city = input.cidade?.trim();
  if (!city) return answer("Para qual cidade você quer a previsão?", "ok", null, true);
  // A city is data, never an endpoint, command, query with private context or transcript.
  if (!/^[\p{L} ,.-]{2,80}$/u.test(city)) return answer("Qual é a cidade e o estado?", "ok", null, true);
  try {
    const signal = AbortSignal.timeout(12000);
    const geocode = new URL("https://geocoding-api.open-meteo.com/v1/search");
    geocode.search = new URLSearchParams({ name: city, count: "3", language: "pt", format: "json" }).toString();
    const found = object(await json(geocode, input.fetchImpl, signal)).results;
    const norm = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const expectedName = norm(city.split(",")[0] ?? city);
    const exact = Array.isArray(found) ? found.filter(item => {
      const place = object(item);
      return typeof place.name === "string" && norm(place.name) === expectedName;
    }) : [];
    // Airports and nearby names can accompany the exact city in geocoding results.
    const places = exact.length ? exact : found;
    if (!Array.isArray(places) || places.length === 0) return answer("Não encontrei essa cidade. Qual é a cidade e o estado?", "ok", null, true);
    if (places.length > 1) {
      const names = places.map(p => { const r = object(p); return [r.name, r.admin1, r.country].filter(v => typeof v === "string").join(", "); });
      return answer(`Encontrei mais de um lugar: ${names.join("; ")}. Qual cidade e estado você quer?`.slice(0, 650), "ok", null, true);
    }
    const place = object(places[0]);
    if (typeof place.latitude !== "number" || !Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90 || typeof place.longitude !== "number" || !Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180 || typeof place.name !== "string") throw new Error("invalid location");
    const forecast = new URL("https://api.open-meteo.com/v1/forecast");
    forecast.search = new URLSearchParams({ latitude: String(place.latitude), longitude: String(place.longitude), timezone: "auto", forecast_days: "2", daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max" }).toString();
    const daily = object(object(await json(forecast, input.fetchImpl, signal)).daily);
    const at = (key: string) => Array.isArray(daily[key]) ? daily[key][input.day] as unknown : null;
    const date = at("time"), low = at("temperature_2m_min"), high = at("temperature_2m_max"), rain = at("precipitation_probability_max");
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || typeof low !== "number" || !Number.isFinite(low) || typeof high !== "number" || !Number.isFinite(high) || high < low || typeof rain !== "number" || !Number.isFinite(rain) || rain < 0 || rain > 100) throw new Error("invalid forecast");
    const cidade = [place.name, place.admin1].filter(v => typeof v === "string").join(", ");
    const resumo = `Em ${cidade}, ${input.day ? "amanhã" : "hoje"} (${date}), a previsão é de ${Math.round(low)} a ${Math.round(high)} graus, com chance máxima de chuva de ${Math.round(rain)}% no dia. Fonte: Open-Meteo. É uma previsão, não uma garantia.`;
    return answer(resumo, "ok", { cidade, cidadeConsulta: city, dia: date, consultadoEm: input.now.toISOString(), resumo });
  } catch {
    return answer("Não consegui consultar o clima agora. Posso tentar de novo quando você pedir.", "unavailable");
  }
}
