# MediBridge

A community medicine donation exchange for **unused, factory-sealed bulk-purchased medicines** with **6+ months of remaining validity**. Built as a full-stack Progressive Web App (PWA) with Firebase Auth & Firestore (free Spark plan), a Node.js + Express backend using free-tier Gemini (`gemini-3.5-flash-lite`) for packaging OCR, prescription verification, and anomaly audits, HEIC/all-format image conversion, First Expire First Out (FEFO) priority dispensing, and physical pickup scheduling.
Medicines can be donated and then dispensed to the needy for Free. People will receive the donated medicines absolutely free of cost. this will also cut down the cost of manufacturing vast amounts of medicines which would otherwise go into waste.

---

## Features

- **Browse & FEFO Queue**
  - Automatic **First Expire First Out (FEFO)** ranking so eligible 6–11 month lots are prioritized ahead of longer-dated stock.
  - Fast-tap shelf-life filters (*All Valid*, *FEFO Priority*, *12+ Months*, *Flagged*) and category filters.
  - Live search across brand name, generic name, active salts, condition, lot number, and city, with grid and compact list views.
- **Scan/Donate (All-Format Gemini OCR)**
  - Scans JPG, PNG, WebP, **HEIC / `.haik`**, HEIF, AVIF, BMP, TIFF, GIF, SVG, ICO, and PDF packaging files.
  - Server-side magic-byte detection and ImageMagick normalization convert non-native phone photos (like HEIC) to JPEG and return a clean preview image.
  - Extracts medicine name, active salts, strength, dosage form, lot/batch number, expiry date, manufacturer, storage condition, and tamper/controlled-substance warnings.
- **Prescription Check & Requests**
  - Upload a prescription photo or PDF to compare drug name, salts, strength, date recency, and prescriber cues.
  - Supports **physical pickup scheduling** (`Hospital Pickup`, `Donor Drop-off`, `Community Pharmacy Hub`), optional pickup point/landmark, preferred date & time slot, and generated copyable confirmation codes (`MB-XXXX`).
  - Atomic Firestore write-batch approval deducts stock safely in sync with request status.
- **Security & Anomaly Audits**
  - Hardened `firestore.rules` with strict email verification, schema validation, atomic stock deduction checks, terminal state locking, and PII isolation on private requests.
  - Combined rule-based anomaly flagging and Gemini audit summaries.
- **Partners (Demo Directory)**
  - Filterable showcase of sample hospitals, pharmacies, and medicine companies.
- **Safety Policy & Mobile PWA**
  - Clear 6+ month eligibility rules and installable mobile PWA support with automatic service-worker updates.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, `lucide-react`, `vite-plugin-pwa`
- **Backend:** Express 5 (`server.ts`), `@google/genai` (`gemini-3.5-flash-lite`), ImageMagick (`convert`)
- **Auth & Database:** Firebase Authentication (Google Sign-In) & Cloud Firestore (free Spark plan)

---

## Zero Cloud Run Dependency

This codebase contains **no Cloud Run configuration, Dockerfile, or GCP deployment scripts**. It runs on any standard Node.js 22+ host.

### Local Setup

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY in .env
npm run dev
```

The server listens on `http://localhost:3000` (configurable via `PORT`).

### Deploying Anywhere (via GitHub)

1. Push this repository to GitHub (never commit `.env` or real API keys).
2. Deploy to any Node.js host (for example, Render, Railway, Fly.io, or a VPS):
   - **Build command:** `npm run build`
   - **Start command:** `npx tsx server.ts` (or `npm start` on Node 22+)
   - **Environment variables:** `GEMINI_API_KEY`, `NODE_ENV=production`, `PORT=3000`
   - Ensure **ImageMagick** (`convert`) is installed if supporting HEIC/HEIF/TIFF/BMP conversion.
3. Add your deployed domain under **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start the Express + Vite dev server on port `3000` |
| `npm run build` | Build the production frontend bundle into `dist/` |
| `npm start` | Start the server (`node server.ts`) |
| `npm run lint` | Run TypeScript type-checking (`tsc --noEmit`) |
| `npm run clean` | Remove build output (`dist`) |

---

## License

Apache-2.0
