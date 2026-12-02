import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, MapPin, Navigation, Phone, RefreshCw, Search, Star } from 'lucide-react';
import { getDistrictByName, KARNATAKA_DISTRICTS } from '../../shared/karnatakaDistricts';
import { haversineKm } from '../lib/api';
import type { DiscoveredHospital, Doctor, HospitalProfile, RouteSummaryInfo } from '../types';

export interface LatLngPoint {
  lat: number;
  lng: number;
  label?: string;
}

interface MapPolylineLike {
  setMap: (map: unknown) => void;
  setOptions: (opts: { strokeColor: string; strokeOpacity: number; strokeWeight: number }) => void;
}

interface LatLngLike {
  lat: (() => number) | number;
  lng: (() => number) | number;
}

const KARNATAKA_CENTER: LatLngPoint = {
  lat: 14.5204,
  lng: 75.7224,
  label: 'Karnataka Center',
};

function checkQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  if (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.includes('Quota')
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return true;
  }
  return false;
}

function stableHashIndex(str: string, mod: number): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return mod > 0 ? hash % mod : 0;
}

interface MapCenterSyncProps {
  selectedDistrict: string;
  origin: LatLngPoint | null;
  searchOutsideDistrict: boolean;
}

const MapCenterSync: React.FC<MapCenterSyncProps> = ({
  selectedDistrict,
  origin,
  searchOutsideDistrict,
}) => {
  const map = useMap();
  const prevDistrictRef = useRef<string>(selectedDistrict);

  useEffect(() => {
    if (!map) return;
    if (prevDistrictRef.current !== selectedDistrict) {
      prevDistrictRef.current = selectedDistrict;
      if (selectedDistrict === 'All') {
        map.panTo({ lat: KARNATAKA_CENTER.lat, lng: KARNATAKA_CENTER.lng });
        map.setZoom(7);
      } else {
        const d = getDistrictByName(selectedDistrict);
        map.panTo({ lat: d.lat, lng: d.lng });
        map.setZoom(12);
      }
      return;
    }

    if (!searchOutsideDistrict && origin && selectedDistrict === 'All') {
      map.panTo({ lat: origin.lat, lng: origin.lng });
      map.setZoom(12);
    }
  }, [map, selectedDistrict, origin?.lat, origin?.lng, searchOutsideDistrict]);

  return null;
};

interface HospitalMarkerProps {
  hospital: DiscoveredHospital;
  isSelected: boolean;
  isDestination: boolean;
  isRecommended: boolean;
  onSelect: (h: DiscoveredHospital) => void;
  onNavigate: (h: DiscoveredHospital) => void;
}

const HospitalMarker: React.FC<HospitalMarkerProps> = ({
  hospital,
  isSelected,
  isDestination,
  isRecommended,
  onSelect,
  onNavigate,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const pinBg = isDestination
    ? '#dc2626'
    : isRecommended
      ? '#0f766e'
      : '#1e293b';
  const pinBorder = isDestination
    ? '#991b1b'
    : isRecommended
      ? '#115e59'
      : '#0f172a';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: hospital.lat, lng: hospital.lng }}
        title={hospital.name}
        onClick={() => onSelect(hospital)}
      >
        <Pin
          background={pinBg}
          borderColor={pinBorder}
          glyphColor="#ffffff"
          scale={isDestination || isSelected ? 1.25 : isRecommended ? 1.15 : 1.0}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={290} onCloseClick={() => onSelect(hospital)}>
          <div className="p-1 text-slate-900">
            <p className="text-[11px] font-semibold text-teal-700">
              {hospital.recordSource === 'verified_google_maps'
                ? 'Verified · Google Maps Place'
                : hospital.recordSource === 'verified_registry'
                  ? 'Verified · Clinical Registry'
                  : 'Demo Capacity Profile'}
            </p>
            <h4 className="font-semibold text-sm leading-snug mt-0.5">{hospital.name}</h4>
            <p className="text-xs text-slate-600 mt-1">{hospital.address}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              {hospital.rating !== null && (
                <span className="inline-flex items-center gap-1 font-medium text-slate-800 tabular-nums">
                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                  {hospital.rating.toFixed(1)} ({hospital.userRatingCount ?? 0})
                </span>
              )}
              {typeof hospital.distanceKm === 'number' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{hospital.distanceKm.toFixed(1)} km</span>
                </>
              )}
              {hospital.emergency24x7 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-teal-700 font-medium">24x7 Emergency</span>
                </>
              )}
            </div>
            {hospital.phone && (
              <p className="text-xs text-slate-600 mt-1.5 inline-flex items-center gap-1 font-mono">
                <Phone className="w-3 h-3" /> {hospital.phone}
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate(hospital)}
                className="px-2.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-md inline-flex items-center gap-1 transition-colors"
              >
                <Navigation className="w-3 h-3" />
                Get Directions
              </button>
              {hospital.googleMapsUri && (
                <a
                  href={hospital.googleMapsUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-teal-700 underline font-medium"
                >
                  Maps
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

interface RouteControllerProps {
  origin: LatLngPoint | null;
  destination: DiscoveredHospital | null;
  travelMode: 'DRIVING' | 'TWO_WHEELER' | 'WALKING';
  onRouteComputed: (summary: RouteSummaryInfo | null, error: string | null) => void;
}

const LiveRouteController: React.FC<RouteControllerProps> = ({
  origin,
  destination,
  travelMode,
  onRouteComputed,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<MapPolylineLike[]>([]);

  useEffect(() => {
    if (!routesLib || !map || !origin || !destination) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      onRouteComputed(null, null);
      return;
    }

    let cancelled = false;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    const request = {
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: destination.lat, lng: destination.lng },
      travelMode,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    };

    const RouteClass = (routesLib as unknown as {
      Route: { computeRoutes: (req: unknown) => Promise<{ routes?: Array<Record<string, unknown>> }> };
    }).Route;

    RouteClass.computeRoutes(request)
      .then((res) => {
        if (cancelled) return;
        const routes = res?.routes || [];
        if (routes.length === 0) {
          onRouteComputed(null, 'No driving route found between the selected coordinates.');
          return;
        }
        const primary = routes[0] as {
          createPolylines?: () => MapPolylineLike[];
          viewport?: unknown;
          distanceMeters?: number;
          durationMillis?: number;
          legs?: Array<{
            steps?: Array<{
              navigationInstruction?: { instructions?: string };
              instructions?: string;
              distanceMeters?: number;
            }>;
          }>;
        };

        if (typeof primary.createPolylines === 'function') {
          const lines = primary.createPolylines();
          lines.forEach((p) => {
            p.setOptions({
              strokeColor: '#0f766e',
              strokeOpacity: 0.9,
              strokeWeight: 5,
            });
            p.setMap(map);
          });
          polylinesRef.current = lines;
        }

        if (primary.viewport) {
          map.fitBounds(primary.viewport, 64);
        }

        const rawSteps = primary.legs?.[0]?.steps || [];
        const steps = rawSteps
          .map((s) => ({
            instruction:
              s.navigationInstruction?.instructions ||
              s.instructions ||
              'Continue along route',
            distanceMeters: Number(s.distanceMeters || 0),
          }))
          .filter((s) => s.instruction.length > 0)
          .slice(0, 12);

        onRouteComputed(
          {
            distanceMeters: Number(primary.distanceMeters || 0),
            durationMillis: Number(primary.durationMillis || 0),
            steps,
          },
          null
        );
      })
      .catch((err) => {
        if (cancelled) return;
        checkQuotaError(err);
        onRouteComputed(
          null,
          err instanceof Error ? err.message : 'Unable to compute route right now.'
        );
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, origin?.lat, origin?.lng, destination?.placeId, travelMode, onRouteComputed]);

  return null;
};

interface PlacesDiscoveryControllerProps {
  searchQuery: string;
  selectedDistrict: string;
  searchOutsideDistrict: boolean;
  origin: LatLngPoint | null;
  profiles: HospitalProfile[];
  doctors: Doctor[];
  refreshKey: number;
  onHospitalsDiscovered: (hospitals: DiscoveredHospital[], error: string | null, loading: boolean) => void;
}

const PlacesDiscoveryController: React.FC<PlacesDiscoveryControllerProps> = ({
  searchQuery,
  selectedDistrict,
  searchOutsideDistrict,
  origin,
  profiles,
  doctors,
  refreshKey,
  onHospitalsDiscovered,
}) => {
  const placesLib = useMapsLibrary('places');

  useEffect(() => {
    if (!placesLib || profiles.length === 0) return;

    let cancelled = false;
    onHospitalsDiscovered([], null, true);

    const distObj = selectedDistrict !== 'All' ? getDistrictByName(selectedDistrict) : null;
    const biasCenter =
      searchOutsideDistrict || !origin
        ? distObj
          ? { lat: distObj.lat, lng: distObj.lng }
          : { lat: KARNATAKA_CENTER.lat, lng: KARNATAKA_CENTER.lng }
        : { lat: origin.lat, lng: origin.lng };

    const scopeLabel =
      selectedDistrict === 'All'
        ? 'Karnataka, India'
        : `${selectedDistrict} district, Karnataka, India`;

    const effectiveQuery = searchQuery.trim()
      ? `${searchQuery.trim()} hospital clinic in ${scopeLabel}`
      : `hospital medical center in ${scopeLabel}`;

    const PlaceClass = (placesLib as unknown as {
      Place: {
        searchByText: (req: unknown) => Promise<{ places?: Array<Record<string, unknown>> }>;
      };
    }).Place;

    PlaceClass.searchByText({
      textQuery: effectiveQuery,
      fields: [
        'id',
        'displayName',
        'formattedAddress',
        'location',
        'rating',
        'userRatingCount',
        'nationalPhoneNumber',
        'regularOpeningHours',
        'googleMapsURI',
      ],
      locationBias: {
        center: biasCenter,
        radius: selectedDistrict === 'All' ? 50000 : 45000,
      },
      maxResultCount: 16,
      region: 'IN',
      language: 'en',
    })
      .then(async ({ places }) => {
        if (cancelled) return;
        const rawList = places || [];
        const mapped: DiscoveredHospital[] = [];

        const distProfiles =
          selectedDistrict !== 'All'
            ? profiles.filter((p) => p.district.toLowerCase() === selectedDistrict.toLowerCase())
            : profiles;
        const pool = distProfiles.length > 0 ? distProfiles : profiles;

        for (const p of rawList) {
          const loc = p.location as LatLngLike | undefined;
          if (!loc) continue;
          const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
          const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);

          if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          const placeId = String(p.id || `${lat},${lng}`);
          const linkedProfile =
            profiles.find((prof) => prof.google_place_id === placeId) ||
            pool[stableHashIndex(placeId, pool.length)];

          const matchingDocs = doctors.filter(
            (d) =>
              d.is_available_today &&
              (d.hospital_place_id === placeId ||
                d.hospital_profile_id === linkedProfile.id ||
                (selectedDistrict !== 'All' && d.district.toLowerCase() === selectedDistrict.toLowerCase()))
          );

          let isOpenNow: boolean | null = null;
          try {
            const pObj = p as { isOpen?: () => Promise<boolean | undefined> };
            if (typeof pObj.isOpen === 'function') {
              const openRes = await pObj.isOpen();
              if (typeof openRes === 'boolean') isOpenNow = openRes;
            }
          } catch {
            isOpenNow = null;
          }

          const refOrigin = origin || (distObj ? { lat: distObj.lat, lng: distObj.lng } : null);

          mapped.push({
            placeId,
            name: String(p.displayName || 'Karnataka Medical Facility'),
            address: String(p.formattedAddress || `${selectedDistrict === 'All' ? 'Karnataka' : selectedDistrict}, Karnataka`),
            district: selectedDistrict === 'All' ? linkedProfile.district : selectedDistrict,
            taluk: linkedProfile.taluk,
            lat,
            lng,
            rating: typeof p.rating === 'number' ? p.rating : null,
            userRatingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
            isOpenNow,
            phone: p.nationalPhoneNumber ? String(p.nationalPhoneNumber) : null,
            googleMapsUri: p.googleMapsURI ? String(p.googleMapsURI) : null,
            profileId: linkedProfile.id,
            tier: linkedProfile.tier,
            recordSource: 'verified_google_maps',
            specialties: linkedProfile.specialties,
            facilities: linkedProfile.facilities,
            availableBeds: linkedProfile.available_beds,
            icuBedsAvailable: linkedProfile.icu_beds_available,
            emergency24x7: linkedProfile.emergency_24x7,
            ambulanceAvailable: linkedProfile.ambulance_available,
            availableDoctorsCount: matchingDocs.length,
            distanceKm: refOrigin ? haversineKm(refOrigin.lat, refOrigin.lng, lat, lng) : undefined,
          });
        }

        mapped.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
        onHospitalsDiscovered(mapped, null, false);
      })
      .catch((err) => {
        if (cancelled) return;
        checkQuotaError(err);
        onHospitalsDiscovered(
          [],
          err instanceof Error ? err.message : 'Unable to fetch nearby Karnataka hospitals from Google Maps.',
          false
        );
      });

    return () => {
      cancelled = true;
    };
  }, [
    placesLib,
    searchQuery,
    selectedDistrict,
    searchOutsideDistrict,
    profiles.length,
    doctors.length,
    refreshKey,
    origin?.lat,
    origin?.lng,
    onHospitalsDiscovered,
  ]);

  return null;
};

export interface KarnatakaMapViewProps {
  origin: LatLngPoint | null;
  onManualOriginSelect?: (pt: LatLngPoint) => void;
  onRequestGps?: () => void;
  gpsStatus?: 'idle' | 'locating' | 'active' | 'denied' | 'error';
  gpsError?: string | null;
  selectedDistrict?: string;
  onDistrictChange?: (district: string) => void;
  searchOutsideDistrict?: boolean;
  profiles: HospitalProfile[];
  doctors: Doctor[];
  hospitals: DiscoveredHospital[];
  onHospitalsDiscovered: (hospitals: DiscoveredHospital[], error: string | null, loading: boolean) => void;
  selectedHospital: DiscoveredHospital | null;
  onSelectHospital: (h: DiscoveredHospital | null) => void;
  destinationHospital: DiscoveredHospital | null;
  onSetDestinationHospital: (h: DiscoveredHospital | null) => void;
  recommendedPlaceIds?: string[];
  searchQuery?: string;
  patientLabel?: string;
  allowMapClickOrigin?: boolean;
  heightClassName?: string;
}

export const KarnatakaMapView: React.FC<KarnatakaMapViewProps> = ({
  origin,
  onManualOriginSelect,
  onRequestGps,
  gpsStatus = 'idle',
  gpsError = null,
  selectedDistrict = 'Hassan',
  onDistrictChange,
  searchOutsideDistrict = false,
  profiles,
  doctors,
  hospitals,
  onHospitalsDiscovered,
  selectedHospital,
  onSelectHospital,
  destinationHospital,
  onSetDestinationHospital,
  recommendedPlaceIds = [],
  searchQuery = '',
  patientLabel = 'Your Live Location',
  allowMapClickOrigin = true,
  heightClassName = 'h-[440px] lg:h-[520px]',
}) => {
  const placesLib = useMapsLibrary('places');
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'TWO_WHEELER' | 'WALKING'>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummaryInfo | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [localityInput, setLocalityInput] = useState('');
  const [suggestions, setSuggestions] = useState<Array<{ label: string; placePrediction: unknown }>>([]);
  const [searchingLocality, setSearchingLocality] = useState(false);

  const activeDistrictObj = selectedDistrict !== 'All' ? getDistrictByName(selectedDistrict) : null;

  const handleRouteComputed = useCallback(
    (summary: RouteSummaryInfo | null, err: string | null) => {
      setRouteSummary(summary);
      setRouteError(err);
    },
    []
  );

  useEffect(() => {
    if (!placesLib || localityInput.trim().length < 2) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        setSearchingLocality(true);
        const placesAny = placesLib as unknown as {
          AutocompleteSessionToken: new () => unknown;
          AutocompleteSuggestion: {
            fetchAutocompleteSuggestions: (req: unknown) => Promise<{
              suggestions?: Array<{
                placePrediction?: {
                  text?: { text?: string };
                  toPlace: () => {
                    fetchFields: (opts: { fields: string[] }) => Promise<void>;
                    location?: LatLngLike;
                    formattedAddress?: string;
                    displayName?: string;
                  };
                };
              }>;
            }>;
          };
        };

        const sessionToken = new placesAny.AutocompleteSessionToken();
        const bias = activeDistrictObj
          ? { lat: activeDistrictObj.lat, lng: activeDistrictObj.lng }
          : { lat: KARNATAKA_CENTER.lat, lng: KARNATAKA_CENTER.lng };

        const res = await placesAny.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: `${localityInput.trim()}, ${selectedDistrict === 'All' ? 'Karnataka' : selectedDistrict}, Karnataka`,
          sessionToken,
          includedRegionCodes: ['in'],
          locationBias: {
            center: bias,
            radius: 50000,
          },
        });

        if (cancelled) return;
        const mapped = (res.suggestions || [])
          .filter((s) => s.placePrediction?.text?.text)
          .slice(0, 5)
          .map((s) => ({
            label: s.placePrediction!.text!.text!,
            placePrediction: s.placePrediction!,
          }));
        setSuggestions(mapped);
      } catch (err) {
        checkQuotaError(err);
      } finally {
        if (!cancelled) setSearchingLocality(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [placesLib, localityInput, selectedDistrict]);

  const handlePickSuggestion = async (item: { label: string; placePrediction: unknown }) => {
    try {
      const pred = item.placePrediction as {
        toPlace: () => {
          fetchFields: (opts: { fields: string[] }) => Promise<void>;
          location?: LatLngLike;
          formattedAddress?: string;
          displayName?: string;
        };
      };
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['location', 'formattedAddress', 'displayName'] });
      if (place.location && onManualOriginSelect) {
        const lat = typeof place.location.lat === 'function' ? place.location.lat() : Number(place.location.lat);
        const lng = typeof place.location.lng === 'function' ? place.location.lng() : Number(place.location.lng);
        onManualOriginSelect({
          lat,
          lng,
          label: place.displayName || place.formattedAddress || item.label,
        });
        setLocalityInput('');
        setSuggestions([]);
      }
    } catch (err) {
      checkQuotaError(err);
    }
  };

  const initialCenter = origin
    ? { lat: origin.lat, lng: origin.lng }
    : activeDistrictObj
      ? { lat: activeDistrictObj.lat, lng: activeDistrictObj.lng }
      : { lat: KARNATAKA_CENTER.lat, lng: KARNATAKA_CENTER.lng };

  return (
    <div className="space-y-4">
      {/* Location, District Selector & Fallback Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {onRequestGps && (
            <button
              type="button"
              onClick={onRequestGps}
              className="px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Crosshair className="w-4 h-4" />
              {gpsStatus === 'locating' ? 'Locating GPS...' : 'Use My Live GPS'}
            </button>
          )}

          {onDistrictChange && (
            <select
              value={selectedDistrict}
              onChange={(e) => onDistrictChange(e.target.value)}
              aria-label="Select Karnataka District"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              <option value="All">All 31 Districts (Karnataka)</option>
              {KARNATAKA_DISTRICTS.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name} ({d.hqCity})
                </option>
              ))}
            </select>
          )}

          <div className="text-xs text-slate-600">
            {origin ? (
              <div>
                <span className="font-medium text-slate-900">{origin.label || patientLabel}</span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span className="font-mono tabular-nums text-slate-600">
                  {origin.lat.toFixed(5)}, {origin.lng.toFixed(5)}
                </span>
              </div>
            ) : (
              <span className="text-amber-700 font-medium">
                {gpsError || 'Allow browser GPS, pick a district, search any Karnataka city/taluk, or click on the map.'}
              </span>
            )}
          </div>
        </div>

        {/* Fallback Area Search (Karnataka-wide) */}
        {onManualOriginSelect && (
          <div className="relative w-full xl:w-80">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localityInput}
                onChange={(e) => setLocalityInput(e.target.value)}
                placeholder="Search city, taluk, or area in Karnataka..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600 bg-slate-50"
              />
            </div>
            {(suggestions.length > 0 || searchingLocality) && (
              <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
                {searchingLocality && suggestions.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-slate-500">Searching Karnataka locations...</div>
                ) : (
                  suggestions.map((s, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handlePickSuggestion(s)}
                      className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 border-b last:border-b-0 border-slate-100 flex items-center gap-2"
                    >
                      <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                      <span className="truncate">{s.label}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Map + Route Summary Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        <div className={`${destinationHospital ? 'xl:col-span-8' : 'xl:col-span-12'} relative bg-slate-100 border border-slate-200 rounded-xl overflow-hidden ${heightClassName}`}>
          <GoogleMap
            defaultCenter={initialCenter}
            defaultZoom={selectedDistrict === 'All' ? 7 : 12}
            mapId="DEMO_MAP_ID"
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            onClick={(ev) => {
              if (allowMapClickOrigin && onManualOriginSelect && ev.detail?.latLng) {
                onManualOriginSelect({
                  lat: ev.detail.latLng.lat,
                  lng: ev.detail.latLng.lng,
                  label: `Selected Map Point (${selectedDistrict === 'All' ? 'Karnataka' : selectedDistrict})`,
                });
              }
            }}
            className="w-full h-full"
          >
            <MapCenterSync
              selectedDistrict={selectedDistrict}
              origin={origin}
              searchOutsideDistrict={searchOutsideDistrict}
            />

            <PlacesDiscoveryController
              searchQuery={searchQuery}
              selectedDistrict={selectedDistrict}
              searchOutsideDistrict={searchOutsideDistrict}
              origin={origin}
              profiles={profiles}
              doctors={doctors}
              refreshKey={refreshKey}
              onHospitalsDiscovered={onHospitalsDiscovered}
            />

            <LiveRouteController
              origin={origin}
              destination={destinationHospital}
              travelMode={travelMode}
              onRouteComputed={handleRouteComputed}
            />

            {/* Patient / Origin Marker */}
            {origin && (
              <AdvancedMarker position={{ lat: origin.lat, lng: origin.lng }} title={patientLabel}>
                <div className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 border-2 border-white shadow-md">
                  <div className="w-2.5 h-2.5 rounded-full bg-white" />
                </div>
              </AdvancedMarker>
            )}

            {/* Hospital Markers */}
            {hospitals.map((h) => (
              <HospitalMarker
                key={h.placeId}
                hospital={h}
                isSelected={selectedHospital?.placeId === h.placeId}
                isDestination={destinationHospital?.placeId === h.placeId}
                isRecommended={recommendedPlaceIds.includes(h.placeId)}
                onSelect={(hosp) => onSelectHospital(hosp)}
                onNavigate={(hosp) => onSetDestinationHospital(hosp)}
              />
            ))}
          </GoogleMap>

          {/* Compact Map Legend & Refresh */}
          <div className="absolute bottom-3 left-3 bg-white/95 backdrop-blur border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-700 flex flex-wrap items-center gap-3 shadow-sm">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-600 inline-block" />
              {patientLabel}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-teal-700 inline-block" />
              AI Recommended
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" />
              Destination
            </span>
            <button
              type="button"
              onClick={() => setRefreshKey((k) => k + 1)}
              className="ml-1 inline-flex items-center gap-1 text-teal-700 hover:text-teal-900 font-medium"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh Hospitals
            </button>
          </div>
        </div>

        {/* Turn-by-Turn Route Navigation Panel */}
        {destinationHospital && (
          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between max-h-[520px]">
            <div className="space-y-3 overflow-y-auto pr-1">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <p className="text-xs font-medium text-teal-700">Live Route Navigation</p>
                  <h4 className="font-semibold text-sm text-slate-900 mt-0.5">{destinationHospital.name}</h4>
                  <p className="text-xs text-slate-500 mt-0.5">{destinationHospital.address}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onSetDestinationHospital(null)}
                  className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded border border-slate-200 shrink-0"
                >
                  Clear
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(['DRIVING', 'TWO_WHEELER', 'WALKING'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTravelMode(mode)}
                    className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      travelMode === mode
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'DRIVING' ? 'Car / Ambulance' : mode === 'TWO_WHEELER' ? 'Two-Wheeler' : 'Walk'}
                  </button>
                ))}
              </div>

              {!origin ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
                  Enable GPS or pick a starting point in Karnataka to compute live turn-by-turn directions.
                </div>
              ) : routeError ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {routeError}
                </div>
              ) : routeSummary ? (
                <>
                  <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg">
                    <div>
                      <p className="text-xs text-slate-500">Route Distance</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                        {(routeSummary.distanceMeters / 1000).toFixed(2)} km
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Estimated Time</p>
                      <p className="text-lg font-bold font-mono tabular-nums text-teal-700">
                        {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min
                      </p>
                    </div>
                  </div>

                  {routeSummary.steps.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-semibold text-slate-700">Turn-by-Turn Directions</p>
                      <ol className="space-y-2">
                        {routeSummary.steps.map((step, i) => (
                          <li key={i} className="flex items-start gap-2.5 text-xs text-slate-700 pb-2 border-b border-slate-100 last:border-b-0">
                            <span className="font-mono tabular-nums text-slate-400 w-5 shrink-0">{i + 1}.</span>
                            <span className="flex-1 leading-relaxed">{step.instruction}</span>
                            {step.distanceMeters > 0 && (
                              <span className="font-mono tabular-nums text-slate-500 shrink-0">
                                {step.distanceMeters >= 1000
                                  ? `${(step.distanceMeters / 1000).toFixed(1)} km`
                                  : `${step.distanceMeters} m`}
                              </span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 text-xs text-slate-500">Calculating optimal route...</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const HassanMapView = KarnatakaMapView;
