# Overlay English labels onto Korean map screenshots (deck-only translation).
import sys
from PIL import Image, ImageDraw, ImageFont
FD = '/root/.fonts/'
FONTS = {'r': FD+'Pretendard-Regular.otf', 'm': FD+'Pretendard-Medium.otf', 's': FD+'Pretendard-SemiBold.otf'}
def font(w, sz): return ImageFont.truetype(FONTS[w], sz)
def dist(a, b): return sum(abs(x-y) for x, y in zip(a, b))

class Img:
    def __init__(s, path, scale):
        s.im = Image.open(path).convert('RGB'); s.px = s.im.load(); s.sc = scale; s.d = ImageDraw.Draw(s.im)
        s.orig = s.im.copy(); s.opx = s.orig.load()
    def R(s, box): return [int(round(v*s.sc)) for v in box]
    def bg_of(s, x0, y0, x1, y1):
        from collections import Counter
        c = Counter()
        for x in range(x0, x1): c[s.opx[x, y0]] += 1; c[s.opx[x, y1-1]] += 1
        for y in range(y0, y1): c[s.opx[x0, y]] += 1; c[s.opx[x1-1, y]] += 1
        return c.most_common(1)[0][0]
    def ink(s, x0, y0, x1, y1, bg, thr=60, skip=None):
        xs, ys = [], []; far, fc = 0, bg
        for y in range(y0, y1):
            for x in range(x0, x1):
                p = s.opx[x, y]
                if skip and skip(p): continue
                d = dist(p, bg)
                if d > thr: xs.append(x); ys.append(y)
                if d > far: far, fc = d, p
        return (min(xs), min(ys), max(xs)+1, max(ys)+1, fc) if xs else None
    def size_for(s, ko, w, h, weight):
        f = font(weight, 100); b = f.getbbox(ko)
        return max(8, round(100 * h / (b[3]-b[1])))

    def text(s, box, ko, runs, align='left', weight='r', skip=None, size=None, color=None, ax=None):
        x0, y0, x1, y1 = s.R(box); bg = s.bg_of(x0, y0, x1, y1)
        t = s.ink(x0, y0, x1, y1, bg, skip=skip)
        tx0, ty0, tx1, ty1, fc = t
        sz = size or s.size_for(ko, tx1-tx0, ty1-ty0, weight)
        f = font(weight, sz); kb = f.getbbox(ko)
        base = ty1 - kb[3]  # y for anchor 'la' such that Korean bottom matches
        for y in range(ty0-3, ty1+3):
            for x in range(tx0-3, tx1+3):
                if skip and skip(s.opx[x, y]): continue
                s.px[x, y] = bg
        if isinstance(runs, str): runs = [(runs, color or fc, weight)]
        runs = [(t_, c or fc, w or weight) for t_, c, w in runs]
        tw = sum(font(w, sz).getlength(t_) for t_, c, w in runs)
        x = {'left': tx0, 'right': tx1 - tw, 'center': (tx0+tx1)/2 - tw/2}[align] if ax is None else ax
        for t_, c, w in runs:
            s.d.text((x, base), t_, font=font(w, sz), fill=c, anchor='la'); x += font(w, sz).getlength(t_)
        if skip:  # restore protected pixels (e.g. blue line) on top
            for y in range(ty0-3, ty1+3):
                for x_ in range(tx0-3, tx1+3):
                    if skip(s.opx[x_, y]): s.px[x_, y] = s.opx[x_, y]
        return sz

    def chip_info(s, box, keep=None):
        x0, y0, x1, y1 = s.R(box); bg = s.bg_of(x0, y0, x1, y1)
        cx0, cy0, cx1, cy1, _ = s.ink(x0, y0, x1, y1, bg, thr=25, skip=keep)
        my = (cy0+cy1)//2
        fill = s.opx[cx0+5, cy0+5]
        border = s.opx[cx0, my]
        if dist(fill, bg) > 40 and not (keep and keep(fill)) and dist(fill, s.opx[cx0+5, cy1-6]) < 30: fill_c = fill
        else: fill_c = None
        # dashed? scan top edge
        run = [dist(s.opx[x, cy0], bg) > 25 for x in range(cx0, cx1) if not (keep and keep(s.opx[x, cy0]))]
        dashed = sum(run) < 0.8 * len(run)
        if dashed:  # border color: most distant pixel on top edge
            border = max((s.opx[x, cy0] for x in range(cx0, cx1) if not (keep and keep(s.opx[x, cy0]))), key=lambda p: dist(p, bg))
        inner_bg = fill_c or bg
        t = s.ink(cx0+3, cy0+3, cx1-3, cy1-3, inner_bg, thr=60, skip=keep)
        return dict(rect=(cx0, cy0, cx1, cy1), bg=bg, fill=fill_c, border=border, dashed=dashed,
                    trect=t[:4], tcol=t[4], padl=t[0]-cx0)

    def chips(s, boxes, kos, ens, anchor, weight='r', gap=None, keep=None):
        infos = [s.chip_info(b, keep) for b in boxes]
        # erase all
        for i in infos:
            x0, y0, x1, y1 = i['rect']
            for y in range(y0, y1):
                for x in range(x0, x1):
                    if keep and keep(s.opx[x, y]): continue
                    s.px[x, y] = i['bg']
        if gap is None: gap = infos[1]['rect'][0] - infos[0]['rect'][2] if len(infos) > 1 else 0
        tr = infos[0]['trect']; sz = s.size_for(kos[0], tr[2]-tr[0], tr[3]-tr[1], weight)
        f = font(weight, sz)
        widths = [f.getlength(e) + 2*i['padl'] for e, i in zip(ens, infos)]
        total = sum(widths) + gap*(len(ens)-1)
        horiz = len(set(i['rect'][1] for i in infos)) == 1 or all(abs(i['rect'][1]-infos[0]['rect'][1]) < 5 for i in infos)
        if horiz:
            L0 = infos[0]['rect'][0]; R0 = infos[-1]['rect'][2]
            x = {'left': L0, 'right': R0 - total, 'center': (L0+R0)/2 - total/2}[anchor]
            xs = []
            for w in widths: xs.append(x); x += w + gap
        else:  # stacked, each anchored individually
            xs = [{'left': i['rect'][0], 'right': i['rect'][2]-w, 'center': (i['rect'][0]+i['rect'][2])/2 - w/2}[anchor] for i, w in zip(infos, widths)]
        for i, e, w, x, ko in zip(infos, ens, widths, xs, kos):
            _, y0, _, y1 = i['rect']; x = round(x); w = round(w)
            if i['fill']: s.d.rectangle([x, y0, x+w-1, y1-1], fill=i['fill'])
            if i['dashed']:
                for xx in range(x, x+w, 8):
                    s.d.line([xx, y0, min(xx+3, x+w-1), y0], fill=i['border'], width=2); s.d.line([xx, y1-2, min(xx+3, x+w-1), y1-2], fill=i['border'], width=2)
                for yy in range(y0, y1, 8):
                    s.d.line([x, yy, x, min(yy+3, y1-1)], fill=i['border'], width=2); s.d.line([x+w-2, yy, x+w-2, min(yy+3, y1-1)], fill=i['border'], width=2)
            elif dist(i['border'], i['fill'] or i['bg']) > 25:
                s.d.rectangle([x, y0, x+w-1, y1-1], outline=i['border'], width=2)
            kb = f.getbbox(ko); base = i['trect'][3] - kb[3]
            s.d.text((x + i['padl'], base), e, font=f, fill=i['tcol'], anchor='la')
        if keep:
            for i in infos:
                x0, y0, x1, y1 = i['rect']
                for y in range(y0, y1):
                    for x in range(x0-200, x1+200):
                        if 0 <= x < s.im.width and keep(s.opx[x, y]): s.px[x, y] = s.opx[x, y]
        return infos
    def save(s, p): s.im.save(p)
