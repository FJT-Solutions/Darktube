"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Cloud,
  Copy,
  Laptop,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Users,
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
type AccountModeChoice = "default" | "extension" | "vps";
type SocialPlatform = "instagram" | "tiktok" | "facebook" | "youtube";

interface AgentProfileInfo {
  id: string;
  label?: string;
  platforms?: string[];
  hasProxy?: boolean;
  needsLogin?: boolean;
  needsLoginPlatforms?: string[];
  authStatus?: "logged_in" | "needs_login";
  identities?: Record<string, string>;
  emails?: Record<string, string>;
}

interface AgentInfo {
  executor: string;
  last_seen: string;
  online: boolean;
  info?: {
    version?: string;
    platforms?: string[];
    mode?: string;
    accounts?: string[];
    needsLoginAccounts?: string[];
    profiles?: AgentProfileInfo[];
  };
}

interface RegisteredAccount {
  id: string;
  platform: string;
  name: string;
  username?: string;
  connected: boolean;
  expired?: boolean;
  needsLogin?: boolean;
  isDefault?: boolean;
  publishMode?: PublishMode;
  localProfile?: boolean;
  hasProxy?: boolean;
  extra?: {
    connectedAs?: string;
    connectedEmail?: string;
  };
}

interface RecentJob {
  id: string;
  platform: string;
  action: string;
  executor: string;
  account_id: string;
  account_label?: string | null;
  payload?: {
    accountLabel?: string;
  };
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
  const [accountModes, setAccountModes] = useState<Record<string, PublishMode>>({});
  const [accounts, setAccounts] = useState<RegisteredAccount[]>([]);
  const [savingMode, setSavingMode] = useState(false);
  const [savingAccountKey, setSavingAccountKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<StatusResponse>({ agents: [], pending: [], recentJobs: [] });

  // Novo Perfil Local (modelo gflow)
  const [newProfileOpen, setNewProfileOpen] = useState(false);
  const [newProfilePlatform, setNewProfilePlatform] = useState<SocialPlatform>("tiktok");
  const [newProfileId, setNewProfileId] = useState("");
  const [newProfileLabel, setNewProfileLabel] = useState("");
  const [newProfileMode, setNewProfileMode] = useState<PublishMode>("extension");
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [pairCode, setPairCode] = useState<{ code: string; expiresInMin: number } | null>(null);
  const [facebookPages, setFacebookPages] = useState<Array<{ id: string; name: string; url?: string }>>([]);

  const loadAll = useCallback(async () => {
    try {
      setLoading(true);
      const [setRes, stRes] = await Promise.all([
        fetch("/api/social/agent/settings"),
        fetch("/api/social/agent/status"),
      ]);
      const setData = await setRes.json().catch(() => ({}));
      const stData = await stRes.json().catch(() => ({}));
      if (setData?.success) {
        if (setData.publishMode === "extension" || setData.publishMode === "vps") {
          setPublishMode(setData.publishMode);
        }
        if (setData.accountModes && typeof setData.accountModes === "object") {
          setAccountModes(setData.accountModes);
        }
        if (Array.isArray(setData.accounts)) {
          setAccounts(setData.accounts);
        }
      }
      try {
        const socialRes = await fetch("/api/social");
        const socialData = await socialRes.json().catch(() => ({}));
        if (Array.isArray(socialData?.facebookPages)) setFacebookPages(socialData.facebookPages);
      } catch {
        // lista de páginas é opcional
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
          ? "Modo Padrão Residencial (Agente Local / Extensão) ativado!"
          : "Modo Padrão Servidor (VPS) ativado para postagens.",
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar modo.");
    } finally {
      setSavingMode(false);
    }
  };

  const handleAccountModeChange = async (platform: string, accountId: string, choice: AccountModeChoice) => {
    const key = `${platform}:${accountId}`;
    setSavingAccountKey(key);
    try {
      const res = await fetch("/api/social/agent/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, accountId, mode: choice }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao salvar modo da conta.");
      }
      if (data.accountModes) setAccountModes(data.accountModes);
      if (Array.isArray(data.accounts)) setAccounts(data.accounts);
      const label =
        choice === "extension"
          ? "Residencial (Perfil Local / Extensão)"
          : choice === "vps"
          ? "Servidor VPS"
          : `Padrão Global (${publishMode === "extension" ? "Residencial" : "VPS"})`;
      const dispTarget = resolveAccountDisplay(platform, accountId).primaryTitle;
      toast.success(`Modo de ${dispTarget} (${platform.toUpperCase()}) atualizado para: ${label}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar modo da conta.");
    } finally {
      setSavingAccountKey(null);
    }
  };

  const handleCreateLocalProfile = async () => {
    const cleanId = newProfileId.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9_.-]+/g, "_");
    if (!cleanId) {
      toast.error("Informe um ID para o perfil local (ex: tiktok_cortes_01).");
      return;
    }
    setCreatingProfile(true);
    try {
      const res = await fetch("/api/social/agent/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "register_local_profile",
          platform: newProfilePlatform,
          accountId: cleanId,
          label: newProfileLabel.trim() || `${newProfilePlatform.toUpperCase()} (${cleanId})`,
          mode: newProfileMode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao registrar perfil local.");
      }
      if (data.accountModes) setAccountModes(data.accountModes);
      if (Array.isArray(data.accounts)) setAccounts(data.accounts);
      toast.success(`Conta @${cleanId} adicionada!`);
      await requestConnect(newProfilePlatform, cleanId, newProfileLabel.trim() || undefined);
      setNewProfileOpen(false);
      setNewProfileId("");
      setNewProfileLabel("");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar perfil.");
    } finally {
      setCreatingProfile(false);
    }
  };

  const requestConnect = async (platform: string, accountId: string, label?: string) => {
    try {
      const res = await fetch("/api/social/agent/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform, accountId, accountLabel: label }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Falha ao pedir o login.");
      const displayTarget = label || (accountId !== "default" ? `@${accountId}` : platform.toUpperCase());
      if (agentOnline) {
        toast.success(`Pedido enviado! Uma janela do navegador vai abrir no seu PC para o login de ${displayTarget}.`);
      } else {
        toast.warning(
          "Pedido guardado, mas o agente local está offline. Abra o agente no seu PC (ou use Parear agente local) e a janela de login abre sozinha."
        );
      }
      loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao pedir o login da conta.");
    }
  };

  const handlePairAgent = async () => {
    setPairing(true);
    try {
      const res = await fetch("/api/social/agent/pair", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Falha ao gerar o código.");
      setPairCode({ code: data.code, expiresInMin: data.expiresInMin });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao gerar o código de pareamento.");
    } finally {
      setPairing(false);
    }
  };

  const copyCommand = (cmd: string, desc: string) => {
    navigator.clipboard
      .writeText(cmd)
      .then(() => toast.success(`${desc} copiado para a área de transferência!`))
      .catch(() => toast.error("Não foi possível copiar o comando."));
  };

  const extAgent = status.agents.find((a) => a.executor === "extension");
  const localAgent = status.agents.find((a) => a.executor === "local_agent");
  const agentOnline = Boolean(localAgent?.online);
  const localAgentAccounts = localAgent?.info?.accounts || [];
  const localAgentProfiles = localAgent?.info?.profiles || [];
  const localNeedsLoginIds = new Set<string>(localAgent?.info?.needsLoginAccounts || []);
  const totalPending = status.pending.reduce((sum, p) => sum + (p.count || 0), 0);

  const supportedAccounts = accounts.filter(
    (a) => a.connected && ["instagram", "tiktok", "facebook", "youtube"].includes(a.platform),
  );
  const customModeCount = Object.keys(accountModes).length;
  const setupCmd = pairCode
    ? `python scripts/social-uploader/local_social_agent.py --setup --pair-code ${pairCode.code}`
    : "";
  const pairPanel = pairCode ? (
    <div className="p-2.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
      <div className="space-y-0.5 min-w-0">
        <p className="font-bold text-emerald-300 text-[11px]">
          Código de pareamento:{" "}
          <span className="font-mono text-sm tracking-widest">{pairCode.code}</span>{" "}
          <span className="font-normal text-emerald-200/80">(vale {pairCode.expiresInMin} min, uso único)</span>
        </p>
        <code className="block text-[10px] font-mono text-emerald-200/90 truncate">{setupCmd}</code>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <a
          href={`darktube://parear?code=${encodeURIComponent(pairCode.code)}&base=${encodeURIComponent(
            typeof window !== "undefined" ? window.location.origin : ""
          )}`}
          className="inline-flex h-7 items-center rounded-md border border-emerald-500/50 bg-emerald-500/20 px-2 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/30"
          title="Abre o agente instalado no PC e pareia sem digitar nada"
        >
          Abrir no agente
        </a>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => copyCommand(setupCmd, "Comando --setup")}
          className="h-7 text-[10px] gap-1 border-emerald-500/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30"
        >
          <Copy className="h-3 w-3" />
          Copiar --setup
        </Button>
      </div>
    </div>
  ) : null;

  const offlineBanner = !agentOnline ? (
    <div className="p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <span>
        Agente local <strong>offline</strong>: sem ele as contas não conectam nem postam pelo seu IP residencial.
        Clique em Parear agente local e siga o código.
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pairing}
        onClick={handlePairAgent}
        className="h-7 text-[10px] gap-1 border-amber-500/50 text-amber-100 hover:bg-amber-500/20 shrink-0"
      >
        <Laptop className="h-3 w-3" />
        Parear agente local
      </Button>
    </div>
  ) : null;

  const loginAllCmd = "python scripts/social-uploader/local_social_agent.py --login-all --sync";

  const isAccountNeedingLogin = (platform: string, accountId: string, acc?: RegisteredAccount): boolean => {
    const prof = localAgentProfiles.find((p) => p.id === accountId);
    if (prof) {
      // The agent reports login per network: when it does (even an empty list), it is the only source of truth,
      // so one network needing login must not turn the other cards of the same profile red.
      if (Array.isArray(prof.needsLoginPlatforms)) return prof.needsLoginPlatforms.includes(platform);
      if (prof.needsLogin || prof.authStatus === "needs_login") return true;
    }
    if (localNeedsLoginIds.has(accountId)) return true;
    if (acc?.needsLogin || acc?.expired) return true;
    return false;
  };

  const isGenericAccountLabel = (name?: string | null): boolean => {
    const clean = String(name || "").trim();
    if (!clean) return true;
    if (clean.toLowerCase() === "default" || clean.toLowerCase() === "@default") return true;
    return /^(?:instagram reels|instagram|tiktok|facebook reels|facebook|youtube shorts|youtube|pinterest|kwai|threads|telegram)\s*(?:#\d+|\(principal\)|\(default\))$/i.test(clean);
  };

  const resolveAccountDisplay = (
    platform: string,
    accountId: string,
    acc?: RegisteredAccount,
    fallbackLabel?: string | null,
  ) => {
    const agentProfile = localAgentProfiles.find((p) => p.id === accountId);
    const matchedAcc = acc || accounts.find((a) => a.platform === platform && a.id === accountId);
    const connectedAs = agentProfile?.identities?.[platform] || matchedAcc?.extra?.connectedAs;
    const connectedEmail = agentProfile?.emails?.[platform] || matchedAcc?.extra?.connectedEmail;
    const rawName = matchedAcc?.name || fallbackLabel || "";
    const isDefaultId = accountId === "default";

    const primaryTitle =
      connectedAs && (isDefaultId || isGenericAccountLabel(rawName))
        ? connectedAs
        : rawName && !isGenericAccountLabel(rawName)
        ? rawName
        : connectedAs || rawName || (!isDefaultId ? `@${accountId}` : "Conta Principal");

    const secondaryHandle = isDefaultId
      ? connectedAs && connectedAs !== primaryTitle
        ? connectedAs
        : null
      : `@${accountId}` !== primaryTitle && accountId !== primaryTitle
      ? `@${accountId}`
      : null;

    return { primaryTitle, secondaryHandle, connectedAs, connectedEmail, isDefaultId };
  };

  const accountsNeedingLogin: Array<{ id: string; platform: string; label: string; email?: string }> = [];
  const seenNeedsLogin = new Set<string>();
  for (const acc of supportedAccounts) {
    if (isAccountNeedingLogin(acc.platform, acc.id, acc)) {
      const k = `${acc.platform}:${acc.id}`;
      if (!seenNeedsLogin.has(k)) {
        seenNeedsLogin.add(k);
        const disp = resolveAccountDisplay(acc.platform, acc.id, acc);
        accountsNeedingLogin.push({
          id: acc.id,
          platform: acc.platform,
          label: disp.primaryTitle,
          email: disp.connectedEmail,
        });
      }
    }
  }
  for (const prof of localAgentProfiles) {
    const plats =
      Array.isArray(prof.needsLoginPlatforms) && prof.needsLoginPlatforms.length > 0
        ? prof.needsLoginPlatforms
        : prof.needsLogin || prof.authStatus === "needs_login"
        ? prof.platforms || ["tiktok"]
        : [];
    for (const pl of plats) {
      const k = `${pl}:${prof.id}`;
      if (!seenNeedsLogin.has(k)) {
        seenNeedsLogin.add(k);
        const disp = resolveAccountDisplay(pl, prof.id, undefined, prof.label);
        accountsNeedingLogin.push({
          id: prof.id,
          platform: pl,
          label: disp.primaryTitle,
          email: disp.connectedEmail,
        });
      }
    }
  }

  if (compact) {
    return (
      <div className="p-3 rounded-xl border border-sky-500/30 bg-sky-500/[0.06] flex flex-col gap-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                Modo de Postagem (Global & Por Conta)
              </span>
              <Badge
                variant="outline"
                className={`text-[10px] font-semibold gap-1 ${
                  localAgent?.online
                    ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                    : "border-zinc-500/40 text-zinc-400 bg-zinc-500/10"
                }`}
              >
                {localAgent?.online ? <Wifi className="h-2.5 w-2.5" /> : <WifiOff className="h-2.5 w-2.5" />}
                Agente Local:{" "}
                {localAgent?.online
                  ? `Online (${localAgent.info?.mode === "live" ? "Live" : "Ensaio"} · ${localAgentAccounts.length} perfis)`
                  : "Offline"}
              </Badge>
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
              {customModeCount > 0 && (
                <Badge variant="outline" className="text-[10px] border-sky-500/40 text-sky-300">
                  {customModeCount} conta(s) com modo próprio
                </Badge>
              )}
              {accountsNeedingLogin.length > 0 && (
                <Badge variant="outline" className="text-[10px] border-rose-500/50 bg-rose-500/15 text-rose-300 gap-1 font-bold">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  {accountsNeedingLogin.length} conta(s) precisa(m) de login
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {publishMode === "extension"
                ? "Padrão Residencial: cada conta usa seu perfil persistente no Agente Local (ou Extensão para conta única), sem coligação com a VPS."
                : "Padrão Servidor VPS: contas sem override residencial rodam no Playwright da VPS."}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pairing}
              onClick={handlePairAgent}
              className="h-7 text-[11px] gap-1 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
              title="Gera um código de uso único para parear o agente local sem digitar token"
            >
              <Laptop className="h-3 w-3" />
              Parear agente local
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => copyCommand(loginAllCmd, "Comando --login-all --sync")}
              className="h-7 text-[11px] gap-1 border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
              title="Copiar comando de sincronização e login sequencial (--login-all --sync)"
            >
              <Copy className="h-3 w-3" />
              --login-all --sync
            </Button>
            <Button
              type="button"
              size="sm"
              variant={publishMode === "extension" ? "default" : "outline"}
              disabled={savingMode}
              onClick={() => handleSwitchMode("extension")}
              className="h-7 text-[11px] gap-1"
            >
              <Laptop className="h-3 w-3" />
              Residencial (Perfil Local)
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

        {offlineBanner}
        {pairPanel}

        {accountsNeedingLogin.length > 0 && (
          <div className="p-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <p className="font-bold text-rose-300 flex items-center gap-1.5 text-[11px]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Sessão caída / Precisa de login:{" "}
                {accountsNeedingLogin
                  .map((a) => `${a.label}${a.email ? ` · ${a.email}` : ""} (${a.platform.toUpperCase()})`)
                  .join(", ")}
              </p>
              <code className="block text-[10px] font-mono text-rose-200/90 truncate">{loginAllCmd}</code>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => copyCommand(loginAllCmd, "Comando --login-all --sync")}
              className="h-7 text-[10px] gap-1 border-rose-500/50 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30 shrink-0"
            >
              <Copy className="h-3 w-3" />
              Copiar --login-all --sync
            </Button>
          </div>
        )}

        {supportedAccounts.length > 0 && (
          <div className="pt-2 border-t border-sky-500/20 flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1">
              <Users className="h-3 w-3" /> Modo por Conta:
            </span>
            {supportedAccounts.map((acc) => {
              const key = `${acc.platform}:${acc.id}`;
              const explicit = accountModes[key] || accountModes[acc.id];
              const selectVal: AccountModeChoice = explicit === "extension" || explicit === "vps" ? explicit : "default";
              const needsLogin = isAccountNeedingLogin(acc.platform, acc.id, acc);
              const disp = resolveAccountDisplay(acc.platform, acc.id, acc);
              return (
                <div
                  key={key}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border bg-background/70 text-[10px] ${
                    needsLogin ? "border-rose-500/50" : "border-border/60"
                  }`}
                >
                  <span className="font-bold uppercase text-primary">{acc.platform}</span>
                  <span
                    className="text-foreground font-medium truncate max-w-[140px]"
                    title={[disp.primaryTitle, disp.connectedEmail].filter(Boolean).join(" · ")}
                  >
                    {disp.primaryTitle}
                  </span>
                  {needsLogin ? (
                    <span className="text-[9px] font-bold text-rose-300 bg-rose-500/15 px-1 rounded">
                      Precisa de login
                    </span>
                  ) : agentOnline ? (
                    <span className="text-[9px] font-bold text-emerald-300 bg-emerald-500/15 px-1 rounded">Conectada</span>
                  ) : (
                    <span className="text-[9px] font-bold text-amber-300 bg-amber-500/15 px-1 rounded">Agente offline</span>
                  )}
                  <button
                    type="button"
                    onClick={() => requestConnect(acc.platform, acc.id, disp.primaryTitle)}
                    className="text-[9px] font-semibold text-sky-300 hover:text-sky-200 underline underline-offset-2"
                    title="Abre a janela de login desta conta no seu PC"
                  >
                    Reconectar
                  </button>
                  <select
                    value={selectVal}
                    disabled={savingAccountKey === key}
                    onChange={(e) => handleAccountModeChange(acc.platform, acc.id, e.target.value as AccountModeChoice)}
                    className="h-5 rounded bg-secondary/60 border border-border/60 px-1 text-[10px] font-semibold text-foreground cursor-pointer"
                  >
                    <option value="default">Global ({publishMode === "extension" ? "Residencial" : "VPS"})</option>
                    <option value="extension">Residencial</option>
                    <option value="vps">VPS</option>
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <Card className="border-sky-500/30 bg-sky-500/[0.03] min-w-0 w-full overflow-hidden">
      <CardHeader className="p-4 pb-3 flex flex-col xl:flex-row xl:items-start justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <CardTitle className="text-sm font-bold flex items-center gap-2 flex-wrap">
            <ShieldCheck className="h-4 w-4 text-sky-400 shrink-0" />
            Agente Social Multi-Contas & Multi-Redes (Modelo gflow · Perfis Persistentes)
          </CardTitle>
          <CardDescription className="text-xs mt-0.5">
            Cada conta opera em um perfil de navegador persistente isolado (`user-data-dir` próprio + proxy opcional local), sem trocar de conta e sem enviar cookies/proxies ao banco.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pairing}
            onClick={handlePairAgent}
            className="h-7 text-[10px] gap-1 font-semibold border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
            title="Gera um código de uso único para parear o agente local sem digitar token"
          >
            <Laptop className="h-3 w-3" />
            Parear agente local
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => copyCommand(loginAllCmd, "Comando de sincronização e login sequencial (--login-all --sync)")}
            className="h-7 text-[10px] gap-1 font-semibold border-amber-500/40 text-amber-300 hover:bg-amber-500/10"
            title="Copiar comando --login-all --sync para sincronizar contas do DarkTube e autenticar sequencialmente"
          >
            <Copy className="h-3 w-3" />
            Copiar --login-all --sync
          </Button>

          <Dialog open={newProfileOpen} onOpenChange={setNewProfileOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" size="sm" className="h-7 text-[10px] gap-1 font-semibold border-sky-500/40 text-sky-300 hover:bg-sky-500/10">
                <Plus className="h-3 w-3" />
                + Adicionar conta
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <Terminal className="h-4 w-4 text-sky-400" />
                  Registrar Perfil Local de Conta (Modelo gflow)
                </DialogTitle>
                <DialogDescription className="text-xs">
                  Associa um `account_id` e um rótulo amigável para agendamento no DarkTube. O navegador real e o proxy opcional ficam apenas no seu PC em `sessions/profiles/&lt;account_id&gt;`.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <div className="space-y-1">
                  <Label className="text-xs">Rede Social</Label>
                  <select
                    value={newProfilePlatform}
                    onChange={(e) => setNewProfilePlatform(e.target.value as SocialPlatform)}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="tiktok">TikTok</option>
                    <option value="instagram">Instagram</option>
                    <option value="facebook">Facebook</option>
                    <option value="youtube">YouTube Shorts</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">ID do Perfil (`account_id`)</Label>
                  <Input
                    value={newProfileId}
                    onChange={(e) => setNewProfileId(e.target.value)}
                    placeholder="ex: tiktok_cortes_01"
                    className="h-9 text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Rótulo da Conta (Nome exibido na UI e nos jobs)</Label>
                  <Input
                    value={newProfileLabel}
                    onChange={(e) => setNewProfileLabel(e.target.value)}
                    placeholder="ex: TikTok Cortes #1 (@cortesmania)"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Modo de Execução desta Conta</Label>
                  <select
                    value={newProfileMode}
                    onChange={(e) => setNewProfileMode(e.target.value as PublishMode)}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                  >
                    <option value="extension">Residencial (Agente Local por Perfil)</option>
                    <option value="vps">Servidor VPS</option>
                  </select>
                </div>
                {newProfileId.trim() && (
                  <div className="p-2.5 rounded-lg bg-zinc-950 border border-border/60 space-y-1.5">
                    <p className="text-[10px] font-semibold text-sky-400">
                      Comando para login sequencial de todas as contas pendentes (ou apenas desta):
                    </p>
                    <code className="block text-[10px] font-mono text-zinc-300 break-all">
                      {loginAllCmd}
                    </code>
                    <code className="block text-[10px] font-mono text-zinc-400 break-all">
                      python scripts/social-uploader/local_social_agent.py --login {newProfileId.trim().replace(/^@+/, "")} --platform {newProfilePlatform}
                    </code>
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="ghost" size="sm" onClick={() => setNewProfileOpen(false)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" onClick={handleCreateLocalProfile} disabled={creatingProfile} className="gap-1.5">
                  {creatingProfile ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Registrar Perfil
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <ArchivePostButton label="Arquivar / Privar Post" accounts={supportedAccounts} onEnqueued={loadAll} />
          <Button variant="ghost" size="sm" onClick={loadAll} disabled={loading} className="h-8 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 pt-1 space-y-4 min-w-0">
        {offlineBanner}
        {pairPanel}
        {/* Alerta de Sessão Caída / Contas que Precisam de Login */}
        {accountsNeedingLogin.length > 0 && (
          <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                  Sessão caída detectada — {accountsNeedingLogin.length} conta(s) marcada(s) como &quot;Precisa de login&quot;:
                </span>
                {accountsNeedingLogin.map((item) => (
                  <Badge
                    key={`${item.platform}:${item.id}`}
                    variant="outline"
                    className="text-[10px] border-rose-500/50 bg-rose-500/20 text-rose-200 font-semibold"
                  >
                    {item.platform.toUpperCase()} · {item.label}{item.email ? ` (${item.email})` : ""}
                  </Badge>
                ))}
              </div>
              <p className="text-[11px] text-rose-200/80">
                Execute o comando abaixo no terminal: o agente abre uma conta por vez já na página de login (pula as que já estão logadas), espera você autenticar, fecha o navegador e passa à próxima.
              </p>
              <code className="block text-[11px] font-mono text-rose-100 bg-zinc-950/70 px-2.5 py-1.5 rounded-lg border border-rose-500/30 break-all">
                {loginAllCmd}
              </code>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => copyCommand(loginAllCmd, "Comando --login-all --sync")}
              className="h-8 text-xs gap-1.5 bg-rose-600 hover:bg-rose-500 text-white shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar --login-all --sync
            </Button>
          </div>
        )}

        {/* Comando 1-Clique: Sincronizar Contas do DarkTube + Login Sequencial */}
        <div className="p-2.5 rounded-xl border border-sky-500/30 bg-zinc-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
          <div className="space-y-0.5 min-w-0 flex-1">
            <span className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
              <Terminal className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              Sincronizar contas do DarkTube e logar sequencialmente (1 comando):
            </span>
            <code className="block text-[11px] font-mono text-zinc-200 truncate">{loginAllCmd}</code>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => copyCommand(loginAllCmd, "Comando --login-all --sync")}
            className="h-7 text-[11px] gap-1.5 border-sky-500/40 text-sky-300 hover:bg-sky-500/10 shrink-0"
          >
            <Copy className="h-3 w-3" />
            Copiar comando
          </Button>
        </div>

        {/* Barra de Status Online + Modo Global Padrão */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 p-3 rounded-xl border border-border/60 bg-card/60 min-w-0">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Badge
              variant="outline"
              className={`text-[11px] gap-1 ${
                localAgent?.online
                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                  : "border-zinc-500/40 text-zinc-400"
              }`}
            >
              {localAgent?.online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              Agente Local Multi-Perfis:{" "}
              {localAgent?.online
                ? `Online (${localAgent.info?.mode === "live" ? "Live" : "Ensaio"} · ${localAgentAccounts.length} conta(s))`
                : "Offline"}
            </Badge>
            <Badge
              variant="outline"
              className={`text-[11px] gap-1 ${
                extAgent?.online
                  ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/10"
                  : "border-zinc-500/40 text-zinc-400"
              }`}
            >
              {extAgent?.online ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              Extensão Chrome (Flow e outras funções): {extAgent?.online ? "Ativa" : "Offline"}
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              Publica: Agente Local {localAgent?.online ? (localAgent.info?.mode === "live" ? "(real)" : "(ensaio, não publica)") : "(offline)"}
            </Badge>
            <Badge variant="secondary" className="text-[11px]">
              Fila pendente: {totalPending}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <span className="text-[11px] text-muted-foreground mr-1 hidden sm:inline">Modo Padrão:</span>
            <Button
              type="button"
              size="sm"
              variant={publishMode === "extension" ? "default" : "outline"}
              disabled={savingMode}
              onClick={() => handleSwitchMode("extension")}
              className="h-8 text-xs gap-1.5"
            >
              {savingMode && publishMode !== "extension" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Laptop className="h-3.5 w-3.5" />}
              Residencial (Agente / Extensão)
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

        {/* Tabela de Modo por Conta (Residencial x VPS por Conta) */}
        <div className="space-y-2 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              Roteamento por Conta: Residencial (Perfil Local) × Servidor VPS ({supportedAccounts.length})
            </p>
            <span className="text-[10px] text-muted-foreground">
              O Agente Local só consome jobs das contas que possuem perfil local
            </span>
          </div>

          {supportedAccounts.length === 0 ? (
            <div className="p-3 rounded-xl border border-dashed border-border/60 text-xs text-muted-foreground flex items-center justify-between">
              <span>Nenhuma conta social registrada ainda. Clique em &quot;+ Perfil Local&quot; acima ou conecte abaixo.</span>
            </div>
          ) : (
            <div className="grid gap-2.5 grid-cols-1 xl:grid-cols-2 min-w-0">
              {supportedAccounts.map((acc) => {
                const key = `${acc.platform}:${acc.id}`;
                const explicit = accountModes[key] || accountModes[acc.id];
                const selectVal: AccountModeChoice = explicit === "extension" || explicit === "vps" ? explicit : "default";
                const effectiveMode: PublishMode = selectVal === "default" ? publishMode : selectVal;
                const isOnlineInLocalAgent = Boolean(localAgent?.online && localAgentAccounts.includes(acc.id));
                const needsLogin = isAccountNeedingLogin(acc.platform, acc.id, acc);
                const loginCmd = `python scripts/social-uploader/local_social_agent.py --login ${acc.id} --platform ${acc.platform}`;
                const disp = resolveAccountDisplay(acc.platform, acc.id, acc);
                const { primaryTitle, secondaryHandle, connectedAs, connectedEmail, isDefaultId } = disp;

                return (
                  <div
                    key={key}
                    className={`p-3 rounded-xl border bg-background/70 flex flex-col justify-between gap-2 text-xs min-w-0 overflow-hidden ${
                      needsLogin ? "border-rose-500/50 bg-rose-500/[0.04]" : "border-border/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <Badge variant="outline" className="text-[9px] uppercase font-bold px-1.5 py-0 shrink-0">
                            {acc.platform}
                          </Badge>
                          <span className="font-bold text-foreground truncate" title={primaryTitle}>
                            {primaryTitle}
                          </span>
                          {secondaryHandle && (
                            <span className="text-[10px] font-mono text-muted-foreground truncate">
                              {secondaryHandle}
                            </span>
                          )}
                          {isDefaultId && !connectedAs && (
                            <span className="text-[10px] text-amber-300/80 truncate">
                              (sem @ identificado)
                            </span>
                          )}
                        </div>
                        <div className="mt-1 space-y-0.5 min-w-0">
                          {needsLogin ? (
                            <p className="text-[10px] text-rose-300/90 truncate" title={connectedAs || undefined}>
                              {connectedAs
                                ? `Sessão desconectada · Conta: ${connectedAs}`
                                : "Sessão desconectada (clique em Reconectar)"}
                            </p>
                          ) : (
                            <p className="text-[10px] text-emerald-300/90 truncate" title={connectedAs || undefined}>
                              {connectedAs
                                ? `Logada como ${connectedAs}`
                                : "Conta logada não identificada (clique em Reconectar para ler)"}
                            </p>
                          )}
                          {connectedEmail ? (
                            <p
                              className={`text-[10px] flex items-center gap-1 truncate ${
                                needsLogin ? "text-amber-300/95" : "text-sky-300/90"
                              }`}
                              title={connectedEmail}
                            >
                              <Mail className={`h-3 w-3 shrink-0 ${needsLogin ? "text-amber-400" : "text-sky-400"}`} />
                              <span className="truncate">{connectedEmail}</span>
                            </p>
                          ) : (
                            <p className="text-[10px] text-muted-foreground/80 flex items-center gap-1 truncate">
                              <Mail className="h-3 w-3 shrink-0 opacity-60" />
                              <span className="truncate">E-mail não detectado (clique em Reconectar para ler)</span>
                            </p>
                          )}
                        </div>
                        {acc.platform === "facebook" && facebookPages.length > 0 && (
                          <details className="mt-1 group">
                            <summary className="cursor-pointer text-[10px] text-sky-300 select-none">
                              Páginas identificadas ({facebookPages.length})
                            </summary>
                            <ul className="mt-1 max-h-40 overflow-y-auto space-y-0.5 pr-1">
                              {facebookPages.map((pg) => (
                                <li key={pg.id} className="flex items-center justify-between gap-2 text-[10px]">
                                  <span className="truncate text-foreground/90">{pg.name}</span>
                                  <span
                                    className={`font-mono shrink-0 ${/^\d{5,}$/.test(String(pg.id)) ? "text-muted-foreground" : "text-amber-400"}`}
                                    title={/^\d{5,}$/.test(String(pg.id)) ? "ID numérico" : "Sem ID numérico: o agente descobre o ID ao publicar; se não achar, bloqueia"}
                                  >
                                    {/^\d{5,}$/.test(String(pg.id)) ? pg.id : `${pg.id} (ID ao publicar)`}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          {needsLogin && (
                            <Badge
                              variant="outline"
                              className="text-[9px] px-1.5 py-0 border-rose-500/50 bg-rose-500/20 text-rose-300 font-bold gap-1"
                            >
                              <AlertTriangle className="h-2.5 w-2.5" />
                              Precisa de login
                            </Badge>
                          )}
                          {isOnlineInLocalAgent ? (
                            <Badge className="text-[9px] px-1.5 py-0 bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                              Perfil Ativo no Agente
                            </Badge>
                          ) : acc.localProfile ? (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-sky-500/40 text-sky-300">
                              Perfil Local
                            </Badge>
                          ) : null}
                          {acc.hasProxy && (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-amber-500/40 text-amber-300">
                              Proxy Local [redacted]
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-wrap shrink-0">
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            needsLogin
                              ? "text-rose-300 bg-rose-500/15"
                              : agentOnline
                                ? "text-emerald-300 bg-emerald-500/15"
                                : "text-amber-300 bg-amber-500/15"
                          }`}
                        >
                          {needsLogin ? "Precisa de login" : agentOnline ? "Conectada" : "Agente offline"}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => requestConnect(acc.platform, acc.id, primaryTitle)}
                          className="h-6 px-2 text-[10px] gap-1 border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
                          title="Abre a janela de login desta conta no seu PC"
                        >
                          Reconectar
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => copyCommand(loginCmd, `Comando de login para ${primaryTitle}`)}
                          className="h-6 px-2 text-[10px] gap-1 text-sky-400 hover:text-sky-300 hover:bg-sky-500/10"
                          title={`Copiar comando para abrir o perfil persistente de ${primaryTitle} no navegador real`}
                        >
                          <Copy className="h-2.5 w-2.5" />
                          Comando Login
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/40 min-w-0">
                      <span className="text-[10px] text-muted-foreground min-w-0 truncate">
                        Efetivo:{" "}
                        <strong className={effectiveMode === "extension" ? "text-sky-400" : "text-purple-400"}>
                          {effectiveMode === "extension"
                            ? acc.id === "default" && !acc.localProfile
                              ? "Residencial (Extensão / Agente)"
                              : "Residencial (Agente Local por Perfil)"
                            : "Servidor VPS"}
                        </strong>
                      </span>

                      <select
                        value={selectVal}
                        disabled={savingAccountKey === key}
                        onChange={(e) => handleAccountModeChange(acc.platform, acc.id, e.target.value as AccountModeChoice)}
                        className="h-7 max-w-full min-w-0 rounded-md border border-input bg-card px-2 text-[11px] font-semibold cursor-pointer"
                      >
                        <option value="default">
                          Padrão Global ({publishMode === "extension" ? "Residencial" : "VPS"})
                        </option>
                        <option value="extension">Residencial (Agente Local / Extensão)</option>
                        <option value="vps">Servidor VPS</option>
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Histórico recente de jobs */}
        {status.recentJobs.length > 0 && (
          <div className="space-y-1.5 min-w-0">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              Últimos jobs sociais ({status.recentJobs.length})
            </p>
            <div className="space-y-1 max-h-44 overflow-y-auto pr-1 min-w-0">
              {status.recentJobs.slice(0, 8).map((job) => {
                const jobLabel = job.account_label || job.payload?.accountLabel;
                const jobDisp = resolveAccountDisplay(job.platform, job.account_id, undefined, jobLabel);
                const jobAccountText = jobDisp.primaryTitle;
                const jobExtra =
                  jobDisp.connectedEmail
                    ? ` (${jobDisp.connectedEmail})`
                    : jobLabel &&
                      jobLabel !== job.account_id &&
                      jobLabel !== jobAccountText &&
                      !isGenericAccountLabel(jobLabel)
                    ? ` (${jobLabel})`
                    : "";
                const fullText = `${job.platform.toUpperCase()} · ${job.action} · ${jobAccountText}${jobExtra} · [${job.executor}]${job.error_message ? ` — ${job.error_message}` : ""}`;
                return (
                  <div
                    key={job.id}
                    className="text-[11px] px-2.5 py-1.5 rounded-lg border border-border/50 bg-background/60 flex items-center justify-between gap-2 min-w-0"
                  >
                    <span className="truncate min-w-0 flex-1" title={fullText}>
                      <strong className="uppercase">{job.platform}</strong> · {job.action} ·{" "}
                      <span className="font-mono font-semibold">{jobAccountText}</span>
                      {jobExtra} ·{" "}
                      <span className="text-muted-foreground">[{job.executor}]</span>
                      {job.error_message ? ` — ${job.error_message}` : ""}
                    </span>
                    <Badge
                      variant={job.status === "failed" ? "destructive" : "secondary"}
                      className={`text-[10px] shrink-0 ${job.status === "completed" ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" : ""}`}
                    >
                      {job.rehearsed_at && job.status === "pending" ? "ensaiado" : job.status}
                    </Badge>
                  </div>
                );
              })}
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
  accounts = [],
  onEnqueued,
}: {
  defaultPlatform?: SocialPlatform;
  defaultAccount?: string;
  defaultPostUrl?: string;
  postId?: string;
  label?: string;
  accounts?: RegisteredAccount[];
  onEnqueued?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<SocialPlatform>(defaultPlatform);
  const [accountId, setAccountId] = useState(defaultAccount);
  const [postUrl, setPostUrl] = useState(defaultPostUrl);
  const [privacy, setPrivacy] = useState("private");
  const [proxy, setProxy] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const platformAccounts = accounts.filter((a) => a.platform === platform);

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const cleanAcc = accountId.trim() || "default";
      const matchedAcc = platformAccounts.find((a) => a.id === cleanAcc);
      const action = platform === "instagram" ? "archive" : privacy === "unlisted" ? "set_privacy" : "archive";
      const res = await fetch("/api/social/agent/enqueue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform,
          action,
          accountId: cleanAcc,
          accountLabel: matchedAcc?.name || undefined,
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
        const execLabel = data.job?.executor === "local_agent" ? "Agente Local (Perfil Persistente)" : "Extensão Chrome";
        toast.success(`Solicitação enviada para a fila (${execLabel} · @${cleanAcc})!`);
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
            Oculta o vídeo sem perder métricas. Contas com perfil no Agente Local rodam no navegador persistente daquela conta (ou sessão Android dedicada para Reels do Instagram).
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
            <Label className="text-xs">Conta (`account_id` do Perfil)</Label>
            {platformAccounts.length > 0 && (
              <select
                value={platformAccounts.some((a) => a.id === accountId) ? accountId : ""}
                onChange={(e) => {
                  if (e.target.value) setAccountId(e.target.value);
                }}
                className="w-full h-8 rounded-md border border-input bg-secondary/40 px-2.5 text-xs mb-1"
              >
                <option value="">Selecionar perfil registrado...</option>
                {platformAccounts.map((acc) => {
                  const connectedAs = acc.extra?.connectedAs;
                  const connectedEmail = acc.extra?.connectedEmail;
                  const primary =
                    connectedAs &&
                    (acc.id === "default" ||
                      !acc.name ||
                      /^(?:instagram reels|instagram|tiktok|facebook reels|facebook|youtube shorts|youtube)\s*(?:#\d+|\(principal\)|\(default\))$/i.test(acc.name.trim()))
                      ? connectedAs
                      : acc.name || connectedAs || (acc.id !== "default" ? `@${acc.id}` : "Conta Principal");
                  const suffix = connectedEmail
                    ? ` (${connectedEmail})`
                    : acc.id !== "default" && `@${acc.id}` !== primary && acc.id !== primary
                    ? ` (@${acc.id})`
                    : "";
                  return (
                    <option key={acc.id} value={acc.id}>
                      {primary}{suffix}
                    </option>
                  );
                })}
              </select>
            )}
            <Input
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="ex: conta.demo01 ou tiktok_cortes_01"
              className="h-9 text-xs font-mono"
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
              <Label className="text-xs">Proxy Residencial avulso na VPS (opcional — vazio usa o Agente Local)</Label>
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
