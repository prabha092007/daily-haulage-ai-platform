const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const lang = require('./language');
const { LlmService } = require('./llm');
const {
  VEHICLE_OPTIONS,
  TRIP_FREQUENCIES,
  isSkipValue,
  validateIndianMobile,
  validateOptionalEmail,
  parseAndNormalizeWeight,
  normalizeVehicleOption,
  normalizeTripFrequency,
  extractRouteFromMessage
} = require('./validation');

const CUSTOMER_FIELDS = [
  {
    key: 'Customer Name',
    prompts: {
      en: 'May I have your **full name**, please?',
      ta: 'உங்கள் **முழு பெயர்** என்ன?',
      tanglish: 'Ungal **full name** enna?'
    },
    errors: {
      en: 'Please enter a valid name (at least 2 characters).',
      ta: 'தயவுசெய்து சரியான பெயரை உள்ளிடவும் (குறைந்தது 2 எழுத்துக்கள்).',
      tanglish: 'Dayavuseidhu sariyana peyar sollunga (at least 2 characters).'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Mobile Number',
    prompts: {
      en: 'Thank you! What is your **mobile number** (10-digit Indian mobile) so our team can reach you?',
      ta: 'நன்றி! எங்கள் குழு உங்களைத் தொடர்பு கொள்ள 10 இலக்க **கைபேசி எண்** (Mobile Number) என்ன?',
      tanglish: 'Nandri! Enga team contact panna ungal 10-digit **mobile number** sollunga?'
    },
    errors: {
      en: 'Please provide a valid 10-digit Indian mobile number (e.g., +91 98765 43210).',
      ta: 'சரியான 10 இலக்க இந்திய கைபேசி எண்ணை உள்ளிடவும் (உதாரணம்: +91 98765 43210).',
      tanglish: 'Sariyana 10-digit Indian mobile number kodunga (e.g., +91 98765 43210).'
    },
    required: true,
    parse: (v) => {
      const res = validateIndianMobile(v);
      return res.valid ? { valid: true, value: res.normalized } : { valid: false };
    }
  },
  {
    key: 'Email Address',
    prompts: {
      en: 'What is your **email address**? (Optional — type "skip" if you prefer phone contact only.)',
      ta: 'உங்கள் **மின்னஞ்சல் முகவரி (Email)** என்ன? (விருப்பமானால் "தவிர்" எனத் தட்டச்சு செய்யவும்.)',
      tanglish: 'Ungal **email address** enna? (Optional — illa-na "skip" sollunga.)'
    },
    errors: {
      en: 'Please enter a valid email address (e.g., name@company.com) or type "skip".',
      ta: 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும் அல்லது "தவிர்" எனத் தட்டச்சு செய்யவும்.',
      tanglish: 'Sariyana email address kodunga illa "skip" type pannunga.'
    },
    required: false,
    parse: (v) => validateOptionalEmail(v)
  },
  {
    key: 'Company Name',
    prompts: {
      en: 'What is your **company or business name**? (Type "skip" or "individual" if not applicable.)',
      ta: 'உங்கள் **நிறுவனம் அல்லது வணிகப் பெயர்** என்ன? (தனிநபர் என்றால் "தவிர்" எனத் தட்டச்சு செய்யவும்.)',
      tanglish: 'Ungal **company / business name** enna? (Individual-na "skip" sollunga.)'
    },
    required: false,
    parse: (v) => ({
      valid: true,
      value: isSkipValue(v) ? 'Individual / Not Specified' : v.trim()
    })
  },
  {
    key: 'Pickup Location',
    prompts: {
      en: 'Where is the **pickup location** (city / industrial area)?',
      ta: 'சரக்கு **ஏற்றும் இடம் (Pickup Location)** எங்கே உள்ளது?',
      tanglish: 'Sarakku **pickup location** (city / area) enga irukku?'
    },
    errors: {
      en: 'Please enter a clear pickup city or location (at least 2 characters, not just a number).',
      ta: 'தயவுசெய்து தெளிவான ஏற்றும் நகரம் அல்லது இடத்தை உள்ளிடவும்.',
      tanglish: 'Sariyana pickup city illa location sollunga.'
    },
    required: true,
    parse: (v) => {
      const clean = v.trim();
      const valid = clean.length >= 2 && !/^\d+(\s*(kg|ton|tons))?$/i.test(clean);
      return { valid, value: clean };
    }
  },
  {
    key: 'Delivery Location',
    prompts: {
      en: 'Where is the **delivery location** (destination city / area)?',
      ta: 'சரக்கு **இறக்கும் இடம் (Delivery Location)** எங்கே?',
      tanglish: 'Sarakku **delivery location** (destination) enga?'
    },
    errors: {
      en: 'Please enter a clear delivery city or location.',
      ta: 'தயவுசெய்து தெளிவான சேருமிடத்தை உள்ளிடவும்.',
      tanglish: 'Sariyana delivery city illa location sollunga.'
    },
    required: true,
    parse: (v) => {
      const clean = v.trim();
      const valid = clean.length >= 2 && !/^\d+(\s*(kg|ton|tons))?$/i.test(clean);
      return { valid, value: clean };
    }
  },
  {
    key: 'Goods Type',
    prompts: {
      en: 'What **goods or material** do you need transported? (e.g., boxed electronics, machinery, FMCG, raw materials)',
      ta: 'என்ன **வகையான சரக்கு / பொருள் (Goods Description)** கொண்டு செல்ல வேண்டும்?',
      tanglish: 'Enna **goods / material** anuppanum? (e.g., boxes, machinery, FMCG)'
    },
    errors: {
      en: 'Please briefly describe the goods or material.',
      ta: 'சரக்கின் வகையைச் சுருக்கமாகக் குறிப்பிடவும்.',
      tanglish: 'Sarakku description konjam sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Approximate Weight',
    prompts: {
      en: 'What is the **approximate load weight**? Please include the unit (`kg` or `tons`, e.g., `500 kg`, `8.5 tons`, or `not sure`).',
      ta: 'சரக்கின் **தோராயமான எடை** எவ்வளவு? (`kg` அல்லது `tons`/`டன்` அலகுடன் குறிப்பிடவும், எ.கா: `500 kg`, `8 tons`, அல்லது `தெரியாது`).',
      tanglish: 'Sarakkoda **approximate load weight** evlo? (`kg` illa `tons` unit-oda sollunga, e.g., `500 kg`, `8 tons`, or `not sure`).'
    },
    errors: {
      en: 'Please enter a positive weight with a unit (`kg` or `tons`, e.g., `1200 kg` or `5 tons`), or type `not sure`.',
      ta: 'தயவுசெய்து நேர்மறை எண் மற்றும் அலகை (`kg` அல்லது `tons`) குறிப்பிடவும் (உதாரணம்: `500 kg` அல்லது `5 tons`), அல்லது `தெரியாது` என உள்ளிடவும்.',
      tanglish: 'Positive number matrum unit (`kg` illa `tons`) serthu sollunga (e.g., `500 kg` or `5 tons`), illa `not sure` sollunga.'
    },
    required: true,
    parse: (v) => {
      const res = parseAndNormalizeWeight(v);
      if (!res.valid) return { valid: false };
      return {
        valid: true,
        value: res.formatted,
        extraDraft: res.requiresCapacityReview ? { 'Capacity Review Required': true } : { 'Capacity Review Required': false }
      };
    }
  },
  {
    key: 'Vehicle Requirement',
    prompts: {
      en: `Please choose a **preferred vehicle type** (do not worry if unsure — choose option 7):\n• ${VEHICLE_OPTIONS.join('\n• ')}`,
      ta: `தயவுசெய்து **வாகன வகையைத்** தேர்ந்தெடுக்கவும்:\n• ${VEHICLE_OPTIONS.join('\n• ')}`,
      tanglish: `Indha **vehicle type** options-la onnu select pannunga:\n• ${VEHICLE_OPTIONS.join('\n• ')}`
    },
    errors: {
      en: `Please select one of the supported vehicle options (avoid generic "truck"/"lorry"): ${VEHICLE_OPTIONS.join(', ')}.`,
      ta: `தயவுசெய்து குறிப்பிட்ட வாகன வகையைத் தேர்ந்தெடுக்கவும் (எ.கா: ${VEHICLE_OPTIONS.join(', ')}).`,
      tanglish: `Specific vehicle option select pannunga (generic "truck"/"lorry" vendam): ${VEHICLE_OPTIONS.join(', ')}.`
    },
    required: true,
    parse: (v) => normalizeVehicleOption(v)
  },
  {
    key: 'Trip Frequency',
    prompts: {
      en: `What is your **trip frequency**? (${TRIP_FREQUENCIES.join(' / ')})`,
      ta: `உங்கள் **பயண அதிர்வெண் (Trip Frequency)** என்ன? (${TRIP_FREQUENCIES.join(' / ')})`,
      tanglish: `Ungal **trip frequency** enna? (${TRIP_FREQUENCIES.join(' / ')})`
    },
    errors: {
      en: `Please choose a valid trip frequency: ${TRIP_FREQUENCIES.join(', ')}.`,
      ta: `சரியான பயண அதிர்வெண்ணைத் தேர்ந்தெடுக்கவும்: ${TRIP_FREQUENCIES.join(', ')}.`,
      tanglish: `Valid trip frequency sollunga: ${TRIP_FREQUENCIES.join(', ')}.`
    },
    required: true,
    parse: (v) => normalizeTripFrequency(v)
  },
  {
    key: 'Required Date',
    prompts: {
      en: 'What is your **required pickup date**? (e.g., 2026-12-15, Tomorrow, or Next Monday)',
      ta: 'வாகனம் **தேவைப்படும் தேதி (Required Date)** எப்போது?',
      tanglish: 'Vandi **required pickup date** eppo venum? (e.g., 2026-12-15, Tomorrow)'
    },
    errors: {
      en: 'Please specify when you need the vehicle.',
      ta: 'வாகனம் தேவைப்படும் தேதியைக் குறிப்பிடவும்.',
      tanglish: 'Vandi thevaipadum date sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Remarks',
    prompts: {
      en: 'Any **additional requirements or remarks**? (e.g., loading dock, tarpaulin needed, or type "none")',
      ta: 'கூடுதல் **தேவைகள் அல்லது குறிப்புகள் (Additional Requirements)** ஏதேனும் உள்ளதா? (இல்லையெனில் "இல்லை" எனத் தட்டச்சு செய்யவும்)',
      tanglish: 'Vera edhavadhu **additional requirements / remarks** irukka? (illa-na "none" sollunga)'
    },
    required: false,
    parse: (v) => ({
      valid: true,
      value: isSkipValue(v) ? 'None' : v.trim()
    })
  }
];

const FLEET_PARTNER_FIELDS = [
  {
    key: 'Partner Name',
    prompts: {
      en: 'Great! Let us register your fleet partner profile. What is the **owner or partner name**?',
      ta: 'நல்லது! உங்கள் வாகனக் கூட்டாளர் பதிவைத் தொடங்குவோம். **உரிமையாளர் / கூட்டாளர் பெயர்** என்ன?',
      tanglish: 'Super! Fleet partner register pannalam. **Owner / partner name** enna?'
    },
    errors: {
      en: 'Please enter a valid owner or partner name (at least 2 characters).',
      ta: 'சரியான உரிமையாளர் பெயரை உள்ளிடவும்.',
      tanglish: 'Sariyana owner / partner name sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Mobile Number',
    prompts: {
      en: 'What is your **10-digit mobile number**?',
      ta: 'உங்கள் 10 இலக்க **கைபேசி எண்** என்ன?',
      tanglish: 'Ungal 10-digit **mobile number** enna?'
    },
    errors: {
      en: 'Please provide a valid 10-digit Indian mobile number.',
      ta: 'சரியான 10 இலக்க இந்திய கைபேசி எண்ணை உள்ளிடவும்.',
      tanglish: 'Sariyana 10-digit Indian mobile number kodunga.'
    },
    required: true,
    parse: (v) => {
      const res = validateIndianMobile(v);
      return res.valid ? { valid: true, value: res.normalized } : { valid: false };
    }
  },
  {
    key: 'Email Address',
    prompts: {
      en: 'What is your **email address**? (Optional — type "skip" if not applicable.)',
      ta: 'உங்கள் **மின்னஞ்சல் முகவரி** என்ன? (விருப்பமானால் "தவிர்" எனத் தட்டச்சு செய்யவும்.)',
      tanglish: 'Ungal **email address** enna? (Optional — illa-na "skip" sollunga.)'
    },
    errors: {
      en: 'Please enter a valid email address or type "skip".',
      ta: 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும் அல்லது "தவிர்" எனத் தட்டச்சு செய்யவும்.',
      tanglish: 'Sariyana email address kodunga illa "skip" type pannunga.'
    },
    required: false,
    parse: (v) => validateOptionalEmail(v)
  },
  {
    key: 'Company Name',
    prompts: {
      en: 'What is your **company or fleet name**? (Type "skip" if individual operator.)',
      ta: 'உங்கள் **நிறுவனம் அல்லது ஃப்ளீட் பெயர்** என்ன? (தனிநபர் எனில் "தவிர்" எனத் தட்டச்சு செய்யவும்.)',
      tanglish: 'Ungal **company / fleet name** enna? (Individual operator-na "skip" sollunga.)'
    },
    required: false,
    parse: (v) => ({
      valid: true,
      value: isSkipValue(v) ? 'Individual Operator' : v.trim()
    })
  },
  {
    key: 'Vehicle Type',
    prompts: {
      en: `What **type of vehicle(s)** do you operate?\n• ${VEHICLE_OPTIONS.slice(0, 6).join('\n• ')}`,
      ta: `உங்களிடம் உள்ள **வாகன வகை** என்ன?\n• ${VEHICLE_OPTIONS.slice(0, 6).join('\n• ')}`,
      tanglish: `Ungakitta enna **vehicle type** irukku?\n• ${VEHICLE_OPTIONS.slice(0, 6).join('\n• ')}`
    },
    errors: {
      en: 'Please specify the commercial vehicle type (e.g., 20 ft container, 1–7 ton LCV, Tipper).',
      ta: 'சரியான வாகன வகையைக் குறிப்பிடவும்.',
      tanglish: 'Specific vehicle type sollunga (e.g., 20 ft container, 1–7 ton LCV).'
    },
    required: true,
    parse: (v) => {
      const normalized = normalizeVehicleOption(v);
      if (normalized.valid) return normalized;
      if (v.trim().length >= 4 && !/^(truck|lorry|vandi|vehicle|லாரி|டிரக்|வாகனம்)$/i.test(v.trim())) {
        return { valid: true, value: v.trim() };
      }
      return { valid: false };
    }
  },
  {
    key: 'Number of Vehicles',
    prompts: {
      en: 'How many **vehicles** are in your fleet?',
      ta: 'உங்களிடம் எத்தனை **வாகனங்கள்** உள்ளன?',
      tanglish: 'Ungakitta ethanai **vehicles** irukku?'
    },
    errors: {
      en: 'Please enter a valid positive number of vehicles (e.g., 2).',
      ta: 'வாகனங்களின் எண்ணிக்கையைச் சரியாக உள்ளிடவும் (எ.கா: 2).',
      tanglish: 'Valid positive vehicle count sollunga (e.g., 2).'
    },
    required: true,
    parse: (v) => {
      const m = v.trim().match(/^(\d+)$/);
      const n = m ? Number.parseInt(m[1], 10) : Number.parseInt(v.replace(/\D/g, ''), 10);
      return Number.isFinite(n) && n > 0 ? { valid: true, value: String(n) } : { valid: false };
    }
  },
  {
    key: 'Vehicle Registration Details',
    prompts: {
      en: 'Please share your **vehicle registration number(s)** (e.g., TN-38-AB-1234).',
      ta: 'உங்கள் **வாகனப் பதிவு எண் (Registration Number)** விவரத்தை உள்ளிடவும் (எ.கா: TN-38-AB-1234).',
      tanglish: 'Ungal **vehicle registration number(s)** sollunga (e.g., TN-38-AB-1234).'
    },
    errors: {
      en: 'Please provide valid vehicle registration details (at least 4 characters).',
      ta: 'சரியான வாகனப் பதிவு எண்ணை உள்ளிடவும்.',
      tanglish: 'Sariyana vehicle registration details kodunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 4 ? { valid: true, value: v.trim().toUpperCase() } : { valid: false })
  },
  {
    key: 'City',
    prompts: {
      en: 'Where is your **base vehicle location / city**?',
      ta: 'உங்கள் வாகனம் இருக்கும் **முதன்மை நகரம் / இடம் (Vehicle Location)** எங்கே?',
      tanglish: 'Ungal **vehicle base location / city** enga?'
    },
    errors: {
      en: 'Please enter your vehicle location / city.',
      ta: 'வாகனம் இருக்கும் நகரத்தை உள்ளிடவும்.',
      tanglish: 'Vehicle location / city sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Preferred Routes',
    prompts: {
      en: 'What are your **operating routes**? (e.g., Coimbatore - Chennai - Bengaluru)',
      ta: 'நீங்கள் இயக்கும் **வழித்தடங்கள் (Operating Routes)** எவை?',
      tanglish: 'Neenga operate pannum **routes** enna? (e.g., Coimbatore - Chennai)'
    },
    errors: {
      en: 'Please enter your preferred operating routes.',
      ta: 'உங்கள் இயக்க வழித்தடங்களை உள்ளிடவும்.',
      tanglish: 'Operating routes sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Availability',
    prompts: {
      en: 'What is your **vehicle availability**? (e.g., Immediate, Weekdays, From next week)',
      ta: 'வாகனம் **எப்போது கிடைக்கும் (Availability)**?',
      tanglish: 'Vehicle **availability** eppo? (e.g., Immediate, Weekdays)'
    },
    errors: {
      en: 'Please specify your vehicle availability.',
      ta: 'வாகனம் கிடைக்கும் நேரத்தைக் குறிப்பிடவும்.',
      tanglish: 'Vehicle availability sollunga.'
    },
    required: true,
    parse: (v) => (v.trim().length >= 2 ? { valid: true, value: v.trim() } : { valid: false })
  },
  {
    key: 'Additional Details',
    prompts: {
      en: 'Any **additional details** (permit type, body specs, etc.)? Type "none" if nothing else.',
      ta: 'கூடுதல் **விவரங்கள் (Additional Details)** ஏதேனும் உள்ளதா? (இல்லையெனில் "இல்லை" எனத் தட்டச்சு செய்யவும்.)',
      tanglish: 'Vera edhavadhu **additional details** irukka? (illa-na "none" sollunga.)'
    },
    required: false,
    parse: (v) => ({
      valid: true,
      value: isSkipValue(v) ? 'None' : v.trim()
    })
  }
];

function getFieldPrompt(field, language) {
  return field.prompts[language] || field.prompts.en;
}

function getFieldError(field, language) {
  return (field.errors && (field.errors[language] || field.errors.en)) || 'Invalid input.';
}

class ChatbotEngine {
  constructor(db, options = {}) {
    this.db = db;
    const kbPath = options.kbPath || path.join(__dirname, '..', 'data', 'company-kb.json');
    this.kb = JSON.parse(fs.readFileSync(kbPath, 'utf8'));
    this.llm = options.llm || new LlmService();
    this.sessions = new Map();
    this._loadPersistedSessions();
  }

  _loadPersistedSessions() {
    if (typeof this.db.getConversations !== 'function') return;
    const saved = this.db.getConversations();
    for (const s of saved) {
      if (s && s.id) {
        this.sessions.set(s.id, {
          ...s,
          languagePreference: s.languagePreference || 'auto',
          language: s.language || 'en',
          history: Array.isArray(s.history) ? s.history : [],
          lastQuickReplies: Array.isArray(s.lastQuickReplies) ? s.lastQuickReplies : []
        });
      }
    }
  }

  _persistSession(session) {
    if (typeof this.db.saveConversation === 'function') {
      this.db.saveConversation(session);
    }
  }

  createSession(existingId, languagePreference = 'auto', ownerId = null, guestCapability = null) {
    const id = existingId || crypto.randomUUID();
    const pref = lang.normalizePreference(languagePreference);
    const session = {
      id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      mode: 'idle',
      stepIndex: 0,
      ownerId: ownerId || null,
      guestCapabilityHash: guestCapability ? guestCapability.hash : null,
      guestCapabilityCreatedAt: guestCapability ? guestCapability.createdAt : null,
      guestCapabilityExpiresAt: guestCapability ? guestCapability.expiresAt : null,
      guestCapabilityRevokedAt: null,
      languagePreference: pref,
      language: pref === 'ta' ? 'ta' : 'en',
      draft: {},
      editingField: null,
      history: [],
      lastQuickReplies: [],
      lastSavedLeadId: null,
      lastSavedPartnerId: null,
      incompleteLog: null
    };
    this.sessions.set(id, session);
    this._persistSession(session);
    return session;
  }

  getSession(id) {
    if (this.sessions.has(id)) return this.sessions.get(id);
    if (typeof this.db.getConversation === 'function') {
      const persisted = this.db.getConversation(id);
      if (persisted) {
        this.sessions.set(id, persisted);
        return persisted;
      }
    }
    return null;
  }

  revokeGuestCapability(session) {
    if (!session || session.ownerId || !session.guestCapabilityHash || session.guestCapabilityRevokedAt) {
      return false;
    }
    session.guestCapabilityHash = null;
    session.guestCapabilityRevokedAt = new Date().toISOString();
    session.updatedAt = session.guestCapabilityRevokedAt;
    this._persistSession(session);
    return true;
  }

  setSessionLanguage(sessionId, languagePreference, ownerId = null, guestCapability = null) {
    const session = this.getSession(sessionId) ||
      this.createSession(sessionId, languagePreference, ownerId, guestCapability);
    const pref = lang.normalizePreference(languagePreference);
    session.languagePreference = pref;
    if (pref === 'en') session.language = 'en';
    if (pref === 'ta') session.language = 'ta';
    session.updatedAt = new Date().toISOString();
    this._persistSession(session);
    return {
      sessionId: session.id,
      languagePreference: session.languagePreference,
      language: session.language,
      speechLocale: lang.getSpeechLocale(session.language)
    };
  }

  getAllSessionsSummary() {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.id,
      mode: s.mode,
      language: s.language || 'en',
      languagePreference: s.languagePreference || 'auto',
      stepIndex: s.stepIndex,
      collectedCount: Object.keys(s.draft || {}).length,
      lastSavedLeadId: s.lastSavedLeadId,
      lastSavedPartnerId: s.lastSavedPartnerId,
      incompleteLog: s.incompleteLog,
      updatedAt: s.updatedAt
    }));
  }

  getWelcomePayload(sessionId, languagePreference = 'auto', ownerId = null, guestCapability = null) {
    const existing = sessionId ? this.getSession(sessionId) : null;
    const session = existing ||
      this.createSession(sessionId, languagePreference, ownerId, guestCapability);
    if (languagePreference && languagePreference !== 'auto') {
      session.languagePreference = lang.normalizePreference(languagePreference);
      session.language = session.languagePreference === 'ta' ? 'ta' : 'en';
    }

    const activeLang = session.language || 'en';
    const greeting = lang.t(activeLang, 'welcome', this.kb);
    const quickReplies = lang.t(activeLang, 'quickMain');

    if (session.history.length === 0) {
      session.history.push({ role: 'assistant', content: greeting, timestamp: new Date().toISOString(), language: activeLang });
      session.lastQuickReplies = quickReplies;
      this._persistSession(session);
    }

    return {
      sessionId: session.id,
      reply: greeting,
      mode: session.mode,
      stepIndex: session.stepIndex,
      language: activeLang,
      languagePreference: session.languagePreference,
      speechLocale: lang.getSpeechLocale(activeLang),
      history: session.history,
      quickReplies: session.lastQuickReplies.length ? session.lastQuickReplies : quickReplies
    };
  }

  async handleMessage(sessionId, rawMessage, options = {}) {
    const session = this.getSession(sessionId) || this.createSession(
      sessionId,
      options.languagePreference || 'auto',
      options.ownerId,
      options.guestCapability
    );
    if (options.languagePreference !== undefined) {
      session.languagePreference = lang.normalizePreference(options.languagePreference);
    }

    const message = String(rawMessage || '').trim();
    session.updatedAt = new Date().toISOString();

    const detectedLang = lang.detectLanguage(message, session.languagePreference, session.language || 'en');
    session.language = detectedLang;

    if (!message) {
      return this._reply(session, lang.t(detectedLang, 'emptyInput'), lang.t(detectedLang, 'quickIdle'));
    }

    session.history.push({
      role: 'user',
      content: message,
      timestamp: new Date().toISOString(),
      language: detectedLang
    });

    // 1. Strict guardrails
    const guardrailResult = await this._checkGuardrails(session, message, detectedLang);
    if (guardrailResult) {
      return guardrailResult;
    }

    // 2. Cancellation / stop during active collection or confirmation
    if (this._isInFlow(session)) {
      const inConfirm = session.mode === 'confirming_customer' || session.mode === 'confirming_partner';
      const shouldCancel = inConfirm ? lang.isCancelOrNo(message) : lang.isExplicitCancel(message);
      if (shouldCancel) {
        return await this._handleIncompleteEnquiry(session, 'Customer cancelled or paused mid-enquiry.', detectedLang);
      }
    }

    // 3. Confirmation state
    if (session.mode === 'confirming_customer' || session.mode === 'confirming_partner') {
      return await this._handleConfirmationState(session, message, detectedLang);
    }

    // 4. Active single-question collection
    if (session.mode === 'collecting_customer' || session.mode === 'collecting_partner') {
      if (lang.isBackCommand(message) && !session.editingField) {
        const fields = session.mode === 'collecting_customer' ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;
        if (session.stepIndex === 0) {
          return this._reply(
            session,
            `${lang.t(detectedLang, 'alreadyFirstStep')} ${getFieldPrompt(fields[0], detectedLang)}`,
            this._getFieldQuickReplies(fields[0].key, detectedLang)
          );
        }
        session.stepIndex -= 1;
        const prevField = fields[session.stepIndex];
        return this._reply(
          session,
          `${lang.t(detectedLang, 'wentBack')}${getFieldPrompt(prevField, detectedLang)}`,
          this._getFieldQuickReplies(prevField.key, detectedLang)
        );
      }

      const faqMatch = this._matchFaq(message);
      if (faqMatch && this._looksLikeQuestion(message)) {
        const fields = session.mode === 'collecting_customer' ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;
        const currentField = fields[session.stepIndex];
        return this._reply(
          session,
          `${this._localizedFaqAnswer(faqMatch, detectedLang)}\n\n${lang.t(detectedLang, 'midFlowResume')}${getFieldPrompt(currentField, detectedLang)}`,
          this._getFieldQuickReplies(currentField.key, detectedLang)
        );
      }
      return this._handleFieldAnswer(session, message, detectedLang);
    }

    // 5. Idle / completed / incomplete intent detection
    return await this._handleIdleIntent(session, message, detectedLang);
  }

  _isInFlow(session) {
    return [
      'collecting_customer',
      'confirming_customer',
      'collecting_partner',
      'confirming_partner'
    ].includes(session.mode);
  }

  _looksLikeQuestion(message) {
    return (
      message.includes('?') ||
      /^(what|which|how|do you|can you|who|when|where|என்ன|எப்படி|எந்த|எப்போது|எங்கே)/i.test(message.trim()) ||
      lang.containsKeyword(message, ['enna', 'eppadi', 'endha', 'eppo', 'enga'])
    );
  }

  _localizedFaqAnswer(item, language) {
    if (language === 'ta' && item.answerTa) return item.answerTa;
    if (language === 'tanglish' && item.answerTanglish) return item.answerTanglish;
    return item.answer;
  }

  _localizedRestrictedResponse(rule, language) {
    if (language === 'ta' && rule.responseTa) return rule.responseTa;
    if (language === 'tanglish' && rule.responseTanglish) return rule.responseTanglish;
    return rule.response;
  }

  async _checkGuardrails(session, message, activeLang) {
    const restricted = this.kb.restrictedTopics;

    if (lang.containsKeyword(message, restricted.complaint.keywords)) {
      const alert = await this.db.createManagementAlert({
        type: 'Complaint / Human Attention Required',
        severity: 'high',
        summary: `Customer requested human attention or raised an issue (${activeLang}): "${message.slice(0, 140)}"`,
        conversationId: session.id,
        details: { draft: session.draft, mode: session.mode, language: activeLang }
      });

      const resumeHint = this._isInFlow(session) ? lang.t(activeLang, 'complaintResume') : '';

      return this._reply(
        session,
        `${this._localizedRestrictedResponse(restricted.complaint, activeLang)}\n\n${lang.t(activeLang, 'alertLogged', alert.id)}${resumeHint}`,
        this._isInFlow(session) ? lang.t(activeLang, 'quickCancel') : lang.t(activeLang, 'quickIdle'),
        { alert }
      );
    }

    const checks = [
      { key: 'pricing', label: 'Pricing / Quote Request' },
      { key: 'availability', label: 'Live Vehicle Availability Query' },
      { key: 'timeline', label: 'Delivery Timeline / ETA Query' }
    ];

    for (const check of checks) {
      const rule = restricted[check.key];
      if (lang.containsKeyword(message, rule.keywords)) {
        const alert = await this.db.createManagementAlert({
          type: check.label,
          severity: 'normal',
          summary: `Customer asked restricted ${check.label} (${activeLang}): "${message.slice(0, 140)}"`,
          conversationId: session.id,
          details: { draft: session.draft, mode: session.mode, language: activeLang }
        });

        const baseText = this._localizedRestrictedResponse(rule, activeLang);

        if (this._isInFlow(session)) {
          const fields = session.mode === 'collecting_customer' ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;
          const currentField = fields[session.stepIndex];
          return this._reply(
            session,
            `${baseText}\n\n${lang.t(activeLang, 'notedForMgmt', alert.id)}\n\n${lang.t(activeLang, 'continueAfterGuardrail')}${getFieldPrompt(currentField, activeLang)}`,
            this._getFieldQuickReplies(currentField.key, activeLang),
            { alert }
          );
        }

        return this._reply(
          session,
          `${baseText}\n\n${lang.t(activeLang, 'notedForMgmt', alert.id)}`,
          lang.t(activeLang, 'quickIdle'),
          { alert }
        );
      }
    }

    return null;
  }

  _matchFaq(message) {
    const lower = message.toLowerCase();
    for (const item of this.kb.faq) {
      if (lang.containsKeyword(lower, item.keywords)) {
        return item;
      }
    }
    return null;
  }

  _formatServicesOverview(activeLang) {
    const list = this.kb.approvedServices
      .map((s, idx) => {
        const name = activeLang === 'ta' && s.nameTa ? s.nameTa : s.name;
        const summary =
          activeLang === 'ta' && s.summaryTa
            ? s.summaryTa
            : activeLang === 'tanglish' && s.summaryTanglish
              ? s.summaryTanglish
              : s.summary;
        return `${idx + 1}. **${name}** – ${summary}`;
      })
      .join('\n');
    return lang.t(activeLang, 'servicesIntro', this.kb.companyName, list);
  }

  async _handleIdleIntent(session, message, activeLang) {
    if (lang.isGreeting(message)) {
      return this._reply(session, lang.t(activeLang, 'greeting', this.kb), lang.t(activeLang, 'quickIdle'));
    }

    const faqMatch = this._matchFaq(message);
    if (faqMatch && this._looksLikeQuestion(message)) {
      const base = `${this._localizedFaqAnswer(faqMatch, activeLang)}\n\n${lang.t(activeLang, 'faqFollowup')}`;
      const polished = await this.llm.polishApprovedReply({
        userMessage: message,
        baseReply: base,
        language: activeLang,
        kb: this.kb
      });
      return this._reply(session, polished.text, lang.t(activeLang, 'quickIdle'), {
        providerUsed: polished.providerUsed
      });
    }

    const isServicesIntent =
      lang.containsKeyword(message, [
        'services', 'explain', 'what do you offer', 'solutions', 'ftl', 'ptl', 'about',
        'சேவை', 'சேவைகள்', 'விளக்கவும்', 'sevai', 'sevaigal', 'ennavellam'
      ]) &&
      !lang.containsKeyword(message, ['enquiry', 'inquiry', 'book', 'booking', 'விசாரணை', 'முன்பதிவு']);

    if (isServicesIntent) {
      const base = this._formatServicesOverview(activeLang);
      const polished = await this.llm.polishApprovedReply({
        userMessage: message,
        baseReply: base,
        language: activeLang,
        kb: this.kb
      });
      return this._reply(session, polished.text, lang.t(activeLang, 'quickMain'), {
        providerUsed: polished.providerUsed
      });
    }

    const isFleetPartnerIntent = lang.containsKeyword(message, [
      'fleet partner', 'register truck', 'register vehicle', 'register my vehicle',
      'register as a fleet partner', 'attach vehicle', 'partner enquiry', 'own truck',
      'vehicle owner', 'ஃப்ளீட் கூட்டாளர்', 'வாகன கூட்டாளர்', 'வாகனம் இணைக்க',
      'fleet partner register', 'vandi serkka', 'kootalar'
    ]);

    if (isFleetPartnerIntent) {
      session.mode = 'collecting_partner';
      session.stepIndex = 0;
      session.draft = {};
      session.editingField = null;
      return this._reply(
        session,
        `${lang.t(activeLang, 'startPartner')}\n\n${getFieldPrompt(FLEET_PARTNER_FIELDS[0], activeLang)}`,
        this._getFieldQuickReplies(FLEET_PARTNER_FIELDS[0].key, activeLang)
      );
    }

    const extractedRoute = extractRouteFromMessage(message);
    const isBookingIntent =
      (Boolean(extractedRoute) ||
        lang.containsKeyword(message, [
          'book', 'booking', 'enquiry', 'inquiry', 'shipment', 'ship', 'cargo', 'goods',
          'send load', 'need a truck', 'need truck', 'need a lorry', 'need lorry',
          'make an enquiry', 'make a transport enquiry', 'start enquiry', 'yes',
          'லாரி வேண்டும்', 'டிரக் வேண்டும்', 'சரக்கு அனுப்ப', 'போக்குவரத்து விசாரணை',
          'விசாரணை செய்ய', 'venum', 'truck venum', 'lorry venum', 'vandi venum',
          'sarakku anuppa', 'sarakku anuppanum', 'aamam', 'aama', 'sari'
        ])) &&
      !this._looksLikeQuestion(message);

    if (isBookingIntent) {
      session.mode = 'collecting_customer';
      session.stepIndex = 0;
      session.draft = {};
      session.editingField = null;

      let intro = lang.t(activeLang, 'startCustomer');
      if (extractedRoute) {
        session.draft['Pickup Location'] = extractedRoute.pickup;
        session.draft['Delivery Location'] = extractedRoute.delivery;
        intro = lang.t(activeLang, 'routeNoted', extractedRoute.pickup, extractedRoute.delivery);
      }

      return this._reply(
        session,
        `${intro}\n\n${getFieldPrompt(CUSTOMER_FIELDS[0], activeLang)}`,
        this._getFieldQuickReplies(CUSTOMER_FIELDS[0].key, activeLang)
      );
    }

    if (faqMatch) {
      const base = `${this._localizedFaqAnswer(faqMatch, activeLang)}\n\n${lang.t(activeLang, 'faqFollowup')}`;
      const polished = await this.llm.polishApprovedReply({
        userMessage: message,
        baseReply: base,
        language: activeLang,
        kb: this.kb
      });
      return this._reply(session, polished.text, lang.t(activeLang, 'quickIdle'), {
        providerUsed: polished.providerUsed
      });
    }

    if (lang.isThanksOrBye(message)) {
      return this._reply(session, lang.t(activeLang, 'thanks', this.kb.companyName), lang.t(activeLang, 'quickIdle'));
    }

    const alert = await this.db.createManagementAlert({
      type: 'Unanswered / Out-of-Scope Query',
      severity: 'normal',
      summary: `Chatbot could not answer using approved info (${activeLang}): "${message.slice(0, 140)}"`,
      conversationId: session.id
    });

    return this._reply(
      session,
      lang.t(activeLang, 'outOfScope', this.kb.companyName, alert.id),
      lang.t(activeLang, 'quickIdle'),
      { alert }
    );
  }

  _advanceToNextUnfilledStep(session, fields) {
    while (session.stepIndex < fields.length && session.draft[fields[session.stepIndex].key]) {
      session.stepIndex += 1;
    }
  }

  _handleFieldAnswer(session, message, activeLang) {
    const isCustomer = session.mode === 'collecting_customer';
    const fields = isCustomer ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;

    if (session.editingField) {
      const targetField = fields.find((f) => f.key === session.editingField);
      if (!targetField) {
        session.editingField = null;
        return this._enterConfirmation(session, activeLang);
      }
      const parsed = targetField.parse(message);
      if (!parsed.valid) {
        return this._reply(
          session,
          getFieldError(targetField, activeLang),
          this._getFieldQuickReplies(targetField.key, activeLang)
        );
      }
      session.draft[targetField.key] = parsed.value;
      if (parsed.extraDraft) Object.assign(session.draft, parsed.extraDraft);
      session.editingField = null;
      return this._enterConfirmation(session, activeLang);
    }

    const currentField = fields[session.stepIndex];
    if (currentField.required === false && lang.isNextOrSkip(message)) {
      const parsedSkip = currentField.parse('skip');
      session.draft[currentField.key] = parsedSkip.value;
    } else {
      const parsed = currentField.parse(message);
      if (!parsed.valid) {
        return this._reply(
          session,
          getFieldError(currentField, activeLang),
          this._getFieldQuickReplies(currentField.key, activeLang)
        );
      }
      session.draft[currentField.key] = parsed.value;
      if (parsed.extraDraft) Object.assign(session.draft, parsed.extraDraft);
    }

    session.stepIndex += 1;
    this._advanceToNextUnfilledStep(session, fields);

    if (session.stepIndex < fields.length) {
      const nextField = fields[session.stepIndex];
      return this._reply(
        session,
        getFieldPrompt(nextField, activeLang),
        this._getFieldQuickReplies(nextField.key, activeLang)
      );
    }

    return this._enterConfirmation(session, activeLang);
  }

  _getFieldQuickReplies(fieldKey, activeLang) {
    const cancelChip = lang.t(activeLang, 'quickCancel')[0];
    const suggestions = {
      'Email Address': [activeLang === 'ta' ? 'தவிர்' : 'Skip'],
      'Company Name': [activeLang === 'ta' ? 'தவிர்' : 'Skip (Individual)'],
      'Approximate Weight': ['500 kg', '5 tons', activeLang === 'ta' ? 'தெரியாது' : 'Not sure'],
      'Vehicle Requirement': VEHICLE_OPTIONS,
      'Trip Frequency': TRIP_FREQUENCIES,
      'Vehicle Type': VEHICLE_OPTIONS.slice(0, 6),
      'Remarks': [activeLang === 'ta' ? 'இல்லை' : 'None'],
      'Additional Details': [activeLang === 'ta' ? 'இல்லை' : 'None']
    };
    return [...(suggestions[fieldKey] || []), cancelChip];
  }

  _enterConfirmation(session, activeLang) {
    const isCustomer = session.mode === 'collecting_customer' || session.mode === 'confirming_customer';
    session.mode = isCustomer ? 'confirming_customer' : 'confirming_partner';
    const fields = isCustomer ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;

    const lines = fields.map((f) => `• **${f.key}**: ${session.draft[f.key] ?? '—'}`).join('\n');
    const title = lang.t(activeLang, isCustomer ? 'summaryHeaderCustomer' : 'summaryHeaderPartner');
    const sampleEditField = isCustomer ? 'Pickup Location' : 'City';

    return this._reply(
      session,
      lang.t(activeLang, 'summaryPrompt', title, lines),
      lang.t(activeLang, 'quickConfirm', sampleEditField)
    );
  }

  async _handleConfirmationState(session, message, activeLang) {
    const lower = message.toLowerCase().trim();
    const isCustomer = session.mode === 'confirming_customer';
    const fields = isCustomer ? CUSTOMER_FIELDS : FLEET_PARTNER_FIELDS;

    if (lang.isYesConfirm(message)) {
      if (isCustomer) {
        const result = await this.db.saveCustomerLead(session.draft);
        if (result.duplicate) {
          session.mode = 'completed';
          session.lastSavedLeadId = result.record['Lead ID'];
          return this._reply(
            session,
            lang.t(activeLang, 'duplicateCustomer', result.record),
            lang.t(activeLang, 'quickIdle'),
            { savedLead: result.record, duplicate: true, syncResult: result.syncResult }
          );
        }

        const { record, syncResult } = result;
        if (record['Capacity Review Required']) {
          await this.db.createManagementAlert({
            type: 'Capacity Review Required',
            severity: 'high',
            leadId: record['Lead ID'],
            conversationId: session.id,
            summary: `Heavy load (${record['Approximate Weight']}) submitted for ${record['Lead ID']} — operations capacity review needed.`
          });
        }

        const alert = await this.db.createManagementAlert({
          type: 'New Customer Lead Saved',
          severity: 'normal',
          leadId: record['Lead ID'],
          conversationId: session.id,
          summary: `New lead ${record['Lead ID']}: ${record['Customer Name']} (${record['Pickup Location']} → ${record['Delivery Location']}, ${record['Goods Type']}).`
        });

        session.mode = 'completed';
        session.lastSavedLeadId = record['Lead ID'];

        return this._reply(
          session,
          lang.t(activeLang, 'savedCustomer', record, syncResult.message, alert.id),
          lang.t(activeLang, 'quickIdle'),
          { savedLead: record, syncResult, alert }
        );
      }

      const result = await this.db.saveFleetPartner(session.draft);
      if (result.duplicate) {
        session.mode = 'completed';
        session.lastSavedPartnerId = result.record['Fleet Partner ID'];
        return this._reply(
          session,
          lang.t(activeLang, 'duplicatePartner', result.record),
          lang.t(activeLang, 'quickIdle'),
          { savedPartner: result.record, duplicate: true, syncResult: result.syncResult }
        );
      }

      const { record, syncResult } = result;
      const alert = await this.db.createManagementAlert({
        type: 'New Fleet Partner Enquiry',
        severity: 'normal',
        conversationId: session.id,
        summary: `New fleet partner ${record['Fleet Partner ID']} (${record['Partner Name']}) in ${record['City']} (${record['Number of Vehicles']}x ${record['Vehicle Type']}).`
      });

      session.mode = 'completed';
      session.lastSavedPartnerId = record['Fleet Partner ID'];

      return this._reply(
        session,
        lang.t(activeLang, 'savedPartner', record, syncResult.message, alert.id),
        lang.t(activeLang, 'quickIdle'),
        { savedPartner: record, syncResult, alert }
      );
    }

    if (lang.isEditCommand(message)) {
      const matched = fields.find((f) => lower.includes(f.key.toLowerCase()));
      if (matched) {
        session.mode = isCustomer ? 'collecting_customer' : 'collecting_partner';
        session.editingField = matched.key;
        return this._reply(
          session,
          lang.t(activeLang, 'editAskValue', matched.key),
          this._getFieldQuickReplies(matched.key, activeLang)
        );
      }
      const fieldList = fields.map((f) => f.key).join(', ');
      return this._reply(
        session,
        lang.t(activeLang, 'editWhich', fieldList),
        fields.slice(0, 3).map((f) => `Edit ${f.key}`)
      );
    }

    return this._reply(
      session,
      lang.t(activeLang, 'confirmFallback', fields[0].key),
      lang.t(activeLang, 'quickConfirm', fields[0].key)
    );
  }

  async _handleIncompleteEnquiry(session, reason, activeLang) {
    const collectedFields = Object.keys(session.draft);
    const wasCustomer = session.mode.includes('customer');

    session.incompleteLog = {
      endedAt: new Date().toISOString(),
      reason,
      flow: wasCustomer ? 'customer_enquiry' : 'fleet_partner',
      collectedFieldsCount: collectedFields.length,
      collectedFields
    };
    session.mode = 'incomplete';
    session.editingField = null;

    let alert = null;
    if (session.draft['Customer Name'] && session.draft['Mobile Number']) {
      alert = await this.db.createManagementAlert({
        type: 'Incomplete Enquiry (Contact Captured)',
        severity: 'normal',
        conversationId: session.id,
        summary: `Incomplete enquiry paused by ${session.draft['Customer Name']} (${session.draft['Mobile Number']}) after ${collectedFields.length} fields.`,
        details: session.draft
      });
    }

    const savedNote = alert ? lang.t(activeLang, 'incompleteAlertNote', alert.id) : '';

    return this._reply(
      session,
      lang.t(activeLang, 'incomplete', savedNote),
      lang.t(activeLang, 'quickIdle'),
      { incomplete: session.incompleteLog, alert }
    );
  }

  _reply(session, text, quickReplies = [], meta = {}) {
    const activeLang = session.language || 'en';
    const entry = {
      role: 'assistant',
      content: text,
      timestamp: new Date().toISOString(),
      language: activeLang
    };
    session.history.push(entry);
    session.lastQuickReplies = quickReplies;
    this._persistSession(session);

    return {
      sessionId: session.id,
      reply: text,
      mode: session.mode,
      stepIndex: session.stepIndex,
      language: activeLang,
      languagePreference: session.languagePreference || 'auto',
      speechLocale: lang.getSpeechLocale(activeLang),
      providerUsed: meta.providerUsed || 'rule-based',
      draft: { ...session.draft },
      quickReplies,
      ...meta
    };
  }
}

module.exports = {
  ChatbotEngine,
  CUSTOMER_FIELDS,
  FLEET_PARTNER_FIELDS
};
