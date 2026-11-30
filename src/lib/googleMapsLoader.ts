// ==============================================================================
// ShareBite — Google Maps JavaScript API Loader (Singleton & Auth-Failure Safe)
// ==============================================================================

export interface GoogleMapsLoadResult {
  ready: boolean;
  errorReason?: string;
}

let cachedPromise: Promise<GoogleMapsLoadResult> | null = null;
let cachedKey = '';
let authFailureDetected = false;

declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __sharebiteGoogleMapsInit?: () => void;
  }
}

export function getConfiguredGoogleMapsKey(): string {
  return (
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY ||
    import.meta.env.VITE_GOOGLE_MAPS_KEY ||
    ''
  ).trim();
}

export function loadGoogleMapsApi(apiKey: string): Promise<GoogleMapsLoadResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return Promise.resolve({
      ready: false,
      errorReason: 'Google Maps browser API key is not configured.',
    });
  }

  if (authFailureDetected) {
    return Promise.resolve({
      ready: false,
      errorReason:
        'Google Maps JavaScript API requires active Google Cloud billing and domain authorization.',
    });
  }

  if (typeof window !== 'undefined' && window.google?.maps?.Map) {
    return Promise.resolve({ ready: true });
  }

  if (cachedPromise && cachedKey === cleanKey) {
    return cachedPromise;
  }

  cachedKey = cleanKey;
  cachedPromise = new Promise<GoogleMapsLoadResult>((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve({ ready: false, errorReason: 'Browser environment required.' });
      return;
    }

    let settled = false;
    const finish = (res: GoogleMapsLoadResult) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const prevAuthFailure = window.gm_authFailure;
    window.gm_authFailure = () => {
      authFailureDetected = true;
      if (typeof prevAuthFailure === 'function') {
        try {
          prevAuthFailure();
        } catch {
          // ignore
        }
      }
      finish({
        ready: false,
        errorReason:
          'Google Maps JavaScript API returned an authorization/billing error. Using embedded interactive map fallback.',
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-sharebite-google-maps="true"]'
    );
    if (existingScript) {
      if (window.google?.maps?.Map && !authFailureDetected) {
        finish({ ready: true });
        return;
      }
      existingScript.addEventListener('load', () => {
        setTimeout(() => {
          if (!authFailureDetected && window.google?.maps?.Map) {
            finish({ ready: true });
          } else {
            finish({
              ready: false,
              errorReason: 'Google Maps failed to initialize cleanly.',
            });
          }
        }, 350);
      });
      existingScript.addEventListener('error', () => {
        finish({ ready: false, errorReason: 'Unable to load Google Maps JavaScript API.' });
      });
      return;
    }

    const timeoutId = window.setTimeout(() => {
      finish({
        ready: false,
        errorReason: 'Google Maps script load timed out. Showing interactive map fallback.',
      });
    }, 6500);

    window.__sharebiteGoogleMapsInit = () => {
      window.setTimeout(() => {
        window.clearTimeout(timeoutId);
        if (!authFailureDetected && window.google?.maps?.Map) {
          finish({ ready: true });
        } else {
          finish({
            ready: false,
            errorReason:
              'Google Maps JavaScript API requires active Google Cloud billing/key permission.',
          });
        }
      }, 300);
    };

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      cleanKey
    )}&libraries=places,marker&v=weekly&loading=async&callback=__sharebiteGoogleMapsInit`;
    script.async = true;
    script.defer = true;
    script.dataset.sharebiteGoogleMaps = 'true';
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      finish({
        ready: false,
        errorReason: 'Unable to reach Google Maps servers. Showing interactive map fallback.',
      });
    };

    document.head.appendChild(script);
  });

  return cachedPromise;
}
