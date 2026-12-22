class LlmService {
  constructor(options = {}) {
    this.provider = (options.provider ?? process.env.LLM_PROVIDER ?? 'none').toLowerCase().trim();
    this.openaiKey = options.openaiKey ?? process.env.OPENAI_API_KEY ?? '';
    this.openaiModel = options.openaiModel ?? process.env.OPENAI_MODEL ?? 'gpt-4o-mini';
    this.geminiKey = options.geminiKey ?? process.env.GEMINI_API_KEY ?? '';
    this.geminiModel = options.geminiModel ?? process.env.GEMINI_MODEL ?? 'gemini-2.5-flash';
    this.timeoutMs = Number(options.timeoutMs ?? process.env.LLM_TIMEOUT_MS ?? 8000);
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  getStatus() {
    const active = this.isConfigured();
    return {
      llmConfigured: active,
      llmProvider: active ? this.provider : 'none'
    };
  }

  isConfigured() {
    if (this.provider === 'openai') return Boolean(this.openaiKey && this.openaiKey.trim());
    if (this.provider === 'gemini') return Boolean(this.geminiKey && this.geminiKey.trim());
    return false;
  }

  async _fetchWithTimeout(url, init) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await this.fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Generates a bilingual, KB-grounded natural phrasing response ONLY when valid
   * backend API credentials exist. Never exposes keys, enforces timeouts/rate-limit
   * fallback, and never overrides guardrails.
   */
  async polishApprovedReply({ userMessage, baseReply, language, kb }) {
    if (!this.isConfigured() || typeof this.fetchImpl !== 'function') {
      return { text: baseReply, providerUsed: 'rule-based-fallback' };
    }

    const langLabel =
      language === 'ta'
        ? 'Tamil (Tamil script, polite business tone)'
        : language === 'tanglish'
          ? 'Tanglish (natural polite mix of Tamil words in Latin script and English)'
          : 'Indian English (en-IN, polite business tone)';

    const systemPrompt =
      `You are the ${kb.assistantName} for ${kb.companyName}. ` +
      `Rewrite or refine the provided approved answer naturally in ${langLabel}. ` +
      `STRICT RULES: Do NOT invent prices, freight rates, discounts, live vehicle availability, or delivery timelines. ` +
      `Only state facts present in the approved answer and company services list: ` +
      `${kb.approvedServices.map((s) => s.name).join(', ')}. Keep it concise.`;

    const userPrompt = `Customer said: "${userMessage}"\nApproved base response:\n${baseReply}`;

    try {
      if (this.provider === 'openai') {
        const res = await this._fetchWithTimeout('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.openaiKey}`
          },
          body: JSON.stringify({
            model: this.openaiModel,
            temperature: 0.2,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ]
          })
        });
        if (res.status === 429) {
          return { text: baseReply, providerUsed: 'rule-based-fallback', fallbackReason: 'rate_limited' };
        }
        if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content?.trim();
        if (text) return { text, providerUsed: 'openai' };
      }

      if (this.provider === 'gemini') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiModel)}:generateContent?key=${encodeURIComponent(this.geminiKey)}`;
        const res = await this._fetchWithTimeout(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { temperature: 0.2 }
          })
        });
        if (res.status === 429) {
          return { text: baseReply, providerUsed: 'rule-based-fallback', fallbackReason: 'rate_limited' };
        }
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) return { text, providerUsed: 'gemini' };
      }
    } catch (err) {
      const reason = err && err.name === 'AbortError' ? 'timeout' : 'api_error';
      return { text: baseReply, providerUsed: 'rule-based-fallback', fallbackReason: reason };
    }

    return { text: baseReply, providerUsed: 'rule-based-fallback' };
  }
}

module.exports = { LlmService };
