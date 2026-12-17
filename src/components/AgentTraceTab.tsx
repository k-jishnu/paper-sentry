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
      return 'text-sky-600 dark:text-sky-400';
    case 'REASON':
      return 'text-amber-600 dark:text-amber-400';
    case 'TOOL_CALL':
      return 'text-emerald-600 dark:text-emerald-400';
    case 'RESULT':
      return 'text-emerald-700 dark:text-emerald-300';
  }
}

export const AgentTraceTab: React.FC<AgentTraceTabProps> = ({
  actions,
  onClearActions,
  onSelectShipment,
}) => {
  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Autonomous Dispatcher Log
          </div>
          <div className="text-[11px] text-slate-500">
            Executes on Dead Zone, Breakdown, or Risk &gt; 70%
          </div>
        </div>

        {actions.length > 0 && (
          <button
            type="button"
            onClick={onClearActions}
            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3 w-3" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {actions.length === 0 ? (
        <div className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] p-6 text-center space-y-2">
          <Bot className="h-6 w-6 text-slate-400 dark:text-slate-500 mx-auto" />
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Dispatcher on Standby
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            All Indian corridors are operating nominally. Inject a fault from{' '}
            <span className="text-amber-600 dark:text-amber-400 font-medium">Chaos Simulator</span> to
            view live agent reasoning.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {actions.map((act) => (
            <div
              key={act.id}
              className="rounded border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden"
            >
              {/* Action Header */}
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#090E1A]">
                <button
                  type="button"
                  onClick={() => onSelectShipment(act.shipmentId)}
                  className="font-mono text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
                >
                  {act.shipmentId} · {act.id}
                </button>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                  {new Date(act.timestamp).toLocaleTimeString('en-IN', {
                    hour12: false,
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>

              {/* Column-Aligned [OBSERVE] -> [REASON] -> [TOOL_CALL] -> [RESULT] Log */}
              <div className="p-3 font-mono text-[11px] leading-snug space-y-1.5 bg-slate-50/60 dark:bg-[#070B14]">
                {act.reasoning_trace.map((step, idx) => (
                  <div key={idx} className="grid grid-cols-[84px_1fr] gap-2 items-baseline">
                    <span className={`font-semibold whitespace-nowrap ${getPhaseStyle(step.phase)}`}>
                      [{step.phase}]
                    </span>
                    <span className="text-slate-800 dark:text-slate-200 break-words">
                      {step.content}
                    </span>
                  </div>
                ))}
              </div>

              {/* Compact Dispatch Memo */}
              <div className="border-t border-slate-200 dark:border-slate-800/80 px-3 py-2.5 bg-white dark:bg-[#0B111E] space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200 truncate">
                    <FileText className="h-3 w-3 text-amber-500 dark:text-amber-400 shrink-0" />
                    <span className="truncate">{act.corporate_memo.subject}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    To: {act.corporate_memo.to}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-snug">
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
