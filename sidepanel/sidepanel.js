// CleanShot Full Page - Side Panel Controller (Complete with Phase 3 & Phase 4 CDP Capture)

document.addEventListener("DOMContentLoaded", async () => {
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

  // Save domain actions to chrome.storage.local
  async function saveDomainSettings() {
    if (!activeDomain) return;
    try {
      const storageKey = `cleanshot_rules_${activeDomain}`;
      const savedData = {
        width: currentWidth,
        preset: exportPreset.value,
        format: exportFormat.value,
        quality: qualitySlider.value,
        elements: detectedElements.map((e) => ({ selector: e.selector, action: e.currentAction }))
      };
      await chrome.storage.local.set({ [storageKey]: savedData });
      log(`Saved preferences for ${activeDomain} to memory.`);
    } catch (e) {
      console.warn("Could not save domain settings:", e);
    }
  }

  // Load domain actions from chrome.storage.local
  async function loadDomainSettings() {
    if (!activeDomain) return;
    try {
      const storageKey = `cleanshot_rules_${activeDomain}`;
      const res = await chrome.storage.local.get([storageKey]);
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
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.url) {
        activeDomainEl.textContent = "No active page found";
        tabStatusBadge.textContent = "Offline";
        tabStatusBadge.className = "status-indicator";
        log("No active tab accessible.", "warn");
        return;
      }

      currentTab = tab;
      try {
        const urlObj = new URL(tab.url);
        if (urlObj.protocol.startsWith("http")) {
          activeDomain = urlObj.hostname.replace(/^www\./, "");
          activeDomainEl.textContent = activeDomain;
          tabStatusBadge.textContent = "Ready";
          tabStatusBadge.className = "status-indicator status-online";
          updateFilenamePattern();
          await loadDomainSettings();
          log(`Connected to target: ${activeDomain}`);
        } else {
          activeDomain = urlObj.protocol;
          activeDomainEl.textContent = tab.url;
          tabStatusBadge.textContent = "Restricted URL";
          tabStatusBadge.className = "status-indicator";
          // Disable UI actions for internal pages
          prepareBtn.disabled = true;
          prepareBtn.title = "Prepare unavailable on internal pages";
          log("Note: Browser internal pages (chrome://) cannot be captured.", "warn");
        }
      } catch (e) {
        activeDomainEl.textContent = tab.title || "Web Page";
      }
    } catch (err) {
      log("Error obtaining tab: " + err.message, "error");
    }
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

      label.innerHTML = `<span style="font-size:12px; margin-right:4px;">${icon}</span><span>${item.label}</span>`;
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

      select.addEventListener("change", (e) => {
        const newAction = e.target.value;
        item.currentAction = newAction;
        if (currentTab && currentTab.id) {
          chrome.tabs.sendMessage(currentTab.id, {
            action: "UPDATE_ELEMENT_ACTION",
            elemId: item.id,
            newAction: newAction
          }, () => {
            if (chrome.runtime.lastError) {}
          });
        }
        saveDomainSettings();
        log(`Updated [${item.label}] -> ${select.options[select.selectedIndex].text}`);
      });

      let highlightTimer = null;
      let isLocateActive = false;

      function setHighlight(active) {
        if (!currentTab || !currentTab.id) return;
        chrome.tabs.sendMessage(currentTab.id, {
          action: "HIGHLIGHT_ELEMENT",
          elemId: item.id,
          highlight: active
        }, () => {
          if (chrome.runtime.lastError) {}
        });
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
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === "PREPARE_PROGRESS") {
      const type = message.status === "ready" ? "success" : "info";
      log(message.message, type);

      if (message.elements) {
        renderElementsList(message.elements);
      }

      if (message.status === "ready") {
        isPreparing = false;
        isPrepared = true;

        prepareBtn.disabled = false;
        prepareBtn.innerHTML = `<span>⚡</span><span>Page Prepared ✓</span>`;
        prepareBtn.classList.remove("btn-primary");
        prepareBtn.classList.add("btn-secondary");

        captureBtn.disabled = false;
        restorePageBtn.disabled = false;
        pickElementBtn.disabled = false;
      }
    }

    if (message.action === "ELEMENT_PICKED_SUCCESS") {
      log(`Element hidden: ${message.item.selector}`, "success");
      detectedElements.push(message.item);
      renderElementsList(detectedElements);
      resetPickerButton();
    }

    if (message.action === "PICKER_CANCELLED") {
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
    if (!currentTab || !currentTab.id) {
      log("No active tab accessible.", "error");
      return;
    }

    if (currentTab.url.startsWith("chrome://") || currentTab.url.startsWith("chrome-extension://")) {
      log("Cannot prepare browser internal pages. Please navigate to a real website.", "warn");
      return;
    }

    try {
      isPreparing = true;
      prepareBtn.disabled = true;
      prepareBtn.innerHTML = `<span class="spinner">⏳</span><span>Preparing Page...</span>`;
      log(`Starting page preparation at ${currentWidth}px width...`, "info");

      // Step 1: Inject the content script (safe to re-inject — script guards with __CLEANSHOT_PREPARED__)
      try {
        await chrome.scripting.executeScript({
          target: { tabId: currentTab.id },
          files: ["scripts/prepare.js"]
        });
      } catch (injectErr) {
        log(`Script injection note: ${injectErr.message}`, "info");
      }

      // Step 2: Directly invoke the preparation function via executeScript
      // This bypasses the unreliable sendMessage → content-script connection
      const results = await chrome.scripting.executeScript({
        target: { tabId: currentTab.id },
        func: (width) => {
          if (typeof window.__CLEANSHOT_triggerPrepare === "function") {
            window.__CLEANSHOT_triggerPrepare(width);
            return { triggered: true };
          }
          return { triggered: false };
        },
        args: [currentWidth]
      });

      if (!results || !results[0] || !results[0].result || !results[0].result.triggered) {
        log("Could not trigger preparation — script may not have loaded. Please try again.", "error");
        prepareBtn.disabled = false;
        prepareBtn.innerHTML = `<span>⚡</span><span>Prepare Page</span>`;
        isPreparing = false;
      }
      // If triggered = true, progress comes in via PREPARE_PROGRESS onMessage listener above

    } catch (err) {
      log(`Error starting page preparation: ${err.message}`, "error");
      prepareBtn.disabled = false;
      prepareBtn.innerHTML = `<span>⚡</span><span>Prepare Page</span>`;
      isPreparing = false;
    }
  });

  // Pick Element Button Click
  pickElementBtn?.addEventListener("click", async () => {
    if (!currentTab || !currentTab.id) return;

    if (isPickerActive) {
      resetPickerButton();
      chrome.tabs.sendMessage(currentTab.id, { action: "CANCEL_PICKER" }, () => {
        if (chrome.runtime.lastError) {}
      });
      return;
    }

    isPickerActive = true;
    pickElementBtn.classList.add("btn-active-picker");
    pickElementBtn.innerHTML = `<span>🎯</span> Click Element on Page (Esc)`;
    log("Pick Mode: Click any popup, banner, or icon on the page to hide it. Press Esc to cancel.", "warn");

    chrome.tabs.sendMessage(currentTab.id, { action: "START_PICKER" }, () => {
      if (chrome.runtime.lastError) {}
    });
  });

  // Reset / Restore Page Click
  restorePageBtn?.addEventListener("click", async () => {
    if (!currentTab || !currentTab.id) return;
    try {
      chrome.tabs.sendMessage(currentTab.id, { action: "RESTORE_PAGE" }, (res) => {
        if (chrome.runtime.lastError) {
          log("Reloading tab...", "warn");
          chrome.tabs.reload(currentTab.id);
        } else {
          log("Page restored to original state.", "info");
        }
        prepareBtn.disabled = false;
        prepareBtn.innerHTML = `<span>⚡</span><span>Prepare Page</span>`;
        prepareBtn.classList.remove("btn-secondary");
        prepareBtn.classList.add("btn-primary");
        captureBtn.disabled = true;
        restorePageBtn.disabled = true;
        pickElementBtn.disabled = true;
        isPrepared = false;
        renderElementsList([]);
        resetPickerButton();
      });
    } catch (e) {
      chrome.tabs.reload(currentTab.id);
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
    if (!currentTab || !currentTab.id) {
      log("No active tab accessible.", "error");
      return;
    }

    try {
      captureBtn.disabled = true;
      captureBtn.innerHTML = `<span class="spinner">⚡</span><span>Capturing Page via CDP...</span>`;
      log(`Connecting Chrome Debugger to ${activeDomain} at ${currentWidth}px...`, "info");

      // Ensure anti-sticky and layout rules are active on the tab before capture
      await chrome.scripting.executeScript({
        target: { tabId: currentTab.id },
        files: ["scripts/prepare.js"]
      });

      // 1. Send capture command to background worker
      chrome.runtime.sendMessage(
        {
          action: "EXECUTE_CDP_CAPTURE",
          tabId: currentTab.id,
          width: currentWidth
        },
        async (response) => {
          if (chrome.runtime.lastError) {
            log(`CDP Capture Error: ${chrome.runtime.lastError.message}`, "error");
            resetCaptureButton();
            return;
          }

          if (!response || !response.success) {
            log(`CDP Capture Failed: ${response ? response.error : "Unknown error"}`, "error");
            resetCaptureButton();
            return;
          }

          log(`Raw capture received: ${response.width} × ${response.height} px across ${response.chunks.length} slice(s). Processing presets...`, "info");

          // 2. Stitch chunks onto Master Canvas with 32,000px Browser GPU Safety Cap
          const safeHeight = Math.min(response.height, 32000);
          const masterCanvas = document.createElement("canvas");
          masterCanvas.width = response.width;
          masterCanvas.height = safeHeight;
          const masterCtx = masterCanvas.getContext("2d");
          masterCtx.imageSmoothingEnabled = true;
          masterCtx.imageSmoothingQuality = "high";

          for (const chunk of response.chunks) {
            if (chunk.y < safeHeight) {
              const chunkImg = await loadImage("data:image/png;base64," + chunk.data);
              masterCtx.drawImage(chunkImg, 0, Math.round(chunk.y));
            }
          }

          // 3. Apply Export Preset (Spec §6)
          const preset = exportPreset.value;
          const format = exportFormat.value;
          const mimeType = format === "png" ? "image/png" : format === "webp" ? "image/webp" : "image/jpeg";
          const quality = format === "png" ? undefined : parseInt(qualitySlider.value, 10) / 100;

          let finalCanvas = null;
          let outputLabel = "";

          if (preset === "top-sharp") {
            // Spec §6: Crop top width * (2560 * width / 800) px (about 4608px at 1440) and scale to 800 x 2560
            const cropHeight = Math.min(masterCanvas.height, Math.round((currentWidth / 800) * 2560));
            const cropCanvas = document.createElement("canvas");
            cropCanvas.width = currentWidth;
            cropCanvas.height = cropHeight;
            const cropCtx = cropCanvas.getContext("2d");
            cropCtx.drawImage(masterCanvas, 0, 0, currentWidth, cropHeight, 0, 0, currentWidth, cropHeight);

            finalCanvas = scaleCanvas(cropCanvas, 800, 2560);
            outputLabel = `800 × 2560 px (WP Card)`;
          } else if (preset === "fit-2560") {
            // Scale whole page to 2560px tall
            const targetW = Math.round((currentWidth * 2560) / masterCanvas.height);
            finalCanvas = scaleCanvas(masterCanvas, targetW, 2560);
            outputLabel = `${targetW} × 2560 px (Fit)`;
          } else {
            // Original Full Size
            finalCanvas = masterCanvas;
            outputLabel = `${finalCanvas.width} × ${finalCanvas.height} px (Full)`;
          }

          // 4. Convert to Blob & Data URL for download & preview
          finalCanvas.toBlob(
            (blob) => {
              capturedBlob = blob;
              capturedDataUrl = URL.createObjectURL(blob);

              const sizeKb = Math.round(blob.size / 1024);
              outputMetaBadge.textContent = `${outputLabel} • ${sizeKb} KB`;

              previewImg.src = capturedDataUrl;
              previewSection.classList.remove("hidden");
              previewSection.scrollIntoView({ behavior: "smooth" });

              log(`Capture ready! Output: ${outputLabel} (${sizeKb} KB). Click Download.`, "success");
              resetCaptureButton();
            },
            mimeType,
            quality
          );
        }
      );
    } catch (err) {
      log(`Capture exception: ${err.message}`, "error");
      resetCaptureButton();
    }
  });

  function resetCaptureButton() {
    captureBtn.disabled = false;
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

  // Initial load
  await refreshActiveTab();

  chrome.tabs.onActivated.addListener(() => {
    refreshActiveTab();
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === "complete" && currentTab && tabId === currentTab.id) {
      refreshActiveTab();
    }
  });
});
