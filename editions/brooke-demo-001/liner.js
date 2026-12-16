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

    function loadTrack(i, play) {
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

    const toggle = () => (audio.paused ? audio.play().catch(() => {}) : audio.pause());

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

})();
