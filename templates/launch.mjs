// "launch" template: a phone frame with the recording, a callout per shot, a caption strip,
// voice clips and an end card. Ported from the hand-built script of N2I's first launch video, which
// worked out the three layouts and their safe areas.
//
// render(timeline, brand, aspect) returns the index.html HyperFrames renders. It reads no files:
// clips, voice and logo are referenced as assets/clips/sN.mp4, assets/vo/vo-NN.mp3 and assets/logo.png.

import { emphasisHtml, escapeHtml, rgb } from "../scripts/lib/text.mjs";

export const ASPECTS = ["9x16", "1x1", "16x9"];

const r = (n) => Math.round(n * 1000) / 1000;

function baseCss(C) {
  return `
*{margin:0;padding:0;box-sizing:border-box}
html,body{overflow:hidden;background:${C.dark}}
#root{position:absolute;left:0;top:0;overflow:hidden;font-family:'Inter',sans-serif;color:#fff}
.bg{position:absolute;inset:0;background:radial-gradient(ellipse at 30% 20%,rgba(${rgb(C.accent)},.10),transparent 55%),linear-gradient(160deg,${C.brand} 0%,${C.deep} 55%,${C.dark} 100%)}
.frame{position:absolute;background:#070d0c;box-shadow:0 30px 80px rgba(0,0,0,.45),0 0 0 2px rgba(${rgb(C.light)},.12)}
.screen{position:absolute;overflow:hidden;background:#0c1312}
.screen video{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}
.co{position:absolute;display:flex;z-index:10}
.cap{position:absolute;display:flex;z-index:40}
.co-in{opacity:0}
.cap-in{opacity:0;text-align:center;text-wrap:balance;color:#fff;font-weight:700;background:rgba(${rgb(C.panel)},.94);box-shadow:0 0 0 2px rgba(${rgb(C.accent)},.55)}
.title .bar,.co .bar{height:8px;width:96px;background:${C.accent};border-radius:4px;margin-bottom:24px}
.end{position:absolute;inset:0}
.end-bg{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at 50% 30%,rgba(${rgb(C.accent)},.14),transparent 60%),linear-gradient(160deg,${C.brand} 0%,${C.deep} 60%,${C.dark} 100%)}
.end-c{position:absolute;left:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;opacity:0}
.end-c img{border-radius:22%;box-shadow:0 18px 50px rgba(0,0,0,.4)}
.end-c h2{font-weight:700;color:#fff}
.end-c .sub{font-weight:700;color:${C.accent}}
.end-c .url{font-weight:800;background:${C.light};color:${C.deep};border-radius:999px;white-space:nowrap}
.brand{position:absolute;display:flex;align-items:center;z-index:1}
.brand img{border-radius:22%}
.brand b{font-weight:800;color:#fff}
`;
}

function layouts(C, brand) {
  const badge = `<div class="brand" data-layout-ignore><img src="assets/logo.png" alt=""><b>${escapeHtml(brand.name)}</b><i>${escapeHtml(brand.byline)}</i></div>`;
  return {
    "9x16": {
      W: 1080, H: 1920, capShift: 0,
      css: `
.frame{left:146px;top:118px;width:788px;height:1675px;border-radius:92px}
.screen{left:14px;top:14px;width:760px;height:1647px;border-radius:78px}
.co{left:156px;width:768px;justify-content:center;align-items:flex-start;top:290px;height:110px}
.co .bar{display:none}
.co-in{background:rgba(${rgb(C.panel)},.94);border:3px solid ${C.accent};border-radius:70px;padding:16px 40px;font-size:52px;font-weight:700;line-height:1.1}
.co.title{height:400px}
.co.title .co-in{border-radius:48px;padding:44px 40px 40px;font-size:76px;font-weight:800;line-height:1.08;text-align:center;width:768px}
.co.title .bar{display:block;margin:0 auto 26px}
.cap{left:156px;top:1030px;width:768px;height:216px;align-items:flex-end;justify-content:center}
.cap-in{width:768px;font-size:40px;line-height:1.22;padding:20px 28px;border-radius:34px}
.end-c{top:290px;width:1080px;height:700px}
.end-c img{width:180px;margin-bottom:36px}
.end-c h2{font-size:58px;margin-bottom:14px}
.end-c .sub{font-size:38px;margin-bottom:48px}
.end-c .url{font-size:60px;padding:20px 40px}`,
      extra: ``,
    },
    "1x1": {
      W: 1080, H: 1080, capShift: 0,
      css: `
.frame{left:286px;top:6px;width:508px;height:1068px;border-radius:64px}
.screen{left:14px;top:14px;width:480px;height:1040px;border-radius:52px}
.co{left:34px;top:0;width:244px;height:1080px;align-items:center}
.co-in{font-size:40px;font-weight:700;line-height:1.12}
.co.title{left:40px;top:120px;width:740px;height:360px;align-items:flex-start;justify-content:center}
.co.title .co-in{background:${C.panel};border:3px solid ${C.accent};border-radius:44px;padding:34px 30px 30px;font-size:68px;font-weight:800;line-height:1.08;text-align:center;width:740px}
.co.title .bar{margin:0 auto 22px}
.brand{left:812px;top:70px;flex-direction:column;width:240px;text-align:center}
.brand img{width:96px;margin-bottom:14px}
.brand b{font-size:46px}
.brand i{font-style:normal;font-size:24px;color:${C.accent};font-weight:700;margin-top:4px}
.cap{left:50px;top:884px;width:980px;height:150px;align-items:center;justify-content:center}
.cap-in{width:980px;font-size:36px;line-height:1.22;padding:18px 30px;border-radius:30px}
.end-c{top:60px;width:1080px;height:760px}
.end-c img{width:170px;margin-bottom:30px}
.end-c h2{font-size:58px;margin-bottom:12px}
.end-c .sub{font-size:34px;margin-bottom:44px}
.end-c .url{font-size:64px;padding:18px 44px}`,
      extra: badge,
    },
    "16x9": {
      W: 1920, H: 1080, capShift: -370,
      css: `
.frame{left:250px;top:46px;width:471px;height:988px;border-radius:62px}
.screen{left:14px;top:14px;width:443px;height:960px;border-radius:50px}
.co{left:830px;top:190px;width:1000px;height:560px;align-items:center}
.co-in{font-size:112px;font-weight:800;line-height:1.06}
.co.title .co-in{font-size:118px}
.brand{left:830px;top:62px}
.brand img{width:76px;margin-right:20px}
.brand b{font-size:44px}
.brand i{font-style:normal;font-size:26px;color:${C.accent};font-weight:700;margin-left:16px}
.cap{left:810px;top:824px;width:1040px;height:170px;align-items:center;justify-content:center}
.cap-in{width:1040px;font-size:44px;line-height:1.22;padding:22px 36px;border-radius:34px}
.end-c{top:20px;width:1920px;height:780px}
.end-c img{width:190px;margin-bottom:34px}
.end-c h2{font-size:84px;margin-bottom:14px}
.end-c .sub{font-size:46px;margin-bottom:50px}
.end-c .url{font-size:100px;padding:24px 64px}`,
      extra: badge,
    },
  };
}

// Callout lines are joined with <br>; each line is escaped, and *word* becomes <em>word</em>.
const calloutHtml = (callout) => (Array.isArray(callout) ? callout : [callout]).map(emphasisHtml).join("<br>");

export function render(timeline, brand, aspect) {
  const C = brand.colors;
  const L = layouts(C, brand)[aspect];
  if (!L) throw new Error(`aspect must be one of ${ASPECTS.join(", ")}, got "${aspect}"`);
  const { shots, duration, endCard } = timeline;
  // Only plans that mark *words* get the style, so a plan without marks renders as before.
  const marked = shots.some((s) => [s.caption, s.callout].flat().some((t) => typeof t === "string" && t.includes("*")));
  const emCss = marked ? `\n.cap-in em,.co-in em{font-style:normal;color:${C.accent}}` : "";
  const first = shots[0].n, last = shots[shots.length - 1].n;
  const clips = [], cos = [], caps = [], auds = [], tw = [];

  for (const s of shots) {
    const dur = r(s.end - s.start);
    clips.push(`<video id="v${s.n}" class="clip" src="assets/clips/s${s.n}.mp4" muted playsinline data-start="${s.start}" data-duration="${dur}" data-track-index="1"></video>`);
    if (s.n !== first) tw.push(`tl.fromTo("#v${s.n}",{opacity:0},{opacity:1,duration:0.22,ease:"power1.out"},${s.start});`);
    if (s.callout) {
      const cd = r(s.end - s.start - (s.title ? 0.1 : 0.2));
      const cs = s.title ? r(s.start) : r(s.start + 0.2);
      const bar = s.title || aspect === "16x9" || aspect === "1x1" ? `<div class="bar"></div>` : "";
      cos.push(`<div id="co${s.n}" class="clip co${s.title ? " title" : ""}" data-start="${cs}" data-duration="${cd}" data-track-index="2"><div class="co-in" id="co${s.n}-in">${bar}${calloutHtml(s.callout)}</div></div>`);
      if (s.title) {
        // The opening title is on screen from the first frame; a later title card fades in.
        if (s.n === first) tw.push(`gsap.set("#co${s.n}-in",{opacity:1});`);
        else tw.push(`tl.fromTo("#co${s.n}-in",{opacity:0,y:26},{opacity:1,y:0,duration:0.5,ease:"power2.out"},${cs});`);
        tw.push(`tl.fromTo("#co${s.n}-in .bar",{scaleX:0,transformOrigin:"0% 50%"},{scaleX:1,duration:0.6,ease:"power2.out"},${r(cs + 0.2)});`);
      } else {
        tw.push(`tl.fromTo("#co${s.n}-in",{opacity:0,y:26},{opacity:1,y:0,duration:0.5,ease:"power2.out"},${cs});`);
      }
      tw.push(`tl.to("#co${s.n}-in",{opacity:0,y:-10,duration:0.28,ease:"power1.in"},${r(cs + cd - 0.32)});`);
    }
    caps.push(`<div id="cap${s.n}" class="clip cap" data-start="${s.capStart}" data-duration="${r(s.capEnd - s.capStart)}" data-track-index="3"><div class="cap-in" id="cap${s.n}-in">${emphasisHtml(s.caption)}</div></div>`);
    if (s.n === first) {
      tw.push(`gsap.set("#cap${s.n}-in",{opacity:1});`);
    } else {
      tw.push(`tl.fromTo("#cap${s.n}-in",{opacity:0,y:14},{opacity:1,y:0,duration:0.3,ease:"power2.out"},${r(s.capStart + 0.1)});`);
    }
    tw.push(`tl.to("#cap${s.n}-in",{opacity:0,duration:0.25,ease:"power1.in"},${r(s.capEnd - 0.3)});`);
    const id = String(s.n).padStart(2, "0");
    auds.push(`<audio id="vo-${id}" src="assets/vo/vo-${id}.mp3" data-start="${s.voAt}" data-duration="${s.voLen}" data-volume="1" data-track-index="5"></audio>`);
  }
  // The last caption re-centres over the end card (16:9 only).
  if (L.capShift) tw.push(`tl.to("#cap${last}-in",{x:${L.capShift},duration:0.5,ease:"power2.inOut"},${endCard.start});`);
  tw.push(`tl.fromTo("#end-bg",{opacity:0},{opacity:1,duration:0.5,ease:"power1.inOut"},${endCard.start});`);
  tw.push(`tl.fromTo("#end-c",{opacity:0,y:24},{opacity:1,y:0,duration:0.7,ease:"power2.out"},${endCard.contentAt});`);
  // Gentle phone breathing until the end card.
  tw.push(`tl.fromTo("#frame",{scale:1},{scale:1.015,duration:${endCard.start},ease:"none",transformOrigin:"50% 50%"},0);`);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=${L.W}, height=${L.H}" />
<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
<style>
html,body{width:${L.W}px;height:${L.H}px}
#root{width:${L.W}px;height:${L.H}px}
${baseCss(C)}
${L.css}${emCss}
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="${L.W}" data-height="${L.H}">
  <div class="bg"></div>
  ${L.extra}
  <div class="frame" id="frame"><div class="screen">
    ${clips.join("\n    ")}
  </div></div>
  ${cos.join("\n  ")}
  <div class="clip end" id="end" data-start="${endCard.start}" data-duration="${r(duration - endCard.start)}" data-track-index="4" style="z-index:30">
    <div class="end-bg" id="end-bg"></div>
    <div class="end-c" id="end-c">
      <img src="assets/logo.png" alt="">
      <h2>${escapeHtml(endCard.title)}</h2>
      <div class="sub">${escapeHtml(endCard.sub)}</div>
      <div class="url">${escapeHtml(endCard.url)}</div>
    </div>
  </div>
  ${caps.join("\n  ")}
  ${auds.join("\n  ")}
</div>
<script>
window.__timelines = window.__timelines || {};
const tl = gsap.timeline({ paused: true });
${tw.join("\n")}
window.__timelines["main"] = tl;
</script>
</body>
</html>
`;
}
