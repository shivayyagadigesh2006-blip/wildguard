import { Capacitor } from '@capacitor/core';

const configuredApiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!Capacitor.isNativePlatform()) {
    return normalizedPath;
  }

  if (!configuredApiBaseUrl) {
    throw new Error(
      'The mobile app needs VITE_API_BASE_URL set to the deployed Flask API origin.'
    );
  }

  let baseUrl: URL;
  try {
    baseUrl = new URL(configuredApiBaseUrl);
  } catch {
    throw new Error('VITE_API_BASE_URL must be a valid absolute URL.');
  }

  if (baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error('VITE_API_BASE_URL must not contain credentials, query, or fragment data.');
  }
  if (import.meta.env.PROD && baseUrl.protocol !== 'https:') {
    throw new Error('The production mobile app requires an HTTPS API endpoint.');
  }
  if (!['https:', 'http:'].includes(baseUrl.protocol)) {
    throw new Error('VITE_API_BASE_URL must use HTTP or HTTPS.');
  }

  return `${configuredApiBaseUrl}${normalizedPath}`;
}
