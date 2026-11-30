import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import { divIcon } from 'leaflet';
import {
  Building2, Search, MapPin, ShieldCheck, MessageSquare,
  HeartHandshake, Navigation, List, Map as MapIcon, X, Clock, Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { CommunityPortalService } from '../../services/communityPortal';
import type { VerifiedNGODirectoryItem } from '../../types';
import 'leaflet/dist/leaflet.css';
import '../../styles/leaflet-fix.css';
import styles from './CommunityPortal.module.css';

function createNgoMarkerIcon(isVerified: boolean) {
  return divIcon({
    html: `<div style="width:34px;height:34px;background:${isVerified ? '#194D3A' : '#F45100'};border-radius:50%;border:3px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:13px;">NGO</div>`,
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

export default function CommunityFindNgosPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [ngos, setNgos] = useState<VerifiedNGODirectoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [cityFilter, setCityFilter] = useState(user?.location?.city || '');
  const [onlyVerified, setOnlyVerified] = useState(false);
  const [radiusKm, setRadiusKm] = useState<string>('50');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [selectedNgo, setSelectedNgo] = useState<VerifiedNGODirectoryItem | null>(null);
  const [busyNgoId, setBusyNgoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await CommunityPortalService.getVerifiedNgosDirectory({
        query,
        city: cityFilter,
        onlyVerified,
        lat: coords?.lat,
        lng: coords?.lng,
        radiusKm: coords && radiusKm ? Number(radiusKm) : undefined,
      });
      setNgos(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load NGO directory.');
    } finally {
      setLoading(false);
    }
  }, [query, cityFilter, onlyVerified, coords, radiusKm]);

  useEffect(() => {
    const timer = setTimeout(loadDirectory, 200);
    return () => clearTimeout(timer);
  }, [loadDirectory]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setError('Location services are not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setCityFilter('');
      },
      () => {
        setError('Location permission was denied. You can still filter NGOs by city or name.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleMessageNgo = async (ngo: VerifiedNGODirectoryItem) => {
    setBusyNgoId(ngo.id);
    setError(null);
    try {
      const convId = await CommunityPortalService.openSupportConversation(ngo.id);
      navigate(`/chat/${convId}`);
    } catch (err: any) {
      setError(err?.message || 'Unable to open chat with NGO.');
    } finally {
      setBusyNgoId(null);
    }
  };

  const mapNgos = ngos.filter((n) => typeof n.latitude === 'number' && typeof n.longitude === 'number');
  const mapCenter: [number, number] = coords
    ? [coords.lat, coords.lng]
    : mapNgos.length > 0
      ? [mapNgos[0].latitude!, mapNgos[0].longitude!]
      : [28.6139, 77.2090];

  return (
    <div className={styles.page}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.pageTitle}>Find Nearby NGOs</h1>
          <p className={styles.pageSub}>
            Real ShareBite NGO accounts operating food rescue, shelters, and community drives across India.
          </p>
        </div>
        <div className={styles.tabs}>
          <button
            type="button"
            className={`${styles.tabBtn} ${viewMode === 'list' ? styles.tabBtnActive : ''}`}
            onClick={() => setViewMode('list')}
          >
            <List size={14} /> List View
          </button>
          <button
            type="button"
            className={`${styles.tabBtn} ${viewMode === 'map' ? styles.tabBtnActive : ''}`}
            onClick={() => setViewMode('map')}
          >
            <MapIcon size={14} /> Map View
          </button>
        </div>
      </div>

      {error && <div className={styles.alertErr}>{error}</div>}

      {/* Filter Bar */}
      <section className={styles.card}>
        <div className={styles.filterBar}>
          <div style={{ flex: '1 1 240px', position: 'relative' }}>
            <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: '#9CA3AF' }} />
            <input
              type="text"
              placeholder="Search NGO name, area, or city..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={styles.input}
              style={{ paddingLeft: 36 }}
            />
          </div>

          <input
            type="text"
            placeholder="Filter by city..."
            value={cityFilter}
            onChange={(e) => setCityFilter(e.target.value)}
            className={styles.input}
            style={{ width: 170 }}
          />

          <select
            value={radiusKm}
            onChange={(e) => setRadiusKm(e.target.value)}
            className={styles.select}
            style={{ width: 150 }}
            aria-label="Maximum distance"
          >
            <option value="10">Within 10 km</option>
            <option value="25">Within 25 km</option>
            <option value="50">Within 50 km</option>
            <option value="">Any distance</option>
          </select>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={onlyVerified}
              onChange={(e) => setOnlyVerified(e.target.checked)}
              style={{ accentColor: '#194D3A' }}
            />
            Verified NGOs only
          </label>

          <button type="button" onClick={handleLocateMe} className={styles.secondaryBtn}>
            <Navigation size={14} /> {coords ? 'Location Active' : 'Use My Location'}
          </button>
        </div>
      </section>

      {loading ? (
        <div className={styles.card}>Loading ShareBite NGOs...</div>
      ) : ngos.length === 0 ? (
        <div className={styles.card}>
          <p style={{ margin: 0, color: '#4B5563' }}>
            No matching ShareBite NGOs found for your current filter. Try clearing the city/distance filter or switching off Verified Only.
          </p>
        </div>
      ) : viewMode === 'map' ? (
        <section className={styles.card}>
          <div style={{ height: 460, borderRadius: 16, overflow: 'hidden', border: '1px solid #E5DFD3' }}>
            <MapContainer center={mapCenter} zoom={coords ? 11 : 5} style={{ height: '100%', width: '100%' }}>
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {mapNgos.map((ngo) => (
                <Marker
                  key={ngo.id}
                  position={[ngo.latitude!, ngo.longitude!]}
                  icon={createNgoMarkerIcon(ngo.isVerified)}
                >
                  <Popup>
                    <strong>{ngo.organizationName}</strong>
                    <br />
                    {ngo.city || ngo.address}
                    <br />
                    {ngo.isVerified ? '✓ Verified NGO' : 'Registered ShareBite NGO'}
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
          </div>
          {mapNgos.length === 0 && (
            <p className={styles.pageSub} style={{ marginTop: 10 }}>
              Note: Registered NGOs without pinned GPS coordinates appear in List View.
            </p>
          )}
        </section>
      ) : (
        <div className={styles.grid3}>
          {ngos.map((ngo) => (
            <article key={ngo.id} className={styles.card} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className={styles.itemTop}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className={styles.statIcon} style={{ background: '#EAF4EC', color: '#194D3A', flexShrink: 0 }}>
                    <Building2 size={18} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15.5, color: '#194D3A' }}>{ngo.organizationName}</h3>
                    <div style={{ fontSize: 12.5, color: '#6B7280', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <MapPin size={12} /> {ngo.city || ngo.address || 'India'}
                      {ngo.distanceKm != null ? ` · ${ngo.distanceKm.toFixed(1)} km` : ''}
                    </div>
                  </div>
                </div>
                <span className={`${styles.badge} ${ngo.isVerified ? styles.badgeGreen : styles.badgeOrange}`}>
                  <ShieldCheck size={12} /> {ngo.isVerified ? 'Verified NGO' : 'Registered'}
                </span>
              </div>

              <p style={{ margin: 0, fontSize: 13, color: '#4B5563', lineHeight: 1.45, flex: 1 }}>
                {ngo.organizationDescription || 'Active ShareBite partner NGO supporting community food distribution and meal drives.'}
              </p>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, fontSize: 12, color: '#4B5563' }}>
                {ngo.operatingHours && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <Clock size={12} /> {ngo.operatingHours}
                  </span>
                )}
                {ngo.activeDrivesCount > 0 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#194D3A', fontWeight: 700 }}>
                    <Users size={12} /> {ngo.activeDrivesCount} active food drive(s)
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  style={{ flex: 1 }}
                  onClick={() => navigate(`/community/request-food?ngoId=${ngo.id}`)}
                >
                  <HeartHandshake size={14} /> Request Assistance
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => handleMessageNgo(ngo)}
                  disabled={busyNgoId === ngo.id}
                >
                  <MessageSquare size={14} /> Chat
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setSelectedNgo(ngo)}
                >
                  Profile
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* NGO Detail Modal */}
      {selectedNgo && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 60,
          }}
        >
          <div className={styles.card} style={{ maxWidth: 520, width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className={styles.headerRow}>
              <h2 className={styles.cardTitle} style={{ margin: 0 }}>{selectedNgo.organizationName}</h2>
              <button type="button" onClick={() => setSelectedNgo(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <span className={`${styles.badge} ${selectedNgo.isVerified ? styles.badgeGreen : styles.badgeOrange}`} style={{ alignSelf: 'flex-start' }}>
              <ShieldCheck size={12} /> {selectedNgo.isVerified ? 'ShareBite Verified NGO' : 'Registered ShareBite NGO'}
            </span>
            <p style={{ margin: 0, fontSize: 13.5, color: '#374151', lineHeight: 1.5 }}>
              {selectedNgo.organizationDescription || 'Registered ShareBite partner supporting surplus food rescue and local community meal programs.'}
            </p>
            <div style={{ fontSize: 13, color: '#4B5563', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div><strong>City / Service Area:</strong> {selectedNgo.city || 'India'} {selectedNgo.address ? `— ${selectedNgo.address}` : ''}</div>
              {selectedNgo.operatingHours && <div><strong>Operating Hours:</strong> {selectedNgo.operatingHours}</div>}
              {selectedNgo.dailyCapacity != null && <div><strong>Daily Capacity:</strong> ~{selectedNgo.dailyCapacity} meals/day</div>}
              {selectedNgo.preferredFoodTypes.length > 0 && (
                <div><strong>Supported Food Types:</strong> {selectedNgo.preferredFoodTypes.join(', ')}</div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                className={styles.primaryBtn}
                style={{ flex: 1 }}
                onClick={() => navigate(`/community/request-food?ngoId=${selectedNgo.id}`)}
              >
                <HeartHandshake size={14} /> Request Assistance
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => handleMessageNgo(selectedNgo)}
              >
                <MessageSquare size={14} /> Message NGO
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
