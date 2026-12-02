// CleanShot Full Page - Side Panel Controller (Complete with Phase 3 & Phase 4 CDP Capture)

document.addEventListener("DOMContentLoaded", async () => {
  document.getElementById("extension-version").textContent = `v${chrome.runtime.getManifest().version}`;

  const consentCard = document.getElementById("privacyConsent");
  const agreePrivacy = document.getElementById("agreePrivacy");
  const consentStatus = document.getElementById("privacyConsentStatus");
  const appCards = document.querySelectorAll(".app-container > .card:not(#privacyConsent)");
  appCards.forEach((card) => { card.inert = true; });

  let consent;
  try {
    consent = await chrome.runtime.sendMessage({ action: "GET_PRIVACY_CONSENT" });
  } catch {
    // An unavailable consent check must leave page access locked.
  }
  if (consent?.agreed !== true) {
    consentCard.classList.remove("hidden");
    await new Promise((resolve) => {
      agreePrivacy.addEventListener("click", async function saveConsent() {
        agreePrivacy.disabled = true;
        try {
          const result = await chrome.runtime.sendMessage({ action: "AGREE_PRIVACY_CONSENT" });
          if (result?.agreed !== true) throw new Error("Consent was not saved.");
          agreePrivacy.removeEventListener("click", saveConsent);
          resolve();
        } catch {
          consentStatus.textContent = "CleanShot could not save your agreement. Please try again.";
          consentStatus.classList.remove("hidden");
          agreePrivacy.disabled = false;
        }
      });
    });
    consentCard.classList.add("hidden");
  }
  appCards.forEach((card) => { card.inert = false; });

  // DOM Elements
  const activeDomainEl = document.getElementById("activeDomain");
  const tabStatusBadge = document.getElementById("tabStatusBadge");
  const presetButtons = document.querySelectorAll(".preset-btn");
  const customWidthWrapper = document.getElementById("customWidthWrapper");
  const customWidthInput = document.getElementById("customWidthInput");
  const customDisplayVal = document.getElementById("customDisplayVal");

  const prepareBtn = document.getElementById("prepareBtn");
  const pickElementBtn = document.getElementById("pickElementBtn");
  const restorePageBtn = document.getElementById("restorePageBtn");
  const elementsContainer = document.getElementById("elementsContainer");
  const elementsCountBadge = document.getElementById("elementsCountBadge");
  const elementsList = document.getElementById("elementsList");

  const exportPreset = document.getElementById("exportPreset");
  const exportFormat = document.getElementById("exportFormat");
  const qualitySlider = document.getElementById("qualitySlider");
  const qualityVal = document.getElementById("qualityVal");
  const qualityGroup = document.getElementById("qualityGroup");
  const filenameInput = document.getElementById("filenameInput");
  const captureBtn = document.getElementById("captureBtn");

  const previewSection = document.getElementById("previewSection");
  const previewImg = document.getElementById("previewImg");
  const outputMetaBadge = document.getElementById("outputMetaBadge");
  const downloadBtn = document.getElementById("downloadBtn");

  const logConsole = document.getElementById("logConsole");
  const clearLogBtn = document.getElementById("clearLogBtn");

  // State
  let currentTab = null;
  let currentWidth = 1440;
  let activeDomain = "";
  let isPreparing = false;
  let isPrepared = false;
  let isPickerActive = false;
  let preparation = null;
  let captureJob = null;
  let tabRefresh = 0;
  let observedTab = null;
  const preparedTabs = new Map();
  let detectedElements = [];
  let capturedBlob = null;
  let capturedDataUrl = null;

  // Logging utility
  function log(message, type = "info") {
    const line = document.createElement("div");
    line.className = `log-line ${type}`;
    const time = new Date().toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
    line.textContent = `[${time}] ${message}`;
    logConsole.appendChild(line);
    logConsole.scrollTop = logConsole.scrollHeight;
  }

  clearLogBtn?.addEventListener("click", () => {
    logConsole.innerHTML = "";
    log("Console cleared.");
  });

  // Save export preferences without recording new website selectors.
  async function saveDomainSettings() {
    if (!activeDomain) return;
    try {
      const domain = activeDomain;
      const storageKey = `cleanshot_rules_${domain}`;
      const savedData = {
        width: currentWidth,
        preset: exportPreset.value,
        format: exportFormat.value,
        quality: qualitySlider.value
      };
      const existing = await chrome.storage.local.get(storageKey);
      await chrome.storage.local.set({ [storageKey]: { ...existing[storageKey], ...savedData } });
      log(`Saved preferences for ${domain} to memory.`);
    } catch (e) {
      console.warn("Could not save domain settings:", e);
    }
  }

  // Load domain actions from chrome.storage.local
  async function loadDomainSettings() {
    if (!activeDomain) return;
    const tab = currentTab;
    try {
      const storageKey = `cleanshot_rules_${activeDomain}`;
      const res = await chrome.storage.local.get([storageKey]);
      if (tab !== currentTab) return;
      if (res && res[storageKey]) {
        const saved = res[storageKey];
        if (saved.width) {
          presetButtons.forEach((b) => {
            if (b.dataset.width == saved.width) {
              presetButtons.forEach((btn) => btn.classList.remove("active"));
              b.classList.add("active");
              currentWidth = saved.width;
            }
          });
        }
        if (saved.preset) exportPreset.value = saved.preset;
        if (saved.format) exportFormat.value = saved.format;
        if (saved.quality) {
          qualitySlider.value = saved.quality;
          qualityVal.textContent = `${saved.quality}%`;
        }
        log(`Loaded saved preferences for ${activeDomain} from memory.`, "info");
      }
    } catch (e) {
      console.warn("Could not load domain settings:", e);
    }
  }

  // Query Active Tab
  async function refreshActiveTab() {
    const refresh = ++tabRefresh;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (refresh !== tabRefresh) return;
      observedTab = tab || null;
      if (currentTab?.id !== tab?.id || currentTab?.url !== tab?.url || tab?.status === "loading") {
        clearCurrentTab();
      }
      if (!tab || !tab.url) {
        activeDomainEl.textContent = "No active page found";
        tabStatusBadge.textContent = "Offline";
        tabStatusBadge.className = "status-indicator";
        log("No active tab accessible.", "warn");
        return;
      }

      try {
        const urlObj = new URL(tab.url);
        if ((urlObj.protocol === "http:" || urlObj.protocol === "https:") &&
            urlObj.hostname !== "chromewebstore.google.com" &&
            !(urlObj.hostname === "chrome.google.com" && /^\/webstore(?:\/|$)/.test(urlObj.pathname))) {
          if (tab.status === "loading") return;
          const changedTab = !currentTab;
          if (changedTab) currentTab = tab;
          prepareBtn.disabled = isPreparing;
          prepareBtn.removeAttribute("title");
          activeDomain = urlObj.hostname.replace(/^www\./, "");
          activeDomainEl.textContent = activeDomain;
          tabStatusBadge.textContent = "Ready";
          tabStatusBadge.className = "status-indicator status-online";
          updateFilenamePattern();
          await loadDomainSettings();
          if (changedTab && currentTab === tab && !preparation) {
            const savedPage = preparedTabs.get(tab.id);
            if (savedPage?.target.url === tab.url) {
              const verified = await sendToPreparedPage(savedPage.target, { action: "CHECK_PREPARED" }).catch(() => null);
              if (currentTab === tab && !preparation && verified?.success) {
                preparation = savedPage.target;
                setPagePrepared();
                renderElementsList(savedPage.elements);
              }
            }
          }
          if (refresh === tabRefresh) log(`Connected to target: ${activeDomain}`);
        } else {
          activeDomainEl.textContent = tab.url;
          tabStatusBadge.textContent = "Restricted URL";
          tabStatusBadge.className = "status-indicator";
          // Disable UI actions for internal pages
          prepareBtn.disabled = true;
          prepareBtn.title = "Prepare unavailable on internal pages";
          log("This page cannot be prepared or captured.", "warn");
        }
      } catch (e) {
        activeDomainEl.textContent = tab.title || "Web Page";
      }
    } catch (err) {
      if (refresh !== tabRefresh) return;
      clearCurrentTab();
      log("Error obtaining tab: " + err.message, "error");
    }
  }

  function resetPageControls() {
    preparation = null;
    isPreparing = false;
    isPrepared = false;
    prepareBtn.disabled = !currentTab;
    prepareBtn.innerHTML = `<span>⚡</span><span>Prepare Page</span>`;
    prepareBtn.classList.remove("btn-secondary");
    prepareBtn.classList.add("btn-primary");
    resetCaptureButton();
    restorePageBtn.disabled = true;
    pickElementBtn.disabled = true;
    renderElementsList([]);
    resetPickerButton();
  }

  function clearCurrentTab() {
    if (isPickerActive && preparation?.documentId) {
      sendToPreparedPage(preparation, { action: "CANCEL_PICKER" }).catch(() => {});
    }
    currentTab = null;
    activeDomain = "";
    resetPageControls();
  }

  function setPagePrepared() {
    isPreparing = false;
    isPrepared = true;
    prepareBtn.disabled = false;
    prepareBtn.innerHTML = `<span>⚡</span><span>Page Prepared ✓</span>`;
    prepareBtn.classList.remove("btn-primary");
    prepareBtn.classList.add("btn-secondary");
    captureBtn.disabled = captureJob?.target === preparation;
    restorePageBtn.disabled = false;
    pickElementBtn.disabled = false;
  }

  function sendToPreparedPage(target, message) {
    return chrome.tabs.sendMessage(target.tabId, { ...message, preparationId: target.id }, { documentId: target.documentId });
  }

  // Update suggested filename
  function updateFilenamePattern() {
    const clientName = activeDomain ? activeDomain.split(".")[0] : "site";
    const preset = exportPreset.value;
    const format = exportFormat.value;

    if (preset === "top-sharp") {
      filenameInput.value = `fcm-web-${clientName}-top-800x2560.${format}`;
    } else if (preset === "fit-2560") {
      filenameInput.value = `fcm-web-${clientName}-full-${currentWidth}x2560.${format}`;
    } else {
      filenameInput.value = `fcm-web-${clientName}-full-${currentWidth}.${format}`;
    }
  }

  // Width Preset Buttons
  presetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      presetButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const widthAttr = btn.dataset.width;
      if (widthAttr === "custom") {
        customWidthWrapper.classList.remove("hidden");
        currentWidth = parseInt(customWidthInput.value, 10) || 1200;
        customDisplayVal.textContent = `${currentWidth} px`;
      } else {
        customWidthWrapper.classList.add("hidden");
        currentWidth = parseInt(widthAttr, 10);
      }

      log(`Selected capture width: ${currentWidth}px`);
      updateFilenamePattern();
    });
  });

  customWidthInput?.addEventListener("input", () => {
    const val = parseInt(customWidthInput.value, 10);
    if (val >= 320 && val <= 3840) {
      currentWidth = val;
      customDisplayVal.textContent = `${val} px`;
      updateFilenamePattern();
    }
  });

  exportPreset?.addEventListener("change", updateFilenamePattern);
  exportFormat?.addEventListener("change", () => {
    if (exportFormat.value === "png") {
      qualityGroup.classList.add("hidden");
    } else {
      qualityGroup.classList.remove("hidden");
    }
    updateFilenamePattern();
  });

  qualitySlider?.addEventListener("input", () => {
    qualityVal.textContent = `${qualitySlider.value}%`;
  });

  // Render Elements List in UI
  function renderElementsList(elements) {
    detectedElements = elements || [];
    const target = preparation;
    elementsList.innerHTML = "";

    if (detectedElements.length === 0) {
      elementsContainer.classList.add("hidden");
      elementsCountBadge.textContent = "0 found";
      return;
    }

    elementsContainer.classList.remove("hidden");
    elementsCountBadge.textContent = `${detectedElements.length} found`;

    detectedElements.forEach((item) => {
      const row = document.createElement("div");
      row.className = "element-row";
      row.dataset.elemId = item.id;

      const info = document.createElement("div");
      info.className = "element-info";

      const label = document.createElement("div");
      label.className = "element-label";

      // Type icon
      let icon = "📌";
      if (item.type === "header") icon = "🔝";
      else if (item.label.toLowerCase().includes("whatsapp")) icon = "💬";
      else if (item.type === "floating-button") icon = "🔘";
      else if (item.type === "popup") icon = "🪟";
      else if (item.type === "sticky-content") icon = "📎";

      label.innerHTML = '<span style="font-size:12px; margin-right:4px;"></span><span></span>';
      label.firstElementChild.textContent = icon;
      label.lastElementChild.textContent = item.label;
      info.appendChild(label);

      if (item.textSnippet) {
        const snippet = document.createElement("div");
        snippet.className = "element-snippet";
        snippet.textContent = `"${item.textSnippet}"`;
        info.appendChild(snippet);
      }

      const sel = document.createElement("div");
      sel.className = "element-selector";
      sel.textContent = item.selector;
      info.appendChild(sel);

      const rightControls = document.createElement("div");
      rightControls.style.display = "flex";
      rightControls.style.alignItems = "center";
      rightControls.style.gap = "6px";

      const locateBtn = document.createElement("button");
      locateBtn.type = "button";
      locateBtn.className = "locate-btn";
      locateBtn.title = "View & highlight on page";
      locateBtn.setAttribute("aria-label", "View");
      locateBtn.innerHTML = "👁️ View";

      const select = document.createElement("select");
      select.className = "element-action-select";

      let options = [];
      if (item.type === "floating-button" || item.type === "popup" || item.type === "user-picked") {
        options = [
          { val: "hide", text: "Hide" },
          { val: "leave", text: "Show / Keep" }
        ];
      } else if (item.type === "header") {
        options = [
          { val: "pin-top", text: "Pin to Top" },
          { val: "hide", text: "Hide" },
          { val: "leave", text: "Leave as is" }
        ];
      } else if (item.type === "sticky-content") {
        options = [
          { val: "pin-top", text: "Pin to Top" },
          { val: "make-static", text: "Make Static" },
          { val: "hide", text: "Hide" },
          { val: "leave", text: "Leave as is" }
        ];
      } else {
        options = [
          { val: "make-static", text: "Make static" },
          { val: "hide", text: "Hide" },
          { val: "leave", text: "Leave as is" }
        ];
      }

      options.forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt.val;
        o.textContent = opt.text;
        if (opt.val === item.currentAction) o.selected = true;
        select.appendChild(o);
      });

      select.addEventListener("change", async (e) => {
        if (!isPrepared || !target || preparation !== target) return;
        const newAction = e.target.value;
        const previousAction = item.currentAction;
        item.currentAction = newAction;
        try {
          const result = await sendToPreparedPage(target, {
            action: "UPDATE_ELEMENT_ACTION",
            elemId: item.id,
            newAction: newAction
          });
          if (!result?.success) throw new Error(result?.error || "Page unavailable");
        } catch (error) {
          if (preparation === target && item.currentAction === newAction) {
            item.currentAction = previousAction;
            select.value = previousAction;
            log(`Could not update element: ${error.message}`, "error");
          }
          return;
        }
        if (preparation !== target || item.currentAction !== newAction) return;
        saveDomainSettings();
        log(`Updated [${item.label}] -> ${select.selectedOptions[0].text}`);
      });

      let highlightTimer = null;
      let isLocateActive = false;

      function setHighlight(active) {
        if (!isPrepared || !target || preparation !== target) return;
        sendToPreparedPage(target, {
          action: "HIGHLIGHT_ELEMENT",
          elemId: item.id,
          highlight: active
        }).catch(() => {});
        if (active) {
          row.classList.add("highlighted");
          locateBtn.classList.add("locate-btn-active");
        } else {
          row.classList.remove("highlighted");
          locateBtn.classList.remove("locate-btn-active");
        }
      }

      // ONLY highlight when clicking the eye icon (locateBtn)! Hover does NOT trigger.
      locateBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (highlightTimer) {
          clearTimeout(highlightTimer);
          highlightTimer = null;
        }

        isLocateActive = !isLocateActive;
        setHighlight(isLocateActive);

        if (isLocateActive) {
          log(`Highlighting [${item.label}] on page...`, "info");
          highlightTimer = setTimeout(() => {
            isLocateActive = false;
            setHighlight(false);
            highlightTimer = null;
          }, 4500);
        } else {
          log(`Spotlight turned off for [${item.label}].`, "info");
        }
      });

      rightControls.appendChild(locateBtn);
      rightControls.appendChild(select);

      row.appendChild(info);
      row.appendChild(rightControls);
      elementsList.appendChild(row);
    });
  }

  // Progress listener
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (!message || !preparation?.documentId || sender.id !== chrome.runtime.id ||
        sender.tab?.id !== preparation.tabId || sender.frameId !== 0 ||
        sender.documentId !== preparation.documentId || message.preparationId !== preparation.id) return;
    if (message.action === "PREPARE_PROGRESS") {
      if (!isPreparing || typeof message.message !== "string") return;
      if (message.status === "error") {
        log(message.message, "error");
        resetPageControls();
        return;
      }
      const type = message.status === "ready" ? "success" : "info";
      log(message.message, type);

      if (Array.isArray(message.elements)) {
        renderElementsList(message.elements.filter((item) =>
          typeof item?.id === "string" && typeof item.label === "string" &&
          typeof item.selector === "string" && typeof item.type === "string" &&
          ["pin-top", "make-static", "hide", "leave"].includes(item.currentAction)));
      }

      if (message.status === "ready") {
        setPagePrepared();
        preparedTabs.set(preparation.tabId, { target: preparation, elements: detectedElements });
      }
    }

    if (message.action === "ELEMENT_PICKED_SUCCESS" && isPrepared && isPickerActive &&
        typeof message.item?.id === "string" && typeof message.item.selector === "string" &&
        message.item.type === "user-picked" && typeof message.item.label === "string") {
      log(`Element hidden: ${message.item.selector}`, "success");
      detectedElements.push(message.item);
      renderElementsList(detectedElements);
      resetPickerButton();
    }

    if (message.action === "PICKER_CANCELLED" && isPickerActive) {
      log("Element picker cancelled.", "info");
      resetPickerButton();
    }
  });

  function resetPickerButton() {
    isPickerActive = false;
    pickElementBtn.classList.remove("btn-active-picker");
    pickElementBtn.innerHTML = `<span>🎯</span> Pick Element to Hide`;
  }

  // Prepare Page Click
  prepareBtn?.addEventListener("click", async () => {
    if (!currentTab || isPreparing || (captureJob && captureJob.target === preparation)) return;
    const target = { tabId: currentTab.id, windowId: currentTab.windowId, url: currentTab.url, id: crypto.randomUUID() };
    preparedTabs.delete(target.tabId);
    if (isPickerActive && preparation?.documentId) {
      sendToPreparedPage(preparation, { action: "CANCEL_PICKER" }).catch(() => {});
    }
    resetPageControls();
    preparation = target;
    try {
      isPreparing = true;
      prepareBtn.disabled = true;
      prepareBtn.innerHTML = `<span class="spinner">⏳</span><span>Preparing Page...</span>`;
      log(`Starting page preparation at ${currentWidth}px width...`, "info");

      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId },
        files: ["scripts/prepare.js"]
      });
      if (preparation !== target) return;
      if (!injection?.documentId) throw new Error("Could not identify the page document.");
      target.documentId = injection.documentId;

      const [start] = await chrome.scripting.executeScript({
        target: { tabId: target.tabId, documentIds: [target.documentId] },
        func: (preparationId, expectedUrl) => {
          if (location.href !== expectedUrl || typeof window.__CLEANSHOT_triggerPrepare !== "function") return false;
          window.__CLEANSHOT_triggerPrepare(preparationId);
          return true;
        },
        args: [target.id, target.url]
      });
      if (preparation === target && !start?.result) throw new Error("Could not trigger preparation. Please try again.");
    } catch (error) {
      if (preparation !== target) return;
      log(`Error starting page preparation: ${error.message}`, "error");
      resetPageControls();
    }
  });

  // Pick Element Button Click
  pickElementBtn?.addEventListener("click", async () => {
    const target = preparation;
    if (!target || !isPrepared) return;
    const starting = !isPickerActive;
    if (starting) {
      isPickerActive = true;
      pickElementBtn.classList.add("btn-active-picker");
      pickElementBtn.innerHTML = `<span>🎯</span> Click Element on Page (Esc)`;
      log("Pick Mode: Click any popup, banner, or icon on the page to hide it. Press Esc to cancel.", "warn");
    } else {
      resetPickerButton();
    }
    try {
      const response = await sendToPreparedPage(target, { action: starting ? "START_PICKER" : "CANCEL_PICKER" });
      if (!response?.success) throw new Error("Page unavailable");
    } catch (error) {
      if (preparation !== target) return;
      resetPickerButton();
      log(`Element picker unavailable: ${error.message}`, "error");
    }
  });

  // Reset / Restore Page Click
  restorePageBtn?.addEventListener("click", async () => {
    const target = preparation;
    if (!target || !isPrepared || restorePageBtn.disabled || captureJob?.target === target) return;
    restorePageBtn.disabled = true;
    preparedTabs.delete(target.tabId);
    try {
      const response = await sendToPreparedPage(target, { action: "RESTORE_PAGE" })
        .catch(async () => {
          if (preparation !== target) return;
          log("Reloading tab...", "warn");
          await chrome.scripting.executeScript({
            target: { tabId: target.tabId, documentIds: [target.documentId] },
            func: () => location.reload()
          });
          return { success: true, reloaded: true };
        });
      if (preparation !== target) return;
      if (!response?.success) throw new Error("Page unavailable");
      if (!response.reloaded) log("Page restored to original state.", "info");
    } catch (error) {
      if (preparation === target) log(`Could not restore page: ${error.message}`, "error");
    } finally {
      if (preparation === target) resetPageControls();
    }
  });

  // Helper to load image from Base64
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(new Error("Image decode failed: " + e));
      img.src = src;
    });
  }

  // Phase 4: High Quality Stepped Downscaling helper
  function scaleCanvas(sourceCanvas, targetWidth, targetHeight) {
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Stepped downscaling if reduction is > 50%
    let curW = sourceCanvas.width;
    let curH = sourceCanvas.height;
    let curCanvas = sourceCanvas;

    while (curW * 0.5 > targetWidth && curH * 0.5 > targetHeight) {
      curW = Math.floor(curW * 0.5);
      curH = Math.floor(curH * 0.5);
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = curW;
      tempCanvas.height = curH;
      const tempCtx = tempCanvas.getContext("2d");
      tempCtx.imageSmoothingEnabled = true;
      tempCtx.imageSmoothingQuality = "high";
      tempCtx.drawImage(curCanvas, 0, 0, curW, curH);
      curCanvas = tempCanvas;
    }

    ctx.drawImage(curCanvas, 0, 0, targetWidth, targetHeight);
    return canvas;
  }

  // Phase 4: Capture Screenshot Action
  captureBtn?.addEventListener("click", async () => {
    const target = preparation;
    if (!target || !isPrepared || restorePageBtn.disabled || captureJob?.target === target) return;
    const job = { target, width: currentWidth };
    captureJob = job;
    try {
      captureBtn.disabled = true;
      captureBtn.innerHTML = `<span class="spinner">⚡</span><span>Capturing Page via CDP...</span>`;
      log(`Connecting Chrome Debugger to ${activeDomain} at ${job.width}px...`, "info");

      const prepared = await sendToPreparedPage(target, { action: "CHECK_PREPARED" });
      if (preparation !== target) return;
      if (!prepared?.success) {
        log("Prepare the current page again before capturing.", "error");
        preparedTabs.delete(target.tabId);
        resetPageControls();
        return;
      }
      const response = await chrome.runtime.sendMessage({
        action: "EXECUTE_CDP_CAPTURE",
        tabId: target.tabId,
        windowId: target.windowId,
        documentId: target.documentId,
        url: target.url,
        width: job.width,
        allowTopCrop: exportPreset.value === "top-sharp"
      });
      if (preparation !== target) return;
      if (!response?.success) throw new Error(response?.error || "No capture returned.");
      if (response.width !== job.width || !Number.isSafeInteger(response.height) ||
          response.height < 1 || !Number.isSafeInteger(response.capturedHeight) ||
          response.capturedHeight < 1 || response.capturedHeight > response.height ||
          !Array.isArray(response.chunks) || !response.chunks.length) {
        throw new Error("Invalid screenshot dimensions or image data.");
      }
      const preset = exportPreset.value;
      const cropHeight = Math.min(response.height, Math.round((job.width / 800) * 2560));
      const requiredHeight = preset === "top-sharp" ? cropHeight : response.height;
      if (response.capturedHeight < requiredHeight) {
        throw new Error("This capture does not cover the selected preset. Capture again with the desired preset.");
      }
      log(`Raw capture received: ${response.width} × ${response.height} px across ${response.chunks.length} slice(s). Processing presets...`, "info");
      const masterCanvas = document.createElement("canvas");
      masterCanvas.width = response.width;
      masterCanvas.height = response.capturedHeight;
      const masterCtx = masterCanvas.getContext("2d");
      if (!masterCtx) throw new Error("Could not allocate the screenshot canvas.");
      masterCtx.imageSmoothingEnabled = true;
      masterCtx.imageSmoothingQuality = "high";

      let nextY = 0;
      for (const chunk of response.chunks) {
        if (!chunk || chunk.y !== nextY || !Number.isInteger(chunk.height) || chunk.height < 1 ||
            typeof chunk.data !== "string" || !chunk.data) throw new Error("Invalid screenshot slice.");
        nextY += chunk.height;
        const chunkImg = await loadImage("data:image/png;base64," + chunk.data);
        if (preparation !== target) return;
        if (chunkImg.naturalWidth !== job.width || chunkImg.naturalHeight !== chunk.height) {
          throw new Error("Screenshot slice dimensions did not match the capture.");
        }
        masterCtx.drawImage(chunkImg, 0, Math.round(chunk.y));
      }
      if (nextY !== response.capturedHeight) throw new Error("The screenshot is missing part of the page.");

      // 3. Apply Export Preset (Spec §6)
      const format = exportFormat.value;
      const mimeType = format === "png" ? "image/png" : format === "webp" ? "image/webp" : "image/jpeg";
      const quality = format === "png" ? undefined : parseInt(qualitySlider.value, 10) / 100;

      let finalCanvas = null;
      let outputLabel = "";

      if (preset === "top-sharp") {
        // Spec §6: Crop top width * (2560 * width / 800) px (about 4608px at 1440) and scale to 800 x 2560
        const cropCanvas = document.createElement("canvas");
        cropCanvas.width = job.width;
        cropCanvas.height = cropHeight;
        const cropCtx = cropCanvas.getContext("2d");
        cropCtx.drawImage(masterCanvas, 0, 0, job.width, cropHeight, 0, 0, job.width, cropHeight);

        finalCanvas = scaleCanvas(cropCanvas, 800, 2560);
        outputLabel = `800 × 2560 px (WP Card)`;
      } else if (preset === "fit-2560") {
        // Scale whole page to 2560px tall
        const targetW = Math.round((job.width * 2560) / masterCanvas.height);
        finalCanvas = scaleCanvas(masterCanvas, targetW, 2560);
        outputLabel = `${targetW} × 2560 px (Fit)`;
      } else {
        // Original Full Size
        finalCanvas = masterCanvas;
        outputLabel = `${finalCanvas.width} × ${finalCanvas.height} px (Full)`;
      }

      const blob = await new Promise((resolve) => finalCanvas.toBlob(resolve, mimeType, quality));
      if (preparation !== target) return;
      if (!blob?.size || blob.type !== mimeType) throw new Error("Could not export the requested image format.");

      const previewUrl = URL.createObjectURL(blob);
      if (capturedDataUrl) URL.revokeObjectURL(capturedDataUrl);
      capturedBlob = blob;
      capturedDataUrl = previewUrl;
      const sizeKb = Math.round(blob.size / 1024);
      outputMetaBadge.textContent = `${outputLabel} • ${sizeKb} KB`;
      previewImg.src = capturedDataUrl;
      previewSection.classList.remove("hidden");
      previewSection.scrollIntoView({ behavior: "smooth" });
      log(`Capture ready! Output: ${outputLabel} (${sizeKb} KB). Click Download.`, "success");
    } catch (error) {
      if (preparation === target) log(`Capture failed: ${error.message}`, "error");
    } finally {
      if (captureJob === job) captureJob = null;
      if (preparation === target) resetCaptureButton();
    }
  });

  function resetCaptureButton() {
    captureBtn.disabled = !isPrepared || Boolean(captureJob && captureJob.target === preparation);
    captureBtn.innerHTML = `<span class="btn-icon">📷</span><span class="btn-text">Capture Screenshot</span>`;
  }

  // Download Button Click
  downloadBtn?.addEventListener("click", () => {
    if (!capturedDataUrl) {
      log("No captured image ready for download.", "error");
      return;
    }

    const filename = filenameInput.value.trim() || `cleanshot-${activeDomain}-capture.jpg`;
    chrome.downloads.download(
      {
        url: capturedDataUrl,
        filename: filename,
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          log(`Download error: ${chrome.runtime.lastError.message}`, "error");
        } else {
          log(`Downloaded: ${filename} (ID: ${downloadId})`, "success");
        }
      }
    );
  });

  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    if (observedTab && observedTab.windowId !== windowId) return;
    if (currentTab && currentTab.id !== tabId) clearCurrentTab();
    refreshActiveTab();
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === "loading" || changeInfo.url) preparedTabs.delete(tabId);
    if (tabId !== observedTab?.id) return;
    if (tabId === currentTab?.id && (changeInfo.status === "loading" || changeInfo.url)) clearCurrentTab();
    if (changeInfo.status === "complete" || changeInfo.url) refreshActiveTab();
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    preparedTabs.delete(tabId);
    if (observedTab?.id !== tabId) return;
    clearCurrentTab();
    refreshActiveTab();
  });
  await refreshActiveTab();
});
