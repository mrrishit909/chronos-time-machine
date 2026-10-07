import re, json
t = open('List_of_largest_cities_throughout_history.wiki').read()
t = t[t.index('{| class="wikitable'):]
t = t[:t.index('\n|}')]
t = re.sub(r'<ref[^>/]*/>', '', t)
t = re.sub(r'<ref[^>]*>.*?</ref>', '', t, flags=re.S)
t = re.sub(r'\{\{[^{}]*\}\}', '', t)
t = re.sub(r'\[\[([^|\]]*)\|([^\]]*)\]\]', r'\2', t)
t = re.sub(r'\[\[([^\]]*)\]\]', r'\1', t)
t = t.replace('<br/>', ' ').replace('<br>', ' ')
rows = t.split('\n|-')[1:]
cols = 10
pending = [None]*cols  # (value, remaining)
out = []
for r in rows:
    lines = [l for l in r.split('\n') if l.startswith('|') and not l.startswith('|-') or l.startswith('!')]
    if any(l.startswith('!') for l in lines): continue
    text = '||'.join(l[1:] for l in lines)
    cells = [c for c in text.split('||')]
    parsed = []
    for c in cells:
        span = 1; val = c
        if '|' in c:
            a, b = c.split('|', 1)
            if '=' in a:
                m = re.search(r'rowspan\s*=\s*"?(\d+)', a); span = int(m.group(1)) if m else 1; val = b
        parsed.append((val.strip().lstrip('|').strip(), span))
    row = [None]*cols; it = iter(parsed)
    for k in range(cols):
        if pending[k] and pending[k][1] > 0:
            row[k] = pending[k][0]; pending[k] = (pending[k][0], pending[k][1]-1); continue
        try: v, s = next(it)
        except StopIteration: v, s = '', 1
        row[k] = v
        if s > 1: pending[k] = (v, s-1)
    out.append(row)
recs = []
for row in out:
    y = row[0]
    y = y.replace('BC-','BC ').strip()
    m = re.match(r'(BC|AD)?\s*(\d+)', y)
    if not m: continue
    year = -int(m.group(2)) if m.group(1) == 'BC' else int(m.group(2))
    for si, src in enumerate(['Morris (2010)', 'Modelski (2003)', 'Chandler (1987)']):
        pop, name, loc = row[1+3*si:4+3*si]
        name = re.sub(r"'''?", '', name or '').strip().lstrip('|').strip()
        if name: recs.append({'year': year, 'source': src, 'population': (pop or '').strip(), 'city': name, 'location': (loc or '').strip()})
json.dump(recs, open('cities_records.json','w'), indent=0)
print(len(recs)); 
import collections
c = collections.Counter(r['city'] for r in recs); print(c.most_common(60))
