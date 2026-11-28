#!/usr/bin/env node
// QA for an edited cut: loudness, silences, black frames, contact sheet.
// Usage: node qa.mjs <final.mp4> <sheet.png>
import { spawnSync } from 'node:child_process'
const [file, sheet] = process.argv.slice(2)
const ff = (args) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr
const loud = ff(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'])
const sum = loud.slice(loud.lastIndexOf('Summary:'))
const num = (re) => Number((sum.match(re) || [])[1])
const sil = [...ff(['-i', file, '-af', 'silencedetect=n=-40dB:d=0.8', '-f', 'null', '-']).matchAll(/silence_duration: ([\d.]+)/g)].map((m) => +m[1])
const blk = [...ff(['-i', file, '-vf', 'blackdetect=d=0.3:pix_th=0.05', '-an', '-f', 'null', '-']).matchAll(/black_duration:([\d.]+)/g)].length
const dur = Number((ff(['-i', file]).match(/Duration: (\d+):(\d+):([\d.]+)/) || []).slice(1).reduce((a, v, i) => a + v * [3600, 60, 1][i], 0))
if (sheet) ff(['-y', '-i', file, '-vf', 'fps=1/5,scale=216:-1,tile=6x2', '-frames:v', '1', sheet])
console.log(JSON.stringify({ file, dur, lufs: num(/I:\s+(-?[\d.]+) LUFS/), truePeak: num(/Peak:\s+(-?[\d.]+) dBFS/), silences_over_0_8s: sil.length, longestSilence: Math.max(0, ...sil), blackSegments: blk }))
