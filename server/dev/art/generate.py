#!/usr/bin/env python3
"""Generates the original Identity & Access page illustrations (SVG) in assets/staff/art/.
Style: compact monochrome ink on warm stone, subtle temple motifs (gopura tiers, pillars, arches, lamp, rangoli dots),
with the Karnataka yellow/red used only as one small flame accent per picture. No third-party artwork is used."""
import os
INK, MID, SOFT, PAPER, EDGE = '#1b1a17', '#6d695e', '#b9b4a6', '#f1efe8', '#d8d4c7'
Y, R = '#f5cc00', '#c62931'
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'assets', 'staff', 'art')

def svg(w, h, body, label=''):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="{label}" preserveAspectRatio="xMidYMid slice">'
            f'<defs><pattern id="d" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M7 3 L11 7 L7 11 L3 7Z" fill="none" stroke="{EDGE}" stroke-width=".8"/></pattern>'
            f'<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#faf9f5"/><stop offset="1" stop-color="{PAPER}"/></linearGradient></defs>'
            f'<rect width="{w}" height="{h}" fill="url(#g)"/><rect width="{w}" height="{h}" fill="url(#d)" opacity=".55"/>{body}</svg>\n')

def ground(w, h, y):
    return (f'<rect x="0" y="{y}" width="{w}" height="{h-y}" fill="{PAPER}"/><path d="M0 {y}H{w}" stroke="{INK}" stroke-width="1.6"/>'
            + ''.join(f'<path d="M{x} {y+9}l6 6l-6 6l-6 -6z" fill="none" stroke="{MID}" stroke-width="1"/>' for x in range(20, w, 30)))

def flame(x, y, s=1.0):
    return (f'<path d="M{x} {y-14*s} C{x+7*s} {y-5*s} {x+6*s} {y+4*s} {x} {y+5*s} C{x-6*s} {y+4*s} {x-7*s} {y-5*s} {x} {y-14*s}Z" fill="{Y}" stroke="{INK}" stroke-width="1.1"/>'
            f'<circle cx="{x}" cy="{y+1*s}" r="{2.4*s}" fill="{R}"/>')

def lamp(x, y, s=1.0):
    return (f'<path d="M{x-12*s} {y} H{x+12*s} Q{x+10*s} {y+9*s} {x} {y+9*s} Q{x-10*s} {y+9*s} {x-12*s} {y}Z" fill="white" stroke="{INK}" stroke-width="1.3"/>'
            f'<path d="M{x-5*s} {y+9*s} v6*{s}" stroke="{INK}"/>' if False else
            f'<path d="M{x-12*s} {y} H{x+12*s} Q{x+10*s} {y+9*s} {x} {y+9*s} Q{x-10*s} {y+9*s} {x-12*s} {y}Z" fill="white" stroke="{INK}" stroke-width="1.3"/>')

def gopura(cx, base, w, tiers, ink=INK):
    out, y, cw = [], base, w
    for i in range(tiers):
        th = 26 if i else 34
        top = cw * .8
        out.append(f'<path d="M{cx-cw/2} {y} L{cx-top/2} {y-th} H{cx+top/2} L{cx+cw/2} {y}Z" fill="white" stroke="{ink}" stroke-width="1.5"/>')
        n = max(2, int(cw // 22))
        for k in range(n):
            px = cx - cw/2 + (k + .5) * cw / n
            out.append(f'<rect x="{px-3}" y="{y-th+7}" width="6" height="{th-12}" rx="2" fill="{SOFT}" stroke="{ink}" stroke-width=".8"/>')
        out.append(f'<path d="M{cx-cw/2-3} {y}H{cx+cw/2+3}" stroke="{ink}" stroke-width="2"/>')
        y -= th; cw = top
    out.append(f'<path d="M{cx-cw/2} {y} Q{cx} {y-22} {cx+cw/2} {y}Z" fill="white" stroke="{ink}" stroke-width="1.5"/>')
    for k in range(3): out.append(f'<ellipse cx="{cx}" cy="{y-18-k*7}" rx="{5-k}" ry="3.2" fill="white" stroke="{ink}" stroke-width="1"/>')
    return ''.join(out), y - 30

def arch(cx, base, w, h, fill='white'):
    return (f'<path d="M{cx-w/2} {base} V{base-h+w/2} A{w/2} {w/2} 0 0 1 {cx+w/2} {base-h+w/2} V{base}Z" fill="{fill}" stroke="{INK}" stroke-width="1.6"/>'
            f'<path d="M{cx-w/2+6} {base} V{base-h+w/2+2} A{w/2-6} {w/2-6} 0 0 1 {cx+w/2-6} {base-h+w/2+2} V{base}Z" fill="none" stroke="{MID}" stroke-width="1"/>')

def pillar(x, base, h, w=14):
    return (f'<rect x="{x-w/2}" y="{base-h}" width="{w}" height="{h}" fill="white" stroke="{INK}" stroke-width="1.4"/>'
            f'<rect x="{x-w/2-4}" y="{base-h-6}" width="{w+8}" height="7" fill="{SOFT}" stroke="{INK}" stroke-width="1.2"/>'
            f'<rect x="{x-w/2-4}" y="{base-5}" width="{w+8}" height="5" fill="{SOFT}" stroke="{INK}" stroke-width="1.2"/>'
            + ''.join(f'<path d="M{x-w/2+2} {base-h+14+i*16}h{w-4}" stroke="{MID}" stroke-width=".9"/>' for i in range(max(1, h//16-1))))

def lotus(cx, cy, r):
    petals = ''.join(f'<ellipse cx="{cx}" cy="{cy-r*.62}" rx="{r*.22}" ry="{r*.42}" transform="rotate({a} {cx} {cy})" fill="white" stroke="{INK}" stroke-width="1"/>' for a in range(0, 360, 30))
    return petals + f'<circle cx="{cx}" cy="{cy}" r="{r*.22}" fill="{SOFT}" stroke="{INK}" stroke-width="1"/>'

W, H = 400, 240
pics = {}
g, top = gopura(200, 196, 150, 5)
pics['temple'] = svg(W, H, ground(W, H, 196) + g + pillar(60, 196, 70) + pillar(340, 196, 70) + flame(200, top + 6, .9) + lamp(130, 187, .8) + lamp(270, 187, .8), 'Temple gopura')
pics['staff'] = svg(W, H, ground(W, H, 196) + ''.join(pillar(x, 196, 96 if i != 2 else 120) + f'<rect x="{x-17}" y="{196-96-34 if i!=2 else 196-120-34}" width="34" height="20" rx="3" fill="white" stroke="{INK}" stroke-width="1.2"/><path d="M{x-11} {196-96-24 if i!=2 else 196-120-24}h22" stroke="{MID}"/>' for i, x in enumerate([70, 135, 200, 265, 330])) + flame(200, 196-120-52, .9), 'Roster of named staff')
pics['tariff'] = svg(W, H, ground(W, H, 196) + f'<rect x="110" y="40" width="180" height="140" rx="8" fill="white" stroke="{INK}" stroke-width="1.7"/>' + ''.join(f'<path d="M130 {70+i*30}H{210-i*14}" stroke="{MID}" stroke-width="2"/><circle cx="262" cy="{70+i*30}" r="8" fill="{SOFT}" stroke="{INK}"/>' for i in range(4)) + f'<path d="M110 60H290" stroke="{INK}"/>' + lotus(60, 150, 34) + lotus(340, 150, 34) + flame(200, 28, .8), 'Approved rate board')
pics['photo'] = svg(W, H, ground(W, H, 196) + arch(200, 196, 190, 176) + lotus(200, 110, 56) + f'<circle cx="200" cy="110" r="30" fill="white" stroke="{INK}" stroke-width="2"/><circle cx="200" cy="110" r="14" fill="{INK}"/><circle cx="195" cy="105" r="4" fill="white"/>' + flame(200, 30, .9), 'Live verification lens')
pics['audit'] = svg(W, H, ground(W, H, 196) + f'<rect x="100" y="38" width="170" height="144" rx="6" fill="white" stroke="{INK}" stroke-width="1.7"/>' + ''.join(f'<path d="M120 {64+i*24}H{250-(i%2)*34}" stroke="{MID}" stroke-width="2"/>' for i in range(5)) + f'<circle cx="270" cy="150" r="36" fill="none" stroke="{INK}" stroke-width="5"/><path d="M296 176l32 30" stroke="{INK}" stroke-width="8" stroke-linecap="round"/>' + ''.join(f'<ellipse cx="{70+i*26}" cy="{196-14}" rx="16" ry="9" fill="none" stroke="{INK}" stroke-width="2" transform="rotate({-18 if i%2 else 18} {70+i*26} 182)"/>' for i in range(3)) + flame(270, 150, .8), 'Evidence ledger and chain')
pics['governance'] = svg(W, H, ground(W, H, 196) + f'<path d="M60 70H340L320 50H80Z" fill="white" stroke="{INK}" stroke-width="1.7"/>' + ''.join(pillar(x, 196, 110) for x in (90, 160, 240, 310)) + f'<path d="M130 128 h140" stroke="{MID}"/>' + flame(200, 34, .85) + lamp(200, 187, .9), 'Committee hall')
pics['support'] = svg(W, H, ground(W, H, 196) + f'<path d="M200 30v24" stroke="{INK}" stroke-width="3"/><path d="M140 140 Q140 66 200 66 Q260 66 260 140 H284 V152 H116 V140Z" fill="white" stroke="{INK}" stroke-width="1.8"/><circle cx="200" cy="162" r="9" fill="{SOFT}" stroke="{INK}" stroke-width="1.5"/>' + ''.join(f'<path d="M{150+i*25} 96 Q{150+i*25} 130 {150+i*25} 140" stroke="{MID}"/>' for i in range(5)) + flame(318, 166, .8) + lamp(318, 180, .8), 'Temple bell and help lamp')
pics['device'] = svg(W, H, ground(W, H, 196) + f'<rect x="110" y="100" width="180" height="80" rx="10" fill="white" stroke="{INK}" stroke-width="1.8"/><rect x="130" y="82" width="140" height="22" rx="4" fill="{SOFT}" stroke="{INK}"/><rect x="146" y="30" width="108" height="76" fill="white" stroke="{INK}" stroke-width="1.5"/>' + ''.join(f'<rect x="{158+(i%5)*13}" y="{44+(i//5)*13}" width="9" height="9" fill="{INK if (i*7)%3 else "white"}" stroke="{INK}" stroke-width=".6"/>' for i in range(20)) + f'<circle cx="262" cy="160" r="5" fill="{Y}" stroke="{INK}"/>' + lotus(60, 150, 30) + lotus(340, 150, 30), 'Print station')
pics['gate'] = svg(W, H, ground(W, H, 196) + arch(200, 196, 150, 170) + ''.join(f'<path d="M{160+i*20} 196V{130+ (i%2)*0}" stroke="{INK}" stroke-width="2"/>' for i in range(3)) + f'<path d="M150 150H250" stroke="{INK}" stroke-width="4" stroke-linecap="round"/>' + pillar(70, 196, 90) + pillar(330, 196, 90) + flame(200, 50, .85), 'Gate admission')
pics['tender'] = svg(W, H, ground(W, H, 196) + ''.join(f'<rect x="{110+i*14}" y="{52+i*12}" width="150" height="116" rx="5" fill="white" stroke="{INK}" stroke-width="1.5"/>' for i in range(3)) + ''.join(f'<path d="M{140+28} {110+i*20}H{220+28}" stroke="{MID}" stroke-width="2"/>' for i in range(3)) + f'<circle cx="274" cy="156" r="22" fill="{SOFT}" stroke="{INK}" stroke-width="2"/>' + lotus(274, 156, 18) + flame(150, 40, .8), 'Tender file with seal')
# Role-selection panel (taller crop): three doorways, the middle one lit.
rw, rh = 600, 700
pics['role-select'] = svg(rw, rh, ground(rw, rh, 560) + ''.join(arch(x, 560, w, h) for x, w, h in [(130, 150, 330), (300, 190, 420), (470, 150, 330)]) + ''.join(pillar(x, 560, 70, 12) for x in (30, 570)) + lotus(300, 270, 46) + flame(300, 210, 1.3) + lamp(300, 548, 1.3) + ''.join(f'<path d="M{80+i*40} 600h20" stroke="{SOFT}" stroke-width="3"/>' for i in range(11)), 'Choose a role and place')
# Landscape variant of the role picker for narrow screens (banner crop).
pics['role-select-wide'] = svg(600, 220, ground(600, 220, 176) + ''.join(arch(x, 176, w, h) for x, w, h in [(190, 110, 130), (300, 140, 160), (410, 110, 130)]) + ''.join(pillar(x, 176, 60, 11) for x in (60, 540)) + lotus(300, 96, 30) + flame(300, 54, 1.0) + lamp(300, 168, .9), 'Choose a role and place')
for name, content in pics.items():
    with open(os.path.join(OUT, name + '.svg'), 'w') as f: f.write(content)
print('wrote', len(pics), 'illustrations')
