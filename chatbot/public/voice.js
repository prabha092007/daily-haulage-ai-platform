(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DailyHaulageVoice = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function stripMarkdown(text) {
    return String(text || '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();
  }

  function resolveRecognitionLocale(voiceMode, activeChatLang) {
    const mode = String(voiceMode || 'auto').toLowerCase();
    if (mode === 'ta-in' || mode === 'ta') return 'ta-IN';
    if (mode === 'en-in' || mode === 'en') return 'en-IN';
    return activeChatLang === 'ta' ? 'ta-IN' : 'en-IN';
  }

  function mapSpeechError(code) {
    const err = String(code || '').toLowerCase();
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      return 'Microphone permission denied. Allow mic access in your browser settings or type your message below.';
    }
    if (err === 'audio-capture') {
      return 'No microphone detected on this device. Please connect a mic or continue typing.';
    }
    if (err === 'no-speech') {
      return 'No speech was detected. Try speaking closer to the microphone or type your message.';
    }
    if (err === 'network') {
      return 'Speech recognition network error. You can type your message directly.';
    }
    if (err === 'unsupported') {
      return 'Voice input is not supported in this browser. Chrome or Edge is recommended; text chat remains active.';
    }
    return `Voice interaction error (${err || 'unknown'}). Please continue typing below.`;
  }

  class VoiceAssistantController {
    constructor(options = {}) {
      this.speed = this.clampSpeed(options.speed ?? 1.0);
      this.muted = Boolean(options.muted);
      this.voiceId = options.voiceId || '';
      this.voiceLocale = options.voiceLocale || 'auto';
      this.neuralStatus = {
        neuralTtsConfigured: false,
        ttsProvider: 'browser-fallback',
        fallbackActive: true,
        voices: []
      };
      this.playbackState = 'idle'; // idle | speaking | paused
      this.activeAudio = null;
      this.lastText = '';
      this.lastLanguage = 'en';
      this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    }

    clampSpeed(val) {
      const n = Number(val);
      if (Number.isNaN(n)) return 1.0;
      return Math.min(1.5, Math.max(0.75, Math.round(n * 20) / 20));
    }

    setSpeed(val) {
      this.speed = this.clampSpeed(val);
      if (this.activeAudio) {
        this.activeAudio.playbackRate = this.speed;
      }
      this._emit();
      return this.speed;
    }

    setMuted(flag) {
      this.muted = Boolean(flag);
      if (this.muted) {
        this.stop();
      } else {
        this._emit();
      }
      return this.muted;
    }

    setVoiceId(voiceId) {
      this.voiceId = String(voiceId || '');
      this._emit();
    }

    setVoiceLocale(locale) {
      this.voiceLocale = String(locale || 'auto');
      this._emit();
    }

    setNeuralStatus(status) {
      if (status && typeof status === 'object') {
        this.neuralStatus = { ...this.neuralStatus, ...status };
        this._emit();
      }
    }

    getProviderDisplayLabel() {
      if (this.neuralStatus.neuralTtsConfigured && !this.neuralStatus.fallbackActive) {
        return `Neural TTS (${this.neuralStatus.ttsProvider})`;
      }
      return 'Browser Fallback Voice';
    }

    _emit(extra = {}) {
      if (this.onStateChange) {
        this.onStateChange({
          playbackState: this.playbackState,
          speed: this.speed,
          muted: this.muted,
          voiceId: this.voiceId,
          voiceLocale: this.voiceLocale,
          providerLabel: this.getProviderDisplayLabel(),
          ...extra
        });
      }
    }

    async speak(text, language = 'en', hooks = {}) {
      const clean = stripMarkdown(text);
      if (!clean) return { spoken: false, reason: 'empty' };
      this.lastText = clean;
      this.lastLanguage = language;

      if (this.muted) {
        this._emit({ notice: 'Audio is muted. Unmute to hear spoken replies.' });
        return { spoken: false, reason: 'muted' };
      }

      this.stop({ silent: true });

      // 1. Try secure backend Neural TTS ONLY when configured and not explicitly selecting a browser voice
      const usingBrowserVoice = this.voiceId && this.voiceId.startsWith('browser:');
      if (this.neuralStatus.neuralTtsConfigured && !usingBrowserVoice && this.fetchImpl) {
        try {
          const res = await this.fetchImpl('/api/voice/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: clean,
              language,
              voiceId: this.voiceId,
              speed: this.speed
            })
          });
          const data = await res.json();
          if (res.ok && !data.fallback && data.audioBase64 && typeof Audio === 'function') {
            const audio = new Audio(`data:${data.mimeType || 'audio/mpeg'};base64,${data.audioBase64}`);
            audio.playbackRate = this.speed;
            this.activeAudio = audio;
            this.playbackState = 'speaking';
            this._emit({ providerUsed: data.provider });
            if (hooks.onStart) hooks.onStart(data.provider);

            audio.onended = () => {
              this.activeAudio = null;
              this.playbackState = 'idle';
              this._emit();
              if (hooks.onEnd) hooks.onEnd();
            };
            audio.onerror = () => {
              this.activeAudio = null;
              this.playbackState = 'idle';
              this._emit();
              if (hooks.onError) hooks.onError('Neural audio playback error');
            };
            await audio.play();
            return { spoken: true, provider: data.provider };
          }
          if (data.reason) {
            this.neuralStatus.fallbackActive = true;
          }
        } catch {
          this.neuralStatus.fallbackActive = true;
        }
      }

      // 2. Browser SpeechSynthesis Fallback
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
      const Utterance = typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : null;
      if (!synth || !Utterance) {
        this.playbackState = 'idle';
        this._emit();
        if (hooks.onError) hooks.onError('Browser speech synthesis unavailable.');
        return { spoken: false, reason: 'unsupported' };
      }

      synth.cancel();
      const utterance = new Utterance(clean);
      utterance.lang = language === 'ta' ? 'ta-IN' : 'en-IN';
      utterance.rate = this.speed;

      if (usingBrowserVoice) {
        const targetName = this.voiceId.slice('browser:'.length);
        const match = synth.getVoices().find((v) => v.name === targetName);
        if (match) utterance.voice = match;
      }

      utterance.onstart = () => {
        this.playbackState = 'speaking';
        this._emit({ providerUsed: 'browser-fallback' });
        if (hooks.onStart) hooks.onStart('browser-fallback');
      };
      utterance.onend = () => {
        this.playbackState = 'idle';
        this._emit();
        if (hooks.onEnd) hooks.onEnd();
      };
      utterance.onerror = () => {
        this.playbackState = 'idle';
        this._emit();
        if (hooks.onError) hooks.onError('Browser speech playback failed.');
      };

      synth.speak(utterance);
      return { spoken: true, provider: 'browser-fallback' };
    }

    pause() {
      if (this.playbackState !== 'speaking') return false;
      if (this.activeAudio) {
        this.activeAudio.pause();
        this.playbackState = 'paused';
        this._emit();
        return true;
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.pause();
        this.playbackState = 'paused';
        this._emit();
        return true;
      }
      return false;
    }

    resume() {
      if (this.playbackState !== 'paused') return false;
      if (this.activeAudio) {
        this.activeAudio.play();
        this.playbackState = 'speaking';
        this._emit();
        return true;
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.resume();
        this.playbackState = 'speaking';
        this._emit();
        return true;
      }
      return false;
    }

    stop(opts = {}) {
      if (this.activeAudio) {
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
        this.activeAudio = null;
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
      this.playbackState = 'idle';
      if (!opts.silent) {
        this._emit();
      }
    }
  }

  return {
    stripMarkdown,
    resolveRecognitionLocale,
    mapSpeechError,
    VoiceAssistantController
  };
}));
