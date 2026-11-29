"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Cloud,
  Laptop,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "sonner";

type PublishMode = "extension" | "vps";
type SocialPlatform = "instagram" | "tiktok" | "facebook" | "youtube";

interface AgentInfo {
  executor: string;
  last_seen: string;
  online: boolean;
  info?: {
    version?: string;
    platforms?: string[];
    mode?: string;
    accounts?: string[];
  };
}

interface RecentJob {
  id: string;
  platform: string;
  action: string;
  executor: string;
  account_id: string;
  status: string;
  rehearsed_at?: string | null;
  error_message?: string | null;
  created_at: string;
}

interface StatusResponse {
  agents: AgentInfo[];
  pending: Array<{ executor: string; platform: string; count: number }>;
  recentJobs: RecentJob[];
}

export function SocialAgentPanel({ compact = false }: { compact?: boolean }) {
  const [publishMode, setPublishMode] = useState<PublishMode>("vps");
  const [savingMode, setSavingMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusResponse>({ agents: [], pending: [], recentJobs: [] });

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [setRes, stRes] = await Promise.all([
        fetch("/api/social/agent/settings"),
        fetch("/api/social/agent/status"),
      ]);
      const setData = await setRes.json().catch(() => ({}));
      const stData = await stRes.json().catch(() => ({}));
      if (setData?.success && (setData.publishMode === "extension" || setData.publishMode === "vps")) {
        setPublishMode(setData.publishMode);
      }
      if (stData?.success) {
        setStatus({
          agents: Array.isArray(stData.agents) ? stData.agents : [],
          pending: Array.isArray(stData.pending) ? stData.pending : [],
          recentJobs: Array.isArray(stData.recentJobs) ? stData.recentJobs : [],
        });
      }
    } catch {
      // ignora erro temporário de rede
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSwitchMode = async (nextMode: PublishMode) => {
    if (nextMode === publishMode || savingMode) return;
    setSavingMode(true);
    try {
      const res = await fetch("/api/social/agent/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publishMode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao atualizar modo de postagem.");
      }
      setPublishMode(nextMode);
      toast.success(
        nextMode === "extension"
          ? "Modo Extensão Residencial ativado! Postagens sairão pelo IP do seu Chrome."
          : "Modo Servidor (VPS) ativado para postagens.",
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar modo.");
    } finally {
      setSavingMode(false);
    }
  };

  const extAgent = status.agents.find((a) => a.executor === "extension");
  const localAgent = status.agents.find((a) => a.executor === "local_agent");
  const totalPending = status.pending.reduce((sum, p) => sum + (p.count || 0), 0);

  if (compact) {
    return (
      <div className="p-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
              Modo de Postagem
            </span>
            <Badge
              variant="outline"
              className={`text-[10px] font-semibold gap-1 ${
                extAgent?.online
                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                  : "border-zinc-500/40 text-zinc-400 bg-zinc-500/10"
              }`}
            >
              {extAgent?.online ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
              Extensão {extAgent?.online ? `Online (${extAgent.info?.mode === "live" ? "Live" : "Ensaio"})` : "Offline"}
            </Badge>
            {totalPending > 0 && (
              <Badge variant="secondary" className="text-[10px]">
                {totalPending} na fila
              </Badge>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {publishMode === "extension"
              ? "Postagens de IG, TikTok, Facebook e YouTube saem pelo seu IP residencial (zero coligação com a VPS)."
              : "Postagens rodam direto no servidor VPS (Playwright). Troque para Extensão para usar IP residencial."}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            size="sm"
            variant={publishMode === "extension" ? "default" : "outline"}
            disabled={savingMode}
            onClick={() => handleSwitchMode("extension")}
            className="h-7 text-[11px] gap-1"
          >
            <Laptop className="h-3 w-3" />
            Extensão (IP Residencial)
          </Button>
          <Button
            type="button"
            size="sm"
            variant={publishMode === "vps" ? "default" : "outline"}
            disabled={savingMode}
            onClick={() => handleSwitchMode("vps")}
            className="h-7 text-[11px] gap-1"
          >
            <Cloud className="h-3 w-3" />
            Servidor VPS
          </Button>
        </div>
      </div>
    );
  }

  return (
    <Card className="border-sky-500/30 bg-sky-500/[0.03]">
      <CardHeader className="p-4 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-sky-400" />
            Agente Social Residencial (Zero Coligação com VPS)
          </CardTitle>
          <CardDescription className="text-xs mt-0.5">
            Escolha se suas postagens saem pelo Chrome residencial (Extensão v1.3.37) ou pela VPS, e arquive/prive posts com 1 clique.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ArchivePostButton label="Arquivar / Privar Post" onEnqueued={loadAll} />
          <Button variant="ghost" size="sm" onClick={loadAll} disabled={loading} className="h-8 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 pt-1 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 rounded-xl border border-border/60 bg-card/60">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              variant="outline"
              className={`text-[11px] gap-1 ${
                extAgent?.online
                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                  : "border-zinc-500/40 text-zinc-400"
              }`}
            >
              {extAgent?.online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              Extensão Chrome: {extAgent?.online ? `Online (${extAgent.info?.mode === "live" ? "Live" : "Ensaio"})` : "Offline"}
            </Badge>
            <Badge
              variant="outline"
              className={`text-[11px] gap-1 ${
                localAgent?.online
                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                  : "border-zinc-500/40 text-zinc-400"
              }`}
            >
              {localAgent?.online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              Agente Local (Reels IG): {localAgent?.online ? "Online" : "Offline"}
            </Badge>
            <Badge variant="secondary" className="text-[11px]">
              Fila pendente: {totalPending}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              size="sm"
              variant={publishMode === "extension" ? "default" : "outline"}
              disabled={savingMode}
              onClick={() => handleSwitchMode("extension")}
              className="h-8 text-xs gap-1.5"
            >
              {savingMode && publishMode !== "extension" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Laptop className="h-3.5 w-3.5" />}
              Extensão Residencial
            </Button>
            <Button
              type="button"
              size="sm"
              variant={publishMode === "vps" ? "default" : "outline"}
              disabled={savingMode}
              onClick={() => handleSwitchMode("vps")}
              className="h-8 text-xs gap-1.5"
            >
              {savingMode && publishMode !== "vps" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
              Servidor VPS
            </Button>
          </div>
        </div>

        {status.recentJobs.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              Últimos jobs residenciais ({status.recentJobs.length})
            </p>
            <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
              {status.recentJobs.slice(0, 6).map((job) => (
                <div
                  key={job.id}
                  className="text-[11px] px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/60 flex items-center justify-between gap-2"
                >
                  <span className="truncate">
                    <strong className="uppercase">{job.platform}</strong> · {job.action} · @{job.account_id} ({job.executor})
                    {job.error_message ? ` — ${job.error_message}` : ""}
                  </span>
                  <Badge
                    variant={job.status === "completed" ? "default" : job.status === "failed" ? "destructive" : "secondary"}
                    className="text-[10px] shrink-0"
                  >
                    {job.rehearsed_at && job.status === "pending" ? "ensaiado" : job.status}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function ArchivePostButton({
  defaultPlatform = "instagram",
  defaultAccount = "default",
  defaultPostUrl = "",
  postId,
  label = "Arquivar / Privar",
  onEnqueued,
}: {
  defaultPlatform?: SocialPlatform;
  defaultAccount?: string;
  defaultPostUrl?: string;
  postId?: string;
  label?: string;
  onEnqueued?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<SocialPlatform>(defaultPlatform);
  const [accountId, setAccountId] = useState(defaultAccount);
  const [postUrl, setPostUrl] = useState(defaultPostUrl);
  const [privacy, setPrivacy] = useState("private");
  const [proxy, setProxy] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const action = platform === "instagram" ? "archive" : (privacy === "unlisted" ? "set_privacy" : "archive");
      const res = await fetch("/api/social/agent/enqueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          action,
          accountId: accountId.trim() || "default",
          postId: postId || undefined,
          postUrl: postUrl.trim() || undefined,
          latest: platform === "instagram" && !postUrl.trim(),
          privacy,
          proxy: platform === "instagram" && proxy.trim() ? proxy.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao enviar comando de arquivamento.");
      }

      if (data.executedNow) {
        toast.success("Post arquivado com sucesso via proxy residencial!");
      } else {
        const execLabel = data.job?.executor === "local_agent" ? "Agente Local Residencial" : "Extensão Chrome";
        toast.success(`Solicitação enviada para a fila (${execLabel})!`);
      }
      setOpen(false);
      if (onEnqueued) onEnqueued();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao arquivar post.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 text-[10px] gap-1 font-semibold border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
          title="Arquivar Reel ou alterar privacidade do post sem excluir métricas"
        >
          <Archive className="h-3 w-3" />
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Archive className="h-4 w-4 text-amber-400" />
            Arquivar / Privar Publicação
          </DialogTitle>
          <DialogDescription className="text-xs">
            Oculta o vídeo sem perder métricas. TikTok, Facebook e YouTube rodam pela Extensão Chrome; Reels do Instagram rodam pelo Agente Local Residencial (ou proxy residencial, se informado).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-2">
          <div className="space-y-1">
            <Label className="text-xs">Rede Social</Label>
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as SocialPlatform)}
              className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
            >
              <option value="instagram">Instagram (Arquivar Reel/Post)</option>
              <option value="tiktok">TikTok (Somente eu / Privado)</option>
              <option value="facebook">Facebook (Arquivar / Somente eu)</option>
              <option value="youtube">YouTube (Privado / Não listado)</option>
            </select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Conta (ID ou @username)</Label>
            <Input
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="ex: conta.demo01"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">
              URL ou Shortcode do Post {platform === "instagram" ? "(vazio = último post)" : ""}
            </Label>
            <Input
              value={postUrl}
              onChange={(e) => setPostUrl(e.target.value)}
              placeholder={
                platform === "instagram"
                  ? "https://www.instagram.com/reel/... ou shortcode"
                  : "https://..."
              }
              className="h-9 text-xs"
            />
          </div>

          {platform === "youtube" && (
            <div className="space-y-1">
              <Label className="text-xs">Visibilidade no YouTube</Label>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
              >
                <option value="private">Privado</option>
                <option value="unlisted">Não listado</option>
              </select>
            </div>
          )}

          {platform === "instagram" && (
            <div className="space-y-1">
              <Label className="text-xs">Proxy Residencial (opcional — deixe vazio para usar o Agente Local)</Label>
              <Input
                type="password"
                value={proxy}
                onChange={(e) => setProxy(e.target.value)}
                placeholder="http://user:pass@host:porta (opcional, nunca salvo no banco)"
                className="h-9 text-xs"
              />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button type="button" size="sm" onClick={handleSubmit} disabled={submitting} className="gap-1.5">
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Confirmar Arquivamento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
