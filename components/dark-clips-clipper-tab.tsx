"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Zap,
  Play,
  Send,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Film,
  Sliders,
  Sparkles,
  Clock,
  ShieldCheck,
  Terminal,
  Save,
  Image as ImageIcon,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";

interface ClipperProfile {
  slug: string;
  name: string;
  topic: string;
  language: string;
  voiceEngine: string;
  voiceId: string;
  stability: number;
  minScore: number;
  hashtags: string[];
  accountMap: Record<string, string[]>;
  facebookPageId?: string;
  scheduleEnabled: boolean;
  publishTimes: string[];
  youtubeChannelUrl?: string;
  tiktokHandle?: string;
}

interface ClipperOutput {
  filename: string;
  sizeBytes: number;
  modifiedAt: string;
  profileSlug: string;
  liveId: string;
  slug: string;
  streamUrl: string;
  sheetUrl: string | null;
  audit: { ok: boolean; score: number; fails?: string[]; issues?: string[] } | null;
}

interface ClipperJob {
  id: string;
  action: "run" | "post";
  profile: string;
  dry: boolean;
  status: "running" | "done" | "error";
  progressStep: number;
  progressTotal: number;
  startedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
  outputFile?: string;
  postId?: string;
  logs: string[];
}

export function DarkClipsClipperTab() {
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<ClipperProfile[]>([]);
  const [outputs, setOutputs] = useState<ClipperOutput[]>([]);
  const [jobs, setJobs] = useState<ClipperJob[]>([]);
  const [workerAvailable, setWorkerAvailable] = useState(true);

  const [selectedProfileSlug, setSelectedProfileSlug] = useState("");
  const [dryMode, setDryMode] = useState(true);
  const [stability, setStability] = useState<string>("0");
  const [manualLiveUrl, setManualLiveUrl] = useState("");
  const [selectedNetworks, setSelectedNetworks] = useState<string[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  // Edição rápida do perfil
  const [editMinScore, setEditMinScore] = useState("80");
  const [editScheduleEnabled, setEditScheduleEnabled] = useState(true);
  const [editPublishTimes, setEditPublishTimes] = useState("12:30, 19:30");
  const [savingProfile, setSavingProfile] = useState(false);

  // Preview e modal de publicação
  const [previewVideo, setPreviewVideo] = useState<ClipperOutput | null>(null);
  const [previewSheet, setPreviewSheet] = useState<ClipperOutput | null>(null);
  const [publishTarget, setPublishTarget] = useState<ClipperOutput | null>(null);
  const [pubTitle, setPubTitle] = useState("");
  const [pubCaption, setPubCaption] = useState("");
  const [pubHashtags, setPubHashtags] = useState("");
  const [publishing, setPublishing] = useState(false);

  const activeProfile = profiles.find((p) => p.slug === selectedProfileSlug) || profiles[0] || null;

  const fetchData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/dark-clips/clipper-v4", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (!silent) toast.error(data.error || "Erro ao carregar Clipper Piloto v4.");
        return;
      }
      setProfiles(data.profiles || []);
      setOutputs(data.outputs || []);
      setJobs(data.jobs || []);
      setWorkerAvailable(Boolean(data.workerAvailable));
      if (!selectedProfileSlug && data.profiles?.length) {
        const first: ClipperProfile = data.profiles[0];
        setSelectedProfileSlug(first.slug);
        setStability(String(first.stability ?? 0));
        setSelectedNetworks(Object.keys(first.accountMap || {}));
        setEditMinScore(String(first.minScore || 80));
        setEditScheduleEnabled(Boolean(first.scheduleEnabled));
        setEditPublishTimes((first.publishTimes || []).join(", "));
      }
    } catch (e: any) {
      if (!silent) toast.error(e?.message || "Falha de rede ao consultar Clipper v4.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [selectedProfileSlug]);

  useEffect(() => {
    fetchData(false);
  }, [fetchData]);

  // Atualiza automaticamente enquanto houver job rodando
  const hasRunningJob = jobs.some((j) => j.status === "running");
  useEffect(() => {
    if (!hasRunningJob) return;
    const t = setInterval(() => fetchData(true), 3500);
    return () => clearInterval(t);
  }, [hasRunningJob, fetchData]);

  const handleSelectProfile = (slug: string) => {
    setSelectedProfileSlug(slug);
    const p = profiles.find((x) => x.slug === slug);
    if (p) {
      setStability(String(p.stability ?? 0));
      setSelectedNetworks(Object.keys(p.accountMap || {}));
      setEditMinScore(String(p.minScore || 80));
      setEditScheduleEnabled(Boolean(p.scheduleEnabled));
      setEditPublishTimes((p.publishTimes || []).join(", "));
    }
  };

  const toggleNetwork = (net: string) => {
    setSelectedNetworks((prev) =>
      prev.includes(net) ? prev.filter((n) => n !== net) : [...prev, net]
    );
  };

  const handleRunClipper = async () => {
    if (!activeProfile) {
      toast.error("Nenhum perfil encontrado em darktube-cuts/profiles.");
      return;
    }
    setIsRunning(true);
    try {
      const res = await fetch("/api/dark-clips/clipper-v4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "run",
          profile: activeProfile.slug,
          dry: dryMode,
          url: manualLiveUrl.trim() || undefined,
          networks: selectedNetworks.length ? selectedNetworks : Object.keys(activeProfile.accountMap || {}),
          stability: Number(stability),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Não foi possível iniciar o Clipper Piloto v4.");
        return;
      }
      toast.success(
        dryMode
          ? "Piloto v4 iniciado em Modo Ensaio! Acompanhe o progresso abaixo."
          : "Piloto v4 iniciado em Autopiloto (publica se passar na auditoria)!"
      );
      await fetchData(true);
    } catch (e: any) {
      toast.error(e?.message || "Erro ao iniciar geração.");
    } finally {
      setIsRunning(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!activeProfile) return;
    setSavingProfile(true);
    try {
      const times = editPublishTimes
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/dark-clips/clipper-v4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_profile",
          slug: activeProfile.slug,
          minScore: Number(editMinScore) || 80,
          stability: Number(stability),
          scheduleEnabled: editScheduleEnabled,
          publishTimes: times,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Falha ao salvar perfil.");
        return;
      }
      toast.success("Configurações do perfil salvas!");
      await fetchData(true);
    } catch (e: any) {
      toast.error(e?.message || "Erro ao salvar perfil.");
    } finally {
      setSavingProfile(false);
    }
  };

  const openPublishModal = (out: ClipperOutput) => {
    const prof = profiles.find((p) => p.slug === out.profileSlug) || activeProfile;
    const niceTitle = out.slug.replace(/_/g, " ").toUpperCase();
    setPublishTarget(out);
    setPubTitle(niceTitle);
    setPubCaption(`Olha esse momento absurdo no ${prof?.topic || "jogo"}! E aí, o que você faria nessa hora? Comenta aí!`);
    setPubHashtags((prof?.hashtags || ["#cortes", "#shorts"]).join(", "));
  };

  const handlePublishOutput = async () => {
    if (!publishTarget) return;
    const profileSlug = publishTarget.profileSlug || activeProfile?.slug;
    if (!profileSlug) {
      toast.error("Selecione um perfil para publicar.");
      return;
    }
    setPublishing(true);
    try {
      const hashtags = pubHashtags
        .split(/[\s,]+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (h.startsWith("#") ? h : `#${h}`));
      const res = await fetch("/api/dark-clips/clipper-v4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "post",
          profile: profileSlug,
          filename: publishTarget.filename,
          liveId: publishTarget.liveId || undefined,
          title: pubTitle.trim(),
          caption: pubCaption.trim(),
          hashtags,
          networks: selectedNetworks.length ? selectedNetworks : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Erro ao publicar corte.");
        return;
      }
      toast.success(
        `Corte publicado! Post ID: ${data.postId || "OK"}${data.scheduledYoutube ? ` · YouTube agendado para ${data.scheduledYoutube}` : ""}`
      );
      setPublishTarget(null);
      await fetchData(true);
    } catch (e: any) {
      toast.error(e?.message || "Erro ao publicar corte.");
    } finally {
      setPublishing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2 text-sm">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        Carregando Clipper Piloto v4...
      </div>
    );
  }

  const latestJob = jobs[0] || null;

  return (
    <div className="space-y-6">
      {/* Banner do Padrão Validado Piloto v4 */}
      <Card className="border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-card to-emerald-500/10">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Zap className="h-4 w-4 text-amber-400" />
              <span className="text-sm font-bold text-foreground">
                Padrão Clipper Piloto v4 (Validado · Nota 92/100)
              </span>
              <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-400">
                Dual-Zoom y=696
              </Badge>
              <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-300">
                ElevenLabs v3 · Creative
              </Badge>
              <Badge variant="outline" className="text-[10px] border-sky-500/40 text-sky-300">
                Alvo ~40s · Zero Símbolos
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Câmera (1080×700) + Gameplay (1080×1220) com divisória amarela travada em y=696, zoom independente sem listra,
              validação rígida de roteiro JSON e publicação com agendamento automático no YouTube, Facebook e TikTok.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="default"
              asChild
              className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white"
              title="Baixa o instalador Windows do Agente Local já com a chave da sua conta inserida (com opção de desinstalar)"
            >
              <a href="/api/dark-clips/clipper-v4/installer" download="DarkTube-Agente-Local-Instalador.zip">
                <Download className="h-3.5 w-3.5" />
                Baixar Agente Local (Windows)
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => fetchData(false)}
              className="gap-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Atualizar
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Grade Principal: Controle + Execução ao Vivo */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Painel Esquerdo: Perfil & Disparo */}
        <Card className="lg:col-span-5 border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm flex items-center gap-2">
              <Sliders className="h-4 w-4 text-primary" />
              Controle do Perfil & Disparo
            </CardTitle>
            <CardDescription className="text-xs">
              Selecione o canal, ajuste a expressividade da voz e gere um corte em ensaio ou autopiloto.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Seletor de Perfil */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Perfil de Canal</Label>
              <Select value={activeProfile?.slug || ""} onValueChange={handleSelectProfile}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Selecione um perfil..." />
                </SelectTrigger>
                <SelectContent>
                  {profiles.map((p) => (
                    <SelectItem key={p.slug} value={p.slug} className="text-xs">
                      {p.name} ({p.topic || p.slug})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activeProfile && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Badge variant="secondary" className="text-[10px]">
                    Voz: {activeProfile.voiceEngine === "eleven" ? `ElevenLabs (${activeProfile.voiceId.slice(0, 8)}…)` : activeProfile.voiceId}
                  </Badge>
                  {activeProfile.tiktokHandle && (
                    <Badge variant="secondary" className="text-[10px]">{activeProfile.tiktokHandle}</Badge>
                  )}
                  {activeProfile.scheduleEnabled && activeProfile.publishTimes.length > 0 && (
                    <Badge variant="secondary" className="text-[10px] gap-1">
                      <Clock className="h-2.5 w-2.5" />
                      Grade: {activeProfile.publishTimes.join(" / ")}
                    </Badge>
                  )}
                </div>
              )}
            </div>

            {/* Estabilidade ElevenLabs v3 */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Expressividade ElevenLabs v3 (stability)</Label>
              <Select value={stability} onValueChange={setStability}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0" className="text-xs">0.0 — Creative (Recomendado · Máxima alegria/emoção)</SelectItem>
                  <SelectItem value="0.5" className="text-xs">0.5 — Natural (Equilibrado)</SelectItem>
                  <SelectItem value="1" className="text-xs">1.0 — Robust (Mais estável / contido)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Redes Alvo */}
            {activeProfile && Object.keys(activeProfile.accountMap || {}).length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Redes do Perfil</Label>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(activeProfile.accountMap).map((net) => {
                    const checked = selectedNetworks.includes(net);
                    return (
                      <Button
                        key={net}
                        type="button"
                        size="sm"
                        variant={checked ? "default" : "outline"}
                        onClick={() => toggleNetwork(net)}
                        className="h-7 text-[11px] capitalize"
                      >
                        {net}
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* URL opcional de live */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">URL de Live específica (opcional)</Label>
              <Input
                value={manualLiveUrl}
                onChange={(e) => setManualLiveUrl(e.target.value)}
                placeholder="Deixe vazio para minerar automaticamente as melhores lives"
                className="h-9 text-xs"
              />
            </div>

            {/* Modo Ensaio */}
            <div className="flex items-center justify-between p-3 rounded-lg bg-secondary/20 border border-border/50">
              <div className="space-y-0.5">
                <Label className="text-xs font-semibold">Modo Ensaio (--dry)</Label>
                <p className="text-[11px] text-muted-foreground">
                  Gera o MP4 + auditoria para você assistir antes de publicar.
                </p>
              </div>
              <Switch checked={dryMode} onCheckedChange={setDryMode} />
            </div>

            {/* Botão Principal */}
            <Button
              onClick={handleRunClipper}
              disabled={isRunning || !workerAvailable || !activeProfile}
              className="w-full gap-2 font-bold"
            >
              {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {dryMode ? "Gerar Corte Piloto v4 (Ensaio)" : "Gerar e Publicar no Autopiloto"}
            </Button>

            {/* Ajustes rápidos do perfil */}
            {activeProfile && (
              <div className="pt-3 border-t border-border/50 space-y-3">
                <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                  Configurações Salvas do Perfil
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px]">Nota mínima (0–100)</Label>
                    <Input
                      type="number"
                      min={50}
                      max={99}
                      value={editMinScore}
                      onChange={(e) => setEditMinScore(e.target.value)}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px]">Horários YouTube</Label>
                    <Input
                      value={editPublishTimes}
                      onChange={(e) => setEditPublishTimes(e.target.value)}
                      placeholder="12:30, 19:30"
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Switch checked={editScheduleEnabled} onCheckedChange={setEditScheduleEnabled} />
                    <Label className="text-xs">Agendar YouTube na grade</Label>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleSaveProfile}
                    disabled={savingProfile}
                    className="h-7 text-xs gap-1"
                  >
                    {savingProfile ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                    Salvar
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Painel Direito: Execução ao Vivo + Galeria de Cortes Prontos */}
        <div className="lg:col-span-7 space-y-6">
          {/* Status do Último Job */}
          {latestJob && (
            <Card className="border-border/60">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xs font-bold flex items-center gap-2">
                    <Terminal className="h-3.5 w-3.5 text-primary" />
                    Execução Recente · {latestJob.profile} ({latestJob.dry ? "Ensaio" : "Autopiloto"})
                  </CardTitle>
                  <Badge
                    variant="outline"
                    className={
                      latestJob.status === "running"
                        ? "border-amber-500/40 text-amber-400 text-[10px]"
                        : latestJob.status === "done"
                          ? "border-emerald-500/40 text-emerald-400 text-[10px]"
                          : "border-rose-500/40 text-rose-400 text-[10px]"
                    }
                  >
                    {latestJob.status === "running"
                      ? `Rodando (${latestJob.progressStep}/${latestJob.progressTotal})`
                      : latestJob.status === "done"
                        ? "Concluído"
                        : "Erro"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all duration-500"
                    style={{
                      width: `${Math.min(100, Math.round((latestJob.progressStep / Math.max(1, latestJob.progressTotal)) * 100))}%`,
                    }}
                  />
                </div>
                <div className="bg-black/60 border border-border/40 rounded-lg p-2.5 max-h-36 overflow-y-auto font-mono text-[11px] text-zinc-300 space-y-0.5">
                  {latestJob.logs.slice(-12).map((line, i) => (
                    <div key={i} className="truncate">{line}</div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Galeria de Cortes Prontos */}
          <Card className="border-border/60">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <Film className="h-4 w-4 text-primary" />
                Cortes Prontos & Auditoria ({outputs.length})
              </CardTitle>
              <CardDescription className="text-xs">
                Assista no player, confira a nota da auditoria e publique com um clique nas redes do perfil.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {outputs.length === 0 ? (
                <div className="text-center py-10 text-xs text-muted-foreground">
                  Nenhum MP4 gerado ainda na pasta de saída do Clipper.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {outputs.map((out) => {
                    const sizeMb = (out.sizeBytes / (1024 * 1024)).toFixed(1);
                    return (
                      <div
                        key={out.filename}
                        className="p-3 rounded-xl bg-secondary/15 border border-border/50 flex flex-wrap items-center justify-between gap-3 hover:border-primary/40 transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-foreground truncate max-w-[280px]">
                              {out.filename}
                            </span>
                            {out.audit && (
                              <Badge
                                variant="outline"
                                className={
                                  out.audit.ok
                                    ? "text-[10px] border-emerald-500/40 text-emerald-400 gap-1"
                                    : "text-[10px] border-rose-500/40 text-rose-400 gap-1"
                                }
                              >
                                {out.audit.ok ? (
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                ) : (
                                  <XCircle className="h-2.5 w-2.5" />
                                )}
                                {out.audit.ok ? `Aprovado ${out.audit.score}/100` : `Reprovado ${out.audit.score}/100`}
                              </Badge>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-2 flex-wrap">
                            <span>{sizeMb} MB</span>
                            <span>•</span>
                            <span>{new Date(out.modifiedAt).toLocaleString("pt-BR")}</span>
                            {out.profileSlug && (
                              <>
                                <span>•</span>
                                <span className="text-primary font-medium">{out.profileSlug}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setPreviewVideo(out)}
                            className="h-7 text-[11px] gap-1 px-2.5 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
                          >
                            <Play className="h-3 w-3 fill-current" />
                            Assistir
                          </Button>
                          {out.sheetUrl && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPreviewSheet(out)}
                              className="h-7 text-[11px] gap-1 px-2"
                              title="Ver prancha de quadros"
                            >
                              <ImageIcon className="h-3 w-3" />
                            </Button>
                          )}
                          <Button
                            size="sm"
                            onClick={() => openPublishModal(out)}
                            className="h-7 text-[11px] gap-1 px-2.5 font-bold"
                          >
                            <Send className="h-3 w-3" />
                            Publicar
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Modal Player de Vídeo */}
      <Dialog open={Boolean(previewVideo)} onOpenChange={(o) => { if (!o) setPreviewVideo(null); }}>
        <DialogContent className="max-w-md p-0 overflow-hidden bg-black border-border">
          <DialogHeader className="p-3.5 bg-zinc-900/90 border-b border-border/50">
            <DialogTitle className="text-xs font-bold text-white truncate">
              {previewVideo?.filename}
            </DialogTitle>
          </DialogHeader>
          {previewVideo && (
            <div className="aspect-[9/16] max-h-[75vh] w-full bg-black flex items-center justify-center p-2">
              <video
                key={previewVideo.streamUrl}
                src={previewVideo.streamUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full max-h-[72vh] object-contain rounded-xl"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Prancha de Quadros */}
      <Dialog open={Boolean(previewSheet)} onOpenChange={(o) => { if (!o) setPreviewSheet(null); }}>
        <DialogContent className="max-w-3xl bg-zinc-950 border-border">
          <DialogHeader>
            <DialogTitle className="text-xs font-bold">Prancha de Quadros · {previewSheet?.filename}</DialogTitle>
          </DialogHeader>
          {previewSheet?.sheetUrl && (
            <img
              src={previewSheet.sheetUrl}
              alt="Prancha de quadros"
              className="w-full h-auto rounded-lg border border-border/40"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Modal de Publicação */}
      <Dialog open={Boolean(publishTarget)} onOpenChange={(o) => { if (!o) setPublishTarget(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Publicar Corte nas Redes ({publishTarget?.profileSlug || activeProfile?.slug})
            </DialogTitle>
            <DialogDescription className="text-xs">
              O vídeo será enviado ao DarkTube e publicado no YouTube (respeitando a grade agendada), Facebook e TikTok.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Título (#shorts adicionado automaticamente)</Label>
              <Input value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} className="text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Legenda do Post (inclua o crédito @streamer)</Label>
              <Textarea value={pubCaption} onChange={(e) => setPubCaption(e.target.value)} rows={3} className="text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Hashtags</Label>
              <Input value={pubHashtags} onChange={(e) => setPubHashtags(e.target.value)} className="text-xs" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPublishTarget(null)} disabled={publishing}>
              Cancelar
            </Button>
            <Button size="sm" onClick={handlePublishOutput} disabled={publishing || !pubTitle.trim()} className="gap-1.5 font-bold">
              {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Publicar Agora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
