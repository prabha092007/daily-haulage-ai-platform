const VEHICLE_OPTIONS = [
  '20 ft container',
  '40 ft container',
  '1–7 ton LCV',
  '32 ft multi-axle closed body',
  'Open body goods vehicle',
  'Tipper',
  'Not sure / Need guidance'
];

const TRIP_FREQUENCIES = [
  'One-time',
  'Daily',
  'Weekly',
  'Monthly',
  'Regular contract'
];

const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Follow-up',
  'Qualified',
  'Converted',
  'Closed'
];

const SKIP_PATTERN = /^(skip|none|no|nothing|na|n\/a|-|தவிர்|இல்லை|illa|illai|vendam|வேண்டாம்|aduthu|அடுத்து)$/i;
const UNSURE_PATTERN = /^(not sure|unsure|unknown|dont know|don't know|advise|advise me|need guidance|help|தெரியாது|theriyadhu|பரிந்துரைக்கவும்)$/i;

function isSkipValue(val) {
  return SKIP_PATTERN.test(String(val || '').trim());
}

function validateIndianMobile(value) {
  const raw = String(value || '').trim();
  const stripped = raw.replace(/[\s()-]/g, '');
  const match = stripped.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (!match) {
    return {
      valid: false,
      digits10: '',
      normalized: ''
    };
  }
  const digits10 = match[1];
  return {
    valid: true,
    digits10,
    normalized: `+91 ${digits10.slice(0, 5)} ${digits10.slice(5)}`
  };
}

function validateOptionalEmail(value) {
  const raw = String(value || '').trim();
  if (!raw || /^not provided$/i.test(raw) || isSkipValue(raw)) {
    return { valid: true, value: 'Not Provided', skipped: true };
  }
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw);
  return {
    valid: ok,
    value: ok ? raw.toLowerCase() : '',
    skipped: false
  };
}

function parseAndNormalizeWeight(value) {
  const raw = String(value || '').trim();
  if (!raw) return { valid: false, reason: 'empty' };
  if (UNSURE_PATTERN.test(raw)) {
    return {
      valid: true,
      formatted: 'To be confirmed',
      tons: null,
      requiresCapacityReview: false
    };
  }

  const numMatch = raw.match(/^([+-]?\d+(?:\.\d+)?)\s*(.*)$/);
  if (!numMatch) {
    return { valid: false, reason: 'invalid_number' };
  }

  const num = Number.parseFloat(numMatch[1]);
  if (!Number.isFinite(num) || num <= 0) {
    return { valid: false, reason: 'non_positive' };
  }

  const unitRaw = numMatch[2].trim().toLowerCase();
  if (!unitRaw) {
    return { valid: false, reason: 'missing_unit' };
  }

  let tons = null;
  let formatted = '';

  if (/^(kg|kgs|kilo|kilos|kilogram|kilograms|கிலோ)$/.test(unitRaw)) {
    tons = Math.round((num / 1000) * 1000) / 1000;
    formatted = `${num} kg (${tons} Tons)`;
  } else if (/^(t|ton|tons|tonne|tonnes|mt|metric ton|metric tons|டன்)$/.test(unitRaw)) {
    tons = Math.round(num * 1000) / 1000;
    const kgs = Math.round(tons * 1000);
    formatted = `${tons} Tons (${kgs} kg)`;
  } else {
    return { valid: false, reason: 'unknown_unit' };
  }

  return {
    valid: true,
    formatted,
    tons,
    requiresCapacityReview: tons > 25
  };
}

function normalizeVehicleOption(value) {
  const raw = String(value || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return { valid: false };

  // Never assume bare generic "truck" / "lorry" means a specific vehicle type
  if (/^(truck|lorry|vandi|vehicle|லாரி|டிரக்|வாகனம்)$/i.test(lower)) {
    return { valid: false, reason: 'ambiguous' };
  }

  if (UNSURE_PATTERN.test(lower) || /\b(not sure|need guidance|no preference|no vehicle preference)\b/i.test(lower)) {
    return { valid: true, value: 'Not sure / Need guidance' };
  }
  if (/^1$/.test(lower) || /\b20\s*(ft|feet|அடி)?\b/i.test(lower)) {
    return { valid: true, value: '20 ft container' };
  }
  if (/^2$/.test(lower) || /\b40\s*(ft|feet|அடி)?\b/i.test(lower)) {
    return { valid: true, value: '40 ft container' };
  }
  if (/^3$/.test(lower) || /\b(lcv|1\s*[-–to]+\s*7|mini|tata ace|pickup|tempo)\b/i.test(lower)) {
    return { valid: true, value: '1–7 ton LCV' };
  }
  if (/^4$/.test(lower) || /\b32\s*(ft|feet|அடி)?\b|multi[-\s]?axle/i.test(lower)) {
    return { valid: true, value: '32 ft multi-axle closed body' };
  }
  if (/^5$/.test(lower) || /\bopen\s*body\b/i.test(lower)) {
    return { valid: true, value: 'Open body goods vehicle' };
  }
  if (/^6$/.test(lower) || /\btipper\b|dumper/i.test(lower)) {
    return { valid: true, value: 'Tipper' };
  }
  if (/^7$/.test(lower)) {
    return { valid: true, value: 'Not sure / Need guidance' };
  }

  return { valid: false, reason: 'unrecognized' };
}

function normalizeTripFrequency(value) {
  const raw = String(value || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return { valid: false };

  if (/^1$/.test(lower) || /\b(one[-\s]?time|single|once)\b/i.test(lower) || raw.includes('ஒருமுறை') || /\borumurai\b/i.test(lower)) {
    return { valid: true, value: 'One-time' };
  }
  if (/^2$/.test(lower) || /\bdaily\b/i.test(lower) || raw.includes('தினசரி') || /\bdaily\b|dhinam/i.test(lower)) {
    return { valid: true, value: 'Daily' };
  }
  if (/^3$/.test(lower) || /\bweekly\b/i.test(lower) || raw.includes('வாராந்திர') || /\bvaaram\b/i.test(lower)) {
    return { valid: true, value: 'Weekly' };
  }
  if (/^4$/.test(lower) || /\bmonthly\b/i.test(lower) || raw.includes('மாதாந்திர') || /\bmaadham\b/i.test(lower)) {
    return { valid: true, value: 'Monthly' };
  }
  if (/^5$/.test(lower) || /\b(regular|contract|recurring)\b/i.test(lower) || raw.includes('ஒப்பந்தம்') || /\bcontract\b/i.test(lower)) {
    return { valid: true, value: 'Regular contract' };
  }

  return { valid: false };
}

function cleanLocationName(loc) {
  return String(loc || '')
    .trim()
    .replace(/^(?:enakku|enaku|naan|enga|unga|vanakkam|hello|hi|sir|madam)\s+/i, '')
    .replace(/[.,!?]+$/, '')
    .replace(/\b(truck|lorry|vehicle|venum|please|need|want)\b/gi, '')
    .replace(/ரிலிருந்து$/u, 'ர்')
    .replace(/யிலிலிருந்து$/u, '')
    .replace(/(?:லிருந்து|இலிருந்து|க்கு)$/u, '')
    .trim();
}

function extractRouteFromMessage(message) {
  const text = String(message || '').trim();

  // English: "from Coimbatore to Chennai"
  const enMatch = text.match(/\bfrom\s+([A-Za-z][A-Za-z\s-]{1,35}?)\s+to\s+([A-Za-z][A-Za-z\s-]{1,35}?)(?:[.,!?]|$|\s+(?:for|on|with|tomorrow|today|next)\b)/i);
  if (enMatch) {
    const pickup = cleanLocationName(enMatch[1]);
    const delivery = cleanLocationName(enMatch[2]);
    if (pickup.length >= 2 && delivery.length >= 2) {
      return { pickup, delivery };
    }
  }

  // Tanglish: "Coimbatore la irundhu Chennai ku"
  const tgMatch = text.match(/([A-Za-z][A-Za-z\s-]{1,30}?)\s+(?:la|le)\s+irundh?u\s+([A-Za-z][A-Za-z\s-]{1,30}?)\s+(?:ku|kku)\b/i);
  if (tgMatch) {
    const pickup = cleanLocationName(tgMatch[1]);
    const delivery = cleanLocationName(tgMatch[2]);
    if (pickup.length >= 2 && delivery.length >= 2) {
      return { pickup, delivery };
    }
  }

  // Tamil script: "கோயம்புத்தூரிலிருந்து சென்னைக்கு"
  const taMatch = text.match(/([\u0B80-\u0BFF]+(?:லிருந்து|இலிருந்து))\s+([\u0B80-\u0BFF]+க்கு)/u);
  if (taMatch) {
    const pickup = cleanLocationName(taMatch[1]);
    const delivery = cleanLocationName(taMatch[2]);
    if (pickup.length >= 2 && delivery.length >= 2) {
      return { pickup, delivery };
    }
  }

  return null;
}

module.exports = {
  VEHICLE_OPTIONS,
  TRIP_FREQUENCIES,
  LEAD_STATUSES,
  isSkipValue,
  validateIndianMobile,
  validateOptionalEmail,
  parseAndNormalizeWeight,
  normalizeVehicleOption,
  normalizeTripFrequency,
  extractRouteFromMessage
};
