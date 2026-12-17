import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize2 } from 'lucide-react';
import React, { useEffect, useRef } from 'react';
import { Branch, Shipment } from '../lib/types';

interface SupplyChainMapProps {
  branches: Branch[];
  shipments: Shipment[];
  selectedShipmentId: string;
  onSelectShipment: (shipmentId: string) => void;
}

function getTruckStatusColor(s: Shipment): string {
  if (s.breakdownActive || s.delayRiskScore >= 70 || s.anomaly === 'BREAKDOWN') {
    return '#EF4444'; // Crimson critical
  }
  if (s.reroutedByAgent || s.network_status === 'PACKET_LOSS' || s.anomaly !== 'NORMAL') {
    return '#F59E0B'; // Electric amber
  }
  return '#10B981'; // Emerald nominal
}

function createBranchDivIcon(branch: Branch): L.DivIcon {
  const isDispatching = branch.status === 'DISPATCHING';
  const ringColor = isDispatching ? '#F59E0B' : '#38BDF8';
  const bg = isDispatching ? 'rgba(245, 158, 11, 0.16)' : 'rgba(15, 23, 42, 0.92)';

  return L.divIcon({
    className: 'dm-branch-marker',
    iconSize: [74, 34],
    iconAnchor: [37, 17],
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        gap:5px;
        padding:3px 7px;
        border-radius:5px;
        background:${bg};
        border:1px solid ${ringColor};
        color:#F8FAFC;
        font-family:'JetBrains Mono',monospace;
        font-size:10px;
        font-weight:600;
        white-space:nowrap;
        box-shadow:0 4px 12px rgba(0,0,0,0.45);
      ">
        <span style="width:6px;height:6px;border-radius:1px;background:${ringColor};display:inline-block;"></span>
        <span>${branch.id}</span>
      </div>
    `,
  });
}

function createTruckDivIcon(shipment: Shipment, isSelected: boolean): L.DivIcon {
  const color = getTruckStatusColor(shipment);
  const border = isSelected ? '#F8FAFC' : color;
  const ringShadow = isSelected
    ? `0 0 0 3px rgba(248, 250, 252, 0.25), 0 6px 14px rgba(0,0,0,0.6)`
    : `0 4px 10px rgba(0,0,0,0.55)`;

  return L.divIcon({
    className: 'dm-truck-marker',
    iconSize: [86, 30],
    iconAnchor: [43, 15],
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        gap:5px;
        padding:4px 8px;
        border-radius:6px;
        background:#0B1220;
        border:1.5px solid ${border};
        color:#F8FAFC;
        font-family:'JetBrains Mono',monospace;
        font-size:10.5px;
        font-weight:600;
        white-space:nowrap;
        box-shadow:${ringShadow};
        cursor:pointer;
      ">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
          <path d="M15 18H9"/>
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
          <circle cx="17" cy="18" r="2"/>
          <circle cx="7" cy="18" r="2"/>
        </svg>
        <span>${shipment.id}</span>
      </div>
    `,
  });
}

export const SupplyChainMap: React.FC<SupplyChainMapProps> = ({
  branches,
  shipments,
  selectedShipmentId,
  onSelectShipment,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const branchLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const truckMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectShipment);
  onSelectRef.current = onSelectShipment;

  // Initialize Leaflet Map once on client mount
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [41.9, -76.4],
      zoom: 6,
      zoomControl: true,
      attributionControl: true,
    });

    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
    const cartoKey = env.VITE_CARTO_API_KEY;
    const tileUrl = cartoKey
      ? `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`
      : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

    L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 18,
    }).addTo(map);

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
    };
  }, []);

  // Render Dunder Mifflin Branch Nodes
  useEffect(() => {
    const layer = branchLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const b of branches) {
      const marker = L.marker([b.lat, b.lng], {
        icon: createBranchDivIcon(b),
        zIndexOffset: 100,
      });

      marker.bindPopup(`
        <div style="min-width:185px;font-family:'DM Sans',sans-serif;">
          <div style="font-weight:700;font-size:13px;color:#F8FAFC;margin-bottom:2px;">${b.name}</div>
          <div style="font-size:11px;color:#94A3B8;margin-bottom:8px;">Manager: ${b.manager}</div>
          <div style="display:flex;justify-content:space-between;font-size:11px;border-top:1px solid #1E293B;padding-top:6px;">
            <span style="color:#94A3B8;">Paper Stock</span>
            <span style="font-family:'JetBrains Mono',monospace;color:#10B981;font-weight:600;">${b.inventoryReams.toLocaleString()} reams</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:4px;">
            <span style="color:#94A3B8;">Standby Trucks</span>
            <span style="font-family:'JetBrains Mono',monospace;color:#F8FAFC;font-weight:600;">${b.backupTrucksAvailable} units</span>
          </div>
        </div>
      `);

      marker.addTo(layer);
    }
  }, [branches]);

  // Render Primary Planned Routes, Dashed Amber Reroutes, and Backup Dispatch Lines
  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const s of shipments) {
      const isSelected = s.id === selectedShipmentId;
      const primaryCoords = s.plannedRoute.map((p) => [p.lat, p.lng] as [number, number]);

      // Solid primary corridor
      L.polyline(primaryCoords, {
        color: s.reroutedByAgent
          ? '#475569'
          : isSelected
            ? '#38BDF8'
            : '#334155',
        weight: isSelected && !s.reroutedByAgent ? 3 : 2,
        opacity: s.reroutedByAgent ? 0.45 : isSelected ? 0.9 : 0.65,
      }).addTo(layer);

      // Dashed electric amber AI alternate reroute
      if (s.alternateRoute && s.alternateRoute.length > 1) {
        const altCoords = s.alternateRoute.map((p) => [p.lat, p.lng] as [number, number]);
        L.polyline(altCoords, {
          color: '#F59E0B',
          weight: isSelected ? 3.8 : 2.8,
          opacity: 0.95,
          dashArray: '8, 7',
        }).addTo(layer);
      }

      // Backup truck dispatch corridor from recovery branch
      if (s.backupDispatchRoute && s.backupDispatchRoute.waypoints.length > 1) {
        const backupCoords = s.backupDispatchRoute.waypoints.map(
          (p) => [p.lat, p.lng] as [number, number]
        );
        L.polyline(backupCoords, {
          color: '#10B981',
          weight: 2.5,
          opacity: 0.85,
          dashArray: '4, 6',
        }).addTo(layer);
      }
    }
  }, [shipments, selectedShipmentId]);

  // Update Truck Positions Smoothly without flickering markers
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
      const icon = createTruckDivIcon(s, isSelected);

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
  }, [shipments, selectedShipmentId]);

  const handleFitFleet = () => {
    const map = mapRef.current;
    if (!map || branches.length === 0) return;
    const bounds = L.latLngBounds(branches.map((b) => [b.lat, b.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [45, 45] });
  };

  return (
    <div className="relative h-full w-full min-h-[420px] bg-[#0B1220]">
      <div ref={containerRef} className="h-full w-full z-0" />

      {/* Top-right Map Utility Bar */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-2">
        <button
          type="button"
          onClick={handleFitFleet}
          className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0F172A]/95 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <Maximize2 className="h-3.5 w-3.5 text-slate-400" />
          <span>Fit Network</span>
        </button>
      </div>

      {/* Bottom-left Fleet Corridor Selector & Map Key */}
      <div className="absolute bottom-3 left-3 right-3 z-[400] flex flex-wrap items-end justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-md border border-slate-800 bg-[#0F172A]/95 p-1.5">
          {shipments.map((s) => {
            const isSelected = s.id === selectedShipmentId;
            const dotColor = getTruckStatusColor(s);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectShipment(s.id)}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-slate-800 text-slate-50 border border-slate-600'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-xs shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{s.id}</span>
                <span className="text-[10px] text-slate-500">
                  {s.delayRiskScore}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="pointer-events-auto hidden sm:flex items-center gap-3 rounded-md border border-slate-800 bg-[#0F172A]/95 px-3 py-1.5 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-4 bg-sky-400" />
            Planned Route
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-amber-400" />
            AI Reroute
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-emerald-400" />
            Backup Dispatch
          </span>
        </div>
      </div>
    </div>
  );
};

export default SupplyChainMap;
