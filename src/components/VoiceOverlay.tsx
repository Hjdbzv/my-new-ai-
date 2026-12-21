import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Headphones,
  Mic,
  MicOff,
  MonitorSpeaker,
  PhoneOff,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type {
  ResponseStyle,
  RolePreset,
  SafetyProfile,
  VoiceOption,
  VoiceTranscriptEntry,
} from "@/src/types/chat";

export type VoiceAudioSource = "mic" | "system" | "both";

interface VoiceOverlayProps {
  open: boolean;
  onClose: (transcript: VoiceTranscriptEntry[]) => void;
  voice: string;
  onChangeVoice: (voice: string) => void;
  voices: VoiceOption[];
  style: ResponseStyle;
  safetyProfile: SafetyProfile;
  rolePreset: RolePreset;
  customInstructions: string;
  initialSource?: VoiceAudioSource;
  initialSystemStream?: MediaStream | null;
  initialSystemError?: string | null;
  onConsumeInitialSystem?: () => void;
}

type VoiceState = "connecting" | "reconnecting" | "listening" | "speaking" | "error" | "closed";

export async function requestWindowsSystemAudio(): Promise<{
  stream: MediaStream | null;
  error: string | null;
}> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    return {
      stream: null,
      error:
        "Your browser does not support capturing Windows system audio here. Open Clarity in Chrome or Edge on Windows to share PC audio.",
    };
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      } as MediaTrackConstraints,
    });

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      return {
        stream: null,
        error:
          'No audio track was shared. In the popup, check "Share system audio" (or "Also share tab audio") and try again.',
      };
    }

    return { stream, error: null };
  } catch (err) {
    const name = (err as Error)?.name;
    if (name === "NotAllowedError" || name === "AbortError") {
      return {
        stream: null,
        error:
          "Windows audio sharing was canceled or blocked. Click Share PC audio again, pick a screen or tab, and check \"Share system audio\".",
      };
    }
    if (name === "SecurityError" || name === "NotSupportedError") {
      return {
        stream: null,
        error:
          "Screen audio sharing is blocked inside this preview window. Open Clarity in its own browser tab or installed Windows app to share PC audio.",
      };
    }
    return {
      stream: null,
      error: err instanceof Error ? err.message : "Could not capture Windows system audio.",
    };
  }
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  if (sourceRate === 16000) return input;
  const ratio = sourceRate / 16000;
  const outputLength = Math.floor(input.length / ratio);
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    output[i] = count > 0 ? sum / count : input[start] ?? 0;
  }
  return output;
}

function float32ToPcm16Base64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm24ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
}

function stopStreamTracks(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Track may already be ended
    }
  }
}

const WAVE_BARS = [0.45, 0.72, 1.0, 0.82, 0.58, 0.92, 0.68, 0.42];

export function VoiceOverlay({
  open,
  onClose,
  voice,
  onChangeVoice,
  voices,
  style,
  safetyProfile,
  rolePreset,
  customInstructions,
  initialSource = "mic",
  initialSystemStream = null,
  initialSystemError = null,
  onConsumeInitialSystem,
}: VoiceOverlayProps) {
  const [status, setStatus] = useState<VoiceState>("connecting");
  const [audioSource, setAudioSource] = useState<VoiceAudioSource>(initialSource);
  const [systemReady, setSystemReady] = useState(false);
  const [systemLabel, setSystemLabel] = useState<string>("");
  const [systemNotice, setSystemNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [systemMuted, setSystemMuted] = useState(false);
  const [userCaption, setUserCaption] = useState("");
  const [assistantCaption, setAssistantCaption] = useState("");
  const [history, setHistory] = useState<VoiceTranscriptEntry[]>([]);
  const [typedInput, setTypedInput] = useState("");
  const [orbEnergy, setOrbEnergy] = useState(0);
  const [sessionEpoch, setSessionEpoch] = useState(0);
  const [awaitingShare, setAwaitingShare] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const systemStreamRef = useRef<MediaStream | null>(null);
  const micGainRef = useRef<GainNode | null>(null);
  const sysGainRef = useRef<GainNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const mutedRef = useRef<boolean>(false);
  const systemMutedRef = useRef<boolean>(false);
  const transcriptRef = useRef<VoiceTranscriptEntry[]>([]);
  const pendingUserRef = useRef<string>("");
  const pendingAssistantRef = useRef<string>("");
  const energyTimerRef = useRef<number | null>(null);
  const keepAliveTimerRef = useRef<number | null>(null);
  const autoReconnectTimerRef = useRef<number | null>(null);
  const autoReconnectAttemptsRef = useRef<number>(0);
  const userClosingRef = useRef<boolean>(false);
  const fatalErrorRef = useRef<boolean>(false);
  const lastEnergyRef = useRef<number>(0);
  const greetedRef = useRef<boolean>(false);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    mutedRef.current = muted;
    if (micGainRef.current) {
      micGainRef.current.gain.value = muted ? 0 : 1;
    }
  }, [muted]);

  useEffect(() => {
    systemMutedRef.current = systemMuted;
    if (sysGainRef.current) {
      sysGainRef.current.gain.value = systemMuted ? 0 : 0.85;
    }
  }, [systemMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [history.length, userCaption, assistantCaption]);

  // Synchronize initial props whenever the overlay opens
  useEffect(() => {
    if (!open) return;

    setAudioSource(initialSource);
    setMuted(false);
    setSystemMuted(false);
    setSystemNotice(initialSystemError ?? null);

    if (initialSystemStream && initialSystemStream.getAudioTracks().length > 0) {
      stopStreamTracks(systemStreamRef.current);
      systemStreamRef.current = initialSystemStream;
      const trackLabel =
        initialSystemStream.getAudioTracks()[0]?.label ||
        initialSystemStream.getVideoTracks()[0]?.label ||
        "Windows audio";
      setSystemLabel(trackLabel);
      setSystemReady(true);
      onConsumeInitialSystem?.();
    } else if (initialSystemError) {
      setSystemReady(false);
      setSystemLabel("");
      onConsumeInitialSystem?.();
    } else {
      setSystemReady(Boolean(systemStreamRef.current?.getAudioTracks().some((t) => t.readyState === "live")));
    }
  }, [open, initialSource, initialSystemStream, initialSystemError, onConsumeInitialSystem]);

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Source already finished
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const appendTurn = useCallback((entry: VoiceTranscriptEntry) => {
    transcriptRef.current.push(entry);
    setHistory([...transcriptRef.current]);
  }, []);

  const flushUserTurn = useCallback(() => {
    const text = pendingUserRef.current.trim();
    if (text) {
      appendTurn({ role: "user", content: text, createdAt: Date.now() });
      pendingUserRef.current = "";
      setUserCaption("");
    }
  }, [appendTurn]);

  const flushAssistantTurn = useCallback(() => {
    const text = pendingAssistantRef.current.trim();
    if (text) {
      appendTurn({ role: "assistant", content: text, createdAt: Date.now() });
      pendingAssistantRef.current = "";
      setAssistantCaption("");
    }
  }, [appendTurn]);

  const teardownConnections = useCallback(
    (stopSystem = false) => {
      stopPlayback();

      if (energyTimerRef.current !== null) {
        window.clearInterval(energyTimerRef.current);
        energyTimerRef.current = null;
      }

      if (keepAliveTimerRef.current !== null) {
        window.clearInterval(keepAliveTimerRef.current);
        keepAliveTimerRef.current = null;
      }

      if (autoReconnectTimerRef.current !== null) {
        window.clearTimeout(autoReconnectTimerRef.current);
        autoReconnectTimerRef.current = null;
      }

      if (processorRef.current) {
        try {
          processorRef.current.disconnect();
        } catch {
          // Ignore
        }
        processorRef.current.onaudioprocess = null;
        processorRef.current = null;
      }

      micGainRef.current = null;
      sysGainRef.current = null;

      if (micStreamRef.current) {
        stopStreamTracks(micStreamRef.current);
        micStreamRef.current = null;
      }

      if (stopSystem && systemStreamRef.current) {
        stopStreamTracks(systemStreamRef.current);
        systemStreamRef.current = null;
        setSystemReady(false);
        setSystemLabel("");
      }

      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }

      if (inputCtxRef.current) {
        inputCtxRef.current.close().catch(() => {});
        inputCtxRef.current = null;
      }

      if (outputCtxRef.current) {
        outputCtxRef.current.close().catch(() => {});
        outputCtxRef.current = null;
      }
    },
    [stopPlayback]
  );

  // Stop any lingering system capture when overlay closes
  useEffect(() => {
    if (!open) {
      userClosingRef.current = true;
      autoReconnectAttemptsRef.current = 0;
      fatalErrorRef.current = false;
      teardownConnections(true);
      greetedRef.current = false;
      setHistory([]);
      transcriptRef.current = [];
      setSystemNotice(null);
    } else {
      userClosingRef.current = false;
      fatalErrorRef.current = false;
    }
  }, [open, teardownConnections]);

  useEffect(() => {
    if (!open) return;

    const needsSystem = audioSource === "system" || audioSource === "both";
    const needsMic = audioSource === "mic" || audioSource === "both";
    const activeSystemStream = systemStreamRef.current;
    const hasLiveSystem = Boolean(
      activeSystemStream && activeSystemStream.getAudioTracks().some((t) => t.readyState === "live")
    );

    if (audioSource === "system" && !hasLiveSystem) {
      teardownConnections(false);
      setStatus("closed");
      setAwaitingShare(true);
      setErrorMessage(null);
      return;
    }

    setAwaitingShare(false);

    let cancelled = false;
    setStatus("connecting");
    setErrorMessage(null);
    setUserCaption("");
    setAssistantCaption("");
    setOrbEnergy(0);
    lastEnergyRef.current = 0;
    pendingUserRef.current = "";
    pendingAssistantRef.current = "";

    const handleSystemEnded = () => {
      if (cancelled) return;
      stopStreamTracks(systemStreamRef.current);
      systemStreamRef.current = null;
      setSystemReady(false);
      setSystemLabel("");
      if (audioSource === "system") {
        setSystemNotice("Windows audio sharing ended. Click Share PC audio to resume.");
        teardownConnections(false);
        setAwaitingShare(true);
        setStatus("closed");
      } else {
        setSystemNotice("Windows audio sharing stopped. Continuing with your microphone only.");
        setAudioSource("mic");
      }
    };

    const startVoiceSession = async () => {
      try {
        let micStream: MediaStream | null = null;
        if (needsMic) {
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error("Microphone access is not supported in this browser.");
          }
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          if (cancelled) {
            stopStreamTracks(micStream);
            return;
          }
          micStreamRef.current = micStream;
        }

        if (needsSystem && hasLiveSystem && activeSystemStream) {
          for (const track of activeSystemStream.getTracks()) {
            track.addEventListener("ended", handleSystemEnded, { once: true });
          }
        }

        let inputCtx: AudioContext;
        try {
          inputCtx = new AudioContext({ sampleRate: 16000 });
        } catch {
          inputCtx = new AudioContext();
        }
        inputCtxRef.current = inputCtx;

        let outputCtx: AudioContext;
        try {
          outputCtx = new AudioContext({ sampleRate: 24000 });
        } catch {
          outputCtx = new AudioContext();
        }
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        await Promise.all([
          inputCtx.state === "suspended" ? inputCtx.resume() : Promise.resolve(),
          outputCtx.state === "suspended" ? outputCtx.resume() : Promise.resolve(),
        ]);

        const effectiveMode: VoiceAudioSource =
          audioSource === "both" && !hasLiveSystem ? "mic" : audioSource;
        const shouldGreet = !greetedRef.current;
        greetedRef.current = true;

        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const params = new URLSearchParams({
          voice,
          style,
          profile: safetyProfile,
          preset: rolePreset,
          mode: effectiveMode,
          ...(customInstructions.trim() ? { instructions: customInstructions.slice(0, 600) } : {}),
          ...(shouldGreet ? { greet: "1" } : {}),
        });
        const ws = new WebSocket(`${protocol}//${window.location.host}/live?${params.toString()}`);
        wsRef.current = ws;

        energyTimerRef.current = window.setInterval(() => {
          lastEnergyRef.current *= 0.72;
          setOrbEnergy(lastEnergyRef.current);
        }, 60);

        // Keep WebSocket alive through idle proxy timeouts (every 20s)
        keepAliveTimerRef.current = window.setInterval(() => {
          if (!cancelled && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "ping" }));
            } catch {
              // Socket closing
            }
          }
        }, 20_000);

        let reconnectScheduled = false;
        const triggerAutoReconnect = () => {
          if (cancelled || userClosingRef.current || fatalErrorRef.current || reconnectScheduled) {
            return;
          }
          reconnectScheduled = true;
          if (autoReconnectAttemptsRef.current >= 4) {
            setStatus("closed");
            return;
          }
          autoReconnectAttemptsRef.current += 1;
          const delayMs = Math.min(4000, 600 * Math.pow(1.6, autoReconnectAttemptsRef.current - 1));
          flushUserTurn();
          flushAssistantTurn();
          setStatus("reconnecting");
          if (autoReconnectTimerRef.current !== null) {
            window.clearTimeout(autoReconnectTimerRef.current);
          }
          autoReconnectTimerRef.current = window.setTimeout(() => {
            autoReconnectTimerRef.current = null;
            if (!cancelled && !userClosingRef.current) {
              setSessionEpoch((n) => n + 1);
            }
          }, delayMs);
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(String(event.data)) as {
              type: string;
              data?: string;
              text?: string;
              message?: string;
            };

            if (msg.type === "pong") {
              return;
            } else if (msg.type === "ready") {
              autoReconnectAttemptsRef.current = 0;
              setErrorMessage(null);
              setStatus("listening");
            } else if (msg.type === "reconnecting") {
              setStatus("reconnecting");
            } else if (msg.type === "inputTranscript" && msg.text) {
              if (pendingAssistantRef.current.trim()) {
                flushAssistantTurn();
              }
              pendingUserRef.current += msg.text;
              setUserCaption(pendingUserRef.current);
            } else if (msg.type === "outputTranscript" && msg.text) {
              if (pendingUserRef.current.trim()) {
                flushUserTurn();
              }
              pendingAssistantRef.current += msg.text;
              setAssistantCaption(pendingAssistantRef.current);
            } else if (msg.type === "audio" && msg.data && outputCtxRef.current) {
              const ctx = outputCtxRef.current;
              const samples = base64Pcm24ToFloat32(msg.data);
              const rms = computeRms(samples);
              if (rms > lastEnergyRef.current) {
                lastEnergyRef.current = rms;
              }

              const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
              audioBuffer.copyToChannel(new Float32Array(samples), 0);

              const src = ctx.createBufferSource();
              src.buffer = audioBuffer;
              src.connect(ctx.destination);

              const startTime = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
              nextStartTimeRef.current = startTime + audioBuffer.duration;
              activeSourcesRef.current.add(src);
              setStatus("speaking");

              src.onended = () => {
                activeSourcesRef.current.delete(src);
                if (activeSourcesRef.current.size === 0 && !cancelled) {
                  setStatus("listening");
                }
              };

              src.start(startTime);
            } else if (msg.type === "interrupted") {
              stopPlayback();
              flushAssistantTurn();
              setStatus("listening");
            } else if (msg.type === "turnComplete") {
              autoReconnectAttemptsRef.current = 0;
              flushUserTurn();
              flushAssistantTurn();
              if (activeSourcesRef.current.size === 0) {
                setStatus("listening");
              }
            } else if (msg.type === "error") {
              fatalErrorRef.current = true;
              setStatus("error");
              setErrorMessage(msg.message ?? "Unable to maintain voice connection.");
            } else if (msg.type === "closed") {
              triggerAutoReconnect();
            }
          } catch {
            // Ignore malformed socket messages
          }
        };

        ws.onerror = () => {
          // Let onclose handle auto-reconnection cleanly before surfacing an error
        };

        ws.onclose = () => {
          if (keepAliveTimerRef.current !== null) {
            window.clearInterval(keepAliveTimerRef.current);
            keepAliveTimerRef.current = null;
          }
          if (!cancelled && !fatalErrorRef.current && !userClosingRef.current) {
            triggerAutoReconnect();
          }
        };

        const mixer = inputCtx.createGain();
        mixer.gain.value = 1;

        if (micStream) {
          const micSource = inputCtx.createMediaStreamSource(micStream);
          const micGain = inputCtx.createGain();
          micGain.gain.value = mutedRef.current ? 0 : 1;
          micGainRef.current = micGain;
          micSource.connect(micGain);
          micGain.connect(mixer);
        }

        if (needsSystem && hasLiveSystem && activeSystemStream) {
          const audioOnlyStream = new MediaStream(activeSystemStream.getAudioTracks());
          const sysSource = inputCtx.createMediaStreamSource(audioOnlyStream);
          const sysGain = inputCtx.createGain();
          sysGain.gain.value = systemMutedRef.current ? 0 : 0.85;
          sysGainRef.current = sysGain;
          sysSource.connect(sysGain);
          sysGain.connect(mixer);
        }

        // Route mixed audio to a silent sink node so ScriptProcessor runs without local echo
        const silentSink = inputCtx.createGain();
        silentSink.gain.value = 0;

        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (cancelled) return;
          const sock = wsRef.current;
          if (!sock || sock.readyState !== WebSocket.OPEN) return;

          const inputData = e.inputBuffer.getChannelData(0);
          const rms = computeRms(inputData);
          if (rms > lastEnergyRef.current && activeSourcesRef.current.size === 0) {
            lastEnergyRef.current = rms;
          }

          const pcm16k = downsampleTo16k(inputData, inputCtx.sampleRate);
          const base64 = float32ToPcm16Base64(pcm16k);
          sock.send(JSON.stringify({ type: "audio", audio: base64 }));
        };

        mixer.connect(processor);
        processor.connect(silentSink);
        silentSink.connect(inputCtx.destination);
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        const name = (err as Error)?.name;
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setErrorMessage(
            "Microphone access was blocked. Allow microphone permission in your browser and try again."
          );
        } else {
          setErrorMessage(err instanceof Error ? err.message : "Unable to start voice mode.");
        }
      }
    };

    void startVoiceSession();

    return () => {
      cancelled = true;
      if (activeSystemStream) {
        for (const track of activeSystemStream.getTracks()) {
          track.removeEventListener("ended", handleSystemEnded);
        }
      }
      teardownConnections(false);
    };
  }, [
    open,
    audioSource,
    systemReady,
    voice,
    style,
    safetyProfile,
    rolePreset,
    customInstructions,
    sessionEpoch,
    teardownConnections,
    stopPlayback,
    flushUserTurn,
    flushAssistantTurn,
  ]);

  const handleSelectSource = async (nextSource: VoiceAudioSource) => {
    setSystemNotice(null);
    setErrorMessage(null);

    if (nextSource === "mic") {
      stopStreamTracks(systemStreamRef.current);
      systemStreamRef.current = null;
      setSystemReady(false);
      setSystemLabel("");
      setAudioSource("mic");
      return;
    }

    const alreadyLive = Boolean(
      systemStreamRef.current?.getAudioTracks().some((t) => t.readyState === "live")
    );
    if (alreadyLive) {
      setAudioSource(nextSource);
      return;
    }

    // Must request display media directly inside the user click handler
    const { stream, error } = await requestWindowsSystemAudio();
    if (!stream) {
      setSystemNotice(error);
      if (nextSource === "system") {
        setAudioSource("system");
        setAwaitingShare(true);
      }
      return;
    }

    stopStreamTracks(systemStreamRef.current);
    systemStreamRef.current = stream;
    const label =
      stream.getAudioTracks()[0]?.label ||
      stream.getVideoTracks()[0]?.label ||
      "Windows audio";
    setSystemLabel(label);
    setSystemReady(true);
    setAwaitingShare(false);
    setAudioSource(nextSource);
    setSessionEpoch((n) => n + 1);
  };

  const handleShareWindowsAudio = async () => {
    setSystemNotice(null);
    setErrorMessage(null);
    const { stream, error } = await requestWindowsSystemAudio();
    if (!stream) {
      setSystemNotice(error);
      return;
    }

    stopStreamTracks(systemStreamRef.current);
    systemStreamRef.current = stream;
    const label =
      stream.getAudioTracks()[0]?.label ||
      stream.getVideoTracks()[0]?.label ||
      "Windows audio";
    setSystemLabel(label);
    setSystemReady(true);
    setAwaitingShare(false);
    if (audioSource === "mic") {
      setAudioSource("both");
    }
    setSessionEpoch((n) => n + 1);
  };

  const handleStopSystemAudio = () => {
    stopStreamTracks(systemStreamRef.current);
    systemStreamRef.current = null;
    setSystemReady(false);
    setSystemLabel("");
    if (audioSource === "both") {
      setAudioSource("mic");
      setSystemNotice("Stopped sharing Windows audio. Switched to microphone only.");
    } else {
      setAwaitingShare(true);
      teardownConnections(false);
      setStatus("closed");
    }
  };

  const handleSendTyped = (e: React.FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    stopPlayback();
    flushAssistantTurn();
    flushUserTurn();
    appendTurn({ role: "user", content: text, createdAt: Date.now() });
    ws.send(JSON.stringify({ type: "text", text }));
    setTypedInput("");
  };

  const handleClose = () => {
    userClosingRef.current = true;
    autoReconnectAttemptsRef.current = 0;
    flushUserTurn();
    flushAssistantTurn();
    const collected = [...transcriptRef.current];
    transcriptRef.current = [];
    setHistory([]);
    teardownConnections(true);
    onClose(collected);
  };

  const handleReconnect = () => {
    fatalErrorRef.current = false;
    autoReconnectAttemptsRef.current = 0;
    setErrorMessage(null);
    teardownConnections(false);
    setSessionEpoch((n) => n + 1);
  };

  if (!open) return null;

  const orbScale = 1 + orbEnergy * 0.26;
  const ringScale = 1.15 + orbEnergy * 0.42;

  const statusLabel = awaitingShare
    ? "Ready to listen to Windows audio"
    : status === "connecting"
    ? "Connecting..."
    : status === "reconnecting"
    ? "Reconnecting..."
    : status === "speaking"
    ? "Speaking"
    : status === "error"
    ? "Connection issue"
    : status === "closed"
    ? "Session ended"
    : audioSource === "system"
    ? systemMuted
      ? "PC audio paused"
      : "Listening to PC audio..."
    : audioSource === "both" && systemReady
    ? muted && systemMuted
      ? "Mic & PC audio muted"
      : muted
      ? "Mic muted · Listening to PC audio"
      : systemMuted
      ? "Listening to mic · PC audio paused"
      : "Listening to mic + PC audio..."
    : muted
    ? "Microphone muted"
    : "Listening...";

  const hasAnyTranscript =
    history.length > 0 || userCaption.length > 0 || assistantCaption.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live voice assistant"
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 px-5 sm:px-6 h-14 shrink-0 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-editorial text-lg font-semibold tracking-tight whitespace-nowrap">
            Clarity Voice
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
            ·
          </span>
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Guardrails active
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <select
            aria-label="Voice selection"
            value={voice}
            onChange={(e) => {
              flushUserTurn();
              flushAssistantTurn();
              onChangeVoice(e.target.value);
            }}
            className="text-xs font-medium bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-700 dark:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} · {v.detail}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close voice mode"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Split: Reactive Orb Stage + Live Written Conversation */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
        {/* Left/Center Stage: Audio-Reactive Orb & Source Switcher */}
        <div className="lg:w-[44%] flex flex-col items-center justify-center px-6 py-8 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 shrink-0 overflow-y-auto">
          {/* Audio Source Mode Switcher */}
          <div
            role="group"
            aria-label="Audio input source"
            className="mb-7 inline-flex items-center p-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900"
          >
            {(
              [
                { id: "mic", label: "Mic", icon: Mic },
                { id: "system", label: "PC audio", icon: MonitorSpeaker },
                { id: "both", label: "Mic + PC", icon: Headphones },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = audioSource === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => void handleSelectSource(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    active
                      ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="relative flex items-center justify-center w-48 h-48 sm:w-52 sm:h-52">
            <div
              className={`absolute inset-0 rounded-full transition-transform duration-100 ease-out ${
                status === "speaking"
                  ? "bg-blue-600/12 dark:bg-blue-500/18"
                  : status === "listening" && !awaitingShare
                  ? "bg-slate-900/6 dark:bg-slate-100/8"
                  : "bg-slate-300/10 dark:bg-slate-700/10"
              }`}
              style={{ transform: `scale(${ringScale})` }}
              aria-hidden="true"
            />
            <div
              className="absolute inset-5 rounded-full transition-transform duration-100 ease-out border border-slate-200/80 dark:border-slate-800/80"
              style={{ transform: `scale(${1 + orbEnergy * 0.16})` }}
              aria-hidden="true"
            />
            <div
              className={`relative w-28 h-28 sm:w-32 sm:h-32 rounded-full flex items-center justify-center gap-1 transition-transform duration-100 ease-out shadow-lg ${
                status === "speaking"
                  ? "bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900"
                  : status === "error"
                  ? "bg-gradient-to-br from-amber-500 to-red-700"
                  : awaitingShare || (audioSource === "mic" && muted)
                  ? "bg-gradient-to-br from-slate-400 to-slate-600 dark:from-slate-600 dark:to-slate-800"
                  : "bg-gradient-to-br from-slate-800 via-blue-900 to-blue-700 dark:from-blue-500 dark:via-indigo-600 dark:to-slate-800"
              }`}
              style={{ transform: `scale(${orbScale})` }}
            >
              {WAVE_BARS.map((weight, i) => {
                const activeLevel =
                  status === "listening" && !awaitingShare
                    ? Math.max(0.2, orbEnergy)
                    : status === "speaking"
                    ? Math.max(0.35, orbEnergy)
                    : 0.12;
                const heightPx = Math.round(8 + activeLevel * weight * 30);
                return (
                  <span
                    key={i}
                    className="w-1 rounded-full bg-white/85 transition-transform duration-75 ease-out"
                    style={{ height: `${heightPx}px` }}
                    aria-hidden="true"
                  />
                );
              })}
            </div>
          </div>

          <p className="mt-5 text-sm font-medium text-slate-700 dark:text-slate-300 text-center">
            {statusLabel}
          </p>

          {systemReady && systemLabel && (audioSource === "system" || audioSource === "both") && (
            <div className="mt-2 inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 max-w-xs">
              <MonitorSpeaker className="w-3.5 h-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
              <span className="truncate">{systemLabel}</span>
              <button
                type="button"
                onClick={handleStopSystemAudio}
                className="underline hover:text-slate-800 dark:hover:text-slate-200 shrink-0"
              >
                Stop
              </button>
            </div>
          )}

          {systemNotice && (
            <p className="mt-3 max-w-sm text-center text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              {systemNotice}
            </p>
          )}

          {errorMessage && (
            <p className="mt-3 max-w-sm text-center text-xs leading-relaxed text-red-700 dark:text-red-300">
              {errorMessage}
            </p>
          )}

          {/* Controls */}
          <div className="mt-7 flex items-center justify-center gap-2.5 flex-wrap">
            {awaitingShare || (audioSource === "both" && !systemReady) ? (
              <button
                type="button"
                onClick={() => void handleShareWindowsAudio()}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <MonitorSpeaker className="w-4 h-4" />
                Share PC audio
              </button>
            ) : null}

            {!awaitingShare && (status === "error" || status === "closed") ? (
              <button
                type="button"
                onClick={handleReconnect}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <RotateCcw className="w-4 h-4" />
                Reconnect
              </button>
            ) : null}

            {!awaitingShare && status !== "error" && status !== "closed" && (
              <>
                {(audioSource === "mic" || audioSource === "both") && (
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? "Unmute microphone" : "Mute microphone"}
                    title={muted ? "Unmute microphone" : "Mute microphone"}
                    className={`inline-flex items-center justify-center w-11 h-11 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      muted
                        ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100"
                        : "bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {muted ? <MicOff className="w-4.5 h-4.5" /> : <Mic className="w-4.5 h-4.5" />}
                  </button>
                )}

                {(audioSource === "system" || (audioSource === "both" && systemReady)) && (
                  <button
                    type="button"
                    onClick={() => setSystemMuted((m) => !m)}
                    aria-label={systemMuted ? "Resume PC audio" : "Pause PC audio"}
                    title={systemMuted ? "Resume PC audio" : "Pause PC audio"}
                    className={`inline-flex items-center justify-center w-11 h-11 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                      systemMuted
                        ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100"
                        : "bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    {systemMuted ? (
                      <VolumeX className="w-4.5 h-4.5" />
                    ) : (
                      <Volume2 className="w-4.5 h-4.5" />
                    )}
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={handleClose}
              aria-label="End voice session"
              title="End voice session"
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-full bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <PhoneOff className="w-4 h-4" />
              End & save
            </button>
          </div>

          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 text-center max-w-xs leading-relaxed">
            {audioSource === "mic"
              ? "Speak naturally and interrupt anytime · Written replies appear on the right and save to your chat."
              : 'In the browser popup, pick your screen or tab and check "Share system audio". Clarity only listens while open and cannot control Windows apps.'}
          </p>
        </div>

        {/* Right Pane: Live Two-Way Written Transcript + Type-to-Voice input */}
        <div className="flex-1 min-h-0 flex flex-col bg-slate-50/50 dark:bg-slate-900/30">
          <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 space-y-5">
            {!hasAnyTranscript ? (
              <div className="h-full flex items-center justify-center">
                <p className="font-editorial text-lg text-slate-400 dark:text-slate-500 text-center max-w-sm">
                  {audioSource === "mic"
                    ? "Everything you say and every reply Clarity speaks will appear here live."
                    : "Share your Windows audio to let Clarity listen to videos, meetings, or clips and talk back live."}
                </p>
              </div>
            ) : (
              <>
                {history.map((entry, idx) => (
                  <div
                    key={`${entry.createdAt}-${idx}`}
                    className={`flex ${entry.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                        entry.role === "user"
                          ? "bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm leading-relaxed"
                          : "bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-editorial text-[16px] leading-relaxed text-slate-900 dark:text-slate-100"
                      }`}
                    >
                      {entry.content}
                    </div>
                  </div>
                ))}

                {userCaption && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl bg-slate-200/60 dark:bg-slate-800/70 px-4 py-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                      {userCaption}
                    </div>
                  </div>
                )}

                {assistantCaption && (
                  <div className="flex justify-start">
                    <div className="max-w-[85%] rounded-2xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-4 py-3 font-editorial text-[16px] leading-relaxed text-slate-900 dark:text-slate-100">
                      {assistantCaption}
                    </div>
                  </div>
                )}
              </>
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Type inside live voice mode */}
          <form
            onSubmit={handleSendTyped}
            className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0"
          >
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 px-3 py-2 focus-within:border-slate-400 dark:focus-within:border-slate-600">
              <input
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                disabled={status !== "listening" && status !== "speaking"}
                placeholder={
                  audioSource === "mic"
                    ? "Or type a message for Clarity to speak aloud..."
                    : "Ask Clarity about the Windows audio playing right now..."
                }
                aria-label="Send text in voice mode"
                className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!typedInput.trim() || (status !== "listening" && status !== "speaking")}
                aria-label="Send message"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
