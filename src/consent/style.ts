// One card, two places: in the middle of the screen over a dimmed page (a dialog), or at the
// lower edge (a bar). Every colour and measure goes through a custom property, so a site can
// dress it without touching it. The defaults follow the page's color-scheme and forced colours.
//
// Both answers share one rule. There is no second button style on purpose.
//
// What the page around the banner hands down is reset on the card (letter-spacing, text-transform
// and the like), so it looks the same on every site. On the card and not on the host, because a
// page rule such as "* { font-size: 24px }" reaches the host and nothing inside it. The font
// shorthand resets the font; family and size follow as longhands. A custom property cannot carry "inherit", so a site
// that wants its own font names it: --keksdose-font: var(--its-font).
export const STYLE = `
:host{position:fixed!important;inset:auto 0 0!important;z-index:2147483646!important;display:block!important;margin:0!important;padding:0!important;pointer-events:none!important}
.card{--bg:var(--keksdose-background,Canvas);--fg:var(--keksdose-color,CanvasText);
--line:var(--keksdose-border,color-mix(in srgb,var(--fg) 12%,var(--bg)));--soft:color-mix(in srgb,var(--fg) 5%,var(--bg));--dim:color-mix(in srgb,var(--fg) 64%,var(--bg));
--bbg:var(--keksdose-button-background,var(--fg));--bfg:var(--keksdose-button-color,var(--bg));--r:var(--keksdose-radius,1.25em);--s:var(--keksdose-space,1.5em);
font:400 16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-family:var(--keksdose-font,system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif);font-size:var(--keksdose-font-size,max(1rem,16px));
letter-spacing:normal;word-spacing:normal;text-transform:none;text-indent:0;text-shadow:none;white-space:normal;text-align:start;-webkit-font-smoothing:antialiased}
@supports(color:light-dark(#000,#fff)){.card{--bg:var(--keksdose-background,light-dark(#fff,#1e1e20));--fg:var(--keksdose-color,light-dark(#1d1d1f,#f5f5f7))}}
@media(max-width:26em){.card{--s:var(--keksdose-space,1.25em)}}
*{box-sizing:border-box}
h2,p,ul{margin:0;padding:0}
ul{list-style:none}
p,ul{font-size:.9375em}
b{font-weight:600}
.card{pointer-events:auto;display:flex;flex-direction:column;width:min(27em,100vw - 2em);max-width:none;max-height:calc(100vh - 2em);max-height:calc(100dvh - 2em);padding:0;overflow:hidden;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:var(--r);box-shadow:0 1.5em 4em -1em rgb(0 0 0/.3),0 .25em 1em rgb(0 0 0/.08)}
dialog.card{margin:auto}
dialog:not([open]){display:none}
dialog::backdrop{background:var(--keksdose-scrim,rgb(0 0 0/.28));-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
section.card{margin:0 1em 1em;max-height:60vh;max-height:60dvh}
section.card[data-aside]{animation:none;opacity:0;pointer-events:none}
dialog.loose{position:static;margin:0 1em 1em;max-height:60vh;max-height:60dvh}
.text{display:grid;gap:.75em;min-height:0;padding:var(--s) var(--s) 0;overflow:auto;overscroll-behavior:contain}
h2{font-size:1.1875em;line-height:1.25;font-weight:600;letter-spacing:-.012em}
h2:focus{outline:0}
.fine{font-size:.8125em;color:var(--dim)}
.credit{flex:none;margin:0;padding:0 var(--s) .75em;text-align:center;font-size:.6875em;color:var(--dim)}.credit a{color:inherit}
.sr{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.why{background:var(--soft);border-radius:calc(var(--r)*.6)}
.why li{display:grid;gap:.1em;padding:.7em .9em}
.why li+li{border-top:1px solid var(--line)}
.why span{color:var(--dim)}
.actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(8.5em,1fr));grid-auto-rows:1fr;gap:.5em;flex:none;padding:1.25em var(--s) 0;container-type:inline-size}@container(max-width:26.49em){[data-keksdose=save]{grid-column:1/-1}}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.answer{min-height:2.95em;padding:.5em .6em;border:1px solid var(--bbg);border-radius:calc(var(--r)*.6);background:var(--bbg);color:var(--bfg);font-size:.9375em;font-weight:600;overflow-wrap:anywhere;transition:opacity .15s,transform .1s}
.answer:hover{opacity:.85}
.answer:active{opacity:.7;transform:scale(.98)}
.foot{display:flex;flex-wrap:wrap;justify-content:center;gap:0 1.25em;flex:none;padding:.75em var(--s) 1em;font-size:.8125em}
.link,a{padding:.5em 0;border:0;border-radius:.25em;background:none;color:var(--dim);text-decoration:none}
.link{color:var(--fg);font-weight:500}
.top{display:flex;justify-content:space-between;align-items:baseline;gap:1em}
.top .link,.head .link{flex:none;font-size:.8125em;padding:.25em 0}
.head .link{margin-inline-start:auto}
.link:hover,a:hover{text-decoration:underline;text-underline-offset:.2em}
.link:active,a:active{opacity:.6}
p a{padding:0;color:inherit;text-decoration:underline;text-underline-offset:.2em}
:focus-visible{outline:2px solid var(--keksdose-focus,var(--fg));outline-offset:2px}
[data-keksdose=dialog]{width:min(34em,100vw - 2em)}
.head{display:flex;justify-content:space-between;align-items:center;gap:1em;flex:none;padding:var(--s) var(--s) 0}
.x{flex:none;width:1.6em;height:1.6em;padding:0;border:0;border-radius:50%;background:var(--soft);color:var(--dim);font-size:1.25em;line-height:1}
.x:hover{color:var(--fg)}
.x:active{opacity:.6}
[data-keksdose=dialog] .text{gap:0;padding-top:.75em}
[data-keksdose=dialog] .text>p{padding-bottom:1em;color:var(--dim)}
[data-keksdose=dialog] .actions{padding:1em var(--s) var(--s);border-top:1px solid var(--line)}
.category{display:grid;gap:.3em;padding:.9em 0;border-top:1px solid var(--line)}
.category p{color:var(--dim)}
label{display:flex;flex-direction:row-reverse;justify-content:space-between;align-items:center;gap:1em;font-size:.9375em;font-weight:600;cursor:pointer}
small{font-size:.8667em;font-weight:400;color:var(--dim)}
input{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:2.75em;height:1.625em;margin:0;border-radius:1em;background:#bbb;background:color-mix(in srgb,var(--fg) 24%,var(--bg));box-shadow:inset 0 0 0 1px var(--dim);cursor:pointer;transition:background .2s}
input::before{content:"";position:absolute;top:2px;left:2px;width:calc(1.625em - 4px);height:calc(1.625em - 4px);border-radius:50%;background:#fff;box-shadow:0 1px 3px rgb(0 0 0/.25);transition:transform .2s}
input:checked{background:var(--bbg);box-shadow:none}
input:checked::before{transform:translateX(1.125em);background:var(--bfg)}
input:disabled{opacity:.45;cursor:default}
details{font-size:.8125em;color:var(--dim)}
summary{width:fit-content;padding:.3em 0;border-radius:.25em;cursor:pointer}
details ul{font-size:1em}
details li{padding:.5em 0;overflow-wrap:anywhere}
details li+li{border-top:1px solid var(--line)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.95em;color:var(--fg)}
@keyframes rise{from{opacity:0;transform:translateY(.75em) scale(.98)}}
@keyframes fade{from{opacity:0}}
.enter{animation:rise .28s cubic-bezier(.2,.8,.2,1)}
.enter::backdrop{animation:fade .28s ease-out}
@media(prefers-reduced-motion:reduce){*,*::before,::backdrop{animation:none!important;transition:none!important}}@media(max-height:30em){.card{overflow:auto}.text{flex:none;overflow:visible}}
@media(forced-colors:active){.answer{border-color:ButtonText}input{-webkit-appearance:auto;appearance:auto;width:1.25em;height:1.25em;background:none}input::before{content:none}}
@media print{:host,dialog{display:none!important}}
`.replace(/\n/g, '');
