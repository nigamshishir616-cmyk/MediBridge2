import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-3.5-flash-lite';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|invalid api key|PERMISSION_DENIED|403/i.test(raw)) {
    return { status: 401, message: 'Gemini API key is missing or invalid. Please check your key in Settings > Secrets.' };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(raw)) {
    return { status: 429, message: 'Gemini rate limit reached. Please wait a moment and try again.' };
  }
  return { status: 500, message: raw || 'Failed to analyze document with Gemini.' };
}

function parseDataUrl(input: string): { mimeType: string; buffer: Buffer } | null {
  const match = input.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) return null;
  const mimeType = match[1].trim().toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  return { mimeType, buffer };
}

function detectMimeByMagicBytes(buf: Buffer, fallbackMime: string, fileName?: string): { mime: string; ext: string } {
  const extFromName = (fileName || '').split('.').pop()?.toLowerCase() || '';

  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return { mime: 'application/pdf', ext: 'pdf' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  if (buf.length >= 6 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { mime: 'image/bmp', ext: 'bmp' };
  }
  if (
    buf.length >= 4 &&
    ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
      (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))
  ) {
    return { mime: 'image/tiff', ext: 'tiff' };
  }
  // ISO BMFF containers: HEIC / HEIF / AVIF
  if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12).toLowerCase();
    if (brand.includes('heic') || brand.includes('heix') || brand.includes('hevc') || brand.includes('hevx')) {
      return { mime: 'image/heic', ext: 'heic' };
    }
    if (brand.includes('heif') || brand.includes('mif1') || brand.includes('msf1')) {
      return { mime: 'image/heif', ext: 'heif' };
    }
    if (brand.includes('avif') || brand.includes('avis')) {
      return { mime: 'image/avif', ext: 'avif' };
    }
  }
  if (buf.length >= 4 && buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return { mime: 'image/x-icon', ext: 'ico' };
  }
  const headText = buf.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
  if (headText.startsWith('<svg') || (headText.startsWith('<?xml') && headText.includes('<svg'))) {
    return { mime: 'image/svg+xml', ext: 'svg' };
  }
  if (extFromName === 'heic' || extFromName === 'haik') return { mime: 'image/heic', ext: 'heic' };
  if (extFromName === 'heif') return { mime: 'image/heif', ext: 'heif' };
  if (extFromName === 'avif') return { mime: 'image/avif', ext: 'avif' };
  if (extFromName === 'pdf') return { mime: 'application/pdf', ext: 'pdf' };
  return { mime: fallbackMime || 'application/octet-stream', ext: extFromName || 'bin' };
}

const NATIVE_GEMINI_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf']);
const BROWSER_PREVIEW_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']);

async function normalizeUploadedMedia(
  buffer: Buffer,
  declaredMime: string,
  fileName?: string
): Promise<{
  buffer: Buffer;
  mimeType: string;
  previewDataUrl?: string;
  convertedFrom?: string;
}> {
  if (buffer.length > 18 * 1024 * 1024) {
    throw new Error('File exceeds 18 MB limit.');
  }

  const detected = detectMimeByMagicBytes(buffer, declaredMime, fileName);

  // PDF passes directly to Gemini as a document
  if (detected.mime === 'application/pdf') {
    return {
      buffer,
      mimeType: 'application/pdf',
    };
  }

  const needsConversion = !BROWSER_PREVIEW_MIMES.has(detected.mime) || !NATIVE_GEMINI_MIMES.has(detected.mime);
  if (!needsConversion) {
    return {
      buffer,
      mimeType: detected.mime,
      previewDataUrl: `data:${detected.mime};base64,${buffer.toString('base64')}`,
    };
  }

  // Convert HEIC / .haik / HEIF / AVIF / BMP / TIFF / ICO / SVG to normalized JPEG via ImageMagick
  const tmpId = crypto.randomBytes(8).toString('hex');
  const inPath = path.join(os.tmpdir(), `mb-in-${tmpId}.${detected.ext}`);
  const outPath = path.join(os.tmpdir(), `mb-out-${tmpId}.jpg`);

  try {
    await fs.promises.writeFile(inPath, buffer);
    await execFileAsync('convert', [
      `${inPath}[0]`,
      '-auto-orient',
      '-resize',
      '2000x2000>',
      '-background',
      'white',
      '-alpha',
      'remove',
      '-quality',
      '88',
      outPath,
    ], { timeout: 20000 });
    const converted = await fs.promises.readFile(outPath);
    return {
      buffer: converted,
      mimeType: 'image/jpeg',
      previewDataUrl: `data:image/jpeg;base64,${converted.toString('base64')}`,
      convertedFrom: detected.ext.toUpperCase(),
    };
  } catch (convErr) {
    console.warn('ImageMagick conversion fallback:', convErr instanceof Error ? convErr.message : convErr);
    if (NATIVE_GEMINI_MIMES.has(detected.mime)) {
      return {
        buffer,
        mimeType: detected.mime,
      };
    }
    throw new Error(`Unable to convert ${detected.ext.toUpperCase()} image on server.`);
  } finally {
    await fs.promises.unlink(inPath).catch(() => {});
    await fs.promises.unlink(outPath).catch(() => {});
  }
}

function extractIncomingFile(body: Record<string, unknown>): { buffer: Buffer; mimeType: string; fileName?: string } | null {
  const fileName = typeof body.fileName === 'string' ? body.fileName.slice(0, 180) : undefined;
  if (typeof body.dataUrl === 'string') {
    const parsed = parseDataUrl(body.dataUrl);
    if (!parsed) return null;
    return { buffer: parsed.buffer, mimeType: parsed.mimeType, fileName };
  }
  if (typeof body.base64 === 'string') {
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : 'application/octet-stream';
    return { buffer: Buffer.from(body.base64, 'base64'), mimeType, fileName };
  }
  return null;
}

const VALID_FORMS = ['Tablets', 'Capsules', 'Liquid Bottle', 'Inhaler', 'Injection Vial', 'Saline Bag', 'Test Strips Box'];
const VALID_CATEGORIES = ['Antibiotics', 'Chronic Care', 'Pain & Fever', 'Respiratory', 'Diabetes', 'IV & Hydration', 'Vitamins & Recovery'];
const VALID_STORAGE = ['Room Temperature (15–25°C)', 'Cool & Dry (<25°C)', 'Refrigerated (2–8°C)'];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'MediBridge' });
  });

  // ---- All-Format Medicine Packaging OCR via Gemini ----
  app.post('/api/ocr/package', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets, or use the on-device Tesseract scanner.',
      });
      return;
    }

    const incoming = extractIncomingFile((req.body || {}) as Record<string, unknown>);
    if (!incoming || incoming.buffer.length === 0) {
      res.status(400).json({ ok: false, error: 'No valid packaging image or PDF was uploaded.' });
      return;
    }

    try {
      const normalized = await normalizeUploadedMedia(incoming.buffer, incoming.mimeType, incoming.fileName);
      const isPdf = normalized.mimeType === 'application/pdf';

      const todayIso = new Date().toISOString().slice(0, 10);
      const prompt = `You are a licensed clinical pharmacy intake assistant for MediBridge, a free community donation exchange for unopened, factory-sealed medicines with at least 6 months (180 days) remaining validity.
Today's date is ${todayIso}.

Inspect this medicine packaging image or PDF carefully and extract all visible label data.
Rules:
- Look closely for ANY printed expiry label such as "EXP", "EXPIRY", "USE BY", "BEST BEFORE", "E", "MM/YY", "MM/YYYY", "MMM YYYY", or "YYYY-MM-DD".
- expiryDate MUST be normalized to YYYY-MM-DD (if only MM/YY, MM/YYYY, or MMM YYYY is printed, use the last day of that month, e.g. 02/2027 -> 2027-02-28, 08/27 -> 2027-08-31). If genuinely unreadable or absent, return "".
- form must be one of: ${VALID_FORMS.join(', ')}.
- category must be one of: ${VALID_CATEGORIES.join(', ')}.
- storage must be one of: ${VALID_STORAGE.join(', ')}.
- Check carefully for signs of broken/tampered seals, opened blisters, missing labels, or illegible expiry dates (set tamperWarning=true with explanation in notes).
- Check if this appears to be a controlled substance/narcotic/schedule II-IV sedative/opioid (set controlledSubstanceWarning=true).
- Never invent a lot number or expiry date that is not visible; leave empty string if missing.`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: [
          isPdf
            ? {
                type: 'document',
                mime_type: 'application/pdf',
                data: normalized.buffer.toString('base64'),
              }
            : {
                type: 'image',
                mime_type: normalized.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif',
                data: normalized.buffer.toString('base64'),
              },
          {
            type: 'text',
            text: prompt,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              genericName: { type: 'string' },
              salts: { type: 'string' },
              strength: { type: 'string' },
              form: { type: 'string', enum: VALID_FORMS },
              category: { type: 'string', enum: VALID_CATEGORIES },
              originalIllness: { type: 'string' },
              lotNumber: { type: 'string' },
              expiryDate: { type: 'string' },
              manufacturer: { type: 'string' },
              storage: { type: 'string', enum: VALID_STORAGE },
              prescriptionRequired: { type: 'boolean' },
              tamperWarning: { type: 'boolean' },
              controlledSubstanceWarning: { type: 'boolean' },
              confidence: { type: 'string', enum: ['High', 'Medium', 'Low'] },
              notes: { type: 'string' },
            },
            required: [
              'name',
              'genericName',
              'salts',
              'strength',
              'form',
              'category',
              'lotNumber',
              'expiryDate',
              'manufacturer',
              'storage',
              'prescriptionRequired',
              'tamperWarning',
              'controlledSubstanceWarning',
              'confidence',
              'notes',
            ],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const extracted = JSON.parse(rawText) as Record<string, unknown>;

      // Compute strict server-side donation eligibility verdict
      const expiryStr = typeof extracted.expiryDate === 'string' ? extracted.expiryDate.trim() : '';
      const hasValidExpiry = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(expiryStr);
      let daysUntilExpiry: number | null = null;
      let monthsUntilExpiry: number | null = null;
      const reasons: string[] = [];
      let status: 'allowed' | 'rejected' | 'needs_review' = 'allowed';

      if (extracted.controlledSubstanceWarning === true) {
        status = 'rejected';
        reasons.push('Controlled or restricted substance detected — prohibited from community donation.');
      }
      if (extracted.tamperWarning === true) {
        status = 'rejected';
        reasons.push('Packaging appears opened, tampered with, damaged, or not a valid sealed medicine label.');
      }

      if (!hasValidExpiry) {
        if (status === 'allowed') status = 'needs_review';
        reasons.push('Expiry date could not be read from the image. Upload a clearer photo of the EXP date or enter it manually.');
      } else {
        const targetMs = new Date(`${expiryStr}T23:59:59Z`).getTime();
        daysUntilExpiry = Math.floor((targetMs - Date.now()) / (1000 * 60 * 60 * 24));
        monthsUntilExpiry = daysUntilExpiry < 0 ? 0 : Math.floor(daysUntilExpiry / 30.4375);

        if (daysUntilExpiry < 0) {
          status = 'rejected';
          reasons.push(`Not allowed: this medicine expired ${Math.abs(daysUntilExpiry)} days ago (${expiryStr}).`);
        } else if (daysUntilExpiry < 180) {
          status = 'rejected';
          reasons.push(
            `Not allowed: expires in ${daysUntilExpiry} days (~${monthsUntilExpiry} mo). MediBridge requires at least 180 days (6 months) remaining validity.`
          );
        }
      }

      const tier =
        daysUntilExpiry === null
          ? 'unknown'
          : daysUntilExpiry < 0
          ? 'expired'
          : daysUntilExpiry < 180
          ? 'short'
          : daysUntilExpiry <= 365
          ? 'fefo'
          : 'long';

      res.json({
        ok: true,
        extracted,
        eligibility: {
          status,
          daysUntilExpiry,
          monthsUntilExpiry,
          tier,
          reasons,
        },
        previewDataUrl: normalized.previewDataUrl,
        normalizedMimeType: normalized.mimeType,
        convertedFrom: normalized.convertedFrom,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ ok: false, error: formatted.message });
    }
  });

  // ---- Prescription Check via Gemini ----
  app.post('/api/rx/verify', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured on the server. Please add it in Settings > Secrets.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const incoming = extractIncomingFile(body);
    const listing = (body.listing || {}) as Record<string, unknown>;
    if (!incoming || incoming.buffer.length === 0) {
      res.status(400).json({ ok: false, error: 'No prescription image or PDF was uploaded.' });
      return;
    }

    try {
      const normalized = await normalizeUploadedMedia(incoming.buffer, incoming.mimeType, incoming.fileName);
      const isPdf = normalized.mimeType === 'application/pdf';
      const todayIso = new Date().toISOString().slice(0, 10);

      const prompt = `You are a pharmacist verification assistant for MediBridge.
Compare the uploaded prescription document against the requested donated medicine lot:
- Brand Name: ${String(listing.name || '')}
- Generic Name: ${String(listing.genericName || '')}
- Active Salts: ${String(listing.salts || '')}
- Strength: ${String(listing.strength || '')}
- Form: ${String(listing.form || '')}
Today's date is ${todayIso}.

Check:
1. Does the medicine name or active salt match? (Allow brand-to-generic equivalent matches.)
2. Does the strength/dosage match?
3. Is a prescriber signature, clinic stamp, or doctor registration visible?
4. Is the prescription date recent (within the last 180 days)?
5. Are there any red flags (altered dates, illegible scan, mismatched drug, controlled narcotic)?

Return status:
- "Verified" when drug & strength match, prescriber cues are visible, date looks valid/recent, and no red flags exist.
- "Needs Review" when mostly valid but date is unclear, generic match needs pharmacist confirmation, or scan quality is medium.
- "Flagged" when drug mismatches, document is not a prescription, altered/forged cues appear, or prescription is clearly expired.`;

      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: [
          isPdf
            ? {
                type: 'document',
                mime_type: 'application/pdf',
                data: normalized.buffer.toString('base64'),
              }
            : {
                type: 'image',
                mime_type: normalized.mimeType as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif',
                data: normalized.buffer.toString('base64'),
              },
          { type: 'text', text: prompt },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['Verified', 'Needs Review', 'Flagged'] },
              summary: { type: 'string' },
              medicineMatch: { type: 'boolean' },
              strengthMatch: { type: 'boolean' },
              dateRecent: { type: 'boolean' },
              prescriberVisible: { type: 'boolean' },
              warnings: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['status', 'summary', 'medicineMatch', 'strengthMatch', 'dateRecent', 'prescriberVisible', 'warnings'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const result = JSON.parse(rawText);

      res.json({
        ok: true,
        ...result,
        previewDataUrl: normalized.previewDataUrl,
        convertedFrom: normalized.convertedFrom,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ ok: false, error: formatted.message });
    }
  });

  // ---- Contextual Anomaly Audit via Gemini ----
  app.post('/api/audit/anomaly', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    try {
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: `You are an automated safety & anti-diversion auditor for MediBridge (free community medicine donation exchange).
Review this structured metadata and summarize any safety, cold-chain, controlled-substance, batch-format, expiry, or unusually high-quantity risks.
Metadata:
${JSON.stringify(body).slice(0, 6000)}

Keep summary concise (1-2 sentences). Return level "clean", "watch", or "flagged".`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              level: { type: 'string', enum: ['clean', 'watch', 'flagged'] },
              flags: { type: 'array', items: { type: 'string' } },
              summary: { type: 'string' },
            },
            required: ['level', 'flags', 'summary'],
          },
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      res.json({ ok: true, ...JSON.parse(rawText) });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ ok: false, error: formatted.message });
    }
  });

  // ---- Serve Vite Middleware (Dev) or Static Dist (Prod) ----
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MediBridge server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MediBridge server:', err);
  process.exit(1);
});
