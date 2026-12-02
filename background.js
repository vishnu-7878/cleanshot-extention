// CleanShot Full Page - Background Service Worker (Full-Height Detection & Clean Capture)

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("Error setting side panel behavior:", error));

chrome.runtime.onInstalled.addListener(() => {
  console.log("CleanShot Full Page Extension installed.");
});

const trustedStorage = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
  .then(() => true)
  .catch((error) => {
    console.error("Could not restrict local preferences:", error);
    return false;
  });
// Change this key when a data-practice change requires renewed consent.
const privacyConsentKey = "cleanshot_privacy_consent_v1";

async function readPrivacyConsent() {
  if (!await trustedStorage) throw new Error("Secure local storage is unavailable.");
  const stored = await chrome.storage.local.get(privacyConsentKey);
  return stored[privacyConsentKey] === true;
}

function sendDebuggerCommand(target, method, params = {}) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand(target, method, params, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(result);
      }
    });
  });
}

// Full Page CDP Capture Pipeline with True DOM Height & Viewport Synchronized Rendering
const capturingTabs = new Set();

async function verifyCaptureTarget({ tabId, windowId, documentId, url }) {
  const [activeTab] = await chrome.tabs.query({ active: true, windowId });
  if (activeTab?.id !== tabId || activeTab.url !== url || activeTab.status === "loading") {
    throw new Error("The selected page changed. Prepare it again before capturing.");
  }
  const [result] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    func: (expectedUrl) => location.href === expectedUrl,
    args: [url]
  });
  if (result?.frameId !== 0 || result.documentId !== documentId || result.result !== true) {
    throw new Error("The prepared document is no longer active.");
  }
}

async function capturePageViaCDP(request) {
  if (!await readPrivacyConsent()) throw new Error("Agree to the privacy disclosure before capturing.");
  const { tabId, width } = request;
  const target = { tabId };
  if (capturingTabs.has(tabId)) throw new Error("A capture is already in progress for this tab.");
  capturingTabs.add(tabId);
  let attached = false;
  let metricsOverridden = false;
  try {
    await verifyCaptureTarget(request);
    await chrome.debugger.attach(target, "1.3");
    attached = true;

    // 2. Enable Page & Runtime domains
    await sendDebuggerCommand(target, "Page.enable");
    await sendDebuggerCommand(target, "Runtime.enable");
    const { frameTree } = await sendDebuggerCommand(target, "Page.getFrameTree");
    const loaderId = frameTree.frame.loaderId;
    await verifyCaptureTarget(request);
    async function verifyLoader() {
      const { frameTree: current } = await sendDebuggerCommand(target, "Page.getFrameTree");
      if (current.frame.loaderId !== loaderId) throw new Error("The page navigated during capture.");
    }

    // 3. Set Device Metrics Override: width x 900px
    const viewportH = 900;
    await sendDebuggerCommand(target, "Emulation.setDeviceMetricsOverride", {
      width: width,
      height: viewportH,
      deviceScaleFactor: 1,
      mobile: false
    });
    metricsOverridden = true;

    await new Promise((r) => setTimeout(r, 300));
    await verifyLoader();

    // 4. Measure TRUE DOM Height (ensures Footer and lower sections are never cut off)
    const domHeightResult = await sendDebuggerCommand(target, "Runtime.evaluate", {
      expression: `Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        document.documentElement.offsetHeight,
        document.body.offsetHeight,
        document.documentElement.clientHeight
      )`
    });
    const domHeight = domHeightResult?.result?.value || 0;

    const layoutMetrics = await sendDebuggerCommand(target, "Page.getLayoutMetrics");
    const contentSize = layoutMetrics.cssContentSize || layoutMetrics.contentSize;
    const metricHeight = Math.ceil(contentSize.height || 0);

    // Take the maximum of DOM height and layout metrics height
    const fullHeight = Math.max(domHeight, metricHeight);
    const fullWidth = width;
    if (!Number.isSafeInteger(fullHeight) || fullHeight < 1) throw new Error("The page has no valid capture height.");
    const maxCaptureHeight = 32000;
    if (fullHeight > maxCaptureHeight && !request.allowTopCrop) {
      throw new Error(`This page is ${fullHeight}px tall. A complete screenshot exceeds the ${maxCaptureHeight}px limit. Choose Top Part to capture just the top of the page.`);
    }
    const capturedHeight = Math.min(fullHeight, maxCaptureHeight);

    // 5. Slice-and-Scroll Capture to capture every single section down to the footer
    const sliceHeight = 1000;
    const chunks = [];
    let currentY = 0;

    while (currentY < capturedHeight) {
      await verifyLoader();
      const sliceH = Math.min(sliceHeight, capturedHeight - currentY);

      // Scroll window to this slice so YouTube, iframes, and lazy sections are in viewport
      await sendDebuggerCommand(target, "Runtime.evaluate", {
        expression: `window.scrollTo({ top: ${currentY}, behavior: 'instant' });`
      });

      // Pause briefly for compositor paint
      await new Promise((r) => setTimeout(r, 160));
      await verifyLoader();

      const screenshot = await sendDebuggerCommand(target, "Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: true,
        fromSurface: true,
        clip: {
          x: 0,
          y: currentY,
          width: fullWidth,
          height: sliceH,
          scale: 1
        }
      });

      if (!screenshot?.data) throw new Error("Chrome did not return a screenshot slice.");
      chunks.push({ data: screenshot.data, y: currentY, height: sliceH });
      currentY += sliceH;
    }

    // 6. Scroll back to top after capture
    await verifyLoader();
    await verifyCaptureTarget(request);
    await sendDebuggerCommand(target, "Runtime.evaluate", {
      expression: `window.scrollTo({ top: 0, behavior: 'instant' });`
    });

    return {
      success: true,
      width: fullWidth,
      height: fullHeight,
      capturedHeight,
      chunks: chunks
    };
  } finally {
    if (attached) {
      if (metricsOverridden) await sendDebuggerCommand(target, "Emulation.clearDeviceMetricsOverride").catch(() => {});
      await chrome.debugger.detach(target).catch(() => {});
    }
    capturingTabs.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || sender.id !== chrome.runtime.id || sender.tab ||
      sender.url !== chrome.runtime.getURL("sidepanel/sidepanel.html")) return;
  if (message.action === "GET_PRIVACY_CONSENT" || message.action === "AGREE_PRIVACY_CONSENT") {
    const consent = message.action === "GET_PRIVACY_CONSENT"
      ? readPrivacyConsent()
      : trustedStorage.then(async (available) => {
        if (!available) throw new Error("Secure local storage is unavailable.");
        await chrome.storage.local.set({ [privacyConsentKey]: true });
        return true;
      });
    consent.then((agreed) => sendResponse({ agreed })).catch(() => sendResponse({ agreed: false }));
    return true;
  }
  if (message.action === "PING") {
    sendResponse({ status: "OK", timestamp: Date.now() });
    return true;
  }

  if (message.action === "EXECUTE_CDP_CAPTURE") {
    if (!Number.isInteger(message.tabId) || message.tabId < 0 ||
        !Number.isInteger(message.windowId) || message.windowId < 0 ||
        typeof message.documentId !== "string" || !message.documentId ||
        typeof message.url !== "string" || !/^https?:\/\//i.test(message.url) ||
        typeof message.allowTopCrop !== "boolean" ||
        !Number.isInteger(message.width) || message.width < 320 || message.width > 3840) {
      sendResponse({ success: false, error: "Invalid capture target or width." });
      return;
    }
    capturePageViaCDP(message)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});
