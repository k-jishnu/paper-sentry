import { PackagePlus, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { haversineDistanceMiles } from '../lib/mlRiskEngine';
import { buildNewShipment, formatTruckShipmentId } from '../lib/mockData';
import { Branch, Shipment } from '../lib/types';

interface CreateShipmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  branches: Branch[];
  nextNumericId: number;
  onCreateShipment: (shipment: Shipment) => void;
}

export const CreateShipmentModal: React.FC<CreateShipmentModalProps> = ({
  isOpen,
  onClose,
  branches,
  nextNumericId,
  onCreateShipment,
}) => {
  const [originId, setOriginId] = useState<string>('SCR');
  const [destId, setDestId] = useState<string>('NSH');
  const [cargo, setCargo] = useState<string>('20lb Premium Copy Paper');
  const [reamsCount, setReamsCount] = useState<string>('5000');
  const [driver, setDriver] = useState<string>('Dwight Schrute');

  // Ensure destination differs from origin if origin changes to match destination
  useEffect(() => {
    if (originId === destId) {
      const fallback = branches.find((b) => b.id !== originId);
      if (fallback) setDestId(fallback.id);
    }
  }, [originId, destId, branches]);

  const originBranch = useMemo(
    () => branches.find((b) => b.id === originId) ?? branches[0],
    [branches, originId]
  );

  const destinationBranch = useMemo(
    () => branches.find((b) => b.id === destId) ?? branches[3] ?? branches[1],
    [branches, destId]
  );

  const generatedId = useMemo(
    () => formatTruckShipmentId(destinationBranch.id, nextNumericId),
    [destinationBranch.id, nextNumericId]
  );

  const estimatedMiles = useMemo(
    () =>
      Math.round(
        haversineDistanceMiles(
          { lat: originBranch.lat, lng: originBranch.lng },
          { lat: destinationBranch.lat, lng: destinationBranch.lng }
        ) * 1.18
      ),
    [originBranch, destinationBranch]
  );

  const estimatedEtaMins = useMemo(
    () => Math.max(20, Math.round((estimatedMiles / 62) * 60)),
    [estimatedMiles]
  );

  if (!isOpen) return null;

  const parsedReams = Math.max(100, Number(reamsCount) || 5000);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (originBranch.id === destinationBranch.id) return;

    const newShipment = buildNewShipment({
      originBranch,
      destinationBranch,
      cargo,
      reamsCount: parsedReams,
      driver,
      numericId: nextNumericId,
    });

    onCreateShipment(newShipment);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-shipment-title"
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4"
    >
      <div className="w-full max-w-3xl rounded-md border border-slate-800 bg-[#0D1422] text-slate-100 overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 bg-[#090E1A] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <PackagePlus className="h-4 w-4 text-amber-400 shrink-0" />
            <div>
              <h2 id="create-shipment-title" className="text-sm font-semibold text-slate-50">
                Register Paper Shipment
              </h2>
              <p className="text-[11px] text-slate-400">
                Assigns ID <span className="font-mono text-amber-400">{generatedId}</span> and
                dispatches onto the live corridor
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 2-Column Body: Form + Live Manifest Preview */}
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] divide-y md:divide-y-0 md:divide-x divide-slate-800">
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="sender-branch"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Sender Branch
                </label>
                <select
                  id="sender-branch"
                  value={originId}
                  onChange={(e) => setOriginId(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090E1A] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.city}, {b.state} ({b.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="receiver-branch"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Receiver Branch
                </label>
                <select
                  id="receiver-branch"
                  value={destId}
                  onChange={(e) => setDestId(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090E1A] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                >
                  {branches
                    .filter((b) => b.id !== originId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.city}, {b.state} ({b.id})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1.5fr_1fr] gap-3.5">
              <div>
                <label
                  htmlFor="paper-product"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Paper Product Description
                </label>
                <input
                  id="paper-product"
                  type="text"
                  required
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                  placeholder="e.g. A4 75 GSM Copier Paper"
                  className="w-full rounded border border-slate-700 bg-[#090E1A] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="reams-qty"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Quantity (Reams)
                </label>
                <input
                  id="reams-qty"
                  type="number"
                  min={100}
                  max={50000}
                  step={100}
                  required
                  value={reamsCount}
                  onChange={(e) => setReamsCount(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090E1A] px-3 py-2 text-xs font-mono text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="driver-name"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Assigned Driver
                </label>
                <input
                  id="driver-name"
                  type="text"
                  required
                  value={driver}
                  onChange={(e) => setDriver(e.target.value)}
                  className="w-full rounded border border-slate-700 bg-[#090E1A] px-3 py-2 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-[11px] font-medium text-slate-400 mb-1">
                  Generated Truck ID
                </span>
                <div className="rounded border border-slate-800 bg-[#090E1A] px-3 py-2 text-xs font-mono font-semibold text-amber-400">
                  {generatedId}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-800/80">
              <button
                type="button"
                onClick={onClose}
                className="rounded border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition-colors"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span>Create & Dispatch</span>
              </button>
            </div>
          </div>

          {/* Right Panel: Live Manifest Preview */}
          <div className="bg-[#090E1A] p-5 flex flex-col justify-between space-y-4">
            <div>
              <div className="text-xs font-semibold text-slate-100">
                Manifest Preview
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Live telemetry stream starts on dispatch
              </div>

              <div className="mt-4 divide-y divide-slate-800/80 text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-400">Truck ID</span>
                  <span className="font-mono font-semibold text-amber-400">
                    {generatedId}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5 gap-2">
                  <span className="text-slate-400 shrink-0">Corridor</span>
                  <span className="font-mono text-slate-100 text-right truncate">
                    {originBranch.city} ({originBranch.id}) → {destinationBranch.city} (
                    {destinationBranch.id})
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5 gap-2">
                  <span className="text-slate-400 shrink-0">Paper Stock</span>
                  <span className="text-slate-200 text-right truncate">
                    {cargo || '20lb Premium Copy Paper'}
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-400">Cargo Load</span>
                  <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                    {parsedReams.toLocaleString()} reams
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-400">Est. Route / ETA</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {estimatedMiles} mi · ~{estimatedEtaMins}m
                  </span>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <span className="text-slate-400">Initial Status</span>
                  <span className="font-mono text-emerald-400">IN_TRANSIT</span>
                </div>
              </div>
            </div>

            <div className="rounded border border-slate-800/80 bg-[#0D1422] px-3 py-2 text-[11px] font-mono text-slate-400">
              Format: trk + {destinationBranch.id.toLowerCase()} + {nextNumericId}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
