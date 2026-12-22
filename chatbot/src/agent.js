const fs = require('node:fs');
const path = require('node:path');
const lang = require('./language');

function maskPhone(phone) {
  const str = String(phone || '').trim();
  if (!str) return 'Restricted';
  const digits = str.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `******${digits.slice(-4)}`;
}

class AgentAssistant {
  constructor(db, options = {}) {
    this.db = db;
    const kbPath = options.kbPath || path.join(__dirname, '..', 'data', 'company-kb.json');
    this.kb = JSON.parse(fs.readFileSync(kbPath, 'utf8'));
  }

  _canViewCustomerContact(role) {
    return role === 'admin' || role === 'staff';
  }

  _isAuthorizedRole(role) {
    return ['admin', 'staff', 'viewer'].includes(role);
  }

  handleQuery({ query, role = 'unauthorized', languagePreference = 'auto' }) {
    if (!this._isAuthorizedRole(role)) {
      return {
        authorized: false,
        statusCode: 403,
        error: 'Authentication required. Please sign in to the Staff Portal to access Agent AI features.'
      };
    }

    const cleanQuery = String(query || '').trim();
    const activeLang = lang.detectLanguage(cleanQuery, languagePreference, 'en');

    if (!cleanQuery) {
      return {
        authorized: true,
        statusCode: 200,
        language: activeLang,
        speechLocale: lang.getSpeechLocale(activeLang),
        reply:
          activeLang === 'ta'
            ? 'வாடிக்கையாளர் விசாரணைகள், நிலுவை பின்தொடர்தல்கள், ஃப்ளீட் கூட்டாளர்கள் அல்லது நிர்வாக எச்சரிக்கைகள் பற்றி கேளுங்கள்.'
            : 'Ask me about today\'s enquiries, pending leads, a Lead ID, follow-ups, fleet partners, alerts, or approved company info.'
      };
    }

    const canViewFull = this._canViewCustomerContact(role);
    const leads = this.db.getCustomerLeads();
    const partners = this.db.getFleetPartners();
    const alerts = this.db.getManagementAlerts();

    // 1. Specific Lead ID lookup (e.g., DH-20261207-001)
    const idMatch = cleanQuery.match(/\bDH-\d{8}-\d{3,}\b/i);
    if (idMatch) {
      const targetId = idMatch[0].toUpperCase();
      const lead = leads.find((l) => String(l['Lead ID']).toUpperCase() === targetId);
      if (!lead) {
        return this._ok(
          activeLang,
          activeLang === 'ta'
            ? `Lead ID \`${targetId}\` தரவுத்தளத்தில் கிடைக்கவில்லை.`
            : `No customer lead found with ID \`${targetId}\`.`,
          { role, restrictedFieldsMasked: !canViewFull }
        );
      }
      const contact = canViewFull ? lead['Mobile Number'] : maskPhone(lead['Mobile Number']);
      const reply =
        activeLang === 'ta'
          ? `**Lead ${lead['Lead ID']}** (${lead['Lead Status']}):\n` +
            `• வாடிக்கையாளர்: ${lead['Customer Name']} (${contact})\n` +
            `• வழித்தடம்: ${lead['Pickup Location']} → ${lead['Delivery Location']}\n` +
            `• சரக்கு & எடை: ${lead['Goods Type']} (${lead['Approximate Weight']})\n` +
            `• வாகனம்: ${lead['Vehicle Requirement']} | பின்தொடர்தல்: ${lead['Follow-up Date']}`
          : `**Lead ${lead['Lead ID']}** (${lead['Lead Status']}):\n` +
            `• Customer: ${lead['Customer Name']} (${contact})\n` +
            `• Route: ${lead['Pickup Location']} → ${lead['Delivery Location']}\n` +
            `• Goods & Weight: ${lead['Goods Type']} (${lead['Approximate Weight']})\n` +
            `• Vehicle: ${lead['Vehicle Requirement']} | Follow-up: ${lead['Follow-up Date']}`;
      return this._ok(activeLang, reply, { role, leadId: lead['Lead ID'], restrictedFieldsMasked: !canViewFull });
    }

    // 2. Unresolved Management Alerts
    if (lang.containsKeyword(cleanQuery, ['alert', 'alerts', 'escalation', 'escalations', 'complaint', 'எச்சரிக்கை', 'புகார்'])) {
      const openAlerts = alerts.filter((a) => !String(a.status).startsWith('Resolved'));
      const top = openAlerts.slice(0, 5);
      const list = top.map((a) => `• [${a.id}] (${a.severity}) ${a.type}: ${a.summary}`).join('\n');
      const reply =
        activeLang === 'ta'
          ? `தற்போது **${openAlerts.length}** திறந்த நிர்வாக எச்சரிக்கைகள் உள்ளன (மொத்தம் ${alerts.length}).\n${list || 'திறந்த எச்சரிக்கைகள் இல்லை.'}`
          : `There are **${openAlerts.length}** unresolved management alerts (out of ${alerts.length} total).\n${list || 'No open alerts.'}`;
      return this._ok(activeLang, reply, { role, openAlertsCount: openAlerts.length });
    }

    // 3. Pending Follow-ups
    if (lang.containsKeyword(cleanQuery, ['follow-up', 'followup', 'follow up', 'reminder', 'பின்தொடர்தல்', 'நினைவூட்டல்'])) {
      const pending = leads.filter((l) => l['Lead Status'] !== 'Closed');
      const items = pending
        .slice(0, 5)
        .map((l) => {
          const phone = canViewFull ? l['Mobile Number'] : maskPhone(l['Mobile Number']);
          return `• \`${l['Lead ID']}\` — ${l['Customer Name']} (${phone}) | Follow-up: ${l['Follow-up Date'] || 'TBD'} | Status: ${l['Lead Status']}`;
        })
        .join('\n');
      const reply =
        activeLang === 'ta'
          ? `**${pending.length}** விசாரணைகளுக்குப் பின்தொடர்தல் நிலுவையில் உள்ளது:\n${items || 'நிலுவை எதுவுமில்லை.'}`
          : `**${pending.length}** customer enquiries are pending follow-up:\n${items || 'None pending.'}`;
      return this._ok(activeLang, reply, { role, pendingCount: pending.length, restrictedFieldsMasked: !canViewFull });
    }

    // 4. Fleet Partner Enquiries
    if (lang.containsKeyword(cleanQuery, ['fleet', 'partner', 'partners', 'truck owner', 'லாரி கூட்டாளர்', 'வாகன கூட்டாளர்'])) {
      const items = partners
        .slice(-5)
        .reverse()
        .map((p) => {
          const phone = canViewFull ? p['Mobile Number'] : maskPhone(p['Mobile Number']);
          return `• ${p['Partner Name']} (${p['City']}, ${phone}) — ${p['Number of Vehicles']}x ${p['Vehicle Type']} | Status: ${p['Verification Status']}`;
        })
        .join('\n');
      const reply =
        activeLang === 'ta'
          ? `மொத்தம் **${partners.length}** ஃப்ளீட் கூட்டாளர் பதிவுகள் உள்ளன:\n${items || 'பதிவுகள் இல்லை.'}`
          : `There are **${partners.length}** fleet partner registrations:\n${items || 'No fleet partners yet.'}`;
      return this._ok(activeLang, reply, { role, partnersCount: partners.length, restrictedFieldsMasked: !canViewFull });
    }

    // 5. Customer Leads / Today's or New Enquiries
    if (lang.containsKeyword(cleanQuery, ['lead', 'leads', 'enquiry', 'enquiries', 'today', 'new', 'pending', 'customer', 'விசாரணை', 'புதிய', 'இன்று'])) {
      const newLeads = leads.filter((l) => l['Lead Status'] === 'New');
      const items = leads
        .slice(-5)
        .reverse()
        .map((l) => {
          const phone = canViewFull ? l['Mobile Number'] : maskPhone(l['Mobile Number']);
          return `• \`${l['Lead ID']}\` — ${l['Customer Name']} (${phone}) | ${l['Pickup Location']} → ${l['Delivery Location']} | ${l['Lead Status']}`;
        })
        .join('\n');
      const reply =
        activeLang === 'ta'
          ? `மொத்த வாடிக்கையாளர் விசாரணைகள்: **${leads.length}** (புதியவை: **${newLeads.length}**).\n${items || 'விசாரணைகள் இல்லை.'}`
          : `Total customer leads: **${leads.length}** (**${newLeads.length}** New).\n${items || 'No leads recorded yet.'}`;
      return this._ok(activeLang, reply, { role, totalLeads: leads.length, newLeads: newLeads.length, restrictedFieldsMasked: !canViewFull });
    }

    // 6. Approved Company Info
    for (const faq of this.kb.faq) {
      if (lang.containsKeyword(cleanQuery, faq.keywords)) {
        const answer = activeLang === 'ta' && faq.answerTa ? faq.answerTa : faq.answer;
        return this._ok(activeLang, answer, { role, source: 'company-kb' });
      }
    }

    return this._ok(
      activeLang,
      activeLang === 'ta'
        ? 'நான் புதிய விசாரணைகள், Lead ID விவரம் (எ.கா. DH-20261207-001), நிலுவை பின்தொடர்தல்கள், ஃப்ளீட் கூட்டாளர்கள், எச்சரிக்கைகள் மற்றும் அங்கீகரிக்கப்பட்ட நிறுவனத் தகவல்கள் குறித்து உதவ முடியும்.'
        : 'I can summarize today\'s enquiries, look up a Lead ID (e.g. DH-20261207-001), list pending follow-ups, summarize fleet partners, list unresolved management alerts, or answer approved company questions.',
      { role }
    );
  }

  _ok(language, reply, extra = {}) {
    return {
      authorized: true,
      statusCode: 200,
      language,
      speechLocale: lang.getSpeechLocale(language),
      reply,
      ...extra
    };
  }
}

module.exports = { AgentAssistant, maskPhone };
