import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Circle,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import { divIcon, latLngBounds } from 'leaflet';
import {
  Plus,
  Minus,
  Crosshair,
  Navigation,
  MapPin,
  Phone,
  Globe,
  ShieldCheck,
  CheckCircle2,
  Eye,
  HeartHandshake,
  X,
  Search,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  getConfiguredGoogleMapsKey,
  loadGoogleMapsApi,
} from '../../lib/googleMapsLoader';
import { LocationService, type RoadRouteResult } from '../../services/location';
import type { IndiaNGO } from '../../types';
import styles from './IntegratedNGOMap.module.css';
import 'leaflet/dist/leaflet.css';
import '../../styles/leaflet-fix.css';

export interface IntegratedNGOMapProps {
  ngos: IndiaNGO[];
  selectedId: string | null;
  onSelectNgo: (ngo: IndiaNGO | null) => void;
  onViewDetails: (ngo: IndiaNGO) => void;
  onRequestSupport?: (ngo: IndiaNGO) => void;
  userCoords: { latitude: number; longitude: number } | null;
  referenceCoords: { lat: number; lng: number } | null;
  radiusKm: number;
  onRequestUserLocation?: () => void;
  locatingUser?: boolean;
  onSearchThisArea?: (lat: number, lng: number, radiusKm: number) => void;
  height?: string;
  showSearchThisArea?: boolean;
}

export type MarkerColorKind = 'green' | 'orange' | 'grey';

export function getNgoMarkerKind(ngo: IndiaNGO): {
  kind: MarkerColorKind;
  color: string;
  registrationLabel: string;
  verificationLabel: string;
} {
  const isRegistered = ngo.listingType === 'sharebite_registered';
  const isAvailable = ngo.isAvailable !== false;
  const isVerified =
    isRegistered &&
    (ngo.isShareBiteVerified === true || ngo.verificationStatus === 'sharebite_verified');

  if (isRegistered && !isAvailable) {
    return {
      kind: 'grey',
      color: '#6B7280',
      registrationLabel: 'ShareBite Registered NGO',
      verificationLabel: 'Currently Unavailable',
    };
  }
  if (isRegistered && isVerified) {
    return {
      kind: 'green',
      color: '#194D3A',
      registrationLabel: 'ShareBite Registered NGO',
      verificationLabel: 'ShareBite Verified',
    };
  }
  if (isRegistered) {
    return {
      kind: 'orange',
      color: '#F45100',
      registrationLabel: 'ShareBite Registered NGO',
      verificationLabel: 'Verification Pending',
    };
  }
  return {
    kind: 'orange',
    color: '#F45100',
    registrationLabel: 'Publicly Listed NGO',
    verificationLabel: 'External Listing',
  };
}

interface MarkerCluster {
  id: string;
  lat: number;
  lng: number;
  items: IndiaNGO[];
}

function clusterMappedNgos(items: IndiaNGO[], zoom: number): MarkerCluster[] {
  if (items.length <= 8 || zoom >= 14) {
    return items.map((item) => ({
      id: item.id,
      lat: item.latitude!,
      lng: item.longitude!,
      items: [item],
    }));
  }

  const cellDeg = zoom <= 6 ? 1.8 : zoom <= 9 ? 0.45 : zoom <= 11 ? 0.14 : 0.05;
  const buckets = new Map<string, IndiaNGO[]>();

  for (const ngo of items) {
    const gx = Math.floor((ngo.latitude! + 90) / cellDeg);
    const gy = Math.floor((ngo.longitude! + 180) / cellDeg);
    const key = `${gx}:${gy}`;
    const list = buckets.get(key) || [];
    list.push(ngo);
    buckets.set(key, list);
  }

  const clusters: MarkerCluster[] = [];
  for (const [key, group] of buckets.entries()) {
    const avgLat = group.reduce((s, n) => s + n.latitude!, 0) / group.length;
    const avgLng = group.reduce((s, n) => s + n.longitude!, 0) / group.length;
    clusters.push({
      id: group.length === 1 ? group[0].id : `cluster-${key}`,
      lat: avgLat,
      lng: avgLng,
      items: group,
    });
  }
  return clusters;
}

function createPinIcon(ngo: IndiaNGO, selected: boolean) {
  const { color } = getNgoMarkerKind(ngo);
  const scale = selected ? 'scale(1.24)' : 'scale(1)';
  const ring = selected ? '0 0 0 5px rgba(244,81,0,0.28), ' : '';
  return divIcon({
    className: '',
    html: `<div style="width:32px;height:32px;background:${color};border-radius:50% 50% 50% 0;transform:rotate(-45deg) ${scale};border:2.5px solid #fff;box-shadow:${ring}0 4px 12px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;transition:transform 0.18s ease;"><svg style="transform:rotate(45deg);width:14px;height:14px" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg></div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 32],
  });
}

function createClusterIcon(count: number) {
  return divIcon({
    className: '',
    html: `<div style="width:38px;height:38px;border-radius:50%;background:#194D3A;color:#fff;border:3px solid #fff;box-shadow:0 4px 14px rgba(25,77,58,0.4);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;">${count}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}

function createBlueUserIcon() {
  return divIcon({
    className: '',
    html: `<div style="width:20px;height:20px;background:#2563EB;border-radius:50%;border:3px solid #fff;box-shadow:0 0 0 7px rgba(37,99,235,0.24),0 4px 12px rgba(0,0,0,0.24)"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

// ─── Leaflet Controller (Auto-Fit, Zoom Sync & Pan Detection) ─────────────────

function LeafletController({
  mappedNgos,
  selectedNgo,
  userCoords,
  referenceCoords,
  routeCoords,
  zoomCommand,
  focusUserSeq,
  onZoomChange,
  onCenterMoved,
}: {
  mappedNgos: IndiaNGO[];
  selectedNgo: IndiaNGO | null;
  userCoords: { latitude: number; longitude: number } | null;
  referenceCoords: { lat: number; lng: number } | null;
  routeCoords: [number, number][] | null;
  zoomCommand: { seq: number; delta: number };
  focusUserSeq: number;
  onZoomChange: (zoom: number) => void;
  onCenterMoved: (lat: number, lng: number, zoom: number) => void;
}) {
  const map = useMap();
  const lastFittedSigRef = useRef<string>('');

  useMapEvents({
    zoomend: () => {
      onZoomChange(map.getZoom());
      const c = map.getCenter();
      onCenterMoved(c.lat, c.lng, map.getZoom());
    },
    moveend: () => {
      const c = map.getCenter();
      onCenterMoved(c.lat, c.lng, map.getZoom());
    },
  });

  useEffect(() => {
    if (zoomCommand.seq > 0) {
      map.setZoom(map.getZoom() + zoomCommand.delta);
    }
  }, [zoomCommand, map]);

  useEffect(() => {
    if (focusUserSeq > 0 && userCoords) {
      map.flyTo([userCoords.latitude, userCoords.longitude], 13, { duration: 0.65 });
    }
  }, [focusUserSeq, userCoords, map]);

  useEffect(() => {
    if (selectedNgo?.latitude != null && selectedNgo?.longitude != null) {
      map.flyTo([selectedNgo.latitude, selectedNgo.longitude], Math.max(map.getZoom(), 14), {
        duration: 0.55,
      });
    }
  }, [selectedNgo?.id, selectedNgo?.latitude, selectedNgo?.longitude, map]);

  useEffect(() => {
    if (routeCoords && routeCoords.length >= 2) {
      const bounds = latLngBounds(routeCoords);
      map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15 });
    }
  }, [routeCoords, map]);

  useEffect(() => {
    const sig = mappedNgos
      .slice(0, 20)
      .map((n) => n.id)
      .join('|') + (userCoords ? `@${userCoords.latitude.toFixed(2)},${userCoords.longitude.toFixed(2)}` : '');
    if (sig === lastFittedSigRef.current) return;
    lastFittedSigRef.current = sig;

    const points: [number, number][] = mappedNgos.map((n) => [n.latitude!, n.longitude!]);
    if (userCoords) {
      points.push([userCoords.latitude, userCoords.longitude]);
    } else if (referenceCoords) {
      points.push([referenceCoords.lat, referenceCoords.lng]);
    }

    if (points.length >= 2) {
      map.fitBounds(latLngBounds(points), { padding: [46, 46], maxZoom: 14 });
    } else if (points.length === 1) {
      map.flyTo(points[0], 13, { duration: 0.5 });
    }
  }, [mappedNgos, userCoords, referenceCoords, map]);

  return null;
}

// ─── Main Integrated Map Component ────────────────────────────────────────────

export default function IntegratedNGOMap({
  ngos,
  selectedId,
  onSelectNgo,
  onViewDetails,
  onRequestSupport,
  userCoords,
  referenceCoords,
  radiusKm,
  onRequestUserLocation,
  locatingUser = false,
  onSearchThisArea,
  height = 'calc(100vh - 190px)',
  showSearchThisArea = true,
}: IntegratedNGOMapProps) {
  const googleKey = useMemo(() => getConfiguredGoogleMapsKey(), []);
  const [engine, setEngine] = useState<'loading' | 'google' | 'fallback'>(() =>
    googleKey ? 'loading' : 'fallback'
  );
  const [engineNotice, setEngineNotice] = useState<string | null>(null);

  const [zoom, setZoom] = useState<number>(referenceCoords || userCoords ? 12 : 5);
  const [zoomCmd, setZoomCmd] = useState<{ seq: number; delta: number }>({ seq: 0, delta: 0 });
  const [focusUserSeq, setFocusUserSeq] = useState(0);

  const [pannedCenter, setPannedCenter] = useState<{ lat: number; lng: number; zoom: number } | null>(
    null
  );
  const [routeResult, setRouteResult] = useState<RoadRouteResult | null>(null);
  const [routeTargetId, setRouteTargetId] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  const googleHostRef = useRef<HTMLDivElement>(null);
  const googleMapRef = useRef<any>(null);
  const googleMarkersRef = useRef<any[]>([]);
  const googleRouteRef = useRef<any>(null);
  const lastGoogleBoundsSigRef = useRef<string>('');

  const mappedNgos = useMemo(
    () => ngos.filter((n) => typeof n.latitude === 'number' && typeof n.longitude === 'number'),
    [ngos]
  );

  const selectedNgo = useMemo(
    () => ngos.find((n) => n.id === selectedId) || null,
    [ngos, selectedId]
  );

  // Reset route if target NGO changed or disappears
  useEffect(() => {
    if (routeTargetId && selectedNgo?.id !== routeTargetId) {
      setRouteResult(null);
      setRouteTargetId(null);
    }
  }, [selectedNgo?.id, routeTargetId]);

  // Attempt Google Maps JS initialization
  useEffect(() => {
    if (!googleKey) {
      setEngine('fallback');
      return;
    }
    let active = true;
    loadGoogleMapsApi(googleKey).then((res) => {
      if (!active) return;
      if (res.ready) {
        setEngine('google');
        setEngineNotice(null);
      } else {
        setEngine('fallback');
        if (res.errorReason) setEngineNotice(res.errorReason);
      }
    });
    return () => {
      active = false;
    };
  }, [googleKey]);

  // Mount & synchronize Google Maps JS canvas when engine === 'google'
  useEffect(() => {
    if (engine !== 'google' || !googleHostRef.current || !window.google?.maps?.Map) return;

    const hostEl = googleHostRef.current;
    const gMaps = window.google.maps;

    const initLat = userCoords?.latitude ?? referenceCoords?.lat ?? mappedNgos[0]?.latitude ?? 22.5937;
    const initLng = userCoords?.longitude ?? referenceCoords?.lng ?? mappedNgos[0]?.longitude ?? 78.9629;

    const map = new gMaps.Map(hostEl, {
      center: { lat: initLat, lng: initLng },
      zoom: userCoords || referenceCoords ? 12 : 5,
      disableDefaultUI: true,
      clickableIcons: false,
      gestureHandling: 'greedy',
    });

    googleMapRef.current = map;

    const idleListener = map.addListener('idle', () => {
      const c = map.getCenter();
      if (!c) return;
      const currentZoom = map.getZoom() || 11;
      setZoom(currentZoom);
      setPannedCenter({ lat: c.lat(), lng: c.lng(), zoom: currentZoom });
    });

    // Guard against async Google Cloud billing/key error panels (.gm-err-container)
    const observer = new MutationObserver(() => {
      if (hostEl.querySelector('.gm-err-container')) {
        setEngine('fallback');
        setEngineNotice(
          'Google Maps billing/authorization is pending on this API key. Displaying interactive OpenStreetMap fallback.'
        );
      }
    });
    observer.observe(hostEl, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (gMaps.event && idleListener) gMaps.event.removeListener(idleListener);
      googleMarkersRef.current.forEach((m) => m.setMap(null));
      googleMarkersRef.current = [];
      if (googleRouteRef.current) googleRouteRef.current.setMap(null);
      googleMapRef.current = null;
    };
  }, [engine]);

  // Update Google Maps markers, clusters, auto-fit & route polyline
  useEffect(() => {
    if (engine !== 'google' || !googleMapRef.current || !window.google?.maps) return;
    const gMaps = window.google.maps;
    const map = googleMapRef.current;

    googleMarkersRef.current.forEach((m) => m.setMap(null));
    googleMarkersRef.current = [];

    if (userCoords) {
      const userMarker = new gMaps.Marker({
        position: { lat: userCoords.latitude, lng: userCoords.longitude },
        map,
        title: 'Your Current Location',
        zIndex: 999,
        icon: {
          path: gMaps.SymbolPath.CIRCLE,
          scale: 9,
          fillColor: '#2563EB',
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 3,
        },
      });
      googleMarkersRef.current.push(userMarker);
    }

    const clusters = clusterMappedNgos(mappedNgos, zoom);
    for (const cl of clusters) {
      if (cl.items.length > 1) {
        const marker = new gMaps.Marker({
          position: { lat: cl.lat, lng: cl.lng },
          map,
          label: { text: String(cl.items.length), color: '#FFFFFF', fontWeight: '700' },
          icon: {
            path: gMaps.SymbolPath.CIRCLE,
            scale: 16,
            fillColor: '#194D3A',
            fillOpacity: 0.95,
            strokeColor: '#FFFFFF',
            strokeWeight: 2.5,
          },
        });
        marker.addListener('click', () => {
          const b = new gMaps.LatLngBounds();
          cl.items.forEach((n) => b.extend({ lat: n.latitude!, lng: n.longitude! }));
          map.fitBounds(b, 50);
        });
        googleMarkersRef.current.push(marker);
      } else {
        const ngo = cl.items[0];
        const { color } = getNgoMarkerKind(ngo);
        const isSel = ngo.id === selectedId;
        const marker = new gMaps.Marker({
          position: { lat: ngo.latitude!, lng: ngo.longitude! },
          map,
          title: ngo.name,
          zIndex: isSel ? 950 : 100,
          icon: {
            path: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z',
            fillColor: color,
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: isSel ? 3 : 2,
            scale: isSel ? 1.8 : 1.45,
            anchor: new gMaps.Point(12, 22),
          },
        });
        marker.addListener('click', () => {
          onSelectNgo(ngo);
        });
        googleMarkersRef.current.push(marker);
      }
    }

    // Fit bounds on new search sets
    const sig = mappedNgos.slice(0, 20).map((n) => n.id).join('|');
    if (sig !== lastGoogleBoundsSigRef.current && mappedNgos.length > 0) {
      lastGoogleBoundsSigRef.current = sig;
      const bounds = new gMaps.LatLngBounds();
      mappedNgos.forEach((n) => bounds.extend({ lat: n.latitude!, lng: n.longitude! }));
      if (userCoords) bounds.extend({ lat: userCoords.latitude, lng: userCoords.longitude });
      map.fitBounds(bounds, 50);
    }

    // Route Polyline
    if (googleRouteRef.current) {
      googleRouteRef.current.setMap(null);
      googleRouteRef.current = null;
    }
    if (routeResult && routeResult.coordinates.length >= 2) {
      const poly = new gMaps.Polyline({
        path: routeResult.coordinates.map(([lat, lng]) => ({ lat, lng })),
        geodesic: true,
        strokeColor: '#2563EB',
        strokeOpacity: 0.9,
        strokeWeight: 4,
      });
      poly.setMap(map);
      googleRouteRef.current = poly;
    }
  }, [engine, mappedNgos, selectedId, userCoords, zoom, routeResult, onSelectNgo]);

  // Pan Google Map when selected card changes
  useEffect(() => {
    if (engine !== 'google' || !googleMapRef.current) return;
    if (selectedNgo?.latitude != null && selectedNgo?.longitude != null) {
      googleMapRef.current.panTo({ lat: selectedNgo.latitude, lng: selectedNgo.longitude });
      if ((googleMapRef.current.getZoom() || 10) < 14) {
        googleMapRef.current.setZoom(14);
      }
    }
  }, [engine, selectedNgo?.id, selectedNgo?.latitude, selectedNgo?.longitude]);

  const handleZoomDelta = (delta: number) => {
    if (engine === 'google' && googleMapRef.current) {
      googleMapRef.current.setZoom((googleMapRef.current.getZoom() || 11) + delta);
      return;
    }
    setZoomCmd((prev) => ({ seq: prev.seq + 1, delta }));
  };

  const handleCenterOnUser = () => {
    if (!userCoords) {
      onRequestUserLocation?.();
      return;
    }
    if (engine === 'google' && googleMapRef.current) {
      googleMapRef.current.panTo({ lat: userCoords.latitude, lng: userCoords.longitude });
      googleMapRef.current.setZoom(13);
      return;
    }
    setFocusUserSeq((s) => s + 1);
  };

  const handleGetDirections = useCallback(
    async (ngo: IndiaNGO) => {
      if (ngo.latitude == null || ngo.longitude == null) return;
      const originLat = userCoords?.latitude ?? referenceCoords?.lat;
      const originLng = userCoords?.longitude ?? referenceCoords?.lng;

      if (originLat == null || originLng == null) {
        onRequestUserLocation?.();
        return;
      }

      setRouteLoading(true);
      setRouteTargetId(ngo.id);
      try {
        const res = await LocationService.fetchRoadRoute(
          originLat,
          originLng,
          ngo.latitude,
          ngo.longitude
        );
        setRouteResult(res);
      } finally {
        setRouteLoading(false);
      }
    },
    [userCoords, referenceCoords, onRequestUserLocation]
  );

  const showSearchAreaPill = useMemo(() => {
    if (!showSearchThisArea || !onSearchThisArea || !pannedCenter) return false;
    const baseLat = referenceCoords?.lat ?? userCoords?.latitude;
    const baseLng = referenceCoords?.lng ?? userCoords?.longitude;
    if (baseLat == null || baseLng == null) return true;
    const movedKm = LocationService.calculateDistance(
      baseLat,
      baseLng,
      pannedCenter.lat,
      pannedCenter.lng
    );
    return movedKm >= 1.5;
  }, [showSearchThisArea, onSearchThisArea, pannedCenter, referenceCoords, userCoords]);

  const handleTriggerSearchThisArea = () => {
    if (!pannedCenter || !onSearchThisArea) return;
    const estimatedRadius = pannedCenter.zoom >= 13 ? 10 : pannedCenter.zoom >= 11 ? 25 : 50;
    onSearchThisArea(pannedCenter.lat, pannedCenter.lng, estimatedRadius);
    setPannedCenter(null);
  };

  const centerCoords: [number, number] = userCoords
    ? [userCoords.latitude, userCoords.longitude]
    : referenceCoords
    ? [referenceCoords.lat, referenceCoords.lng]
    : mappedNgos.length > 0
    ? [mappedNgos[0].latitude!, mappedNgos[0].longitude!]
    : [22.5937, 78.9629];

  const clusters = useMemo(() => clusterMappedNgos(mappedNgos, zoom), [mappedNgos, zoom]);
  const selectedKind = selectedNgo ? getNgoMarkerKind(selectedNgo) : null;
  const canRequestFoodSupport = Boolean(
    selectedNgo &&
      selectedNgo.listingType === 'sharebite_registered' &&
      selectedNgo.isAvailable !== false &&
      selectedNgo.sharebiteProfileId
  );

  return (
    <div className={styles.mapShell} style={{ height }} data-testid="integrated-ngo-map">
      {/* Top Overlay Controls */}
      <div className={styles.topControls}>
        <div className={styles.enginePill} title={engineNotice || undefined}>
          {engine === 'google' ? (
            <>
              <MapPin size={12} color="#194D3A" />
              <span>Google Maps</span>
            </>
          ) : (
            <>
              <AlertCircle size={12} color="#F45100" />
              <span>{engineNotice ? 'Interactive Map (Fallback)' : 'Interactive Map'}</span>
            </>
          )}
        </div>

        <div className={styles.topCenter}>
          {showSearchAreaPill && (
            <button
              type="button"
              className={styles.searchAreaBtn}
              onClick={handleTriggerSearchThisArea}
              data-testid="search-this-area-btn"
            >
              <Search size={13} /> Search This Area
            </button>
          )}

          {routeResult && selectedNgo && (
            <div className={styles.routeSummaryBar} data-testid="in-app-route-bar">
              <Navigation size={13} />
              <span>
                Route to {selectedNgo.name.slice(0, 26)}: {routeResult.distanceKm} km · ~
                {routeResult.durationMin} min
              </span>
              <button
                type="button"
                className={styles.clearRouteBtn}
                onClick={() => {
                  setRouteResult(null);
                  setRouteTargetId(null);
                }}
              >
                Clear
              </button>
            </div>
          )}
        </div>

        {/* Zoom & Location Controls */}
        <div className={styles.rightTools}>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => handleZoomDelta(1)}
            aria-label="Zoom in map"
            title="Zoom in"
          >
            <Plus size={16} />
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => handleZoomDelta(-1)}
            aria-label="Zoom out map"
            title="Zoom out"
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${userCoords ? styles.toolBtnActive : ''}`}
            onClick={handleCenterOnUser}
            disabled={locatingUser}
            aria-label="Center on my location"
            title="Use My Location"
          >
            {locatingUser ? <Loader2 size={15} className="animate-spin" /> : <Crosshair size={15} />}
          </button>
        </div>
      </div>

      {/* Primary Google Maps JS Canvas OR Seamless Embedded Interactive Map */}
      {engine === 'google' ? (
        <div ref={googleHostRef} className={styles.mapCanvas} />
      ) : (
        <MapContainer
          center={centerCoords}
          zoom={userCoords || referenceCoords ? 12 : 5}
          className={styles.mapCanvas}
          zoomControl={false}
        >
          <LeafletController
            mappedNgos={mappedNgos}
            selectedNgo={selectedNgo}
            userCoords={userCoords}
            referenceCoords={referenceCoords}
            routeCoords={routeResult?.coordinates || null}
            zoomCommand={zoomCmd}
            focusUserSeq={focusUserSeq}
            onZoomChange={setZoom}
            onCenterMoved={(lat, lng, z) => setPannedCenter({ lat, lng, zoom: z })}
          />
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />

          {/* Search Radius Ring */}
          {(userCoords || referenceCoords) && radiusKm > 0 && radiusKm < 500 && (
            <Circle
              center={[
                userCoords?.latitude ?? referenceCoords!.lat,
                userCoords?.longitude ?? referenceCoords!.lng,
              ]}
              radius={radiusKm * 1000}
              pathOptions={{
                color: '#194D3A',
                weight: 1.5,
                dashArray: '6 6',
                fillColor: '#194D3A',
                fillOpacity: 0.05,
              }}
            />
          )}

          {/* User Current Location Blue Marker */}
          {userCoords && (
            <Marker
              position={[userCoords.latitude, userCoords.longitude]}
              icon={createBlueUserIcon()}
            />
          )}

          {/* Clustered & Individual NGO Markers */}
          {clusters.map((cl) =>
            cl.items.length > 1 ? (
              <Marker
                key={cl.id}
                position={[cl.lat, cl.lng]}
                icon={createClusterIcon(cl.items.length)}
                eventHandlers={{
                  click: () => {
                    onSelectNgo(cl.items[0]);
                    handleZoomDelta(2);
                  },
                }}
              />
            ) : (
              <Marker
                key={cl.items[0].id}
                position={[cl.lat, cl.lng]}
                icon={createPinIcon(cl.items[0], cl.items[0].id === selectedId)}
                eventHandlers={{
                  click: () => onSelectNgo(cl.items[0]),
                }}
              />
            )
          )}

          {/* In-App Directions Polyline */}
          {routeResult && routeResult.coordinates.length >= 2 && (
            <Polyline
              positions={routeResult.coordinates}
              pathOptions={{ color: '#2563EB', weight: 4, opacity: 0.9 }}
            />
          )}
        </MapContainer>
      )}

      {/* Mobile Floating "Use My Location" Button */}
      {onRequestUserLocation && (
        <button
          type="button"
          className={`${styles.floatingLocateBtn} ${
            selectedNgo ? styles.floatingLocateBtnShifted : ''
          }`}
          onClick={handleCenterOnUser}
          disabled={locatingUser}
        >
          {locatingUser ? <Loader2 size={14} className="animate-spin" /> : <Crosshair size={14} />}
          <span>{userCoords ? 'My Location' : 'Use My Location'}</span>
        </button>
      )}

      {/* Rich Marker Info Popup / Mobile Bottom Sheet */}
      {selectedNgo && selectedKind && (
        <div className={styles.infoOverlay} data-testid="map-ngo-popup-card">
          <div className={styles.infoTop}>
            <h3 className={styles.infoTitle}>{selectedNgo.name}</h3>
            <button
              type="button"
              className={styles.closeInfoBtn}
              onClick={() => onSelectNgo(null)}
              aria-label="Close NGO popup"
            >
              <X size={14} />
            </button>
          </div>

          <div className={styles.infoBadges}>
            <span
              className={
                selectedKind.kind === 'green'
                  ? styles.badgeGreen
                  : selectedKind.kind === 'grey'
                  ? styles.badgeGrey
                  : styles.badgeOrange
              }
            >
              {selectedKind.kind === 'green' ? <CheckCircle2 size={11} /> : <ShieldCheck size={11} />}
              {selectedKind.registrationLabel}
            </span>
            <span
              className={
                selectedKind.kind === 'green'
                  ? styles.badgeGreen
                  : selectedKind.kind === 'grey'
                  ? styles.badgeGrey
                  : styles.badgeOrange
              }
            >
              {selectedKind.verificationLabel}
            </span>
          </div>

          {(selectedNgo.address || selectedNgo.city) && (
            <div className={styles.infoLine}>
              <MapPin size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {[selectedNgo.address, selectedNgo.city, selectedNgo.pincode]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </div>
          )}

          {selectedNgo.distanceKm != null && (
            <div className={styles.infoLine} style={{ color: '#194D3A', fontWeight: 700 }}>
              <Navigation size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{selectedNgo.distanceKm} km from selected location</span>
            </div>
          )}

          {selectedNgo.phone && (
            <div className={styles.infoLine}>
              <Phone size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <a href={`tel:${selectedNgo.phone}`}>{selectedNgo.phone}</a>
            </div>
          )}

          {selectedNgo.website && (
            <div className={styles.infoLine}>
              <Globe size={13} style={{ flexShrink: 0, marginTop: 2 }} />
              <a href={selectedNgo.website} target="_blank" rel="noopener noreferrer">
                {selectedNgo.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </a>
            </div>
          )}

          <div className={styles.infoActions}>
            <button
              type="button"
              className={styles.btnPrimary}
              style={{ flex: 1 }}
              onClick={() => onViewDetails(selectedNgo)}
              data-testid="popup-view-details-btn"
            >
              <Eye size={13} /> View Details
            </button>

            {selectedNgo.latitude != null && selectedNgo.longitude != null && (
              <button
                type="button"
                className={styles.btnSecondary}
                style={{ flex: 1 }}
                onClick={() => handleGetDirections(selectedNgo)}
                disabled={routeLoading}
                data-testid="popup-get-directions-btn"
              >
                {routeLoading ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Navigation size={13} />
                )}
                <span>Get Directions</span>
              </button>
            )}

            {canRequestFoodSupport && onRequestSupport && (
              <button
                type="button"
                className={styles.btnSupport}
                onClick={() => onRequestSupport(selectedNgo)}
                data-testid="popup-request-support-btn"
              >
                <HeartHandshake size={14} /> Request Food Support
              </button>
            )}
          </div>
        </div>
      )}

      {engine === 'google' && (
        <div className={styles.attributionBar}>Powered by Google Maps</div>
      )}
    </div>
  );
}
