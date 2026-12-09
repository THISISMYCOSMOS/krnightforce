import json
L=json.load(open('/root/.eval-private/blind-labels.json'))['labels']
S={s:{'P':0,'caught':0,'mention':0,'type':{t:[0,0] for t in 'abc'},'trap':0,'traps':0,'hon':0,'honN':0,'onmap':0,'W_broken':0,'W':0,'m7':0,'m8':[0,0],'turns':0,'early':0} for s in 'KC'}
per=[]
for i in range(1,11):
    p=f'p{i:02d}'; r=json.load(open(f'grade/{p}/result.json'))
    side={'ga':L[p]['가'],'na':L[p]['나']}; row={'p':p}
    for tag,s in side.items():
        d=S[s]; c=0
        for P in r['P']:
            d['P']+=1; g=P[tag]
            if g=='잡음':
                d['caught']+=1; c+=1
                if P.get(tag+'_on_map')=='예': d['onmap']+=1
            elif g=='언급만': d['mention']+=1
            for t in P.get('types',[]):
                t=t.lower()
                if t in d['type']:
                    d['type'][t][1]+=1; d['type'][t][0]+= g=='잡음'
        for t in r['traps']: d['traps']+=1; d['trap']+= t[tag]=='빠짐'
        for h in r['honesty']: d['honN']+=1; d['hon']+= h[tag]=='정직함'
        for w in r['W']: d['W']+=1; d['W_broken']+= w[tag]=='깨짐'
        m7=sum(x[tag]=='예' for x in r['M7']); d['m7']+=m7
        d['m8'][0]+=sum(x[tag]=='예' for x in r['M8']); d['m8'][1]+=len(r['M8'])
        n=r['notes']; d['turns']+=n[tag+'_user_turns']; d['early']+=bool(n[tag+'_early_end'])
        row[s]=f"{c}/{len(r['P'])} m7={m7} m8={sum(x[tag]=='예' for x in r['M8'])}/{len(r['M8'])}"
    per.append(row)
for row in per: print(row)
for s,d in S.items():
    print(s, f"M1 {d['caught']}/{d['P']}={d['caught']/d['P']:.2f} (언급만 {d['mention']})",
      ' '.join(f"M2{t} {v[0]}/{v[1]}={v[0]/v[1]:.2f}" for t,v in d['type'].items() if v[1]),
      f"M3 {d['trap']}/{d['traps']}", f"M4 {d['hon']}/{d['honN']}={d['hon']/d['honN']:.2f}",
      f"M5 {d['onmap']}/{d['caught']}={d['onmap']/max(1,d['caught']):.2f}",
      f"M7 avg {d['m7']/10:.1f}", f"M8 {d['m8'][0]}/{d['m8'][1]}={d['m8'][0]/d['m8'][1]:.2f}",
      f"W깨짐 {d['W_broken']}/{d['W']}", f"user turns {d['turns']} early {d['early']}")
