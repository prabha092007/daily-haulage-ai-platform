const TAMIL_SCRIPT_REGEX = /[\u0B80-\u0BFF]/;

const TANGLISH_MARKERS = [
  'vanakkam', 'vanakam', 'enakku', 'enaku', 'venum', 'vendam', 'vaenum',
  'enna', 'eppadi', 'pannum', 'pannudhu', 'pannuvanga', 'pannalaam',
  'vandi', 'sarakku', 'sarak', 'evlo', 'evvalavu', 'vilai', 'kattanam',
  'vaadagai', 'sollunga', 'solunga', 'aamam', 'aama', 'illai', 'illa',
  'mudiyuma', 'mudiyum', 'enga', 'engirunthu', 'engirundhu', 'eppo', 'eppothu',
  'nandri', 'romba', 'podunga', 'thanga', 'irukka', 'irukku', 'pogum', 'varum',
  'maathu', 'mathu', 'niruthu', 'sari', 'seri', 'thodar', 'anuppu', 'anuppa',
  'thevai', 'kidaikuma', 'neenga', 'naan', 'unga', 'pugar', 'udavi', 'kelvi',
  'ethanai', 'naal', 'rattu', 'urudhi', 'aduthu', 'pinnaal', 'sevaigal', 'sevai',
  'ennavellam', 'pannanum', 'pannunga', 'kootalar', 'serkka', 'parunga'
];

function containsKeyword(text, keywords) {
  const lower = String(text || '').toLowerCase();
  return keywords.some((kw) => {
    const k = kw.toLowerCase();
    if (TAMIL_SCRIPT_REGEX.test(k) || !/^[a-z0-9 ]+$/.test(k)) {
      return lower.includes(k);
    }
    const escaped = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lower);
  });
}

function detectLanguage(text, preference = 'auto', previousLang = 'en') {
  const pref = normalizePreference(preference);
  if (pref === 'en') return 'en';
  if (pref === 'ta') return 'ta';

  const input = String(text || '').trim();
  if (!input) return previousLang || 'en';

  if (TAMIL_SCRIPT_REGEX.test(input)) {
    return 'ta';
  }

  if (containsKeyword(input, TANGLISH_MARKERS)) {
    return 'tanglish';
  }

  // Neutral / numeric / short inputs (e.g. "Chennai", "9876543210", "5 tons") keep session language
  const hasExplicitEnglishCue = /\b(please|truck|transport|services|vehicle|price|quote|company|pickup|delivery|hello|hi|yes|cancel|confirm|register|booking|enquiry|inquiry|what|which|how|when|where|need|want)\b/i.test(input);
  if (!hasExplicitEnglishCue && (previousLang === 'ta' || previousLang === 'tanglish')) {
    return previousLang;
  }

  return 'en';
}

function normalizePreference(pref) {
  const val = String(pref || 'auto').toLowerCase().trim();
  if (val === 'en' || val === 'en-in' || val === 'english') return 'en';
  if (val === 'ta' || val === 'ta-in' || val === 'tamil') return 'ta';
  return 'auto';
}

function getSpeechLocale(lang) {
  return lang === 'ta' ? 'ta-IN' : 'en-IN';
}

function isGreeting(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(hi|hello|hey|good morning|good afternoon|good evening|namaste|greetings|vanakkam|vanakam|வணக்கம்)[!. ]*$/i.test(clean);
}

function isThanksOrBye(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(thanks|thank you|bye|goodbye|ok thanks|nandri|romba nandri|நன்றி|மிக்க நன்றி)[!. ]*$/i.test(clean);
}

function isYesConfirm(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(yes|confirm|confirmed|correct|ok|okay|save|submit|looks good|yes confirm|proceed|aama|aamam|sari|seri|urudhi|ஆம்|ஆமாம்|சரி|உறுதி|செய்யவும்|சேமி)(?=\s|$|[!.,])/i.test(clean) ||
    containsKeyword(clean, ['confirm pannunga', 'save pannunga', 'உறுதி செய்', 'சரி சேமி']);
}

function isExplicitCancel(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(cancel|stop|exit|quit|never\s*mind|not\s*now|abort|leave\s*it|save\s*later|vendam|niruthu|rattu|வேண்டாம்|நிறுத்து|ரத்து)[!. ]*$/i.test(clean) ||
    containsKeyword(clean, ['cancel enquiry', 'stop enquiry', 'stop this', 'cancel pannu', 'ரத்து செய்', 'நிறுத்தவும்']);
}

function isCancelOrNo(msg) {
  const clean = msg.trim().toLowerCase();
  return isExplicitCancel(msg) || /^(no|illa|illai|இல்லை)[!. ]*$/i.test(clean);
}

function isNextOrSkip(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(next|continue|skip|none|na|n\/a|-|aduthu|thodar|அடுத்து|தொடர்|தவிர்)[!. ]*$/i.test(clean);
}

function isBackCommand(msg) {
  const clean = msg.trim().toLowerCase();
  return /^(back|previous|go back|pinnaal|munnadi|பின்னால்|முந்தைய)[!. ]*$/i.test(clean);
}

function isEditCommand(msg) {
  return containsKeyword(msg, ['edit', 'change', 'update', 'modify', 'fix', 'maathu', 'mathu', 'மாற்று', 'திருத்து']);
}

const TRANSLATIONS = {
  en: {
    welcome: (kb) =>
      `Hello! Welcome to **${kb.companyName}** (*"${kb.tagline}"*). I am the **${kb.assistantName}**.\n\n` +
      `I can help you with:\n` +
      `1. **Transport Services** – Learn about our FTL, PTL, and B2B logistics solutions.\n` +
      `2. **Transport Booking Enquiry** – Share your shipment requirements step by step.\n` +
      `3. **Fleet Partner Enquiry** – Register your commercial vehicles with our network.\n\n` +
      `How can I assist you today?`,
    greeting: (kb) =>
      `Hello! I am the **${kb.assistantName}** for **${kb.companyName}**. Would you like to learn about our transport services, make a transport booking enquiry, or register as a fleet partner?`,
    emptyInput: 'Please type a message so I can assist you.',
    startCustomer: 'I would be happy to collect your transport enquiry! I will ask a few quick questions one at a time.',
    startPartner: 'Great! Let us register your fleet partner details one step at a time.',
    servicesIntro: (companyName, list) =>
      `At **${companyName}**, we offer the following approved transport & logistics services:\n\n${list}\n\n` +
      `*Note: Official pricing, live vehicle availability, and transit timelines are confirmed by our management team after reviewing your requirements.*\n\nWould you like to **make a transport enquiry**?`,
    faqFollowup: 'Would you like to start a **transport enquiry**?',
    thanks: (companyName) =>
      `You're welcome! Thank you for contacting **${companyName}**. Feel free to reach out anytime when you need transport support.`,
    outOfScope: (companyName, alertId) =>
      `I only answer questions using approved **${companyName}** information, so I cannot answer that specific request directly. I have forwarded your query to our **management team** (Alert: **${alertId}**).\n\nIn the meantime, would you like to submit a **transport enquiry** or hear about our **transport services**?`,
    midFlowResume: 'Continuing your enquiry — ',
    alreadyFirstStep: 'We are on the first question.',
    wentBack: 'No problem, let us revisit the previous question — ',
    routeNoted: (pickup, delivery) =>
      `I have noted your route **${pickup} → ${delivery}**. Let us collect the remaining enquiry details one question at a time.`,
    summaryHeaderCustomer: 'Transport Enquiry Request Summary',
    summaryHeaderPartner: 'Fleet Partner Registration Summary',
    summaryPrompt: (title, lines) =>
      `Please review your **${title}**:\n\n${lines}\n\n*Note: This is an enquiry request, not a confirmed booking.*\n\nWould you like to confirm and submit your transport enquiry? Reply **Confirm**, **Edit <field name>**, or **Cancel**.`,
    confirmFallback: (sampleField) =>
      `Please reply **Confirm** to submit your enquiry, **Edit <field name>** to make a change (for example, "Edit ${sampleField}"), or **Cancel** to discard.`,
    editWhich: (fieldList) =>
      `Which field would you like to update? You can say, for example, **"Edit Mobile Number"**.\nAvailable fields: ${fieldList}`,
    editAskValue: (label) => `Sure! Please provide the updated **${label}**:`,
    duplicateCustomer: (record) =>
      `We already have an active transport enquiry matching these route and contact details (**Lead ID: \`${record['Lead ID']}\`**). Our team will follow up with you on **${record['Mobile Number']}** without creating a duplicate entry.`,
    duplicatePartner: (record) =>
      `A fleet partner registration with these details already exists (**Fleet Partner ID: \`${record['Fleet Partner ID']}\`**). Our fleet team will review it and reach out if needed.`,
    savedCustomer: (record, syncMessage, alertId) =>
      `Thank you, **${record['Customer Name']}**! Your transport enquiry request has been submitted and saved.\n\n` +
      `• **Lead ID**: \`${record['Lead ID']}\`\n` +
      `• **Route**: ${record['Pickup Location']} → ${record['Delivery Location']}\n` +
      `• **Vehicle Preference**: ${record['Vehicle Requirement']}\n` +
      `• **Enquiry Date**: ${record['Enquiry Date']}\n` +
      `• **Submission Status**: ${record['Lead Status']} (Enquiry Request – Pending Operations Review)\n` +
      `• **Database Sync**: ${syncMessage}\n\n` +
      `Our management team has been notified (**${alertId}**) and will contact you at **${record['Mobile Number']}** with an official quotation and availability confirmation.`,
    savedPartner: (record, syncMessage, alertId) =>
      `Thank you, **${record['Partner Name']}**! Your Fleet Partner registration request has been saved.\n\n` +
      `• **Fleet Partner ID**: \`${record['Fleet Partner ID']}\`\n` +
      `• **Verification Status**: ${record['Verification Status']}\n` +
      `• **Database Sync**: ${syncMessage}\n\n` +
      `*Note: Registration does not guarantee business or fixed trips; our fleet operations team (**${alertId}**) will review and contact you on **${record['Mobile Number']}** based on operational demand.*`,
    incomplete: (savedNote) =>
      `No problem — I have paused and discarded this unconfirmed enquiry without saving incomplete records to the lead database.${savedNote}\n\nWhenever you're ready, you can start a fresh enquiry or ask about our transport services!`,
    incompleteAlertNote: (alertId) =>
      ` Since you shared your contact details, I have notified management (**${alertId}**) in case you would like a follow-up call.`,
    complaintResume: '\n\nIf you would still like to continue your enquiry after this, just reply to the current question (or type "cancel" to stop).',
    alertLogged: (id) => `*(Management Alert Logged: **${id}**)*`,
    notedForMgmt: (id) => `*(Noted for management: **${id}**)*`,
    continueAfterGuardrail: 'To help our team respond accurately, let us continue your enquiry — ',
    quickMain: ['Make a transport enquiry', 'Explain your transport services', 'Register as a fleet partner', 'What vehicles do you support?'],
    quickIdle: ['Make a transport enquiry', 'Explain your transport services', 'Register as a fleet partner'],
    quickCancel: ['Cancel enquiry'],
    quickConfirm: (sampleField) => ['Confirm', `Edit ${sampleField}`, 'Cancel']
  },

  ta: {
    welcome: (kb) =>
      `வணக்கம்! **${kb.companyName}** நிறுவனத்திற்கு நல்வரவு (*"${kb.tagline}"*). நான் உங்கள் **${kb.assistantName}**.\n\n` +
      `நான் உங்களுக்கு உதவக்கூடியவை:\n` +
      `1. **போக்குவரத்து சேவைகள்** – எங்கள் FTL, PTL மற்றும் B2B சரக்கு சேவைகள் பற்றிய தகவல்.\n` +
      `2. **போக்குவரத்து முன்பதிவு விசாரணை** – உங்கள் சரக்கு விவரங்களை படிப்படியாகப் பதிவு செய்தல்.\n` +
      `3. **லாரி / ஃப்ளீட் கூட்டாளர் பதிவு** – உங்கள் வணிக வாகனங்களை எங்களுடன் இணைத்தல்.\n\n` +
      `இன்று நான் உங்களுக்கு எப்படி உதவலாம்?`,
    greeting: (kb) =>
      `வணக்கம்! நான் **${kb.companyName}** நிறுவனத்தின் **${kb.assistantName}**. எங்கள் போக்குவரத்து சேவைகள் பற்றி அறிய விரும்புகிறீர்களா, சரக்கு அனுப்ப விசாரணை பதிவு செய்ய விரும்புகிறீர்களா, அல்லது வாகன கூட்டாளராக இணைய விரும்புகிறீர்களா?`,
    emptyInput: 'தயவுசெய்து உங்கள் செய்தியைத் தட்டச்சு செய்யவும்.',
    startCustomer: 'நிச்சயமாக! உங்கள் சரக்கு போக்குவரத்து விசாரணையைப் பதிவு செய்யலாம். நான் ஒரு கேள்வியாகக் கேட்கிறேன்.',
    startPartner: 'நல்லது! உங்கள் வாகனக் கூட்டாளர் விவரங்களைப் படிப்படியாகப் பதிவு செய்யலாம்.',
    servicesIntro: (companyName, list) =>
      `**${companyName}** வழங்கும் அங்கீகரிக்கப்பட்ட போக்குவரத்து மற்றும் லாஜிஸ்டிக்ஸ் சேவைகள்:\n\n${list}\n\n` +
      `*குறிப்பு: கட்டணம், நேரடி வாகன இருப்பு மற்றும் டெலிவரி நேரம் ஆகியவை எங்கள் நிர்வாகக் குழுவினரால் உறுதிப்படுத்தப்படும்.*\n\nநீங்கள் **போக்குவரத்து விசாரணை** பதிவு செய்ய விரும்புகிறீர்களா?`,
    faqFollowup: 'நீங்கள் **போக்குவரத்து விசாரணை** தொடங்க விரும்புகிறீர்களா?',
    thanks: (companyName) =>
      `நன்றி! **${companyName}** நிறுவனத்தைத் தொடர்பு கொண்டதற்கு மகிழ்ச்சி. தேவைப்படும் போது எப்போது வேண்டுமானாலும் தொடர்பு கொள்ளலாம்.`,
    outOfScope: (companyName, alertId) =>
      `நான் அங்கீகரிக்கப்பட்ட **${companyName}** தகவல்களை மட்டுமே அடிப்படையாகக் கொண்டு பதிலளிக்கிறேன். உங்கள் கேள்வியை எங்கள் **நிர்வாகக் குழுவிற்கு** அனுப்பியுள்ளேன் (எச்சரிக்கை எண்: **${alertId}**).\n\nஇதற்கிடையில், **போக்குவரத்து விசாரணை** பதிவு செய்ய விரும்புகிறீர்களா?`,
    midFlowResume: 'உங்கள் விசாரணையைத் தொடரலாம் — ',
    alreadyFirstStep: 'நாம் முதல் கேள்வியில் உள்ளோம்.',
    wentBack: 'சரி, முந்தைய கேள்விக்குத் திரும்பலாம் — ',
    routeNoted: (pickup, delivery) =>
      `உங்கள் வழித்தடம் **${pickup} → ${delivery}** குறித்துக் கொள்ளப்பட்டது. மீதமுள்ள விவரங்களை ஒரு கேள்வியாகக் கேட்கிறேன்.`,
    summaryHeaderCustomer: 'போக்குவரத்து விசாரணை கோரிக்கை சுருக்கம்',
    summaryHeaderPartner: 'ஃப்ளீட் கூட்டாளர் பதிவு சுருக்கம்',
    summaryPrompt: (title, lines) =>
      `உங்கள் **${title}** விவரங்களைச் சரிபார்க்கவும்:\n\n${lines}\n\n*குறிப்பு: இது ஒரு விசாரணை கோரிக்கை மட்டுமே, உறுதிப்படுத்தப்பட்ட முன்பதிவு அல்ல.*\n\nஉங்கள் விசாரணையை உறுதிப்படுத்திச் சமர்ப்பிக்க விரும்புகிறீர்களா? **உறுதி** (Confirm), **மாற்று <புலம்>** (Edit), அல்லது **வேண்டாம்** (Cancel) எனப் பதிலளிக்கவும்.`,
    confirmFallback: (sampleField) =>
      `விசாரணையைச் சமர்ப்பிக்க **உறுதி** (Confirm), மாற்ற **Edit ${sampleField}**, அல்லது ரத்து செய்ய **வேண்டாம்** (Cancel) எனப் பதிலளிக்கவும்.`,
    editWhich: (fieldList) =>
      `எந்த விவரத்தை மாற்ற விரும்புகிறீர்கள்? (உதாரணம்: **"Edit Mobile Number"**)\nபுலங்கள்: ${fieldList}`,
    editAskValue: (label) => `சரி! புதிய **${label}** விவரத்தை உள்ளிடவும்:`,
    duplicateCustomer: (record) =>
      `இதே வழித்தடம் மற்றும் தொடர்பு விவரத்துடன் ஏற்கனவே ஒரு விசாரணை உள்ளது (**Lead ID: \`${record['Lead ID']}\`**). நகல் பதிவு உருவாக்கப்படாமல் எங்கள் குழு **${record['Mobile Number']}** எண்ணில் தொடர்பு கொள்வார்கள்.`,
    duplicatePartner: (record) =>
      `இதே விவரங்களுடன் ஃப்ளீட் கூட்டாளர் பதிவு ஏற்கனவே உள்ளது (**Fleet Partner ID: \`${record['Fleet Partner ID']}\`**).`,
    savedCustomer: (record, syncMessage, alertId) =>
      `நன்றி, **${record['Customer Name']}**! உங்கள் போக்குவரத்து விசாரணை கோரிக்கை உறுதிப்படுத்தப்பட்டு சேமிக்கப்பட்டது.\n\n` +
      `• **Lead ID**: \`${record['Lead ID']}\`\n` +
      `• **வழித்தடம்**: ${record['Pickup Location']} → ${record['Delivery Location']}\n` +
      `• **வாகன விருப்பம்**: ${record['Vehicle Requirement']}\n` +
      `• **விசாரணை தேதி**: ${record['Enquiry Date']}\n` +
      `• **நிலை**: ${record['Lead Status']} (விசாரணை கோரிக்கை – பரிசீலனையில்)\n` +
      `• **தரவுத்தள நிலை**: ${syncMessage}\n\n` +
      `எங்கள் நிர்வாகக் குழுவிற்குத் தகவல் அனுப்பப்பட்டுள்ளது (**${alertId}**). அதிகாரப்பூர்வ கட்டண விவரத்துடன் **${record['Mobile Number']}** எண்ணில் உங்களைத் தொடர்பு கொள்வார்கள்.`,
    savedPartner: (record, syncMessage, alertId) =>
      `நன்றி, **${record['Partner Name']}**! உங்கள் ஃப்ளீட் கூட்டாளர் பதிவு சேமிக்கப்பட்டது.\n\n` +
      `• **Fleet Partner ID**: \`${record['Fleet Partner ID']}\`\n` +
      `• **சரிபார்ப்பு நிலை**: ${record['Verification Status']}\n` +
      `• **தரவுத்தள நிலை**: ${syncMessage}\n\n` +
      `*குறிப்பு: இந்தப் பதிவு சரக்கு அல்லது பயணங்களுக்கு உத்தரவாதம் அளிக்காது. தேவைக்கேற்ப எங்கள் குழு (**${alertId}**) **${record['Mobile Number']}** எண்ணில் தொடர்பு கொள்வார்கள்.*`,
    incomplete: (savedNote) =>
      `சரி — உறுதிப்படுத்தப்படாத இந்த விசாரணை முழுமையற்ற பதிவாக சேமிக்கப்படாமல் நிறுத்தப்பட்டது.${savedNote}\n\nநீங்கள் விரும்பும்போது புதிய விசாரணையைத் தொடங்கலாம்!`,
    incompleteAlertNote: (alertId) =>
      ` உங்கள் தொடர்பு விவரம் உள்ளதால், தேவைப்பட்டால் தொடர்பு கொள்ள நிர்வாகக் குழுவிற்குத் தெரிவிக்கப்பட்டுள்ளது (**${alertId}**).`,
    complaintResume: '\n\nஉங்கள் விசாரணையைத் தொடர விரும்பினால் தற்போதைய கேள்விக்குப் பதிலளிக்கவும் (அல்லது "நிறுத்து" எனத் தட்டச்சு செய்யவும்).',
    alertLogged: (id) => `*(நிர்வாக எச்சரிக்கை பதிவு செய்யப்பட்டது: **${id}**)*`,
    notedForMgmt: (id) => `*(நிர்வாகத்தின் கவனத்திற்குக் குறிக்கப்பட்டது: **${id}**)*`,
    continueAfterGuardrail: 'எங்கள் குழு துல்லியமாக உதவ, உங்கள் விசாரணையைத் தொடரலாம் — ',
    quickMain: ['போக்குவரத்து விசாரணை செய்ய', 'சேவைகள் பற்றி விளக்கவும்', 'ஃப்ளீட் கூட்டாளர் பதிவு', 'என்ன வாகனங்கள் உள்ளன?'],
    quickIdle: ['போக்குவரத்து விசாரணை செய்ய', 'சேவைகள் பற்றி விளக்கவும்', 'ஃப்ளீட் கூட்டாளர் பதிவு'],
    quickCancel: ['நிறுத்து'],
    quickConfirm: (sampleField) => ['உறுதி', `Edit ${sampleField}`, 'வேண்டாம்']
  },

  tanglish: {
    welcome: (kb) =>
      `Vanakkam! **${kb.companyName}** (*"${kb.tagline}"*) ku nalvaravu. Naan ungal **${kb.assistantName}**.\n\n` +
      `Naan ungalukku udhava mudiyum:\n` +
      `1. **Transport Services** – FTL, PTL matrum B2B logistics pathi therinjukalam.\n` +
      `2. **Transport Booking Enquiry** – Ungal sarakku details step-by-step-a register pannalam.\n` +
      `3. **Fleet Partner Enquiry** – Ungal truck/vehicle details register pannalam.\n\n` +
      `Innaikku naan ungalukku eppadi help pannalam?`,
    greeting: (kb) =>
      `Vanakkam! Naan **${kb.companyName}**-oda **${kb.assistantName}**. Ungalukku transport enquiry venuma, services pathi therinjukanuma, illa fleet partner-a register pannanuma?`,
    emptyInput: 'Dayavuseidhu ungal message-a type pannunga.',
    startCustomer: 'Sari! Ungal transport enquiry-a register pannalam. Naan oru question-a kekkuren.',
    startPartner: 'Super! Ungal fleet partner details-a step-by-step-a register pannalam.',
    servicesIntro: (companyName, list) =>
      `**${companyName}** vazhangum approved transport & logistics services:\n\n${list}\n\n` +
      `*Note: Official price, vehicle availability matrum delivery time enga management team confirm pannuvanga.*\n\nUngalukku **transport enquiry** register pannanuma?`,
    faqFollowup: 'Ungalukku **transport enquiry** start pannanuma?',
    thanks: (companyName) =>
      `Romba nandri! **${companyName}**-a contact pannadhukku nandri. Eppo venumnalum message pannalam.`,
    outOfScope: (companyName, alertId) =>
      `Naan approved **${companyName}** info mattum base panni answer pannuven. Ungal kelviya enga **management team**-kku anuppiyachu (Alert: **${alertId}**).\n\nUngalukku **transport enquiry** submit pannanuma?`,
    midFlowResume: 'Ungal enquiry-a continue pannalam — ',
    alreadyFirstStep: 'Idhu dhaan first question.',
    wentBack: 'Sari, previous question-kku pogalam — ',
    routeNoted: (pickup, delivery) =>
      `Sari! Ungal route **${pickup} → ${delivery}** note panniyachu. Meedhi details-a oru question-a kekkuren.`,
    summaryHeaderCustomer: 'Transport Enquiry Request Summary',
    summaryHeaderPartner: 'Fleet Partner Registration Summary',
    summaryPrompt: (title, lines) =>
      `Ungal **${title}** details check pannunga:\n\n${lines}\n\n*Note: Idhu enquiry request mattum dhaan, confirmed booking illa.*\n\nConfirm panni submit pannalama? **Confirm** (illa **Sari**), **Edit <field name>**, illa **Cancel** (illa **Vendam**) nu sollunga.`,
    confirmFallback: (sampleField) =>
      `Submit panna **Confirm**, maatha **Edit ${sampleField}**, cancel panna **Cancel** nu reply pannunga.`,
    editWhich: (fieldList) =>
      `Endha detail maathanum? Example: **"Edit Mobile Number"**.\nFields: ${fieldList}`,
    editAskValue: (label) => `Sari! Pudhu **${label}** sollunga:`,
    duplicateCustomer: (record) =>
      `Idhe route matrum mobile number-la already oru active enquiry irukku (**Lead ID: \`${record['Lead ID']}\`**). Duplicate illama enga team **${record['Mobile Number']}**-la contact pannuvanga.`,
    duplicatePartner: (record) =>
      `Idhe details-oda fleet partner registration already irukku (**Fleet Partner ID: \`${record['Fleet Partner ID']}\`**).`,
    savedCustomer: (record, syncMessage, alertId) =>
      `Nandri, **${record['Customer Name']}**! Ungal transport enquiry request confirm panni save aayiduchu.\n\n` +
      `• **Lead ID**: \`${record['Lead ID']}\`\n` +
      `• **Route**: ${record['Pickup Location']} → ${record['Delivery Location']}\n` +
      `• **Vehicle Preference**: ${record['Vehicle Requirement']}\n` +
      `• **Enquiry Date**: ${record['Enquiry Date']}\n` +
      `• **Submission Status**: ${record['Lead Status']} (Request – Operations Review Pending)\n` +
      `• **Database Sync**: ${syncMessage}\n\n` +
      `Management team-kku notify panniyachu (**${alertId}**). Official quote-oda **${record['Mobile Number']}** number-la contact pannuvanga.`,
    savedPartner: (record, syncMessage, alertId) =>
      `Nandri, **${record['Partner Name']}**! Ungal Fleet Partner registration save aayiduchu.\n\n` +
      `• **Fleet Partner ID**: \`${record['Fleet Partner ID']}\`\n` +
      `• **Verification Status**: ${record['Verification Status']}\n` +
      `• **Database Sync**: ${syncMessage}\n\n` +
      `*Note: Idhu guaranteed trips promise illa; operations demand poruthu enga team (**${alertId}**) **${record['Mobile Number']}**-la contact pannuvanga.*`,
    incomplete: (savedNote) =>
      `Sari — confirm pannadha indha enquiry-a incomplete-a save pannama niruthitten.${savedNote}\n\nEppo venumnalum pudhu enquiry start pannalam!`,
    incompleteAlertNote: (alertId) =>
      ` Ungal contact details irukkaradhala, management-kku notify panniyachu (**${alertId}**).`,
    complaintResume: '\n\nEnquiry continue pannanum-na current question-kku reply pannunga (illa "cancel" sollunga).',
    alertLogged: (id) => `*(Management Alert Logged: **${id}**)*`,
    notedForMgmt: (id) => `*(Management-kku note panniyachu: **${id}**)*`,
    continueAfterGuardrail: 'Management accurate-a help panna, ungal enquiry-a continue pannalam — ',
    quickMain: ['Enakku truck venum', 'Services pathi sollunga', 'Fleet partner register', 'Enna vehicles irukku?'],
    quickIdle: ['Enakku truck venum', 'Services pathi sollunga', 'Fleet partner register'],
    quickCancel: ['Cancel'],
    quickConfirm: (sampleField) => ['Confirm', `Edit ${sampleField}`, 'Vendam']
  }
};

function t(lang, key, ...args) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  const val = dict[key] !== undefined ? dict[key] : TRANSLATIONS.en[key];
  return typeof val === 'function' ? val(...args) : val;
}

module.exports = {
  TAMIL_SCRIPT_REGEX,
  TANGLISH_MARKERS,
  containsKeyword,
  detectLanguage,
  normalizePreference,
  getSpeechLocale,
  isGreeting,
  isThanksOrBye,
  isYesConfirm,
  isExplicitCancel,
  isCancelOrNo,
  isNextOrSkip,
  isBackCommand,
  isEditCommand,
  t
};
