# Commented cut: narrated intro over a blurred freeze, the clip in parts with narrated pauses, outro.
# usage: python -I commented_cut.py <work dir with raw.mp4 + c.ass> <plan.json> <out.mp4>
# plan.json: {"voice": "...", "cam": [x,y,w,h] | null, "title": "...", "segments": [{"say": "...", "at": 0.0} | {"clip": [a, b]}]}
import asyncio, json, os, subprocess, sys

import edge_tts

work, plan_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
plan = json.load(open(plan_path, encoding='utf-8'))
tmp = os.path.join(work, 'commented'); os.makedirs(tmp, exist_ok=True)
FPS, VENC = '30', ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30']
AENC = ['-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2']


def run(args, cwd=None):
    r = subprocess.run(args, cwd=cwd, capture_output=True)
    if r.returncode: raise SystemExit(r.stderr.decode('utf-8', 'replace')[-1500:])
    return r.stdout.decode('utf-8', 'replace')


def even(v): return max(2, round(v / 2) * 2)


def dur(p): return float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p]).strip())


def ts(t): return f'{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:05.2f}'


ASS_HEAD = '''[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Arial Black,76,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,7,2,5,60,60,0,1
Style: Tag,Arial Black,40,&H00000000,&H00000000,&H0000E6FF,&H00000000,1,0,0,0,100,100,2,0,3,14,0,8,60,60,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
'''

# 1) base: the whole clip in the 9:16 layout (full webcam overlay on top, game below, original captions, no title card)
print('@@progress 0/4\n[1/4] montando a base 9:16 com a camera nova', flush=True)
ass = open(os.path.join(work, 'c.ass'), encoding='utf-8').read().splitlines()
ass = [l for l in ass if not (l.startswith('Dialogue: 5,') and '\\an8' in l)]


def secs(t): h, m, s = t.split(':'); return int(h) * 3600 + int(m) * 60 + float(s)


import re

# words that should never close a caption block (they lean on the next word)
LEAN = {'o', 'a', 'os', 'as', 'um', 'uma', 'uns', 'umas', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'pra', 'pro', 'para',
        'por', 'pelo', 'pela', 'com', 'sem', 'e', 'ou', 'que', 'se', 'mas', 'me', 'te', 'lhe', 'ao', 'à', 'num', 'numa', 'é', 'tá', 'vai', 'foi'}


def phrase_groups(words, cap=3, gap=0.35):
    # 1-3 words per block, cut where the phrase breathes: punctuation, a pause, or the 3-word cap (never right after a leaning word)
    groups, cur = [], []
    for i, w in enumerate(words):
        cur.append(w)
        nxt = words[i + 1] if i + 1 < len(words) else None
        if nxt is None or re.search(r'[.,;:!?…]$', w[2]) or nxt[0] - w[1] > gap:
            groups.append(cur); cur = []
        elif len(cur) >= cap:
            if w[2].lower() in LEAN and len(cur) > 1:  # a leaning word opens the next block instead of closing this one
                cur.pop(); groups.append(cur); cur = [w]
            else:
                groups.append(cur); cur = []
    if cur: groups.append(cur)
    return groups


def group_events(words, total, y):
    ev = []
    for gi, grp in enumerate(groups := phrase_groups(words)):
        nstart = groups[gi + 1][0][0] if gi + 1 < len(groups) else total
        for j, (s, e, _) in enumerate(grp):
            end = grp[j + 1][0] if j + 1 < len(grp) else min(nstart, e + 0.6)
            # highlight by colour only: a scaled word widens the centred line and shoves its neighbours sideways
            txt = ' '.join(('{\\c&H00E6FF&}' if k == j else '{\\c&HFFFFFF&}') + w.strip('.,;:…').upper() for k, (_, _, w) in enumerate(grp))
            if end - s >= 0.02: ev.append(f'Dialogue: 2,{ts(s)},{ts(end)},Cap,,0,0,0,,{{\\pos(540,{y})}}{txt}')
    return ev


def one_track(lines):
    # rebuild the live captions on a single track with phrase-aware 1-3 word blocks (live-cuts.mjs emits fixed 3-word groups)
    cap = sorted((l for l in lines if l.startswith('Dialogue: 2,')), key=lambda l: secs(l.split(',')[1]))
    rest = [l for l in lines if not l.startswith('Dialogue: 2,')]
    words = []
    for l in cap:
        p = l.split(',', 9); m = re.search(r'\\c&H00E6FF&[^}]*\}([^{]+)', p[9])
        if m: words.append((secs(p[1]), secs(p[2]), m.group(1).strip()))
    return rest + group_events(words, words[-1][1] + 0.6 if words else 0, 1460)


ass = one_track(ass)
open(os.path.join(tmp, 'base.ass'), 'w', encoding='utf-8').write('\n'.join(ass) + '\n')
cam = plan.get('cam')
if cam:
    # Inset 4% on each side of the detected webcam box to avoid game border/gap bleeding above the yellow divider
    ix, iy = int(cam[2] * 0.04), int(cam[3] * 0.05)
    cx, cy, cw, ch = even(cam[0] + ix), even(cam[1] + iy), even(cam[2] - 2 * ix), even(cam[3] - 2 * iy)
    camv = f'[a]crop={cw}:{ch}:{cx}:{cy},scale=1080:700:force_original_aspect_ratio=increase,crop=1080:700[cam]'
else:
    camv = '[a]scale=1080:700:force_original_aspect_ratio=increase,crop=1080:700[cam]'
fc_no_line = f'[0:v]fps={FPS},split[a][b];{camv};[b]scale=-2:1220,crop=1080:1220[game];[cam][game]vstack[v]'
fc = f'[0:v]fps={FPS},split[a][b];{camv};[b]scale=-2:1220,crop=1080:1220[game];[cam][game]vstack,drawbox=y=696:w=iw:h=8:color=0xFFE600:t=fill,ass=base.ass[v]'
base = os.path.join(tmp, 'base.mp4')
fc_clean = fc_no_line  # pause frames are grabbed without captions or yellow line; line is drawn AFTER zoompan so it stays locked at y=696
if not (os.path.exists(base) and plan.get('reuse_base')): run(['ffmpeg', '-y', '-i', os.path.join(work, 'raw.mp4'), '-filter_complex', fc, '-map', '[v]', '-map', '0:a',
     '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', *VENC, *AENC, base], cwd=tmp)


# 2) narration with word timings -> 3-word captions, yellow highlight on the spoken word
def eleven(text, mp3):
    # eleven_v3 settings from 03-Arquitetura_e_Decisoes/ElevenLabs_Guia_pt-BR.md; audio tags like [excited] are spoken cues, not captions
    import base64, re, urllib.error, urllib.request
    model_id = plan.get('model', 'eleven_v3')
    raw_stab = float(plan.get('stability', 0.5))
    stab = min((0.0, 0.5, 1.0), key=lambda v: abs(v - raw_stab)) if model_id == 'eleven_v3' else raw_stab
    body = json.dumps({'text': text, 'model_id': model_id, 'language_code': 'pt',
                       'voice_settings': {'stability': stab, 'similarity_boost': 0.75, 'use_speaker_boost': True},
                       'seed': plan.get('seed', 4242)}).encode()  # same seed on every segment keeps the delivery consistent across parts
    req = urllib.request.Request(f'https://api.elevenlabs.io/v1/text-to-speech/{plan["voice"]}/with-timestamps?output_format=mp3_44100_128',
                                 body, {'xi-api-key': os.environ['ELEVENLABS_API_KEY'], 'Content-Type': 'application/json'})
    try:
        r = json.load(urllib.request.urlopen(req, timeout=120))
    except urllib.error.HTTPError as e:
        detail = e.read().decode('utf-8', 'replace')[:600]
        raise SystemExit(f'ElevenLabs HTTP {e.code}: {detail}')
    open(mp3, 'wb').write(base64.b64decode(r['audio_base64']))
    al = r['alignment']; chars, st0, en0 = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
    words, cur, cs, ce, tag = [], '', 0, 0, False
    for c, s, e in zip(chars, st0, en0):
        if c == '[': tag = True
        if tag:
            tag = c != ']'; continue
        if c.isspace():
            if cur.strip(' .,;:!?…'): words.append((cs, ce, cur.strip()))  # keep punctuation: it marks where a caption block ends
            cur = ''; continue
        if not cur: cs = s
        cur += c; ce = e
    if cur.strip(' .,;:!?…'): words.append((cs, ce, cur.strip()))
    return words


async def tts(text, mp3):
    com = edge_tts.Communicate(text, plan.get('voice', 'pt-BR-AntonioNeural'), rate=plan.get('rate', '+8%'), boundary='WordBoundary')
    words = []
    with open(mp3, 'wb') as f:
        async for c in com.stream():
            if c['type'] == 'audio': f.write(c['data'])
            elif c['type'] == 'WordBoundary': words.append((c['offset'] / 1e7, (c['offset'] + c['duration']) / 1e7, c['text']))
    return words


def narr_ass(words, total, title):
    ev = group_events(words, total, 1460)  # same track and grouping rules as the live captions
    if title and plan.get('show_tag', False):
        ev.append(f'Dialogue: 5,{ts(0)},{ts(total)},Tag,,0,0,0,,{{\\pos(540,620)}}{title.upper()}')
    return ASS_HEAD + '\n'.join(ev) + '\n'


eng_label = 'ElevenLabs' if plan.get('engine') == 'eleven' else 'Edge'
print(f'@@progress 1/4\n[2/4] gerando a narracao ({eng_label}) e as pausas com blur', flush=True)
parts, bdur = [], dur(base)
for i, seg in enumerate(plan['segments']):
    p = os.path.join(tmp, f'p{i:02d}.mp4')
    if 'clip' in seg:
        a, b = seg['clip']; b = min(b, bdur)
        cdur = max(0.1, b - a)
        af = f'afade=t=in:st=0:d=0.04,afade=t=out:st={max(0, cdur - 0.04):.3f}:d=0.04'
        run(['ffmpeg', '-y', '-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-i', base, '-af', af, *VENC, *AENC, p])
    else:
        mp3 = os.path.join(tmp, f'n{i:02d}.mp3')
        cache = mp3[:-4] + '.json'  # reuse an approved take when the line did not change, so a caption-only fix keeps the same voice
        hit = os.path.exists(cache) and os.path.exists(mp3) and json.load(open(cache, encoding='utf-8'))
        if hit and hit.get('say') == seg['say'] and hit.get('engine') == plan.get('engine'): words = [tuple(w) for w in hit['words']]
        else:
            words = eleven(seg['say'], mp3) if plan.get('engine') == 'eleven' else asyncio.run(tts(seg['say'], mp3))
            json.dump({'say': seg['say'], 'engine': plan.get('engine'), 'words': words}, open(cache, 'w', encoding='utf-8'), ensure_ascii=False)
        total = dur(mp3) + 0.22
        png = os.path.join(tmp, f'f{i:02d}.png')
        run(['ffmpeg', '-y', '-ss', f'{min(seg.get("at", 0), bdur - 0.1):.3f}', '-i', os.path.join(work, 'raw.mp4'), '-filter_complex', fc_clean, '-map', '[v]', '-frames:v', '1', png], cwd=tmp)
        open(os.path.join(tmp, f'n{i:02d}.ass'), 'w', encoding='utf-8').write(narr_ass(words, total, seg.get('tag')))
        # freeze the frame, blur & zoom webcam (1080x700) and gameplay (1080x1220) INDEPENDENTLY around their own centers
        # so the seam at y=700 NEVER shifts (zero stripe, zero streamer jump), then lock yellow divider at y=696
        bval = plan.get("blur", 10)
        zexpr = "1+0.0018*on"
        vf_complex = (
            f'[0:v]scale=1080:1920,split[zt][zb];'
            f'[zt]crop=1080:700:0:0,boxblur={bval}:1,eq=brightness=-0.06,'
            f'zoompan=z=\'{zexpr}\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=1:s=1080x700:fps={FPS}[top];'
            f'[zb]crop=1080:1220:0:700,boxblur={bval}:1,eq=brightness=-0.06,'
            f'zoompan=z=\'{zexpr}\':x=\'iw/2-(iw/zoom/2)\':y=\'ih/2-(ih/zoom/2)\':d=1:s=1080x1220:fps={FPS}[bot];'
            f'[top][bot]vstack,drawbox=y=696:w=iw:h=8:color=0xFFE600:t=fill,ass=n{i:02d}.ass[v]'
        )
        run(['ffmpeg', '-y', '-loop', '1', '-framerate', FPS, '-t', f'{total:.3f}', '-i', os.path.basename(png), '-i', os.path.basename(mp3),
             '-filter_complex', f'{vf_complex};[1:a]apad,atrim=0:{total:.3f},loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.03,afade=t=out:st={max(0, total - 0.04):.3f}:d=0.04[a]',
             '-map', '[v]', '-map', '[a]', '-t', f'{total:.3f}', *VENC, *AENC, os.path.basename(p)], cwd=tmp)
    parts.append(p)
    print(f'  parte {i + 1}/{len(plan["segments"])} ok ({dur(p):.1f}s)', flush=True)

# 3) join
print('@@progress 3/4\n[3/4] juntando as partes', flush=True)
ins = sum([['-i', p] for p in parts], [])
cc = ''.join(f'[{k}:v][{k}:a]' for k in range(len(parts))) + f'concat=n={len(parts)}:v=1:a=1[v][a]'
run(['ffmpeg', '-y', *ins, '-filter_complex', cc, '-map', '[v]', '-map', '[a]', *VENC, *AENC, '-movflags', '+faststart', out])
sheet = out[:-4] + '_quadros.png'
run(['ffmpeg', '-y', '-i', out, '-vf', 'fps=1/4,scale=216:-1,tile=5x4', '-frames:v', '1', sheet])
print('@@progress 4/4', flush=True)
print(f'COMMENTED_OK {out} ({dur(out):.1f}s)', flush=True)
