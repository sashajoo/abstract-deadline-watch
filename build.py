#!/usr/bin/env python3
"""Build the artifact page and the calendar-feed worker from data.json + core.js + ui.js + style.css."""
import json, os, sys
H = os.path.dirname(os.path.abspath(__file__))
rd = lambda f: open(os.path.join(H, f)).read()
items = json.load(open(os.path.join(H, 'data.json')))
meta = json.load(open(os.path.join(H, 'meta.json')))
meta['canonical'] = meta.get('canonical', '')

# sanity checks
ids = [i['id'] for i in items]
assert len(ids) == len(set(ids)), 'duplicate ids'
for i in items:
    assert i.get('short') and i.get('area') in ('Urology', 'Oncology', 'Basic science'), i.get('id')
    assert i.get('deadlines'), i['id']
    for d in i['deadlines']:
        assert len(d.get('date', '')) == 10, (i['id'], d)

head = ('<title>Abstract Deadline Watch</title>\n'
        '<meta name="claude:viewport-fit-sides" content="cover">\n'
        '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap">')
j = lambda o: json.dumps(o, indent=1, ensure_ascii=False).replace('<', '\\u003c')
script = rd('core.js') + '\n' + rd('ui.js')
assert '</script' not in script.lower()
page = (head + '\n<style id="page-style">' + rd('style.css') + '</style>\n<div id="root"></div>\n'
        '<script type="text/plain" id="page-head">' + head + '</script>\n'
        '<script type="application/json" id="deadline-data">' + j(items) + '</script>\n'
        '<script type="application/json" id="deadline-meta">' + j(meta) + '</script>\n'
        '<script id="page-script">' + script + '</script>\n')
os.makedirs(os.path.join(H, 'out'), exist_ok=True)
open(os.path.join(H, 'out', 'abstract-deadlines.html'), 'w').write(page)
open(os.path.join(H, 'out', 'preview.html'), 'w').write(
    '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1">'
    '<style>body{margin:0}[hidden]{display:none!important}</style></head><body>' + page + '</body></html>')
SITE = 'https://abstract-deadlines.sashajoo.workers.dev'
smeta = dict(meta, feed=SITE, canonical=SITE)
site_head = (head.replace('<title>', '<link rel="icon" href="/favicon.svg" type="image/svg+xml">\n'
  '<meta name="description" content="Live countdown to abstract deadlines for urology, oncology and cancer biology meetings. Rolls to the next year by itself; add any deadline to your calendar.">\n'
  '<meta property="og:title" content="Abstract Deadline Watch">\n'
  '<meta property="og:description" content="Live countdown to abstract deadlines for urology, oncology and cancer biology meetings.">\n'
  '<meta property="og:image" content="' + SITE + '/og.png">\n<meta property="og:url" content="' + SITE + '">\n<meta name="twitter:card" content="summary_large_image">\n<title>'))
site_page = (site_head + '\n<style id="page-style">' + rd('style.css') + '</style>\n<div id="root"></div>\n'
        '<script type="application/json" id="deadline-data">' + j(items) + '</script>\n'
        '<script type="application/json" id="deadline-meta">' + j(smeta) + '</script>\n'
        '<script id="page-script">' + script + '</script>\n')
site_doc = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  '<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}body{margin:0}[hidden]{display:none!important}</style>'
  + site_page.replace('<style id="page-style">', '</head><body><style id="page-style">', 1) + '</body></html>')
open(os.path.join(H, 'out', 'site.html'), 'w').write(site_doc)
import base64
ogp = os.path.join(H, 'og.png')
og = base64.b64encode(open(ogp, 'rb').read()).decode() if os.path.exists(ogp) else ''
w = rd('worker.src.js').replace('__PAGE__', json.dumps(site_doc)).replace('__OG__', json.dumps(og)).replace('__ITEMS__', json.dumps(items, ensure_ascii=False)).replace('__CORE__', rd('core.js'))
os.makedirs(os.path.join(H, 'worker'), exist_ok=True)
open(os.path.join(H, 'worker', 'worker.js'), 'w').write(w)
open(os.path.join(H, 'worker', 'wrangler.toml'), 'w').write(
    'name = "abstract-deadlines"\nmain = "worker.js"\ncompatibility_date = "2026-09-01"\nworkers_dev = true\n')
print('built', len(items), 'meetings')
