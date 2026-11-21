/* Abstract Deadline Watch: public calendar feed. Data is baked in at deploy time;
   the cycle roll-forward runs on every request, so the feed moves to next year by itself. */
const ITEMS = __ITEMS__;
const PAGE = __PAGE__;
const OG = __OG__;
__CORE__
const FAVICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="4" fill="#27358C"/><path d="M4 13h12M11 6v7" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><circle cx="11" cy="13" r="2.2" fill="#fff"/></svg>';
const AREAS = {urology: 'Urology', oncology: 'Oncology', basic: 'Basic science'};
function pick(url){
  let list = ITEMS;
  const area = AREAS[(url.searchParams.get('area') || '').toLowerCase()];
  if(area) list = list.filter(i => i.area === area);
  if(url.searchParams.get('all') !== '1') list = list.filter(i => i.relevance !== 'other');
  return {list, area};
}
const ICS_HEADERS = {'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*'};
export default {
  async fetch(req){
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, '');
    if(p === '/abstract-deadlines.ics' || p === '/feed.ics'){
      const {list, area} = pick(url);
      return new Response(ADW.calendar(list, {name: area ? `Abstract deadlines (${area})` : 'Abstract deadlines'}), {headers: ICS_HEADERS});
    }
    const m = p.match(/^\/m\/([a-z0-9-]+)\.ics$/);
    if(m){
      const it = ITEMS.find(i => i.id === m[1]);
      if(!it) return new Response('Not found', {status: 404});
      return new Response(ADW.calendar([it], {name: it.short, single: true}), {headers: {...ICS_HEADERS, 'content-disposition': `inline; filename="${it.id}.ics"`}});
    }
    if(p === '' || p === '/index.html') return new Response(PAGE, {headers: {'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300'}});
    if(p === '/og.png' && OG) return new Response(Uint8Array.from(atob(OG), c => c.charCodeAt(0)), {headers: {'content-type': 'image/png', 'cache-control': 'public, max-age=86400'}});
    if(p === '/favicon.svg') return new Response(FAVICON, {headers: {'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400'}});
    return new Response('Abstract deadline calendar feed.\nSubscribe: ' + url.origin + '/abstract-deadlines.ics\n', {headers: {'content-type': 'text/plain; charset=utf-8'}});
  }
};
