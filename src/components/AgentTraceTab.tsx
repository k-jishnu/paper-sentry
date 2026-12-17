import { Bot, FileText, Trash2 } from 'lucide-react';
import React from 'react';
import { AgentAction } from '../lib/types';

interface AgentTraceTabProps {
  actions: AgentAction[];
  onClearActions: () => void;
  onSelectShipment: (shipmentId: string) => void;
}

function getPhaseStyle(phase: 'OBSERVE' | 'REASON' | 'TOOL_CALL' | 'RESULT'): string {
  switch (phase) {
    case 'OBSERVE':
      return 'text-sky-400';
    case 'REASON':
      return 'text-amber-400';
    case 'TOOL_CALL':
      return 'text-emerald-400';
    case 'RESULT':
      return 'text-emerald-300';
  }
}

export const AgentTraceTab: React.FC<AgentTraceTabProps> = ({
  actions,
  onClearActions,
  onSelectShipment,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-200">
            Autonomous Dispatcher Trace
          </div>
          <div className="text-[11px] text-slate-400">
            Triggers automatically on Risk &gt; 70% or manual dispatch
          </div>
        </div>

        {actions.length > 0 && (
          <button
            type="button"
            onClick={onClearActions}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {actions.length === 0 ? (
        <div className="rounded border border-slate-800 bg-[#0B1220] p-6 text-center space-y-2">
          <Bot className="h-7 w-7 text-slate-500 mx-auto" />
          <div className="text-sm font-medium text-slate-200">
            Dispatcher Agent on Standby
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            All active Dunder Mifflin shipments are within nominal risk thresholds. Use the{' '}
            <span className="text-amber-400 font-medium">Chaos Simulator</span> tab to inject a
            breakdown or trigger an autonomous reroute.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {actions.map((act) => (
            <div
              key={act.id}
              className="rounded border border-slate-800 bg-[#0B1220] overflow-hidden"
            >
              {/* Action Header */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-slate-900/60">
                <button
                  type="button"
                  onClick={() => onSelectShipment(act.shipmentId)}
                  className="font-mono text-xs font-semibold text-amber-400 hover:underline whitespace-nowrap"
                >
                  {act.shipmentId} · {act.id}
                </button>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                  {new Date(act.timestamp).toLocaleTimeString('en-US', {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>

              {/* Structured [OBSERVE] -> [REASON] -> [TOOL_CALL] -> [RESULT] Terminal */}
              <div className="p-3 font-mono text-[11px] leading-snug space-y-1.5 bg-[#090F1B]">
                {act.reasoning_trace.map((step, idx) => (
                  <div key={idx} className="break-words">
                    <span className={`font-semibold mr-1.5 ${getPhaseStyle(step.phase)}`}>
                      [{step.phase}]
                    </span>
                    <span className="text-slate-200">{step.content}</span>
                  </div>
                ))}
              </div>

              {/* Dunder Mifflin Corporate Incident Memo */}
              <div className="border-t border-slate-800 px-3 py-2.5 bg-[#0F172A]/70 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200 truncate">
                    <FileText className="h-3 w-3 text-amber-400 shrink-0" />
                    <span className="truncate">{act.corporate_memo.subject}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    To: {act.corporate_memo.to}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-snug">
                  {act.corporate_memo.body}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
