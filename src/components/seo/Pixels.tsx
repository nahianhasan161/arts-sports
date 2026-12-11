import Script from "next/script";
import { AttributionCapture } from "./AttributionCapture";
import { RouteTracker } from "./RouteTracker";

import { ContactTracker } from "./ContactTracker";
import { FlowTracker } from "./FlowTracker";
import { CLARITY_ID, GA_ID, GOOGLE_ADS_ID, GTM_ID, META_PIXEL_ID, PINTEREST_TAG_ID, TIKTOK_PIXEL_ID } from "@/lib/tracking/config";

/**
 * Ad and analytics tags, each loaded only when its id is set (see .env.example
 * and docs/ads-tracking.md):
 *   NEXT_PUBLIC_META_PIXEL_ID       Meta Pixel
 *   NEXT_PUBLIC_TIKTOK_PIXEL_ID     TikTok Pixel
 *   NEXT_PUBLIC_GA_MEASUREMENT_ID   GA4 (G-XXXXXXX)
 *   NEXT_PUBLIC_GOOGLE_ADS_ID       Google Ads (AW-XXXXXXX), same gtag.js as GA4
 *   NEXT_PUBLIC_CLARITY_ID          Microsoft Clarity (heatmaps, recordings)
 *   NEXT_PUBLIC_PINTEREST_TAG_ID    Pinterest Tag
 *   NEXT_PUBLIC_GTM_ID              Google Tag Manager; skipped while GA4 or
 *                                   Meta is set here, or both would count
 *                                   (lib/tracking/config.ts)
 *   NEXT_PUBLIC_GTM_SERVER_URL      optional: a server-side GTM container's own
 *                                   address, gtm.js is then loaded from there
 *
 * Shop events go through trackEvent() in src/lib/tracking/events.ts, which
 * feeds every tag and our own server with the same event id.
 */
/** Staff screens (admin, POS, product preview) and a developer's computer are not shop traffic: no tag runs there. */
const run = (js: string) =>
  `if(location.pathname.indexOf("/admin")!==0&&location.pathname.indexOf("/preview/")!==0&&!/^(localhost|127\\.|192\\.168\\.)/.test(location.hostname)){${js}}`;

/** `asd` = this browser's random id (getDeviceId() in lib/tracking/attribution.ts), made here when it is the first visit. */
const DEVICE_JS = `var asd="";try{asd=localStorage.getItem("as_device")||"";if(!asd){asd=crypto.randomUUID();localStorage.setItem("as_device",asd)}}catch(e){}`;

/** TikTok's tag sends external_id as it is given (Meta's hashes it), so it gets the hash our server sends. */
const TIKTOK_ID_JS = `if(asd&&crypto.subtle)crypto.subtle.digest("SHA-256",new TextEncoder().encode(asd)).then(function(b){ttq.identify({external_id:Array.from(new Uint8Array(b),function(x){return x.toString(16).padStart(2,"0")}).join("")})}).catch(function(){});`;

export function Pixels() {
  const gtmId = GTM_ID;
  const gtmBase = (process.env.NEXT_PUBLIC_GTM_SERVER_URL ?? "").trim().replace(/\/+$/, "");
  const gtmHost = /^https:\/\/[a-z0-9.-]+$/i.test(gtmBase) ? gtmBase : "https://www.googletagmanager.com";
  const gtagIds = [GA_ID, GOOGLE_ADS_ID].filter(Boolean);
  const pixelId = META_PIXEL_ID;
  const tiktokId = TIKTOK_PIXEL_ID;
  const pinterestId = PINTEREST_TAG_ID;

  return (
    <>
      <AttributionCapture />
      <RouteTracker />
      <ContactTracker />
      <FlowTracker />
      {gtmId && (
        <>
          <Script id="gtm" strategy="afterInteractive">
            {run(`(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='${gtmHost}/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtmId}');`)}
          </Script>
          <noscript>
            <iframe
              src={`${gtmHost}/ns.html?id=${gtmId}`}
              height="0"
              width="0"
              style={{ display: "none", visibility: "hidden" }}
              title="Google Tag Manager"
            />
          </noscript>
        </>
      )}
      {gtagIds.length > 0 && (
        <>
          <Script id="gtag-init" strategy="afterInteractive">
            {run(`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}window.gtag=gtag;gtag('js',new Date());${gtagIds.map((id) => `gtag('config','${id}');`).join("")}`)}
          </Script>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${gtagIds[0]}`} strategy="afterInteractive" />
        </>
      )}
      {pixelId && (
        <Script id="meta-pixel" strategy="afterInteractive">
          {run(`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');${DEVICE_JS}fbq('init','${pixelId}',asd?{external_id:asd}:{});fbq('track','PageView');`)}
        </Script>
      )}
      {tiktokId && (
        <Script id="tiktok-pixel" strategy="afterInteractive">
          {run(`!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"],ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js",o=n&&n.partner;ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=r,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};n=document.createElement("script");n.type="text/javascript",n.async=!0,n.src=r+"?sdkid="+e+"&lib="+t;e=document.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};ttq.load('${tiktokId}');ttq.page();${DEVICE_JS}${TIKTOK_ID_JS}}(window,document,'ttq');`)}
        </Script>
      )}
      {CLARITY_ID && (
        // Not id="clarity": a browser exposes an element's id as window.<id>, and
        // Clarity then takes the <script> element for its own queue and never starts.
        <Script id="ms-clarity" strategy="lazyOnload">
          {run(`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y)})(window,document,"clarity","script","${CLARITY_ID}");`)}
        </Script>
      )}
      {pinterestId && (
        <Script id="pinterest-tag" strategy="afterInteractive">
          {run(`!function(e){if(!window.pintrk){window.pintrk=function(){window.pintrk.queue.push(Array.prototype.slice.call(arguments))};var n=window.pintrk;n.queue=[],n.version="3.0";var t=document.createElement("script");t.async=!0,t.src=e;var r=document.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r)}}("https://s.pinimg.com/ct/core.js");pintrk('load','${pinterestId}');pintrk('page');`)}
        </Script>
      )}
    </>
  );
}
