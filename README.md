# PAPER-SENTRY — Dunder Mifflin Supply Chain Command Center

> **EXCEPTIONS 2026 — Branch Wars: Code Edition (Path 04)**

An event-driven, self-healing supply chain nervous system integrating **Cloud**, **Networks**, **Data Science**, and **Agentic AI**.

## System Architecture

```mermaid
flowchart LR
    subgraph NET["1. Networks"]
        SIM[Telemetry Simulator] -->|packet_seq stream| BUF[Dead-Zone Buffer & Burst Reconciler]
    end

    subgraph CLOUD["2. Cloud"]
        BUF --> STATE[State Store / Supabase Hooks]
        STATE --> UI[Command Center UI<br/>React + Vite + Leaflet + Recharts]
    end

    subgraph DS["3. Data Science"]
        STATE --> ML[ML Risk Engine<br/>Haversine Deviation + Z-Score]
        ML -->|Risk > 70% / Anomaly| TRIG{Anomaly Trigger}
    end

    subgraph AI["4. Agentic AI"]
        TRIG --> AGT[Autonomous Dispatcher]
        AGT -->|OBSERVE → REASON → TOOL_CALL → RESULT| TOOLS[reroute_shipment /<br/>dispatch_backup_truck]
        TOOLS --> STATE
    end
```

## Quick Start

```bash
npm install
npm run dev
```

Runs 100% locally out of the box with zero required API keys. Optional Supabase and Gemini API hooks are in `src/lib/integrations.ts`.
