"use client";

import React, { useEffect, useState, useMemo } from "react";
import { computeRenderTiming } from "@/lib/render-timing";
import { SocialAgentPanel, ArchivePostButton } from "@/components/social-agent-panel";
import {
  Sparkles,
  Download,
  Upload,
  Play,
  Settings,
  Calendar,
  Clock,
  Layers,
  Wand2,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  ChevronRight,
  Send,
  Eye,
  Sliders,
  Type,
  Maximize2,
  Minimize2,
  Palette,
  ShieldCheck,
  Shield,
  Image as ImageIcon,
  Video,
  FileText,
  Users,
  Film,
  Plus,
  Loader2,
  AlertCircle,
  BookmarkCheck,
  CheckCircle2,
  ArrowRight,
  FolderPlus,
  Move,
  Navigation,
  Smartphone,
  History,
  Pause,
  PlayCircle,
  ListOrdered,
  Zap
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

function DarkClipsVideoModal({ videoUrl, title }: { videoUrl: string; title: string }) {
  const [downloading, setDownloading] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const effectiveUrl = useMemo(() => {
    if (!videoUrl) return '';
    const sep = videoUrl.includes('?') ? '&' : '?';
    return `${videoUrl}${sep}cb=${retryCount > 0 ? retryCount : '1'}`;
  }, [videoUrl, retryCount]);

  const handleDownload = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDownloading(true);
    try {
      const res = await fetch(effectiveUrl);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = `darkclip_${Date.now()}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {
      window.open(effectiveUrl, "_blank");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex items-center gap-1 shrink-0">
      <Dialog onOpenChange={(open) => { if (open) { setVideoError(false); } }}>
        <DialogTrigger asChild>
          <Button size="sm" variant="outline" className="h-7 text-[10px] gap-1 px-2 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 font-bold shrink-0">
            <Play className="h-3 w-3 fill-current" />
            Ver Vídeo
          </Button>
        </DialogTrigger>
        <DialogContent className="max-w-md p-0 overflow-hidden bg-black/95 border-border shadow-2xl rounded-2xl">
          <DialogHeader className="p-3.5 px-4 bg-zinc-900/80 backdrop-blur-md border-b border-border/50 flex flex-row items-center justify-between">
            <DialogTitle className="text-white text-xs font-bold flex items-center gap-2 truncate pr-2">
              <Film className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="truncate">{title}</span>
            </DialogTitle>
            <Button
              size="sm"
              variant="outline"
              onClick={handleDownload}
              disabled={downloading}
              className="h-6 text-[10px] gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500 hover:text-black font-semibold mr-6"
            >
              {downloading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
              Baixar MP4
            </Button>
          </DialogHeader>
          <div className="aspect-[9/16] max-h-[75vh] w-full bg-black flex items-center justify-center p-2">
            {videoError ? (
              <div className="flex flex-col items-center justify-center p-6 text-center gap-3">
                <AlertCircle className="h-8 w-8 text-amber-400" />
                <p className="text-xs text-muted-foreground">Não foi possível carregar a reprodução direta no navegador.</p>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => { setVideoError(false); setRetryCount((c) => c + 1); }}
                    className="text-xs gap-1 border-primary/40 text-primary"
                  >
                    <RefreshCw className="h-3 w-3" /> Tentar Novamente
                  </Button>
                  <Button size="sm" onClick={handleDownload} className="text-xs gap-1">
                    <Download className="h-3 w-3" /> Baixar MP4
                  </Button>
                </div>
              </div>
            ) : (
              <video
                key={effectiveUrl}
                src={effectiveUrl}
                controls
                autoPlay
                playsInline
                preload="auto"
                onError={() => setVideoError(true)}
                className="w-full h-full max-h-[72vh] object-contain rounded-xl shadow-lg"
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Button
        size="sm"
        variant="ghost"
        onClick={handleDownload}
        disabled={downloading}
        className="h-7 w-7 p-0 text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 shrink-0"
        title="Baixar Vídeo MP4"
      >
        {downloading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      </Button>
    </div>
  );
}
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DarkClipsPreviewPlayer } from "@/components/dark-clips-player";
import { DarkClipsClipperTab } from "@/components/dark-clips-clipper-tab";
import { DarkClip, DarkClipPreset, DarkClipPost, BlotatoAccount, DarkClipArrowItem } from "@/lib/types";
import { getBlotatoAccountsAction } from "@/app/actions";
import { toast } from "sonner";

const FONT_OPTIONS = [
  { id: "Montserrat, Inter, sans-serif", name: "Montserrat", label: "Montserrat (Padrão Viral)" },
  { id: "Anton, sans-serif", name: "Anton", label: "Anton (Impacto Bold)" },
  { id: "Impact, sans-serif", name: "Impact", label: "Impact (Meme Clássico)" },
  { id: "Bebas Neue, sans-serif", name: "Bebas Neue", label: "Bebas Neue (Condensada)" },
  { id: "Oswald, sans-serif", name: "Oswald", label: "Oswald (Dramática)" },
  { id: "Poppins, sans-serif", name: "Poppins", label: "Poppins (Geométrica Limpa)" },
  { id: "Inter, sans-serif", name: "Inter", label: "Inter (Minimalista Clean)" },
  { id: "Rubik, sans-serif", name: "Rubik", label: "Rubik (Gamer / Tech)" },
  { id: "Outfit, sans-serif", name: "Outfit", label: "Outfit (Ultra Moderna)" },
  { id: "Cinzel, serif", name: "Cinzel", label: "Cinzel (Cinematográfica)" },
  { id: "Playfair Display, serif", name: "Playfair Display", label: "Playfair Display (Editorial)" },
  { id: "JetBrains Mono, monospace", name: "JetBrains Mono", label: "JetBrains Mono (Código / Tech)" },
];

const ARROW_SHAPE_OPTIONS = [
  { id: "chevron", label: "Chevron Viral", icon: "⚡" },
  { id: "stem", label: "Flecha com Haste", icon: "➡️" },
  { id: "block", label: "Seta Grossa / Sticker", icon: "🔺" },
  { id: "curved", label: "Seta Curva Viral", icon: "⤴️" },
  { id: "pointer", label: "Dedo / Mão", icon: "👉" },
  { id: "target", label: "Alvo / Radar", icon: "🎯" },
  { id: "cursor", label: "Cursor de Clique", icon: "👆" },
  { id: "double", label: "Avanço Rápido", icon: "⏩" },
  { id: "doodle", label: "Doodle Rabiscado", icon: "✏️" },
  { id: "circle-arrow", label: "Botão Circular", icon: "🔘" },
] as const;

function isValidVideoUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return false;
  }
  return (
    trimmed.startsWith('/api/storage/') ||
    trimmed.startsWith('/storage/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  );
}

export default function DarkClipsPage() {
  // Main Tab Navigation: "modeler" (🎨 Layout & Templates) | "creation" (🎬 Criação & Clipes) | "clipper" (⚡ Clipper Piloto v4)
  const [activeTab, setActiveTab] = useState<"modeler" | "creation" | "clipper">("modeler");
  
  // Data States
  const [clips, setClips] = useState<DarkClip[]>([]);
  const [selectedClip, setSelectedClip] = useState<DarkClip | null>(null);
  const [presets, setPresets] = useState<DarkClipPreset[]>([]);
  const [activePreset, setActivePreset] = useState<DarkClipPreset | null>(null);
  const [scheduledPosts, setScheduledPosts] = useState<DarkClipPost[]>([]);
  const [blotatoAccounts, setBlotatoAccounts] = useState<BlotatoAccount[]>([]);
  const [loading, setLoading] = useState(true);

  // Preset Save Dialog State
  const [isSaveLayoutDialogOpen, setIsSaveLayoutDialogOpen] = useState(false);
  const [layoutNameInput, setLayoutNameInput] = useState("");
  const [isDefaultLayoutInput, setIsDefaultLayoutInput] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [isEditingLayout, setIsEditingLayout] = useState(false);

  // Manual URLs Input
  const [urlInput, setUrlInput] = useState("");
  const [importingUrls, setImportingUrls] = useState(false);

  // Direct Video Upload State & Refs
  const [uploadingDirectVideos, setUploadingDirectVideos] = useState(false);
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);
  const videoFileInputRef = React.useRef<HTMLInputElement>(null);

  // Avatar and Watermark Upload Refs
  const avatarFileInputRef = React.useRef<HTMLInputElement>(null);
  const watermarkFileInputRef = React.useRef<HTMLInputElement>(null);

  // AI Remodel State
  const [remodelingAi, setRemodelingAi] = useState(false);
  const [aiThemePrompt, setAiThemePrompt] = useState("");

  // Fullscreen Preview State
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullscreenPreview(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Modeler Granular State
  const [sampleVideoUrl, setSampleVideoUrl] = useState<string>("/sample-oceans.mp4");
  const [previewMode, setPreviewMode] = useState<"clean" | "tiktok" | "reels" | "shorts">("clean");
  const [profileHeader, setProfileHeader] = useState({
    avatarUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
    name: "Dark Clips",
    handle: "@darkclips",
    badgeType: "blue" as "none" | "blue",
    showHeader: true,
    paddingTop: 90,
    textAlign: "left" as "left" | "center" | "right",
    scale: 100,
    avatarSize: 76,
    fontSize: 32,
  });

  const [headline, setHeadline] = useState({
    mainText: 'Meu amigo: "Comprei um mic novo, mano."',
    mainTextMode: "ai" as "ai" | "manual",
    mainTextMaxWords: 8,
    subText: "O desgraçado entrando na call:",
    subTextMode: "ai" as "ai" | "manual",
    subTextMaxWords: 6,
    showMainText: true,
    showSubText: true,
    fontFamily: 'Montserrat, Inter, sans-serif',
    mainTextFontFamily: 'Montserrat, Inter, sans-serif',
    subTextFontFamily: 'Inter, sans-serif',
    fontSize: 40,
    mainTextFontSize: 42,
    subTextFontSize: 34,
    primaryColor: "#FACC15",
    secondaryColor: "#FFFFFF",
    textAlign: "center" as "left" | "center" | "right",
    mainTextAlign: "center" as "left" | "center" | "right",
    subTextAlign: "center" as "left" | "center" | "right",
    uppercase: true,
    mainTextUppercase: true,
    subTextUppercase: true,
    textShadow: true,
    mainTextYOffset: 17,
    subTextYOffset: 25,
  });

  const [watermark, setWatermark] = useState({
    enabled: false,
    type: "text" as "text" | "image" | "both",
    shape: "circle" as "circle" | "rounded" | "square",
    text: "@darkclips",
    imageUrl: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80",
    position: "bottom-right" as "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center" | "custom",
    textPosition: "right" as "right" | "left" | "top" | "bottom",
    xOffset: 85,
    yOffset: 92,
    opacity: 70,
    fontSize: 22,
    imageSize: 44,
    scale: 100,
    color: "#FFFFFF",
    hasShadow: true,
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.4)",
  });

  // Bi-directional Auto-Scroll & Card Highlight State
  const [highlightedCard, setHighlightedCard] = useState<string | null>(null);

  const handleLayerFocus = (
    layer: "header" | "headline" | "video" | "watermark" | "footer" | "arrows",
    arrowIndex?: number
  ) => {
    if (layer === "arrows" && typeof arrowIndex === "number") {
      setSelectedArrowIndex(arrowIndex);
    }

    const targetCardId =
      layer === "header"
        ? "card-header"
        : layer === "headline"
        ? "card-headline"
        : layer === "video"
        ? "card-video"
        : layer === "watermark"
        ? "card-watermark"
        : layer === "footer"
        ? "card-footer"
        : layer === "arrows"
        ? "card-arrows"
        : null;

    if (targetCardId) {
      setHighlightedCard(targetCardId);
      const el = document.getElementById(targetCardId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      setTimeout(() => {
        setHighlightedCard((curr) => (curr === targetCardId ? null : curr));
      }, 1800);
    }
  };

  const [videoPlacement, setVideoPlacement] = useState({
    yOffset: 54,
    scale: 92,
    borderRadius: 24,
    hasShadow: true,
    aspectRatio: "auto",
    fitMode: "cover" as "contain" | "cover",
    zoom: 100,
    cropTop: 0,
    cropBottom: 0,
    panY: 0,
    panX: 0,
    stageHeight: 1180,
  });

  const [background, setBackground] = useState({
    type: "black" as "black" | "white" | "blur" | "gradient" | "neon" | "zinc" | "color",
    blurIntensity: 25,
    overlayOpacity: 60,
    customColor: "#000000",
  });

  const [footer, setFooter] = useState({
    showFooter: false,
    text: "Sigam a melhor página de memes!",
    mode: "manual" as "manual" | "ai",
    maxWords: 6,
    fontSize: 26,
    color: "#9CA3AF",
    yOffset: 92,
    textAlign: "center" as "left" | "center" | "right",
    scale: 100,
  });

  // Arrows state (supports multiple containers with independent counts and positions)
  const [arrowsList, setArrowsList] = useState<DarkClipArrowItem[]>([
    {
      id: "arrow-1",
      enabled: false,
      direction: "right",
      style: "trail",
      count: 2,
      xOffset: 82,
      yOffset: 65,
      color: "#FE2C55",
      size: 40,
      scale: 100,
      text: "Siga!",
      textColor: "#FFFFFF",
    },
  ]);
  const [selectedArrowIndex, setSelectedArrowIndex] = useState<number>(0);

  const currentArrow = arrowsList[selectedArrowIndex] || arrowsList[0] || {
    id: "arrow-1",
    enabled: true,
    direction: "right" as const,
    style: "trail" as const,
    count: 2,
    xOffset: 82,
    yOffset: 65,
    color: "#FE2C55",
    size: 40,
    scale: 100,
    text: "Siga!",
    textColor: "#FFFFFF",
  };

  const isAnyArrowEnabled = arrowsList.some((a) => a.enabled !== false);

  function handleToggleAllArrows(enabled: boolean) {
    setArrowsList((prev) =>
      prev.map((item) => ({ ...item, enabled }))
    );
  }

  function handleUpdateSelectedArrow(updates: Partial<DarkClipArrowItem>) {
    setArrowsList((prev) =>
      prev.map((item, idx) => (idx === selectedArrowIndex ? { ...item, ...updates } : item))
    );
  }

  function handleAddArrowContainer() {
    const newId = `arrow-${Date.now()}`;
    const newIdx = arrowsList.length;
    const presetsSuggestions = [
      { dir: "down" as const, x: 50, y: 84, text: "Assista!" },
      { dir: "up" as const, x: 22, y: 15, text: "Confira!" },
      { dir: "down-right" as const, x: 80, y: 75, text: "Clique!" },
    ];
    const suggestion = presetsSuggestions[newIdx % presetsSuggestions.length];

    const newContainer: DarkClipArrowItem = {
      id: newId,
      enabled: true,
      arrowType: "chevron",
      direction: suggestion.dir,
      style: "trail",
      count: 2,
      xOffset: suggestion.x,
      yOffset: suggestion.y,
      color: "#FE2C55",
      size: 40,
      scale: 100,
      text: suggestion.text,
      textColor: "#FFFFFF",
    };

    setArrowsList((prev) => [...prev, newContainer]);
    setSelectedArrowIndex(newIdx);
    toast.success(`Container de Setas #${newIdx + 1} adicionado!`);
  }

  function handleDuplicateArrowContainer(index: number) {
    const target = arrowsList[index];
    if (!target) return;
    const newContainer: DarkClipArrowItem = {
      ...target,
      id: `arrow-${Date.now()}`,
      xOffset: Math.min(95, (target.xOffset ?? 82) + 5),
      yOffset: Math.min(95, (target.yOffset ?? 65) + 5),
    };
    const newIdx = arrowsList.length;
    setArrowsList((prev) => [...prev, newContainer]);
    setSelectedArrowIndex(newIdx);
    toast.success(`Container duplicado como #${newIdx + 1}!`);
  }

  function handleRemoveArrowContainer(index: number) {
    if (arrowsList.length <= 1) {
      setArrowsList([
        {
          id: "arrow-1",
          enabled: false,
          direction: "right",
          style: "trail",
          count: 2,
          xOffset: 82,
          yOffset: 65,
          color: "#FE2C55",
          size: 40,
          scale: 100,
          text: "Siga!",
          textColor: "#FFFFFF",
        },
      ]);
      setSelectedArrowIndex(0);
      return;
    }
    setArrowsList((prev) => prev.filter((_, i) => i !== index));
    setSelectedArrowIndex((prev) => Math.max(0, Math.min(prev, arrowsList.length - 2)));
    toast.success(`Container #${index + 1} removido.`);
  }

  // Scheduling State
  const [targetAccounts, setTargetAccounts] = useState<string[]>([]);
  const [multiAccounts, setMultiAccounts] = useState<any[]>([]);
  const [selectedAccountsByPlatform, setSelectedAccountsByPlatform] = useState<Record<string, string>>({});
  const [facebookPages, setFacebookPages] = useState<Array<{ id: string; name: string; url: string; avatarUrl?: string }>>([]);
  const [selectedFacebookPage, setSelectedFacebookPage] = useState<string>("");
  const [loadingFbPages, setLoadingFbPages] = useState<boolean>(false);
  const [connectedPlatforms, setConnectedPlatforms] = useState<Record<string, boolean>>({});
  const [expiredPlatforms, setExpiredPlatforms] = useState<Record<string, boolean>>({});
  const [scheduleDate, setScheduleDate] = useState("");
  const [scheduleTime, setScheduleTime] = useState("18:00");
  const [postCaption, setPostCaption] = useState("");
  const [postHashtags, setPostHashtags] = useState<string[]>(["#memes", "#viral", "#humor", "#reels", "#fyp"]);
  const [isRendering, setIsRendering] = useState(false);
  const [renderingClipIds, setRenderingClipIds] = useState<string[]>([]);
  const [renderedUrl, setRenderedUrl] = useState<string | null>(null);
  const [isPublishingNow, setIsPublishingNow] = useState<boolean>(false);

  // Bulk Multi-Select & Fila em Massa State
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkModalMode, setBulkModalMode] = useState<'render' | 'publish'>('publish');
  const [bulkIntervalMinutes, setBulkIntervalMinutes] = useState(15);
  const [bulkTargetAccounts, setBulkTargetAccounts] = useState<string[]>([]);
  const [bulkFacebookPageId, setBulkFacebookPageId] = useState<string>("");
  const [bulkGenerateAiCopy, setBulkGenerateAiCopy] = useState(true);
  const [isEnqueuing, setIsEnqueuing] = useState(false);
  const [isQueuePausedUI, setIsQueuePausedUI] = useState(false);

  // Multi-Selection Handlers
  const toggleSelectClip = (clipId: string) => {
    setSelectedClipIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId]
    );
  };

  const selectAllClips = () => {
    setSelectedClipIds(clips.map((c) => c.id));
    toast.info(`${clips.length} clipes selecionados para ações em massa.`);
  };

  const clearSelectedClips = () => {
    setSelectedClipIds([]);
  };

  const openBulkModal = (mode: 'render' | 'publish') => {
    if (selectedClipIds.length === 0) {
      toast.warning("Selecione ao menos um clipe na lista.");
      return;
    }
    setBulkModalMode(mode);
    setBulkTargetAccounts(targetAccounts.length > 0 ? targetAccounts : ['facebook', 'youtube'].filter((p) => connectedPlatforms[p]));
    setBulkFacebookPageId(selectedFacebookPage || (facebookPages[0]?.id || ""));
    setIsBulkModalOpen(true);
  };

  const handleStartBulkQueue = async () => {
    if (selectedClipIds.length === 0) {
      toast.warning("Selecione ao menos um clipe para adicionar à fila.");
      return;
    }

    if (bulkModalMode === 'publish' && bulkTargetAccounts.length === 0) {
      toast.error("Selecione ao menos uma rede social de destino!", {
        description: "Marque as redes conectadas para publicação ou alterne o modo para 'Apenas Produzir'.",
        duration: 5000,
      });
      return;
    }

    setIsEnqueuing(true);
    const toastId = toast.loading(`Enfileirando ${selectedClipIds.length} clipes na esteira de produção...`);

    try {
      const res = await fetch("/api/dark-clips/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clipIds: selectedClipIds,
          mode: bulkModalMode,
          targetAccounts: bulkTargetAccounts,
          intervalMinutes: bulkIntervalMinutes,
          facebookPageId: bulkFacebookPageId,
          selectedAccountsByPlatform,
          activePreset,
          customOptions: {
            generateAiCopy: bulkGenerateAiCopy,
          },
        }),
      });

      const data = await res.json();
      if (data.success) {
        toast.success(`🚀 ${selectedClipIds.length} clipes adicionados à fila! O processamento começou.`, { id: toastId });
        setIsBulkModalOpen(false);
        setSelectedClipIds([]);
        fetchInitialData();
      } else {
        toast.error(data.error || "Erro ao enfileirar clipes.", { id: toastId });
      }
    } catch {
      toast.error("Falha ao se comunicar com a fila.", { id: toastId });
    } finally {
      setIsEnqueuing(false);
    }
  };

  const handleDeleteSelectedClips = async () => {
    if (!confirm(`Deseja realmente excluir os ${selectedClipIds.length} clipes selecionados?`)) return;
    const count = selectedClipIds.length;
    const toastId = toast.loading(`Excluindo ${count} clipes...`);
    try {
      for (const id of selectedClipIds) {
        await fetch(`/api/dark-clips/import?id=${id}`, { method: "DELETE" }).catch(() => {});
      }
      setClips((prev) => prev.filter((c) => !selectedClipIds.includes(c.id)));
      if (selectedClip && selectedClipIds.includes(selectedClip.id)) {
        setSelectedClip(null);
      }
      setSelectedClipIds([]);
      toast.success(`${count} clipes excluídos com sucesso!`, { id: toastId });
    } catch {
      toast.error("Erro ao excluir alguns clipes.", { id: toastId });
    }
  };

  const handleQueueAction = async (action: 'pause' | 'resume' | 'clear') => {
    try {
      const res = await fetch("/api/dark-clips/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (data.success) {
        if (action === 'pause') {
          setIsQueuePausedUI(true);
          toast.info("Fila pausada. O item atual terminará e os próximos aguardarão.");
        } else if (action === 'resume') {
          setIsQueuePausedUI(false);
          toast.success("Fila retomada! Processando próximos itens.");
        } else if (action === 'clear') {
          toast.success("Itens pendentes removidos da fila!");
        }
        fetchInitialData();
      }
    } catch {
      toast.error("Erro ao gerenciar fila.");
    }
  };

  async function handleSyncFacebookPages() {
    setLoadingFbPages(true);
    try {
      const res = await fetch("/api/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh_facebook_pages" }),
      }).then((r) => r.json());

      if (res?.facebookPages && res.facebookPages.length > 0) {
        setFacebookPages(res.facebookPages);
        setSelectedFacebookPage(res.facebookPages[0].id);
        toast.success(`🎉 ${res.facebookPages.length} páginas do Facebook sincronizadas!`);
      } else {
        const getRes = await fetch("/api/social").then((r) => r.json()).catch(() => ({}));
        if (getRes?.facebookPages && getRes.facebookPages.length > 0) {
          setFacebookPages(getRes.facebookPages);
          setSelectedFacebookPage(getRes.facebookPages[0].id);
          toast.success(`${getRes.facebookPages.length} páginas carregadas!`);
        } else {
          toast.error("Nenhuma página do Facebook encontrada.");
        }
      }
    } catch {
      toast.error("Erro ao sincronizar páginas do Facebook.");
    } finally {
      setLoadingFbPages(false);
    }
  }

  // Load data on mount
  useEffect(() => {
    fetchInitialData();
  }, []);

  const selectedClipRef = React.useRef(selectedClip);
  selectedClipRef.current = selectedClip;

  // Polling inteligente e otimizado quando há algum clipe em processamento/renderização ou publicação ativa
  const hasActiveJob = useMemo(() => {
    const now = Date.now();
    return scheduledPosts.some((p) => {
      if (p.status === 'rendering' || p.status === 'publishing' || p.status === 'queued') return true;
      const createdTime = p.created_at ? new Date(p.created_at).getTime() : 0;
      // Se foi criado nos últimos 15 minutos e ainda não está publicado, continua monitorando o webhook/render
      return (now - createdTime) < 15 * 60 * 1000 && p.status !== 'published';
    });
  }, [scheduledPosts]);

  useEffect(() => {
    const shouldPoll = hasActiveJob || renderingClipIds.length > 0 || isRendering;
    if (!shouldPoll) return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch("/api/dark-clips/schedule");
        const data = await res.json();
        if (data.success && data.posts) {
          setScheduledPosts(data.posts);
          const currentClip = selectedClipRef.current;
          if (currentClip) {
            const match = data.posts.find((p: any) => p.clip_id === currentClip.id && isValidVideoUrl(p.rendered_video_url));
            if (match) {
              setRenderedUrl(match.rendered_video_url);
              setRenderingClipIds((prev) => prev.filter((id) => id !== currentClip.id));
            }
          }
        }
      } catch (e) {
        // Silencioso em caso de abort/cancel
      }
    }, 4000);

    return () => clearInterval(interval);
  }, [hasActiveJob, renderingClipIds.length, isRendering]);

  async function fetchInitialData() {
    setLoading(true);
    try {
      const [clipsRes, presetsRes, postsRes, accountsData, socialData] = await Promise.all([
        fetch("/api/dark-clips/import").then((r) => r.json()),
        fetch("/api/dark-clips/presets").then((r) => r.json()),
        fetch("/api/dark-clips/schedule").then((r) => r.json()),
        getBlotatoAccountsAction(),
        fetch("/api/social").then((r) => r.json()).catch(() => ({})),
      ]);

      if (socialData?.accounts) {
        const conn: Record<string, boolean> = {};
        const exp: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(socialData.accounts as Record<string, any>)) {
          conn[k] = !!v.connected;
          exp[k] = !!v.expired;
        }
        if (Array.isArray(socialData?.multiAccounts)) {
          for (const ma of socialData.multiAccounts) {
            if (ma?.platform && ma?.connected) {
              conn[ma.platform] = true;
            }
          }
        }
        setConnectedPlatforms(conn);
        setExpiredPlatforms(exp);
        setTargetAccounts((prev) => prev.filter((plat) => conn[plat]));
      }

      if (socialData?.multiAccounts && Array.isArray(socialData.multiAccounts)) {
        setMultiAccounts(socialData.multiAccounts);
      }

      if (socialData?.facebookPages && socialData.facebookPages.length > 0) {
        setFacebookPages(socialData.facebookPages);
        setSelectedFacebookPage((prev) => prev || socialData.facebookPages[0].id);
      }

      if (clipsRes.success && clipsRes.clips) {
        setClips(clipsRes.clips);
        if (clipsRes.clips.length > 0 && !selectedClip) {
          setSelectedClip(clipsRes.clips[0]);
        }
      }

      if (presetsRes.success && presetsRes.presets) {
        setPresets(presetsRes.presets);
        if (presetsRes.presets.length > 0) {
          const defaultPreset = presetsRes.presets.find((p: DarkClipPreset) => p.is_default) || presetsRes.presets[0];
          loadPresetIntoModeler(defaultPreset);
        }
      }

      if (postsRes.success && postsRes.posts) {
        setScheduledPosts(postsRes.posts);
        const currentTargetClip = selectedClip || (clipsRes.clips && clipsRes.clips[0]);
        if (currentTargetClip) {
          const match = postsRes.posts.find((p: any) => p.clip_id === currentTargetClip.id && p.rendered_video_url);
          if (match) {
            setRenderedUrl(match.rendered_video_url);
          }
        }
      }

      if (accountsData) {
        setBlotatoAccounts(accountsData);
      }
    } catch (err) {
      console.error(err);
      toast.error("Erro ao carregar dados do Dark Clips.");
    } finally {
      setLoading(false);
    }
  }

  function loadPresetIntoModeler(preset: DarkClipPreset) {
    setActivePreset(preset);
    if (preset.profile_header) {
      setProfileHeader((p) => ({
        ...p,
        showHeader: preset.profile_header.show_header ?? preset.profile_header.showHeader ?? p.showHeader,
        name: preset.profile_header.name ?? p.name,
        handle: preset.profile_header.handle ?? p.handle,
        avatarUrl: preset.profile_header.avatar_url ?? preset.profile_header.avatarUrl ?? p.avatarUrl,
        paddingTop: preset.profile_header.padding_top ?? preset.profile_header.paddingTop ?? p.paddingTop,
        scale: preset.profile_header.scale ?? p.scale,
        avatarSize: preset.profile_header.avatar_size ?? preset.profile_header.avatarSize ?? p.avatarSize,
        fontSize: preset.profile_header.font_size ?? preset.profile_header.fontSize ?? p.fontSize,
        textAlign: (preset.profile_header.textAlign || preset.profile_header.text_align || p.textAlign) as any,
        badgeType: (preset.profile_header.badge_type || preset.profile_header.badgeType || p.badgeType) as any,
      }));
    }
    if (preset.headline_style) {
      setHeadline((h) => ({
        ...h,
        fontFamily: preset.headline_style.font_family ?? preset.headline_style.fontFamily ?? h.fontFamily,
        mainTextFontFamily: preset.headline_style.main_text_font_family ?? preset.headline_style.mainTextFontFamily ?? preset.headline_style.font_family ?? preset.headline_style.fontFamily ?? h.mainTextFontFamily,
        subTextFontFamily: preset.headline_style.sub_text_font_family ?? preset.headline_style.subTextFontFamily ?? preset.headline_style.font_family ?? preset.headline_style.fontFamily ?? h.subTextFontFamily,
        fontSize: preset.headline_style.font_size ?? preset.headline_style.fontSize ?? h.fontSize,
        mainTextFontSize: preset.headline_style.main_text_font_size ?? preset.headline_style.mainTextFontSize ?? preset.headline_style.font_size ?? preset.headline_style.fontSize ?? h.mainTextFontSize,
        subTextFontSize: preset.headline_style.sub_text_font_size ?? preset.headline_style.subTextFontSize ?? (preset.headline_style.font_size ? Math.round(preset.headline_style.font_size * 0.85) : h.subTextFontSize),
        primaryColor: preset.headline_style.primary_color ?? preset.headline_style.primaryColor ?? h.primaryColor,
        secondaryColor: preset.headline_style.secondary_color ?? preset.headline_style.secondaryColor ?? h.secondaryColor,
        textAlign: (preset.headline_style.textAlign || preset.headline_style.text_align || h.textAlign) as any,
        mainTextAlign: (preset.headline_style.mainTextAlign || preset.headline_style.main_text_align || h.mainTextAlign) as any,
        subTextAlign: (preset.headline_style.subTextAlign || preset.headline_style.sub_text_align || h.subTextAlign) as any,
        uppercase: preset.headline_style.uppercase ?? h.uppercase,
        mainTextUppercase: preset.headline_style.mainTextUppercase ?? preset.headline_style.main_text_uppercase ?? h.mainTextUppercase,
        subTextUppercase: preset.headline_style.subTextUppercase ?? preset.headline_style.sub_text_uppercase ?? h.subTextUppercase,
        textShadow: preset.headline_style.textShadow ?? preset.headline_style.text_shadow ?? h.textShadow,
        mainTextYOffset: preset.headline_style.mainTextYOffset ?? preset.headline_style.main_text_y_offset ?? h.mainTextYOffset,
        subTextYOffset: preset.headline_style.subTextYOffset ?? preset.headline_style.sub_text_y_offset ?? h.subTextYOffset,
        showMainText: preset.headline_style.showMainText ?? preset.headline_style.show_main_text ?? h.showMainText,
        showSubText: preset.headline_style.showSubText ?? preset.headline_style.show_sub_text ?? h.showSubText,
        mainTextMode: preset.headline_style.mainTextMode ?? preset.headline_style.main_text_mode ?? h.mainTextMode ?? "ai",
        mainTextMaxWords: preset.headline_style.mainTextMaxWords ?? preset.headline_style.main_text_max_words ?? h.mainTextMaxWords ?? 8,
        subTextMode: preset.headline_style.subTextMode ?? preset.headline_style.sub_text_mode ?? h.subTextMode ?? "ai",
        subTextMaxWords: preset.headline_style.subTextMaxWords ?? preset.headline_style.sub_text_max_words ?? h.subTextMaxWords ?? 6,
      }));
    }
    if (preset.video_placement) {
      setVideoPlacement((v) => ({
        ...v,
        yOffset: preset.video_placement.y_offset ?? preset.video_placement.yOffset ?? v.yOffset,
        scale: preset.video_placement.scale ?? v.scale,
        borderRadius: preset.video_placement.border_radius ?? preset.video_placement.borderRadius ?? v.borderRadius,
        hasShadow: preset.video_placement.has_shadow ?? preset.video_placement.hasShadow ?? v.hasShadow,
        aspectRatio: preset.video_placement.aspect_ratio ?? preset.video_placement.aspectRatio ?? v.aspectRatio,
        fitMode: (preset.video_placement.fit_mode || preset.video_placement.fitMode || v.fitMode) as any,
        zoom: preset.video_placement.zoom ?? v.zoom,
        cropTop: preset.video_placement.crop_top ?? preset.video_placement.cropTop ?? v.cropTop,
        cropBottom: preset.video_placement.crop_bottom ?? preset.video_placement.cropBottom ?? v.cropBottom,
        panY: preset.video_placement.pan_y ?? preset.video_placement.panY ?? v.panY,
        panX: preset.video_placement.pan_x ?? preset.video_placement.panX ?? v.panX,
        stageHeight: preset.video_placement.stage_height ?? preset.video_placement.stageHeight ?? v.stageHeight,
      }));
    }
    if (preset.background_style) {
      setBackground((b) => ({
        ...b,
        type: (preset.background_style.type || b.type) as any,
        blurIntensity: preset.background_style.blur_intensity ?? b.blurIntensity,
        overlayOpacity: preset.background_style.overlay_opacity ?? b.overlayOpacity,
        customColor: preset.background_style.custom_color ?? b.customColor,
      }));
    }
    if (preset.watermark_style) {
      setWatermark((w) => ({
        ...w,
        enabled: preset.watermark_style?.enabled ?? w.enabled,
        type: (preset.watermark_style?.type || w.type) as any,
        shape: (preset.watermark_style?.shape || w.shape) as any,
        text: preset.watermark_style?.text ?? w.text,
        imageUrl: preset.watermark_style?.imageUrl ?? preset.watermark_style?.image_url ?? w.imageUrl,
        position: (preset.watermark_style?.position || w.position) as any,
        textPosition: (preset.watermark_style?.textPosition || preset.watermark_style?.text_position || w.textPosition || "right") as any,
        xOffset: preset.watermark_style?.xOffset ?? preset.watermark_style?.x_offset ?? w.xOffset,
        yOffset: preset.watermark_style?.yOffset ?? preset.watermark_style?.y_offset ?? w.yOffset,
        opacity: preset.watermark_style?.opacity ?? w.opacity,
        fontSize: preset.watermark_style?.fontSize ?? preset.watermark_style?.font_size ?? w.fontSize,
        imageSize: preset.watermark_style?.imageSize ?? preset.watermark_style?.image_size ?? w.imageSize,
        scale: preset.watermark_style?.scale ?? w.scale,
        color: preset.watermark_style?.color ?? w.color,
        hasShadow: preset.watermark_style?.hasShadow ?? preset.watermark_style?.has_shadow ?? w.hasShadow,
        borderWidth: preset.watermark_style?.borderWidth ?? preset.watermark_style?.border_width ?? w.borderWidth,
        borderColor: preset.watermark_style?.borderColor ?? preset.watermark_style?.border_color ?? w.borderColor,
      }));
    }
    if (preset.footer_style) {
      setFooter((f) => ({
        ...f,
        showFooter: preset.footer_style.show_footer ?? preset.footer_style.showFooter ?? f.showFooter,
        text: preset.footer_style.text ?? f.text,
        mode: preset.footer_style.mode ?? f.mode ?? "manual",
        maxWords: preset.footer_style.maxWords ?? preset.footer_style.max_words ?? f.maxWords ?? 6,
        fontSize: preset.footer_style.font_size ?? preset.footer_style.fontSize ?? f.fontSize,
        color: preset.footer_style.color ?? f.color,
        yOffset: preset.footer_style.y_offset ?? preset.footer_style.yOffset ?? f.yOffset ?? 92,
        textAlign: (preset.footer_style.text_align || preset.footer_style.textAlign || f.textAlign) as any,
        scale: preset.footer_style.scale ?? f.scale ?? 100,
      }));
    }
    if (preset.arrows_list && Array.isArray(preset.arrows_list) && preset.arrows_list.length > 0) {
      setArrowsList(
        preset.arrows_list.map((item, i) => ({
          id: item.id || `arrow-${i + 1}`,
          enabled: item.enabled ?? true,
          arrowType: item.arrow_type ?? item.arrowType ?? "chevron",
          direction: item.direction || "right",
          style: item.style || "trail",
          count: item.count ?? 2,
          xOffset: item.x_offset ?? item.xOffset ?? 82,
          yOffset: item.y_offset ?? item.yOffset ?? 65,
          color: item.color || "#FE2C55",
          size: item.size ?? 40,
          scale: item.scale ?? 100,
          text: item.text ?? "Siga!",
          textColor: item.text_color ?? item.textColor ?? "#FFFFFF",
        }))
      );
      setSelectedArrowIndex(0);
    } else if (preset.arrows_style) {
      setArrowsList([
        {
          id: "arrow-1",
          enabled: preset.arrows_style.enabled ?? false,
          arrowType: preset.arrows_style.arrow_type ?? preset.arrows_style.arrowType ?? "chevron",
          direction: preset.arrows_style.direction || "right",
          style: preset.arrows_style.style || "trail",
          count: preset.arrows_style.count ?? 2,
          xOffset: preset.arrows_style.x_offset ?? preset.arrows_style.xOffset ?? 82,
          yOffset: preset.arrows_style.y_offset ?? preset.arrows_style.yOffset ?? 65,
          color: preset.arrows_style.color || "#FE2C55",
          size: preset.arrows_style.size ?? 40,
          scale: preset.arrows_style.scale ?? 100,
          text: preset.arrows_style.text ?? "Siga!",
          textColor: preset.arrows_style.text_color ?? preset.arrows_style.textColor ?? "#FFFFFF",
        },
      ]);
      setSelectedArrowIndex(0);
    }
    toast.success(`Layout "${preset.name}" carregado!`);
  }

  // Quick save current active preset
  async function handleQuickSavePreset(showToastNotification = true) {
    if (!activePreset?.id) {
      // If no active preset, open modal to name it
      setLayoutNameInput("Meu Layout 9:16");
      setIsSaveLayoutDialogOpen(true);
      return;
    }

    setSavingPreset(true);
    try {
      const res = await fetch("/api/dark-clips/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activePreset.id,
          name: activePreset.name,
          profile_header: profileHeader,
          headline_style: headline,
          video_placement: videoPlacement,
          background_style: background,
          watermark_style: watermark,
          footer_style: footer,
          arrows_style: arrowsList[0] || {},
          arrows_list: arrowsList,
          is_default: activePreset.is_default,
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (showToastNotification) {
          toast.success(`Layout "${activePreset.name}" salvo com sucesso! 💾`);
        }
        fetchInitialData();
        return true;
      } else {
        toast.error("Erro ao salvar layout.");
        return false;
      }
    } catch {
      toast.error("Erro ao comunicar com o servidor.");
      return false;
    } finally {
      setSavingPreset(false);
    }
  }

  // Save preset with custom name (New or Duplicate)
  async function handleSavePresetSubmit(customName: string, isDefault = false) {
    if (!customName.trim()) {
      toast.error("Digite um nome para o layout.");
      return;
    }

    setSavingPreset(true);
    try {
      const res = await fetch("/api/dark-clips/presets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customName.trim(),
          profile_header: profileHeader,
          headline_style: headline,
          video_placement: videoPlacement,
          background_style: background,
          watermark_style: watermark,
          footer_style: footer,
          arrows_style: arrowsList[0] || {},
          arrows_list: arrowsList,
          is_default: isDefault,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Layout "${customName}" salvo com sucesso! 💾`);
        if (data.preset) {
          setActivePreset(data.preset);
        }
        setIsSaveLayoutDialogOpen(false);
        fetchInitialData();
      } else {
        toast.error(data.error || "Erro ao salvar layout.");
      }
    } catch {
      toast.error("Erro ao salvar layout.");
    } finally {
      setSavingPreset(false);
    }
  }

  // Delete preset
  async function handleDeletePreset(presetId: string) {
    if (!confirm("Deseja realmente excluir este layout?")) return;
    try {
      const res = await fetch(`/api/dark-clips/presets?id=${presetId}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast.success("Layout excluído.");
        fetchInitialData();
      }
    } catch {
      toast.error("Erro ao excluir layout.");
    }
  }

  // Delete a mined clip from library
  async function handleDeleteClip(clipId: string) {
    try {
      const res = await fetch(`/api/dark-clips/import?id=${clipId}`, { method: "DELETE" });
      if (res.ok) {
        setClips((prev) => prev.filter((c) => c.id !== clipId));
        if (selectedClip?.id === clipId) setSelectedClip(null);
        toast.success("Clipe excluído com sucesso!");
      } else {
        toast.error("Erro ao excluir clipe.");
      }
    } catch {
      toast.error("Erro ao excluir clipe.");
    }
  }

  // Delete a post from scheduled queue or history
  async function handleDeletePost(postId: string) {
    try {
      const res = await fetch(`/api/dark-clips/schedule?id=${postId}`, { method: "DELETE" });
      if (res.ok) {
        setScheduledPosts((prev) => prev.filter((p) => p.id !== postId));
        toast.success("Postagem removida da fila!");
      } else {
        toast.error("Erro ao excluir postagem.");
      }
    } catch {
      toast.error("Erro ao excluir postagem.");
    }
  }

  // Proceed from Modeler to Creation Tab
  async function handleProceedToCreation() {
    await handleQuickSavePreset(false);
    setActiveTab("creation");
    toast.success("Layout ativo aplicado! Avançando para a Criação de Clipes 🎬");
  }

  async function handleImportUrls() {
    if (!urlInput.trim()) return;
    const urls = urlInput
      .split("\n")
      .map((u) => u.trim())
      .filter(Boolean);

    setImportingUrls(true);
    try {
      const res = await fetch("/api/dark-clips/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urls }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`${data.count || urls.length} clipe(s) importados e sanitizados!`);
        setUrlInput("");
        fetchInitialData();
      } else {
        toast.error(data.error || "Erro na importação.");
      }
    } catch {
      toast.error("Falha ao comunicar com o servidor.");
    } finally {
      setImportingUrls(false);
    }
  }

  async function handleDirectVideoUpload(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    const fileArray = Array.from(files).filter((f) =>
      f.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|avi)$/i.test(f.name)
    );
    if (fileArray.length === 0) {
      toast.error("Por favor, selecione arquivos de vídeo válidos (.mp4, .mov, .webm, .mkv).");
      return;
    }

    setUploadingDirectVideos(true);
    const toastId = toast.loading(`Enviando e sanitizando ${fileArray.length} vídeo(s)...`);

    try {
      const formData = new FormData();
      fileArray.forEach((f) => formData.append("files", f));

      const res = await fetch("/api/dark-clips/upload", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (data.success && data.clips && data.clips.length > 0) {
        toast.success(
          `${data.clips.length} vídeo(s) importado(s) com sucesso!`,
          { id: toastId }
        );
        setClips((prev) => [...data.clips, ...prev]);
        setSelectedClip(data.clips[0]);
        if (data.clips[0].video_url) {
          setSampleVideoUrl(data.clips[0].video_url);
        }
      } else {
        toast.error(data.error || "Erro ao processar upload do vídeo.", { id: toastId });
      }
    } catch (err: any) {
      console.error("Direct upload error:", err);
      toast.error("Falha no upload do vídeo.", { id: toastId });
    } finally {
      setUploadingDirectVideos(false);
      if (videoFileInputRef.current) {
        videoFileInputRef.current.value = "";
      }
    }
  }

  const handleAvatarFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setProfileHeader((p) => ({ ...p, avatarUrl: result }));
        setWatermark((w) => {
          // Se a marca d'água não tiver imagem customizada ou for a foto antiga, atualiza automaticamente
          if (!w.imageUrl || w.imageUrl === profileHeader.avatarUrl) {
            return { ...w, imageUrl: result };
          }
          return w;
        });
        toast.success("Foto de perfil carregada com sucesso!");
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePasteAvatarFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith("image/"));
        if (imageType) {
          const blob = await item.getType(imageType);
          const reader = new FileReader();
          reader.onload = (event) => {
            const result = event.target?.result as string;
            if (result) {
              setProfileHeader((p) => ({ ...p, avatarUrl: result }));
              setWatermark((w) => {
                if (!w.imageUrl || w.imageUrl === profileHeader.avatarUrl) {
                  return { ...w, imageUrl: result };
                }
                return w;
              });
              toast.success("Imagem colada da área de transferência!");
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      const text = await navigator.clipboard.readText();
      if (text && (text.startsWith("http") || text.startsWith("data:image"))) {
        setProfileHeader((p) => ({ ...p, avatarUrl: text.trim() }));
        setWatermark((w) => {
          if (!w.imageUrl || w.imageUrl === profileHeader.avatarUrl) {
            return { ...w, imageUrl: text.trim() };
          }
          return w;
        });
        toast.success("Imagem colada da área de transferência!");
      } else {
        toast.error("Nenhuma imagem encontrada na área de transferência.");
      }
    } catch {
      toast.error("Permissão de clipboard necessária ou use Ctrl+V.");
    }
  };

  const handleWatermarkFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setWatermark((w) => ({ ...w, imageUrl: result, type: 'image', enabled: true }));
        toast.success("Logo da marca d'água carregado com sucesso!");
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePasteWatermarkFromClipboard = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t) => t.startsWith("image/"));
        if (imageType) {
          const blob = await item.getType(imageType);
          const reader = new FileReader();
          reader.onload = (event) => {
            const result = event.target?.result as string;
            if (result) {
              setWatermark((w) => ({ ...w, imageUrl: result, type: 'image', enabled: true }));
              toast.success("Logo da marca d'água colado com sucesso!");
            }
          };
          reader.readAsDataURL(blob);
          return;
        }
      }
      const text = await navigator.clipboard.readText();
      if (text && (text.startsWith("http") || text.startsWith("data:image"))) {
        setWatermark((w) => ({ ...w, imageUrl: text.trim(), type: 'image', enabled: true }));
        toast.success("URL da logo colada com sucesso!");
      } else {
        toast.error("Nenhuma imagem encontrada na área de transferência.");
      }
    } catch {
      toast.error("Permissão de clipboard necessária ou use Ctrl+V.");
    }
  };

  const [detectingCrop, setDetectingCrop] = useState(false);

  async function handleAutoDetectCrop(targetClip?: DarkClip, silent: boolean = true) {
    const clip = targetClip || selectedClip;
    if (!clip) {
      if (!silent) toast.error("Selecione um clipe para analisar.");
      return;
    }

    setDetectingCrop(true);
    let toastId: string | number | undefined;
    if (!silent) {
      toastId = toast.loading("⚡ Analisando enquadramento com FFmpeg local (Custo R$ 0,00)...");
    }

    try {
      const res = await fetch("/api/dark-clips/detect-crop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clipId: clip.id,
          thumbnailUrl: clip.thumbnail_url,
          videoUrl: clip.video_url,
        }),
      });
      const data = await res.json();
      if (data.success && data.detection) {
        const d = data.detection;
        const calculatedCropTop = typeof d.crop_top === "number" ? d.crop_top : 22;
        const calculatedCropBottom = typeof d.crop_bottom === "number" ? d.crop_bottom : 0;
        
        setVideoPlacement((v) => ({
          ...v,
          cropTop: calculatedCropTop,
          cropBottom: calculatedCropBottom,
          aspectRatio: v.aspectRatio === "stage" ? "stage" : (d.aspect_ratio || "16:9"),
          fitMode: "cover",
          autoCrop: true,
        }));

        setClips((prevClips) =>
          prevClips.map((c) =>
            c.id === clip.id
              ? {
                  ...c,
                  remodel_data: {
                    ...(typeof c.remodel_data === "object" ? c.remodel_data : {}),
                    detected_crop: d,
                  },
                }
              : c
          )
        );

        if (!silent && toastId) {
          toast.success(`⚡ Vídeo isolado com sucesso pelo FFmpeg! Corte superior de ${calculatedCropTop}% aplicado (100% Grátis).`, { id: toastId });
        }
      } else {
        if (!silent && toastId) {
          toast.error("Não foi possível detectar a área do vídeo automaticamente.", { id: toastId });
        }
      }
    } catch {
      if (!silent && toastId) {
        toast.error("Erro ao comunicar com o analisador de vídeo.", { id: toastId });
      }
    } finally {
      setDetectingCrop(false);
    }
  }

  // ── Auto-Crop Automático (Zero Clique) ──
  // Detecta e enquadra o vídeo automaticamente assim que o clipe é selecionado
  useEffect(() => {
    if (!selectedClip) return;

    const remodel = typeof selectedClip.remodel_data === "string"
      ? JSON.parse(selectedClip.remodel_data || "{}")
      : (selectedClip.remodel_data || {});

    if (remodel.detected_crop) {
      const dc = remodel.detected_crop;
      setVideoPlacement((v) => ({
        ...v,
        cropTop: typeof dc.crop_top === "number" ? dc.crop_top : 22,
        cropBottom: typeof dc.crop_bottom === "number" ? dc.crop_bottom : 0,
        aspectRatio: v.aspectRatio === "stage" ? "stage" : (dc.aspect_ratio || "16:9"),
        fitMode: "cover",
        autoCrop: true,
      }));
    } else if (selectedClip.video_url || selectedClip.thumbnail_url) {
      handleAutoDetectCrop(selectedClip, true);
    }
  }, [selectedClip?.id]);

  async function handleRemodelWithAi(targetClip?: DarkClip) {
    const clip = targetClip || selectedClip;
    if (!clip) {
      toast.error("Selecione um clipe na biblioteca para gerar o gancho com IA.");
      return null;
    }
    setRemodelingAi(true);
    try {
      const toastId = toast.loading(`✨ Analisando contexto do vídeo de ${clip.author_handle || 'Criador'} com IA...`);
      const res = await fetch("/api/dark-clips/remodel-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalCaption: clip.original_caption || "",
          authorName: clip.author_name || "",
          authorHandle: clip.author_handle || profileHeader.handle,
          platform: clip.platform || "instagram",
          theme: aiThemePrompt,
        }),
      });
      const result = await res.json();
      toast.dismiss(toastId);
      if (result.success && result.data) {
        const { headline_main, headline_sub, cta_text, post_caption, hashtags } = result.data;
        if (headline_main) setHeadline((h) => ({ ...h, mainText: headline_main, subText: headline_sub || h.subText }));
        if (cta_text && footer.showFooter) setFooter((f) => ({ ...f, text: cta_text }));
        if (post_caption) setPostCaption(post_caption);
        if (hashtags) setPostHashtags(hashtags);
        toast.success(`✨ Gancho viral gerado: "${headline_main}"`);
        return result.data;
      } else {
        toast.error(result.error || "Erro ao gerar com IA.");
        return null;
      }
    } catch {
      toast.error("Erro ao comunicar com a IA.");
      return null;
    } finally {
      setRemodelingAi(false);
    }
  }

  async function handleRender(
    targetClip?: DarkClip,
    scheduleOptions?: {
      targetAccounts?: string[];
      facebookPageId?: string;
      dispatchNow?: boolean;
      scheduledAt?: string;
      postCaption?: string;
      postHashtags?: string[];
      selectedAccountsByPlatform?: Record<string, string>;
    }
  ) {
    const clipToRender = targetClip || selectedClip;
    if (!clipToRender?.video_url) {
      toast.error("Selecione um clipe de vídeo para renderizar.");
      return null;
    }

    if (isRendering || renderingClipIds.includes(clipToRender.id)) {
      toast.warning("Este vídeo já está sendo produzido! Por favor, aguarde a conclusão.");
      return null;
    }

    // Trava imediatamente o clipe e a interface antes de qualquer chamada assíncrona
    setRenderingClipIds((prev) => [...prev, clipToRender.id]);
    setIsRendering(true);
    const renderToastId = toast.loading(`🎬 Produzindo clipe de ${clipToRender.author_handle || 'Criador'}...`);

    try {
      // Ajusta os textos de acordo com os modos definidos no Layout (IA vs Manual)
      let currentHeadline = { ...headline };
      let currentFooter = { ...footer };

      if (headline.mainTextMode === "ai") {
        if (clipToRender.remodel_data?.headline_main) {
          currentHeadline.mainText = clipToRender.remodel_data.headline_main;
        } else {
          toast.loading("✨ Criando gancho viral com IA para este vídeo...", { id: renderToastId });
          const aiData = await handleRemodelWithAi(clipToRender);
          if (aiData?.headline_main) {
            currentHeadline.mainText = aiData.headline_main;
            if (headline.subTextMode === "ai" && aiData.headline_sub) {
              currentHeadline.subText = aiData.headline_sub;
            }
            if (footer.mode === "ai" && aiData.cta_text) {
              currentFooter.text = aiData.cta_text;
            }
          }
        }
      }

      if (headline.subTextMode === "ai" && clipToRender.remodel_data?.headline_sub) {
        currentHeadline.subText = clipToRender.remodel_data.headline_sub;
      }

      if (footer.mode === "ai" && clipToRender.remodel_data?.cta_text) {
        currentFooter.text = clipToRender.remodel_data.cta_text;
      }

      toast.loading(`🎬 Renderizando vídeo 9:16 (1080x1920) no Remotion...`, { id: renderToastId });
      const clipDuration = clipToRender.duration || 30;
      const res = await fetch("/api/dark-clips/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clipId: clipToRender.id,
          title: currentHeadline.mainText || "Dark Clip Meme",
          durationInSeconds: clipDuration,
          targetAccounts: scheduleOptions?.targetAccounts || [],
          facebookPageId: scheduleOptions?.facebookPageId,
          dispatchNow: scheduleOptions?.dispatchNow ?? false,
          scheduledAt: scheduleOptions?.scheduledAt,
          postCaption: scheduleOptions?.postCaption || postCaption,
          postHashtags: scheduleOptions?.postHashtags || postHashtags,
          selectedAccountsByPlatform: scheduleOptions?.selectedAccountsByPlatform || selectedAccountsByPlatform,
          accountMap: scheduleOptions?.selectedAccountsByPlatform || selectedAccountsByPlatform,
          inputProps: {
            videoUrl: clipToRender.video_url,
            durationInSeconds: clipDuration,
            profileHeader,
            headline: currentHeadline,
            videoPlacement: {
              ...videoPlacement,
              autoCrop: true,
            },
            background,
            watermark,
            footer: currentFooter,
            arrows: arrowsList[0] || {},
            arrowsList: arrowsList,
          },
          remodelData: {
            headline_main: currentHeadline.mainText,
            headline_sub: currentHeadline.subText,
            cta_text: currentFooter.text,
            post_caption: scheduleOptions?.postCaption || postCaption,
            hashtags: scheduleOptions?.postHashtags || postHashtags,
            selected_accounts_by_platform: scheduleOptions?.selectedAccountsByPlatform || selectedAccountsByPlatform,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (data.videoUrl && isValidVideoUrl(data.videoUrl)) {
          setRenderedUrl(data.videoUrl);
          toast.success("🎉 Vídeo MP4 1080x1920 renderizado com sucesso!", { id: renderToastId });
        } else {
          toast.success("🎬 Produção enviada para o Remotion! Acompanhe o status no Histórico de Produções abaixo.", { id: renderToastId });
        }
        if (data.post) {
          setScheduledPosts((prev) => [data.post, ...prev.filter((p) => p.id !== data.post.id)]);
        }
        fetchInitialData();
        return data.videoUrl || data.post?.id;
      } else {
        toast.error(data.error || "Erro ao iniciar renderização no Remotion.", { id: renderToastId });
        return null;
      }
    } catch {
      toast.error("Falha ao comunicar com o renderizador Remotion.", { id: renderToastId });
      return null;
    } finally {
      setIsRendering(false);
      setRenderingClipIds((prev) => prev.filter((id) => id !== clipToRender.id));
    }
  }

  async function handleSchedulePost(dispatchNow = false) {
    if (!selectedClip) {
      toast.error("Selecione um clipe.");
      return;
    }

    if (targetAccounts.length === 0) {
      toast.error("Nenhuma rede social de destino selecionada!", {
        description: "Selecione ao menos uma rede social conectada acima (ex: Facebook Reels, YouTube Shorts) para onde enviar o clipe.",
        duration: 6000,
      });
      return;
    }

    const expiredSelected = targetAccounts.filter((plat) => expiredPlatforms[plat]);
    if (expiredSelected.length > 0 && dispatchNow) {
      const platLabelsMap: Record<string, string> = {
        facebook: "Facebook Reels",
        youtube: "YouTube Shorts",
        instagram: "Instagram Reels",
        tiktok: "TikTok",
        pinterest: "Pinterest",
        kwai: "Kwai",
        threads: "Threads",
        telegram: "Telegram",
      };
      const names = expiredSelected.map((p) => platLabelsMap[p] || p).join(", ");
      toast.error(`A conta ${names} está com a sessão expirada! Reconecte em Credenciais antes de publicar.`);
      return;
    }

    setIsPublishingNow(true);
    const toastId = toast.loading(dispatchNow ? "🚀 Preparando vídeo e despachando publicação..." : "📅 Salvando agendamento...");

    try {
      const scheduledDateTime = scheduleDate && scheduleTime ? `${scheduleDate}T${scheduleTime}:00` : new Date().toISOString();

      // Caso 1: O vídeo AINDA NÃO está renderizado
      // Dispara a produção no Remotion já vinculada às redes e agendamento.
      // O backend cria APENAS UM post no banco e despacha automaticamente para as redes sociais assim que o Remotion terminar.
      if (!isValidVideoUrl(renderedUrl)) {
        toast.loading("🎬 Renderizando clipe em 1080x1920 no Remotion antes de publicar...", { id: toastId });
        const renderResult = await handleRender(selectedClip, {
          targetAccounts,
          facebookPageId: selectedFacebookPage,
          dispatchNow,
          scheduledAt: scheduledDateTime,
          postCaption,
          postHashtags,
          selectedAccountsByPlatform,
        });

        if (!renderResult) {
          toast.error("Não foi possível iniciar a produção do vídeo para postagem.", { id: toastId });
          setIsPublishingNow(false);
          return;
        }

        if (dispatchNow) {
          toast.success("🚀 Produção iniciada! O vídeo será postado no Facebook/redes automaticamente assim que o Remotion concluir a produção.", { id: toastId });
        } else {
          toast.success("📅 Produção iniciada! O clipe ficará agendado para postagem após o término do render.", { id: toastId });
        }
        setIsPublishingNow(false);
        return;
      }

      // Caso 2: O vídeo JÁ FOI renderizado (possui renderedUrl válido)
      // Atualiza o registro existente no banco e despacha imediatamente
      const existingPost = scheduledPosts.find((p) => (p.rendered_video_url && p.rendered_video_url === renderedUrl) || p.clip_id === selectedClip.id);
      const res = await fetch("/api/dark-clips/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          postId: existingPost?.id,
          clipId: selectedClip.id,
          title: headline.mainText || "Meme Dark Clips",
          renderedVideoUrl: renderedUrl,
          remodelData: {
            headline_main: headline.mainText,
            headline_sub: headline.subText,
            cta_text: footer.text,
            post_caption: postCaption,
            hashtags: postHashtags,
            selected_accounts_by_platform: selectedAccountsByPlatform,
          },
          scheduledAt: scheduledDateTime,
          targetAccounts,
          facebookPageId: selectedFacebookPage,
          dispatchNow,
          selectedAccountsByPlatform,
          accountMap: selectedAccountsByPlatform,
        }),
      });
      const data = await res.json();
      if (data.success) {
        if (dispatchNow) {
          toast.success("🚀 Publicação enviada com sucesso! Postando no feed em segundo plano.", { id: toastId });
        } else {
          toast.success("📅 Publicação agendada!");
        }
        fetchInitialData();
      } else {
        toast.error(data.error || "Erro ao despachar publicação.", { id: toastId });
      }
    } catch {
      toast.error("Erro ao salvar agendamento.", { id: toastId });
    } finally {
      setIsPublishingNow(false);
    }
  }

  return (
    <div className="min-h-screen bg-background text-foreground pb-20 w-full min-w-0 max-w-full overflow-x-hidden">
      <div className="max-w-[1600px] w-full min-w-0 mx-auto p-3 sm:p-4 md:p-8 space-y-6 overflow-hidden">

        {/* ── Top Header ── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/40 pb-5 min-w-0">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 rounded-2xl bg-gradient-to-tr from-red-600 to-rose-500 flex items-center justify-center shadow-lg shadow-red-500/20 text-white">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-3xl font-black tracking-tight">Dark Clips</h1>
                <Badge variant="outline" className="border-red-500/30 text-red-400 bg-red-500/10 font-bold text-[10px]">
                  REMODELAGEM VIRAL 9:16
                </Badge>
                <Badge variant="outline" className="border-emerald-500/30 text-emerald-400 bg-emerald-500/10 font-bold text-[10px] flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3" /> ANTI-SHADOWBAN
                </Badge>
              </div>
              <p className="text-muted-foreground text-xs mt-0.5">
                Minerador em massa com extensão V3, estúdio de modelagem visual, inteligência artificial GPT-4o e postagem automática.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto">
            <a href="/api/extension/download?v=1.3.38" download="dark-clips-extension-v1.3.38.zip" className="flex-1 sm:flex-initial">
              <Button
                variant="outline"
                size="sm"
                className="w-full sm:w-auto border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs gap-1.5 h-9 font-bold justify-center"
              >
                <Download className="h-3.5 w-3.5" />
                Baixar Extensão (.ZIP)
              </Button>
            </a>
            
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleQuickSavePreset()}
              disabled={savingPreset}
              className="border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 text-xs gap-1.5 h-9 font-bold flex-1 sm:flex-initial justify-center"
            >
              {savingPreset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              Salvar Layout 💾
            </Button>

            <Button
              size="sm"
              onClick={() => handleRender()}
              disabled={isRendering || !selectedClip}
              className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs gap-1.5 h-9 shadow-md shadow-red-600/20 w-full sm:w-auto justify-center"
            >
              {isRendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
              {isRendering ? "Renderizando MP4..." : "Renderizar Vídeo"}
            </Button>
          </div>

        </div>

        {/* ── Main Tab Navigation: Layouts vs Criação vs Clipper Piloto v4 ── */}
        <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="space-y-6 min-w-0 max-w-full">
          <TabsList className="bg-secondary/20 p-1 border border-border/50 rounded-xl grid grid-cols-3 w-full max-w-2xl min-h-10">
            <TabsTrigger value="modeler" className="gap-1.5 sm:gap-2 text-[11px] sm:text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground font-bold truncate">
              <Sliders className="h-3.5 w-3.5" />
              🎨 Layout & Templates 9:16
            </TabsTrigger>
            <TabsTrigger value="creation" className="gap-1.5 sm:gap-2 text-[11px] sm:text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground font-bold truncate">
              <Video className="h-3.5 w-3.5" />
              🎬 Criação & Clipes ({clips.length})
            </TabsTrigger>
            <TabsTrigger value="clipper" className="gap-1.5 sm:gap-2 text-[11px] sm:text-xs data-[state=active]:bg-amber-500 data-[state=active]:text-black font-bold truncate">
              <Zap className="h-3.5 w-3.5" />
              ⚡ Clipper Piloto v4
            </TabsTrigger>
          </TabsList>

          {/* ══════════════════════════════════════════════════════════
              ABA 1: MODELADOR VISUAL DE LAYOUT & TEMPLATES 9:16
          ══════════════════════════════════════════════════════════ */}
          <TabsContent value="modeler" className="space-y-6 min-w-0 max-w-full">
            
            {/* Top Toolbar: Layout Selector & Quick Management */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-card border border-border/60 shadow-sm">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-primary" />
                  <span className="text-xs font-bold text-foreground">Modelo de Layout Ativo:</span>
                </div>
                
                <div className="w-full sm:w-[240px] md:w-[260px] min-w-0">
                  <Select
                    value={activePreset?.id || ""}
                    onValueChange={(val) => {
                      const found = presets.find((p) => p.id === val);
                      if (found) loadPresetIntoModeler(found);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs font-semibold">
                      <SelectValue placeholder="Selecione um layout..." />
                    </SelectTrigger>
                    <SelectContent>
                      {presets.map((p) => (
                        <SelectItem key={p.id} value={p.id} className="text-xs">
                          {p.name} {p.is_default ? "🌟 (Padrão)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {isEditingLayout ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditingLayout(false)}
                    className="h-8 text-xs font-semibold gap-1 text-zinc-300 hover:text-white"
                  >
                    <Eye className="h-3.5 w-3.5" /> Visualizar Resumo
                  </Button>
                ) : (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={() => setIsEditingLayout(true)}
                    className="h-8 text-xs font-bold gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                  >
                    <Settings className="h-3.5 w-3.5" /> Editar Layout
                  </Button>
                )}

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setLayoutNameInput(`Novo Layout ${presets.length + 1}`);
                    setIsDefaultLayoutInput(false);
                    setIsSaveLayoutDialogOpen(true);
                    setIsEditingLayout(true);
                  }}
                  className="h-8 text-xs font-semibold gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> Novo Layout
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => handleQuickSavePreset()}
                  disabled={savingPreset}
                  className="h-8 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  {savingPreset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Salvar Layout 💾
                </Button>
                
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setLayoutNameInput(activePreset?.name ? `${activePreset.name} (Cópia)` : "Meu Layout 9:16");
                    setIsDefaultLayoutInput(false);
                    setIsSaveLayoutDialogOpen(true);
                  }}
                  className="h-8 text-xs font-semibold gap-1"
                >
                  <Copy className="h-3.5 w-3.5" /> Salvar Como...
                </Button>

                {activePreset && !activePreset.is_default && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDeletePreset(activePreset.id)}
                    className="h-8 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/20"
                    title="Excluir este preset"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {!isEditingLayout && presets.length > 0 ? (
              <div className="w-full space-y-4">
                {/* Header bar for layouts */}
                <div className="p-4 rounded-xl bg-card border border-border/70 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-black tracking-tight flex items-center gap-2">
                      <Layers className="h-4 w-4 text-primary" /> Seus Modelos de Layout ({presets.length})
                    </h2>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Clique em um modelo para carregar ou abrir para editar. O Canvas 9:16 será aberto dentro do modo de edição do layout.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <Button
                      size="sm"
                      onClick={() => {
                        setLayoutNameInput(`Novo Layout ${presets.length + 1}`);
                        setIsDefaultLayoutInput(false);
                        setIsSaveLayoutDialogOpen(true);
                        setIsEditingLayout(true);
                      }}
                      className="text-xs font-bold gap-1.5 h-8 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex-1 sm:flex-none"
                    >
                      <Plus className="h-3.5 w-3.5" /> Novo Layout
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleProceedToCreation()}
                      className="text-xs font-bold gap-1.5 h-8 border-primary/30 text-primary hover:bg-primary/10 flex-1 sm:flex-none"
                    >
                      <Video className="h-3.5 w-3.5" /> Ir para Criação 🎬
                    </Button>
                  </div>
                </div>

                {/* Full-Width Grid of Layout Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                      {presets.map((p) => {
                        const isSelected = activePreset?.id === p.id;
                        const cleanHandle = (p.profile_header?.handle || "@darkclips").replace(/^@+/, "@");
                        const primaryColor = p.headline_style?.primary_color || "#FACC15";

                        return (
                          <div
                            key={p.id}
                            onClick={() => loadPresetIntoModeler(p)}
                            className={`p-4 rounded-xl border cursor-pointer transition-all duration-200 relative flex flex-col justify-between ${
                              isSelected
                                ? "border-primary bg-primary/5 shadow-md shadow-primary/10 ring-2 ring-primary"
                                : "border-border/70 bg-card hover:border-border hover:bg-secondary/20"
                            }`}
                          >
                            <div>
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-sm text-foreground truncate max-w-[150px]">{p.name}</span>
                                  {p.is_default && (
                                    <Badge variant="outline" className="text-[9px] border-amber-500/40 text-amber-400 bg-amber-500/10 py-0 font-bold">
                                      🌟 Padrão
                                    </Badge>
                                  )}
                                </div>
                                {isSelected ? (
                                  <Badge className="text-[9px] py-0 bg-primary text-primary-foreground font-bold">
                                    ✓ Ativo
                                  </Badge>
                                ) : (
                                  <span className="text-[10px] text-muted-foreground">Clique p/ carregar</span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
                                <span className="text-primary font-medium">{cleanHandle}</span>
                                <span>•</span>
                                <div className="flex items-center gap-1">
                                  <span className="w-2.5 h-2.5 rounded-full border border-white/20" style={{ backgroundColor: primaryColor }} />
                                  <span className="font-mono text-[11px]">{primaryColor}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2.5 border-t border-border/40 gap-2">
                              <Button
                                size="sm"
                                variant="default"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  loadPresetIntoModeler(p);
                                  setIsEditingLayout(true);
                                }}
                                className="text-xs h-7 px-3 font-bold gap-1 bg-secondary hover:bg-secondary/80 text-foreground border border-border/60"
                              >
                                <Settings className="h-3 w-3 text-primary" /> Abrir / Editar Layout
                              </Button>

                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLayoutNameInput(`${p.name} (Cópia)`);
                                    setIsDefaultLayoutInput(false);
                                    setIsSaveLayoutDialogOpen(true);
                                  }}
                                  className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                  title="Duplicar este layout"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </Button>
                                {!p.is_default && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeletePreset(p.id);
                                    }}
                                    className="h-7 w-7 p-0 text-red-400 hover:text-red-300 hover:bg-red-950/20"
                                    title="Excluir este layout"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start min-w-0 max-w-full">
                    {/* Left Column: Granular Controls (7 cols) */}
                    <div className="lg:col-span-7 space-y-6 min-w-0 max-w-full">
                      {/* Edit Mode Top Banner */}
                      <div className="p-3.5 rounded-xl border border-primary/40 bg-primary/10 flex flex-wrap items-center justify-between gap-2 shadow-sm">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-primary text-primary-foreground font-bold text-[10px]">
                            🛠️ MODO DE EDIÇÃO
                          </Badge>
                          <span className="text-xs font-bold text-foreground">
                            Personalizando: {activePreset?.name || "Novo Layout"}
                          </span>
                        </div>
                      <div className="flex items-center gap-2">
                        {presets.length > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setIsEditingLayout(false)}
                            className="h-7 text-xs font-semibold"
                          >
                            ✓ Concluir Edição
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => handleQuickSavePreset()}
                          disabled={savingPreset}
                          className="h-7 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
                        >
                          {savingPreset ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                          Salvar 💾
                        </Button>
                      </div>
                    </div>

                    {/* 1. Cabeçalho do Perfil */}
                    <Card
                  id="card-header"
                  className={`transition-all duration-300 ${
                    highlightedCard === "card-header" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <Users className="h-4 w-4 text-primary" /> Cabeçalho do Perfil (Autor / Sua Página)
                      </CardTitle>
                      <CardDescription className="text-xs">Personalize a foto, arroba, escala, alinhamento e selo verificado.</CardDescription>
                    </div>
                    <Switch
                      checked={profileHeader.showHeader}
                      onCheckedChange={(v) => setProfileHeader((p) => ({ ...p, showHeader: v }))}
                    />
                  </CardHeader>
                  {profileHeader.showHeader && (
                    <CardContent className="p-4 pt-0 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs font-semibold">Nome de Exibição</Label>
                          <Input
                            value={profileHeader.name}
                            onChange={(e) => setProfileHeader((p) => ({ ...p, name: e.target.value }))}
                            className="h-8 text-xs mt-1"
                          />
                        </div>
                        <div>
                          <Label className="text-xs font-semibold">@Usuário</Label>
                          <Input
                            value={profileHeader.handle}
                            onChange={(e) => setProfileHeader((p) => ({ ...p, handle: e.target.value }))}
                            className="h-8 text-xs mt-1 font-mono"
                          />
                        </div>
                      </div>

                      {/* Foto de Perfil: Envio, Colar, URL */}
                      <div className="p-3 rounded-xl bg-secondary/20 border border-border/60 space-y-3">
                        <Label className="text-xs font-semibold flex items-center justify-between">
                          <span>Foto de Perfil</span>
                          <span className="text-[10px] text-muted-foreground">Enviar ou Colar (Ctrl+V)</span>
                        </Label>
                        
                        <div className="flex items-center gap-3">
                          {/* Circular Avatar Preview */}
                          <div 
                            onClick={() => avatarFileInputRef.current?.click()}
                            className="relative group cursor-pointer w-12 h-12 rounded-full overflow-hidden border-2 border-primary/40 bg-zinc-900 shrink-0 shadow-md"
                            title="Clique para enviar foto de perfil"
                          >
                            <img 
                              src={profileHeader.avatarUrl || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80"} 
                              alt="Avatar" 
                              className="w-full h-full object-cover group-hover:opacity-75 transition-opacity" 
                            />
                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                              <Upload className="h-4 w-4 text-white" />
                            </div>
                          </div>

                          {/* Quick Action Buttons */}
                          <div className="flex flex-wrap gap-2">
                            <input 
                              type="file" 
                              ref={avatarFileInputRef} 
                              onChange={handleAvatarFileUpload} 
                              accept="image/*" 
                              className="hidden" 
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => avatarFileInputRef.current?.click()}
                              className="h-8 text-xs gap-1.5"
                            >
                              <Upload className="h-3.5 w-3.5 text-primary" /> Carregar Foto
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={handlePasteAvatarFromClipboard}
                              className="h-8 text-xs gap-1.5"
                            >
                              <Copy className="h-3.5 w-3.5 text-emerald-400" /> Colar Imagem
                            </Button>
                          </div>
                        </div>
                      </div>

                      {/* Sliders de Escala, Foto e Fonte com Inputs Numéricos Livres */}
                      <div className="p-3 rounded-xl bg-secondary/10 border border-border/40 space-y-3.5">
                        {/* Escala Geral */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1.5">
                              <Maximize2 className="h-3.5 w-3.5 text-primary" /> Escala Geral do Cabeçalho
                            </span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={profileHeader.scale || 100}
                                onChange={(e) => setProfileHeader((p) => ({ ...p, scale: e.target.value === "" ? 0 : Number(e.target.value) }))}
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-primary font-bold">%</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(250, Math.max(20, profileHeader.scale || 100))]}
                            min={20}
                            max={250}
                            step={1}
                            onValueChange={([scale]) => setProfileHeader((p) => ({ ...p, scale }))}
                          />
                        </div>

                        {/* Tamanho da Foto de Perfil */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1.5">
                              <ImageIcon className="h-3.5 w-3.5 text-emerald-400" /> Tamanho do Avatar
                            </span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={profileHeader.avatarSize || 76}
                                onChange={(e) => setProfileHeader((p) => ({ ...p, avatarSize: e.target.value === "" ? 0 : Number(e.target.value) }))}
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-emerald-400 font-bold">px</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(200, Math.max(20, profileHeader.avatarSize || 76))]}
                            min={20}
                            max={200}
                            step={2}
                            onValueChange={([avatarSize]) => setProfileHeader((p) => ({ ...p, avatarSize }))}
                          />
                        </div>

                        {/* Tamanho da Fonte do Nome/@ */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1.5">
                              <Type className="h-3.5 w-3.5 text-yellow-400" /> Tamanho da Tipografia
                            </span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={profileHeader.fontSize || 32}
                                onChange={(e) => setProfileHeader((p) => ({ ...p, fontSize: e.target.value === "" ? 0 : Number(e.target.value) }))}
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-yellow-400 font-bold">px</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(100, Math.max(10, profileHeader.fontSize || 32))]}
                            min={10}
                            max={100}
                            step={1}
                            onValueChange={([fontSize]) => setProfileHeader((p) => ({ ...p, fontSize }))}
                          />
                        </div>
                      </div>

                      {/* Selo & Alinhamento */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs font-semibold">Selo Verificado</Label>
                          <div className="flex gap-2 mt-1">
                            {(["none", "blue"] as const).map((type) => (
                              <Button
                                key={type}
                                type="button"
                                size="sm"
                                variant={profileHeader.badgeType === type ? "default" : "outline"}
                                onClick={() => setProfileHeader((p) => ({ ...p, badgeType: type }))}
                                className="flex-1 text-xs h-8"
                              >
                                {type === "none" ? "Nenhum" : "Azul ✓"}
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <Label className="text-xs font-semibold">Alinhamento do Cabeçalho</Label>
                          <div className="flex gap-2 mt-1">
                            {(["left", "center", "right"] as const).map((align) => (
                              <Button
                                key={align}
                                type="button"
                                size="sm"
                                variant={profileHeader.textAlign === align ? "default" : "outline"}
                                onClick={() => setProfileHeader((p) => ({ ...p, textAlign: align }))}
                                className="flex-1 text-xs h-8 capitalize"
                              >
                                {align === "left" ? "Esquerda" : align === "center" ? "Centro" : "Direita"}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Espaçamento Superior (Padding) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">Posição Vertical do Topo (Padding)</span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={profileHeader.paddingTop}
                              onChange={(e) => setProfileHeader((p) => ({ ...p, paddingTop: e.target.value === "" ? 0 : Number(e.target.value) }))}
                              className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[11px] font-mono text-primary font-bold">px</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(400, Math.max(0, profileHeader.paddingTop))]}
                          min={0}
                          max={400}
                          step={2}
                          onValueChange={([paddingTop]) => setProfileHeader((p) => ({ ...p, paddingTop }))}
                        />
                      </div>
                    </CardContent>
                  )}
                </Card>

                {/* 2. Título & Gancho Viral */}
                <Card
                  id="card-headline"
                  className={`transition-all duration-300 ${
                    highlightedCard === "card-headline" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <Type className="h-4 w-4 text-primary" /> Títulos, Textos & Gancho Viral
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Fontes, tamanhos em pixels e alinhamentos 100% independentes para Texto Primário e Secundário.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-0 space-y-4">
                    
                    {/* ── 1. BLOCO TEXTO PRIMÁRIO (DESTAQUE) ── */}
                    <div className="p-3.5 rounded-xl bg-yellow-500/5 border border-yellow-500/20 space-y-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold text-yellow-400 flex items-center gap-1.5">
                          <span>Texto Primário (Destaque Principal)</span>
                        </Label>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-muted-foreground">Exibir</span>
                          <Switch
                            checked={headline.showMainText}
                            onCheckedChange={(v) => setHeadline((h) => ({ ...h, showMainText: v }))}
                          />
                        </div>
                      </div>
                      {headline.showMainText && (
                        <>
                          {/* Toggle Modo IA vs Manual e Quantidade de Palavras */}
                          <div className="p-2.5 rounded-lg bg-background/60 border border-border/50 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-foreground">Modo de Preenchimento:</span>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={(headline.mainTextMode || "ai") === "ai" ? "default" : "outline"}
                                  onClick={() => setHeadline((h) => ({ ...h, mainTextMode: "ai" }))}
                                  className="h-6 text-[10px] px-2 font-bold gap-1"
                                >
                                  🤖 Automático (IA)
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={headline.mainTextMode === "manual" ? "default" : "outline"}
                                  onClick={() => setHeadline((h) => ({ ...h, mainTextMode: "manual" }))}
                                  className="h-6 text-[10px] px-2 font-bold gap-1"
                                >
                                  ✍️ Manual / Fixo
                                </Button>
                              </div>
                            </div>

                            {/* Quantidade de Palavras */}
                            <div className="flex items-center justify-between pt-1 border-t border-border/30 text-xs">
                              <span className="text-[11px] text-muted-foreground">
                                {(headline.mainTextMode || "ai") === "ai" ? "Limite de Palavras da IA:" : "Palavras recomendadas:"}
                              </span>
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min={2}
                                  max={25}
                                  value={headline.mainTextMaxWords ?? 8}
                                  onChange={(e) =>
                                    setHeadline((h) => ({
                                      ...h,
                                      mainTextMaxWords: e.target.value === "" ? 8 : Number(e.target.value),
                                    }))
                                  }
                                  className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                />
                                <span className="text-[10px] text-muted-foreground font-semibold">palavras</span>
                              </div>
                            </div>
                          </div>

                          {/* Se for Manual, mostra o campo de texto; se for IA mostra preview ou exemplo */}
                          {headline.mainTextMode === "manual" ? (
                            <div>
                              <Label className="text-[11px] font-semibold text-muted-foreground">Texto Fixo Primário</Label>
                              <Textarea
                                value={headline.mainText}
                                onChange={(e) => setHeadline((h) => ({ ...h, mainText: e.target.value }))}
                                placeholder="Digite o texto primário fixo para todos os clipes..."
                                rows={2}
                                className="text-xs font-bold resize-none bg-background/80 mt-1"
                              />
                            </div>
                          ) : (
                            <div className="p-2 rounded-lg bg-yellow-500/10 border border-yellow-500/20 text-[11px] text-yellow-300 leading-tight">
                              ✨ <strong>Modo IA Ativo:</strong> O gancho de abertura será gerado automaticamente a partir do contexto de cada vídeo minerado (máx. {headline.mainTextMaxWords || 8} palavras).
                            </div>
                          )}

                          {/* Seletor de Fonte do Texto Primário */}
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-semibold text-foreground flex items-center justify-between">
                              <span>Família da Fonte (Primário)</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {headline.mainTextFontFamily?.split(",")[0] || "Montserrat"}
                              </span>
                            </Label>
                            <Select
                              value={headline.mainTextFontFamily || "Montserrat, Inter, sans-serif"}
                              onValueChange={(val) => setHeadline((h) => ({ ...h, mainTextFontFamily: val }))}
                            >
                              <SelectTrigger className="h-8 text-xs bg-background/90 border-border/80">
                                <SelectValue placeholder="Selecione a fonte do texto primário" />
                              </SelectTrigger>
                              <SelectContent className="max-h-64">
                                {FONT_OPTIONS.map((font) => (
                                  <SelectItem key={font.id} value={font.id} className="text-xs py-1.5 cursor-pointer">
                                    <div className="flex items-center justify-between w-full gap-3 font-sans">
                                      <span className="font-medium text-foreground">{font.label}</span>
                                      <span style={{ fontFamily: font.id }} className="text-[11px] px-1.5 py-0.5 rounded bg-secondary text-primary border border-border/50 shrink-0 font-normal">
                                        Aa Clipes
                                      </span>
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          {/* Tamanho da Fonte Primária (px) e Posição Y (%) */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {/* Tamanho da Fonte Primária */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-yellow-400">Tamanho da Fonte</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={headline.mainTextFontSize ?? headline.fontSize ?? 42}
                                    onChange={(e) =>
                                      setHeadline((h) => ({
                                        ...h,
                                        mainTextFontSize: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[10px] font-mono text-yellow-400 font-bold">px</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(150, Math.max(12, headline.mainTextFontSize ?? headline.fontSize ?? 42))]}
                                min={12}
                                max={150}
                                step={1}
                                onValueChange={([mainTextFontSize]) => setHeadline((h) => ({ ...h, mainTextFontSize }))}
                              />
                            </div>

                            {/* Posição Vertical (Y) */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold">Posição Vertical (Y)</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={headline.mainTextYOffset}
                                    onChange={(e) =>
                                      setHeadline((h) => ({
                                        ...h,
                                        mainTextYOffset: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[10px] font-mono text-primary font-bold">%</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(100, Math.max(0, headline.mainTextYOffset))]}
                                min={0}
                                max={100}
                                step={1}
                                onValueChange={([mainTextYOffset]) => setHeadline((h) => ({ ...h, mainTextYOffset }))}
                              />
                            </div>
                          </div>

                          {/* Alinhamento e Maiúsculas do Primário */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 items-center">
                            <div>
                              <Label className="text-[11px] font-semibold">Alinhamento</Label>
                              <div className="flex gap-1.5 mt-1">
                                {(["left", "center", "right"] as const).map((align) => (
                                  <Button
                                    key={align}
                                    type="button"
                                    size="sm"
                                    variant={headline.mainTextAlign === align ? "default" : "outline"}
                                    onClick={() => setHeadline((h) => ({ ...h, mainTextAlign: align }))}
                                    className="flex-1 text-[11px] h-7"
                                  >
                                    {align === "left" ? "Esq" : align === "center" ? "Centro" : "Dir"}
                                  </Button>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pt-4 sm:pt-4">
                              <Switch
                                checked={headline.mainTextUppercase}
                                onCheckedChange={(v) => setHeadline((h) => ({ ...h, mainTextUppercase: v }))}
                              />
                              <Label className="text-xs font-medium">Primário em Maiúsculas</Label>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* ── 2. BLOCO TEXTO SECUNDÁRIO (CONTEXTO / PUNCHLINE) ── */}
                    <div className="p-3.5 rounded-xl bg-cyan-500/5 border border-cyan-500/20 space-y-3">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                          <span>Texto Secundário (Contexto / Punchline)</span>
                        </Label>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] text-muted-foreground">Exibir</span>
                          <Switch
                            checked={headline.showSubText}
                            onCheckedChange={(v) => setHeadline((h) => ({ ...h, showSubText: v }))}
                          />
                        </div>
                      </div>
                      {headline.showSubText && (
                        <>
                          {/* Toggle Modo IA vs Manual e Quantidade de Palavras */}
                          <div className="p-2.5 rounded-lg bg-background/60 border border-border/50 space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-foreground">Modo de Preenchimento:</span>
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={(headline.subTextMode || "ai") === "ai" ? "default" : "outline"}
                                  onClick={() => setHeadline((h) => ({ ...h, subTextMode: "ai" }))}
                                  className="h-6 text-[10px] px-2 font-bold gap-1"
                                >
                                  🤖 Automático (IA)
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={headline.subTextMode === "manual" ? "default" : "outline"}
                                  onClick={() => setHeadline((h) => ({ ...h, subTextMode: "manual" }))}
                                  className="h-6 text-[10px] px-2 font-bold gap-1"
                                >
                                  ✍️ Manual / Fixo
                                </Button>
                              </div>
                            </div>

                            {/* Quantidade de Palavras */}
                            <div className="flex items-center justify-between pt-1 border-t border-border/30 text-xs">
                              <span className="text-[11px] text-muted-foreground">
                                {(headline.subTextMode || "ai") === "ai" ? "Limite de Palavras da IA:" : "Palavras recomendadas:"}
                              </span>
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min={2}
                                  max={20}
                                  value={headline.subTextMaxWords ?? 6}
                                  onChange={(e) =>
                                    setHeadline((h) => ({
                                      ...h,
                                      subTextMaxWords: e.target.value === "" ? 6 : Number(e.target.value),
                                    }))
                                  }
                                  className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                />
                                <span className="text-[10px] text-muted-foreground font-semibold">palavras</span>
                              </div>
                            </div>
                          </div>

                          {/* Se for Manual, mostra o campo de texto; se for IA mostra aviso */}
                          {headline.subTextMode === "manual" ? (
                            <div>
                              <Label className="text-[11px] font-semibold text-muted-foreground">Texto Fixo Secundário</Label>
                              <Textarea
                                value={headline.subText}
                                onChange={(e) => setHeadline((h) => ({ ...h, subText: e.target.value }))}
                                placeholder="Digite a reação ou contexto fixo..."
                                rows={2}
                                className="text-xs resize-none bg-background/80 mt-1"
                              />
                            </div>
                          ) : (
                            <div className="p-2 rounded-lg bg-cyan-500/10 border border-cyan-500/20 text-[11px] text-cyan-300 leading-tight">
                              ✨ <strong>Modo IA Ativo:</strong> A reação/punchline será gerada automaticamente a partir da cena de cada vídeo (máx. {headline.subTextMaxWords || 6} palavras).
                            </div>
                          )}

                          {/* Seletor de Fonte do Texto Secundário Independente */}
                          <div className="space-y-1.5">
                            <Label className="text-[11px] font-semibold text-foreground flex items-center justify-between">
                              <span>Família da Fonte (Secundário)</span>
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {headline.subTextFontFamily?.split(",")[0] || "Inter"}
                              </span>
                            </Label>
                            <Select
                              value={headline.subTextFontFamily || "Inter, sans-serif"}
                              onValueChange={(val) => setHeadline((h) => ({ ...h, subTextFontFamily: val }))}
                            >
                              <SelectTrigger className="h-8 text-xs bg-background/90 border-border/80">
                                <SelectValue placeholder="Selecione a fonte do texto secundário" />
                              </SelectTrigger>
                              <SelectContent className="max-h-64">
                                {FONT_OPTIONS.map((font) => (
                                  <SelectItem key={font.id} value={font.id} className="text-xs py-1.5 cursor-pointer">
                                    <div className="flex items-center justify-between w-full gap-3 font-sans">
                                      <span className="font-medium text-foreground">{font.label}</span>
                                      <span style={{ fontFamily: font.id }} className="text-[11px] px-1.5 py-0.5 rounded bg-secondary text-primary border border-border/50 shrink-0 font-normal">
                                        Aa Clipes
                                      </span>
                                    </div>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          {/* Tamanho da Fonte Secundária (px) e Posição Y (%) */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            {/* Tamanho da Fonte Secundária */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-cyan-400">Tamanho da Fonte</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={headline.subTextFontSize ?? Math.round((headline.fontSize || 40) * 0.85)}
                                    onChange={(e) =>
                                      setHeadline((h) => ({
                                        ...h,
                                        subTextFontSize: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[10px] font-mono text-cyan-400 font-bold">px</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(150, Math.max(12, headline.subTextFontSize ?? Math.round((headline.fontSize || 40) * 0.85)))]}
                                min={12}
                                max={150}
                                step={1}
                                onValueChange={([subTextFontSize]) => setHeadline((h) => ({ ...h, subTextFontSize }))}
                              />
                            </div>

                            {/* Posição Vertical (Y) */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold">Posição Vertical (Y)</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={headline.subTextYOffset}
                                    onChange={(e) =>
                                      setHeadline((h) => ({
                                        ...h,
                                        subTextYOffset: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[10px] font-mono text-primary font-bold">%</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(100, Math.max(0, headline.subTextYOffset))]}
                                min={0}
                                max={100}
                                step={1}
                                onValueChange={([subTextYOffset]) => setHeadline((h) => ({ ...h, subTextYOffset }))}
                              />
                            </div>
                          </div>

                          {/* Alinhamento e Maiúsculas do Secundário */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 items-center">
                            <div>
                              <Label className="text-[11px] font-semibold">Alinhamento</Label>
                              <div className="flex gap-1.5 mt-1">
                                {(["left", "center", "right"] as const).map((align) => (
                                  <Button
                                    key={align}
                                    type="button"
                                    size="sm"
                                    variant={headline.subTextAlign === align ? "default" : "outline"}
                                    onClick={() => setHeadline((h) => ({ ...h, subTextAlign: align }))}
                                    className="flex-1 text-[11px] h-7"
                                  >
                                    {align === "left" ? "Esq" : align === "center" ? "Centro" : "Dir"}
                                  </Button>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pt-4 sm:pt-4">
                              <Switch
                                checked={headline.subTextUppercase}
                                onCheckedChange={(v) => setHeadline((h) => ({ ...h, subTextUppercase: v }))}
                              />
                              <Label className="text-xs font-medium">Secundário em Maiúsculas</Label>
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    {/* ── 3. CORES E EFEITOS GERAIS ── */}
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs font-semibold">Cor Primária (Destaque)</Label>
                          <div className="flex items-center gap-2 mt-1">
                            <input
                              type="color"
                              value={headline.primaryColor}
                              onChange={(e) => setHeadline((h) => ({ ...h, primaryColor: e.target.value }))}
                              className="h-8 w-10 rounded border border-border bg-transparent cursor-pointer"
                            />
                            <Input
                              value={headline.primaryColor}
                              onChange={(e) => setHeadline((h) => ({ ...h, primaryColor: e.target.value }))}
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div>
                          <Label className="text-xs font-semibold">Cor Secundária (Texto)</Label>
                          <div className="flex items-center gap-2 mt-1">
                            <input
                              type="color"
                              value={headline.secondaryColor}
                              onChange={(e) => setHeadline((h) => ({ ...h, secondaryColor: e.target.value }))}
                              className="h-8 w-10 rounded border border-border bg-transparent cursor-pointer"
                            />
                            <Input
                              value={headline.secondaryColor}
                              onChange={(e) => setHeadline((h) => ({ ...h, secondaryColor: e.target.value }))}
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Sombra 3D */}
                      <div className="flex items-center gap-2 pt-1">
                        <Switch
                          checked={headline.textShadow}
                          onCheckedChange={(v) => setHeadline((h) => ({ ...h, textShadow: v }))}
                        />
                        <Label className="text-xs font-medium">Sombra 3D e Alto Contraste</Label>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 3. Enquadramento do Vídeo & Fundo */}
                <Card
                  id="card-video"
                  className={`transition-all duration-300 ${
                    highlightedCard === "card-video" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <Maximize2 className="h-4 w-4 text-primary" /> Enquadramento do Vídeo & Fundo 9:16
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Posicionamento vertical, escala, cantos arredondados e efeito de fundo do reel/short.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-0 space-y-4">
                    {/* ── 1. SELETOR DE VÍDEO DE EXEMPLO PARA TESTE DO ENQUADRAMENTO ── */}
                    <div className="p-3.5 rounded-xl bg-secondary/20 border border-border/60 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <Film className="h-3.5 w-3.5 text-primary" /> Vídeo de Exemplo (Teste de Layout)
                        </Label>
                        <span className="text-[10px] text-muted-foreground">Troque para testar enquadramentos</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {[
                          { url: "/sample-oceans.mp4", label: "🌊 Oceano" },
                          { url: "/sample-viral-clip.mp4", label: "🎬 Clipes" },
                          { url: "/sample-nature.mp4", label: "🌿 Natureza" },
                        ].map((s) => (
                          <Button
                            key={s.url}
                            type="button"
                            size="sm"
                            variant={sampleVideoUrl === s.url ? "default" : "outline"}
                            onClick={() => setSampleVideoUrl(s.url)}
                            className="text-xs h-8 font-bold"
                          >
                            {s.label}
                          </Button>
                        ))}
                        <Button
                          type="button"
                          size="sm"
                          variant={!["/sample-oceans.mp4", "/sample-viral-clip.mp4", "/sample-nature.mp4"].includes(sampleVideoUrl) ? "default" : "outline"}
                          onClick={() => videoFileInputRef.current?.click()}
                          className="text-xs h-8 font-bold gap-1"
                          title="Fazer upload de vídeo do computador para testar no canvas"
                        >
                          <Upload className="h-3 w-3" /> {uploadingDirectVideos ? "Enviando..." : "Meu Vídeo"}
                        </Button>
                      </div>
                    </div>

                    {/* ── 2. SIMULAÇÃO DE INTERFACE DA REDE SOCIAL (OVERLAY 9:16) ── */}
                    <div className="p-3.5 rounded-xl bg-secondary/20 border border-border/60 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <Smartphone className="h-3.5 w-3.5 text-primary" /> Simulação de Interface (Overlay)
                        </Label>
                        <span className="text-[10px] font-mono text-primary font-bold">
                          {previewMode === "clean" ? "Limpo" : previewMode.toUpperCase()}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={previewMode === "clean" ? "default" : "outline"}
                          onClick={() => setPreviewMode("clean")}
                          className="text-xs h-8 font-bold"
                        >
                          📱 Limpo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={previewMode === "tiktok" ? "default" : "outline"}
                          onClick={() => setPreviewMode("tiktok")}
                          className={`text-xs h-8 font-bold ${
                            previewMode === "tiktok" ? "bg-black text-white ring-1 ring-white/30" : ""
                          }`}
                        >
                          <span className="text-[#25F4EE]">Tik</span><span className="text-[#FE2C55]">Tok</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={previewMode === "reels" ? "default" : "outline"}
                          onClick={() => setPreviewMode("reels")}
                          className={`text-xs h-8 font-bold ${
                            previewMode === "reels"
                              ? "bg-gradient-to-r from-[#833AB4] via-[#FD1D1D] to-[#F77737] text-white"
                              : ""
                          }`}
                        >
                          📸 Reels
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={previewMode === "shorts" ? "default" : "outline"}
                          onClick={() => setPreviewMode("shorts")}
                          className={`text-xs h-8 font-bold ${
                            previewMode === "shorts" ? "bg-red-600 text-white" : ""
                          }`}
                        >
                          ▶️ Shorts
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-tight">
                        Simule como seu clipe ficará por trás dos botões de like, comentários e barra lateral de cada rede social.
                      </p>
                    </div>

                    {/* Modo de Enquadramento (Fit Mode) */}
                    <div className="space-y-1.5 pt-1 border-t border-border/40">
                      <Label className="text-xs font-semibold">Modo de Enquadramento</Label>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={(videoPlacement.fitMode || "cover") === "cover" ? "default" : "outline"}
                          onClick={() => setVideoPlacement((v) => ({ ...v, fitMode: "cover" }))}
                          className="text-xs h-8 font-semibold"
                        >
                          🖼️ Preencher Moldura (Cover)
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={videoPlacement.fitMode === "contain" ? "default" : "outline"}
                          onClick={() => setVideoPlacement((v) => ({ ...v, fitMode: "contain" }))}
                          className="text-xs h-8 font-semibold"
                        >
                          📐 Vídeo Inteiro (Contain)
                        </Button>
                      </div>
                      <p className="text-[10px] text-muted-foreground">
                        {videoPlacement.fitMode === "contain"
                          ? "Mostra 100% do vídeo original dentro da moldura, sem nenhum corte."
                          : "Preenche toda a moldura da janela central. Use o Deslocamento Y abaixo se precisar ajustar o enquadramento."}
                      </p>
                    </div>

                    {/* Isolamento & Corte Inteligente de Vídeo (Auto-Crop Automático) */}
                    <div className="space-y-2 pt-2 border-t border-border/40">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold flex items-center gap-1.5">
                          <span>✂️ Isolamento & Corte de Bordas</span>
                          {detectingCrop ? (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/40 text-emerald-400 bg-emerald-500/10 font-mono flex items-center gap-1">
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              Auto-Crop Detectando...
                            </Badge>
                          ) : (videoPlacement.cropTop > 0 || videoPlacement.cropBottom > 0) ? (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-emerald-500/40 text-emerald-400 bg-emerald-500/10 font-mono">
                              ⚡ Auto-Crop Ativo ({videoPlacement.cropTop}% topo{videoPlacement.cropBottom > 0 ? `, ${videoPlacement.cropBottom}% base` : ''})
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-muted text-muted-foreground font-mono">
                              Auto-Crop Ativo
                            </Badge>
                          )}
                        </Label>
                        {(videoPlacement.cropTop > 0 || videoPlacement.cropBottom > 0) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setVideoPlacement((v) => ({ ...v, cropTop: 0, cropBottom: 0 }))}
                            className="h-6 text-[10px] px-2 text-muted-foreground hover:text-red-400"
                          >
                            Redefinir
                          </Button>
                        )}
                      </div>
                      <p className="text-[10px] text-muted-foreground leading-tight">
                        Textos fixos, avatares do autor e barras pretas são isolados automaticamente pelo sistema via FFmpeg. Use os controles abaixo se desejar calibrar manualmente:
                      </p>

                      {/* Corte Superior (Crop Top) */}
                      <div className="space-y-1 pt-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[11px] text-muted-foreground">Corte Superior (Crop Top)</span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={videoPlacement.cropTop || 0}
                              onChange={(e) =>
                                setVideoPlacement((v) => ({
                                  ...v,
                                  cropTop: e.target.value === "" ? 0 : Math.min(60, Math.max(0, Number(e.target.value))),
                                }))
                              }
                              className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[10px] font-mono text-primary font-bold">%</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(60, Math.max(0, videoPlacement.cropTop || 0))]}
                          min={0}
                          max={60}
                          step={1}
                          onValueChange={([cropTop]) => setVideoPlacement((v) => ({ ...v, cropTop }))}
                        />
                      </div>

                      {/* Corte Inferior (Crop Bottom) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[11px] text-muted-foreground">Corte Inferior (Crop Bottom)</span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={videoPlacement.cropBottom || 0}
                              onChange={(e) =>
                                setVideoPlacement((v) => ({
                                  ...v,
                                  cropBottom: e.target.value === "" ? 0 : Math.min(60, Math.max(0, Number(e.target.value))),
                                }))
                              }
                              className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[10px] font-mono text-primary font-bold">%</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(60, Math.max(0, videoPlacement.cropBottom || 0))]}
                          min={0}
                          max={60}
                          step={1}
                          onValueChange={([cropBottom]) => setVideoPlacement((v) => ({ ...v, cropBottom }))}
                        />
                      </div>

                      {/* Zoom do Vídeo */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-[11px] text-muted-foreground">Zoom Interno do Vídeo</span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={videoPlacement.zoom || 100}
                              onChange={(e) =>
                                setVideoPlacement((v) => ({
                                  ...v,
                                  zoom: e.target.value === "" ? 100 : Math.min(250, Math.max(50, Number(e.target.value))),
                                }))
                              }
                              className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[10px] font-mono text-primary font-bold">%</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(250, Math.max(50, videoPlacement.zoom || 100))]}
                          min={50}
                          max={250}
                          step={2}
                          onValueChange={([zoom]) => setVideoPlacement((v) => ({ ...v, zoom }))}
                        />
                      </div>
                    </div>

                    {/* Proporção da Moldura (Aspect Ratio) */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-semibold">Proporção da Moldura Central</Label>
                      <div className="grid grid-cols-5 gap-1.5">
                        {[
                          { id: "auto", label: "Auto" },
                          { id: "4:5", label: "4:5" },
                          { id: "1:1", label: "1:1" },
                          { id: "9:16", label: "9:16" },
                          { id: "16:9", label: "16:9" },
                        ].map((ar) => (
                          <Button
                            key={ar.id}
                            type="button"
                            size="sm"
                            variant={(videoPlacement.aspectRatio || "auto") === ar.id ? "default" : "outline"}
                            onClick={() => setVideoPlacement((v) => ({ ...v, aspectRatio: ar.id }))}
                            className="text-xs h-7 px-1 font-mono font-bold"
                          >
                            {ar.label}
                          </Button>
                        ))}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={videoPlacement.aspectRatio === "stage" ? "default" : "outline"}
                        onClick={() => setVideoPlacement((v) => ({ ...v, aspectRatio: "stage", fitMode: "cover" }))}
                        className="w-full text-xs h-7 font-bold"
                      >
                        Tela cheia (zoom 9:16)
                      </Button>
                      {videoPlacement.aspectRatio === "stage" && (
                        <div className="space-y-1 pt-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[11px] text-muted-foreground">Altura do palco</span>
                            <span className="text-[10px] font-mono text-primary font-bold">{videoPlacement.stageHeight || 1180}px</span>
                          </div>
                          <Slider
                            value={[Math.min(1700, Math.max(400, videoPlacement.stageHeight || 1180))]}
                            min={400}
                            max={1700}
                            step={10}
                            onValueChange={([stageHeight]) => setVideoPlacement((v) => ({ ...v, stageHeight }))}
                          />
                        </div>
                      )}
                    </div>

                    {/* Posição Y da Moldura */}
                    <div className="space-y-1.5 pt-1 border-t border-border/40">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Posição Vertical da Moldura (Y)</span>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            value={videoPlacement.yOffset}
                            onChange={(e) =>
                              setVideoPlacement((v) => ({
                                ...v,
                                yOffset: e.target.value === "" ? 0 : Number(e.target.value),
                              }))
                            }
                            className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                          />
                          <span className="text-[11px] font-mono text-primary font-bold">%</span>
                        </div>
                      </div>
                      <Slider
                        value={[Math.min(100, Math.max(0, videoPlacement.yOffset))]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([yOffset]) => setVideoPlacement((v) => ({ ...v, yOffset }))}
                      />
                    </div>

                    {/* Escala */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Tamanho / Largura da Moldura</span>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            value={videoPlacement.scale}
                            onChange={(e) =>
                              setVideoPlacement((v) => ({
                                ...v,
                                scale: e.target.value === "" ? 0 : Number(e.target.value),
                              }))
                            }
                            className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                          />
                          <span className="text-[11px] font-mono text-primary font-bold">%</span>
                        </div>
                      </div>
                      <Slider
                        value={[Math.min(200, Math.max(20, videoPlacement.scale))]}
                        min={20}
                        max={200}
                        step={1}
                        onValueChange={([scale]) => setVideoPlacement((v) => ({ ...v, scale }))}
                      />
                    </div>

                    {/* Deslocamento Vertical do Vídeo (Pan Y) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Ajuste de Enquadramento Vertical (Pan Y)</span>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            value={videoPlacement.panY || 0}
                            onChange={(e) =>
                              setVideoPlacement((v) => ({
                                ...v,
                                panY: e.target.value === "" ? 0 : Number(e.target.value),
                              }))
                            }
                            className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                          />
                          <span className="text-[11px] font-mono text-primary font-bold">%</span>
                        </div>
                      </div>
                      <Slider
                        value={[Math.min(50, Math.max(-50, videoPlacement.panY || 0))]}
                        min={-50}
                        max={50}
                        step={1}
                        onValueChange={([panY]) => setVideoPlacement((v) => ({ ...v, panY }))}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Permite subir ou descer a cena interna para focar no rosto ou ação sem cortar detalhes.
                      </p>
                    </div>

                    {/* Bordas Arredondadas */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold">Arredondamento das Bordas (Border Radius)</span>
                        <div className="flex items-center gap-1">
                          <Input
                            type="number"
                            value={videoPlacement.borderRadius}
                            onChange={(e) =>
                              setVideoPlacement((v) => ({
                                ...v,
                                borderRadius: e.target.value === "" ? 0 : Number(e.target.value),
                              }))
                            }
                            className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                          />
                          <span className="text-[11px] font-mono text-primary font-bold">px</span>
                        </div>
                      </div>
                      <Slider
                        value={[Math.min(100, Math.max(0, videoPlacement.borderRadius))]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([borderRadius]) => setVideoPlacement((v) => ({ ...v, borderRadius }))}
                      />
                    </div>
                    <div className="space-y-2 pt-2 border-t border-border/40">
                      <Label className="text-xs font-semibold">Estilo de Fundo 9:16</Label>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {[
                          { id: "black", label: "Preto", bg: "bg-black text-white" },
                          { id: "blur", label: "Desfoque", bg: "bg-zinc-800 text-white" },
                          { id: "gradient", label: "Gradiente", bg: "bg-gradient-to-tr from-purple-900 to-black text-white" },
                          { id: "neon", label: "Neon Dark", bg: "bg-gradient-to-tr from-rose-950 via-zinc-950 to-indigo-950 text-white" },
                          { id: "zinc", label: "Cinza Dark", bg: "bg-zinc-900 text-white" },
                          { id: "white", label: "Branco", bg: "bg-white !text-black border-zinc-300 shadow-sm" },
                        ].map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setBackground((prev) => ({ ...prev, type: b.id as any }))}
                            style={b.id === "white" ? { color: "#000000", backgroundColor: "#ffffff" } : undefined}
                            className={`p-2 rounded-lg border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all ${
                              background.type === b.id ? "border-primary ring-2 ring-primary/20 shadow-md" : "border-border/60 hover:border-border"
                            } ${b.bg}`}
                          >
                            <span style={b.id === "white" ? { color: "#000000", fontWeight: 900 } : undefined}>
                              {b.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* 4. Marca D'água & Selo Personalizado */}
                <Card
                  id="card-watermark"
                  className={`transition-all duration-300 ${
                    highlightedCard === "card-watermark" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <Shield className="h-4 w-4 text-primary" /> 4. Marca D'água & Logo Personalizada
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Adicione texto arroba, foto/logo com moldura circular ou ambos combinados.
                      </CardDescription>
                    </div>
                    <Switch
                      checked={watermark.enabled}
                      onCheckedChange={(v) => setWatermark((w) => ({ ...w, enabled: v }))}
                    />
                  </CardHeader>
                  {watermark.enabled && (
                    <CardContent className="p-4 pt-0 space-y-4">
                      {/* Seletor Unificado do Tipo de Marca D'água */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Modo de Exibição da Marca D'água</Label>
                        <Select
                          value={watermark.type || "text"}
                          onValueChange={(val: "text" | "image" | "both") => setWatermark((w) => ({ ...w, type: val }))}
                        >
                          <SelectTrigger className="h-9 text-xs font-semibold bg-secondary/30">
                            <SelectValue placeholder="Selecione o formato" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="text" className="text-xs font-medium">
                              📝 Apenas Texto / @Arroba
                            </SelectItem>
                            <SelectItem value="image" className="text-xs font-medium">
                              ⚪ Logo / Imagem com Moldura
                            </SelectItem>
                            <SelectItem value="both" className="text-xs font-medium">
                              🌟 Logo + Texto / @Arroba (Combinados)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* 1. SEÇÕES DE CONFIGURAÇÃO DE IMAGEM / LOGO (quando image ou both) */}
                      {(watermark.type === "image" || watermark.type === "both") && (
                        <div className="p-3 rounded-xl bg-secondary/20 border border-border/60 space-y-3">
                          <Label className="text-xs font-semibold flex items-center justify-between">
                            <span>Foto / Logo da Marca D'água</span>
                            <span className="text-[10px] text-muted-foreground">Moldura circular com borda</span>
                          </Label>

                          <div className="flex items-center gap-3">
                            <div
                              className={`w-14 h-14 border-2 border-primary/50 bg-zinc-900 flex items-center justify-center overflow-hidden shrink-0 shadow-md ${
                                watermark.shape === "square"
                                  ? "rounded-md"
                                  : watermark.shape === "rounded"
                                  ? "rounded-xl"
                                  : "rounded-full"
                              }`}
                            >
                              <img
                                src={
                                  watermark.imageUrl ||
                                  profileHeader.avatarUrl ||
                                  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150"
                                }
                                alt="Logo"
                                className="w-full h-full object-cover"
                              />
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <input
                                type="file"
                                ref={watermarkFileInputRef}
                                onChange={handleWatermarkFileUpload}
                                accept="image/*"
                                className="hidden"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => watermarkFileInputRef.current?.click()}
                                className="h-8 text-xs gap-1.5"
                              >
                                <Upload className="h-3.5 w-3.5 text-primary" /> Carregar Imagem
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={handlePasteWatermarkFromClipboard}
                                className="h-8 text-xs gap-1.5"
                              >
                                <Copy className="h-3.5 w-3.5 text-emerald-400" /> Colar Imagem
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setWatermark((w) => ({
                                    ...w,
                                    imageUrl:
                                      profileHeader.avatarUrl ||
                                      "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150",
                                  }));
                                  toast.success("Foto do cabeçalho aplicada à marca d'água!");
                                }}
                                className="h-8 text-xs gap-1.5 text-primary hover:bg-primary/10 border border-primary/20"
                                title="Puxar imagem da foto de perfil para a marca d'água"
                              >
                                <RefreshCw className="h-3.5 w-3.5" /> Usar Foto do Perfil
                              </Button>
                            </div>
                          </div>

                          {/* Formato da Moldura & Tamanho da Logo */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/40">
                            <div>
                              <Label className="text-xs font-semibold">Formato da Moldura</Label>
                              <div className="flex gap-1.5 mt-1">
                                {[
                                  { id: "circle", label: "Circular ⚪" },
                                  { id: "rounded", label: "Arredondado 🔲" },
                                  { id: "square", label: "Quadrado ⬛" },
                                ].map((shape) => (
                                  <Button
                                    key={shape.id}
                                    type="button"
                                    size="sm"
                                    variant={(watermark.shape || "circle") === shape.id ? "default" : "outline"}
                                    onClick={() => setWatermark((w) => ({ ...w, shape: shape.id as any }))}
                                    className="flex-1 text-[11px] h-7 px-1 font-bold"
                                  >
                                    {shape.label}
                                  </Button>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold">Tamanho da Logo</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={watermark.imageSize || 44}
                                    onChange={(e) =>
                                      setWatermark((w) => ({
                                        ...w,
                                        imageSize: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[11px] font-mono text-primary font-bold">px</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(250, Math.max(10, watermark.imageSize || 44))]}
                                min={10}
                                max={250}
                                step={2}
                                onValueChange={([imageSize]) => setWatermark((w) => ({ ...w, imageSize }))}
                              />
                            </div>
                          </div>

                          {/* Borda da Moldura */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-semibold">Espessura da Borda</span>
                                <div className="flex items-center gap-1">
                                  <Input
                                    type="number"
                                    value={watermark.borderWidth ?? 2}
                                    onChange={(e) =>
                                      setWatermark((w) => ({
                                        ...w,
                                        borderWidth: e.target.value === "" ? 0 : Number(e.target.value),
                                      }))
                                    }
                                    className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                  />
                                  <span className="text-[11px] font-mono text-primary font-bold">px</span>
                                </div>
                              </div>
                              <Slider
                                value={[Math.min(30, Math.max(0, watermark.borderWidth ?? 2))]}
                                min={0}
                                max={30}
                                step={1}
                                onValueChange={([borderWidth]) => setWatermark((w) => ({ ...w, borderWidth }))}
                              />
                            </div>

                            <div>
                              <Label className="text-xs font-semibold">Cor da Borda</Label>
                              <div className="flex items-center gap-2 mt-1">
                                <input
                                  type="color"
                                  value={watermark.borderColor?.startsWith("#") ? watermark.borderColor : "#FFFFFF"}
                                  onChange={(e) => setWatermark((w) => ({ ...w, borderColor: e.target.value }))}
                                  className="h-7 w-9 rounded border border-border bg-transparent cursor-pointer"
                                />
                                <Input
                                  value={watermark.borderColor || "rgba(255,255,255,0.4)"}
                                  onChange={(e) => setWatermark((w) => ({ ...w, borderColor: e.target.value }))}
                                  className="h-7 text-xs font-mono"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 2. SEÇÕES DE CONFIGURAÇÃO DE TEXTO / @ARROBA (quando text ou both) */}
                      {(watermark.type === "text" || watermark.type === "both") && (
                        <div className="p-3 rounded-xl bg-secondary/15 border border-border/50 space-y-3">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold">Texto / @Arroba da Marca D'água</Label>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setWatermark((w) => ({
                                  ...w,
                                  text: profileHeader.handle || "@darkclips",
                                }));
                                toast.success("Arroba do perfil copiado!");
                              }}
                              className="h-6 text-[10px] text-primary hover:bg-primary/10 gap-1 px-2"
                            >
                              <RefreshCw className="h-2.5 w-2.5" /> Usar @ do Perfil
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Input
                              value={watermark.text}
                              onChange={(e) => setWatermark((w) => ({ ...w, text: e.target.value }))}
                              placeholder="@meucanal"
                              className="h-8 text-xs font-mono"
                            />

                            <div className="flex items-center gap-2">
                              <Label className="text-xs font-semibold shrink-0">Cor:</Label>
                              <input
                                type="color"
                                value={watermark.color || "#FFFFFF"}
                                onChange={(e) => setWatermark((w) => ({ ...w, color: e.target.value }))}
                                className="h-8 w-9 rounded border border-border bg-transparent cursor-pointer shrink-0"
                              />
                              <Input
                                value={watermark.color || "#FFFFFF"}
                                onChange={(e) => setWatermark((w) => ({ ...w, color: e.target.value }))}
                                className="h-8 text-xs font-mono"
                              />
                            </div>
                          </div>

                          <div className="space-y-1 pt-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold">Tamanho da Fonte</span>
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  value={watermark.fontSize || 22}
                                  onChange={(e) =>
                                    setWatermark((w) => ({
                                      ...w,
                                      fontSize: e.target.value === "" ? 0 : Number(e.target.value),
                                    }))
                                  }
                                  className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                                />
                                <span className="text-[11px] font-mono text-primary font-bold">px</span>
                              </div>
                            </div>
                            <Slider
                              value={[Math.min(100, Math.max(10, watermark.fontSize || 22))]}
                              min={10}
                              max={100}
                              step={1}
                              onValueChange={([fontSize]) => setWatermark((w) => ({ ...w, fontSize }))}
                            />
                          </div>

                          {/* Posição Relativa do Texto perante a Logo (apenas no modo Combinado) */}
                          {watermark.type === "both" && (
                            <div className="space-y-1.5 pt-2 border-t border-border/40">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs font-semibold">Posição do Texto perante a Logo</Label>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {watermark.textPosition === "left"
                                    ? "Esquerda"
                                    : watermark.textPosition === "top"
                                    ? "Em Cima (Topo)"
                                    : watermark.textPosition === "bottom"
                                    ? "Em Baixo"
                                    : "Direita (Padrão)"}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                {[
                                  { id: "right", label: "Direita ➡️" },
                                  { id: "left", label: "Esquerda ⬅️" },
                                  { id: "top", label: "Em Cima ⬆️" },
                                  { id: "bottom", label: "Em Baixo ⬇️" },
                                ].map((pos) => (
                                  <Button
                                    key={pos.id}
                                    type="button"
                                    size="sm"
                                    variant={(watermark.textPosition || "right") === pos.id ? "default" : "outline"}
                                    onClick={() => setWatermark((w) => ({ ...w, textPosition: pos.id as any }))}
                                    className="text-xs h-8 font-bold"
                                  >
                                    {pos.label}
                                  </Button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* 3. POSIÇÃO RÁPIDA */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Posição Rápida</Label>
                        <div className="grid grid-cols-5 gap-1.5">
                          {[
                            { pos: "top-left", label: "Sup. Esq.", x: 15, y: 15 },
                            { pos: "top-right", label: "Sup. Dir.", x: 85, y: 15 },
                            { pos: "center", label: "Centro", x: 50, y: 50 },
                            { pos: "bottom-left", label: "Inf. Esq.", x: 15, y: 92 },
                            { pos: "bottom-right", label: "Inf. Dir.", x: 85, y: 92 },
                          ].map((item) => (
                            <Button
                              key={item.pos}
                              type="button"
                              size="sm"
                              variant={watermark.position === item.pos ? "default" : "outline"}
                              onClick={() =>
                                setWatermark((w) => ({
                                  ...w,
                                  position: item.pos as any,
                                  xOffset: item.x,
                                  yOffset: item.y,
                                }))
                              }
                              className="text-[11px] h-7 px-1 font-bold"
                            >
                              {item.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* 4. OPACIDADE, ESCALA & SOMBRA */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">Opacidade</span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={watermark.opacity}
                                onChange={(e) =>
                                  setWatermark((w) => ({
                                    ...w,
                                    opacity: e.target.value === "" ? 0 : Number(e.target.value),
                                  }))
                                }
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-primary font-bold">%</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(100, Math.max(0, watermark.opacity))]}
                            min={0}
                            max={100}
                            step={5}
                            onValueChange={([opacity]) => setWatermark((w) => ({ ...w, opacity }))}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">Escala Geral</span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={watermark.scale || 100}
                                onChange={(e) =>
                                  setWatermark((w) => ({
                                    ...w,
                                    scale: e.target.value === "" ? 0 : Number(e.target.value),
                                  }))
                                }
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-primary font-bold">%</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(250, Math.max(20, watermark.scale || 100))]}
                            min={20}
                            max={250}
                            step={5}
                            onValueChange={([scale]) => setWatermark((w) => ({ ...w, scale }))}
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <Switch
                          checked={watermark.hasShadow !== false}
                          onCheckedChange={(v) => setWatermark((w) => ({ ...w, hasShadow: v }))}
                        />
                        <Label className="text-xs font-medium">Sombra e Contraste Automático</Label>
                      </div>
                    </CardContent>
                  )}
                </Card>

                {/* 5. Rodapé & Chamada para Ação */}
                <Card
                  id="card-footer"
                  className={`transition-all duration-300 ${
                    highlightedCard === "card-footer" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <FileText className="h-4 w-4 text-primary" /> Rodapé & Chamada para Ação (CTA)
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Texto de conversão/engajamento com posicionamento livre (arrasto 0% - 98%).
                      </CardDescription>
                    </div>
                    <Switch
                      checked={footer.showFooter}
                      onCheckedChange={(v) => setFooter((f) => ({ ...f, showFooter: v }))}
                    />
                  </CardHeader>
                  {footer.showFooter && (
                    <CardContent className="p-4 pt-0 space-y-4">
                      {/* Toggle Modo Manual vs IA e Quantidade de Palavras */}
                      <div className="p-2.5 rounded-lg bg-secondary/20 border border-border/50 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-foreground">Modo de Preenchimento:</span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              size="sm"
                              variant={(footer.mode || "manual") === "manual" ? "default" : "outline"}
                              onClick={() => setFooter((f) => ({ ...f, mode: "manual" }))}
                              className="h-6 text-[10px] px-2 font-bold gap-1"
                            >
                              ✍️ Manual / Fixo
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={footer.mode === "ai" ? "default" : "outline"}
                              onClick={() => setFooter((f) => ({ ...f, mode: "ai" }))}
                              className="h-6 text-[10px] px-2 font-bold gap-1"
                            >
                              🤖 Automático (IA)
                            </Button>
                          </div>
                        </div>

                        {/* Quantidade de Palavras */}
                        <div className="flex items-center justify-between pt-1 border-t border-border/30 text-xs">
                          <span className="text-[11px] text-muted-foreground">
                            {footer.mode === "ai" ? "Limite de Palavras da IA:" : "Palavras recomendadas:"}
                          </span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              min={2}
                              max={20}
                              value={footer.maxWords ?? 6}
                              onChange={(e) =>
                                setFooter((f) => ({
                                  ...f,
                                  maxWords: e.target.value === "" ? 6 : Number(e.target.value),
                                }))
                              }
                              className="w-14 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[10px] text-muted-foreground font-semibold">palavras</span>
                          </div>
                        </div>
                      </div>

                      {/* Campo de Texto do CTA se Manual, ou aviso se IA */}
                      {footer.mode === "ai" ? (
                        <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-300 leading-tight">
                          ✨ <strong>Modo IA Ativo:</strong> O CTA de rodapé será gerado automaticamente para cada vídeo (máx. {footer.maxWords || 6} palavras).
                        </div>
                      ) : (
                        <div>
                          <Label className="text-xs font-semibold">Texto Fixo do Rodapé / CTA</Label>
                          <Input
                            value={footer.text}
                            onChange={(e) => setFooter((f) => ({ ...f, text: e.target.value }))}
                            placeholder="Ex: Siga para não perder nenhum vídeo!"
                            className="h-8 text-xs mt-1"
                          />
                        </div>
                      )}

                      {/* Presets Rápidos de Posição Vertical */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Posição Rápida</Label>
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { pos: 10, label: "Topo (10%)" },
                            { pos: 48, label: "Centro (48%)" },
                            { pos: 82, label: "Inferior (82%)" },
                            { pos: 92, label: "Rodapé (92%)" },
                          ].map((item) => (
                            <Button
                              key={item.pos}
                              type="button"
                              size="sm"
                              variant={footer.yOffset === item.pos ? "default" : "outline"}
                              onClick={() => setFooter((f) => ({ ...f, yOffset: item.pos }))}
                              className="text-[11px] h-7"
                            >
                              {item.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* Slider de Posição Vertical Livre */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold flex items-center gap-1.5">
                            <Move className="h-3.5 w-3.5 text-primary" /> Posição Vertical no Vídeo (Y)
                          </span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={footer.yOffset ?? 92}
                              onChange={(e) =>
                                setFooter((f) => ({
                                  ...f,
                                  yOffset: e.target.value === "" ? 0 : Number(e.target.value),
                                }))
                              }
                              className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[11px] font-mono text-primary font-bold">%</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(100, Math.max(0, footer.yOffset ?? 92))]}
                          min={0}
                          max={100}
                          step={1}
                          onValueChange={([yOffset]) => setFooter((f) => ({ ...f, yOffset }))}
                        />
                      </div>

                      {/* Tamanho da Fonte & Cor */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1.5">
                              <Type className="h-3.5 w-3.5 text-yellow-400" /> Tamanho da Fonte
                            </span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={footer.fontSize}
                                onChange={(e) =>
                                  setFooter((f) => ({
                                    ...f,
                                    fontSize: e.target.value === "" ? 0 : Number(e.target.value),
                                  }))
                                }
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-yellow-400 font-bold">px</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(120, Math.max(10, footer.fontSize))]}
                            min={10}
                            max={120}
                            step={1}
                            onValueChange={([fontSize]) => setFooter((f) => ({ ...f, fontSize }))}
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-semibold">Cor do Texto</Label>
                          <div className="flex items-center gap-2 mt-1">
                            <input
                              type="color"
                              value={footer.color || "#9CA3AF"}
                              onChange={(e) => setFooter((f) => ({ ...f, color: e.target.value }))}
                              className="h-8 w-10 rounded border border-border bg-transparent cursor-pointer"
                            />
                            <Input
                              value={footer.color || "#9CA3AF"}
                              onChange={(e) => setFooter((f) => ({ ...f, color: e.target.value }))}
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Alinhamento */}
                      <div>
                        <Label className="text-xs font-semibold">Alinhamento do Texto</Label>
                        <div className="flex gap-2 mt-1">
                          {(["left", "center", "right"] as const).map((align) => (
                            <Button
                              key={align}
                              type="button"
                              size="sm"
                              variant={footer.textAlign === align ? "default" : "outline"}
                              onClick={() => setFooter((f) => ({ ...f, textAlign: align }))}
                              className="flex-1 text-xs h-8 capitalize"
                            >
                              {align === "left" ? "Esquerda" : align === "center" ? "Centro" : "Direita"}
                            </Button>
                          ))}
                        </div>
                      </div>
                    </CardContent>
                  )}
                </Card>

                {/* ── CARD 6: Setas & Indicadores Animados de Ação (CTA Visual Multi-Containers) ── */}
                <Card
                  id="card-arrows"
                  className={`border-border shadow-sm transition-all duration-300 ${
                    highlightedCard === "card-arrows" ? "ring-2 ring-primary shadow-lg shadow-primary/20" : ""
                  }`}
                >
                  <CardHeader className="p-4 pb-3 cursor-pointer select-none">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded-md bg-rose-500/10 text-rose-400">
                          <Navigation className="h-4 w-4 rotate-45" />
                        </div>
                        <div>
                          <CardTitle className="text-sm font-bold flex items-center gap-2">
                            6. Setas & Indicadores de Ação
                            {isAnyArrowEnabled && (
                              <Badge className="text-[10px] bg-rose-500/20 text-rose-300 border-rose-500/30">
                                {arrowsList.length} {arrowsList.length === 1 ? "Container" : "Containers"}
                              </Badge>
                            )}
                          </CardTitle>
                          <CardDescription className="text-xs">
                            Crie múltiplos grupos de setas animadas com direções, quantidades e textos independentes
                          </CardDescription>
                        </div>
                      </div>
                      <Switch
                        checked={isAnyArrowEnabled}
                        onCheckedChange={(v) => handleToggleAllArrows(v)}
                      />
                    </div>
                  </CardHeader>

                  {isAnyArrowEnabled && (
                    <CardContent className="p-4 pt-0 space-y-4 border-t border-border/40 mt-3">
                      
                      {/* Seletor e Gerenciamento de Containers */}
                      <div className="space-y-2 pt-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold text-foreground">
                            Containers de Setas ({arrowsList.length})
                          </Label>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleAddArrowContainer}
                            className="text-[11px] h-7 gap-1 border-rose-500/40 text-rose-400 hover:bg-rose-500/10 font-bold"
                          >
                            <Plus className="h-3 w-3" /> Adicionar Outro Container
                          </Button>
                        </div>

                        {/* Abas / Botões de seleção dos containers */}
                        <div className="flex flex-wrap gap-1.5 p-1 bg-secondary/30 rounded-lg border border-border/50">
                          {arrowsList.map((item, idx) => {
                            const isSelected = idx === selectedArrowIndex;
                            const dirIcon =
                              item.direction === "right"
                                ? "👉"
                                : item.direction === "left"
                                ? "👈"
                                : item.direction === "up"
                                ? "👆"
                                : item.direction === "down"
                                ? "👇"
                                : item.direction === "down-right"
                                ? "↘️"
                                : "↗️";

                            return (
                              <button
                                key={item.id || idx}
                                type="button"
                                onClick={() => setSelectedArrowIndex(idx)}
                                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold transition-all ${
                                  isSelected
                                    ? "bg-rose-500 text-white shadow-sm ring-1 ring-white/20"
                                    : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                                }`}
                              >
                                <span>{dirIcon}</span>
                                <span>Container #{idx + 1}</span>
                                <Badge
                                  variant="outline"
                                  className={`text-[9px] px-1 py-0 border-0 ${
                                    isSelected ? "bg-white/20 text-white" : "bg-secondary text-muted-foreground"
                                  }`}
                                >
                                  {item.count || 2} {item.count === 1 ? "seta" : "setas"}
                                </Badge>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Header de ações do container selecionado */}
                      <div className="flex items-center justify-between p-2.5 bg-rose-500/5 rounded-lg border border-rose-500/20">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-extrabold text-rose-400">
                            Configurando Container #{selectedArrowIndex + 1}
                          </span>
                          <Switch
                            checked={currentArrow.enabled !== false}
                            onCheckedChange={(v) => handleUpdateSelectedArrow({ enabled: v })}
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDuplicateArrowContainer(selectedArrowIndex)}
                            className="text-[11px] h-7 px-2 text-muted-foreground hover:text-foreground gap-1"
                            title="Duplicar este container"
                          >
                            <Copy className="h-3 w-3" /> Duplicar
                          </Button>
                          {arrowsList.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => handleRemoveArrowContainer(selectedArrowIndex)}
                              className="text-[11px] h-7 px-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 gap-1"
                              title="Excluir este container"
                            >
                              <Trash2 className="h-3 w-3" /> Excluir
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Presets Rápidos de Direção & Posicionamento para o container ativo */}
                      <div className="space-y-1.5">
                        <Label className="text-xs font-semibold">Atalhos de Posicionamento Rápido</Label>
                        <div className="grid grid-cols-3 gap-2">
                          {[
                            { label: "👉 Botão Seguir (Lateral)", dir: "right", x: 82, y: 65, text: "Siga!" },
                            { label: "👇 CTA Inferior", dir: "down", x: 50, y: 84, text: "Assista!" },
                            { label: "👆 Perfil Superior", dir: "up", x: 22, y: 15, text: "Confira!" },
                          ].map((p) => (
                            <Button
                              key={p.label}
                              type="button"
                              size="sm"
                              variant={currentArrow.xOffset === p.x && currentArrow.yOffset === p.y ? "default" : "outline"}
                              onClick={() =>
                                handleUpdateSelectedArrow({
                                  direction: p.dir as any,
                                  xOffset: p.x,
                                  yOffset: p.y,
                                  text: p.text,
                                })
                              }
                              className="text-xs h-8 font-bold"
                            >
                              {p.label}
                            </Button>
                          ))}
                        </div>
                      </div>

                      {/* Modelos de Setas & Indicadores Visuais */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-semibold flex items-center gap-1.5">
                            <span>🎯 Modelo da Seta / Indicador Visual</span>
                          </Label>
                          <Badge variant="outline" className="text-[9px] font-mono border-rose-500/30 text-rose-400 py-0">
                            10 Estilos
                          </Badge>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                          {ARROW_SHAPE_OPTIONS.map((shape) => {
                            const isSelected = (currentArrow.arrowType || currentArrow.arrow_type || "chevron") === shape.id;
                            return (
                              <button
                                key={shape.id}
                                type="button"
                                onClick={() => handleUpdateSelectedArrow({ arrowType: shape.id as any })}
                                className={`flex flex-col items-center justify-center p-2 rounded-lg border text-xs font-bold transition-all gap-0.5 ${
                                  isSelected
                                    ? "bg-rose-500/20 text-rose-300 border-rose-500 ring-1 ring-rose-500 shadow-sm"
                                    : "bg-secondary/30 text-muted-foreground border-border hover:bg-secondary/60 hover:text-foreground"
                                }`}
                              >
                                <span className="text-base">{shape.icon}</span>
                                <span className="text-[10px] leading-tight text-center truncate w-full font-semibold">{shape.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Seletor de Tom do Emoji (quando for Dedo / Mão ou Cursor) */}
                      {((currentArrow.arrowType || currentArrow.arrow_type) === "pointer" ||
                        (currentArrow.arrowType || currentArrow.arrow_type) === "cursor") && (
                        <div className="space-y-1.5 p-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 animate-fadeIn">
                          <div className="flex items-center justify-between text-xs">
                            <Label className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                              <span>👉 Tom / Cor do Dedo (Emoji)</span>
                            </Label>
                            <span className="text-[10px] text-muted-foreground">Selecione o tom do emoji</span>
                          </div>
                          <div className="grid grid-cols-6 gap-1">
                            {[
                              { id: "default", label: "🟡 Padrão", icon: "👉" },
                              { id: "light", label: "🏻 Claro", icon: "👉🏻" },
                              { id: "medium-light", label: "🏼 Médio 1", icon: "👉🏼" },
                              { id: "medium", label: "🏽 Médio 2", icon: "👉🏽" },
                              { id: "medium-dark", label: "🏾 Escuro 1", icon: "👉🏾" },
                              { id: "dark", label: "🏿 Escuro 2", icon: "👉🏿" },
                            ].map((tone) => (
                              <Button
                                key={tone.id}
                                type="button"
                                size="sm"
                                variant={(currentArrow.emojiSkinTone || "default") === tone.id ? "default" : "outline"}
                                onClick={() => handleUpdateSelectedArrow({ emojiSkinTone: tone.id as any })}
                                className={`text-xs h-8 px-1 flex items-center justify-center font-bold ${
                                  (currentArrow.emojiSkinTone || "default") === tone.id ? "bg-amber-500 text-black border-amber-400" : ""
                                }`}
                                title={tone.label}
                              >
                                <span className="text-sm">{tone.icon}</span>
                              </Button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Direção da Seta & Rotação Livre */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-semibold">Direção da Seta</Label>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {currentArrow.rotation !== undefined
                              ? `${currentArrow.rotation}°`
                              : currentArrow.direction === "left"
                              ? "180°"
                              : currentArrow.direction === "down"
                              ? "90°"
                              : currentArrow.direction === "up"
                              ? "270°"
                              : currentArrow.direction === "down-right"
                              ? "45°"
                              : currentArrow.direction === "up-right"
                              ? "315°"
                              : "0°"}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                          {[
                            { dir: "right", label: "Direita →", angle: 0 },
                            { dir: "left", label: "← Esquerda", angle: 180 },
                            { dir: "down", label: "Baixo ↓", angle: 90 },
                            { dir: "up", label: "Cima ↑", angle: 270 },
                            { dir: "down-right", label: "Diagonal ↘", angle: 45 },
                            { dir: "up-right", label: "Diagonal ↗", angle: 315 },
                          ].map((item) => (
                            <Button
                              key={item.dir}
                              type="button"
                              size="sm"
                              variant={currentArrow.direction === item.dir && (currentArrow.rotation === undefined || currentArrow.rotation === item.angle) ? "default" : "outline"}
                              onClick={() => handleUpdateSelectedArrow({ direction: item.dir as any, rotation: item.angle })}
                              className="text-xs h-8 font-medium px-1"
                            >
                              {item.label}
                            </Button>
                          ))}
                        </div>

                        {/* Slider e Input de Rotação Livre em Graus (0° a 360°) */}
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold flex items-center gap-1">
                              🔄 Rotação Livre (0° a 360°)
                            </span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                min={0}
                                max={360}
                                value={
                                  currentArrow.rotation ??
                                  (currentArrow.direction === "left"
                                    ? 180
                                    : currentArrow.direction === "down"
                                    ? 90
                                    : currentArrow.direction === "up"
                                    ? 270
                                    : currentArrow.direction === "down-right"
                                    ? 45
                                    : currentArrow.direction === "up-right"
                                    ? 315
                                    : 0)
                                }
                                onChange={(e) => {
                                  const val = e.target.value === "" ? 0 : Number(e.target.value);
                                  handleUpdateSelectedArrow({
                                    rotation: ((val % 360) + 360) % 360,
                                  });
                                }}
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-rose-400 font-bold">°</span>
                            </div>
                          </div>
                          <Slider
                            value={[
                              currentArrow.rotation ??
                                (currentArrow.direction === "left"
                                  ? 180
                                  : currentArrow.direction === "down"
                                  ? 90
                                  : currentArrow.direction === "up"
                                  ? 270
                                  : currentArrow.direction === "down-right"
                                  ? 45
                                  : currentArrow.direction === "up-right"
                                  ? 315
                                  : 0),
                            ]}
                            min={0}
                            max={360}
                            step={1}
                            onValueChange={([rotation]) => handleUpdateSelectedArrow({ rotation })}
                          />
                        </div>
                      </div>

                      {/* Estilo da Animação & Quantidade de Setas no Container */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Efeito da Animação</Label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {[
                              { id: "trail", label: "Cascata 🌊" },
                              { id: "bounce", label: "Quicar 🦘" },
                              { id: "pulse", label: "Pulsar 💓" },
                            ].map((st) => (
                              <Button
                                key={st.id}
                                type="button"
                                size="sm"
                                variant={currentArrow.style === st.id ? "default" : "outline"}
                                onClick={() => handleUpdateSelectedArrow({ style: st.id as any })}
                                className="text-xs h-8 font-bold"
                              >
                                {st.label}
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <Label className="text-xs font-semibold">Quantidade de Setas</Label>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                min={1}
                                max={20}
                                value={currentArrow.count || 2}
                                onChange={(e) =>
                                  handleUpdateSelectedArrow({
                                    count: Math.max(1, e.target.value === "" ? 1 : Number(e.target.value)),
                                  })
                                }
                                className="w-14 h-6 text-xs font-mono text-right px-1 py-0 bg-background/80"
                              />
                              <span className="text-[10px] font-mono text-rose-400 font-bold">setas</span>
                            </div>
                          </div>
                          <div className="grid grid-cols-5 gap-1">
                            {[1, 2, 3, 4, 5].map((num) => (
                              <Button
                                key={num}
                                type="button"
                                size="sm"
                                variant={currentArrow.count === num ? "default" : "outline"}
                                onClick={() => handleUpdateSelectedArrow({ count: num })}
                                className="text-xs h-8 font-bold"
                              >
                                {num}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Texto de Ação Opcional & Cor da Seta */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Texto da Seta (Opcional)</Label>
                          <Input
                            value={currentArrow.text || ""}
                            onChange={(e) => handleUpdateSelectedArrow({ text: e.target.value })}
                            placeholder="Ex: Siga!, Inscreva-se!"
                            className="text-xs h-8"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label className="text-xs font-semibold">Cor das Setas</Label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={currentArrow.color || "#FE2C55"}
                              onChange={(e) => handleUpdateSelectedArrow({ color: e.target.value })}
                              className="h-8 w-10 rounded border border-border bg-transparent cursor-pointer"
                            />
                            <Input
                              value={currentArrow.color || "#FE2C55"}
                              onChange={(e) => handleUpdateSelectedArrow({ color: e.target.value })}
                              className="h-8 text-xs font-mono"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Sliders de Posição X e Y com Inputs Numéricos Livres */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">Posição Horizontal (X)</span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={currentArrow.xOffset ?? 82}
                                onChange={(e) =>
                                  handleUpdateSelectedArrow({
                                    xOffset: e.target.value === "" ? 0 : Number(e.target.value),
                                  })
                                }
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-primary font-bold">%</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(100, Math.max(0, currentArrow.xOffset ?? 82))]}
                            min={0}
                            max={100}
                            step={1}
                            onValueChange={([xOffset]) => handleUpdateSelectedArrow({ xOffset })}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold">Posição Vertical (Y)</span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                value={currentArrow.yOffset ?? 65}
                                onChange={(e) =>
                                  handleUpdateSelectedArrow({
                                    yOffset: e.target.value === "" ? 0 : Number(e.target.value),
                                  })
                                }
                                className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                              />
                              <span className="text-[11px] font-mono text-primary font-bold">%</span>
                            </div>
                          </div>
                          <Slider
                            value={[Math.min(100, Math.max(0, currentArrow.yOffset ?? 65))]}
                            min={0}
                            max={100}
                            step={1}
                            onValueChange={([yOffset]) => handleUpdateSelectedArrow({ yOffset })}
                          />
                        </div>
                      </div>

                      {/* Slider de Tamanho com Input Numérico Livre */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold">Tamanho das Setas</span>
                          <div className="flex items-center gap-1">
                            <Input
                              type="number"
                              value={currentArrow.size ?? 40}
                              onChange={(e) =>
                                handleUpdateSelectedArrow({
                                  size: e.target.value === "" ? 0 : Number(e.target.value),
                                })
                              }
                              className="w-16 h-6 text-xs font-mono text-right px-1.5 py-0 bg-background/80"
                            />
                            <span className="text-[11px] font-mono text-rose-400 font-bold">px</span>
                          </div>
                        </div>
                        <Slider
                          value={[Math.min(150, Math.max(10, currentArrow.size ?? 40))]}
                          min={10}
                          max={150}
                          step={2}
                          onValueChange={([size]) => handleUpdateSelectedArrow({ size })}
                        />
                      </div>
                    </CardContent>
                  )}
                </Card>

                {/* ── Action Bar at Bottom of Modeler Controls Column ── */}
                <div className="p-4 rounded-xl border border-border/60 bg-card/60 flex flex-col sm:flex-row gap-3 justify-between items-center shadow-sm">
                  <div className="text-xs text-muted-foreground text-center sm:text-left">
                    Layout pronto? Salve suas customizações e avance para a produção dos vídeos.
                  </div>
                  <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleQuickSavePreset()}
                      disabled={savingPreset}
                      className="gap-1.5 text-xs font-bold h-9 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10"
                    >
                      {savingPreset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                      Salvar Layout 💾
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleProceedToCreation()}
                      className="gap-1.5 bg-primary text-primary-foreground font-bold text-xs h-9 shadow-md shadow-primary/20"
                    >
                      Avançar para Criação 🎬 <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* ── Right Column: Sticky 9:16 Canvas Live Preview (5 cols) ── */}
              <div className="lg:col-span-5 lg:sticky lg:top-6 self-start space-y-2 min-w-0 max-w-full">
                <Card className="border-border shadow-2xl overflow-hidden bg-card flex flex-col">
                  <CardHeader className="p-3 px-4 border-b border-border/40 shrink-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <Eye className="h-4 w-4 text-primary" /> Visualização ao Vivo (Canvas 9:16)
                      </CardTitle>

                      {/* Platform Overlay Switcher Pills */}
                      <div className="flex items-center gap-1 bg-secondary/40 p-0.5 rounded-lg border border-border/60">
                        <button
                          type="button"
                          onClick={() => setPreviewMode("clean")}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all ${
                            previewMode === "clean" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                          }`}
                          title="Visualização limpa sem sobreposições"
                        >
                          📱 Limpo
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode("tiktok")}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all ${
                            previewMode === "tiktok" ? "bg-[#FE2C55] text-white shadow-sm font-black" : "text-muted-foreground hover:text-foreground"
                          }`}
                          title="Sobrepor interface e botões nativos do TikTok (Seguir, Curtir, etc)"
                        >
                          🎵 TikTok
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode("reels")}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all ${
                            previewMode === "reels" ? "bg-gradient-to-r from-purple-500 to-pink-500 text-white shadow-sm font-black" : "text-muted-foreground hover:text-foreground"
                          }`}
                          title="Sobrepor interface e botões nativos do Instagram Reels"
                        >
                          📸 Reels
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewMode("shorts")}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-md transition-all ${
                            previewMode === "shorts" ? "bg-red-600 text-white shadow-sm font-black" : "text-muted-foreground hover:text-foreground"
                          }`}
                          title="Sobrepor interface e botões nativos do YouTube Shorts"
                        >
                          🔴 Shorts
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setIsFullscreenPreview(true)}
                          className="h-6 px-2 text-[11px] font-bold gap-1 text-zinc-300 hover:text-white hover:bg-zinc-800"
                          title="Expandir Visualização em Tela Cheia"
                        >
                          <Maximize2 className="h-3 w-3 text-primary" /> Fullscreen
                        </Button>
                        <Badge variant="outline" className="text-[10px] font-mono border-primary/30 text-primary py-0">
                          Interativo
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-3 flex-1 flex flex-col items-center justify-center bg-black/40 overflow-hidden min-h-0">
                    <DarkClipsPreviewPlayer
                      previewMode={previewMode}
                      videoUrl={sampleVideoUrl}
                      durationInSeconds={15}
                      profileHeader={profileHeader}
                      headline={headline}
                      videoPlacement={videoPlacement}
                      background={background}
                      watermark={watermark}
                      footer={footer}
                      arrows={isAnyArrowEnabled ? currentArrow : { enabled: false }}
                      arrowsList={isAnyArrowEnabled ? arrowsList : []}
                      isFullscreen={false}
                      onToggleFullscreen={() => setIsFullscreenPreview(true)}
                      onLayerFocus={handleLayerFocus}
                      onUpdateHeaderPadding={(paddingTop) => setProfileHeader((p) => ({ ...p, paddingTop }))}
                      onUpdateHeadline={(updates) => setHeadline((h) => ({ ...h, ...updates }))}
                      onUpdateVideoPlacement={(placement) => setVideoPlacement((p) => ({ ...p, ...placement }))}
                      onUpdateWatermark={(updates) => setWatermark((w) => ({ ...w, ...updates }))}
                      onUpdateFooter={(updates) => setFooter((f) => ({ ...f, ...updates }))}
                      onUpdateArrows={(updates) => handleUpdateSelectedArrow(updates)}
                      onUpdateArrowItem={(index, updates) =>
                        setArrowsList((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, ...updates } : item))
                        )
                      }
                    />
                  </CardContent>

                  {/* Rodapé Clean da Visualização */}
                  <div className="p-2.5 px-3 border-t border-border/40 flex flex-row justify-between items-center bg-card/50 shrink-0">
                    <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                      <Badge variant="outline" className="text-[9px] border-border bg-secondary/30 py-0">
                        1080x1920 (9:16)
                      </Badge>
                      <span className="truncate max-w-[150px] text-[11px] font-medium">{activePreset?.name || "Layout Atual"}</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground">Arraste os elementos no canvas para ajustar</span>
                  </div>
                </Card>
              </div>

            </div>
          )}
          </TabsContent>

          {/* ══════════════════════════════════════════════════════════
              ABA 2: CRIAÇÃO & PRODUÇÃO DOS CLIPES (COM AGENDAMENTO)
          ══════════════════════════════════════════════════════════ */}
          <TabsContent value="creation" className="space-y-6 min-w-0 max-w-full">
            
            {/* Top Active Layout Banner */}
            <div className="p-4 rounded-xl bg-gradient-to-r from-red-950/30 via-secondary/20 to-card border border-red-500/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-bold shadow-inner">
                  🎨
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">Layout Selecionado para Produção:</span>
                    <span className="text-sm font-black text-foreground">{activePreset?.name || "Layout Padrão 9:16"}</span>
                    <Badge variant="outline" className="text-[10px] text-primary border-primary/30">9:16 Vertical</Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Os clipes produzidos receberão automaticamente esta diagramação, cabeçalho e posicionamento de vídeo.
                  </p>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setActiveTab("modeler")}
                className="text-xs font-bold gap-1.5 h-8 border-primary/40 text-primary hover:bg-primary/10 shrink-0"
              >
                <Sliders className="h-3.5 w-3.5" /> Customizar / Trocar Layout
              </Button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start min-w-0 max-w-full">
              
              {/* ── Left Column: Importador, Upload & Extensão (4 cols) ── */}
              <div className="lg:col-span-4 space-y-6 min-w-0 max-w-full">
                
                {/* 1. Direct Video Upload Card */}
                <Card className="border-primary/40 bg-gradient-to-br from-primary/5 to-card shadow-sm">
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
                      <Upload className="h-4 w-4 text-primary" /> Upload Direto de Vídeos
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Envie vídeos (.mp4, .mov, .webm) do seu computador para aplicar o template 9:16 imediatamente.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-2 space-y-3">
                    <input
                      type="file"
                      ref={videoFileInputRef}
                      multiple
                      accept="video/*,.mp4,.mov,.webm,.mkv,.avi"
                      className="hidden"
                      onChange={(e) => handleDirectVideoUpload(e.target.files)}
                    />

                    {/* Drag and Drop Zone */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDraggingVideo(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsDraggingVideo(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDraggingVideo(false);
                        handleDirectVideoUpload(e.dataTransfer.files);
                      }}
                      onClick={() => videoFileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2 ${
                        isDraggingVideo
                          ? "border-primary bg-primary/10 scale-[0.99]"
                          : "border-border/70 hover:border-primary/60 bg-secondary/15 hover:bg-secondary/30"
                      }`}
                    >
                      <div className="p-2.5 rounded-full bg-primary/10 text-primary">
                        {uploadingDirectVideos ? (
                          <Loader2 className="h-6 w-6 animate-spin" />
                        ) : (
                          <Upload className="h-6 w-6" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-bold text-foreground">
                          {uploadingDirectVideos ? "Processando e Sanitizando Vídeo..." : "Arraste seus vídeos ou clique aqui"}
                        </p>
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          Suporta MP4, MOV, WEBM e MKV (Múltiplos arquivos)
                        </p>
                      </div>
                    </div>

                    <Button
                      type="button"
                      onClick={() => videoFileInputRef.current?.click()}
                      disabled={uploadingDirectVideos}
                      className="w-full text-xs font-bold gap-1.5 h-9 bg-primary text-primary-foreground shadow-sm"
                    >
                      {uploadingDirectVideos ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderPlus className="h-3.5 w-3.5" />
                      )}
                      {uploadingDirectVideos ? "Enviando Vídeos..." : "Selecionar Vídeos do Computador 📁"}
                    </Button>

                    <div className="rounded-lg bg-secondary/30 p-2.5 border border-border/40 text-[11px] space-y-1 text-muted-foreground">
                      <p className="font-bold text-foreground flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Sanitização Anti-Shadowban Ativa
                      </p>
                      <p className="text-[10px]">
                        Metadados e assinaturas anteriores são limpos para garantir originalidade nas redes.
                      </p>
                    </div>
                  </CardContent>
                </Card>

                {/* 2. Import Card */}
                <Card className="border-border">
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <Download className="h-4 w-4 text-primary" /> Importar URLs em Lote
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Cole links do Instagram Reels, TikTok, Shorts ou X (um por linha).
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-2 space-y-3">
                    <Textarea
                      placeholder="https://www.instagram.com/reel/...&#10;https://www.tiktok.com/@user/video/...&#10;https://youtube.com/shorts/..."
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      rows={5}
                      className="text-xs font-mono resize-none"
                    />
                    <Button
                      onClick={handleImportUrls}
                      disabled={importingUrls || !urlInput.trim()}
                      className="w-full text-xs font-bold gap-1.5 h-9 bg-primary text-primary-foreground"
                    >
                      {importingUrls ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                      {importingUrls ? "Baixando & Sanitizando..." : "Baixar & Sanitizar Clipes"}
                    </Button>

                    <div className="rounded-lg bg-secondary/30 p-3 border border-border/40 text-[11px] space-y-1 text-muted-foreground">
                      <p className="font-bold text-foreground flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Sanitização Automática Anti-Shadowban
                      </p>
                      <p>Vídeos importados têm metadados EXIF eliminados automaticamente para máxima proteção.</p>
                    </div>
                  </CardContent>
                </Card>

                {/* Extension Install Card */}
                <Card className="border-red-500/20 bg-gradient-to-br from-red-950/10 to-card">
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="text-sm font-bold flex items-center gap-2 text-red-400">
                      <Sparkles className="h-4 w-4" /> Extensão Dark Clips (Vivaldi, Chrome, Edge)
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Minere perfis inteiros de Instagram, TikTok e Shorts com 1 clique direto no navegador.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-2 space-y-3">
                    <a href="/api/extension/download?v=1.3.38" download="dark-clips-extension-v1.3.38.zip" className="block w-full">
                      <Button className="w-full text-xs font-bold gap-1.5 h-9 bg-red-600 hover:bg-red-700 text-white shadow-md shadow-red-600/20">
                        <Download className="h-3.5 w-3.5" /> Baixar Extensão (.ZIP)
                      </Button>
                    </a>

                    <div className="space-y-1.5 text-[11px] text-muted-foreground pt-1">
                      <p className="font-semibold text-foreground">Como instalar em 10 segundos:</p>
                      <ol className="list-decimal list-inside space-y-1 pl-1">
                        <li>Baixe e descompacte o arquivo <code className="text-red-400 font-mono text-[10px]">.zip</code></li>
                        <li>Acesse <code className="text-foreground font-mono text-[10px]">vivaldi://extensions</code> ou <code className="text-foreground font-mono text-[10px]">chrome://extensions</code></li>
                        <li>Ative o <strong>"Modo do desenvolvedor"</strong></li>
                        <li>Clique em <strong>"Carregar desempacotado"</strong> e selecione a pasta!</li>
                      </ol>
                    </div>
                  </CardContent>
                </Card>

              </div>

              {/* ── Center & Right Column: Clipes Minerados & Estúdio de Produção (8 cols) ── */}
              <div className="lg:col-span-8 space-y-6 min-w-0 max-w-full">
                
                {/* 1. Biblioteca de Clipes Minerados */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold flex items-center gap-2">
                        <Video className="h-4 w-4 text-primary" /> Clipes Disponíveis para Produção ({clips.length})
                      </h3>
                      {selectedClipIds.length > 0 && (
                        <Badge className="bg-primary/20 text-primary border border-primary/40 font-bold text-[11px] px-2 py-0.5 animate-in fade-in">
                          {selectedClipIds.length} selecionado(s)
                        </Badge>
                      )}
                      <Button variant="ghost" size="sm" onClick={fetchInitialData} className="h-7 text-xs gap-1 text-muted-foreground hover:text-foreground">
                        <RefreshCw className="h-3 w-3" /> Atualizar
                      </Button>
                    </div>

                    {clips.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={selectAllClips}
                          className="h-7 text-xs font-semibold gap-1.5 border-border/80 hover:border-primary/50 text-foreground hover:bg-primary/10"
                          title="Selecionar todos os clipes da lista"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                          Selecionar Todos ({clips.length})
                        </Button>

                        {selectedClipIds.length > 0 && (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={clearSelectedClips}
                              className="h-7 text-xs font-semibold gap-1 text-zinc-400 hover:text-white hover:bg-zinc-800"
                              title="Desmarcar todos os clipes selecionados"
                            >
                              Desmarcar ({selectedClipIds.length})
                            </Button>

                            <Button
                              size="sm"
                              onClick={() => openBulkModal('publish')}
                              className="h-7 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm animate-pulse"
                            >
                              <Send className="h-3 w-3" />
                              Fila em Massa ({selectedClipIds.length})
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {clips.length === 0 ? (
                    <div className="text-center py-12 border rounded-xl bg-card border-dashed">
                      <Film className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
                      <p className="text-sm font-semibold">Nenhum clipe minerado ainda</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Use o painel ao lado para colar links ou instale a extensão Dark Clips no seu navegador.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-3.5">
                      {clips.map((clip) => {
                        const isSelected = selectedClip?.id === clip.id;
                        const selectIndex = selectedClipIds.indexOf(clip.id);
                        const isMultiSelected = selectIndex !== -1;
                        const queueOrderNumber = selectIndex + 1;
                        const queuedPost = scheduledPosts.find((p) => p.clip_id === clip.id && p.status === 'queued');
                        const isRenderingThis = renderingClipIds.includes(clip.id) || scheduledPosts.some((p) => p.clip_id === clip.id && p.status === 'rendering');
                        const renderedPost = scheduledPosts.find((p) => p.clip_id === clip.id && isValidVideoUrl(p.rendered_video_url));

                        return (
                          <div
                            key={clip.id}
                            className={`group rounded-xl border p-3 bg-card transition-all relative overflow-hidden flex flex-col justify-between ${
                              isMultiSelected
                                ? "border-emerald-500 bg-emerald-500/[0.04] shadow-md shadow-emerald-500/10 ring-2 ring-emerald-500/40"
                                : isSelected
                                ? "border-primary shadow-lg shadow-primary/10 ring-1 ring-primary"
                                : "border-border hover:border-border/80"
                            }`}
                          >
                            <div>
                              {/* Container de Thumbnail com Ações Visuais Claras */}
                              <div 
                                onClick={() => {
                                  setSelectedClip(clip);
                                  if (clip.video_url) setSampleVideoUrl(clip.video_url);
                                  if (isValidVideoUrl(renderedPost?.rendered_video_url)) {
                                    setRenderedUrl(renderedPost!.rendered_video_url!);
                                  } else {
                                    setRenderedUrl(null);
                                  }
                                }}
                                className="aspect-[9/16] max-h-[160px] rounded-lg overflow-hidden bg-zinc-900 border border-border/40 relative mb-2 cursor-pointer group-hover:opacity-95 flex items-center justify-center select-none"
                              >
                                {/* Botão Circular Numerado (1, 2, 3...) de Ordem na Fila */}
                                <button 
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    toggleSelectClip(clip.id);
                                  }}
                                  className={`absolute top-2 left-2 z-20 h-7 w-7 rounded-full flex items-center justify-center transition-all shadow-md backdrop-blur-md cursor-pointer select-none active:scale-90 ${
                                    isMultiSelected
                                      ? "bg-emerald-500 text-black font-black text-xs ring-2 ring-white border border-emerald-400 shadow-emerald-950/60 scale-105"
                                      : "bg-black/60 hover:bg-black/90 text-white/70 hover:text-white border-2 border-white/70 hover:border-white hover:scale-110"
                                  }`}
                                  title={isMultiSelected ? `Item #${queueOrderNumber} na fila de produção (clique para desmarcar)` : "Clique para selecionar este clipe para a fila"}
                                >
                                  {isMultiSelected ? (
                                    <span className="font-extrabold text-xs leading-none">{queueOrderNumber}</span>
                                  ) : (
                                    <span className="text-[11px] font-bold text-white/60 leading-none group-hover:text-white">+</span>
                                  )}
                                </button>

                                {clip.thumbnail_url ? (
                                  <img 
                                    src={clip.thumbnail_url} 
                                    alt={clip.author_handle || "Thumb"} 
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover" 
                                    onError={(e) => {
                                      (e.currentTarget as HTMLElement).style.display = 'none';
                                    }}
                                  />
                                ) : null}
                                <div className="absolute inset-0 -z-1 flex flex-col items-center justify-center text-muted-foreground p-2 text-center bg-gradient-to-b from-zinc-800 to-zinc-950">
                                  <Play className="h-6 w-6 text-primary/80 mb-1" />
                                  <span className="text-[9px] font-bold text-zinc-400 truncate max-w-full">
                                    {clip.author_handle || "Vídeo"}
                                  </span>
                                </div>

                                {/* Duração no canto inferior direito */}
                                <Badge className="absolute bottom-1.5 right-1.5 text-[9px] px-1 py-0 bg-black/80 font-mono z-10">
                                  {clip.duration}s
                                </Badge>

                                {/* Rede / Origem no canto inferior esquerdo */}
                                {clip.original_url && clip.original_url.startsWith('http') ? (
                                  <a
                                    href={clip.original_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="absolute bottom-1.5 left-1.5 z-10"
                                    title={`Abrir publicação original (${clip.platform})`}
                                  >
                                    <Badge 
                                      variant="secondary" 
                                      className={`text-[8px] px-1.5 py-0 uppercase hover:bg-zinc-700/90 cursor-pointer flex items-center gap-1 border border-white/10 ${
                                        clip.platform === 'upload' ? 'bg-primary/20 text-primary border-primary/40' : ''
                                      }`}
                                    >
                                      {clip.platform === 'upload' ? '📁 UPLOAD' : clip.platform}
                                      <ExternalLink className="h-2 w-2 opacity-70" />
                                    </Badge>
                                  </a>
                                ) : (
                                  <Badge 
                                    variant="secondary" 
                                    className={`absolute bottom-1.5 left-1.5 z-10 text-[8px] px-1 py-0 uppercase ${
                                      clip.platform === 'upload' ? 'bg-primary/20 text-primary border-primary/40' : ''
                                    }`}
                                  >
                                    {clip.platform === 'upload' ? '📁 UPLOAD' : clip.platform}
                                  </Badge>
                                )}

                                {/* Badges de Status no Canto Superior Direito */}
                                {queuedPost ? (
                                  <Badge className="absolute top-2 right-2 text-[8px] px-1.5 py-0.5 bg-amber-500 text-black font-bold shadow-sm animate-pulse z-10">
                                    🕒 NA FILA #{queuedPost.queue_order || ''}
                                  </Badge>
                                ) : isRenderingThis ? (
                                  <Badge className="absolute top-2 right-2 text-[8px] px-1.5 py-0.5 bg-blue-600 text-white font-bold shadow-sm animate-pulse z-10">
                                    ⚙️ PROCESSANDO
                                  </Badge>
                                ) : isValidVideoUrl(renderedPost?.rendered_video_url) ? (
                                  <Badge className="absolute top-2 right-2 text-[8px] px-1.5 py-0.5 bg-emerald-600 text-white font-bold shadow-sm z-10">
                                    ✓ PRONTO
                                  </Badge>
                                ) : null}
                              </div>

                              <div className="flex items-center justify-between gap-1.5 mt-0.5">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="font-bold text-xs truncate text-primary">{clip.author_handle || clip.author_name}</p>
                                  {isMultiSelected && (
                                    <Badge className="h-4 px-1.5 text-[9px] font-black bg-emerald-500 text-black border-none shrink-0 shadow-xs">
                                      #{queueOrderNumber} na Fila
                                    </Badge>
                                  )}
                                </div>
                                {clip.original_url && clip.original_url.startsWith('http') && (
                                  <a
                                    href={clip.original_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="inline-flex items-center gap-1 text-[10px] text-zinc-300 hover:text-white bg-zinc-800/90 hover:bg-zinc-700/90 px-1.5 py-0.5 rounded border border-border/50 transition-colors shrink-0 font-medium"
                                    title="Abrir post/vídeo original na plataforma em nova aba"
                                  >
                                    <ExternalLink className="h-2.5 w-2.5 text-primary" />
                                    <span>Original</span>
                                  </a>
                                )}
                              </div>

                              {clip.original_caption ? (
                                <p className="text-[10px] text-muted-foreground line-clamp-2 mt-0.5">
                                  {clip.original_caption}
                                </p>
                              ) : clip.original_url && clip.original_url.startsWith('http') ? (
                                <a
                                  href={clip.original_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="text-[10px] text-muted-foreground hover:text-primary underline line-clamp-1 mt-0.5 block truncate"
                                  title={clip.original_url}
                                >
                                  {clip.original_url}
                                </a>
                              ) : null}

                              {clip.remodel_data?.headline_main ? (
                                <div className="mt-1.5 p-1.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-[10px] text-amber-300 font-semibold line-clamp-2 leading-tight">
                                  ✨ {clip.remodel_data.headline_main}
                                </div>
                              ) : null}
                            </div>

                            <div className="mt-3 pt-2 border-t border-border/40 space-y-2">
                              {/* Linha 1: Ações Principais (Estúdio + Produzir) */}
                              <div className="flex items-center gap-1.5">
                                {/* Botão de Abrir no Estúdio */}
                                <Button 
                                  size="sm" 
                                  variant={isSelected ? "default" : "outline"} 
                                  onClick={() => {
                                    setSelectedClip(clip);
                                    if (clip.video_url) setSampleVideoUrl(clip.video_url);
                                    if (isValidVideoUrl(renderedPost?.rendered_video_url)) {
                                      setRenderedUrl(renderedPost!.rendered_video_url!);
                                    } else {
                                      setRenderedUrl(null);
                                    }
                                    if (clip.remodel_data?.headline_main) {
                                      setHeadline((h) => ({
                                        ...h,
                                        mainText: clip.remodel_data!.headline_main!,
                                        subText: clip.remodel_data!.headline_sub || h.subText,
                                      }));
                                      if (clip.remodel_data.cta_text && footer.showFooter) {
                                        setFooter((f) => ({ ...f, text: clip.remodel_data!.cta_text! }));
                                      }
                                      if (clip.remodel_data.post_caption) setPostCaption(clip.remodel_data.post_caption);
                                      if (clip.remodel_data.hashtags) setPostHashtags(clip.remodel_data.hashtags);
                                    }
                                    if ((clip.remodel_data as any)?.detected_crop) {
                                      const dc = (clip.remodel_data as any).detected_crop;
                                      setVideoPlacement((v) => ({
                                        ...v,
                                        cropTop: typeof dc.crop_top === 'number' ? dc.crop_top : v.cropTop,
                                        cropBottom: typeof dc.crop_bottom === 'number' ? dc.crop_bottom : v.cropBottom,
                                        aspectRatio: v.aspectRatio === "stage" ? "stage" : (dc.aspect_ratio || v.aspectRatio),
                                        fitMode: "cover",
                                      }));
                                    } else {
                                      handleAutoDetectCrop(clip, true);
                                    }
                                  }}
                                  className="flex-1 text-[11px] h-7 font-bold truncate min-w-0"
                                  title="Abrir este clipe no Estúdio de Produção abaixo para personalizar layout e agendar individualmente"
                                >
                                  {isSelected ? "🎨 No Estúdio ✓" : "🎨 Abrir no Estúdio"}
                                </Button>

                                {isValidVideoUrl(renderedPost?.rendered_video_url) ? (
                                  <DarkClipsVideoModal
                                    videoUrl={renderedPost!.rendered_video_url!}
                                    title={clip.author_handle || "Dark Clip 9:16"}
                                  />
                                ) : (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setSelectedClip(clip);
                                      if (clip.video_url) setSampleVideoUrl(clip.video_url);
                                      handleRender(clip);
                                    }}
                                    disabled={isRendering || renderingClipIds.includes(clip.id)}
                                    className={`text-[11px] h-7 px-2.5 font-bold transition-all shrink-0 ${
                                      renderingClipIds.includes(clip.id)
                                        ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 cursor-wait opacity-90"
                                        : "text-red-400 border border-red-500/30 hover:bg-red-500/10"
                                    }`}
                                    title="Produzir clipe com o layout ativo"
                                  >
                                    {renderingClipIds.includes(clip.id) ? (
                                      <div className="flex items-center gap-1">
                                        <Loader2 className="h-3 w-3 animate-spin text-amber-400" />
                                        <span>Produzindo...</span>
                                      </div>
                                    ) : (
                                      "🎬 Produzir"
                                    )}
                                  </Button>
                                )}
                              </div>

                              {/* Linha 2: Barra de Utilidades (Re-produzir, Link original, Settings, Excluir) */}
                              <div className="flex items-center justify-between gap-1 text-muted-foreground pt-0.5">
                                {isValidVideoUrl(renderedPost?.rendered_video_url) ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      setSelectedClip(clip);
                                      if (clip.video_url) setSampleVideoUrl(clip.video_url);
                                      handleRender(clip);
                                    }}
                                    disabled={isRendering || renderingClipIds.includes(clip.id)}
                                    className="h-6 text-[10px] px-2 gap-1 text-zinc-400 hover:text-red-400 hover:bg-red-950/20 font-semibold shrink-0"
                                    title="Renderizar novamente este clipe com novo layout"
                                  >
                                    {renderingClipIds.includes(clip.id) ? (
                                      <>
                                        <Loader2 className="h-2.5 w-2.5 animate-spin text-amber-400" />
                                        <span>Renderizando...</span>
                                      </>
                                    ) : (
                                      <>
                                        <RefreshCw className="h-2.5 w-2.5" />
                                        <span>Re-produzir</span>
                                      </>
                                    )}
                                  </Button>
                                ) : (
                                  <span className="text-[10px] text-zinc-500 pl-1 font-mono">
                                    {clip.duration ? `${clip.duration}s` : '9:16'}
                                  </span>
                                )}

                                <div className="flex items-center gap-1 ml-auto shrink-0">
                                  {clip.original_url && clip.original_url.startsWith('http') && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      asChild
                                      className="h-6 w-6 p-0 text-zinc-400 hover:text-white hover:bg-zinc-800"
                                      title={`Abrir vídeo original (${clip.platform})`}
                                    >
                                      <a
                                        href={clip.original_url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <ExternalLink className="h-3 w-3" />
                                      </a>
                                    </Button>
                                  )}

                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      setSelectedClip(clip);
                                      if (clip.video_url) setSampleVideoUrl(clip.video_url);
                                      setIsEditingLayout(true);
                                      setActiveTab('modeler');
                                      toast.info('Clipe carregado no Canvas para ajuste temporário!');
                                    }}
                                    className="h-6 w-6 p-0 text-zinc-400 hover:text-white hover:bg-zinc-800"
                                    title="Ajustar visual e posicionamento temporário deste clipe"
                                  >
                                    <Settings className="h-3 w-3" />
                                  </Button>

                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteClip(clip.id);
                                    }}
                                    className="h-6 w-6 p-0 text-red-400/80 hover:text-red-400 hover:bg-red-950/20"
                                    title="Excluir este clipe da lista"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. Estúdio de Produção & Agendamento Integrado do Clipe Selecionado */}
                {selectedClip && (
                  <Card className="border-border/80 shadow-md">
                    <CardHeader className="p-4 pb-3 border-b border-border/40">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <CardTitle className="text-sm font-bold flex items-center gap-2">
                              <Film className="h-4 w-4 text-primary" /> Estúdio de Produção: {selectedClip.author_handle || selectedClip.author_name}
                            </CardTitle>
                            {selectedClip.original_url && selectedClip.original_url.startsWith('http') && (
                              <a
                                href={selectedClip.original_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 px-2 py-0.5 rounded-md border border-border/50 font-medium transition-colors"
                                title="Abrir vídeo original em nova aba"
                              >
                                <ExternalLink className="h-3 w-3 text-primary" />
                                <span>Ver Original ({selectedClip.platform})</span>
                              </a>
                            )}
                          </div>
                          <CardDescription className="text-xs">
                            Renderize o vídeo em 1080x1920 e agende para suas redes sociais. O gancho viral é gerado de forma 100% automática a partir do vídeo original.
                          </CardDescription>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            onClick={() => handleRender()}
                            disabled={isRendering}
                            className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs gap-1.5 h-8 shadow-sm"
                          >
                            {isRendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Film className="h-3.5 w-3.5" />}
                            {isRendering ? "Renderizando..." : "Renderizar Clipe 9:16"}
                          </Button>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="p-4 space-y-6">
                      {/* 1. Banner de Vídeo Produzido / Status de Renderização */}
                      {renderedUrl ? (
                        <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-950/30 via-card to-card border border-emerald-500/40 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
                              <Film className="h-6 w-6" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="text-sm font-bold text-foreground">Vídeo 9:16 Renderizado e Pronto! 🎉</h4>
                                <Badge className="text-[10px] bg-emerald-600 text-white font-bold">1080x1920 MP4</Badge>
                              </div>
                              <p className="text-xs text-muted-foreground mt-0.5">
                                Diagramação com layout, ganchos dinâmicos e vídeo já foram compilados em alta definição.
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                            <DarkClipsVideoModal
                              videoUrl={renderedUrl}
                              title={headline.mainText || selectedClip.author_handle || "Dark Clip 9:16"}
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleRender(selectedClip)}
                              disabled={isRendering || renderingClipIds.includes(selectedClip.id)}
                              className="h-7 text-[10px] gap-1 font-semibold text-zinc-300 hover:text-white"
                              title="Renderizar novamente este clipe"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Re-renderizar
                            </Button>
                          </div>
                        </div>
                      ) : isRendering && selectedClip && renderingClipIds.includes(selectedClip.id) ? (
                        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center gap-3 animate-pulse">
                          <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
                          <div>
                            <h4 className="text-xs font-bold text-amber-300">Renderização em andamento no Remotion...</h4>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              Compilando frames em 1080x1920. Assim que terminar, a prévia e opções de download aparecerão aqui.
                            </p>
                          </div>
                        </div>
                      ) : null}

                      {/* Painel de Agendamento & Publicação Automática */}
                      <div className="space-y-4">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-primary" />
                          <h4 className="text-xs font-bold">Agendamento & Publicação Automática</h4>
                        </div>

                        {/* Destination Accounts */}
                        <div>
                          <Label className="text-xs font-semibold">Redes de Destino</Label>
                          <div className="flex flex-wrap gap-2 mt-2">
                            {["tiktok", "instagram", "facebook", "youtube", "pinterest", "kwai", "threads", "telegram"].map((plat) => {
                              const isChecked = targetAccounts.includes(plat);
                              const isConnected = !!connectedPlatforms[plat];
                              const isExpired = !!expiredPlatforms[plat];
                              const platLabels: Record<string, string> = {
                                tiktok: "TikTok",
                                instagram: "Instagram Reels",
                                facebook: "Facebook Reels",
                                youtube: "YouTube Shorts",
                                pinterest: "Pinterest",
                                kwai: "Kwai",
                                threads: "Threads",
                                telegram: "Telegram"
                              };
                              return (
                                <button
                                  key={plat}
                                  type="button"
                                  onClick={() => {
                                    if (!isConnected) {
                                      toast.info(`${platLabels[plat]} não está conectada. Acesse Credenciais para conectar.`);
                                      return;
                                    }
                                    if (isExpired) {
                                      toast.warning(`Sessão de ${platLabels[plat]} expirada! Reconecte em Credenciais.`);
                                    }
                                    if (isChecked) {
                                      setTargetAccounts((prev) => prev.filter((id) => id !== plat));
                                    } else {
                                      setTargetAccounts((prev) => [...prev, plat]);
                                      if (plat === 'facebook' && facebookPages.length === 0) {
                                        handleSyncFacebookPages();
                                      }
                                    }
                                  }}
                                  title={isExpired ? `${platLabels[plat]} (Sessão Expirada - Reconecte em Credenciais)` : isConnected ? `${platLabels[plat]} (Conectada)` : `${platLabels[plat]} (Desconectada - acesse Credenciais)`}
                                  className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 ${
                                    isExpired
                                      ? isChecked
                                        ? "bg-amber-500/20 text-amber-300 border-amber-500/60 ring-1 ring-amber-500/40"
                                        : "bg-amber-500/10 text-amber-400 border-amber-500/30 hover:border-amber-500/50"
                                      : !isConnected
                                      ? "opacity-35 cursor-not-allowed border-dashed bg-secondary/10 text-muted-foreground/60 hover:opacity-50"
                                      : isChecked
                                      ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                      : "bg-secondary/40 text-foreground border-border hover:border-primary/50"
                                  }`}
                                >
                                  {isChecked && <Check className="h-3 w-3" />}
                                  {isExpired && <span className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-ping inline-block mr-0.5" />}
                                  {isConnected && !isExpired && !isChecked && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 inline-block mr-0.5" />}
                                  {platLabels[plat]}
                                  {isExpired ? (
                                    <span className="text-[9px] font-bold text-amber-400 ml-0.5">(Expirado ⚠️)</span>
                                  ) : !isConnected ? (
                                    <span className="text-[9px] font-normal text-muted-foreground ml-0.5">(Off)</span>
                                  ) : null}
                                </button>
                              );
                            })}
                          </div>
                          {targetAccounts.includes("facebook") && (
                            <div className="mt-3 p-3 rounded-xl border border-blue-500/30 bg-blue-500/[0.05] space-y-2 animate-in fade-in">
                              <div className="flex items-center justify-between">
                                <Label className="text-xs font-bold text-blue-400 flex items-center gap-1.5">
                                  🚩 Publicar na Página do Facebook:
                                </Label>
                                <div className="flex items-center gap-2">
                                  <span className="text-[10px] text-muted-foreground font-semibold">
                                    {loadingFbPages 
                                      ? "Sincronizando..." 
                                      : facebookPages.length > 0 
                                      ? `${facebookPages.length} páginas detectadas` 
                                      : 'Nenhuma página carregada'}
                                  </span>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    type="button"
                                    disabled={loadingFbPages}
                                    onClick={handleSyncFacebookPages}
                                    className="h-5 text-[10px] px-1.5 text-blue-400 hover:text-blue-300 font-semibold gap-1"
                                    title="Sincronizar páginas do Facebook"
                                  >
                                    <RefreshCw className={`h-2.5 w-2.5 ${loadingFbPages ? 'animate-spin' : ''}`} />
                                    {loadingFbPages ? 'Atualizando...' : 'Atualizar'}
                                  </Button>
                                </div>
                              </div>
                              {loadingFbPages ? (
                                <div className="text-[11px] text-blue-400 bg-blue-500/10 p-2.5 rounded-lg border border-blue-500/20 flex items-center gap-2">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />
                                  <span>Buscando páginas da sua conta do Facebook...</span>
                                </div>
                              ) : facebookPages.length > 0 ? (
                                <select
                                  value={selectedFacebookPage}
                                  onChange={(e) => setSelectedFacebookPage(e.target.value)}
                                  className="w-full h-9 px-3 bg-background border border-blue-500/40 rounded-lg text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-blue-500/50 cursor-pointer"
                                >
                                  {facebookPages.map((pg) => (
                                    <option key={pg.id} value={pg.id}>
                                      {pg.name} (ID: {pg.id})
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <div className="text-[11px] text-amber-400/90 bg-amber-500/10 p-2 rounded-lg border border-amber-500/20 flex items-center justify-between">
                                  <span>Nenhuma página sincronizada encontrada.</span>
                                  <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    type="button"
                                    disabled={loadingFbPages}
                                    className="h-6 text-[10px] px-2 text-blue-400 hover:text-blue-300 font-bold"
                                    onClick={handleSyncFacebookPages}
                                  >
                                    Carregar Páginas
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Seletor Multi-Contas para plataformas conectadas (alinhado entre Residencial e VPS) */}
                          {targetAccounts.map((plat) => {
                            const platAccounts = multiAccounts.filter((a) => a.platform === plat && a.connected);
                            if (platAccounts.length === 0) return null;

                            const platLabelsMap: Record<string, string> = {
                              tiktok: "TikTok",
                              instagram: "Instagram Reels",
                              facebook: "Facebook Reels",
                              youtube: "YouTube Shorts",
                              pinterest: "Pinterest",
                              kwai: "Kwai",
                              threads: "Threads",
                              telegram: "Telegram",
                            };
                            const platName = platLabelsMap[plat] || plat;
                            const defaultVal = platAccounts.length > 1 ? "all" : platAccounts[0].id;
                            const currentSelection = selectedAccountsByPlatform[plat] || defaultVal;

                            return (
                              <div key={`multi-acc-select-${plat}`} className="mt-2.5 p-2.5 rounded-xl border border-primary/30 bg-primary/[0.04] space-y-1.5 animate-in fade-in">
                                <div className="flex items-center justify-between">
                                  <Label className="text-xs font-bold text-primary flex items-center gap-1.5">
                                    👥 Conta de Postagem ({platName}):
                                  </Label>
                                  <span className="text-[10px] text-muted-foreground font-semibold">
                                    {platAccounts.length} {platAccounts.length === 1 ? "conta conectada" : "contas conectadas"}
                                  </span>
                                </div>
                                <select
                                  value={currentSelection}
                                  onChange={(e) => setSelectedAccountsByPlatform((prev) => ({ ...prev, [plat]: e.target.value }))}
                                  className="w-full h-8 px-2.5 bg-background border border-primary/40 rounded-lg text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/50 cursor-pointer"
                                >
                                  {platAccounts.length > 1 && (
                                    <option value="all">🚀 Publicar em TODAS as contas de {platName} ({platAccounts.length})</option>
                                  )}
                                  {platAccounts.map((acc) => {
                                    const modeTag =
                                      acc.publishMode === "extension"
                                        ? " · [Residencial]"
                                        : acc.publishMode === "vps"
                                        ? " · [VPS]"
                                        : acc.localProfile
                                        ? " · [Perfil Local]"
                                        : "";
                                    const connectedAs = acc.extra?.connectedAs as string | undefined;
                                    const connectedEmail = acc.extra?.connectedEmail as string | undefined;
                                    const rawName = acc.name || acc.accountName || "";
                                    const isGeneric =
                                      !rawName ||
                                      /^(?:instagram reels|instagram|tiktok|facebook reels|facebook|youtube shorts|youtube)\s*(?:#\d+|\(principal\)|\(default\))$/i.test(rawName.trim());
                                    const primaryLabel =
                                      connectedAs && (acc.id === "default" || isGeneric)
                                        ? connectedAs
                                        : rawName || connectedAs || (acc.id !== "default" ? `@${acc.id}` : "Conta Principal");
                                    const extraTag =
                                      connectedEmail
                                        ? ` (${connectedEmail})`
                                        : connectedAs && connectedAs !== primaryLabel
                                        ? ` (${connectedAs})`
                                        : acc.id !== "default" && `@${acc.id}` !== primaryLabel && acc.id !== primaryLabel
                                        ? ` (@${acc.id})`
                                        : "";
                                    return (
                                      <option key={acc.id} value={acc.id}>
                                        {primaryLabel}{extraTag}{modeTag}
                                      </option>
                                    );
                                  })}
                                </select>
                              </div>
                            );
                          })}

                          {targetAccounts.length === 0 && (
                            <div className="mt-2.5 p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs flex items-center justify-between gap-2 animate-in fade-in">
                              <div className="flex items-center gap-2">
                                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                                <span>Nenhuma rede selecionada. Clique nas redes conectadas acima para definir onde publicar.</span>
                              </div>
                              <a href="/credentials" className="text-primary underline text-[11px] font-semibold shrink-0">
                                Credenciais 🔗
                              </a>
                            </div>
                          )}
                        </div>

                        {/* Date & Time */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <Label className="text-xs font-semibold">Data da Postagem</Label>
                            <Input
                              type="date"
                              value={scheduleDate}
                              onChange={(e) => setScheduleDate(e.target.value)}
                              className="h-8 text-xs mt-1"
                            />
                          </div>
                          <div>
                            <Label className="text-xs font-semibold">Horário</Label>
                            <Input
                              type="time"
                              value={scheduleTime}
                              onChange={(e) => setScheduleTime(e.target.value)}
                              className="h-8 text-xs mt-1"
                            />
                          </div>
                        </div>

                        {/* Post Caption & Hashtags */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <Label className="text-xs font-semibold">Legenda do Post</Label>
                            <Textarea
                              value={postCaption}
                              onChange={(e) => setPostCaption(e.target.value)}
                              placeholder="Escreva ou gere com IA a legenda envolvente..."
                              rows={3}
                              className="text-xs mt-1 resize-none"
                            />
                          </div>
                          <div>
                            <Label className="text-xs font-semibold">Hashtags</Label>
                            <Input
                              value={postHashtags.join(" ")}
                              onChange={(e) => setPostHashtags(e.target.value.split(" ").filter(Boolean))}
                              className="h-8 text-xs mt-1 font-mono text-primary"
                            />
                          </div>
                        </div>

                        {/* Alerta de contas com sessão expirada selecionadas */}
                        {targetAccounts.some((p) => expiredPlatforms[p]) && (
                          <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 flex items-center justify-between text-xs text-amber-200 animate-in fade-in">
                            <div className="flex items-center gap-2">
                              <span className="text-sm">⚠️</span>
                              <span>
                                A conta <strong>{targetAccounts.filter((p) => expiredPlatforms[p]).map((p) => p === "facebook" ? "Facebook Reels" : p).join(", ")}</strong> está com sessão expirada!
                              </span>
                            </div>
                            <a
                              href="/credentials"
                              className="text-xs font-bold px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 flex items-center gap-1 shrink-0 transition-colors"
                            >
                              Reconectar em Credenciais 🔗
                            </a>
                          </div>
                        )}

                        {/* Seletor rápido: Extensão Residencial vs Servidor VPS */}
                        <SocialAgentPanel compact />

                        {/* Dispatch Actions */}
                        <div className="flex gap-3 pt-2">
                          <Button
                            disabled={isPublishingNow}
                            onClick={() => handleSchedulePost(false)}
                            className="flex-1 text-xs font-bold gap-1.5 h-9 disabled:opacity-50"
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            Agendar Postagem
                          </Button>
                          <Button
                            variant="secondary"
                            disabled={isPublishingNow}
                            onClick={() => handleSchedulePost(true)}
                            className="flex-1 text-xs font-bold gap-1.5 h-9 bg-emerald-600 hover:bg-emerald-700 text-white border-none disabled:opacity-60 shadow-sm"
                          >
                            {isPublishingNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                            {isPublishingNow ? "Despachando..." : "Publicar Agora"}
                          </Button>
                        </div>
                      </div>

                    </CardContent>
                  </Card>
                )}

                {/* 3. Histórico de Produções & Processos (Dark Clips) */}
                <Card className="border-emerald-500/20 shadow-md">
                  <CardHeader className="p-4 pb-3 border-b border-border/40 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold flex items-center gap-2">
                        <History className="h-4 w-4 text-emerald-400" /> HISTÓRICO DE PRODUÇÕES & PROCESSOS ({scheduledPosts.length})
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Acompanhe o status de renderização no Remotion, assista às prévias geradas em 1080x1920 e agende suas postagens.
                      </CardDescription>
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => fetchInitialData()}
                      className="h-7 text-xs gap-1.5 border-border/60 hover:bg-secondary/40 font-semibold"
                      title="Atualizar lista de produções"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Atualizar
                    </Button>
                  </CardHeader>

                  <CardContent className="p-4 space-y-4">
                    {/* Monitor de Fila Ativa */}
                    {(() => {
                      const queuedPosts = scheduledPosts.filter((p) => p.status === 'queued');
                      const activeRenderPost = scheduledPosts.find((p) => (p.status as string) === 'rendering');
                      if (queuedPosts.length === 0 && !activeRenderPost) return null;

                      return (
                        <div className="p-3.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-inner animate-in fade-in">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
                              </span>
                              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
                                <ListOrdered className="h-3.5 w-3.5 text-amber-400" />
                                Fila de Produção Ativa ({queuedPosts.length} na espera{activeRenderPost ? ', 1 em processamento' : ''})
                              </h4>
                            </div>
                            <p className="text-[11px] text-zinc-300">
                              Processamento seguro sequencial (1 por vez) para máxima estabilidade e proteção contra bloqueios de redes.
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleQueueAction(isQueuePausedUI ? 'resume' : 'pause')}
                              className="h-7 text-xs font-semibold border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
                            >
                              {isQueuePausedUI ? (
                                <>
                                  <Play className="h-3 w-3 mr-1 fill-current" />
                                  Retomar Fila
                                </>
                              ) : (
                                <>
                                  <Pause className="h-3 w-3 mr-1" />
                                  Pausar Fila
                                </>
                              )}
                            </Button>

                            {queuedPosts.length > 0 && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleQueueAction('clear')}
                                className="h-7 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/30"
                                title="Limpar itens pendentes na fila"
                              >
                                Limpar Fila ({queuedPosts.length})
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {scheduledPosts.length === 0 ? (
                      <div className="text-center py-10 border rounded-xl bg-card/50 border-dashed">
                        <History className="h-8 w-8 mx-auto text-muted-foreground mb-2 opacity-40" />
                        <p className="text-xs font-semibold text-muted-foreground">Nenhuma produção registrada ainda.</p>
                        <p className="text-[11px] text-muted-foreground/80 mt-1">
                          Clique em &quot;🎬 Produzir&quot; em qualquer clipe acima para iniciar a renderização no Remotion.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {scheduledPosts.map((post) => {
                          const isQueued = post.status === "queued";
                          const isPublished = post.status === "published";
                          const isPublishing = post.status === "publishing";
                          const isRendered = (post.status as string) === "rendered" || (post.status as string) === "completed";
                          const isRendering = (post.status as string) === "rendering";
                          const isFailed = post.status === "failed" || (post.status as string) === "error";
                          const renderDurationLabel =
                            post.remodel_data?.render_duration_label ||
                            (isRendering && post.created_at
                              ? computeRenderTiming({ createdAt: post.created_at, startedAt: post.created_at }).totalDeliveryLabel
                              : null);

                          return (
                            <div
                              key={post.id}
                              className="p-3.5 rounded-xl border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm hover:border-border/90 transition-all"
                            >
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="font-bold text-xs truncate text-foreground">{post.title || "Dark Clip Meme"}</p>
                                  {post.remodel_data?.headline_main && post.remodel_data.headline_main !== post.title && (
                                    <span className="text-[11px] text-amber-400 font-semibold truncate max-w-xs">
                                      ✨ {post.remodel_data.headline_main}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                                  <span>
                                    {post.created_at ? new Date(post.created_at).toLocaleString("pt-BR") : post.scheduled_at ? new Date(post.scheduled_at).toLocaleString("pt-BR") : "Recentemente"}
                                  </span>
                                  {post.error_message && (
                                    <span className="text-red-400 truncate max-w-sm flex items-center gap-1 flex-wrap" title={post.error_message}>
                                      <span>• Erro: {post.error_message}</span>
                                      {(post.error_message.toLowerCase().includes("expirou") || post.error_message.toLowerCase().includes("sessão") || post.error_message.toLowerCase().includes("session")) && (
                                        <a
                                          href="/credentials"
                                          className="text-amber-400 hover:text-amber-300 font-bold underline ml-1 inline-flex items-center gap-0.5"
                                        >
                                          [Reconectar 🔗]
                                        </a>
                                      )}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                                {renderDurationLabel && renderDurationLabel !== "—" && (
                                  <Badge variant="outline" className="text-[10px] gap-1 text-muted-foreground">
                                    <Clock className="h-3 w-3" />
                                    {isRendering ? `Renderizando: ${renderDurationLabel}` : `Entrega: ${renderDurationLabel}`}
                                  </Badge>
                                )}
                                {isQueued ? (
                                  <Badge variant="secondary" className="text-[10px] uppercase font-bold text-amber-300 bg-amber-500/10 border border-amber-500/30 flex items-center gap-1 animate-pulse">
                                    <Clock className="h-3 w-3 text-amber-400" />
                                    Na Fila {post.queue_order ? `#${post.queue_order}` : ''}
                                  </Badge>
                                ) : isPublished ? (
                                  <Badge className="text-[10px] uppercase bg-emerald-600 hover:bg-emerald-600 text-white font-bold flex items-center gap-1">
                                    <Check className="h-3 w-3" /> Publicado
                                  </Badge>
                                ) : isPublishing ? (
                                  <Badge className="text-[10px] uppercase bg-blue-500/20 text-blue-400 border border-blue-500/30 font-bold animate-pulse flex items-center gap-1">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Publicando...
                                  </Badge>
                                ) : isRendered ? (
                                  <Badge className="text-[10px] uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-bold">
                                    ✓ Concluído
                                  </Badge>
                                ) : isRendering ? (
                                  <Badge className="text-[10px] uppercase bg-amber-500/20 text-amber-400 border border-amber-500/30 font-bold animate-pulse flex items-center gap-1">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    Renderizando...
                                  </Badge>
                                ) : isFailed ? (
                                  <Badge variant="destructive" className="text-[10px] uppercase font-bold">
                                    ❌ Falhou
                                  </Badge>
                                ) : (
                                  <Badge variant="secondary" className="text-[10px] uppercase font-bold text-purple-300 bg-purple-900/30 border border-purple-500/30">
                                    🕒 Agendado
                                  </Badge>
                                )}

                                {/* Arquivar / Privar post publicado */}
                                {isPublished && (
                                  <ArchivePostButton
                                    postId={post.id}
                                    defaultPlatform={
                                      (Array.isArray(post.target_accounts) &&
                                      ["instagram", "tiktok", "facebook", "youtube"].includes(String(post.target_accounts[0]).toLowerCase())
                                        ? String(post.target_accounts[0]).toLowerCase()
                                        : "instagram") as "instagram" | "tiktok" | "facebook" | "youtube"
                                    }
                                    label="Arquivar"
                                  />
                                )}

                                {/* Assistir Prévia do Vídeo MP4 */}
                                {isValidVideoUrl(post.rendered_video_url) && (
                                  <DarkClipsVideoModal
                                    videoUrl={post.rendered_video_url!}
                                    title={post.title || "Dark Clip 9:16"}
                                  />
                                )}

                                {/* Carregar no Estúdio de Agendamento */}
                                {isValidVideoUrl(post.rendered_video_url) && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      if (post.rendered_video_url) {
                                        setRenderedUrl(post.rendered_video_url);
                                      }
                                      if (post.title) {
                                        setHeadline((h) => ({ ...h, mainText: post.title || h.mainText }));
                                      }
                                      const postCap = post.remodel_data?.post_caption || post.remodel_data?.caption;
                                      if (postCap) {
                                        setPostCaption(postCap);
                                      }
                                      if (post.remodel_data?.hashtags) {
                                        setPostHashtags(post.remodel_data.hashtags);
                                      }
                                      toast.info("Vídeo carregado no Estúdio de Produção para agendamento/publicação!");
                                    }}
                                    className="h-7 text-[10px] gap-1 font-semibold border-primary/40 text-primary hover:bg-primary/10"
                                    title="Carregar este vídeo no Estúdio de Produção para agendar"
                                  >
                                    <Send className="h-3 w-3" />
                                    Usar no Estúdio
                                  </Button>
                                )}

                                {/* Excluir postagem da fila/histórico */}
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => handleDeletePost(post.id)}
                                  className="h-7 w-7 text-red-400/80 hover:text-red-400 hover:bg-red-950/20"
                                  title="Excluir do histórico"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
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
          </TabsContent>

          {/* ══════════════════════════════════════════════════════════
              ABA 3: CLIPPER PILOTO V4 (DUAL-ZOOM + ELEVEN V3 + AUTO-POST)
          ══════════════════════════════════════════════════════════ */}
          <TabsContent value="clipper" className="space-y-6 min-w-0 max-w-full">
            <DarkClipsClipperTab />
          </TabsContent>

        </Tabs>

        {/* ── Save Layout Dialog ── */}
        <Dialog open={isSaveLayoutDialogOpen} onOpenChange={setIsSaveLayoutDialogOpen}>
          <DialogContent className="sm:max-w-[425px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Layers className="h-5 w-5 text-primary" /> Salvar Modelo de Layout 9:16
              </DialogTitle>
              <DialogDescription className="text-xs">
                Salve este modelo visual com todos os estilos de cabeçalho, tipografia, enquadramento e marca d'água para reutilizar em todos os seus clipes.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Nome do Layout / Template</Label>
                <Input
                  value={layoutNameInput}
                  onChange={(e) => setLayoutNameInput(e.target.value)}
                  placeholder="Ex: Viral Minimalista, Dark Podcast, Humor..."
                  className="text-xs"
                  autoFocus
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Switch
                  checked={isDefaultLayoutInput}
                  onCheckedChange={setIsDefaultLayoutInput}
                />
                <Label className="text-xs">Definir como layout padrão para novos clipes</Label>
              </div>
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button variant="outline" size="sm" onClick={() => setIsSaveLayoutDialogOpen(false)} className="text-xs">
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={() => handleSavePresetSubmit(layoutNameInput, isDefaultLayoutInput)}
                disabled={savingPreset || !layoutNameInput.trim()}
                className="text-xs font-bold gap-1.5 bg-primary text-primary-foreground"
              >
                {savingPreset ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Salvar Layout
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── Fullscreen Theater Mode Modal ── */}
        {isFullscreenPreview && (
          <div className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col items-center justify-between p-3 sm:p-5 animate-fadeIn select-none">
            {/* Top Bar Controls */}
            <div className="w-full max-w-5xl flex items-center justify-between px-2 py-1 gap-2 shrink-0">
              <div className="flex items-center gap-3">
                <Badge className="bg-primary text-primary-foreground font-bold text-xs gap-1.5 py-1 px-3">
                  <Smartphone className="h-3.5 w-3.5" /> Canvas 9:16 Fullscreen
                </Badge>
                <span className="text-xs text-zinc-400 hidden sm:inline">
                  Pressione <kbd className="bg-zinc-800 px-1.5 py-0.5 rounded text-[11px] font-mono border border-zinc-700 text-zinc-200">ESC</kbd> para sair
                </span>
              </div>

              {/* Simulation Mode Switcher */}
              <div className="flex items-center gap-1 bg-zinc-900/90 border border-zinc-800 p-1 rounded-lg">
                <Button
                  type="button"
                  size="sm"
                  variant={previewMode === "clean" ? "default" : "ghost"}
                  onClick={() => setPreviewMode("clean")}
                  className="h-7 text-xs px-2.5 font-bold"
                >
                  📱 Limpo
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewMode === "tiktok" ? "default" : "ghost"}
                  onClick={() => setPreviewMode("tiktok")}
                  className={`h-7 text-xs px-2.5 font-bold ${previewMode === "tiktok" ? "bg-zinc-800 text-white" : ""}`}
                >
                  🎵 TikTok
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewMode === "reels" ? "default" : "ghost"}
                  onClick={() => setPreviewMode("reels")}
                  className={`h-7 text-xs px-2.5 font-bold ${previewMode === "reels" ? "bg-pink-600 text-white" : ""}`}
                >
                  📸 Reels
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewMode === "shorts" ? "default" : "ghost"}
                  onClick={() => setPreviewMode("shorts")}
                  className={`h-7 text-xs px-2.5 font-bold ${previewMode === "shorts" ? "bg-red-600 text-white" : ""}`}
                >
                  ▶️ Shorts
                </Button>
              </div>

              {/* Exit Fullscreen Button */}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsFullscreenPreview(false)}
                className="h-8 px-3 text-xs font-bold gap-1.5 border-zinc-700 hover:bg-zinc-800 text-zinc-200"
              >
                <Minimize2 className="h-3.5 w-3.5" /> Sair da Tela Cheia
              </Button>
            </div>

            {/* Canvas Container Center (Pure View Mode) */}
            <div className="flex-1 w-full max-h-[92vh] flex items-center justify-center py-2 overflow-hidden">
              <div className="h-full max-h-[90vh] aspect-[9/16] shadow-2xl rounded-2xl overflow-hidden border border-zinc-800 bg-black relative flex items-center justify-center">
                <DarkClipsPreviewPlayer
                  previewMode={previewMode}
                  videoUrl={sampleVideoUrl}
                  durationInSeconds={15}
                  profileHeader={profileHeader}
                  headline={headline}
                  videoPlacement={videoPlacement}
                  background={background}
                  watermark={watermark}
                  footer={footer}
                  arrows={isAnyArrowEnabled ? currentArrow : { enabled: false }}
                  arrowsList={isAnyArrowEnabled ? arrowsList : []}
                  isFullscreen={true}
                  onToggleFullscreen={() => setIsFullscreenPreview(false)}
                />
              </div>
            </div>
          </div>
        )}

        {/* ── Barra de Ações Flutuante em Massa ── */}
        {selectedClipIds.length > 0 && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 bg-zinc-950/95 border border-emerald-500/50 text-foreground px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md animate-in slide-in-from-bottom-5">
            <div className="flex items-center gap-2 border-r border-border/60 pr-3">
              <div className="h-6 w-6 rounded-full bg-emerald-500 text-black flex items-center justify-center text-xs font-black shadow-xs">
                {selectedClipIds.length}
              </div>
              <span className="text-xs font-semibold whitespace-nowrap">
                {selectedClipIds.length === 1 ? "1 na fila (#1)" : `${selectedClipIds.length} na fila (#1 a #${selectedClipIds.length})`}
              </span>
            </div>

            <Button
              size="sm"
              onClick={() => openBulkModal('publish')}
              className="h-8 text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-full px-4 shadow-sm"
            >
              <Send className="h-3.5 w-3.5" />
              Fila: Produzir & Publicar
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => openBulkModal('render')}
              className="h-8 text-xs font-bold gap-1.5 rounded-full px-3.5"
            >
              <Film className="h-3.5 w-3.5 text-primary" />
              Apenas Produzir
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={handleDeleteSelectedClips}
              className="h-8 text-xs text-red-400 hover:text-red-300 hover:bg-red-950/30 rounded-full px-2.5"
              title="Excluir clipes selecionados"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>

            <Button
              size="sm"
              variant="ghost"
              onClick={clearSelectedClips}
              className="h-8 w-8 p-0 text-xs text-zinc-400 hover:text-white rounded-full"
              title="Limpar seleção"
            >
              ✕
            </Button>
          </div>
        )}

        {/* ── Modal de Configuração da Fila em Massa ── */}
        <Dialog open={isBulkModalOpen} onOpenChange={setIsBulkModalOpen}>
          <DialogContent className="sm:max-w-[540px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <ListOrdered className="h-5 w-5 text-primary" />
                Fila de Produção em Massa ({selectedClipIds.length} clipes)
              </DialogTitle>
              <DialogDescription className="text-xs">
                Configure a esteira de processamento dos vídeos minerados selecionados. Os vídeos serão renderizados em ordem com concorrência = 1 (1 por vez) para garantir estabilidade e fluidez.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2 text-xs">
              {/* Modo de Operação */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Modo de Operação</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkModalMode('publish')}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                      bulkModalMode === 'publish'
                        ? 'border-emerald-500 bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-500/50'
                        : 'border-border bg-card hover:border-border/80 text-muted-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                      <Send className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Produzir & Publicar</span>
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      Renderiza no Remotion e agenda/publica nas redes de destino selecionadas.
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBulkModalMode('render')}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                      bulkModalMode === 'render'
                        ? 'border-primary bg-primary/10 text-primary ring-1 ring-primary/50'
                        : 'border-border bg-card hover:border-border/80 text-muted-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs text-foreground">
                      <Film className="h-3.5 w-3.5 text-primary" />
                      <span>Apenas Produzir</span>
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      Gera apenas os vídeos MP4 1080x1920 prontos para download ou posterior envio.
                    </span>
                  </button>
                </div>
              </div>

              {/* Configurações de Publicação (Apenas se mode === 'publish') */}
              {bulkModalMode === 'publish' && (
                <div className="space-y-3.5 p-3 rounded-xl border border-border/80 bg-zinc-900/40">
                  {/* Redes de Destino */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold">Redes Sociais de Destino</Label>
                      <span className="text-[11px] text-zinc-400">
                        {bulkTargetAccounts.length} selecionada(s)
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {["tiktok", "instagram", "facebook", "youtube", "pinterest", "kwai", "threads", "telegram"].map((plat) => {
                        const isChecked = bulkTargetAccounts.includes(plat);
                        const isConnected = !!connectedPlatforms[plat];
                        const isExpired = !!expiredPlatforms[plat];
                        const platLabels: Record<string, string> = {
                          tiktok: "TikTok",
                          instagram: "Instagram Reels",
                          facebook: "Facebook Reels",
                          youtube: "YouTube Shorts",
                          pinterest: "Pinterest",
                          kwai: "Kwai",
                          threads: "Threads",
                          telegram: "Telegram"
                        };

                        return (
                          <button
                            key={`bulk-${plat}`}
                            type="button"
                            onClick={() => {
                              if (!isConnected) {
                                toast.info(`${platLabels[plat]} não está conectada. Acesse Credenciais.`);
                                return;
                              }
                              if (isExpired) {
                                toast.warning(`Sessão de ${platLabels[plat]} expirada! Reconecte em Credenciais.`);
                              }
                              if (isChecked) {
                                setBulkTargetAccounts((prev) => prev.filter((id) => id !== plat));
                              } else {
                                setBulkTargetAccounts((prev) => [...prev, plat]);
                                if (plat === 'facebook' && facebookPages.length === 0) {
                                  handleSyncFacebookPages();
                                }
                              }
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 ${
                              !isConnected
                                ? "opacity-35 cursor-not-allowed border-dashed bg-secondary/10 text-muted-foreground/60"
                                : isChecked
                                ? "bg-primary text-primary-foreground border-primary shadow-sm"
                                : "bg-secondary/40 text-foreground border-border hover:border-primary/50"
                            }`}
                          >
                            {isChecked && <Check className="h-3 w-3" />}
                            <span>{platLabels[plat]}</span>
                          </button>
                        );
                      })}
                    </div>

                    {bulkTargetAccounts.length === 0 && (
                      <div className="mt-2 p-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[11px] flex items-center justify-between gap-2 animate-in fade-in">
                        <div className="flex items-center gap-1.5">
                          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
                          <span>Selecione ao menos uma rede social para publicar!</span>
                        </div>
                        <a href="/credentials" className="text-primary underline font-bold shrink-0">
                          Credenciais 🔗
                        </a>
                      </div>
                    )}

                    {/* Seletor Multi-Contas na Fila em Massa */}
                    {bulkTargetAccounts.map((plat) => {
                      const platAccounts = multiAccounts.filter((a) => a.platform === plat && a.connected);
                      if (platAccounts.length === 0) return null;
                      const defaultVal = platAccounts.length > 1 ? "all" : platAccounts[0].id;
                      const currentSelection = selectedAccountsByPlatform[plat] || defaultVal;
                      return (
                        <div key={`bulk-acc-${plat}`} className="pt-1.5 space-y-1">
                          <Label className="text-[11px] font-semibold text-primary">
                            Conta de Destino ({plat.toUpperCase()}):
                          </Label>
                          <select
                            value={currentSelection}
                            onChange={(e) => setSelectedAccountsByPlatform((prev) => ({ ...prev, [plat]: e.target.value }))}
                            className="w-full h-8 px-2.5 bg-background border border-primary/40 rounded-lg text-xs font-bold text-foreground outline-none cursor-pointer"
                          >
                            {platAccounts.length > 1 && (
                              <option value="all">Todas as contas de {plat.toUpperCase()} ({platAccounts.length})</option>
                            )}
                            {platAccounts.map((acc) => {
                              const connectedAs = acc.extra?.connectedAs as string | undefined;
                              const connectedEmail = acc.extra?.connectedEmail as string | undefined;
                              const rawName = acc.name || "";
                              const isGeneric =
                                !rawName ||
                                /^(?:instagram reels|instagram|tiktok|facebook reels|facebook|youtube shorts|youtube)\s*(?:#\d+|\(principal\)|\(default\))$/i.test(rawName.trim());
                              const primaryLabel =
                                connectedAs && (acc.id === "default" || isGeneric)
                                  ? connectedAs
                                  : rawName || connectedAs || (acc.id !== "default" ? `@${acc.id}` : "Conta Principal");
                              const extraTag =
                                connectedEmail
                                  ? ` (${connectedEmail})`
                                  : connectedAs && connectedAs !== primaryLabel
                                  ? ` (${connectedAs})`
                                  : acc.id !== "default" && `@${acc.id}` !== primaryLabel && acc.id !== primaryLabel
                                  ? ` (@${acc.id})`
                                  : "";
                              return (
                                <option key={acc.id} value={acc.id}>
                                  {primaryLabel}{extraTag}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      );
                    })}
                  </div>

                  {/* Seletor de Página do Facebook se FB estiver marcado */}
                  {bulkTargetAccounts.includes('facebook') && (
                    <div className="space-y-1.5 pt-1">
                      <Label className="text-xs font-semibold">Página do Facebook para Reels</Label>
                      {loadingFbPages ? (
                        <div className="text-[11px] text-blue-400 bg-blue-500/10 p-2 rounded-lg flex items-center gap-2">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>Buscando páginas...</span>
                        </div>
                      ) : facebookPages.length > 0 ? (
                        <select
                          value={bulkFacebookPageId}
                          onChange={(e) => setBulkFacebookPageId(e.target.value)}
                          className="w-full h-8 px-2.5 bg-background border border-blue-500/40 rounded-lg text-xs font-bold text-foreground outline-none focus:ring-2 focus:ring-blue-500/50 cursor-pointer"
                        >
                          {facebookPages.map((pg) => (
                            <option key={`bulk-fb-${pg.id}`} value={pg.id}>
                              {pg.name} (ID: {pg.id})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="text-[11px] text-amber-400 bg-amber-500/10 p-2 rounded-lg flex items-center justify-between">
                          <span>Nenhuma página encontrada.</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            disabled={loadingFbPages}
                            onClick={handleSyncFacebookPages}
                            className="h-6 text-[10px] text-blue-400"
                          >
                            Carregar Páginas
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Intervalo Anti-Spam entre Posts */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold">Intervalo Programado entre Postagens (Anti-Spam)</Label>
                      <span className="text-[11px] text-emerald-400 font-medium">Recomendado: 15 a 30 min</span>
                    </div>
                    <select
                      value={bulkIntervalMinutes}
                      onChange={(e) => setBulkIntervalMinutes(Number(e.target.value))}
                      className="w-full h-8 px-2.5 bg-background border border-border/80 rounded-lg text-xs font-medium text-foreground outline-none focus:ring-2 focus:ring-primary/50 cursor-pointer"
                    >
                      <option value={5}>A cada 5 minutos (rápido)</option>
                      <option value={10}>A cada 10 minutos</option>
                      <option value={15}>A cada 15 minutos (recomendado)</option>
                      <option value={30}>A cada 30 minutos (ótimo para engajamento)</option>
                      <option value={60}>A cada 1 hora</option>
                      <option value={120}>A cada 2 horas</option>
                    </select>
                    <p className="text-[10px] text-muted-foreground">
                      Os horários de agendamento serão calculados progressivamente (ex: 1º vídeo agora, 2º em {bulkIntervalMinutes} min, 3º em {bulkIntervalMinutes * 2} min...).
                    </p>
                  </div>
                </div>
              )}

              {/* Opções de IA e Layout */}
              <div className="p-3 rounded-xl border border-border/60 bg-card/60 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label className="text-xs font-semibold">Gerar Ganchos & Copy com IA</Label>
                    <p className="text-[10px] text-muted-foreground">
                      A IA analisará cada clipe para criar headlines magnéticas e legendas originais.
                    </p>
                  </div>
                  <Switch
                    checked={bulkGenerateAiCopy}
                    onCheckedChange={setBulkGenerateAiCopy}
                  />
                </div>

                <div className="pt-1.5 border-t border-border/40 text-[11px] text-zinc-400 flex items-center justify-between">
                  <span>Modelo de Layout:</span>
                  <span className="font-bold text-primary">{activePreset?.name || "Padrão"}</span>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBulkModalOpen(false)}
                className="text-xs"
                disabled={isEnqueuing}
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={handleStartBulkQueue}
                disabled={isEnqueuing || (bulkModalMode === 'publish' && bulkTargetAccounts.length === 0)}
                className="text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {isEnqueuing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Adicionando à Fila...
                  </>
                ) : (
                  <>
                    <PlayCircle className="h-3.5 w-3.5" />
                    Iniciar Fila ({selectedClipIds.length} Vídeos)
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </div>
    </div>
  );
}
