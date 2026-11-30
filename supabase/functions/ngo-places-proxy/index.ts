// ==============================================================================
// ShareBite — Supabase Edge Function: Google Places API (New) Proxy
// Path: supabase/functions/ngo-places-proxy/index.ts
//
// Security & Policy Compliance:
// - Reads server secret GOOGLE_MAPS_SERVER_API_KEY via Deno.env (never exposes
//   service-role keys or server credentials to the browser).
// - Uses strict X-Goog-FieldMask to minimize API billing.
// - Never writes Google Places listings permanently into Supabase tables.
// ==============================================================================

// @ts-expect-error Remote Deno std import resolved in Supabase Edge Runtime
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';

declare const Deno: {
  env: { get: (key: string) => string | undefined };
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
};

const SEARCH_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.addressComponents',
  'places.location',
  'places.nationalPhoneNumber',
  'places.internationalPhoneNumber',
  'places.websiteUri',
  'places.primaryTypeDisplayName',
  'places.types',
  'places.googleMapsUri',
  'places.businessStatus',
  'nextPageToken',
].join(',');

const DETAILS_FIELD_MASK = [
  'id',
  'displayName',
  'formattedAddress',
  'addressComponents',
  'location',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'websiteUri',
  'regularOpeningHours.weekdayDescriptions',
  'primaryTypeDisplayName',
  'types',
  'googleMapsUri',
  'businessStatus',
  'editorialSummary',
].join(',');

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  const apiKey = (
    Deno.env.get('GOOGLE_MAPS_SERVER_API_KEY') ||
    Deno.env.get('GOOGLE_PLACES_API_KEY') ||
    ''
  ).trim();

  if (!apiKey) {
    return new Response(
      JSON.stringify({
        ngos: [],
        apiConfigured: false,
        message: 'GOOGLE_MAPS_SERVER_API_KEY is not configured in Supabase Edge Function secrets.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  }

  try {
    const url = new URL(req.url);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const placeId = String(url.searchParams.get('placeId') || body.placeId || '').replace(/^gplace-/, '').trim();

    if (placeId) {
      const detailRes = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': DETAILS_FIELD_MASK,
        },
      });
      const place = await detailRes.json().catch(() => ({}));
      if (!detailRes.ok || !place?.id) {
        return new Response(
          JSON.stringify({ ngo: null, apiConfigured: true, apiError: place?.error?.status || 'NOT_FOUND' }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
      return new Response(
        JSON.stringify({
          apiConfigured: true,
          ngo: {
            id: `gplace-${place.id}`,
            placeId: place.id,
            name: place.displayName?.text || 'External NGO Listing',
            address: place.formattedAddress || undefined,
            latitude: place.location?.latitude,
            longitude: place.location?.longitude,
            phone: place.nationalPhoneNumber || place.internationalPhoneNumber || undefined,
            website: place.websiteUri || undefined,
            googleMapsUri: place.googleMapsUri || undefined,
            dataSource: 'google_places',
            listingType: 'external_listing',
            verificationStatus: 'source_listed',
            govRegistrationVerified: false,
          },
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const q = String(url.searchParams.get('q') || body.q || '').trim();
    const city = String(url.searchParams.get('city') || body.city || '').trim();
    const state = String(url.searchParams.get('state') || body.state || '').trim();
    const pincode = String(url.searchParams.get('pincode') || body.pincode || '').trim();
    const lat = Number(url.searchParams.get('lat') ?? body.lat);
    const lng = Number(url.searchParams.get('lng') ?? body.lng);
    const radiusKm = Number(url.searchParams.get('radiusKm') ?? body.radiusKm);
    const pageToken = String(url.searchParams.get('pageToken') || body.pageToken || '').trim();

    const queryParts = [
      q || 'NGO food bank community kitchen food donation hunger relief charitable organization',
      city,
      pincode,
      state,
      'India',
    ].filter(Boolean);

    const requestBody: Record<string, unknown> = {
      textQuery: queryParts.join(' '),
      regionCode: 'IN',
      languageCode: 'en',
      pageSize: 20,
    };

    if (pageToken) requestBody.pageToken = pageToken;
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98) {
      const radiusMeters = Math.min(50_000, Math.max(1_000, (Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : 10) * 1000));
      requestBody.locationBias = {
        circle: { center: { latitude: lat, longitude: lng }, radius: radiusMeters },
      };
    }

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': SEARCH_FIELD_MASK,
      },
      body: JSON.stringify(requestBody),
    });

    const data = await res.json().catch(() => ({}));
    if (res.status === 429 || data?.error?.status === 'RESOURCE_EXHAUSTED') {
      return new Response(
        JSON.stringify({ quotaExceeded: true, apiConfigured: true, ngos: [], message: 'Google Places API quota reached.' }),
        { status: 429, headers: CORS_HEADERS }
      );
    }
    if (!res.ok) {
      return new Response(
        JSON.stringify({
          ngos: [],
          apiConfigured: true,
          apiError: data?.error?.status || `HTTP_${res.status}`,
          apiErrorMessage: data?.error?.message || 'Google Places API unavailable.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    const places = Array.isArray(data.places) ? data.places : [];
    const ngos = places
      .filter((p: any) => p?.id && p?.displayName?.text)
      .map((p: any) => ({
        id: `gplace-${p.id}`,
        placeId: p.id,
        name: p.displayName.text,
        description: p.primaryTypeDisplayName?.text ? `${p.primaryTypeDisplayName.text} listed on Google Maps.` : undefined,
        categories: ['food_distribution', 'general_charity'],
        address: p.formattedAddress || undefined,
        latitude: p.location?.latitude,
        longitude: p.location?.longitude,
        phone: p.nationalPhoneNumber || p.internationalPhoneNumber || undefined,
        website: p.websiteUri || undefined,
        googleMapsUri: p.googleMapsUri || undefined,
        sourceName: 'Google Places',
        sourceUrl: p.googleMapsUri || undefined,
        dataSource: 'google_places',
        listingType: 'external_listing',
        verificationStatus: 'source_listed',
        govRegistrationVerified: false,
      }));

    return new Response(
      JSON.stringify({ ngos, nextPageToken: data.nextPageToken || null, apiConfigured: true, source: 'google_places' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ngos: [], error: 'EDGE_ERROR', message: err instanceof Error ? err.message : 'Unknown error' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
});
