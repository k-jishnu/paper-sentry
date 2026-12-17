import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, Maximize2, Navigation, Satellite } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { Branch, Shipment, ThemeMode } from '../lib/types';

export type MapLayerMode = 'satellite' | 'streets' | 'dark';

interface SupplyChainMapProps {
  branches: Branch[];
  shipments: Shipment[];
  selectedShipmentId: string;
  onSelectShipment: (shipmentId: string) => void;
  theme: ThemeMode;
}

const ESRI_WORLD_IMAGERY_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const ESRI_REFERENCE_LABELS_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const OSM_STREETS_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

function getCartoDarkOpsUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const cartoKey = env.VITE_CARTO_API_KEY;
  return cartoKey
    ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`
    : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
}

function getTruckStatusColor(s: Shipment, mapLayer: MapLayerMode, theme: ThemeMode): string {
  const lightSurface = mapLayer === 'streets' || (mapLayer !== 'satellite' && theme === 'light');
  if (s.breakdownActive || s.delayRiskScore >= 70 || s.anomaly === 'BREAKDOWN') {
    return lightSurface ? '#DC2626' : '#EF4444';
  }
  if (s.reroutedByAgent || s.network_status === 'PACKET_LOSS' || s.anomaly !== 'NORMAL') {
    return lightSurface ? '#D97706' : '#F59E0B';
  }
  return lightSurface ? '#059669' : '#10B981';
}

function createBranchDivIcon(branch: Branch, mapLayer: MapLayerMode, theme: ThemeMode): L.DivIcon {
  const useLightPill = mapLayer === 'streets' && theme === 'light';
  const isDispatching = branch.status === 'DISPATCHING';
  const ringColor = isDispatching
    ? useLightPill
      ? '#D97706'
      : '#F59E0B'
    : useLightPill
      ? '#0284C7'
      : '#38BDF8';

  const bg = useLightPill
    ? isDispatching
      ? 'rgba(254, 243, 199, 0.96)'
      : 'rgba(255, 255, 255, 0.96)'
    : isDispatching
      ? 'rgba(245, 158, 11, 0.22)'
      : 'rgba(9, 14, 26, 0.92)';

  const textColor = useLightPill ? '#0F172A' : '#F8FAFC';
  const shadow = '0 2px 8px rgba(0, 0, 0, 0.35)';

  return L.divIcon({
    className: 'dm-branch-marker',
    iconSize: [68, 28],
    iconAnchor: [34, 14],
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        gap:5px;
        padding:2px 7px;
        border-radius:4px;
        background:${bg};
        border:1.25px solid ${ringColor};
        color:${textColor};
        font-family:'JetBrains Mono',monospace;
        font-size:10px;
        font-weight:600;
        letter-spacing:0.02em;
        white-space:nowrap;
        box-shadow:${shadow};
      ">
        <span style="width:5px;height:5px;border-radius:1px;background:${ringColor};display:inline-block;"></span>
        <span>${branch.id}</span>
      </div>
    `,
  });
}

function createTruckDivIcon(
  shipment: Shipment,
  isSelected: boolean,
  mapLayer: MapLayerMode,
  theme: ThemeMode
): L.DivIcon {
  const useLightPill = mapLayer === 'streets' && theme === 'light';
  const color = getTruckStatusColor(shipment, mapLayer, theme);
  const border = isSelected ? (useLightPill ? '#0F172A' : '#F8FAFC') : color;
  const bg = useLightPill ? '#FFFFFF' : 'rgba(9, 14, 26, 0.95)';
  const textColor = useLightPill ? '#0F172A' : '#F8FAFC';
  const ringShadow = isSelected
    ? '0 0 0 2px rgba(245, 158, 11, 0.38), 0 4px 14px rgba(0, 0, 0, 0.48)'
    : '0 2px 8px rgba(0, 0, 0, 0.42)';

  const radarColor =
    shipment.breakdownActive || shipment.delayRiskScore >= 70
      ? 'rgba(239, 68, 68, 0.55)'
      : shipment.reroutedByAgent || shipment.network_status === 'PACKET_LOSS'
        ? 'rgba(245, 158, 11, 0.52)'
        : 'rgba(16, 185, 129, 0.48)';

  const showPulse = !shipment.breakdownActive;

  return L.divIcon({
    className: 'dm-truck-marker',
    iconSize: [86, 28],
    iconAnchor: [43, 14],
    html: `
      <div style="position:relative;display:inline-flex;align-items:center;justify-content:center;">
        ${
          showPulse
            ? `<span class="gps-radar-ring" style="border:1.5px solid ${radarColor};background:${radarColor.replace(/0\.\d+\)$/, '0.12)')};"></span>`
            : ''
        }
        <div style="
          position:relative;
          display:inline-flex;
          align-items:center;
          gap:5px;
          padding:3px 7px;
          border-radius:4px;
          background:${bg};
          border:1.25px solid ${border};
          color:${textColor};
          font-family:'JetBrains Mono',monospace;
          font-size:10px;
          font-weight:600;
          white-space:nowrap;
          box-shadow:${ringShadow};
          cursor:pointer;
        ">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
            <path d="M15 18H9"/>
            <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
            <circle cx="17" cy="18" r="2"/>
            <circle cx="7" cy="18" r="2"/>
          </svg>
          <span>${shipment.id}</span>
        </div>
      </div>
    `,
  });
}

export const SupplyChainMap: React.FC<SupplyChainMapProps> = ({
  branches,
  shipments,
  selectedShipmentId,
  onSelectShipment,
  theme,
}) => {
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('satellite');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.TileLayer | null>(null);
  const labelLayerRef = useRef<L.TileLayer | null>(null);
  const branchLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const truckMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectShipment);
  onSelectRef.current = onSelectShipment;

  // Initialize Leaflet Map once centered on India [21.1458, 79.0882], zoom 5
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [21.1458, 79.0882],
      zoom: 5,
      zoomControl: true,
      attributionControl: true,
    });

    const baseLayer = L.tileLayer(ESRI_WORLD_IMAGERY_URL, {
      attribution: '&copy; Esri World Imagery',
      maxZoom: 18,
    }).addTo(map);

    const labelLayer = L.tileLayer(ESRI_REFERENCE_LABELS_URL, {
      attribution: '&copy; Esri Boundaries & Places',
      maxZoom: 18,
      pane: 'overlayPane',
    }).addTo(map);

    baseLayerRef.current = baseLayer;
    labelLayerRef.current = labelLayer;
    branchLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const handleResize = () => {
      map.invalidateSize();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      truckMarkersRef.current.clear();
      map.remove();
      mapRef.current = null;
      baseLayerRef.current = null;
      labelLayerRef.current = null;
    };
  }, []);

  // Swap Google Maps-style Base + Overlay Tile Layers cleanly when mapLayer changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }
    if (labelLayerRef.current) {
      map.removeLayer(labelLayerRef.current);
      labelLayerRef.current = null;
    }

    if (mapLayer === 'satellite') {
      baseLayerRef.current = L.tileLayer(ESRI_WORLD_IMAGERY_URL, {
        attribution: '&copy; Esri World Imagery',
        maxZoom: 18,
      }).addTo(map);
      labelLayerRef.current = L.tileLayer(ESRI_REFERENCE_LABELS_URL, {
        attribution: '&copy; Esri Reference',
        maxZoom: 18,
      }).addTo(map);
      baseLayerRef.current.bringToBack();
    } else if (mapLayer === 'streets') {
      baseLayerRef.current = L.tileLayer(OSM_STREETS_URL, {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);
      baseLayerRef.current.bringToBack();
    } else {
      baseLayerRef.current = L.tileLayer(getCartoDarkOpsUrl(), {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 18,
      }).addTo(map);
      baseLayerRef.current.bringToBack();
    }
  }, [mapLayer]);

  // Render Indian Regional Hub Nodes
  useEffect(() => {
    const layer = branchLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const isLight = theme === 'light';
    const titleColor = isLight ? '#0F172A' : '#F8FAFC';
    const subColor = isLight ? '#64748B' : '#94A3B8';
    const borderColor = isLight ? '#E2E8F0' : '#1E293B';
    const stockColor = isLight ? '#059669' : '#10B981';

    for (const b of branches) {
      const marker = L.marker([b.lat, b.lng], {
        icon: createBranchDivIcon(b, mapLayer, theme),
        zIndexOffset: 100,
      });

      marker.bindPopup(`
        <div style="min-width:190px;font-family:'DM Sans',sans-serif;">
          <div style="font-weight:700;font-size:13px;color:${titleColor};margin-bottom:2px;">${b.name}</div>
          <div style="font-size:11px;color:${subColor};margin-bottom:8px;">Hub Lead: ${b.manager}</div>
          <div style="display:flex;justify-content:space-between;font-size:11px;border-top:1px solid ${borderColor};padding-top:6px;">
            <span style="color:${subColor};">Paper Stock</span>
            <span style="font-family:'JetBrains Mono',monospace;color:${stockColor};font-weight:600;">${b.inventoryReams.toLocaleString()} reams</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:4px;">
            <span style="color:${subColor};">Standby Trucks</span>
            <span style="font-family:'JetBrains Mono',monospace;color:${titleColor};font-weight:600;">${b.backupTrucksAvailable} units</span>
          </div>
        </div>
      `);

      marker.addTo(layer);
    }
  }, [branches, mapLayer, theme]);

  // Render Highway Corridors with Crisp Halo Under-Stroke, Dashed Amber Reroutes, and Backup Lines
  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const isStreetLight = mapLayer === 'streets';

    for (const s of shipments) {
      const isSelected = s.id === selectedShipmentId;
      const primaryCoords = s.plannedRoute.map((p) => [p.lat, p.lng] as [number, number]);

      // Subtle highway glow/casing under active primary route
      if (isSelected && !s.reroutedByAgent) {
        L.polyline(primaryCoords, {
          color: isStreetLight ? '#0F172A' : '#FFFFFF',
          weight: 7,
          opacity: isStreetLight ? 0.18 : 0.3,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layer);
      }

      L.polyline(primaryCoords, {
        color: s.reroutedByAgent
          ? isStreetLight
            ? '#64748B'
            : '#94A3B8'
          : isSelected
            ? isStreetLight
              ? '#0284C7'
              : '#38BDF8'
            : isStreetLight
              ? '#64748B'
              : '#94A3B8',
        weight: isSelected && !s.reroutedByAgent ? 3.5 : 2.2,
        opacity: s.reroutedByAgent ? 0.45 : isSelected ? 0.96 : 0.62,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);

      if (s.alternateRoute && s.alternateRoute.length > 1) {
        const altCoords = s.alternateRoute.map((p) => [p.lat, p.lng] as [number, number]);
        // Warm amber highway glow under dashed reroute line
        L.polyline(altCoords, {
          color: '#F59E0B',
          weight: isSelected ? 7.5 : 5.5,
          opacity: 0.28,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layer);

        L.polyline(altCoords, {
          color: isStreetLight ? '#D97706' : '#FBBF24',
          weight: isSelected ? 3.8 : 2.8,
          opacity: 0.98,
          dashArray: '8, 7',
          lineCap: 'round',
        }).addTo(layer);
      }

      if (s.backupDispatchRoute && s.backupDispatchRoute.waypoints.length > 1) {
        const backupCoords = s.backupDispatchRoute.waypoints.map(
          (p) => [p.lat, p.lng] as [number, number]
        );
        L.polyline(backupCoords, {
          color: '#10B981',
          weight: 5,
          opacity: 0.2,
        }).addTo(layer);

        L.polyline(backupCoords, {
          color: isStreetLight ? '#059669' : '#34D399',
          weight: 2.6,
          opacity: 0.92,
          dashArray: '4, 6',
        }).addTo(layer);
      }
    }
  }, [shipments, selectedShipmentId, mapLayer]);

  // Update Truck Positions Smoothly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeIds = new Set(shipments.map((s) => s.id));
    for (const [id, marker] of truckMarkersRef.current.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        truckMarkersRef.current.delete(id);
      }
    }

    for (const s of shipments) {
      const isSelected = s.id === selectedShipmentId;
      const existing = truckMarkersRef.current.get(s.id);
      const icon = createTruckDivIcon(s, isSelected, mapLayer, theme);

      if (existing) {
        existing.setLatLng([s.lat, s.lng]);
        existing.setIcon(icon);
        existing.setZIndexOffset(isSelected ? 500 : 250);
      } else {
        const marker = L.marker([s.lat, s.lng], {
          icon,
          zIndexOffset: isSelected ? 500 : 250,
        }).addTo(map);

        marker.on('click', () => {
          onSelectRef.current(s.id);
        });

        truckMarkersRef.current.set(s.id, marker);
      }
    }
  }, [shipments, selectedShipmentId, mapLayer, theme]);

  const handleFitFleet = () => {
    const map = mapRef.current;
    if (!map || branches.length === 0) return;
    const bounds = L.latLngBounds(branches.map((b) => [b.lat, b.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [45, 45] });
  };

  const layerOptions: Array<{ id: MapLayerMode; label: string; icon: React.ReactNode }> = [
    { id: 'satellite', label: 'Satellite', icon: <Satellite className="h-3 w-3" /> },
    { id: 'streets', label: 'GPS Streets', icon: <Navigation className="h-3 w-3" /> },
    { id: 'dark', label: 'Dark Ops', icon: <Layers className="h-3 w-3" /> },
  ];

  return (
    <div className="relative h-full w-full min-h-[420px] bg-slate-100 dark:bg-[#090E1A]">
      <div ref={containerRef} className="h-full w-full z-0" />

      {/* Top-right Map Layer Switcher + Fit India Network */}
      <div className="absolute top-3 right-3 z-[400] flex flex-wrap items-center justify-end gap-2">
        <div
          role="group"
          aria-label="Map layer switcher"
          className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#090E1A]/92 p-0.5 backdrop-blur-sm shadow-sm"
        >
          {layerOptions.map((opt) => {
            const active = mapLayer === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMapLayer(opt.id)}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                }`}
              >
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleFitFleet}
          className="inline-flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#090E1A]/92 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 backdrop-blur-sm transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shadow-sm"
        >
          <Maximize2 className="h-3 w-3 text-slate-500 dark:text-slate-400" />
          <span>Fit India Network</span>
        </button>
      </div>

      {/* Bottom-left Fleet Selector & Map Key */}
      <div className="absolute bottom-3 left-3 right-3 z-[400] flex flex-wrap items-end justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#090E1A]/92 p-1 backdrop-blur-sm shadow-sm">
          {shipments.map((s) => {
            const isSelected = s.id === selectedShipmentId;
            const dotColor = getTruckStatusColor(s, mapLayer, theme);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectShipment(s.id)}
                className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-mono font-medium transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-50 border border-slate-300 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{s.id}</span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500">
                  {s.delayRiskScore}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto hidden sm:flex items-center gap-3 rounded border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-[#090E1A]/92 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 backdrop-blur-sm shadow-sm">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-3.5 bg-sky-600 dark:bg-sky-400" />
            NH Planned
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-amber-600 dark:border-amber-400" />
            Reroute
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-emerald-600 dark:border-emerald-400" />
            Backup
          </span>
        </div>
      </div>
    </div>
  );
};

export default SupplyChainMap;
