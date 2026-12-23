/* Haram Journey ERP add-on: Umrah Package Quotation + Finalized Client Package.
   Maujooda app.js ko tabdeel nahi karta. */
(() => {
'use strict';
const CFG = window.HJ_CONFIG || {};
const BASE = (CFG.SUPABASE_URL || '').replace(/\/$/, '');
const REF = BASE ? new URL(BASE).hostname.split('.')[0] : '';
const HASH = { q: '#umrah-quotation', f: '#finalized-package', d: '#urdu-dictionary', p: '#customer-profit' };
const STATUS = { inquiry: 'Inquiry', quotation_sent: 'Quotation Sent', under_discussion: 'Under Discussion', finalized: 'Finalized / Confirmed', cancelled: 'Cancelled' };
const ROOMS = { sharing: 'Sharing', quad: 'Quad', triple: 'Triple', double: 'Double' };
const INCL = { visa: 'Umrah Visa', hotel: 'Hotel Rooms', ticket: 'Return Ticket', transport: 'Ground Transportation', ziyarat: 'Ziyarat', insurance: 'Travel Insurance' };
const TERMS = ['Prices are subject to availability and may change without prior notice.', 'Hotel accommodation is subject to confirmation.', 'Any additional services or changes will be charged separately.', 'Visa approval is subject to Saudi authorities.', 'Baggage allowance is subject to airline policy.', 'Quotation is valid for the mentioned date only.'].join('\n');

/* ---------- helpers ---------- */
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => Number(v) || 0;
const money = v => num(v) ? num(v).toLocaleString('en-US') : '—';
const M = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const date = s => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ''); return m ? `${m[3]}-${M[m[2] - 1]}-${m[1]}` : ''; };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
const get = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
const set = (o, p, v) => { const k = p.split('.'), last = k.pop(); k.reduce((a, x) => (a[x] ??= {}), o)[last] = v; };
const nights = r => num(r.mak1) + num(r.med) + num(r.mak2);
const place = (city, code) => [city, code && `(${code.toUpperCase()})`].filter(Boolean).join(' ');

/* ---------- database (ERP ka hi login) ---------- */
function session() {
  try { return JSON.parse(localStorage.getItem(`sb-${REF}-auth-token`)); } catch { return null; }
}
async function api(path, method = 'GET', body) {
  const s = session();
  if (!s?.access_token) throw new Error('Pehle ERP mein sign in karein.');
  const r = await fetch(`${BASE}/rest/v1/${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    if (/PGRST205|42P01/.test(j?.code)) throw new Error('Database tables abhi nahi bane. Supabase SQL Editor mein umrah-setup.sql run karein.');
    throw new Error(j?.message || `Request failed (${r.status})`);
  }
  if (method !== 'GET' && Array.isArray(j) && !j.length) throw new Error('Save nahi hua: aap ke role ko is kaam ki permission nahi.');
  return j;
}

/* ---------- state ---------- */
const S = { pf: null, pcust: '', pq: '', view: null, mode: 'list', quotes: [], clients: [], customers: [], bookings: [], q: null, c: null, doc: null, company: {}, perms: {}, msg: '', err: '', dirty: false, search: '', busy: false };
const can = a => !!S.perms[a];

async function loadBase() {
  const uid = session()?.user?.id;
  const [prof] = await api(`profiles?select=role,is_active&id=eq.${uid}`);
  const [perm] = prof ? await api(`role_perms?select=*&role=eq.${encodeURIComponent(prof.role)}&module=eq.bookings`) : [];
  const all = prof?.role === 'super_admin';
  S.perms = Object.fromEntries(['view', 'create', 'edit', 'delete'].map(a => [a, !!prof?.is_active && (all || !!perm?.['can_' + a])]));
  const rows = await api('settings?select=key,value&key=in.(company,invoice)').catch(() => []);
  const v = k => rows.find(r => r.key === k)?.value || {};
  const inv = v('invoice'), co = v('company');
  const phones = co.phones || inv.phones;
  S.company = {
    name: co.companyName || co.name || inv.companyName || 'Haram Journey Travels & Tourism',
    address: co.address || inv.address || 'Plaza No. 8, First Floor, Abpara Society (Near DHA EME Society), Main Canal Road, Lahore, Pakistan',
    phones: Array.isArray(phones) ? phones.join(' | ') : phones || '0304 4409168 | 0312 9661236',
    email: co.email || inv.email || 'haramjourneytravelsandtourism@gmail.com',
  };
}
async function load() {
  await loadBase();
  if (S.view === 'd') { await dictLoad(true); return; }
  if (S.view === 'p') { await loadProfit(); return; }
  S.quotes = await api('hj_quotations?select=*&deleted_at=is.null&order=package_id.desc');
  if (S.view === 'f') {
    [S.clients, S.customers, S.bookings] = await Promise.all([
      api('hj_client_packages?select=*&deleted_at=is.null&order=created_at.desc'),
      api('customers?select=id,customer_no,full_name,phone,passport_no&deleted_at=is.null&order=full_name'),
      api('bookings?select=id,booking_ref,customer_id,service_type,status&deleted_at=is.null&order=created_at.desc&limit=1000'),
    ]);
  }
}

/* ---------- blank records (koi demo data nahi) ---------- */
const blankHotel = () => ({ name: '', similar: true, stars: 3, location: '', distance: '', shuttle: '' });
const blankRow = n => ({ pkg: n, mak1: '', med: '', mak2: '', mk: blankHotel(), md: blankHotel(), sharing: '', quad: '', triple: '', double: '' });
const blankFlight = () => ({ no: '', cls: 'Economy', fromCity: '', fromCode: '', toCity: '', toCode: '', date: '', dep: '', arr: '', baggage: '' });
const contactText = () => [S.company.phones, S.company.email, S.company.address].filter(Boolean).join('\n');
const blankQuote = () => ({ status: 'draft', data: {
  title: 'Premium Umrah Package', tagline: 'Enjoy Comfortable 3 Star and 4 Star Hotels in Makkah and Madinah',
  validFrom: today(), validTill: '', contact: contactText(), rows: [blankRow(1)],
  airline: '', airlineLogo: '', departDate: '', returnDate: '', flights: [blankFlight(), blankFlight()],
  transport: { type: 'Shared', vehicle: '', route: '', desc: 'Complete shared transportation is included in the package.' },
  incl: { visa: true, hotel: true, ticket: true, transport: true, ziyarat: false, insurance: false },
  child: '', infant: '', rules: '', terms: TERMS,
} });

/* ---------- documents ---------- */
const stars = n => n === 'Economy' ? 'Economy' : '★'.repeat(Math.min(7, Math.max(0, num(n))));
const hotelCell = h => `<div class="hn">${esc(h.name)} ${h.similar && h.name ? '<span class="sim">or Similar</span>' : ''}</div><div class="st">${stars(h.stars)}</div>${h.location ? `<div class="loc">⦿ ${esc(h.location)}</div>` : ''}<div><span class="dst">${esc(h.distance)}</span> <span class="sh">${esc(h.shuttle)}</span></div>`;
const head = '<div class="hj-head"><img src="/logo.png" alt="Haram Journey Travels &amp; Tourism"></div>';

function quoteBlocks(q) {
  const d = q.data;
  const night = r => `<div class="nts">${[['Mak', r.mak1], ['Med', r.med], ['Mak', r.mak2]].filter(x => num(x[1])).map(x => `<div>${x[0]}<br>${num(x[1])}</div>`).join('')}</div>`;
  const out = [head, `<div class="hj-title"><b>${esc(d.title)}</b><em>${esc(d.tagline)}</em><span>• All package prices are in <strong>PKR</strong> — Per Person •</span></div>`,
    `<table class="pk"><colgroup>${[42, 118, 46, 204, 214, 70, 70, 70, 70].map(w => `<col style="width:${w}px">`).join('')}</colgroup><thead><tr>${['PKG', 'Nights', 'Total', 'Hotel in Makkah', 'Hotel in Madinah', 'Sharing', 'Quad', 'Triple', 'Double'].map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r => `<tr><td class="pkg">${esc(r.pkg)}</td><td>${night(r)}</td><td><b>${nights(r)}</b></td><td>${hotelCell(r.mk)}</td><td>${hotelCell(r.md)}</td>${Object.keys(ROOMS).map(k => `<td>${money(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`];
  const fl = d.flights.filter(f => f.no || f.fromCity || f.toCity);
  if (fl.length || d.airline) {
    const air = `<td class="air" rowspan="${Math.max(1, fl.length) + 1}">${d.airlineLogo ? `<img src="${esc(d.airlineLogo)}" alt="">` : ''}${esc(d.airline)}</td>`;
    const when = [d.departDate && `Departure: ${date(d.departDate)}`, d.returnDate && `Return: ${date(d.returnDate)}`].filter(Boolean).join('   •   ');
    out.push('<div class="hj-pill">Flights</div>', `<div><table><colgroup><col style="width:246px"><col style="width:110px"><col style="width:150px"><col><col></colgroup><tbody><tr>${air}<th>Flight</th><th>Class</th><th>From</th><th>To</th></tr>${fl.map(f => `<tr><td>${esc(f.no)}</td><td>${esc(f.cls)}${f.baggage ? `<span class="sub">Baggage: ${esc(f.baggage)}</span>` : ''}</td><td>${esc(place(f.fromCity, f.fromCode))}<span class="sub">${esc([date(f.date), f.dep].filter(Boolean).join(' · '))}</span></td><td>${esc(place(f.toCity, f.toCode))}<span class="sub">${f.arr ? 'Arrival ' + esc(f.arr) : ''}</span></td></tr>`).join('')}</tbody></table><div class="note">${when ? `<b>${when}</b><br>` : ''}ⓘ Confirmed return ticket included in the package.</div></div>`);
  }
  const t = d.transport;
  out.push('<div class="hj-pill">Transport</div>', `<table><colgroup><col style="width:240px"><col></colgroup><tbody><tr><td><b>${esc(t.type)} Transport</b>${t.vehicle ? `<span class="sub">${esc(t.vehicle)}</span>` : ''}</td><td>${esc(t.desc)}${t.route ? `<span class="sub">Route: ${esc(t.route)}</span>` : ''}</td></tr></tbody></table>`);
  const inc = Object.entries(INCL).filter(([k]) => d.incl[k]);
  if (inc.length) out.push(`<div class="inc">${inc.map(([, v]) => `<span><i class="tick"></i>${v}</span>`).join('')}</div>`);
  const list = (h, items) => items.length ? `<h4>${h}</h4><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  out.push(`<div class="cols"><div>${list('Children &amp; infants policy:', [d.child, d.infant].filter(Boolean))}${list('Package rules:', lines(d.rules))}${list('Standard terms &amp; conditions:', lines(d.terms))}</div><div><div class="info"><div><span>Package ID</span><span>${esc(q.package_id || 'Save par banega')}</span></div><div><span>Valid From</span><b>${date(d.validFrom)}</b></div><div><span>Valid Till</span><b>${date(d.validTill)}</b></div></div><div class="book"><b>For booking &amp; more information</b>${esc(d.contact)}</div></div></div>`);
  return out;
}

const kv = rows => `<table><tbody>${rows.map(([k, v]) => `<tr><td class="k">${k}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;
function finalBlocks(f) {
  const sec = (h, body) => `<div><h3>${h}</h3>${body}</div>`;
  return [head, `<div class="fd-co"><b>HARAM JOURNEY TRAVELS &amp; TOURISM</b><span>Your Journey, Our Responsibility</span></div>`, '<div class="fd-h1">UMRAH PACKAGE QUOTATION</div>',
    kv([['Quotation No', f.no], ['Date', date(f.date)], ['Customer Name', f.customer], ['Number of Passengers', f.pax]]),
    f.names ? sec('PASSENGERS', `<div>${lines(f.names).map((x, i) => `${i + 1}. ${esc(x)}`).join('<br>')}</div>`) : '',
    sec('PACKAGE DETAILS', kv([['Package Duration', f.duration]])),
    sec('MAKKAH ACCOMMODATION', kv([['Hotel Name', f.mkHotel], ['Duration', f.mkNights + ' Nights'], ['Room Type', f.room]])),
    sec('MADINAH ACCOMMODATION', kv([['Hotel Name', f.mdHotel], ['Duration', f.mdNights + ' Nights'], ['Room Type', f.room]])),
    sec('FLIGHT DETAILS', kv([['Airline', f.airline], ['Departure', f.departure], ['Return', f.ret], ['Baggage Allowance', f.baggage]])),
    f.transport ? sec('TRANSPORT', `<div>${esc(f.transport)}</div>`) : '',
    sec('PACKAGE INCLUDES', `<ul>${lines(f.includes).map(x => `<li>${esc(x)}</li>`).join('')}</ul>`),
    sec('PACKAGE PRICE', kv([['Total Package Price Per Person', 'PKR ' + money(f.perPerson)], ['Total Amount', 'PKR ' + money(f.total)]])),
    sec('TERMS &amp; CONDITIONS', `<ol>${lines(f.terms).map(x => `<li>${esc(x)}</li>`).join('')}</ol>`)];
}

/* Blocks ko A4 pages mein baantta hai; lambi table rows ke hisaab se toot-ti hai */
function paginate(blocks, host, isFinal) {
  const pages = [];
  let body;
  const newPage = () => {
    const p = document.createElement('div');
    p.className = 'hj-page' + (isFinal ? ' fd' : '');
    p.innerHTML = '<div class="hj-body"></div>';
    host.appendChild(p); pages.push(p); body = p.firstChild;
  };
  const over = () => body.scrollHeight > body.clientHeight + 1;
  newPage();
  for (const html of blocks.filter(Boolean)) {
    const t = document.createElement('template'); t.innerHTML = html;
    let el = t.content.firstElementChild;
    body.appendChild(el);
    if (!over()) continue;
    if (el.matches('table.pk')) {
      let tbody = el.tBodies[0];
      const rows = [...tbody.rows]; rows.forEach(r => r.remove());
      for (const r of rows) {
        tbody.appendChild(r);
        if (over() && (tbody.rows.length > 1 || body.children.length > 1)) {
          r.remove();
          const clone = el.cloneNode(true); clone.tBodies[0].innerHTML = '';
          if (!tbody.rows.length) el.remove();
          newPage(); el = clone; tbody = el.tBodies[0]; body.appendChild(el); tbody.appendChild(r);
        }
      }
      continue;
    }
    if (body.children.length > 1) {
      const prev = el.previousElementSibling;
      el.remove();
      const pill = prev?.classList.contains('hj-pill') ? prev : null;
      pill?.remove(); newPage(); if (pill) body.appendChild(pill); body.appendChild(el);
    }
  }
  if (isFinal) {
    const co = S.company;
    pages.forEach(p => p.insertAdjacentHTML('beforeend', `<div class="fd-foot">${esc([co.name, co.phones, co.email].filter(Boolean).join('  |  '))}<br>${esc(co.address)}</div>`));
  }
  if (pages.length > 1) pages.forEach((p, i) => p.insertAdjacentHTML('beforeend', `<div class="hj-pno">Page ${i + 1} of ${pages.length}</div>`));
  return pages;
}

/* ---------- preview / PDF / print ---------- */
const current = () => S.view === 'q'
  ? { blocks: quoteBlocks(S.q), final: false, name: `Umrah-Quotation-${S.q.package_id || 'draft'}` }
  : { blocks: finalBlocks(S.doc), final: true, name: `Umrah-Confirmation-${S.doc.no}` };

async function buildPages(host) {
  const c = current();
  await document.fonts.ready;
  const logo = new Image(); logo.src = '/logo.png'; await logo.decode().catch(() => {});
  const pages = paginate(c.blocks, host, c.final);
  await Promise.all([...host.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  return { pages, name: c.name };
}
const script = src => new Promise((ok, no) => {
  if (document.querySelector(`script[src="${src}"]`)?.dataset.ok) return ok();
  const s = document.createElement('script'); s.src = src;
  s.onload = () => { s.dataset.ok = 1; ok(); }; s.onerror = () => { s.remove(); no(new Error('PDF library load nahi hui.')); };
  document.head.appendChild(s);
});
async function withOff(fn) {
  const off = document.createElement('div'); off.id = 'hj-off'; document.body.appendChild(off);
  try { return await fn(off); } finally { off.remove(); }
}
async function pdf() {
  await script('/html2canvas-pro.min.js'); await script('/jspdf.umd.min.js');
  await withOff(async off => {
    const { pages, name } = await buildPages(off);
    const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    for (const [i, p] of pages.entries()) {
      const cv = await window.html2canvas(p, { scale: 2, backgroundColor: '#fff', windowWidth: 1200 });
      if (i) doc.addPage();
      doc.addImage(cv.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, 210, 297);
    }
    doc.save(name + '.pdf');
  });
}
async function print() {
  document.getElementById('hj-print')?.remove();
  const host = document.createElement('div'); host.id = 'hj-print'; document.body.appendChild(host);
  host.style.cssText = 'display:block;position:fixed;left:-20000px;top:0';
  await buildPages(host);
  host.style.cssText = '';
  const style = document.createElement('style'); style.textContent = '@page{size:A4 portrait;margin:0}'; document.head.appendChild(style);
  document.body.classList.add('hj-printing');
  const done = () => { document.body.classList.remove('hj-printing'); host.remove(); style.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
async function preview() {
  document.getElementById('hj-preview')?.remove();
  const o = document.createElement('div'); o.id = 'hj-preview';
  o.innerHTML = '<div class="hj-bar"><button class="btn btn-gold" data-a="pdf">Download PDF</button><button class="btn hj-ghost" data-a="print">Print</button><button class="btn btn-dark" data-a="close">Close</button></div><div class="hj-pages"></div>';
  document.body.appendChild(o);
  o.addEventListener('click', onClick);
  const host = o.querySelector('.hj-pages');
  const { pages } = await buildPages(host);
  const z = Math.min(1, (o.clientWidth - 24) / 1000);
  pages.forEach(p => (p.style.zoom = z));
}

/* ---------- forms ---------- */
const field = (path, label, v, type = 'text', extra = '') => `<label>${label}<input class="input" type="${type}" data-p="${path}" value="${esc(v)}" ${extra}></label>`;
const area = (path, label, v, extra = '') => `<label class="hj-wide">${label}<textarea class="input" rows="4" data-p="${path}" ${extra}>${esc(v)}</textarea></label>`;
const select = (path, label, v, opts, extra = '') => `<label>${label}<select class="input" data-p="${path}" ${extra}>${opts.map(([k, t]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
const btn = (a, label, cls = 'hj-ghost', extra = '') => `<button type="button" class="btn ${cls}" data-a="${a}" ${extra}>${label}</button>`;
const card = (h, body) => `<div class="hj-card"><h2>${h}</h2>${body}</div>`;

function quoteList() {
  const k = S.search.toLowerCase();
  const rows = S.quotes.filter(q => !k || (q.package_id + ' ' + JSON.stringify([q.data.title, q.data.airline, q.data.rows])).toLowerCase().includes(k));
  return `<div class="hj-bar"><h1>Umrah Package Quotation</h1>${can('create') ? btn('new', 'Create New Quotation', 'btn-gold') : ''}</div>
  <div class="hj-card"><input class="input" placeholder="Search" data-search value="${esc(S.search)}"><table><thead><tr>${['Package ID', 'Title / Hotels', 'Valid', 'Status', ''].map(x => `<th class="th">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(q => `<tr><td class="td"><b>${q.package_id}</b></td><td class="td">${esc(q.data.title)}<br><small>${esc(q.data.rows.map(r => `${r.mk.name} / ${r.md.name}`).join(', '))}</small></td><td class="td">${date(q.data.validFrom)}<br>${date(q.data.validTill)}</td><td class="td">${q.status === 'draft' ? 'Draft' : 'Saved'}</td><td class="td"><div class="hj-btns">${btn('open', 'Edit Quotation', 'hj-ghost', `data-id="${q.id}"`)}${btn('view', 'Preview', 'hj-ghost', `data-id="${q.id}"`)}${can('create') ? btn('dup', 'Duplicate', 'hj-ghost', `data-id="${q.id}"`) : ''}${can('delete') ? btn('del', 'Delete', 'hj-danger', `data-id="${q.id}"`) : ''}</div></td></tr>`).join('') || '<tr><td class="td" colspan="5">Abhi koi quotation nahi.</td></tr>'}</tbody></table></div>`;
}
function quoteForm() {
  const d = S.q.data, w = S.q.id ? can('edit') : can('create');
  const hotel = (i, k, h, city, landmark) => `<h3>${city} hotel</h3><div class="hj-grid">${field(`rows.${i}.${k}.name`, 'Hotel name', h.name)}${select(`rows.${i}.${k}.stars`, 'Star rating', h.stars, [['Economy', 'Economy'], ...[1, 2, 3, 4, 5].map(n => [n, n + ' Star'])])}${field(`rows.${i}.${k}.location`, 'Location', h.location)}${field(`rows.${i}.${k}.distance`, `Distance from ${landmark}`, h.distance, 'text', 'placeholder="e.g. 450M"')}${field(`rows.${i}.${k}.shuttle`, 'Shuttle service info', h.shuttle)}<label><input type="checkbox" data-p="rows.${i}.${k}.similar" ${h.similar ? 'checked' : ''}> "or Similar" dikhayein</label></div>`;
  return `<div class="hj-bar"><h1>${S.q.id ? 'Quotation — Package ' + S.q.package_id : 'New Quotation'}</h1><div class="hj-btns">${btn('back', 'Back to list')}${btn('preview', 'Preview Quotation')}${btn('pdf', 'Download PDF')}${btn('print', 'Print Quotation')}${w ? btn('draft', 'Save as Draft') + btn('save', 'Save Quotation', 'btn-gold') : ''}</div></div>
  ${card('Header & package information', `<div class="hj-grid">${field('title', 'Title', d.title)}<label class="hj-wide">Sub-heading<input class="input" data-p="tagline" value="${esc(d.tagline)}"></label>${field('validFrom', 'Valid From', d.validFrom, 'date')}${field('validTill', 'Valid Till', d.validTill, 'date')}${area('contact', 'Booking contact information', d.contact)}</div>`)}
  ${card('Packages', d.rows.map((r, i) => `<div class="hj-row"><div class="hj-grid">${field(`rows.${i}.pkg`, 'Package number', r.pkg)}${field(`rows.${i}.mak1`, 'Makkah nights (pehle)', r.mak1, 'number', 'min="0"')}${field(`rows.${i}.med`, 'Madinah nights', r.med, 'number', 'min="0"')}${field(`rows.${i}.mak2`, 'Makkah nights (baad, optional)', r.mak2, 'number', 'min="0"')}<label>Total nights<input class="input" data-total="${i}" value="${nights(r)}" readonly></label></div>${hotel(i, 'mk', r.mk, 'Makkah', 'Haram')}${hotel(i, 'md', r.md, 'Madinah', 'Masjid Nabawi')}<h3>Price per person (PKR)</h3><div class="hj-grid">${Object.entries(ROOMS).map(([k, t]) => field(`rows.${i}.${k}`, t, r[k], 'number', 'min="0"')).join('')}</div><div class="hj-btns" style="margin-top:10px">${btn('rowcopy', 'Copy row', 'hj-ghost', `data-i="${i}"`)}${d.rows.length > 1 ? btn('rowdel', 'Delete row', 'hj-danger', `data-i="${i}"`) : ''}</div></div>`).join('') + btn('rowadd', '+ Add package row', 'btn-dark'))}
  ${card('Flights', `<div class="hj-grid">${field('airline', 'Airline name', d.airline)}<label>Airline logo<input class="input" type="file" accept="image/png,image/jpeg,image/webp" data-logo></label>${d.airlineLogo ? `<div><img src="${esc(d.airlineLogo)}" style="max-height:44px">${btn('logodel', 'Remove logo', 'hj-danger')}</div>` : ''}${field('departDate', 'Departure date', d.departDate, 'date')}${field('returnDate', 'Return date', d.returnDate, 'date')}</div>` + d.flights.map((f, i) => `<div class="hj-row"><div class="hj-grid">${field(`flights.${i}.no`, 'Flight number', f.no)}${field(`flights.${i}.cls`, 'Class', f.cls)}${field(`flights.${i}.fromCity`, 'Departure city', f.fromCity)}${field(`flights.${i}.fromCode`, 'Airport code', f.fromCode, 'text', 'maxlength="3"')}${field(`flights.${i}.toCity`, 'Arrival city', f.toCity)}${field(`flights.${i}.toCode`, 'Airport code', f.toCode, 'text', 'maxlength="3"')}${field(`flights.${i}.date`, 'Flight date', f.date, 'date')}${field(`flights.${i}.dep`, 'Departure time', f.dep, 'time')}${field(`flights.${i}.arr`, 'Arrival time', f.arr, 'time')}${field(`flights.${i}.baggage`, 'Baggage allowance', f.baggage)}<div>${btn('fldel', 'Delete sector', 'hj-danger', `data-i="${i}"`)}</div></div></div>`).join('') + btn('fladd', '+ Add flight sector', 'btn-dark'))}
  ${card('Transport', `<div class="hj-grid">${select('transport.type', 'Transport type', d.transport.type, [['Shared', 'Shared'], ['Private', 'Private']])}${field('transport.vehicle', 'Vehicle type', d.transport.vehicle)}${field('transport.route', 'Route', d.transport.route)}${area('transport.desc', 'Description', d.transport.desc)}</div>`)}
  ${card('Inclusions', `<div class="hj-grid">${Object.entries(INCL).map(([k, t]) => `<label><input type="checkbox" data-p="incl.${k}" ${d.incl[k] ? 'checked' : ''}> ${t}</label>`).join('')}</div>`)}
  ${card('Policies', `<div class="hj-grid">${field('child', 'Child price policy', d.child)}${field('infant', 'Infant price policy', d.infant)}${area('rules', 'Package rules & notes (har line alag point)', d.rules)}${area('terms', 'Standard terms & conditions (har line alag point)', d.terms)}</div>`)}`;
}

function validateQuote(full) {
  const d = S.q.data, e = [];
  if (d.validFrom && d.validTill && d.validTill < d.validFrom) e.push('"Valid Till" tareekh "Valid From" se pehle nahi ho sakti.');
  if (d.departDate && d.returnDate && d.returnDate < d.departDate) e.push('Return date departure se pehle nahi ho sakti.');
  d.rows.forEach((r, i) => {
    if ([r.mak1, r.med, r.mak2, ...Object.keys(ROOMS).map(k => r[k])].some(v => num(v) < 0)) e.push(`Row ${i + 1}: manfi (negative) number allowed nahi.`);
    if (!full) return;
    if (!r.mk.name.trim() || !r.md.name.trim()) e.push(`Row ${i + 1}: Makkah aur Madinah hotel ka naam likhein.`);
    if (!nights(r)) e.push(`Row ${i + 1}: nights likhein.`);
    if (!Object.keys(ROOMS).some(k => num(r[k]) > 0)) e.push(`Row ${i + 1}: kam az kam ek price likhein.`);
  });
  if (full && (!d.validFrom || !d.validTill)) e.push('Valid From aur Valid Till dono likhein.');
  if (e.length) throw new Error(e.join(' '));
}
async function saveQuote(status) {
  validateQuote(status === 'saved');
  const body = { status, data: S.q.data };
  const [row] = S.q.id ? await api(`hj_quotations?id=eq.${S.q.id}`, 'PATCH', body) : await api('hj_quotations', 'POST', body);
  S.q = row; S.dirty = false; S.msg = `Package ${row.package_id} ${status === 'draft' ? 'draft mein ' : ''}save ho gaya.`;
}

/* ---------- finalized client packages ---------- */
const cust = id => S.customers.find(c => String(c.id) === String(id));
const quoteOf = id => S.quotes.find(q => q.id === id);
const blankClient = () => ({ status: 'inquiry', customer_id: '', quotation_id: '', booking_id: '', data: { row: 0, room: 'sharing', passengers: [{ name: '', passport: '', type: 'Adult' }], price: '', childPrice: '', infantPrice: '', total: '' } });
const paxCount = (d, t) => d.passengers.filter(p => p.type === t).length;
const autoTotal = d => paxCount(d, 'Adult') * num(d.price) + paxCount(d, 'Child') * num(d.childPrice) + paxCount(d, 'Infant') * num(d.infantPrice);

/* Sab maloomat customer, passengers aur quotation se khud aati hain */
function autoDoc() {
  const c = S.c, d = c.data, q = quoteOf(c.quotation_id);
  if (!q) throw new Error('Is record ki quotation delete ho chuki hai. Nayi quotation select karein.');
  const x = q.data, r = x.rows[d.row] || x.rows[0], fl = x.flights.filter(f => f.fromCity || f.toCity || f.no);
  const leg = (f, dt) => f ? [f.no, `${place(f.fromCity, f.fromCode)} to ${place(f.toCity, f.toCode)}`, date(f.date || dt), f.dep && 'Dep ' + f.dep, f.arr && 'Arr ' + f.arr].filter(Boolean).join(' | ') : date(dt);
  const mk = num(r.mak1) + num(r.mak2), t = x.transport;
  const inc = [['visa', 'Umrah Visa'], ['ticket', 'Return Air Tickets'], ['hotel', 'Hotel Accommodation'], ['transport', 'Ground Transportation'], ['ziyarat', 'Ziyarat in Makkah & Madinah'], ['insurance', 'Travel Insurance']].filter(([k]) => x.incl[k]).map(v => v[1]);
  return {
    no: c.quotation_no, date: today(), customer: cust(c.customer_id)?.full_name || '', pax: d.passengers.length,
    names: d.passengers.filter(p => p.name).map(p => [p.name, p.passport && `Passport ${p.passport}`, p.type !== 'Adult' && p.type].filter(Boolean).join(' — ')).join('\n'),
    duration: `${nights(r) + 1} Days / ${nights(r)} Nights`,
    mkHotel: r.mk.name, mkNights: mk, mdHotel: r.md.name, mdNights: num(r.med), room: ROOMS[d.room],
    airline: x.airline, departure: leg(fl[0], x.departDate), ret: leg(fl.length > 1 ? fl[fl.length - 1] : null, x.returnDate),
    baggage: fl[0]?.baggage || 'As per airline policy.',
    transport: x.incl.transport ? [`${t.type} Transport`, t.vehicle, t.route].filter(Boolean).join(' — ') : '',
    includes: inc.join('\n'), perPerson: d.price, total: d.total || autoTotal(d), terms: x.terms,
  };
}

function clientList() {
  const k = S.search.toLowerCase();
  const rows = S.clients.filter(c => !k || `${c.quotation_no} ${cust(c.customer_id)?.full_name} ${STATUS[c.status]}`.toLowerCase().includes(k));
  return `<div class="hj-bar"><h1>Finalized Client Package</h1>${can('create') ? btn('cnew', 'Add Client Booking', 'btn-gold') : ''}</div>
  <div class="hj-card"><input class="input" placeholder="Search" data-search value="${esc(S.search)}"><table><thead><tr>${['Quotation No', 'Customer', 'Booking status', 'Final document', ''].map(x => `<th class="th">${x}</th>`).join('')}</tr></thead><tbody>${rows.map(c => `<tr><td class="td"><b>${esc(c.quotation_no)}</b></td><td class="td">${esc(cust(c.customer_id)?.full_name || '(archived customer)')}</td><td class="td">${STATUS[c.status]}</td><td class="td">${c.status !== 'finalized' ? '—' : c.final_doc ? 'Saved' : 'Available'}</td><td class="td"><div class="hj-btns">${btn('copen', 'Open', 'hj-ghost', `data-id="${c.id}"`)}${c.status === 'finalized' && c.final_doc ? btn('creopen', 'Reopen Saved Document', 'btn-gold', `data-id="${c.id}"`) : ''}${can('delete') ? btn('cdel', 'Delete', 'hj-danger', `data-id="${c.id}"`) : ''}</div></td></tr>`).join('') || '<tr><td class="td" colspan="5">Abhi koi client booking nahi.</td></tr>'}</tbody></table></div>`;
}
function clientForm() {
  const c = S.c, d = c.data, w = c.id ? can('edit') : can('create');
  const q = quoteOf(c.quotation_id);
  const books = S.bookings.filter(b => String(b.customer_id) === String(c.customer_id));
  const fin = c.status === 'finalized' && c.id && !S.dirty;
  return `<div class="hj-bar"><h1>${c.id ? esc(c.quotation_no) : 'New client booking'}</h1><div class="hj-btns">${btn('back', 'Back to list')}${w ? btn('csave', 'Save Client Booking', 'btn-gold') : ''}</div></div>
  ${card('Customer & quotation', `<div class="hj-grid">${select('customer_id', 'Customer (ERP record)', c.customer_id, [['', 'Select customer'], ...S.customers.map(x => [x.id, `${x.full_name}${x.phone ? ' — ' + x.phone : ''}`])], 'data-r')}${select('quotation_id', 'Umrah quotation', c.quotation_id, [['', 'Select quotation'], ...S.quotes.filter(x => x.status === 'saved' || x.id === c.quotation_id).map(x => [x.id, `Package ID ${x.package_id} — ${x.data.title}`])], 'data-r')}${q ? select('data.row', 'Package (hotels)', d.row, q.data.rows.map((r, i) => [i, `PKG ${r.pkg}: ${r.mk.name} / ${r.md.name} (${nights(r)} nights)`]), 'data-r') : ''}${select('data.room', 'Room type', d.room, Object.entries(ROOMS), 'data-r')}${select('status', 'Booking status', c.status, Object.entries(STATUS), 'data-r')}${select('booking_id', 'ERP booking record', c.booking_id || '', [['', 'Not linked'], ...books.map(b => [b.id, `${b.booking_ref} (${b.service_type}, ${b.status})`])], 'data-r')}</div>`)}
  ${card('Passengers', d.passengers.map((p, i) => `<div class="hj-row"><div class="hj-grid">${field(`data.passengers.${i}.name`, `Passenger ${i + 1} name`, p.name)}${field(`data.passengers.${i}.passport`, 'Passport number', p.passport)}${select(`data.passengers.${i}.type`, 'Type', p.type, [['Adult', 'Adult'], ['Child', 'Child'], ['Infant', 'Infant']], 'data-r')}<div>${d.passengers.length > 1 ? btn('pdel', 'Remove', 'hj-danger', `data-i="${i}"`) : ''}</div></div></div>`).join('') + btn('padd', '+ Add passenger', 'btn-dark'))}
  ${card('Confirmed price (PKR)', `<div class="hj-grid">${field('data.price', 'Per person (adult)', d.price, 'number', 'min="0" data-r')}${paxCount(d, 'Child') ? field('data.childPrice', 'Per child', d.childPrice, 'number', 'min="0" data-r') : ''}${paxCount(d, 'Infant') ? field('data.infantPrice', 'Per infant', d.infantPrice, 'number', 'min="0" data-r') : ''}${field('data.total', 'Total amount (khali = auto)', d.total, 'number', `min="0" placeholder="${autoTotal(d)}" data-r`)}</div>`)}
  ${card('Final Umrah Package Confirmation', c.status !== 'finalized' ? '<p>Yeh document sirf tab milega jab booking status <b>Finalized / Confirmed</b> ho.</p>' : !fin ? '<p>Pehle <b>Save Client Booking</b> dabayein.</p>' : `<div class="hj-btns">${btn('fedit', c.final_doc ? 'Edit Document' : 'Prepare & Edit Document', 'btn-gold')}${btn('fpreview', 'Preview Final Document')}${c.final_doc ? btn('fpdf', 'Download PDF') + btn('fprint', 'Print') : ''}</div>${c.final_doc ? '<p>Saved copy is booking record mein mehfooz hai.</p>' : ''}`)}`;
}
const DOC_FIELDS = [['no', 'Quotation No', 'ro'], ['date', 'Date', 'date'], ['customer', 'Customer name'], ['pax', 'Number of passengers', 'number'], ['duration', 'Package duration'], ['mkHotel', 'Makkah hotel'], ['mkNights', 'Makkah nights', 'number'], ['mdHotel', 'Madinah hotel'], ['mdNights', 'Madinah nights', 'number'], ['room', 'Room type'], ['airline', 'Airline'], ['departure', 'Departure'], ['ret', 'Return'], ['baggage', 'Baggage allowance'], ['transport', 'Transport'], ['perPerson', 'Price per person', 'number'], ['total', 'Total amount', 'number']];
function docForm() {
  const f = S.doc;
  return `<div class="hj-bar"><h1>Final document — ${esc(f.no)}</h1><div class="hj-btns">${btn('dback', 'Back')}${btn('refill', 'Refill from records')}${btn('preview', 'Preview Final Document')}${btn('pdf', 'Download PDF')}${btn('print', 'Print')}${can('edit') ? btn('fsave', 'Save Final Document', 'btn-gold') : ''}</div></div>
  ${card('Edit Document', `<div class="hj-grid">${DOC_FIELDS.map(([k, l, t]) => field(k, l, f[k], t === 'ro' ? 'text' : t || 'text', t === 'ro' ? 'readonly' : '')).join('')}${area('names', 'Passengers (har line ek)', f.names)}${area('includes', 'Package includes', f.includes)}${area('terms', 'Terms & conditions', f.terms)}</div>`)}`;
}

async function saveClient() {
  const c = S.c, d = c.data;
  if (!c.customer_id) throw new Error('Customer select karein.');
  if (!c.quotation_id) throw new Error('Quotation select karein.');
  if ([d.price, d.childPrice, d.infantPrice, d.total].some(v => num(v) < 0)) throw new Error('Price manfi nahi ho sakti.');
  if (c.status === 'finalized') {
    if (d.passengers.some(p => !p.name.trim())) throw new Error('Finalize karne ke liye har passenger ka naam likhein.');
    if (!(num(d.price) > 0)) throw new Error('Finalize karne ke liye confirmed price likhein.');
  }
  const body = { customer_id: c.customer_id, quotation_id: c.quotation_id, booking_id: c.booking_id || null, status: c.status, data: d };
  const [row] = c.id ? await api(`hj_client_packages?id=eq.${c.id}`, 'PATCH', body) : await api('hj_client_packages', 'POST', body);
  S.c = row; S.dirty = false; S.msg = `${row.quotation_no} save ho gaya.`;
  await load();
}

/* ---------- render + events ---------- */
const root = () => document.getElementById('hj-app');
function render(keepScroll = true) {
  const el = root(); if (!el) return;
  const y = el.scrollTop;
  const body = S.view === 'p' ? profitPage() : S.view === 'd' ? dictPage() : S.view === 'q' ? (S.mode === 'edit' ? quoteForm() : quoteList()) : S.mode === 'doc' ? docForm() : S.mode === 'edit' ? clientForm() : clientList();
  el.innerHTML = `<div role="status">${S.err ? `<div class="hj-msg hj-err">${esc(S.err)}</div>` : ''}${S.msg ? `<div class="hj-msg hj-ok">${esc(S.msg)}</div>` : ''}</div>${can('view') ? body : '<p>Loading ya permission nahi.</p>'}`;
  el.scrollTop = keepScroll ? y : 0;
}
const leave = () => !S.dirty || confirm('Unsaved changes hain. Chhor dein?');

async function onClick(e) {
  const b = e.target.closest('[data-a]'); if (!b || S.busy) return;
  const a = b.dataset.a, id = b.dataset.id, i = +b.dataset.i;
  if (a === 'close') return document.getElementById('hj-preview').remove();
  S.busy = true; S.err = S.msg = '';
  let top = false;
  try {
    const d = S.q?.data;
    const findQ = () => structuredClone(S.quotes.find(q => q.id === id));
    if (await dictAction(a, b)) { /* dictionary */ }
    else if (await profitAction(a, b)) { /* profit */ }
    else if (a === 'new') { S.q = blankQuote(); S.mode = 'edit'; top = true; }
    else if (a === 'open') { S.q = findQ(); S.mode = 'edit'; top = true; }
    else if (a === 'view') { S.q = findQ(); await preview(); }
    else if (a === 'dup') { S.q = { status: 'draft', data: findQ().data }; S.mode = 'edit'; S.dirty = true; top = true; S.msg = 'Copy ban gayi. Save karne par naya Package ID milega.'; }
    else if (a === 'del') { if (confirm('Yeh quotation delete karein? (Record archive hoga)')) { await api(`hj_quotations?id=eq.${id}`, 'PATCH', { deleted_at: new Date().toISOString() }); await load(); } }
    else if (a === 'back') { if (leave()) { S.mode = 'list'; S.dirty = false; await load(); top = true; } }
    else if (a === 'rowadd') { d.rows.push(blankRow(d.rows.length + 1)); S.dirty = true; }
    else if (a === 'rowcopy') { d.rows.splice(i + 1, 0, { ...structuredClone(d.rows[i]), pkg: d.rows.length + 1 }); S.dirty = true; }
    else if (a === 'rowdel') { if (confirm('Row delete karein?')) { d.rows.splice(i, 1); S.dirty = true; } }
    else if (a === 'fladd') { d.flights.push(blankFlight()); S.dirty = true; }
    else if (a === 'fldel') { d.flights.splice(i, 1); S.dirty = true; }
    else if (a === 'logodel') { d.airlineLogo = ''; S.dirty = true; }
    else if (a === 'draft') await saveQuote('draft');
    else if (a === 'save') await saveQuote('saved');
    else if (a === 'preview') await preview();
    else if (a === 'pdf') await pdf();
    else if (a === 'print') await print();
    else if (a === 'cnew') { S.c = blankClient(); S.mode = 'edit'; top = true; }
    else if (a === 'copen' || a === 'creopen') {
      S.c = structuredClone(S.clients.find(c => c.id === id)); S.mode = 'edit'; top = true;
      if (a === 'creopen') { S.doc = { ...S.c.final_doc }; S.mode = 'doc'; }
    }
    else if (a === 'cdel') { if (confirm('Yeh client booking delete karein? (Record archive hoga)')) { await api(`hj_client_packages?id=eq.${id}`, 'PATCH', { deleted_at: new Date().toISOString() }); await load(); } }
    else if (a === 'padd') { S.c.data.passengers.push({ name: '', passport: '', type: 'Adult' }); S.dirty = true; }
    else if (a === 'pdel') { S.c.data.passengers.splice(i, 1); S.dirty = true; }
    else if (a === 'csave') await saveClient();
    else if (a.startsWith('f') && S.c?.status === 'finalized') {
      if (a === 'fsave') {
        if (!S.doc.customer || !S.doc.mkHotel || !S.doc.mdHotel || !(num(S.doc.total) > 0)) throw new Error('Customer, dono hotels aur total amount zaroori hain.');
        const [row] = await api(`hj_client_packages?id=eq.${S.c.id}`, 'PATCH', { final_doc: S.doc });
        S.c = row; S.dirty = false; S.msg = 'Final document save ho gaya.'; await load();
      } else {
        S.doc = { ...(S.c.final_doc || autoDoc()) };
        if (a === 'fedit') { S.mode = 'doc'; top = true; }
        else if (a === 'fpreview') await preview();
        else if (a === 'fpdf') await pdf();
        else if (a === 'fprint') await print();
      }
    }
    else if (a === 'dback') { if (leave()) { S.mode = 'edit'; S.dirty = false; top = true; } }
    else if (a === 'refill') { if (confirm('Manual changes hata kar records se dobara bharein?')) { S.doc = autoDoc(); S.dirty = true; } }
  } catch (err) { S.err = err.message; top = true; document.getElementById('hj-preview')?.remove(); }
  S.busy = false;
  render(!top);
}

function onInput(e) {
  const t = e.target;
  if (t.hasAttribute('data-search')) {
    if (S.view === 'p') S.pq = t.value; else S.search = t.value;
    render();
    const n = root().querySelector('[data-search]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length);
    return;
  }
  const p = t.dataset.p; if (!p) return;
  const v = t.type === 'checkbox' ? t.checked : t.value;
  set(S.mode === 'doc' ? S.doc : S.view === 'q' ? S.q.data : S.c, p, v);
  S.dirty = true;
  const m = /^rows\.(\d+)\.(mak1|med|mak2)$/.exec(p);
  if (m) root().querySelector(`[data-total="${m[1]}"]`).value = nights(S.q.data.rows[m[1]]);
}
function onChange(e) {
  const t = e.target;
  if (t.hasAttribute('data-logo')) {
    const file = t.files[0]; if (!file) return;
    if (file.size > 2e6) { S.err = 'Logo 2 MB se chhota hona chahiye.'; return render(); }
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 320 / img.width), c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      S.q.data.airlineLogo = c.toDataURL('image/png'); S.dirty = true; URL.revokeObjectURL(img.src); render();
    };
    img.src = URL.createObjectURL(file);
    return;
  }
  if (!t.hasAttribute('data-r')) return;
  const p = t.dataset.p, c = S.c;
  if (p === 'customer_id') {
    c.booking_id = '';
    const x = cust(c.customer_id), first = c.data.passengers[0];
    if (x && c.data.passengers.length === 1 && !c.id) { first.name = x.full_name; first.passport = x.passport_no || ''; }
  }
  if (p === 'quotation_id') c.data.row = 0;
  if (p === 'data.row') c.data.row = +c.data.row;
  if (['quotation_id', 'data.row', 'data.room'].includes(p)) c.data.price = quoteOf(c.quotation_id)?.data.rows[c.data.row]?.[c.data.room] || '';
  S.err = S.msg = '';
  // text box par re-render nahi: warna agla button click zaya ho jata hai
  if (t.tagName === 'SELECT') setTimeout(render);
  else root().querySelector('[data-p="data.total"]').placeholder = autoTotal(c.data);
}

/* ---------- Print language: English / Urdu / English + Urdu (invoice, receipt, vouchers, ledger) ---------- */
const PL_KEY = 'hj_print_lang';
const plGet = () => { try { const v = localStorage.getItem(PL_KEY); return ['en', 'ur', 'both'].includes(v) ? v : 'en'; } catch { return 'en'; } };
const plSet = v => { try { localStorage.setItem(PL_KEY, v); } catch { /* private mode */ } };
const PL = {
  'INVOICE': 'انوائس', 'PAYMENT RECEIPT': 'ادائیگی کی رسید', 'HOTEL VOUCHER': 'ہوٹل واؤچر', 'PAYMENT VOUCHER': 'ادائیگی واؤچر',
  'VENDOR LEDGER': 'وینڈر لیجر', 'CUSTOMER LEDGER': 'کسٹمر لیجر', 'DAILY CASH CLOSING': 'روزانہ کیش کلوزنگ',
  'Invoice #': 'انوائس نمبر', 'Invoice date': 'انوائس کی تاریخ', 'Travel date': 'سفر کی تاریخ', 'Status': 'حالت', 'Booking ref': 'بکنگ حوالہ',
  'Currency': 'کرنسی', 'Contact': 'رابطہ', 'Bill to': 'بل برائے', 'Item & description': 'آئٹم اور تفصیل', 'Qty': 'تعداد', 'Rate': 'ریٹ',
  'Discount': 'رعایت', 'Tax': 'ٹیکس', 'Amount': 'رقم', 'Notes': 'نوٹ', 'Payment options': 'ادائیگی کے طریقے', 'Payments received': 'وصول شدہ ادائیگیاں',
  'Receipt': 'رسید', 'Date': 'تاریخ', 'Method': 'طریقہ', 'Sub total': 'ذیلی میزان', 'Total': 'کل رقم', 'Payment made': 'ادا شدہ رقم',
  'Balance due': 'بقایا رقم', 'Terms & conditions': 'شرائط و ضوابط', 'Customer signature': 'گاہک کے دستخط', 'Authorized signature': 'مجاز دستخط',
  'PAID': 'ادا شدہ', 'PARTIAL': 'جزوی ادا', 'UNPAID': 'غیر ادا شدہ', 'CANCELLED': 'منسوخ', 'RECEIVED': 'وصول ہوا',
  'Receipt #': 'رسید نمبر', 'Payment mode': 'ادائیگی کا طریقہ', 'Transaction ID': 'ٹرانزیکشن آئی ڈی', 'Received by': 'وصول کنندہ', 'Received from': 'وصول کیا از',
  'Amount received': 'وصول شدہ رقم', 'In words:': 'الفاظ میں:', 'Remarks:': 'ریمارکس:', 'Advance payment': 'ایڈوانس ادائیگی',
  'Voucher #': 'واؤچر نمبر', 'Reference': 'حوالہ', 'Bill #': 'بل نمبر', 'Paid to': 'ادا کیا بنام', 'Amount paid': 'ادا شدہ رقم',
  'Booking date': 'بکنگ کی تاریخ', 'Customer': 'گاہک', 'Vendor': 'وینڈر', 'Passengers / rooms': 'مسافر / کمرے', 'Passengers': 'مسافر', 'Name': 'نام',
  'Passport': 'پاسپورٹ', 'DOB': 'تاریخ پیدائش', 'Gender': 'جنس', 'Nationality': 'قومیت', 'Passport expiry': 'پاسپورٹ کی میعاد',
  'Accommodation': 'رہائش', 'City': 'شہر', 'Hotel': 'ہوٹل', 'Room': 'کمرہ', 'Check-in': 'چیک اِن', 'Check-out': 'چیک آؤٹ', 'Nights': 'راتیں',
  'Meal': 'کھانا', 'Confirmation': 'تصدیق', 'Special instructions': 'خصوصی ہدایات', 'Departure flight': 'روانگی کی پرواز', 'Return flight': 'واپسی کی پرواز',
  'From': 'سے', 'To': 'تک', 'Time': 'وقت', 'Airline': 'ایئرلائن', 'Flight': 'پرواز', 'PNR': 'پی این آر', 'Baggage': 'سامان',
  'Transportation': 'ٹرانسپورٹ', 'Type': 'قسم', 'Vehicle': 'گاڑی', 'Sector': 'روٹ', 'Pickup': 'پک اپ', 'Drop': 'ڈراپ', 'Date / time': 'تاریخ / وقت', 'Pax': 'مسافر', 'Driver': 'ڈرائیور',
  'Period': 'مدت', 'Printed on': 'پرنٹ کی تاریخ', 'Description': 'تفصیل', 'Debit': 'ڈیبٹ', 'Credit': 'کریڈٹ', 'Balance': 'بیلنس', 'Opening balance': 'ابتدائی بیلنس',
  'Paid by us': 'ہماری طرف سے ادا', 'Billed to us': 'ہمارے نام بل', 'Total paid': 'کل ادا شدہ', 'Total billed': 'کل بل', 'Total debit': 'کل ڈیبٹ', 'Total credit': 'کل کریڈٹ',
  'We owe (closing)': 'ہم پر واجب (اختتامی)', 'Outstanding (closing)': 'بقایا (اختتامی)', 'No entries in this period.': 'اس مدت میں کوئی اندراج نہیں۔',
  'Closing date': 'بند کرنے کی تاریخ', 'Closed on': 'بند کیا گیا', 'Cash summary': 'کیش کا خلاصہ', 'Opening cash': 'ابتدائی نقد', 'Cash received from customers': 'گاہکوں سے وصول شدہ نقد',
  'Cash paid to vendors': 'وینڈرز کو ادا کیا گیا نقد', 'Cash expenses': 'نقد اخراجات', 'Deposited to bank': 'بینک میں جمع', 'Withdrawn from bank': 'بینک سے نکالا گیا',
  'Closing cash (system)': 'اختتامی نقد (سسٹم)', 'Counted cash': 'گنا ہوا نقد', 'Difference': 'فرق', 'Cashier': 'کیشیئر', 'Manager': 'منیجر',
  'Air Ticket': 'ہوائی ٹکٹ', 'Umrah Visa': 'عمرہ ویزا', 'Visit Visa': 'وزٹ ویزا', 'Hotel Accommodation': 'ہوٹل رہائش', 'Private Transportation': 'پرائیویٹ ٹرانسپورٹ',
  'Bus Transportation': 'بس ٹرانسپورٹ', 'Ziyarat': 'زیارات', 'Service Charges': 'سروس چارجز', 'Send to Embassy': 'ایمبیسی بھیجنا', 'Protector': 'پروٹیکٹر',
  'Hajj Services': 'حج خدمات', 'Travel Insurance': 'ٹریول انشورنس', 'Tour Packages': 'ٹور پیکجز', 'Other Travel Services': 'دیگر سفری خدمات',
  'Cash': 'نقد', 'Bank': 'بینک', 'Bank Transfer': 'بینک ٹرانسفر', 'Cheque': 'چیک', 'JazzCash': 'جیز کیش', 'Easypaisa': 'ایزی پیسہ',
  'Beginning': 'آغاز',
};
const PL_TERMS = { // default terms / notes lines (settings mein badal diye hon to wahi English rehti hain)
  'Thank you for choosing Haram Journey.': 'حرم جرنی کو منتخب کرنے کا شکریہ۔', 'Thank you for your payment.': 'ادائیگی کا شکریہ۔',
  '1. Please present this voucher with the passports at hotel check-in.': '1۔ ہوٹل چیک اِن پر یہ واؤچر پاسپورٹ کے ساتھ پیش کریں۔',
  '2. Check-in and check-out times follow the hotel policy.': '2۔ چیک اِن اور چیک آؤٹ کا وقت ہوٹل کی پالیسی کے مطابق ہوگا۔',
  '3. Please inform us in advance of any change or delay in travel.': '3۔ سفر میں کسی تبدیلی یا تاخیر کی پیشگی اطلاع دیں۔',
};
const UN = 'صفر ایک دو تین چار پانچ چھ سات آٹھ نو دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس بیس اکیس بائیس تئیس چوبیس پچیس چھبیس ستائیس اٹھائیس انتیس تیس اکتیس بتیس تینتیس چونتیس پینتیس چھتیس سینتیس اڑتیس انتالیس چالیس اکتالیس بیالیس تینتالیس چوالیس پینتالیس چھیالیس سینتالیس اڑتالیس انچاس پچاس اکیاون باون ترپن چون پچپن چھپن ستاون اٹھاون انسٹھ ساٹھ اکسٹھ باسٹھ تریسٹھ چونسٹھ پینسٹھ چھیاسٹھ سڑسٹھ اڑسٹھ انہتر ستر اکہتر بہتر تہتر چوہتر پچھتر چھہتر ستتر اٹھہتر اناسی اسی اکیاسی بیاسی تراسی چوراسی پچاسی چھیاسی ستاسی اٹھاسی نواسی نوے اکیانوے بانوے ترانوے چورانوے پچانوے چھیانوے ستانوے اٹھانوے ننانوے'.split(' ');
function urWords(n) {
  if (n < 100) return UN[n];
  if (n < 1000) return UN[Math.floor(n / 100)] + ' سو' + (n % 100 ? ' ' + UN[n % 100] : '');
  for (const [d, w] of [[1e7, 'کروڑ'], [1e5, 'لاکھ'], [1e3, 'ہزار']]) if (n >= d) return urWords(Math.floor(n / d)) + ' ' + w + (n % d ? ' ' + urWords(n % d) : '');
}
const UR_CUR = { PKR: 'روپے', SAR: 'ریال', USD: 'امریکی ڈالر', AED: 'درہم', GBP: 'پاؤنڈ', EUR: 'یورو' };
function urMoney(amount, cur) {
  const whole = Math.floor(amount), paisa = Math.round((amount % 1) * 100);
  return `${urWords(whole)} ${UR_CUR[cur] || cur}${paisa ? ' اور ' + urWords(paisa) + ' پیسے' : ''} صرف`;
}
function plTranslate(html, mode) {
  const both = mode === 'both';
  const put = (en, ur) => both ? `${en} <span class="plu">${ur}</span>` : ur;
  const look = t => {
    const k = t.replace(/&amp;/g, '&').trim();
    const ur = PL[k] ?? PL_TERMS[k] ?? (/^[A-Z]{3} account$/.test(k) ? `${k.slice(0, 3)} اکاؤنٹ` : null);
    return ur && put(t.trim(), ur);
  };
  let out = html;
  // amount in words
  out = out.replace(/(Amount (?:received|paid))<\/span><span>([^<]+)<\/span><\/div><p><b>([^<]*)<\/b> ([^<]*)<\/p>/, (m, a, amt, lbl, words) => {
    const n = Number(amt.replace(/[^0-9.]/g, '')), cur = (amt.match(/^[A-Z]{3}/) || ['PKR'])[0];
    if (!isFinite(n)) return m;
    const ur = urMoney(n, cur);
    return m.replace(`${lbl}</b> ${words}</p>`, `${lbl}</b> ${both ? `${words}<br><span class="plu">${ur}</span>` : ur}</p>`);
  });
  out = out.replace(/>:\s*(PAID|PARTIAL|UNPAID|CANCELLED)</g, (m, v) => `>: ${look(v)}<`);
  out = out.replace(/>([^<>]+)</g, (m, t) => {
    const r = look(t);
    return r ? m.replace(t.trim(), r) : m;
  });
  // multi-line terms (ek text node mein kai lines)
  out = out.replace(/>([^<>]*\n[^<>]*)</g, (m, t) => !t.split('\n').some(l => PL_TERMS[l.trim()]) ? m : m.replace(t, t.split('\n').map(l => { const ur = PL_TERMS[l.trim()]; return ur ? (both ? `${l} <span class="plu">${ur}</span>` : ur) : l; }).join('<br>')));
  const css = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;700&display=swap"><style>body,.plu{font-family:'Noto Naskh Arabic','Jameel Noori Nastaleeq','Urdu Typesetting','Segoe UI',Tahoma,Arial,sans-serif}${both ? '.plu{display:inline-block;direction:rtl;font-size:1.05em;margin-left:6px;color:#444}th .plu{color:inherit}' : 'html{direction:rtl}body{line-height:1.75}.kv td{text-align:right}'}</style>`;
  out = out.replace('<style>', css + '<style>');
  return out.replace('<script>onload=()=>setTimeout(()=>print(),400)', '<script>onload=()=>(document.fonts?document.fonts.ready:Promise.resolve()).then(()=>setTimeout(()=>print(),500))');
}
(() => {
  const open = window.open;
  window.open = function (...a) {
    const w = open.apply(this, a);
    if (!w || a[0] || plGet() === 'en') return w;
    const write = w.document.write.bind(w.document);
    w.document.write = h => {
      if (!/^<!doctype html>[\s\S]*class="pg"/.test(h)) return write(h);
      if (plGet() === 'both') return write(plTranslate(h, 'both'));
      urduPrint(w, write, h);
    };
    return w;
  };
})();
window.__hjPrintLang = plTranslate; // test ke liye

/* ---------- Mukammal Urdu print: dates, raqam, naam (dictionary), company info ---------- */
const MON = { jan: 'جنوری', feb: 'فروری', mar: 'مارچ', apr: 'اپریل', may: 'مئی', jun: 'جون', jul: 'جولائی', aug: 'اگست', sep: 'ستمبر', oct: 'اکتوبر', nov: 'نومبر', dec: 'دسمبر' };
const BASE_WORDS = Object.fromEntries(`makkah:مکہ مکرمہ mecca:مکہ مکرمہ madinah:مدینہ منورہ medina:مدینہ منورہ jeddah:جدہ riyadh:ریاض taif:طائف dammam:دمام lahore:لاہور karachi:کراچی islamabad:اسلام آباد rawalpindi:راولپنڈی peshawar:پشاور multan:ملتان faisalabad:فیصل آباد quetta:کوئٹہ sialkot:سیالکوٹ pakistan:پاکستان saudi:سعودی arabia:عرب
hotel:ہوٹل tower:ٹاور towers:ٹاورز grand:گرینڈ plaza:پلازہ palace:پیلس residence:ریزیڈنس inn:ان suites:سوئٹس international:انٹرنیشنل road:روڈ street:سٹریٹ near:نزد gate:گیٹ king:کنگ fahad:فہد abdullah:عبداللہ haram:حرم masjid:مسجد nabawi:نبوی journey:جرنی travels:ٹریولز tourism:ٹورازم private:پرائیویٹ limited:لمیٹڈ society:سوسائٹی main:مین canal:کینال first:پہلی floor:منزل no:نمبر
for:برائے and:اور of:کا to:کو from:سے with:کے ساتھ in:میں at:پر per:فی total:کل one:ایک two:دو three:تین four:چار five:پانچ star:سٹار economy:اکانومی business:بزنس
male:مرد female:عورت adult:بالغ child:بچہ infant:شیرخوار pakistani:پاکستانی
saudia:سعودیہ airlines:ایئرلائنز airways:ایئرویز emirates:امارات qatar:قطر etihad:اتحاد flynas:فلائی ناس serene:سیرین airblue:ایئر بلیو pia:پی آئی اے
breakfast:ناشتہ lunch:دوپہر کا کھانا dinner:رات کا کھانا half:آدھا board:بورڈ full:مکمل only:صرف room:کمرہ rooms:کمرے double:ڈبل triple:ٹرپل quad:کواڈ sharing:شیئرنگ standard:سٹینڈرڈ deluxe:ڈیلکس
bus:بس van:وین coaster:کوسٹر sedan:سیڈان car:کار hiace:ہائی ایس gmc:جی ایم سی shared:مشترکہ transfer:ٹرانسفر ziyarat:زیارات umrah:عمرہ visa:ویزا ticket:ٹکٹ air:ایئر advance:ایڈوانس payment:ادائیگی cash:نقد bank:بینک cheque:چیک
mahmood:محمود raheela:راحیلہ fajar:فجر fajr:فجر tahir:طاہر muhammad:محمد mohammad:محمد mohammed:محمد ahmed:احمد ahmad:احمد ali:علی hassan:حسن hasan:حسن hussain:حسین usman:عثمان umar:عمر bilal:بلال imran:عمران asif:آصف nadeem:ندیم kamran:کامران fatima:فاطمہ ayesha:عائشہ khadija:خدیجہ zainab:زینب khan:خان shah:شاہ syed:سید sheikh:شیخ malik:ملک butt:بٹ chaudhry:چوہدری raza:رضا iqbal:اقبال rashid:راشد tariq:طارق bibi:بی بی begum:بیگم abdul:عبد rehman:رحمان rahman:رحمان`.split(/\s+(?=[a-z]+:)/).map(x => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));
const MORE_WORDS = Object.fromEntries(`account:اکاؤنٹ by:بذریعہ ro:صرف کمرہ bb:ناشتہ hb:آدھا بورڈ fb:مکمل بورڈ ai:آل انکلوسیو dbl:ڈبل sgl:سنگل twn:ٹوئن tpl:ٹرپل qd:کواڈ qua:کواڈ bed:بیڈ beds:بیڈز sv:ایس وی pk:پی کے ek:ای کے qr:کیو آر ey:ای وائی ep:ای پی pa:پی اے lhe:لاہور jed:جدہ med:مدینہ mak:مکہ mad:مدینہ isb:اسلام آباد khi:کراچی pew:پشاور mux:ملتان skt:سیالکوٹ lyp:فیصل آباد uet:کوئٹہ ruh:ریاض dmm:دمام dxb:دبئی shj:شارجہ doh:دوحہ rua:روا al:ال dhahabi:ذہبی el:ال ar:ال aziz:عزیز rahman:رحمان karim:کریم invoice:انوائس received:وصول currencies:کرنسیاں converted:تبدیل شدہ all:تمام office:آفس check:چیک late:دیر airport:ایئرپورٹ kg:کلو group:گروپ hotels:ہوٹلز installment:قسط first:پہلی second:دوسری final:آخری balance:بیلنس booking:بکنگ confirmed:تصدیق شدہ pending:زیر التوا
ahsan:احسن akram:اکرم amir:عامر amin:امین anwar:انور arif:عارف arshad:ارشد aslam:اسلم atif:عاطف azhar:اظہر babar:بابر basit:باسط danish:دانش dawood:داؤد farhan:فرحان faisal:فیصل fahad:فہد farooq:فاروق ghulam:غلام haider:حیدر hamid:حامد hamza:حمزہ haroon:ہارون hafiz:حافظ ibrahim:ابراہیم idrees:ادریس ijaz:اعجاز irfan:عرفان ishaq:اسحاق ismail:اسماعیل jamil:جمیل javed:جاوید junaid:جنید kashif:کاشف khalid:خالد liaqat:لیاقت luqman:لقمان majid:ماجد mansoor:منصور masood:مسعود mehmood:محمود mubashir:مبشر mudassar:مدثر mukhtar:مختار munir:منیر mushtaq:مشتاق mustafa:مصطفیٰ naeem:نعیم nasir:ناصر naveed:نوید noman:نعمان qasim:قاسم rafiq:رفیق rizwan:رضوان saad:سعد saeed:سعید salman:سلمان shafiq:شفیق shahid:شاہد shakeel:شکیل sohail:سہیل sultan:سلطان tahir:طاہر waqas:وقاص waseem:وسیم yasir:یاسر yousuf:یوسف yusuf:یوسف zahid:زاہد zubair:زبیر zeeshan:ذیشان
aisha:عائشہ amna:آمنہ asma:اسماء farah:فرح hina:حنا humaira:حمیرا kausar:کوثر maryam:مریم mehwish:مہوش naila:نائلہ nazia:نازیہ rabia:رابعہ rukhsana:رخسانہ saima:صائمہ sana:ثناء sara:سارہ shazia:شازیہ sumaira:سمیرا tahira:طاہرہ uzma:عظمیٰ zahra:زہرہ
mr:جناب mrs:محترمہ miss:محترمہ dr:ڈاکٹر hajji:حاجی haji:حاجی mian:میاں rana:رانا mirza:مرزا qureshi:قریشی ansari:انصاری siddiqui:صدیقی bhatti:بھٹی gill:گل cheema:چیمہ jutt:جٹ dar:ڈار mughal:مغل pathan:پٹھان awan:اعوان niazi:نیازی baig:بیگ
house:مکان model:ماڈل town:ٹاؤن colony:کالونی block:بلاک sector:سیکٹر phase:فیز village:گاؤں city:شہر street:گلی lane:لین avenue:ایوینیو market:مارکیٹ chowk:چوک bazaar:بازار cantt:کینٹ gulberg:گلبرگ johar:جوہر iqbal:اقبال satellite:سیٹلائٹ cantonment:کینٹ
hilton:ہلٹن pullman:پلمین zamzam:زمزم swissotel:سوئس اوٹل movenpick:موون پک anwar:انور dar:دار tawhid:توحید iman:ایمان taiba:طیبہ madinah:مدینہ elaf:ایلاف kiswah:کسوہ shaza:شازا millennium:ملینیم copthorne:کاپتھورن fairmont:فیئرمونٹ conrad:کونراڈ sheraton:شیراٹن marriott:میریٹ crowne:کراؤن holiday:ہالیڈے ramada:رمادا radisson:ریڈیسن
makkah:مکہ مکرمہ ajyad:اجیاد aziziyah:عزیزیہ misfalah:مسفلہ kudai:کدی jabal:جبل omar:عمر shubaika:شبیکہ markazia:مرکزیہ quba:قبا
arrival:آمد departure:روانگی pickup:پک اپ drop:ڈراپ driver:ڈرائیور luggage:سامان guide:گائیڈ meal:کھانا meals:کھانے included:شامل excluded:شامل نہیں extra:اضافی service:سروس services:خدمات charges:چارجز fee:فیس fees:فیس tax:ٹیکس discount:رعایت ticket:ٹکٹ tickets:ٹکٹس passport:پاسپورٹ passports:پاسپورٹس family:فیملی package:پیکج packages:پیکجز group:گروپ
note:نوٹ notes:نوٹس late:دیر early:جلدی check-in:چیک اِن checkin:چیک اِن checkout:چیک آؤٹ`.split(/\s+(?=[a-z-]+:)/).map(x => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));
Object.assign(BASE_WORDS, MORE_WORDS);
const PHRASES = {
  'haram journey travels & tourism (private) limited': 'حرم جرنی ٹریولز اینڈ ٹورازم (پرائیویٹ) لمیٹڈ', 'haram journey travels & tourism': 'حرم جرنی ٹریولز اینڈ ٹورازم',
  'plaza no. 8, first floor, abpara society (near dha eme society), main canal road, lahore, pakistan': 'پلازہ نمبر 8، پہلی منزل، ابپارہ سوسائٹی (نزد ڈی ایچ اے ای ایم ای سوسائٹی)، مین کینال روڈ، لاہور، پاکستان',
  'haram journey | haramjourneytravels.netlify.app | thank you for choosing us. please quote the document number with every payment.': 'حرم جرنی | haramjourneytravels.netlify.app | ہمیں منتخب کرنے کا شکریہ۔ براہ کرم ہر ادائیگی کے ساتھ دستاویز نمبر کا حوالہ دیں۔',
  'advance payment': 'ایڈوانس ادائیگی',
};
const PLN = {};
for (const o of [PL, PL_TERMS, PHRASES]) for (const [k, v] of Object.entries(o)) PLN[k.toLowerCase()] = v;
const UR_DIG = '۰۱۲۳۴۵۶۷۸۹';
const plDigits = () => { try { return localStorage.getItem('hj_print_digits') !== '0'; } catch { return true; } };
const plDigitsSet = v => { try { localStorage.setItem('hj_print_digits', v ? '1' : '0'); } catch { /* ignore */ } };

/* dictionary: Supabase (sab devices) ya, table na ho to, sirf is browser mein */
const DICT = { map: null, remote: true };
const dkey = s => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
async function dictLoad(force) {
  if (DICT.map && !force) return DICT.map;
  const m = {};
  try { (await api('hj_dict?select=en,ur&limit=5000')).forEach(r => (m[r.en] = r.ur)); DICT.remote = true; }
  catch { DICT.remote = false; try { Object.assign(m, JSON.parse(localStorage.getItem('hj_dict') || '{}')); } catch { /* ignore */ } }
  return (DICT.map = m);
}
async function dictSave(pairs) {
  const clean = Object.fromEntries(Object.entries(pairs).map(([k, v]) => [dkey(k), String(v).trim()]).filter(([k, v]) => k && v));
  if (!Object.keys(clean).length) return;
  if (DICT.remote) {
    const s = session();
    const r = await fetch(`${BASE}/rest/v1/hj_dict?on_conflict=en`, { method: 'POST', body: JSON.stringify(Object.entries(clean).map(([en, ur]) => ({ en, ur }))), headers: { apikey: CFG.SUPABASE_ANON_KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' } });
    if (!r.ok) throw new Error((await r.json().catch(() => null))?.message || 'Dictionary save nahi hui.');
  } else {
    try { localStorage.setItem('hj_dict', JSON.stringify({ ...DICT.map, ...clean })); } catch { throw new Error('Dictionary save nahi ho saki.'); }
  }
  Object.assign(DICT.map, clean);
}

function urText(text, dict, unk) {
  const known = w => dict[w] ?? BASE_WORDS[w];
  return text.split('\n').map(line => {
    const lead = /^\s*/.exec(line)[0], trail = /\s*$/.exec(line)[0], core = line.trim();
    if (!core) return line;
    const ph = dict[dkey(core.replace(/&amp;/g, '&'))] ?? PLN[dkey(core.replace(/&amp;/g, '&'))];
    if (ph) return lead + ph + trail;
    let s = core.replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4})\b/g, (m, d, mo, y) => `${d} ${MON[mo.toLowerCase()]} ${y}`)
      .replace(/\b(PKR|SAR)\s+(-?[\d,]+(?:\.\d+)?)/g, (m, c, n) => `${n} ${UR_CUR[c]}`)
      .replace(/(^|[\s:])(PKR|SAR)(?=\s|$|<)/g, (m, p, c) => p + UR_CUR[c])
      .replace(/(\d+(?:\.\d+)?)\s*KG\b/gi, '$1 کلو');
    const lu = new Set();
    s = s.split(/(\s+|&nbsp;)/).map(c => {
      if (!c || /^(\s+|&nbsp;)$/.test(c)) return c;
      if (c === '&amp;') return 'اور';
      const [, pre, mid, post] = /^([^A-Za-z0-9\u0600-\u06FF]*)(.*?)([^A-Za-z0-9\u0600-\u06FF]*)$/.exec(c);
      if (!/[A-Za-z]/.test(mid) || /[0-9@.\/_]/.test(mid)) return c;
      let hit = false;
      const out = mid.split('-').map(w => {
        if (!/^[A-Za-z]+(?:['’][A-Za-z]+)*$/.test(w)) return w;
        const k = w.toLowerCase(), ur = known(k);
        if (ur) { hit = true; return ur; }
        if (w === w.toUpperCase() && w.length <= 3) return w; // LHE, SV, PIA jaise code (4+ harf ke CAPITAL naam bhi poochhe jate hain)
        lu.add(k); return w;
      }).join('-');
      return pre + out + post.replace(/,/g, '،').replace(/;/g, '؛').replace(/\?/g, '؟').replace(/\.$/, hit ? '۔' : '.');
    }).join('').replace(/(^|\s)ال\s+(?=[\u0600-\u06FF])/g, '$1ال');
    if ((core.match(/[A-Za-z]{2,}/g) || []).length >= 4 && lu.size >= 3) { unk.l.add(core.replace(/&amp;/g, '&')); return line; } // poora jumla: jumle ka Urdu poochha jayega
    lu.forEach(x => unk.w.add(x));
    return lead + s + trail;
  }).join('\n');
}
function plUrdu(html, dict) {
  const unk = { w: new Set(), l: new Set() }, hold = [];
  let out = html.replace(/<(style|script|title)[\s\S]*?<\/\1>/gi, m => `\u0000${hold.push(m) - 1}\u0000`);
  // raqam alfaaz mein
  out = out.replace(/(Amount (?:received|paid))<\/span><span>([^<]+)<\/span><\/div><p><b>([^<]*)<\/b> ([^<]*)<\/p>/, (m, a, amt, lbl, words) => {
    const n = Number(amt.replace(/[^0-9.]/g, '')), cur = (amt.match(/^[A-Z]{3}/) || ['PKR'])[0];
    return isFinite(n) ? m.replace(`${lbl}</b> ${words}</p>`, `${lbl}</b> ${urMoney(n, cur)}</p>`) : m;
  });
  out = out.replace(/>:\s*(PAID|PARTIAL|UNPAID|CANCELLED)</g, (m, v) => `>: ${PL[v]}<`);
  const digits = plDigits();
  out = out.replace(/>([^<>]+)</g, (m, t) => {
    if (!t.trim() || t.includes('\u0000')) return m;
    const k = t.replace(/&amp;/g, '&').trim(), ur = PL[k];
    let r = ur ? t.replace(t.trim(), ur) : urText(t, dict, unk);
    if (digits) r = r.split(/(\s+)/).map(c => /[A-Za-z]/.test(c) ? c : c.replace(/\d/g, d => UR_DIG[d])).join('');
    return `>${r}<`;
  });
  out = out.replace(/\u0000(\d+)\u0000/g, (m, i) => hold[i]);
  const css = `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@400;700&display=swap"><style>body{font-family:'Noto Naskh Arabic','Jameel Noori Nastaleeq','Urdu Typesetting','Segoe UI',Tahoma,Arial,sans-serif;line-height:1.75}html{direction:rtl}.kv td{text-align:right}</style>`;
  out = out.replace('<style>', css + '<style>').replace('<script>onload=()=>setTimeout(()=>print(),400)', '<script>onload=()=>(document.fonts?document.fonts.ready:Promise.resolve()).then(()=>setTimeout(()=>print(),500))');
  return { html: out, unknown: unk.w, lines: unk.l };
}
function askWords(words, lines) {
  return new Promise(done => {
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:14px';
    const items = [...lines.map(t => ({ t, line: 1 })), ...words.map(t => ({ t }))];
    o.innerHTML = `<div style="background:#fff;border-radius:10px;width:100%;max-width:520px;max-height:92vh;display:flex;flex-direction:column;font-size:14px"><div style="padding:16px 18px 6px"><b>Urdu mein likhein</b><p style="font-size:12px;color:#555;margin:6px 0 0">Neeche jo English hai uska Urdu likhein. Ek dafa likhne ke baad yaad rahega aur dobara nahi poochha jayega. Jo khali chhodein ge woh English hi print hoga.</p></div><div style="overflow:auto;padding:8px 18px;flex:1">${items.map((x, i) => x.line
      ? `<div style="margin-bottom:12px"><div style="font-size:13px;background:#f5f5f5;border-radius:6px;padding:6px 8px;margin-bottom:4px">${esc(x.t)}</div><textarea class="input" rows="2" dir="rtl" data-i="${i}" placeholder="پورے جملے کا اردو"></textarea></div>`
      : `<label style="display:flex;gap:10px;align-items:center;margin-bottom:8px"><span style="width:42%;word-break:break-word">${esc(x.t)}</span><input class="input" dir="rtl" data-i="${i}" style="flex:1" autocomplete="off"></label>`).join('')}</div><div style="display:flex;gap:8px;padding:12px 18px;border-top:1px solid #eee"><button class="btn btn-gold" data-ok>Save &amp; Print</button><button class="btn" data-skip style="background:#fff;border:1px solid #d4d4d4">Jaise hai print karein</button></div></div>`;
    document.body.appendChild(o);
    o.querySelector('[data-i]').focus();
    o.addEventListener('click', e => {
      if (e.target.closest('[data-skip]')) { o.remove(); done(null); }
      else if (e.target.closest('[data-ok]')) { const r = {}; o.querySelectorAll('[data-i]').forEach(i => i.value.trim() && (r[items[i.dataset.i].t] = i.value.trim())); o.remove(); done(r); }
    });
  });
}
/* Jo lafz/jumle built-in lafzon aur dictionary mein nahi, unka Urdu online translation se khud banta hai aur dictionary mein save ho jata hai */
const hasUrdu = t => /[\u0600-\u06FF]/.test(t) && !/[A-Za-z]{2,}/.test(t);
async function viaWeb(url, pick) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 7000);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) return ''; return pick(await r.json()) || ''; }
  catch { return ''; } finally { clearTimeout(t); }
}
async function webTranslate(text) {
  const q = encodeURIComponent(text);
  let ur = await viaWeb(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=ur&dt=t&q=${q}`, j => j[0].map(x => x[0]).join(''));
  if (!hasUrdu(ur)) ur = await viaWeb(`https://api.mymemory.translated.net/get?q=${q}&langpair=en|ur`, j => j.responseData?.translatedText);
  ur = String(ur || '').trim();
  return hasUrdu(ur) ? ur : '';
}
async function autoTranslate(items) {
  const out = {};
  await Promise.all(items.slice(0, 80).map(async t => { const ur = await webTranslate(t); if (ur) out[t] = ur; }));
  return out;
}
function toast(msg) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100;background:#111;color:#fff;padding:10px 16px;border-radius:8px;font-size:13px;max-width:90vw';
  d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 6000);
}
async function urduPrint(w, write, h) {
  write('<meta charset="utf-8"><p dir="rtl" style="font:18px sans-serif;padding:24px">تیار ہو رہا ہے…</p>');
  let dict = {};
  try { dict = await dictLoad(); } catch { /* sirf built-in */ }
  let r = plUrdu(h, dict);
  const need = [...r.lines, ...r.unknown];
  if (need.length) {
    const got = await autoTranslate(need);
    if (Object.keys(got).length) {
      dictSave(got).catch(() => {});
      r = plUrdu(h, { ...dict, ...Object.fromEntries(Object.entries(got).map(([k, v]) => [dkey(k), v])) });
    }
    const left = r.unknown.size + r.lines.size;
    if (left) toast(`${left} lafz/jumle khud translate nahi ho sake (English rahe). "Urdu Dictionary" mein Urdu likh sakte hain.`);
  }
  w.document.open(); write(r.html); w.document.close();
}

/* ---------- Customer-wise Profit / Loss ---------- */
const PF_ST = new Set(['cancelled', 'canceled', 'void', 'voided']);
async function modPerm(mod) {
  const uid = session()?.user?.id;
  const [prof] = await api(`profiles?select=role,is_active&id=eq.${uid}`);
  if (!prof?.is_active) return {};
  const [perm] = await api(`role_perms?select=*&role=eq.${encodeURIComponent(prof.role)}&module=eq.${mod}`);
  const all = prof.role === 'super_admin';
  return Object.fromEntries(['view', 'create', 'edit', 'delete'].map(a => [a, all || !!perm?.['can_' + a]]));
}
async function loadProfit() {
  const [rp, ep] = await Promise.all([modPerm('reports'), modPerm('expenses')]);
  S.perms = { view: !!rp.view, create: !!ep.create, edit: !!ep.edit, delete: !!ep.delete };
  if (!S.perms.view) return;
  S.pfNoTable = false;
  const [customers, invoices, bookings, rates, vendors, costs] = await Promise.all([
    api('customers?select=id,customer_no,full_name,phone&deleted_at=is.null&order=full_name&limit=5000'),
    api('v_invoice_totals?select=*&limit=20000'),
    api('bookings?select=id,booking_ref,customer_id,service_type,status,purchase_cost,selling_price,currency&deleted_at=is.null&limit=20000'),
    api('exchange_rates?select=currency,rate_to_pkr'),
    api('vendors?select=name,company&deleted_at=is.null&order=name&limit=2000').catch(() => []),
    api('hj_customer_costs?select=*&deleted_at=is.null&order=cost_date.desc&limit=20000').catch(e => { S.pfNoTable = /abhi nahi bane/.test(e.message); if (!S.pfNoTable) throw e; return []; }),
  ]);
  const R = { PKR: 1 }; rates.forEach(r => { R[String(r.currency).toUpperCase()] = num(r.rate_to_pkr) || 1; });
  S.pf = { vendors, customers, invoices, bookings, costs, R, missing: new Set() };
}
const pkr = (v, cur) => {
  const c = String(cur || 'PKR').toUpperCase();
  const r = S.pf.R[c];
  if (r == null) S.pf.missing.add(c);
  return num(v) * (r ?? 1);
};
function custStats(id) {
  const P = S.pf;
  const inv = P.invoices.filter(i => i.customer_id === id && !PF_ST.has(String(i.status || '').toLowerCase()));
  const bks = P.bookings.filter(b => b.customer_id === id && !PF_ST.has(String(b.status || '').toLowerCase()));
  const ex = P.costs.filter(c => c.customer_id === id);
  const invSales = inv.reduce((t, i) => t + pkr(i.total, i.currency), 0);
  const invBal = inv.reduce((t, i) => t + pkr(i.balance, i.currency), 0);
  const bkSales = bks.reduce((t, b) => t + pkr(b.selling_price, b.currency), 0);
  const useInv = inv.length > 0;
  const sales = useInv ? invSales : bkSales;
  const bkCost = bks.reduce((t, b) => t + pkr(b.purchase_cost, b.currency), 0);
  const exCost = ex.reduce((t, c) => t + num(c.amount) * (num(c.rate_to_pkr) || 1), 0);
  const cost = bkCost + exCost, profit = sales - cost;
  return { inv, bks, ex, sales, received: useInv ? invSales - invBal : 0, balance: useInv ? invBal : 0, bkCost, exCost, cost, profit, margin: sales ? profit / sales * 100 : null, has: inv.length + bks.length + ex.length > 0 };
}
const pm = v => (v < 0 ? '-' : '') + Math.abs(Math.round(v)).toLocaleString('en-US');
const pcls = v => v > 0 ? 'hj-pos' : v < 0 ? 'hj-neg' : '';
const stat = (l, v, c = '') => `<div class="hj-stat"><div class="hj-sl">${l}</div><div class="hj-sv ${c}">${v}</div></div>`;
const thead = a => `<thead><tr>${a.map(x => `<th class="th">${x}</th>`).join('')}</tr></thead>`;
function profitPage() {
  if (!S.pf) return '<p>Loading…</p>';
  if (S.pcust) return profitDetail(S.pcust);
  const k = S.pq.toLowerCase();
  const rows = S.pf.customers.map(c => ({ c, s: custStats(c.id) })).filter(r => r.s.has && (!k || `${r.c.full_name} ${r.c.customer_no} ${r.c.phone}`.toLowerCase().includes(k)));
  rows.sort((a, b) => b.s.profit - a.s.profit);
  const T = rows.reduce((t, r) => ({ sales: t.sales + r.s.sales, cost: t.cost + r.s.cost, profit: t.profit + r.s.profit }), { sales: 0, cost: 0, profit: 0 });
  const miss = [...S.pf.missing];
  return `<div class="hj-bar"><h1>Customer Profit / Loss</h1><div>${btn('pcsv', 'Download CSV')}</div></div>
  ${S.pfNoTable ? '<div class="hj-msg hj-err">Extra cost table abhi nahi bani. Supabase SQL Editor mein customer-profit.sql run karein. Tab tak sirf booking costs shamil hain.</div>' : ''}
  ${miss.length ? `<div class="hj-msg hj-err">${esc(miss.join(', '))} ka exchange rate nahi mila, rate 1 farz kiya gaya.</div>` : ''}
  <div class="hj-stats">${stat('Customers', rows.length)}${stat('Total Sales (PKR)', pm(T.sales))}${stat('Total Cost (PKR)', pm(T.cost))}${stat('Net Profit (PKR)', pm(T.profit), pcls(T.profit))}</div>
  <div class="hj-card"><input class="input" placeholder="Customer naam / number / phone search" data-search value="${esc(S.pq)}">
  <div class="hj-scroll"><table>${thead(['Customer', 'Sales', 'Received', 'Balance', 'Cost', 'Profit / Loss', 'Margin', ''])}<tbody>${rows.map(({ c, s }) => `<tr><td class="td"><b>${esc(c.full_name)}</b><div class="hj-sub">${esc(c.customer_no || '')} ${esc(c.phone || '')}</div></td><td class="td">${pm(s.sales)}</td><td class="td">${pm(s.received)}</td><td class="td">${pm(s.balance)}</td><td class="td">${pm(s.cost)}${s.cost ? '' : '<div class="hj-sub" style="color:#b45309">Vendor cost darj nahi</div>'}</td><td class="td ${pcls(s.profit)}"><b>${pm(s.profit)}</b> ${s.profit < 0 ? '(Loss)' : s.cost ? '' : '(abhi cost ke baghair)'}</td><td class="td">${s.margin == null ? '—' : s.margin.toFixed(1) + '%'}</td><td class="td">${btn('pview', 'Details', 'hj-ghost', `data-id="${c.id}"`)}</td></tr>`).join('') || '<tr><td class="td" colspan="8">Koi record nahi.</td></tr>'}</tbody></table></div>
  <p class="hj-sub">Sales = customer ke invoices (cancelled chhor kar); invoice na ho to booking ki selling price. Cost = bookings ki purchase cost + vendor payments jo Details mein customer ke against likhi jayein. Profit = Sales minus Cost. Sab amounts PKR mein.</p></div>`;
}
function profitDetail(id) {
  const c = S.pf.customers.find(x => x.id === id); if (!c) { S.pcust = ''; return profitPage(); }
  const s = custStats(id);
  const invT = s.inv.map(i => `<tr><td class="td">${esc(i.invoice_no)}</td><td class="td">${esc(date(i.invoice_date))}</td><td class="td">${esc(i.status || '')}</td><td class="td">${esc(String(i.currency || 'PKR'))} ${pm(num(i.total))}</td><td class="td">${esc(String(i.currency || 'PKR'))} ${pm(num(i.balance))}</td></tr>`).join('');
  const bp = b => pkr(b.selling_price, b.currency) - pkr(b.purchase_cost, b.currency);
  const bkT = s.bks.map(b => `<tr><td class="td">${esc(b.booking_ref)}</td><td class="td">${esc(b.service_type || '')}</td><td class="td">${esc(b.status || '')}</td><td class="td">${pm(pkr(b.selling_price, b.currency))}</td><td class="td">${pm(pkr(b.purchase_cost, b.currency))}</td><td class="td ${pcls(bp(b))}">${pm(bp(b))}</td></tr>`).join('');
  const exT = s.ex.map(x => `<tr><td class="td">${esc(date(x.cost_date))}</td><td class="td">${esc(x.description)}${x.vendor ? `<div class="hj-sub">${esc(x.vendor)}</div>` : ''}${x.booking_ref ? `<div class="hj-sub">${esc(x.booking_ref)}</div>` : ''}</td><td class="td">${esc(x.currency)} ${pm(num(x.amount))}</td><td class="td">${pm(num(x.amount) * (num(x.rate_to_pkr) || 1))}</td><td class="td">${can('delete') ? btn('pcdel', 'Delete', 'hj-ghost', `data-id="${x.id}"`) : ''}</td></tr>`).join('');
  const cur = ['PKR', ...Object.keys(S.pf.R).filter(x => x !== 'PKR')];
  return `<div class="hj-bar"><h1>${esc(c.full_name)} <span class="hj-sub">${esc(c.customer_no || '')}</span></h1><div>${btn('pback', '← Sab customers')}</div></div>
  <div class="hj-stats">${stat('Sales (PKR)', pm(s.sales))}${stat('Received', pm(s.received))}${stat('Balance', pm(s.balance))}${stat('Cost', pm(s.cost))}${stat(s.profit < 0 ? 'Loss' : 'Profit', pm(s.profit), pcls(s.profit))}${stat('Margin', s.margin == null ? '—' : s.margin.toFixed(1) + '%', pcls(s.profit))}</div>
  ${card('Invoices', `<div class="hj-scroll"><table>${thead(['Invoice', 'Date', 'Status', 'Total', 'Balance'])}<tbody>${invT || '<tr><td class="td" colspan="5">Koi invoice nahi (booking selling price istemal hui).</td></tr>'}</tbody></table></div>`)}
  ${card('Bookings (PKR)', `<div class="hj-scroll"><table>${thead(['Booking', 'Service', 'Status', 'Selling', 'Purchase cost', 'Profit'])}<tbody>${bkT || '<tr><td class="td" colspan="6">Koi booking nahi.</td></tr>'}</tbody></table></div>`)}
  ${card('Vendor payments / costs (is customer ki booking par vendors ko jo diya)', `<div class="hj-scroll"><table>${thead(['Date', 'Detail', 'Amount', 'PKR', ''])}<tbody>${exT || '<tr><td class="td" colspan="5">Koi extra cost nahi.</td></tr>'}</tbody></table></div>
  ${can('create') && !S.pfNoTable ? `<div class="hj-grid" style="margin-top:12px"><label>Detail (jaise Hotel / Visa / Ticket)<input class="input" data-cd autocomplete="off"></label><label>Vendor<input class="input" data-cv list="hj-vl" autocomplete="off"><datalist id="hj-vl">${(S.pf.vendors || []).map(v => `<option value="${esc(v.company || v.name)}">`).join('')}</datalist></label><label>Booking ref (optional)<select class="input" data-cb><option value="">—</option>${s.bks.map(b => `<option>${esc(b.booking_ref)}</option>`).join('')}</select></label><label>Amount<input class="input" type="number" min="0" step="any" data-ca></label><label>Currency<select class="input" data-cc>${cur.map(x => `<option>${esc(x)}</option>`).join('')}</select></label><label>Date<input class="input" type="date" data-cdt value="${today()}"></label><div>${btn('pcadd', 'Payment add karein', 'btn-gold')}</div></div>` : ''}`)}`;
}
async function profitAction(a, b) {
  if (a === 'pview') { S.pcust = b.dataset.id; root().scrollTop = 0; }
  else if (a === 'pback') S.pcust = '';
  else if (a === 'pcsv') {
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const out = [['Customer No', 'Customer', 'Sales PKR', 'Received PKR', 'Balance PKR', 'Cost PKR', 'Profit PKR', 'Margin %']];
    S.pf.customers.forEach(c => { const s = custStats(c.id); if (s.has) out.push([c.customer_no, c.full_name, Math.round(s.sales), Math.round(s.received), Math.round(s.balance), Math.round(s.cost), Math.round(s.profit), s.margin == null ? '' : s.margin.toFixed(1)]); });
    const u = URL.createObjectURL(new Blob(['\ufeff' + out.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' }));
    const l = document.createElement('a'); l.href = u; l.download = `customer-profit-${today()}.csv`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1e3);
  } else if (a === 'pcadd') {
    const g = k => root().querySelector(`[data-${k}]`).value;
    const description = g('cd').trim(), amount = num(g('ca')), currency = g('cc');
    if (!description) throw new Error('Cost ki detail likhein.');
    if (!(amount > 0)) throw new Error('Amount sahi likhein.');
    const [row] = await api('hj_customer_costs', 'POST', { customer_id: S.pcust, description, vendor: g('cv').trim() || null, booking_ref: g('cb') || null, amount, currency, rate_to_pkr: S.pf.R[currency] ?? 1, cost_date: g('cdt') || today() });
    S.pf.costs.unshift(row); S.msg = 'Cost add ho gayi.';
  } else if (a === 'pcdel') {
    if (!confirm('Yeh cost hata dein?')) return true;
    await api(`hj_customer_costs?id=eq.${b.dataset.id}`, 'PATCH', { deleted_at: new Date().toISOString() });
    S.pf.costs = S.pf.costs.filter(x => x.id !== b.dataset.id); S.msg = 'Cost hata di gayi.';
  } else return false;
  return true;
}

/* dictionary page */
function dictPage() {
  const m = DICT.map || {}, k = S.search.toLowerCase();
  const keys = Object.keys(m).filter(x => !k || x.includes(k) || m[x].includes(k)).sort();
  return `<div class="hj-bar"><h1>Urdu Dictionary</h1></div>${DICT.remote ? '' : '<div class="hj-msg hj-err">Dictionary abhi sirf is browser mein save hoti hai. Sab devices ke liye urdu-dictionary.sql Supabase SQL Editor mein run karein.</div>'}
  ${card('Naya lafz', `<div class="hj-grid"><label>English naam / lafz<input class="input" data-dn autocomplete="off"></label><label>اردو<input class="input" dir="rtl" data-du autocomplete="off"></label><div>${btn('dadd', 'Save', 'btn-gold')}</div></div><p>Naam ya hotel ka lafz English mein likhein (jaise Ali, Hilton) aur uska Urdu. Poora jumla bhi likh sakte hain. Invoice/voucher Urdu mein print karte waqt jo lafz nahi milte unka Urdu khud poochha jata hai.</p>`)}
  <div class="hj-card"><input class="input" placeholder="Search" data-search value="${esc(S.search)}"><table><thead><tr><th class="th">English</th><th class="th">اردو</th><th class="th"></th></tr></thead><tbody>${keys.map(x => `<tr><td class="td">${esc(x)}</td><td class="td"><input class="input" dir="rtl" data-dk="${esc(x)}" value="${esc(m[x])}"></td><td class="td"><div class="hj-btns">${btn('dsave', 'Save', 'hj-ghost', `data-k="${esc(x)}"`)}${btn('ddel', 'Delete', 'hj-danger', `data-k="${esc(x)}"`)}</div></td></tr>`).join('') || '<tr><td class="td" colspan="3">Abhi koi lafz nahi.</td></tr>'}</tbody></table></div>`;
}
async function dictAction(a, b) {
  if (a === 'dadd') {
    const en = root().querySelector('[data-dn]').value, ur = root().querySelector('[data-du]').value;
    if (!en.trim() || !ur.trim()) throw new Error('English aur Urdu dono likhein.');
    await dictSave({ [en]: ur }); S.msg = 'Save ho gaya.';
  } else if (a === 'dsave') {
    const i = [...root().querySelectorAll('[data-dk]')].find(x => x.dataset.dk === b.dataset.k);
    if (!i.value.trim()) throw new Error('Urdu likhein.');
    await dictSave({ [b.dataset.k]: i.value }); S.msg = 'Save ho gaya.';
  } else if (a === 'ddel') {
    if (!confirm('Yeh lafz hata dein?')) return true;
    if (DICT.remote) await api(`hj_dict?en=eq.${encodeURIComponent(b.dataset.k)}`, 'DELETE');
    delete DICT.map[b.dataset.k];
    if (!DICT.remote) try { localStorage.setItem('hj_dict', JSON.stringify(DICT.map)); } catch { /* ignore */ }
  } else return false;
  return true;
}

/* ---------- ERP ke andar jorna ---------- */
function inject() {
  document.querySelectorAll('aside nav > div:last-child, .fixed nav > div:last-child').forEach(box => {
    if (box.querySelector('.hj-menu')) return;
    const g = document.createElement('div'); g.className = 'hj-menu mt-1';
    g.innerHTML = `<div class="px-5 py-2 text-xs font-semibold text-gold-soft">Umrah Packages</div>${[['q', 'Umrah Package Quotation'], ['f', 'Finalized Client Package'], ['p', 'Customer Profit / Loss'], ['d', 'Urdu Dictionary / اردو ڈکشنری']].map(([k, t]) => `<a href="${HASH[k]}" data-v="${k}" class="mx-2 block rounded-md px-3 py-1.5 pl-6 text-sm hover:bg-white/10" title="${t}">${t}</a>`).join('')}<div class="px-5 py-2 text-xs font-semibold text-gold-soft">Print language / پرنٹ زبان</div><div class="mx-2 px-3 pb-2"><select class="hj-pl w-full rounded-md bg-white px-2 py-1.5 text-sm text-black" aria-label="Print language">${[['en', 'English'], ['ur', 'اردو'], ['both', 'English + اردو']].map(([k, t]) => `<option value="${k}" ${plGet() === k ? 'selected' : ''}>${t}</option>`).join('')}</select><label class="mt-2 flex items-center gap-2 text-xs text-white"><input type="checkbox" class="hj-dg" ${plDigits() ? 'checked' : ''}> Urdu digits (۱۲۳)</label></div>`;
    g.addEventListener('change', e => { if (e.target.matches('.hj-dg')) { plDigitsSet(e.target.checked); document.querySelectorAll('.hj-dg').forEach(x => (x.checked = e.target.checked)); return; } if (e.target.matches('.hj-pl')) { plSet(e.target.value); document.querySelectorAll('.hj-pl').forEach(x => (x.value = e.target.value)); } });
    g.addEventListener('click', e => {
      const a = e.target.closest('a'); if (!a) return;
      e.preventDefault(); location.hash = HASH[a.dataset.v];
      a.closest('nav').querySelector('[aria-label="Close menu"]')?.offsetParent && a.closest('nav').querySelector('[aria-label="Close menu"]').click();
    });
    box.appendChild(g);
  });
}
async function sync() {
  inject();
  const main = document.querySelector('main');
  const view = main && Object.keys(HASH).find(k => HASH[k] === location.hash) || null;
  let el = root();
  if (!view) { if (el) el.style.display = 'none'; if (!main) { S.view = null; S.q = S.c = S.doc = null; S.dirty = false; S.perms = {}; } return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'hj-app'; document.body.appendChild(el);
    el.addEventListener('click', onClick); el.addEventListener('input', onInput); el.addEventListener('change', onChange);
  }
  const r = main.getBoundingClientRect(), top = Math.max(0, r.top + window.scrollY);
  Object.assign(el.style, { display: 'block', left: r.left + 'px', top: top + 'px', width: r.width + 'px', height: `calc(100dvh - ${top}px)` });
  const side = document.querySelector('.hj-menu');
  if (side) { side.firstElementChild.style.display = side.closest('aside')?.offsetWidth < 100 ? 'none' : ''; }
  if (S.view !== view) {
    Object.assign(S, { pf: null, pcust: '', pq: '', view, mode: 'list', dirty: false, err: '', msg: '', search: '', perms: {} });
    el.innerHTML = '<p>Loading…</p>';
    try { await load(); } catch (e) { S.err = e.message; }
    render(false);
  }
}
/* ERP ke kisi aur menu par click ho to hamari screen band */
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (a && location.hash && Object.values(HASH).includes(location.hash) && !a.closest('.hj-menu') && a.closest('nav, header'))
    history.replaceState(history.state, '', location.pathname + location.search);
}, true);
window.addEventListener('beforeunload', e => { if (S.dirty) e.preventDefault(); });
window.addEventListener('hashchange', sync);
window.addEventListener('resize', sync);
setInterval(sync, 300);
})();
