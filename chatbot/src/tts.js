class NeuralTtsService {
  constructor(options = {}) {
    this.provider = (options.provider ?? process.env.TTS_PROVIDER ?? 'none').toLowerCase().trim();
    this.openaiKey = options.openaiKey ?? process.env.OPENAI_API_KEY ?? '';
    this.elevenLabsKey = options.elevenLabsKey ?? process.env.ELEVENLABS_API_KEY ?? '';
    this.elevenLabsVoiceEn = options.elevenLabsVoiceEn ?? process.env.ELEVENLABS_VOICE_EN ?? '21m00Tcm4TlvDq8ikWAM';
    this.elevenLabsVoiceTa = options.elevenLabsVoiceTa ?? process.env.ELEVENLABS_VOICE_TA ?? this.elevenLabsVoiceEn;
    this.googleKey = options.googleKey ?? process.env.GOOGLE_TTS_API_KEY ?? '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  isConfigured() {
    if (this.provider === 'openai') return Boolean(this.openaiKey && this.openaiKey.trim());
    if (this.provider === 'elevenlabs') return Boolean(this.elevenLabsKey && this.elevenLabsKey.trim());
    if (this.provider === 'google') return Boolean(this.googleKey && this.googleKey.trim());
    return false;
  }

  getStatus() {
    const active = this.isConfigured();
    return {
      neuralTtsConfigured: active,
      ttsProvider: active ? this.provider : 'browser-fallback',
      fallbackActive: !active,
      voices: active
        ? [
            { id: 'neural-en-in', label: `Neural (${this.provider}) - Indian English`, lang: 'en-IN' },
            { id: 'neural-ta-in', label: `Neural (${this.provider}) - Tamil`, lang: 'ta-IN' }
          ]
        : []
    };
  }

  _sanitizeText(text) {
    return String(text || '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim()
      .slice(0, 1500);
  }

  async synthesize({ text, language = 'en', voiceId = '', speed = 1 }) {
    const cleanText = this._sanitizeText(text);
    if (!cleanText) {
      return { ok: false, fallback: true, reason: 'Empty text provided for speech synthesis.' };
    }

    const clampedSpeed = Math.min(1.5, Math.max(0.75, Number(speed) || 1));

    if (!this.isConfigured() || typeof this.fetchImpl !== 'function') {
      return {
        ok: true,
        fallback: true,
        provider: 'browser-fallback',
        reason: 'Neural TTS credentials are not configured; using browser speech synthesis fallback.'
      };
    }

    try {
      if (this.provider === 'openai') {
        const res = await this.fetchImpl('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.openaiKey}`
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini-tts',
            voice: voiceId && !voiceId.startsWith('neural-') ? voiceId : 'alloy',
            input: cleanText,
            speed: clampedSpeed
          })
        });
        if (!res.ok) throw new Error(`OpenAI TTS HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          ok: true,
          fallback: false,
          provider: 'openai',
          mimeType: 'audio/mpeg',
          audioBase64: buf.toString('base64')
        };
      }

      if (this.provider === 'elevenlabs') {
        const targetVoice =
          voiceId && !voiceId.startsWith('neural-')
            ? voiceId
            : language === 'ta'
              ? this.elevenLabsVoiceTa
              : this.elevenLabsVoiceEn;
        const res = await this.fetchImpl(
          `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(targetVoice)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'xi-api-key': this.elevenLabsKey
            },
            body: JSON.stringify({
              text: cleanText,
              model_id: 'eleven_multilingual_v2'
            })
          }
        );
        if (!res.ok) throw new Error(`ElevenLabs HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          ok: true,
          fallback: false,
          provider: 'elevenlabs',
          mimeType: 'audio/mpeg',
          audioBase64: buf.toString('base64')
        };
      }

      if (this.provider === 'google') {
        const langCode = language === 'ta' ? 'ta-IN' : 'en-IN';
        const res = await this.fetchImpl(
          `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(this.googleKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input: { text: cleanText },
              voice: { languageCode: langCode, ssmlGender: 'NEUTRAL' },
              audioConfig: { audioEncoding: 'MP3', speakingRate: clampedSpeed }
            })
          }
        );
        if (!res.ok) throw new Error(`Google TTS HTTP ${res.status}`);
        const json = await res.json();
        if (!json.audioContent) throw new Error('Missing audioContent in Google TTS response');
        return {
          ok: true,
          fallback: false,
          provider: 'google',
          mimeType: 'audio/mpeg',
          audioBase64: json.audioContent
        };
      }
    } catch (err) {
      return {
        ok: true,
        fallback: true,
        provider: 'browser-fallback',
        reason: `Neural TTS unavailable (${err.message}); falling back to browser speech synthesis.`
      };
    }

    return {
      ok: true,
      fallback: true,
      provider: 'browser-fallback',
      reason: 'Unsupported TTS provider; using browser speech synthesis fallback.'
    };
  }
}

module.exports = { NeuralTtsService };
