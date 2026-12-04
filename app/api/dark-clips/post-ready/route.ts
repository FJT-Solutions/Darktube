import { NextResponse } from 'next/server';
import { resolveMcpAuth } from '@/lib/mcp/auth';
import { runWithMcpUser } from '@/lib/mcp/context';
import { resolveDefaultUserId } from '@/lib/mcp/darktube-tools';
import { getSocialAccounts } from '@/lib/social-accounts';
import { saveDarkClipPost } from '@/lib/database';
import { triggerSocialDispatcher, isValidVideoUrl } from '@/lib/social-dispatcher';

// Post an MP4 that was finished outside DarkTube (e.g. the Cortes Mania commented cuts) through the normal
// dark_clips_posts queue + dispatcher. Upload the file first with POST /api/storage/upload (multipart) and pass
// the returned /api/storage/<file> path. Auth: same bearer as the MCP (global secret = default user, or a dtk_ token).

async function authUser(req: Request) {
  const auth = await resolveMcpAuth(req);
  if (!auth.authorized) return { error: NextResponse.json({ success: false, error: auth.error }, { status: 401 }) };
  const userId = await runWithMcpUser(auth.userId, () => resolveDefaultUserId());
  return { userId };
}

// Lists the token owner's social accounts so the caller can build accountMap (no cookies or secrets returned).
export async function GET(req: Request) {
  const a = await authUser(req);
  if (a.error) return a.error;
  const accounts = await getSocialAccounts(a.userId);
  return NextResponse.json({
    success: true,
    accounts: accounts.map((acc: any) => ({
      id: acc.id, platform: acc.platform, name: acc.name, username: acc.username, connected: acc.connected,
      expired: acc.expired, publishMode: acc.publishMode,
      pages: Array.isArray(acc.extra?.pages) ? acc.extra.pages.map((p: any) => ({ id: p.id, name: p.name })) : undefined,
    })),
  });
}

export async function POST(req: Request) {
  const a = await authUser(req);
  if (a.error) return a.error;
  const { videoUrl, title, caption, hashtags = [], targetAccounts = [], accountMap, facebookPageId, scheduledAt, publishAt, dispatchNow = true } = await req.json();
  if (!isValidVideoUrl(videoUrl)) return NextResponse.json({ success: false, error: 'videoUrl inválido (use /api/storage/<arquivo>.mp4)' }, { status: 400 });
  const targets = (targetAccounts as string[]).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  if (!targets.length) return NextResponse.json({ success: false, error: 'targetAccounts vazio' }, { status: 400 });

  const post = await saveDarkClipPost({
    user_id: a.userId,
    title: title || 'Corte',
    rendered_video_url: videoUrl,
    remodel_data: {
      source: 'post-ready', post_caption: caption, hashtags,
      facebook_page_id: facebookPageId, selected_accounts_by_platform: accountMap, dispatch_now: Boolean(dispatchNow),
      ...(publishAt ? { publish_at: String(publishAt) } : {}),
    },
    scheduled_at: dispatchNow || !scheduledAt ? new Date().toISOString() : new Date(scheduledAt).toISOString(),
    status: dispatchNow ? 'publishing' : 'scheduled',
    target_accounts: targets,
  } as any);

  if (dispatchNow) {
    await triggerSocialDispatcher({ post, videoUrl, targetAccounts: targets, facebookPageId, title: post.title, accountMap });
  } else {
    import('@/lib/dark-clips-scheduler').then(({ checkDueScheduledPosts }) => checkDueScheduledPosts()).catch(() => {});
  }
  return NextResponse.json({ success: true, postId: post.id, status: post.status });
}
