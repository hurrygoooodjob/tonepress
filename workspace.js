(() => {
  "use strict";
  const {effects, looks, layer, groups} = TonepressLooks;
  const i18n = window.TonepressI18n;
  const {t} = i18n;
  const byId = id => document.getElementById(id);
  const copyLayers = layers => layers.map(item => ({...item}));
  const copyState = state => ({...state, layers: copyLayers(state.layers)});
  const storageKey = "tonepress-v02-looks";
  const featured = ["halftone", "riso", "dither", "ascii", "voronoi"];
  const searchAliases = {halftone: ["原色轻网", "轻网"], voronoi: ["彩片镶嵌"]};
  const groupNames = new Map(groups.map(([name, english]) => [name, english]));
  const typeOrder = [...new Set([
    ...featured.filter(type => Object.hasOwn(effects, type)),
    ...groups.flatMap(([name]) => Object.keys(effects).filter(type => effects[type].group === name)),
    ...Object.keys(effects)
  ])];
  const normalizeSearch = value => value.normalize("NFKC").toLowerCase().replace(/[\s_-]+/g, " ").trim();
  const searchable = new Map(typeOrder.map(type => {
    const effect = effects[type];
    const sources = [type, ...(searchAliases[type] || []), TonepressMosh.names[type], effect.name, effect.english, effect.group,
      groupNames.get(effect.group), effect.scaleLabel, effect.description].filter(Boolean);
    const terms = sources.flatMap(source => [source, ...(window.TonepressCatalogStrings?.[source] || []),
      ...(window.TonepressWorkspaceStrings?.[source] || [])]);
    return [type, normalizeSearch(terms.join(" "))];
  }));
  const lookNameOf = look => look.id.startsWith("own-") ? look.name : t(look.name);
  const countLayers = n => n === 1 ? t("1 层") : t("{n} 层", {n});
  const asciiValidation = "请使用 2 到 24 个可打印的 ASCII 字符。";
  const presetNameValidation = "请输入模板名称。";

  function checkedLooks() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (!Array.isArray(stored)) return [];
      return stored.filter(item => item && typeof item.id === "string" && item.id.startsWith("own-")
        && typeof item.name === "string" && item.name && ["none", "breathe"].includes(item.motion)
        && Array.isArray(item.layers) && item.layers.every(entry => entry && Object.hasOwn(effects, entry.type)
          && Number.isInteger(entry.size) && entry.size >= 2 && entry.size <= 16
          && Number.isInteger(entry.strength) && entry.strength >= 0 && entry.strength <= 100
          && typeof entry.enabled === "boolean"));
    } catch { return []; }
  }

  function labelButton(element, label) {
    element.title = label;
    element.setAttribute("aria-label", label);
  }

  function button(text, action) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.addEventListener("click", action);
    return element;
  }

  function stateForLook(look) {
    const selected = Number.isInteger(look.selected) && look.selected >= 0 && look.selected < look.layers.length
      ? look.selected : (look.layers.length ? 0 : -1);
    return {layers: copyLayers(look.layers), motion: look.motion, templateId: look.id, selected};
  }

  function create(notify, feedback) {
    const query = new URLSearchParams(location.search);
    let custom = checkedLooks();
    const templates = () => [...looks, ...custom];
    const initial = templates().find(look => look.id === query.get("look")) || looks[0];
    let moshOnly=query.has("mosh");
    const definitionOf=item=>{
      const base=effects[item.type];
      if(item.profile!=="mosh" || !window.TonepressMoshVariants) return base;
      const ext=TonepressMoshVariants.controls?.[item.type];
      const scaleLabel=TonepressMoshVariants.scaleLabels?.[item.type] || base.scaleLabel;
      return ext || scaleLabel!==base.scaleLabel ? {...base,controls:[...(base.controls||[]),...(ext||[])],scaleLabel} : base;
    };
    const newLayer=type=>moshOnly || type.startsWith("mosh-") ? TonepressMosh.layer(type) : layer(type);
    const single = query.get("effect") || (query.has("mosh") ? "mosh-luma-mesh" : null);
    let committed = stateForLook(initial);
    if (single && Object.hasOwn(effects, single)) {
      committed = {layers: [newLayer(single)], motion: "none", templateId: null, selected: 0};
    }

    let draft = null;
    let transient = null;
    let peekRequest = null;
    let peekTimer = 0;
    let mode = "solo";
    let busy = false;
    let editGroup = null;
    let expanded = false;
    let collapsedOffset = 0;
    let pointerPosition = null;
    let suspendPointer = false;
    const history = [];

    const rail = byId("templateRail");
    const list = byId("layerList");
    const catalog = byId("catalog");
    const gallery = byId("effectsDialog");
    const galleryButton = byId("lookLibrary");
    const catalogCards = [];
    const search = byId("findEffect");
    const category = byId("effectCategory");
    const onlyNew = byId("onlyNew");
    const collectionButton=byId("moshCollection");
    const specialist = TonepressControls.create(byId("extraControls"), writeLayerParameter, feedback);
    const visibleTrial = () => transient || draft;
    const editing = () => draft?.state || committed;
    const focusedLayer = state => state.layers[state.selected];
    const pickedLook = state => templates().find(look => look.id === state.templateId);
    const settingsOf = state => ({layers: copyLayers(state.layers), motion: state.motion});
    const effectLabel = type => moshOnly && i18n.language==="en" && TonepressMosh.names[type] || t(effects[type].name);
    const displayName = proposal => proposal.kind === "template" ? lookNameOf(proposal.look) : effectLabel(proposal.key);

    const thumbSize = [192, 134];
    const smallThumbSize = [112, 78];
    const maxThumbSurfaces = 32;
    const sample = document.createElement("canvas");
    const records = new WeakMap();
    const displayedCanvases = new Map();
    const freeCanvases = [];
    const thumbnailWarning = "缩略图暂时无法刷新，仍可在大画面选择和比较风格。";
    let sourceImage, sampleRevision = 0, personRevision = 0, warningRevision = -1;
    let hasSample = false, sampleRetry = 0;
    let drawingSize = thumbSize;
    let tile, thumbPainter, thumbFrame = 0;
    let thumbnailsDirty = true;
    let thumbnailQueue = [];

    function resizeThumb(canvas, [width, height]) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    }

    function markVisual(node, record) {
      node.className = "trial-thumb";
      node.setAttribute("aria-hidden", "true");
      if (record.type) {
        node.dataset.type = record.type;
        delete node.dataset.look;
      } else {
        node.dataset.look = record.look.id;
        delete node.dataset.type;
      }
    }

    function setThumbnailState(card, state) {
      const record = records.get(card);
      record.state = state;
      const thumb = card.firstElementChild;
      thumb.dataset.thumbnailState = state;
      if (state !== "ready") {
        delete thumb.dataset.ready;
        delete thumb.dataset.sampleRevision;
      }
    }

    function warnThumbnail(id, error) {
      console.warn("Tonepress thumbnail: " + id, error);
      if (warningRevision !== sampleRevision && !busy) {
        warningRevision = sampleRevision;
        feedback(thumbnailWarning);
      }
    }

    function releaseCanvas(card) {
      const canvas = displayedCanvases.get(card);
      if (!canvas) return;
      const record = records.get(card);
      displayedCanvases.delete(card);
      if (canvas.parentElement === card) canvas.replaceWith(record.placeholder);
      resizeThumb(canvas, [1, 1]);
      freeCanvases.push(canvas);
      record.hasPixels = false;
    }

    function clearThumbnail(card) {
      const record = records.get(card);
      if (!record) return;
      releaseCanvas(card);
      const previous = card.firstElementChild;
      if (previous !== record.placeholder) {
        previous.onload = previous.onerror = null;
        previous.removeAttribute("src");
        previous.replaceWith(record.placeholder);
      }
      record.signature = null;
      record.ticket = null;
      record.hasPixels = false;
      record.stockAssigned = false;
      record.failedStock = null;
      delete card.dataset.transparentLabel;
      delete card.dataset.thumbnailUnavailable;
      delete record.placeholder.dataset.thumbnailError;
      setThumbnailState(card, "waiting");
    }

    function tagThumbnail(card, record, {stock = false, transparent = false} = {}) {
      record.transparent = transparent;
      record.hasPixels = true;
      setThumbnailState(card, "ready");
      const thumb = card.firstElementChild;
      thumb.dataset.thumbnailOrigin = stock ? "stock" : "source";
      thumb.dataset.ready = "true";
      thumb.dataset.sampleRevision = String(sampleRevision);
      delete thumb.dataset.thumbnailError;
      delete card.dataset.thumbnailUnavailable;
      if (transparent) card.dataset.transparentLabel = t("透明结果");
      else delete card.dataset.transparentLabel;
      if (warningRevision === sampleRevision && byId("feedback").textContent === t(thumbnailWarning) &&
          !document.querySelector('.trial-thumb[data-thumbnail-state="error"]')) feedback("");
    }

    function thumbnailRecord(card) {
      const record = records.get(card);
      if (!record) return null;
      const recipe = record.type ? [newLayer(record.type)] : record.look.layers;
      const containsPerson = recipe.some(item => item.type === "mosh-remove-background");
      const signature = [sampleRevision, record.type && moshOnly ? "mosh" : "",
        containsPerson && !record.stockAssigned ? personRevision : 0].join("/");
      if (record.signature !== signature) {
        record.signature = signature;
        record.attempts = 0;
        setThumbnailState(card, "waiting");
        delete card.firstElementChild.dataset.thumbnailError;
        delete card.dataset.thumbnailUnavailable;
      }
      return record.state === "waiting" ? {card, record, recipe, signature} : null;
    }

    function queueVisibleThumbnails() {
      const visible = [], nearby = [];
      for (const container of [catalog, rail]) {
        const rect = container.getBoundingClientRect();
        const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
        const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
        if (right <= left || bottom <= top) continue;
        for (const card of container.children) {
          if (card.hidden || records.get(card)?.stockAssigned) continue;
          const bounds = card.getBoundingClientRect();
          if (!bounds.width || !bounds.height || bounds.bottom < top - 64 || bounds.top > bottom + 64
              || bounds.right < left - 145 || bounds.left > right + 145) continue;
          const onscreen = bounds.bottom > top && bounds.top < bottom && bounds.right > left && bounds.left < right;
          (onscreen ? visible : nearby).push(card);
        }
      }
      // Retain the visible cards first. Offscreen cards return their canvas and its pixel buffer to the pool.
      const retained = new Set([...visible, ...nearby].slice(0, maxThumbSurfaces));
      for (const card of displayedCanvases.keys()) if (!retained.has(card)) clearThumbnail(card);
      thumbnailQueue = [...retained].map(thumbnailRecord).filter(Boolean);
      thumbnailsDirty = false;
    }

    function nextThumbnail() {
      if (hasSample && !thumbFrame && (thumbnailsDirty || thumbnailQueue.length)) {
        thumbFrame = requestAnimationFrame(paintThumbnails);
      }
    }

    function watchThumbnails() {
      thumbnailsDirty = true;
      nextThumbnail();
    }

    function hasAlpha(canvas, context) {
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let offset = 3; offset < pixels.length; offset += 4) if (pixels[offset]) return true;
      return false;
    }

    function makeThumbnail(recipe, size) {
      tile ??= document.createElement("canvas");
      resizeThumb(tile, size);
      const context = tile.getContext("2d");
      if (!context) {
        drawingSize = smallThumbSize;
        throw new Error("The thumbnail drawing surface is unavailable.");
      }
      thumbPainter ??= TonepressStack.create(tile);
      thumbPainter.resetHistory();
      context.clearRect(0, 0, tile.width, tile.height);
      const [width, height] = size;
      if (!thumbPainter.render(sample, {layers: recipe, width, height, motion: "none", time: .6})) {
        throw new Error("The thumbnail renderer could not read the sample.");
      }
      return recipe.some(item => effects[item.type]?.mask) && !hasAlpha(tile, context);
    }

    function resetThumbnailPainter() {
      try { thumbPainter?.dispose(); } catch (error) { console.warn("Tonepress thumbnail cleanup", error); }
      thumbPainter = null;
      if (tile) {
        resizeThumb(tile, [1, 1]);
        tile = null;
      }
    }

    function displayThumbnail(card, record, size, transparent) {
      let canvas = displayedCanvases.get(card);
      if (!canvas) {
        canvas = freeCanvases.pop() || document.createElement("canvas");
        displayedCanvases.set(card, canvas);
      }
      try {
        resizeThumb(canvas, size);
        const context = canvas.getContext("2d");
        if (!context) {
          drawingSize = smallThumbSize;
          throw new Error("The thumbnail display surface is unavailable.");
        }
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(tile, 0, 0);
      } catch (failure) {
        releaseCanvas(card);
        throw failure;
      }
      markVisual(canvas, record);
      if (canvas.parentElement !== card) card.firstElementChild.replaceWith(canvas);
      tagThumbnail(card, record, {transparent});
    }

    function currentThumbnail(job) {
      return job.card.isConnected && job.ticket === job.record.ticket &&
        job.signature === job.record.signature && job.revision === sampleRevision;
    }

    function startThumbnail(job) {
      job.revision = sampleRevision;
      job.ticket = job.record.ticket = Symbol();
    }

    function failThumbnail(job, error) {
      if (!currentThumbnail(job)) return;
      const {card, record} = job;
      setThumbnailState(card, "error");
      card.firstElementChild.dataset.thumbnailError = String(error.message || error);
      if (++record.attempts === 1) {
        setTimeout(() => {
          if (!currentThumbnail(job) || record.state !== "error") return;
          setThumbnailState(card, "waiting");
          watchThumbnails();
        }, 320);
      } else {
        if (!record.hasPixels) card.dataset.thumbnailUnavailable = t("预览不可用");
        warnThumbnail(record.type || record.look.id, error);
      }
    }

    function showStockThumbnails() {
      if (!sourceImage?.stock || !window.TonepressStockThumbnails) return;
      for (const [index, card] of catalogCards.entries()) {
        const url = window.TonepressStockThumbnails.get(card.dataset.effect, moshOnly);
        const record = records.get(card);
        if (!url || record.stockAssigned || record.failedStock === sampleRevision) continue;
        clearThumbnail(card);
        record.stockAssigned = true;
        const job = thumbnailRecord(card);
        startThumbnail(job);
        const image = document.createElement("img");
        markVisual(image, record);
        image.alt = "";
        image.decoding = "async";
        image.draggable = false;
        image.loading = index < 12 ? "eager" : "lazy";
        [image.width, image.height] = thumbSize;
        card.firstElementChild.replaceWith(image);
        setThumbnailState(card, "loading");
        image.onload = () => {
          if (!currentThumbnail(job)) return;
          tagThumbnail(card, record, {stock: true,
            transparent: Boolean(window.TonepressStockThumbnails.isTransparent?.(record.type, moshOnly))});
        };
        image.onerror = () => {
          if (!currentThumbnail(job)) return;
          clearThumbnail(card);
          record.failedStock = sampleRevision;
          watchThumbnails();
        };
        image.src = url;
      }
      watchThumbnails();
    }

    function paintThumbnails() {
      thumbFrame = 0;
      if (!hasSample) return;
      if (thumbnailsDirty) queueVisibleThumbnails();
      const job = thumbnailQueue.shift();
      if (!job) return;
      startThumbnail(job);
      const {card, record, recipe} = job;
      setThumbnailState(card, "loading");
      let error;
      // Retry with the smaller backing buffer before giving up on this card.
      for (const size of drawingSize === thumbSize ? [thumbSize, smallThumbSize] : [smallThumbSize]) {
        try {
          const transparent = makeThumbnail(recipe, size);
          displayThumbnail(card, record, size, transparent);
          nextThumbnail();
          return;
        } catch (failure) {
          error = failure;
          resetThumbnailPainter();
        }
      }
      failThumbnail(job, error);
      nextThumbnail();
    }

    function captureThumbnailSample(source, width, height, revision, attempt = 0) {
      if (revision !== sampleRevision) return false;
      const video = typeof source.videoWidth === "number";
      let error;
      for (const size of [thumbSize, smallThumbSize]) {
        try {
          resizeThumb(sample, size);
          const context = sample.getContext("2d");
          if (!context) throw new Error("The thumbnail sample surface is unavailable.");
          const scale = Math.max(sample.width / width, sample.height / height);
          context.clearRect(0, 0, sample.width, sample.height);
          context.drawImage(source, (sample.width - width * scale) / 2, (sample.height - height * scale) / 2,
            width * scale, height * scale);
          if (video && !hasAlpha(sample, context)) {
            throw new Error("The browser has not presented an image for the decoded video frame.");
          }
          hasSample = true;
          drawingSize = size;
          catalog.dataset.thumbnailState = "ready";
          watchThumbnails();
          return true;
        } catch (failure) { error = failure; }
      }
      if (video) return false; // The media controller retries when a decoded frame is presented.
      if (attempt < 2) {
        sampleRetry = setTimeout(() => captureThumbnailSample(source, width, height, revision, attempt + 1), 160 * (attempt + 1));
      } else {
        catalog.dataset.thumbnailState = "error";
        warnThumbnail("source", error);
      }
      return false;
    }

    // Use current layout instead of depending on an intersection callback after the pane was hidden.
    document.addEventListener("scroll", watchThumbnails, {capture:true, passive:true});
    document.addEventListener("visibilitychange", watchThumbnails);
    window.addEventListener("resize", watchThumbnails, {passive:true});
    byId("recipePanel").addEventListener("toggle", watchThumbnails);
    const visibility = new MutationObserver(watchThumbnails);
    visibility.observe(gallery.closest(".shell"), {attributes:true, attributeFilter:["hidden","data-studio-panel"]});
    visibility.observe(document.documentElement, {attributes:true, attributeFilter:["data-view"]});
    if (typeof ResizeObserver === "function") {
      const resizeObserver = new ResizeObserver(watchThumbnails);
      resizeObserver.observe(catalog);
      resizeObserver.observe(rail);
    }
    document.addEventListener("tonepress:person-ready", () => {
      personRevision++;
      watchThumbnails();
    });
    document.addEventListener("tonepress:stock-ready", showStockThumbnails);
    catalog.dataset.mosh = String(moshOnly);

    function keepSnapshot() {
      history.push(copyState(committed));
      if (history.length > 40) history.shift();
      editGroup = null;
    }

    function compareCard(candidate, card) {
      return candidate && (candidate.kind === "effect"
        ? card.dataset.effect === candidate.key : card.dataset.template === candidate.key);
    }

    let lastCardState;
    function syncCards() {
      const previewed = visibleTrial();
      const selectedType = focusedLayer(committed)?.type;
      // Parameter drags can produce many frames with the same card selection.
      const state = [draft?.kind, draft?.key, previewed?.kind, previewed?.key, selectedType, committed.templateId];
      if (lastCardState && state.every((value, i) => value === lastCardState[i])) return;
      lastCardState = state;
      for (const card of [...catalogCards, ...rail.children]) {
        const pressed = String(Boolean(compareCard(draft, card)));
        const trial = String(Boolean(compareCard(previewed, card)));
        const applied = String(card.dataset.effect ? card.dataset.effect === selectedType : card.dataset.template === committed.templateId);
        if (card.getAttribute("aria-pressed") !== pressed) card.setAttribute("aria-pressed", pressed);
        if (card.dataset.trial !== trial) card.dataset.trial = trial;
        if (card.dataset.applied !== applied) card.dataset.applied = applied;
      }
    }

    function setDisabled(id, disabled) {
      const element = byId(id);
      if (element) element.disabled = disabled;
    }

    function horizontalArrows(strip, prev, next) {
      const inactive = busy || strip === catalog && expanded;
      setDisabled(prev, inactive || strip.scrollLeft < 2);
      setDisabled(next, inactive || strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2);
    }

    function syncActions() {
      rail.inert = busy;
      catalog.inert = busy;
      list.inert = busy || !!draft;
      byId("extraControls").inert = busy;
      for (const id of ["addEffect","lookLibrary","modeSolo","modeAdd","size","strength","reset","motion","palette",
        "chars","findEffect","effectCategory","onlyNew","moshCollection"]) setDisabled(id, busy);
      setDisabled("saveLook", busy || !!visibleTrial());
      setDisabled("applyTrial", busy || !draft);
      setDisabled("cancelTrial", busy || !visibleTrial());
      setDisabled("undoEdit", busy || !!draft || !history.length);
      horizontalArrows(catalog, "catalogPrev", "catalogNext");
      horizontalArrows(rail, "previousLooks", "nextLooks");
    }

    function showCurrent() {
      const trial = visibleTrial();
      const state = editing();
      const current = focusedLayer(state);
      const look = pickedLook(committed);
      const status = byId("trialStatus");
      if (status) {
        status.dataset.state = transient ? "hover" : draft ? "pending" : "idle";
        const text = transient ? t("试看 {name}", {name: displayName(transient)}) :
          draft ? t("待应用 {name}", {name: displayName(draft)}) : "";
        if (status.textContent !== text) status.textContent = text;
      }
      byId("templateStatus").textContent = (look ? lookNameOf(look) : t("自定义组合")) + " · " + countLayers(committed.layers.length);
      byId("afterLabel").textContent = trial ? displayName(trial) : look ? lookNameOf(look)
        : committed.layers.length === 1 ? effectLabel(committed.layers[0].type)
        : t(committed.layers.length ? "叠加效果" : "原片");
      byId("motion").value = state.motion;
      byId("emptyStack").hidden = Boolean(committed.layers.length);
      byId("activeControls").hidden = !current;
      const definition = current && definitionOf(current);
      const info = byId("effectInfo");
      info.hidden = !current;
      info.textContent = definition ? t(definition.description) : "";
      const english = byId("activeLayerEnglish");
      const group = byId("effectGroup");
      const layerName = state.templateId === "light" && current?.type === "halftone"
        ? lookNameOf(pickedLook(state)) : current ? effectLabel(current.type) : t("原片");
      if (english) {
        english.textContent = definition?.english || "";
        english.hidden = !definition || i18n.language === "en" || layerName === definition.english;
      }
      if (group) group.textContent = definition ? t(definition.group) : "";
      byId("activeLayerName").textContent = layerName;
      specialist.show(current || null, definition);
      byId("paletteRow").hidden = current?.type !== "dither";
      byId("charsRow").hidden = current?.type !== "ascii";
      if (current) {
        byId("palette").value = current.palette || "handheld";
        if (document.activeElement !== byId("chars") || current.type !== "ascii") {
          byId("chars").value = current.chars ?? " .,:-+=*#%@";
        }
        byId("sizeLabel").textContent = t(definition.scaleLabel);
        byId("sizeUnit").textContent = current.type === "halftone" ? "px" : "";
        for (const key of ["size","strength"]) {
          const input = byId(key);
          input.value = String(current[key]);
          byId(key + "Value").textContent = input.value;
          input.style.setProperty("--fill", 100 * (current[key] - Number(input.min)) /
            (Number(input.max) - Number(input.min)) + "%");
        }
      }
      syncCards();
      syncActions();
    }

    function update(kind, redrawLayers = false) {
      if (redrawLayers) drawLayers();
      showCurrent();
      notify({kind});
    }

    function clearTransient() {
      if (peekTimer) clearTimeout(peekTimer);
      peekTimer = 0;
      peekRequest = null;
      const changed = !!transient;
      transient = null;
      return changed;
    }

    function cancelPreview() {
      const changed = clearTransient() || !!draft;
      draft = null;
      if (changed) update("cancel");
      return changed;
    }

    function proposal(option, tunedLayer) {
      if (option.kind === "template") return {...option, state: stateForLook(option.look)};
      const state = copyState(committed);
      const current = focusedLayer(state);
      const replacing = mode === "solo" && !!current;
      if (replacing) {
        if (current.type !== option.key || current.profile !== newLayer(option.key).profile || tunedLayer) {
          // A replacement keeps the target layer's enabled state and all other layers intact.
          state.layers[state.selected] = tunedLayer ? {...tunedLayer} : {...newLayer(option.key), enabled: current.enabled};
          state.templateId = null;
        }
      } else {
        state.layers.push(tunedLayer ? {...tunedLayer} : newLayer(option.key));
        state.selected = state.layers.length - 1;
        state.templateId = null;
      }
      return {...option, mode, state};
    }

    function beginPeek(option, card, trigger) {
      if (busy) return;
      if (peekTimer) clearTimeout(peekTimer);
      peekRequest = {option, card, trigger};
      const target = peekRequest;
      peekTimer = setTimeout(() => {
        peekTimer = 0;
        if (target !== peekRequest || !card.isConnected || busy) return;
        const unchanged = compareCard(draft, card);
        if (unchanged && !transient) return;
        transient = unchanged ? null : proposal(option);
        update("peek");
      }, trigger === "pointer" ? 105 : 0);
    }

    function endPeek(card, trigger) {
      if (peekRequest?.card !== card || peekRequest.trigger !== trigger) return;
      if (clearTransient()) update("endPeek");
    }

    function lock(option, card) {
      if (busy) return;
      const alreadyLocked = compareCard(draft, card);
      clearTransient();
      if (!alreadyLocked) draft = proposal(option);
      editGroup = null;
      update("lock");
    }

    function pauseLayoutHover() {
      suspendPointer = true;
      if (peekRequest?.trigger === "pointer" && catalog.contains(peekRequest.card) && peekTimer) {
        clearTimeout(peekTimer);
        peekTimer = 0;
      }
    }

    function onPointerMove(event) {
      if (event.pointerType === "touch") return;
      const {clientX, clientY} = event;
      const moved = !pointerPosition || clientX !== pointerPosition.x || clientY !== pointerPosition.y;
      pointerPosition = {x: clientX, y: clientY};
      if (!suspendPointer || !moved) return;
      suspendPointer = false;
      const card = event.target instanceof Element && event.target.closest("#catalog [data-effect]");
      if (card && !card.hidden && !event.buttons) beginPeek({kind: "effect", key: card.dataset.effect}, card, "pointer");
      else if (peekRequest?.trigger === "pointer" && catalog.contains(peekRequest.card)) endPeek(peekRequest.card, "pointer");
    }

    function attachTrialCard(card, option) {
      card.addEventListener("pointerenter", event => {
        if (option.kind === "effect" && suspendPointer) return;
        if (event.pointerType !== "touch") beginPeek(option, card, "pointer");
      });
      card.addEventListener("pointerleave", () => {
        if (option.kind !== "effect" || !suspendPointer) endPeek(card, "pointer");
      });
      card.addEventListener("focus", () => {
        if (card.matches(":focus-visible")) beginPeek(option, card, "focus");
      });
      card.addEventListener("blur", () => endPeek(card, "focus"));
    }

    function applyDraft() {
      if (!draft || busy) return;
      const result = draft.state;
      clearTransient();
      draft = null;
      if (JSON.stringify(committed) !== JSON.stringify(result)) {
        keepSnapshot();
        committed = copyState(result);
      }
      update("apply", true);
    }

    function undo() {
      if (busy || draft || !history.length) return;
      clearTransient();
      committed = history.pop();
      editGroup = null;
      update("undo", true);
    }

    function writeLayerParameter(target, key, value, gesture = null) {
      const state = editing();
      if (busy || !target || target !== focusedLayer(state) || target[key] === value) return;
      clearTransient();
      if (!draft && (!gesture || editGroup !== gesture)) keepSnapshot();
      editGroup = gesture;
      target[key] = value;
      state.templateId = null;
      update("parameter");
    }

    function editCommitted(change, kind) {
      if (busy || draft) return;
      clearTransient();
      keepSnapshot();
      change(committed);
      committed.templateId = null;
      update(kind, true);
    }

    function choose(index) {
      if (busy || draft) return;
      clearTransient();
      editGroup = null;
      committed.selected = index;
      update("selectLayer", true);
    }

    function move(index, step) {
      const destination = index + step;
      if (destination < 0 || destination >= committed.layers.length) return;
      editCommitted(state => {
        const selected = focusedLayer(state);
        [state.layers[index], state.layers[destination]] = [state.layers[destination], state.layers[index]];
        state.selected = state.layers.indexOf(selected);
      }, "moveLayer");
    }

    function localizeLayerRow(row, item) {
      const name = effectLabel(item.type);
      const [, pick, toggle, earlier, later, remove] = row.children;
      pick.textContent = name;
      labelButton(pick, t("编辑{name}", {name}));
      labelButton(toggle, t(item.enabled ? "停用{name}" : "启用{name}", {name}));
      labelButton(earlier, t("提前应用{name}", {name}));
      labelButton(later, t("推后应用{name}", {name}));
      labelButton(remove, t("移除{name}", {name}));
    }

    function drawLayers() {
      list.replaceChildren();
      committed.layers.forEach((item, index) => {
        const row = document.createElement("li");
        row.dataset.layer = item.type;
        row.classList.toggle("current", index === committed.selected);
        row.classList.toggle("bypassed", !item.enabled);

        const order = document.createElement("span");
        order.className = "layer-index";
        order.textContent = String(index + 1).padStart(2, "0");
        const pick = button("", () => choose(index));
        pick.className = "layer-name";
        pick.setAttribute("aria-pressed", String(index === committed.selected));

        const toggle = button(item.enabled ? "●" : "○",
          () => editCommitted(() => {item.enabled = !item.enabled;}, "toggleLayer"));
        toggle.className = "layer-toggle";
        toggle.dataset.action = "toggle";
        toggle.setAttribute("aria-pressed", String(item.enabled));
        const earlier = button("↑", () => move(index, -1));
        const later = button("↓", () => move(index, 1));
        earlier.dataset.action = "up";
        later.dataset.action = "down";
        earlier.disabled = index === 0;
        later.disabled = index === committed.layers.length - 1;
        const remove = button("×", () => editCommitted(state => {
          const selected = focusedLayer(state);
          state.layers.splice(index, 1);
          state.selected = selected === item ? Math.min(index, state.layers.length - 1) : state.layers.indexOf(selected);
        }, "removeLayer"));
        remove.dataset.action = "remove";

        row.append(order, pick, toggle, earlier, later, remove);
        localizeLayerRow(row, item);
        list.append(row);
      });
    }

    function localizeCard(card, look) {
      const image = card.firstElementChild;
      if (image?.dataset.ready==="true" && records.get(card)?.transparent) card.dataset.transparentLabel = t("透明结果");
      if (card.dataset.thumbnailUnavailable) card.dataset.thumbnailUnavailable = t("预览不可用");
      const name = card.querySelector("strong");
      const sub = card.querySelector("small");
      if (look) {
        name.textContent = lookNameOf(look);
        sub.textContent = countLayers(look.layers.length);
        labelButton(card, t("试用模板 {name}", {name: name.textContent}));
      } else {
        const definition = effects[card.dataset.effect];
        name.textContent = t(definition.name);
        const official=moshOnly && TonepressMosh.names[card.dataset.effect];
        if(official && i18n.language==="en") name.textContent=official;
        sub.textContent=official || definition.english;
        sub.hidden=name.textContent===sub.textContent;
        sub.lang = "en";
        labelButton(card, t("试样{name}", {name: name.textContent}));
        card.title = t(definition.description);
      }
    }

    function makeCard(option) {
      const card = button("", () => {
        const record = records.get(card);
        if (!busy && record.state === "error") {
          record.attempts = 0;
          record.state = "waiting";
          watchThumbnails();
        }
        lock(option, card);
      });
      const placeholder = document.createElement("span");
      const record = {placeholder, state:"waiting"};
      placeholder.dataset.thumbnailState = "waiting";
      const caption = document.createElement("span");
      caption.className = "tile-caption";
      const name = document.createElement("strong");
      const sub = document.createElement("small");
      if (option.kind === "effect") {
        card.dataset.effect = record.type = option.key;
      } else {
        const {look} = option;
        card.dataset.template = look.id;
        record.look = look;
      }
      caption.append(name, sub);
      records.set(card, record);
      markVisual(placeholder, record);
      card.append(placeholder, caption);
      localizeCard(card, option.look);
      attachTrialCard(card, option);
      return card;
    }

    function drawRail() {
      lastCardState = undefined;
      const position = rail.scrollLeft;
      for (const card of rail.children) clearThumbnail(card);
      rail.replaceChildren(...templates().map(look =>
        makeCard({kind: "template", key: look.id, look})));
      rail.scrollLeft = position;
      watchThumbnails();
    }

    function rovingTab(card) {
      for (const entry of catalogCards) entry.tabIndex = entry === card && !entry.hidden ? 0 : -1;
    }

    function makeCatalog() {
      for (const type of typeOrder) {
        const card = makeCard({kind: "effect", key: type});
        card.addEventListener("focus", () => rovingTab(card));
        catalogCards.push(card);
      }
      orderCatalog();
    }
    function orderCatalog() {
      const keys=Object.keys(TonepressMosh.names);
      const order=moshOnly ? new Map(keys.map((type,i)=>[type,i])) : new Map(typeOrder.map((type,i)=>[type,i]));
      catalogCards.sort((a,b)=>(order.get(a.dataset.effect)??999)-(order.get(b.dataset.effect)??999));
      catalog.replaceChildren(...catalogCards);
    }

    function filterCatalog(preserveTrial = false) {
      pauseLayoutHover();
      const changed = !preserveTrial && clearTransient();
      const filter = normalizeSearch(search.value);
      const group = category.value;
      const cards = catalogCards.filter(card => {
        const type = card.dataset.effect;
        const definition = effects[type];
        const groupMatch=!group || (moshOnly ? TonepressMosh.groups.find(item=>item[0]===group)?.[2].includes(type) : definition.group===group);
        const shown = (!moshOnly || Object.hasOwn(TonepressMosh.names,type)) && groupMatch && (!onlyNew.checked || definition.isNew) &&
          searchable.get(type).includes(filter);
        card.hidden = !shown;
        return shown;
      });
      catalog.scrollLeft = 0;
      catalog.scrollTop = 0;
      const focused = cards.includes(document.activeElement) ? document.activeElement : null;
      rovingTab(focused || cards.find(card => compareCard(draft, card)) || cards[0]);
      byId("effectCount").textContent = cards.length + " / " + (moshOnly ? Object.keys(TonepressMosh.names).length : typeOrder.length);
      byId("emptyResults").hidden = cards.length > 0;
      watchThumbnails();
      if (changed) update("endPeek");
      else showCurrent();
    }

    function setMode(next) {
      if (busy) return;
      const changed = clearTransient();
      if (mode === next) {
        if (changed) update("endPeek");
        return;
      }
      mode = next;
      if (draft?.kind === "effect") draft = proposal(draft, focusedLayer(draft.state));
      byId("modeSolo").setAttribute("aria-pressed", String(mode === "solo"));
      byId("modeAdd").setAttribute("aria-pressed", String(mode === "add"));
      update("mode");
    }

    function localizeGallery() {
      galleryButton.title = t(expanded ? "收起全部效果" : "展开全部效果");
      galleryButton.querySelector("span").textContent = t(expanded ? "收起" : "全部效果");
    }

    function showGallery(next, resetFilters = false, restoreFocus = false) {
      if (expanded !== next) {
        pauseLayoutHover();
        if (next) collapsedOffset = catalog.scrollLeft;
        expanded = next;
        gallery.classList.toggle("is-expanded", expanded);
        catalog.scrollTop = 0;
        catalog.scrollLeft = expanded ? 0 : collapsedOffset;
      }
      galleryButton.setAttribute("aria-expanded", String(expanded));
      galleryButton.setAttribute("aria-controls", catalog.id);
      localizeGallery();
      if (resetFilters) {
        search.value = "";
        category.value = "";
        onlyNew.checked = false;
        filterCatalog(true);
      } else {
        watchThumbnails();
        syncActions();
      }
      if (restoreFocus) galleryButton.focus({preventScroll: true});
    }

    function verticalCard(cards, card, direction) {
      const rect = card.getBoundingClientRect();
      const middle = (rect.left + rect.right) / 2;
      const targets = cards.map(next => {
        const bounds = next.getBoundingClientRect();
        return {
          next, y: (bounds.top - rect.top) * direction,
          x: Math.abs((bounds.left + bounds.right) / 2 - middle),
          column: bounds.left < rect.right && bounds.right > rect.left
        };
      }).filter(entry => entry.y > 2);
      targets.sort((left, right) => Number(right.column) - Number(left.column) || left.y - right.y || left.x - right.x);
      return targets[0]?.next;
    }

    function wireScroll(strip, prev, next) {
      const controls = () => horizontalArrows(strip, prev, next);
      for (const [id, direction] of [[prev,-1],[next,1]]) {
        byId(id)?.addEventListener("click", () => {
          if (strip === catalog) pauseLayoutHover();
          const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
          strip.scrollBy({left: direction * strip.clientWidth * .8, behavior});
        });
      }
      strip.addEventListener("scroll", controls, {passive: true});
      new ResizeObserver(controls).observe(strip);
    }

    let categoryLabels=[];
    function rebuildCategories() {
      while(category.options.length>1)category.remove(1);
      categoryLabels=(moshOnly?TonepressMosh.groups:groups).map(([name,,types]) => {
      const option = new Option("", name);
      category.add(option);
      return {option, name, count: types.length};
      });
      localizeCategories();
    }
    function localizeCategories() {
      for (const {option, name, count} of categoryLabels) option.textContent = t(name) + " · " + count;
    }
    rebuildCategories();
    collectionButton.setAttribute("aria-pressed",String(moshOnly));
    collectionButton.onclick=()=>{
      moshOnly = !moshOnly;
      catalog.dataset.mosh = String(moshOnly);
      for (const card of catalogCards) clearThumbnail(card);
      rebuildCategories();
      catalogCards.forEach(card => localizeCard(card));
      orderCatalog();
      showStockThumbnails();
      collectionButton.setAttribute("aria-pressed", String(moshOnly));
      showGallery(true,true);
    };
    if (query.get("library") === "new") onlyNew.checked = true;
    for (const input of [search, category, onlyNew]) {
      input.addEventListener(input === search ? "input" : "change", () => filterCatalog());
    }
    byId("modeSolo").onclick = () => setMode("solo");
    byId("modeAdd").onclick = () => setMode("add");
    galleryButton.onclick = () => {
      if (!busy) showGallery(!expanded, !expanded);
    };
    byId("addEffect").onclick = () => {
      if (busy) return;
      setMode("add");
      showGallery(true);
    };
    byId("closeEffects")?.addEventListener("click", cancelPreview);
    byId("applyTrial")?.addEventListener("click", applyDraft);
    byId("cancelTrial")?.addEventListener("click", cancelPreview);
    byId("undoEdit")?.addEventListener("click", undo);
    catalog.addEventListener("keydown", event => {
      const card = event.target.closest("[data-effect]");
      const vertical = ["ArrowUp","ArrowDown"].includes(event.key);
      if (!card || card.hidden || (vertical ? !expanded : !["ArrowLeft","ArrowRight","Home","End"].includes(event.key))) return;
      const cards = catalogCards.filter(entry => !entry.hidden);
      const index = cards.indexOf(card);
      const target = event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1
        : (index + (event.key === "ArrowLeft" ? -1 : 1) + cards.length) % cards.length;
      event.preventDefault();
      const next = vertical ? verticalCard(cards, card, event.key === "ArrowUp" ? -1 : 1) : cards[target];
      if (!next || next === card) return;
      pauseLayoutHover();
      next.focus({preventScroll: true});
      const bounds = catalog.getBoundingClientRect();
      const slot = next.getBoundingClientRect();
      if (expanded) {
        if (slot.top < bounds.top) catalog.scrollTop -= bounds.top - slot.top;
        if (slot.bottom > bounds.bottom) catalog.scrollTop += slot.bottom - bounds.bottom;
      } else {
        if (slot.left < bounds.left) catalog.scrollLeft -= bounds.left - slot.left;
        if (slot.right > bounds.right) catalog.scrollLeft += slot.right - bounds.right;
      }
    });
    catalog.addEventListener("wheel", pauseLayoutHover, {passive: true});
    catalog.addEventListener("scroll", pauseLayoutHover, {passive: true});
    document.addEventListener("pointermove", onPointerMove, {capture: true, passive: true});
    wireScroll(catalog, "catalogPrev", "catalogNext");
    wireScroll(rail, "previousLooks", "nextLooks");

    const saveDialog = byId("saveDialog");
    const lookNameInput = byId("lookName");
    function validatePresetName() {
      const valid = Boolean(lookNameInput.value.trim());
      lookNameInput.setCustomValidity(valid ? "" : t(presetNameValidation));
      return valid;
    }
    lookNameInput.addEventListener("input", validatePresetName);
    lookNameInput.addEventListener("invalid", validatePresetName);
    byId("closeSave").onclick = () => saveDialog.close();
    saveDialog.addEventListener("click", event => {
      if (event.target !== saveDialog) return;
      const rect = saveDialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
        saveDialog.close();
      }
    });
    byId("saveLook").onclick = () => {
      if (busy || visibleTrial()) return;
      const look = pickedLook(committed);
      lookNameInput.value = t("{name} 副本", {name: look ? lookNameOf(look) : t("我的风格")});
      validatePresetName();
      saveDialog.showModal();
      lookNameInput.select();
    };
    byId("saveForm").onsubmit = event => {
      event.preventDefault();
      if (!validatePresetName()) {
        lookNameInput.reportValidity();
        return;
      }
      const name = lookNameInput.value.trim();
      const saved = {id: "own-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2,6),
        name, ...settingsOf(committed), selected: committed.selected};
      const next = [...custom,saved];
      try { localStorage.setItem(storageKey, JSON.stringify(next)); }
      catch {
        saveDialog.close();
        feedback("此浏览器无法保存本地模板。可以继续编辑并导出。", true);
        return;
      }
      keepSnapshot();
      custom = next;
      committed.templateId = saved.id;
      saveDialog.close();
      drawRail();
      update("saveTemplate");
      rail.lastElementChild?.scrollIntoView({block: "nearest", inline: "nearest"});
      feedback("已保存模板「{name}」。", false, {name});
    };

    byId("reset").onclick = () => {
      const state = editing();
      const current = focusedLayer(state);
      if (!current || busy) return;
      const definition = definitionOf(current);
      const defaults=current.profile==="mosh" ? TonepressMosh.layer(current.type) : layer(current.type);
      const keys=new Set(["size","strength","chars","palette",...(definition.controls||[]).map(control=>control.key),...Object.keys(defaults)]);
      keys.delete("enabled");keys.delete("type");keys.delete("profile");
      if (![...keys].some(key=>current[key]!==defaults[key])) return;
      if (!draft) keepSnapshot();
      clearTransient();
      for(const key of keys){
        if (Object.hasOwn(defaults,key)) current[key]=defaults[key];
        else delete current[key];
      }
      state.templateId = null;
      specialist.reset();
      update("parameter");
    };
    for (const key of ["size","strength"]) {
      const input = byId(key);
      input.oninput = () => writeLayerParameter(focusedLayer(editing()), key, Number(input.value), input);
      input.onchange = () => { editGroup = null; };
    }
    byId("palette").onchange = event => {
      const current = focusedLayer(editing());
      if (current?.type === "dither") writeLayerParameter(current, "palette", event.target.value);
    };
    byId("chars").oninput = event => {
      const input = event.target;
      const current = focusedLayer(editing());
      if (current?.type !== "ascii") return;
      if (input.value.length < 2 || !input.value.trim() || /[^ -~]/.test(input.value)) {
        input.setCustomValidity(t(asciiValidation));
        input.reportValidity();
        return;
      }
      input.setCustomValidity("");
      writeLayerParameter(current, "chars", input.value, input);
    };
    byId("chars").onblur = event => {
      const input = event.target;
      input.setCustomValidity("");
      input.value = focusedLayer(editing())?.chars ?? " .,:-+=*#%@";
    };
    byId("motion").onchange = event => {
      const state = editing();
      if (busy || state.motion === event.target.value) return;
      clearTransient();
      if (!draft) keepSnapshot();
      state.motion = event.target.value;
      state.templateId = null;
      update("motion");
    };
    document.addEventListener("focusout", event => {
      if (editGroup === event.target) editGroup = null;
    });
    document.addEventListener("keydown", event => {
      if (busy || saveDialog.open || document.documentElement.dataset.view === "cover") return;
      if (event.key === "Escape") {
        if (visibleTrial() || peekRequest && !expanded) {
          event.preventDefault();
          cancelPreview();
          return;
        }
        if (expanded) {
          event.preventDefault();
          clearTransient();
          showGallery(false, false, true);
          return;
        }
      }
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "z"
          && !(event.target instanceof Element && event.target.closest("input:not([type=range]),textarea,select,[contenteditable]"))
          && !draft && history.length) {
        event.preventDefault();
        undo();
      }
    });

    drawRail();
    drawLayers();
    makeCatalog();
    filterCatalog();
    showGallery(query.has("library") || moshOnly);
    document.addEventListener("tonepress:language", () => {
      for (const card of catalogCards) localizeCard(card);
      const looksById = new Map(templates().map(look => [look.id, look]));
      for (const card of rail.children) localizeCard(card, looksById.get(card.dataset.template));
      committed.layers.forEach((item, index) => localizeLayerRow(list.children[index], item));
      localizeCategories();
      localizeGallery();
      specialist.localize();
      const input = byId("chars");
      if (input.validity.customError) input.setCustomValidity(t(asciiValidation));
      if (saveDialog.open) validatePresetName();
      showCurrent();
    });
    return {
      get settings() { return settingsOf(committed); },
      get previewSettings() { return settingsOf(visibleTrial()?.state || committed); },
      get previewing() { return !!visibleTrial(); },
      get previewKey() { return visibleTrial()?.key || null; },
      get pending() { return !!draft; },
      get title() {
        const look = pickedLook(committed);
        return look ? lookNameOf(look) : t(committed.layers.length ? "自定义风格" : "原片");
      },
      get motion() { return committed.motion; },
      get timed() {
        return committed.motion === "breathe" || committed.layers.some(item =>
          item.enabled && item.strength > 0 && (effects[item.type].timed || ["vhs","glitch"].includes(item.type)));
      },
      cancelPreview,
      setBusy(value) {
        busy = value;
        if (busy) {
          const changed = clearTransient();
          if (changed) update("endPeek");
        }
        syncActions();
      },
      sampleSource(source, width, height, builtInPhoto = false) {
        if (!(width > 0 && height > 0)) return false;
        if (builtInPhoto && sourceImage?.source === source && sourceImage.stock && hasSample) return true;
        if (!sourceImage || sourceImage.source !== source || sourceImage.stock !== builtInPhoto) {
          for (const card of [...catalogCards, ...rail.children]) clearThumbnail(card);
          // A local-file image can taint the capture and any canvases it touched. Clearing pixels
          // does not reset that flag; resetting the backing store and renderer does.
          sample.width = sample.width;
          resetThumbnailPainter();
        }
        sourceImage = {source, stock: builtInPhoto};
        catalog.dataset.stockPhoto = String(builtInPhoto);
        catalog.dataset.thumbnailState = "waiting";
        sampleRevision++;
        hasSample = false;
        clearTimeout(sampleRetry);
        for (const image of [...catalog.querySelectorAll(".trial-thumb"), ...rail.querySelectorAll(".trial-thumb")]) {
          delete image.dataset.ready;
          delete image.dataset.sampleRevision;
          delete image.parentElement.dataset.transparentLabel;
        }
        thumbnailQueue = [];
        showStockThumbnails();
        return captureThumbnailSample(source, width, height, sampleRevision);
      }
    };
  }

  window.TonepressWorkspace = {create};
})();
