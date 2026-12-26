/**
 * Guardas para garantir que a VPS nunca execute ações sensíveis de rede social
 * (login, postagem, scraping/download via yt-dlp) usando o IP do datacenter.
 *
 * Em produção (ou quando DARKTUBE_VPS_MODE=true), qualquer execução direta na VPS
 * é bloqueada a menos que a flag explícita de override esteja ativa.
 * Mesmo em desenvolvimento, o padrão de publicação social é 'extension' (residencial).
 */

export function isVpsServerEnvironment(): boolean {
  if (process.env.DARKTUBE_VPS_MODE === 'true') return true;
  if (process.env.DARKTUBE_VPS_MODE === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

export function isVpsDirectSocialAllowed(): boolean {
  if (process.env.DARKTUBE_ALLOW_VPS_DIRECT === 'true') return true;
  return !isVpsServerEnvironment();
}

export function isVpsDirectScrapingAllowed(): boolean {
  if (process.env.DARKTUBE_ALLOW_VPS_SCRAPING === 'true') return true;
  return !isVpsServerEnvironment();
}

export const RESIDENTIAL_SOCIAL_REQUIRED_MSG =
  'Execução direta pelo IP da VPS desativada. Use o Agente Local Residencial (local_agent) ou a Extensão do navegador.';

export const RESIDENTIAL_MEDIA_REQUIRED_MSG =
  'Download/scraping direto de redes sociais pelo IP da VPS desativado. Envie o arquivo para /api/storage ou use o Agente Local Residencial / Extensão.';
