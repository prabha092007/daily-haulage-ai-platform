function extractDateOnly(record, fallbackField) {
  const created = String(record['Created At'] || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(created)) return created;
  const fallback = String(record[fallbackField] || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(fallback)) return fallback;
  return '';
}

function getWeekStartISO(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day; // Monday start
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function inDateRange(dateStr, startDate, endDate) {
  if (!startDate && !endDate) return true;
  if (!dateStr) return false;
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

function computeAnalytics(db, filters = {}) {
  const startDate = String(filters.startDate || '').trim();
  const endDate = String(filters.endDate || '').trim();

  const allLeads = db.getCustomerLeads();
  const allPartners = db.getFleetPartners();
  const allAlerts = db.getManagementAlerts();

  const leads = allLeads.filter((l) => inDateRange(extractDateOnly(l, 'Enquiry Date'), startDate, endDate));
  const partners = allPartners.filter((p) => inDateRange(extractDateOnly(p, 'Created At'), startDate, endDate));
  const alerts = allAlerts.filter((a) => inDateRange(String(a.timestamp || '').slice(0, 10), startDate, endDate));

  const pendingStatuses = new Set(['New', 'Contacted', 'Follow-up', 'Management Review', 'Quoted', 'Follow-up Scheduled']);
  const approvedStatuses = new Set(['Qualified', 'Converted', 'Confirmed']);
  const rejectedOrClosedStatuses = new Set(['Closed', 'Rejected']);

  const pendingEnquiries = leads.filter((l) => pendingStatuses.has(l['Lead Status'])).length;
  const approvedEnquiries = leads.filter((l) => approvedStatuses.has(l['Lead Status'])).length;
  const rejectedEnquiries = leads.filter((l) => rejectedOrClosedStatuses.has(l['Lead Status'])).length;
  const convertedCount = leads.filter((l) => l['Lead Status'] === 'Converted').length;

  const activeFleetPartners = partners.filter((p) =>
    ['Approved', 'Sample Verified'].includes(p['Verification Status'])
  ).length;
  const pendingFleetPartners = partners.filter((p) =>
    String(p['Verification Status']).startsWith('Pending') || p['Verification Status'] === 'Under Review'
  ).length;
  const rejectedFleetPartners = partners.filter((p) => p['Verification Status'] === 'Rejected').length;

  const openAlerts = alerts.filter((a) => !String(a.status).startsWith('Resolved')).length;
  const resolvedAlerts = alerts.filter((a) => String(a.status).startsWith('Resolved')).length;
  const unreadAlerts = alerts.filter((a) => !a.read).length;

  // Distributions
  const statusCounts = new Map();
  const vehicleCounts = new Map();
  const monthlyMap = new Map();
  const weeklyMap = new Map();

  for (const lead of leads) {
    const status = lead['Lead Status'] || 'New';
    statusCounts.set(status, (statusCounts.get(status) || 0) + 1);

    const veh = lead['Vehicle Requirement'] || 'Unspecified';
    vehicleCounts.set(veh, (vehicleCounts.get(veh) || 0) + 1);

    const d = extractDateOnly(lead, 'Enquiry Date');
    if (d) {
      const ym = d.slice(0, 7);
      monthlyMap.set(ym, (monthlyMap.get(ym) || 0) + 1);
      const wk = getWeekStartISO(d);
      if (wk) {
        const cur = weeklyMap.get(wk) || { week: wk, leads: 0, partners: 0, total: 0 };
        cur.leads += 1;
        cur.total += 1;
        weeklyMap.set(wk, cur);
      }
    }
  }

  for (const partner of partners) {
    const d = extractDateOnly(partner, 'Created At');
    if (d) {
      const wk = getWeekStartISO(d);
      if (wk) {
        const cur = weeklyMap.get(wk) || { week: wk, leads: 0, partners: 0, total: 0 };
        cur.partners += 1;
        cur.total += 1;
        weeklyMap.set(wk, cur);
      }
    }
  }

  const toSortedArray = (map) =>
    Array.from(map.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);

  const monthlyEnquiryTrends = Array.from(monthlyMap.entries())
    .map(([month, count]) => ({ month, count }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const weeklyRegistrationTrends = Array.from(weeklyMap.values())
    .sort((a, b) => a.week.localeCompare(b.week));

  const conversionRate = leads.length > 0 ? Math.round((approvedEnquiries / leads.length) * 1000) / 10 : 0;

  return {
    filters: { startDate, endDate },
    summary: {
      totalEnquiries: leads.length,
      pendingEnquiries,
      approvedEnquiries,
      rejectedEnquiries,
      convertedCount,
      conversionRate,
      totalFleetPartners: partners.length,
      activeFleetPartners,
      pendingFleetPartners,
      rejectedFleetPartners,
      openAlerts,
      resolvedAlerts,
      unreadAlerts
    },
    statusDistribution: toSortedArray(statusCounts),
    vehicleTypeDistribution: toSortedArray(vehicleCounts),
    monthlyEnquiryTrends,
    weeklyRegistrationTrends
  };
}

function exportAnalyticsCsv(analytics) {
  const lines = ['Section,Metric / Label,Value'];
  const s = analytics.summary;
  const kpis = [
    ['Summary', 'Total Customer Enquiries', s.totalEnquiries],
    ['Summary', 'Pending Enquiries', s.pendingEnquiries],
    ['Summary', 'Approved / Qualified Enquiries', s.approvedEnquiries],
    ['Summary', 'Closed / Rejected Enquiries', s.rejectedEnquiries],
    ['Summary', 'Qualification Rate (%)', s.conversionRate],
    ['Summary', 'Total Fleet Partners', s.totalFleetPartners],
    ['Summary', 'Active Fleet Partners', s.activeFleetPartners],
    ['Summary', 'Open Alerts', s.openAlerts],
    ['Summary', 'Resolved Alerts', s.resolvedAlerts]
  ];
  const esc = (v) => {
    let str = String(v ?? '');
    if (
      typeof v === 'string' &&
      (/^[\u0000-\u001F\u007F-\u009F]/.test(str) || /^[\s\u0000-\u001F\u007F-\u009F\uFEFF]*[=+\-@]/.test(str))
    ) {
      str = `'${str}`;
    }
    return /[",\r\n]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
  };
  for (const row of kpis) lines.push(row.map(esc).join(','));
  for (const item of analytics.statusDistribution) lines.push(['Status Distribution', item.label, item.count].map(esc).join(','));
  for (const item of analytics.vehicleTypeDistribution) lines.push(['Vehicle Distribution', item.label, item.count].map(esc).join(','));
  for (const item of analytics.monthlyEnquiryTrends) lines.push(['Monthly Trend', item.month, item.count].map(esc).join(','));
  for (const item of analytics.weeklyRegistrationTrends) {
    lines.push(['Weekly Registrations', item.week, `${item.total} (Leads: ${item.leads} / Partners: ${item.partners})`].map(esc).join(','));
  }
  return lines.join('\r\n');
}

module.exports = { computeAnalytics, exportAnalyticsCsv };
