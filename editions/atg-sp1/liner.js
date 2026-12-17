/* HHLS — Hill House Listening Session
   Renders an edition from edition.json. No dependencies.
   The page never navigates, so the audio keeps playing while the
   listener scrolls the galleries or opens the lightbox. */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) {
      if (c == null || c === false || c === "") continue;
      node.append(c instanceof Node ? c : document.createTextNode(c));
    }
    return node;
  };

  const fmt = (s) => {
    if (!isFinite(s)) return "--:--";
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = h ? String(m).padStart(2, "0") : m;
    return (h ? h + ":" : "") + mm + ":" + String(sec).padStart(2, "0");
  };

  const pad2 = (n) => String(n).padStart(2, "0");
  // Sample numbers: 01-99, or 001-128 once a pack runs past 99
  let sampleWidth = 2;
  const padN = (n) => String(n).padStart(sampleWidth, "0");

  /* ---------- boot ---------- */

  fetch("edition.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(render)
    .catch((err) => {
      console.error("[HHLS] could not load edition.json", err);
      $("#sections").append(el("p", { class: "noscript" },
        "Could not load edition.json. If you opened this file directly, run the local preview instead (see README)."));
    });

  function render(ed) {
    const r = ed.release || {};
    const label = ed.label || {};
    const theme = ed.theme || {};

    document.documentElement.dataset.theme = theme.mode || "light";
    if (theme.accent) document.documentElement.style.setProperty("--accent", theme.accent);
    if (theme.mode === "blueprint") roomView(ed.cover);
    document.title = [r.title, r.artist].filter(Boolean).join(" — ") + " · " + (label.name || "HHLS");

    const binds = {
      catalog: r.catalog,
      edition: r.edition,
      dateDisplay: r.dateDisplay || r.date,
      title: r.title,
      artist: r.artist,
      intro: r.intro,
      audioTitle: ed.audio?.title || r.title,
      labelLine: [label.name, label.year].filter(Boolean).join(" · "),
    };
    $$("[data-bind]").forEach((n) => {
      const v = binds[n.dataset.bind];
      if (v) n.textContent = v; else n.hidden = true;
    });
    const time = $("time[data-bind]");
    if (r.date) time.setAttribute("datetime", r.date);
    // The slash between edition and date only shows when both are there
    if (!binds.edition || !binds.dateDisplay) $(".eyebrow .sep").hidden = true;
    // "release": {"showTitle": false} keeps the big title for screen readers only
    // and sets the edition line under the artist name
    if (r.showTitle === false) {
      $("#release-title").classList.add("visually-hidden");
      $(".artist").after($(".eyebrow"));
      document.body.classList.add("title-hidden");
    }
    // "release": {"link": {"label": "...", "href": "..."}} adds a link under the intro,
    // e.g. to the site that is releasing the project
    if (r.link?.href) {
      $(".intro").after(el("a", { class: "mono release-link", href: r.link.href, target: "_blank", rel: "noopener" },
        (r.link.label || r.link.href) + " ↗"));
    }
    // "cover": {"size": "large"} gives the cover more of the opening spread
    // and moves the player below as a full-width band, so the cover and title sit level
    // Blueprint: title and player hover side by side over the studio floor
    if (theme.mode === "blueprint" && ed.cover?.size !== "large") $(".sleeve").append($("#player"));
    scrollCue();
    if (ed.cover?.size === "large") {
      document.body.classList.add("cover-large");
      $(".sleeve").append($("#player"));
      $(".player-head").append($(".player-foot"));
    }

    const cover = $("[data-bind-src=cover]");
    if (ed.cover?.src) { cover.src = ed.cover.src; cover.alt = ed.cover.alt || r.title || ""; }
    else cover.closest("figure").hidden = true;

    // Optional full-width image(s) that close the page, echoing the cover.
    // Several images sit side by side at a shared height.
    const closingImgs = ed.closing?.images || (ed.closing?.src ? [ed.closing] : []);
    if (closingImgs.length) {
      const fig = $(".closing");
      closingImgs.forEach((c) => {
        const img = el("img", { src: c.src, alt: c.alt || "", decoding: "async" });
        // Width share follows aspect ratio so every image ends up the same height
        const fit = () => { if (img.naturalHeight) img.style.flexGrow = img.naturalWidth / img.naturalHeight; };
        img.addEventListener("load", fit);
        fig.append(img);
      });
      fig.hidden = false;
    }

    buildPlaylist(ed);
    const builders = { tracklist, records, process, notes, downloads };
    const host = $("#sections");
    let n = 0;
    for (const key of ed.sections || Object.keys(builders)) {
      const build = builders[key];
      if (!build || !ed[key]) continue;
      const node = build(ed[key], ed, ++n);
      if (node) host.append(node);
    }

    setupPlayer(ed);
  }

  /* ---------- sections ---------- */

  function section(id, n, data, body) {
    return el("section", { class: "section", id, "aria-labelledby": id + "-h" },
      el("div", { class: "section-label" },
        el("h2", { id: id + "-h" }, data.heading),
        data.intro ? el("p", {}, data.intro) : null),
      el("div", { class: "section-body" }, body));
  }

  // Every playable track on the page, final mix first. The player loads
  // from this list; tracklist rows point into it by index.
  const playlist = [];
  let selectTrack = () => {};

  function buildPlaylist(ed) {
    const t = ed.tracklist || {};
    const mix = t.mix?.length ? t.mix : [];
    mix.forEach((m, i) => {
      const src = m.src || (i === 0 && ed.audio?.src);
      if (src) playlist.push({ title: m.title, src, waveform: m.waveform || (i === 0 && ed.audio?.waveform), label: `Track ${m.no || pad2(i + 1)} · Final mix`, download: m.download !== false, row: m });
    });
    if (!playlist.length && ed.audio?.src) {
      playlist.push({ title: ed.audio.title, src: ed.audio.src, waveform: ed.audio.waveform, label: "Final mix" });
    }
    sampleWidth = Math.max(2, String((t.samples || []).length).length);
    (t.samples || []).forEach((s, i) => {
      if (s.src) playlist.push({ title: s.title, src: s.src, waveform: s.waveform, label: `Sample ${padN(i + 1)}`, download: s.download === true, sample: true, row: s });
    });
  }

  function trackRow(item, no, titleClass) {
    const idx = playlist.findIndex((p) => p.row === item);
    const inner = [
      el("span", { class: "no" }, no),
      el("span", { class: titleClass }, item.title),
      el("span", { class: "dur" }, item.duration || ""),
    ];
    if (idx < 0) return el("li", {}, inner);
    return el("li", {}, el("button", {
      class: "track", type: "button", "data-track": idx,
      "aria-label": `Play ${item.title}`,
      onclick: () => selectTrack(idx),
    }, el("span", { class: "eq", "aria-hidden": "true" }, el("i"), el("i"), el("i")), inner));
  }

  function tracklist(t, ed, n) {
    const mix = t.mix?.length ? el("ol", { class: "tracks" },
      t.mix.map((m) => trackRow(m, m.no || "", "mix"))) : null;
    const samples = t.samples?.length ? [
      el("p", { class: "mono tracks-sub" }, t.samplesHeading || "Samples"),
      t.samplesNote ? el("p", { class: "tracks-note" }, t.samplesNote) : null,
      el("ol", { class: "tracks samples" },
        t.samples.map((s, i) => trackRow(s, padN(i + 1), "title"))),
    ] : [];
    return section("tracklist", n, t, [mix, ...samples]);
  }

  function records(rec, ed, n) {
    const items = rec.items || [];
    const grid = el("div", { class: "grid" }, items.map((item, i) => {
      const imgs = item.images || [];
      if (!imgs.length) return null;
      return el("div", { class: "tile static" },
        el("div", { class: "frame" },
          el("img", { src: imgs[0].thumb || imgs[0].src, alt: imgs[0].alt || recordName(item) || `Record ${i + 1}`, loading: "lazy", decoding: "async" })),
        el("div", { class: "cap" },
          item.artist ? el("b", {}, item.artist) : null,
          item.title ? el(item.artist ? "span" : "b", {}, item.title) : null,
          (item.label || item.year) ? el("span", {}, el("br"), [item.label, item.year].filter(Boolean).join(" · ")) : null));
    }));
    return section("records", n, rec, grid);
  }

  const recordName = (r) => [r.artist, r.title].filter(Boolean).join(" — ");

  function process(p, ed, n) {
    const items = (p.items || []).filter((i) => i.src);
    const slides = items.map((it, i) => ({
      type: it.type || "image", src: it.src, poster: it.poster, alt: it.alt || it.caption || "",
      notes: it.caption, pos: items.length > 1 ? `${i + 1} / ${items.length}` : "",
    }));
    const grid = el("div", { class: "grid process" }, items.map((it, i) =>
      el("button", { class: "tile", type: "button", onclick: () => openLightbox(slides, i) },
        el("div", { class: "frame" }, it.type === "video"
          ? el("video", { src: it.src, poster: it.poster, muted: true, playsinline: true, preload: "metadata" })
          : el("img", { src: it.thumb || it.src, alt: it.alt || it.caption || "", loading: "lazy", decoding: "async" })),
        el("div", { class: "cap" },
          it.caption ? el("span", {}, it.caption) : null))));
    return section("process", n, p, grid);
  }

  function notes(no, ed, n) {
    const body = el("div", { class: "notes-body" },
      (no.paragraphs || []).map((p) => el("p", {}, p)),
      no.credits?.length ? el("dl", { class: "credits" },
        no.credits.flatMap((c) => [el("dt", {}, c.role), el("dd", {}, c.href ? el("a", { href: c.href }, c.name) : c.name)])) : null);
    return section("notes", n, no, body);
  }

  function downloads(d, ed, n) {
    if (!d.items?.length) return null;
    // Files on this site download directly; links elsewhere (e.g. Google Drive) open in a new tab
    const list = el("ul", { class: "downloads" }, d.items.map((it) => {
      const external = /^https?:/.test(it.href);
      return el("li", {}, el("a", external
          ? { href: it.href, target: "_blank", rel: "noopener" }
          : { href: it.href, download: "" },
        el("span", { class: "dl-label" }, it.label),
        el("span", { class: "mono" }, (it.meta ? it.meta + "  " : "") + "↓")));
    }));
    return section("downloads", n, d, list);
  }

  /* ---------- player ---------- */

  function setupPlayer(ed) {
    const audio = $("#audio");
    const player = $("#player");
    const dock = $("#dock");
    // Two seekable waveforms: the big one in the sleeve and a small one in the dock
    const waves = $$(".wave").map((node) => ({ node, canvas: $("canvas", node), hover: $(".wave-hover", node), x: null }));
    const vol = $(".volume input", player);
    const dl = $(".download-mp3", player);
    const r = ed.release || {};

    if (!playlist.length) { player.hidden = true; return; }

    let current = -1;
    let peaks = null;
    let duration = 0;

    // Switching while sound is playing: fade the current track out first so the
    // cut doesn't click. The newest request wins if the listener clicks around quickly.
    let swap = 0;
    function loadTrack(i, play) {
      const id = ++swap;
      if (fader && !audio.paused) fader.out(70).then(() => { if (id === swap) switchTo(i, play); });
      else switchTo(i, play);
    }

    function switchTo(i, play) {
      const tr = playlist[i];
      if (!tr) return;
      current = i;
      peaks = null;
      duration = 0;
      audio.src = tr.src;
      audio.load();
      // The final mix is downloadable by default; samples only if "download": true
      dl.hidden = !tr.download;
      if (tr.download) {
        dl.href = tr.src;
        dl.setAttribute("download", tr.src.split("/").pop());
      } else {
        dl.removeAttribute("href");
      }
      $$(".track-title").forEach((n) => { n.textContent = tr.title; n.hidden = false; });
      $$(".track-label").forEach((n) => (n.textContent = tr.label || ""));
      $$(".t-dur").forEach((n) => (n.textContent = tr.row?.duration || "--:--"));
      $$(".track[data-track]").forEach((b) =>
        b.toggleAttribute("aria-current", +b.dataset.track === i));
      $$(".skip.next").forEach((b) => (b.disabled = i >= playlist.length - 1));
      if (tr.waveform) {
        fetch(tr.waveform).then((res) => res.json()).then((w) => {
          if (current !== i) return;
          peaks = w.peaks;
          if (!duration && w.duration) setDuration(w.duration);
          draw();
        }).catch(() => draw());
      }
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: tr.title,
          artist: r.artist,
          album: [ed.label?.name, r.title].filter(Boolean).join(" — "),
          artwork: ed.cover?.src ? [{ src: new URL(ed.cover.src, location.href).href }] : [],
        });
      }
      sync();
      if (play) audio.play().catch(() => {});
    }

    selectTrack = (i) => {
      if (i === current) { toggle(); return; }
      loadTrack(i, true);
    };

    const setDuration = (d) => {
      duration = d;
      $$(".t-dur").forEach((n) => (n.textContent = fmt(d)));
    };

    const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

    const draw = () => waves.forEach(drawWave);

    function drawWave({ canvas, x: hoverX }) {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w) return;
      canvas.width = w * dpr; canvas.height = h * dpr;
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const progress = duration ? audio.currentTime / duration : 0;
      const ink = css("--ink"), base = css("--wave"), accent = css("--accent");
      const mid = h / 2;

      if (!peaks) {
        ctx.fillStyle = base; ctx.fillRect(0, mid - .5, w, 1);
        ctx.fillStyle = ink; ctx.fillRect(0, mid - .5, w * progress, 1);
      } else {
        const barW = 2, gap = 1, count = Math.floor(w / (barW + gap));
        for (let i = 0; i < count; i++) {
          const a = Math.floor((i / count) * peaks.length);
          const b = Math.max(a + 1, Math.floor(((i + 1) / count) * peaks.length));
          let p = 0;
          for (let k = a; k < b; k++) p = Math.max(p, peaks[k]);
          const bh = Math.max(1, p * (h - 4));
          const x = i * (barW + gap);
          ctx.fillStyle = x / w < progress ? ink : base;
          ctx.fillRect(x, mid - bh / 2, barW, bh);
        }
      }
      if (hoverX != null) {
        ctx.fillStyle = accent;
        ctx.fillRect(Math.round(hoverX), 0, 1, h);
      }
    }

    const sync = () => {
      const t = audio.currentTime;
      $$(".t-cur").forEach((n) => (n.textContent = fmt(t)));
      const pct = duration ? (t / duration) * 100 : 0;
      waves.forEach(({ node }) => {
        node.setAttribute("aria-valuenow", Math.round(pct));
        node.setAttribute("aria-valuetext", fmt(t));
      });
      draw();
    };

    const setPlaying = (on) => {
      document.body.classList.toggle("is-playing", on);
      $$(".play").forEach((b) => b.setAttribute("aria-label", on ? "Pause" : "Play"));
      if (on) showDock(true);
    };

    const toggle = () => {
      if (audio.paused) audio.play().catch(() => {});
      else if (fader) fader.out(60).then(() => audio.pause());
      else audio.pause();
    };

    // Back restarts the track if it's a few seconds in, otherwise steps back one
    const prev = () => {
      if (audio.currentTime > 3 || current === 0) { audio.currentTime = 0; sync(); }
      else loadTrack(current - 1, !audio.paused);
    };
    const next = () => { if (current < playlist.length - 1) loadTrack(current + 1, !audio.paused); };

    $$(".play").forEach((b) => b.addEventListener("click", toggle));
    $$(".skip.prev").forEach((b) => b.addEventListener("click", prev));
    $$(".skip.next").forEach((b) => b.addEventListener("click", next));
    // A single-track edition has nowhere to skip to
    if (playlist.length < 2) $$(".skip").forEach((b) => (b.hidden = true));
    audio.addEventListener("play", () => setPlaying(true));
    audio.addEventListener("pause", () => setPlaying(false));
    // A sample that finishes rolls into the next one; the final mix just stops
    audio.addEventListener("ended", () => {
      setPlaying(false);
      if (playlist[current]?.sample && current < playlist.length - 1) loadTrack(current + 1, true);
    });
    audio.addEventListener("timeupdate", sync);
    audio.addEventListener("loadedmetadata", () => { setDuration(audio.duration); sync(); });
    audio.addEventListener("durationchange", () => isFinite(audio.duration) && setDuration(audio.duration));

    vol.addEventListener("input", () => (audio.volume = +vol.value));

    // Scrubbing on either waveform: click, drag (mouse or touch), keyboard
    const seekTo = (f) => {
      if (!duration) return;
      audio.currentTime = f * duration;
      sync();
    };
    waves.forEach((w) => {
      const { node, hover } = w;
      const fraction = (e) => {
        const r = node.getBoundingClientRect();
        return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      };
      let dragging = false;
      node.addEventListener("pointerdown", (e) => {
        dragging = true;
        node.setPointerCapture(e.pointerId);
        seekTo(fraction(e));
      });
      node.addEventListener("pointermove", (e) => {
        const f = fraction(e);
        w.x = f * node.clientWidth;
        if (duration && (e.pointerType === "mouse" || dragging)) {
          hover.hidden = false;
          hover.style.left = w.x + "px";
          hover.textContent = fmt(f * duration);
        }
        if (dragging) seekTo(f); else drawWave(w);
      });
      const endDrag = (e) => {
        dragging = false;
        // Touch has no hover, so clear the marker once the finger lifts
        if (e.pointerType !== "mouse") { w.x = null; hover.hidden = true; drawWave(w); }
      };
      node.addEventListener("pointerup", endDrag);
      node.addEventListener("pointercancel", endDrag);
      node.addEventListener("pointerleave", () => { if (!dragging) { w.x = null; hover.hidden = true; drawWave(w); } });
      node.addEventListener("keydown", (e) => {
        const step = e.shiftKey ? 30 : 5;
        if (e.key === "ArrowRight") { audio.currentTime = Math.min(duration, audio.currentTime + step); e.preventDefault(); }
        else if (e.key === "ArrowLeft") { audio.currentTime = Math.max(0, audio.currentTime - step); e.preventDefault(); }
        else if (e.key === "Home") { audio.currentTime = 0; e.preventDefault(); }
        else if (e.key === "End") { audio.currentTime = duration; e.preventDefault(); }
        sync();
      });
    });

    // Space bar plays/pauses unless the listener is in a form field or button
    document.addEventListener("keydown", (e) => {
      if (e.code !== "Space" || e.target.closest("input, textarea, button, a, [role=slider]")) return;
      e.preventDefault();
      toggle();
    });

    // Dock appears once the main player scrolls away, or once playback starts
    let pinned = false;
    function showDock(force) {
      if (force) pinned = true;
      const visible = pinned || !playerInView;
      dock.classList.toggle("show", visible);
      dock.setAttribute("aria-hidden", String(!visible));
      // The dock waveform may not have been sized yet, so draw it on the way in
      if (visible) requestAnimationFrame(draw);
    }
    let playerInView = true;
    new IntersectionObserver(([entry]) => {
      playerInView = entry.isIntersecting;
      showDock(false);
    }).observe(player);

    // Lock screen / headphone controls (metadata is set per track in loadTrack)
    if ("mediaSession" in navigator) {
      navigator.mediaSession.setActionHandler("play", () => audio.play());
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("seekto", (d) => { audio.currentTime = d.seekTime; });
      navigator.mediaSession.setActionHandler("previoustrack", prev);
      navigator.mediaSession.setActionHandler("nexttrack", next);
    }

    let raf;
    window.addEventListener("resize", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
    loadTrack(0, false);
  }

  /* ---------- lightbox ---------- */

  const lb = $("#lightbox");
  let lbSlides = [], lbIndex = 0, lbReturn = null;

  function openLightbox(slides, index) {
    lbSlides = slides;
    lbIndex = index;
    lbReturn = document.activeElement;
    showSlide();
    lb.show();
    document.documentElement.style.overflow = "hidden";
    $(".lb-close", lb).focus();
  }

  function closeLightbox() {
    const v = $("video", lb); if (v) v.pause();
    lb.close();
    document.documentElement.style.overflow = "";
    lbReturn?.focus();
  }

  function showSlide() {
    const s = lbSlides[lbIndex];
    const media = $(".lb-media", lb);
    media.replaceChildren(s.type === "video"
      ? el("video", { src: s.src, poster: s.poster, controls: true, playsinline: true })
      : el("img", { src: s.src, alt: s.alt || "" }));
    $(".lb-caption", lb).replaceChildren(
      s.title ? el("div", { class: "t" }, s.title) : null,
      s.meta ? el("div", { class: "m" }, s.meta) : null,
      s.notes ? el("div", { class: "n" }, s.notes) : null,
      s.pos !== "" ? el("div", { class: "pos" }, s.pos || `${lbIndex + 1} / ${lbSlides.length}`) : null);
    $(".lb-prev", lb).hidden = lbSlides.length < 2;
    $(".lb-next", lb).hidden = lbSlides.length < 2;
    // Preload neighbours
    [lbIndex - 1, lbIndex + 1].forEach((i) => {
      const n = lbSlides[(i + lbSlides.length) % lbSlides.length];
      if (n && n.type !== "video") new Image().src = n.src;
    });
  }

  const step = (d) => { lbIndex = (lbIndex + d + lbSlides.length) % lbSlides.length; showSlide(); };

  $(".lb-close", lb).addEventListener("click", closeLightbox);
  $(".lb-prev", lb).addEventListener("click", () => step(-1));
  $(".lb-next", lb).addEventListener("click", () => step(1));
  lb.addEventListener("click", (e) => { if (e.target === lb || e.target.classList.contains("lb-media")) closeLightbox(); });
  document.addEventListener("keydown", (e) => {
    if (!lb.open) return;
    if (e.key === "Escape") { e.preventDefault(); closeLightbox(); }
    else if (e.key === "ArrowRight") step(1);
    else if (e.key === "ArrowLeft") step(-1);
  });
  // Swipe on touch screens
  let touchX = null;
  lb.addEventListener("touchstart", (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
    touchX = null;
  });


  /* ---------- listening: graphic EQ levels and a beat light ----------
     The audio element is routed through an analyser once playback starts.
     cb(levels[16] | null, beat, pulse, {low, mid, high}) runs every frame while sound is playing. */
  /* ---------- scroll cue ----------
     A small "Scroll" arrow under the title block, shown only while there is
     more of the edition below the first screen. It fades once the listener scrolls. */
  function scrollCue() {
    const cue = el("button", { class: "scroll-cue mono", type: "button", "aria-label": "Scroll down to the rest of the edition" },
      "Scroll",
      el("span", { class: "chev", "aria-hidden": "true" }));
    $(".sleeve-text").append(cue);
    cue.addEventListener("click", () => {
      const target = $("#sections > *") || $(".colophon");
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    const check = () => {
      const more = document.documentElement.scrollHeight - innerHeight > 120;
      cue.classList.toggle("show", more && scrollY < 60);
    };
    addEventListener("scroll", check, { passive: true });
    addEventListener("resize", check);
    addEventListener("load", check);
    requestAnimationFrame(() => requestAnimationFrame(check));
    setTimeout(check, 1200);
  }

  // Set once audio runs through Web Audio: short gain ramps that take the click out of cuts
  let fader = null;

  function listen(cb) {
    const audio = $("#audio");
    if (!audio || !(window.AudioContext || window.webkitAudioContext)) return;
    const lamps = $$(".player-head, .dock").map((host) => {
      const lamp = el("span", { class: "beat mono", "aria-hidden": "true" }, el("i"), "Beat");
      host.append(lamp);
      return lamp;
    });
    let ctx, an, bins, raf = 0, avg = 0, lastBeat = 0, pulse = 0;
    const DRIVERS = [[35, 200], [200, 2500], [2500, 16000]], peak = [.05, .05, .05];
    const edges = Array.from({ length: 17 }, (_, i) => 40 * Math.pow(16000 / 40, i / 16)); // 16 log-spaced bands
    const setup = () => {
      if (ctx) return true;
      try {
        ctx = new (window.AudioContext || window.webkitAudioContext)();
        const src = ctx.createMediaElementSource(audio);
        an = ctx.createAnalyser();
        an.fftSize = 2048; an.smoothingTimeConstant = .72;
        const gain = ctx.createGain();
        src.connect(gain); gain.connect(an); an.connect(ctx.destination);
        bins = new Uint8Array(an.frequencyBinCount);
        const ramp = (to, ms) => {
          const t = ctx.currentTime, g = gain.gain;
          g.cancelScheduledValues(t);
          g.setValueAtTime(g.value, t);
          g.linearRampToValueAtTime(to, t + ms / 1000);
        };
        fader = {
          out: (ms) => { ramp(0, ms); return new Promise((res) => setTimeout(res, ms + 15)); },
          in: (ms) => { gain.gain.setValueAtTime(0, ctx.currentTime); ramp(1, ms); },
        };
        // every start (new track or resume) comes in on a short fade
        audio.addEventListener("playing", () => fader.in(45));
        // jumping around the waveform: duck while seeking, come back in once it lands
        audio.addEventListener("seeking", () => { if (!audio.paused) ramp(0, 20); });
        audio.addEventListener("seeked", () => { if (!audio.paused) fader.in(45); });
        return true;
      } catch (e) { console.warn("[HHLS] EQ unavailable", e); ctx = null; return false; }
    };
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      an.getByteFrequencyData(bins);
      const hz = ctx.sampleRate / an.fftSize;
      const levels = edges.slice(0, 16).map((lo, b) => {
        const i0 = Math.max(1, Math.floor(lo / hz)), i1 = Math.max(i0 + 1, Math.ceil(edges[b + 1] / hz));
        let m = 0; for (let i = i0; i < i1 && i < bins.length; i++) m = Math.max(m, bins[i]);
        return Math.min(1, Math.pow(m / 255, 1.6) * (1 + b * .03));
      });
      // beat: low-end energy jumping well above its recent average
      let e = 0; const lo1 = Math.ceil(150 / hz);
      for (let i = 1; i <= lo1; i++) e += bins[i];
      e /= lo1 * 255;
      avg = avg * .95 + e * .05;
      let beat = false;
      if (e > .3 && e > avg * 1.28 && t - lastBeat > 260) {
        beat = true; lastBeat = t; pulse = 1;
        lamps.forEach((l) => { l.classList.add("on"); setTimeout(() => l.classList.remove("on"), 110); });
      }
      pulse *= .86;
      // driver energy for lows / mids / highs, each auto-levelled against its own recent peak
      const drive = ["low", "mid", "high"].reduce((o, band, n) => {
        const [f0, f1] = DRIVERS[n];
        const i0 = Math.max(1, Math.floor(f0 / hz)), i1 = Math.min(bins.length, Math.ceil(f1 / hz));
        let sum = 0; for (let i = i0; i < i1; i++) sum += bins[i];
        const v = sum / Math.max(1, i1 - i0) / 255;
        peak[n] = Math.max(v, peak[n] * .996, .05);
        o[band] = Math.pow(v / peak[n], 3);
        return o;
      }, {});
      cb(levels, beat, pulse, drive);
    };
    const stop = () => {
      cancelAnimationFrame(raf); raf = 0;
      let k = 0; const fall = () => { if (raf || k++ > 30) return; cb(null, false, 0); requestAnimationFrame(fall); };
      fall();
    };
    audio.addEventListener("play", () => {
      if (!setup()) return;
      if (ctx.state === "suspended") ctx.resume();
      if (!raf && !matchMedia("(prefers-reduced-motion: reduce)").matches) raf = requestAnimationFrame(frame);
    });
    audio.addEventListener("pause", stop);
    audio.addEventListener("ended", stop);
  }

  /* ---------- blueprint room ----------
     A window frame onto a listening room in one-point perspective, drawn to
     the viewport. Arriving from the building, the view starts pressed up
     against the glass and steps back; scrolling eases a little closer in. */
  function roomView(coverInfo) {
    const root = document.documentElement;
    const view = el("div", { class: "room-view", "aria-hidden": "true" });
    const cam = el("div", { class: "cam" });
    view.append(cam);
    // the cover hangs in the frame on the back wall
    const art = coverInfo?.src ? el("img", { class: "room-art", src: coverInfo.src, alt: "" }) : null;
    let aspect = 1;
    // graphic EQ canvas (drawn into the console) and the audio analysis that drives it
    const eq = el("canvas", { class: "room-eq" });
    const dpr = Math.min(2, devicePixelRatio || 1);
    let eqBox = { x: 0, y: 0, w: 0, h: 0 };
    const peaksHold = [];
    const paintEq = (levels) => {
      const ctx = eq.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, eqBox.w, eqBox.h);
      const G = eqBox.w < 160 ? 4 : 5, cols = Math.floor(eqBox.w / G), rows = Math.max(3, Math.floor(eqBox.h / G));
      const bands = 16, per = Math.max(1, Math.floor(cols / bands));
      const accent = getComputedStyle(root).getPropertyValue("--accent").trim() || "#a8874a";
      for (let c = 0; c < cols; c++) {
        const b = Math.min(bands - 1, Math.floor(c / per)), gap = c % per === per - 1 && per > 2;
        const v = levels ? levels[b] : 0, lit = Math.round(v * rows), hold = peaksHold[b] || 0;
        for (let r = 0; r < rows; r++) {
          const up = rows - 1 - r, on = !gap && up < lit;
          const pk = !gap && levels && hold > .04 && up === Math.round(hold * rows) - 1;
          ctx.globalAlpha = on ? (up > rows * .75 ? 1 : .85) : pk ? .9 : gap ? 0 : .08;
          ctx.fillStyle = on || pk ? accent : "#dfe7ea";
          ctx.beginPath();
          ctx.arc(c * G + G / 2, r * G + G / 2, on || pk ? G * .26 : G * .17, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    listen((levels, beat, pulse, drive) => {
      const d = drive || { low: 0, mid: 0, high: 0 };
      // woofer moves the most and also kicks on the beat; tweeter the least
      view.style.setProperty("--low", (1 + Math.max(d.low * .16, pulse * .14)).toFixed(3));
      view.style.setProperty("--mid", (1 + d.mid * .12).toFixed(3));
      view.style.setProperty("--high", (1 + d.high * .14).toFixed(3));
      if (levels) levels.forEach((v, b) => { peaksHold[b] = Math.max(v, (peaksHold[b] || 0) - .012); });
      paintEq(levels);
    });
    if (art) art.addEventListener("load", () => { aspect = art.naturalWidth / art.naturalHeight || 1; draw(); });
    document.body.prepend(view);

    let entering = false;
    try { entering = !!sessionStorage.getItem("hhls-enter"); sessionStorage.removeItem("hhls-enter"); } catch (e) {}
    if (entering) {
      root.classList.add("entering");
      setTimeout(() => root.classList.remove("entering"), 3200);
    }

    // Leaving for the building: tell it which window to pull back out of
    const slug = location.pathname.split("/").filter(Boolean).pop();
    $$(".masthead a").forEach((a) => a.addEventListener("click", () => {
      try { sessionStorage.setItem("hhls-leave", slug); } catch (e) {}
    }));

    const draw = () => {
      const W = innerWidth, H = innerHeight;
      const m = Math.round(Math.min(W, H) * (W < 700 ? .025 : .045)), t = W < 700 ? 8 : 14;
      // keep the window's top edge clear of the masthead text (measured at the top of the page)
      const mark = $(".masthead");
      const clear = mark ? Math.max(...$$(".masthead > *").map((n) => n.getBoundingClientRect().bottom + scrollY)) + 7 : 0;
      const mt = Math.max(m, Math.round(clear));
      const x0 = m + t, y0 = mt + t, x1 = W - m - t, y1 = H - m - t * 2;
      const k = W < 700 ? .5 : .44;                    // back wall size
      const vx = W / 2, vy = y0 + (y1 - y0) * .44;     // vanishing point
      // point on the floor/ceiling plane: u across, depth 0 (window) → 1 (back wall)
      const z = (d) => 1 / (1 + d * (1 / k - 1));
      const pt = (x, y, d) => [vx + (x - vx) * z(d), vy + (y - vy) * z(d)];
      const fl = (u, d) => pt(x0 + (x1 - x0) * u, y1, d);
      const [a0, b0] = pt(x0, y0, 1), [a1, b1] = pt(x1, y1, 1);
      const bw = a1 - a0, bh = b1 - b0;
      const s = [];
      let dl = 0; const st = () => `pathLength="1" style="--d:${(dl += .025).toFixed(3)}s"`;
      const L = (p, q, c = "ln") => s.push(`<line class="${c}" ${st()} x1="${p[0]}" y1="${p[1]}" x2="${q[0]}" y2="${q[1]}"/>`);
      const R = (x, y, w, h, c = "ln") => s.push(`<rect class="${c}" ${st()} x="${x}" y="${y}" width="${w}" height="${h}"/>`);
      const poly = (pts, c = "ln") => s.push(`<polygon class="${c}" ${st()} points="${pts.map((p) => p.join(",")).join(" ")}"/>`);

      // room shell
      R(a0, b0, bw, bh);
      L([x0, y0], [a0, b0]); L([x1, y0], [a1, b0]); L([x0, y1], [a0, b1]); L([x1, y1], [a1, b1]);
      // floorboards
      for (let i = 1; i < 12; i++) L(fl(i / 12, 0), fl(i / 12, 1), "ln2");
      // rug
      poly([fl(.28, .3), fl(.72, .3), fl(.72, .78), fl(.28, .78)], "ln2");
      // a window in the left wall
      const lw = (d, h) => pt(x0, y0 + (y1 - y0) * h, d);
      poly([lw(.25, .2), lw(.6, .2), lw(.6, .62), lw(.25, .62)], "ln2");
      L(lw(.425, .2), lw(.425, .62), "ln2");
      // acoustic panels on the right wall
      const rw = (d, h) => pt(x1, y0 + (y1 - y0) * h, d);
      [[.15, .32], [.4, .55], [.62, .76]].forEach(([d0, d1]) => poly([rw(d0, .18), rw(d1, .18), rw(d1, .58), rw(d0, .58)], "ln2"));
      // pendant lamp from the ceiling
      const cp = pt(vx, y0, .55), drop = bh * .32;
      L(cp, [cp[0], cp[1] + drop], "ln2");
      poly([[cp[0] - bw * .035, cp[1] + drop], [cp[0] + bw * .035, cp[1] + drop], [cp[0] + bw * .07, cp[1] + drop + bh * .07], [cp[0] - bw * .07, cp[1] + drop + bh * .07]]);
      // back wall: speakers, console, turntable, a framed record
      const spW = bw * .11, spH = bh * .5;
      [a0 + bw * .08, a1 - bw * .08 - spW].forEach((x) => {
        R(x, b1 - spH, spW, spH);
        // three drivers, top to bottom: highs (tweeter), mids, lows (woofer)
        const sx = x + spW / 2;
        [["high", .17, .15], ["mid", .41, .25], ["low", .74, .36]].forEach(([band, at, r]) => {
          const cy = b1 - spH + spH * at;
          s.push(`<circle class="ln2" ${st()} cx="${sx}" cy="${cy}" r="${spW * (r + .05)}"/>`);           // surround
          s.push(`<circle class="ln2 cone cone-${band}" ${st()} cx="${sx}" cy="${cy}" r="${spW * r}"/>`); // cone
          s.push(`<circle class="ln2 cone cone-${band}" cx="${sx}" cy="${cy}" r="${spW * r * .36}"/>`);   // dust cap
        });
      });
      const cw = bw * .44, ch = bh * .2, cx0 = a0 + (bw - cw) / 2;
      R(cx0, b1 - ch, cw, ch);
      eqBox = { x: cx0 + 6, y: b1 - ch + 6, w: cw - 12, h: ch - 12 }; // graphic EQ on the console front
      R(cx0 + cw * .08, b1 - ch - bh * .04, cw * .3, bh * .04, "ln2");
      s.push(`<ellipse class="ln2" ${st()} cx="${cx0 + cw * .21}" cy="${b1 - ch - bh * .04}" rx="${cw * .1}" ry="${bh * .012}"/>`);
      // picture frame above the console, shaped to the cover
      const fh2 = Math.min(bh * .6, bw * .5 / aspect), fw2 = fh2 * aspect, fx = vx - fw2 / 2, fy = b0 + bh * .08;
      R(fx, fy, fw2, fh2); R(fx + 5, fy + 5, fw2 - 10, fh2 - 10, "ln2");
      if (art) Object.assign(art.style, { left: fx + 9 + "px", top: fy + 9 + "px", width: fw2 - 18 + "px", height: fh2 - 18 + "px" });
      else s.push(`<circle class="ln2" ${st()} cx="${vx}" cy="${fy + fh2 / 2}" r="${fh2 * .3}"/>`);

      // the window we are looking through: frame, transom, sill
      const f = [];
      f.push(`<rect class="frame" x="${m}" y="${mt}" width="${W - 2 * m}" height="${H - m - mt - t}"/>`);
      f.push(`<rect class="frame" x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}"/>`);
      const ty = y0 + (y1 - y0) * .16;
      f.push(`<line class="ln" x1="${x0}" y1="${ty}" x2="${x1}" y2="${ty}"/><line class="ln2" x1="${x0}" y1="${ty + 5}" x2="${x1}" y2="${ty + 5}"/>`);
      f.push(`<rect class="frame" x="${m - 12}" y="${H - m - t}" width="${W - 2 * m + 24}" height="${t * .7}"/>`);

      cam.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${s.join("")}${f.join("")}</svg>`;
      if (art) cam.append(art);
      cam.append(eq);
      Object.assign(eq.style, { left: eqBox.x + "px", top: eqBox.y + "px", width: eqBox.w + "px", height: eqBox.h + "px" });
      eq.width = Math.round(eqBox.w * dpr); eq.height = Math.round(eqBox.h * dpr);
      paintEq(null);
    };

    // Scrolling down the page moves a step into the room
    const lean = () => {
      if (root.classList.contains("entering")) return;
      const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
      cam.style.transform = `scale(${1 + Math.min(1, scrollY / max) * .12})`;
    };
    draw(); lean();
    let raf;
    addEventListener("resize", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { draw(); lean(); }); });
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      addEventListener("scroll", () => requestAnimationFrame(lean), { passive: true });
      cam.addEventListener("animationend", lean);
    }
  }

})();
