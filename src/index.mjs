/**
 * open-in-native-browser v2 — core logic
 *
 * Detects in-app browsers (Instagram, Facebook, Messenger, Threads, LinkedIn,
 * TikTok, Snapchat, X, Pinterest, Reddit, WhatsApp, Telegram, LINE, WeChat)
 * and helps the visitor escape to their real browser: an automatic handoff
 * where one is known to work, plus a dismissible banner with a manual
 * "Open" button and a "Copy link" fallback.
 *
 * No side effects on import — nothing runs until you call init().
 * Source of truth: this file. `npm run build` generates src/index.js (CJS)
 * and dist/auto.global.js (IIFE + auto-init) from it.
 */

var STYLE_ID = 'oinb-styles';
var BANNER_ID = 'oinb-banner';
var DISMISS_KEY = 'oinb_dismissed';
var TRIED_KEY = 'oinb_tried';

/**
 * Known in-app browsers. Order matters: more specific apps first
 * (Messenger and Threads before Facebook/Instagram).
 * `ios` / `android`: escape strategy on that platform.
 *   'extbrowser:<scheme>' → <scheme>://extbrowser/?url=…  (Meta's own handoff)
 *   'x-safari'            → x-safari-https://…            (iOS 17+ Safari handoff)
 *   'intent'              → Android intent:// to the default/Chrome browser
 *   'line'                → LINE's official ?openExternalBrowser=1
 *   null                  → no programmatic escape; banner explains + copy link
 * `autoIOS`: whether an automatic (no-tap) attempt is reported to work on iOS.
 * Apps set to false still escape — via the banner's "Open" tap (a user gesture).
 */
var APPS = [
  { key: 'messenger', name: 'Messenger', re: /FBAN\/Messenger|\bFB[\w_]+\/Messenger|Orca-Android/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'threads', name: 'Threads', re: /\bBarcelona\b/i, ios: 'extbrowser:barcelona', android: 'intent', autoIOS: true },
  { key: 'instagram', name: 'Instagram', re: /\bInstagram\b/i, ios: 'extbrowser:instagram', android: 'intent', autoIOS: true },
  { key: 'facebook', name: 'Facebook', re: /FBAN|FBAV|FB_IAB|FBIOS|\bFB[\w_]+\/|\bFacebook\b/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'linkedin', name: 'LinkedIn', re: /LinkedInApp/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'tiktok', name: 'TikTok', re: /musical_ly|Bytedance|\bTikTok\b|\btrill_/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'snapchat', name: 'Snapchat', re: /Snapchat/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'twitter', name: 'X', re: /\bTwitter\b/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'pinterest', name: 'Pinterest', re: /\bPinterest\b/i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'reddit', name: 'Reddit', re: /\bReddit\//i, ios: 'x-safari', android: 'intent', autoIOS: false },
  { key: 'whatsapp', name: 'WhatsApp', re: /\b(WAiOS|WA4A)\//i, ios: 'x-safari', android: 'intent', autoIOS: true },
  { key: 'line', name: 'LINE', re: /\bLine\//i, ios: 'line', android: 'line', autoIOS: true },
  { key: 'wechat', name: 'WeChat', re: /MicroMessenger\//i, ios: null, android: null, autoIOS: false }
];

var TELEGRAM = { key: 'telegram', name: 'Telegram', ios: 'x-safari', android: 'intent', autoIOS: true };
var GENERIC = { key: 'webview', name: 'this app', ios: 'x-safari', android: 'intent', autoIOS: false };

// Every rule is scoped to #oinb-banner and starts with a reset, so host-page
// CSS (e.g. `button{display:block;width:100%}`) can't squash the banner.
var B = '#' + BANNER_ID;
var LIGHT_VARS = '--oinb-bg:#fff;--oinb-fg:#111318;--oinb-muted:#5f6368;--oinb-cta-bg:#111318;' +
  '--oinb-cta-fg:#fff;--oinb-soft:rgba(17,19,24,.07);--oinb-border:rgba(17,19,24,.12);';
var BANNER_CSS = [
  B + '.oinb-banner{',
  '--oinb-bg:#111318;--oinb-fg:#fff;--oinb-muted:#a8adb4;--oinb-cta-bg:#fff;--oinb-cta-fg:#111318;',
  '--oinb-soft:rgba(255,255,255,.12);--oinb-border:rgba(255,255,255,.08);',
  'position:fixed;top:-220px;left:12px;right:12px;z-index:2147483647;',
  'display:grid;grid-template-columns:auto 1fr auto;column-gap:12px;row-gap:12px;align-items:start;',
  'padding:14px;margin:env(safe-area-inset-top) 0 0;width:auto;height:auto;max-width:none;',
  'background:var(--oinb-bg);color:var(--oinb-fg);border:1px solid var(--oinb-border);border-radius:16px;',
  'box-shadow:0 10px 30px rgba(0,0,0,.18);',
  'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;',
  'font-size:14px;line-height:1.4;text-align:left;transition:top .35s ease;box-sizing:border-box;',
  '}',
  B + '.oinb-banner--light{' + LIGHT_VARS + '}',
  '@media (prefers-color-scheme:light){' + B + '.oinb-banner--auto{' + LIGHT_VARS + '}}',
  B + '.oinb-banner--visible{top:12px;}',
  B + ' *{box-sizing:border-box;margin:0;float:none;position:static;width:auto;height:auto;',
  'min-width:0;min-height:0;max-width:none;text-transform:none;letter-spacing:normal;text-shadow:none;}',
  B + ' .oinb-banner__icon{display:flex;align-items:center;justify-content:center;width:36px;height:36px;',
  'border-radius:10px;background:var(--oinb-soft);color:var(--oinb-fg);}',
  B + ' .oinb-banner__icon svg{display:block;width:20px;height:20px;}',
  B + ' .oinb-banner__text{display:block;min-width:0;overflow-wrap:anywhere;}',
  B + ' .oinb-banner__title{display:block;font-weight:600;}',
  B + ' .oinb-banner__msg{display:block;color:var(--oinb-muted);margin-top:2px;}',
  B + ' .oinb-banner__actions{grid-column:1 / -1;display:flex;gap:8px;}',
  B + ' .oinb-banner__cta,' + B + ' .oinb-banner__copy{flex:1;display:inline-flex;align-items:center;justify-content:center;',
  'min-height:40px;padding:8px 14px;border-radius:999px;border:0;font:inherit;font-weight:600;',
  'text-decoration:none;white-space:nowrap;cursor:pointer;}',
  B + ' .oinb-banner__cta{background:var(--oinb-cta-bg);color:var(--oinb-cta-fg);}',
  B + ' .oinb-banner__copy{background:var(--oinb-soft);color:var(--oinb-fg);}',
  B + ' .oinb-banner__close{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;',
  'margin:-6px -6px 0 0;padding:0;border:0;border-radius:999px;background:transparent;color:var(--oinb-muted);',
  'font-size:20px;line-height:1;cursor:pointer;}',
  '@media (min-width:640px){' + B + '.oinb-banner{left:auto;right:20px;max-width:420px;}}'
].join('');

var ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
  'stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/>' +
  '<path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/></svg>';

var DEFAULTS = {
  title: "You're viewing this in {app}",
  message: 'Open it in your browser for the full experience.',
  noEscapeMessage: 'Tap ··· then “Open in browser”, or copy the link.',
  theme: 'auto',       // 'auto' (follows the phone's light/dark setting) | 'light' | 'dark'
  ctaLabel: 'Open',
  copyLabel: 'Copy link',
  copiedLabel: 'Copied ✓',
  showCopy: true,
  autoBreakout: true,
  showBanner: true,
  bannerDelay: 400,
  respectDismiss: true,
  forceShow: false,
  apps: null,          // e.g. ['instagram','facebook'] to only target these
  exclude: null,       // e.g. ['wechat'] to ignore these
  detectGeneric: false, // also treat unknown Android WebViews ("; wv)") as in-app
  androidPackage: 'com.android.chrome', // null = let Android pick the default browser
  onDetect: null       // function (env) {}
};

function isTelegramWindow() {
  if (typeof window === 'undefined') return false;
  return 'TelegramWebview' in window || 'TelegramWebviewProxy' in window || 'TelegramWebviewProxyProto' in window;
}

function inList(list, key) {
  if (!list) return false;
  for (var i = 0; i < list.length; i++) if (list[i] === key) return true;
  return false;
}

/**
 * detectEnvironment(ua?, options?) → { ua, app, appName, isInApp, isIOS, isAndroid,
 *   isInstagram, isFacebook, canEscape }
 */
function detectEnvironment(uaOverride, opts) {
  opts = opts || {};
  var ua = uaOverride || (typeof navigator !== 'undefined' && (navigator.userAgent || navigator.vendor)) || '';
  var isIPadOS = /Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && !uaOverride;
  var isIOS = /iPad|iPhone|iPod/.test(ua) || isIPadOS;
  var isAndroid = /Android/i.test(ua);

  var match = null;
  for (var i = 0; i < APPS.length; i++) {
    if (APPS[i].re.test(ua)) { match = APPS[i]; break; }
  }
  if (!match && !uaOverride && isTelegramWindow()) match = TELEGRAM;
  if (!match && opts.detectGeneric && isAndroid && /;\s?wv\)/.test(ua)) match = GENERIC;

  if (match && (inList(opts.exclude, match.key) || (opts.apps && !inList(opts.apps, match.key)))) match = null;

  var strategy = match ? (isIOS ? match.ios : isAndroid ? match.android : null) : null;

  return {
    ua: ua,
    app: match ? match.key : null,
    appName: match ? match.name : null,
    isInApp: !!match,
    isIOS: isIOS,
    isAndroid: isAndroid,
    // v1 compatibility
    isInstagram: !!match && (match.key === 'instagram' || match.key === 'threads'),
    isFacebook: !!match && (match.key === 'facebook' || match.key === 'messenger'),
    canEscape: !!strategy,
    _strategy: strategy,
    _autoIOS: match ? match.autoIOS : false
  };
}

function androidIntentUrl(url, pkg) {
  var m = /^(https?):\/\/(.*)$/i.exec(url);
  if (!m) return url;
  return 'intent://' + m[2] + '#Intent;scheme=' + m[1].toLowerCase() + ';action=android.intent.action.VIEW;' +
    (pkg ? 'package=' + pkg + ';' : '') + 'end';
}

function lineExternalUrl(url) {
  if (/[?&]openExternalBrowser=1/.test(url)) return url;
  var hashIdx = url.indexOf('#');
  var base = hashIdx === -1 ? url : url.slice(0, hashIdx);
  var hash = hashIdx === -1 ? '' : url.slice(hashIdx);
  return base + (base.indexOf('?') === -1 ? '?' : '&') + 'openExternalBrowser=1' + hash;
}

/** getEscapeUrl(env, url?, options?) → string | null */
function getEscapeUrl(env, currentUrl, opts) {
  opts = opts || {};
  currentUrl = currentUrl || (typeof window !== 'undefined' && window.location ? window.location.href : '');
  var s = env && env._strategy;
  if (!s || !currentUrl) return null;
  if (s === 'intent') return androidIntentUrl(currentUrl, opts.androidPackage === undefined ? DEFAULTS.androidPackage : opts.androidPackage);
  if (s === 'line') return lineExternalUrl(currentUrl);
  if (s === 'x-safari') return 'x-safari-' + currentUrl;
  if (s.indexOf('extbrowser:') === 0) return s.slice(11) + '://extbrowser/?url=' + encodeURIComponent(currentUrl);
  return null;
}

function go(url, viaMeta) {
  // Meta's iOS WebView silently drops scripted navigations to custom schemes
  // on load, but honours a meta refresh — so iOS uses a meta refresh.
  if (viaMeta && typeof document !== 'undefined' && document.head) {
    var m = document.createElement('meta');
    m.httpEquiv = 'refresh';
    m.content = '0;url=' + url;
    document.head.appendChild(m);
  } else {
    window.location.href = url;
  }
}

function sessionGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function sessionSet(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }

function attemptBreakout(env, currentUrl, opts) {
  if (!env.isInApp || !env.canEscape) return false;
  if (env.isIOS && !env._autoIOS) return false; // needs a user tap → banner
  if (sessionGet(TRIED_KEY) === '1') return false; // one automatic try per session, never loop
  var url = getEscapeUrl(env, currentUrl, opts);
  if (!url) return false;
  sessionSet(TRIED_KEY, '1');
  go(url, env.isIOS);
  return true;
}

/**
 * escape() — trigger the handoff from your own button/click handler.
 * Returns false if no programmatic escape exists for this app.
 */
function escape(opts) {
  var env = detectEnvironment(opts && opts.userAgent, opts);
  var url = getEscapeUrl(env, null, opts);
  if (!url) return false;
  window.location.href = url;
  return true;
}

function copyText(text, done) {
  function fallback() {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      done(ok);
    } catch (e) { done(false); }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
  } else {
    fallback();
  }
}

function fmt(str, env) { return String(str).replace(/\{app\}/g, env.appName || 'This app'); }

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  var style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = BANNER_CSS;
  document.head.appendChild(style);
}

function showBanner(options, env, currentUrl) {
  if (!document.body || document.getElementById(BANNER_ID)) return null;
  injectStyles();

  var escapeUrl = getEscapeUrl(env, currentUrl, options);

  var banner = document.createElement('div');
  banner.id = BANNER_ID;
  var theme = options.theme === 'light' || options.theme === 'dark' ? options.theme : 'auto';
  banner.className = 'oinb-banner oinb-banner--' + theme;
  banner.setAttribute('role', 'status');
  banner.setAttribute('data-app', env.app || '');

  var icon = document.createElement('span');
  icon.className = 'oinb-banner__icon';
  icon.innerHTML = ICON_SVG;

  var text = document.createElement('span');
  text.className = 'oinb-banner__text';
  if (options.title) {
    var title = document.createElement('span');
    title.className = 'oinb-banner__title';
    title.textContent = fmt(options.title, env);
    text.appendChild(title);
  }
  var msg = document.createElement('span');
  msg.className = 'oinb-banner__msg';
  msg.textContent = fmt(escapeUrl ? options.message : options.noEscapeMessage, env);
  text.appendChild(msg);

  var actions = document.createElement('div');
  actions.className = 'oinb-banner__actions';

  if (escapeUrl) {
    var cta = document.createElement('a');
    cta.className = 'oinb-banner__cta';
    cta.href = escapeUrl;
    cta.rel = 'noopener noreferrer';
    cta.textContent = options.ctaLabel;
    actions.appendChild(cta);
  }

  if (options.showCopy || !escapeUrl) {
    var copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'oinb-banner__copy';
    copy.textContent = options.copyLabel;
    copy.addEventListener('click', function () {
      copyText(currentUrl, function (ok) {
        if (ok) copy.textContent = options.copiedLabel;
      });
    });
    actions.appendChild(copy);
  }

  var close = document.createElement('button');
  close.type = 'button';
  close.className = 'oinb-banner__close';
  close.setAttribute('aria-label', 'Dismiss');
  close.innerHTML = '&times;';
  close.addEventListener('click', function () {
    banner.classList.remove('oinb-banner--visible');
    setTimeout(function () { if (banner.parentNode) banner.parentNode.removeChild(banner); }, 350);
    sessionSet(DISMISS_KEY, '1');
  });

  banner.appendChild(icon);
  banner.appendChild(text);
  banner.appendChild(close);
  banner.appendChild(actions);
  document.body.appendChild(banner);

  requestAnimationFrame(function () { banner.classList.add('oinb-banner--visible'); });
  return banner;
}

/**
 * init(options?) — call once, early (app entry / root component).
 * Safe to call repeatedly and during SSR; no-ops outside an in-app browser.
 */
function init(userOptions) {
  var options = {};
  var k;
  for (k in DEFAULTS) options[k] = DEFAULTS[k];
  for (k in (userOptions || {})) options[k] = userOptions[k];

  var env = detectEnvironment(options.userAgent, options);
  if (typeof options.onDetect === 'function') { try { options.onDetect(env); } catch (e) {} }

  if (!env.isInApp || typeof window === 'undefined') {
    return { env: env, attemptedBreakout: false, bannerShown: false };
  }

  var currentUrl = (window.location && window.location.href) || '';
  var attempted = options.autoBreakout ? attemptBreakout(env, currentUrl, options) : false;

  var bannerShown = false;
  if (options.showBanner && typeof document !== 'undefined') {
    var dismissed = options.respectDismiss && !options.forceShow && sessionGet(DISMISS_KEY) === '1';
    if (!dismissed) {
      var show = function () { setTimeout(function () { showBanner(options, env, currentUrl); }, options.bannerDelay); };
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
      bannerShown = true;
    }
  }

  return { env: env, attemptedBreakout: attempted, bannerShown: bannerShown };
}

var OpenInNativeBrowser = { init: init, escape: escape, detectEnvironment: detectEnvironment, getEscapeUrl: getEscapeUrl, APPS: APPS, DEFAULTS: DEFAULTS };

// @@EXPORTS
export { init, escape, detectEnvironment, getEscapeUrl, APPS, DEFAULTS };
export default OpenInNativeBrowser;
