#!/usr/bin/env python3
"""Original page illustrations (SVG) for MyPrayer sub-pages that have no approved art of their own (2026-12 modernisation).
Style: graphite still-life on warm paper, matched to the approved pencil scenes: monochrome, hatched shading, slightly rough
pencil line (an SVG displacement filter), and a faint Karnataka temple setting behind each subject (Hoysala lathe-turned pillars,
gopura tiers, mandapa eaves). 5:2 frames (800x320) so they crop like the other page art. No third-party artwork is used.
Run: python3 -I dev/art/scenes.py   (writes assets/staff/art/page-<name>.svg)"""
import math, os, sys

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'staff', 'art')
W, H = 800, 320
INK, DARK, MID, LIGHT, FAINT, PAPER = '#25231f', '#4a463f', '#7d786d', '#aba597', '#cfcabd', '#faf8f3'

def defs():
    return (
        '<defs>'
        '<filter id="pencil" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="7" result="n"/>'
        '<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G"/></filter>'
        '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" seed="3"/><feColorMatrix values="0 0 0 0 .15  0 0 0 0 .14  0 0 0 0 .12  0 0 0 .09 0"/></filter>'
        f'<pattern id="h1" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V6" stroke="{MID}" stroke-width=".9"/></pattern>'
        f'<pattern id="h2" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-40)"><path d="M0 0V5" stroke="{DARK}" stroke-width=".9"/></pattern>'
        f'<pattern id="h3" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 0V9" stroke="{LIGHT}" stroke-width=".8"/></pattern>'
        f'<pattern id="stone" width="64" height="26" patternUnits="userSpaceOnUse"><path d="M0 25.5H64M32 0V13M0 13H64M10 13V26M48 13V26" stroke="{FAINT}" stroke-width=".8" fill="none"/></pattern>'
        f'<radialGradient id="vig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="{PAPER}" stop-opacity="0"/><stop offset="1" stop-color="#e9e5da" stop-opacity=".9"/></radialGradient>'
        f'<linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ece8de"/><stop offset="1" stop-color="#f6f3ec"/></linearGradient>'
        '</defs>')

# The subject sits right of centre: page banners and drawer headings fade the art in from the left.
SHIFT = 70
def frame(body, label, back=''):
    shade = f'<ellipse cx="{430+SHIFT}" cy="270" rx="300" ry="16" fill="url(#h3)" opacity=".7"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" role="img" aria-label="{label}" preserveAspectRatio="xMidYMid slice">{defs()}'
            f'<rect width="{W}" height="{H}" fill="{PAPER}"/><g filter="url(#pencil)" stroke-linecap="round" stroke-linejoin="round">{back}{shade}<g transform="translate({SHIFT} 0) translate(430 262) scale(1.12) translate(-430 -262)">{body}</g></g>'
            f'<rect width="{W}" height="{H}" fill="url(#vig)"/><rect width="{W}" height="{H}" filter="url(#grain)" opacity=".55"/></svg>\n')

# ---------- setting: faint architecture ----------
def floor(y=262):
    return (f'<rect x="0" y="{y}" width="{W}" height="{H-y}" fill="url(#floor)"/><path d="M0 {y}H{W}" stroke="{LIGHT}" stroke-width="1.2"/>'
            + ''.join(f'<path d="M{x} {y}L{x + (x-400)*.35} {H}" stroke="{FAINT}" stroke-width=".8"/>' for x in range(-200, 1001, 80)))

def wall(y=262):
    return (f'<rect x="0" y="0" width="{W}" height="{y}" fill="url(#stone)" opacity=".8"/><rect x="0" y="0" width="{W}" height="60" fill="url(#h3)" opacity=".55"/>'
            f'<rect x="0" y="{y-38}" width="{W}" height="38" fill="url(#h3)" opacity=".45"/><path d="M0 {y-38}H{W}" stroke="{FAINT}"/>')

def hoysala_pillar(x, base, h, w=34, ink=LIGHT, fill='none'):
    """Lathe-turned Hoysala pillar: square base, stacked discs and bells, bracket capital."""
    out = [f'<path d="M{x-w*.7} {base}h{w*1.4}v-14h-{w*1.4}z" fill="{fill}" stroke="{ink}" stroke-width="1.2"/>']
    y = base - 14
    shaft_top = base - h + 30
    profile = [(0.55, 18), (0.95, 8), (0.6, 22), (1.0, 10), (0.7, 16), (0.9, 7), (0.5, 30), (0.85, 9), (0.6, 14), (1.05, 10)]
    i = 0
    while y > shaft_top:
        r, step = profile[i % len(profile)]
        step = min(step, y - shaft_top)
        out.append(f'<path d="M{x-w*r/2} {y}C{x-w*r/2-3} {y-step/2} {x-w*r/2-3} {y-step/2} {x-w*r/2} {y-step}H{x+w*r/2}C{x+w*r/2+3} {y-step/2} {x+w*r/2+3} {y-step/2} {x+w*r/2} {y}Z" fill="{fill}" stroke="{ink}" stroke-width="1"/>')
        out.append(f'<path d="M{x-w*r/2+2} {y-step*.5}H{x+w*r/2-2}" stroke="{ink}" stroke-width=".6"/>')
        y -= step; i += 1
    out.append(f'<path d="M{x-w*.8} {y}h{w*1.6}l-6 -10h-{w*1.6-12}z" fill="{fill}" stroke="{ink}" stroke-width="1.1"/>')
    out.append(f'<path d="M{x-w*1.2} {y-10}h{w*2.4}v-8h-{w*2.4}z" fill="{fill}" stroke="{ink}" stroke-width="1.1"/>')
    return ''.join(out)

def eave(y=40, ink=LIGHT):
    return (f'<path d="M0 {y}H{W}" stroke="{ink}" stroke-width="1.4"/><path d="M0 {y+10}H{W}" stroke="{ink}" stroke-width=".9"/>'
            + ''.join(f'<path d="M{x} {y+10}q6 10 12 0" fill="none" stroke="{ink}" stroke-width=".8"/>' for x in range(0, W, 16)))

def gopura(cx, base, w, tiers, ink=LIGHT):
    out, y, cw = [], base, w
    for i in range(tiers):
        th = 30 if i == 0 else 22
        top = cw * .82
        out.append(f'<path d="M{cx-cw/2} {y}L{cx-top/2} {y-th}H{cx+top/2}L{cx+cw/2} {y}Z" fill="none" stroke="{ink}" stroke-width="1.1"/>')
        n = max(2, int(cw // 18))
        for k in range(n):
            px = cx - cw/2 + (k + .5) * cw / n
            out.append(f'<path d="M{px-3} {y-4}v-{th-10}a3 3 0 0 1 6 0v{th-10}" fill="none" stroke="{ink}" stroke-width=".7"/>')
        y -= th; cw = top
    out.append(f'<path d="M{cx-cw/2} {y}Q{cx} {y-26} {cx+cw/2} {y}Z" fill="none" stroke="{ink}" stroke-width="1.1"/>')
    for k in range(3): out.append(f'<path d="M{cx} {y-14-k*7}m-4 0a4 3 0 1 0 8 0a4 3 0 1 0 -8 0" fill="none" stroke="{ink}" stroke-width=".8"/>')
    return ''.join(out)

def setting(kind='hall'):
    if kind == 'hall':
        return wall() + eave(26) + ''.join(hoysala_pillar(x, 262, 222) for x in (70, 200, 600, 730)) + floor()
    if kind == 'court':
        return (wall(250) + gopura(650, 250, 210, 5) + ''.join(hoysala_pillar(x, 250, 170, 26) for x in (60, 150)) +
                f'<path d="M0 250H{W}" stroke="{LIGHT}"/>' + floor(250))
    if kind == 'office':
        return (wall() + eave(26) + hoysala_pillar(60, 262, 222) + hoysala_pillar(740, 262, 222) +
                f'<rect x="150" y="62" width="150" height="110" fill="none" stroke="{LIGHT}" stroke-width="1.2"/>' +
                ''.join(f'<path d="M{150+i*30} 62V172" stroke="{FAINT}"/>' for i in range(1, 5)) +
                f'<rect x="520" y="70" width="140" height="150" fill="none" stroke="{LIGHT}"/>' +
                ''.join(f'<path d="M520 {70+i*30}H660" stroke="{LIGHT}" stroke-width=".9"/>' for i in range(1, 5)) +
                ''.join(f'<rect x="{528+j*18}" y="{78+i*30}" width="12" height="22" fill="url(#h3)" stroke="{FAINT}" stroke-width=".6"/>' for i in range(5) for j in range(7)) + floor())
    return floor()

# ---------- props ----------
def table(x, y, w, h=16, legs=True):
    out = f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x} {y+h}h{w}v6h-{w}z" fill="url(#h1)" stroke="{DARK}" stroke-width="1"/>'
    if legs: out += f'<path d="M{x+14} {y+h+6}V{262+6}M{x+w-14} {y+h+6}V{262+6}" stroke="{INK}" stroke-width="3"/>'
    return out

def lamp(x, base, s=1.0):
    """Brass deepa stand with a lit wick."""
    return (f'<path d="M{x-18*s} {base}h{36*s}l-6 -8h-{24*s-12}z" fill="#fff" stroke="{INK}" stroke-width="1.3"/>'
            f'<path d="M{x-3*s} {base-8}V{base-70*s}h{6*s}V{base-8}" fill="url(#h1)" stroke="{INK}" stroke-width="1.1"/>'
            + ''.join(f'<ellipse cx="{x}" cy="{base-20*s-i*16*s}" rx="{7*s}" ry="{3*s}" fill="#fff" stroke="{INK}" stroke-width="1"/>' for i in range(3)) +
            f'<path d="M{x-22*s} {base-70*s}q{22*s} {16*s} {44*s} 0z" fill="#fff" stroke="{INK}" stroke-width="1.4"/>'
            f'<path d="M{x} {base-92*s}c{6*s} {8*s} {6*s} {14*s} 0 {18*s}c-{6*s} -{4*s} -{6*s} -{10*s} 0 -{18*s}z" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
            f'<path d="M{x} {base-84*s}c{2*s} {3*s} {2*s} {6*s} 0 {8*s}" stroke="{DARK}" stroke-width="1" fill="none"/>')

def ledger(x, y, w=150, h=100, lines=6, tilt=0):
    out = (f'<g transform="rotate({tilt} {x+w/2} {y+h/2})"><path d="M{x} {y+6}L{x+w/2} {y}L{x+w} {y+6}V{y+h}L{x+w/2} {y+h-6}L{x} {y+h}Z" fill="#fff" stroke="{INK}" stroke-width="1.5"/>'
           f'<path d="M{x+w/2} {y}V{y+h-6}" stroke="{DARK}" stroke-width="1.2"/>')
    for i in range(lines):
        yy = y + 18 + i * (h - 30) / lines
        out += f'<path d="M{x+10} {yy+2}L{x+w/2-8} {yy}M{x+w/2+8} {yy}L{x+w-10} {yy+2}" stroke="{MID}" stroke-width="1"/>'
        out += f'<path d="M{x+w/2-30} {yy-3}v6M{x+w-34} {yy-3}v6" stroke="{LIGHT}" stroke-width=".8"/>'
    return out + f'<path d="M{x} {y+h}L{x+w/2} {y+h-6}L{x+w} {y+h}v4L{x+w/2} {y+h-2}L{x} {y+h+4}z" fill="url(#h1)" stroke="{DARK}" stroke-width="1"/></g>'

def coins(x, y, n=5, r=16):
    out = ''
    for i in range(n):
        yy = y - i * 6
        out += f'<path d="M{x-r} {yy}v6a{r} {r*.38} 0 0 0 {2*r} 0v-6" fill="url(#h1)" stroke="{INK}" stroke-width="1.1"/><ellipse cx="{x}" cy="{yy}" rx="{r}" ry="{r*.38}" fill="#fff" stroke="{INK}" stroke-width="1.1"/>'
    return out + f'<path d="M{x-5} {y-n*6+6-1}h10M{x-5} {y-n*6+6+2}h10M{x-2} {y-n*6+6-1}c6 0 6 5 0 5l5 4" fill="none" stroke="{DARK}" stroke-width=".9"/>'

def notes(x, y, w=110, h=48, n=4, band=True):
    out = ''
    for i in range(n):
        out += f'<path d="M{x+i*3} {y-i*5}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.1"/><path d="M{x+i*3+8} {y-i*5+8}h{w-16}v{h-16}h-{w-16}z" fill="none" stroke="{LIGHT}" stroke-width=".8"/>'
    top = n - 1
    out += f'<ellipse cx="{x+top*3+w/2}" cy="{y-top*5+h/2}" rx="12" ry="14" fill="url(#h3)" stroke="{MID}" stroke-width=".9"/>'
    if band: out += f'<path d="M{x+top*3+w*.3} {y-top*5}v{h}h16v-{h}z" fill="url(#h2)" stroke="{INK}" stroke-width="1"/>'
    return out

def padlock(x, y, s=1.0):
    return (f'<path d="M{x-9*s} {y}v-{10*s}a{9*s} {9*s} 0 0 1 {18*s} 0v{10*s}" fill="none" stroke="{INK}" stroke-width="{3*s}"/>'
            f'<rect x="{x-14*s}" y="{y}" width="{28*s}" height="{24*s}" rx="{3*s}" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/><circle cx="{x}" cy="{y+10*s}" r="{3*s}" fill="{INK}"/><path d="M{x} {y+12*s}v{6*s}" stroke="{INK}" stroke-width="{2*s}"/>')

def seal(x, y, r=26, text=True):
    out = f'<circle cx="{x}" cy="{y}" r="{r}" fill="#fff" stroke="{INK}" stroke-width="1.6"/><circle cx="{x}" cy="{y}" r="{r-6}" fill="none" stroke="{DARK}" stroke-width="1"/>'
    out += ''.join(f'<path d="M{x} {y-r+9}l2 -3l2 3" fill="none" stroke="{MID}" stroke-width=".8" transform="rotate({a} {x} {y})"/>' for a in range(0, 360, 24))
    out += f'<path d="M{x-8} {y+6}q8 -20 16 0M{x-11} {y+8}h22" fill="none" stroke="{INK}" stroke-width="1.3"/>'
    return out

def stamp(x, y):
    return (f'<path d="M{x-26} {y}h52v-14h-52z" fill="url(#h2)" stroke="{INK}" stroke-width="1.4"/><path d="M{x-16} {y-14}h32l-6 -20h-20z" fill="#fff" stroke="{INK}" stroke-width="1.4"/>'
            f'<path d="M{x-8} {y-34}v-26a8 8 0 0 1 16 0v26" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/><ellipse cx="{x}" cy="{y-62}" rx="13" ry="9" fill="#fff" stroke="{INK}" stroke-width="1.4"/>')

def paper(x, y, w, h, lines=5, tilt=0, title=True, sign=False):
    out = f'<g transform="rotate({tilt} {x+w/2} {y+h/2})"><path d="M{x} {y}h{w-16}l16 16v{h-16}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.4"/><path d="M{x+w-16} {y}v16h16" fill="none" stroke="{DARK}" stroke-width="1"/>'
    if title: out += f'<path d="M{x+14} {y+20}h{w*.45}" stroke="{DARK}" stroke-width="2.4"/>'
    for i in range(lines):
        yy = y + 38 + i * (h - 56) / max(lines, 1)
        out += f'<path d="M{x+14} {yy}h{w-28 - (i % 3) * 18}" stroke="{MID}" stroke-width="1"/>'
    if sign: out += f'<path d="M{x+w-80} {y+h-18}c8 -12 14 6 22 -4s12 8 20 -2 10 4 16 0" fill="none" stroke="{INK}" stroke-width="1.3"/>'
    return out + '</g>'

def loupe(x, y, r=30):
    return (f'<circle cx="{x}" cy="{y}" r="{r}" fill="#ffffff99" stroke="{INK}" stroke-width="5"/><circle cx="{x}" cy="{y}" r="{r-6}" fill="none" stroke="{LIGHT}" stroke-width="1"/>'
            f'<path d="M{x-r*.45} {y-r*.35}a{r*.6} {r*.6} 0 0 1 {r*.5} -{r*.3}" fill="none" stroke="{LIGHT}" stroke-width="2"/>'
            f'<path d="M{x+r*.72} {y+r*.72}l{r*.9} {r*.9}" stroke="{INK}" stroke-width="10"/><path d="M{x+r*.72} {y+r*.72}l{r*.9} {r*.9}" stroke="url(#h2)" stroke-width="6"/>')

def kalasha(x, base, s=1.0):
    return (f'<path d="M{x-24*s} {base}q-8 -30 {8*s} -44h{32*s}q{16*s} 14 {8*s} 44z" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/>'
            f'<path d="M{x-12*s} {base-44*s}v-8h{24*s}v8" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
            + ''.join(f'<path d="M{x} {base-52*s}q{d*16*s} -10 {d*26*s} -4q-{d*12*s} -14 -{d*26*s} 4" fill="#fff" stroke="{INK}" stroke-width="1"/>' for d in (-1, 1)) +
            f'<ellipse cx="{x}" cy="{base-62*s}" rx="{11*s}" ry="{12*s}" fill="url(#h3)" stroke="{INK}" stroke-width="1.2"/>')

def printer(x, y, w=170, h=70):
    return (f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x} {y+h-14}h{w}" stroke="{DARK}"/>'
            f'<path d="M{x+20} {y}l8 -16h{w-56}l8 16" fill="url(#h1)" stroke="{INK}" stroke-width="1.3"/>'
            f'<circle cx="{x+w-22}" cy="{y+22}" r="5" fill="{INK}"/><path d="M{x+16} {y+22}h50" stroke="{MID}" stroke-width="3"/>')

def slip(x, y, w=70, h=110, qr=True, tilt=0):
    out = f'<g transform="rotate({tilt} {x+w/2} {y+h/2})"><path d="M{x} {y}h{w}v{h}l-6 -4l-6 4l-6 -4l-6 4l-6 -4l-6 4l-6 -4l-6 4l-6 -4l-6 4l-6 -4l-{w-66} 4z" fill="#fff" stroke="{INK}" stroke-width="1.3"/>'
    out += f'<path d="M{x+10} {y+14}h{w-20}M{x+10} {y+24}h{w-34}" stroke="{DARK}" stroke-width="1.6"/>'
    if qr:
        q = 30
        out += f'<rect x="{x+w/2-q/2}" y="{y+36}" width="{q}" height="{q}" fill="#fff" stroke="{INK}" stroke-width="1"/>'
        cells = [(i, j) for i in range(6) for j in range(6) if (i * 7 + j * 3 + i * j) % 3 == 0]
        out += ''.join(f'<rect x="{x+w/2-q/2+2+i*4.4}" y="{y+38+j*4.4}" width="4" height="4" fill="{INK}"/>' for i, j in cells)
    out += f'<path d="M{x+10} {y+h-28}h{w-20}M{x+10} {y+h-18}h{w-30}" stroke="{MID}"/>'
    return out + '</g>'

def scales(x, y, s=1.0):
    return (f'<path d="M{x} {y}V{y+150*s}M{x-40*s} {y+150*s}h{80*s}" stroke="{INK}" stroke-width="4"/><path d="M{x-90*s} {y+16*s}H{x+90*s}" stroke="{INK}" stroke-width="3"/>'
            f'<circle cx="{x}" cy="{y}" r="6" fill="#fff" stroke="{INK}" stroke-width="2"/>'
            + ''.join(f'<path d="M{x+d*90*s} {y+16*s}l-24 60M{x+d*90*s} {y+16*s}l24 60" stroke="{DARK}" stroke-width="1"/><path d="M{x+d*90*s-34} {y+76*s}h68q-6 22 -34 22q-28 0 -34 -22z" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/>' for d in (-1, 1)))

def keyring(x, y):
    out = f'<circle cx="{x}" cy="{y}" r="22" fill="none" stroke="{INK}" stroke-width="3"/>'
    for a, l in ((40, 70), (80, 60), (120, 74)):
        rad = math.radians(a); ex, ey = x + 22 * math.cos(rad), y + 22 * math.sin(rad)
        out += (f'<g transform="rotate({a-90} {ex} {ey})"><circle cx="{ex}" cy="{ey+12}" r="10" fill="#fff" stroke="{INK}" stroke-width="1.6"/><circle cx="{ex}" cy="{ey+12}" r="3" fill="none" stroke="{INK}"/>'
                f'<path d="M{ex-3} {ey+22}h6v{l}h-6z" fill="url(#h1)" stroke="{INK}" stroke-width="1.3"/><path d="M{ex+3} {ey+22+l-16}h8v6h-8M{ex+3} {ey+22+l-6}h6v6h-6" fill="#fff" stroke="{INK}" stroke-width="1.2"/></g>')
    return out + f'<path d="M{x-40} {y+90}h80v18h-80z" fill="#fff" stroke="{INK}" stroke-width="1.3"/><path d="M{x-30} {y+99}h40" stroke="{MID}"/>'

def sacks(x, base, n=3):
    out = ''
    for i in range(n):
        cx = x + i * 66
        out += f'<path d="M{cx-30} {base}q-6 -50 6 -78q24 -8 48 0q12 28 6 78z" fill="#fff" stroke="{INK}" stroke-width="1.5"/><path d="M{cx-14} {base-78}q14 -14 28 0" fill="none" stroke="{INK}" stroke-width="1.3"/>'
        out += f'<path d="M{cx-26} {base}q-4 -40 4 -70" fill="none" stroke="url(#h1)" stroke-width="10"/><path d="M{cx-12} {base-44}h24v14h-24z" fill="none" stroke="{MID}"/>'
    return out

def turnstile(x, base):
    return (f'<path d="M{x-40} {base}V{base-110}h80V{base}" fill="url(#h3)" stroke="{INK}" stroke-width="1.6"/><path d="M{x-40} {base-110}h80v-12h-80z" fill="#fff" stroke="{INK}" stroke-width="1.4"/>'
            f'<circle cx="{x+40}" cy="{base-70}" r="10" fill="#fff" stroke="{INK}" stroke-width="1.6"/>'
            + ''.join(f'<path d="M{x+40} {base-70}l{70*math.cos(math.radians(a))} {26*math.sin(math.radians(a))}" stroke="{INK}" stroke-width="5"/>' for a in (0, 120, 240)) +
            f'<rect x="{x-30}" y="{base-104}" width="30" height="18" rx="3" fill="{INK}"/><path d="M{x-24} {base-95}l5 5l9 -10" stroke="#fff" stroke-width="2" fill="none"/>')

def terminal(x, y, w=120, h=90):
    return (f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x+8} {y+8}h{w-16}v{h-26}h-{w-16}z" fill="url(#h3)" stroke="{DARK}" stroke-width="1"/>'
            f'<path d="M{x+w/2-14} {y+h}l-6 24h40l-6 -24" fill="#fff" stroke="{INK}" stroke-width="1.4"/><path d="M{x+w/2-30} {y+h+24}h60" stroke="{INK}" stroke-width="3"/>'
            f'<path d="M{x+18} {y+26}h40M{x+18} {y+38}h60M{x+18} {y+50}h30" stroke="{DARK}" stroke-width="2"/>')

def tablet(x, y, w=70, h=100, tilt=0):
    return (f'<g transform="rotate({tilt} {x+w/2} {y+h/2})"><rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="#fff" stroke="{INK}" stroke-width="1.6"/><rect x="{x+6}" y="{y+10}" width="{w-12}" height="{h-24}" fill="url(#h3)" stroke="{DARK}"/>'
            f'<circle cx="{x+w/2}" cy="{y+h-7}" r="3" fill="none" stroke="{INK}"/><path d="M{x+16} {y+34}l10 10l20 -22" fill="none" stroke="{INK}" stroke-width="3"/></g>')

def scroll(x, y, w=220, h=120):
    return (f'<path d="M{x+14} {y}h{w-28}v{h}h-{w-28}z" fill="#fff" stroke="{INK}" stroke-width="1.5"/>'
            + ''.join(f'<path d="M{xx} {y-8}a10 10 0 0 1 0 20v{h-4}a10 10 0 0 1 0 -20z" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/>' for xx in (x + 14, x + w - 14)) +
            f'<path d="M{x+36} {y+22}h{w*.45}" stroke="{DARK}" stroke-width="2.4"/>' + ''.join(f'<path d="M{x+36} {y+42+i*14}h{w-76-(i%2)*30}" stroke="{MID}"/>' for i in range(5)))

def calendar(x, y, w=150, h=120):
    out = f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x} {y}h{w}v22h-{w}z" fill="url(#h2)" stroke="{INK}" stroke-width="1.3"/>'
    out += ''.join(f'<path d="M{x+20+i*36} {y-10}v18" stroke="{INK}" stroke-width="3"/>' for i in range(4))
    for r in range(4):
        for c in range(7):
            cx, cy = x + 12 + c * 19.5, y + 34 + r * 21
            out += f'<rect x="{cx}" y="{cy}" width="14" height="14" fill="none" stroke="{LIGHT}" stroke-width=".8"/>'
    return out + f'<circle cx="{x+12+3*19.5+7}" cy="{y+34+2*21+7}" r="11" fill="none" stroke="{INK}" stroke-width="1.6"/>'

def crown(x, base, s=1.0):
    pts = ''.join(f'L{x-60*s+i*20*s} {base-60*s - (24*s if i % 2 == 0 else 0) - (14*s if i == 3 else 0)}' for i in range(7))
    out = f'<path d="M{x-66*s} {base}{pts}L{x+66*s} {base}Z" fill="url(#h3)" stroke="{INK}" stroke-width="1.6"/>'
    out += f'<path d="M{x-66*s} {base}h{132*s}v-14h-{132*s}z" fill="#fff" stroke="{INK}" stroke-width="1.4"/>'
    out += ''.join(f'<ellipse cx="{x-50*s+i*20*s}" cy="{base-7*s}" rx="{5*s}" ry="{4*s}" fill="{DARK if i%2 else "#fff"}" stroke="{INK}"/>' for i in range(6))
    out += ''.join(f'<path d="M{x-60*s+i*40*s} {base-82*s}l6 8l-6 8l-6 -8z" fill="#fff" stroke="{INK}"/>' for i in range(4))
    return out

def plot(x, y, w=240, h=130):
    out = f'<path d="M{x} {y+h}l{w*.18} -{h}h{w*.64}l{w*.18} {h}z" fill="#fff" stroke="{INK}" stroke-width="1.5"/>'
    out += ''.join(f'<path d="M{x+w*.09+i*w*.82/5} {y+h}l{w*.04} -{h}" stroke="{LIGHT}" stroke-dasharray="4 4"/>' for i in range(1, 5))
    out += f'<path d="M{x+w*.12} {y+h*.5}h{w*.76}" stroke="{LIGHT}" stroke-dasharray="4 4"/>'
    out += f'<path d="M{x+w*.4} {y+h*.5}l{w*.12} -{h*.25}l{w*.12} {h*.25}v{h*.3}h-{w*.24}z" fill="url(#h3)" stroke="{INK}" stroke-width="1.3"/>'
    return out + ''.join(f'<path d="M{px} {y+h*.85}v-26l10 6l-10 6" fill="#fff" stroke="{INK}" stroke-width="1.3"/>' for px in (x + w * .16, x + w * .84))

def arrows_cycle(x, y, r=34):
    return (f'<path d="M{x-r} {y}a{r} {r} 0 0 1 {r*1.7} -{r*.5}" fill="none" stroke="{INK}" stroke-width="3"/><path d="M{x+r*.7} {y-r*.5}l-12 -6m12 6l-4 12" stroke="{INK}" stroke-width="3"/>'
            f'<path d="M{x+r} {y}a{r} {r} 0 0 1 -{r*1.7} {r*.5}" fill="none" stroke="{INK}" stroke-width="3"/><path d="M{x-r*.7} {y+r*.5}l12 6m-12 -6l4 -12" stroke="{INK}" stroke-width="3"/>')

def certificate(x, y, w=230, h=150):
    return (f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x+8} {y+8}h{w-16}v{h-16}h-{w-16}z" fill="none" stroke="{DARK}" stroke-width="1"/>'
            + ''.join(f'<path d="M{x+8+i*12} {y+8}q6 -6 12 0" fill="none" stroke="{LIGHT}" stroke-width=".8"/>' for i in range(int((w-16)/12))) +
            f'<path d="M{x+w*.25} {y+34}h{w*.5}" stroke="{INK}" stroke-width="3"/><path d="M{x+w*.18} {y+56}h{w*.64}M{x+w*.22} {y+72}h{w*.56}M{x+w*.3} {y+88}h{w*.4}" stroke="{MID}"/>'
            + seal(x + w - 50, y + h - 40, 22) + f'<path d="M{x+w-62} {y+h-20}l-8 34l12 -8l8 10l4 -34M{x+w-38} {y+h-20}l8 34l-12 -8l-8 10" fill="url(#h2)" stroke="{INK}" stroke-width="1"/>'
            f'<path d="M{x+30} {y+h-30}c8 -12 14 6 22 -4s12 8 20 -2" fill="none" stroke="{INK}" stroke-width="1.3"/>')

def chain(x, y, n=5):
    return ''.join(f'<ellipse cx="{x+i*30}" cy="{y}" rx="20" ry="11" fill="none" stroke="{INK}" stroke-width="3" transform="rotate({-15 if i%2 else 15} {x+i*30} {y})"/>' for i in range(n))

def hundi(x, base, w=170, h=150):
    """Temple hundi: a brass-banded box with a coin slot, a cloth cover and two seals with padlocks."""
    top = base - h
    out = f'<path d="M{x} {base}V{top+20}q0 -20 20 -20h{w-40}q20 0 20 20V{base}z" fill="#fff" stroke="{INK}" stroke-width="1.8"/>'
    out += ''.join(f'<path d="M{x} {yy}h{w}" stroke="{INK}" stroke-width="1.2"/><path d="M{x} {yy+3}h{w}v7h-{w}z" fill="url(#h2)" stroke="{DARK}" stroke-width=".8"/>' for yy in (top + 40, base - 40))
    out += f'<path d="M{x+w/2-36} {top+12}h72v8h-72z" fill="{INK}"/><path d="M{x+w/2-48} {top+4}h96" stroke="{DARK}" stroke-width="1"/>'
    out += f'<path d="M{x+w*.18} {top+56}h{w*.64}v{h-108}h-{w*.64}z" fill="url(#h3)" stroke="{DARK}" stroke-width="1"/>'
    out += lotus(x + w / 2, top + 86, 26) + padlock(x + w * .27, base - 58, .9) + padlock(x + w * .73, base - 58, .9)
    out += f'<path d="M{x-6} {base}h{w+12}v10h-{w+12}z" fill="url(#h1)" stroke="{INK}" stroke-width="1.3"/>'
    return out

def lotus(cx, cy, r):
    out = ''.join(f'<path d="M{cx} {cy}q-{r*.3} -{r*.5} 0 -{r*.9}q{r*.3} {r*.4} 0 {r*.9}z" fill="#fff" stroke="{INK}" stroke-width="1" transform="rotate({a} {cx} {cy})"/>' for a in (-60, -30, 0, 30, 60))
    return out + f'<path d="M{cx-r*.8} {cy}q{r*.8} {r*.4} {r*1.6} 0" fill="none" stroke="{INK}" stroke-width="1"/>'

def till(x, y, w=200, h=90):
    out = f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="#fff" stroke="{INK}" stroke-width="1.6"/><path d="M{x-14} {y+h}h{w+28}l-10 26h-{w+8}z" fill="url(#h1)" stroke="{INK}" stroke-width="1.4"/>'
    for i in range(5):
        out += f'<path d="M{x+8+i*(w-16)/5} {y+8}v{h-16}" stroke="{DARK}" stroke-width="1"/>'
    for i in range(3):
        out += f'<path d="M{x+14+i*(w-16)/5} {y+16}h{(w-16)/5-12}v40h-{(w-16)/5-12}z" fill="#fff" stroke="{INK}" stroke-width="1"/><path d="M{x+18+i*(w-16)/5} {y+28}h{(w-16)/5-20}" stroke="{LIGHT}"/>'
    for i in range(3, 5):
        cx = x + 8 + (i + .5) * (w - 16) / 5
        out += ''.join(f'<ellipse cx="{cx}" cy="{y+h-18-k*6}" rx="{(w-16)/10-6}" ry="5" fill="#fff" stroke="{INK}" stroke-width="1"/>' for k in range(4))
    return out + f'<circle cx="{x+w/2}" cy="{y+h+13}" r="4" fill="{INK}"/>'

def ribbon_book(x, y, w=110, h=140):
    return (f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="url(#h1)" stroke="{INK}" stroke-width="1.6"/><path d="M{x+8} {y}v{h}" stroke="{INK}" stroke-width="1.4"/>'
            f'<path d="M{x+26} {y+30}h{w-44}v34h-{w-44}z" fill="#fff" stroke="{INK}" stroke-width="1.2"/><path d="M{x+34} {y+42}h{w-60}M{x+34} {y+52}h{w-74}" stroke="{DARK}"/>'
            f'<path d="M{x+w-30} {y+h}v26l8 -8l8 8v-26" fill="#fff" stroke="{INK}" stroke-width="1.2"/>')

def pen(x, y, l=120, a=-30):
    return (f'<g transform="rotate({a} {x} {y})"><path d="M{x} {y}h{l}v10h-{l}z" fill="url(#h2)" stroke="{INK}" stroke-width="1.3"/><path d="M{x} {y}l-18 5l18 5z" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
            f'<path d="M{x+l-26} {y}v10" stroke="{INK}"/></g>')

def clipboard(x, y, w=140, h=180, checks=5):
    out = f'<path d="M{x} {y}h{w}v{h}h-{w}z" fill="url(#h1)" stroke="{INK}" stroke-width="1.6"/><path d="M{x+10} {y+16}h{w-20}v{h-26}h-{w-20}z" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
    out += f'<path d="M{x+w/2-26} {y-6}h52v22h-52z" fill="#fff" stroke="{INK}" stroke-width="1.5"/><circle cx="{x+w/2}" cy="{y}" r="5" fill="none" stroke="{INK}" stroke-width="1.4"/>'
    for i in range(checks):
        yy = y + 40 + i * (h - 60) / checks
        out += f'<rect x="{x+22}" y="{yy-8}" width="14" height="14" fill="none" stroke="{INK}" stroke-width="1.2"/><path d="M{x+44} {yy}h{w-70-(i%2)*20}" stroke="{MID}"/>'
        if i < checks - 2: out += f'<path d="M{x+24} {yy-2}l5 6l9 -12" fill="none" stroke="{INK}" stroke-width="2"/>'
    return out

def document_stack(x, y, n=3, w=150, h=110):
    return ''.join(paper(x + i * 12, y - i * 10, w, h, lines=4, tilt=(-4 + i * 4)) for i in range(n))

def map_karnataka(x, y, s=1.0):
    pts = [(0, 40), (30, 0), (80, 10), (110, 50), (150, 60), (170, 110), (140, 160), (150, 210), (100, 230), (60, 200), (40, 150), (10, 120)]
    d = 'M' + ' L'.join(f'{x+px*s} {y+py*s}' for px, py in pts) + 'Z'
    out = f'<path d="{d}" fill="url(#h3)" stroke="{INK}" stroke-width="1.6"/>'
    for px, py in ((60, 60), (100, 120), (70, 170), (120, 190)):
        out += f'<path d="M{x+px*s} {y+py*s}c-8 -12 -8 -20 0 -24c8 4 8 12 0 24z" fill="#fff" stroke="{INK}" stroke-width="1.2"/>'
    return out

# ---------- scenes (one per sub-page without approved art of its own) ----------
S = {}
S['hundi'] = ('Sealed temple hundi with two padlocks', 'hall', hundi(315, 262) + lamp(560, 262, 1.1) + coins(230, 256, 6, 18) + coins(520, 258, 3, 14) + kalasha(640, 262, .9))
S['tills'] = ('Cash till drawer with notes and counted coins', 'office', table(150, 210, 500) + till(300, 120) + notes(170, 196, 100, 40, 3) + coins(560, 204, 6, 18) + coins(610, 206, 4, 14) + pen(470, 214, 90, -8))
S['reprints'] = ('Receipt printer with a duplicate slip awaiting approval', 'office', table(140, 214, 520) + printer(300, 144) + slip(340, 40, 80, 120) + slip(520, 104, 70, 100, tilt=8) + stamp(220, 212) + seal(600, 188, 20))
S['gate-exceptions'] = ('Gate turnstile with a ticket set aside for review', 'court', turnstile(330, 262) + slip(470, 150, 60, 90, tilt=-12) + tablet(560, 140, 66, 96, tilt=6) + lamp(170, 262, 1.0))
S['reconcile'] = ('Bank remittance reconciled against the day ledger', 'office', table(110, 214, 580) + ledger(150, 110, 170, 96, 6, -3) + notes(370, 196, 110, 44, 4) + arrows_cycle(540, 160) + paper(590, 96, 90, 110, 4, 6, sign=True))
S['corrections'] = ('Ledger entry corrected with a signed note', 'office', table(140, 214, 520) + ledger(190, 106, 190, 104, 6, -2) + paper(420, 92, 140, 118, 4, 5, sign=True) + pen(590, 140, 110, 30) + stamp(250, 212))
S['certificates'] = ('Donation certificate with the temple seal', 'hall', table(150, 214, 500) + certificate(270, 50, 250, 156) + kalasha(600, 214, .8) + pen(200, 196, 90, -18))
S['ledger'] = ('Fund journal open on the accounts desk', 'office', table(120, 214, 560) + ledger(220, 96, 260, 116, 7, -1) + coins(560, 206, 5, 16) + seal(160, 186, 22) + pen(500, 216, 110, -10))
S['valuables'] = ('Valuables register with a sealed pouch and loupe', 'hall', table(150, 214, 500) + ribbon_book(220, 70, 110, 140) + crown(460, 206, .8) + loupe(600, 140, 30))
S['accommodation-setup'] = ('Room keys and the approved tariff card', 'hall', table(150, 214, 500) + keyring(270, 82) + paper(380, 70, 160, 140, 5, -3) + kalasha(600, 214, .8))
S['prasada-setup'] = ('Store of rice, ghee and jaggery for prasada', 'hall', sacks(220, 262, 3) + kalasha(480, 262, 1.1) + clipboard(560, 100, 110, 150, 4) + lamp(700, 262, .9))
S['devices'] = ('Counter terminal, receipt printer and gate tablet', 'office', table(110, 214, 580) + terminal(170, 92) + printer(350, 144, 150, 70) + tablet(560, 104, 70, 104, 6))
S['policies'] = ('Policy scroll held under the temple seal', 'hall', table(150, 214, 500) + scroll(250, 80, 250, 120) + seal(560, 170, 30) + lamp(640, 214, .8))
S['hospitality-accounts'] = ('Accommodation and prasada accounts closed for the day', 'office', table(120, 214, 560) + ledger(170, 100, 200, 110, 6, -2) + notes(410, 196, 100, 40, 3) + keyring(590, 70))
S['lineage'] = ('Evidence chain from receipt to ledger', 'office', table(110, 214, 580) + slip(160, 82, 70, 112, tilt=-6) + chain(270, 150, 4) + ledger(400, 104, 170, 100, 5) + loupe(610, 140, 28))
S['catalogue-new'] = ('New seva item drafted for the offering list', 'hall', table(150, 214, 500) + paper(250, 56, 180, 150, 6, -2) + lamp(500, 214, 1.0) + kalasha(600, 214, .8) + pen(430, 120, 110, 40))
S['statewide'] = ('Statewide definitions issued under the state seal', 'court', scroll(150, 90, 240, 130) + seal(430, 170, 34) + map_karnataka(520, 40, .9))
S['settings'] = ('Temple registry record and module register', 'office', table(140, 214, 520) + ribbon_book(210, 70, 110, 140) + clipboard(370, 50, 140, 160, 5) + seal(590, 180, 26))
S['onboard'] = ('A new temple entered into the state registry', 'court', document_stack(160, 110, 3, 150, 110) + gopura(440, 214, 120, 4, INK) + map_karnataka(560, 50, .8))
S['publish'] = ('Definition published for temples to adopt', 'court', scroll(170, 80, 250, 130) + stamp(500, 222) + document_stack(560, 120, 2, 110, 90))
S['districts'] = ('District temples on the jurisdiction map', 'court', map_karnataka(250, 40, 1.05) + clipboard(470, 70, 130, 170, 5) + loupe(660, 120, 28))
S['access'] = ('Assignment register with the staff seal', 'hall', table(150, 214, 500) + ribbon_book(230, 70, 110, 140) + keyring(450, 70) + seal(600, 180, 24))
S['refunds-queue'] = ('Refund slips waiting for a decision', 'office', table(140, 214, 520) + slip(220, 82, 70, 112, tilt=-6) + slip(310, 76, 70, 116, tilt=3) + arrows_cycle(470, 150) + coins(580, 206, 5, 16))
S['tenders-file'] = ('Tender file and works drawing', 'office', table(120, 214, 560) + document_stack(170, 120, 3, 150, 100) + plot(420, 70, 230, 130))
S['estate-plot'] = ('Temple land parcel with boundary stones', 'court', plot(240, 100, 300, 140) + clipboard(600, 80, 110, 150, 4))
S['governance-scales'] = ('Committee decision weighed and recorded', 'hall', scales(300, 60, .9) + ribbon_book(480, 90, 100, 130) + pen(600, 200, 100, -20))

def main(only=None):
    os.makedirs(OUT, exist_ok=True)
    n = 0
    for name, (label, kind, body) in S.items():
        if only and name not in only: continue
        with open(os.path.join(OUT, 'page-' + name + '.svg'), 'w') as f: f.write(frame(body, label, setting(kind)))
        n += 1
    print('wrote', n, 'page illustrations')

if __name__ == '__main__':
    main(set(sys.argv[1:]) or None)
