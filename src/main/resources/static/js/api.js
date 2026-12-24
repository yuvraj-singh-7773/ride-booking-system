import {CONFIG} from './config.js';
import {logEvent} from './ui.js';

export async function request(method, path, body) {
  const started = performance.now();
  try {
    const response = await fetch(CONFIG.restUrl + path, {
      method,
      headers: body === undefined ? {} : {'Content-Type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000)
    });
    const text = await response.text();
    let data = text;
    if (text) { try { data = JSON.parse(text); } catch { /* Keep non-JSON responses readable. */ } }
    const ms = Math.round(performance.now() - started);
    logEvent('rest', method + ' ' + path + ' · ' + response.status + ' · ' + ms + 'ms',
      {request: body ?? null, response: data}, !response.ok);
    if (!response.ok) throw new Error(data?.message || 'HTTP ' + response.status);
    return data;
  } catch (error) {
    if (error instanceof TypeError || error.name === 'TimeoutError' || error.name === 'AbortError') {
      logEvent('rest', method + ' ' + path + ' · connection failed', {request: body ?? null, error: error.message}, true);
      throw new Error('Cannot reach the REST service at ' + CONFIG.restUrl);
    }
    throw error;
  }
}
