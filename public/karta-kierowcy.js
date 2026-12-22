/* Emage FLEET — karta kierowcy (kierownik floty): ostatnie 30 dni w jednym oknie.
   Dni pracy z grafiku, tankowania wpisane w aplikacji, spalanie na odcinkach zamkniętych jego tankowaniem,
   złe liczniki, tankowania do wyjaśnienia i podejrzane tankowania z kart. „Edytuj dane” otwiera zwykły formularz. */

let drvCardDays = 30;

function drvCardStats(id, from, to){
  [from, to] = settleClamp(from, to);   // wyniki kierowcy od początku rozliczeń
  const d = byId('drivers', id) || {}, name = d.name || '';
  const days = new Set();
  S.bookings.forEach(b => { if (!crewOf(b).includes(id)) return;
    bkDays(b, from, to).forEach(x => days.add(x)); });   // nocna zmiana = 1 dzień
  const fuel = appFuel().filter(c => (fillDriver(c) || c.driverId)===id && c.date>=from && c.date<=to).sort((a, b) => a.date<b.date ? 1 : -1);
  // spalanie kierowcy = to samo co w Rankingu kierowców (jego km na odcinkach auta × spalanie odcinka)
  let km_ = 0, l = 0; const veh = new Set();
  rkDrvParts(from, to).forEach(p => { if (p.drv===id){ km_ += p.km; l += p.l; veh.add(p.vid); } });
  const estimate=rkEstimates(rkLegs(from,to,false,null,true)).get(id);
  estimate?.vehicles.forEach(vid=>veh.add(vid));
  const bad = name ? badOdometers().filter(x => x.d>=from && x.d<=to && String(x.who || '').includes(name)) : [];
  const flagged = flaggedCosts().filter(c => (fillDriver(c) || c.driverId)===id);
  const susp = typeof fcSuspicious==='function' && name ? fcSuspicious().filter(x => x.lvl==='bad' && x.row.txDate>=from && x.row.txDate<=to && String(fcDriver(x.row, null) || '').includes(name)) : [];
  // usterki i szkody z dni, w których jechał tym autem (wg grafiku)
  const iss = S.issues.filter(i => i.date>=from && i.date<=to && S.bookings.some(b => b.vehicleId===i.vehicleId && crewOf(b).includes(id) && b.from<=i.date && b.to>=i.date)).sort((a, b) => a.date<b.date ? 1 : -1);
  return {...rkSummary(km_,l,estimate),days: days.size, fuel, km: km_, l, rate: km_ >= RK_DRV_MIN_KM ? l / km_ * 100 : null, veh, bad, flagged, susp, iss, acc: iss.filter(i => typeof isAccident==='function' && isAccident(i))};
}

function openDriverCard(id){
  const d = byId('drivers', id); if (!d) return;
  const t = today(), from = addDays(t, -(drvCardDays - 1));
  const s = drvCardStats(id, from, t);
  const now = S.bookings.find(b => holds(b) && crewOf(b).includes(id));
  const sumL = s.fuel.reduce((a, c) => a + Number(c.liters || 0), 0), sumA = s.fuel.reduce((a, c) => a + Number(c.amount || 0), 0);
  const fact = (l, v, cls = '') => `<div><span class="label">${l}</span><b class="${cls}">${v}</b></div>`;
  const rateCls = s.rate == null ? '' : s.rate > THEFT_RATE ? 'neg' : '';
  editing = {col:'driver-card', id, base:{}, special: () => { closeForm(); openForm('drivers', id); }};
  $('#dlg-title').textContent = d.name;
  $('#dlg-body').innerHTML = `<div class="field full dc-top">
      <span class="muted">${esc([d.phone, d.categories ? 'kat. ' + d.categories : ''].filter(Boolean).join(' · ')) || 'brak telefonu'}</span>
      ${typeof canResp==='function' && canResp() ? `<button class="small ghost" data-resp-drv="${esc(id)}">${ic('truck')}Busy: ${esc(S.vehicles.filter(v => respOf(v).includes(id) && v.status!=='wycofany').map(v => v.plate).join(', ') || 'przypisz')}</button>` : ''}
      <button class="small" data-drv-hist="${esc(id)}">${ic('hist')}Pełna historia</button>
      ${me && me.role==='floty' && !viewAs && d.active!==false ? `<button class="small ghost" data-viewas="${esc(id)}" title="Zobacz aplikację tak, jak widzi ją ten kierowca – bez możliwości zmian">${ic('eye')}Podgląd jako kierowca</button>` : ''}
      ${d.phone && P().manage ? `<a class="btn small" href="tel:${esc(String(d.phone).replace(/\s/g, ''))}">${ic('phone')}Zadzwoń</a>` : ''}
    </div>
    ${now ? `<div class="field full"><div class="notice"><span>Teraz: <b>${esc(byId('vehicles', now.vehicleId)?.plate || '')}</b>${now.routeId ? ' · ' + esc(rLabel(now.routeId)) : ''}</span></div></div>` : ''}
    <div class="field full"><div class="seg dc-range">${[30, 90].map(n => `<button type="button" class="${drvCardDays===n ? 'on' : ''}" data-dc-days="${n}" data-dc-id="${esc(id)}">${n} dni</button>`).join('')}</div></div>
    <div class="field full facts dc-facts">
      ${fact('Dni pracy (grafik)', s.days)}
      ${fact('Tankowania', `${s.fuel.length} · ${fl(sumL)}`)}
      ${fact(s.estKm?'Łącznie z szacunkiem':'Łącznie z pomiarów', s.overall==null?'—':(s.estKm?'≈ ':'')+s.overall.toFixed(1).replace('.',',')+' l/100 km')}
      ${fact('Szacunek wg km', s.estKm ? Math.round(s.estKm)+' km · '+fl(s.estL) : '—')}
      ${fact('Pomiar od 500 km', s.rate != null ? `${s.rate.toFixed(1).replace('.', ',')} l/100` : '—', rateCls)}
      ${fact('Km pomiaru', s.km ? new Intl.NumberFormat('pl-PL').format(Math.round(s.km)) + ' km' : '—')}
      ${fact('Złe liczniki', s.bad.length, s.bad.length ? 'neg' : '')}
      ${fact('Do wyjaśnienia', s.flagged.length + s.susp.length, s.flagged.length + s.susp.length ? 'neg' : '')}
      ${fact('Usterki / szkody', `${s.iss.length - s.acc.length} / ${s.acc.length}`, s.acc.length ? 'neg' : '')}
    </div>
    ${s.rate != null && s.rate > THEFT_RATE ? `<div class="field full"><div class="notice err"><span>Spalanie powyżej ${String(THEFT_RATE).replace('.', ',')} l/100 km na odcinkach, które zamknął jego tankowaniem – sprawdź w Paliwo → Miesiąc do miesiąca.</span></div></div>` : ''}
    ${s.bad.length ? `<div class="field full"><span class="label">Złe liczniki</span>${s.bad.slice(0, 5).map(x => `<div class="mini"><span class="num">${fdate(x.d)}</span><span>${vPlate(x.vid)}</span><span class="mini-r num">${km(x.odo)} <span class="pill warn">${esc(x.kind)}</span></span></div>`).join('')}</div>` : ''}
    ${s.susp.length ? `<div class="field full"><span class="label">Podejrzane tankowania z kart</span>${s.susp.slice(0, 5).map(x => `<div class="mini"><span class="num">${fdate(x.row.txDate)}</span><span>${vPlate(x.row.vehicleId)}</span><span class="mini-r"><span class="pill warn">${esc(x.why[0])}</span></span></div>`).join('')}</div>` : ''}
    ${s.iss.length ? `<div class="field full"><span class="label">Usterki i szkody w jego dniach jazdy</span>${s.iss.slice(0, 6).map(i => `<div class="mini"><span class="num">${fdate(i.date)}</span><span>${esc(i.title)}<span class="sub">${esc(byId('vehicles', i.vehicleId)?.plate || '')}</span></span><span class="mini-r">${isAccident(i) ? '<span class="pill bad">szkoda</span>' : `<span class="pill">${esc({nowe:'nowe', naprawa:'w naprawie', naprawione:'naprawione'}[i.status] || i.status)}</span>`}</span></div>`).join('')}</div>` : ''}
    <div class="field full"><span class="label">Ostatnie tankowania</span>${s.fuel.slice(0, 8).map(c => `<div class="mini"><span class="num">${fdate(c.date)}</span><span>${vPlate(c.vehicleId)}</span><span class="mini-r num">${fl(c.liters)} · ${fm(c.amount)}</span></div>`).join('') || '<span class="muted small">Brak tankowań w tym okresie.</span>'}</div>`;
  $('#dlg-save').textContent = canEditDoc('drivers', d) ? 'Edytuj dane' : 'Zamknij';
  if (!canEditDoc('drivers', d)) editing.special = () => closeForm();
  $('#dlg-del').hidden = true;
  $('#scrim').hidden = false;
}
document.addEventListener('click', e => {
  const r = e.target.closest('[data-dc-days]');
  if (r){ drvCardDays = Number(r.dataset.dcDays); openDriverCard(r.dataset.dcId); return; }
  const t = e.target.closest('[data-drv-card]');
  if (t && !e.target.closest('a,button')){ openDriverCard(t.dataset.drvCard); }
});
