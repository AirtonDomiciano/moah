import {
  emptyDialogue,
  interpretUtterance,
  outboundText,
  type VoiceDialogue,
} from "./voice-dialogue.js";
import { recordVoice } from "../../domain/observability.js";
import {
  DEFAULT_VOICE_LIMITS,
  WAKE_GREETING,
  isStopCommand,
  type VoiceLimits,
  type VoicePhase,
  type VoiceSample,
  type VoiceSnapshot,
  type WakeDetector,
  type MicrophoneState,
} from "../../domain/voice.js";

export interface VoicePorts {
  detector: WakeDetector;
  transcribe(samples: readonly VoiceSample[]): string;
  ask(text: string): Promise<string>;
  limits?: VoiceLimits;
}

export class VoiceSession {
  private phase: VoicePhase = "desligado";
  private microphone: MicrophoneState = "liberado";
  private listening = false;
  private spoken: string[] = [];
  private lastAnswer: string | null = null;
  private discardedSamples = 0;
  private detectorCalls = 0;
  private llmCalls = 0;
  private buffer: VoiceSample[] = [];
  private listenStarted = 0;
  private lastSpeechAt = 0;
  private speechSeen = false;
  private ending = false;
  private dialogue: VoiceDialogue = emptyDialogue();
  private generation = 0;
  private readonly limits: VoiceLimits;
  private idle: Promise<void> = Promise.resolve();

  constructor(
    private readonly ports: VoicePorts,
    private readonly clock: { now(): number },
  ) {
    this.limits = ports.limits ?? DEFAULT_VOICE_LIMITS;
    this.phaseStarted = this.clock.now();
  }

  private phaseStarted: number;

  enable(microphone: "disponivel" | "indisponivel"): VoiceSnapshot {
    if (microphone === "indisponivel") {
      this.reset("desligado", "indisponivel", false);
      return this.snapshot();
    }
    this.generation += 1;
    this.buffer = [];
    this.ending = false;
    this.dialogue = emptyDialogue();
    this.setPhase("aguardando");
    this.microphone = "retido";
    this.listening = true;
    return this.snapshot();
  }

  disable(): VoiceSnapshot {
    this.generation += 1;
    this.reset("desligado", "liberado", false);
    return this.snapshot();
  }

  push(sample: VoiceSample): VoiceSnapshot {
    if (!this.listening || sample.origin === "assistente") {
      if (this.listening && sample.origin === "assistente") {
        this.discardedSamples += 1;
      }
      return this.snapshot();
    }
    if (
      this.phase === "saudacao" ||
      this.phase === "transcrevendo" ||
      this.phase === "executando" ||
      this.phase === "falando"
    ) {
      this.discardedSamples += 1;
      return this.snapshot();
    }
    if (this.phase === "aguardando") {
      this.detectorCalls += 1;
      if (this.ports.detector.decide(sample).heardName) {
        this.beginGreeting();
      }
      return this.snapshot();
    }
    this.acceptRequestSample(sample);
    return this.snapshot();
  }

  tick(): VoiceSnapshot {
    if (this.phase !== "ouvindo") {
      return this.snapshot();
    }
    const now = this.clock.now();
    const elapsed = now - this.listenStarted;
    if (!this.speechSeen && elapsed >= this.limits.noSpeechMs) {
      this.discardBuffer();
      this.closeConversation();
      return this.snapshot();
    }
    if (this.speechSeen && now - this.lastSpeechAt >= this.limits.silenceAfterSpeechMs) {
      this.finishListen();
    }
    return this.snapshot();
  }

  playbackEnded(): VoiceSnapshot {
    if (this.phase === "saudacao" && this.listening) {
      this.beginListen();
    } else if (this.phase === "falando" && this.listening) {
      if (this.ending) {
        this.ending = false;
        this.closeConversation();
      } else {
        this.beginListen();
      }
    }
    return this.snapshot();
  }

  interrupt(): VoiceSnapshot {
    if (
      this.phase === "saudacao" ||
      this.phase === "falando" ||
      this.phase === "transcrevendo" ||
      this.phase === "executando"
    ) {
      this.generation += 1;
      this.discardBuffer();
      this.ending = false;
      this.dialogue = emptyDialogue();
      this.setPhase(this.listening ? "aguardando" : "desligado");
    }
    return this.snapshot();
  }

  get settled(): Promise<void> {
    return this.idle;
  }

  snapshot(): VoiceSnapshot {
    return {
      phase: this.phase,
      microphone: this.microphone,
      listening: this.listening,
      spoken: [...this.spoken],
      lastAnswer: this.lastAnswer,
      discardedSamples: this.discardedSamples,
      detectorCalls: this.detectorCalls,
      llmCalls: this.llmCalls,
      bargeInValidated: false,
    };
  }

  private beginGreeting(): void {
    this.discardBuffer();
    this.setPhase("saudacao");
    this.spoken.push(WAKE_GREETING);
  }

  private acceptRequestSample(sample: VoiceSample): void {
    if (sample.kind === "ruido" || sample.kind === "musica" || sample.kind === "silencio") {
      if (sample.kind === "silencio") {
        this.tick();
      }
      return;
    }
    if (sample.kind === "fim") {
      this.finishListen();
      return;
    }
    this.speechSeen = true;
    this.lastSpeechAt = this.clock.now();
    this.buffer.push(sample);
    if (this.buffer.length > this.limits.maxSamples) {
      this.buffer.shift();
      this.discardedSamples += 1;
    }
  }

  private finishListen(): void {
    const samples = this.buffer;
    this.buffer = [];
    this.speechSeen = false;
    this.setPhase("transcrevendo");
    let text = "";
    try {
      text = this.ports.transcribe(samples).trim();
    } catch {
      this.beginListen();
      return;
    }
    if (!text) {
      this.beginListen();
      return;
    }
    if (isStopCommand(text)) {
      this.closeConversation();
      return;
    }
    const decision = interpretUtterance(this.dialogue, text);
    this.dialogue = decision.state;
    if (decision.kind === "end") {
      if (!decision.speak) {
        this.closeConversation();
        return;
      }
      this.ending = true;
      this.lastAnswer = decision.speak;
      this.setPhase("falando");
      this.spoken.push(decision.speak);
      return;
    }
    if (decision.kind === "ask") {
      this.lastAnswer = decision.speak;
      this.setPhase("falando");
      this.spoken.push(decision.speak);
      return;
    }
    if (decision.kind === "review") {
      this.dialogue = { ...this.dialogue, acoes: [...this.dialogue.acoes, `review:${decision.us}`] };
    }
    const outbound = outboundText(decision);
    if (!outbound) {
      this.beginListen();
      return;
    }
    const generation = ++this.generation;
    this.setPhase("executando");
    this.llmCalls += 1;
    this.idle = this.ports
      .ask(outbound)
      .then((answer) => {
        if (generation !== this.generation || !this.listening) {
          return;
        }
        this.lastAnswer = answer;
        this.setPhase("falando");
        this.spoken.push(answer);
      })
      .catch(() => {
        if (generation !== this.generation || !this.listening) {
          return;
        }
        this.lastAnswer = null;
        this.beginListen();
      });
  }

  private beginListen(): void {
    this.setPhase("ouvindo");
    this.listenStarted = this.clock.now();
    this.lastSpeechAt = this.listenStarted;
    this.speechSeen = false;
    this.discardBuffer();
  }

  private closeConversation(): void {
    this.ending = false;
    this.dialogue = emptyDialogue();
    this.speechSeen = false;
    this.setPhase("aguardando");
  }

  private setPhase(phase: VoicePhase): void {
    if (this.phase === phase) return;
    const previous = this.phase;
    const now = this.clock.now();
    const durationMs = Math.max(0, now - this.phaseStarted);
    this.phase = phase;
    this.phaseStarted = now;
    const stage = phaseStage(previous);
    if (!stage) return;
    try {
      recordVoice({ event: stage.event, stage: stage.stage, durationMs, status: "success", result: stage.result });
    } catch {
      // A sessão de voz continua mesmo se a telemetria falhar.
    }
  }

  private discardBuffer(): void {
    this.discardedSamples += this.buffer.length;
    this.buffer = [];
  }

  private reset(phase: VoicePhase, microphone: MicrophoneState, listening: boolean): void {
    this.setPhase(phase);
    this.microphone = microphone;
    this.listening = listening;
    this.discardBuffer();
    this.speechSeen = false;
    this.ending = false;
    this.dialogue = emptyDialogue();
  }
}

function phaseStage(phase: VoicePhase): { event: string; stage: string; result: "greeting" | "reply" | null } | null {
  if (phase === "saudacao") return { event: "speech.synthesize", stage: "greeting", result: "greeting" };
  if (phase === "ouvindo") return { event: "audio.capture", stage: "capture", result: null };
  if (phase === "transcrevendo") return { event: "speech.transcribe", stage: "transcribe", result: null };
  if (phase === "executando") return { event: "tool.execute", stage: "execute", result: null };
  if (phase === "falando") return { event: "speech.synthesize", stage: "synthesize", result: "reply" };
  return null;
}
