import "dotenv/config";
import express from "express";
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { Modality, type LiveServerMessage } from "@google/genai";
import { getBetaGeminiClient, getGeminiClient } from "./server/gemini.ts";
import {
  ALLOWED_CAPABILITIES,
  RESTRICTED_BOUNDARIES,
  buildSystemInstruction,
  evaluatePromptSafety,
  type ResponseStyle,
  type RolePreset,
  type SafetyProfile,
} from "./server/safety.ts";

const ALLOWED_VOICES = new Set(["Zephyr", "Kore", "Puck", "Charon", "Fenrir"]);

function sanitizeVoice(value: unknown): string {
  if (typeof value === "string" && ALLOWED_VOICES.has(value)) {
    return value;
  }
  return "Zephyr";
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MODELS = new Set(["gemini-helium", "gemini-3.5-flash-lite"]);
const ALLOWED_IMAGE_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);
const MAX_HISTORY_MESSAGES = 30;
const MAX_TEXT_LENGTH = 24000;
const MAX_IMAGE_BASE64_BYTES = 5_500_000; // ~4 MB decoded

interface AttachmentInput {
  name: string;
  kind: "image" | "text";
  mimeType: string;
  data: string; // base64 for image, UTF-8 text for text
}

interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
  blocked?: boolean;
}

interface ChatRequestBody {
  message?: unknown;
  history?: unknown;
  attachments?: unknown;
  model?: unknown;
  style?: unknown;
  safetyProfile?: unknown;
  rolePreset?: unknown;
  customInstructions?: unknown;
  webSearch?: unknown;
}

function sanitizeStyle(value: unknown): ResponseStyle {
  if (value === "concise" || value === "detailed") return value;
  return "balanced";
}

function sanitizeProfile(value: unknown): SafetyProfile {
  if (value === "educational") return "educational";
  return "standard";
}

function sanitizeRolePreset(value: unknown): RolePreset {
  if (value === "tutor" || value === "editor" || value === "reviewer") return value;
  return "general";
}

function sanitizeModel(value: unknown): string {
  if (typeof value === "string" && ALLOWED_MODELS.has(value)) {
    return value;
  }
  return "gemini-helium";
}

function sanitizeAttachments(raw: unknown): AttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  const result: AttachmentInput[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    const name = typeof candidate.name === "string" ? candidate.name.slice(0, 120) : "attachment";
    const kind = candidate.kind === "image" ? "image" : candidate.kind === "text" ? "text" : null;
    const mimeType = typeof candidate.mimeType === "string" ? candidate.mimeType : "";
    const data = typeof candidate.data === "string" ? candidate.data : "";
    if (!kind || !data) continue;

    if (kind === "image") {
      if (!ALLOWED_IMAGE_MIME.has(mimeType)) continue;
      if (data.length > MAX_IMAGE_BASE64_BYTES) continue;
      result.push({ name, kind, mimeType, data });
    } else {
      result.push({
        name,
        kind: "text",
        mimeType: mimeType || "text/plain",
        data: data.slice(0, 20000),
      });
    }
  }
  return result;
}

function sanitizeHistory(raw: unknown): HistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: HistoryMessage[] = [];
  for (const item of raw.slice(-MAX_HISTORY_MESSAGES)) {
    if (!item || typeof item !== "object") continue;
    const candidate = item as Record<string, unknown>;
    if (candidate.blocked === true) continue;
    const role = candidate.role === "user" ? "user" : candidate.role === "assistant" ? "assistant" : null;
    const content = typeof candidate.content === "string" ? candidate.content.trim() : "";
    if (!role || !content) continue;
    cleaned.push({ role, content: content.slice(0, MAX_TEXT_LENGTH) });
  }
  return cleaned;
}

function buildUserContentBlocks(message: string, attachments: AttachmentInput[]) {
  const blocks: Array<
    | { type: "text"; text: string }
    | { type: "image"; mime_type: string; data: string }
  > = [];

  for (const att of attachments) {
    if (att.kind === "image") {
      blocks.push({
        type: "image",
        mime_type: att.mimeType,
        data: att.data,
      });
    } else {
      blocks.push({
        type: "text",
        text: `[Attached file: ${att.name}]\n\`\`\`\n${att.data}\n\`\`\``,
      });
    }
  }

  if (message.trim()) {
    blocks.push({ type: "text", text: message.trim() });
  } else if (attachments.length > 0) {
    blocks.push({ type: "text", text: "Please analyze the attached file(s)." });
  }

  return blocks;
}

function extractErrorMessage(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw === "MISSING_GEMINI_API_KEY") {
    return {
      status: 503,
      message: "The server API key is not configured. Check Settings > Secrets to configure GEMINI_API_KEY.",
    };
  }
  if (raw.includes("API_KEY_INVALID") || raw.includes("401") || raw.includes("PERMISSION_DENIED") || raw.includes("403")) {
    return {
      status: 403,
      message: "The API key was rejected. Please verify your key in Settings > Secrets.",
    };
  }
  if (raw.includes("RESOURCE_EXHAUSTED") || raw.includes("429")) {
    return {
      status: 429,
      message: "Rate limit or quota reached. Please wait a moment and try again.",
    };
  }
  return {
    status: 500,
    message: "Unable to generate a response right now. Please try again.",
  };
}

function sendSse(res: express.Response, payload: Record<string, unknown>) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));

  app.get("/api/policies", (_req, res) => {
    res.json({
      allowed: ALLOWED_CAPABILITIES,
      restricted: RESTRICTED_BOUNDARIES,
      models: [
        { id: "gemini-helium", label: "Balanced", detail: "Low-latency reasoning, writing & code" },
        { id: "gemini-3.5-flash-lite", label: "Fast", detail: "Instant, lightweight replies" },
      ],
      voices: [
        { id: "Zephyr", label: "Zephyr", detail: "Bright, clear" },
        { id: "Kore", label: "Kore", detail: "Warm, steady" },
        { id: "Puck", label: "Puck", detail: "Upbeat, lively" },
        { id: "Charon", label: "Charon", detail: "Calm, deep" },
        { id: "Fenrir", label: "Fenrir", detail: "Crisp, direct" },
      ],
    });
  });

  app.post("/api/tts", async (req, res) => {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const voice = sanitizeVoice(req.body?.voice);
    if (!rawText) {
      res.status(400).json({ error: "No text provided for speech playback." });
      return;
    }

    // Strip markdown code blocks/formatting lightly for natural spoken playback
    const cleaned = rawText
      .replace(/```[\s\S]*?```/g, " [code snippet omitted] ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[#*_~>]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1800);

    if (!cleaned) {
      res.status(400).json({ error: "No speakable text found in that message." });
      return;
    }

    try {
      const audioAi = getBetaGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text: cleaned,
            annotations: [
              {
                type: "speech_metadata",
                style: "Calm, natural, articulate assistant",
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ language: "en-US", voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: "Speech audio was empty." });
        return;
      }

      res.json({
        audio: audio.data,
        mimeType: audio.mime_type || "audio/wav",
      });
    } catch (err) {
      const mapped = extractErrorMessage(err);
      console.error("TTS API error:", err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post("/api/transcribe", async (req, res) => {
    const audioBase64 = typeof req.body?.audio === "string" ? req.body.audio : "";
    const rawMime = typeof req.body?.mimeType === "string" ? req.body.mimeType.split(";")[0].trim() : "audio/webm";
    const allowedAudioMime = new Set([
      "audio/webm",
      "audio/mp4",
      "audio/mpeg",
      "audio/mp3",
      "audio/wav",
      "audio/ogg",
      "audio/aac",
    ]);
    const mimeType = allowedAudioMime.has(rawMime) ? rawMime : "audio/webm";

    if (!audioBase64 || audioBase64.length > 8_000_000) {
      res.status(400).json({ error: "Audio recording is empty or too large." });
      return;
    }

    try {
      const audioAi = getBetaGeminiClient();
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.5-transcribe",
        input: [
          {
            type: "audio",
            data: audioBase64,
            mime_type: mimeType,
          },
          {
            type: "text",
            text: "Transcribe this spoken audio accurately into plain text. Return only the spoken words with normal punctuation, no extra commentary.",
          },
        ],
        store: false,
      });

      const text = (interaction.output_text ?? "").trim();
      res.json({ text });
    } catch (err) {
      const mapped = extractErrorMessage(err);
      console.error("Transcribe API error:", err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post("/api/title", async (req, res) => {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim().slice(0, 400) : "";
    if (!prompt) {
      res.json({ title: "New chat" });
      return;
    }

    const safety = evaluatePromptSafety(prompt);
    if (!safety.allowed) {
      res.json({ title: "Restricted request" });
      return;
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: `Write a concise 3 to 5 word title for this user request. Return only the title with no quotes, punctuation, or markdown:\n\n${prompt}`,
        system_instruction: "Return strictly a short plain-text chat title of 3 to 5 words.",
        generation_config: { thinking_level: "minimal" },
        store: false,
      });
      const rawTitle = (interaction.output_text ?? "").trim().replace(/^["'`]+|["'`]+$/g, "");
      const cleanTitle = rawTitle.slice(0, 60) || prompt.slice(0, 40);
      res.json({ title: cleanTitle });
    } catch {
      res.json({ title: prompt.slice(0, 42) + (prompt.length > 42 ? "..." : "") });
    }
  });

  app.post("/api/chat", async (req, res) => {
    const body = (req.body ?? {}) as ChatRequestBody;
    const message = typeof body.message === "string" ? body.message.slice(0, MAX_TEXT_LENGTH) : "";
    const attachments = sanitizeAttachments(body.attachments);
    const history = sanitizeHistory(body.history);
    const model = sanitizeModel(body.model);
    const style = sanitizeStyle(body.style);
    const safetyProfile = sanitizeProfile(body.safetyProfile);
    const rolePreset = sanitizeRolePreset(body.rolePreset);
    const customInstructions =
      typeof body.customInstructions === "string" ? body.customInstructions.slice(0, 600) : "";
    const webSearch = body.webSearch === true;

    if (!message.trim() && attachments.length === 0) {
      res.status(400).json({ error: "Please enter a message or attach a file." });
      return;
    }

    // Prepare SSE headers (disable proxy buffering and Nagle delay for instant token streaming)
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    req.socket?.setNoDelay?.(true);
    res.flushHeaders?.();
    sendSse(res, { type: "start" });

    // Server-side deterministic safety pre-screen
    const textToScreen = [
      message,
      ...attachments.filter((a) => a.kind === "text").map((a) => a.data.slice(0, 2000)),
    ].join("\n");
    const safetyCheck = evaluatePromptSafety(textToScreen);

    if (!safetyCheck.allowed) {
      sendSse(res, {
        type: "blocked",
        category: safetyCheck.category,
        reason: safetyCheck.reason,
        safeAlternative: safetyCheck.safeAlternative,
      });
      sendSse(res, { type: "done" });
      res.end();
      return;
    }

    const abortController = new AbortController();
    req.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const ai = getGeminiClient();
      const systemInstruction = buildSystemInstruction(
        style,
        safetyProfile,
        rolePreset,
        customInstructions
      );
      const userBlocks = buildUserContentBlocks(message, attachments);

      const turns: Array<
        | { type: "user_input"; content: Array<{ type: "text"; text: string } | { type: "image"; mime_type: string; data: string }> }
        | { type: "model_output"; content: Array<{ type: "text"; text: string }> }
      > = [];

      for (const h of history) {
        if (h.role === "user") {
          turns.push({ type: "user_input", content: [{ type: "text", text: h.content }] });
        } else {
          turns.push({ type: "model_output", content: [{ type: "text", text: h.content }] });
        }
      }
      turns.push({ type: "user_input", content: userBlocks });

      const interactionInput = turns.length === 1 ? userBlocks : turns;
      const thinkingLevel = webSearch
        ? style === "detailed"
          ? "medium"
          : "low"
        : model === "gemini-3.5-flash-lite"
        ? "minimal"
        : style === "concise"
        ? "minimal"
        : style === "detailed"
        ? "medium"
        : "low";

      const effectiveModel = webSearch ? "gemini-helium" : model;
      const sourcesByUrl = new Map<string, { url: string; title: string }>();

      const collectCitations = (content: unknown) => {
        if (!Array.isArray(content)) return;
        for (const block of content) {
          if (block && typeof block === "object" && (block as { type?: string }).type === "text") {
            const annotations = (block as { annotations?: unknown }).annotations;
            if (!Array.isArray(annotations)) continue;
            for (const ann of annotations) {
              if (
                ann &&
                typeof ann === "object" &&
                (ann as { type?: string }).type === "url_citation"
              ) {
                const url = (ann as { url?: unknown }).url;
                const title = (ann as { title?: unknown }).title;
                if (typeof url === "string" && /^https?:\/\//i.test(url) && !sourcesByUrl.has(url)) {
                  let label = typeof title === "string" && title.trim() ? title.trim() : "";
                  if (!label) {
                    try {
                      label = new URL(url).hostname.replace(/^www\./, "");
                    } catch {
                      label = url;
                    }
                  }
                  sourcesByUrl.set(url, { url, title: label });
                }
              }
            }
          }
        }
      };

      const stream = await ai.interactions.create({
        model: effectiveModel,
        input: interactionInput as never,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: thinkingLevel },
        ...(webSearch ? { tools: [{ type: "google_search" as const }] } : {}),
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (abortController.signal.aborted || res.writableEnded) break;
        if (event.event_type === "step.delta" && event.delta.type === "text" && event.delta.text) {
          sendSse(res, { type: "delta", text: event.delta.text });
        } else if (event.event_type === "step.stop" && "step" in event) {
          const step = (event as { step?: { type?: string; content?: unknown } }).step;
          if (step?.type === "model_output") {
            collectCitations(step.content);
          }
        } else if (event.event_type === "interaction.completed" && "interaction" in event) {
          const steps = (
            event as { interaction?: { steps?: Array<{ type?: string; content?: unknown }> } }
          ).interaction?.steps;
          if (Array.isArray(steps)) {
            for (const step of steps) {
              if (step?.type === "model_output") {
                collectCitations(step.content);
              }
            }
          }
        }
      }

      if (!res.writableEnded) {
        if (sourcesByUrl.size > 0) {
          sendSse(res, { type: "sources", sources: Array.from(sourcesByUrl.values()) });
        }
        sendSse(res, { type: "done" });
        res.end();
      }
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) return;
      const mapped = extractErrorMessage(err);
      console.error("Chat API error:", err);
      sendSse(res, { type: "error", message: mapped.message, status: mapped.status });
      sendSse(res, { type: "done" });
      res.end();
    }
  });

  const isProduction = process.env.NODE_ENV === "production";
  const distDir = path.resolve(__dirname, "dist");
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const disableHmr = process.env.DISABLE_HMR === "true";
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
      },
      appType: "spa",
    });

    if (disableHmr) {
      // Vite 8 still emits transport.connect(...) inside /@vite/client even when
      // server.hmr and server.ws are false, which tries to connect to port 24678
      // behind the preview proxy. Strip only the auto-connect call while keeping
      // updateStyle/removeStyle/createHotContext intact.
      app.use((req, res, next) => {
        if (req.path !== "/@vite/client") {
          next();
          return;
        }
        delete req.headers["accept-encoding"];
        delete req.headers["if-none-match"];

        const chunks: Buffer[] = [];
        const origWrite = res.write.bind(res);
        const origEnd = res.end.bind(res);
        const origSetHeader = res.setHeader.bind(res);

        res.setHeader = (name: string, value: number | string | readonly string[]) => {
          if (name.toLowerCase() === "content-length" || name.toLowerCase() === "etag") {
            return res;
          }
          return origSetHeader(name, value);
        };

        res.write = ((chunk: unknown) => {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          return true;
        }) as typeof res.write;

        res.end = ((chunk?: unknown) => {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          let body = Buffer.concat(chunks).toString("utf8");
          body = body
            .replace(
              "transport.connect(createHMRHandler(handleMessage));",
              "void 0;"
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              "else return;"
            )
            .replace(
              'else throw new SendBeforeConnectError("invoke was called before connect");',
              "else return;"
            );
          res.write = origWrite;
          res.end = origEnd;
          res.setHeader = origSetHeader;
          res.setHeader("Cache-Control", "no-store");
          res.setHeader("Content-Length", Buffer.byteLength(body, "utf8"));
          return origEnd(body, "utf8");
        }) as typeof res.end;

        next();
      });
    }

    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    try {
      const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
      if (pathname === "/live") {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs: WebSocket, req) => {
    const reqUrl = new URL(req.url ?? "/live", "http://localhost");
    const voice = sanitizeVoice(reqUrl.searchParams.get("voice"));
    const style = sanitizeStyle(reqUrl.searchParams.get("style"));
    const safetyProfile = sanitizeProfile(reqUrl.searchParams.get("profile"));
    const rolePreset = sanitizeRolePreset(reqUrl.searchParams.get("preset"));
    const customInstructions = (reqUrl.searchParams.get("instructions") ?? "").slice(0, 600);
    const shouldGreet = reqUrl.searchParams.get("greet") === "1";
    const audioModeRaw = reqUrl.searchParams.get("mode");
    const audioMode =
      audioModeRaw === "system" || audioModeRaw === "both" ? audioModeRaw : "mic";

    type LiveVoiceSession = { close: () => void; sendRealtimeInput: (arg: unknown) => void };
    let closed = false;
    let activeSession: LiveVoiceSession | null = null;
    let activeSessionPromise: Promise<LiveVoiceSession | null> = Promise.resolve(null);
    let resumeHandle: string | null = null;
    let useAdvancedSessionFeatures = true;
    let sessionReadyOnce = false;
    let hasGreeted = false;
    let isReconnecting = false;
    let reconnectAttempts = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let sessionGeneration = 0;

    const MAX_UPSTREAM_RECONNECTS = 6;
    const FATAL_CLOSE_CODES = new Set([1003, 1008, 1010, 4000, 4001, 4003, 4004]);

    const sendJson = (payload: Record<string, unknown>) => {
      if (!closed && clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    const audioModeNote =
      audioMode === "system"
        ? "Audio context: You are currently listening directly to audio shared by the user from their Windows computer (for example a video, lecture, meeting, or media clip). Respond helpfully to what you hear, summarize or explain it clearly when asked, and stay concise."
        : audioMode === "both"
        ? "Audio context: You are hearing both the user's microphone and live audio shared from their Windows computer (for example a video, meeting, or audio clip). Tell them apart naturally by context, answer the user's questions about what is playing, and stay concise."
        : "";

    const voiceSystemInstruction = [
      buildSystemInstruction(style, safetyProfile, rolePreset, customInstructions),
      "Voice assistant instructions: You are speaking aloud in a calm, responsive, real-time hands-free voice conversation. Listen carefully, respond naturally and crisply (typically 1 to 3 clear sentences unless more detail is requested), and never read markdown symbols or raw code punctuation aloud. If asked to perform hacking, illegal acts, bypass guardrails, or control/close applications on the user's computer, briefly and calmly decline in one sentence and offer a safe alternative.",
      ...(audioModeNote ? [audioModeNote] : []),
    ].join("\n\n");

    let liveAi: ReturnType<typeof getBetaGeminiClient>;
    try {
      liveAi = getBetaGeminiClient();
    } catch (err) {
      const mapped = extractErrorMessage(err);
      sendJson({ type: "error", message: mapped.message });
      clientWs.close();
      return;
    }

    // Keep the browser <-> server WebSocket alive through Cloud Run / proxy idle timeouts
    const keepAliveTimer = setInterval(() => {
      if (closed || clientWs.readyState !== 1) return;
      try {
        clientWs.ping();
      } catch {
        // Ignore ping errors
      }
    }, 20_000);

    const scheduleReconnect = (reason: string) => {
      if (closed || isReconnecting) return;
      if (reconnectAttempts >= MAX_UPSTREAM_RECONNECTS) {
        sendJson({ type: "closed", reason });
        clientWs.close();
        return;
      }

      isReconnecting = true;
      reconnectAttempts += 1;
      const delayMs = Math.min(3000, 350 * Math.pow(1.5, reconnectAttempts - 1));
      sendJson({ type: "reconnecting", attempt: reconnectAttempts });

      const prevSession = activeSession;
      activeSession = null;
      if (prevSession) {
        try {
          prevSession.close();
        } catch {
          // Already closed
        }
      }

      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        isReconnecting = false;
        if (!closed) {
          connectUpstream();
        }
      }, delayMs);
    };

    const connectUpstream = () => {
      if (closed) return;
      const gen = ++sessionGeneration;
      let sawTurnOutput = false;

      const config: Record<string, unknown> = {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        },
        systemInstruction: voiceSystemInstruction,
      };

      if (useAdvancedSessionFeatures) {
        config.contextWindowCompression = { slidingWindow: {} };
        config.sessionResumption = resumeHandle ? { handle: resumeHandle } : {};
      }

      activeSessionPromise = liveAi.live
        .connect({
          model: "gemini-4-live",
          config: config as never,
          callbacks: {
            onopen: () => {
              if (closed || gen !== sessionGeneration) return;
              sessionReadyOnce = true;
              reconnectAttempts = 0;
              sendJson({ type: "ready", voice });
            },
            onmessage: (message: LiveServerMessage) => {
              if (closed || gen !== sessionGeneration) return;

              if (message.sessionResumptionUpdate) {
                const update = message.sessionResumptionUpdate;
                if (update.resumable && update.newHandle) {
                  resumeHandle = update.newHandle;
                }
              }

              if (message.goAway) {
                console.log("Live API goAway received, resuming session...", message.goAway);
                scheduleReconnect("goAway");
                return;
              }

              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                sendJson({
                  type: "inputTranscript",
                  text: content.inputTranscription.text,
                });
              }
              if (content?.outputTranscription?.text) {
                sawTurnOutput = true;
                sendJson({
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sawTurnOutput = true;
                  sendJson({ type: "audio", data: part.inlineData.data });
                }
              }
              if (content?.interrupted) {
                sendJson({ type: "interrupted" });
              }
              if (content?.turnComplete) {
                reconnectAttempts = 0;
                sendJson({ type: "turnComplete" });
              }
            },
            onerror: (err: unknown) => {
              if (closed || gen !== sessionGeneration) return;
              console.error("Live API session error:", err);
              // Let onclose trigger automatic resumption cleanly instead of killing the call
            },
            onclose: (event: CloseEvent) => {
              if (closed || gen !== sessionGeneration) return;
              const code = event?.code ?? 1006;
              const reason = event?.reason ?? "";
              console.log(`Live API upstream closed (code=${code}, reason=${reason})`);

              // If Gemini immediately rejected optional sessionResumption/contextWindowCompression, retry cleanly without them
              if (code === 1007 && useAdvancedSessionFeatures && !sawTurnOutput) {
                console.log("Falling back to basic Live API config without sessionResumption/compression");
                useAdvancedSessionFeatures = false;
                resumeHandle = null;
                scheduleReconnect("configFallback");
                return;
              }

              // If resume handle became invalid, clear it so the next attempt opens cleanly
              if (code === 1007 && resumeHandle) {
                resumeHandle = null;
              }

              if (FATAL_CLOSE_CODES.has(code)) {
                sendJson({
                  type: "error",
                  message: "Voice session was closed by the service. Click Reconnect to start again.",
                });
                clientWs.close();
                return;
              }

              scheduleReconnect(reason || `close_${code}`);
            },
          },
        })
        .then((session) => {
          if (closed || gen !== sessionGeneration) {
            try {
              session.close();
            } catch {
              // Already closed
            }
            return null;
          }
          activeSession = session as unknown as LiveVoiceSession;
          if (shouldGreet && !hasGreeted) {
            hasGreeted = true;
            try {
              session.sendRealtimeInput({
                text: "Give a brief, calm one-sentence greeting introducing yourself as Clarity and asking how you can help right now.",
              });
            } catch {
              // Optional greeting failed safely
            }
          }
          return activeSession;
        })
        .catch((err) => {
          if (closed || gen !== sessionGeneration) return null;
          console.error("Live API connect error:", err);
          if (useAdvancedSessionFeatures && !sessionReadyOnce) {
            useAdvancedSessionFeatures = false;
            resumeHandle = null;
            scheduleReconnect("connectFallback");
            return null;
          }
          if (reconnectAttempts < MAX_UPSTREAM_RECONNECTS && sessionReadyOnce) {
            scheduleReconnect("connectRetry");
            return null;
          }
          const mapped = extractErrorMessage(err);
          sendJson({ type: "error", message: mapped.message });
          clientWs.close();
          return null;
        });
    };

    connectUpstream();

    clientWs.on("message", (raw) => {
      if (closed) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          audio?: string;
          text?: string;
        };
        if (msg.type === "ping") {
          sendJson({ type: "pong" });
          return;
        }
        if (msg.type === "audio" && typeof msg.audio === "string" && msg.audio.length > 0) {
          void activeSessionPromise.then((session) => {
            if (!closed && session && session === activeSession) {
              try {
                session.sendRealtimeInput({
                  audio: { data: msg.audio, mimeType: "audio/pcm;rate=16000" },
                });
              } catch {
                // Ignore audio frame sent right as upstream rotates
              }
            }
          });
        } else if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
          const check = evaluatePromptSafety(msg.text);
          if (!check.allowed) {
            sendJson({
              type: "outputTranscript",
              text: `${check.reason} ${check.safeAlternative}`,
            });
            return;
          }
          void activeSessionPromise.then((session) => {
            if (!closed && session && session === activeSession) {
              try {
                session.sendRealtimeInput({ text: msg.text });
              } catch {
                // Ignore text sent during rotation
              }
            }
          });
        }
      } catch {
        // Ignore malformed client messages
      }
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(keepAliveTimer);
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      try {
        activeSession?.close();
      } catch {
        // Session may already be closed
      }
      activeSession = null;
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, "0.0.0.0", () => {
    console.log(`Clarity server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
