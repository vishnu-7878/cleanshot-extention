// CleanShot Full Page - Page Preparation & Layout Optimizer (Content Script)

(function () {
  if (window.__CLEANSHOT_PREPARED__) return;
  window.__CLEANSHOT_PREPARED__ = true;

  const state = {
    scrollPosition: { x: window.scrollX, y: window.scrollY },
    modifiedElements: [],
    injectedStyles: null,
    detectedElements: [],
    originalPageState: new WeakMap(),
    preparationId: null,
    preparing: false,
    prepared: false,
    pickedCount: 0,
    isPickerActive: false,
    hoveredPickerEl: null
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function rememberPageChanges(el, properties, classes = [], attributes = []) {
    const styles = properties.map((name) => [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)]);
    const classStates = classes.map((name) => [name, el.classList.contains(name)]);
    const attributeStates = attributes.map((name) => [name, el.getAttribute(name)]);
    state.modifiedElements.push(() => {
      styles.forEach(([name, value, priority]) => restoreInlineProperty(el, name, value, priority));
      classStates.forEach(([name, present]) => el.classList.toggle(name, present));
      attributeStates.forEach(([name, value]) => {
        if (value === null) el.removeAttribute(name);
        else el.setAttribute(name, value);
      });
    });
  }

  function dispatchWheelEvent(deltaY) {
    const wheelEvt = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: deltaY,
      deltaMode: 0,
      clientX: window.innerWidth / 2,
      clientY: window.innerHeight / 2
    });
    window.dispatchEvent(wheelEvt);
    document.documentElement.dispatchEvent(wheelEvt);
    document.body.dispatchEvent(wheelEvt);
  }

  // 1. Lazy-Load Scrolling Pass (Triggers LiteSpeed, Elementor, and all lazy images)
  async function runLazyLoadPass(onProgress) {
    const step = 400;
    const delay = 180;
    const maxPasses = 40;
    let lastHeight = 0;
    let consecutiveSameHeightCount = 0;
    let pass = 0;

    onProgress({ status: "start_scroll", message: "Starting lazy-load scroll pass..." });

    try {
      if (window.lazyLoadInstance && typeof window.lazyLoadInstance.loadAll === "function") {
        window.lazyLoadInstance.loadAll();
      }
    } catch (e) {}

    while (pass < maxPasses) {
      pass++;
      const currentDocHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight
      );

      onProgress({
        status: "scrolling",
        message: `Pass ${pass}/${maxPasses}: Scrolling to bottom (${currentDocHeight}px total)...`,
        pass: pass,
        docHeight: currentDocHeight
      });

      let currentY = 0;
      while (currentY < currentDocHeight) {
        currentY += step;
        window.scrollTo({ top: currentY, behavior: "instant" });
        dispatchWheelEvent(step);
        await sleep(delay);
      }

      window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" });
      dispatchWheelEvent(step);

      onProgress({
        status: "bottom_wait",
        message: `Reached bottom. Waiting 1.5s for dynamic content & footer...`
      });
      await sleep(1500);

      const newDocHeight = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight
      );

      if (newDocHeight === lastHeight) {
        consecutiveSameHeightCount++;
        if (consecutiveSameHeightCount >= 2) {
          onProgress({
            status: "scroll_stable",
            message: `Page height stabilized at ${newDocHeight}px after ${pass} passes.`
          });
          break;
        }
      } else {
        consecutiveSameHeightCount = 0;
      }
      lastHeight = newDocHeight;
    }

    onProgress({ status: "scroll_top", message: "Returning to top of page..." });
    window.scrollTo({ top: 0, behavior: "instant" });
    dispatchWheelEvent(-1000);

    const hasVideo = !!document.querySelector("video, iframe[src*='youtube'], iframe[src*='vimeo']");
    const topWaitTime = hasVideo ? 5000 : 3000;

    onProgress({
      status: "wait_top",
      message: "Waiting for animations to settle...",
      duration: topWaitTime
    });

    await sleep(topWaitTime);
  }

  // 2. Clean-up & Reveal Animations (Eliminates Blank Gaps, Flickering, and Freezes Headlines)
  const floatingWidgetSelectors = [
    "#prc-sticky-icons", '[id*="sticky-icon"]', '[class*="sticky-icon"]', '[class*="floating-icon"]',
    ".joinchat", ".wa__popup_chat_box", ".whatsapp-chat-button", "#chaty-widget-0", '[class*="chaty-widget"]',
    '[class*="tawk-min-container"]', "#tidio-chat", ".crisp-client", ".intercom-lightweight-app"
  ];

  function runCleanUpPipeline(onProgress, protectedNotices) {
    onProgress({ status: "cleanup_start", message: "Freezing animated headlines & neutralizing sticky gaps..." });

    // A. Disable Elementor's sticky scroll listener in JS to stop flickering
    try {
      if (window.jQuery) {
        window.jQuery(window).off("scroll.elementorSticky resize.elementorSticky");
        window.jQuery(".elementor-sticky").each(function () {
          try {
            if (window.jQuery(this).data("elementorSticky")) {
              window.jQuery(this).elementorSticky("destroy");
            }
          } catch (e) {}
        });
      }
    } catch (e) {
      console.warn("Elementor sticky unbind warning:", e);
    }

    // B. Remove all Elementor sticky spacer divs to eliminate huge blank white holes
    document.querySelectorAll(".elementor-sticky__spacer").forEach((spacer) => {
      rememberPageChanges(spacer, ["display", "height", "min-height", "margin", "padding"]);
      spacer.style.setProperty("display", "none", "important");
      spacer.style.setProperty("height", "0px", "important");
      spacer.style.setProperty("min-height", "0px", "important");
      spacer.style.setProperty("margin", "0px", "important");
      spacer.style.setProperty("padding", "0px", "important");
    });

    // C. Force LiteSpeed lazy images to load
    document.querySelectorAll("[data-src], [data-lazy-src], [data-lazyloaded]").forEach((el) => {
      if ((el.tagName === "IMG" && (el.dataset.src || el.dataset.lazySrc)) ||
          (el.tagName === "IFRAME" && el.dataset.src)) rememberPageChanges(el, [], [], ["src"]);
      if (el.dataset.src && el.tagName === "IMG") el.src = el.dataset.src;
      if (el.dataset.lazySrc && el.tagName === "IMG") el.src = el.dataset.lazySrc;
      if (el.dataset.src && el.tagName === "IFRAME") el.src = el.dataset.src;
    });

    // D. Freeze Rotating / Typing Headlines (Spec §4 step 5 & Spec §9)
    // Replace Elementor Animated Headline with solid pure white text of the first word (e.g. "Freedom.")
    const animatedHeadlineWidgets = document.querySelectorAll(
      ".elementor-widget-animated-headline, .elementor-headline"
    );

    animatedHeadlineWidgets.forEach((widget) => {
      let targetWord = "";

      // Try reading first word from data-settings JSON
      const settingsAttr = widget.getAttribute("data-settings");
      if (settingsAttr) {
        try {
          const settings = JSON.parse(settingsAttr);
          if (settings.rotating_text) {
            const words = settings.rotating_text.split(/[\r\n]+/);
            if (words.length > 0 && words[0].trim()) {
              targetWord = words[0].trim();
            }
          }
        } catch (e) {}
      }

      // Fallback: search for dynamic text in DOM
      if (!targetWord) {
        const firstText = widget.querySelector(".elementor-headline-dynamic-text, .elementor-headline-dynamic-wrapper b, .elementor-headline-dynamic-wrapper span");
        if (firstText && firstText.textContent.trim()) {
          targetWord = firstText.textContent.trim();
        }
      }

      if (!targetWord) targetWord = "Freedom";

      rememberPageChanges(widget, ["overflow"]);
      widget.style.setProperty("overflow", "visible", "important");
      const headlineEl = widget.querySelector(".elementor-headline");
      if (headlineEl) {
        rememberPageChanges(headlineEl, ["overflow", "width"]);
        headlineEl.style.setProperty("overflow", "visible", "important");
        headlineEl.style.setProperty("width", "auto", "important");
      }

      // Replace all dynamic wrappers inside with pure solid word
      const wrappers = widget.querySelectorAll(".elementor-headline-dynamic-wrapper");
      wrappers.forEach((wrapper) => {
        // Find computed color from plain text sibling
        let textColor = "#ffffff";
        const plainText = widget.querySelector(".elementor-headline-plain-text");
        if (plainText) {
          const comp = window.getComputedStyle(plainText);
          if (comp.color && comp.color !== "rgba(0, 0, 0, 0)") {
            textColor = comp.color;
          }
        }

        const originalChildren = Array.from(wrapper.childNodes);
        state.modifiedElements.push(() => wrapper.replaceChildren(...originalChildren));
        rememberPageChanges(wrapper, ["display", "width", "max-width", "min-width", "overflow", "white-space", "padding-right"], [], ["class"]);

        wrapper.className = "elementor-headline-dynamic-wrapper cleanshot-frozen-headline";
        wrapper.style.setProperty("display", "inline-block", "important");
        wrapper.style.setProperty("width", "auto", "important");
        wrapper.style.setProperty("max-width", "none", "important");
        wrapper.style.setProperty("min-width", "auto", "important");
        wrapper.style.setProperty("overflow", "visible", "important");
        wrapper.style.setProperty("white-space", "nowrap", "important");
        wrapper.style.setProperty("padding-right", "10px", "important");

        const word = document.createElement("span");
        word.className = "cleanshot-solid-word";
        word.style.cssText = "display: inline-block !important; width: auto !important; max-width: none !important; min-width: auto !important; overflow: visible !important; opacity: 1 !important; visibility: visible !important; transform: none !important; animation: none !important; font-weight: inherit !important; line-height: inherit !important; padding-right: 10px !important; text-shadow: inherit !important;";
        word.style.setProperty("color", textColor, "important");
        word.style.setProperty("-webkit-text-fill-color", textColor, "important");
        word.textContent = targetWord;
        wrapper.replaceChildren(word);
      });
    });

    // Typed.js cursors
    document.querySelectorAll(".typed-cursor").forEach((c) => {
      rememberPageChanges(c, ["display"]);
      c.style.display = "none";
    });

    // E. Injected CSS for layout stability
    if (!state.injectedStyles) {
      const floatingWidgets = floatingWidgetSelectors.join(", ");
      protectedNotices.forEach((element) => {
        if (!element.matches(floatingWidgets)) return;
        rememberPageChanges(element, [], [], ["data-cleanshot-keep-notice"]);
        element.setAttribute("data-cleanshot-keep-notice", "");
      });
      const styleEl = document.createElement("style");
      styleEl.id = "cleanshot-injected-styles";
      styleEl.textContent = `
        /* Hide scrollbars */
        ::-webkit-scrollbar { display: none !important; }
        html { scrollbar-width: none !important; -ms-overflow-style: none !important; }
        
        /* Crop horizontal overflow */
        html, body {
          overflow-x: hidden !important;
          max-width: 100% !important;
        }

        /* 1. Header is pinned to the absolute top of the page ONCE. Never sticks or repeats! */
        header, 
        #web-header, 
        [data-elementor-type="header"], 
        .elementor-location-header,
        header.elementor-sticky--active,
        #web-header.elementor-sticky--active,
        .elementor-sticky--active[data-elementor-type="header"] {
          position: absolute !important;
          top: 0px !important;
          left: 0px !important;
          right: 0px !important;
          transform: none !important;
          z-index: 9999 !important;
        }

        /* 2. In-content sticky cards sit naturally without gaps */
        [data-settings*='"sticky"']:not(header):not(#web-header):not([data-elementor-type="header"]),
        .elementor-sticky:not(header):not(#web-header):not([data-elementor-type="header"]),
        .elementor-sticky--active:not(header):not(#web-header):not([data-elementor-type="header"]),
        .elementor-sticky--effects:not(header):not(#web-header):not([data-elementor-type="header"]) {
          position: static !important;
          top: auto !important;
          transform: none !important;
          margin-bottom: 20px !important;
        }

        /* Completely collapse Elementor sticky spacers so there are NO blank holes */
        .elementor-sticky__spacer {
          display: none !important;
          height: 0px !important;
          min-height: 0px !important;
          margin: 0px !important;
          padding: 0px !important;
        }

        /* 4. Automatically hide common floating contact bars and widget stacks */
        ${floatingWidgetSelectors.map((selector) => `${selector}:where(:not([data-cleanshot-keep-notice]))`).join(",\n        ")} {
          display: none !important;
        }

        /* 3. Solid Frozen Headline Styling (Spec §4 & §9) */
        .elementor-headline,
        .elementor-widget-animated-headline,
        .cleanshot-frozen-headline,
        .cleanshot-frozen-headline * {
          display: inline-block !important;
          width: auto !important;
          max-width: none !important;
          min-width: auto !important;
          overflow: visible !important;
          opacity: 1 !important;
          visibility: visible !important;
          animation: none !important;
          transform: none !important;
          transition: none !important;
          clip-path: none !important;
          -webkit-clip-path: none !important;
        }

        .cleanshot-solid-word {
          display: inline-block !important;
          width: auto !important;
          max-width: none !important;
          min-width: auto !important;
          overflow: visible !important;
          opacity: 1 !important;
          visibility: visible !important;
          font-weight: 700 !important;
          letter-spacing: normal !important;
          padding-right: 10px !important;
        }

        /* Force reveal for animations */
        .cleanshot-forced-visible {
          opacity: 1 !important;
          visibility: visible !important;
          transform: none !important;
          transition: none !important;
        }

        /* Highlight classes */
        .cleanshot-highlight-active {
          outline: 4px solid #2563eb !important;
          outline-offset: 3px !important;
          box-shadow: 0 0 0 6px rgba(37, 99, 235, 0.4), 0 0 30px rgba(37, 99, 235, 0.8) !important;
          z-index: 2147483640 !important;
          animation: cleanshot-pulse 1.2s infinite ease-in-out !important;
        }

        @keyframes cleanshot-pulse {
          0% { box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.4), 0 0 20px rgba(37, 99, 235, 0.6); }
          50% { box-shadow: 0 0 0 8px rgba(37, 99, 235, 0.7), 0 0 35px rgba(37, 99, 235, 0.95); }
          100% { box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.4), 0 0 20px rgba(37, 99, 235, 0.6); }
        }

        #cleanshot-spotlight-badge {
          position: fixed !important;
          z-index: 2147483647 !important;
          background: #1e293b !important;
          color: #ffffff !important;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
          font-size: 13px !important;
          font-weight: 600 !important;
          padding: 8px 14px !important;
          border-radius: 8px !important;
          box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.6), 0 0 0 2px #3b82f6 !important;
          pointer-events: none !important;
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          white-space: nowrap !important;
          transition: opacity 0.2s ease, transform 0.2s ease !important;
        }

        .cleanshot-picker-hover {
          outline: 3px dashed #ef4444 !important;
          outline-offset: 2px !important;
          box-shadow: 0 0 15px rgba(239, 68, 68, 0.6) !important;
          cursor: crosshair !important;
        }
      `;
      document.head.appendChild(styleEl);
      state.injectedStyles = styleEl;
    }

    // Force reveal on scroll elements
    const elementorInvisible = document.querySelectorAll(".elementor-invisible");
    elementorInvisible.forEach((el) => {
      rememberPageChanges(el, [], ["elementor-invisible", "cleanshot-forced-visible"]);
      el.classList.remove("elementor-invisible");
      el.classList.add("cleanshot-forced-visible");
    });

    const aosElements = document.querySelectorAll("[data-aos]");
    aosElements.forEach((el) => {
      rememberPageChanges(el, ["opacity", "transform"], ["aos-animate", "cleanshot-forced-visible"]);
      el.classList.add("aos-animate", "cleanshot-forced-visible");
      el.style.opacity = "1";
      el.style.transform = "none";
    });

    const wowElements = document.querySelectorAll(".wow");
    wowElements.forEach((el) => {
      rememberPageChanges(el, ["visibility", "animation-name"], ["cleanshot-forced-visible"]);
      el.style.visibility = "visible";
      el.style.animationName = "none";
      el.classList.add("cleanshot-forced-visible");
    });

    const shopifyDawnTriggers = document.querySelectorAll(
      ".scroll-trigger, .scroll-trigger--offscreen, .animate--fade-in, .animate--slide-in"
    );
    shopifyDawnTriggers.forEach((el) => {
      rememberPageChanges(el, [], ["scroll-trigger--offscreen", "cleanshot-forced-visible"]);
      el.classList.remove("scroll-trigger--offscreen");
      el.classList.add("cleanshot-forced-visible");
    });

    const inlineHidden = document.querySelectorAll("[style*='opacity: 0'], [style*='opacity:0']");
    inlineHidden.forEach((el) => {
      if (!el.closest("header") && !el.closest("nav") && !el.closest("#web-header")) {
        rememberPageChanges(el, ["opacity", "transform"]);
        el.style.opacity = "1";
        el.style.transform = "none";
      }
    });

    // Background Video Zoom
    const videoIframes = document.querySelectorAll(
      ".elementor-background-video-embed iframe, [class*='video-background'] iframe, [class*='bg-video'] iframe"
    );
    videoIframes.forEach((iframe) => {
      const currentTransform = window.getComputedStyle(iframe).transform;
      rememberPageChanges(iframe, ["transform"]);
      if (currentTransform && currentTransform !== "none") {
        iframe.style.transform = `${currentTransform} scale(1.45)`;
      } else {
        iframe.style.transform = "scale(1.45)";
      }
    });

    onProgress({ status: "cleanup_done", message: "Headline frozen to solid word ('Freedom.'). Layout optimized." });
  }

  // 3. Fixed & Sticky Element Classifier
  function rectSnapshot(rect) {
    return {
      top: rect.top,
      left: rect.left,
      width: rect.width,
      height: rect.height,
      right: rect.right,
      bottom: rect.bottom
    };
  }

  function inlineStyleSnapshot(el) {
    const inlineStyles = [];
    for (let i = 0; i < el.style.length; i++) {
      const name = el.style[i];
      inlineStyles.push({
        name: name,
        value: el.style.getPropertyValue(name),
        priority: el.style.getPropertyPriority(name)
      });
    }
    return inlineStyles;
  }

  function getInlineProperty(inlineStyles, name) {
    return inlineStyles.find((prop) => prop.name === name) || { value: "", priority: "" };
  }

  function originalStylesSnapshot(el, inlineStyles) {
    const position = getInlineProperty(inlineStyles, "position");
    const top = getInlineProperty(inlineStyles, "top");
    const display = getInlineProperty(inlineStyles, "display");
    const zIndex = getInlineProperty(inlineStyles, "z-index");
    const visibility = getInlineProperty(inlineStyles, "visibility");

    return {
      position: position.value,
      positionPriority: position.priority,
      top: top.value,
      topPriority: top.priority,
      display: display.value,
      displayPriority: display.priority,
      zIndex: zIndex.value,
      zIndexPriority: zIndex.priority,
      visibility: visibility.value,
      visibilityPriority: visibility.priority,
      inlineStyles: inlineStyles,
      cssText: el.style.cssText
    };
  }

  function captureElementSnapshot(el) {
    const style = window.getComputedStyle(el);
    const inlineStyles = inlineStyleSnapshot(el);

    return {
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      top: style.top,
      zIndex: style.zIndex,
      rect: rectSnapshot(el.getBoundingClientRect()),
      originalStyles: originalStylesSnapshot(el, inlineStyles)
    };
  }

  function captureOriginalPageState(elements, originalPageState) {
    for (const el of elements) {
      if (!el || !el.isConnected) continue;
      if (el.tagName === "SCRIPT" || el.tagName === "STYLE") continue;
      originalPageState.set(el, captureElementSnapshot(el));
    }
    return originalPageState;
  }

  function restoreInlineProperty(el, name, value, priority) {
    if (value === undefined || value === null || value === "") {
      el.style.removeProperty(name);
    } else {
      el.style.setProperty(name, value, priority || "");
    }
  }

  function restoreOriginalStyles(el, originalStyles) {
    if (!originalStyles) return;

    restoreInlineProperty(el, "position", originalStyles.position, originalStyles.positionPriority);
    restoreInlineProperty(el, "top", originalStyles.top, originalStyles.topPriority);
    restoreInlineProperty(el, "display", originalStyles.display, originalStyles.displayPriority);
    restoreInlineProperty(el, "visibility", originalStyles.visibility, originalStyles.visibilityPriority);
    restoreInlineProperty(el, "z-index", originalStyles.zIndex, originalStyles.zIndexPriority);
  }

  function findProtectedNotices(elements, originalPageState) {
    const protectedNotices = new Set();
    const noticeRoots = new Set();
    const noticeIdentifier = /cookie|consent|disclaim|onetrust|didomi|trustarc|iubenda|osano|usercentrics|qc-cmp/i;
    const noticeText = /\b(?:disclaimer|(?:we use|this (?:site|website) uses) (?:[\w-]+ ){0,3}cookies|(?:cookie|privacy|consent) (?:notice|banner|preferences|settings)|(?:accept|reject) (?:all )?cookies)\b/i;
    for (const el of elements) {
      const snapshot = originalPageState.get(el);
      if (!snapshot || snapshot.display === "none" || snapshot.visibility === "hidden" ||
          !snapshot.rect.width || !snapshot.rect.height || ["A", "BUTTON", "INPUT", "LABEL"].includes(el.tagName)) continue;
      const identifier = `${el.id} ${el.className} ${el.getAttribute("aria-label") || ""}`;
      const isOverlay = snapshot.position === "fixed" || snapshot.position === "sticky" ||
        el.tagName === "DIALOG" || ["dialog", "alertdialog"].includes(el.getAttribute("role"));
      if (!noticeIdentifier.test(identifier) &&
          !(isOverlay && noticeText.test((el.innerText || "").replace(/\s+/g, " ").slice(0, 1000)))) continue;
      noticeRoots.add(el);
      for (let parent = el; parent && parent !== document.body; parent = parent.parentElement) {
        protectedNotices.add(parent);
      }
    }
    // The scan is in document order, so a protected root also protects its descendants.
    for (const el of elements) {
      if (!noticeRoots.has(el.parentElement)) continue;
      noticeRoots.add(el);
      protectedNotices.add(el);
    }
    return protectedNotices;
  }

  function detectAndClassifyElements(onProgress, originalPageState, allElements, protectedNotices) {
    onProgress({ status: "detect_start", message: "Detecting fixed, sticky & floating elements..." });
    state.detectedElements = [];

    const originalState = originalPageState || state.originalPageState;
    const elementsToScan = Array.isArray(allElements) ? allElements : Array.from(document.querySelectorAll("body *"));
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let idCounter = 1;

    elementsToScan.forEach((el) => {
      if (!el || !el.isConnected) return;
      if (el.id?.startsWith("cleanshot-") || el.tagName === "SCRIPT" || el.tagName === "STYLE") return;

      // Ignore normal form controls (inputs, textareas, selects, labels, form wrappers)
      const isFormControl =
        ["INPUT", "TEXTAREA", "SELECT", "OPTION", "LABEL", "FORM"].includes(el.tagName) ||
        el.closest("form, .metform-form, .elementor-form") !== null;

      const snapshot = originalState.get(el) || captureElementSnapshot(el);
      const position = snapshot.position;
      const isFixed = position === "fixed";
      const isSticky = position === "sticky";

      // 1. MUST be genuinely fixed or sticky! Normal static/relative page layout can NEVER be a floating widget!
      if (!isFixed && !isSticky) return;

      // 2. Ignore normal form controls (inputs, textareas, selects, labels, form wrappers)
      if (isFormControl) return;

      // 3. Ignore elements that are already invisible/hidden on desktop
      const rect = snapshot.rect;
      if (snapshot.display === "none" || snapshot.visibility === "hidden" || (rect.width === 0 && rect.height === 0)) {
        return;
      }

      // 4. MAIN PAGE WRAPPERS & LARGE SECTIONS CAN NEVER BE FLOATING WIDGETS!
      // If width > 60% and height > 250px: ONLY Site Header or full-screen background can be fixed.
      const isLargeContainer = rect.width > viewportWidth * 0.6 && rect.height > 250;
      if (isLargeContainer) {
        const isHeader = rect.top <= 15 && rect.height <= 250;
        const isBg = parseInt(snapshot.zIndex, 10) <= 0;
        if (!isHeader && !isBg) {
          // Page content wrapper - DO NOT TOUCH!
          return;
        }
      }

      // 5. Avoid nested child elements if an ancestor container was already detected as fixed or sticky
      const hasDetectedParent = state.detectedElements.some((parentItem) => parentItem.el && parentItem.el.contains(el));
      if (hasDetectedParent) return;

      const classAndId = `${el.className || ""} ${el.id || ""}`.toLowerCase();
      const isSmallWidget = rect.width <= 260 && rect.height <= 320;
      const hasContactLinks = isSmallWidget && el.querySelector("a[href*='wa.me'], a[href*='whatsapp'], a[href^='tel:'], a[href^='mailto:'], [class*='whatsapp'], [class*='call'], [class*='phone'], [class*='email']") !== null;

      const isKnownFloatingWidget =
        hasContactLinks ||
        classAndId.includes("chat") ||
        classAndId.includes("whatsapp") ||
        classAndId.includes("tawk") ||
        classAndId.includes("crisp") ||
        classAndId.includes("intercom") ||
        classAndId.includes("back-to-top") ||
        classAndId.includes("scroll-to-top") ||
        classAndId.includes("totop") ||
        classAndId.includes("sticky-icon") ||
        classAndId.includes("float-icon");

      const isKnownPopup =
        isFixed && (
          classAndId.includes("modal") ||
          classAndId.includes("popup") ||
          classAndId.includes("cookie") ||
          classAndId.includes("consent") ||
          classAndId.includes("dialog")
        );

      const isPreloader = isFixed && classAndId.includes("loader");

      const isSideEdgeStack =
        isFixed &&
        rect.width > 0 &&
        rect.width <= 160 &&
        (rect.right >= viewportWidth - 80 || rect.left <= 80);

      const isBottomFloatingBtn =
        isFixed &&
        rect.width > 0 &&
        rect.width <= 160 &&
        rect.bottom >= viewportHeight - 120;

      // Only evaluate elements that are genuinely fixed, sticky, edge-stacked or known floating wrappers
      if (isFixed || isSticky || isSideEdgeStack || isBottomFloatingBtn || isKnownFloatingWidget || isKnownPopup || isPreloader) {
        let defaultAction = "hide";
        let label = "Floating Widget";
        let type = "floating-button";

        if (protectedNotices.has(el)) {
          defaultAction = "leave";
          label = "Cookie, Consent, or Disclaimer Notice";
          type = "popup";
        }
        // Classification Rule 1: Site Header / Nav Bar
        else if (
          (isFixed || isSticky) &&
          rect.top <= 15 &&
          rect.width > viewportWidth * 0.5 &&
          rect.height > 20 &&
          rect.height < 250 &&
          (el.tagName === "HEADER" || el.tagName === "NAV" || classAndId.includes("header") || classAndId.includes("nav") || rect.top <= 0)
        ) {
          defaultAction = "pin-top";
          label = "Site Header / Navigation Bar";
          type = "header";
        }
        // Classification Rule 2: Floating Buttons / Side Stack (WhatsApp, call, chat, back-to-top)
        else if (isKnownFloatingWidget || isSideEdgeStack || isBottomFloatingBtn) {
          defaultAction = "hide";
          type = "floating-button";
          if (classAndId.includes("whatsapp") || el.querySelector("a[href*='whatsapp'], a[href*='wa.me'], [class*='whatsapp']")) {
            label = "WhatsApp Floating Button";
          } else if (hasContactLinks || classAndId.includes("sticky-icon")) {
            label = "Floating Contact Bar (WhatsApp, Call, Mail)";
          } else if (classAndId.includes("phone") || classAndId.includes("call") || el.querySelector("a[href^='tel:']")) {
            label = "Click to Call / Phone Button";
          } else if (classAndId.includes("chat") || classAndId.includes("chaty") || classAndId.includes("tawk") || classAndId.includes("crisp")) {
            label = "Live Chat Widget (Chaty)";
          } else if (classAndId.includes("totop") || classAndId.includes("to-top") || classAndId.includes("scroll-top") || classAndId.includes("scrollup")) {
            label = "Back to Top Button";
          } else if (isSideEdgeStack) {
            label = "Side Contact / Action Bar";
          } else {
            label = "Floating Action Button";
          }
        }
        // Classification Rule 3: Pop-ups / Modals / Cookie Bars / Preloaders
        else if (isPreloader || isKnownPopup || (isFixed && rect.width >= viewportWidth * 0.8 && rect.height >= viewportHeight * 0.7)) {
          defaultAction = "hide";
          label = isPreloader ? "Page Preloader" : "Popup / Modal / Banner";
          type = "popup";
        }
        // Classification Rule 4: Sticky Element inside content
        else if (isSticky || (el.getAttribute("data-settings") && el.getAttribute("data-settings").includes('"sticky"'))) {
          defaultAction = "make-static";
          label = "Sticky Element";
          type = "sticky-content";
        }
        // Classification Rule 5: Full-screen Fixed Background
        else if (isFixed && rect.width >= viewportWidth * 0.95 && rect.height >= viewportHeight * 0.95 && parseInt(snapshot.zIndex, 10) <= 0) {
          defaultAction = "leave";
          label = "Fixed Background / Parallax";
          type = "background";
        }

        const tag = el.tagName.toLowerCase();
        let shortSelector = tag;
        if (el.id) {
          shortSelector += `#${el.id}`;
        } else if (el.className && typeof el.className === "string") {
          const firstClass = el.className.trim().split(/\s+/)[0];
          if (firstClass) shortSelector += `.${firstClass}`;
        }

        // Extract a human-readable text snippet if available
        let textSnippet = "";
        const rawSnippet = el.innerText || el.getAttribute("aria-label") || el.title || el.placeholder || "";
        const cleanSnippet = rawSnippet.replace(/\s+/g, " ").trim();
        if (cleanSnippet) {
          textSnippet = cleanSnippet.length > 35 ? cleanSnippet.slice(0, 32) + "..." : cleanSnippet;
        }

        // If the element has a generic label, enhance it with snippet
        if (label === "Floating Action Button" && textSnippet) {
          label = `Floating Button ("${textSnippet}")`;
        } else if (label === "Fixed Element" && textSnippet) {
          label = `Fixed Element ("${textSnippet}")`;
        }

        const elemId = `cleanshot-elem-${idCounter++}`;
        rememberPageChanges(el, ["position", "top", "display", "visibility", "z-index"], [], ["data-cleanshot-id"]);
        el.setAttribute("data-cleanshot-id", elemId);

        const item = {
          id: elemId,
          el: el,
          selector: shortSelector,
          label: label,
          textSnippet: textSnippet,
          type: type,
          rect: { top: Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) },
          originalStyles: snapshot.originalStyles,
          originalDisplay: snapshot.display,
          originalVisibility: snapshot.visibility,
          currentAction: defaultAction
        };

        state.detectedElements.push(item);
      }
    });

    // Collect all detected elements before applying any detection actions.
    state.detectedElements.forEach((item) => {
      applyElementAction(item, item.currentAction);
    });

    onProgress({
      status: "detect_done",
      message: `Detected ${state.detectedElements.length} fixed/sticky elements. Rules applied.`,
      count: state.detectedElements.length
    });

    return state.detectedElements.map((item) => ({
      id: item.id,
      selector: item.selector,
      label: item.label,
      textSnippet: item.textSnippet,
      type: item.type,
      currentAction: item.currentAction,
      rect: item.rect
    }));
  }

  function applyElementAction(item, action) {
    item.currentAction = action;
    const el = item.el;

    restoreOriginalStyles(el, item.originalStyles);

    if (action === "pin-top") {
      el.style.setProperty("position", "absolute", "important");
      el.style.setProperty("top", "0px", "important");
      el.style.setProperty("display", "", "");
    } else if (action === "make-static") {
      el.style.setProperty("position", "static", "important");
      el.style.setProperty("display", "", "");
    } else if (action === "hide") {
      el.style.setProperty("display", "none", "important");
    } else if (action === "leave" && item.type === "floating-button") {
      restoreOriginalStyles(el, item.originalStyles);
      el.style.setProperty("display", item.originalDisplay || item.originalStyles.display, "important");
      el.style.setProperty("visibility", item.originalVisibility || item.originalStyles.visibility || "visible", "important");
    }
  }

  // 4. Element Picker Mode
  function startPickerMode() {
    if (state.isPickerActive) return;
    state.isPickerActive = true;

    const onMouseMove = (e) => {
      if (!state.isPickerActive) return;
      const target = document.elementFromPoint(e.clientX, e.clientY);
      if (!target || target.id?.startsWith("cleanshot-")) return;

      if (state.hoveredPickerEl && state.hoveredPickerEl !== target) {
        state.hoveredPickerEl.classList.remove("cleanshot-picker-hover");
      }
      state.hoveredPickerEl = target;
      target.classList.add("cleanshot-picker-hover");
    };

    const onClick = (e) => {
      if (!state.isPickerActive) return;
      e.preventDefault();
      e.stopPropagation();

      const target = state.hoveredPickerEl || e.target;
      if (target instanceof Element) {
        target.classList.remove("cleanshot-picker-hover");
        const snapshot = captureElementSnapshot(target);
        rememberPageChanges(target, ["position", "top", "display", "visibility", "z-index"]);
        target.style.setProperty("display", "none", "important");

        const tag = target.tagName.toLowerCase();
        let sel = tag;
        if (target.id) sel += `#${target.id}`;
        else if (target.className && typeof target.className === "string") {
          const c = target.className.trim().split(/\s+/)[0];
          if (c) sel += `.${c}`;
        }

        const pickedItem = {
          id: `cleanshot-picked-${++state.pickedCount}`,
          selector: sel,
          label: "User Picked Element",
          type: "user-picked",
          currentAction: "hide"
        };
        state.detectedElements.push({
          ...pickedItem, el: target, originalStyles: snapshot.originalStyles
        });

        chrome.runtime.sendMessage({
          action: "ELEMENT_PICKED_SUCCESS",
          preparationId: state.preparationId,
          item: pickedItem
        }, () => {
          if (chrome.runtime.lastError) {}
        });
      }

      stopPickerMode();
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        stopPickerMode();
        chrome.runtime.sendMessage({ action: "PICKER_CANCELLED", preparationId: state.preparationId }, () => {
          if (chrome.runtime.lastError) {}
        });
      }
    };

    state._pickerListeners = { onMouseMove, onClick, onKeyDown };
    document.addEventListener("mousemove", onMouseMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
  }

  function stopPickerMode() {
    state.isPickerActive = false;
    if (state.hoveredPickerEl) {
      state.hoveredPickerEl.classList.remove("cleanshot-picker-hover");
      state.hoveredPickerEl = null;
    }
    if (state._pickerListeners) {
      document.removeEventListener("mousemove", state._pickerListeners.onMouseMove, true);
      document.removeEventListener("click", state._pickerListeners.onClick, true);
      document.removeEventListener("keydown", state._pickerListeners.onKeyDown, true);
      state._pickerListeners = null;
    }
  }

  // 5. Restore Page
  function restorePage() {
    stopPickerMode();
    clearSpotlight();
    if (state.injectedStyles) {
      state.injectedStyles.remove();
      state.injectedStyles = null;
    }

    state.detectedElements = [];
    state.prepared = false;
    state.modifiedElements.reverse().forEach((restore) => restore());
    state.modifiedElements = [];
    state.originalPageState = new WeakMap();

    window.scrollTo({
      left: state.scrollPosition.x,
      top: state.scrollPosition.y,
      behavior: "instant"
    });

    return { success: true };
  }

  function clearSpotlight() {
    clearTimeout(state._badgeTimer);
    state._badgeTimer = null;
    state.restoreSpotlight?.();
    state.restoreSpotlight = null;
    state.spotlightItem = null;
  }

  // Global trigger callable directly via chrome.scripting.executeScript
  // This avoids the unreliable chrome.tabs.sendMessage → content-script path
  window.__CLEANSHOT_triggerPrepare = async function (preparationId) {
    if (typeof preparationId !== "string") return;
    const reportProgress = (payload) => {
      chrome.runtime.sendMessage({ action: "PREPARE_PROGRESS", preparationId, ...payload }, () => {
        if (chrome.runtime.lastError) {}
      });
    };
    if (state.preparing) {
      reportProgress({ status: "error", message: "This page is already being prepared. Please try again shortly." });
      return;
    }
    state.preparing = true;
    state.preparationId = preparationId;
    try {
      if (state.injectedStyles || state.modifiedElements.length || state.detectedElements.length) restorePage();
      state.scrollPosition = { x: window.scrollX, y: window.scrollY };
      await runLazyLoadPass(reportProgress);
      const pageElements = Array.from(document.querySelectorAll("body *"));
      const originalPageState = captureOriginalPageState(pageElements, new WeakMap());
      state.originalPageState = originalPageState;
      const protectedNotices = findProtectedNotices(pageElements, originalPageState);
      runCleanUpPipeline(reportProgress, protectedNotices);
      const elementsSummary = detectAndClassifyElements(reportProgress, originalPageState, pageElements, protectedNotices);
      const dimensions = {
        scrollWidth: Math.max(document.body.scrollWidth, document.documentElement.scrollWidth),
        scrollHeight: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight
      };
      state.prepared = true;
      reportProgress({
        status: "ready",
        message: `Page preparation complete! Height: ${dimensions.scrollHeight}px.`,
        dimensions: dimensions,
        elements: elementsSummary
      });
    } catch (err) {
      console.error("[CleanShot] Prepare error:", err);
      try {
        restorePage();
      } catch (restoreError) {
        console.error("[CleanShot] Could not restore failed preparation:", restoreError);
      }
      reportProgress({ status: "error", message: `Preparation failed: ${err.message}` });
    } finally {
      state.preparing = false;
    }
  };

  // Message Listener (kept for other actions: HIGHLIGHT, PICKER, RESTORE, UPDATE_ELEMENT_ACTION)
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || sender.id !== chrome.runtime.id || sender.tab) return;
    const fromPanel = sender.url === chrome.runtime.getURL("sidepanel/sidepanel.html");
    if (request.action === "CHECK_PREPARED" && fromPanel) {
      sendResponse({ success: state.prepared && request.preparationId === state.preparationId });
      return;
    }
    if (!fromPanel || !state.prepared || request.preparationId !== state.preparationId) return;

    if (request.action === "UPDATE_ELEMENT_ACTION") {
      if (typeof request.elemId !== "string" || !["pin-top", "make-static", "hide", "leave"].includes(request.newAction)) return;
      const item = state.detectedElements.find((e) => e.id === request.elemId);
      if (item) {
        if (state.spotlightItem === item) clearSpotlight();
        applyElementAction(item, request.newAction);
        sendResponse({ success: true });
      } else {
        sendResponse({ success: false, error: "Element not found" });
      }
      return true;
    }

    if (request.action === "HIGHLIGHT_ELEMENT") {
      if (typeof request.elemId !== "string" || typeof request.highlight !== "boolean") return;
      const item = state.detectedElements.find((e) => e.id === request.elemId);

      if (item && item.el) {
        if (request.highlight) {
          clearSpotlight();
          // Find actual visible button or icon if floating widget
          let targetEl = item.el;
          if (item.type === "floating-button") {
            const innerBtn = item.el.querySelector("a, button, [class*='button'], [class*='btn'], img, svg");
            if (innerBtn) targetEl = innerBtn;
          }

          const highlighted = [...new Set([item.el, targetEl])];
          const previousStyles = highlighted.map((el) => ({
            el, hadClass: el.classList.contains("cleanshot-highlight-active"),
            properties: ["display", "opacity", "visibility"].map((name) =>
              [name, el.style.getPropertyValue(name), el.style.getPropertyPriority(name)])
          }));
          // If currently hidden, temporarily unhide it so it can be seen
          if (item.currentAction === "hide" || item.el.style.display === "none") {
            item.el.style.setProperty("display", item.originalStyles.display || "block", "important");
            item.el.style.setProperty("opacity", "0.95", "important");
            item.el.style.setProperty("visibility", "visible", "important");
            if (targetEl !== item.el) {
              targetEl.style.setProperty("display", "", "important");
              targetEl.style.setProperty("visibility", "visible", "important");
              targetEl.style.setProperty("opacity", "1", "important");
            }
          }

          targetEl.classList.add("cleanshot-highlight-active");
          item.el.classList.add("cleanshot-highlight-active");

          const rect = targetEl.getBoundingClientRect();
          const inViewport = (
            rect.top >= 0 &&
            rect.left >= 0 &&
            rect.bottom <= (window.innerHeight || 800) &&
            rect.right <= (window.innerWidth || 1200) &&
            rect.width > 0 &&
            rect.height > 0
          );

          // DO NOT scroll if it is a floating button or already in viewport!
          if (!inViewport && item.type !== "floating-button") {
            targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
          }

          const badge = document.createElement("div");
          badge.id = "cleanshot-spotlight-badge";
          document.body.appendChild(badge);
          state.spotlightItem = item;
          state.restoreSpotlight = () => {
            badge.remove();
            previousStyles.forEach(({ el, hadClass, properties }) => {
              el.classList.toggle("cleanshot-highlight-active", hadClass);
              properties.forEach(([name, value, priority]) => restoreInlineProperty(el, name, value, priority));
            });
          };

          // Position badge using FIXED coordinates right above the target button
          const updatedRect = targetEl.getBoundingClientRect();
          let badgeTop = updatedRect.top - 52;
          if (badgeTop < 10) badgeTop = updatedRect.bottom + 10;
          let badgeLeft = updatedRect.left - 40;
          badgeLeft = Math.max(10, Math.min(window.innerWidth - 300, badgeLeft));
          badgeTop = Math.max(10, Math.min(window.innerHeight - 50, badgeTop));

          let actionBadgeColor = "#22c55e"; // green for show/keep
          if (item.currentAction === "hide") actionBadgeColor = "#ef4444"; // red for hide
          else if (item.currentAction === "make-static") actionBadgeColor = "#f59e0b"; // yellow for static

          badge.style.position = "fixed";
          badge.style.top = `${badgeTop}px`;
          badge.style.left = `${badgeLeft}px`;
          badge.style.display = "flex";
          badge.style.opacity = "1";
          badge.innerHTML = `
            <span style="font-size:16px;">🎯</span>
            <div style="display:flex; flex-direction:column; gap:2px;">
              <div style="font-size:12px; font-weight:700; color:#fff;"></div>
              <div style="font-size:10px; color:#94a3b8; font-family:monospace;"><span style="font-weight:700;"></span></div>
            </div>
          `;
          const badgeDetails = badge.lastElementChild;
          badgeDetails.firstElementChild.textContent = item.label;
          const badgeAction = badgeDetails.lastElementChild.firstElementChild;
          badgeAction.before(document.createTextNode(`${item.selector} • `));
          badgeAction.style.color = actionBadgeColor;
          badgeAction.textContent = item.currentAction.toUpperCase();

          state._badgeTimer = setTimeout(clearSpotlight, 3500);
        } else if (state.spotlightItem === item) {
          clearSpotlight();
        }
        sendResponse({ success: true });
      }
      return true;
    }

    if (request.action === "START_PICKER") {
      startPickerMode();
      sendResponse({ success: true });
      return true;
    }

    if (request.action === "CANCEL_PICKER") {
      stopPickerMode();
      sendResponse({ success: true });
      return true;
    }

    if (request.action === "RESTORE_PAGE") {
      const res = restorePage();
      sendResponse(res);
      return true;
    }
  });

  console.log("[CleanShot] Advanced Layout Optimizer with Solid Frozen Headline loaded.");
})();
