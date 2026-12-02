// CleanShot Full Page - Background Service Worker (Full-Height Detection & Clean Capture)

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("Error setting side panel behavior:", error));

chrome.runtime.onInstalled.addListener(() => {
  console.log("CleanShot Full Page Extension installed.");
});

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
async function capturePageViaCDP(tabId, width) {
  const target = { tabId };

  try {
    // 1. Attach debugger
    await new Promise((resolve, reject) => {
      chrome.debugger.attach(target, "1.3", () => {
        if (chrome.runtime.lastError) {
          chrome.debugger.detach(target, () => {
            if (chrome.runtime.lastError) {}
            chrome.debugger.attach(target, "1.3", () => {
              if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
              else resolve();
            });
          });
        } else {
          resolve();
        }
      });
    });

    // 2. Enable Page & Runtime domains
    await sendDebuggerCommand(target, "Page.enable");
    await sendDebuggerCommand(target, "Runtime.enable");

    // 3. Set Device Metrics Override: width x 900px
    const viewportH = 900;
    await sendDebuggerCommand(target, "Emulation.setDeviceMetricsOverride", {
      width: width,
      height: viewportH,
      deviceScaleFactor: 1,
      mobile: false
    });

    await new Promise((r) => setTimeout(r, 300));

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

    // 5. Slice-and-Scroll Capture to capture every single section down to the footer
    const sliceHeight = 1000;
    const chunks = [];
    let currentY = 0;

    while (currentY < fullHeight) {
      const sliceH = Math.min(sliceHeight, fullHeight - currentY);

      // Scroll window to this slice so YouTube, iframes, and lazy sections are in viewport
      await sendDebuggerCommand(target, "Runtime.evaluate", {
        expression: `window.scrollTo({ top: ${currentY}, behavior: 'instant' });`
      });

      // Pause briefly for compositor paint
      await new Promise((r) => setTimeout(r, 160));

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

      chunks.push({ data: screenshot.data, y: currentY, height: sliceH });
      currentY += sliceH;
    }

    // 6. Scroll back to top after capture
    await sendDebuggerCommand(target, "Runtime.evaluate", {
      expression: `window.scrollTo({ top: 0, behavior: 'instant' });`
    });

    // 7. Reset & Detach Debugger
    try {
      await sendDebuggerCommand(target, "Emulation.clearDeviceMetricsOverride");
    } catch (e) {}
    chrome.debugger.detach(target, () => {
      if (chrome.runtime.lastError) {}
    });

    return {
      success: true,
      width: fullWidth,
      height: fullHeight,
      chunks: chunks
    };
  } catch (err) {
    chrome.debugger.detach(target, () => {
      if (chrome.runtime.lastError) {}
    });
    throw err;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "PING") {
    sendResponse({ status: "OK", timestamp: Date.now() });
    return true;
  }

  if (message.action === "EXECUTE_CDP_CAPTURE") {
    capturePageViaCDP(message.tabId, message.width)
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});
