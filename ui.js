(function(){
  const $ = s => document.querySelector(s);
  const readJSON = (id, d) => { try { return JSON.parse(document.getElementById(id).textContent) || d; } catch(e){ return d; } };
  let items = readJSON('deadline-data', []);
  const META = readJSON('deadline-meta', {});
  const ORIGIN = /^https?:/.test(location.protocol) && !/claude|claudeusercontent/.test(location.hostname) ? location.origin : '';
  const FEED = META.feed || ORIGIN;
  const CANON = META.canonical || ORIGIN;
  const LS = {
    get(k, d){ try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch(e){ return d; } },
    set(k, v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} }
  };
  const AREAS = ['All', 'Urology', 'Oncology', 'Basic science'];
  const ACLS = {'Urology':'uro', 'Oncology':'onc', 'Basic science':'basic'};
  const GLYPH = {'Urology':'■', 'Oncology':'●', 'Basic science':'▲'};
  const WINS = [['all','Any time'], ['30','30 days'], ['90','90 days'], ['182','6 months']];
  let F = Object.assign({area:'All', group:'', q:'', win:'all', starred:false, more:false}, LS.get('adw-f', {}));
  if(!AREAS.includes(F.area)) F.area = 'All';
  if(!WINS.some(w => w[0] === F.win)) F.win = 'all';
  let stars = new Set(LS.get('adw-stars', []));
  let canWrite = false, artifactNs = null, editingId = null, delArmed = false;
  const VTZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e){ return 'America/Los_Angeles'; } })();
  const DAY = 864e5;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';
  const fmtDate = (s, withYear = true) => { if(!s) return ''; const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y, m-1, d)).toLocaleDateString('en-US', {timeZone:'UTC', weekday:'short', month:'short', day:'numeric', ...(withYear ? {year:'numeric'} : {})}); };
  const fmtShort = s => { if(!s) return ''; const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y, m-1, d)).toLocaleDateString('en-US', {timeZone:'UTC', month:'short', day:'numeric'}); };
  const fmtLocal = ms => new Intl.DateTimeFormat('en-US', {timeZone:VTZ, weekday:'short', month:'short', day:'numeric', hour:'numeric', minute:'2-digit', timeZoneName:'short'}).format(new Date(ms));
  function meetRange(v){
    if(!v.meeting_start) return '';
    const [y1] = v.meeting_start.split('-'); const e = v.meeting_end && v.meeting_end !== v.meeting_start ? v.meeting_end : '';
    const pre = v.meeting_known ? '' : 'about ';
    if(!e) return pre + fmtShort(v.meeting_start) + ', ' + y1;
    const [y2] = e.split('-');
    return pre + fmtShort(v.meeting_start) + (y1 !== y2 ? ', ' + y1 : '') + ' – ' + fmtShort(e) + ', ' + y2;
  }
  function urg(v, now){
    if(!v.next || v.est) return 'u-est';
    const d = v.next.ms - now;
    if(d <= 7*DAY) return 'u-now';
    if(d <= 14*DAY) return 'u-soon';
    return 'u-later';
  }
  function countParts(ms, now, est){
    const d = ms - now;
    if(d < 0) return {n:'0', unit:'closed', unitlong:'closed'};
    if(d < 48*36e5){ const h = Math.floor(d/36e5), m = Math.floor(d%36e5/6e4); return {n:String(h), unit: h === 1 ? 'hour' : 'hours', unitlong: `${h === 1 ? 'hour' : 'hours'} · ${m} min`}; }
    const days = Math.floor(d/DAY), h = Math.floor(d%DAY/36e5);
    return {n:(est ? '~' : '') + days, unit: days === 1 ? 'day' : 'days', unitlong: est ? 'days (estimated)' : `${days === 1 ? 'day' : 'days'} · ${h} h`};
  }
  const posted = d => `${fmtDate(d.date)}, ${ADW.parseTime(d.time) ? esc(d.time) + ' ' + esc(d.tz || '') : 'time not posted'}`;
  const kindName = d => ADW.KIND[d.kind] || d.kind || 'Abstract';

  /* ---------- data views ---------- */
  function allViews(now){ return items.map(it => ADW.view(it, now)).filter(v => v.next).sort((a, b) => a.next.ms - b.next.ms); }
  function matches(v, now, ignoreArea){
    const it = v.it;
    if(!ignoreArea && F.area !== 'All' && it.area !== F.area) return false;
    if(!ignoreArea && F.group && it.group !== F.group) return false;
    if(!F.more && it.relevance === 'other') return false;
    if(F.starred && !stars.has(it.id)) return false;
    if(F.win !== 'all' && v.next.ms - now > +F.win * DAY) return false;
    if(F.q){
      const hay = [it.short, it.name, v.city, it.city, it.group, it.area, it.note, (it.tags || []).join(' ')].join(' ').toLowerCase();
      if(!F.q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.includes(w))) return false;
    }
    return true;
  }
  const saveF = () => LS.set('adw-f', F);

  /* ---------- calendar links ---------- */
  function evTimes(v, d){
    const tm = ADW.parseTime(d.time);
    if(tm && d.status !== 'estimated') return {timed:true, s:d.ms - 30*6e4, e:d.ms};
    const [y,m,dd] = d.date.split('-').map(Number); const nx = new Date(Date.UTC(y, m-1, dd+1));
    return {timed:false, s:d.date, e:`${nx.getUTCFullYear()}-${String(nx.getUTCMonth()+1).padStart(2,'0')}-${String(nx.getUTCDate()).padStart(2,'0')}`};
  }
  function evText(v, d){
    const est = d.status === 'estimated';
    const title = `${est ? 'Estimated: ' : ''}${kindName(d)} due, ${v.short}`;
    const body = `${v.it.name}\nDeadline: ${d.date}${ADW.parseTime(d.time) ? ', ' + d.time + ' ' + (d.tz || '') : ' (time not posted)'}\n${est ? 'Estimated from last year. Check the meeting page.\n' : ''}${v.it.url || ''}`;
    return {title, body};
  }
  function gcal(v, d){
    const t = evTimes(v, d), x = evText(v, d);
    const dates = t.timed ? `${ADW.icsUTC(t.s)}/${ADW.icsUTC(t.e)}` : `${t.s.replace(/-/g,'')}/${t.e.replace(/-/g,'')}`;
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(x.title)}&dates=${dates}&details=${encodeURIComponent(x.body)}&location=${encodeURIComponent(v.city || '')}`;
  }
  function olook(v, d, host){
    const t = evTimes(v, d), x = evText(v, d);
    const iso = ms => new Date(ms).toISOString().replace(/\.\d{3}/, '');
    const q = t.timed ? `startdt=${iso(t.s)}&enddt=${iso(t.e)}` : `startdt=${t.s}&enddt=${t.e}&allday=true`;
    return `https://${host}/calendar/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent&subject=${encodeURIComponent(x.title)}&${q}&body=${encodeURIComponent(x.body)}&location=${encodeURIComponent(v.city || '')}`;
  }
  function calMenu(v, right){
    const d = v.next;
    const apple = FEED ? `<a href="${esc(FEED.replace(/^https:/, 'webcal:') + '/m/' + v.it.id + '.ics')}" target="_blank" rel="noopener">Apple Calendar or iPhone <small>.ics</small></a>` : '';
    return `<details class="pop"><summary class="ibtn" title="Add to calendar" aria-label="Add ${esc(v.short)} to calendar">${ICON.cal}</summary>
      <div class="panel${right ? ' right' : ''}"><p><b>${esc(kindName(d))} due, ${esc(v.short)}</b><br>${posted(d)}${d.status === 'estimated' ? ' (estimated)' : ''}</p>
      <div class="opts">
        <a href="${esc(gcal(v, d))}" target="_blank" rel="noopener">Google Calendar <small>opens a new tab</small></a>
        <a href="${esc(olook(v, d, 'outlook.office.com'))}" target="_blank" rel="noopener">Outlook (work or school) <small>opens a new tab</small></a>
        <a href="${esc(olook(v, d, 'outlook.live.com'))}" target="_blank" rel="noopener">Outlook.com <small>opens a new tab</small></a>
        ${apple}
      </div><p>Adds this one deadline. To get every deadline as its own calendar, use <b>Subscribe</b> at the top.</p></div></details>`;
  }
  function subscribePanel(){
    if(!FEED) return '';
    const areaQ = F.area !== 'All' ? `?area=${({'Urology':'urology','Oncology':'oncology','Basic science':'basic'})[F.area]}` : '';
    const feeds = [['All meetings', `${FEED}/abstract-deadlines.ics`]];
    if(areaQ) feeds.push([`${F.area} only`, `${FEED}/abstract-deadlines.ics${areaQ}`]);
    const blocks = feeds.map(([label, url]) => {
      const web = url.replace(/^https:/, 'webcal:');
      return `<div class="eyebrow">${esc(label)}</div><div class="opts">
        <a href="${esc(web)}" target="_blank" rel="noopener">Apple Calendar or iPhone</a>
        <a href="${esc('https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(web))}" target="_blank" rel="noopener">Google Calendar</a>
        <a href="${esc('https://outlook.office.com/calendar/addfromweb?url=' + encodeURIComponent(url) + '&name=' + encodeURIComponent('Abstract deadlines'))}" target="_blank" rel="noopener">Outlook (work or school)</a>
        <a href="${esc('https://outlook.live.com/calendar/addfromweb?url=' + encodeURIComponent(url) + '&name=' + encodeURIComponent('Abstract deadlines'))}" target="_blank" rel="noopener">Outlook.com</a>
        <button type="button" data-copy="${esc(url)}">Copy the calendar address <small>for other apps</small></button></div>`;
    }).join('');
    return `<details class="pop" id="sub-pop"><summary class="btn line small">${ICON.cal} Subscribe in your calendar</summary>
      <div class="panel right"><p>This adds a separate calendar called <b>Abstract deadlines</b>. It updates by itself, and each deadline has reminders 7 days and 1 day before (Apple and Outlook). You can hide or remove it any time. Google refreshes it about twice a day.</p>${blocks}</div></details>`;
  }

  /* ---------- icons ---------- */
  const ICON = {
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>',
    mark: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect width="20" height="20" rx="4" fill="var(--accent)"/><path d="M4 13h12M11 6v7" stroke="var(--paper)" stroke-width="1.6" stroke-linecap="round"/><circle cx="11" cy="13" r="2.2" fill="var(--paper)"/></svg>'
  };

  /* ---------- render ---------- */
  function render(){
    const now = Date.now();
    const views = allViews(now);
    const vis = views.filter(v => matches(v, now));
    const zone = (() => { try { return new Intl.DateTimeFormat('en-US', {timeZoneName:'long'}).formatToParts(new Date()).find(p => p.type === 'timeZoneName').value.replace(/ (Standard|Daylight) Time$/, ' time'); } catch(e){ return VTZ; } })();
    const root = $('#root');
    root.innerHTML = `
      <header class="top gut"><div class="brand">${ICON.mark}<h1>Abstract Deadline Watch</h1></div>
        ${META.creditName ? `<p class="byline">Made by ${META.creditUrl ? `<a href="${esc(META.creditUrl)}" target="_blank" rel="noopener">${esc(META.creditName)}</a>` : esc(META.creditName)}</p>` : ''}
        <div class="topr"><span class="today">${esc(new Date(now).toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric'}))}<span class="tz"> · ${esc(zone)}</span></span>
          ${subscribePanel()}<button class="btn quiet small" type="button" id="copy-list">Copy list</button>${canWrite ? '<button class="btn quiet small" type="button" id="add-btn">Add a meeting</button>' : ''}</div></header>
      ${heroHtml(vis, now)}
      <div class="fbar gut" role="search">${filterHtml(views, vis, now)}</div>
      <div class="gut"><div id="editor-slot"></div><div id="body">${bodyHtml(vis, now)}</div></div>
      ${footHtml()}`;
    if(editingId != null) renderEditor();
    layout();
  }
  function renderBody(){
    const now = Date.now();
    const views = allViews(now), vis = views.filter(v => matches(v, now));
    $('#body').innerHTML = bodyHtml(vis, now);
    const cl = $('#count-line'); if(cl) cl.textContent = countText(vis, views, now);
    layout();
  }
  function countText(vis, views){ return `${vis.length} of ${views.length}`; }
  const dayDate = s => { const [y,m,d] = s.split('-').map(Number); return new Date(Date.UTC(y, m-1, d)).toLocaleDateString('en-US', {timeZone:'UTC', weekday:'short', month:'short', day:'numeric'}); };
  const localTime = ms => new Intl.DateTimeFormat('en-US', {timeZone:VTZ, weekday:'short', hour:'numeric', minute:'2-digit', timeZoneName:'short'}).format(new Date(ms));
  function timeLine(d){ return ADW.parseTime(d.time) ? `${esc(d.time)} ${esc(d.tz || '')}` : '<span class="np">time not posted</span>'; }
  function sameAsLocal(d){
    if(!ADW.parseTime(d.time)) return true;
    try { return ADW.zoneOf(d.tz) === VTZ || new Intl.DateTimeFormat('en-US', {timeZone:ADW.zoneOf(d.tz), timeZoneName:'short'}).format(new Date(d.ms)).split(' ').pop() === new Intl.DateTimeFormat('en-US', {timeZone:VTZ, timeZoneName:'short'}).format(new Date(d.ms)).split(' ').pop(); } catch(e){ return false; }
  }

  function heroHtml(vis, now){
    const pool = vis.filter(v => v.it.relevance !== 'other');
    const hv = pool.find(v => !v.est) || pool[0];
    const in30 = vis.filter(v => v.next.ms - now <= 30*DAY).length;
    if(!hv) return `<section class="hero"><div class="hero-in gut"><div class="lead"><div class="eyebrow">Next deadline</div><div class="empty">No meetings match these filters.</div></div></div></section>`;
    const d = hv.next, c = countParts(d.ms, now, hv.est), u = urg(hv, now);
    const url = safeUrl(hv.it.url);
    return `<section class="hero" aria-label="Next deadline"><div class="hero-in gut">
      <div class="lead ${u}">
        <div class="eyebrow">Next deadline${d.kind && d.kind !== 'Abstract' ? ' · ' + esc(kindName(d)) : ''}</div>
        <div class="count-row"><span class="count" data-ms="${d.ms}" data-est="${hv.est ? 1 : 0}" data-part="n">${esc(c.n)}</span><span class="count-unit" data-ms="${d.ms}" data-est="${hv.est ? 1 : 0}" data-part="unitlong">${esc(c.unitlong)}</span></div>
        <div class="mtitle">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(hv.short)}&nbsp;<span class="arr" aria-hidden="true">↗</span><span class="sr"> (opens in a new tab)</span></a>` : esc(hv.short)}</div>
        <div class="mfull">${esc(hv.it.name)}</div>
        <div class="when"><b>${esc(dayDate(d.date))}</b> · ${timeLine(d)}${sameAsLocal(d) ? '' : ` <span class="muted nw">(${esc(localTime(d.ms))})</span>`}</div>
        <div class="acts">${url ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open the abstract page ↗</a>` : ''}${calMenuBtn(hv)}</div>
      </div>
      <div class="ruler-wrap"><div class="eyebrow rhead"><span>Next 30 days</span><span class="stats">${in30} deadline${in30 === 1 ? '' : 's'} · ${vis.length - in30} later</span></div><div class="ruler" id="ruler"></div></div>
    </div></section>`;
  }
  function calMenuBtn(v){
    return calMenu(v, false).replace('<summary class="ibtn"', '<summary class="btn line"').replace(ICON.cal + '</summary>', ICON.cal + ' Add to calendar</summary>');
  }
  function filterHtml(views, vis, now){
    const base = views.filter(v => (F.more || v.it.relevance !== 'other'));
    const nArea = a => base.filter(v => a === 'All' || v.it.area === a).length;
    const seg = AREAS.map(a => `<button type="button" data-area="${a}" aria-pressed="${F.area === a}">${a !== 'All' ? `<span class="g-${ACLS[a]}" aria-hidden="true">${GLYPH[a]}</span>` : ''}${a}<span class="n">${nArea(a)}</span></button>`).join('');
    const inArea = base.filter(v => F.area === 'All' || v.it.area === F.area);
    const groups = [...new Set(inArea.map(v => v.it.group).filter(Boolean))].sort();
    const gchips = (F.area !== 'All' && groups.length > 1) ? [`<button class="tog" type="button" data-group="" aria-pressed="${!F.group}">All groups</button>`].concat(groups.map(g => `<button class="tog" type="button" data-group="${esc(g)}" aria-pressed="${F.group === g}">${esc(g)}</button>`)).join('') : '';
    const win = WINS.map(([k, l]) => `<button type="button" data-win="${k}" aria-pressed="${F.win === k}">${l}</button>`).join('');
    return `<div class="frow"><label class="search">${ICON.search}<span class="sr">Search meetings</span><input id="q" type="search" placeholder="${matchMedia('(max-width:44em)').matches ? 'Search' : 'Search a meeting, city or topic'}" value="${esc(F.q)}" autocomplete="off"><span class="count-line" id="count-line">${countText(vis, views, now)}</span></label>
      <div class="seg" role="group" aria-label="Field">${seg}</div>
      <div class="seg" role="group" aria-label="Deadline within">${win}</div>
      <button class="tog" type="button" id="starred" aria-pressed="${F.starred}">★ Starred${stars.size ? ' (' + stars.size + ')' : ''}</button>
      <button class="tog" type="button" id="more" aria-pressed="${F.more}">Show all ${views.length}</button>
      ${(F.q || F.area !== 'All' || F.group || F.win !== 'all' || F.starred || F.more) ? '<button class="linkbtn" type="button" id="clear">Clear</button>' : ''}</div>
      ${gchips ? `<div class="groups" role="group" aria-label="Group">${gchips}</div>` : ''}`;
  }

  function bodyHtml(vis, now){
    if(!vis.length) return `<div class="empty">No meetings match these filters. <button class="linkbtn" type="button" id="clear2">Clear filters</button></div>`;
    let html = `<div class="ledger" id="ledger"><div class="lhead"><div class="daysh">Days</div><div class="mh">Meeting</div><div>Deadline</div><div class="meeth">Dates &amp; place</div><div></div></div>`;
    const groups = {};
    vis.forEach(v => { const k = new Date(v.next.ms).toLocaleDateString('en-US', {timeZone:VTZ, month:'long', year:'numeric'}); (groups[k] = groups[k] || []).push(v); });
    Object.keys(groups).forEach(k => {
      html += `<div class="mrow"><h3>${esc(k)}</h3><span class="n">${groups[k].length}</span></div>`;
      groups[k].forEach(v => { html += rowHtml(v, now); });
    });
    return html + '</div>';
  }
  function rowHtml(v, now){
    const it = v.it, d = v.next, u = urg(v, now), c = countParts(d.ms, now, v.est);
    const url = safeUrl(it.url), fa = ACLS[it.area] || 'onc';
    const name = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(v.short)}<span class="arr" aria-hidden="true">&nbsp;↗</span><span class="sr"> (opens in a new tab)</span></a>` : esc(v.short);
    const upcoming = v.ds.filter(x => x !== d && x.ms >= now);
    const closedNow = v.ds.filter(x => x.ms < now);
    const tags = [];
    if(d.kind && d.kind !== 'Abstract') tags.push(`<span class="tag kind">${esc(kindName(d))}</span>`);
    if(v.est) tags.push(`<span class="tag est">Estimated${d.basis ? ' from ' + esc(d.basis.slice(0, 4)) : ''}</span>`);
    tags.push(`<span class="tag">${esc(it.group || it.area)}</span>`);
    const noteBits = [];
    if(closedNow.length) noteBits.push(closedNow.map(x => `${kindName(x)} closed ${fmtShort(x.date)}.`).join(' '));
    if(v.lastClosed) noteBits.push(`Last deadline closed ${fmtShort(v.lastClosed.date)}, ${v.lastClosed.date.slice(0, 4)}.`);
    if(it.note) noteBits.push(it.note);
    const note = noteBits.join(' ');
    const full = it.name && it.name !== it.short && it.name !== v.short ? it.name : '';
    return `<article class="lrow ${u}" id="${esc(it.id)}" tabindex="-1">
      <div class="days" data-ms="${d.ms}" data-est="${v.est ? 1 : 0}" data-part="days">${daysHtml(c)}</div>
      <div class="mcell">
        <div class="mark"><button class="star" type="button" data-star="${esc(it.id)}" aria-pressed="${stars.has(it.id)}" aria-label="Star ${esc(v.short)}">★</button><span class="glyph g-${fa}" title="${esc(it.area)}">${GLYPH[it.area] || ''}</span></div>
        <div class="mbody">
          <div class="mline"><h4 class="mname">${name}</h4>${full ? `<span class="mfull" title="${esc(full)}">${esc(full)}</span>` : ''}</div>
          <div class="tags">${tags.join('')}</div>
          <div class="meet-inline">${esc(meetRange(v))}${v.city ? ' · ' + esc(v.city) : ''}</div>
          ${note ? `<p class="note" title="${esc(note)}">${esc(note)}</p>` : ''}
        </div>
      </div>
      <div class="dl"><div class="d1"><b>${esc(dayDate(d.date))}</b> <span class="t">${timeLine(d)}</span></div>
        ${sameAsLocal(d) ? '' : `<div class="loc">${esc(localTime(d.ms))}</div>`}
        ${upcoming.map(x => `<div class="other">${esc(kindName(x))} · ${esc(fmtShort(x.date))}</div>`).join('')}</div>
      <div class="meet">${esc(meetRange(v))}${v.city ? `<div class="city">${esc(v.city)}</div>` : ''}</div>
      <div class="racts">${calMenu(v, true)}<button class="ibtn" type="button" data-share="${esc(it.id)}" title="Copy a link to this meeting" aria-label="Copy a link to ${esc(v.short)}">${ICON.link}</button>${canWrite ? `<button class="ibtn" type="button" data-edit="${esc(it.id)}" title="Edit" aria-label="Edit ${esc(v.short)}">${ICON.edit}</button>` : ''}</div>
    </article>`;
  }
  function daysHtml(c){ return `<b>${esc(c.n)}</b><small>${esc(c.unit)}</small>`; }
  function footHtml(){
    return `<footer class="foot gut">
      <div class="legend"><span><b class="g-uro">■</b> Urology</span><span><b class="g-onc">●</b> Oncology</span><span><b class="g-basic">▲</b> Basic science</span>
        <span><i style="background:var(--now)"></i>7 days or less</span><span><i style="background:var(--soon)"></i>14 days or less</span><span><i class="estdot"></i>Estimated</span></div>
      <div><p>Every date links to the meeting's own page. <b>Estimated</b> means the new date is not posted yet; the page shows last year's date moved forward one year. When a deadline passes, the meeting moves to next year's expected date by itself. When no time is posted, the countdown runs to the end of that day in the organizer's time zone.${META.checked ? ` Dates last checked ${esc(META.checked)}.` : ''}</p>${META.creditName ? `<p class="credit">Made by ${META.creditUrl ? `<a href="${esc(META.creditUrl)}" target="_blank" rel="noopener">${esc(META.creditName)}</a>` : esc(META.creditName)}${META.repo ? ` · <a href="${esc(META.repo)}" target="_blank" rel="noopener">source on GitHub</a>` : ''}</p>` : ''}</div>
    </footer>`;
  }

  /* ---------- after layout: ruler labels without collisions ---------- */
  function layout(){
    const r = $('#ruler');
    if(!r) return;
    const now = Date.now();
    const W = r.clientWidth;
    const vis = allViews(now).filter(v => matches(v, now));
    const marks = [];
    vis.forEach(v => v.ds.forEach(d => { if(d.ms >= now && d.ms - now <= 30*DAY) marks.push({v, d}); }));
    marks.sort((a, b) => a.d.ms - b.d.ms);
    let html = '<div class="base"></div><div class="todayline"></div><div class="todaylbl">Today</div>';
    for(let k = 7; k <= 28; k += 7){ const x = k/30*W; const dt = new Date(now + k*DAY); html += `<span class="wk" style="left:${x}px">${dt.toLocaleDateString('en-US', {month:'short', day:'numeric'})}</span>`; }
    r.innerHTML = html;
    const placed = [], laneH = 26, baseY = 44, gap = 10, maxL = matchMedia('(max-width:44em)').matches ? 0 : 5;
    let topLane = -1;
    let pend = [];
    const fits = (left, w, x, L) => left >= 0 && left + w <= W &&
      !(L === 0 && pend.some(px => px >= left - 4 && px <= left + w + 4)) &&
      !placed.some(p => p.lane === L && !(left >= p.right + gap || left + w <= p.left - gap)) &&
      !placed.some(p => p.lane > L && p.x >= left - 4 && p.x <= left + w + 4) &&
      !placed.some(p => p.lane < L && x >= p.left - 4 && x <= p.right + 4);
    const xs = marks.map(m => (m.d.ms - now) / (30*DAY) * W);
    marks.slice().reverse().forEach((m, ri) => {
      const x = (m.d.ms - now) / (30*DAY) * W;
      pend = xs.slice(0, marks.length - 1 - ri).filter(px => Math.abs(px - x) > 1);
      const mk = document.createElement('i');
      mk.className = 'mk ' + urg(m.v, now) + (m.v.est ? ' est' : '');
      mk.style.left = x + 'px';
      mk.title = m.v.short;
      r.appendChild(mk);
      if(!maxL) return;
      const a = document.createElement('a');
      a.className = 'lbl'; a.href = '#' + m.v.it.id;
      const base = m.v.short.replace(/ 20\d\d$/, '');
      const texts = m.d.kind && m.d.kind !== 'Abstract' ? [base + ' (' + kindName(m.d).toLowerCase().replace(' abstract', '') + ')', base] : [base];
      r.appendChild(a);
      let spot = null;
      for(const t of texts){
        a.textContent = t;
        const w = a.offsetWidth;
        for(let L = 0; L < maxL && !spot; L++){
          for(const left of [x - 6, x - w + 6]){ if(fits(left, w, x, L)){ spot = {left, w, L}; break; } }
        }
        if(spot) break;
      }
      if(!spot){ a.remove(); return; }
      placed.push({lane: spot.L, left: spot.left, right: spot.left + spot.w, x});
      topLane = Math.max(topLane, spot.L);
      const y = baseY + spot.L * laneH;
      a.style.left = spot.left + 'px'; a.style.bottom = y + 'px';
      const ldr = document.createElement('i'); ldr.className = 'ldr';
      ldr.style.left = x + 'px'; ldr.style.bottom = '36px'; ldr.style.height = Math.max(0, y - 36) + 'px';
      r.appendChild(ldr);
    });
    if(maxL) r.style.height = Math.max(110, baseY + (topLane + 1) * laneH + 30) + 'px';
    if(!marks.length){ const s = document.createElement('span'); s.className = 'lbl more'; s.style.left = '12px'; s.style.bottom = '50px'; s.textContent = 'No deadlines in the next 30 days.'; r.appendChild(s); }
  }

  /* ---------- live countdown: text only, never a full redraw ---------- */
  function tick(){
    const now = Date.now();
    let crossed = false;
    document.querySelectorAll('[data-ms]').forEach(el => {
      const ms = +el.dataset.ms, est = el.dataset.est === '1';
      if(ms < now) crossed = true;
      const c = countParts(ms, now, est);
      if(el.dataset.part === 'days'){ el.innerHTML = daysHtml(c); }
      else el.textContent = c[el.dataset.part];
    });
    if(crossed && editingId == null && !document.querySelector('details.pop[open]')) render();
  }

  /* ---------- copy helpers ---------- */
  function toast(msg){ const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
  async function copy(text, okMsg){
    try { await navigator.clipboard.writeText(text); toast(okMsg); }
    catch(e){
      const ta = document.createElement('textarea'); ta.value = text; ta.className = 'copyfield'; ta.style.position = 'fixed'; ta.style.inset = 'auto 16px 70px 16px'; ta.style.height = '120px'; ta.style.zIndex = 60;
      document.body.appendChild(ta); ta.select(); toast('Press Cmd+C or Ctrl+C to copy'); setTimeout(() => ta.remove(), 8000);
    }
  }
  function listText(){
    const now = Date.now();
    const vis = allViews(now).filter(v => matches(v, now));
    return 'Abstract deadlines (' + new Date(now).toLocaleDateString('en-US', {day:'numeric', month:'short', year:'numeric'}) + ')\n\n' +
      vis.map(v => `${fmtDate(v.next.date)} · ${v.short}${v.next.kind && v.next.kind !== 'Abstract' ? ' (' + kindName(v.next).toLowerCase() + ')' : ''} · ${ADW.parseTime(v.next.time) ? v.next.time + ' ' + (v.next.tz || '') : 'time not posted'}${v.est ? ' · ESTIMATED' : ''}${v.it.url ? ' · ' + v.it.url : ''}`).join('\n') +
      (CANON ? '\n\nLive list: ' + CANON : '');
  }

  /* ---------- editor ---------- */
  const KINDS = Object.keys(ADW.KIND);
  const TZS = ['ET','CT','MT','PT','HT','CET','GMT','UTC','AOE','HKT','JST','AEST'];
  function dlRowHtml(d){
    const tz = d.tz || 'ET';
    const tzs = TZS.includes(tz) ? TZS : TZS.concat(tz);
    return `<div class="dlrow"><label>Kind<select name="kind">${KINDS.map(k => `<option${k === (d.kind || 'Abstract') ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
      <label>Date<input type="date" name="date" value="${esc(d.date || '')}" required></label>
      <label>Time (e.g. 11:59 PM)<input name="time" value="${esc(d.time || '')}" placeholder="not posted"></label>
      <label>Time zone<select name="tz">${tzs.map(z => `<option${z === tz ? ' selected' : ''}>${z}</option>`).join('')}</select></label>
      <label>Status<select name="status"><option value="posted"${d.status !== 'estimated' ? ' selected' : ''}>Posted</option><option value="estimated"${d.status === 'estimated' ? ' selected' : ''}>Estimated</option></select></label>
      <button class="btn quiet small" type="button" data-dl-remove>Remove</button></div>`;
  }
  function renderEditor(){
    const slot = $('#editor-slot'); if(!slot) return;
    if(editingId == null || !canWrite){ slot.innerHTML = ''; return; }
    const it = items.find(x => x.id === editingId) || {area:'Urology', relevance:'core', deadlines:[{kind:'Abstract', tz:'ET', status:'posted'}]};
    const isNew = !items.some(x => x.id === editingId);
    const groups = [...new Set(items.map(x => x.group).filter(Boolean))].sort();
    const f = (k, label, type = 'text', extra = '') => `<label${extra}>${label}<input name="${k}" type="${type}" value="${esc(it[k] || '')}"></label>`;
    slot.innerHTML = `<form class="editor" id="ed-form"><h2>${isNew ? 'Add a meeting' : 'Edit ' + esc(it.short)}</h2>
      <div class="fgrid">${f('short', 'Short name (e.g. AUA 2027)')}${f('name', 'Full name')}
        <label>Field<select name="area">${AREAS.slice(1).map(a => `<option${a === it.area ? ' selected' : ''}>${a}</option>`).join('')}</select></label>
        <label>Group<input name="group" list="grp" value="${esc(it.group || '')}"><datalist id="grp">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist></label>
        <label>Relevance<select name="relevance">${[['core','Core'],['related','Related'],['other','Less related']].map(([k, l]) => `<option value="${k}"${k === (it.relevance || 'core') ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        ${f('meeting_start', 'Meeting starts', 'date')}${f('meeting_end', 'Meeting ends', 'date')}${f('city', 'City')}${f('cycle', 'Meeting year (e.g. 2027)')}
        <label>Held every<select name="every">${[1,2].map(n => `<option value="${n}"${(+it.every || 1) === n ? ' selected' : ''}>${n === 1 ? 'year' : '2 years'}</option>`).join('')}</select></label>
        ${f('url', 'Link to the abstract page', 'url', ' class="wide"')}
        <label class="wide">Note<textarea name="note">${esc(it.note || '')}</textarea></label></div>
      <div class="eyebrow">Deadlines for this meeting</div>
      <div class="dlrows" id="dlrows">${(it.deadlines && it.deadlines.length ? it.deadlines : [{kind:'Abstract', tz:'ET', status:'posted'}]).map(dlRowHtml).join('')}</div>
      <div><button class="btn quiet small" type="button" id="dl-add">Add another deadline</button></div>
      <div class="ebar"><button class="btn" type="submit">Save for everyone</button><button class="btn quiet" type="button" id="ed-cancel">Cancel</button>
        ${isNew ? '' : `<button class="btn ${delArmed ? 'danger' : 'quiet'}" type="button" id="ed-del">${delArmed ? 'Click again to delete' : 'Delete meeting'}</button>`}
        <span class="status" id="ed-status" role="status" aria-live="polite"></span></div></form>`;
    const first = slot.querySelector('input[name="short"]'); if(first && !slot.dataset.focused){ first.focus(); slot.dataset.focused = '1'; }
  }
  function closeEditor(){ editingId = null; delArmed = false; const s = $('#editor-slot'); if(s){ s.innerHTML = ''; delete s.dataset.focused; } }

  function buildDoc(next){
    const style = document.getElementById('page-style').textContent;
    const script = document.getElementById('page-script').textContent;
    const j = o => JSON.stringify(o, null, 1).replace(/</g, '\\u003c');
    const reset = ':root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0;font:14px system-ui,-apple-system,sans-serif}img{max-width:100%}[hidden]{display:none!important}';
    return '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>' + reset + '</style></head><body>' +
      document.getElementById('page-head').textContent.trim() + '\n' +
      '<style id="page-style">' + style + '</style>\n' +
      '<div id="root"></div>\n' +
      '<script type="text/plain" id="page-head">' + document.getElementById('page-head').textContent + '<\/script>\n' +
      '<script type="application/json" id="deadline-data">' + j(next) + '<\/script>\n' +
      '<script type="application/json" id="deadline-meta">' + j(META) + '<\/script>\n' +
      '<script id="page-script">' + script + '<\/script></body></html>';
  }
  async function save(next, msg){
    const st = $('#ed-status'); if(st) st.textContent = msg || 'Saving…';
    try { await artifactNs.publish(buildDoc(next)); items = next; if(st) st.textContent = 'Saved. The page will reload.'; }
    catch(e){
      const code = e && e.code;
      if(st) st.textContent = code === 'conflict' ? 'Someone else saved at the same moment. The page will reload with their version. Please make your change again.' :
        (code === 'not_writer' || code === 'not_granted') ? 'You can view this page but not change it. Ask the owner for edit access.' : 'Could not save (' + (code || 'error') + '). Please try again.';
    }
  }
  function slugId(s){ const b = ADW.slug(String(s || '').replace(/\b20\d\d\b/g, '')) || 'meeting'; let id = b, n = 2; while(items.some(x => x.id === id)) id = b + '-' + n++; return id; }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const t = e.target;
    const area = t.closest('[data-area]'); if(area){ F.area = area.dataset.area; F.group = ''; saveF(); render(); return; }
    const grp = t.closest('[data-group]'); if(grp){ F.group = grp.dataset.group; saveF(); render(); return; }
    const win = t.closest('[data-win]'); if(win){ F.win = win.dataset.win; saveF(); render(); return; }
    if(t.closest('#starred')){ F.starred = !F.starred; saveF(); render(); return; }
    if(t.closest('#more')){ F.more = !F.more; saveF(); render(); return; }
    if(t.closest('#clear') || t.closest('#clear2')){ F = {area:'All', group:'', q:'', win:'all', starred:false, more:false}; saveF(); render(); return; }
    const st = t.closest('[data-star]'); if(st){ const id = st.dataset.star; stars.has(id) ? stars.delete(id) : stars.add(id); LS.set('adw-stars', [...stars]); st.setAttribute('aria-pressed', stars.has(id)); const sb = $('#starred'); if(sb) sb.textContent = '★ Starred' + (stars.size ? ' (' + stars.size + ')' : ''); if(F.starred) renderBody(); return; }
    const sh = t.closest('[data-share]'); if(sh){ copy((CANON || '') + '#' + sh.dataset.share, 'Link copied'); return; }
    const cp = t.closest('[data-copy]'); if(cp){ copy(cp.dataset.copy, 'Calendar address copied'); return; }
    if(t.closest('#copy-list')){ copy(listText(), 'List copied'); return; }
    if(t.closest('#add-btn')){ editingId = '__new__'; delArmed = false; renderEditor(); return; }
    const ed = t.closest('[data-edit]'); if(ed){ editingId = ed.dataset.edit; delArmed = false; const s = $('#editor-slot'); if(s) delete s.dataset.focused; renderEditor(); $('#editor-slot').scrollIntoView({block:'start'}); return; }
    if(t.closest('#ed-cancel')){ const id = editingId; closeEditor(); const b = document.querySelector(`[data-edit="${CSS.escape(id)}"]`); if(b) b.focus(); return; }
    if(t.closest('#dl-add')){ $('#dlrows').insertAdjacentHTML('beforeend', dlRowHtml({kind:'Late-breaking', tz:'ET', status:'posted'})); return; }
    const rm = t.closest('[data-dl-remove]'); if(rm){ if($('#dlrows').children.length > 1) rm.closest('.dlrow').remove(); return; }
    if(t.closest('#ed-del')){
      if(!delArmed){ delArmed = true; const b = $('#ed-del'); b.className = 'btn danger'; b.textContent = 'Click again to delete'; return; }
      save(items.filter(x => x.id !== editingId), 'Deleting…'); return;
    }
    const lbl = t.closest('.ruler .lbl'); if(lbl){ e.preventDefault(); goTo(lbl.getAttribute('href').slice(1)); return; }
    document.querySelectorAll('details.pop[open]').forEach(d => { if(!d.contains(t)) d.open = false; });
  });
  document.addEventListener('toggle', e => { const d = e.target; if(d.matches && d.matches('details.pop') && d.open) document.querySelectorAll('details.pop[open]').forEach(o => { if(o !== d) o.open = false; }); }, true);
  document.addEventListener('keydown', e => {
    if(e.key === 'Escape'){ const o = document.querySelector('details.pop[open]'); if(o){ o.open = false; o.querySelector('summary').focus(); return; } if(editingId != null){ closeEditor(); } }
    if(e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)){ const q = $('#q'); if(q){ e.preventDefault(); q.focus(); } }
  });
  let qTimer;
  document.addEventListener('input', e => { if(e.target.id === 'q'){ clearTimeout(qTimer); qTimer = setTimeout(() => { F.q = e.target.value; saveF(); renderBody(); }, 150); } });
  document.addEventListener('submit', e => {
    if(e.target.id !== 'ed-form') return;
    e.preventDefault();
    const form = e.target, fd = new FormData(form);
    const old = items.find(x => x.id === editingId) || {};
    const rec = {...old};
    ['short','name','area','group','relevance','meeting_start','meeting_end','city','cycle','every','url','note'].forEach(k => { const v = (fd.get(k) || '').toString().trim(); if(v) rec[k] = v; else delete rec[k]; });
    if(rec.every) rec.every = +rec.every;
    rec.deadlines = [...form.querySelectorAll('.dlrow')].map(r => {
      const g = n => (r.querySelector(`[name="${n}"]`).value || '').trim();
      const d = {kind:g('kind'), date:g('date'), time:g('time'), tz:g('tz'), status:g('status')};
      Object.keys(d).forEach(k => { if(!d[k]) delete d[k]; });
      return d;
    }).filter(d => d.date);
    if(!rec.short || !rec.deadlines.length){ $('#ed-status').textContent = 'A short name and at least one deadline date are needed.'; return; }
    const changed = JSON.stringify(rec.deadlines) !== JSON.stringify(old.deadlines || []);
    if(changed) rec.updated = new Date().toISOString().slice(0, 10);
    rec.checked = new Date().toISOString().slice(0, 10);
    if(editingId === '__new__') rec.id = slugId(rec.short); else rec.id = editingId;
    const next = items.filter(x => x.id !== rec.id).concat(rec);
    save(next);
  });

  function goTo(id){
    let el = document.getElementById(id);
    if(!el && /^[a-z0-9-]+$/.test(id) && items.some(x => x.id === id)){ F = {area:'All', group:'', q:'', win:'all', starred:false, more:true}; saveF(); render(); el = document.getElementById(id); }
    if(!el) return;
    el.scrollIntoView({block:'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
    el.focus({preventScroll:true}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2000);
  }

  render();
  if(/^#[a-z0-9-]+$/.test(location.hash)) setTimeout(() => goTo(location.hash.slice(1)), 50);
  window.addEventListener('hashchange', () => { if(/^#[a-z0-9-]+$/.test(location.hash)) goTo(location.hash.slice(1)); });
  setInterval(tick, 30000);
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(layout, 120); });

  (async () => {
    try {
      if(!window.claude || !window.claude.use) return;
      const [art, user] = await Promise.all([window.claude.use('artifact'), window.claude.use('user')]);
      artifactNs = art;
      let ok = false;
      try { ok = !!(art && user && user.canEdit && (await user.canEdit()) === true); } catch(_){}
      if(ok !== canWrite){ canWrite = ok; if(editingId == null) render(); }
    } catch(_){}
  })();
})();
