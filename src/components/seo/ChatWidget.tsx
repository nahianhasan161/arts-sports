import Script from "next/script";

/**
 * Social Sathi AI chat bubble (storefront only; not under /admin or /preview/).
 * Values can be changed with NEXT_PUBLIC_CHAT_WIDGET_{SRC,KEY,API,ANON};
 * set NEXT_PUBLIC_CHAT_WIDGET_KEY="off" to turn it off. All are public values.
 */
const DEFAULTS = {
  src: "https://social-sathi-ai.arts-sports.workers.dev/widget.js",
  key: "w_24c851c4546f4dbfb2c5d78c52006c55",
  api: "https://yddtsrcvoemysmuwgqus.supabase.co/functions/v1",
  anon: "sb_publishable_YlCxnOwptRWtpbtnztZ9qA_3GY0GMrg",
};

export function ChatWidget() {
  const pick = (v: string | undefined, d: string) => (v ?? "").trim() || d;
  const key = pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_KEY, DEFAULTS.key);
  if (key === "off") return null;
  const cfg = JSON.stringify({
    src: pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_SRC, DEFAULTS.src),
    key,
    api: pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_API, DEFAULTS.api),
    anon: pick(process.env.NEXT_PUBLIC_CHAT_WIDGET_ANON, DEFAULTS.anon),
  }).replace(/</g, "\\u003c");
  return (
    <Script id="chat-widget" strategy="lazyOnload">
      {`(function(c){var p=location.pathname;if(p.indexOf("/admin")===0||p.indexOf("/preview/")===0)return;var s=document.createElement("script");s.src=c.src;s.async=true;s.setAttribute("data-key",c.key);s.setAttribute("data-api",c.api);s.setAttribute("data-anon",c.anon);document.body.appendChild(s);})(${cfg});`}
    </Script>
  );
}
