"""
uploaders/base.py - Classe base abstrata para todos os uploaders de redes sociais.
"""

from abc import ABC, abstractmethod
from pathlib import Path
from typing import Dict, Any, Optional
import time

class BaseUploader(ABC):
    def __init__(self, name: str):
        self.name = name

    def validate_file(self, video_path: str) -> Path:
        """Valida se o arquivo de vídeo existe e possui tamanho mínimo."""
        path = Path(video_path).resolve()
        if not path.exists():
            raise FileNotFoundError(f"Arquivo de vídeo não encontrado: {path}")
        if path.stat().st_size < 1000:
            raise ValueError(f"Arquivo de vídeo muito pequeno ou corrompido ({path.stat().st_size} bytes): {path}")
        return path

    def resolve_thumbnail(self, video_path: Path, thumbnail_path: Optional[str] = None) -> Optional[Path]:
        """Resolve thumbnail explícita, arquivo irmão (.jpg/.png) ou gera capa automática de frame nítido via FFmpeg (nunca frame preto)."""
        if thumbnail_path:
            tp = Path(thumbnail_path).resolve()
            if tp.exists() and tp.stat().st_size > 1000:
                return tp

        for cand in [
            video_path.with_suffix(".thumb.jpg"),
            video_path.with_suffix(".jpg"),
            video_path.with_suffix(".png"),
            video_path.parent / "thumbnail.jpg",
            video_path.parent / "thumbnail.png",
            video_path.parent / "cover.jpg",
            video_path.parent / "cover.png",
            video_path.parent / "capa.jpg",
            video_path.parent / "capa.png",
        ]:
            if cand.exists() and cand.stat().st_size > 1000:
                return cand

        # Fallback automático: extrai frame nítido aos 25% do vídeo (pulando fade-in preto inicial)
        auto_thumb = video_path.with_suffix(".auto_thumb.jpg")
        try:
            import subprocess
            dur = 12.0
            probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(video_path)],
                capture_output=True, text=True, timeout=15
            )
            if probe.returncode == 0 and probe.stdout.strip():
                dur = max(2.0, float(probe.stdout.strip()))
            seek_sec = max(1.5, min(dur * 0.25, dur - 0.5))
            subprocess.run(
                ["ffmpeg", "-y", "-ss", f"{seek_sec:.2f}", "-i", str(video_path), "-frames:v", "1", "-q:v", "2", str(auto_thumb)],
                capture_output=True, timeout=25
            )
            if auto_thumb.exists() and auto_thumb.stat().st_size > 1000:
                return auto_thumb
        except Exception:
            pass
        return None

    @abstractmethod
    def upload(
        self, 
        video_path: str, 
        caption: str, 
        title: Optional[str] = None, 
        link: Optional[str] = None,
        **kwargs
    ) -> Dict[str, Any]:
        """
        Executa o upload do vídeo na plataforma.
        Deve retornar um dicionário com:
        {
            "success": bool,
            "platform": str,
            "post_url": Optional[str],
            "error": Optional[str]
        }
        """
        pass
