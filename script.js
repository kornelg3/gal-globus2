(() => {
  const ENABLED = true;
  if (!ENABLED) return;

  const CONFIG = Object.assign({
    track: ".gd-track",
    poster: ".gd-poster",
    canvas: "#gdVideoCanvas",
    shade: "#scrollShade",
    endCta: "#endCta",
    endButton: "#endButton",
    mapToolbar: "#mapToolbar",
    closeMap: "#backToGlobe",
    openAll: "#openAllDealers",
    loader: "#globeLoader",
    globeMap: "#globeMap",
    panel: "#dealerPanel",
    panelBody: "#dealerPanelBody",
    panelBack: "#dealerPanelBack",
    panelCrumb: "#dealerPanelCrumb",
    panelClose: "#dealerPanelClose",
    dealerItem: "[data-continent-group] [data-dealer]",
    dealerLink: "a",
    dealersUrl: "/dealers",
    mapboxToken: "pk.eyJ1Ijoia29ybmVsZzMiLCJhIjoiY211cXZsczA2MDFvODJ5cXh4amljdnFoOCJ9.tqLNW3kToz6EGIYgqIYhSw"
  }, window.GaleonDealersConfig);

  function dom(key) {
    return document.querySelector(CONFIG[key]);
  }

  const CONTINENT_NAMES = {
    "europe": "Europe",
    "north-america": "North America",
    "central-america": "Central America",
    "south-america": "South America",
    "asia": "Asia",
    "africa": "Africa",
    "australia": "Australia"
  };

  const DEALERS = [];
  const DEALERS_TIMEOUT = 10000;

  function slugify(text) {
    return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function absoluteUrl(href, baseUrl) {
    const raw = (href || "").trim();
    if (!raw || raw === "#") return "";
    try { return new URL(raw, baseUrl).href; }
    catch (e) { return ""; }
  }

  function readDealers(root, baseUrl) {
    const coord = (el, name) => {
      const v = parseFloat(el.getAttribute(name));
      return Number.isFinite(v) ? v : undefined;
    };
    const continents = {};
    root.querySelectorAll(CONFIG.dealerItem).forEach((el) => {
      const link = el.querySelector(CONFIG.dealerLink);
      const contId = el.getAttribute("data-continent");
      const countryName = (el.getAttribute("data-country") || "").trim();
      if (!link || !contId || !countryName) return;
      const cont = continents[contId] || (continents[contId] = {
        id: contId, name: CONTINENT_NAMES[contId] || contId, countries: {}
      });
      const countryId = slugify(countryName);
      const country = cont.countries[countryId] || (cont.countries[countryId] = {
        id: countryId,
        name: countryName,
        iso: el.getAttribute("data-iso") || "",
        lat: coord(el, "data-country-lat"),
        lng: coord(el, "data-country-lng"),
        dealers: []
      });
      country.dealers.push({
        slug: el.getAttribute("data-dealer"),
        name: link.textContent.trim(),
        page: absoluteUrl(link.getAttribute("href"), baseUrl),
        address: el.getAttribute("data-address") || "",
        phone: el.getAttribute("data-phone") || "",
        email: el.getAttribute("data-email") || "",
        maps: el.getAttribute("data-maps") || "",
        lat: coord(el, "data-lat"),
        lng: coord(el, "data-lng")
      });
    });
    Object.keys(continents).forEach((id) => {
      const cont = continents[id];
      cont.countries = Object.keys(cont.countries).map((k) => cont.countries[k])
        .sort((x, y) => x.name.localeCompare(y.name, "en"));
      DEALERS.push(cont);
    });
  }

  let dealersRequest = null;
  let retryDealers = null;
  function loadDealers() {
    if (DEALERS.length) return Promise.resolve();
    if (!dealersRequest) {
      const ctl = new AbortController();
      const timer = setTimeout(() => { ctl.abort(); }, DEALERS_TIMEOUT);
      dealersRequest = Promise.resolve()
        .then(() => fetch(CONFIG.dealersUrl, { signal: ctl.signal }))
        .then((res) => {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.text().then((html) => {
            readDealers(new DOMParser().parseFromString(html, "text/html"), res.url);
            if (!DEALERS.length) throw new Error("no dealers in " + res.url);
          });
        })
        .finally(() => { clearTimeout(timer); })
        .catch((err) => {
          dealersRequest = null;
          console.warn("[GaleonDealers] Dealer list did not load.", err);
          throw err;
        });
    }
    return dealersRequest;
  }

  function dealerMapEl() {
    const body = dom("panelBody");
    return body && body.querySelector(".dealer-detail__map.is-live");
  }

  function initScrollVideo() {
    const isMobile = window.matchMedia("(max-width: 991px)").matches;
    const hasGsap = !!(window.gsap && window.ScrollTrigger);

    if (hasGsap) gsap.registerPlugin(ScrollTrigger);

    const canvas = dom("canvas");
    const poster = dom("poster");
    const ctx = canvas.getContext("2d");
    const framesSuffix = isMobile ? "-mobile" : "";
    const framesSrc = (canvas.getAttribute("data-frames-src" + framesSuffix) || "").trim();
    const framesCount = parseInt(canvas.getAttribute("data-frames-count" + framesSuffix), 10) || 0;
    const useFrames = !!(framesSrc && framesCount > 0);
    const videoSrc = canvas.getAttribute("data-video-src");
    const videoSrc2 = canvas.getAttribute("data-video-src-2");
    const endButton = dom("endButton");
    const endCta = dom("endCta");
    const backButton = dom("closeMap");
    const mapToolbar = dom("mapToolbar");

    function hidePoster() {
      if (poster && !poster.hidden) poster.hidden = true;
    }

    let timeline;

    let playingSecond = false;

    let mapShown = false;

    const sharedSlug = sharedSlugFromUrl();
    let pendingDealer = null;
    let skipFrames = !!sharedSlug;

    const DIM_FROM = 0.8;
    const SECOND_VIDEO_TIMEOUT = 8000;
    const endDim = document.createElement("div");
    endDim.className = "gd-canvas_dim";
    const shadeEl = dom("shade");
    if (shadeEl) shadeEl.after(endDim);
    let dimValue = -1;
    function setEndDim(videoProgress) {
      const value = Math.min(1, Math.max(0, (videoProgress - DIM_FROM) / (0.98 - DIM_FROM)));
      if (value === dimValue) return;
      dimValue = value;
      endDim.style.opacity = value;
    }

    const video = useFrames ? null : document.createElement("video");
    if (video) {
      video.muted = true;
      video.preload = "auto";
      video.playsInline = true;
      video.loop = false;
      video.crossOrigin = "anonymous";
    }

    function loadVideo() {
      if (!video || video.src || !videoSrc) return;
      video.src = videoSrc;
      video.load();
    }

    function whenNear(callback) {
      if (skipFrames) return;
      const track = dom("track");
      if (!track || !("IntersectionObserver" in window)) {
        callback();
        return;
      }
      const io = new IntersectionObserver((entries) => {
        if (skipFrames) {
          io.disconnect();
          return;
        }
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          callback();
        }
      }, { rootMargin: "200% 0px" });
      io.observe(track);
    }

    const Frames = (() => {
      if (!useFrames) return null;
      const base = framesSrc.replace(/\/?$/, "/");
      const count = framesCount;
      const CONCURRENCY = 6;
      const STRIDE = 8;
      const imgs = [];
      const ready = [];
      const state = [];
      const priority = [];
      const order = [];
      let orderPos = 0;
      let active = 0;
      let queueStarted = false;
      let current = 0;
      let shown = -1;

      function nextIndex() {
        while (priority.length) {
          const i = priority.pop();
          if (i >= 0 && i < count && !state[i]) return i;
        }
        while (orderPos < order.length) {
          const i = order[orderPos++];
          if (!state[i]) return i;
        }
        return -1;
      }

      function fetchFrame(i) {
        if (state[i]) return;
        state[i] = 1;
        active++;
        const img = new Image();
        img.onload = () => {
          state[i] = 2;
          ready[i] = true;
          active--;
          if (
            i === current ||
            shown < 0 ||
            Math.abs(i - current) < Math.abs(shown - current)
          ) {
            draw(current);
          }
          pump();
        };
        img.onerror = () => {
          state[i] = 2;
          active--;
          pump();
        };
        img.src = base + String(i + 1).padStart(5, "0") + ".avif";
        imgs[i] = img;
      }

      function pump() {
        while (active < CONCURRENCY) {
          const i = nextIndex();
          if (i < 0) return;
          fetchFrame(i);
        }
      }

      function loadAll(preferIndex) {
        if (typeof preferIndex === "number" && preferIndex >= 0 && preferIndex < count && !state[preferIndex]) {
          priority.push(preferIndex);
        }
        if (!queueStarted) {
          queueStarted = true;
          const seen = new Set();
          const add = (i) => {
            if (i >= 0 && i < count && !seen.has(i)) {
              seen.add(i);
              order.push(i);
            }
          };
          add(current);
          for (let i = 0; i < count; i += STRIDE) add(i);
          add(count - 1);
          for (let i = 0; i < count; i++) add(i);
        }
        pump();
      }

      function nearestReady(i) {
        if (ready[i]) return i;
        const posterShown = !!(isMobile && poster && !poster.hidden);
        for (let d = 1; d < count; d++) {
          if (posterShown && d > i) return -1;
          if (i - d >= 0 && ready[i - d]) return i - d;
          if (i + d < count && ready[i + d]) return i + d;
        }
        return -1;
      }

      function draw(i, force) {
        current = i;
        if (!force && (playingSecond || mapShown)) return;
        if (queueStarted && !state[i] && priority[priority.length - 1] !== i) {
          priority.push(i);
          if (priority.length > 16) priority.shift();
          pump();
        }
        const k = nearestReady(i);
        if (k < 0 || (k === shown && !force)) return;
        drawFrame(imgs[k]);
        shown = k;
        hidePoster();
      }

      if (hasGsap) {
        whenNear(() => {
          if (!(isMobile && poster)) fetchFrame(0);
          if (window.scrollY > 0) loadAll();
          else window.addEventListener("scroll", () => { if (!skipFrames) loadAll(); }, { passive: true, once: true });
        });
      }

      return {
        loadAll: loadAll,
        show: (progress, force) => {
          const idx = Math.min(count - 1, Math.floor(progress * (count - 1)));
          if (!queueStarted && idx > 0 && !skipFrames) loadAll(idx);
          draw(idx, force);
        },
        redraw: () => { draw(current, true); }
      };
    })();

    function resizeCanvas() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.floor(canvas.offsetWidth * dpr);
      const h = Math.floor(canvas.offsetHeight * dpr);
      if (w === canvas.width && h === canvas.height) return false;

      canvas.width = w;
      canvas.height = h;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
      return true;
    }

    function drawFrame(src) {
      const v = src || video;
      if (!v) return;

      const srcW = v.videoWidth || v.naturalWidth;
      const srcH = v.videoHeight || v.naturalHeight;
      if (!srcW || !srcH) return;

      const dpr = window.devicePixelRatio || 1;
      const videoRatio = srcW / srcH;
      const canvasRatio = canvas.width / canvas.height;
      let dW, dH;
      if (canvasRatio < videoRatio) {
        dH = canvas.height / dpr;
        dW = dH * videoRatio;
      } else {
        dW = canvas.width / dpr;
        dH = dW / videoRatio;
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const offsetX = (canvas.offsetWidth - dW) / 2;
      const offsetY = (canvas.offsetHeight - dH) / 2;
      ctx.drawImage(v, offsetX, offsetY, dW, dH);
    }

    function buildTimeline() {
      if (timeline) {
        timeline.kill();
        timeline = null;
      }

      timeline = gsap.timeline({
        scrollTrigger: {
          trigger: CONFIG.track,
          start: "top top",
          end: "bottom bottom",
          scrub: true,
          onUpdate: (self) => render(self.progress)
        }
      });
    }

    function render(progress, force) {
      if (playingSecond || mapShown) return;

      const HOLD_END = 0.22;
      const videoProgress = Math.min(progress / (1 - HOLD_END), 1);

      setEndDim(videoProgress);
      toggleEndButton(videoProgress >= 0.98);

      if (Frames) {
        Frames.show(videoProgress, force);
        return;
      }

      seekTarget = video.duration * videoProgress;
      if (!seeking && (seekTarget === issued || Math.abs(video.currentTime - seekTarget) <= 0.01)) {
        if (force) drawFrame();
        return;
      }
      seek();
    }

    let seekTarget = 0;
    let issued = null;
    let seeking = false;
    let seekTimer = 0;
    let primed = false;
    function seek() {
      if (seeking) return;
      seeking = true;
      issued = seekTarget;
      video.currentTime = seekTarget;
      seekTimer = setTimeout(() => { seeking = false; }, 1500);
      if (primed) return;
      primed = true;
      video.play().then(() => video.pause()).catch(() => {});
    }

    if (video) video.addEventListener("seeked", () => {
      seeking = false;
      clearTimeout(seekTimer);
      if (playingSecond || mapShown) return;
      drawFrame();
      if (seekTarget !== issued) seek();
    });

    let endShown = null;
    let prefetched = false;
    function toggleEndButton(show) {
      if (!endCta) return;

      if (playingSecond || mapShown) show = false;
      if (show !== endShown) {
        endShown = show;
        endCta.classList.toggle("is-visible", show);
        endCta.inert = !show;
      }

      if (show && !prefetched && trackOnScreen()) {
        prefetched = true;
        loadDealers().catch(() => {});
        if (window.GlobeMap && window.GlobeMap.enabled()) window.GlobeMap.prefetch();
        prefetchSecondVideo();
      }
    }

    function trackOnScreen() {
      const t = dom("track");
      if (!t || !window.innerHeight) return false;
      const r = t.getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    }

    let video2 = null;
    function prefetchSecondVideo() {
      if (video2 || !videoSrc2) return;
      video2 = document.createElement("video");
      video2.muted = true;
      video2.playsInline = true;
      video2.loop = false;
      video2.preload = "auto";
      video2.crossOrigin = "anonymous";
      video2.src = videoSrc2;
      video2.load();
    }

    function playSecondVideo() {
      if (playingSecond || !videoSrc2) return;
      playingSecond = true;
      hidePoster();
      toggleEndButton(false);
      endDim.classList.add("is-out");
      prefetchSecondVideo();
      const v2 = video2;
      v2.currentTime = 0;

      let rafId;
      function renderLoop() {
        drawFrame(v2);
        rafId = requestAnimationFrame(renderLoop);
      }

      v2.addEventListener("playing", function onPlaying() {
        v2.removeEventListener("playing", onPlaying);
        if (window.GlobeMap && window.GlobeMap.enabled()) {
          setTimeout(() => {
            loadDealers().then(() => window.GlobeMap.prepare()).catch(() => {});
          }, 150);
        }
      });

      function start() {
        v2.play().catch(finish);
        renderLoop();
      }
      if (v2.readyState >= 1) start();
      else v2.addEventListener("loadedmetadata", start, { once: true });

      const stall = setTimeout(() => {
        if (v2.readyState < 2) finish();
      }, SECOND_VIDEO_TIMEOUT);

      function finish() {
        clearTimeout(stall);
        v2.removeEventListener("ended", finish);
        v2.removeEventListener("error", finish);
        v2.removeEventListener("loadedmetadata", start);
        cancelAnimationFrame(rafId);
        v2.pause();
        drawFrame(v2);
        withDealers(showMap);
      }
      v2.addEventListener("ended", finish);
      v2.addEventListener("error", finish);
    }

    function showMap() {
      const globe = window.GlobeMap;
      if (!globe || !globe.enabled()) {
        showFallback();
        return;
      }
      globe.show(() => {
        setLoader(false);
        mapShown = true;
        const shade = dom("shade");
        if (shade) shade.classList.add("is-hidden");
        setToolbar(true);
        openPendingDealer();
      }, showFallback);
    }

    function endLoading() {
      setLoader(false);
      mapShown = true;
      setToolbar(true);
    }

    function showFallback() {
      endLoading();
      if (pendingDealer) openPendingDealer();
      else openDealerPanel(null);
    }

    function setToolbar(on) {
      if (!mapToolbar) return;
      mapToolbar.classList.toggle("is-visible", on);
      mapToolbar.inert = !on;
    }

    function setPageLock(on) {
      document.documentElement.classList.toggle("gd-map-open", on);
      if (window.lenis) {
        if (on) window.lenis.stop();
        else window.lenis.start();
      }
      redrawCanvas();
      scrollToEnd(!on);
    }

    function redrawCanvas() {
      if (!resizeCanvas()) return;
      if ((playingSecond || mapShown) && video2) drawFrame(video2);
      else if (Frames) Frames.redraw();
      else drawFrame();
    }

    function setLoader(on) {
      const loader = dom("loader");
      if (loader) loader.classList.toggle("is-visible", on);
    }

    function withDealers(next) {
      loadDealers().then(next, showLoadError);
    }

    function showLoadError() {
      endLoading();
      showDealersError();
      retryDealers = () => {
        closeDealerPanel();
        setLoader(true);
        withDealers(showMap);
      };
    }

    function onFindDealer() {
      if (playingSecond) return;
      setPageLock(true);
      if (videoSrc2) {
        playSecondVideo();
        return;
      }
      playingSecond = true;
      toggleEndButton(false);
      endDim.classList.add("is-out");
      setLoader(true);
      withDealers(showMap);
    }

    function openSharedDealer() {
      playingSecond = true;
      hidePoster();
      toggleEndButton(false);
      if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
      setPageLock(true);
      setLoader(true);
      if (window.GlobeMap && window.GlobeMap.enabled()) Mapbox.load().catch(() => {});
      withDealers(() => {
        pendingDealer = findDealerBySlug(sharedSlug);
        if (!pendingDealer) setDealerUrl("");
        showMap();
      });
    }

    function scrollToEnd(smooth) {
      const track = dom("track");
      if (!track) return;
      const top = track.getBoundingClientRect().top + window.scrollY + track.offsetHeight - window.innerHeight;
      scrollToY(Math.max(0, top), smooth);
    }

    function openPendingDealer() {
      if (!pendingDealer) return;
      const target = pendingDealer;
      pendingDealer = null;
      dealerGoTo("dealer", target);
      setDealerPanelOpen(true);
    }

    function resetToGlobe() {
      const shade = dom("shade");

      closeDealerPanel();
      if (window.GlobeMap) window.GlobeMap.hide();
      setToolbar(false);
      if (shade) shade.classList.remove("is-hidden");

      mapShown = false;
      playingSecond = false;
      pendingDealer = null;
      retryDealers = null;
      endDim.classList.remove("is-out");
      if (skipFrames && hasGsap) {
        skipFrames = false;
        if (Frames) Frames.loadAll(framesCount - 1);
        else loadVideo();
      }

      setPageLock(false);
      if (timeline) render(timeline.scrollTrigger.progress, true);
      else {
        setEndDim(1);
        toggleEndButton(true);
      }
    }

    if (endButton) endButton.addEventListener("click", onFindDealer);
    if (backButton) backButton.addEventListener("click", resetToGlobe);

    if (hasGsap) {
      ScrollTrigger.addEventListener("refresh", () => {
        redrawCanvas();
        if (document.documentElement.classList.contains("gd-map-open")) scrollToEnd(false);
      });
    }

    if (sharedSlug) openSharedDealer();

    if (!hasGsap) {
      resizeCanvas();
      if (!sharedSlug) {
        setEndDim(1);
        toggleEndButton(true);
      }
      return;
    }

    if (Frames) {
      resizeCanvas();
      buildTimeline();
      return;
    }

    if (!video || !videoSrc) {
      if (!sharedSlug) {
        setEndDim(1);
        toggleEndButton(true);
      }
      return;
    }

    video.addEventListener("loadedmetadata", function onMeta() {
      video.removeEventListener("loadedmetadata", onMeta);
      resizeCanvas();
      video.currentTime = 0;
      drawFrame();
      buildTimeline();
      render(timeline.scrollTrigger.progress, true);
    });
    whenNear(loadVideo);
  }

  function scrollToY(top, smooth) {
    if (window.lenis) window.lenis.scrollTo(top, { immediate: !smooth, force: true });
    else window.scrollTo({ top: top, behavior: smooth ? "smooth" : "auto" });
  }

  const MAP_PROVIDER = {
    leaflet: {
      js: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js",
      css: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css",

      key: "cb1_2j5u_1_8963591d87edf0203873ecf3",
      tiles: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
      subdomains: "abcd",
      maxZoom: 20,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
        '&copy; <a href="https://carto.com/attributions">CARTO</a>'
    },
    mapbox: {
      style: "mapbox://styles/mapbox/light-v11"
    },
    zoom: 14
  };


  const Mapbox = (() => {
    const LIB = {
      js: "https://api.mapbox.com/mapbox-gl-js/v3.14.0/mapbox-gl.js",
      css: "https://api.mapbox.com/mapbox-gl-js/v3.14.0/mapbox-gl.css"
    };
    let loading = null;

    function token() {
      return CONFIG.mapboxToken;
    }

    function load() {
      if (loading) return loading;
      if (window.mapboxgl) return (loading = Promise.resolve());
      loading = new Promise((resolve, reject) => {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = LIB.css;
        document.head.appendChild(css);
        const js = document.createElement("script");
        js.src = LIB.js;
        js.onload = resolve;
        js.onerror = (e) => {
          loading = null;
          reject(e);
        };
        document.head.appendChild(js);
      });
      return loading;
    }

    function isFatal(err) {
      const st = err && err.status;
      const url = (err && err.url) || "";
      return st === 401 || (st === 403 && /\/styles\/v1\/[^/]+\/[^/?]+\?|\.json\?/.test(url));
    }

    return { token: token, load: load, isFatal: isFatal };
  })();

  const MAPBOX_TIMEOUT = 6000;

  const DealerMap = (() => {
    const loading = {};
    let map = null;

    let mbMap = null;
    let mbEl = null;
    let mbMarker = null;
    let mbBroken = false;
    let current = null;

    function loadAssets(name) {
      if (name === "mapbox") return Mapbox.load();
      if (loading[name]) return loading[name];
      const cfg = MAP_PROVIDER[name];
      loading[name] = new Promise((resolve, reject) => {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = cfg.css;
        document.head.appendChild(css);

        const js = document.createElement("script");
        js.src = cfg.js;
        js.onload = resolve;
        js.onerror = reject;
        document.head.appendChild(js);
      });
      return loading[name];
    }

    function destroy() {
      if (map) {
        map.remove();
        map = null;
      }
      if (mbEl && mbEl.parentNode) mbEl.parentNode.removeChild(mbEl);
    }

    function mountLeaflet(el, lat, lng, label) {
      const L = window.L;
      map = L.map(el, {
        center: [lat, lng],
        zoom: MAP_PROVIDER.zoom,

        scrollWheelZoom: false,
        zoomControl: true
      });
      const cfg = MAP_PROVIDER.leaflet;
      L.tileLayer(cfg.tiles + (cfg.key ? "?key=" + cfg.key : ""), {
        subdomains: cfg.subdomains,
        maxZoom: cfg.maxZoom,
        detectRetina: true,
        attribution: cfg.attribution
      }).addTo(map);

      L.marker([lat, lng], {
        icon: L.divIcon({
          className: "dealer-map-pin",
          html: '<span class="dealer-map-pin__dot"></span>',
          iconSize: [18, 18],
          iconAnchor: [9, 9]
        }),
        title: label || ""
      }).addTo(map);

      map.on("click", () => { map.scrollWheelZoom.enable(); });
      map.on("mouseout", () => { map.scrollWheelZoom.disable(); });
    }

    function giveUp(why) {
      if (mbBroken) return;
      mbBroken = true;
      console.warn("[DealerMap] Mapbox failed (" + why + "), using CARTO.");
      if (mbMap) mbMap.remove();
      if (mbEl && mbEl.parentNode) mbEl.parentNode.removeChild(mbEl);
      mbMap = mbEl = mbMarker = null;
      const el = dealerMapEl();
      if (el && current) mount(el, current.lat, current.lng, current.label);
    }

    function mountMapbox(el, lat, lng, label) {
      const gl = window.mapboxgl;
      if (mbMap) {
        el.appendChild(mbEl);
        mbMap.resize();
        mbMap.jumpTo({ center: [lng, lat], zoom: MAP_PROVIDER.zoom });
        mbMarker.setLngLat([lng, lat]);
        mbMarker.getPopup().setText(label || "");
        return;
      }
      mbEl = document.createElement("div");
      mbEl.style.width = "100%";
      mbEl.style.height = "100%";
      el.appendChild(mbEl);
      mbMap = new gl.Map({
        container: mbEl,
        accessToken: Mapbox.token(),
        style: MAP_PROVIDER.mapbox.style,
        center: [lng, lat],
        zoom: MAP_PROVIDER.zoom,

        cooperativeGestures: true
      });
      mbMap.addControl(new gl.NavigationControl({ showCompass: false }), "top-right");
      mbMarker = new gl.Marker({ color: "#1f4a73" })
        .setLngLat([lng, lat])
        .setPopup(new gl.Popup({ offset: 24 }).setText(label || ""))
        .addTo(mbMap);

      let settled = false;
      let tileErrors = 0;
      let tilesLoaded = false;
      mbMap.on("load", () => {
        settled = true;
        if (tileErrors > 0 && !tilesLoaded) giveUp("HTTP 403 tiles");
      });
      mbMap.on("sourcedata", (e) => {
        if (e && e.tile && e.tile.state === "loaded") tilesLoaded = true;
      });
      mbMap.on("error", (e) => {
        const err = e && e.error;
        if (Mapbox.isFatal(err)) { giveUp("HTTP " + err.status); return; }
        if (err && err.status === 403 && !tilesLoaded && ++tileErrors >= 2) {
          giveUp("HTTP 403 tiles");
        }
      });

      (function check() {
        setTimeout(() => {
          if (settled || !mbMap) return;
          if (document.hidden) { check(); return; }
          if (!mbMap.isStyleLoaded()) giveUp("timeout");
        }, MAPBOX_TIMEOUT);
      })();
    }

    function mount(el, lat, lng, label) {
      destroy();
      if (!el) return;
      current = { lat: lat, lng: lng, label: label };
      const kind = !mbBroken && Mapbox.token() ? "mapbox" : "leaflet";

      loadAssets(kind).then(() => {
        if (!el.isConnected) return;
        if (kind === "mapbox") mountMapbox(el, lat, lng, label);
        else mountLeaflet(el, lat, lng, label);
        el.classList.remove("is-loading");
      }).catch(() => {
        if (kind === "mapbox") { giveUp("biblioteka"); return; }
        el.classList.remove("is-loading");
        el.classList.add("is-error");
      });
    }

    return { mount: mount, destroy: destroy };
  })();

  const DealerNav = { view: "continents", continentId: null, countryId: null, dealerIndex: null };

  function dealerSlug(d) {
    return (d && d.slug) || "";
  }

  function findDealerBySlug(slug) {
    if (!slug) return null;
    let hit = null;
    (DEALERS || []).forEach((cont) => {
      (cont.countries || []).forEach((c) => {
        (c.dealers || []).forEach((d, i) => {
          if (!hit && dealerSlug(d) === slug) hit = { continentId: cont.id, countryId: c.id, dealerIndex: i };
        });
      });
    });
    return hit;
  }

  function sharedSlugFromUrl() {
    return new URLSearchParams(window.location.search).get("dealer");
  }

  function setDealerUrl(slug) {
    try {
      const params = new URLSearchParams(window.location.search);
      if (slug) params.set("dealer", slug);
      else params.delete("dealer");
      const q = params.toString();
      const url = window.location.pathname + (q ? "?" + q : "") + window.location.hash;
      if (url !== window.location.pathname + window.location.search + window.location.hash) {
        window.history.replaceState(null, "", url);
      }
    } catch (e) {}
  }

  function dealerShareUrl(d) {
    return window.location.origin + window.location.pathname + "?dealer=" + encodeURIComponent(dealerSlug(d));
  }

  function shareCurrentDealer(btn) {
    const country = findCountry(findContinent(DealerNav.continentId), DealerNav.countryId);
    const d = country && country.dealers[DealerNav.dealerIndex];
    if (!d) return;
    const url = dealerShareUrl(d);
    if (navigator.share && window.matchMedia("(hover: none)").matches) {
      navigator.share({ title: d.name + " — Galeon dealer", url: url }).catch(() => {});
      return;
    }
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    const done = () => {
      btn.textContent = "Link copied";
      clearTimeout(btn.copiedTimer);
      btn.copiedTimer = setTimeout(() => { btn.textContent = btn.dataset.label; }, 1800);
    };

    const fallback = () => { try { window.prompt("Copy link:", url); } catch (e) {} };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, fallback);
    } else {
      fallback();
    }
  }

  function dealerEscape(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function dealerPinSVG(cls) {
    return (
      '<svg class="' + (cls || "dealer-row__pin") + '" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 21s7-6.5 7-11.5A7 7 0 0 0 5 9.5C5 14.5 12 21 12 21z"/>' +
      '<circle cx="12" cy="9.5" r="2.5"/></svg>'
    );
  }

  function countDealers(cont) {
    return (cont.countries || []).reduce((n, c) => { return n + (c.dealers || []).length; }, 0);
  }

  function findContinent(id) {
    return (DEALERS || []).filter((c) => { return c.id === id; })[0] || null;
  }

  function findCountry(cont, id) {
    if (!cont) return null;
    return (cont.countries || []).filter((c) => { return c.id === id; })[0] || null;
  }

  function dealerRow(attr, value, name, sub, cta) {
    return (
      '<li><button class="dealer-row" type="button" ' + attr + '="' + dealerEscape(value) + '">' +
      dealerPinSVG() +
      '<span class="dealer-row__text"><span class="dealer-row__name">' + dealerEscape(name) + "</span>" +
      (sub ? '<span class="dealer-row__sub">' + dealerEscape(sub) + "</span>" : "") +
      "</span>" +
      (cta
        ? '<span class="dealer-row__cta">' + cta + "</span>"
        : '<span class="dealer-row__arrow" aria-hidden="true">&rarr;</span>') +
      "</button></li>"
    );
  }

  function renderContinentsView() {
    const conts = DEALERS || [];
    const total = conts.reduce((n, c) => { return n + countDealers(c); }, 0);
    const countries = conts.reduce((n, c) => { return n + (c.countries || []).length; }, 0);

    return (
      '<p class="dealer-panel__eyebrow">Galeon dealer network</p>' +
      '<h2 class="dealer-panel__title">All locations</h2>' +
      '<p class="dealer-panel__meta">' + conts.length + " continents &middot; " +
      countries + " countries &middot; " + total + " locations</p>" +
      '<ul class="dealer-list">' +
      conts.map((c) => {
        return dealerRow("data-go-continent", c.id, c.name,
          (c.countries || []).length + " countries · " + countDealers(c) + " locations");
      }).join("") +
      "</ul>"
    );
  }

  function renderContinentView(cont) {
    return (
      '<p class="dealer-panel__eyebrow">Dealers in</p>' +
      '<h2 class="dealer-panel__title">' + dealerEscape(cont.name) + "</h2>" +
      '<p class="dealer-panel__meta">' + (cont.countries || []).length + " countries &middot; " +
      countDealers(cont) + " locations</p>" +
      '<ul class="dealer-list">' +
      (cont.countries || []).map((c) => {
        const n = (c.dealers || []).length;
        return dealerRow("data-go-country", c.id, c.name, n + (n === 1 ? " location" : " locations"));
      }).join("") +
      "</ul>"
    );
  }

  function renderCountryView(cont, country) {
    return (
      '<p class="dealer-panel__eyebrow">' + dealerEscape(cont.name) + "</p>" +
      '<h2 class="dealer-panel__title">' + dealerEscape(country.name) + "</h2>" +
      '<p class="dealer-panel__meta">' + (country.dealers || []).length + " locations</p>" +
      '<ul class="dealer-list">' +
      (country.dealers || []).map((d, i) => {
        return dealerRow("data-go-dealer", String(i), d.name, d.address || "", "Read more");
      }).join("") +
      "</ul>"
    );
  }

  function renderDealerView(cont, country, index) {
    const d = country.dealers[index];
    const hasCoords = typeof d.lat === "number" && typeof d.lng === "number";
    const rows = [];

    if (d.address) rows.push("<dt>Address</dt><dd>" + dealerEscape(d.address) + "</dd>");
    if (d.phone) {
      rows.push('<dt>Phone</dt><dd><a href="tel:' + dealerEscape(d.phone.replace(/[\s()]/g, "")) +
        '">' + dealerEscape(d.phone) + "</a></dd>");
    }
    if (d.email) {
      rows.push('<dt>E-mail</dt><dd><a href="mailto:' + dealerEscape(d.email) + '">' +
        dealerEscape(d.email) + "</a></dd>");
    }

    const links = [];
    if (d.page) {
      links.push('<a class="dealer-detail__link" href="' + dealerEscape(d.page) +
        '" target="_blank" rel="noopener">Dealer page</a>');
    }
    if (d.maps) {
      links.push('<a class="dealer-detail__link is-secondary" href="' + dealerEscape(d.maps) +
        '" target="_blank" rel="noopener nofollow">See directions</a>');
    }

    return (
      '<p class="dealer-panel__eyebrow">' + dealerEscape(country.name) + "</p>" +
      '<h2 class="dealer-panel__title">' + dealerEscape(d.name) + "</h2>" +

      (rows.length ? '<dl class="dealer-detail">' + rows.join("") + "</dl>" : "") +
      (links.length ? '<div class="dealer-detail__links">' + links.join("") + "</div>" : "") +

      (hasCoords ? '<div class="dealer-detail__map is-live is-loading"></div>' : "") +

      (d.slug
        ? '<div class="dealer-detail__links"><button class="dealer-detail__link is-secondary" type="button" ' +
          "data-share-dealer>Share location</button></div>"
        : "")
    );
  }

  function crumbText(parts) {
    return parts.map((p) => { return String(p).replace(/ /g, " "); }).join(" › ");
  }

  function setNav(crumbLabel, backLabel) {
    const crumb = dom("panelCrumb");
    const back = dom("panelBack");
    if (crumb) crumb.textContent = crumbLabel;
    if (!back) return;
    back.hidden = !backLabel;
    if (backLabel) back.setAttribute("aria-label", backLabel);
  }

  function renderDealerPanel() {
    const body = dom("panelBody");
    if (!body) return;

    const cont = DealerNav.continentId ? findContinent(DealerNav.continentId) : null;
    const country = DealerNav.countryId ? findCountry(cont, DealerNav.countryId) : null;

    DealerMap.destroy();

    if (DealerNav.view === "dealer" && cont && country) {
      const dealer = country.dealers[DealerNav.dealerIndex];
      body.innerHTML = renderDealerView(cont, country, DealerNav.dealerIndex);
      setNav(crumbText(["All locations", cont.name, country.name]), "Back to " + country.name);
      if (dealer && typeof dealer.lat === "number" && typeof dealer.lng === "number") {
        DealerMap.mount(dealerMapEl(), dealer.lat, dealer.lng, dealer.name);
      }
    } else if (DealerNav.view === "country" && cont && country) {
      body.innerHTML = renderCountryView(cont, country);
      setNav(crumbText(["All locations", cont.name]), "Back to " + cont.name);
    } else if (DealerNav.view === "continent" && cont) {
      body.innerHTML = renderContinentView(cont);
      setNav(crumbText(["All locations"]), "Back to all locations");
    } else {
      DealerNav.view = "continents";
      body.innerHTML = renderContinentsView();
      setNav("", "");
    }

    body.scrollTop = 0;

    const shown = DealerNav.view === "dealer" && country ? country.dealers[DealerNav.dealerIndex] : null;
    setDealerUrl(dealerSlug(shown));

    if (window.GlobeMap && window.GlobeMap.sync) window.GlobeMap.sync(DealerNav);
  }

  function dealerGoTo(view, patch) {
    DealerNav.view = view;
    if (patch) {
      if ("continentId" in patch) DealerNav.continentId = patch.continentId;
      if ("countryId" in patch) DealerNav.countryId = patch.countryId;
      if ("dealerIndex" in patch) DealerNav.dealerIndex = patch.dealerIndex;
    }
    renderDealerPanel();
  }

  function dealerGoBack() {
    if (DealerNav.view === "dealer") dealerGoTo("country");
    else if (DealerNav.view === "country") dealerGoTo("continent", { countryId: null });
    else if (DealerNav.view === "continent") dealerGoTo("continents", { continentId: null, countryId: null });
  }

  let panelReturnFocus = null;

  function focusPanelTitle() {
    const body = dom("panelBody");
    const title = body && body.querySelector(".dealer-panel__title");
    if (!title) return;
    title.setAttribute("tabindex", "-1");
    title.focus({ preventScroll: true });
  }

  function setDealerPanelOpen(open) {
    const panel = dom("panel");
    if (!panel) return;
    const wasOpen = panel.classList.contains("is-open");
    const hadFocus = panel.contains(document.activeElement);
    panel.classList.toggle("is-open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    panel.inert = !open;
    if (open && !wasOpen) {
      const active = document.activeElement;
      panelReturnFocus = active && active !== document.body ? active : null;
      focusPanelTitle();
    } else if (!open && wasOpen) {
      const back = panelReturnFocus && panelReturnFocus.isConnected ? panelReturnFocus : dom("openAll");
      panelReturnFocus = null;
      if (hadFocus && back) back.focus({ preventScroll: true });
    }
  }

  function openDealerPanel(continentId) {
    if (continentId) dealerGoTo("continent", { continentId: continentId, countryId: null });
    else dealerGoTo("continents", { continentId: null, countryId: null });
    setDealerPanelOpen(true);
  }

  function showDealersError() {
    const body = dom("panelBody");
    if (!body) return;
    setNav("", "");
    body.innerHTML =
      '<p class="dealer-panel__eyebrow">Galeon dealer network</p>' +
      '<h2 class="dealer-panel__title">Dealers did not load</h2>' +
      '<p class="dealer-panel__meta">Tap Find a dealer to try again, or open the full list of dealers.</p>' +
      '<div class="dealer-detail__links"><a class="dealer-detail__link" href="' +
      dealerEscape(CONFIG.dealersUrl) + '">See all dealers</a></div>';
    setDealerPanelOpen(true);
    focusPanelTitle();
  }

  function closeDealerPanel() {
    DealerMap.destroy();
    setDealerPanelOpen(false);
    DealerNav.view = "continents";
    DealerNav.continentId = DealerNav.countryId = DealerNav.dealerIndex = null;
    setDealerUrl("");
    if (window.GlobeMap && window.GlobeMap.sync) window.GlobeMap.sync(null);
  }

  function initDealerPanel() {
    const closeBtn = dom("panelClose");
    const backBtn = dom("panelBack");
    const body = dom("panelBody");
    const openAll = dom("openAll");

    setDealerPanelOpen(false);
    ["endCta", "mapToolbar"].forEach((key) => {
      const el = dom(key);
      if (el && !el.classList.contains("is-visible")) el.inert = true;
    });

    if (closeBtn) closeBtn.addEventListener("click", closeDealerPanel);
    if (backBtn) backBtn.addEventListener("click", () => {
      dealerGoBack();
      focusPanelTitle();
    });
    if (openAll) openAll.addEventListener("click", () => {
      if (retryDealers) {
        const retry = retryDealers;
        retryDealers = null;
        retry();
        return;
      }
      openDealerPanel(null);
    });

    if (body) {
      body.addEventListener("click", (e) => {
        const share = e.target.closest("[data-share-dealer]");
        if (share) {
          shareCurrentDealer(share);
          return;
        }
        const toCont = e.target.closest("[data-go-continent]");
        const toCountry = e.target.closest("[data-go-country]");
        const toDealer = e.target.closest("[data-go-dealer]");
        if (toCont) dealerGoTo("continent", { continentId: toCont.getAttribute("data-go-continent"), countryId: null });
        else if (toCountry) dealerGoTo("country", { countryId: toCountry.getAttribute("data-go-country") });
        else if (toDealer) dealerGoTo("dealer", { dealerIndex: Number(toDealer.getAttribute("data-go-dealer")) });
        else return;
        focusPanelTitle();
      });
    }

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const panel = dom("panel");
      if (!panel || !panel.classList.contains("is-open")) return;
      if (DealerNav.view === "continents") closeDealerPanel();
      else dealerGoBack();
    });
  }

  function init() {
    const canvas = dom("canvas");
    if (!canvas) return;
    ["panel", "globeMap"].forEach((key) => {
      const el = dom(key);
      if (el) el.setAttribute("data-lenis-prevent", "");
    });
    readDealers(document, window.location.href);
    if (window.GlobeMap) window.GlobeMap.init({
      dealers: DEALERS,
      escape: dealerEscape,
      countDealers: countDealers,
      goTo: dealerGoTo,
      openPanel: openDealerPanel,
      dom: dom,
      mapbox: Mapbox,
      fly: !canvas.getAttribute("data-video-src-2")
    });
    initScrollVideo();
    initDealerPanel();
  }

  if (document.readyState === "complete") init();
  else window.addEventListener("load", init);
})();
