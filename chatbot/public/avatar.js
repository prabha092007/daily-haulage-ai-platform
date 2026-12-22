(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.DailyHaulageAvatar = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const AVATAR_STATES = Object.freeze({
    IDLE: 'IDLE',
    LISTENING: 'LISTENING',
    PROCESSING: 'PROCESSING',
    SPEAKING: 'SPEAKING',
    ERROR: 'ERROR'
  });

  const STATE_META = Object.freeze({
    IDLE: {
      label: 'Ready',
      description: 'Waiting for your message or enquiry.'
    },
    LISTENING: {
      label: 'Listening',
      description: 'Microphone active — listening to your voice.'
    },
    PROCESSING: {
      label: 'Thinking',
      description: 'Reviewing approved Daily Haulage info...'
    },
    SPEAKING: {
      label: 'Speaking',
      description: 'Reading assistant response aloud.'
    },
    ERROR: {
      label: 'Attention Needed',
      description: 'Temporary connection or audio issue — you can continue typing below.'
    }
  });

  class AvatarController {
    constructor(options = {}) {
      this.state = AVATAR_STATES.IDLE;
      this.message = STATE_META.IDLE.description;
      this.onChange = typeof options.onChange === 'function' ? options.onChange : null;
      this.history = [AVATAR_STATES.IDLE];
    }

    getState() {
      return this.state;
    }

    getMeta() {
      return {
        state: this.state,
        label: STATE_META[this.state].label,
        description: this.message || STATE_META[this.state].description
      };
    }

    setState(nextState, customMessage = '') {
      const normalized = String(nextState || '').toUpperCase();
      if (!Object.hasOwn(AVATAR_STATES, normalized)) {
        throw new Error(`Invalid avatar state: ${nextState}`);
      }
      this.state = AVATAR_STATES[normalized];
      this.message = customMessage ? String(customMessage) : STATE_META[this.state].description;
      this.history.push(this.state);
      if (this.history.length > 25) {
        this.history.shift();
      }
      if (this.onChange) {
        this.onChange(this.getMeta());
      }
      return this.getMeta();
    }

    reset() {
      return this.setState(AVATAR_STATES.IDLE);
    }
  }

  return {
    AVATAR_STATES,
    STATE_META,
    AvatarController
  };
}));
