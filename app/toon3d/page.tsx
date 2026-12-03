"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Clapperboard, Loader2, Pause, Play, Sparkles, Wand2, Film, AlertCircle, CheckCircle2, BookOpen } from "lucide-react"
import { toast } from "sonner"
import {
  EMPTY_VOICE_SELECTION,
  VoiceSelectorPanel,
  validateVoiceStateClient,
  type VoiceSelectionState,
} from "@/components/voice-selector-panel"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import {
  TOON3D_CAMERA_PRESETS,
  TOON3D_LIGHT_OPTIONS,
  TOON3D_SET_OPTIONS,
  applyToon3dCameraPreset,
  autoFixToon3dScene,
  retimeToon3dSceneWithWords,
  validateToon3dScene,
  type Toon3dCameraPresetId,
  type Toon3dSceneSpec,
  type Toon3dTakeSpec,
  type Toon3dValidationReport,
} from "@/lib/toon3d-catalog"

type JobState = { id: string; status: string; progress: number; videoUrl?: string; sheetUrl?: string; error?: string }

export default function Toon3dPage() {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [topic, setTopic] = useState("")
  const [generating, setGenerating] = useState(false)
  const [scene, setScene] = useState<Toon3dSceneSpec | null>(null)
  const [report, setReport] = useState<Toon3dValidationReport | null>(null)
  const [engineReady, setEngineReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [currentTake, setCurrentTake] = useState<number | null>(null)
  const [voiceSel, setVoiceSel] = useState<VoiceSelectionState>(EMPTY_VOICE_SELECTION)
  const [job, setJob] = useState<JobState | null>(null)

  const send = useCallback((msg: Record<string, unknown>) => {
    frameRef.current?.contentWindow?.postMessage(msg, "*")
  }, [])

  // keep timing and the camera report in sync with every edit, then reload the preview
  const commitScene = useCallback((next: Toon3dSceneSpec) => {
    const timed = retimeToon3dSceneWithWords(next, [])
    setScene(timed)
    setReport(validateToon3dScene(timed))
    setPlaying(false)
    send({ type: "toon3d:load", scene: timed })
  }, [send])

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      const m = ev.data || {}
      if (typeof m.type !== "string" || !m.type.startsWith("toon3d:")) return
      if (m.type === "toon3d:loaded") setEngineReady(true)
      else if (m.type === "toon3d:time") { setTime(m.t); setCurrentTake(m.take) }
      else if (m.type === "toon3d:ended") setPlaying(false)
    }
    window.addEventListener("message", onMsg)
    return () => window.removeEventListener("message", onMsg)
  }, [])

  useEffect(() => {
    if (engineReady && scene) send({ type: "toon3d:load", scene })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineReady])

  async function generate(mode: "llm" | "example") {
    if (mode === "llm" && !topic.trim()) return toast.error("Escreva a ideia do vídeo.")
    setGenerating(true)
    try {
      const res = await fetch("/api/toon3d/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, topic }),
      })
      const data = await res.json()
      if (!data?.success) throw new Error(data?.error || "Falha ao gerar")
      commitScene(data.scene)
      toast.success(mode === "example" ? "Exemplo carregado." : `Roteiro criado (${data.scene.takes.length} takes).`)
    } catch (e: any) {
      toast.error(e?.message || "Erro ao gerar a cena")
    } finally {
      setGenerating(false)
    }
  }

  function updateTake(idx: number, patch: Partial<Toon3dTakeSpec>, camPreset?: Toon3dCameraPresetId) {
    if (!scene) return
    const takes = scene.takes.map((t, i) => {
      if (i !== idx) return t
      const merged = { ...t, ...patch }
      return camPreset ? applyToon3dCameraPreset(merged, camPreset) : merged
    })
    commitScene({ ...scene, takes })
  }

  function togglePlay() {
    if (!scene) return
    send({ type: playing ? "toon3d:pause" : "toon3d:play" })
    setPlaying(!playing)
  }

  function seekTake(t: Toon3dTakeSpec) {
    setPlaying(false)
    send({ type: "toon3d:pause" })
    send({ type: "toon3d:seek", t: (t.start || 0) + 0.3 })
  }

  async function render() {
    if (!scene) return
    const voiceErr = validateVoiceStateClient(voiceSel)
    if (voiceErr) return toast.error(voiceErr)
    try {
      const res = await fetch("/api/toon3d/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scene,
          voiceProvider: voiceSel.voiceProvider,
          voiceId: voiceSel.voiceId || undefined,
          voiceName: voiceSel.voiceName || undefined,
          audioPathOrUrl: voiceSel.audioPathOrUrl || undefined,
        }),
      })
      const data = await res.json()
      if (!data?.success) throw new Error(data?.error || "Falha ao enfileirar")
      setJob({ id: data.queueJobId, status: "queued", progress: 0 })
      toast.success("Render enfileirado no servidor.")
    } catch (e: any) {
      toast.error(e?.message || "Erro ao renderizar")
    }
  }

  useEffect(() => {
    if (!job || ["done", "failed", "cancelled"].includes(job.status)) return
    const iv = setInterval(async () => {
      try {
        const res = await fetch(`/api/render-queue?jobId=${encodeURIComponent(job.id)}`, { cache: "no-store" })
        const data = await res.json()
        const j = data?.job
        if (!j) return
        const meta = j.result_json || j.result_meta || {}
        setJob({
          id: job.id,
          status: j.status,
          progress: Number(j.progress_pct ?? j.progress ?? 0),
          videoUrl: j.result_url || meta.videoUrl,
          sheetUrl: meta.contactSheetUrl,
          error: j.error_message || undefined,
        })
      } catch {}
    }, 3000)
    return () => clearInterval(iv)
  }, [job])

  const errors = report?.issues.filter((i) => i.severity === "error") || []
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`

  return (
    <div className="flex-1 space-y-6 p-4 sm:p-6 lg:p-8 pt-4 sm:pt-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
          <Clapperboard className="h-7 w-7 text-primary" />
          Toon 3D
        </h2>
        <Badge variant="secondary" className="text-xs">Estilo RicksClips · Shorts 9:16</Badge>
      </div>
      <p className="text-sm text-muted-foreground max-w-3xl">
        Escreva a ideia, a IA monta o roteiro e as cenas em 3D. Confira na prévia, ajuste o que quiser e só então renderize com a voz que você escolher.
      </p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6 min-w-0">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">1. Ideia</CardTitle>
              <CardDescription>Uma história real com um truque, um golpe ou uma virada. Ex.: o ladrão que nunca carregou a arma.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={3} placeholder="Sobre o que é o vídeo?" />
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => generate("llm")} disabled={generating}>
                  {generating ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Sparkles className="h-4 w-4 mr-2" />}
                  Gerar roteiro e cenas
                </Button>
                <Button variant="outline" onClick={() => generate("example")} disabled={generating}>
                  <BookOpen className="h-4 w-4 mr-2" />
                  Carregar exemplo (Black Bart)
                </Button>
              </div>
            </CardContent>
          </Card>

          {scene && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <div>
                  <CardTitle className="text-base">2. Takes ({scene.takes.length})</CardTitle>
                  <CardDescription>{scene.title} · {fmt(scene.duration)} estimado (o tempo final segue a voz)</CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => { const r = autoFixToon3dScene(scene); commitScene(r.scene); toast.success(`${r.fixes.length} ajuste(s) aplicados.`) }}>
                  <Wand2 className="h-4 w-4 mr-1" /> Auto-corrigir
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {scene.takes.map((t, i) => {
                  const issues = report?.issues.filter((x) => x.takeIndex === i) || []
                  return (
                    <div key={t.id} className={`rounded-lg border p-3 space-y-2 ${currentTake === t.id ? "border-primary" : ""}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <button className="text-xs font-semibold text-primary hover:underline" onClick={() => seekTake(t)}>
                          Take {t.id} · {t.range || ""}
                        </button>
                        <select className="text-xs border rounded px-1 py-0.5 bg-background" value={t.set || "street"} onChange={(e) => updateTake(i, { set: e.target.value as any })}>
                          {TOON3D_SET_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        <select className="text-xs border rounded px-1 py-0.5 bg-background" value={t.lightMode || "ricksday"} onChange={(e) => updateTake(i, { lightMode: e.target.value as any })}>
                          {TOON3D_LIGHT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        <select className="text-xs border rounded px-1 py-0.5 bg-background" defaultValue="" onChange={(e) => e.target.value && updateTake(i, {}, e.target.value as Toon3dCameraPresetId)}>
                          <option value="">Câmera…</option>
                          {TOON3D_CAMERA_PRESETS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                        </select>
                      </div>
                      <Textarea
                        rows={2}
                        defaultValue={t.dialogue}
                        onBlur={(e) => e.target.value.trim() !== t.dialogue && updateTake(i, { dialogue: e.target.value.trim() })}
                      />
                      {issues.map((x, k) => (
                        <p key={k} className={`text-xs flex items-center gap-1 ${x.severity === "error" ? "text-red-500" : "text-amber-500"}`}>
                          <AlertCircle className="h-3 w-3" /> {x.message}
                        </p>
                      ))}
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Prévia ao vivo</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative mx-auto w-full max-w-[320px] aspect-[9/16] rounded-lg overflow-hidden bg-black">
                <iframe ref={frameRef} src="/toon3d/engine.html?embed=1" className="absolute inset-0 w-full h-full border-0" title="Prévia Toon 3D" />
                {!scene && <div className="absolute inset-0 flex items-center justify-center text-xs text-white/70 p-6 text-center">Gere um roteiro ou carregue o exemplo para ver a prévia.</div>}
              </div>
              <div className="flex items-center gap-3">
                <Button size="sm" onClick={togglePlay} disabled={!scene || !engineReady}>
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </Button>
                <input
                  type="range" min={0} max={scene?.duration || 1} step={0.05} value={time} className="flex-1" disabled={!scene}
                  onChange={(e) => { const v = Number(e.target.value); setTime(v); setPlaying(false); send({ type: "toon3d:pause" }); send({ type: "toon3d:seek", t: v }) }}
                />
                <span className="text-xs tabular-nums text-muted-foreground">{fmt(time)}</span>
              </div>
              <p className="text-[11px] text-muted-foreground">A prévia é muda e mais leve; o vídeo final sai em 720×1280 com a voz.</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">3. Voz e render</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <VoiceSelectorPanel value={voiceSel} onChange={setVoiceSel} compact />
              {errors.length > 0 && <p className="text-xs text-red-500">{errors.length} problema(s) de câmera: use Auto-corrigir antes de renderizar.</p>}
              <Button className="w-full" onClick={render} disabled={!scene || errors.length > 0 || (job != null && !["done", "failed", "cancelled"].includes(job.status))}>
                <Film className="h-4 w-4 mr-2" /> Renderizar vídeo
              </Button>
              {job && (
                <div className="text-xs space-y-2">
                  {job.status === "done" && job.videoUrl ? (
                    <>
                      <p className="flex items-center gap-1 text-green-600"><CheckCircle2 className="h-3 w-3" /> Pronto.</p>
                      <video src={job.videoUrl} controls className="w-full rounded" />
                      <a href={job.videoUrl} download className="text-primary underline">Baixar MP4</a>
                    </>
                  ) : job.status === "failed" ? (
                    <p className="text-red-500">Falhou: {job.error || "erro no render"}</p>
                  ) : (
                    <p className="flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> {job.status === "queued" ? "Na fila…" : `Renderizando… ${Math.round(job.progress)}%`}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
