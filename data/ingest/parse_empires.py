import re, json
t = open('List_of_largest_empires.wiki').read()
def clean(s):
    s = re.sub(r'<ref[^>/]*/>', '', s); s = re.sub(r'<ref[^>]*>.*?</ref>', '', s, flags=re.S)
    s = re.sub(r'\{\{[Ee]fn[^{}]*(\{\{[^{}]*\}\}[^{}]*)*\}\}', '', s)
    s = re.sub(r'\{\{Date table sorting\|(-?\d+)[^}]*\}\}', r'@\1@', s)
    s = re.sub(r'\{\{Spaced en dash\}\}', '–', s)
    s = re.sub(r'\{\{[^{}]*\}\}', '', s)
    s = re.sub(r'\[\[[^|\]]*\|([^\]]*)\]\]', r'\1', s); s = re.sub(r'\[\[([^\]]*)\]\]', r'\1', s)
    return s
def table(start, end):
    body = clean(t[start:end]); out = []
    for row in body.split('\n|-')[1:]:
        cells = [l[1:].strip() for l in row.split('\n') if l.startswith('|') and not l.startswith('|}') and not l.startswith('|-')]
        cells = [re.sub(r'^\s*rowspan="?\d+"?\s*\|', '', c).strip() for c in cells]
        if len(cells) < 3: continue
        name = cells[0]; area = cells[1]; years = [int(y) for y in re.findall(r'@(-?\d+)@', ' '.join(cells))]
        m = re.findall(r'(\d+(?:\.\d+)?)', area)
        if not m or not years: continue
        out.append({'name': name, 'areaMkm2': [float(x) for x in m][:2], 'years': years[:2]})
    return out
i1 = t.index('=== Empires at their greatest extent ==='); i2 = t.index('=== Timeline of largest empires to date ===')
i3 = t.index('=== Timeline of largest empires at the time ==='); i4 = t.index('== Largest empires by share of world population ==')
peak = table(i1, i2); timeline = table(i3, i4)
json.dump({'peak': peak, 'timelineAtTheTime': timeline}, open('empires_area.json', 'w'), indent=0, ensure_ascii=False)
print(len(peak), len(timeline))
for r in peak:
    if any(k in r['name'] for k in ['Roman', 'Han', 'Achaemenid', 'Qin', 'Maurya', 'Mongol', 'Byzantine', 'Carthage', 'Akkadian', 'Inca', 'Ottoman', 'Seleucid', 'Macedon', 'Abbasid', 'Tang', 'Mughal', 'Qing', 'Ming', 'Aztec', 'Mali', 'Ptolema', 'Carolingian', 'Song', 'Egypt']): print(r)
print([r for r in timeline if 'Han' in r['name'] or 'Roman' in r['name']])
