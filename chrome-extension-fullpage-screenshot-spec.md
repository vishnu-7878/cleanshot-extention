# Chrome extension spec: clean full-page website screenshots

**Working name:** CleanShot Full Page (rename as you like)
**Built with:** Google Antigravity (or any AI coding agent)
**Platform:** Chrome / Chromium, Manifest V3

## 1. What it is for

We make portfolio "hover to scroll" cards: a tall screenshot of a client's whole website sits in a small frame and scrolls on hover. Normal full-page screenshot tools produce broken images for this:

- The sticky header repeats down the page, or covers content.
- WhatsApp or chat buttons, cookie bars and pop-ups appear in the shot.
- Lazy-loaded images are blank.
- "Reveal on scroll" sections are invisible or half faded.
- Rotating or typing headlines are caught mid-letter.
- YouTube video backgrounds show the video title and YouTube logo.
- Sliders that overflow make the image wider than the screen.

The extension must take **one clean, tall screenshot** of a page. It shows the header once at the top and nothing floating over the content. The user can choose, element by element, what to keep, pin or hide before capturing.

## 2. User flow

1. Open any website and click the extension icon. A **side panel** opens; use a side panel rather than a popup so it stays open while you interact with the page.
2. Pick a **capture width**: Desktop 1440 (default), 1920, Laptop 1366, Tablet 768, Mobile 390, or a custom value.
3. Click **Prepare page**. The extension:
   - loads the whole page (see §4, steps 1–3)
   - then lists every **fixed and sticky element** it found, with a suggested action for each (see §5).
4. The user reviews the list. Hovering a row highlights that element on the page. The user can change an action, or use **Pick element** to click anything on the page and set an action for it.
5. Click **Capture**. The panel shows a preview with the export options (§6).
6. Click **Download**. Files are named `<domain>-<width>-full.png` plus any export versions.
7. The extension remembers the user's choices **per domain**, so the next capture of the same site needs no setup.

## 3. Features list

### Must have (v1)

- Full-page capture at a chosen width, as **one image, not stitched viewport screenshots** (see §7).
- Auto scroll to trigger lazy loading, repeated until the page height stops growing.
- Fixed/sticky element manager: a list, highlight on hover, and per-element actions: **Pin to top / Make static / Hide / Leave as is**.
- **Pick element** mode: click any element on the page to hide it or apply another action. Covers pop-ups and banners that aren't fixed.
- Auto-hide floating widgets: chat bubbles, WhatsApp buttons, back-to-top, cookie bars, pop-up modals.
- Force "reveal on scroll" content visible (see §4, step 5 for the list of libraries).
- Freeze rotating/typing headlines on their first full word.
- Hide the scrollbar so the image is exactly the chosen width.
- Crop horizontal overflow back to the chosen width.
- Settings: wait times, scroll step and delay, all editable.
- Per-domain memory of element actions.
- Export presets (§6).

### Nice to have (v2)

- YouTube and Vimeo background-video clean-up (zoom the iframe so the title bar and logo fall outside the section).
- Capture several URLs in one go, from a pasted list, using the same settings.
- Mobile capture with a mobile user agent.
- "Before / after" toggle in the preview.
- Copy the image to the clipboard.

## 4. Capture pipeline (the exact steps that worked)

These steps were tested by hand on real client sites (§9). Run them in this order:

1. **Set the width.** Emulate a viewport of the chosen width × 900 high.
2. **Load and wait.** Wait for the `load` event, then 3 s more.
   - Do **not** wait for "network idle". Chat widgets keep a connection open, so it never arrives.
3. **Lazy-load pass:**
   - Scroll to the bottom in 350 px steps, with a 200 ms pause per step.
   - Send real wheel events as well as `window.scrollTo`: some smooth-scroll libraries (GSAP ScrollSmoother, Lenis, Locomotive) ignore `scrollTo` alone.
   - At the bottom, wait 1.5 s.
   - Repeat until `document.documentElement.scrollHeight` is the same on 2 passes in a row. Cap it at 40 passes.
4. **Back to top.** Scroll to the top and wait 4 s for intro animations. If the page has a background video, wait 8 s.
5. **Clean-up** (each step can be switched on or off in Settings):
   - **Rotating headlines:** replace Elementor Animated Headline (`.elementor-headline-dynamic-wrapper`) with the text of its first word, so it can't be caught mid-animation. Do the same for Typed.js-style elements (`.typed-cursor`: hide it).
   - **Reveal animations:** make these visible, with opacity 1 and no transform:
     - Elementor: `.elementor-invisible` (also remove that class)
     - AOS: `[data-aos]`
     - WOW.js: `.wow`
     - Shopify Dawn themes: remove the classes `scroll-trigger`, `scroll-trigger--offscreen` and `animate--fade-in` / `animate--slide-in`
     - Generic: any element with inline `opacity: 0` that is inside the page content
   - **Fixed and sticky elements:** apply the actions from §5.
   - **Background videos (YouTube/Vimeo iframe inside a video background container):**
     - Keep the iframe's existing transform and add a scale to it: `iframe.style.transform = getComputedStyle(iframe).transform + ' scale(1.45)'`.
     - **Don't overwrite the transform.** It usually holds the centring `translate(-50%,-50%)`, and replacing it pushes the video off-centre.
   - **Scrollbar:** inject `::-webkit-scrollbar{display:none} html{scrollbar-width:none}`.
   - **Horizontal overflow:** set `overflow-x: hidden` on `html` and `body`, and crop the final image to the chosen width.
6. **Wait 1 s**, then capture the full page (§7).
7. **Restore the page.** Reload it, or undo the changes, so the user's tab is left as it was.

## 5. Fixed and sticky element rules

Find every element whose computed `position` is `fixed` or `sticky`, and check zero-size wrappers too. Suggest a default action for each:

| Element looks like | Detection | Default action | Why |
|---|---|---|---|
| Site header / nav bar | `top` ≤ 5 px, width > 60% of viewport, height < 250 px | **Pin to top**: `position:absolute; top:0` | The header appears once, at the top |
| Sticky element *inside the content* (e.g. a sticky image beside text) | `position: sticky` and not the header | **Make static**: `position:static` | Keeps the content; hiding it removes part of a section |
| Floating buttons (WhatsApp, call, chat, back-to-top, social icons) | Fixed, small, near a screen edge | **Hide** | Would float over the content |
| Chat widgets with 0×0 wrappers (e.g. "chaty", Tawk, Crisp, Intercom) | Fixed, 0×0, with visible children | **Hide** | Easy to miss; the wrapper has no size |
| Pop-ups / modals / cookie bars | Fixed, large or full screen, or a known class (`dialog-widget`, `elementor-popup-modal`, `cookie`, `consent`, `modal`) | **Hide** | Would cover the page |
| Preloaders | Fixed, full screen, class contains `preloader` / `loader` | **Hide** | |
| Full-screen fixed backgrounds (parallax layers) | Fixed, full viewport, behind content (z-index ≤ 0) | **Leave as is**, flagged for the user to check | Hiding them can leave empty sections; check the preview |

The user can override any row. Hovering a row draws an outline around the element on the page.

## 6. Export presets

Our use case uploads to WordPress, where an image optimizer caps images at **2560 px tall** and converts them to WebP. So the extension should also offer:

| Preset | What it does | When to use |
|---|---|---|
| **Original** | Full PNG at the capture width (e.g. 1440 × 9246) | Archive / master copy |
| **Top part, sharp** | Crop the top `width × (2560 × width / 800)` px (about 4608 px at 1440) and scale to **800 × 2560** | Long pages (over ~6000 px tall) |
| **Whole page, fit 2560** | Scale the whole page to 2560 px tall; width = `width × 2560 / height` | Short pages (under ~6000 px), where the width stays 600 px or more |
| **Custom** | Max width and max height inputs, plus a crop on/off toggle | Other uses |

- Output format: PNG / JPG (quality slider, default 85) / WebP.
- The panel shows the resulting size in pixels and KB before downloading.
- Name files `fcm-web-<client>-top-800x2560.jpg` / `fcm-web-<client>-full-<w>x2560.jpg`. Make the naming pattern editable, with a `<client>` field that defaults to the domain name without `www.` and the TLD.

## 7. Technical notes for the builder

- **Manifest V3.** Permissions: `activeTab`, `scripting`, `debugger`, `storage`, `downloads`, `sidePanel`. Host permission: `<all_urls>`, because the user captures any site.
- **Capture method:** use the **Chrome DevTools Protocol through `chrome.debugger`**, not `chrome.tabs.captureVisibleTab` stitching. Stitching repeats fixed elements and breaks on smooth-scroll sites.
  - `Emulation.setDeviceMetricsOverride` with `{width, height: 900, deviceScaleFactor: 1, mobile: false}` sets the capture width.
  - `Page.getLayoutMetrics` gives the full content size.
  - `Page.captureScreenshot` with `{format:'png', captureBeyondViewport: true, clip:{x:0, y:0, width, height, scale:1}}` takes the full-page shot.
  - For very tall pages (over about 16,000 px), capture in vertical chunks using `clip` and join them on an `OffscreenCanvas`. Chrome canvases have size limits of about 32,767 px per side and a total-area cap.
  - Call `Emulation.clearDeviceMetricsOverride` and detach the debugger afterwards.
  - Chrome shows a "*Extension* started debugging this browser" bar while attached. This is normal; mention it in the UI.
- **Page changes** (steps 3–5) run as an injected content script (`chrome.scripting.executeScript`). Keep a list of every change so they can be undone.
- **Element picker:** an overlay that outlines the element under the mouse. Click to select it; use the arrow keys or the mouse wheel to move to the parent or child. Store the selector per domain (`chrome.storage.local`) using a short, stable selector: id, else distinctive classes, else a short `nth-of-type` path.
- **Image processing** (crop, resize, encode) runs in the extension, using `OffscreenCanvas` + `convertToBlob`. Use high-quality scaling: draw in steps of about 50% for big reductions.
- Never send screenshots or URLs to any server; everything stays local.

## 8. Settings screen (defaults)

| Setting | Default |
|---|---|
| Capture width | 1440 |
| Wait after load | 3 s |
| Scroll step / delay | 350 px / 200 ms |
| Wait at bottom each pass | 1.5 s |
| Max passes | 40 |
| Wait at top before capture | 4 s (8 s if a video background is found) |
| Freeze rotating headlines | On |
| Force reveal animations | On |
| Auto-hide floating widgets | On |
| Video background zoom | On, 1.45× |
| Hide scrollbar | On |
| Crop horizontal overflow | On |
| Default export | Top part 800 × 2560 JPG 85 |

## 9. Test sites (acceptance checks)

Each site below has a known problem the extension must handle. A capture passes when the image has none of the listed problems:

| Site | What must be right |
|---|---|
| https://happyniveshak.com/ | The header appears once. No WhatsApp ("chaty") button. The headline reads "…give you **Freedom.**" in full, not mid-typing. No blank images. |
| https://jcgreen.co.in/ | The header appears once. The sticky "Why us" image is **still there** (made static, not hidden). No floating contact buttons. |
| https://o2realtyconsultants.com/ | The "Disclaimer" pop-up is gone. No YouTube title (top left) or YouTube logo (bottom right) in the hero video. |
| https://brooze.in/ | Image is exactly 1440 wide (the hero slider makes the page 2880 wide). The "Indulge / Nourish / Satisfy" row is fully visible, not faded. |
| https://agarwalbakers.in/ | Header once, no chat button, no empty sections. |
| https://tilecreteindia.com/ | Header once, no pop-up, no chat button, all product images loaded. |
| https://pracchi.in/ | Header once, no side icons, all sections loaded. |

## 10. Out of scope

- Pages behind a login, or with infinite scroll (feeds): the capture just stops at the pass limit.
- Cross-origin iframes other than the video clean-up: they are captured as they look.
- Firefox / Safari versions.
