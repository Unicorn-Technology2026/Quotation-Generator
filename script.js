/* =========================================================
   UNICORN TECHNOLOGY — QUOTATION GENERATOR
   script.js — application logic
   ========================================================= */

'use strict';

/* ---------------------------------------------------------
   STATE
   --------------------------------------------------------- */
const state = {
  quoteNumber: '',
  quoteDate: '',
  validUntil: '',
  currency: 'INR',
  projectName: '',
  paymentTerms: '',
  deliveryTimeline: '',
  terms: '',
  notes: '',
  companyLogo: 'assets/logo.png',
  signatureImg: 'assets/signature.png',
  qrImg: '',
  company: {},
  client: {},
  signatory: {},
  items: [],
  charges: []
};

let itemSeq = 0;
let chargeSeq = 0;

const CURRENCY_SYMBOLS = { INR: '₹', USD: '$', EUR: '€' };

/* ---------------------------------------------------------
   INIT
   --------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', async () => {
  bindStaticFields();
  bindTableEvents();
  bindActionButtons();
  bindUploadHandlers();
  bindSyncModal();
  bindQuotationsModal();

  initSupabaseFromStorage();
  // Company info: always loaded (cloud first, local fallback) so it's pre-filled
  // every time, on every quotation, and can still be edited freely.
  await loadCompanyProfile();

  const draftLoaded = tryAutoLoadDraft();
  if (!draftLoaded) {
    state.quoteNumber = generateQuotationNumber(true);
    setDefaultDates();
    addItem({ service: 'Website Development', description: 'Corporate Website (5 pages)', qty: 1, price: 50000, discount: 5000 });
    addItem({ service: 'SEO Setup', description: 'On-page SEO optimisation', qty: 1, price: 15000, discount: 0 });
    syncFormFromState();
  }

  updateStats();
  updatePreview();
});

function setDefaultDates() {
  const today = new Date();
  const valid = new Date();
  valid.setDate(valid.getDate() + 30);
  state.quoteDate = today.toISOString().slice(0, 10);
  state.validUntil = valid.toISOString().slice(0, 10);
}

/* ---------------------------------------------------------
   QUOTATION NUMBER GENERATOR
   --------------------------------------------------------- */
function generateQuotationNumber(increment) {
  const year = new Date().getFullYear();
  let lastSeq = parseInt(localStorage.getItem('ut_last_seq') || '0', 10);
  if (increment) {
    lastSeq += 1;
    localStorage.setItem('ut_last_seq', String(lastSeq));
    const totalCount = parseInt(localStorage.getItem('ut_total_count') || '0', 10) + 1;
    localStorage.setItem('ut_total_count', String(totalCount));
  }
  return `UT-${year}-${String(lastSeq).padStart(3, '0')}`;
}

/* ---------------------------------------------------------
   FIELD BINDING (simple text/select/textarea inputs)
   --------------------------------------------------------- */
const FIELD_MAP = [
  ['companyName', 'company', 'name'],
  ['companyAddress', 'company', 'address'],
  ['companyCity', 'company', 'city'],
  ['companyState', 'company', 'state'],
  ['companyPin', 'company', 'pin'],
  ['companyPhone', 'company', 'phone'],
  ['companyEmail', 'company', 'email'],
  ['companyWebsite', 'company', 'website'],
  ['companyGst', 'company', 'gst'],

  ['clientName', 'client', 'name'],
  ['clientCompany', 'client', 'company'],
  ['clientEmail', 'client', 'email'],
  ['clientPhone', 'client', 'phone'],
  ['clientAddress', 'client', 'address'],
  ['clientCity', 'client', 'city'],
  ['clientState', 'client', 'state'],
  ['clientPin', 'client', 'pin'],
  ['clientGst', 'client', 'gst'],

  ['signatoryName', 'signatory', 'name'],
  ['signatoryDesignation', 'signatory', 'designation']
];

function bindStaticFields() {
  FIELD_MAP.forEach(([id, group, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    state[group][key] = el.value;
    el.addEventListener('input', () => {
      state[group][key] = el.value;
      updatePreview();
      if (group === 'company' || group === 'signatory') queueCompanyProfileSave();
    });
  });

  const simpleIds = {
    quoteDate: 'quoteDate',
    quoteValidUntil: 'validUntil',
    quoteCurrency: 'currency',
    projectName: 'projectName',
    paymentTerms: 'paymentTerms',
    deliveryTimeline: 'deliveryTimeline',
    termsText: 'terms',
    notesText: 'notes'
  };
  // IMPORTANT: read each field's current value into state right away — otherwise the
  // preview/PDF stay blank for anything (like Terms & Notes) that already has default
  // text in the HTML but was never typed into by the user.
  Object.entries(simpleIds).forEach(([id, key]) => {
    const el = document.getElementById(id);
    if (!el) return;
    state[key] = el.value;
    el.addEventListener('input', () => {
      state[key] = el.value;
      updatePreview();
      recalcAndRenderTotalsOnly();
    });
    el.addEventListener('change', () => {
      state[key] = el.value;
      updatePreview();
      recalcAndRenderTotalsOnly();
    });
  });

  // validation-on-blur for required fields
  ['clientName', 'clientCompany', 'quoteDate', 'companyName'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('blur', () => validateField(id));
  });
}

function syncFormFromState() {
  document.getElementById('quoteNumber').value = state.quoteNumber;
  document.getElementById('headerQuoteNumber').textContent = state.quoteNumber;
  document.getElementById('statCurrent').textContent = state.quoteNumber;
  document.getElementById('quoteDate').value = state.quoteDate;
  document.getElementById('quoteValidUntil').value = state.validUntil;
}

/* ---------------------------------------------------------
   VALIDATION
   --------------------------------------------------------- */
function validateField(id) {
  const el = document.getElementById(id);
  const errEl = document.getElementById('err-' + id);
  const wrapper = el.closest('.field');
  let message = '';
  if (el.hasAttribute('required') && !el.value.trim()) {
    message = 'This field is required.';
  }
  if (message) {
    wrapper && wrapper.classList.add('field-invalid');
    if (errEl) errEl.textContent = message;
    return false;
  }
  wrapper && wrapper.classList.remove('field-invalid');
  if (errEl) errEl.textContent = '';
  return true;
}

function validateForm() {
  let valid = true;
  ['clientName', 'clientCompany', 'quoteDate', 'companyName'].forEach((id) => {
    if (!validateField(id)) valid = false;
  });
  if (state.items.length === 0) {
    valid = false;
    showToast('Add at least one service before continuing.', true);
  }
  state.items.forEach((item) => {
    if (!item.service || item.qty <= 0 || item.price < 0) valid = false;
  });
  return valid;
}

/* ---------------------------------------------------------
   ITEMS TABLE
   --------------------------------------------------------- */
function addItem(preset = {}) {
  itemSeq += 1;
  const item = {
    id: 'item-' + itemSeq,
    service: preset.service || '',
    description: preset.description || '',
    qty: preset.qty !== undefined ? preset.qty : 1,
    price: preset.price !== undefined ? preset.price : 0,
    discount: preset.discount !== undefined ? preset.discount : 0
  };
  state.items.push(item);
  renderItems();
  recalcAndRenderTotalsOnly();
  updatePreview();
}

function removeItem(id) {
  const row = document.querySelector(`tr[data-id="${id}"]`);
  const finish = () => {
    state.items = state.items.filter((i) => i.id !== id);
    renderItems();
    recalcAndRenderTotalsOnly();
    updatePreview();
  };
  if (row) {
    row.classList.add('row-removing');
    setTimeout(finish, 170);
  } else {
    finish();
  }
}

function calculateItemTotal(item) {
  const subtotal = item.qty * item.price;
  const taxable = Math.max(subtotal - item.discount, 0);
  return {
    subtotal,
    taxable,
    total: taxable
  };
}

function renderItems() {
  const tbody = document.getElementById('itemsTableBody');
  tbody.innerHTML = '';
  state.items.forEach((item, idx) => {
    const calc = calculateItemTotal(item);
    const tr = document.createElement('tr');
    tr.className = 'item-row';
    tr.dataset.id = item.id;
    tr.innerHTML = `
      <td class="col-num">${idx + 1}</td>
      <td class="col-service"><input type="text" data-field="service" value="${escapeAttr(item.service)}" placeholder="Service name"></td>
      <td class="col-desc"><input type="text" data-field="description" value="${escapeAttr(item.description)}" placeholder="Description"></td>
      <td class="col-qty"><input type="number" min="0" step="1" data-field="qty" value="${item.qty}"></td>
      <td class="col-price"><input type="number" min="0" step="0.01" data-field="price" value="${item.price}"></td>
      <td class="col-discount"><input type="number" min="0" step="0.01" data-field="discount" value="${item.discount}"></td>
      <td class="col-total item-total-cell">${formatCurrency(calc.total)}</td>
      <td class="col-action"><button type="button" class="btn-danger-icon" data-action="delete-item" title="Delete item"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg></button></td>
    `;
    tbody.appendChild(tr);
  });
}

function bindTableEvents() {
  const itemsBody = document.getElementById('itemsTableBody');
  itemsBody.addEventListener('input', (e) => {
    const field = e.target.dataset.field;
    if (!field) return;
    const row = e.target.closest('tr');
    const item = state.items.find((i) => i.id === row.dataset.id);
    if (!item) return;
    if (['qty', 'price', 'discount'].includes(field)) {
      let val = parseFloat(e.target.value);
      if (isNaN(val) || val < 0) val = 0;
      item[field] = val;
    } else {
      item[field] = e.target.value;
    }
    const calc = calculateItemTotal(item);
    row.querySelector('.item-total-cell').textContent = formatCurrency(calc.total);
    recalcAndRenderTotalsOnly();
    updatePreview();
  });

  itemsBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="delete-item"]');
    if (!btn) return;
    const row = btn.closest('tr');
    removeItem(row.dataset.id);
  });

  const chargesBody = document.getElementById('chargesTableBody');
  chargesBody.addEventListener('input', (e) => {
    const field = e.target.dataset.field;
    if (!field) return;
    const row = e.target.closest('tr');
    const charge = state.charges.find((c) => c.id === row.dataset.id);
    if (!charge) return;
    if (field === 'amount') {
      let val = parseFloat(e.target.value);
      if (isNaN(val) || val < 0) val = 0;
      charge.amount = val;
    } else {
      charge.name = e.target.value;
    }
    recalcAndRenderTotalsOnly();
    updatePreview();
  });

  chargesBody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="delete-charge"]');
    if (!btn) return;
    const row = btn.closest('tr');
    removeCharge(row.dataset.id);
  });
}

/* ---------------------------------------------------------
   ADDITIONAL CHARGES TABLE
   --------------------------------------------------------- */
function addCharge(name = '', amount = 0) {
  chargeSeq += 1;
  state.charges.push({ id: 'charge-' + chargeSeq, name, amount });
  renderCharges();
  recalcAndRenderTotalsOnly();
  updatePreview();
}

function removeCharge(id) {
  const row = document.querySelector(`tr[data-id="${id}"]`);
  const finish = () => {
    state.charges = state.charges.filter((c) => c.id !== id);
    renderCharges();
    recalcAndRenderTotalsOnly();
    updatePreview();
  };
  if (row) {
    row.classList.add('row-removing');
    setTimeout(finish, 170);
  } else {
    finish();
  }
}

function renderCharges() {
  const tbody = document.getElementById('chargesTableBody');
  tbody.innerHTML = '';
  state.charges.forEach((charge) => {
    const tr = document.createElement('tr');
    tr.className = 'charge-row';
    tr.dataset.id = charge.id;
    tr.innerHTML = `
      <td class="col-charge-name"><input type="text" data-field="name" value="${escapeAttr(charge.name)}" placeholder="e.g. Hosting (1 year)"></td>
      <td class="col-charge-amount"><input type="number" min="0" step="0.01" data-field="amount" value="${charge.amount}"></td>
      <td class="col-action"><button type="button" class="btn-danger-icon" data-action="delete-charge" title="Delete charge"><svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg></button></td>
    `;
    tbody.appendChild(tr);
  });
}

/* ---------------------------------------------------------
   TOTALS / GST CALCULATION
   --------------------------------------------------------- */
function calculateTotals() {
  let subtotal = 0;
  let totalDiscount = 0;
  let taxable = 0;

  state.items.forEach((item) => {
    const calc = calculateItemTotal(item);
    subtotal += calc.subtotal;
    totalDiscount += item.discount;
    taxable += calc.taxable;
  });

  const chargesTotal = state.charges.reduce((sum, c) => sum + (c.amount || 0), 0);

  const grandTotal = taxable + chargesTotal;

  return { subtotal, totalDiscount, taxable, chargesTotal, grandTotal };
}

function calculateGrandTotal() {
  return calculateTotals().grandTotal;
}

function recalcAndRenderTotalsOnly() {
  // lightweight recompute used by preview + could drive future summary widgets in the form
}

/* ---------------------------------------------------------
   NUMBER → INDIAN WORDS
   --------------------------------------------------------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
  'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return TENS[t] + (o ? ' ' + ONES[o] : '');
}

function threeDigitWords(n) {
  let str = '';
  if (n > 99) {
    str += ONES[Math.floor(n / 100)] + ' Hundred ';
    n %= 100;
  }
  if (n > 0) str += twoDigitWords(n);
  return str.trim();
}

function numberToWords(num) {
  num = Math.round(Math.abs(num));
  if (num === 0) return 'Zero';

  const crore = Math.floor(num / 10000000); num %= 10000000;
  const lakh = Math.floor(num / 100000); num %= 100000;
  const thousand = Math.floor(num / 1000); num %= 1000;
  const hundred = num;

  let words = '';
  if (crore) words += threeDigitWords(crore) + ' Crore ';
  if (lakh) words += twoDigitWords(lakh) + ' Lakh ';
  if (thousand) words += twoDigitWords(thousand) + ' Thousand ';
  if (hundred) words += threeDigitWords(hundred);

  return words.trim();
}

function amountInWords(amount) {
  const currencyName = state.currency === 'INR' ? 'Rupees' : state.currency === 'USD' ? 'US Dollars' : 'Euros';
  return `${currencyName} ${numberToWords(amount)} Only`;
}

/* ---------------------------------------------------------
   CURRENCY FORMATTING
   --------------------------------------------------------- */
function formatCurrency(amount) {
  const currency = state.currency || 'INR';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(amount || 0);
  } catch (e) {
    const symbol = CURRENCY_SYMBOLS[currency] || '';
    return symbol + Math.round(amount || 0).toLocaleString('en-IN');
  }
}

/* ---------------------------------------------------------
   LIVE PREVIEW
   --------------------------------------------------------- */
function updatePreview() {
  // Company
  document.getElementById('pvCompanyName').textContent = state.company.name || 'Unicorn Technology';
  const metaParts = [
    [state.company.city, state.company.state].filter(Boolean).join(', '),
    state.company.phone,
    state.company.email
  ].filter(Boolean);
  document.getElementById('pvCompanyMeta').textContent = metaParts.join(' · ') || 'Add company details above';

  // Logo
  document.getElementById('previewLogo').src = state.companyLogo || 'assets/logo.png';

  // Quotation meta
  document.getElementById('pvQuoteNumber').textContent = state.quoteNumber || '—';
  document.getElementById('pvQuoteDate').textContent = formatDate(state.quoteDate);
  document.getElementById('pvValidUntil').textContent = formatDate(state.validUntil);

  // Bill to
  const billTo = document.getElementById('pvBillTo');
  if (state.client.name || state.client.company) {
    billTo.innerHTML = `
      <div class="bt-name">${escapeHtml(state.client.name || '—')}</div>
      ${state.client.company ? `<div>${escapeHtml(state.client.company)}</div>` : ''}
      ${state.client.address ? `<div>${escapeHtml(state.client.address)}</div>` : ''}
      ${(state.client.city || state.client.state) ? `<div>${escapeHtml([state.client.city, state.client.state, state.client.pin].filter(Boolean).join(', '))}</div>` : ''}
      ${state.client.phone ? `<div>${escapeHtml(state.client.phone)}</div>` : ''}
      ${state.client.email ? `<div>${escapeHtml(state.client.email)}</div>` : ''}
      ${state.client.gst ? `<div>GSTIN: ${escapeHtml(state.client.gst)}</div>` : ''}
    `;
  } else {
    billTo.innerHTML = '<div class="qs-empty">Add client details to see them here.</div>';
  }

  document.getElementById('pvProject').textContent = state.projectName || '—';
  document.getElementById('pvPaymentTerms').textContent = state.paymentTerms || '—';

  // Items
  const pvBody = document.getElementById('pvItemsBody');
  pvBody.innerHTML = '';
  if (state.items.length === 0) {
    pvBody.innerHTML = `<tr><td colspan="5" class="qs-empty" style="padding:12px 6px;">No services added yet.</td></tr>`;
  } else {
    state.items.forEach((item, idx) => {
      const calc = calculateItemTotal(item);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${idx + 1}</td>
        <td>
          <div class="qs-item-name">${escapeHtml(item.service || 'Untitled service')}</div>
          ${item.description ? `<div class="qs-item-desc">${escapeHtml(item.description)}</div>` : ''}
        </td>
        <td>${item.qty}</td>
        <td>${formatCurrency(item.price)}</td>
        <td class="qs-total-cell">${formatCurrency(calc.total)}</td>
      `;
      pvBody.appendChild(tr);
    });
  }

  // Totals
  const t = calculateTotals();
  document.getElementById('pvSubtotal').textContent = formatCurrency(t.subtotal);

  const discountRow = document.getElementById('pvDiscountRow');
  if (t.totalDiscount > 0) {
    discountRow.style.display = 'flex';
    document.getElementById('pvDiscount').textContent = '−' + formatCurrency(t.totalDiscount);
  } else {
    discountRow.style.display = 'none';
  }

  const chargesRow = document.getElementById('pvChargesRow');
  if (t.chargesTotal > 0) {
    chargesRow.style.display = 'flex';
    document.getElementById('pvCharges').textContent = formatCurrency(t.chargesTotal);
  } else {
    chargesRow.style.display = 'none';
  }

  document.getElementById('pvGrandTotal').textContent = formatCurrency(t.grandTotal);
  document.getElementById('pvAmountWords').textContent = amountInWords(t.grandTotal);

  // Payment info — QR code only
  const paymentBlock = document.getElementById('pvPaymentInfoBlock');
  const qrBlock = document.getElementById('pvQrBlock');
  if (state.qrImg) {
    paymentBlock.style.display = 'block';
    qrBlock.style.display = 'block';
    document.getElementById('pvQrImg').src = state.qrImg;
  } else {
    paymentBlock.style.display = 'none';
    qrBlock.style.display = 'none';
  }

  // Terms & notes
  document.getElementById('pvTerms').textContent = state.terms || '';
  const notesBlock = document.getElementById('pvNotesBlock');
  if (state.notes && state.notes.trim()) {
    notesBlock.style.display = 'block';
    document.getElementById('pvNotes').textContent = state.notes;
  } else {
    notesBlock.style.display = 'none';
  }

  // Signature
  document.getElementById('pvSignatureImg').src = state.signatureImg || 'assets/signature.png';
  document.getElementById('pvSignatoryName').textContent = state.signatory.name || 'Authorized Signatory';
  document.getElementById('pvSignatoryRole').textContent = [state.signatory.designation, state.company.name].filter(Boolean).join(' · ');

  // header badges
  document.getElementById('headerQuoteNumber').textContent = state.quoteNumber || '—';
  document.getElementById('statCurrent').textContent = state.quoteNumber || '—';

  pulsePreview();
}

let pulseTimer = null;
function pulsePreview() {
  const sheet = document.getElementById('quotationSheet');
  sheet.classList.remove('pulse');
  void sheet.offsetWidth; // restart animation
  sheet.classList.add('pulse');
  clearTimeout(pulseTimer);
  pulseTimer = setTimeout(() => sheet.classList.remove('pulse'), 550);
}

function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

/* ---------------------------------------------------------
   HTML ESCAPING HELPERS
   --------------------------------------------------------- */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

/* ---------------------------------------------------------
   ACTION BUTTONS
   --------------------------------------------------------- */
function bindActionButtons() {
  document.getElementById('btnAddItem').addEventListener('click', () => addItem());
  document.getElementById('btnAddCharge').addEventListener('click', () => addCharge());

  document.getElementById('btnNewQuotation').addEventListener('click', createNewQuotation);
  document.getElementById('btnSaveDraft').addEventListener('click', saveDraft);
  document.getElementById('btnSubmitQuotation').addEventListener('click', submitQuotation);
  document.getElementById('btnPrint').addEventListener('click', printQuotation);
  document.getElementById('btnDownloadPdf').addEventListener('click', generatePDF);
}

/* ---------------------------------------------------------
   SUBMIT — validates, then saves the quotation to Supabase
   --------------------------------------------------------- */
async function submitQuotation() {
  if (!validateForm()) {
    showToast('Please complete the required fields first.', true);
    return;
  }

  saveQuotationLocally();
  localStorage.setItem('ut_draft', JSON.stringify(state));
  localStorage.setItem('ut_last_saved_number', state.quoteNumber);

  if (!supabaseClient) {
    showToast('Connect Cloud Sync (Supabase) first, then submit again.', true);
    updateStats();
    return;
  }

  const btn = document.getElementById('btnSubmitQuotation');
  const originalLabel = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = 'Submitting…';

  const cloud = await saveQuotationToSupabase();

  btn.disabled = false;
  btn.innerHTML = originalLabel;
  updateStats();

  if (cloud.ok) {
    showToast('✓ Quotation submitted and saved to Supabase');
  } else {
    showToast('Could not save to Supabase: ' + (cloud.reason || 'unknown error'), true);
  }
}

/* ---------------------------------------------------------
   CLOUD SYNC (SUPABASE)
   All quotation + company data is saved locally first (so the
   app always works offline), and mirrored to Supabase whenever
   a project URL + anon key are configured.
   --------------------------------------------------------- */
let supabaseClient = null;
let syncConfigured = false;

function initSupabaseFromStorage() {
  const url = localStorage.getItem('ut_supabase_url');
  const key = localStorage.getItem('ut_supabase_key');
  if (url && key) {
    connectSupabase(url, key, { silent: true });
  } else {
    setSyncStatus(false);
  }
}

function connectSupabase(url, key, opts = {}) {
  try {
    if (!window.supabase || !window.supabase.createClient) throw new Error('Supabase library not loaded');
    supabaseClient = window.supabase.createClient(url, key);
    syncConfigured = true;
    localStorage.setItem('ut_supabase_url', url);
    localStorage.setItem('ut_supabase_key', key);
    setSyncStatus(true);
    if (!opts.silent) showToast('✓ Connected to Supabase');
    return true;
  } catch (e) {
    console.error('Supabase connect failed', e);
    supabaseClient = null;
    syncConfigured = false;
    setSyncStatus(false);
    if (!opts.silent) showToast('Could not connect. Check your URL and key.', true);
    return false;
  }
}

function disconnectSupabase() {
  supabaseClient = null;
  syncConfigured = false;
  localStorage.removeItem('ut_supabase_url');
  localStorage.removeItem('ut_supabase_key');
  setSyncStatus(false);
  showToast('Cloud sync disconnected — saving on this device only.');
}

function setSyncStatus(connected) {
  const dot = document.getElementById('syncDot');
  const label = document.getElementById('syncLabel');
  if (!dot || !label) return;
  dot.classList.toggle('sync-dot--on', connected);
  label.textContent = connected ? 'Cloud sync on' : 'Not connected';
}

function bindSyncModal() {
  const overlay = document.getElementById('syncModalOverlay');
  const urlInput = document.getElementById('supabaseUrlInput');
  const keyInput = document.getElementById('supabaseKeyInput');
  const statusEl = document.getElementById('syncModalStatus');

  document.getElementById('btnCloudSync').addEventListener('click', () => {
    urlInput.value = localStorage.getItem('ut_supabase_url') || '';
    keyInput.value = localStorage.getItem('ut_supabase_key') || '';
    statusEl.textContent = syncConfigured
      ? 'Connected — quotations and your company profile are syncing to Supabase.'
      : 'Not connected yet — data is only being saved in this browser.';
    overlay.classList.add('open');
  });
  document.getElementById('btnCloseSyncModal').addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.remove('open'); });

  document.getElementById('btnSaveSyncSettings').addEventListener('click', async () => {
    const url = urlInput.value.trim();
    const key = keyInput.value.trim();
    if (!url || !key) {
      showToast('Enter both the Project URL and the API key.', true);
      return;
    }
    const ok = connectSupabase(url, key);
    if (ok) {
      await loadCompanyProfile();
      updatePreview();
      updateStats();
      overlay.classList.remove('open');
    }
  });

  document.getElementById('btnDisconnectSync').addEventListener('click', () => {
    disconnectSupabase();
    urlInput.value = '';
    keyInput.value = '';
    statusEl.textContent = 'Disconnected — data is only being saved in this browser.';
  });
}

/* ---- My Quotations: list + load ---- */
function getLocalQuotationsIndex() {
  try {
    return JSON.parse(localStorage.getItem('ut_quotations_index') || '[]');
  } catch (e) {
    return [];
  }
}

function upsertLocalQuotationIndex(entry) {
  const index = getLocalQuotationsIndex().filter((q) => q.quoteNumber !== entry.quoteNumber);
  index.unshift(entry);
  localStorage.setItem('ut_quotations_index', JSON.stringify(index));
}

function saveQuotationLocally() {
  localStorage.setItem('ut_quotation_' + state.quoteNumber, JSON.stringify(state));
  upsertLocalQuotationIndex({
    quoteNumber: state.quoteNumber,
    clientName: state.client.name || '',
    companyName: state.client.company || '',
    grandTotal: calculateTotals().grandTotal,
    currency: state.currency,
    date: state.quoteDate,
    updatedAt: new Date().toISOString()
  });
}

function bindQuotationsModal() {
  const overlay = document.getElementById('quotationsModalOverlay');
  document.getElementById('btnMyQuotations').addEventListener('click', () => {
    overlay.classList.add('open');
    renderQuotationsList();
  });
  document.getElementById('btnCloseQuotationsModal').addEventListener('click', () => overlay.classList.remove('open'));
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.classList.remove('open'); });
}

async function renderQuotationsList() {
  const listEl = document.getElementById('quotationsList');
  listEl.innerHTML = '<div class="qs-empty" style="padding:14px 2px;">Loading…</div>';

  let rows = [];
  let source = 'local';

  if (supabaseClient) {
    try {
      const { data, error } = await supabaseClient
        .from('quotations')
        .select('quote_number, client_name, grand_total, data, updated_at')
        .order('updated_at', { ascending: false });
      if (error) throw error;
      rows = (data || []).map((r) => ({
        quoteNumber: r.quote_number,
        clientName: r.client_name || (r.data && r.data.client && r.data.client.name) || '',
        companyName: (r.data && r.data.client && r.data.client.company) || '',
        grandTotal: r.grand_total,
        currency: (r.data && r.data.currency) || 'INR',
        date: (r.data && r.data.quoteDate) || '',
        updatedAt: r.updated_at
      }));
      source = 'cloud';
    } catch (e) {
      console.error('Failed to fetch quotations from Supabase', e);
    }
  }

  if (source === 'local') {
    rows = getLocalQuotationsIndex();
  }

  if (rows.length === 0) {
    listEl.innerHTML = '<div class="qs-empty" style="padding:14px 2px;">No saved quotations yet. Use "Save Draft" or "Download PDF" to save one.</div>';
    return;
  }

  listEl.innerHTML = rows.map((r) => `
    <button type="button" class="quote-list-item" data-quote="${escapeAttr(r.quoteNumber)}">
      <div class="quote-list-main">
        <span class="quote-list-number">${escapeHtml(r.quoteNumber)}</span>
        <span class="quote-list-client">${escapeHtml(r.companyName || r.clientName || 'No client name')}</span>
      </div>
      <div class="quote-list-side">
        <span class="quote-list-total">${formatCurrencyFor(r.grandTotal, r.currency)}</span>
        <span class="quote-list-date">${formatDate(r.date)}</span>
      </div>
    </button>
  `).join('');

  listEl.querySelectorAll('.quote-list-item').forEach((btn) => {
    btn.addEventListener('click', () => loadQuotationByNumber(btn.dataset.quote));
  });
}

function formatCurrencyFor(amount, currency) {
  const prevCurrency = state.currency;
  state.currency = currency || 'INR';
  const formatted = formatCurrency(amount || 0);
  state.currency = prevCurrency;
  return formatted;
}

async function loadQuotationByNumber(quoteNumber) {
  let data = null;

  if (supabaseClient) {
    try {
      const { data: row, error } = await supabaseClient
        .from('quotations')
        .select('data')
        .eq('quote_number', quoteNumber)
        .maybeSingle();
      if (!error && row && row.data) data = row.data;
    } catch (e) {
      console.error('Failed to load quotation from Supabase', e);
    }
  }

  if (!data) {
    const raw = localStorage.getItem('ut_quotation_' + quoteNumber);
    if (raw) {
      try { data = JSON.parse(raw); } catch (e) { /* ignore */ }
    }
  }

  if (!data) {
    showToast('Could not load that quotation.', true);
    return;
  }

  Object.assign(state, data);
  itemSeq = state.items.reduce((max, it) => Math.max(max, parseInt(it.id.split('-')[1] || 0, 10)), 0);
  chargeSeq = state.charges.reduce((max, c) => Math.max(max, parseInt(c.id.split('-')[1] || 0, 10)), 0);

  applyStateToForm();
  renderItems();
  renderCharges();
  updatePreview();
  updateStats();

  document.getElementById('quotationsModalOverlay').classList.remove('open');
  showToast('✓ Loaded ' + quoteNumber);
}

/* ---- Company profile: saved once, always shown, always editable ---- */
async function loadCompanyProfile() {
  const localRaw = localStorage.getItem('ut_company_profile');
  if (localRaw) {
    try { applyCompanyProfile(JSON.parse(localRaw)); } catch (e) { /* ignore corrupt local copy */ }
  }
  if (!supabaseClient) return;
  try {
    const { data, error } = await supabaseClient
      .from('company_profile')
      .select('data')
      .eq('id', 1)
      .maybeSingle();
    if (!error && data && data.data) {
      applyCompanyProfile(data.data);
      localStorage.setItem('ut_company_profile', JSON.stringify(data.data));
    }
  } catch (e) {
    console.error('Failed to load company profile from Supabase', e);
  }
}

function applyCompanyProfile(profile) {
  if (!profile) return;
  Object.assign(state.company, profile.company || {});
  Object.assign(state.signatory, profile.signatory || {});
  if (profile.companyLogo) state.companyLogo = profile.companyLogo;
  if (profile.signatureImg) state.signatureImg = profile.signatureImg;

  FIELD_MAP.forEach(([id, group, key]) => {
    if (group !== 'company' && group !== 'signatory') return;
    const el = document.getElementById(id);
    if (el) el.value = state[group][key] || '';
  });
  const logoImg = document.getElementById('companyLogoImg');
  const sigImg = document.getElementById('signatureImg');
  if (logoImg) logoImg.src = state.companyLogo || 'assets/logo.png';
  if (sigImg) sigImg.src = state.signatureImg || 'assets/signature.png';
}

let companySaveTimer = null;
function queueCompanyProfileSave() {
  clearTimeout(companySaveTimer);
  companySaveTimer = setTimeout(saveCompanyProfile, 700);
}

async function saveCompanyProfile() {
  const profile = {
    company: state.company,
    signatory: state.signatory,
    companyLogo: state.companyLogo,
    signatureImg: state.signatureImg
  };
  localStorage.setItem('ut_company_profile', JSON.stringify(profile));
  if (!supabaseClient) return;
  try {
    await supabaseClient.from('company_profile').upsert({
      id: 1,
      data: profile,
      updated_at: new Date().toISOString()
    });
  } catch (e) {
    console.error('Failed to save company profile to Supabase', e);
  }
}

/* ---- Quotations ---- */
async function saveQuotationToSupabase() {
  if (!supabaseClient) return { ok: false, reason: 'not-configured' };
  const t = calculateTotals();
  try {
    const { error } = await supabaseClient.from('quotations').upsert({
      quote_number: state.quoteNumber,
      client_name: state.client.name || null,
      grand_total: t.grandTotal,
      data: state,
      updated_at: new Date().toISOString()
    }, { onConflict: 'quote_number' });
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    console.error('Failed to save quotation to Supabase', e);
    return { ok: false, reason: e.message || 'error' };
  }
}

/* ---------------------------------------------------------
   SAVE / LOAD DRAFT
   --------------------------------------------------------- */
async function saveDraft() {
  const snapshot = JSON.parse(JSON.stringify(state));
  localStorage.setItem('ut_draft', JSON.stringify(snapshot));

  const drafts = parseInt(localStorage.getItem('ut_draft_count') || '0', 10) + 1;
  localStorage.setItem('ut_draft_count', String(drafts));
  localStorage.setItem('ut_last_saved_number', state.quoteNumber);

  saveQuotationLocally();
  const cloud = await saveQuotationToSupabase();

  updateStats();
  showToast(cloud.ok ? '✓ Quotation saved to the cloud' : '✓ Quotation saved on this device');
}

function tryAutoLoadDraft() {
  const raw = localStorage.getItem('ut_draft');
  if (!raw) return false;
  try {
    const draft = JSON.parse(raw);
    Object.assign(state, draft);
    itemSeq = state.items.reduce((max, it) => Math.max(max, parseInt(it.id.split('-')[1] || 0, 10)), 0);
    chargeSeq = state.charges.reduce((max, c) => Math.max(max, parseInt(c.id.split('-')[1] || 0, 10)), 0);

    applyStateToForm();
    renderItems();
    renderCharges();
    showToast('✓ Draft loaded successfully');
    return true;
  } catch (e) {
    console.error('Failed to load draft', e);
    return false;
  }
}

function applyStateToForm() {
  FIELD_MAP.forEach(([id, group, key]) => {
    const el = document.getElementById(id);
    if (el) el.value = state[group][key] || '';
  });
  document.getElementById('quoteDate').value = state.quoteDate || '';
  document.getElementById('quoteValidUntil').value = state.validUntil || '';
  document.getElementById('quoteCurrency').value = state.currency || 'INR';
  document.getElementById('projectName').value = state.projectName || '';
  document.getElementById('paymentTerms').value = state.paymentTerms || '';
  document.getElementById('deliveryTimeline').value = state.deliveryTimeline || '';
  document.getElementById('termsText').value = state.terms || '';
  document.getElementById('notesText').value = state.notes || '';
  document.getElementById('quoteNumber').value = state.quoteNumber || '';

  document.getElementById('companyLogoImg').src = state.companyLogo || 'assets/logo.png';
  document.getElementById('signatureImg').src = state.signatureImg || 'assets/signature.png';
  if (state.qrImg) {
    document.getElementById('qrPreview').innerHTML = `<img src="${state.qrImg}" alt="QR code">`;
  }
}

/* ---------------------------------------------------------
   NEW QUOTATION
   --------------------------------------------------------- */
function createNewQuotation() {
  const confirmed = window.confirm('Start a new quotation? Unsaved changes to the current one will be lost.');
  if (!confirmed) return;

  // Company info is a saved profile, not per-quotation data — keep it as-is.
  const keepCompany = JSON.parse(JSON.stringify(state.company));
  const keepSignatory = JSON.parse(JSON.stringify(state.signatory));
  const keepLogo = state.companyLogo;
  const keepSignatureImg = state.signatureImg;

  state.items = [];
  state.charges = [];
  state.client = {};
  state.qrImg = '';
  state.projectName = '';
  state.paymentTerms = document.getElementById('paymentTerms').defaultValue || '';
  state.deliveryTimeline = document.getElementById('deliveryTimeline').defaultValue || '';
  state.quoteNumber = generateQuotationNumber(true);
  setDefaultDates();

  document.getElementById('quotationForm').reset();

  state.company = keepCompany;
  state.signatory = keepSignatory;
  state.companyLogo = keepLogo;
  state.signatureImg = keepSignatureImg;

  applyStateToForm();
  document.getElementById('qrPreview').innerHTML = '<span class="upload-placeholder">QR</span>';
  renderItems();
  renderCharges();
  updatePreview();
  updateStats();

  showToast('✓ New quotation created');
}

/* ---------------------------------------------------------
   STATS
   --------------------------------------------------------- */
async function updateStats() {
  const localTotal = parseInt(localStorage.getItem('ut_total_count') || '0', 10);
  const drafts = parseInt(localStorage.getItem('ut_draft_count') || '0', 10);
  const last = localStorage.getItem('ut_last_saved_number') || '—';

  document.getElementById('statDrafts').textContent = drafts;
  document.getElementById('statLast').textContent = last;
  document.getElementById('statCurrent').textContent = state.quoteNumber || '—';
  document.getElementById('statTotal').textContent = localTotal;

  if (supabaseClient) {
    try {
      const { count, error } = await supabaseClient.from('quotations').select('id', { count: 'exact', head: true });
      if (!error && typeof count === 'number') {
        document.getElementById('statTotal').textContent = count;
      }
    } catch (e) {
      console.error('Failed to fetch quotation count from Supabase', e);
    }
  }
}

/* ---------------------------------------------------------
   PRINT
   --------------------------------------------------------- */
function printQuotation() {
  window.print();
}

/* ---------------------------------------------------------
   PDF EXPORT
   --------------------------------------------------------- */
async function generatePDF() {
  if (!validateForm()) {
    showToast('Please complete the required fields first.', true);
    return;
  }

  const btn = document.getElementById('btnDownloadPdf');
  const originalLabel = btn.innerHTML;
  btn.disabled = true;
  btn.style.opacity = '0.7';
  btn.innerHTML = 'Generating…';

  const sheet = document.getElementById('quotationSheet');
  const prevMaxHeight = sheet.style.maxHeight;
  const prevOverflow = sheet.style.overflowY;
  sheet.style.maxHeight = 'none';
  sheet.style.overflowY = 'visible';

  try {
    const canvas = await html2canvas(sheet, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#ffffff'
    });

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = 210;
    const pageHeight = 297;
    const margin = 10;
    const usableWidth = pageWidth - margin * 6;
    const usableHeight = pageHeight - margin * 4;
    const imgHeight = (canvas.height * usableWidth) / canvas.width;

    const imgData = canvas.toDataURL('image/png');
    let heightLeft = imgHeight;
    let position = margin;

    pdf.addImage(imgData, 'PNG', margin, position, usableWidth, imgHeight);
    heightLeft -= usableHeight;

    while (heightLeft > 0) {
      pdf.addPage();
      position = margin - (imgHeight - heightLeft);
      pdf.addImage(imgData, 'PNG', margin, position, usableWidth, imgHeight);
      heightLeft -= usableHeight;
    }

    const totalPages = pdf.internal.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      pdf.setPage(i);
      pdf.setFontSize(8);
      pdf.setTextColor(140);
      pdf.text('Unicorn Technology · ' + state.quoteNumber, margin, pageHeight - 6);
      pdf.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 6, { align: 'right' });
    }

    pdf.save(`Quotation-${state.quoteNumber}.pdf`);
    localStorage.setItem('ut_draft', JSON.stringify(state));
    localStorage.setItem('ut_last_saved_number', state.quoteNumber);
    saveQuotationLocally();
    saveQuotationToSupabase();
    showToast('✓ PDF generated successfully');
  } catch (err) {
    console.error(err);
    showToast('Something went wrong generating the PDF.', true);
  } finally {
    sheet.style.maxHeight = prevMaxHeight;
    sheet.style.overflowY = prevOverflow;
    btn.disabled = false;
    btn.style.opacity = '';
    btn.innerHTML = originalLabel;
  }
}

/* ---------------------------------------------------------
   IMAGE UPLOADS
   --------------------------------------------------------- */
function bindUploadHandlers() {
  document.getElementById('companyLogoUpload').addEventListener('change', (e) => {
    readFileAsDataUrl(e.target.files[0], (dataUrl) => {
      state.companyLogo = dataUrl;
      document.getElementById('companyLogoImg').src = dataUrl;
      updatePreview();
      queueCompanyProfileSave();
      showToast('✓ Logo uploaded');
    });
  });

  document.getElementById('signatureUpload').addEventListener('change', (e) => {
    readFileAsDataUrl(e.target.files[0], (dataUrl) => {
      state.signatureImg = dataUrl;
      document.getElementById('signatureImg').src = dataUrl;
      updatePreview();
      queueCompanyProfileSave();
      showToast('✓ Signature uploaded');
    });
  });

  document.getElementById('qrUpload').addEventListener('change', (e) => {
    readFileAsDataUrl(e.target.files[0], (dataUrl) => {
      state.qrImg = dataUrl;
      document.getElementById('qrPreview').innerHTML = `<img src="${dataUrl}" alt="QR code">`;
      updatePreview();
      showToast('✓ QR code uploaded');
    });
  });
}

function readFileAsDataUrl(file, callback) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showToast('Please upload an image file.', true);
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => callback(e.target.result);
  reader.readAsDataURL(file);
}

/* ---------------------------------------------------------
   TOASTS
   --------------------------------------------------------- */
function showToast(message, isError = false) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast' + (isError ? ' toast-error' : '');
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 2900);
}