import type {
  Account,
  ImportedVideoPayloadItem,
  Platform,
} from '../types.js';

export interface BookmarkletImportPayload {
  v: 1;
  platform: 'instagram' | 'facebook';
  profileUrl: string;
  videos: ImportedVideoPayloadItem[];
}

const SVA_HASH_PREFIX = 'sva-import=';
const SVA_CLIPBOARD_PREFIX = 'SVA_IMPORT_V1:';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function encodeUtf8Base64Url(jsonText: string): string {
  const bytes = new TextEncoder().encode(jsonText);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function decodeUtf8Base64Url(encoded: string): string {
  const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (base64.length % 4)) % 4;
  const padded = `${base64}${'='.repeat(padLength)}`;
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function validateImportObject(raw: unknown): BookmarkletImportPayload | null {
  if (!isRecord(raw)) {
    return null;
  }
  const platform = raw.platform;
  if (platform !== 'instagram' && platform !== 'facebook') {
    return null;
  }
  const profileUrl =
    typeof raw.profileUrl === 'string' && raw.profileUrl.trim().length > 0
      ? raw.profileUrl.trim()
      : `https://www.${platform}.com/`;

  if (!Array.isArray(raw.videos) || raw.videos.length === 0) {
    return null;
  }

  const seenUrls = new Set<string>();
  const videos: ImportedVideoPayloadItem[] = [];

  for (const item of raw.videos) {
    if (!isRecord(item)) {
      continue;
    }
    const views = item.views;
    if (typeof views !== 'number' || !Number.isFinite(views) || views < 0) {
      continue;
    }
    const url =
      typeof item.url === 'string' && item.url.trim().length > 0
        ? item.url.trim()
        : undefined;
    if (url !== undefined) {
      const urlKey = url.toLowerCase();
      if (seenUrls.has(urlKey)) {
        continue;
      }
      seenUrls.add(urlKey);
    }
    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim().slice(0, 200)
        : undefined;

    videos.push({
      views: Math.round(views),
      ...(title !== undefined ? { title } : {}),
      ...(url !== undefined ? { url } : {}),
    });
  }

  if (videos.length === 0) {
    return null;
  }

  return {
    v: 1,
    platform,
    profileUrl,
    videos,
  };
}

/**
 * Decodes and validates a Reels bookmarklet payload from either:
 * - location.hash (`#sva-import=<base64url>`)
 * - clipboard fallback (`SVA_IMPORT_V1:<json>`)
 */
export function decodeBookmarkletImportPayload(
  rawInput: string,
): BookmarkletImportPayload | null {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return null;
  }

  try {
    if (trimmed.startsWith(SVA_CLIPBOARD_PREFIX)) {
      const jsonStr = trimmed.slice(SVA_CLIPBOARD_PREFIX.length).trim();
      return validateImportObject(JSON.parse(jsonStr));
    }

    const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
    const encoded = withoutHash.startsWith(SVA_HASH_PREFIX)
      ? withoutHash.slice(SVA_HASH_PREFIX.length)
      : withoutHash;

    if (encoded.length === 0) {
      return null;
    }

    const decodedJson = decodeUtf8Base64Url(encoded);
    return validateImportObject(JSON.parse(decodedJson));
  } catch {
    return null;
  }
}

export function extractProfileHandleKey(
  rawUrl: string,
  platform: Platform,
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (platform === 'facebook' && parsed.pathname.toLowerCase() === '/profile.php') {
      const fbId = parsed.searchParams.get('id')?.trim();
      return fbId ? `id:${fbId.toLowerCase()}` : null;
    }

    const ignored = new Set([
      'reels',
      'reel',
      'videos',
      'shorts',
      'p',
      'people',
      'pg',
      'pages',
    ]);
    const segments = parsed.pathname
      .split('/')
      .map((s) => decodeURIComponent(s.trim()).toLowerCase())
      .filter((s) => s.length > 0 && !ignored.has(s));

    return segments[0] ?? null;
  } catch {
    return null;
  }
}

export function matchAccountForBookmarkletImport(
  payload: BookmarkletImportPayload,
  accounts: readonly Account[],
): { exactMatch: Account | null; platformCandidates: Account[] } {
  const platformCandidates = accounts.filter(
    (acc) => acc.platform === payload.platform,
  );
  const incomingKey = extractProfileHandleKey(
    payload.profileUrl,
    payload.platform,
  );

  if (incomingKey !== null) {
    const matched = platformCandidates.find(
      (acc) => extractProfileHandleKey(acc.url, acc.platform) === incomingKey,
    );
    if (matched) {
      return { exactMatch: matched, platformCandidates };
    }
  }

  return { exactMatch: null, platformCandidates };
}

/**
 * Generates a self-contained, read-only `javascript:...` bookmarklet URL that reads
 * already-rendered Reels view counts (including `user-select: none` and `aria-label`)
 * on instagram.com or facebook.com and navigates to `<appOrigin>/#sva-import=<base64url>`
 * (100% immune to `connect-src` CSP blocks, zero network requests to Meta servers).
 */
export function buildReelsBookmarkletHref(
  appOrigin = 'http://localhost:3000',
): string {
  const safeOrigin = appOrigin.replace(/\/+$/, '');

  const scriptBody = `(function(){
var host=location.hostname.toLowerCase();
var plat=host.indexOf('instagram.com')!==-1?'instagram':(host.indexOf('facebook.com')!==-1||host.indexOf('fb.com')!==-1?'facebook':'');
if(!plat){alert('Відкрийте вкладку Reels на своїй сторінці в Instagram або Facebook, прокрутіть вниз і натисніть цю закладку ще раз.');return;}
function parseNum(s){
if(!s)return null;
var t=s.replace(/[\\u00A0\\u202F]/g,' ').trim();
var m=/^(\\d+(?:\\s\\d{3})*(?:[.,]\\d+)?)\\s*(тис\\.?|млн\\.?|млрд\\.?|[KMBkmb])?(?:\\s*(?:перегляд\\w*|views?|plays?))?$/i.exec(t);
if(!m)return null;
var raw=m[1].replace(/\\s+/g,'');
var suf=(m[2]||'').toLowerCase().replace(/\\.$/,'');
var mult=1;
if(suf==='k'||suf==='тис')mult=1e3;
else if(suf==='m'||suf==='млн')mult=1e6;
else if(suf==='b'||suf==='млрд')mult=1e9;
var num;
if(mult>1){num=parseFloat(raw.replace(',','.'));}
else{
if(/^[0-9]+,[0-9]{3}$/.test(raw)||/^[0-9]+\\.[0-9]{3}$/.test(raw))raw=raw.replace(/[.,]/g,'');
else raw=raw.replace(',','.');
num=parseFloat(raw);
}
if(!isFinite(num)||num<0)return null;
return Math.round(num*mult);
}
function parseLabeled(s){
if(!s)return null;
var r=/(\\d+(?:[\\s\\u00A0]\\d{3})*(?:[.,]\\d+)?)\\s*(тис\\.?|млн\\.?|млрд\\.?|[KMBkmb])?\\s*(?:перегляд\\w*|views?|plays?)/i.exec(s);
return r?parseNum(r[0]):null;
}
var links=document.querySelectorAll('a[href*="/reel/"],a[href*="/reels/"]');
var seen={};
var videos=[];
for(var i=0;i<links.length;i++){
var a=links[i];
var href=a.href||'';
var idm=/\\/reels?\\/([^/?#]+)/i.exec(href);
if(!idm)continue;
var key=idm[1];
if(seen[key])continue;
var views=parseLabeled(a.getAttribute('aria-label')||'');
var root=a;
for(var up=0;up<2&&views===null&&root;up++){
var nodes=root.querySelectorAll('[aria-label],span,div');
for(var j=0;j<nodes.length;j++){
var el=nodes[j];
var al=el.getAttribute&&el.getAttribute('aria-label');
if(al){var lv=parseLabeled(al);if(lv!==null){views=lv;break;}}
if(el.children.length===0){
var txt=(el.textContent||'').trim();
if(txt.length>0&&txt.length<=28&&txt.indexOf(':')===-1){
var pv=parseNum(txt);
if(pv!==null){views=pv;break;}
}
}
}
root=root.parentElement;
}
if(views===null)continue;
seen[key]=1;
var img=a.querySelector('img[alt]');
var title=img&&img.alt?img.alt.split('\\n')[0].trim().slice(0,140):('Reel #'+(videos.length+1));
videos.push({url:href.split('?')[0],title:title,views:views});
}
if(!videos.length){alert('На екрані не знайдено Reels із переглядами. Перейдіть на вкладку Reels, прокрутіть сторінку вниз і спробуйте ще раз.');return;}
var json=JSON.stringify({v:1,platform:plat,profileUrl:location.href,videos:videos});
var b64=btoa(unescape(encodeURIComponent(json))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
var target=${JSON.stringify(safeOrigin)}+'/#sva-import='+b64;
var w=window.open(target,'_blank');
if(!w){
if(navigator.clipboard&&navigator.clipboard.writeText){
navigator.clipboard.writeText('SVA_IMPORT_V1:'+json).then(function(){
alert('Знайдено '+videos.length+' Reels! Браузер заблокував нову вкладку, тому дані скопійовано в буфер — просто вставте їх (Ctrl+V) у вікно програми.');
});
}else{location.href=target;}
}
})();`;

  const compact = scriptBody
    .split('\n')
    .map((line) => line.trim())
    .join('');

  return `javascript:${compact}`;
}
