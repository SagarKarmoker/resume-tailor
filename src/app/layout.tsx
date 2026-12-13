import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import Script from "next/script";

import "./globals.css";

const hanken = Hanken_Grotesk({
  subsets: ["latin"],
  variable: "--font-hanken",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

/**
 * Pre-hydration cleanup for extension-injected attributes (Bitdefender adds `bis_*` /
 * `__processed_*` to elements before React hydrates, which React then reports as a
 * hydration mismatch on every stamped element — suppressHydrationWarning only covers
 * one level). This beforeInteractive script runs before the React bundles: it sweeps
 * those attributes off <html>/<body>/descendants and keeps sweeping via interval +
 * MutationObserver until shortly after window load, then disconnects. In browsers
 * without such an extension it is a no-op that removes itself from the page lifecycle.
 */
const EXTENSION_ATTR_CLEANUP = `(function(){try{
var clean=function(el){if(!el||!el.attributes)return;for(var i=el.attributes.length-1;i>=0;i--){var n=el.attributes[i].name;if(n.indexOf('bis_')===0||n.indexOf('__processed_')===0){el.removeAttribute(n);}}};
var sweep=function(){clean(document.documentElement);if(document.body)clean(document.body);var a=document.querySelectorAll('*');for(var i=0;i<a.length;i++)clean(a[i]);};
var iv=setInterval(sweep,50);
var mo=new MutationObserver(function(ms){for(var i=0;i<ms.length;i++){var t=ms[i].target;if(t&&t.nodeType===1)clean(t);}});
mo.observe(document.documentElement,{attributes:true,subtree:true,childList:true});
var done=false;
var rafLoop=function(){sweep();if(!done)requestAnimationFrame(rafLoop);};
requestAnimationFrame(rafLoop);
document.addEventListener('DOMContentLoaded',sweep);
window.addEventListener('load',function(){setTimeout(function(){done=true;sweep();clearInterval(iv);mo.disconnect();},2000);});
}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "Resume Modifier",
    template: "%s · Resume Modifier",
  },
  description:
    "Tailor your existing resume to a job description and get it back in the same format, with a conversation to refine it.",
  applicationName: "Resume Modifier",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#0A0A0A" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: browser extensions (e.g. Bitdefender's bis_*) inject
    // attributes onto <html>/<body> before hydration; those are not app-rendered diffs.
    <html
      lang="en"
      className={hanken.variable}
      suppressHydrationWarning
      data-scroll-behavior="smooth"
    >
      <body className="min-h-dvh antialiased" suppressHydrationWarning>
        <Script id="extension-attr-cleanup" strategy="beforeInteractive">
          {EXTENSION_ATTR_CLEANUP}
        </Script>
        {children}
      </body>
    </html>
  );
}
