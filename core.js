/* ADW core: shared by the page and the calendar feed worker. Pure functions, no DOM. */
const ADW = (() => {
  const ZONES = {ET:'America/New_York',EST:'America/New_York',EDT:'America/New_York',CT:'America/Chicago',CST:'America/Chicago',CDT:'America/Chicago',MT:'America/Denver',MST:'America/Denver',PT:'America/Los_Angeles',PST:'America/Los_Angeles',PDT:'America/Los_Angeles',HT:'Pacific/Honolulu',CET:'Europe/Paris',CEST:'Europe/Paris',GMT:'Europe/London',BST:'Europe/London',UK:'Europe/London',UTC:'UTC',AOE:'Etc/GMT+12',HKT:'Asia/Hong_Kong',CN:'Asia/Shanghai',JST:'Asia/Tokyo',AEST:'Australia/Sydney',AEDT:'Australia/Sydney'};
  const pad = n => String(n).padStart(2, '0');
  function zoneOf(tz){ return ZONES[String(tz || 'ET').toUpperCase().trim()] || 'America/New_York'; }
  function zoneOffset(ms, zone){
    const f = new Intl.DateTimeFormat('en-US', {timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'});
    const p = {}; f.formatToParts(new Date(ms)).forEach(x => p[x.type] = x.value);
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - ms;
  }
  /* returns [h, m] or null when no usable time is posted */
  function parseTime(t){
    if(!t) return null;
    const s = String(t).trim().toLowerCase();
    if(s === 'noon') return [12, 0];
    if(s === 'midnight') return [23, 59];
    const m = s.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/);
    if(!m) return null;
    let h = +m[1]; const mi = +(m[2] || 0); const ap = (m[3] || '').replace(/\./g, '');
    if(ap === 'pm' && h < 12) h += 12; if(ap === 'am' && h === 12) h = 0;
    if(h > 23 || mi > 59) return null;
    return [h, mi];
  }
  /* the cut-off instant. No posted time: end of that day in the organizer's zone. */
  function dlMs(d){
    if(!d || !d.date || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return null;
    const [y, mo, da] = d.date.split('-').map(Number);
    const [h, mi] = parseTime(d.time) || [23, 59];
    const zone = zoneOf(d.tz);
    const guess = Date.UTC(y, mo - 1, da, h, mi);
    let ms = guess - zoneOffset(guess, zone);
    ms = guess - zoneOffset(ms, zone);
    return ms;
  }
  function addYears(s, k){
    if(!s || !k) return s;
    const [y, m, d] = s.split('-').map(Number);
    const dd = (m === 2 && d === 29) ? 28 : d;
    return `${y + k}-${pad(m)}-${pad(dd)}`;
  }
  /* One meeting -> its next deadline. When every deadline of the stored cycle has
     passed, the whole cycle is moved forward by `every` years (default 1) and marked
     estimated, so the list never runs empty. */
  function view(it, now){
    const every = Math.max(1, +it.every || 1);
    const base = (it.deadlines || []).map(d => ({...d, ms: dlMs(d)})).filter(d => d.ms != null).sort((a, b) => a.ms - b.ms);
    if(!base.length) return {it, ds: [], next: null, k: 0, est: true, cycle: it.cycle || '', meeting_start: it.meeting_start, meeting_end: it.meeting_end, city: it.city};
    let k = 0, ds = base;
    if(it.once && !ds.some(d => d.ms >= now)) return {it, ds, next: null, k: 0, est: false, cycle: it.cycle || '', meeting_start: it.meeting_start, meeting_end: it.meeting_end, city: it.city};
    while(!ds.some(d => d.ms >= now) && k < 20){
      k += every;
      ds = base.map(d => { const nd = {...d, date: addYears(d.date, k), status: 'estimated', basis: d.date}; nd.ms = dlMs(nd); return nd; });
    }
    const next = ds.find(d => d.ms >= now) || null;
    const nc = it.next_cycle;
    const nx = (k > 0 && nc && (it.cycle && nc.cycle ? +it.cycle + k === +nc.cycle : k === every)) ? nc : null;
    const cyc = nx && nx.cycle ? nx.cycle : (it.cycle ? String(+it.cycle + k) : '');
    return {
      it, ds, next, k,
      short: (k > 0 && it.cycle && cyc) ? String(it.short).replace(String(it.cycle), cyc) : it.short,
      est: !next || next.status === 'estimated',
      cycle: nx && nx.cycle ? nx.cycle : (it.cycle ? String(+it.cycle + k) : ''),
      meeting_start: nx && nx.meeting_start ? nx.meeting_start : addYears(it.meeting_start, k),
      meeting_end: nx && nx.meeting_end ? nx.meeting_end : addYears(it.meeting_end, k),
      meeting_known: k === 0 || !!(nx && nx.meeting_start),
      city: nx && nx.city ? nx.city : (k === 0 ? it.city : (it.city ? it.city + ' (last time)' : '')),
      lastClosed: k > 0 ? base[base.length - 1] : null
    };
  }
  const KIND = {'Abstract':'Abstract', 'Late-breaking':'Late-breaking abstract', 'Poster only':'Poster abstract', 'Short talk':'Short-talk abstract', 'Application':'Application', 'Placeholder':'Late-breaking placeholder', 'Trials in progress':'Trials-in-progress abstract', 'Trial results':'Practice-changing trial abstract'};
  const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const icsUTC = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const icsEsc = s => String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  function fold(line){
    const out = []; let cur = '';
    for(const ch of line){
      const bytes = new TextEncoder().encode(cur + ch).length;
      if(bytes > (out.length ? 74 : 75)){ out.push(cur); cur = ch; } else cur += ch;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  /* calendar event for one deadline of one meeting view */
  function event(v, d, nowMs){
    const it = v.it, est = d.status === 'estimated';
    const tm = parseTime(d.time);
    const kind = KIND[d.kind] || d.kind || 'Abstract';
    const title = `${est ? 'Estimated: ' : ''}${kind} due, ${v.short || it.short}`;
    const posted = `${d.date}${tm ? ', ' + d.time + ' ' + (d.tz || '') : ' (time not posted)'}`;
    const desc = [it.name, `Deadline: ${posted}.`,
      est ? `Estimated from the ${String(d.basis || d.date).slice(0, 4)} date. The new date is not posted yet. Check the meeting page.` : 'Posted on the meeting page.',
      d.note || '', it.url || ''].filter(Boolean).join('\n');
    const L = ['BEGIN:VEVENT',
      `UID:${slug(it.id)}-${slug(d.kind || 'abstract')}-${v.cycle || d.date.slice(0, 4)}@abstract-deadline-watch`,
      `DTSTAMP:${icsUTC(nowMs)}`,
      `SEQUENCE:${Math.floor((nowMs - Date.UTC(2026, 0, 1)) / 60000)}`];
    if(tm && !est){
      L.push(`DTSTART:${icsUTC(d.ms - 30 * 60000)}`, `DTEND:${icsUTC(d.ms)}`);
    } else {
      const [y, m, dd] = d.date.split('-').map(Number);
      const nx = new Date(Date.UTC(y, m - 1, dd + 1));
      L.push(`DTSTART;VALUE=DATE:${d.date.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${nx.getUTCFullYear()}${pad(nx.getUTCMonth() + 1)}${pad(nx.getUTCDate())}`);
    }
    L.push(`SUMMARY:${icsEsc(title)}`, `DESCRIPTION:${icsEsc(desc)}`);
    if(it.url) L.push(`URL:${icsEsc(it.url)}`);
    if(v.city) L.push(`LOCATION:${icsEsc(v.city)}`);
    L.push('TRANSP:TRANSPARENT', `CATEGORIES:${icsEsc([it.area, it.group].filter(Boolean).join(','))}`);
    const allDay = !(tm && !est);
    [[allDay ? '-P6DT15H' : '-P7D', 'in 7 days'], [allDay ? '-PT15H' : '-P1D', 'tomorrow']].forEach(([trig, when]) => {
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc((v.short || it.short) + ' ' + kind.toLowerCase() + ' due ' + when)}`, `TRIGGER:${trig}`, 'END:VALARM');
    });
    L.push('END:VEVENT');
    return L;
  }
  /* the feed: every meeting's open deadlines in its current (or projected) cycle,
     plus the following projected cycle, so a subscribed calendar always looks a year ahead */
  function calendar(items, opts){
    const now = opts && opts.now || Date.now();
    const name = (opts && opts.name) || 'Abstract deadlines';
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Abstract Deadline Watch//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${icsEsc(name)}`, 'X-WR-CALDESC:Abstract submission deadlines for urology\\, oncology and cancer biology meetings',
      'REFRESH-INTERVAL;VALUE=DURATION:PT12H', 'X-PUBLISHED-TTL:PT12H'];
    const seen = new Set();
    items.forEach(it => {
      const v = view(it, now);
      if(!v.next) return;
      v.ds.filter(d => d.ms >= now - 864e5).forEach(d => { const e = event(v, d, now); if(!seen.has(e[1])){ seen.add(e[1]); L.push(...e); } });
      if(opts && opts.single) return;
      const v2 = view(it, Math.max(...v.ds.map(d => d.ms)) + 1);
      if(v2.next && v2.next.ms - now < 400 * 864e5) v2.ds.forEach(d => { const e = event(v2, d, now); if(!seen.has(e[1])){ seen.add(e[1]); L.push(...e); } });
    });
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  return {ZONES, zoneOf, parseTime, dlMs, addYears, view, KIND, slug, calendar, event, icsUTC};
})();
