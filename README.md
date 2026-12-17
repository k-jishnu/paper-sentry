# PAPER-SENTRY — India Supply Chain Command Center

An event-driven, self-healing logistics & predictive inventory nervous system for Indian paper distribution corridors—integrating **Networks**, **Cloud**, **Data Science**, and **Agentic AI** in real time.

---

## End-to-End System Workflow

```mermaid
flowchart LR
    subgraph NET["1. Networks (1.4s Telemetry Loop)"]
        SIM[Fleet Simulator<br/>trk100–trk104+] -->|packet_seq stream| BUF[Dead-Zone Edge Buffer<br/>& Burst Reconciler]
    end

    subgraph CLOUD["2. Cloud (Supabase + Fallback)"]
        BUF --> SYNC[(6 Live Tables<br/>branches · shipments · telemetry_packets<br/>warehouse_inventory · restock_recommendations · agent_actions)]
        SYNC --> UI[Command Center UI<br/>React 19 + Leaflet + Recharts]
    end

    subgraph DS["3. Data Science (CP1 + CP2)"]
        SYNC --> RISK[ML Risk Engine<br/>Haversine km + Speed Z-Score]
        SYNC --> INV[Inventory Predictor<br/>DoS · EOQ · ROP · Z·σ·√LT · 7d Forecast]
        RISK -->|Anomaly / Risk >= 70%| TRIG{Self-Healing Trigger}
        INV -->|Inbound Delay Coupling| TRIG
    end

    subgraph AI["4. Agentic AI Dispatcher"]
        TRIG --> AGT[Autonomous Agent<br/>OBSERVE → REASON → TOOL_CALL → RESULT]
        AGT -->|reroute_shipment + dispatch_backup_truck| MAP[NH Bypass Corridor<br/>& Restock Dispatch]
        MAP --> SYNC
    end
```

---

## India Regional Network & Corridors

| Hub Code | Facility | Coordinates | Hub Lead | Primary Paper SKU |
| :--- | :--- | :--- | :--- | :--- |
| **BLR** | Bengaluru Hub (HQ), KA | `12.9716, 77.5946` | Rajesh Kumar | JK Copier A4 75gsm |
| **MUM** | Mumbai Depot, MH | `19.0760, 72.8777` | Vikram Nair | BILT Royal Bond A4 80gsm |
| **DEL** | Delhi NCR Hub, DL | `28.7041, 77.1025` | Anita Sharma | TNPL Recycled Copy 70gsm |
| **HYD** | Hyderabad Hub, TS | `17.3850, 78.4867` | Suresh Reddy | JK Cedar Executive 90gsm |
| **CCU** | Kolkata Depot, WB | `22.5726, 88.3639` | Arjun Mehta | Trident Spectra Glossy Stock |

Active highway corridors follow **NH-48** (`BLR → MUM`, `MUM → DEL`), **NH-19** (`DEL → CCU`), **NH-16** (`HYD → CCU`), and **NH-44** (`BLR → HYD`) using metric telemetry (`km/h`, `km`, `°C`) and INR (`₹`) cost analytics.

---

## Core Features

### 1. Live Map & Telemetry Command (`Telemetry & Risk`)
- **Interactive India Map (`Leaflet`)**: Real-time truck movement across national highway corridors with clickable markers, hub inventory popups, solid planned corridors, dashed amber AI bypass routes, and dashed emerald backup dispatch routes.
- **Light & Dark Theme Toggle**: Header Sun/Moon toggle persists theme to `localStorage` and swaps the UI, Recharts axes/tooltips, and map tiles automatically between **CARTO Dark Matter** and **CARTO Positron Light**.
- **ML Delay Risk Decomposition**: Combines rolling **Speed Z-Score** anomaly detection, **Haversine Corridor Deviation (`km`)**, and **Packet Integrity** penalties into a live `0–100%` Delay Risk Score and dynamic ETA.
- **`+ Add Shipment`**: Dispatches custom shipments (`trk105+`) between any two Indian hubs with instant corridor interpolation, manifest preview, and Supabase persistence.

### 2. Network Faults & Self-Healing (`Chaos Simulator`)
- **Highway Dead Zone**: Drops MQTT transmissions (`PACKET_LOSS`), stalls cloud `expected_seq`, buffers missed edge frames, and executes burst sequence reconciliation (`RECONCILED`) on reconnect.
- **Breakdown / NH Congestion**: Drops velocity to `0 km/h`, triggers a negative Z-score spike, elevates Delay Risk above `90%`, and spikes destination hub stockout risk.
- **Autonomous Self-Healing**: Automatically invokes the Agentic AI dispatcher `1.8s` after a critical anomaly (toggleable).

### 3. Autonomous Agentic AI (`Agent Trace`)
- Emits structured **`[OBSERVE] → [REASON] → [TOOL_CALL] → [RESULT]`** reasoning logs.
- Selects the nearest surplus recovery hub via Haversine distance (`km`), plots an alternate NH bypass route on the map, dispatches a backup truck, and generates an executive dispatch memo.

### 4. Predictive Analytics & What-If Modeling (`Inventory Predictor`)
- **Interactive What-If Sliders**: Adjust **Daily Demand Surge (`-30%` to `+100%`)** and **Supplier Lead Time (`1–14 days`)** to recalculate all KPIs, narrative summaries, charts, and tables live.
- **Data Science Models**:
  - **Days-of-Supply (`DoS`)** coupled with inbound CP1 truck delays/breakdowns
  - **Safety Stock Formula**: $Z_{0.95} \times \sigma \times \sqrt{\text{Lead Time}}$
  - **Dynamic Reorder Point (`ROP`)** and **Wilson EOQ** with ₹ (INR) cost estimation
  - Rolling backtest accuracy (**MAPE %** & **RMSE**) and **Z-Score Anomaly Flag**
- **4-Mode Analytics View Switcher**:
  1. **Summary**: Live executive narrative brief + KPI breakdown + risk gauge.
  2. **Charts (5 Visual Analytics)**:
     - 7-Day Demand Forecast (`AreaChart`)
     - 5-Hub Stock vs. ROP Comparison (`BarChart`)
     - Stockout Risk % Horizontal Gauge (`BarChart`)
     - Daily Burn vs. Sustainable Safety Floor (`LineChart`)
     - Supply Share by Hub (`PieChart` Donut)
  3. **Table**: Click-to-sort 5-hub data grid (`Hub`, `Stock`, `Burn`, `DoS`, `ROP`, `EOQ`, `Risk %`, `Status`).
  4. **Export**: One-click **CSV** and **JSON** dataset downloads with live JSON preview.
- **One-Click Auto-Restock / Dispatch**: Transfers surplus inventory from the highest-DoS hub, logs to `restock_recommendations`, and records an Agent Trace entry.

---

## Cloud Persistence (Supabase Schema)

Configured via `src/lib/integrations.ts` with automatic load/action syncing and graceful local fallback:

| Table | Purpose & Key Columns |
| :--- | :--- |
| `branches` | `code`, `name`, `lat`, `lng`, `paper_inventory`, `daily_burn_rate`, `reorder_point`, `standby_trucks` |
| `shipments` | `id`, `truck_code`, `driver_name`, `origin_branch`, `dest_branch`, `sku`, `cargo_reams`, `status`, `current_lat`, `current_lng`, `speed`, `cargo_temp`, `eta_minutes`, `risk_score`, `packet_seq` |
| `warehouse_inventory` | `branch_code`, `sku`, `current_reams`, `daily_burn_rate`, `reorder_point`, `unit_cost` |
| `restock_recommendations` | `branch_code`, `sku`, `predicted_days_left`, `recommended_qty`, `status`, `reasoning` |
| `telemetry_packets` | `shipment_id`, `packet_seq`, `network_status`, `lat`, `lng`, `speed`, `cargo_temp`, `geofence_status`, `risk_score`, `recorded_at` |
| `agent_actions` | `shipment_id`, `trigger_reason`, `reasoning_trace`, `tool_called`, `action_payload`, `status` |

> If your Supabase project returns `42501 permission denied`, run `supabase/fix_permissions.sql` in the Supabase SQL Editor and click **Sync**.

---

## 3-Minute Demo Presentation Walkthrough

1. **Network Overview**: Show the India Leaflet map (`BLR`, `MUM`, `DEL`, `HYD`, `CCU`) with live `km/h` and `°C` telemetry streaming every `1.4s`; toggle **Light / Dark Mode** from the top bar.
2. **Add Shipment**: Click **`+ Add Shipment`**, choose `BLR → DEL`, and dispatch `trk105` onto the map.
3. **Chaos & Self-Healing**: Open **Chaos Simulator**, click **Simulate Highway Dead Zone** (watch `Buffered` packets rise and `Packet Integrity` dip), then click **Reconnect & Reconcile** or **Simulate Breakdown / Congestion** to trigger the `1.8s` autonomous bypass reroute in **Agent Trace**.
4. **Inventory Predictor**: Switch to **Inventory Predictor**, drag **Daily Demand Surge** to `+50%` and **Lead Time** to `7d`, cycle through **Summary → Charts (5 cards) → Table → Export**, and click **Auto-Restock / Dispatch** to close the loop.

---

## Tech Stack & Quick Start

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons
- **Mapping & Charts**: Leaflet (CARTO Dark Matter / Positron Light), Recharts
- **Cloud & AI Hooks**: `@supabase/supabase-js`, `@google/genai`

```bash
npm install
npm run dev
```
