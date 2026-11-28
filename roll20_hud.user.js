// ==UserScript==
// @name         Roll20 HUD Next (Full)
// @namespace    http://tampermonkey.net/
// @version      8.21
// @match        https://app.roll20.net/editor/?viewas=
// @grant        none
// ==/UserScript==

/*
 * 8.20 HTML/CSS refactor (base 8.19) :
 * - conserve la logique métier Roll20 et les contrats data-* de la 8.19 ;
 * - normalise les boutons HTML (type="button") et l'état ARIA des panneaux ;
 * - décrit le HUD principal comme une toolbar et les popups comme des régions nommées ;
 * - centralise les libellés/accessibilité des panneaux ;
 * - factorise les constantes visuelles via des CSS custom properties ;
 * - conserve volontairement le rendu et la logique de synchronisation pour faciliter les tests.
 */

(function () {
  'use strict';
  // Prevent competing instances (including stable + alpha) in one editor.
  if (document.getElementById('tm-root')) return;
  const HUD_REACT_VIEW = null; // HUD_REACT_VIEW
  let HUD_DISPOSED = false;
  const HUD_ABORT = new AbortController();
  const HUD_TIMERS = new Set();
  const HUD_FRAMES = new Set();
  const HUD_CLEANUPS = [];
  let HUD_MAINTENANCE_TIMER = null;

  function hudLater(callback, delay) {
    if (HUD_DISPOSED) return null;
    const id = window.setTimeout(() => {
      HUD_TIMERS.delete(id);
      if (!HUD_DISPOSED) callback();
    }, delay);
    HUD_TIMERS.add(id);
    return id;
  }
  function hudCancelTimer(id) {
    window.clearTimeout(id);
    HUD_TIMERS.delete(id);
  }
  function hudFrame(callback) {
    if (HUD_DISPOSED) return null;
    const id = window.requestAnimationFrame(() => {
      HUD_FRAMES.delete(id);
      if (!HUD_DISPOSED) callback();
    });
    HUD_FRAMES.add(id);
    return id;
  }
  function hudCancelFrame(id) {
    window.cancelAnimationFrame(id);
    HUD_FRAMES.delete(id);
  }
  function listenHud(target, name, handler, options = false) {
    target.addEventListener(name, handler, { ...(typeof options === 'boolean' ? { capture:options } : options), signal:HUD_ABORT.signal });
  }

/* ================= STATE ================= */

const BASE = 'https://raw.githubusercontent.com/Xarann/Roll20_HUD/main/icons/';
  const icon = (name) => `${BASE}${name}%20(96x96).png`;

  let LOCKED_CHAR = null;
  let currentPopup = null;
  let currentSection = null;
  let SCALE = parseFloat(localStorage.getItem('tm_hud_scale') || '1');
  SCALE = Number.isFinite(SCALE) ? Math.max(0.6, Math.min(1.6, SCALE)) : 1;
  let ROLL_MODE = localStorage.getItem('tm_roll_mode') || 'normal';
  const HUD_AC_BASE_ATTR = 'tm_hud_ac_base';
  const HUD_AC_PREV_MOD_ATTR = 'tm_hud_ac_prev_mod';
  const TOOLTIP_OFFSET_Y = 24;
  const HUD_SHIFT_RIGHT_PERCENT = 15;
  let HUD_DRAG_X = parseFloat(localStorage.getItem('tm_hud_drag_x') || '0');
  let HUD_DRAG_Y = parseFloat(localStorage.getItem('tm_hud_drag_y') || '0');
  if (!Number.isFinite(HUD_DRAG_X)) HUD_DRAG_X = 0;
  if (!Number.isFinite(HUD_DRAG_Y)) HUD_DRAG_Y = 0;
  const HUD_DRAG_STATE = {
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  };
  const TRAIT_SOURCE_OPEN = Object.create(null);
  const SPELL_LEVEL_OPEN = Object.create(null);
  let SELECTED_TRAIT_KEY = '';
  let SELECTED_SPELL_KEY = '';
  let SELECTED_EQUIPMENT_CATEGORY = '';
  let LAST_POINTED_GRAPHIC_MODEL = null;
  let LAST_SYNCED_MJ_TOKEN = null;
  let LAST_SYNCED_MJ_CHARACTER = null;
  let LAST_RENDERED_HP_CHAR = null;
  let LAST_RENDERED_HP_TOKEN = null;
  let CURRENT_POPUP_CHAR = null;
  let LAST_TOKEN_EDITOR_SELECTION = null;
  let LAST_UI_OVERLAY_SELECTION = null;
  let MJ_TOKEN_SYNC_TIMER = null;
  // BEGIN GENERATED: roll20/equipment-queue.ts
  "use strict";
  function createHudEquipmentQueue() {
      const jobs = new Map();
      function cancel(key) {
          const job = jobs.get(key);
          if (!job)
              return;
          if (job.timer !== null)
              clearTimeout(job.timer);
          jobs.delete(key);
      }
      function clear() {
          for (const key of jobs.keys())
              cancel(key);
      }
      function start(key, delays, step, complete) {
          if (!key || !delays.length)
              return;
          cancel(key);
          const job = { timer: null };
          jobs.set(key, job);
          let attempt = 0;
          function finish(result, error) {
              if (jobs.get(key) !== job)
                  return;
              cancel(key);
              complete(result, error);
          }
          function run() {
              if (jobs.get(key) !== job)
                  return;
              job.timer = null;
              let keepGoing;
              try {
                  keepGoing = step(attempt);
              }
              catch (error) {
                  finish('error', error);
                  return;
              }
              if (jobs.get(key) !== job)
                  return;
              if (!keepGoing) {
                  finish('aborted');
                  return;
              }
              attempt++;
              if (attempt === delays.length) {
                  finish('done');
                  return;
              }
              job.timer = setTimeout(run, delays[attempt]);
          }
          // First attempt is immediate: another action must not cancel an unapplied write.
          run();
      }
      return { start, cancel, clear, size: () => jobs.size };
  }
  // END GENERATED: roll20/equipment-queue.ts
  const EQUIPMENT_SYNC_QUEUE = createHudEquipmentQueue();
  let MJ_CANVAS_SYNC_BOUND = false;
  let MJ_TOKEN_EDITOR_SYNC_BOUND = false;
  let MJ_FAST_DOM_SELECTION_SYNC_BOUND = false;
  let MJ_TOKEN_SYNC_BURST_TIMERS = [];
  let CHARACTER_FILTER_QUERY = localStorage.getItem('tm_character_filter') || '';
  let SPELL_SHOW_ALL = localStorage.getItem('tm_spell_show_all') === '1';
  const PREFETCHED_CHAR_IDS = new Set();
  const PREFETCH_PENDING_CHAR_IDS = new Set();
  const PREFETCH_CALLBACKS_BY_CHAR_ID = new Map();
  let HUD_SYNC_STATUS = 'sync';
  let HUD_SYNC_REASON = 'Initialisation';
  const HUD_MAINTENANCE_INTERVAL_MS = 8000;
  const HUD_ROLL_MODE_POLL_MS = 500;
  const MJ_TOKEN_SYNC_FAST_DELAYS_MS = [0, 50, 120, 260, 520, 1000, 1700];
  const MJ_TOKEN_SYNC_BURST_DEDUPE_MS = 140;
  const REPEATING_SECTION_CACHE_TTL_MS = 1200;
  const REPEATING_SECTION_CACHE_MAX = 120;
  const REPEATING_SECTION_CACHE = new Map();
  let REPEATING_SECTION_CACHE_REV = 0;
  let MJ_TOKEN_SYNC_BURST_LAST_AT = 0;
  const SHEET_DOCUMENT_CACHE_TTL_MS = 500;
  let SHEET_DOCUMENT_CACHE_AT = 0;
  let SHEET_DOCUMENT_CACHE = [];
  const EQUIPMENT_PENDING_STATE_TTL_MS = 8000;
  const EQUIPMENT_PENDING_STATES = new Map();
  let EQUIPMENT_NATIVE_BURST = false;
  let TOOLTIP_RAF = null;
  let TOOLTIP_PENDING = null;
  const HUD_DEBUG_HISTORY_MAX = 180;
  const HUD_DEBUG_HISTORY = [];
  let HUD_DEBUG_LAST_SIGNATURE = '';
  let HUD_DEBUG_LAST_AT = 0;

  function cloneHudDebugDetail(detail) {
    if (detail == null) return {};
    try {
      return JSON.parse(JSON.stringify(detail));
    } catch (_error) {
      return { value: String(detail) };
    }
  }

  function pushHudDebugEvent(type, detail = null, options = null) {
    const eventType = String(type || 'event').trim() || 'event';
    const eventDetail = cloneHudDebugDetail(detail || {});
    const opts = { dedupeMs: 350, ...(options || {}) };
    const now = Date.now();
    let signature = eventType;
    try {
      signature += `:${JSON.stringify(eventDetail).slice(0, 220)}`;
    } catch (_error) {}

    if (opts.dedupeMs > 0 && signature === HUD_DEBUG_LAST_SIGNATURE && now - HUD_DEBUG_LAST_AT < opts.dedupeMs) {
      return null;
    }

    HUD_DEBUG_LAST_SIGNATURE = signature;
    HUD_DEBUG_LAST_AT = now;

    const event = {
      at: new Date(now).toISOString(),
      ms: now,
      type: eventType,
      detail: eventDetail,
    };
    HUD_DEBUG_HISTORY.push(event);
    while (HUD_DEBUG_HISTORY.length > HUD_DEBUG_HISTORY_MAX) HUD_DEBUG_HISTORY.shift();
    return event;
  }

  function getHudDebugHistory(limit = HUD_DEBUG_HISTORY_MAX) {
    const count = Math.max(1, Math.min(HUD_DEBUG_HISTORY_MAX, parseIntSafe(limit, HUD_DEBUG_HISTORY_MAX)));
    return HUD_DEBUG_HISTORY.slice(-count);
  }

/* ================= CHARACTER ================= */

  // BEGIN GENERATED: roll20/models.ts
  "use strict";
  function roll20Read(model, key) {
      try {
          return typeof model?.get === 'function' ? model.get(key) : undefined;
      }
      catch {
          return undefined;
      }
  }
  function roll20Models(collection) {
      return Array.isArray(collection?.models)
          ? collection.models.filter((model) => Boolean(model && typeof model === 'object' && typeof model.get === 'function'))
          : [];
  }
  function roll20PlayerId(host) {
      return String(host.currentPlayer?.id ?? '').trim();
  }
  function roll20IsGm(host) {
      const value = roll20Read(host.currentPlayer, 'is_gm') ?? host.currentPlayer?.is_gm ?? host.is_gm;
      return value === true || value === 1 || value === '1' || value === 'true';
  }
  function roll20CharacterId(model) {
      return String(model?.id || roll20Read(model, '_id') || '').trim();
  }
  function roll20AvailableCharacters(host) {
      const chars = roll20Models(host.Campaign?.characters);
      if (roll20IsGm(host))
          return chars;
      const playerId = roll20PlayerId(host);
      return chars.filter(char => {
          const controllers = String(roll20Read(char, 'controlledby') ?? '').split(',').map(value => value.trim());
          return controllers.includes('all') || Boolean(playerId && controllers.includes(playerId));
      });
  }
  function roll20FindAttribute(char, name) {
      if (!name)
          return null;
      const models = roll20Models(char?.attribs);
      // A failed attribute lookup must not look like a missing attribute to a writer.
      const exact = models.find(attr => attr.get('name') === name);
      return exact ?? models.find(attr => String(attr.get('name') ?? '').toLowerCase() === name.toLowerCase()) ?? null;
  }
  function roll20WriteAttribute(char, name, value) {
      if (!char || !name)
          return false;
      const attr = roll20FindAttribute(char, name);
      if (attr) {
          // Do not suppress mutation errors or claim server acknowledgement.
          if (typeof attr.set !== 'function' || typeof attr.get !== 'function')
              return false;
          if (String(attr.get('current') ?? '') === String(value ?? ''))
              return false;
          attr.set('current', value);
          if (typeof attr.save === 'function')
              attr.save();
          return true;
      }
      if (typeof char.attribs?.create !== 'function')
          return false;
      char.attribs.create({ name, current: value });
      return true;
  }
  // END GENERATED: roll20/models.ts

  function isCurrentPlayerGm() {
    return roll20IsGm(window);
  }

  function getCharacterId(char) {
    return roll20CharacterId(char);
  }

  function getCharacterDisplayName(char) {
    const name = String(char?.get?.('name') || '').trim();
    if (name) return name;
    return 'Fiche sans nom';
  }

  function normalizeSheetTypeToken(raw) {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function getCharacterSheetType(char) {
    const attrs = char?.attribs?.models || [];
    const npcAttr = attrs.find((attr) => String(attr.get('name') || '').toLowerCase() === 'npc');
    const raw = npcAttr ? String(npcAttr.get('current') || '').trim() : String(char?.get?.('npc') || '').trim();
    const token = normalizeSheetTypeToken(raw);
    if (
      token === '1' ||
      token === 'true' ||
      token === 'on' ||
      token === 'yes' ||
      token === 'oui' ||
      token === 'npc'
    ) {
      return 'npc';
    }
    return 'pc';
  }

  function getCharacterSheetTypeUi(char) {
    const type = getCharacterSheetType(char);
    if (type === 'npc') {
      return { label: 'PNJ', className: 'tm-sheet-type-npc' };
    }
    return { label: 'PJ', className: 'tm-sheet-type-pc' };
  }

  function getAvailableCharacters() {
    return roll20AvailableCharacters(window);
  }

  function autoDetectCharacter() {
    const chars = getAvailableCharacters();
    return chars[0] || null;
  }

  function setLockedCharacter(next) {
    if (LOCKED_CHAR !== next) {
      clearEquipmentSync();
      LOCKED_CHAR = next;
    }
    return LOCKED_CHAR;
  }

  function getSelectedChar() {
    if (isCurrentPlayerGm()) return setLockedCharacter(getCharacterFromSelectedToken());
    const chars = getAvailableCharacters();
    if (!chars.length) {
      setLockedCharacter(null);
      return null;
    }

    if (!LOCKED_CHAR) {
      setLockedCharacter(autoDetectCharacter());
      return LOCKED_CHAR;
    }

    const lockedId = getCharacterId(LOCKED_CHAR);
    const updated = chars.find((char) => getCharacterId(char) === lockedId);
    if (updated) {
      setLockedCharacter(updated);
      return LOCKED_CHAR;
    }

    setLockedCharacter(autoDetectCharacter());
    return LOCKED_CHAR;
  }

  function getGraphicField(source, keys) {
    const keyList = Array.isArray(keys) ? keys : [keys];
    const queue = [source];
    const seen = new Set();

    while (queue.length) {
      const candidate = queue.shift();
      if (!candidate || typeof candidate !== 'object' || seen.has(candidate)) continue;
      seen.add(candidate);

      for (const key of keyList) {
        let value;
        try {
          if (typeof candidate.get === 'function') {
            value = candidate.get(key);
          }
        } catch (_error) {}

        if (value == null && Object.prototype.hasOwnProperty.call(candidate, key)) {
          value = candidate[key];
        }

        if (value == null && candidate.attributes && Object.prototype.hasOwnProperty.call(candidate.attributes, key)) {
          value = candidate.attributes[key];
        }

        if (value != null && String(value).trim() !== '') {
          return value;
        }
      }

      queue.push(
        candidate.attributes,
        candidate.attrs,
        candidate.data,
        candidate.props,
        candidate.state,
        candidate.model,
        candidate._model,
        candidate.graphic,
        candidate.token,
        candidate.target,
        candidate.object,
        candidate.fabricObject,
        candidate.tokenModel,
        candidate.tokenData,
        candidate.metadata
      );
    }

    return '';
  }

  function normalizeReferenceId(raw) {
    const value = String(raw || '').trim();
    if (!value) return '';

    let normalized = value.replace(/^["']+|["']+$/g, '').trim();
    if (!normalized) return '';

    if (normalized.includes('?')) {
      normalized = normalized.split('?')[0].trim();
    }
    if (normalized.includes('#')) {
      normalized = normalized.split('#')[0].trim();
    }

    const chunks = normalized.split(/[|:]/).map((part) => part.trim()).filter(Boolean);
    if (chunks.length) {
      normalized = chunks[chunks.length - 1];
    }

    if (normalized.includes('/')) {
      const slashParts = normalized.split('/').map((part) => part.trim()).filter(Boolean);
      if (slashParts.length) {
        normalized = slashParts[slashParts.length - 1];
      }
    }

    return normalized.trim();
  }

  function parsePxNumber(raw) {
    const value = parseFloat(String(raw || '').replace('px', '').trim());
    return Number.isFinite(value) ? value : null;
  }

  function parseTranslateFromStyle(rawTransform) {
    const value = String(rawTransform || '').trim();
    if (!value) return null;

    const m2d = value.match(/translate\(\s*([-+]?\d*\.?\d+)px\s*,\s*([-+]?\d*\.?\d+)px\s*\)/i);
    if (m2d) {
      const x = parseFloat(m2d[1]);
      const y = parseFloat(m2d[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    }

    const m3d = value.match(/translate3d\(\s*([-+]?\d*\.?\d+)px\s*,\s*([-+]?\d*\.?\d+)px\s*,\s*([-+]?\d*\.?\d+)px\s*\)/i);
    if (m3d) {
      const x = parseFloat(m3d[1]);
      const y = parseFloat(m3d[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    }

    const matrix = value.match(/matrix\(\s*[-+]?\d*\.?\d+\s*,\s*[-+]?\d*\.?\d+\s*,\s*[-+]?\d*\.?\d+\s*,\s*[-+]?\d*\.?\d+\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)/i);
    if (matrix) {
      const x = parseFloat(matrix[1]);
      const y = parseFloat(matrix[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    }

    return null;
  }

  function readUiOverlaySelectionSnapshot() {
    const vmLayer = document.querySelector('#vm-tabletop-ui-layer');
    const tabletopLayer = vmLayer?.querySelector?.('#tabletop-ui-layer') || document.querySelector('#tabletop-ui-layer');
    const radialMenu = vmLayer?.querySelector?.('#radial-menu') || document.querySelector('#radial-menu');

    if (!tabletopLayer || !radialMenu) return null;

    const tableTranslate = parseTranslateFromStyle(tabletopLayer.style?.transform);
    const radialTranslate = parseTranslateFromStyle(radialMenu.style?.transform);
    const radialHeight = parsePxNumber(radialMenu.style?.height);

    if (!tableTranslate || !radialTranslate || !Number.isFinite(radialHeight)) return null;

    // Empirically in Jumpgate:
    // overlayCenter ~= radialOrigin + (35, radialHeight/2) - tabletopTranslate
    const targetLeft = radialTranslate.x + 35 - tableTranslate.x;
    const targetTop = radialTranslate.y + radialHeight / 2 - tableTranslate.y;

    const overlays = Array.from(tabletopLayer.querySelectorAll('.overlay'));
    if (!overlays.length) return null;

    let best = null;
    overlays.forEach((overlay) => {
      const left = parsePxNumber(overlay.style?.left);
      const top = parsePxNumber(overlay.style?.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) return;

      const dx = left - targetLeft;
      const dy = top - targetTop;
      const dist = Math.hypot(dx, dy);

      if (!best || dist < best.dist) {
        const name =
          String(overlay.querySelector('.nameplate-container span')?.textContent || '').trim() ||
          String(overlay.querySelector('.nameplate-container .text')?.textContent || '').trim();
        best = { overlay, left, top, dist, name };
      }
    });

    if (!best) return null;
    if (best.dist > Math.max(120, radialHeight * 0.9)) return null;

    const snapshot = {
      name: String(best.name || '').trim(),
      left: best.left,
      top: best.top,
      dist: best.dist,
      radialHeight,
      at: Date.now(),
      source: 'ui-overlay',
    };
    LAST_UI_OVERLAY_SELECTION = snapshot;
    return snapshot;
  }

  function findGraphicModelByApproxPosition(left, top) {
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;

    const models = getActivePageGraphicModels();
    if (!models.length) return null;

    let best = null;
    models.forEach((model) => {
      const x = parseFloat(String(getGraphicField(model, ['left', 'x', 'centerx', 'centerX']) || ''));
      const y = parseFloat(String(getGraphicField(model, ['top', 'y', 'centery', 'centerY']) || ''));
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;

      const dist = Math.hypot(x - left, y - top);
      if (!best || dist < best.dist) {
        best = { model, dist };
      }
    });

    if (!best) return null;
    if (best.dist > 140) return null;
    return best.model;
  }

  function findGraphicModelByName(name) {
    const wanted = String(name || '').trim().toLowerCase();
    if (!wanted) return null;

    const models = getActivePageGraphicModels();
    if (!models.length) return null;

    const matches = models.filter((model) => {
      const tokenName = String(
        getGraphicField(model, ['name', 'token_name', 'displayname', 'displayName', 'title']) || ''
      )
        .trim()
        .toLowerCase();
      return Boolean(tokenName) && tokenName === wanted;
    });

    if (!matches.length) return null;
    if (matches.length === 1) return matches[0];

    // If duplicate names exist, prefer the one nearest last UI overlay position.
    const uiSnapshot = LAST_UI_OVERLAY_SELECTION || readUiOverlaySelectionSnapshot();
    if (!uiSnapshot) return matches[0];

    let best = null;
    matches.forEach((model) => {
      const x = parseFloat(String(getGraphicField(model, ['left', 'x', 'centerx', 'centerX']) || ''));
      const y = parseFloat(String(getGraphicField(model, ['top', 'y', 'centery', 'centerY']) || ''));
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      const dist = Math.hypot(x - uiSnapshot.left, y - uiSnapshot.top);
      if (!best || dist < best.dist) {
        best = { model, dist };
      }
    });

    return best?.model || matches[0];
  }

  function getModelArrayFromCollection(collection) {
    if (!collection) return [];

    if (Array.isArray(collection)) return collection;
    if (Array.isArray(collection.models)) return collection.models;

    const values = [];
    if (typeof collection.each === 'function') {
      try {
        collection.each((model) => {
          if (model) values.push(model);
        });
      } catch (_error) {}
    }
    if (values.length) return values;

    try {
      return Object.values(collection).filter((item) => item && typeof item === 'object');
    } catch (_error) {
      return [];
    }
  }

  function getGraphicModelsFromPage(page) {
    if (!page || typeof page !== 'object') return [];

    const collections = [
      page.thegraphics,
      page.graphics,
      page.tokens,
      page.thetokens,
      page.theTokens,
      page.objects,
      page.theobjects,
    ];

    const merged = [];
    collections.forEach((collection) => {
      getModelArrayFromCollection(collection).forEach((model) => {
        if (model && typeof model === 'object') merged.push(model);
      });
    });
    return merged;
  }

  function getCampaignPageModels() {
    const pages = [];
    const pushPages = (candidate) => {
      if (!candidate) return;
      getModelArrayFromCollection(candidate).forEach((page) => {
        if (page && typeof page === 'object') pages.push(page);
      });
    };

    pushPages(window.Campaign?.pages);
    pushPages(window.d20?.Campaign?.pages);
    return pages;
  }

  function getActivePageGraphicModels() {
    const candidates = [];

    const campaignActivePage = window.Campaign?.activePage;
    try {
      if (typeof campaignActivePage === 'function') {
        const resolved = campaignActivePage.call(window.Campaign);
        if (resolved) candidates.push(resolved);
      } else if (campaignActivePage && typeof campaignActivePage === 'object') {
        candidates.push(campaignActivePage);
      }
    } catch (_error) {}

    const d20CampaignActivePage = window.d20?.Campaign?.activePage;
    try {
      if (typeof d20CampaignActivePage === 'function') {
        const resolved = d20CampaignActivePage.call(window.d20.Campaign);
        if (resolved) candidates.push(resolved);
      } else if (d20CampaignActivePage && typeof d20CampaignActivePage === 'object') {
        candidates.push(d20CampaignActivePage);
      }
    } catch (_error) {}

    for (const page of candidates) {
      const models = getGraphicModelsFromPage(page);
      if (models.length) return models;
    }

    const allPages = getCampaignPageModels();
    for (const page of allPages) {
      const models = getGraphicModelsFromPage(page);
      if (models.length) return models;
    }

    const canvasObjects = window.d20?.engine?.canvas?._objects;
    if (Array.isArray(canvasObjects) && canvasObjects.length) {
      return canvasObjects;
    }

    return [];
  }

  function findGraphicModelById(graphicId) {
    const wanted = normalizeReferenceId(graphicId);
    if (!wanted) return null;

    const models = getActivePageGraphicModels();
    if (!models.length) return null;

    return (
      models.find((model) => {
        const id = normalizeReferenceId(
          getGraphicField(model, ['_id', 'id', 'uuid', 'guid', 'tokenid', 'tokenId', 'graphicid', 'objectid'])
        );
        return id === wanted;
      }) || null
    );
  }

  function isGraphicLikeCandidate(model) {
    const type = String(getGraphicField(model, ['_type', 'type', 'objectType', 'kind'])).toLowerCase().trim();
    if (type && type !== 'graphic' && type !== 'token' && type !== 'image' && type !== 'sprite') {
      return false;
    }

    const represents = String(getGraphicField(model, ['represents', 'characterid', 'characterId', 'character_id'])).trim();
    const hasGraphicHints = [
      'layer',
      'imgsrc',
      'imgSrc',
      'pageid',
      'left',
      'top',
      'width',
      'height',
      'bar1_value',
      'bar1_max',
    ].some((field) => String(getGraphicField(model, field)).trim() !== '');

    return Boolean(type || represents || hasGraphicHints);
  }

  function resolveGraphicModelEntry(entry) {
    if (entry == null) return null;

    if (typeof entry === 'string' || typeof entry === 'number') {
      return findGraphicModelById(entry);
    }

    if (typeof entry !== 'object') return null;

    const candidates = [
      entry,
      entry.model,
      entry._model,
      entry.graphic,
      entry.token,
      entry.tokenId,
      entry.tokenid,
      entry.id,
      entry._id,
      entry.target,
      entry.object,
      entry.fabricObject,
      entry.tokenModel,
      entry.tokenData,
    ];

    for (const candidate of candidates) {
      if (candidate == null) continue;

      if (typeof candidate === 'string' || typeof candidate === 'number') {
        const byId = findGraphicModelById(candidate);
        if (byId) return byId;
        continue;
      }

      if (typeof candidate !== 'object') continue;
      const model = candidate?.model || candidate;
      if (!model || typeof model !== 'object') continue;
      if (!isGraphicLikeCandidate(model)) continue;
      return model;
    }

    return null;
  }

  function getGraphicModelId(model) {
    if (!model) return '';
    return normalizeReferenceId(getGraphicField(model, ['_id', 'id', 'uuid', 'guid']));
  }

  function extractTokenSelectionSnapshot(source) {
    if (!source) return null;

    const name = String(
      getGraphicField(source, ['name', 'token_name', 'displayname', 'displayName', 'title'])
    ).trim();
    const represents = normalizeReferenceId(
      getGraphicField(source, ['represents', 'characterid', 'characterId', 'character_id', 'character'])
    );
    const tokenId = normalizeReferenceId(
      getGraphicField(source, [
        '_id',
        'id',
        'tokenid',
        'tokenId',
        'token_id',
        'graphicid',
        'graphicId',
        'objectid',
        'objectId',
        'modelid',
        'modelId',
        'uuid',
        'guid',
      ])
    );

    if (!name && !represents && !tokenId) return null;
    return { name, represents, tokenId, at: Date.now() };
  }

  function rememberTokenSelectionSnapshot(source) {
    const snapshot = extractTokenSelectionSnapshot(source);
    if (!snapshot) return false;
    LAST_TOKEN_EDITOR_SELECTION = snapshot;
    return true;
  }

  function getTokenEditorSelectionSnapshot() {
    const editor = window.d20?.token_editor;
    if (!editor) return LAST_TOKEN_EDITOR_SELECTION || null;

    const candidates = [
      editor.token,
      editor.currenttoken,
      editor._token,
      editor.selected,
      editor.lastselected,
      editor.target,
      editor.radialtoken,
      editor.radialmenu,
      editor.menu_token,
      editor,
    ];

    for (const candidate of candidates) {
      if (rememberTokenSelectionSnapshot(candidate)) break;
    }

    const findDeepSnapshot = (rootObject) => {
      if (!rootObject || typeof rootObject !== 'object') return null;

      const queue = [{ node: rootObject, depth: 0 }];
      const seen = new Set();
      const found = [];
      const maxDepth = 3;
      const maxVisited = 450;

      const parseSelectedFlag = (value) => {
        if (value === true || value === 1) return true;
        const token = String(value || '').trim().toLowerCase();
        return token === 'true' || token === '1' || token === 'yes' || token === 'selected' || token === 'active';
      };

      while (queue.length && seen.size < maxVisited) {
        const { node, depth } = queue.shift();
        if (!node || typeof node !== 'object' || seen.has(node)) continue;
        seen.add(node);

        const snapshot = extractTokenSelectionSnapshot(node);
        if (snapshot) {
          const selectedHints = [
            getGraphicField(node, ['selected', 'isSelected', 'active', 'isActive', '_selected', '_active']),
            getGraphicField(node, ['selection', 'selectionState', 'state']),
          ];
          let score = 0;
          if (snapshot.represents) score += 4;
          if (snapshot.name) score += 3;
          if (snapshot.tokenId) score += 2;
          if (selectedHints.some(parseSelectedFlag)) score += 5;
          found.push({ snapshot, score });
        }

        if (depth >= maxDepth) continue;

        let keys = [];
        try {
          keys = Object.keys(node);
        } catch (_error) {
          keys = [];
        }

        keys.slice(0, 90).forEach((key) => {
          if (key === '__proto__' || key === 'prototype' || key === 'constructor') return;
          let child = null;
          try {
            child = node[key];
          } catch (_error) {
            child = null;
          }
          if (!child || typeof child === 'function') return;
          if (Array.isArray(child)) {
            child.slice(0, 30).forEach((value) => {
              if (value && typeof value === 'object') queue.push({ node: value, depth: depth + 1 });
            });
            return;
          }
          if (typeof child === 'object') {
            queue.push({ node: child, depth: depth + 1 });
          }
        });

        if (node.attributes && typeof node.attributes === 'object') {
          queue.push({ node: node.attributes, depth: depth + 1 });
        }
      }

      if (!found.length) return null;
      found.sort((a, b) => b.score - a.score);
      return found[0].snapshot;
    };

    const deepEditorSnapshot = findDeepSnapshot(editor);
    if (deepEditorSnapshot) {
      rememberTokenSelectionSnapshot(deepEditorSnapshot);
    }

    if (!LAST_TOKEN_EDITOR_SELECTION) {
      const deepEngineSnapshot = findDeepSnapshot(window.d20?.engine);
      if (deepEngineSnapshot) {
        rememberTokenSelectionSnapshot(deepEngineSnapshot);
      }
    }

    return LAST_TOKEN_EDITOR_SELECTION || null;
  }

  function setLastPointedGraphicModel(entry) {
    const model = resolveGraphicModelEntry(entry);
    if (!model) return false;
    LAST_POINTED_GRAPHIC_MODEL = model;
    rememberTokenSelectionSnapshot(model);
    return true;
  }

  function getSelectedGraphicModels() {
    const results = [];
    const seenModels = new Set();
    const seenIds = new Set();

    const pushGraphicModel = (entry) => {
      const model = resolveGraphicModelEntry(entry);
      if (!model) return;

      const type = String(getGraphicField(model, ['_type', 'type', 'objectType', 'kind'])).toLowerCase().trim();
      if (type && type !== 'graphic' && type !== 'token' && type !== 'image' && type !== 'sprite') return;

      if (seenModels.has(model)) return;
      seenModels.add(model);
      const id = getGraphicModelId(model);
      if (id && seenIds.has(id)) return;
      if (id) seenIds.add(id);
      results.push(model);
    };

    const collect = (raw) => {
      if (!raw) return;
      if (Array.isArray(raw)) {
        raw.forEach(pushGraphicModel);
        return;
      }
      if (Array.isArray(raw._objects)) {
        raw._objects.forEach(pushGraphicModel);
        return;
      }
      if (Array.isArray(raw.models)) {
        raw.models.forEach(pushGraphicModel);
        return;
      }
      if (Array.isArray(raw.selected)) {
        raw.selected.forEach(pushGraphicModel);
        return;
      }
      if (Array.isArray(raw.targets)) {
        raw.targets.forEach(pushGraphicModel);
        return;
      }
      if (Array.isArray(raw.tokens)) {
        raw.tokens.forEach(pushGraphicModel);
        return;
      }
      pushGraphicModel(raw);
    };

    try {
      const canvas = window.d20?.engine?.canvas;
      if (canvas && typeof canvas.getActiveObjects === 'function') {
        collect(canvas.getActiveObjects());
      } else if (canvas && typeof canvas.getActiveObject === 'function') {
        collect(canvas.getActiveObject());
      }

      if (canvas) {
        collect(canvas._activeObject);
        collect(canvas._activeSelection);
        if (typeof canvas._activeSelection?.getObjects === 'function') {
          collect(canvas._activeSelection.getObjects());
        }
        if (typeof canvas._activeObject?.getObjects === 'function') {
          collect(canvas._activeObject.getObjects());
        }
      }
    } catch (_error) {}

    try {
      const selectedFn = window.d20?.engine?.selected;
      if (typeof selectedFn === 'function') {
        collect(selectedFn.call(window.d20.engine));
      } else {
        collect(selectedFn);
      }
    } catch (_error) {}

    try {
      const engine = window.d20?.engine;
      collect(engine?.selected_tokens);
      collect(engine?.selectedTokens);
      collect(engine?.selected_token);
      collect(engine?.selectedToken);
      collect(engine?.selectedTokenIds);
      collect(engine?.selected_ids);
    } catch (_error) {}

    try {
      const tokenEditor = window.d20?.token_editor;
      collect(tokenEditor?.token);
      collect(tokenEditor?._token);
      collect(tokenEditor?.currenttoken);
      collect(tokenEditor?.selected);
      collect(tokenEditor?.target);
    } catch (_error) {}

    const editorSnapshot = getTokenEditorSelectionSnapshot();
    if (editorSnapshot?.tokenId) {
      pushGraphicModel(editorSnapshot.tokenId);
    }
    if (editorSnapshot?.name) {
      pushGraphicModel(findGraphicModelByName(editorSnapshot.name));
    }
    if (editorSnapshot?.represents) {
      pushGraphicModel(
        getActivePageGraphicModels().find((model) => {
          const rep = normalizeReferenceId(
            getGraphicField(model, ['represents', 'characterid', 'characterId', 'character_id'])
          );
          return Boolean(rep) && rep === normalizeReferenceId(editorSnapshot.represents);
        })
      );
    }

    const uiSnapshot = readUiOverlaySelectionSnapshot() || LAST_UI_OVERLAY_SELECTION;
    if (uiSnapshot) {
      pushGraphicModel(findGraphicModelByApproxPosition(uiSnapshot.left, uiSnapshot.top));
      if (uiSnapshot.name) {
        pushGraphicModel(findGraphicModelByName(uiSnapshot.name));
      }
    }

    if (!results.length && LAST_POINTED_GRAPHIC_MODEL) {
      pushGraphicModel(LAST_POINTED_GRAPHIC_MODEL);
    }

    return results;
  }

  function getCharacterIdFromGraphicModel(graphicModel) {
    if (!graphicModel) return '';
    return normalizeReferenceId(
      getGraphicField(graphicModel, ['represents', 'characterid', 'characterId', 'character_id']) || ''
    );
  }

  function getCharAttrModelById(char, attrId) {
    const wanted = normalizeReferenceId(attrId);
    if (!wanted) return null;
    const models = char?.attribs?.models || [];
    return (
      models.find((attr) => {
        const id = normalizeReferenceId(attr?.id || attr?.get?.('_id'));
        return id === wanted;
      }) || null
    );
  }

  // BEGIN GENERATED: roll20/tokens.ts
  "use strict";
  function roll20SelectionEntries(engine) {
      try {
          const canvas = engine?.canvas;
          if (typeof canvas?.getActiveObjects === 'function') {
              const entries = canvas.getActiveObjects();
              return Array.isArray(entries) ? entries : [];
          }
          const raw = typeof canvas?.getActiveObject === 'function'
              ? canvas.getActiveObject()
              : typeof engine?.selected === 'function' ? engine.selected() : engine?.selected;
          if (raw == null)
              return [];
          if (Array.isArray(raw))
              return raw;
          const group = raw;
          if (typeof group.getObjects === 'function') {
              const entries = group.getObjects();
              return Array.isArray(entries) ? entries : [];
          }
          if (Array.isArray(group.models))
              return group.models;
          if (Array.isArray(group._objects))
              return group._objects;
          return [raw];
      }
      catch {
          return [];
      }
  }
  function roll20SingleSelection(entries, resolve) {
      return entries.length === 1 ? resolve(entries[0]) : null;
  }
  function roll20WriteBarField(model, field, value) {
      if (!/^bar[123]_(?:link|value|max)$/.test(field) || typeof model?.get !== 'function' || typeof model.set !== 'function')
          return false;
      if (String(model.get(field) ?? '') === value)
          return false;
      model.set(field, value);
      return true;
  }
  /** Read canonical numeric bar values; do not turn missing or malformed data into HP. */
  function roll20ReadBarInteger(model, field) {
      try {
          if (!/^bar[123]_(?:value|max)$/.test(field) || typeof model?.get !== 'function')
              return NaN;
          const raw = model.get(field);
          if (typeof raw !== 'number' && (typeof raw !== 'string' || !/^-?\d+$/.test(raw.trim())))
              return NaN;
          const value = Number(raw);
          return Number.isSafeInteger(value) ? value : NaN;
      }
      catch {
          return NaN;
      }
  }
  // END GENERATED: roll20/tokens.ts

  function resolveConfirmedGraphic(entry) {
    if (entry == null) return null;
    const valid = model => Boolean(model && typeof model.get === 'function' && getGraphicModelId(model) && isGraphicLikeCandidate(model));
    if (typeof entry === 'object') {
      const candidates = [...new Set([entry.model, entry._model, entry].filter(valid))];
      if (candidates.length === 1) return candidates[0];
      if (candidates.length > 1) return null;
    }
    const id = typeof entry === 'string' || typeof entry === 'number'
      ? normalizeReferenceId(entry)
      : normalizeReferenceId(entry?.tokenId || entry?.id || entry?._id);
    if (!id) return null;
    const pages = [];
    for (const campaign of [window.Campaign, window.d20?.Campaign]) {
      try {
        const page = typeof campaign?.activePage === 'function' ? campaign.activePage() : campaign?.activePage;
        if (page) pages.push(page);
      } catch (_error) {}
    }
    const models = [...new Set(pages.flatMap(getGraphicModelsFromPage))].filter(model => valid(model) && getGraphicModelId(model) === id);
    return models.length === 1 ? models[0] : null;
  }

  function getConfirmedMjTokenModel() {
    if (!isCurrentPlayerGm()) return null;
    try {
      return roll20SingleSelection(roll20SelectionEntries(window.d20?.engine), resolveConfirmedGraphic);
    } catch (error) {
      pushHudDebugEvent('token:selection-error', { error: String(error) }, { dedupeMs: 1000 });
      return null;
    }
  }

  function setGraphicField(graphicModel, field, value) {
    if (getConfirmedMjTokenModel() !== graphicModel) return false;
    try {
      return roll20WriteBarField(graphicModel, field, String(value));
    } catch (error) {
      pushHudDebugEvent('token:write-error', { field, error: String(error) }, { dedupeMs: 0 });
      return false;
    }
  }

  function syncSelectedTokenAttrLinksForMj(graphicModel, representedChar) {
    if (!isCurrentPlayerGm()) return false;
    if (!graphicModel || !representedChar || getConfirmedMjTokenModel() !== graphicModel ||
        getCharacterIdFromGraphicModel(graphicModel) !== getCharacterId(representedChar)) return false;

    const isNpc = getCharacterSheetType(representedChar) === 'npc';
    const wrongToRight = isNpc
      ? { hp: 'npc_hp', ac: 'npc_ac' }
      : { npc_hp: 'hp', npc_ac: 'ac' };

    const targetHpAttr = getCharAttrModel(representedChar, wrongToRight.hp);
    const targetAcAttr = getCharAttrModel(representedChar, wrongToRight.ac);
    if (!targetHpAttr && !targetAcAttr) return false;

    let changed = false;

    const fixLinkForBar = (barIndex) => {
      const linkField = `bar${barIndex}_link`;
      const valueField = `bar${barIndex}_value`;
      const maxField = `bar${barIndex}_max`;
      const linkRaw = normalizeReferenceId(getGraphicField(graphicModel, [linkField]));
      if (!linkRaw) return;

      const linkedAttr = getCharAttrModelById(representedChar, linkRaw);
      let linkedName = String(linkedAttr?.get?.('name') || '').trim().toLowerCase();
      if (!linkedName) linkedName = String(linkRaw || '').trim().toLowerCase();

      if (linkedName === 'npc_hp' || linkedName === 'hp') {
        if (!targetHpAttr) return;
        const targetId = normalizeReferenceId(targetHpAttr.id || targetHpAttr.get('_id'));
        if (!targetId || targetId === linkRaw) return;
        if (!setGraphicField(graphicModel, linkField, targetId)) return;
        changed = true;
        const current = String(targetHpAttr.get('current') || '').trim();
        const max = String(targetHpAttr.get('max') || '').trim();
        if (current) changed = setGraphicField(graphicModel, valueField, current) || changed;
        if (max) changed = setGraphicField(graphicModel, maxField, max) || changed;
      }

      if (linkedName === 'npc_ac' || linkedName === 'ac') {
        if (!targetAcAttr) return;
        const targetId = normalizeReferenceId(targetAcAttr.id || targetAcAttr.get('_id'));
        if (!targetId || targetId === linkRaw) return;
        if (!setGraphicField(graphicModel, linkField, targetId)) return;
        changed = true;
        const current = String(targetAcAttr.get('current') || '').trim();
        if (current) changed = setGraphicField(graphicModel, valueField, current) || changed;
      }
    };

    [1, 2, 3].forEach(fixLinkForBar);

    if (changed) {
      try {
        if (getConfirmedMjTokenModel() === graphicModel && typeof graphicModel.save === 'function') {
          graphicModel.save();
        }
      } catch (error) {
        pushHudDebugEvent('token:save-error', { error: String(error) }, { dedupeMs: 0 });
      }
    }

    return changed;
  }

  function getCampaignCharacterById(charId) {
    const wanted = String(charId || '').trim();
    if (!wanted) return null;

    const collection = window.Campaign?.characters;
    if (!collection) return null;

    if (typeof collection.get === 'function') {
      const direct = collection.get(wanted);
      if (direct) return direct;
    }

    const models = collection.models || [];
    return models.find((char) => getCharacterId(char) === wanted) || null;
  }

  function getGraphicDisplayName(graphicModel) {
    if (!graphicModel) return '';

    const directName = String(
      getGraphicField(graphicModel, ['name', 'token_name', 'displayname', 'displayName', 'title'])
    ).trim();
    if (directName) return directName;

    const representedId = getCharacterIdFromGraphicModel(graphicModel);
    if (representedId) {
      const representedChar = getCampaignCharacterById(representedId);
      if (representedChar) {
        const charName = getCharacterDisplayName(representedChar);
        if (charName && charName !== 'Fiche sans nom') return charName;
      }
    }

    const tokenId = getGraphicModelId(graphicModel);
    if (tokenId) return `Token ${tokenId.slice(0, 6)}`;
    return '';
  }

  function getSelectedMapTokenName() {
    const selectedGraphics = getSelectedGraphicModels();
    for (const graphic of selectedGraphics) {
      const name = getGraphicDisplayName(graphic);
      if (name) return name;
    }

    const editorSnapshot = getTokenEditorSelectionSnapshot();
    if (editorSnapshot?.name) return editorSnapshot.name;

    const uiSnapshot = readUiOverlaySelectionSnapshot() || LAST_UI_OVERLAY_SELECTION;
    if (uiSnapshot?.name) return uiSnapshot.name;

    return '';
  }

  function updateSelectedTokenDebugLabel() {
    if (HUD_REACT_VIEW) {
      const token = getConfirmedMjTokenModel();
      HUD_REACT_VIEW.updateToolbar(root,{tokenLabel:token?getGraphicDisplayName(token):''});
      return;
    }
    if (!root) return;

    const debugBox = root.querySelector('[data-selected-token-debug]');
    if (!debugBox) return;

    const isMjMode = isCurrentPlayerGm();
    const confirmedToken = isMjMode ? getConfirmedMjTokenModel() : null;
    const label = confirmedToken ? getGraphicDisplayName(confirmedToken) : '';

    debugBox.textContent = label;
    debugBox.dataset.label = label;
  }

  function getCharacterFromSelectedToken() {
    const token = getConfirmedMjTokenModel();
    const id = getCharacterIdFromGraphicModel(token);
    if (!id) return null;
    const matches = getAvailableCharacters().filter(char => getCharacterId(char) === id);
    return matches.length === 1 ? matches[0] : null;
  }

  function syncHudCharacterFromSelectedToken() {
    if (!isCurrentPlayerGm()) return false;
    const token = getConfirmedMjTokenModel();
    const char = getCharacterFromSelectedToken();
    if (token && char) syncSelectedTokenAttrLinksForMj(token, char);
    const changed = LAST_SYNCED_MJ_TOKEN !== token || LAST_SYNCED_MJ_CHARACTER !== char;
    LAST_SYNCED_MJ_TOKEN = token;
    LAST_SYNCED_MJ_CHARACTER = char;
    setLockedCharacter(char);
    if (!changed) return false;
    invalidateRepeatingSectionCache();
    refreshHudAfterCharacterSwitch();
    prefetchCharacterAttributes(char, () => {
      if (getSelectedChar() === char && getConfirmedMjTokenModel() === token) refreshHudForCurrentCharacter(false);
    });
    return true;
  }

  function clearMjTokenSyncBurst() {
    MJ_TOKEN_SYNC_BURST_TIMERS.forEach((timerId) => {
      try {
        hudCancelTimer(timerId);
      } catch (_error) {}
    });
    MJ_TOKEN_SYNC_BURST_TIMERS = [];
  }

  function scheduleMjTokenSyncBurst(reason = 'Selection token') {
    if (!isCurrentPlayerGm()) return;

    const now = Date.now();
    if (MJ_TOKEN_SYNC_BURST_TIMERS.length && now - MJ_TOKEN_SYNC_BURST_LAST_AT < MJ_TOKEN_SYNC_BURST_DEDUPE_MS) {
      setHudSyncStatus('sync', reason);
      pushHudDebugEvent('token-burst:dedupe', { reason, pending: MJ_TOKEN_SYNC_BURST_TIMERS.length }, { dedupeMs: 1000 });
      return;
    }

    MJ_TOKEN_SYNC_BURST_LAST_AT = now;
    clearMjTokenSyncBurst();
    setHudSyncStatus('sync', reason);
    pushHudDebugEvent('token-burst:start', { reason, delays: MJ_TOKEN_SYNC_FAST_DELAYS_MS });

    MJ_TOKEN_SYNC_FAST_DELAYS_MS.forEach((delay, index) => {
      const timerId = hudLater(() => {
        MJ_TOKEN_SYNC_BURST_TIMERS = MJ_TOKEN_SYNC_BURST_TIMERS.filter((id) => id !== timerId);
        // Les premiers passages retentent davantage car Roll20 met parfois la vraie selection a jour apres le mouseup.
        const retries = index <= 2 ? 3 : 1;
        scheduleMjTokenSync(0, retries);
      }, delay);
      MJ_TOKEN_SYNC_BURST_TIMERS.push(timerId);
    });
  }

  function scheduleMjTokenSync(delayMs = 0, retryCount = 0) {
    if (!isCurrentPlayerGm()) return;

    setHudSyncStatus('sync', 'Synchronisation token');

    const delay = Math.max(0, parseIntSafe(delayMs, 0));
    const retries = Math.max(0, parseIntSafe(retryCount, 0));
    if (MJ_TOKEN_SYNC_TIMER) {
      hudCancelTimer(MJ_TOKEN_SYNC_TIMER);
      MJ_TOKEN_SYNC_TIMER = null;
    }

    MJ_TOKEN_SYNC_TIMER = hudLater(() => {
      MJ_TOKEN_SYNC_TIMER = null;
      updateSelectedTokenDebugLabel();

      const representedBeforeSwitch = getCharacterFromSelectedToken();
      const representedIdBeforeSwitch = getCharacterId(representedBeforeSwitch);
      const currentIdBeforeSwitch = getCharacterId(getSelectedChar());
      const switched = syncHudCharacterFromSelectedToken();
      const tokenName = getSelectedMapTokenName();
      const activeChar = getSelectedChar();
      const sameCharacterStillNeedsRefresh =
        !switched &&
        Boolean(representedIdBeforeSwitch) &&
        representedIdBeforeSwitch === currentIdBeforeSwitch;

      pushHudDebugEvent('token-sync:resolved', {
        tokenName,
        representedId: representedIdBeforeSwitch,
        previousCharacterId: currentIdBeforeSwitch,
        activeCharacterId: getCharacterId(activeChar),
        switched,
        sameCharacterStillNeedsRefresh,
        retries,
      }, { dedupeMs: 250 });

      if (switched || sameCharacterStillNeedsRefresh) {
        invalidateRepeatingSectionCache();
        prefetchCharacterAttributes(activeChar, () => {
          invalidateRepeatingSectionCache();
          renderHpState();
          syncGlobalMasterFlags();
          recomputeGlobalModifierDerivedAttrs();
          refreshOpenPopupContent();
          updateHudSyncIndicator();
        });
      } else {
        updateHudSyncIndicator();
      }

      if (!switched && currentSection === 'characters' && currentPopup) {
        refreshOpenPopupContent('characters', { force: true });
      }

      if (!switched && !tokenName && retries > 0) {
        scheduleMjTokenSync(120, retries - 1);
      }
    }, delay);
  }

  function bindMjCanvasSelectionSync() {
    if (MJ_CANVAS_SYNC_BOUND) return;

    const canvas = window.d20?.engine?.canvas;
    if (!canvas || typeof canvas.on !== 'function') return;

    const updatePointedFromPayload = (eventName, payload) => {
      const candidates = [
        payload,
        payload?.target,
        payload?.selected,
        payload?.deselected,
        payload?.subTargets,
        payload?.data,
        payload?.object,
        payload?.e?.target,
        payload?.e?.subTargets,
      ];

      for (const candidate of candidates) {
        if (setLastPointedGraphicModel(candidate)) return true;
      }

      if (eventName === 'selection:cleared') {
        LAST_POINTED_GRAPHIC_MODEL = null;
        LAST_TOKEN_EDITOR_SELECTION = null;
        LAST_UI_OVERLAY_SELECTION = null;
      }

      return false;
    };

    const eventNames = [
      'selection:created',
      'selection:updated',
      'selection:cleared',
      'object:selected',
      'object:deselected',
      'mouse:down',
      'mouse:up',
      'mouse:over',
    ];

    let boundAny = false;
    eventNames.forEach((eventName) => {
      try {
        const handler = (payload) => {
          if (HUD_DISPOSED || window.d20?.engine?.canvas !== canvas) return;
          rememberTokenSelectionSnapshot(payload);
          updatePointedFromPayload(eventName, payload);
          if (eventName.indexOf('selection:') === 0 || eventName === 'object:selected') {
            invalidateRepeatingSectionCache();
          }
          // Roll20 updates active selection asynchronously on some canvas events.
          scheduleMjTokenSyncBurst('Synchronisation token');
        };
        canvas.on(eventName, handler);
        HUD_CLEANUPS.push(() => { if (typeof canvas.off === 'function') canvas.off(eventName, handler); });
        boundAny = true;
      } catch (_error) {}
    });

    if (boundAny) {
      MJ_CANVAS_SYNC_BOUND = true;
    }
  }

  function bindTokenEditorSelectionSync() {
    if (MJ_TOKEN_EDITOR_SYNC_BOUND) return;

    const tokenEditor = window.d20?.token_editor;
    if (!tokenEditor || typeof tokenEditor !== 'object') return;

    const wrapMethodOn = (owner, methodName, afterCall) => {
      if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return false;
      const original = owner[methodName];
      if (typeof original !== 'function') return false;
      if (original.__tmHudWrapped) return true;

      const wrapped = function (...args) {
        if (HUD_DISPOSED) return original.apply(this, args);
        try {
          args.forEach((arg) => rememberTokenSelectionSnapshot(arg));
          rememberTokenSelectionSnapshot(this);
          rememberTokenSelectionSnapshot(tokenEditor);
        } catch (_error) {}

        const result = original.apply(this, args);

        try {
          if (typeof afterCall === 'function') afterCall.call(this, args);
        } catch (_error) {}

        return result;
      };

      wrapped.__tmHudWrapped = true;
      wrapped.__tmHudOriginal = original;

      try {
        owner[methodName] = wrapped;
      } catch (_error) {
        return false;
      }

      if (owner[methodName] !== wrapped) return false;
      HUD_CLEANUPS.push(() => { if (owner[methodName] === wrapped) owner[methodName] = original; });
      return true;
    };

    const wrapMethod = (methodName, afterCall) => {
      const proto = Object.getPrototypeOf(tokenEditor);
      return (
        wrapMethodOn(tokenEditor, methodName, afterCall) ||
        wrapMethodOn(proto, methodName, afterCall)
      );
    };

    const clearSnapshotIfNoSelection = () => {
      hudLater(() => {
        const selectedModels = getSelectedGraphicModels();
        if (selectedModels.length) return;
        const snapshot = getTokenEditorSelectionSnapshot();
        if (snapshot?.name || snapshot?.tokenId || snapshot?.represents) return;
        LAST_TOKEN_EDITOR_SELECTION = null;
        updateSelectedTokenDebugLabel();
      }, 220);
    };

    let hookedAny = false;

    hookedAny = wrapMethod('do_showRadialMenu', () => {
      rememberTokenSelectionSnapshot(tokenEditor);
      scheduleMjTokenSyncBurst('Synchronisation token');
    }) || hookedAny;

    hookedAny = wrapMethod('showRadialMenu', () => {
      rememberTokenSelectionSnapshot(tokenEditor);
      scheduleMjTokenSyncBurst('Synchronisation token');
    }) || hookedAny;

    hookedAny = wrapMethod('do_hideRadialMenu', () => {
      scheduleMjTokenSyncBurst('Synchronisation token');
      clearSnapshotIfNoSelection();
    }) || hookedAny;

    hookedAny = wrapMethod('hideRadialMenu', () => {
      scheduleMjTokenSyncBurst('Synchronisation token');
      clearSnapshotIfNoSelection();
    }) || hookedAny;

    if (hookedAny) {
      MJ_TOKEN_EDITOR_SYNC_BOUND = true;
    }
  }

  function bindMjFastDomSelectionSync() {
    if (MJ_FAST_DOM_SELECTION_SYNC_BOUND) return;

    const handler = (event) => {
      if (!isCurrentPlayerGm()) return;
      if (root && event?.target && root.contains(event.target)) return;

      // Capture en phase haute : Roll20 peut stopper la propagation avant window.mouseup.
      // On lance une rafale courte afin de lire la selection une fois que Roll20 a fini ses updates asynchrones.
      scheduleMjTokenSyncBurst('Synchronisation token');
    };

    ['pointerup', 'mouseup', 'click'].forEach((eventName) => {
      try {
        listenHud(document, eventName, handler, true);
        listenHud(window, eventName, handler, true);
      } catch (_error) {}
    });

    MJ_FAST_DOM_SELECTION_SYNC_BOUND = true;
  }

  function getCharacterAttrCount(char) {
    const models = char?.attribs?.models;
    return Array.isArray(models) ? models.length : 0;
  }

  function queuePrefetchCallback(charId, callback) {
    const id = String(charId || '').trim();
    if (!id || typeof callback !== 'function') return;
    const callbacks = PREFETCH_CALLBACKS_BY_CHAR_ID.get(id) || [];
    callbacks.push(callback);
    PREFETCH_CALLBACKS_BY_CHAR_ID.set(id, callbacks);
  }

  function flushPrefetchCallbacks(char) {
    const id = getCharacterId(char);
    if (!id) return;

    const callbacks = PREFETCH_CALLBACKS_BY_CHAR_ID.get(id) || [];
    PREFETCH_CALLBACKS_BY_CHAR_ID.delete(id);
    if (callbacks.length) {
      pushHudDebugEvent('prefetch:callbacks', { characterId: id, callbacks: callbacks.length }, { dedupeMs: 0 });
    }
    callbacks.forEach((callback) => {
      try {
        callback();
      } catch (_error) {}
    });
  }

  function markCharacterPrefetched(char) {
    const id = getCharacterId(char);
    if (!id) return;
    PREFETCH_PENDING_CHAR_IDS.delete(id);
    if (getCharacterAttrCount(char) > 0) {
      PREFETCHED_CHAR_IDS.add(id);
    }
  }

  function prefetchCharacterAttributes(char, onLoaded = null) {
    if (HUD_DISPOSED) return;
    const id = getCharacterId(char);
    if (!id) return;

    if (getCharacterAttrCount(char) > 0 || PREFETCHED_CHAR_IDS.has(id)) {
      markCharacterPrefetched(char);
      if (typeof onLoaded === 'function') onLoaded();
      flushPrefetchCallbacks(char);
      return;
    }

    if (PREFETCH_PENDING_CHAR_IDS.has(id)) {
      queuePrefetchCallback(id, onLoaded);
      return;
    }

    const collection = char?.attribs;
    const fetchFn = collection?.fetch;
    if (typeof fetchFn !== 'function') {
      if (typeof onLoaded === 'function') onLoaded();
      flushPrefetchCallbacks(char);
      return;
    }

    queuePrefetchCallback(id, onLoaded);
    PREFETCH_PENDING_CHAR_IDS.add(id);
    setHudSyncStatus('sync', 'Chargement de la fiche');

    try {
      fetchFn.call(collection, {
        success: () => {
          if (HUD_DISPOSED) return;
          markCharacterPrefetched(char);
          invalidateRepeatingSectionCache();
          updateHudSyncIndicator();
          flushPrefetchCallbacks(char);
        },
        error: () => {
          if (HUD_DISPOSED) return;
          PREFETCH_PENDING_CHAR_IDS.delete(id);
          PREFETCH_CALLBACKS_BY_CHAR_ID.delete(id);
          updateHudSyncIndicator();
        },
      });
    } catch (_error) {
      PREFETCH_PENDING_CHAR_IDS.delete(id);
      PREFETCH_CALLBACKS_BY_CHAR_ID.delete(id);
      updateHudSyncIndicator();
    }
  }

  function prefetchAvailableCharacterAttributes() {
    const chars = getAvailableCharacters();
    chars.forEach((char) => prefetchCharacterAttributes(char));
  }

  function setHudSyncStatus(status, reason = '') {
    const normalized = status === 'ok' || status === 'warn' ? status : 'sync';
    HUD_SYNC_STATUS = normalized;
    HUD_SYNC_REASON = String(reason || '').trim();
    pushHudDebugEvent('sync-status', { status: HUD_SYNC_STATUS, reason: HUD_SYNC_REASON }, { dedupeMs: 1200 });
    if (HUD_REACT_VIEW) {
      HUD_REACT_VIEW.updateToolbar(root, { syncStatus: HUD_SYNC_STATUS, syncReason: HUD_SYNC_REASON });
      return;
    }

    if (!root) return;
    const indicator = root.querySelector('[data-sync-indicator]');
    if (!indicator) return;

    indicator.classList.remove('tm-sync-ok', 'tm-sync-sync', 'tm-sync-warn');
    indicator.classList.add(`tm-sync-${HUD_SYNC_STATUS}`);
    indicator.dataset.syncStatus = HUD_SYNC_STATUS;

    const statusLabel =
      HUD_SYNC_STATUS === 'ok'
        ? 'HUD OK'
        : HUD_SYNC_STATUS === 'warn'
          ? 'HUD WARN'
          : 'HUD SYNC';
    const tooltip = HUD_SYNC_REASON ? `${statusLabel} : ${HUD_SYNC_REASON}` : statusLabel;
    indicator.dataset.label = tooltip;
    indicator.setAttribute('aria-label', tooltip);
  }

  function countSpellRowsForSync(char) {
    if (!char) return 0;
    return getSpellSections(char).reduce((total, section) => {
      const rows = getRepeatingSectionRows(char, section);
      const count = rows.filter((row) => pickRowFieldValue(row.fields, ['spellname', 'name'])).length;
      return total + count;
    }, 0);
  }

  function getInventoryWeightSyncState(char) {
    const rows = getRepeatingSectionRows(char, 'repeating_inventory');
    const itemRows = rows.filter((row) => {
      const name = pickRowFieldValue(row.fields, ['itemname', 'name', 'item', 'item_name']);
      if (!name) return false;
      return !/^\s*\[CAT\]\s*(.+)\s*$/i.test(name);
    });

    // Roll20's weighttotal follows the inventory checkbox state: only checked/carried rows count.
    // The full inventory total is kept for diagnostics only.
    const computed = formatEquipmentWeightTotal(computeEquippedInventoryWeightTotal(char));
    const total = formatEquipmentWeightTotal(computeInventoryWeightTotal(char));
    const sheetRaw = getAttrCurrentValue(char, 'weighttotal');
    const computedNumber = parseEquipmentNumber(computed, NaN);
    const sheetNumber = parseEquipmentNumber(sheetRaw, NaN);
    const hasComparableWeight = Number.isFinite(computedNumber) && Number.isFinite(sheetNumber);
    const ok = !sheetRaw || !hasComparableWeight || Math.abs(computedNumber - sheetNumber) <= 0.01;

    return {
      rows: itemRows.length,
      computed,
      total,
      equipped: computed,
      sheet: sheetRaw,
      ok,
      mismatch: hasComparableWeight ? Math.abs(computedNumber - sheetNumber) > 0.01 : false,
    };
  }

  function updateHudSyncIndicator() {
    const char = getSelectedChar();
    if (!char) {
      setHudSyncStatus('warn', 'Aucune fiche active');
      return;
    }

    const charId = getCharacterId(char);
    const attrCount = getCharacterAttrCount(char);
    if (charId && PREFETCH_PENDING_CHAR_IDS.has(charId)) {
      setHudSyncStatus('sync', 'Chargement de la fiche');
      return;
    }
    if (attrCount <= 0) {
      setHudSyncStatus('sync', 'Attributs non charges');
      return;
    }

    if (isCurrentPlayerGm()) {
      const tokenName = getSelectedMapTokenName();
      const representedChar = getCharacterFromSelectedToken();
      const representedId = getCharacterId(representedChar);

      if (MJ_TOKEN_SYNC_TIMER) {
        setHudSyncStatus('sync', 'Synchronisation token');
        return;
      }
      if (!tokenName && !representedId) {
        setHudSyncStatus('warn', 'Aucun token selectionne');
        return;
      }
      if (!representedId) {
        setHudSyncStatus('warn', 'Token sans fiche representee');
        return;
      }
      if (representedId !== charId) {
        setHudSyncStatus('sync', 'Alignement fiche token');
        return;
      }
    }

    if (EQUIPMENT_SYNC_QUEUE.size()) {
      setHudSyncStatus('sync', 'Synchronisation equipement');
      return;
    }

    const weight = getInventoryWeightSyncState(char);
    const weightInfo = weight.sheet
      ? ` ; poids fiche ${weight.sheet} / HUD ${weight.computed}`
      : ` ; poids HUD ${weight.computed}`;
    const equippedInfo = weight.total && weight.total !== weight.computed
      ? ` ; total inventaire ${weight.total}`
      : '';

    const attacks = getCombatActions().length;
    const spells = countSpellRowsForSync(char);
    setHudSyncStatus(
      'ok',
      `${getCharacterDisplayName(char)} ; attrs ${attrCount} ; attaques ${attacks} ; sorts ${spells} ; equipement ${weight.rows}${weightInfo}${equippedInfo}`
    );
  }


  function buildHudDebugSnapshot() {
    const char = getSelectedChar();
    const graphics = getSelectedGraphicModels();
    const graphic = graphics[0] || null;
    const representedChar = getCharacterFromSelectedToken();
    const weight = char ? getInventoryWeightSyncState(char) : { rows: 0, computed: '', sheet: '', ok: false };

    return {
      version: '8.21',
      status: HUD_SYNC_STATUS,
      reason: HUD_SYNC_REASON,
      mode: isCurrentPlayerGm() ? 'MJ' : 'PJ',
      rollMode: ROLL_MODE,
      token: {
        id: getGraphicModelId(graphic),
        name: getGraphicDisplayName(graphic),
        represents: getCharacterIdFromGraphicModel(graphic),
        selectedCount: graphics.length,
        confirmedId: getGraphicModelId(getConfirmedMjTokenModel()),
        explicitSelectionCount: roll20SelectionEntries(window.d20?.engine).length,
        editorSnapshot: getTokenEditorSelectionSnapshot(),
        uiOverlaySnapshot: LAST_UI_OVERLAY_SELECTION,
      },
      character: char
        ? {
            id: getCharacterId(char),
            name: getCharacterDisplayName(char),
            sheetType: getCharacterSheetType(char),
            attrCount: getCharacterAttrCount(char),
            representedBySelectedToken: getCharacterId(representedChar),
          }
        : null,
      combat: {
        attacks: char ? getCombatActions().length : 0,
      },
      spells: {
        spells: char ? countSpellRowsForSync(char) : 0,
      },
      equipment: {
        rows: weight.rows,
        computedWeight: weight.computed,
        equippedWeight: weight.equipped,
        sheetWeight: weight.sheet,
        ok: weight.ok,
        mismatch: weight.mismatch,
      },
      popup: {
        section: currentSection,
        open: Boolean(currentPopup),
      },
      cache: {
        repeatingSections: REPEATING_SECTION_CACHE.size,
        revision: REPEATING_SECTION_CACHE_REV,
        pendingPrefetch: PREFETCH_PENDING_CHAR_IDS.size,
        queuedPrefetchCallbacks: PREFETCH_CALLBACKS_BY_CHAR_ID.size,
        mjBurstTimers: MJ_TOKEN_SYNC_BURST_TIMERS.length,
        equipmentSyncJobs: EQUIPMENT_SYNC_QUEUE.size(),
        equipmentPendingStates: EQUIPMENT_PENDING_STATES.size,
        fastDomSelectionSyncBound: MJ_FAST_DOM_SELECTION_SYNC_BOUND,
        sheetDocumentCache: SHEET_DOCUMENT_CACHE.length,
        sheetDocumentCacheAgeMs: SHEET_DOCUMENT_CACHE_AT ? Date.now() - SHEET_DOCUMENT_CACHE_AT : null,
        debugHistory: HUD_DEBUG_HISTORY.length,
      },
      recentEvents: getHudDebugHistory(12),
    };
  }

  function hardRefreshHud(reason = 'Hard refresh manuel') {
    pushHudDebugEvent('hard-refresh:start', { reason }, { dedupeMs: 0 });

    clearMjTokenSyncBurst();
    if (MJ_TOKEN_SYNC_TIMER) {
      hudCancelTimer(MJ_TOKEN_SYNC_TIMER);
      MJ_TOKEN_SYNC_TIMER = null;
    }
    clearEquipmentSync();
    invalidateRepeatingSectionCache();
    invalidateSheetDocumentCache();
    setHudSyncStatus('sync', reason);

    bindMjCanvasSelectionSync();
    bindTokenEditorSelectionSync();
    bindMjFastDomSelectionSync();

    if (isCurrentPlayerGm()) {
      const switched = syncHudCharacterFromSelectedToken();
      prefetchAvailableCharacterAttributes();
      scheduleMjTokenSyncBurst('Hard refresh token');
      pushHudDebugEvent('hard-refresh:mj-token', { switched }, { dedupeMs: 0 });
    }

    const char = getSelectedChar();
    prefetchCharacterAttributes(char, () => {
      invalidateRepeatingSectionCache();
      renderHpState();
      syncGlobalMasterFlags();
      recomputeGlobalModifierDerivedAttrs();
      refreshOpenPopupContent();
      updateCharacterSwitchButton();
      updateHudSyncIndicator();
      pushHudDebugEvent('hard-refresh:done', { characterId: getCharacterId(getSelectedChar()), section: currentSection }, { dedupeMs: 0 });
    });

    renderHpState();
    syncGlobalMasterFlags();
    recomputeGlobalModifierDerivedAttrs();
    refreshOpenPopupContent();
    updateCharacterSwitchButton();
    updateHudSyncIndicator();

    return buildHudDebugSnapshot();
  }

  function installHudDebugApi() {
    window.__ROLL20_HUD_DEBUG__ = {
      version: '8.21',
      snapshot: buildHudDebugSnapshot,
      refresh: () => {
        refreshHudForCurrentCharacter(false);
        return buildHudDebugSnapshot();
      },
      syncToken: () => {
        scheduleMjTokenSync(0, 4);
        return buildHudDebugSnapshot();
      },
      syncTokenBurst: () => {
        scheduleMjTokenSyncBurst('Debug token burst');
        return buildHudDebugSnapshot();
      },
      clearCache: () => {
        invalidateRepeatingSectionCache();
        invalidateSheetDocumentCache();
        pushHudDebugEvent('cache:clear', {}, { dedupeMs: 0 });
        return buildHudDebugSnapshot();
      },
      history: (limit = 80) => getHudDebugHistory(limit),
      clearHistory: () => {
        HUD_DEBUG_HISTORY.length = 0;
        pushHudDebugEvent('debug-history:clear', {}, { dedupeMs: 0 });
        return getHudDebugHistory();
      },
      hardRefresh: (reason = 'Hard refresh manuel') => hardRefreshHud(reason),
      dispose: disposeHud,
    };
  }

  function updateCharacterSwitchButton() {
    if (HUD_REACT_VIEW) {
      const mj=isCurrentPlayerGm();
      root.classList.toggle('tm-mode-mj',mj);
      const current=getSelectedChar();
      const chars=getAvailableCharacters();
      const name=getCharacterDisplayName(current);
      const type=getCharacterSheetTypeUi(current);
      const characterLabel=chars.length>1 ? `Fiche active : ${name} [${type.label}] (${chars.length} fiches, clic pour choisir)` : `Fiche active : ${name} [${type.label}]`;
      const token=getConfirmedMjTokenModel();
      HUD_REACT_VIEW.updateToolbar(root,{mj,characterLabel,tokenLabel:token?getGraphicDisplayName(token):'',modsLabel:mj?'Traits et actions legendaires du token':'Modificateurs Globaux'});
      updateHudSyncIndicator();
      if (mj && currentPopup && ['characters','currency','skill','resource','equipment'].includes(currentSection)) closePopup();
      return;
    }
    if (!root) return;
    const isMjMode = isCurrentPlayerGm();
    root.classList.toggle('tm-mode-mj', isMjMode);
    updateSelectedTokenDebugLabel();

    const setToggleDisabledState = (toggleEl, disabled) => {
      if (!toggleEl) return;
      toggleEl.classList.toggle('is-disabled', Boolean(disabled));
      toggleEl.setAttribute('aria-disabled', disabled ? 'true' : 'false');
      if (disabled) {
        toggleEl.dataset.toggleDisabled = '1';
      } else {
        delete toggleEl.dataset.toggleDisabled;
      }
    };

    const setButtonDisabledState = (buttonEl, disabled) => {
      if (!buttonEl) return;
      buttonEl.classList.toggle('is-disabled', Boolean(disabled));
      buttonEl.setAttribute('aria-disabled', disabled ? 'true' : 'false');
      if (disabled) {
        buttonEl.dataset.btnDisabled = '1';
      } else {
        delete buttonEl.dataset.btnDisabled;
      }
    };

    const toggle = root.querySelector('.toggle[data-sec="characters"]');
    const currencyToggle = root.querySelector('.toggle[data-sec="currency"]');
    const skillToggle = root.querySelector('.toggle[data-sec="skill"]');
    const modsToggle = root.querySelector('.toggle[data-sec="mods"]');
    setToggleDisabledState(toggle, isMjMode);
    setToggleDisabledState(currencyToggle, isMjMode);
    setToggleDisabledState(skillToggle, isMjMode);

    if (modsToggle) {
      const modsLabel = isMjMode ? 'Traits et actions legendaires du token' : 'Modificateurs Globaux';
      modsToggle.dataset.label = modsLabel;
      modsToggle.setAttribute('aria-label', modsLabel);
    }

    root.querySelectorAll('#tm-stats-grid .mode-btn[data-roll-mode]').forEach((btn) => {
      setButtonDisabledState(btn, isMjMode);
    });

    updateHudSyncIndicator();

    if (!toggle) return;

    const roleBadge = toggle.querySelector('[data-char-mode-badge]');
    if (roleBadge) {
      roleBadge.textContent = isMjMode ? 'MJ' : 'PJ';
    }

    if (
      isMjMode &&
      currentPopup &&
      (
        currentSection === 'characters' ||
        currentSection === 'currency' ||
        currentSection === 'skill' ||
        currentSection === 'resource' ||
        currentSection === 'equipment'
      )
    ) {
      closePopup();
    }

    const chars = getAvailableCharacters();
    const current = getSelectedChar();
    const name = getCharacterDisplayName(current);
    const typeInfo = getCharacterSheetTypeUi(current);
    const count = chars.length;

    const tooltip =
      count > 1
        ? `Fiche active : ${name} [${typeInfo.label}] (${count} fiches, clic pour choisir)`
        : `Fiche active : ${name} [${typeInfo.label}]`;
    toggle.dataset.label = tooltip;
    toggle.setAttribute('aria-label', tooltip);
  }

  function refreshHudForCurrentCharacter(resetSelections = false) {
    updateCharacterSwitchButton();

    if (resetSelections) {
      SELECTED_TRAIT_KEY = '';
      SELECTED_SPELL_KEY = '';
      SELECTED_EQUIPMENT_CATEGORY = '';
    }

    renderHpState();
    syncGlobalMasterFlags();
    recomputeGlobalModifierDerivedAttrs();

    const fromChar = detectRollModeFromCharacterAttr();
    if (fromChar) {
      setRollMode(fromChar, false);
    } else {
      syncRollModeFromSheet();
    }

    updateHudSyncIndicator();

    if (!currentSection || !currentPopup || !root) return;
    const sec = currentSection;
    const anchor = root.querySelector(`.toggle[data-sec="${sec}"]`);
    closePopup();
    if (anchor) open(sec, anchor);
  }

  function refreshHudAfterCharacterSwitch() {
    refreshHudForCurrentCharacter(true);
  }

  function switchHudCharacter(step = 1) {
    const chars = getAvailableCharacters();
    if (!chars.length) {
      setLockedCharacter(null);
      updateCharacterSwitchButton();
      return;
    }

    const current = getSelectedChar();
    const currentId = getCharacterId(current);
    const currentIndex = chars.findIndex((char) => getCharacterId(char) === currentId);
    const baseIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = ((baseIndex + step) % chars.length + chars.length) % chars.length;

    setLockedCharacter(chars[nextIndex]);
    refreshHudAfterCharacterSwitch();
    const selected = LOCKED_CHAR;
    prefetchCharacterAttributes(selected, () => {
      if (getCharacterId(getSelectedChar()) !== getCharacterId(selected)) return;
      refreshHudForCurrentCharacter(false);
    });
  }

  function selectHudCharacterById(charId) {
    const wantedId = String(charId || '').trim();
    if (!wantedId) return false;

    const chars = getAvailableCharacters();
    if (!chars.length) return false;

    const found = chars.find((char) => getCharacterId(char) === wantedId);
    if (!found) return false;

    setLockedCharacter(found);
    invalidateRepeatingSectionCache();
    refreshHudAfterCharacterSwitch();
    const selected = LOCKED_CHAR;
    prefetchCharacterAttributes(selected, () => {
      if (getCharacterId(getSelectedChar()) !== getCharacterId(selected)) return;
      invalidateRepeatingSectionCache();
      refreshHudForCurrentCharacter(false);
    });
    return true;
  }

  function buildCharacterPickerContent() {
    const chars = getAvailableCharacters();
    const active = getSelectedChar();
    const activeId = getCharacterId(active);
    const activeName = getCharacterDisplayName(active);
    const activeType = getCharacterSheetTypeUi(active);
    const queryRaw = String(CHARACTER_FILTER_QUERY || '').trimStart();
    const queryToken = normalizeSheetTypeToken(queryRaw);

    if (!chars.length) {
      return hudPanelHtml(
        'Fiches',
        '<div class="tm-detail-empty">Aucune fiche disponible.</div>',
        'tm-char-picker-wrap'
      );
    }

    const filteredChars = queryToken
      ? chars.filter((char) => normalizeSheetTypeToken(getCharacterDisplayName(char)).includes(queryToken))
      : chars;

    const list = filteredChars.length
      ? filteredChars
          .map((char, index) => {
            const id = getCharacterId(char);
            const name = getCharacterDisplayName(char);
            const typeInfo = getCharacterSheetTypeUi(char);
            const isActive = id === activeId;
            const activeBadge = isActive ? '<span class="tm-char-item-badge">ACTIF</span>' : '';
            return `
              <button type="button" class="tm-list-item tm-char-item ${isActive ? 'is-active' : ''}"
                      data-char-select="${escapeHtml(id)}"
                      data-label="Choisir la fiche ${escapeHtml(name)}">
                <span class="tm-char-item-namewrap">
                  <span class="tm-char-item-name">${index + 1}. ${escapeHtml(name)}</span>
                  <span class="tm-sheet-type-badge ${typeInfo.className}">${typeInfo.label}</span>
                </span>
                ${activeBadge}
              </button>
            `;
          })
          .reverse()
          .join('')
      : `<div class="tm-mod-empty">Aucune fiche trouvée${queryRaw ? ` pour "${escapeHtml(queryRaw)}"` : ''}.</div>`;

    const clearButton = queryRaw
      ? `
        <button type="button" class="tm-char-search-clear" data-char-filter-clear="1" data-label="Effacer la recherche">
          ✕
        </button>
      `
      : '';

    return hudPanelHtml(
      'Fiches',
      `
        <div class="tm-char-active">
          Fiche active :
          <span class="tm-char-active-name">${escapeHtml(activeName)}</span>
          <span class="tm-sheet-type-badge ${activeType.className}">${activeType.label}</span>
        </div>
        <div class="tm-char-search">
          <input
            type="text"
            class="tm-char-search-input"
            data-char-filter="1"
            value="${escapeHtml(queryRaw)}"
            placeholder="Rechercher une fiche..."
            autocomplete="off"
            spellcheck="false"
            data-label="Recherche partielle de fiche">
          ${clearButton}
        </div>
        <div class="tm-char-search-meta">${filteredChars.length}/${chars.length} fiches</div>
        <div class="tm-char-list">${list}</div>
      `,
      'tm-char-picker-wrap'
    );
  }

/* ================= COMMAND ================= */

  const CMD = {
    strength: 'strength',
    dexterity: 'dexterity',
    constitution: 'constitution',
    intelligence: 'intelligence',
    wisdom: 'wisdom',
    charisma: 'charisma',

    save_strength: 'strength_save',
    save_dexterity: 'dexterity_save',
    save_constitution: 'constitution_save',
    save_intelligence: 'intelligence_save',
    save_wisdom: 'wisdom_save',
    save_charisma: 'charisma_save',

    athletics: 'athletics',
    acrobatics: 'acrobatics',
    stealth: 'stealth',
    animal_handling: 'animal_handling',
    sleight_of_hand: 'sleight_of_hand',
    deception: 'deception',
    arcana: 'arcana',
    investigation: 'investigation',
    performance: 'performance',
    history: 'history',
    medicine: 'medicine',
    persuasion: 'persuasion',
    insight: 'insight',
    nature: 'nature',
    religion: 'religion',
    perception: 'perception',
    survival: 'survival',
    intimidation: 'intimidation',

    initiative: 'initiative',
    death: 'death_save',
    dv: 'hit_dice',
    rest_long: 'long_rest',
    rest_short: 'short_rest',
  };

  const LABELS = {
    strength: 'Force',
    dexterity: 'Dextérité',
    constitution: 'Constitution',
    intelligence: 'Intelligence',
    wisdom: 'Sagesse',
    charisma: 'Charisme',

    save_strength: 'JDS Force',
    save_dexterity: 'JDS Dextérité',
    save_constitution: 'JDS Constitution',
    save_intelligence: 'JDS Intelligence',
    save_wisdom: 'JDS Sagesse',
    save_charisma: 'JDS Charisme',

    athletics: 'Athlétisme',
    acrobatics: 'Acrobaties',
    stealth: 'Discrétion',
    animal_handling: 'Dressage',
    sleight_of_hand: 'Escamotage',
    deception: 'Tromperie',
    arcana: 'Arcanes',
    investigation: 'Investigation',
    performance: 'Performance',
    history: 'Histoire',
    medicine: 'Médecine',
    persuasion: 'Persuasion',
    insight: 'Intuition',
    nature: 'Nature',
    religion: 'Religion',
    perception: 'Perception',
    survival: 'Survie',
    intimidation: 'Intimidation',

    initiative: 'Initiative',
    death: 'Mort',
    dv: 'DV',
    rest_long: 'Repos Long',
    rest_short: 'Repos Court',
  };

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hudPanelHtml(label, content, className = '') {
    const safeLabel = escapeHtml(label || 'Panneau HUD');
    const extraClass = String(className || '').trim();
    const classes = `tm-hud-wrap${extraClass ? ` ${extraClass}` : ''}`;
    return `<section class="${classes}" aria-label="${safeLabel}">${content}</section>`;
  }

  function hudSplitPanelHtml(label, leftContent, rightContent, className = '') {
    const extraClass = String(className || '').trim();
    return hudPanelHtml(
      label,
      `<div class="tm-hud-split-left">${leftContent}</div><div class="tm-hud-split-right">${rightContent}</div>`,
      `tm-hud-wrap-split${extraClass ? ` ${extraClass}` : ''}`
    );
  }

  function compactText(value) {
    return String(value || '')
      .replace(/\r/g, '')
      .replace(/\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function asMultilineHtml(value) {
    const text = String(value || '').replace(/\r/g, '').trim();
    if (!text) return '<span class="tm-detail-empty">Aucune description.</span>';
    return escapeHtml(text).replace(/\n/g, '<br>');
  }

  function shortSummary(value, maxLen = 140) {
    const text = compactText(value);
    if (!text) return '';
    if (text.length <= maxLen) return text;
    return `${text.slice(0, Math.max(0, maxLen - 3)).trim()}...`;
  }

  function hasTemplateFlag(raw, flagToken) {
    const text = String(raw || '').trim();
    if (!text) return false;
    if (isExplicitYesValue(text)) return true;
    const safeToken = String(flagToken || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!safeToken) return false;
    const re = new RegExp(`\\b${safeToken}\\s*=\\s*1\\b`, 'i');
    return re.test(text);
  }

  function isDisabledSpellFlagValue(raw) {
    const token = normalizeTextToken(raw);
    return (
      token === '' ||
      token === '0' ||
      token === 'false' ||
      token === 'off' ||
      token === 'none' ||
      token === 'no' ||
      token === 'non' ||
      token === 'null'
    );
  }

  function isEnabledSpellFlagValue(raw, token) {
    if (isDisabledSpellFlagValue(raw)) return false;
    return hasTemplateFlag(raw, token) || isExplicitYesValue(raw);
  }

  function parseSpellFlagRaw(raw, token) {
    const text = String(raw || '').trim();
    if (!text) return null;
    return isEnabledSpellFlagValue(text, token);
  }

  function spellComponentFlagsFromFields(fields, durationValue = '') {
    const allFields = fields || {};
    const readExactField = (targetNames) => {
      const names = (targetNames || []).map((n) => String(n || '').toLowerCase().trim()).filter(Boolean);
      if (!names.length) return '';
      for (const [rawKey, rawVal] of Object.entries(allFields)) {
        const key = String(rawKey || '').toLowerCase().trim();
        if (!names.includes(key)) continue;
        return String(rawVal || '').trim();
      }
      return '';
    };

    const vRaw = readExactField(['spellcomp_v', 'spellcompv']);
    const sRaw = readExactField(['spellcomp_s', 'spellcomps']);
    const mRaw = readExactField(['spellcomp_m', 'spellcompm']);
    const cRaw = readExactField(['spellconcentration', 'concentration', 'spell_concentration']);
    const rRaw = readExactField(['spellritual', 'ritual', 'spell_ritual']);
    const durationToken = normalizeTextToken(durationValue);

    // Strict V/S/M detection based on spellcomp_v/s/m values:
    // 0 => absent, {{x=1}} (or explicit yes) => present.
    const v = isEnabledSpellFlagValue(vRaw, 'v');
    const s = isEnabledSpellFlagValue(sRaw, 's');
    const m = isEnabledSpellFlagValue(mRaw, 'm');
    const c = isEnabledSpellFlagValue(cRaw, 'concentration') || isEnabledSpellFlagValue(cRaw, 'c') || /\bconcentration\b/.test(durationToken);
    const r = isEnabledSpellFlagValue(rRaw, 'ritual') || isEnabledSpellFlagValue(rRaw, 'r');

    return { v, s, m, c, r };
  }

  function spellMaterialFromFields(fields) {
    return pickRowFieldValue(fields, [
      'spellcomp_materials',
      'spellcompmaterials',
      'materials',
      'material',
      'spell_material',
    ]);
  }

  function spellComponentsFromFields(fields, componentFlags = null) {
    const flags = componentFlags || spellComponentFlagsFromFields(fields);

    const parts = [];
    if (flags.v) parts.push('V');
    if (flags.s) parts.push('S');
    if (flags.m) parts.push('M');

    const material = spellMaterialFromFields(fields);
    if (material) {
      if (!parts.includes('M')) parts.push('M');
      return `${parts.join(', ')} (${material})`;
    }

    return parts.join(', ');
  }

  function buildSpellBadgesHtml(flags, options = null) {
    const f = flags || {};
    const opts = {
      v: true,
      s: true,
      m: true,
      c: true,
      r: true,
      ...(options || {}),
    };
    const badges = [];

    if (f.v && opts.v) {
      badges.push('<span class="tm-spell-badge tm-spell-badge-v" data-label="Composante verbale">V</span>');
    }
    if (f.s && opts.s) {
      badges.push('<span class="tm-spell-badge tm-spell-badge-s" data-label="Composante somatique">S</span>');
    }
    if (f.m && opts.m) {
      badges.push('<span class="tm-spell-badge tm-spell-badge-m" data-label="Composante matérielle">M</span>');
    }
    if (f.c && opts.c) {
      badges.push('<span class="tm-spell-badge tm-spell-badge-c" data-label="Concentration">C</span>');
    }
    if (f.r && opts.r) {
      badges.push('<span class="tm-spell-badge tm-spell-badge-r" data-label="Rituel">R</span>');
    }

    return badges.length ? `<span class="tm-spell-badges">${badges.join('')}</span>` : '';
  }

  function button(cmd) {
    const label = LABELS[cmd];
    const safeLabel = escapeHtml(label);

    if (cmd === 'dv' || cmd === 'death' || cmd === 'rest_long' || cmd === 'rest_short') {
      let className = 'tm-core-btn txt';
      if (cmd === 'rest_long') className = 'tm-core-btn txt rest-btn rest-long';
      if (cmd === 'rest_short') className = 'tm-core-btn txt rest-btn rest-short';
      return `<button type="button" data-cmd="${cmd}" data-label="${safeLabel}" aria-label="${safeLabel}" class="${className}">${safeLabel}</button>`;
    }

    return `<button type="button" data-cmd="${cmd}" data-label="${safeLabel}" aria-label="${safeLabel}" class="tm-core-btn">
      <img src="${icon(cmd)}" alt="" draggable="false">
    </button>`;
  }

  function combatActionButton(label, sheetAction) {
    const safeLabel = escapeHtml(label);
    const safeAction = escapeHtml(sheetAction);
    const tooltip = escapeHtml(`Arme : ${label}`);

    return `<button type="button" class="combat-action" data-sheet-action="${safeAction}" data-label="${tooltip}" aria-label="${safeLabel}" title="${safeLabel}">${safeLabel}</button>`;
  }

  function sendCommand(command) {
    const ta = document.querySelector('#textchat-input textarea');
    const send = document.querySelector('#textchat-input button');
    if (!ta || !send) {
      pushHudDebugEvent('roll:failed', { reason: 'chat input missing' }, { dedupeMs: 500 });
      return;
    }

    pushHudDebugEvent('roll:send', { command: String(command || '').slice(0, 240) }, { dedupeMs: 250 });

    // Keep global modifiers consistent right before any HUD-triggered roll.
    syncGlobalMasterFlags();
    recomputeGlobalModifierDerivedAttrs();

    // On DD5e Legacy, some damage formulas are baked in attack rows and need a native refresh.
    const isAttackAction = /\|repeating_attack_[^|]+_attack}/i.test(command);
    if (isAttackAction && hasAnyActiveGlobalModifierByKey('damage')) {
      const char = getSelectedChar();
      triggerNativeRecalc('damage');
      hudLater(() => {
        if (getSelectedChar() !== char) return;
        ta.value = command;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        send.click();
      }, 90);
      return;
    }

    ta.value = command;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    send.click();
  }

  function buildSheetActionCommand(cmd) {
    const action = CMD[cmd];
    if (!action) return null;

    const char = getSelectedChar();
    if (!char) return null;

    return `%{${char.get('name')}|${action}}`;
  }

  function buildCustomSheetActionCommand(sheetAction) {
    if (!sheetAction) return null;

    const char = getSelectedChar();
    if (!char) return null;

    return `%{${char.get('name')}|${sheetAction}}`;
  }

  function escapeAttrSelectorValue(value) {
    return String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
  }

  function triggerRepeatingRowRollFromSheet(section, rowId, rollActionName = '', itemName = '') {
    const sec = String(section || '').trim();
    const rid = String(rowId || '').trim();
    const action = String(rollActionName || '').trim();
    if (!sec || !rid || !action) return false;

    const char = getSelectedChar();
    if (!char) return false;

    const escSec = escapeAttrSelectorValue(sec);
    const escRid = escapeAttrSelectorValue(rid);
    const rowIndex = getRepeatingSectionRows(char, sec).findIndex((row) => String(row?.rowId || '').trim() === rid);
    const indexedPrefix = rowIndex >= 0 ? `${sec}_$${rowIndex}` : '';

    const rowRoots = Array.from(
      queryAllSheetDocuments(
        `[data-reprowid="${escRid}"], [data-itemid="${escRid}"], .repitem[data-reprowid="${escRid}"], .repitem[data-itemid="${escRid}"]`
      )
    );
    for (const rowEl of rowRoots) {
      const rollBtn =
        rowEl.querySelector(`button[name="roll_${escapeAttrSelectorValue(action)}"][type="roll"]`) ||
        rowEl.querySelector('button[type="roll"]') ||
        rowEl.querySelector('button[name^="roll_"]') ||
        rowEl.querySelector('button[name*="roll"]');
      if (isElementNode(rollBtn)) {
        if (clickOwnedSheetNode(rollBtn, char)) return true;
      }
    }

    const buttonSelectors = [
      `button[name="roll_${escSec}_${escRid}_${escapeAttrSelectorValue(action)}"]`,
      indexedPrefix ? `button[name="roll_${escSec}_$${rowIndex}_${escapeAttrSelectorValue(action)}"]` : '',
      `[data-reprowid="${escRid}"] button[name="roll_${escapeAttrSelectorValue(action)}"][type="roll"]`,
      `[data-itemid="${escRid}"] button[name="roll_${escapeAttrSelectorValue(action)}"][type="roll"]`,
      `.repitem[data-reprowid="${escRid}"] button[name="roll_${escapeAttrSelectorValue(action)}"][type="roll"]`,
      `.repitem[data-itemid="${escRid}"] button[name="roll_${escapeAttrSelectorValue(action)}"][type="roll"]`,
      `button[name*="${escRid}"][name*="${escapeAttrSelectorValue(action)}"]`,
    ].filter(Boolean);

    for (const selector of buttonSelectors) {
      const btn = querySheetDocument(selector);
      if (!(isElementNode(btn))) continue;
      if (clickOwnedSheetNode(btn, char)) return true;
    }

    const actionCandidates = [
      `${sec}_${rid}_${action}`,
      indexedPrefix ? `${indexedPrefix}_${action}` : '',
    ].filter(Boolean);

    const abilityNames = new Set(
      (char?.abilities?.models || [])
        .map((model) => String(model?.get?.('name') || '').trim())
        .filter(Boolean)
    );

    for (const ability of actionCandidates) {
      if (!abilityNames.has(ability)) continue;
      const cmd = buildCustomSheetActionCommand(ability);
      if (cmd) {
        sendCommand(cmd);
        return true;
      }
    }

    for (const attrName of actionCandidates) {
      const model = getCharAttrModel(char, attrName);
      if (!model) continue;
      const raw = String(model.get('current') || '').trim();
      if (!raw) continue;
      sendCommand(`%{${char.get('name')}|${attrName}}`);
      return true;
    }

    // Final Roll20 action fallback. This is the most useful path when the sheet is closed.
    const fallbackAction = actionCandidates[0];
    if (fallbackAction) {
      sendCommand(`%{${char.get('name')}|${fallbackAction}}`);
      return true;
    }

    return false;
  }

  function triggerTraitRollFromSheet(rowId, rollAttrName = '', traitName = '', sectionName = 'repeating_traits', rollActionName = '') {
    const section = String(sectionName || 'repeating_traits').trim() || 'repeating_traits';
    if (section !== 'repeating_traits') {
      return triggerRepeatingRowRollFromSheet(section, rowId, rollActionName, traitName);
    }
    const rid = String(rowId || '').trim();
    if (!rid) return false;
    const char = getSelectedChar();
    if (!char) return false;

    const esc = escapeAttrSelectorValue(rid);
    const looksLikeRollPayload = (value) => {
      const v = String(value || '').trim();
      if (!v) return false;
      return (
        v.includes('&{template:') ||
        v.includes('/roll') ||
        v.includes('/r ') ||
        v.includes('[[') ||
        v.includes('%{') ||
        v.includes('@{')
      );
    };

    const preferredAttr = String(rollAttrName || '').trim();
    const rows = getRepeatingSectionRows(char, 'repeating_traits');
    const rowIndex = rows.findIndex((row) => String(row?.rowId || '').trim() === rid);
    const indexedPrefix = rowIndex >= 0 ? `repeating_traits_$${rowIndex}` : '';
    const attrCandidates = [
      preferredAttr,
      `repeating_traits_${rid}_rollTrait`,
      `repeating_traits_${rid}_rolltrait`,
      `repeating_traits_${rid}_roll_trait`,
      `repeating_traits_${rid}_trait`,
      `repeating_traits_${rid}_output`,
      indexedPrefix ? `${indexedPrefix}_rollTrait` : '',
      indexedPrefix ? `${indexedPrefix}_rolltrait` : '',
      indexedPrefix ? `${indexedPrefix}_roll_trait` : '',
      indexedPrefix ? `${indexedPrefix}_trait` : '',
      indexedPrefix ? `${indexedPrefix}_output` : '',
    ].filter(Boolean);

    const rowRoots = Array.from(
      queryAllSheetDocuments(
        `[data-reprowid="${esc}"], [data-itemid="${esc}"], .repitem[data-reprowid="${esc}"], .repitem[data-itemid="${esc}"]`
      )
    );
    for (const rowEl of rowRoots) {
      const rollBtn =
        rowEl.querySelector('button[name="roll_output"][type="roll"]') ||
        rowEl.querySelector('button[type="roll"]') ||
        rowEl.querySelector('button[name^="roll_"]') ||
        rowEl.querySelector('button[name*="roll"]');
      if (isElementNode(rollBtn)) {
        if (clickOwnedSheetNode(rollBtn, char)) return true;
      }
    }

    for (const attrName of attrCandidates) {
      const model = getCharAttrModel(char, attrName);
      if (!model) continue;

      const raw = String(model.get('current') || '').trim();
      if (looksLikeRollPayload(raw)) {
        sendCommand(raw);
        return true;
      }

      if (!raw) continue;
      sendCommand(`@{${char.get('name')}|${attrName}}`);
      return true;
    }

    const buttonSelectors = [
      `button[name="roll_repeating_traits_${esc}_rollTrait"]`,
      `button[name="roll_repeating_traits_${esc}_rolltrait"]`,
      `button[name="roll_repeating_traits_${esc}_roll_trait"]`,
      `button[name="roll_repeating_traits_${esc}_trait"]`,
      `button[name="roll_repeating_traits_${esc}_output"]`,
      rowIndex >= 0 ? `button[name="roll_repeating_traits_$${rowIndex}_rollTrait"]` : '',
      rowIndex >= 0 ? `button[name="roll_repeating_traits_$${rowIndex}_rolltrait"]` : '',
      rowIndex >= 0 ? `button[name="roll_repeating_traits_$${rowIndex}_roll_trait"]` : '',
      rowIndex >= 0 ? `button[name="roll_repeating_traits_$${rowIndex}_trait"]` : '',
      rowIndex >= 0 ? `button[name="roll_repeating_traits_$${rowIndex}_output"]` : '',
      `button[name*="repeating_traits_${esc}"][name*="roll"]`,
      `[data-reprowid="${esc}"] button[name="roll_output"][type="roll"]`,
      `[data-reprowid="${esc}"] button[name*="rollTrait"]`,
      `[data-reprowid="${esc}"] button[type="roll"]`,
      `[data-itemid="${esc}"] button[name="roll_output"][type="roll"]`,
      `[data-itemid="${esc}"] button[name*="rollTrait"]`,
      `[data-itemid="${esc}"] button[type="roll"]`,
      `.repitem[data-reprowid="${esc}"] button[name="roll_output"][type="roll"]`,
      `.repitem[data-reprowid="${esc}"] button[type="roll"]`,
      `.repitem[data-itemid="${esc}"] button[name="roll_output"][type="roll"]`,
      `.repitem[data-itemid="${esc}"] button[type="roll"]`,
      `button[name*="${esc}"][name*="rollTrait"]`,
      `button[name*="${esc}"][name*="output"]`,
    ].filter(Boolean);

    for (const selector of buttonSelectors) {
      const btn = querySheetDocument(selector);
      if (!(isElementNode(btn))) continue;
      if (clickOwnedSheetNode(btn, char)) return true;
    }

    // Fallback: some sheets render the roll action payload into an input/textarea field.
    const inputSelectors = [
      `[name="attr_repeating_traits_${esc}_rollTrait"]`,
      `[name="attr_repeating_traits_${esc}_rolltrait"]`,
      `[name="attr_repeating_traits_${esc}_output"]`,
      `[name*="repeating_traits_${esc}"][name*="rollTrait"]`,
      `[name*="repeating_traits_${esc}"][name*="output"]`,
      `[name*="repeating_traits_${esc}"][name*="roll"]`,
    ];
    for (const selector of inputSelectors) {
      const input = querySheetDocument(selector);
      if (!(isFormControlNode(input))) continue;
      const payload = String(input.value || '').trim();
      if (!payload) continue;
      sendCommand(payload);
      return true;
    }

    // Fallback by visible trait title in the sheet DOM (legacy DD5e often uses a local roll_output button).
    const wantedName = normalizeTextToken(traitName);
    if (wantedName) {
      const titleNodes = Array.from(
        queryAllSheetDocuments(
          '.repcontainer[data-groupname="repeating_traits"] .trait .display .title,' +
            'fieldset.repeating_traits .trait .display .title,' +
            '.trait .display .title'
        )
      );
      for (const titleNode of titleNodes) {
        if (!(isElementNode(titleNode))) continue;
        const title = normalizeTextToken(titleNode.textContent || '');
        if (!title || title !== wantedName) continue;
        const rootRow =
          titleNode.closest('.repitem') ||
          titleNode.closest('.trait') ||
          titleNode.closest('[data-reprowid]') ||
          titleNode.closest('[data-itemid]');
        if (!(isElementNode(rootRow))) continue;
        const rollBtn =
          rootRow.querySelector('button[name="roll_output"][type="roll"]') ||
          rootRow.querySelector('button[type="roll"]') ||
          rootRow.querySelector('button[name^="roll_"]');
        if (isElementNode(rollBtn)) {
          if (clickOwnedSheetNode(rollBtn, char)) return true;
        }
      }
    }

    // Last fallback: try explicit repeating_traits abilities on the character.
    const abilityNames = new Set(
      (char?.abilities?.models || [])
        .map((model) => String(model?.get?.('name') || '').trim())
        .filter(Boolean)
    );
    const abilityCandidates = [
      `repeating_traits_${rid}_output`,
      `repeating_traits_${rid}_roll_output`,
      preferredAttr,
      `repeating_traits_${rid}_rollTrait`,
      `repeating_traits_${rid}_rolltrait`,
      `repeating_traits_${rid}_roll_trait`,
      `repeating_traits_${rid}_trait`,
      indexedPrefix ? `${indexedPrefix}_rollTrait` : '',
      indexedPrefix ? `${indexedPrefix}_rolltrait` : '',
      indexedPrefix ? `${indexedPrefix}_roll_trait` : '',
      indexedPrefix ? `${indexedPrefix}_trait` : '',
      indexedPrefix ? `${indexedPrefix}_output` : '',
    ].filter(Boolean);

    for (const abilityName of abilityCandidates) {
      if (!abilityNames.has(abilityName)) continue;
      const cmd = buildCustomSheetActionCommand(abilityName);
      if (!cmd) continue;
      sendCommand(cmd);
      return true;
    }

    // Some legacy DD5e sheets expose trait roll actions that work via `%{char|repeating_traits_<id>_output}`
    // even when the action name is not listed in `char.abilities.models`.
    for (const abilityName of abilityCandidates) {
      const normalized = String(abilityName || '').toLowerCase();
      if (!normalized) continue;
      if (
        !normalized.endsWith('_output') &&
        !normalized.endsWith('_roll_output') &&
        !normalized.includes('_rolltrait')
      ) {
        continue;
      }
      sendCommand(`%{${char.get('name')}|${abilityName}}`);
      return true;
    }

    return false;
  }

/* ================= ROLL MODE ================= */

  function normalizeRollMode(raw) {
    const value = String(raw ?? '').toLowerCase().trim();
    if (!value) return null;

    if (value === 'disadvantage' || value === 'dis' || value === '-1') {
      return 'disadvantage';
    }

    if (value === 'advantage' || value === 'adv' || value === '1') {
      return 'advantage';
    }

    if (value === 'normal' || value === 'n' || value === '0') {
      return 'normal';
    }

    if (
      value.includes('{{disadvantage=1}}') ||
      value.includes('2d20kl1') ||
      /\bdisadvantage\b/.test(value)
    ) {
      return 'disadvantage';
    }

    if (
      value.includes('{{advantage=1}}') ||
      value.includes('2d20kh1') ||
      /\badvantage\b/.test(value)
    ) {
      return 'advantage';
    }

    if (value.includes('{{normal=1}}') || /\bnormal\b/.test(value)) {
      return 'normal';
    }

    return null;
  }

  function modeFromToggleClass(el) {
    if (!el) return null;

    if (el.classList.contains('toggle-left')) return 'advantage';
    if (el.classList.contains('toggle-center')) return 'normal';
    if (el.classList.contains('toggle-right')) return 'disadvantage';

    const holder = el.closest('.toggle-left, .toggle-center, .toggle-right');
    if (!holder) return null;
    if (holder.classList.contains('toggle-left')) return 'advantage';
    if (holder.classList.contains('toggle-center')) return 'normal';
    if (holder.classList.contains('toggle-right')) return 'disadvantage';

    return null;
  }

  function isToggleSelected(el) {
    if (!el) return false;
    if (isInputNode(el) && ['radio', 'checkbox'].includes(String(el.type).toLowerCase())) return el.checked;
    if (el.checked) return true;
    if (el.getAttribute('aria-checked') === 'true') return true;
    if (el.classList.contains('active') || el.classList.contains('checked')) return true;
    if (el.classList.contains('is-active') || el.classList.contains('selected')) return true;
    if (el.closest('.active, .checked, .is-active, .selected')) return true;
    return false;
  }

  function detectRollModeFromSheetDom() {
    const owner = getCharacterId(getSelectedChar());
    const toggles = roll20OwnedSheetNodes(getSheetDocuments(), '[name="attr_advantagetoggle"]', owner);
    if (!toggles.length) return null;
    const modes = new Set();

    for (const el of toggles) {
      if (!isToggleSelected(el)) continue;

      const classMode = modeFromToggleClass(el);
      if (classMode) { modes.add(classMode); continue; }

      const selectedValueMode = normalizeRollMode(
        el.value ||
          el.getAttribute('value') ||
          el.getAttribute('data-value') ||
          el.getAttribute('data-state')
      );
      if (selectedValueMode) modes.add(selectedValueMode);
    }

    // Conflicting controls cannot establish a unique mode; use model fallback.
    return modes.size === 1 ? [...modes][0] : null;
  }

  function detectRollModeFromCharacterAttr() {
    const char = getSelectedChar();
    const attrs = char?.attribs?.models || [];
    const advAttr = attrs.find((a) => a.get('name') === 'advantagetoggle');
    const rtypeAttr = attrs.find((a) => a.get('name') === 'rtype');

    const advValue = advAttr ? String(advAttr.get('current') ?? '') : '';
    const rtypeValue = rtypeAttr ? String(rtypeAttr.get('current') ?? '') : '';

    if (rtypeValue.includes('@{advantagetoggle}')) {
      return normalizeRollMode(advValue);
    }

    return normalizeRollMode(rtypeValue) || normalizeRollMode(advValue);
  }

  function detectRollMode() {
    return detectRollModeFromSheetDom() || detectRollModeFromCharacterAttr() || normalizeRollMode(ROLL_MODE) || 'normal';
  }

  function updateRollModeVisual() {
    if (HUD_REACT_VIEW) {
      HUD_REACT_VIEW.updateToolbar(root,{rollMode:ROLL_MODE});
      return;
    }
    const buttons = document.querySelectorAll('#tm-stats-grid .mode-btn');
    buttons.forEach((btn) => {
      const active = btn.dataset.rollMode === ROLL_MODE;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function setAdvantageMode(mode) {
    const char = getSelectedChar();
    const toggles = Array.from(queryAllSheetDocuments('[name="attr_advantagetoggle"]'));
    if (!toggles.length) return setRollModeByCharacterAttrs(mode);

    const className =
      mode === 'advantage'
        ? 'toggle-left'
        : mode === 'normal'
          ? 'toggle-center'
          : 'toggle-right';

    let changed = false;

    for (const el of toggles) {
      if (el.classList.contains(className)) {
        changed = clickOwnedSheetNode(el, char) || changed;
        continue;
      }

      const holder = el.closest(`.${className}`);
      if (holder) {
        changed = clickOwnedSheetNode(holder, char) || changed;
      }
    }

    if (changed) return true;

    for (const el of toggles) {
      const valueMode = normalizeRollMode(
        el.value ||
          el.getAttribute('value') ||
          el.getAttribute('data-value') ||
          el.getAttribute('data-state')
      );

      if (valueMode === mode) {
        changed = clickOwnedSheetNode(el, char) || changed;
      }
    }

    if (changed) return true;

    const fallbackIndex = mode === 'advantage' ? 0 : mode === 'normal' ? 1 : 2;
    if (toggles[fallbackIndex]) {
      return clickOwnedSheetNode(toggles[fallbackIndex], char);
    }

    return setRollModeByCharacterAttrs(mode);
  }

  function setRollMode(mode, syncSheet) {
    const normalized = normalizeRollMode(mode) || 'normal';
    ROLL_MODE = normalized;
    localStorage.setItem('tm_roll_mode', ROLL_MODE);
    updateRollModeVisual();

    if (syncSheet) {
      const changedDom = setAdvantageMode(ROLL_MODE);
      if (!changedDom) {
        setRollModeByCharacterAttrs(ROLL_MODE);
      }
      hudLater(syncRollModeFromSheet, 700);
    }
  }

  function syncRollModeFromSheet() {
    if (HUD_DISPOSED || !getSelectedChar()) return;
    const detected = detectRollModeFromSheetDom() || detectRollModeFromCharacterAttr();
    if (!detected) return;
    if (detected !== ROLL_MODE) {
      ROLL_MODE = detected;
      localStorage.setItem('tm_roll_mode', ROLL_MODE);
    }
    updateRollModeVisual();
  }

  function getCharAttrModel(char, name) {
    return roll20FindAttribute(char, name);
  }

  function setCharAttrValue(char, name, value) {
    // Check access again at the time of writing, including delayed callbacks.
    if (!char || !getAvailableCharacters().includes(char) || getSelectedChar() !== char) return false;
    const changed = roll20WriteAttribute(char, name, value);
    if (changed) invalidateRepeatingSectionCacheForAttrName(char, name);
    return changed;
  }

  function buildAdvantageFormula(mode, currentRaw) {
    let formula = String(currentRaw || '').trim();
    if (!formula) formula = '{{query=1}} {{normal=1}} {{r2=[[0d20';

    const modeToken =
      mode === 'advantage'
        ? '{{advantage=1}}'
        : mode === 'disadvantage'
          ? '{{disadvantage=1}}'
          : '{{normal=1}}';

    formula = formula.replace(
      /\{\{advantage=1\}\}|\{\{normal=1\}\}|\{\{disadvantage=1\}\}/g,
      modeToken
    );

    if (mode === 'normal') {
      formula = formula.replace(/\{\{r2=\[\[\s*(?:@\{d20\}|1d20|2d20)[^}]*/i, '{{r2=[[0d20');
      if (!/\{\{r2=\[\[0d20/i.test(formula)) {
        formula += ' {{r2=[[0d20';
      }
    } else {
      formula = formula.replace(/\{\{r2=\[\[\s*0d20[^}]*/i, '{{r2=[[@{d20}');
      if (!/\{\{r2=\[\[@\{d20\}/i.test(formula)) {
        formula += ' {{r2=[[@{d20}';
      }
    }

    return formula.replace(/\s{2,}/g, ' ').trim();
  }

  function setRollModeByCharacterAttrs(mode) {
    const char = getSelectedChar();
    if (!char) return false;

    const advAttr = getCharAttrModel(char, 'advantagetoggle');
    const rtypeAttr = getCharAttrModel(char, 'rtype');
    const seed = advAttr?.get('current') || rtypeAttr?.get('current') || '';
    const nextAdv = buildAdvantageFormula(mode, seed);

    const okAdv = setCharAttrValue(char, 'advantagetoggle', nextAdv);
    const okRtype = setCharAttrValue(char, 'rtype', '@{advantagetoggle}');

    return Boolean(okAdv || okRtype);
  }

/* ================= HP ================= */

  function parseIntSafe(value, fallback) {
    const n = Number.parseInt(String(value ?? '').trim(), 10);
    return Number.isFinite(n) ? n : fallback;
  }

  function formatHpValue(value) {
    if (value === null || value === undefined) return '--';
    const raw = String(value).trim();
    if (!raw) return '--';
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? String(parsed) : '--';
  }

  function isNpcSheetCharacter(char) {
    return getCharacterSheetType(char) === 'npc';
  }

  function getPreferredHpAttrModel(char) {
    if (!char) return null;
    if (isNpcSheetCharacter(char)) {
      return getCharAttrModel(char, 'npc_hp') || getCharAttrModel(char, 'hp');
    }
    return getCharAttrModel(char, 'hp') || getCharAttrModel(char, 'npc_hp');
  }

  function getPreferredHpAttrName(char) {
    return isNpcSheetCharacter(char) ? 'npc_hp' : 'hp';
  }

  function getPreferredAcAttrModel(char) {
    if (!char) return null;
    if (isNpcSheetCharacter(char)) {
      return getCharAttrModel(char, 'npc_ac') || getCharAttrModel(char, 'ac');
    }
    return getCharAttrModel(char, 'ac') || getCharAttrModel(char, 'npc_ac');
  }

  function getPreferredHpMaxValue(char, hpAttr = null) {
    const baseHpAttr = hpAttr || getPreferredHpAttrModel(char);
    const fromHpMax = parseIntSafe(baseHpAttr?.get('max'), NaN);
    if (Number.isFinite(fromHpMax)) return fromHpMax;

    if (isNpcSheetCharacter(char)) {
      const npcHpBase = getCharAttrModel(char, 'npc_hpbase');
      const fromNpcBaseCurrent = parseIntSafe(npcHpBase?.get('current'), NaN);
      if (Number.isFinite(fromNpcBaseCurrent)) return fromNpcBaseCurrent;
      const fromNpcBaseMax = parseIntSafe(npcHpBase?.get('max'), NaN);
      if (Number.isFinite(fromNpcBaseMax)) return fromNpcBaseMax;
    }

    const hpMaxAttr = getCharAttrModel(char, 'hp_max');
    const fromHpMaxAttr = parseIntSafe(hpMaxAttr?.get('current'), NaN);
    if (Number.isFinite(fromHpMaxAttr)) return fromHpMaxAttr;

    return NaN;
  }

  function getMjSelectedTokenModel() {
    return getConfirmedMjTokenModel();
  }

  function getMjSelectedTokenHpState() {
    const tokenModel = getMjSelectedTokenModel();
    if (!tokenModel) return null;

    const current = roll20ReadBarInteger(tokenModel, 'bar3_value');

    return {
      tokenModel,
      hasCurrent: Number.isFinite(current),
      current,
      max: roll20ReadBarInteger(tokenModel, 'bar3_max'),
    };
  }

  function adjustSelectedTokenHpCurrent(delta) {
    if (!isCurrentPlayerGm()) return false;
    // In MJ mode never fall back to a sheet write for an absent, ambiguous or unreadable token.
    const tokenState = getMjSelectedTokenHpState();
    const token = tokenState?.tokenModel;
    if (!token || !tokenState.hasCurrent || token !== LAST_RENDERED_HP_TOKEN) {
      setHudSyncStatus('warn', 'Selection token non confirmee ou PV indisponibles');
      return true;
    }

    const char = getCharacterFromSelectedToken();
    const tokenMax = tokenState.max;
    const max = Number.isFinite(tokenMax) ? tokenMax : char ? getPreferredHpMaxValue(char, getPreferredHpAttrModel(char)) : NaN;
    let next = Math.max(0, tokenState.current + delta);
    if (Number.isFinite(max)) next = Math.min(next, Math.max(0, max));

    if (getConfirmedMjTokenModel() !== token) return true;
    if (setGraphicField(token, 'bar3_value', String(next))) {
      try {
        if (getConfirmedMjTokenModel() === token && typeof token.save === 'function') token.save();
      } catch (error) {
        pushHudDebugEvent('token:save-error', { error: String(error) }, { dedupeMs: 0 });
        setHudSyncStatus('warn', 'Echec sauvegarde token');
      }
    }
    return true;
  }

  function getHpState() {
    const char = getSelectedChar();
    const tokenHpState = getMjSelectedTokenHpState();
    if (!char && !tokenHpState) {
      return { max: '--', current: '--', temp: '--', ca: '--', dv: '--' };
    }

    const hpAttr = char ? getPreferredHpAttrModel(char) : null;
    const hpTempAttr = char ? getCharAttrModel(char, 'hp_temp') : null;
    const acAttr = char ? getPreferredAcAttrModel(char) : null;
    const hitDiceAttr = char ? getHitDiceAttrModel(char) : null;

    const sheetMax = char ? getPreferredHpMaxValue(char, hpAttr) : null;
    const maxRaw = Number.isFinite(tokenHpState?.max) ? Math.max(0, tokenHpState.max) : sheetMax;
    const currentRaw = isCurrentPlayerGm() ? (tokenHpState?.hasCurrent ? tokenHpState.current : null) : hpAttr ? hpAttr.get('current') : null;
    const tempRaw = hpTempAttr ? hpTempAttr.get('current') : null;
    const caRaw = acAttr ? acAttr.get('current') : null;
    const dvRaw = hitDiceAttr ? hitDiceAttr.get('current') : null;

    return {
      max: formatHpValue(maxRaw),
      current: formatHpValue(currentRaw),
      temp: formatHpValue(tempRaw),
      ca: formatHpValue(caRaw),
      dv: formatHpValue(dvRaw),
    };
  }

  function getHitDiceAttrModel(char) {
    return (
      getCharAttrModel(char, 'hit_dice') ||
      getCharAttrModel(char, 'hitdice') ||
      getCharAttrModel(char, 'hit_dice_current')
    );
  }

  function enforceCurrentHpCap() {
    const char = getSelectedChar();
    if (!char) return;
    if (isCurrentPlayerGm()) return;

    const hpAttr = getPreferredHpAttrModel(char);
    const maxValue = getPreferredHpMaxValue(char, hpAttr);
    if (!Number.isFinite(maxValue)) return;

    const currentValue = parseIntSafe(hpAttr?.get('current'), NaN);
    if (!Number.isFinite(currentValue)) return;
    if (currentValue <= maxValue) return;

    if (hpAttr) setCharAttrValue(char, String(hpAttr.get('name')), String(maxValue));
  }

  function updateVitalCell(type, label, value) {
    const cell = root.querySelector(`[data-hp-value="${type}"], [data-vital-value="${type}"]`);
    if (!cell) return;
    const numberEl = cell.querySelector('.hp-number');
    if (numberEl) {
      numberEl.textContent = value;
    } else {
      cell.textContent = value;
    }
    cell.dataset.label = `${label} : ${value}`;
  }

  function renderHpState() {
    enforceCurrentHpCap();
    const hp = getHpState();
    LAST_RENDERED_HP_CHAR = getSelectedChar();
    LAST_RENDERED_HP_TOKEN = getConfirmedMjTokenModel();
    if (HUD_REACT_VIEW) {
      HUD_REACT_VIEW.updateToolbar(root, { hp });
      return;
    }
    updateVitalCell('max', 'HP Max', hp.max);
    updateVitalCell('current', 'HP Current', hp.current);
    updateVitalCell('temp', 'HP Temp', hp.temp);
    updateVitalCell('ca', 'CA', hp.ca);
    updateVitalCell('dv', 'DV', hp.dv);
  }

  function adjustHpValue(target, delta) {
    if (getSelectedChar() !== LAST_RENDERED_HP_CHAR || getConfirmedMjTokenModel() !== LAST_RENDERED_HP_TOKEN) {
      renderHpState();
      setHudSyncStatus('warn', 'Cible modifiee : verifier le HUD avant action');
      return;
    }
    if (target === 'current' && adjustSelectedTokenHpCurrent(delta)) {
      renderHpState();
      return;
    }

    const char = getSelectedChar();
    if (!char) return;

    let attrName = getPreferredHpAttrName(char);
    let attr = null;

    if (target === 'temp') {
      attrName = 'hp_temp';
      attr = getCharAttrModel(char, attrName);
    } else if (target === 'dv') {
      attrName = 'hit_dice';
      attr = getHitDiceAttrModel(char);
    } else {
      attr = getPreferredHpAttrModel(char);
    }

    const current = parseIntSafe(attr?.get('current'), 0);
    let next = Math.max(0, current + delta);

    if (target === 'current') {
      const maxValue = getPreferredHpMaxValue(char, attr);
      if (Number.isFinite(maxValue)) {
        next = Math.min(next, maxValue);
      }
    }

    if (target === 'dv') {
      const maxValue = parseIntSafe(attr?.get('max'), NaN);
      if (Number.isFinite(maxValue)) {
        next = Math.min(next, maxValue);
      }
    }

    setCharAttrValue(char, attr ? String(attr.get('name')) : attrName, String(next));

    renderHpState();
  }

/* ================= RESOURCES ================= */

  function getAttrCurrentValue(char, name) {
    const model = getCharAttrModel(char, name);
    return model ? String(model.get('current') || '').trim() : '';
  }

  function normalizeTextToken(raw) {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function inferResetTypeFromText(raw) {
    const v = normalizeTextToken(raw);
    if (!v) return '';

    const compact = v.replace(/\s+/g, '');
    const shortTokens = new Set(['short', 'shortrest', 'reposcourt', 'court', 'sr', 's', '1']);
    const longTokens = new Set(['long', 'longrest', 'reposlong', 'lr', 'l', '2']);

    if (shortTokens.has(v) || shortTokens.has(compact)) return 'short';
    if (longTokens.has(v) || longTokens.has(compact)) return 'long';

    if (/\bshort\b/.test(v) || /\bcourt\b/.test(v)) return 'short';
    if (/\blong\b/.test(v)) return 'long';

    return '';
  }

  function isExplicitNoResetValue(raw) {
    const v = normalizeTextToken(raw);
    return (
      v === '0' ||
      v === 'false' ||
      v === 'off' ||
      v === 'none' ||
      v === 'no' ||
      v === 'aucun' ||
      v === 'aucune' ||
      v === 'n/a' ||
      v === 'na' ||
      v === '-' ||
      v === 'null'
    );
  }

  function isExplicitYesValue(raw) {
    const v = normalizeTextToken(raw);
    return (
      v === '1' ||
      v === 'true' ||
      v === 'on' ||
      v === 'yes' ||
      v === 'oui' ||
      v === 'enabled' ||
      v === 'active' ||
      v === 'checked'
    );
  }

  function isLikelyResourceBase(base) {
    const b = normalizeResourceBaseKey(base);
    if (!b || !/resource/i.test(b)) return false;
    if (
      /(?:_|^)(?:name|max|total|maximum|current|value|count|qty|amount|reset|recharge|recovery|recover|rest|refresh|uses|enabled|active|flag|mod|type)$/i.test(
        b
      )
    ) return false;
    return true;
  }

  const RESOURCE_VALUE_TOKENS = [
    'value',
    'current',
    'uses',
    'qty',
    'count',
    'amount',
  ];

  const RESOURCE_MAX_TOKENS = ['max', 'total', 'maximum'];

  const RESOURCE_META_TOKENS = [
    ...RESOURCE_VALUE_TOKENS,
    ...RESOURCE_MAX_TOKENS,
    'recovery_period',
    'uses_recovery',
    'uses_reset',
    'short_rest',
    'long_rest',
    'recharge',
    'recovery',
    'recover',
    'refresh',
    'reset',
    'rest',
    'name',
    'short',
    'long',
    'sr',
    'lr',
  ];

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function normalizeResourceBaseKey(base) {
    const raw = String(base || '').trim();
    if (!raw) return '';
    return raw
      .replace(/((?:^|_)resource)_?(\d+)$/i, '$1_$2')
      .replace(/_{2,}/g, '_');
  }

  function parseResourceAttrParts(attrName) {
    const name = String(attrName || '').trim();
    if (!name || !/resource/i.test(name)) return null;

    for (const token of RESOURCE_META_TOKENS) {
      const tokenRx = escapeRegExp(token);

      let m = name.match(new RegExp(`^(.*)_${tokenRx}$`, 'i'));
      if (m && isLikelyResourceBase(m[1])) {
        return { base: normalizeResourceBaseKey(m[1]), token, attr: name };
      }

      m = name.match(new RegExp(`^(.*)_${tokenRx}_(.+)$`, 'i'));
      if (m) {
        const candidate = `${m[1]}_${m[2]}`;
        if (isLikelyResourceBase(candidate)) {
          return { base: normalizeResourceBaseKey(candidate), token, attr: name };
        }
      }

      m = name.match(new RegExp(`^(.*)_${tokenRx}(\\d+)$`, 'i'));
      if (m) {
        const candidate = `${m[1]}_${m[2]}`;
        if (isLikelyResourceBase(candidate)) {
          return { base: normalizeResourceBaseKey(candidate), token, attr: name };
        }
      }
    }

    if (isLikelyResourceBase(name)) {
      return { base: normalizeResourceBaseKey(name), token: 'value', attr: name };
    }
    return null;
  }

  function extractResourceBaseFromAttrName(attrName) {
    return parseResourceAttrParts(attrName)?.base || '';
  }

  function getResourceSortMeta(base) {
    const lower = String(base || '').toLowerCase();
    let group = 2;
    if (lower.startsWith('class_resource')) group = 0;
    else if (lower.startsWith('other_resource')) group = 1;

    const m = lower.match(/(?:_|)(\d+)$/);
    const index = m ? parseIntSafe(m[1], 1) : 1;
    return { group, index, lower };
  }

  function makeResourceFallbackName(base) {
    const lower = String(base || '').toLowerCase();
    if (lower === 'class_resource') return 'Ressource de Classe';
    if (lower === 'other_resource') return 'Autres Ressources';

    const classMatch = lower.match(/^class_resource_?(\d+)$/);
    if (classMatch) return `Ressource de Classe ${classMatch[1]}`;

    const otherMatch = lower.match(/^other_resource_?(\d+)$/);
    if (otherMatch) return `Autres Ressources ${otherMatch[1]}`;

    return String(base || '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (m) => m.toUpperCase());
  }

  function discoverResourceDefs(char) {
    const attrs = char?.attribs?.models || [];
    const names = attrs
      .map((attr) => String(attr.get('name') || '').trim())
      .filter(Boolean);
    const defMap = new Map();

    function ensureDef(base) {
      const normalized = normalizeResourceBaseKey(base);
      if (!normalized) return null;
      if (!defMap.has(normalized)) {
        defMap.set(normalized, {
          key: normalized,
          fallbackName: makeResourceFallbackName(normalized),
          valueAttr: normalized,
          maxAttr: `${normalized}_max`,
          nameAttr: `${normalized}_name`,
        });
      }
      return defMap.get(normalized);
    }

    ensureDef('class_resource');
    ensureDef('other_resource');

    names.forEach((name) => {
      const m = name.match(/^(class_resource|other_resource)_?(\d+)(?:_|$)/i);
      if (!m) return;
      ensureDef(`${m[1]}_${m[2]}`);
    });

    names.forEach((name) => {
      const parsed = parseResourceAttrParts(name);
      if (!parsed) return;

      const def = ensureDef(parsed.base);
      if (parsed.token === 'name') def.nameAttr = name;
      if (RESOURCE_MAX_TOKENS.includes(parsed.token)) def.maxAttr = name;
      if (RESOURCE_VALUE_TOKENS.includes(parsed.token)) def.valueAttr = name;
    });

    // Explicit support for DD5e Legacy repeating_resource left/right rows.
    names.forEach((name) => {
      const m = name.match(/^repeating_resource_([^_]+)_resource_(left|right)(?:_(.+))?$/i);
      if (!m) return;
      const rowId = m[1];
      const side = m[2].toLowerCase();
      const field = String(m[3] || '').toLowerCase();
      const def = ensureDef(`repeating_resource_${rowId}_resource_${side}`);
      if (!def) return;

      if (!field) {
        def.valueAttr = name;
        return;
      }

      if (field === 'name') {
        def.nameAttr = name;
        return;
      }

      if (RESOURCE_MAX_TOKENS.includes(field)) {
        def.maxAttr = name;
        return;
      }

      if (RESOURCE_VALUE_TOKENS.includes(field) || field === side) {
        def.valueAttr = name;
      }
    });

    return Array.from(defMap.values())
      .filter((def) => isLikelyResourceBase(def.key))
      .filter(
        (def) =>
          names.includes(def.valueAttr) ||
          names.includes(def.nameAttr) ||
          names.includes(def.maxAttr) ||
          names.some((name) => extractResourceBaseFromAttrName(name) === def.key)
      )
      .sort((a, b) => {
        const sa = getResourceSortMeta(a.key);
        const sb = getResourceSortMeta(b.key);
        if (sa.group !== sb.group) return sa.group - sb.group;
        if (sa.index !== sb.index) return sa.index - sb.index;
        return sa.lower.localeCompare(sb.lower);
      });
  }

  function detectResourceResetType(char, prefix) {
    const staticCandidates = [
      `${prefix}_reset`,
      `${prefix}_recharge`,
      `${prefix}_recovery`,
      `${prefix}_recovery_period`,
      `${prefix}_recover`,
      `${prefix}_rest`,
      `${prefix}_refresh`,
      `${prefix}_uses_reset`,
      `${prefix}_uses_recovery`,
      `${prefix}_short_rest`,
      `${prefix}_shortrest`,
      `${prefix}_short`,
      `${prefix}_sr`,
      `${prefix}_long_rest`,
      `${prefix}_longrest`,
      `${prefix}_long`,
      `${prefix}_lr`,
    ];

    const dynamicCandidates = (char?.attribs?.models || [])
      .map((attr) => String(attr.get('name') || '').trim())
      .filter(Boolean)
      .filter((name) => extractResourceBaseFromAttrName(name) === prefix)
      .filter((name) => /(reset|recharge|recover|recovery|rest|refresh|uses|short|long|sr|lr)/i.test(name));

    const candidates = [...new Set([...staticCandidates, ...dynamicCandidates])];

    for (const name of candidates) {
      const model = getCharAttrModel(char, name);
      if (!model) continue;

      const raw = String(model.get('current') || '').trim();
      if (!raw) continue;

      const loweredName = name.toLowerCase();

      if (/(?:^|_)(?:short|court|sr)(?:_|$)/.test(loweredName)) {
        if (isExplicitYesValue(raw)) return 'short';
      }

      if (/(?:^|_)(?:long|lr)(?:_|$)/.test(loweredName)) {
        if (isExplicitYesValue(raw)) return 'long';
      }

      if (isExplicitNoResetValue(raw)) continue;

      const type = inferResetTypeFromText(raw);
      if (type) return type;
    }

    return '';
  }

  function getResourcesState() {
    const char = getSelectedChar();
    if (!char) return [];

    const defs = discoverResourceDefs(char);
    const items = [];

    defs.forEach((def) => {
      const valueRaw = getAttrCurrentValue(char, def.valueAttr);
      const maxRaw = getAttrCurrentValue(char, def.maxAttr);
      const nameRaw = getAttrCurrentValue(char, def.nameAttr);
      if (!nameRaw) return;

      const sortMeta = getResourceSortMeta(def.key);
      items.push({
        key: def.key,
        label: nameRaw,
        value: valueRaw ? formatHpValue(valueRaw) : '0',
        max: formatHpValue(maxRaw),
        valueAttr: def.valueAttr,
        maxAttr: def.maxAttr,
        resetType: detectResourceResetType(char, def.key),
        sortRank: sortMeta.group * 1000 + sortMeta.index,
      });
    });

    // Explicit pass for DD5e repeating_resource rows (left/right blocks).
    const repRows = getRepeatingSectionRows(char, 'repeating_resource');
    repRows.forEach((row, rowIndex) => {
      ['left', 'right'].forEach((side, sideIndex) => {
        const nameField =
          pickRowFieldKey(row.fields, [
            `resource_${side}_name`,
            `${side}_name`,
            `resource${side}_name`,
          ]) || '';
        const valueField =
          pickRowFieldKey(row.fields, [
            `resource_${side}`,
            `${side}`,
            `resource${side}`,
          ]) || `resource_${side}`;
        const maxField =
          pickRowFieldKey(row.fields, [
            `resource_${side}_max`,
            `${side}_max`,
            `resource_${side}_total`,
            `${side}_total`,
            `resource${side}_max`,
          ]) || '';
        const resetField =
          pickRowFieldKey(row.fields, [
            `resource_${side}_reset`,
            `${side}_reset`,
            `resource_${side}_recovery`,
            `${side}_recovery`,
            `resource_${side}_recharge`,
            `${side}_recharge`,
          ]) || '';

        const label = String(nameField ? row.fields[nameField] : '').trim();
        if (!label) return;

        const valueRaw = String(valueField ? row.fields[valueField] : '').trim();
        const maxRaw = String(maxField ? row.fields[maxField] : '').trim();
        const resetRaw = String(resetField ? row.fields[resetField] : '').trim();
        const resetPrefix = `repeating_resource_${row.rowId}_resource_${side}`;

        items.push({
          key: `${resetPrefix}_item`,
          label,
          value: valueRaw ? formatHpValue(valueRaw) : '0',
          max: formatHpValue(maxRaw),
          valueAttr: `repeating_resource_${row.rowId}_${valueField}`,
          maxAttr: maxField ? `repeating_resource_${row.rowId}_${maxField}` : '',
          resetType: inferResetTypeFromText(resetRaw) || detectResourceResetType(char, resetPrefix),
          sortRank: 5000 + rowIndex * 2 + sideIndex,
        });
      });
    });

    const dedupByValueAttr = new Map();
    items.forEach((item) => {
      const key = item.valueAttr || item.key;
      if (!key) return;
      dedupByValueAttr.set(key, item);
    });

    return Array.from(dedupByValueAttr.values())
      .sort((a, b) => (a.sortRank || 999999) - (b.sortRank || 999999))
      .map((item) => ({
        key: item.key,
        label: item.label,
        value: item.value,
        max: item.max,
        valueAttr: item.valueAttr,
        maxAttr: item.maxAttr,
        resetType: item.resetType,
      }));
  }

  const CURRENCY_FIELDS = [
    { key: 'gp', label: 'PO', attrs: ['po', 'gp'] },
    { key: 'sp', label: 'PA', attrs: ['pa', 'sp'] },
    { key: 'ep', label: 'PE', attrs: ['pe', 'ep'] },
    { key: 'cp', label: 'PC', attrs: ['pc', 'cp'] },
    { key: 'pp', label: 'PP', attrs: ['pp'] },
  ];

  function resolveCurrencyAttrName(char, key) {
    const field = CURRENCY_FIELDS.find((f) => f.key === key);
    if (!field) return key;

    for (const attrName of field.attrs) {
      if (getCharAttrModel(char, attrName)) return attrName;
    }

    return field.attrs[0] || key;
  }

  function getCurrencyValue(char, key) {
    const field = CURRENCY_FIELDS.find((f) => f.key === key);
    if (!field || !char) return 0;

    for (const attrName of field.attrs) {
      const model = getCharAttrModel(char, attrName);
      if (!model) continue;
      const parsed = parseIntSafe(model.get('current'), 0);
      return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    }

    return 0;
  }

  function getCurrencyState() {
    const char = getSelectedChar();
    const items = CURRENCY_FIELDS.map((field) => {
      const value = char ? getCurrencyValue(char, field.key) : 0;
      const writeAttr = char ? resolveCurrencyAttrName(char, field.key) : field.attrs[0];
      return { ...field, value, writeAttr };
    });

    const values = Object.fromEntries(items.map((item) => [item.key, item.value]));
    const totalPo = values.gp + values.sp / 10 + values.ep / 2 + values.cp / 100 + values.pp * 10;

    return { items, totalPo };
  }

  function formatPoTotal(value) {
    const rounded = Math.round((Number(value) || 0) * 100) / 100;
    return Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }

  function buildCurrencyContent() {
    const state = getCurrencyState();
    const rows = state.items
      .map(
        (item) => `
          <label class="tm-currency-row" data-label="Argent ${escapeHtml(item.label)}">
            <span class="tm-currency-code">${escapeHtml(item.label)}</span>
            <input
              class="tm-currency-input"
              data-currency-key="${escapeHtml(item.key)}"
              data-currency-attr="${escapeHtml(item.writeAttr)}"
              value="${escapeHtml(item.value)}"
              inputmode="numeric"
              autocomplete="off"
              spellcheck="false">
          </label>
        `
      )
      .join('');

    return `
      <div class="tm-mod-cat tm-currency-cat">
        <div class="tm-mod-title">Argent</div>
        <div class="tm-currency-grid">${rows}</div>
        <div class="tm-currency-total">Total PO : ${escapeHtml(formatPoTotal(state.totalPo))}</div>
      </div>
    `;
  }

  function buildCurrencyPanelContent() {
    return `
      <div class="tm-mods-wrap">
        ${buildCurrencyContent()}
      </div>
    `;
  }

  function commitCurrencyInput(input) {
    if (!currentPopup || !currentPopup.contains(input) || CURRENT_POPUP_CHAR !== getSelectedChar()) return;
    const key = String(input?.dataset?.currencyKey || '').trim();
    if (!key) return;

    const parsed = parseIntSafe(input.value, 0);
    const next = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
    input.value = String(next);

    const char = getSelectedChar();
    if (!char) return;
    const targetAttr = resolveCurrencyAttrName(char, key);
    setCharAttrValue(char, targetAttr, String(next));

    const field = CURRENCY_FIELDS.find((f) => f.key === key);
    if (field) {
      field.attrs.forEach((attrName) => {
        if (attrName === targetAttr) return;
        if (!getCharAttrModel(char, attrName)) return;
        setCharAttrValue(char, attrName, String(next));
      });
    }

    if (currentSection === 'currency' && currentPopup) {
      refreshOpenPopupContent('currency', { force: true });
    }
  }

  function adjustResourceValue(valueAttr, maxAttr, delta) {
    const char = getSelectedChar();
    if (!char || !valueAttr) return;
    if (CURRENT_POPUP_CHAR !== char) {
      refreshOpenPopupContent('resource', { force: true });
      setHudSyncStatus('warn', 'Cible modifiee : verifier le panneau avant action');
      return;
    }

    const valueModel = getCharAttrModel(char, valueAttr);
    const current = parseIntSafe(valueModel?.get('current'), 0);
    let next = Math.max(0, current + delta);

    const maxModel = maxAttr ? getCharAttrModel(char, maxAttr) : null;
    const maxValue = parseIntSafe(maxModel?.get('current'), NaN);
    if (Number.isFinite(maxValue)) {
      next = Math.min(next, maxValue);
    }

    setCharAttrValue(char, valueModel ? String(valueModel.get('name')) : valueAttr, String(next));

    if (currentSection === 'resource' && currentPopup) {
      refreshOpenPopupContent('resource', { force: true });
    }
  }

  const RESOURCE_PANEL_MIN_WIDTH = 200;
  const RESOURCE_PANEL_MAX_WIDTH = 320;
  const RESOURCE_PANEL_BASE_WIDTH = 122;
  const RESOURCE_PANEL_CHAR_WIDTH = 6.2;

  function updateResourcePanelWidth(items = []) {
    if (!root || !root.style || typeof root.style.setProperty !== 'function') return;

    const maxLabelLength = (items || []).reduce((max, item) => {
      const len = String(item?.label || '').trim().length;
      return Math.max(max, len);
    }, 0);

    const targetWidth = RESOURCE_PANEL_BASE_WIDTH + maxLabelLength * RESOURCE_PANEL_CHAR_WIDTH;
    const clampedWidth = Math.max(
      RESOURCE_PANEL_MIN_WIDTH,
      Math.min(RESOURCE_PANEL_MAX_WIDTH, Math.round(targetWidth))
    );

    root.style.setProperty('--tm-accordion-resource-width', `${clampedWidth}px`);
  }

  function buildResourcesContent() {
    const items = getResourcesState();
    updateResourcePanelWidth(items);

    const resourcesHtml = items.length
      ? items
          .map((item) => {
            const nameClass =
              item.resetType === 'long'
                ? 'tm-resource-name is-long'
                : item.resetType === 'short'
                  ? 'tm-resource-name is-short'
                  : 'tm-resource-name';
            const qtyDisplay = item.max !== '--' ? `${item.value}/${item.max}` : item.value;
            const tooltip = escapeHtml(`${item.label} : ${qtyDisplay}`);

            return `
              <div class="tm-resource-item" data-label="${tooltip}">
                <span class="${nameClass}">${escapeHtml(item.label)}</span>
                <span class="tm-resource-qty">${escapeHtml(qtyDisplay)}</span>
                <button type="button"
                  class="tm-resource-step"
                  data-resource-attr="${escapeHtml(item.valueAttr)}"
                  data-resource-max="${escapeHtml(item.maxAttr || '')}"
                  data-resource-delta="1"
                  data-label="+1 ${escapeHtml(item.label)}">+</button>
                <button type="button"
                  class="tm-resource-step"
                  data-resource-attr="${escapeHtml(item.valueAttr)}"
                  data-resource-max="${escapeHtml(item.maxAttr || '')}"
                  data-resource-delta="-1"
                  data-label="-1 ${escapeHtml(item.label)}">-</button>
              </div>
            `;
          })
          .join('')
      : '<div class="tm-mod-empty">Aucune ressource détectée</div>';

    return `
      <div class="tm-mods-wrap">
        <div class="tm-mod-cat">
          <div class="tm-mod-title">Ressources</div>
          ${resourcesHtml}
        </div>
      </div>
    `;
  }

/* ================= GLOBAL MODIFIERS ================= */

  const GLOBAL_MOD_CONFIG = [
    {
      key: 'save',
      title: 'Sauvegarde Global',
      section: 'repeating_savemod',
      nameField: 'global_save_name',
      valueField: 'global_save_roll',
      activeField: 'global_save_active_flag',
      masterFlag: 'global_save_mod_flag',
    },
    {
      key: 'attack',
      title: 'Attaque Global',
      section: 'repeating_tohitmod',
      nameField: 'global_attack_name',
      valueField: 'global_attack_roll',
      activeField: 'global_attack_active_flag',
      masterFlag: 'global_attack_mod_flag',
    },
    {
      key: 'damage',
      title: 'Dégâts Global',
      section: 'repeating_damagemod',
      nameField: 'global_damage_name',
      valueField: 'global_damage_damage',
      extraFields: ['global_damage_type'],
      activeField: 'global_damage_active_flag',
      masterFlag: 'global_damage_mod_flag',
    },
    {
      key: 'ac',
      title: 'CA Global',
      section: 'repeating_acmod',
      nameField: 'global_ac_name',
      valueField: 'global_ac_val',
      activeField: 'global_ac_active_flag',
      masterFlag: 'global_ac_mod_flag',
    },
  ];

  function isActiveFlagValue(value) {
    const v = String(value ?? '').trim().toLowerCase();
    // Mirror DD5E Legacy sheetworker logic: active when value is not explicitly "0".
    return v !== '0';
  }

  function readRepeatingModifierRows(char, cfg) {
    const attrs = char?.attribs?.models || [];
    const repOrderAttr = `_reporder_${cfg.section}`;
    const prefix = `${cfg.section}_`;
    const rows = new Map();
    let orderedRowIds = [];

    attrs.forEach((attr) => {
      const name = attr.get('name');
      if (!name) return;

      if (name === repOrderAttr) {
        const raw = String(attr.get('current') || '');
        orderedRowIds = raw
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
        return;
      }

      if (!name.startsWith(prefix)) return;
      const tail = name.slice(prefix.length);
      const sep = tail.indexOf('_');
      if (sep === -1) return;

      const rowId = tail.slice(0, sep);
      const field = tail.slice(sep + 1);
      if (!field) return;

      if (!rows.has(rowId)) {
        rows.set(rowId, {
          rowId,
          label: '',
          value: '',
          extras: {},
          active: false,
          section: cfg.section,
          activeField: cfg.activeField,
          key: cfg.key,
          activeAttrName: `${cfg.section}_${rowId}_${cfg.activeField}`,
          masterFlag: cfg.masterFlag,
        });
      }

      const row = rows.get(rowId);
      const current = String(attr.get('current') || '').trim();

      if (field === cfg.nameField) row.label = current;
      if (field === cfg.valueField) row.value = current;
      if (field === cfg.activeField) row.active = isActiveFlagValue(current);
      if (Array.isArray(cfg.extraFields) && cfg.extraFields.includes(field)) row.extras[field] = current;
    });

    const ordered = [];
    orderedRowIds.forEach((rowId) => {
      if (!rows.has(rowId)) return;
      ordered.push(rows.get(rowId));
      rows.delete(rowId);
    });
    rows.forEach((row) => ordered.push(row));

    return ordered
      .map((row) => {
        const label = row.label || row.value || `Mod ${row.rowId.slice(0, 4)}`;
        return {
          ...row,
          label,
        };
      })
      .filter((row) => row.label);
  }

  function getGlobalModifiersState() {
    const char = getSelectedChar();
    if (!char) {
      return GLOBAL_MOD_CONFIG.map((cfg) => ({ ...cfg, items: [] }));
    }

    return GLOBAL_MOD_CONFIG.map((cfg) => ({
      ...cfg,
      items: readRepeatingModifierRows(char, cfg),
    }));
  }

  function buildGlobalModsContent() {
    const categories = getGlobalModifiersState();

    return `
      <div class="tm-mods-wrap">
        ${categories
          .map((cat) => {
            if (!cat.items.length) {
              return `
                <div class="tm-mod-cat">
                  <div class="tm-mod-title">${escapeHtml(cat.title)}</div>
                  <div class="tm-mod-empty">Aucun modificateur</div>
                </div>
              `;
            }

            return `
              <div class="tm-mod-cat">
                <div class="tm-mod-title">${escapeHtml(cat.title)}</div>
                ${cat.items
                  .map((item) => {
                    const label = escapeHtml(item.label);
                    const valueText = item.value ? escapeHtml(item.value) : '';
                    const detail = valueText ? ` (${valueText})` : '';
                    const checked = item.active ? 'checked' : '';
                    const tooltip = escapeHtml(`${cat.title} : ${item.label}`);
                    return `
                      <label class="tm-mod-item" data-label="${tooltip}" title="${label}${detail}">
                        <input type="checkbox"
                          data-mod-attr="${escapeHtml(item.activeAttrName)}"
                          data-mod-master="${escapeHtml(item.masterFlag || '')}"
                          data-mod-section="${escapeHtml(item.section || '')}"
                          data-mod-rowid="${escapeHtml(item.rowId || '')}"
                          data-mod-field="${escapeHtml(item.activeField || '')}"
                          data-mod-key="${escapeHtml(item.key || '')}"
                          ${checked}>
                        <span class="tm-mod-name">${label}</span>
                        <span class="tm-mod-value">${valueText}</span>
                      </label>
                    `;
                  })
                  .join('')}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  function buildModsContent() {
    // En PJ, ce bouton reste le panneau des modificateurs globaux.
    // En MJ, il sert de panneau rapide pour le token selectionne : traits PNJ + actions legendaires,
    // avec le rendu detaille type sorts/capacites.
    if (isCurrentPlayerGm()) {
      return buildTraitsContent();
    }
    return buildGlobalModsContent();
  }

  function setGlobalModifierActive(activeAttrName, masterFlag, active, section, rowId, field, key) {
    const char = getSelectedChar();
    if (!char || !activeAttrName) return;

    // Prefer real repeating checkbox click to trigger Roll20 sheetworkers.
    if (section && rowId && field) {
      setSheetRepeatingCheckbox(section, rowId, field, active);
    } else {
      setSheetCheckboxByAttrName(activeAttrName, active);
    }

    setCharAttrValue(char, activeAttrName, active ? '1' : '0');
    setSheetInputValueByAttrName(activeAttrName, active ? '1' : '0');

    if (masterFlag) {
      syncGlobalMasterFlags(masterFlag);
    }

    recomputeGlobalModifierDerivedAttrs(key);
    triggerNativeRecalc(key);

    // Re-apply once async updates settled (Roll20 sheet/UI latency).
    hudLater(() => {
      if (getSelectedChar() !== char) return;
      if (masterFlag) syncGlobalMasterFlags(masterFlag);
      recomputeGlobalModifierDerivedAttrs(key);
      triggerNativeRecalc(key);
      if (key === 'ac') syncArmorClassFromGlobalMods();
    }, 120);
  }

  function invalidateSheetDocumentCache() {
    SHEET_DOCUMENT_CACHE_AT = 0;
    SHEET_DOCUMENT_CACHE = [];
  }

  function getSheetDocuments(forceFresh = false) {
    const now = Date.now();
    if (!forceFresh && SHEET_DOCUMENT_CACHE.length && now - SHEET_DOCUMENT_CACHE_AT <= SHEET_DOCUMENT_CACHE_TTL_MS) {
      return SHEET_DOCUMENT_CACHE;
    }

    const docs = [];
    const seen = new Set();
    const queue = [document];

    while (queue.length) {
      const doc = queue.shift();
      if (!doc || seen.has(doc)) continue;
      seen.add(doc);
      docs.push(doc);

      let iframes = [];
      try {
        iframes = Array.from(doc.querySelectorAll('iframe'));
      } catch (_error) {
        iframes = [];
      }

      iframes.forEach((frame) => {
        try {
          const childDoc = frame.contentDocument || frame.contentWindow?.document;
          if (!childDoc || seen.has(childDoc)) return;
          queue.push(childDoc);
        } catch (_error) {}
      });
    }

    SHEET_DOCUMENT_CACHE_AT = now;
    SHEET_DOCUMENT_CACHE = docs;
    return docs;
  }

  // BEGIN GENERATED: roll20/sheets.ts
  "use strict";
  /** Explicit ownership only: no sheet title, visibility or first-frame heuristics. */
  function roll20SheetOwner(node) {
      let current = node;
      const owners = new Set();
      const visited = new Set();
      try {
          while (current && !visited.has(current)) {
              if (!current.isConnected)
                  return '';
              visited.add(current);
              for (const attr of ['data-characterid', 'data-character-id']) {
                  const owner = current.getAttribute(attr)?.trim();
                  if (owner)
                      owners.add(owner);
              }
              if (owners.size > 1)
                  return '';
              if (current.parentElement) {
                  current = current.parentElement;
              }
              else {
                  const doc = current.ownerDocument;
                  const frame = doc.defaultView?.frameElement;
                  if (frame && frame.contentDocument !== doc)
                      return '';
                  current = frame ?? null;
              }
          }
          return owners.size === 1 ? [...owners][0] : '';
      }
      catch {
          return '';
      }
  }
  function roll20OwnedSheetNodes(documents, selector, owner) {
      if (!owner)
          return [];
      const result = new Set();
      for (const doc of documents) {
          try {
              for (const node of Array.from(doc.querySelectorAll(selector))) {
                  if (roll20SheetOwner(node) === owner)
                      result.add(node);
              }
          }
          catch { /* inaccessible or invalid document */ }
      }
      return [...result];
  }
  // END GENERATED: roll20/sheets.ts

  function queryAllSheetDocuments(selector) {
    const owner = getCharacterId(getSelectedChar());
    return roll20OwnedSheetNodes(getSheetDocuments(true), selector, owner);
  }

  function querySheetDocument(selector) {
    return queryAllSheetDocuments(selector)[0] || null;
  }

  function isOwnedSheetNode(node, char = getSelectedChar()) {
    return Boolean(char && char === getSelectedChar() && roll20SheetOwner(node) === getCharacterId(char));
  }

  function isElementNode(node) {
    return Boolean(node && node.nodeType === 1);
  }

  function clickOwnedSheetNode(node, char) {
    if (!isOwnedSheetNode(node, char) || typeof node.click !== 'function') return false;
    node.click();
    return true;
  }

  function isInputNode(node) {
    return Boolean(node && String(node.tagName || '').toUpperCase() === 'INPUT');
  }

  function isFormControlNode(node) {
    if (!node) return false;
    const tag = String(node.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function rankSheetInputNode(node) {
    if (!node) return 0;
    let score = 0;

    if (typeof node.closest === 'function') {
      if (node.closest('.display')) score += 10;
      if (node.closest('.options')) score -= 2;
    }

    try {
      const style = node.ownerDocument?.defaultView?.getComputedStyle?.(node);
      if (style) {
        if (style.display !== 'none' && style.visibility !== 'hidden') score += 2;
        if (style.opacity === '0') score -= 1;
      }
    } catch (_error) {}

    if (typeof node.getBoundingClientRect === 'function') {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) score += 1;
    }

    return score;
  }

  function dispatchControlEvent(control, type) {
    if (!control || !type) return;
    const view = control.ownerDocument?.defaultView || window;
    const EventCtor = view?.Event || Event;
    control.dispatchEvent(new EventCtor(type, { bubbles: true }));
  }

  function invokeSheetFunction(functionName, ...args) {
    const char = getSelectedChar();
    const id = getCharacterId(char);
    const fnName = String(functionName || '').trim();
    if (!id || !fnName) return false;

    // A worker's window must itself be bound to the sheet, not merely contain a matching control.
    // Never broadcast calls into the tabletop window or unverified frames.
    const contexts = getSheetDocuments(true).filter(doc => {
      if (doc === document || roll20SheetOwner(doc.documentElement) !== id) return false;
      const markers = Array.from(doc.querySelectorAll('[data-characterid], [data-character-id]'));
      return markers.every(node => roll20SheetOwner(node) === id);
    }).map(doc => doc.defaultView).filter(ctx => typeof ctx?.[fnName] === 'function');
    if (contexts.length !== 1 || getSelectedChar() !== char) return false;
    try {
      contexts[0][fnName](...args);
      return true;
    } catch (error) {
      pushHudDebugEvent('sheet:worker-error', { functionName: fnName, error: String(error) }, { dedupeMs: 1000 });
      return false;
    }
  }

  function setSheetCheckboxByAttrName(attrName, checked) {
    if (!attrName) return false;

    const char = getSelectedChar();
    const inputs = queryAllSheetDocuments(`[name="attr_${escapeAttrSelectorValue(attrName)}"]`).sort(
      (a, b) => rankSheetInputNode(b) - rankSheetInputNode(a)
    );
    if (!inputs.length) return false;

    let changed = false;

    inputs.forEach((input) => {
      if (!isInputNode(input)) return;
      const type = String(input.type || '').toLowerCase();
      if (type !== 'checkbox' && type !== 'radio') return;
      if (input.checked === checked) return;
      changed = clickOwnedSheetNode(input, char) || changed;
    });

    return changed;
  }

  function setSheetInputValueByAttrName(attrName, value) {
    if (!attrName) return false;
    const char = getSelectedChar();
    const inputs = queryAllSheetDocuments(`[name="attr_${escapeAttrSelectorValue(attrName)}"]`);
    if (!inputs.length) return false;

    const rawValue = String(value ?? '');
    let changed = false;

    inputs.forEach((input) => {
      if (!isFormControlNode(input) || !isOwnedSheetNode(input, char)) return;

      let inputChanged = false;
      if (isInputNode(input) && (input.type === 'checkbox' || input.type === 'radio')) {
        const shouldCheck = rawValue !== '0' && rawValue !== '' && rawValue !== 'false';
        if (input.checked !== shouldCheck) {
          inputChanged = clickOwnedSheetNode(input, char);
        }
      } else if (input.value !== rawValue) {
        input.value = rawValue;
        inputChanged = true;
      }

      if (!inputChanged) return;
      changed = true;
      if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'input');
      if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'change');
    });

    return changed;
  }

  function setSheetRepeatingCheckbox(section, rowId, field, checked) {
    if (!section || !rowId || !field) return false;

    const char = getSelectedChar();
    const sectionShort = section.replace(/^repeating_/, '');
    const fullAttrName = `repeating_${sectionShort}_${rowId}_${field}`;
    const targetValue = checked ? '1' : '0';
    const escRowId = escapeAttrSelectorValue(rowId);
    const rowSelectors = [
      `fieldset.${section} .repitem[data-reprowid="${escRowId}"]`,
      `.repitem[data-reprowid="${escRowId}"]`,
      `[data-reprowid="${escRowId}"]`,
      `.repitem[data-itemid="${escRowId}"]`,
      `[data-itemid="${escRowId}"]`,
    ];
    let changed = false;

    const rowNodes = [];
    const seenRows = new Set();
    rowSelectors.forEach((rowSelector) => {
      queryAllSheetDocuments(rowSelector).forEach((rowEl) => {
        if (!rowEl || seenRows.has(rowEl)) return;
        seenRows.add(rowEl);
        rowNodes.push(rowEl);
      });
    });

    rowNodes.forEach((rowEl) => {
      const inputs = Array.from(
        rowEl.querySelectorAll(`input[name="attr_${field}"], input[name$="_${field}"]`)
      ).sort((a, b) => rankSheetInputNode(b) - rankSheetInputNode(a));
      let toggledCheckbox = false;
      inputs.forEach((input) => {
        if (!isInputNode(input) || !isOwnedSheetNode(input, char)) return;
        const type = String(input.type || '').toLowerCase();
        if (type === 'checkbox' || type === 'radio') {
          if (!toggledCheckbox && input.checked !== checked) {
            toggledCheckbox = clickOwnedSheetNode(input, char);
            changed = toggledCheckbox || changed;
          }
        } else if (input.value !== targetValue) {
          input.value = targetValue;
          changed = true;
        }

        if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'input');
        if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'change');
      });
    });

    // Fallback to explicit full attr name used by repeating rows in some DOM variants.
    const exactAttrInputs = queryAllSheetDocuments(`[name="attr_${fullAttrName}"]`);
    exactAttrInputs.forEach((input) => {
      if (!isInputNode(input) || !isOwnedSheetNode(input, char)) return;
      const type = String(input.type || '').toLowerCase();
      if (type === 'checkbox' || type === 'radio') {
        if (input.checked === checked) return;
        changed = clickOwnedSheetNode(input, char) || changed;
      } else if (input.value !== targetValue) {
        input.value = targetValue;
        changed = true;
      }

      if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'input');
      if (isOwnedSheetNode(input, char)) dispatchControlEvent(input, 'change');
    });

    // Final safety: update hidden/non-checkbox versions of the same repeating attribute.
    if (getSelectedChar() === char) setSheetInputValueByAttrName(fullAttrName, targetValue);

    return changed;
  }

  function buildGlobalRollFormula(rows) {
    const parts = rows
      .filter((row) => row.active && row.value)
      .map((row) => `${row.value}[${row.label}]`);

    return parts.length ? `[[${parts.join('+')}]]` : '';
  }

  function getActiveGlobalAcModTotal() {
    const char = getSelectedChar();
    if (!char) return 0;
    const cfg = GLOBAL_MOD_CONFIG.find((c) => c.key === 'ac');
    if (!cfg) return 0;

    return readRepeatingModifierRows(char, cfg)
      .filter((row) => row.active)
      .reduce((acc, row) => acc + parseIntSafe(row.value, 0), 0);
  }

  function syncArmorClassFromGlobalMods() {
    const char = getSelectedChar();
    if (!char) return;

    const acAttr =
      (typeof getPreferredAcAttrModel === 'function' && getPreferredAcAttrModel(char)) ||
      getCharAttrModel(char, 'ac') ||
      getCharAttrModel(char, 'npc_ac');
    if (!acAttr) return;

    const currentAc = parseIntSafe(acAttr.get('current'), NaN);
    if (!Number.isFinite(currentAc)) return;

    const activeMod = getActiveGlobalAcModTotal();
    const prevModAttr = getCharAttrModel(char, HUD_AC_PREV_MOD_ATTR);
    const baseAttr = getCharAttrModel(char, HUD_AC_BASE_ATTR);

    let prevMod = parseIntSafe(prevModAttr?.get('current'), NaN);
    if (!Number.isFinite(prevMod)) prevMod = activeMod;

    let baseAc = parseIntSafe(baseAttr?.get('current'), NaN);
    if (!Number.isFinite(baseAc)) {
      baseAc = currentAc - prevMod;
    }

    // If AC changed externally (equipment, buffs, sheet edit), re-anchor base.
    const expectedCurrent = baseAc + prevMod;
    if (currentAc !== expectedCurrent) {
      baseAc = currentAc - prevMod;
    }

    const nextAc = baseAc + activeMod;
    if (nextAc !== currentAc) {
      if (!setCharAttrValue(char, String(acAttr.get('name')), String(nextAc))) return;
    }

    setCharAttrValue(char, HUD_AC_BASE_ATTR, String(baseAc));
    setCharAttrValue(char, HUD_AC_PREV_MOD_ATTR, String(activeMod));
  }

  function hasAnyActiveGlobalModifierByKey(key) {
    const cfg = GLOBAL_MOD_CONFIG.find((c) => c.key === key);
    if (!cfg) return false;
    const char = getSelectedChar();
    if (!char) return false;
    return readRepeatingModifierRows(char, cfg).some((row) => row.active);
  }

  function triggerNativeRecalc(key = null) {
    if (!key || key === 'damage') {
      invokeSheetFunction('update_globaldamage');
      invokeSheetFunction('update_attacks', 'all');
    }

    if (!key || key === 'ac') {
      invokeSheetFunction('update_ac');
      const char = getSelectedChar();
      hudLater(() => { if (getSelectedChar() === char) syncArmorClassFromGlobalMods(); }, 90);
    }
  }

  function buildGlobalDamageState(rows) {
    const activeRows = rows.filter((row) => row.active);
    const roll = activeRows
      .filter((row) => row.value && row.label)
      .map((row) => `${row.value}[${row.label}]`)
      .join('+');

    const type = activeRows
      .map((row) => row.extras?.global_damage_type || '')
      .filter(Boolean)
      .join('/');

    const crit = roll
      .replace(/(?:[+\-*\/%]|\*\*|^)\s*\d+(?:\[.*?])?(?!d\d+)/gi, '')
      .replace(/(?:^\+)/i, '');

    return {
      roll,
      type,
      crit,
    };
  }

  function recomputeGlobalModifierDerivedAttrs(onlyKey = null) {
    const char = getSelectedChar();
    if (!char) return;

    const categories = onlyKey
      ? GLOBAL_MOD_CONFIG.filter((cfg) => cfg.key === onlyKey)
      : GLOBAL_MOD_CONFIG;

    categories.forEach((cfg) => {
      const rows = readRepeatingModifierRows(char, cfg);

      if (cfg.key === 'save') {
        const roll = buildGlobalRollFormula(rows);
        setCharAttrValue(char, 'global_save_mod', roll);
        setCharAttrValue(char, 'npc_global_save_mod', roll);
      }

      if (cfg.key === 'attack') {
        const roll = buildGlobalRollFormula(rows);
        setCharAttrValue(char, 'global_attack_mod', roll);
        setCharAttrValue(char, 'npc_global_attack_mod', roll);
      }

      if (cfg.key === 'damage') {
        const dmg = buildGlobalDamageState(rows);
        setCharAttrValue(char, 'global_damage_mod_roll', dmg.roll);
        setCharAttrValue(char, 'global_damage_mod_type', dmg.type);
        setCharAttrValue(char, 'global_damage_mod_crit', dmg.crit);
        // Compatibility aliases seen across DD5E Legacy migrations/custom forks.
        setCharAttrValue(char, 'global_damage_mod', dmg.roll);
        setCharAttrValue(char, 'npc_global_damage_mod_roll', dmg.roll);
        setCharAttrValue(char, 'npc_global_damage_mod_type', dmg.type);
        setCharAttrValue(char, 'npc_global_damage_mod_crit', dmg.crit);
        setCharAttrValue(char, 'npc_global_damage_mod', dmg.roll);
      }

      if (cfg.key === 'ac') {
        const sum = rows
          .filter((row) => row.active)
          .reduce((acc, row) => acc + parseIntSafe(row.value, 0), 0);
        const ac = String(sum);
        setCharAttrValue(char, 'global_ac_mod', ac);
        // Compatibility alias used by older revisions.
        setCharAttrValue(char, 'globalacmod', ac);
        setCharAttrValue(char, 'npc_global_ac_mod', ac);
        syncArmorClassFromGlobalMods();
      }
    });
  }

  function syncGlobalMasterFlags(onlyMasterFlag = null) {
    const char = getSelectedChar();
    if (!char) return;

    const categories = onlyMasterFlag
      ? GLOBAL_MOD_CONFIG.filter((cfg) => cfg.masterFlag === onlyMasterFlag)
      : GLOBAL_MOD_CONFIG;

    categories.forEach((cfg) => {
      if (!cfg.masterFlag) return;

      const rows = readRepeatingModifierRows(char, cfg);
      const anyActive = rows.some((row) => row.active);
      // Non-destructive behavior: never force-hide sheet blocks when HUD toggles off.
      if (!anyActive) return;
      const next = '1';

      setCharAttrValue(char, cfg.masterFlag, next);

      // Some sheets expose master flags as checkboxes.
      setSheetCheckboxByAttrName(cfg.masterFlag, true);
      setSheetCheckboxByAttrName(`npc_${cfg.masterFlag}`, true);
      setSheetCheckboxByAttrName(`global_${cfg.key}_mod_flag`, true);
      setSheetInputValueByAttrName(cfg.masterFlag, next);
      setSheetInputValueByAttrName(`npc_${cfg.masterFlag}`, next);
      setSheetInputValueByAttrName(`global_${cfg.key}_mod_flag`, next);
    });
  }

/* ================= REPEATING ATTACKS ================= */

  function getRepeatingSectionCacheKey(char, section, attrs) {
    const charId = getCharacterId(char) || 'unknown';
    const attrCount = Array.isArray(attrs) ? attrs.length : 0;
    return `${charId}::${section}::${attrCount}::${REPEATING_SECTION_CACHE_REV}`;
  }

  function pruneRepeatingSectionCache() {
    if (REPEATING_SECTION_CACHE.size <= REPEATING_SECTION_CACHE_MAX) return;
    const overflow = REPEATING_SECTION_CACHE.size - REPEATING_SECTION_CACHE_MAX;
    Array.from(REPEATING_SECTION_CACHE.keys())
      .slice(0, Math.max(0, overflow))
      .forEach((key) => REPEATING_SECTION_CACHE.delete(key));
  }

  function invalidateRepeatingSectionCache() {
    REPEATING_SECTION_CACHE_REV += 1;
    REPEATING_SECTION_CACHE.clear();
  }

  function invalidateRepeatingSectionCacheForAttrName(char, attrName) {
    const name = String(attrName || '').trim();
    if (!name) return;
    if (/^repeating_[^_]+_/i.test(name) || name.startsWith('_reporder_repeating_')) {
      invalidateRepeatingSectionCache(char);
    }
  }

  function getRepeatingSectionRows(char, section) {
    const attrs = char?.attribs?.models || [];
    const cacheKey = getRepeatingSectionCacheKey(char, section, attrs);
    const cached = REPEATING_SECTION_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.at <= REPEATING_SECTION_CACHE_TTL_MS) {
      return cached.rows;
    }
    const repOrderAttr = `_reporder_${section}`;
    const rowRegex = new RegExp(`^${escapeRegExp(section)}_([^_]+)_(.+)$`);
    const byRowId = new Map();
    let orderedRowIds = [];

    attrs.forEach((attr) => {
      const name = String(attr.get('name') || '').trim();
      if (!name) return;

      if (name === repOrderAttr) {
        const raw = String(attr.get('current') || '');
        orderedRowIds = raw
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean);
        return;
      }

      const match = name.match(rowRegex);
      if (!match) return;

      const rowId = match[1];
      const field = match[2];
      const value = String(attr.get('current') || '').trim();

      if (!byRowId.has(rowId)) {
        byRowId.set(rowId, { rowId, fields: Object.create(null) });
      }
      byRowId.get(rowId).fields[field] = value;
    });

    const rows = [];

    orderedRowIds.forEach((rowId) => {
      if (!byRowId.has(rowId)) return;
      rows.push(byRowId.get(rowId));
      byRowId.delete(rowId);
    });

    Array.from(byRowId.values())
      .sort((a, b) => a.rowId.localeCompare(b.rowId))
      .forEach((row) => rows.push(row));

    REPEATING_SECTION_CACHE.set(cacheKey, { at: Date.now(), rows });
    pruneRepeatingSectionCache();
    return rows;
  }

  function normalizeCombatAbilityText(raw) {
    return String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_{}@]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function detectCombatAbilityTierFromText(raw) {
    const normalized = normalizeCombatAbilityText(raw);
    if (!normalized) return '';

    const parts = normalized.split(/[^a-z0-9]+/).filter(Boolean);
    const has = (...tokens) => tokens.some((token) => parts.includes(token));

    if (has('strength', 'force', 'str')) return 'str';
    if (has('dexterity', 'dexterite', 'dex', 'dext')) return 'dex';
    if (
      has(
        'wisdom',
        'sagesse',
        'wis',
        'sag',
        'intelligence',
        'int',
        'charisma',
        'charisme',
        'cha'
      ) ||
      normalized.includes('spellcasting ability') ||
      has('spellcasting')
    ) {
      return 'mental';
    }

    return '';
  }

  function detectCombatAbilityTier(fields) {
    const entries = Object.entries(fields || {});
    if (!entries.length) return '';

    const priorityValues = [];
    const fallbackValues = [];

    entries.forEach(([key, value]) => {
      const raw = String(value || '').trim();
      if (!raw) return;

      const normalizedKey = normalizeCombatAbilityText(key).replace(/\s+/g, '');
      if (!normalizedKey) return;

      if (
        normalizedKey === 'atkattrbase' ||
        normalizedKey === 'atkattr' ||
        normalizedKey === 'attackability' ||
        normalizedKey === 'spellcastingability' ||
        normalizedKey === 'ability' ||
        normalizedKey === 'atkdmgattr' ||
        normalizedKey === 'dmgattr'
      ) {
        priorityValues.push(raw);
        return;
      }

      if (
        normalizedKey.includes('atkattr') ||
        normalizedKey.includes('attackability') ||
        normalizedKey.includes('spellcasting') ||
        normalizedKey.includes('ability') ||
        normalizedKey.includes('dmgattr')
      ) {
        priorityValues.push(raw);
        return;
      }

      if (
        normalizedKey.includes('atk') ||
        normalizedKey.includes('attack') ||
        normalizedKey.includes('dmg') ||
        normalizedKey.includes('roll')
      ) {
        fallbackValues.push(raw);
      }
    });

    const scanValues =
      priorityValues.length || fallbackValues.length
        ? [...priorityValues, ...fallbackValues]
        : entries
            .map(([, value]) => String(value || '').trim())
            .filter(Boolean);

    for (const raw of scanValues) {
      const tier = detectCombatAbilityTierFromText(raw);
      if (tier) return tier;
    }

    return '';
  }

  function getCombatAbilityIcon(fields) {
    const tier = detectCombatAbilityTier(fields);
    if (tier === 'str') return '🗡️';
    if (tier === 'dex') return '🎯';
    if (tier === 'mental') return '💫';
    return '';
  }

  function prefixCombatLabelWithIcon(label, icon) {
    const text = String(label || '').trim();
    if (!text || !icon) return text;

    const knownPrefixes = ['🗡️', '🗡', '🎯', '💫'];
    if (knownPrefixes.some((prefix) => text.startsWith(prefix))) return text;
    return `${icon} ${text}`;
  }

  function getRepeatingRows(char, section, nameField, actionField) {
    return getRepeatingSectionRows(char, section)
      .map((row) => {
        const label = String(row.fields[nameField] || '').trim();
        if (!label) return null;
        const icon = getCombatAbilityIcon(row.fields);
        return {
          label: prefixCombatLabelWithIcon(label, icon),
          sheetAction: `${section}_${row.rowId}_${actionField}`,
        };
      })
      .filter(Boolean);
  }

  function getCombatActions() {
    const char = getSelectedChar();
    if (!char) return [];

    const pcAttacks = getRepeatingRows(char, 'repeating_attack', 'atkname', 'attack');
    const npcActions = getRepeatingRows(char, 'repeating_npcaction', 'name', 'npc_action');

    if (pcAttacks.length) return pcAttacks;
    if (npcActions.length) return npcActions;
    return [];
  }

/* ================= TRAITS ================= */

  function pickRowFieldValue(fields, candidates) {
    const normalized = candidates.map((c) => String(c).toLowerCase());
    const keys = Object.keys(fields || {});

    for (const key of keys) {
      const lower = key.toLowerCase();
      const value = String(fields[key] || '').trim();
      if (!value) continue;
      if (normalized.includes(lower)) return value;
    }

    for (const key of keys) {
      const lower = key.toLowerCase();
      const value = String(fields[key] || '').trim();
      if (!value) continue;
      if (normalized.some((needle) => lower.includes(needle))) return value;
    }

    return '';
  }

  function pickRowFieldKey(fields, candidates) {
    const normalized = candidates.map((c) => String(c).toLowerCase());
    const keys = Object.keys(fields || {});

    for (const key of keys) {
      if (normalized.includes(key.toLowerCase())) return key;
    }
    for (const key of keys) {
      if (normalized.some((needle) => key.toLowerCase().includes(needle))) return key;
    }
    return '';
  }

  function isUnknownTraitSourceType(raw) {
    const token = normalizeTextToken(raw);
    return (
      !token ||
      token === '0' ||
      token === 'choose' ||
      token === 'choisir' ||
      token.includes('choose') ||
      token.includes('choisir')
    );
  }

  function parseTraitSourceCategory(raw) {
    const token = normalizeTextToken(raw);
    if (!token) return '';
    if (token.includes('class') || token.includes('classe')) return 'Classe';
    if (token.includes('racial') || token.includes('race')) return 'Racial';
    if (token.includes('don') || token.includes('feat')) return 'Don';
    if (token.includes('historique') || token.includes('background')) return 'Historique';
    if (token.includes('objet') || token.includes('item')) return 'Objet';
    if (token.includes('autre') || token.includes('other')) return 'Autre';
    return '';
  }

  function normalizeTraitSource(raw) {
    return parseTraitSourceCategory(raw) || 'Autre';
  }

  function getTraitSource(fields) {
    const sourceType = pickRowFieldValue(fields, [
      'source_type',
      'source-type',
      'sourcetype',
      'trait_source_type',
      'traitsource_type',
    ]);
    if (!isUnknownTraitSourceType(sourceType)) {
      const fromType = parseTraitSourceCategory(sourceType);
      if (fromType) return fromType;
    }

    const source = pickRowFieldValue(fields, ['source', 'traitsource']);
    const fromSource = parseTraitSourceCategory(source);
    if (fromSource) return fromSource;

    return 'Autre';
  }

  function traitSourceClass(source) {
    const key = normalizeTextToken(source);
    if (key === 'classe') return 'tm-trait-classe';
    if (key === 'racial') return 'tm-trait-racial';
    if (key === 'don') return 'tm-trait-don';
    if (key === 'historique') return 'tm-trait-historique';
    if (key === 'objet') return 'tm-trait-objet';
    if (key === 'traits' || key === 'traitspnj' || key === 'pnjtraits') return 'tm-trait-npc';
    if (key === 'legendaires' || key === 'legendaire' || key === 'legendary' || key === 'actionslegendaires') return 'tm-trait-legendary';
    return 'tm-trait-autre';
  }

  function getNpcTraitDescription(fields) {
    const direct = pickRowFieldValue(fields, [
      'description',
      'desc',
      'content',
      'details',
      'text',
      'trait_description',
    ]);
    if (direct) return direct;

    const parts = [];
    const attackType = pickRowFieldValue(fields, ['attack_type']);
    const attackRange = pickRowFieldValue(fields, ['attack_range', 'range', 'reach']);
    const toHit = pickRowFieldValue(fields, ['attack_tohitrange', 'attack_tohit', 'tohit']);
    const target = pickRowFieldValue(fields, ['attack_target', 'target']);
    const damage1 = pickRowFieldValue(fields, ['attack_damage', 'damage']);
    const damageType1 = pickRowFieldValue(fields, ['attack_damagetype', 'damagetype']);
    const damage2 = pickRowFieldValue(fields, ['attack_damage2', 'damage2']);
    const damageType2 = pickRowFieldValue(fields, ['attack_damagetype2', 'damagetype2']);

    if (attackType || toHit || attackRange) {
      const line = [attackType, toHit, attackRange ? `portée/allonge ${attackRange}` : '', target].filter(Boolean).join(' · ');
      if (line) parts.push(line);
    }
    if (damage1 || damage2) {
      const d1 = [damage1, damageType1].filter(Boolean).join(' ');
      const d2 = [damage2, damageType2].filter(Boolean).join(' ');
      const line = [d1, d2].filter(Boolean).join(' + ');
      if (line) parts.push(`Dégâts : ${line}`);
    }

    return parts.join('\n');
  }

  function addTraitGroupItem(groupsMap, source, item) {
    if (!groupsMap.has(source)) groupsMap.set(source, []);
    groupsMap.get(source).push(item);
  }

  function appendNpcTraitRows(char, groupsMap) {
    const npcRows = getRepeatingSectionRows(char, 'repeating_npctrait');
    npcRows.forEach((row) => {
      const name = pickRowFieldValue(row.fields, ['name', 'traitname', 'trait_name', 'title']);
      if (!name) return;
      const description = getNpcTraitDescription(row.fields);
      addTraitGroupItem(groupsMap, 'Traits', {
        key: `npc-trait:${row.rowId}`,
        rowId: row.rowId,
        section: 'repeating_npctrait',
        rollAction: 'npc_roll_output',
        name,
        source: 'Traits',
        description,
        summary: shortSummary(description, 120),
        rollAttr: `repeating_npctrait_${row.rowId}_npc_roll_output`,
      });
    });

    const legendaryRows = getRepeatingSectionRows(char, 'repeating_npcaction-l');
    legendaryRows.forEach((row) => {
      const name = pickRowFieldValue(row.fields, ['name', 'actionname', 'title']);
      if (!name) return;
      const description = getNpcTraitDescription(row.fields);
      addTraitGroupItem(groupsMap, 'Légendaires', {
        key: `npc-legendary:${row.rowId}`,
        rowId: row.rowId,
        section: 'repeating_npcaction-l',
        rollAction: 'npc_action',
        name,
        source: 'Légendaires',
        description,
        summary: shortSummary(description, 120),
        rollAttr: `repeating_npcaction-l_${row.rowId}_npc_action`,
      });
    });
  }

  function getTraitsState() {
    const char = getSelectedChar();
    if (!char) return { groups: [], selected: null };

    const sourceOrder = ['Traits', 'Légendaires', 'Classe', 'Racial', 'Don', 'Historique', 'Objet', 'Autre'];
    const groupsMap = new Map(sourceOrder.map((source) => [source, []]));

    appendNpcTraitRows(char, groupsMap);

    const rows = getRepeatingSectionRows(char, 'repeating_traits');
    rows.forEach((row) => {
      const name = pickRowFieldValue(row.fields, ['name', 'traitname', 'trait_name', 'title']);
      if (!name) return;

      const source = normalizeTraitSource(getTraitSource(row.fields));
      const description = pickRowFieldValue(row.fields, [
        'description',
        'desc',
        'content',
        'details',
        'text',
      ]);
      const key = `trait:${row.rowId}`;
      const rollFieldKey =
        pickRowFieldKey(row.fields, ['rollTrait', 'rolltrait', 'roll_trait', 'trait', 'output', 'roll_output']) ||
        'rollTrait';
      const rollAttr = `repeating_traits_${row.rowId}_${rollFieldKey}`;

      addTraitGroupItem(groupsMap, source, {
        key,
        rowId: row.rowId,
        section: 'repeating_traits',
        rollAction: rollFieldKey,
        name,
        source,
        description,
        summary: shortSummary(description, 120),
        rollAttr,
      });
    });

    const groups = sourceOrder
      .map((source) => ({ source, items: groupsMap.get(source) || [] }))
      .filter((group) => group.items.length > 0);

    if (!groups.length) return { groups: [], selected: null };

    groups.forEach((group, idx) => {
      if (typeof TRAIT_SOURCE_OPEN[group.source] !== 'boolean') {
        TRAIT_SOURCE_OPEN[group.source] = idx === 0;
      }
    });

    const allItems = groups.flatMap((group) => group.items);
    const selected = allItems.find((item) => item.key === SELECTED_TRAIT_KEY) || null;

    return { groups, selected };
  }

  function buildTraitsContent() {
    const state = getTraitsState();
    if (!state.groups.length) {
      return hudPanelHtml(
        'Capacités',
        '<div class="tm-mod-title">Capacités</div><div class="tm-mod-empty">Aucune capacité détectée</div>'
      );
    }

    const groupsHtml = state.groups
      .map((group) => {
        const isOpen = Boolean(TRAIT_SOURCE_OPEN[group.source]);
        const marker = isOpen ? '-' : '+';
        const sourceClass = traitSourceClass(group.source);

        const itemsHtml = isOpen
          ? `
            <div class="tm-fold-list">
              ${group.items
                .map((item) => {
                  const activeClass = state.selected?.key === item.key ? 'is-active' : '';
                  const tooltip = escapeHtml(
                    item.summary ? `${item.name} : ${item.summary}` : `Capacité : ${item.name}`
                  );
                  return `
                    <button type="button"
                      class="tm-list-item ${sourceClass} ${activeClass}"
                      data-trait-item="${escapeHtml(item.key)}"
                      data-label="${tooltip}">
                      ${escapeHtml(item.name)}
                    </button>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

        return `
          <div class="tm-fold-block ${sourceClass}">
            <button type="button"
              class="tm-fold-toggle tm-trait-source-toggle ${sourceClass} ${isOpen ? 'is-open' : 'is-closed'}"
              data-trait-source="${escapeHtml(group.source)}"
              aria-expanded="${isOpen ? 'true' : 'false'}"
              data-label="Source : ${escapeHtml(group.source)}">
              <span class="tm-fold-title tm-trait-source-title">${escapeHtml(group.source)}</span>
              <span class="tm-fold-chevron" aria-hidden="true">${marker}</span>
            </button>
            ${itemsHtml}
          </div>
        `;
      })
      .join('');

    const selected = state.selected;
    const detailTitle = selected ? escapeHtml(selected.name) : 'Aucune capacité sélectionnée';
    const detailBody = selected
      ? asMultilineHtml(selected.description)
      : '<span class="tm-detail-empty">Clique sur une capacité pour afficher sa description.</span>';
    const detailAction = selected
      ? `
        <button type="button"
          class="tm-detail-chat"
          data-trait-rowid="${escapeHtml(selected.rowId)}"
          data-trait-section="${escapeHtml(selected.section || 'repeating_traits')}"
          data-trait-rollaction="${escapeHtml(selected.rollAction || '')}"
          data-trait-name="${escapeHtml(selected.name)}"
          data-trait-rollattr="${escapeHtml(selected.rollAttr || '')}"
          data-label="Envoyer ${escapeHtml(selected.name)} dans le chat">
          Envoyer au chat
        </button>
      `
      : '';

    return hudSplitPanelHtml(
      'Capacités',
      `<div class="tm-mod-title">Capacités</div>${groupsHtml}`,
      `<div class="tm-detail-panel">
        <div class="tm-detail-title">${detailTitle}</div>
        ${detailAction}
        <div class="tm-detail-body">${detailBody}</div>
      </div>`
    );
  }

/* ================= EQUIPMENT ================= */

  function sheetCheckboxValue(raw) {
    const token = normalizeTextToken(raw);
    return (
      token === '1' ||
      token === 'true' ||
      token === 'on' ||
      token === 'yes' ||
      token === 'oui' ||
      token === 'checked' ||
      token === 'active'
    );
  }

  function normalizeEquipmentCategory(raw) {
    const value = String(raw || '').trim();
    if (!value) return 'INVENTAIRE';
    return value.toUpperCase();
  }

  function parseEquipmentNumber(raw, fallback = 0) {
    const text = String(raw ?? '').trim();
    if (!text) return fallback;
    const normalized = text
      .replace(/\s+/g, '')
      .replace(',', '.')
      .replace(/[^0-9.+-]/g, '');
    if (!normalized) return fallback;
    const parsed = Number.parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function formatEquipmentWeightTotal(value) {
    const rounded = Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    if (!Number.isFinite(rounded)) return '0';
    return Number.isInteger(rounded)
      ? String(rounded)
      : rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }


  function equipmentSyncKey(char, attrName) {
    const characterId = getCharacterId(char);
    const name = String(attrName || '').trim();
    return characterId && name ? JSON.stringify([characterId, name]) : '';
  }

  function clearEquipmentSync() {
    EQUIPMENT_SYNC_QUEUE.clear();
    EQUIPMENT_PENDING_STATES.clear();
    EQUIPMENT_NATIVE_BURST = false;
  }

  function pruneEquipmentPendingStates() {
    const now = Date.now();
    EQUIPMENT_PENDING_STATES.forEach((entry, key) => {
      if (!entry || now - entry.at > EQUIPMENT_PENDING_STATE_TTL_MS) {
        EQUIPMENT_PENDING_STATES.delete(key);
      }
    });
  }

  function setEquipmentPendingState(char, attrName, checked) {
    const key = equipmentSyncKey(char, attrName);
    if (!key) return;
    pruneEquipmentPendingStates();
    EQUIPMENT_PENDING_STATES.set(key, { checked: Boolean(checked), at: Date.now() });
  }

  function clearEquipmentPendingState(char, attrName) {
    const key = equipmentSyncKey(char, attrName);
    if (key) EQUIPMENT_PENDING_STATES.delete(key);
  }

  function getEquipmentPendingState(char, attrName) {
    const key = equipmentSyncKey(char, attrName);
    if (!key) return null;
    pruneEquipmentPendingStates();
    return EQUIPMENT_PENDING_STATES.get(key) || null;
  }

  function getInventoryRowEquipmentAttrName(row, equipField) {
    const rid = String(row?.rowId || '').trim();
    const field = String(equipField || '').trim();
    if (!rid || !field) return '';
    return `repeating_inventory_${rid}_${field}`;
  }

  function findRepeatingSheetCheckbox(section, rowId, field) {
    if (!section || !rowId || !field) return null;

    const escRowId = escapeAttrSelectorValue(rowId);
    const rowSelectors = [
      `fieldset.${section} .repitem[data-reprowid="${escRowId}"]`,
      `.repcontainer[data-groupname="${escapeAttrSelectorValue(section)}"] .repitem[data-reprowid="${escRowId}"]`,
      `.repitem[data-reprowid="${escRowId}"]`,
      `[data-reprowid="${escRowId}"]`,
      `.repitem[data-itemid="${escRowId}"]`,
      `[data-itemid="${escRowId}"]`,
    ];

    const rows = [];
    const seenRows = new Set();
    rowSelectors.forEach((rowSelector) => {
      queryAllSheetDocuments(rowSelector).forEach((rowEl) => {
        if (!rowEl || seenRows.has(rowEl)) return;
        seenRows.add(rowEl);
        rows.push(rowEl);
      });
    });

    const candidates = [];
    rows.forEach((rowEl) => {
      Array.from(rowEl.querySelectorAll(`input[name="attr_${field}"], input[name$="_${field}"]`)).forEach((input) => {
        if (!isInputNode(input) || !isOwnedSheetNode(input)) return;
        const type = String(input.type || '').toLowerCase();
        if (type !== 'checkbox' && type !== 'radio') return;
        candidates.push(input);
      });
    });

    candidates.sort((a, b) => rankSheetInputNode(b) - rankSheetInputNode(a));
    return candidates[0] || null;
  }

  function readSheetCheckboxOnValue(section, rowId, field) {
    const checkbox = findRepeatingSheetCheckbox(section, rowId, field);
    if (!checkbox) return '1';
    const value = String(checkbox.value || '').trim();
    return value && value !== '0' ? value : '1';
  }

  function getInventoryRowFieldValue(row, candidates) {
    const fields = row?.fields || {};
    const key = pickRowFieldKey(fields, candidates);
    if (key) {
      const domValue = getRepeatingRowFieldFromDom('repeating_inventory', row.rowId, `attr_${key}`);
      if (domValue !== '') return domValue;
    }
    return pickRowFieldValue(fields, candidates);
  }

  function getInventoryRowEquipped(char, row, equipField) {
    if (!equipField) return false;

    const fullAttrName = getInventoryRowEquipmentAttrName(row, equipField);
    const pending = getEquipmentPendingState(char, fullAttrName);
    if (pending) return Boolean(pending.checked);

    const checkbox = findRepeatingSheetCheckbox('repeating_inventory', row.rowId, equipField);
    if (checkbox) return Boolean(checkbox.checked);

    const domValue = getRepeatingRowFieldFromDom('repeating_inventory', row.rowId, `attr_${equipField}`);
    if (domValue !== '') return sheetCheckboxValue(domValue);
    return sheetCheckboxValue(row.fields[equipField]);
  }

  function computeInventoryWeightTotal(char, options = null) {
    const rows = getRepeatingSectionRows(char, 'repeating_inventory');
    const opts = { equippedOnly: false, ...(options || {}) };
    let total = 0;

    rows.forEach((row) => {
      const name = getInventoryRowFieldValue(row, ['itemname', 'name', 'item', 'item_name']);
      if (!name) return;

      const marker = name.match(/^\s*\[CAT\]\s*(.+)\s*$/i);
      if (marker) return;

      const equipField = pickRowFieldKey(row.fields, [
        'equipped',
        'itemequipped',
        'is_equipped',
        'isequipped',
        'equip',
      ]);

      if (opts.equippedOnly && !getInventoryRowEquipped(char, row, equipField)) return;

      const countRaw = getInventoryRowFieldValue(row, ['itemcount', 'count', 'qty', 'quantity']);
      const weightRaw = getInventoryRowFieldValue(row, ['itemweight', 'weight', 'lbs', 'lb']);
      const count = parseEquipmentNumber(countRaw, 1);
      const weight = parseEquipmentNumber(weightRaw, 0);
      if (!Number.isFinite(count) || !Number.isFinite(weight)) return;

      total += count * weight;
    });

    return total;
  }

  function computeEquippedInventoryWeightTotal(char) {
    return computeInventoryWeightTotal(char, { equippedOnly: true });
  }

  function recomputeInventoryWeightTotal(char = null) {
    const targetChar = char || getSelectedChar();
    if (!targetChar) return '0';

    const total = computeEquippedInventoryWeightTotal(targetChar);
    const value = formatEquipmentWeightTotal(total);
    setCharAttrValue(targetChar, 'weighttotal', value);
    setSheetInputValueByAttrName('weighttotal', value);
    return value;
  }


  function scheduleEquipmentSyncAfterChange(char, attrName, checked, options = null) {
    const key = equipmentSyncKey(char, attrName);
    if (!key || getSelectedChar() !== char) return;

    const opts = { nativeSheetSynced: false, checkedValue: '1', ...(options || {}) };
    const nextValue = checked ? String(opts.checkedValue || '1') : '0';
    const delays = [0, 90, 250, 650, 1300];
    const characterId = getCharacterId(char);
    const observedModelMatches = () => {
      const attr = getCharAttrModel(char, attrName);
      return Boolean(attr && sheetCheckboxValue(attr.get('current')) === Boolean(checked));
    };

    if (!EQUIPMENT_SYNC_QUEUE.size()) EQUIPMENT_NATIVE_BURST = false;
    if (opts.nativeSheetSynced) EQUIPMENT_NATIVE_BURST = true;
    setEquipmentPendingState(char, attrName, checked);
    setHudSyncStatus('sync', 'Synchronisation equipement');

    EQUIPMENT_SYNC_QUEUE.start(key, delays, (attempt) => {
      if (getSelectedChar() !== char) return false;
      invalidateRepeatingSectionCacheForAttrName(char, attrName);

      // Write the fallback model once, never replay a stale user intent on retries.
      // Native sheet workers remain authoritative when their checkbox was clicked.
      if (!opts.nativeSheetSynced && attempt === 0) setCharAttrValue(char, attrName, nextValue);
      if (getSelectedChar() !== char) return false;

      const functions = ['update_inventory', 'update_inventory_totals', 'update_inventory_total', 'update_weight', 'update_encumbrance'];
      if (!opts.nativeSheetSynced) functions.push('update_load', 'update_carried_weight', 'update_carry_weight', 'update_equipment');
      for (const name of functions) {
        if (getSelectedChar() !== char) return false;
        invokeSheetFunction(name);
      }
      if (getSelectedChar() !== char) return false;
      if (observedModelMatches()) clearEquipmentPendingState(char, attrName);
      // The fallback path retains its existing weight recomputation contract.
      if (!opts.nativeSheetSynced && !EQUIPMENT_NATIVE_BURST) recomputeInventoryWeightTotal(char);

      renderHpState();
      if (currentSection === 'equipment' && currentPopup) refreshOpenPopupContent('equipment', { force: true });
      updateHudSyncIndicator();
      return true;
    }, (result, error) => {
      clearEquipmentPendingState(char, attrName);
      if (!EQUIPMENT_SYNC_QUEUE.size()) EQUIPMENT_NATIVE_BURST = false;
      if (getSelectedChar() !== char) return;
      invalidateRepeatingSectionCacheForAttrName(char, attrName);
      if (currentSection === 'equipment' && currentPopup) refreshOpenPopupContent('equipment', { force: true });
      updateHudSyncIndicator();
      const observed = result === 'done' && observedModelMatches();
      if (!observed) setHudSyncStatus('warn', 'Synchronisation equipement non confirmee');
      pushHudDebugEvent('equipment:sync-complete', {
        characterId, attrName, checked, observed, result,
        error: error ? String(error) : '',
        nativeSheetSynced: opts.nativeSheetSynced,
        weight: getInventoryWeightSyncState(char),
      }, { dedupeMs: 0 });
    });
  }

  function getEquipmentState() {
    const char = getSelectedChar();
    if (!char) return { groups: [], selected: null };

    const rows = getRepeatingSectionRows(char, 'repeating_inventory');
    const groups = new Map();
    let currentCategory = 'INVENTAIRE';

    function ensureCategory(name) {
      if (!groups.has(name)) groups.set(name, []);
      return groups.get(name);
    }

    ensureCategory(currentCategory);

    rows.forEach((row) => {
      const name = pickRowFieldValue(row.fields, ['itemname', 'name', 'item', 'item_name']);
      if (!name) return;

      const marker = name.match(/^\s*\[CAT\]\s*(.+)\s*$/i);
      if (marker) {
        currentCategory = normalizeEquipmentCategory(marker[1]);
        ensureCategory(currentCategory);
        return;
      }

      const equipField = pickRowFieldKey(row.fields, [
        'equipped',
        'itemequipped',
        'is_equipped',
        'isequipped',
        'equip',
      ]);

      const equipAttr = `repeating_inventory_${row.rowId}_${equipField || 'equipped'}`;
      const equipped = getInventoryRowEquipped(char, row, equipField);

      ensureCategory(currentCategory).push({
        key: `equip:${row.rowId}`,
        name,
        equipAttr,
        equipped,
      });
    });

    const result = Array.from(groups.entries())
      .map(([category, items]) => ({ category, items }))
      .filter((group) => group.items.length > 0);

    if (!result.length) {
      SELECTED_EQUIPMENT_CATEGORY = '';
      return { groups: [], selected: null };
    }

    const hasSelection = result.some((group) => group.category === SELECTED_EQUIPMENT_CATEGORY);
    if (!hasSelection) {
      SELECTED_EQUIPMENT_CATEGORY = result[0].category;
    }

    const selected =
      result.find((group) => group.category === SELECTED_EQUIPMENT_CATEGORY) || result[0];

    return { groups: result, selected };
  }

  function buildEquipmentContent() {
    const state = getEquipmentState();
    if (!state.groups.length) {
      return hudPanelHtml(
        'Équipement',
        '<div class="tm-mod-title">Équipement</div><div class="tm-mod-empty">Aucun item détecté</div>'
      );
    }

    const categoriesHtml = state.groups
      .map((group) => {
        const isActive = state.selected?.category === group.category;
        const activeClass = isActive ? ' is-active' : '';
        const tooltip = escapeHtml(`Catégorie : ${group.category} (${group.items.length})`);

        return `
          <button type="button"
            class="tm-fold-toggle tm-equip-category-btn${activeClass}"
            data-equip-category="${escapeHtml(group.category)}"
            data-label="${tooltip}">
            ${escapeHtml(group.category)} (${group.items.length})
          </button>
        `;
      })
      .join('');

    const selected = state.selected;
    const selectedTitle = selected ? escapeHtml(selected.category) : 'Aucune catégorie';
    const itemsHtml = selected?.items?.length
      ? selected.items
          .map((item) => {
            const tooltip = escapeHtml(`Objet : ${item.name}`);
            return `
              <label class="tm-equip-item" data-label="${tooltip}">
                <input
                  type="checkbox"
                  data-equip-attr="${escapeHtml(item.equipAttr)}"
                  ${item.equipped ? 'checked' : ''}>
                <span class="tm-equip-name">${escapeHtml(item.name)}</span>
              </label>
            `;
          })
          .join('')
      : '<div class="tm-mod-empty">Aucun item dans cette catégorie</div>';

    return hudSplitPanelHtml(
      'Équipement',
      `<div class="tm-mod-title">Équipement</div>
       <div class="tm-fold-block tm-fold-up">
         <div class="tm-fold-toggle tm-equip-static-toggle">Catégories</div>
         <div class="tm-fold-list tm-equip-cat-list">${categoriesHtml}</div>
       </div>`,
      `<div class="tm-detail-panel tm-equip-detail-panel">
        <div class="tm-detail-title">${selectedTitle}</div>
        <div class="tm-fold-list tm-equip-detail-list">${itemsHtml}</div>
      </div>`
    );
  }

/* ================= SPELLS ================= */

  function getSpellMemAttrName(rowId) {
    return `hud_spell_memorized_${String(rowId || '').trim()}`;
  }

  function getSpellPreparedAttrName(char, section, rowId, fields) {
    const sec = String(section || '').trim();
    const rid = String(rowId || '').trim();
    if (!char || !sec || !rid) return '';

    const preferredKey = pickRowFieldKey(fields || {}, [
      'spellprepared',
      'prepared',
      'isprepared',
      'prep',
      'spell_prepared',
      'prepared_flag',
      'memorized',
      'memorised',
    ]);
    if (preferredKey) {
      return `${sec}_${rid}_${preferredKey}`;
    }

    const candidates = [
      `${sec}_${rid}_spellprepared`,
      `${sec}_${rid}_prepared`,
      `${sec}_${rid}_isprepared`,
      `${sec}_${rid}_prep`,
      `${sec}_${rid}_spell_prepared`,
      `${sec}_${rid}_prepared_flag`,
      `${sec}_${rid}_memorized`,
      `${sec}_${rid}_memorised`,
    ];

    for (const name of candidates) {
      if (getCharAttrModel(char, name)) return name;
    }

    return '';
  }

  function getSpellPreparedState(char, section, rowId, fields) {
    const preparedAttr = getSpellPreparedAttrName(char, section, rowId, fields);
    if (preparedAttr) {
      const raw = getAttrCurrentValue(char, preparedAttr);
      return { memorized: isExplicitYesValue(raw), preparedAttr };
    }

    const fallbackAttr = getSpellMemAttrName(rowId);
    const rawFallback = getAttrCurrentValue(char, fallbackAttr);
    return { memorized: isExplicitYesValue(rawFallback), preparedAttr: '' };
  }

  function setSpellMemorized(rowId, preparedAttr, memorized) {
    const char = getSelectedChar();
    if (!char) return;

    const nextValue = memorized ? '1' : '0';

    if (preparedAttr) {
      setCharAttrValue(char, preparedAttr, nextValue);
      setSheetInputValueByAttrName(preparedAttr, nextValue);
      setSheetCheckboxByAttrName(preparedAttr, memorized);
    }

    // Keep HUD fallback attr for sheets that do not expose a prepared flag.
    setCharAttrValue(char, getSpellMemAttrName(rowId), nextValue);
  }

  function readSpellSlotAttrNumber(char, attrName) {
    const model = getCharAttrModel(char, attrName);
    if (!model) return NaN;
    const parsed = parseIntSafe(model.get('current'), NaN);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : NaN;
  }

  function findSpellSlotAttrByCandidates(char, candidates, options = null) {
    const opts = { preferPositive: true, preferLargestPositive: false, ...(options || {}) };
    const uniqueNames = Array.from(new Set((candidates || []).map((n) => String(n || '').trim()).filter(Boolean)));
    if (!uniqueNames.length) return '';

    const existing = uniqueNames
      .filter((name) => Boolean(getCharAttrModel(char, name)))
      .map((name) => ({ name, value: readSpellSlotAttrNumber(char, name) }));

    if (!existing.length) return '';

    if (opts.preferPositive) {
      const positives = existing.filter((entry) => Number.isFinite(entry.value) && entry.value > 0);
      if (positives.length) {
        if (opts.preferLargestPositive) {
          const best = positives.reduce((maxEntry, entry) =>
            entry.value > maxEntry.value ? entry : maxEntry
          );
          return best.name;
        }
        return positives[0].name;
      }
    }

    const numeric = existing.find((entry) => Number.isFinite(entry.value) && entry.value >= 0);
    if (numeric) return numeric.name;

    return existing[0].name;
  }

  function detectSpellSlotAttrs(char, level) {
    if (!char || level <= 0) return { maxAttr: '', remainingAttr: '', usedAttr: '' };

    const l = String(level);

    const maxCandidates = [
      `spell_slots_l${l}`,
      `spell_slots_lvl${l}`,
      `spell_slots_level${l}`,
      `lvl${l}_slots_total`,
      `level${l}_slots_total`,
      `l${l}_slots_total`,
      `spellslots_l${l}_total`,
      `spellslots_lvl${l}_total`,
    ];
    const remainingCandidates = [
      `spell_slots_l${l}_remaining`,
      `spell_slots_l${l}_remain`,
      `spell_slots_l${l}_rest`,
      `spell_slots_l${l}_left`,
      `spell_slots_l${l}_expended`,
      `spell_slots_l${l}_spent`,
      `lvl${l}_slots_remaining`,
      `level${l}_slots_remaining`,
      `l${l}_slots_remaining`,
      `lvl${l}_slots_expended`,
      `level${l}_slots_expended`,
      `l${l}_slots_expended`,
      `spellslots_l${l}_remaining`,
      `spellslots_lvl${l}_remaining`,
      `spellslots_l${l}_expended`,
      `spellslots_lvl${l}_expended`,
      // On some sheets, "current" stores remaining slots, not expended.
      `spell_slots_l${l}_current`,
      `spell_slots_lvl${l}_current`,
      `spell_slots_level${l}_current`,
      `lvl${l}_slots_current`,
      `level${l}_slots_current`,
      `l${l}_slots_current`,
      `spellslots_l${l}_current`,
      `spellslots_lvl${l}_current`,
    ];
    const usedCandidates = [
      `spell_slots_l${l}_used`,
      `spellslots_l${l}_used`,
      `spellslots_lvl${l}_used`,
    ];
    const currentCandidates = [
      `spell_slots_l${l}_current`,
      `spell_slots_lvl${l}_current`,
      `spell_slots_level${l}_current`,
      `lvl${l}_slots_current`,
      `level${l}_slots_current`,
      `l${l}_slots_current`,
      `spellslots_l${l}_current`,
      `spellslots_lvl${l}_current`,
    ];

    let maxAttr = findSpellSlotAttrByCandidates(char, maxCandidates, { preferPositive: true, preferLargestPositive: true });
    let remainingAttr = findSpellSlotAttrByCandidates(char, remainingCandidates, { preferPositive: true, preferLargestPositive: true });
    let usedAttr = findSpellSlotAttrByCandidates(char, usedCandidates, { preferPositive: true });

    if (!maxAttr || !remainingAttr || !usedAttr) {
      const allAttrNames = (char.attribs?.models || [])
        .map((attr) => String(attr.get('name') || '').trim())
        .filter(Boolean);
      const levelRegex = new RegExp(`(?:^|_|-)(?:l|lvl|level)?${l}(?:_|-|$)`, 'i');
      const pool = allAttrNames.filter(
        (name) => /(slot|slots|spellslot|emplacement|emplacements)/i.test(name) && levelRegex.test(name)
      );
      const pickFromPool = (pattern, options = null) =>
        findSpellSlotAttrByCandidates(
          char,
          pool.filter((name) => pattern.test(name)),
          options
        );

      if (!maxAttr) {
        maxAttr =
          pickFromPool(/(total|max|maximum|totaux)/i, { preferPositive: true, preferLargestPositive: true }) ||
          pickFromPool(/spell_slots_l\d+$/i, { preferPositive: true, preferLargestPositive: true }) ||
          maxAttr;
      }
      if (!remainingAttr) {
        remainingAttr =
          pickFromPool(/(remaining|remain|left|restant|restants|expended|spent)/i, { preferPositive: true, preferLargestPositive: true }) ||
          pickFromPool(/(current|courant)/i, { preferPositive: true, preferLargestPositive: true }) ||
          remainingAttr;
      }
      if (!usedAttr) {
        usedAttr =
          pickFromPool(/(used|consume|utilis|depens)/i, { preferPositive: true }) ||
          usedAttr;
      }
    }

    // `current` is ambiguous across sheets; prefer interpreting it as remaining slots.
    if (!remainingAttr) {
      remainingAttr = findSpellSlotAttrByCandidates(char, currentCandidates, {
        preferPositive: true,
        preferLargestPositive: true,
      });
    }

    if (usedAttr && remainingAttr && usedAttr === remainingAttr) {
      usedAttr = '';
    }

    return { maxAttr: maxAttr || '', remainingAttr: remainingAttr || '', usedAttr: usedAttr || '' };
  }

  function getSpellSlotsState(char, level) {
    if (!char || level <= 0) return null;

    const attrs = detectSpellSlotAttrs(char, level);
    if (!attrs.maxAttr && !attrs.remainingAttr && !attrs.usedAttr) return null;

    const maxRaw = attrs.maxAttr ? getAttrCurrentValue(char, attrs.maxAttr) : '';
    const remainingRaw = attrs.remainingAttr ? getAttrCurrentValue(char, attrs.remainingAttr) : '';
    const usedRaw = attrs.usedAttr ? getAttrCurrentValue(char, attrs.usedAttr) : '';

    const maxParsed = parseIntSafe(maxRaw, NaN);
    const remainingParsed = parseIntSafe(remainingRaw, NaN);
    const usedParsed = parseIntSafe(usedRaw, NaN);
    const remainingName = String(attrs.remainingAttr || '').toLowerCase();
    const usedName = String(attrs.usedAttr || '').toLowerCase();
    const remainingLooksExplicit = /(remaining|remain|left|restant|restants|current|courant|expended|spent)/i.test(remainingName);
    const usedLooksExplicit = /(used|consume|utilis|depens)/i.test(usedName);
    const usedLooksCurrentOnly = /(current|courant)/i.test(usedName) && !usedLooksExplicit;

    let max = Number.isFinite(maxParsed) ? Math.max(0, maxParsed) : NaN;
    let remaining = Number.isFinite(remainingParsed) ? Math.max(0, remainingParsed) : NaN;
    let used = Number.isFinite(usedParsed) ? Math.max(0, usedParsed) : NaN;

    // On some legacy sheets, the only exposed counter is `..._current` and it means remaining slots.
    if (!attrs.remainingAttr && attrs.usedAttr && usedLooksCurrentOnly && Number.isFinite(used)) {
      remaining = used;
      used = Number.isFinite(max) ? Math.max(0, max - remaining) : 0;
    }

    if (!Number.isFinite(remaining) && Number.isFinite(max) && Number.isFinite(used)) {
      remaining = Math.max(0, max - used);
    }

    if (!Number.isFinite(used) && Number.isFinite(max) && Number.isFinite(remaining)) {
      used = Math.max(0, max - remaining);
    }

    if (!Number.isFinite(max) && Number.isFinite(remaining) && Number.isFinite(used)) {
      max = Math.max(0, remaining + used);
    }

    if (!Number.isFinite(max) && Number.isFinite(remaining)) {
      max = remaining;
    }

    if (!Number.isFinite(remaining)) remaining = 0;
    if (!Number.isFinite(used)) used = Number.isFinite(max) ? Math.max(0, max - remaining) : 0;
    if (!Number.isFinite(max)) max = Math.max(remaining, used);

    // Some sheets expose duplicate slot attrs where one stays at 0.
    // Normalize obviously incoherent states to keep HUD aligned with sheet values.
    if (max > 0 && remaining === 0 && used === 0) {
      remaining = max;
      used = 0;
    } else if (max > 0 && remaining + used !== max) {
      if (usedLooksExplicit && !remainingLooksExplicit) {
        remaining = Math.max(0, max - used);
      } else if (remainingLooksExplicit && !usedLooksExplicit) {
        used = Math.max(0, max - remaining);
      } else if (usedLooksCurrentOnly) {
        remaining = Math.max(0, Math.min(max, used));
        used = Math.max(0, max - remaining);
      } else if (remaining === used) {
        // When both attrs mirror the same counter, prefer displaying remaining slots.
        remaining = Math.max(0, max - used);
      } else if (remaining === 0 && used >= 0) {
        remaining = Math.max(0, max - used);
      } else if (used === 0 && remaining >= 0) {
        used = Math.max(0, max - remaining);
      }
    }

    if (max > 0) {
      remaining = Math.min(max, remaining);
      used = Math.min(max, used);
    }

    return {
      level,
      max,
      used,
      remaining,
      maxAttr: attrs.maxAttr,
      remainingAttr: attrs.remainingAttr,
      usedAttr: attrs.usedAttr,
    };
  }

  function consumeSpellSlot(levelRaw) {
    const level = parseIntSafe(levelRaw, 0);
    if (!Number.isFinite(level) || level <= 0) return;

    const char = getSelectedChar();
    if (!char) return;
    const slots = getSpellSlotsState(char, level);
    if (!slots) return;

    if (slots.remainingAttr) {
      const nextRemaining = Math.max(0, slots.remaining - 1);
      setCharAttrValue(char, slots.remainingAttr, String(nextRemaining));
      if (slots.usedAttr && slots.max > 0) {
        const nextUsed = Math.max(0, slots.max - nextRemaining);
        setCharAttrValue(char, slots.usedAttr, String(nextUsed));
      }
    } else if (slots.usedAttr) {
      const usedName = String(slots.usedAttr || '').toLowerCase();
      const usedLooksExplicit = /(used|consume|utilis|depens)/i.test(usedName);
      const usedLooksCurrentOnly = /(current|courant)/i.test(usedName) && !usedLooksExplicit;
      if (usedLooksCurrentOnly) {
        const currentValueRaw = getAttrCurrentValue(char, slots.usedAttr);
        const currentValue = parseIntSafe(currentValueRaw, slots.remaining);
        const nextRemaining = Math.max(0, currentValue - 1);
        setCharAttrValue(char, slots.usedAttr, String(nextRemaining));
      } else {
        const nextUsed = slots.max > 0 ? Math.min(slots.max, slots.used + 1) : slots.used + 1;
        setCharAttrValue(char, slots.usedAttr, String(nextUsed));
      }
    }

    if (currentSection === 'spells' && currentPopup) {
      refreshOpenPopupContent('spells', { force: true });
    }
  }

  function parseSpellSectionLevel(sectionName) {
    const section = String(sectionName || '').trim();
    if (!section) return 0;

    const match = section.match(/^repeating_spell-([^_]+)$/i);
    const rawToken = String(match?.[1] || '').trim();
    if (!rawToken) return 0;

    const token = rawToken
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[_\s-]+/g, '');

    const numeric = parseIntSafe(token, NaN);
    if (Number.isFinite(numeric)) return Math.max(0, numeric);

    if (
      token === 'cantrip' ||
      token === 'cantrips' ||
      token === 'tourdemagie' ||
      token === 'toursdemagie'
    ) {
      return 0;
    }

    const digits = token.match(/\d+/);
    if (digits?.[0]) return Math.max(0, parseIntSafe(digits[0], 0));

    return 0;
  }

  function getSpellSections(char) {

    const attrs = char?.attribs?.models || [];
    const sections = new Set();

    attrs.forEach((attr) => {
      const name = String(attr.get('name') || '').trim();
      const match = name.match(/^(repeating_spell-[^_]+)_/i);
      if (!match) return;
      sections.add(match[1]);
    });

    return Array.from(sections).sort((a, b) => {
      const la = parseSpellSectionLevel(a);
      const lb = parseSpellSectionLevel(b);
      return lb - la;
    });
  }

  function spellLooksLikeRollPayload(value) {
    const v = String(value || '').trim();
    if (!v) return false;
    return (
      v.includes('&{template:') ||
      v.includes('/roll') ||
      v.includes('/r ') ||
      v.includes('[[') ||
      v.includes('%{') ||
      v.includes('@{')
    );
  }

  function triggerSpellOutputFromSheet(section, rowId, spellName = '') {
    const sec = String(section || '').trim();
    const rid = String(rowId || '').trim();
    if (!sec || !rid) return false;

    const char = getSelectedChar();
    if (!char) return false;

    const escSec = escapeAttrSelectorValue(sec);
    const escRid = escapeAttrSelectorValue(rid);
    const rowEl = getRepeatingRowElementFromDom(sec, rid, spellName);

    if (isElementNode(rowEl)) {
      const outputBtn =
        rowEl.querySelector('button[name="roll_output"][type="roll"]') ||
        rowEl.querySelector('button[name$="_output"][type="roll"]') ||
        rowEl.querySelector('button[name*="output"][type="roll"]');
      if (isElementNode(outputBtn)) {
        if (clickOwnedSheetNode(outputBtn, char)) return true;
      }
    }

    const rows = getRepeatingSectionRows(char, sec);
    const rowIndex = rows.findIndex((row) => String(row?.rowId || '').trim() === rid);
    const indexedPrefix = rowIndex >= 0 ? `${sec}_$${rowIndex}` : '';

    const buttonSelectors = [
      `button[name="roll_${escSec}_${escRid}_output"]`,
      `button[name="roll_${escSec}_${escRid}_roll_output"]`,
      rowIndex >= 0 ? `button[name="roll_${escSec}_$${rowIndex}_output"]` : '',
      rowIndex >= 0 ? `button[name="roll_${escSec}_$${rowIndex}_roll_output"]` : '',
      `[data-reprowid="${escRid}"] button[name="roll_output"][type="roll"]`,
      `[data-itemid="${escRid}"] button[name="roll_output"][type="roll"]`,
      `.repitem[data-reprowid="${escRid}"] button[name="roll_output"][type="roll"]`,
      `.repitem[data-itemid="${escRid}"] button[name="roll_output"][type="roll"]`,
      `button[name*="roll_${escSec}_${escRid}"][name*="output"]`,
      `button[name^="roll_repeating_spell-"][name*="${escRid}"][name*="output"]`,
    ].filter(Boolean);

    for (const selector of buttonSelectors) {
      const btn = querySheetDocument(selector);
      if (!(isElementNode(btn))) continue;
      if (clickOwnedSheetNode(btn, char)) return true;
    }

    const attrCandidates = [
      `${sec}_${rid}_output`,
      `${sec}_${rid}_roll_output`,
      indexedPrefix ? `${indexedPrefix}_output` : '',
      indexedPrefix ? `${indexedPrefix}_roll_output` : '',
    ].filter(Boolean);

    for (const attrName of attrCandidates) {
      const model = getCharAttrModel(char, attrName);
      if (!model) continue;
      const raw = String(model.get('current') || '').trim();
      if (!raw) continue;
      // Do not send raw spell templates directly: they often contain local @{spell...} refs.
      // Route through character context like capabilities/traits.
      sendCommand(`@{${char.get('name')}|${attrName}}`);
      return true;
    }

    const abilityCandidates = [
      `${sec}_${rid}_output`,
      `${sec}_${rid}_roll_output`,
      indexedPrefix ? `${indexedPrefix}_output` : '',
      indexedPrefix ? `${indexedPrefix}_roll_output` : '',
    ].filter(Boolean);
    const abilityNames = new Set(
      (char?.abilities?.models || [])
        .map((model) => String(model?.get?.('name') || '').trim())
        .filter(Boolean)
    );

    for (const ability of abilityCandidates) {
      if (!abilityNames.has(ability)) continue;
      const cmd = buildCustomSheetActionCommand(ability);
      if (!cmd) continue;
      sendCommand(cmd);
      return true;
    }

    for (const ability of abilityCandidates) {
      sendCommand(`%{${char.get('name')}|${ability}}`);
      return true;
    }

    return false;
  }

  function triggerSpellRollFromSheet(section, rowId, rollAttrName = '') {
    const sec = String(section || '').trim();
    const rid = String(rowId || '').trim();
    if (!sec || !rid) return false;

    const char = getSelectedChar();
    if (!char) return false;

    const preferredAttr = String(rollAttrName || '').trim();
    const attrCandidates = [
      preferredAttr,
      `${sec}_${rid}_roll`,
      `${sec}_${rid}_spell_roll`,
      `${sec}_${rid}_rollspell`,
      `${sec}_${rid}_roll_spell`,
      `${sec}_${rid}_spellattack`,
      `${sec}_${rid}_attack`,
    ].filter(Boolean);

    const escSec = escapeAttrSelectorValue(sec);
    const escRid = escapeAttrSelectorValue(rid);

    const rowRoots = Array.from(
      queryAllSheetDocuments(`[data-reprowid="${escRid}"], [data-itemid="${escRid}"], .repitem[data-reprowid="${escRid}"]`)
    );
    for (const rowEl of rowRoots) {
      const rollBtn =
        rowEl.querySelector('button[type="roll"]') ||
        rowEl.querySelector('button[name^="roll_"]') ||
        rowEl.querySelector('button[name*="roll"]');
      if (isElementNode(rollBtn)) {
        if (clickOwnedSheetNode(rollBtn, char)) return true;
      }
    }

    const buttonSelectors = [
      `button[name^="roll_${escSec}_${escRid}_"]`,
      `button[name^="roll_repeating_spell-"][name*="${escRid}"]`,
      `button[name="roll_${escSec}_${escRid}_spell"]`,
      `button[name="roll_${escSec}_${escRid}_rollspell"]`,
      `button[name="roll_${escSec}_${escRid}_roll_spell"]`,
      `button[name*="roll_${escSec}_${escRid}"]`,
      `[data-reprowid="${escRid}"] button[type="roll"]`,
      `[data-itemid="${escRid}"] button[type="roll"]`,
      `.repitem[data-reprowid="${escRid}"] button[type="roll"]`,
    ];

    for (const selector of buttonSelectors) {
      const btn = querySheetDocument(selector);
      if (!(isElementNode(btn))) continue;
      if (clickOwnedSheetNode(btn, char)) return true;
    }

    for (const attrName of attrCandidates) {
      const model = getCharAttrModel(char, attrName);
      if (!model) continue;
      const raw = String(model.get('current') || '').trim();
      if (!spellLooksLikeRollPayload(raw)) continue;
      sendCommand(raw);
      return true;
    }

    const abilityCandidates = [
      `${sec}_${rid}_rollspell`,
      `${sec}_${rid}_roll_spell`,
      `${sec}_${rid}_spell_roll`,
      `${sec}_${rid}_roll`,
    ];
    for (const ability of abilityCandidates) {
      const cmd = buildCustomSheetActionCommand(ability);
      if (!cmd) continue;
      sendCommand(cmd);
      return true;
    }

    return false;
  }

  function readFormControlCurrentValue(control) {
    if (!isOwnedSheetNode(control)) return '';
    if (isInputNode(control)) {
      const type = String(control.type || '').toLowerCase();
      if (type === 'hidden') {
        const rawAttrValue = control.getAttribute('value');
        if (rawAttrValue != null && String(rawAttrValue).trim() !== '') {
          return String(rawAttrValue).trim();
        }
        return String(control.value || '').trim();
      }
      if (type === 'checkbox') {
        return control.checked ? String(control.value || '1').trim() : '0';
      }
      return String(control.value || '').trim();
    }
    if (isFormControlNode(control)) {
      return String(control.value || '').trim();
    }
    return '';
  }

  function findSpellRowElementByName(sectionName, spellName, rowIdHint = '') {
    const section = String(sectionName || '').trim();
    const label = normalizeTextToken(spellName);
    if (!section || !label) return null;

    const escSection = escapeAttrSelectorValue(section);
    const container = querySheetDocument(`.repcontainer[data-groupname="${escSection}"]`);
    if (!(isElementNode(container))) return null;

    const hint = String(rowIdHint || '').trim();
    const rows = Array.from(container.querySelectorAll('.repitem[data-reprowid], .repitem[data-itemid]'));
    let fallback = null;
    for (const rowEl of rows) {
      const nameEl =
        rowEl.querySelector('.display .spellname[name="attr_spellname"]') ||
        rowEl.querySelector('.display .spellname') ||
        rowEl.querySelector('button.spellcard .spellname') ||
        rowEl.querySelector('.details span[name="attr_spellname"]');
      const rowName = normalizeTextToken(nameEl?.textContent || '');
      if (!rowName || rowName !== label) continue;

      const rid = String(rowEl.getAttribute('data-reprowid') || rowEl.getAttribute('data-itemid') || '').trim();
      if (hint && rid && rid === hint) return rowEl;
      if (!fallback) fallback = rowEl;
    }

    return fallback;
  }

  function getRepeatingRowElementFromDom(sectionName, rowId, spellName = '') {
    const rid = String(rowId || '').trim();
    if (!rid && !spellName) return null;

    const escRid = escapeAttrSelectorValue(rid);
    const section = String(sectionName || '').trim();
    if (section && rid) {
      const escSection = escapeAttrSelectorValue(section);
      const inSection =
        querySheetDocument(`.repcontainer[data-groupname="${escSection}"] .repitem[data-reprowid="${escRid}"]`) ||
        querySheetDocument(`.repcontainer[data-groupname="${escSection}"] [data-reprowid="${escRid}"]`) ||
        querySheetDocument(`.repcontainer[data-groupname="${escSection}"] [data-itemid="${escRid}"]`);
      if (isElementNode(inSection)) return inSection;
    }

    if (rid) {
      const globalMatch =
        querySheetDocument(`.repitem[data-reprowid="${escRid}"]`) ||
        querySheetDocument(`[data-reprowid="${escRid}"]`) ||
        querySheetDocument(`[data-itemid="${escRid}"]`);
      if (isElementNode(globalMatch)) return globalMatch;
    }

    return findSpellRowElementByName(section, spellName, rid);
  }

  function getRepeatingRowFieldFromDom(sectionName, rowId, attrName, options = null) {
    const rid = String(rowId || '').trim();
    const name = String(attrName || '').trim();
    if (!rid || !name) return '';

    const opts = { preferDisplay: false, ...(options || {}) };
    const escName = escapeAttrSelectorValue(name);

    const rowEl = getRepeatingRowElementFromDom(sectionName, rid);
    if (!(isElementNode(rowEl))) return '';

    const pickValue = (controls) => {
      let fallback = '';
      for (const control of controls) {
        const value = readFormControlCurrentValue(control);
        if (!value) continue;
        if (!fallback) fallback = value;
        if (value !== '0') return value;
      }
      return fallback;
    };

    if (opts.preferDisplay) {
      // For spell components, always prefer hidden values from the compact display header.
      const compMatch = name.match(/^attr_spellcomp_([vsm])$/i);
      if (compMatch) {
        const letter = String(compMatch[1] || '').toLowerCase();
        const displayHidden = rowEl.querySelector(`.display input.${letter}[name="${escName}"]`);
        if (displayHidden) {
          const displayValue = readFormControlCurrentValue(displayHidden);
          if (displayValue) return displayValue;
          return '0';
        }
      }

      const displayControls = Array.from(
        rowEl.querySelectorAll(`.display input[name="${escName}"], .display textarea[name="${escName}"], .display select[name="${escName}"]`)
      );
      if (displayControls.length) {
        return pickValue(displayControls);
      }
    }

    const allControls = Array.from(
      rowEl.querySelectorAll(`input[name="${escName}"], textarea[name="${escName}"], select[name="${escName}"]`)
    );
    return pickValue(allControls);
  }

  function withSpellDomFieldOverrides(sectionName, rowId, fields) {
    const merged = { ...(fields || {}) };
    const overrides = [
      ['spellcomp', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellcomp')],
      ['spellcomp_v', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellcomp_v', { preferDisplay: true })],
      ['spellcomp_s', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellcomp_s', { preferDisplay: true })],
      ['spellcomp_m', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellcomp_m', { preferDisplay: true })],
      ['spellconcentration', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellconcentration', { preferDisplay: true })],
      ['spellcomp_materials', getRepeatingRowFieldFromDom(sectionName, rowId, 'attr_spellcomp_materials')],
    ];

    overrides.forEach(([key, value]) => {
      if (value === '') return;
      merged[key] = value;
    });

    return merged;
  }

  function readSpellRowStateFromDom(rowEl) {
    if (!isElementNode(rowEl) || !isOwnedSheetNode(rowEl)) return null;

    const gatherControlsByName = (attrName, preferClass = '') => {
      const escName = escapeAttrSelectorValue(attrName);
      const cls = String(preferClass || '').trim();
      const parts = [];
      if (cls) {
        parts.push(Array.from(rowEl.querySelectorAll(`.display input[type="hidden"].${cls}[name="${escName}"]`)));
      }
      parts.push(Array.from(rowEl.querySelectorAll(`.display input[type="hidden"][name="${escName}"]`)));
      parts.push(Array.from(rowEl.querySelectorAll(`input[type="hidden"][name="${escName}"]`)));
      if (cls) {
        parts.push(Array.from(rowEl.querySelectorAll(`.display input.${cls}[name="${escName}"], .display textarea.${cls}[name="${escName}"], .display select.${cls}[name="${escName}"]`)));
      }
      parts.push(Array.from(rowEl.querySelectorAll(`.display input[name="${escName}"], .display textarea[name="${escName}"], .display select[name="${escName}"]`)));
      parts.push(Array.from(rowEl.querySelectorAll(`input[name="${escName}"], textarea[name="${escName}"], select[name="${escName}"]`)));

      const seen = new Set();
      const merged = [];
      parts.forEach((group) => {
        group.forEach((ctrl) => {
          if (seen.has(ctrl)) return;
          seen.add(ctrl);
          merged.push(ctrl);
        });
      });
      return merged;
    };

    const pickRawNamedValue = (attrName, options = null) => {
      const opts = { token: '', preferClass: '', ...(options || {}) };
      const controls = gatherControlsByName(attrName, opts.preferClass);
      if (!controls.length) return '';

      const values = controls
        .map((control) => readFormControlCurrentValue(control))
        .map((v) => String(v || '').trim())
        .filter(Boolean);
      if (!values.length) return '';

      if (opts.token) {
        const recognized = values.find((raw) => isDisabledSpellFlagValue(raw) || isEnabledSpellFlagValue(raw, opts.token));
        if (recognized) return recognized;
      }
      return values[0];
    };

    const vRaw = pickRawNamedValue('attr_spellcomp_v', { token: 'v', preferClass: 'v' });
    const sRaw = pickRawNamedValue('attr_spellcomp_s', { token: 's', preferClass: 's' });
    const mRaw = pickRawNamedValue('attr_spellcomp_m', { token: 'm', preferClass: 'm' });
    const cRaw = pickRawNamedValue('attr_spellconcentration', { token: 'concentration', preferClass: 'spellconcentration' });
    const rRaw = pickRawNamedValue('attr_spellritual', { token: 'ritual', preferClass: 'spellritual' });
    const material = pickRawNamedValue('attr_spellcomp_materials');

    const cConc = parseSpellFlagRaw(cRaw, 'concentration');
    const cShort = parseSpellFlagRaw(cRaw, 'c');
    const rRitual = parseSpellFlagRaw(rRaw, 'ritual');
    const rShort = parseSpellFlagRaw(rRaw, 'r');
    const componentFlags = {
      v: parseSpellFlagRaw(vRaw, 'v'),
      s: parseSpellFlagRaw(sRaw, 's'),
      m: parseSpellFlagRaw(mRaw, 'm'),
      c: cConc != null ? cConc : cShort,
      r: rRitual != null ? rRitual : rShort,
    };

    return { componentFlags, material };
  }

  function getSpellDomRowStateMap(sectionName) {
    const map = new Map();
    const section = String(sectionName || '').trim();
    if (!section) return map;

    const escSection = escapeAttrSelectorValue(section);
    const container = querySheetDocument(`.repcontainer[data-groupname="${escSection}"]`);
    if (!(isElementNode(container))) return map;

    const rowElements = Array.from(container.querySelectorAll('.repitem[data-reprowid], .repitem[data-itemid]'));
    rowElements.forEach((rowEl) => {
      const rowId = String(rowEl.getAttribute('data-reprowid') || rowEl.getAttribute('data-itemid') || '').trim();
      if (!rowId) return;
      const state = readSpellRowStateFromDom(rowEl);
      if (!state) return;
      map.set(rowId, state);
      map.set(rowId.toLowerCase(), state);
    });

    return map;
  }

  function getSpellDomRowState(map, rowId) {
    if (!(map instanceof Map)) return null;
    const rid = String(rowId || '').trim();
    if (!rid) return null;
    return map.get(rid) || map.get(rid.toLowerCase()) || null;
  }

  function getSpellsState() {
    const char = getSelectedChar();
    if (!char) return { levels: [], selected: null, hasMemorized: false, filterMemOnly: false };

    const sections = getSpellSections(char);
    const byLevel = new Map();
    let hasMemorized = false;

    sections.forEach((section) => {
      const level = parseSpellSectionLevel(section);

      if (!byLevel.has(level)) byLevel.set(level, []);
      const spellDomStateMap = getSpellDomRowStateMap(section);

      const rows = getRepeatingSectionRows(char, section);
      rows.forEach((row) => {
        const spellFields = withSpellDomFieldOverrides(section, row.rowId, row.fields);
        const name = pickRowFieldValue(spellFields, ['spellname', 'name']);
        if (!name) return;

        const description = pickRowFieldValue(spellFields, [
          'spelldescription',
          'spell_description',
          'description',
          'spellcontent',
          'content',
          'desc',
        ]);
        const castingTime = pickRowFieldValue(spellFields, [
          'spellcastingtime',
          'castingtime',
          'casting_time',
          'spellcasting_time',
        ]);
        const range = pickRowFieldValue(spellFields, ['spellrange', 'range']);
        const target = pickRowFieldValue(spellFields, [
          'spelltarget',
          'target',
          'targets',
          'spell_target',
        ]);
        const duration = pickRowFieldValue(spellFields, [
          'spellduration',
          'duration',
          'spell_duration',
          'duration_text',
        ]);
        const fieldComponentFlags = spellComponentFlagsFromFields(spellFields, duration);
        const fieldMaterial = spellMaterialFromFields(spellFields);
        const domRowState =
          getSpellDomRowState(spellDomStateMap, row.rowId) ||
          readSpellRowStateFromDom(getRepeatingRowElementFromDom(section, row.rowId, name));
        const mergeFlag = (domFlag, fieldFlag) => (domFlag == null ? Boolean(fieldFlag) : Boolean(domFlag));
        const componentFlags = {
          v: mergeFlag(domRowState?.componentFlags?.v, fieldComponentFlags.v),
          s: mergeFlag(domRowState?.componentFlags?.s, fieldComponentFlags.s),
          m: mergeFlag(domRowState?.componentFlags?.m, fieldComponentFlags.m),
          c: mergeFlag(domRowState?.componentFlags?.c, fieldComponentFlags.c),
          r: mergeFlag(domRowState?.componentFlags?.r, fieldComponentFlags.r),
        };
        const material = domRowState?.material ? domRowState.material : fieldMaterial;
        const rollField =
          pickRowFieldKey(spellFields, ['spell', 'rollspell', 'roll_spell', 'attack', 'roll']) ||
          'spell';
        const rollAttr = `${section}_${row.rowId}_${rollField}`;
        const preparedState = getSpellPreparedState(char, section, row.rowId, spellFields);
        // Cantrips (Niv 0 / Tours de magie) are always considered memorized.
        const memorized = level === 0 ? true : preparedState.memorized;
        if (memorized) hasMemorized = true;

        byLevel.get(level).push({
          key: `spell:${section}:${row.rowId}`,
          section,
          rowId: row.rowId,
          rollAttr,
          preparedAttr: preparedState.preparedAttr,
          name,
          level,
          memorized,
          description,
          castingTime,
          range,
          target,
            material,
          componentFlags,
          duration,
          summary: shortSummary(description, 120),
        });
      });
    });

    const levelsAll = Array.from(byLevel.keys())
      .sort((a, b) => b - a)
      .map((level) => {
        const items = byLevel.get(level) || [];
        items.sort((a, b) => {
          const byMem = Number(b.memorized) - Number(a.memorized);
          if (byMem !== 0) return byMem;
          return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
        });

        return {
          level,
          slots: getSpellSlotsState(char, level),
          items,
        };
      })
      .filter((group) => group.items.length > 0);

    if (!levelsAll.length) {
      return { levels: [], selected: null, hasMemorized: false, filterMemOnly: false };
    }

    levelsAll.forEach((group, idx) => {
      if (typeof SPELL_LEVEL_OPEN[group.level] !== 'boolean') {
        SPELL_LEVEL_OPEN[group.level] = idx === 0;
      }
    });

    const filterMemOnly = hasMemorized && !SPELL_SHOW_ALL;
    const levels = levelsAll
      .map((group) => ({
        ...group,
        items: filterMemOnly ? group.items.filter((item) => item.memorized) : group.items,
      }))
      .filter((group) => group.items.length > 0);

    const allItems = levels.flatMap((group) => group.items);
    let selected = allItems.find((item) => item.key === SELECTED_SPELL_KEY) || null;
    if (!selected && allItems.length) {
      selected = allItems[0];
      SELECTED_SPELL_KEY = selected.key;
    }

    return { levels, selected, hasMemorized, filterMemOnly };
  }

  function buildSpellsContent() {
    const state = getSpellsState();
    if (!state.levels.length) {
      return hudPanelHtml(
        'Sorts',
        '<div class="tm-mod-title">Sorts</div><div class="tm-mod-empty">Aucun sort détecté</div>'
      );
    }

    const filterToggle = state.hasMemorized
      ? `
        <button type="button" class="tm-spell-filter-toggle" data-spell-toggle-all="1" data-label="Filtre de sorts">
          ${state.filterMemOnly ? 'Afficher tous les sorts' : 'Réduire aux mémorisés'}
        </button>
      `
      : '';

    const levelsHtml = state.levels
      .map((group) => {
        const isOpen = Boolean(SPELL_LEVEL_OPEN[group.level]);
        const marker = isOpen ? '-' : '+';

        const spellsHtml = isOpen
          ? `
            <div class="tm-fold-list">
              ${group.items
                .map((spell) => {
                  const activeClass = state.selected?.key === spell.key ? 'is-active' : '';
                  const tooltip = escapeHtml(
                    spell.summary ? `${spell.name} : ${spell.summary}` : `Sort : ${spell.name}`
                  );
                  const leftBadge = buildSpellBadgesHtml(spell.componentFlags, {
                    v: false,
                    s: false,
                    m: false,
                    c: true,
                    r: true,
                  });
                  return `
                    <div class="tm-spell-row ${spell.memorized ? 'is-memorized' : ''}" data-label="${tooltip}">
                      <input
                        class="tm-spell-mem"
                        type="checkbox"
                        data-spell-mem-rowid="${escapeHtml(spell.rowId)}"
                        data-spell-mem-attr="${escapeHtml(spell.preparedAttr || '')}"
                        ${spell.level === 0 ? 'data-spell-cantrip="1" disabled' : ''}
                        ${spell.memorized ? 'checked' : ''}>
                      <button type="button"
                        class="tm-list-item tm-spell-item ${activeClass} ${spell.memorized ? 'is-memorized' : 'is-unmemorized'}"
                        data-spell-item="${escapeHtml(spell.key)}"
                        data-spell-rowid="${escapeHtml(spell.rowId)}"
                        data-spell-section="${escapeHtml(spell.section)}"
                        data-spell-rollattr="${escapeHtml(spell.rollAttr)}"
                        data-label="${tooltip}">
                        <span class="tm-spell-item-name">${escapeHtml(spell.name)}</span>
                        ${leftBadge}
                      </button>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          : '';

        const slotsHtml =
          group.slots
            ? `
              <div class="tm-spell-slot-wrap">
                <span class="tm-spell-slot-count ${group.slots.remaining <= 0 ? 'is-empty' : ''}">
                  ${escapeHtml(group.slots.remaining)}/${escapeHtml(group.slots.max)}
                </span>
                <button type="button"
                  class="tm-spell-slot-use"
                  data-spell-slot-use="${escapeHtml(group.level)}"
                  data-label="Utiliser 1 emplacement de niveau ${escapeHtml(group.level)}">-</button>
              </div>
            `
            : '';

        return `
          <div class="tm-fold-block">
            <div class="tm-spell-level-head">
              <button type="button"
                class="tm-fold-toggle tm-spell-level-toggle ${isOpen ? 'is-open' : 'is-closed'}"
                data-spell-level="${escapeHtml(group.level)}"
                aria-expanded="${isOpen ? 'true' : 'false'}"
                data-label="Niveau ${escapeHtml(group.level)}">
                <span class="tm-fold-title">Niv ${escapeHtml(group.level)}</span>
                <span class="tm-fold-chevron" aria-hidden="true">${marker}</span>
              </button>
              ${slotsHtml}
            </div>
            ${spellsHtml}
          </div>
        `;
      })
      .join('');

    const selected = state.selected;
    const detailTitle = selected ? escapeHtml(selected.name) : 'Détail';
    const selectedDomState = selected
      ? readSpellRowStateFromDom(getRepeatingRowElementFromDom(selected.section, selected.rowId, selected.name))
      : null;
    const selectedFlags = selected
      ? {
          v: selectedDomState?.componentFlags?.v == null ? Boolean(selected.componentFlags?.v) : Boolean(selectedDomState.componentFlags.v),
          s: selectedDomState?.componentFlags?.s == null ? Boolean(selected.componentFlags?.s) : Boolean(selectedDomState.componentFlags.s),
          m: selectedDomState?.componentFlags?.m == null ? Boolean(selected.componentFlags?.m) : Boolean(selectedDomState.componentFlags.m),
          c: selectedDomState?.componentFlags?.c == null ? Boolean(selected.componentFlags?.c) : Boolean(selectedDomState.componentFlags.c),
          r: selectedDomState?.componentFlags?.r == null ? Boolean(selected.componentFlags?.r) : Boolean(selectedDomState.componentFlags.r),
        }
      : null;
    const selectedMaterial = selected ? (selectedDomState?.material ? selectedDomState.material : selected.material) : '';
    const detailBadges = selected
      ? buildSpellBadgesHtml(selectedFlags, {
          v: true,
          s: true,
          m: true,
          c: false,
          r: true,
        })
      : '';
    const detailMeta = selected
      ? `
        <div class="tm-spell-meta">
          <div><span class="tm-spell-key">Incantation :</span> ${escapeHtml(selected.castingTime || '—')}</div>
          <div><span class="tm-spell-key">Portée :</span> ${escapeHtml(selected.range || '—')}</div>
          <div><span class="tm-spell-key">Cible :</span> ${escapeHtml(selected.target || '—')}</div>
          <div><span class="tm-spell-key">Composante :</span> ${escapeHtml(selectedMaterial || '—')}</div>
          <div><span class="tm-spell-key">Durée :</span> ${escapeHtml(selected.duration || '—')}</div>
        </div>
      `
      : '';
    const detailAction = selected
      ? `
        <button type="button"
          class="tm-detail-chat"
          data-spell-output-rowid="${escapeHtml(selected.rowId)}"
          data-spell-output-section="${escapeHtml(selected.section)}"
          data-spell-output-name="${escapeHtml(selected.name)}"
          data-label="Envoyer ${escapeHtml(selected.name)} dans le chat">
          Envoyer au chat
        </button>
      `
      : '';
    const detailBody = selected ? asMultilineHtml(selected.description) : '<span class="tm-detail-empty">Aucun sort.</span>';

    return hudSplitPanelHtml(
      'Sorts',
      `<div class="tm-mod-title">Sorts</div>${filterToggle}${levelsHtml}`,
      `<div class="tm-detail-panel">
        <div class="tm-detail-head">
          <div class="tm-detail-title">${detailTitle}</div>
          ${detailBadges}
        </div>
        ${detailAction}
        ${detailMeta}
        <div class="tm-detail-body">${detailBody}</div>
      </div>`
    );
  }

/* ================= BUILD ================= */

  function build(cols) {
    const rows = [[], [], []];
    cols.forEach((col) => {
      for (let i = 0; i < 3; i++) {
        rows[i].push(`<div class="tm-cell">${col[i] || ''}</div>`);
      }
    });
    return rows.map((r) => `<div class="tm-row">${r.join('')}</div>`).join('');
  }

  function buildCombatContent() {
    const actions = getCombatActions();
    const rows = [];

    if (!actions.length) {
      rows.push(
        `<div class="tm-row">
          <div class="tm-cell tm-cell-wide">
            <div class="tm-empty-combat" data-label="Aucune attaque détectée">Aucune attaque détectée</div>
          </div>
        </div>`
      );
      return rows.join('');
    }

    actions.forEach((action) => {
      rows.push(
        `<div class="tm-row">
          <div class="tm-cell tm-cell-wide">${combatActionButton(action.label, action.sheetAction)}</div>
        </div>`
      );
    });

    return rows.join('');
  }

  const SKILLS = [
    'acrobatics',
    'arcana',
    'athletics',
    'stealth',
    'animal_handling',
    'sleight_of_hand',
    'history',
    'intimidation',
    'insight',
    'investigation',
    'medicine',
    'nature',
    'perception',
    'performance',
    'persuasion',
    'religion',
    'survival',
    'deception',
  ];

/* ================= ROOT ================= */

  function hudIcon(name) {
    return `<img src="${icon(name)}" alt="" draggable="false">`;
  }

  function hudToggle(section, iconName, label, options = null) {
    const opts = options || {};
    const safeSection = escapeHtml(section);
    const safeLabel = escapeHtml(label);
    const extraClass = String(opts.className || '').trim();
    const className = `toggle${extraClass ? ` ${extraClass}` : ''}`;
    const badge = String(opts.badgeHtml || '');

    return `<div class="tm-toggle-anchor">
      <button
        type="button"
        class="${className}"
        data-sec="${safeSection}"
        data-label="${safeLabel}"
        aria-label="${safeLabel}"
        aria-expanded="false">${hudIcon(iconName)}${badge}</button>
    </div>`;
  }

  function hudTextToggle(section, label, text, options = null) {
    const opts = options || {};
    const safeSection = escapeHtml(section);
    const safeLabel = escapeHtml(label);
    const extraClass = String(opts.className || '').trim();
    const className = `toggle${extraClass ? ` ${extraClass}` : ''}`;

    return `<div class="tm-toggle-anchor">
      <button
        type="button"
        class="${className}"
        data-sec="${safeSection}"
        data-label="${safeLabel}"
        aria-label="${safeLabel}"
        aria-expanded="false">${text}</button>
    </div>`;
  }

  const root = document.createElement('div');
  root.id = 'tm-root';

  if (HUD_REACT_VIEW) {
    HUD_REACT_VIEW.mountToolbar(root, {labels:LABELS,icons:Object.fromEntries(['Fiches','coins','initiative','Red_Heart_plus','Red_Heart_minus','Green_Heart_plus','Green_Heart_minus','Blue_Hearth_plus','Blue_Hearth_minus','advantage','normal','disadvantage','Skills','Saves','Attributs','Ressources','Capacity','Equipements','Fight','Spells','Mods'].map(name=>[name,icon(name)]))});
  } else {
  root.innerHTML = `
    <div id="tm-bar" role="toolbar" aria-label="HUD Roll20">
      <div id="tm-left-tools" role="group" aria-label="Fiche et réglages">
        ${hudToggle('characters', 'Fiches', 'Fiches', {
          className: 'icon-only',
          badgeHtml: '<span class="tm-char-mode-badge" data-char-mode-badge>PJ</span>',
        })}
        ${hudToggle('currency', 'coins', 'Bourse', { className: 'icon-only' })}
        ${hudTextToggle('settings', 'HUD SYNC : Initialisation', '⚙️', {
          className: 'settings tm-sync-indicator tm-sync-sync',
        }).replace('aria-label="HUD SYNC : Initialisation"', 'aria-label="Réglages du HUD"').replace(
          'data-sec="settings"',
          'data-sec="settings" data-sync-indicator data-sync-status="sync"'
        )}
      </div>
      <div id="tm-roll-hp-wrap">
        <div id="tm-selected-token-debug" data-selected-token-debug data-label=""></div>
        <div id="tm-stats-grid" role="group" aria-label="Combat, points de vie et modes" data-label="Combat, points de vie et modes">
          <div class="tm-stats-col" data-col="1">
            <button type="button" class="hp-value" data-hp-value="max" data-label="HP Max : --" aria-label="HP Max">
              <span class="hp-number">--</span><span class="hp-caption">Max</span>
            </button>
            ${button('initiative')}
            <button type="button" class="hp-value" data-vital-value="ca" data-label="CA : --" aria-label="Classe d'armure">
              <span class="hp-number">--</span><span class="hp-caption">CA</span>
            </button>
          </div>
          <div class="tm-stats-col" data-col="2">
            <button type="button" class="hp-value" data-hp-value="current" data-label="HP Current : --" aria-label="HP actuels">
              <span class="hp-number">--</span><span class="hp-caption">Current</span>
            </button>
            <button type="button" class="hp-adjust hp-plus" data-hp-target="current" data-delta="1" data-label="+1 HP Current" aria-label="Ajouter 1 HP">${hudIcon('Red_Heart_plus')}</button>
            <button type="button" class="hp-adjust hp-minus" data-hp-target="current" data-delta="-1" data-label="-1 HP Current" aria-label="Retirer 1 HP">${hudIcon('Red_Heart_minus')}</button>
          </div>
          <div class="tm-stats-col" data-col="3">
            <button type="button" class="hp-value" data-hp-value="temp" data-label="HP Temp : --" aria-label="HP temporaires">
              <span class="hp-number">--</span><span class="hp-caption">Temp</span>
            </button>
            <button type="button" class="hp-adjust hp-plus" data-hp-target="temp" data-delta="1" data-label="+1 HP Temp" aria-label="Ajouter 1 HP temporaire">${hudIcon('Green_Heart_plus')}</button>
            <button type="button" class="hp-adjust hp-minus" data-hp-target="temp" data-delta="-1" data-label="-1 HP Temp" aria-label="Retirer 1 HP temporaire">${hudIcon('Green_Heart_minus')}</button>
          </div>
          <div class="tm-stats-col" data-col="4">
            <button type="button" class="hp-value dv-value" data-vital-value="dv" data-cmd="dv" data-label="DV : --" aria-label="Dés de vie">
              <span class="hp-number">--</span><span class="hp-caption">DV</span>
            </button>
            <button type="button" class="hp-adjust hp-plus" data-hp-target="dv" data-delta="1" data-label="+1 DV" aria-label="Ajouter 1 dé de vie">${hudIcon('Blue_Hearth_plus')}</button>
            <button type="button" class="hp-adjust hp-minus" data-hp-target="dv" data-delta="-1" data-label="-1 DV" aria-label="Retirer 1 dé de vie">${hudIcon('Blue_Hearth_minus')}</button>
          </div>
          <div class="tm-stats-col" data-col="5">
            ${button('death')}
            ${button('rest_long')}
            ${button('rest_short')}
          </div>
          <div class="tm-stats-col" data-col="6">
            <button type="button" class="mode-btn mode-adv" data-roll-mode="advantage" data-label="Mode avantage" aria-label="Mode avantage">${hudIcon('advantage')}</button>
            <button type="button" class="mode-btn mode-normal" data-roll-mode="normal" data-label="Mode normal" aria-label="Mode normal">${hudIcon('normal')}</button>
            <button type="button" class="mode-btn mode-dis" data-roll-mode="disadvantage" data-label="Mode désavantage" aria-label="Mode désavantage">${hudIcon('disadvantage')}</button>
          </div>
        </div>
      </div>
      <div id="tm-right-big-wrap" role="group" aria-label="Actions de fiche">
        <div id="tm-left-col">
          ${hudToggle('skill', 'Skills', 'Compétences')}
          ${hudToggle('jds', 'Saves', 'Jet de Sauvegarde')}
          ${hudToggle('attr', 'Attributs', 'Attribut')}
        </div>
        <div id="tm-mid-col">
          ${hudToggle('resource', 'Ressources', 'Ressources')}
          ${hudToggle('traits', 'Capacity', 'Capacité et dons Raciaux')}
          ${hudToggle('equipment', 'Equipements', 'Equipement')}
        </div>
        <div id="tm-extra-col">
          ${hudToggle('combat', 'Fight', 'Combats')}
          ${hudToggle('spells', 'Spells', 'Sorts')}
          ${hudToggle('mods', 'Mods', 'Modificateurs Globaux')}
        </div>
      </div>
      <div id="tm-popup-zone" data-label="Zone accordéon"></div>
    </div>
  `;
  }

  document.body.appendChild(root);
  const popupHost = root.querySelector('#tm-popup-zone');
  applyHudTransform();

  const tooltip = document.createElement('div');
  tooltip.id = 'tm-tooltip';
  document.body.appendChild(tooltip);

/* ================= STYLE ================= */

  const style = document.createElement('style');
  style.innerHTML = `
    #tm-root,
    #tm-tooltip{
      --tm-bg:#000;
      --tm-panel-bg:rgba(0,0,0,0.92);
      --tm-panel-bg-strong:rgba(0,0,0,0.95);
      --tm-text:#fff;
      --tm-text-muted:#aaa;
      --tm-accent:#ffa500;
      --tm-accent-border:rgba(255,165,0,0.65);
      --tm-radius:8px;
      --tm-radius-sm:6px;
      --tm-radius-xs:5px;
    }

    #tm-root{
      --tm-accordion-width:140px;
      --tm-popup-zone-width:calc(var(--tm-accordion-width) * 3);
      --tm-accordion-wide-width:calc(var(--tm-accordion-width) * 1.2);
      --tm-accordion-resource-width:220px;
      --tm-accordion-xwide-width:calc(var(--tm-accordion-width) * 2.1);
      --tm-main-toggle-width:40px;
      --tm-cell-size:40px;
      --tm-cell-gap:4px;
      --tm-bar-gap:8px;
      position:fixed;
      bottom:40px;
      left:50%;
      transform-origin:bottom center;
      z-index:9999999;
    }

    #tm-bar{display:flex;gap:var(--tm-bar-gap);align-items:flex-end}

    #tm-left-tools{
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
      align-self:flex-end;
    }

    #tm-right-big-wrap{
      display:flex;
      gap:8px;
      align-items:flex-end;
    }

    #tm-left-col,
    #tm-mid-col,
    #tm-extra-col{
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
      align-self:flex-end;
    }

    #tm-root .tm-toggle-anchor{
      position:relative;
      width:var(--tm-main-toggle-width);
      height:var(--tm-cell-size);
      min-height:var(--tm-cell-size);
    }

    #tm-root .toggle{
      appearance:none;
      -webkit-appearance:none;
      font:inherit;
      position:relative;
      display:flex;align-items:center;gap:6px;
      width:var(--tm-main-toggle-width);
      height:var(--tm-cell-size);
      min-height:var(--tm-cell-size);
      justify-content:center;
      background:var(--tm-bg);
      border:1px solid var(--tm-accent);
      border-radius:var(--tm-radius);
      color:var(--tm-text);
      cursor:pointer;
      box-sizing:border-box;
      padding:0;
    }

    #tm-root .toggle.is-disabled{
      opacity:1;
      filter:none;
      cursor:not-allowed;
      pointer-events:auto;
      border-color:rgba(150,150,150,0.7);
      background:#050505;
    }

    #tm-root .toggle.is-disabled img{
      opacity:0.5;
      filter:grayscale(0.85);
    }

    #tm-root.tm-mode-mj #tm-stats-grid .tm-stats-col[data-col="4"]{
      display:none;
    }

    #tm-root.tm-mode-mj #tm-stats-grid .tm-stats-col[data-col="3"],
    #tm-root.tm-mode-mj #tm-stats-grid .tm-stats-col[data-col="5"],
    #tm-root.tm-mode-mj #tm-stats-grid .tm-stats-col[data-col="6"]{
      display:none;
    }

    #tm-root.tm-mode-mj #tm-mid-col{
      display:none;
    }

    #tm-root .toggle.icon-only{
      width:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      padding:0;
    }

    #tm-root .tm-char-mode-badge{
      position:absolute;
      left:50%;
      bottom:2px;
      transform:translateX(-50%);
      font-size:7px;
      letter-spacing:0.2px;
      text-transform:uppercase;
      font-weight:700;
      line-height:1;
      color:#ff4b4b;
      text-shadow:0 1px 0 rgba(0,0,0,0.7);
      pointer-events:none;
      z-index:2;
    }

    #tm-root .settings{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      min-height:var(--tm-cell-size);
      box-sizing:border-box;
    }

    #tm-root .settings.tm-sync-ok{
      background:#0b6b35;
      border-color:#35e071;
      box-shadow:
        0 0 12px rgba(35,224,113,0.75),
        inset 0 0 0 1px rgba(182,255,211,0.38);
    }

    #tm-root .settings.tm-sync-sync{
      background:#9b5a00;
      border-color:#ffb02e;
      box-shadow:
        0 0 12px rgba(255,176,46,0.72),
        inset 0 0 0 1px rgba(255,226,163,0.36);
    }

    #tm-root .settings.tm-sync-warn{
      background:#8d1616;
      border-color:#ff4b4b;
      box-shadow:
        0 0 12px rgba(255,75,75,0.76),
        inset 0 0 0 1px rgba(255,172,172,0.38);
    }

    #tm-roll-hp-wrap{
      display:flex;
      flex-direction:column;
      align-items:flex-start;
      gap:var(--tm-cell-gap);
    }

    #tm-selected-token-debug{
      display:none;
      width:calc((var(--tm-cell-size) * 4) + (var(--tm-cell-gap) * 3));
      height:22px;
      min-height:22px;
      border:1px solid rgba(185,185,185,0.85);
      border-radius:var(--tm-radius-sm);
      box-sizing:border-box;
      background:rgba(95,95,95,0.95);
      color:var(--tm-text);
      font-size:10px;
      font-weight:700;
      line-height:1;
      padding:0 8px;
      align-items:center;
      justify-content:flex-start;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
      text-shadow:none;
    }

    #tm-root.tm-mode-mj #tm-selected-token-debug{
      display:flex;
      width:calc((var(--tm-cell-size) * 3) + (var(--tm-cell-gap) * 2));
      margin-left:calc((var(--tm-cell-size) + var(--tm-bar-gap)) * -1);
    }

    #tm-popup-zone{
      position:relative;
      width:var(--tm-popup-zone-width);
      height:var(--tm-cell-size);
      align-self:flex-end;
      pointer-events:none;
      overflow:visible;
    }

    #tm-popup-zone .tm-popup{
      pointer-events:auto;
    }

    #tm-stats-grid{
      display:flex;
      gap:var(--tm-cell-gap);
      align-items:flex-start;
    }

    #tm-stats-grid .tm-stats-col{
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
    }

    #tm-stats-grid .tm-slot-empty{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
    }

    #tm-stats-grid .hp-value,
    #tm-stats-grid .hp-adjust{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      border:1px solid var(--tm-accent-border);
      border-radius:var(--tm-radius);
      background:var(--tm-bg);
      color:var(--tm-text);
      box-sizing:border-box;
      cursor:pointer;
    }

    #tm-stats-grid .hp-value{
      display:flex;
      flex-direction:column;
      justify-content:space-between;
      align-items:center;
      padding:3px 0 2px;
      line-height:1;
    }

    #tm-stats-grid .hp-value .hp-number{
      font-size:16px;
      font-weight:700;
      margin-top:1px;
    }

    #tm-stats-grid .hp-value .hp-caption{
      font-size:7px;
      color:#d7d7d7;
      letter-spacing:0.2px;
      text-transform:uppercase;
    }

    #tm-stats-grid .hp-adjust{
      padding:0;
    }

    #tm-stats-grid .hp-adjust img{
      width:36px;
      height:36px;
      display:block;
    }

    #tm-stats-grid .mode-btn{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      border:1px solid rgba(255,255,255,0.35);
      border-radius:var(--tm-radius);
      background:var(--tm-bg);
      padding:0;
      cursor:pointer;
      box-sizing:border-box;
    }

    #tm-stats-grid .mode-btn.is-disabled{
      opacity:0.42;
      filter:saturate(0.35);
      cursor:not-allowed;
      pointer-events:auto;
    }

    #tm-stats-grid .mode-btn img{
      width:36px;
      height:36px;
      display:block;
    }

    #tm-stats-grid .mode-btn.active{
      border:4px solid #ff2a2a;
      box-shadow:
        0 0 14px rgba(255,42,42,0.85),
        0 0 24px rgba(255,42,42,0.55),
        inset 0 0 0 1px rgba(255,120,120,0.65);
    }

    #tm-stats-grid .mode-btn.mode-adv.active{
      border-color:#23d86a;
      box-shadow:
        0 0 14px rgba(35,216,106,0.85),
        0 0 24px rgba(35,216,106,0.55),
        inset 0 0 0 1px rgba(166,255,206,0.65);
    }

    #tm-stats-grid .mode-btn.mode-normal.active{
      border-color:#c6ceda;
      box-shadow:
        0 0 12px rgba(198,206,218,0.8),
        0 0 20px rgba(198,206,218,0.5),
        inset 0 0 0 1px rgba(244,247,252,0.62);
    }

    .tm-popup{
      position:absolute;
      bottom:0;
      left:0;
      transform:none;
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
      z-index:99999999;
    }

    .tm-popup.is-wide .tm-cell-wide{
      width:var(--tm-accordion-wide-width);
    }

    #tm-root .tm-popup.is-wide .combat-action{
      width:var(--tm-accordion-wide-width);
    }

    .tm-popup.is-wide .tm-empty-combat{
      width:var(--tm-accordion-wide-width);
    }

    .tm-popup.is-wide .tm-mods-wrap,
    .tm-popup.is-wide .tm-mod-cat{
      width:var(--tm-accordion-wide-width);
    }

    .tm-popup.tm-popup-resource.is-wide .tm-mods-wrap,
    .tm-popup.tm-popup-resource.is-wide .tm-mod-cat{
      width:var(--tm-accordion-resource-width);
    }

    .tm-popup.is-xwide .tm-cell-wide{
      width:var(--tm-accordion-xwide-width);
    }

    #tm-root .tm-popup.is-xwide .combat-action{
      width:var(--tm-accordion-xwide-width);
    }

    .tm-popup.is-xwide .tm-empty-combat{
      width:var(--tm-accordion-xwide-width);
    }

    .tm-popup.is-xwide .tm-mods-wrap,
    .tm-popup.is-xwide .tm-mod-cat,
    .tm-popup.is-xwide .tm-hud-wrap{
      width:var(--tm-accordion-xwide-width);
    }

    .tm-popup.is-detail-right .tm-hud-wrap{
      width:calc(var(--tm-accordion-width) * 3.2);
    }

    .tm-popup.tm-popup-settings{
      left:calc(-100% - var(--tm-cell-gap));
      bottom:0;
      transform:none;
    }

    .tm-popup.tm-popup-currency{
      left:auto;
      right:calc(100% + var(--tm-cell-gap));
      bottom:0;
      transform:none;
    }

    .tm-popup.tm-popup-characters{
      left:0;
      bottom:calc(100% + var(--tm-cell-gap));
      transform:none;
    }

    .tm-row{display:flex;gap:4px}
    .tm-cell{display:flex}
    .tm-cell-wide{width:var(--tm-accordion-width)}
    .tm-settings-col{display:flex;flex-direction:column;gap:4px}

    .tm-hud-wrap{
      width:var(--tm-accordion-wide-width);
      background:var(--tm-panel-bg);
      border:1px solid var(--tm-accent-border);
      border-radius:var(--tm-radius);
      padding:6px;
      box-sizing:border-box;
      display:flex;
      flex-direction:column;
      gap:5px;
    }

    .tm-hud-wrap.tm-hud-wrap-split{
      display:grid;
      grid-template-columns:minmax(0,1.05fr) minmax(0,0.95fr);
      align-items:stretch;
      gap:6px;
    }

    .tm-hud-split-left{
      display:flex;
      flex-direction:column;
      gap:5px;
      min-width:0;
    }

    .tm-hud-split-right{
      display:flex;
      min-width:0;
    }

    .tm-hud-wrap-split .tm-detail-panel{
      margin-top:0;
      flex:1 1 auto;
    }

    .tm-hud-wrap-split .tm-detail-body{
      max-height:280px;
    }

    .tm-fold-block{
      display:flex;
      flex-direction:column;
      gap:3px;
    }

    .tm-fold-block.tm-fold-up{
      flex-direction:column;
    }

    .tm-fold-toggle{
      width:100%;
      height:28px;
      min-height:28px;
      display:flex;
      align-items:center;
      justify-content:flex-start;
      gap:8px;
      padding:0 8px;
      font-size:11px;
      font-weight:700;
      border-radius:7px;
    }

    .tm-fold-title{
      flex:1 1 auto;
      min-width:0;
      text-align:left;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-fold-chevron{
      flex:0 0 auto;
      width:22px;
      height:18px;
      border-radius:999px;
      display:inline-flex;
      align-items:center;
      justify-content:center;
      border:1px solid rgba(255,255,255,0.45);
      background:rgba(255,255,255,0.08);
      color:var(--tm-text);
      font-size:13px;
      font-weight:900;
      line-height:1;
      text-shadow:none;
    }

    .tm-fold-toggle.is-open .tm-fold-chevron{
      border-color:rgba(141,224,168,0.85);
      background:rgba(32,112,56,0.5);
      color:#d9ffe5;
    }

    .tm-fold-toggle.is-closed .tm-fold-chevron{
      border-color:rgba(255,255,255,0.45);
      background:rgba(255,255,255,0.08);
      color:var(--tm-text);
    }

    .tm-fold-list{
      display:flex;
      flex-direction:column;
      gap:3px;
      max-height:150px;
      overflow:auto;
      padding-right:2px;
    }

    .tm-list-item{
      width:100%;
      height:28px;
      min-height:28px;
      justify-content:flex-start;
      padding:0 8px;
      font-size:11px;
      border-radius:7px;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-list-item.is-active{
      background:rgba(28,130,58,0.28);
      outline:1px solid rgba(126,255,170,0.55);
    }

    .tm-fold-toggle.is-active{
      background:rgba(28,130,58,0.28);
      outline:1px solid rgba(126,255,170,0.55);
    }

    .tm-char-picker-wrap{
      gap:6px;
    }

    .tm-char-active{
      color:#d9d9d9;
      font-size:10px;
      line-height:1.3;
      padding:0 2px;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-char-active-name{
      color:var(--tm-text);
      font-weight:700;
    }

    .tm-char-search{
      display:flex;
      align-items:center;
      gap:var(--tm-cell-gap);
    }

    .tm-char-search-input{
      flex:1 1 auto;
      min-width:0;
      height:24px;
      border:1px solid rgba(120,193,255,0.65);
      border-radius:var(--tm-radius-sm);
      background:var(--tm-bg);
      color:var(--tm-text);
      padding:0 7px;
      box-sizing:border-box;
      font-size:11px;
      outline:none;
    }

    .tm-char-search-input::placeholder{
      color:#8ea6bf;
    }

    .tm-char-search-input:focus{
      border-color:rgba(120,193,255,0.95);
      box-shadow:0 0 0 1px rgba(120,193,255,0.35);
    }

    .tm-char-search-clear{
      width:24px;
      height:24px;
      min-width:24px;
      min-height:24px;
      border-radius:var(--tm-radius-sm);
      border-color:rgba(120,193,255,0.75);
      color:#b9ddff;
      font-size:12px;
      font-weight:700;
      line-height:1;
      padding:0;
    }

    .tm-char-search-meta{
      color:#9bb0c5;
      font-size:10px;
      line-height:1.2;
      text-align:right;
      padding:0 1px;
    }

    .tm-char-list{
      display:flex;
      flex-direction:column;
      gap:3px;
      max-height:240px;
      overflow:auto;
      padding:2px 3px 2px 2px;
      box-sizing:border-box;
    }

    .tm-char-item{
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:6px;
      border-color:rgba(120,193,255,0.65);
      color:#e9f6ff;
      padding:0 10px 0 9px;
      box-sizing:border-box;
    }

    .tm-char-item.is-active{
      background:rgba(31,74,124,0.35);
      outline-color:rgba(120,193,255,0.85);
    }

    .tm-char-item-namewrap{
      flex:1 1 auto;
      min-width:0;
      display:flex;
      align-items:center;
      gap:6px;
    }

    .tm-char-item-name{
      flex:1 1 auto;
      min-width:0;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
      text-align:left;
    }

    .tm-sheet-type-badge{
      flex:0 0 auto;
      font-size:9px;
      font-weight:700;
      border-radius:999px;
      padding:1px 5px 0;
      line-height:1.25;
      letter-spacing:0.2px;
      border:1px solid transparent;
      text-shadow:none;
    }

    .tm-sheet-type-pc{
      color:#cfe4ff;
      border-color:rgba(113,170,255,0.7);
      background:rgba(40,98,188,0.38);
    }

    .tm-sheet-type-npc{
      color:#d8f7df;
      border-color:rgba(101,196,124,0.7);
      background:rgba(36,132,64,0.36);
    }

    .tm-char-item-badge{
      flex:0 0 auto;
      font-size:9px;
      font-weight:700;
      color:#8de0a8;
      border:1px solid rgba(141,224,168,0.55);
      border-radius:999px;
      padding:1px 5px 0;
      line-height:1.25;
    }

    .tm-equip-static-toggle{
      cursor:default;
      opacity:0.9;
    }

    .tm-equip-cat-list{
      max-height:260px;
    }

    .tm-equip-detail-panel{
      gap:6px;
    }

    .tm-equip-detail-list{
      max-height:300px;
      overflow:auto;
      padding-right:2px;
    }

    #tm-root .tm-fold-toggle.tm-trait-source-toggle{
      justify-content:space-between;
    }

    #tm-root .tm-fold-title.tm-trait-source-title{
      text-align:center;
      text-transform:uppercase;
      letter-spacing:0.35px;
    }

    #tm-root .tm-fold-toggle.tm-trait-classe,
    #tm-root .tm-list-item.tm-trait-classe{ border-color:rgba(74,201,126,0.85); }
    #tm-root .tm-list-item.tm-trait-classe.is-active{ background:rgba(36,122,72,0.42); outline-color:rgba(98,232,159,0.85); }

    #tm-root .tm-fold-toggle.tm-trait-racial,
    #tm-root .tm-list-item.tm-trait-racial{ border-color:rgba(88,171,255,0.85); }
    #tm-root .tm-list-item.tm-trait-racial.is-active{ background:rgba(35,84,137,0.42); outline-color:rgba(120,193,255,0.85); }

    #tm-root .tm-fold-toggle.tm-trait-don,
    #tm-root .tm-list-item.tm-trait-don{ border-color:rgba(191,132,255,0.9); }
    #tm-root .tm-list-item.tm-trait-don.is-active{ background:rgba(99,51,147,0.4); outline-color:rgba(206,162,255,0.85); }

    #tm-root .tm-fold-toggle.tm-trait-historique,
    #tm-root .tm-list-item.tm-trait-historique{ border-color:rgba(255,214,120,0.9); }
    #tm-root .tm-list-item.tm-trait-historique.is-active{ background:rgba(137,98,35,0.45); outline-color:rgba(255,224,154,0.85); }

    #tm-root .tm-fold-toggle.tm-trait-objet,
    #tm-root .tm-list-item.tm-trait-objet{ border-color:rgba(255,179,92,0.9); }
    #tm-root .tm-list-item.tm-trait-objet.is-active{ background:rgba(120,74,28,0.45); outline-color:rgba(255,201,136,0.85); }

    #tm-root .tm-fold-toggle.tm-trait-npc,
    #tm-root .tm-list-item.tm-trait-npc{ border-color:rgba(88,171,255,0.95); }
    #tm-root .tm-list-item.tm-trait-npc.is-active{ background:rgba(35,84,137,0.46); outline-color:rgba(120,193,255,0.95); }

    #tm-root .tm-fold-toggle.tm-trait-legendary,
    #tm-root .tm-list-item.tm-trait-legendary{ border-color:rgba(255,214,120,0.98); }
    #tm-root .tm-list-item.tm-trait-legendary.is-active{ background:rgba(137,98,35,0.52); outline-color:rgba(255,228,150,0.98); }

    #tm-root .tm-fold-toggle.tm-trait-autre,
    #tm-root .tm-list-item.tm-trait-autre{ border-color:rgba(185,185,185,0.8); }
    #tm-root .tm-list-item.tm-trait-autre.is-active{ background:rgba(86,86,86,0.42); outline-color:rgba(230,230,230,0.8); }

    .tm-detail-panel{
      margin-top:2px;
      border:1px solid rgba(255,165,0,0.45);
      border-radius:7px;
      padding:6px;
      background:rgba(10,10,10,0.75);
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
    }

    .tm-detail-title{
      color:var(--tm-text);
      font-size:12px;
      font-weight:700;
      line-height:1.2;
    }

    .tm-detail-chat{
      width:100%;
      height:28px;
      min-height:28px;
      justify-content:center;
      font-size:11px;
      font-weight:700;
      border-radius:7px;
      border-color:rgba(120,193,255,0.85);
      color:#b9ddff;
    }

    .tm-detail-body{
      color:#ddd;
      font-size:11px;
      line-height:1.35;
      max-height:160px;
      overflow:auto;
      white-space:normal;
      word-break:break-word;
      padding-right:2px;
    }

    .tm-detail-empty{
      color:var(--tm-text-muted);
      font-style:italic;
    }

    .tm-spell-meta{
      color:#ddd;
      font-size:10px;
      line-height:1.25;
      display:flex;
      flex-direction:column;
      gap:2px;
    }

    .tm-spell-key{
      color:#ffc05f;
      font-weight:700;
    }

    .tm-spell-filter-toggle{
      width:100%;
      height:28px;
      min-height:28px;
      justify-content:center;
      padding:0 8px;
      font-size:11px;
      font-weight:700;
      border-radius:7px;
      border-color:rgba(120,193,255,0.85);
      color:#b9ddff;
    }

    .tm-spell-level-head{
      display:flex;
      align-items:center;
      gap:var(--tm-cell-gap);
    }

    .tm-spell-level-toggle{
      flex:1 1 auto;
      min-width:0;
    }

    .tm-spell-slot-wrap{
      display:flex;
      align-items:center;
      gap:var(--tm-cell-gap);
      flex:0 0 auto;
    }

    .tm-spell-slot-count{
      min-width:40px;
      height:28px;
      display:flex;
      align-items:center;
      justify-content:center;
      border:1px solid rgba(255,165,0,0.6);
      border-radius:7px;
      color:#d6d6d6;
      font-size:10px;
      font-weight:700;
      background:rgba(0,0,0,0.45);
      box-sizing:border-box;
      padding:0 5px;
    }

    .tm-spell-slot-count.is-empty{
      color:#888;
      border-color:rgba(140,140,140,0.55);
    }

    .tm-spell-slot-use{
      width:28px;
      height:28px;
      min-width:28px;
      border-radius:7px;
      font-size:16px;
      font-weight:700;
      line-height:1;
      padding:0;
    }

    .tm-spell-row{
      display:flex;
      align-items:center;
      gap:var(--tm-cell-gap);
    }

    .tm-spell-mem{
      width:13px;
      height:13px;
      margin:0;
      flex:0 0 auto;
    }

    .tm-spell-item{
      flex:1 1 auto;
      min-width:0;
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:6px;
    }

    .tm-spell-item.is-memorized{
      border-color:rgba(88,171,255,0.85);
      background:rgba(31,74,124,0.25);
    }

    .tm-spell-item.is-unmemorized{
      opacity:0.88;
    }

    .tm-detail-head{
      display:flex;
      align-items:center;
      justify-content:space-between;
      gap:8px;
    }

    .tm-spell-item-name{
      flex:1 1 auto;
      min-width:0;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-spell-badges{
      display:flex;
      align-items:center;
      gap:var(--tm-cell-gap);
      flex:0 0 auto;
    }

    .tm-detail-head .tm-spell-badges{
      margin-left:auto;
    }

    .tm-spell-badge{
      width:16px;
      height:16px;
      border-radius:999px;
      display:inline-flex;
      align-items:center;
      justify-content:center;
      color:var(--tm-text);
      font-size:9px;
      font-weight:700;
      line-height:1;
      border:1px solid rgba(255,255,255,0.2);
      box-sizing:border-box;
      text-shadow:0 1px 0 rgba(0,0,0,0.4);
    }

    .tm-detail-head .tm-spell-badge{
      width:18px;
      height:18px;
      font-size:10px;
    }

    .tm-spell-badge-v{ background:#1f9e44; }
    .tm-spell-badge-s{ background:#2f6dff; }
    .tm-spell-badge-m{ background:#c66f00; }
    .tm-spell-badge-c{ background:#c62828; }
    .tm-spell-badge-r{
      background:#cfd3d8;
      color:#1f1f1f;
      border-color:rgba(255,255,255,0.5);
      text-shadow:none;
    }

    .tm-equip-item{
      display:flex;
      align-items:center;
      gap:6px;
      min-height:24px;
      border:1px solid rgba(255,165,0,0.35);
      border-radius:7px;
      padding:3px 6px;
      background:rgba(0,0,0,0.35);
      color:var(--tm-text);
      font-size:11px;
      box-sizing:border-box;
    }

    .tm-equip-item input{
      width:12px;
      height:12px;
      margin:0;
      flex:0 0 auto;
    }

    .tm-equip-name{
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-currency-cat{
      display:flex;
      flex-direction:column;
      gap:5px;
    }

    .tm-currency-grid{
      display:flex;
      flex-direction:column;
      gap:var(--tm-cell-gap);
    }

    .tm-currency-row{
      display:grid;
      grid-template-columns:24px 1fr;
      align-items:center;
      gap:6px;
      color:var(--tm-text);
      font-size:11px;
    }

    .tm-currency-code{
      color:#ffc05f;
      font-weight:700;
      text-align:left;
    }

    .tm-currency-input{
      width:100%;
      height:24px;
      border:1px solid rgba(255,165,0,0.6);
      border-radius:var(--tm-radius-sm);
      background:var(--tm-bg);
      color:var(--tm-text);
      padding:0 6px;
      box-sizing:border-box;
      font-size:11px;
    }

    .tm-currency-input:focus{
      outline:none;
      border-color:rgba(120,193,255,0.85);
      box-shadow:0 0 0 1px rgba(120,193,255,0.35);
    }

    .tm-currency-total{
      color:#ddd;
      font-size:10px;
      text-align:right;
    }

    #tm-root button{
      background:var(--tm-bg);
      border:1px solid var(--tm-accent);
      border-radius:var(--tm-radius);
      display:flex;align-items:center;justify-content:center;
      color:var(--tm-text);
      cursor:pointer;
      box-sizing:border-box;
    }

    #tm-root button:focus-visible,
    #tm-root input:focus-visible,
    #tm-root select:focus-visible,
    #tm-root textarea:focus-visible{
      outline:2px solid #7ac7ff;
      outline-offset:2px;
    }

    #tm-root .tm-core-btn{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      min-height:var(--tm-cell-size);
      padding:0;
    }

    #tm-root .toggle img,
    #tm-root .tm-core-btn img{
      width:36px;
      height:36px;
      display:block;
    }

    #tm-root .txt{font-size:11px}
    #tm-stats-grid .rest-btn{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      box-sizing:border-box;
      font-size:8px;
      line-height:1.05;
      text-align:center;
      white-space:normal;
      padding:0 2px;
      overflow:hidden;
    }
    #tm-stats-grid .rest-btn.rest-long{color:#ffb347}
    #tm-stats-grid .rest-btn.rest-short{color:#74d7ff}

    .tm-scale-btn{
      width:var(--tm-cell-size);
      height:var(--tm-cell-size);
      min-width:var(--tm-cell-size);
      min-height:var(--tm-cell-size);
      font-size:24px;
      font-weight:bold;
      line-height:1;
      padding:0;
    }

    .tm-move-btn{
      font-size:21px;
      font-weight:700;
      border-color:rgba(120,193,255,0.85);
      color:#b9ddff;
      cursor:grab;
    }

    .tm-move-btn:active{
      cursor:grabbing;
    }

    #tm-root.tm-hud-dragging,
    #tm-root.tm-hud-dragging *{
      cursor:grabbing !important;
      user-select:none;
    }

    #tm-root .combat-action{
      width:var(--tm-accordion-width);
      height:34px;
      justify-content:flex-start;
      padding:0 10px;
      font-size:12px;
      overflow:hidden;
      text-overflow:ellipsis;
      white-space:nowrap;
    }

    .tm-empty-combat{
      width:var(--tm-accordion-width);
      height:34px;
      display:flex;
      align-items:center;
      justify-content:center;
      background:rgba(0,0,0,0.9);
      border:1px solid rgba(255,165,0,0.6);
      border-radius:var(--tm-radius);
      color:#ddd;
      font-size:11px;
    }

    .tm-mods-wrap{
      width:var(--tm-accordion-width);
      display:flex;
      flex-direction:column;
      gap:6px;
    }

    .tm-mod-cat{
      width:var(--tm-accordion-width);
      background:var(--tm-panel-bg);
      border:1px solid var(--tm-accent-border);
      border-radius:var(--tm-radius);
      padding:6px 6px 5px;
      box-sizing:border-box;
    }

    .tm-mod-title{
      color:var(--tm-text);
      font-size:10px;
      font-weight:700;
      margin-bottom:4px;
      text-transform:uppercase;
    }

    .tm-mod-item{
      display:flex;
      align-items:center;
      gap:6px;
      min-height:20px;
      cursor:pointer;
      margin:2px 0;
      color:var(--tm-text);
      user-select:none;
      border-radius:var(--tm-radius-xs);
      padding:1px 2px;
    }

    .tm-mod-item input{
      width:12px;
      height:12px;
      margin:0;
    }

    .tm-mod-name{
      flex:1 1 auto;
      font-size:11px;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
    }

    .tm-mod-value{
      flex:0 0 auto;
      font-size:10px;
      color:#ffc05f;
      max-width:42px;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
      text-align:right;
    }

    .tm-mod-item:has(input:checked){
      background:rgba(28,130,58,0.28);
      outline:1px solid rgba(126,255,170,0.55);
    }

    .tm-mod-empty{
      font-size:10px;
      color:var(--tm-text-muted);
      padding:2px 0;
    }

    .tm-resource-item{
      display:grid;
      grid-template-columns:minmax(0,1fr) 44px 20px 20px;
      align-items:center;
      gap:var(--tm-cell-gap);
      min-height:22px;
      color:var(--tm-text);
      margin:2px 0;
      border-radius:var(--tm-radius-xs);
      padding:1px 2px;
    }

    .tm-resource-name{
      font-size:11px;
      white-space:nowrap;
      overflow:hidden;
      text-overflow:ellipsis;
      color:var(--tm-text);
    }

    .tm-resource-name.is-long{color:#ffb347 !important}
    .tm-resource-name.is-short{color:#74d7ff !important}

    .tm-resource-qty{
      font-size:10px;
      text-align:center;
      color:var(--tm-text);
      white-space:nowrap;
    }

    .tm-resource-step{
      width:20px;
      height:20px;
      min-width:20px;
      border:1px solid var(--tm-accent-border);
      border-radius:var(--tm-radius-xs);
      background:var(--tm-bg);
      color:var(--tm-text);
      font-size:13px;
      font-weight:700;
      line-height:1;
      padding:0;
    }

    #tm-tooltip{
      position:fixed;
      left:0;
      top:0;
      transform:translate(-50%, -100%);
      padding:6px 10px;
      border-radius:var(--tm-radius-sm);
      border:1px solid rgba(255,165,0,0.7);
      background:var(--tm-panel-bg-strong);
      color:var(--tm-text);
      font-size:12px;
      white-space:nowrap;
      pointer-events:none;
      z-index:2147483647;
      opacity:0;
      transition:opacity 0.12s ease;
    }
  `;
  document.head.appendChild(style);
  constrainHudPosition(true);

/* ================= POPUP ================= */

  function buildSettingsContent() {
    return `
      <div class="tm-settings-col">
        <div class="tm-cell"><button type="button" class="tm-scale-btn" data-scale="up" data-label="Augmenter la taille">+</button></div>
        <div class="tm-cell"><button type="button" class="tm-scale-btn" data-scale="down" data-label="Réduire la taille">-</button></div>
        <div class="tm-cell">
          <button type="button"
            class="tm-scale-btn tm-move-btn"
            data-hud-drag-handle="1"
            data-label="Maintenir et glisser pour déplacer le HUD">⌖</button>
        </div>
        <div class="tm-cell"><button type="button" class="tm-scale-btn" data-hud-reset="1" data-label="Réinitialiser la position (Ctrl+Alt+H)" aria-label="Réinitialiser la position">↺</button></div>
      </div>
    `;
  }

  const POPUP_BUILDERS = Object.freeze({
    combat: buildCombatContent,
    resource: buildResourcesContent,
    currency: buildCurrencyPanelContent,
    characters: buildCharacterPickerContent,
    mods: buildModsContent,
    traits: buildTraitsContent,
    equipment: buildEquipmentContent,
    spells: buildSpellsContent,
    settings: buildSettingsContent,
  });

  const POPUP_LABELS = Object.freeze({
    attr: 'Attributs',
    jds: 'Jets de sauvegarde',
    skill: 'Compétences',
    combat: 'Combat',
    resource: 'Ressources',
    currency: 'Bourse',
    characters: 'Fiches',
    mods: 'Modificateurs globaux',
    traits: 'Capacités et dons',
    equipment: 'Équipement',
    spells: 'Sorts',
    settings: 'Réglages du HUD',
  });

  function getPopupDomId(sec) {
    return `tm-popup-${String(sec || 'panel').replace(/[^a-z0-9_-]+/gi, '-')}`;
  }

  function syncPopupToggleAccessibility() {
    if (HUD_REACT_VIEW) {
      HUD_REACT_VIEW.updateToolbar(root,{openSection:currentPopup?currentSection:null});
      return;
    }
    if (!root) return;
    root.querySelectorAll('.toggle[data-sec]').forEach((toggle) => {
      const section = String(toggle.dataset.sec || '');
      const expanded = Boolean(currentPopup && currentSection === section);
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      if (expanded) {
        toggle.setAttribute('aria-controls', getPopupDomId(section));
      } else {
        toggle.removeAttribute('aria-controls');
      }
    });
  }

  // React receives plain serializable presentation data only.
  function getReactPanelModel(sec) {
    switch (sec) {
      case 'settings': return { kind: 'settings' };
      case 'attr':
      case 'jds':
      case 'skill': {
        const cols = sec === 'attr'
          ? [['strength','dexterity','constitution'],['intelligence','wisdom','charisma']]
          : sec === 'jds'
          ? [['save_strength','save_dexterity','save_constitution'],['save_intelligence','save_wisdom','save_charisma']]
          : Array.from({length:6}, (_, i) => [SKILLS[i],SKILLS[i+6],SKILLS[i+12]]);
        const rows = [0,1,2].map(i => cols.map(col => ({ cmd: col[i], label: LABELS[col[i]], image: icon(col[i]) })));
        return {kind:'commands',rows};
      }
      case 'combat': return {kind:'combat',actions:getCombatActions()};
      case 'resource': {
        const items=getResourcesState(); updateResourcePanelWidth(items);
        return {kind:'resource',items};
      }
      case 'currency': {
        const state=getCurrencyState();
        return {kind:'currency',items:state.items,total:formatPoTotal(state.totalPo)};
      }
      case 'characters': {
        const chars=getAvailableCharacters();
        const active=getSelectedChar();
        const query=String(CHARACTER_FILTER_QUERY||'').trimStart();
        const token=normalizeSheetTypeToken(query);
        const items=chars.filter(char=>!token||normalizeSheetTypeToken(getCharacterDisplayName(char)).includes(token)).map((char,index)=>({
          id:getCharacterId(char),name:getCharacterDisplayName(char),...getCharacterSheetTypeUi(char),
          index,active:getCharacterId(char)===getCharacterId(active)
        })).reverse();
        return {kind:'characters',total:chars.length,query,activeName:getCharacterDisplayName(active),activeType:getCharacterSheetTypeUi(active),items};
      }
      case 'equipment': return {kind:'equipment',...getEquipmentState()};
      case 'mods': if (!isCurrentPlayerGm()) return {kind:'modifiers',categories:getGlobalModifiersState()};
      // fall through: MJ uses the traits view
      case 'traits': {
        const state=getTraitsState();
        return {kind:'traits',selected:state.selected,groups:state.groups.map(group=>({...group,className:traitSourceClass(group.source),open:Boolean(TRAIT_SOURCE_OPEN[group.source])}))};
      }
      case 'spells': {
        const state=getSpellsState();
        // getSpellsState already merges the explicitly owned sheet DOM flags.
        return {kind:'spells',...state,levels:state.levels.map(group=>({...group,open:Boolean(SPELL_LEVEL_OPEN[group.level])}))};
      }
      default: throw new Error('Unsupported panel: '+sec);
    }
  }

  function buildPopupContent(sec) {
    if (sec === 'attr') {
      return build([
        [button('strength'), button('dexterity'), button('constitution')],
        [button('intelligence'), button('wisdom'), button('charisma')],
      ]);
    }

    if (sec === 'jds') {
      return build([
        [button('save_strength'), button('save_dexterity'), button('save_constitution')],
        [button('save_intelligence'), button('save_wisdom'), button('save_charisma')],
      ]);
    }

    if (sec === 'skill') {
      return build([
        [button(SKILLS[0]), button(SKILLS[6]), button(SKILLS[12])],
        [button(SKILLS[1]), button(SKILLS[7]), button(SKILLS[13])],
        [button(SKILLS[2]), button(SKILLS[8]), button(SKILLS[14])],
        [button(SKILLS[3]), button(SKILLS[9]), button(SKILLS[15])],
        [button(SKILLS[4]), button(SKILLS[10]), button(SKILLS[16])],
        [button(SKILLS[5]), button(SKILLS[11]), button(SKILLS[17])],
      ]);
    }

    const builder = POPUP_BUILDERS[sec];
    return typeof builder === 'function' ? builder() : '';
  }

  function getPopupClassNames(sec) {
    if (sec === 'settings') return ['tm-popup-settings'];
    if (sec === 'characters') return ['is-wide', 'tm-popup-characters'];
    if (sec === 'currency') return ['is-wide', 'tm-popup-currency'];
    if (sec === 'spells' || sec === 'traits' || sec === 'equipment') {
      return ['is-xwide', 'is-detail-right'];
    }
    if (sec === 'resource') return ['is-wide', 'tm-popup-resource'];
    if (sec === 'mods' && isCurrentPlayerGm()) return ['is-xwide', 'is-detail-right'];
    if (sec === 'combat' || sec === 'mods') return ['is-wide'];
    return [];
  }

  function getPopupMountTarget(sec, toggleElement) {
    if (HUD_REACT_VIEW) {
      if (['settings','characters','currency'].includes(sec)) {
        const host=root.querySelector('[data-hud-popup-host="'+sec+'"]');
        if(!host) throw new Error('Missing React popup host: '+sec);
        return host;
      }
      return popupHost || toggleElement;
    }
    if (sec === 'settings' || sec === 'characters' || sec === 'currency') {
      return toggleElement.closest?.('.tm-toggle-anchor') || toggleElement.parentElement || toggleElement;
    }
    return popupHost || toggleElement;
  }

  function closePopup() {
    if (currentPopup) {
      if (HUD_REACT_VIEW) HUD_REACT_VIEW.unmountPanel(currentPopup);
      currentPopup.remove();
    }
    currentPopup = null;
    currentSection = null;
    CURRENT_POPUP_CHAR = null;
    syncPopupToggleAccessibility();
  }

  function refreshOpenPopupContent(section = currentSection, options = null) {
    if (!currentPopup || !currentSection || section !== currentSection) return false;

    const opts = options || {};
    const model = HUD_REACT_VIEW ? getReactPanelModel(currentSection) : null;
    const content = HUD_REACT_VIEW ? null : buildPopupContent(currentSection);
    CURRENT_POPUP_CHAR = getSelectedChar();
    if (!HUD_REACT_VIEW && (!content || (!opts.force && currentPopup.innerHTML === content))) return false;

    const scrollTop = currentPopup.scrollTop;
    const scrollLeft = currentPopup.scrollLeft;
    if (HUD_REACT_VIEW) {
      if (!HUD_REACT_VIEW.renderPanel(currentPopup, currentSection, model, Boolean(opts.force))) return false;
    } else {
      currentPopup.innerHTML = content;
    }

    if (opts.preserveScroll !== false) {
      currentPopup.scrollTop = scrollTop;
      currentPopup.scrollLeft = scrollLeft;
    }

    pushHudDebugEvent('popup:refresh', { section: currentSection }, { dedupeMs: 500 });
    return true;
  }

  function open(sec, el) {
    if (!el) return;
    if (el.classList?.contains('is-disabled') || el.dataset?.toggleDisabled === '1') return;

    if (currentPopup && currentSection === sec) {
      closePopup();
      return;
    }

    closePopup();

    const popup = document.createElement('div');
    popup.className = 'tm-popup';
    popup.id = getPopupDomId(sec);
    popup.setAttribute('role', 'region');
    popup.setAttribute('aria-label', POPUP_LABELS[sec] || String(sec || 'Panneau'));
    if (!HUD_REACT_VIEW) popup.innerHTML = buildPopupContent(sec);

    const popupClasses = getPopupClassNames(sec);
    if (popupClasses.length) popup.classList.add(...popupClasses);

    getPopupMountTarget(sec, el).appendChild(popup);
    if (HUD_REACT_VIEW) HUD_REACT_VIEW.renderPanel(popup, sec, getReactPanelModel(sec));

    currentPopup = popup;
    currentSection = sec;
    CURRENT_POPUP_CHAR = getSelectedChar();
    syncPopupToggleAccessibility();
    if (sec === 'settings') constrainHudPosition(true);

    if (sec === 'characters') {
      hudFrame(() => {
        const searchInput = popup.querySelector('input[data-char-filter]');
        if (!searchInput) return;
        searchInput.focus();
        const len = searchInput.value.length;
        searchInput.setSelectionRange(len, len);
      });
    }
  }

/* ================= VISUAL ================= */

  function applyHudTransform() {
    root.style.transform = `translate(calc(-50% + ${HUD_SHIFT_RIGHT_PERCENT}% + ${HUD_DRAG_X}px), ${HUD_DRAG_Y}px) scale(${SCALE})`;
  }

  // BEGIN GENERATED: viewport.ts
  "use strict";
  function getHudViewportCorrection(bounds, width, height, margin = 4) {
      const axis = (start, end, extent) => end - start > extent - 2 * margin
          ? margin - start
          : Math.max(margin - start, Math.min(0, extent - margin - end));
      return {
          dx: axis(bounds.left, bounds.right, width),
          dy: axis(bounds.top, bounds.bottom, height),
      };
  }
  // END GENERATED: viewport.ts

  // Bounds use rendered CSS pixels, including the HUD scale and transform origin.
  function constrainHudPosition(persist = false) {
    const rect = root.getBoundingClientRect();
    const settings = root.querySelector('.tm-popup-settings')?.getBoundingClientRect();
    const left = Math.min(rect.left, settings?.left ?? rect.left);
    const top = Math.min(rect.top, settings?.top ?? rect.top);
    const right = Math.max(rect.right, settings?.right ?? rect.right);
    const bottom = Math.max(rect.bottom, settings?.bottom ?? rect.bottom);
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    if (!width || !height || !rect.width || !rect.height) return;
    const margin = 4;
    const { dx, dy } = getHudViewportCorrection({ left, top, right, bottom }, width, height, margin);
    if (dx || dy) {
      HUD_DRAG_X += dx;
      HUD_DRAG_Y += dy;
      applyHudTransform();
    }
    if (persist) persistHudTransform();
  }

  function resetHudPosition() {
    stopHudDrag();
    HUD_DRAG_X = 0;
    HUD_DRAG_Y = 0;
    applyHudTransform();
    constrainHudPosition(true);
  }

  function persistHudTransform() {
    localStorage.setItem('tm_hud_scale', String(SCALE));
    localStorage.setItem('tm_hud_drag_x', String(HUD_DRAG_X));
    localStorage.setItem('tm_hud_drag_y', String(HUD_DRAG_Y));
  }

  function updateScale(delta) {
    SCALE = Math.max(0.6, Math.min(1.6, SCALE + delta));
    applyHudTransform();
    constrainHudPosition(true);
  }

  function startHudDrag(event, handle) {
    if (!root || !handle) return;
    if (event.button !== 0) return;

    HUD_DRAG_STATE.active = true;
    HUD_DRAG_STATE.pointerId = event.pointerId;
    HUD_DRAG_STATE.startX = event.clientX;
    HUD_DRAG_STATE.startY = event.clientY;
    HUD_DRAG_STATE.originX = HUD_DRAG_X;
    HUD_DRAG_STATE.originY = HUD_DRAG_Y;

    root.classList.add('tm-hud-dragging');
    if (typeof handle.setPointerCapture === 'function') {
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (_error) {}
    }
  }

  function moveHudDrag(event) {
    if (!HUD_DRAG_STATE.active) return;
    if (HUD_DRAG_STATE.pointerId !== event.pointerId) return;

    const dx = event.clientX - HUD_DRAG_STATE.startX;
    const dy = event.clientY - HUD_DRAG_STATE.startY;
    HUD_DRAG_X = HUD_DRAG_STATE.originX + dx;
    HUD_DRAG_Y = HUD_DRAG_STATE.originY + dy;
    applyHudTransform();
    constrainHudPosition();
  }

  function stopHudDrag(event = null) {
    if (!HUD_DRAG_STATE.active) return;
    if (event && HUD_DRAG_STATE.pointerId !== event.pointerId) return;

    HUD_DRAG_STATE.active = false;
    HUD_DRAG_STATE.pointerId = null;
    root.classList.remove('tm-hud-dragging');
    persistHudTransform();
  }

  function showTooltip(label, x, y) {
    TOOLTIP_PENDING = { label, x, y };
    if (TOOLTIP_RAF) return;

    TOOLTIP_RAF = hudFrame(() => {
      TOOLTIP_RAF = null;
      const pending = TOOLTIP_PENDING;
      if (!pending) return;
      tooltip.textContent = pending.label;
      tooltip.style.left = `${pending.x}px`;
      tooltip.style.top = `${pending.y - TOOLTIP_OFFSET_Y}px`;
      tooltip.style.opacity = '1';
    });
  }

  function hideTooltip() {
    TOOLTIP_PENDING = null;
    if (TOOLTIP_RAF) {
      hudCancelFrame(TOOLTIP_RAF);
      TOOLTIP_RAF = null;
    }
    tooltip.style.opacity = '0';
  }

/* ================= EVENTS ================= */

  listenHud(root, 'pointerdown', (e) => {
    const handle = e.target.closest('button[data-hud-drag-handle]');
    if (!handle || !root.contains(handle)) return;
    e.preventDefault();
    e.stopPropagation();
    startHudDrag(e, handle);
  });

  listenHud(window, 'pointermove', (e) => {
    moveHudDrag(e);
  });

  listenHud(window, 'pointerup', (e) => {
    stopHudDrag(e);
  });

  listenHud(window, 'mouseup', () => {
    if (!isCurrentPlayerGm()) return;
    scheduleMjTokenSyncBurst('Synchronisation token');
  });

  listenHud(window, 'pointercancel', (e) => {
    stopHudDrag(e);
  });

  listenHud(window, 'resize', () => {
    stopHudDrag();
    constrainHudPosition(true);
  });
  listenHud(window, 'blur', () => stopHudDrag());
  listenHud(window, 'keydown', (event) => {
    if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey && event.code === 'KeyH') {
      event.preventDefault();
      event.stopPropagation();
      resetHudPosition();
    }
  }, true);

  function applyLeftCtrlEasterEggTooltips(enabled) {
    if (HUD_REACT_VIEW) {
      HUD_REACT_VIEW.updateToolbar(root,{easterEgg:enabled});
      hideTooltip();
      return;
    }
    if (!root) return;

    const setLabel = (selector, easterLabel) => {
      const el = root.querySelector(selector);
      if (!el) return;

      const currentLabel = String(el.dataset.label || '').trim();
      if (!Object.prototype.hasOwnProperty.call(el.dataset, 'tmBaseLabel')) {
        el.dataset.tmBaseLabel = currentLabel;
      }

      const baseLabel = String(el.dataset.tmBaseLabel || '');
      const nextLabel = enabled ? easterLabel : baseLabel;
      el.dataset.label = nextLabel;
      el.setAttribute('data-label', nextLabel);
    };

    setLabel('.toggle[data-sec="currency"]', "Enculé de Banquier ;)");
    setLabel('.toggle[data-sec="combat"]', "A toi qui n'épargne personne");
    setLabel('.toggle[data-sec="skill"]', "Pour le roi de l'optimisation burlesque");
    setLabel('.toggle[data-sec="jds"]', "le gentil devant l'éternel");
    setLabel('button[data-cmd="death"]', "Mille et une facon de faire souffrir ses PJ)");

    hideTooltip();
  }

  listenHud(window, 'keydown', (e) => {
    if (e.code !== 'ControlLeft') return;
    applyLeftCtrlEasterEggTooltips(true);
  });

  listenHud(window, 'keyup', (e) => {
    if (e.code !== 'ControlLeft') return;
    applyLeftCtrlEasterEggTooltips(false);
  });

  listenHud(window, 'blur', () => {
    applyLeftCtrlEasterEggTooltips(false);
  });

  function rejectStalePopupAction(event) {
    if (!currentPopup || !currentPopup.contains(event.target) || currentSection === 'settings' || currentSection === 'characters') return false;
    if (CURRENT_POPUP_CHAR === getSelectedChar()) return false;
    event.preventDefault();
    refreshOpenPopupContent(currentSection, { force: true });
    setHudSyncStatus('warn', 'Cible modifiee : verifier le panneau avant action');
    return true;
  }

  listenHud(root, 'click', (e) => {
    if (rejectStalePopupAction(e)) return;
    const btn = e.target.closest('button');
    if (btn && root.contains(btn)) {
      if (btn.matches('.toggle[data-sec]')) {
        if (btn.classList.contains('is-disabled') || btn.dataset.toggleDisabled === '1') return;
        open(btn.dataset.sec, btn);
        return;
      }

      if (btn.dataset.hudDragHandle) {
        return;
      }

      if (btn.dataset.hudReset) {
        resetHudPosition();
        return;
      }

      if (btn.classList.contains('is-disabled') || btn.dataset.btnDisabled === '1') {
        return;
      }

      if (btn.dataset.charFilterClear) {
        CHARACTER_FILTER_QUERY = '';
        localStorage.removeItem('tm_character_filter');
        if (currentSection === 'characters' && currentPopup) {
          refreshOpenPopupContent('characters', { force: true });
          const searchInput = currentPopup.querySelector('input[data-char-filter]');
          if (searchInput) searchInput.focus();
        }
        return;
      }

      if (btn.dataset.charSelect) {
        selectHudCharacterById(btn.dataset.charSelect);
        return;
      }

      if (btn.dataset.hpTarget) {
        let delta = parseIntSafe(btn.dataset.delta, 0);
        if (btn.dataset.hpTarget === 'current' && e.shiftKey && delta !== 0) {
          delta = delta > 0 ? 10 : -10;
        }
        if (delta !== 0) adjustHpValue(btn.dataset.hpTarget, delta);
        return;
      }

      if (btn.dataset.resourceAttr) {
        const delta = parseIntSafe(btn.dataset.resourceDelta, 0);
        if (delta !== 0) adjustResourceValue(btn.dataset.resourceAttr, btn.dataset.resourceMax || '', delta);
        return;
      }

      if (btn.dataset.rollMode) {
        setRollMode(btn.dataset.rollMode, true);
        return;
      }

      if (btn.dataset.scale === 'up') {
        updateScale(0.1);
        return;
      }

      if (btn.dataset.scale === 'down') {
        updateScale(-0.1);
        return;
      }

      if (btn.dataset.traitSource) {
        const key = btn.dataset.traitSource;
        TRAIT_SOURCE_OPEN[key] = !TRAIT_SOURCE_OPEN[key];
        if (currentSection === 'traits' && currentPopup) {
          refreshOpenPopupContent('traits', { force: true });
        } else if (currentSection === 'mods' && currentPopup) {
          refreshOpenPopupContent('mods', { force: true });
        }
        return;
      }

      if (btn.dataset.traitItem) {
        SELECTED_TRAIT_KEY = btn.dataset.traitItem;
        if (currentSection === 'traits' && currentPopup) {
          refreshOpenPopupContent('traits', { force: true });
        } else if (currentSection === 'mods' && currentPopup) {
          refreshOpenPopupContent('mods', { force: true });
        }
        return;
      }

      if (btn.dataset.equipCategory) {
        const key = btn.dataset.equipCategory;
        SELECTED_EQUIPMENT_CATEGORY = key;
        if (currentSection === 'equipment' && currentPopup) {
          refreshOpenPopupContent('equipment', { force: true });
        }
        return;
      }

      if (btn.dataset.spellLevel) {
        const level = btn.dataset.spellLevel;
        SPELL_LEVEL_OPEN[level] = !SPELL_LEVEL_OPEN[level];
        if (currentSection === 'spells' && currentPopup) {
          refreshOpenPopupContent('spells', { force: true });
        }
        return;
      }

      if (btn.dataset.spellToggleAll) {
        SPELL_SHOW_ALL = !SPELL_SHOW_ALL;
        localStorage.setItem('tm_spell_show_all', SPELL_SHOW_ALL ? '1' : '0');
        if (currentSection === 'spells' && currentPopup) {
          refreshOpenPopupContent('spells', { force: true });
        }
        return;
      }

      if (btn.dataset.spellSlotUse) {
        consumeSpellSlot(btn.dataset.spellSlotUse);
        return;
      }

      if (btn.dataset.spellOutputRowid) {
        triggerSpellOutputFromSheet(
          btn.dataset.spellOutputSection || '',
          btn.dataset.spellOutputRowid || '',
          btn.dataset.spellOutputName || ''
        );
        return;
      }

      if (btn.dataset.spellItem) {
        SELECTED_SPELL_KEY = btn.dataset.spellItem;
        if (currentSection === 'spells' && currentPopup) {
          refreshOpenPopupContent('spells', { force: true });
        }
        return;
      }

      if (btn.classList.contains('dv-value')) {
        adjustHpValue('dv', -1);
      }

      if (btn.dataset.traitRowid) {
        triggerTraitRollFromSheet(
          btn.dataset.traitRowid,
          btn.dataset.traitRollattr || '',
          btn.dataset.traitName || '',
          btn.dataset.traitSection || 'repeating_traits',
          btn.dataset.traitRollaction || ''
        );
        return;
      }

      if (btn.dataset.sheetAction) {
        const customRoll = buildCustomSheetActionCommand(btn.dataset.sheetAction);
        if (customRoll) sendCommand(customRoll);
        return;
      }

      const roll = buildSheetActionCommand(btn.dataset.cmd);
      if (roll) sendCommand(roll);
      return;
    }

    const modInput = e.target.closest('input[type="checkbox"][data-mod-attr]');
    if (modInput && root.contains(modInput)) return;
    if (e.target.closest('.tm-mod-item')) return;
    if (e.target.closest('.tm-resource-item')) return;
    if (e.target.closest('.tm-popup')) return;

    const toggle = e.target.closest('.toggle');
    if (!toggle || !root.contains(toggle)) return;
    if (toggle.classList.contains('is-disabled') || toggle.dataset.toggleDisabled === '1') return;

    open(toggle.dataset.sec, toggle);
  });

  listenHud(root, 'input', (e) => {
    const searchInput = e.target.closest('input[data-char-filter]');
    if (!searchInput || !root.contains(searchInput)) return;

    const caretStart = Number.isFinite(searchInput.selectionStart) ? searchInput.selectionStart : null;
    const caretEnd = Number.isFinite(searchInput.selectionEnd) ? searchInput.selectionEnd : caretStart;
    CHARACTER_FILTER_QUERY = String(searchInput.value || '');
    if (CHARACTER_FILTER_QUERY) {
      localStorage.setItem('tm_character_filter', CHARACTER_FILTER_QUERY);
    } else {
      localStorage.removeItem('tm_character_filter');
    }

    if (currentSection === 'characters' && currentPopup) {
      refreshOpenPopupContent('characters', { force: true });
      const nextInput = currentPopup.querySelector('input[data-char-filter]');
      if (nextInput) {
        nextInput.focus();
        if (caretStart != null && caretEnd != null) {
          const len = nextInput.value.length;
          nextInput.setSelectionRange(Math.min(caretStart, len), Math.min(caretEnd, len));
        }
      }
    }
  });

  listenHud(root, 'change', (e) => {
    if (rejectStalePopupAction(e)) return;
    const spellMemInput = e.target.closest('input[type="checkbox"][data-spell-mem-rowid]');
    if (spellMemInput && root.contains(spellMemInput)) {
      setSpellMemorized(
        spellMemInput.dataset.spellMemRowid,
        spellMemInput.dataset.spellMemAttr || '',
        spellMemInput.checked
      );
      if (currentSection === 'spells' && currentPopup) {
        refreshOpenPopupContent('spells', { force: true });
      }
      return;
    }

    const equipInput = e.target.closest('input[type="checkbox"][data-equip-attr]');
    if (equipInput && root.contains(equipInput)) {
      const char = getSelectedChar();
      if (char) {
        const attrName = String(equipInput.dataset.equipAttr || '').trim();
        const checked = Boolean(equipInput.checked);
        const repeatingMatch = attrName.match(/^repeating_inventory_([^_]+)_(.+)$/i);
        const checkedValue = repeatingMatch
          ? readSheetCheckboxOnValue('repeating_inventory', repeatingMatch[1], repeatingMatch[2])
          : '1';
        const nextValue = checked ? checkedValue : '0';
        let syncedThroughSheetUi = false;
        setHudSyncStatus('sync', 'Synchronisation equipement');
        pushHudDebugEvent('equipment:toggle', { attrName, checked, checkedValue, nextValue }, { dedupeMs: 0 });
        setEquipmentPendingState(char, attrName, checked);

        syncedThroughSheetUi = setSheetCheckboxByAttrName(attrName, checked);

        if (repeatingMatch && !syncedThroughSheetUi) {
          syncedThroughSheetUi = setSheetRepeatingCheckbox(
            'repeating_inventory',
            repeatingMatch[1],
            repeatingMatch[2],
            checked
          );
        }

        if (!syncedThroughSheetUi) {
          setSheetInputValueByAttrName(attrName, nextValue);
        }

        scheduleEquipmentSyncAfterChange(char, attrName, checked, {
          nativeSheetSynced: syncedThroughSheetUi,
          checkedValue,
        });
      }
      return;
    }

    const modInput = e.target.closest('input[type="checkbox"][data-mod-attr]');
    if (!modInput || !root.contains(modInput)) return;
    setGlobalModifierActive(
      modInput.dataset.modAttr,
      modInput.dataset.modMaster,
      modInput.checked,
      modInput.dataset.modSection,
      modInput.dataset.modRowid,
      modInput.dataset.modField,
      modInput.dataset.modKey
    );
  });

  listenHud(root, 'keydown', (e) => {
    const input = e.target.closest('input[data-currency-attr]');
    if (!input || !root.contains(input)) return;
    if (e.key !== 'Enter') return;
    e.preventDefault();
    commitCurrencyInput(input);
    input.blur();
  });

  listenHud(root, 'focusout', (e) => {
    const input = e.target.closest('input[data-currency-attr]');
    if (!input || !root.contains(input)) return;
    commitCurrencyInput(input);
  });

  listenHud(root, 'mousemove', (e) => {
    const target = e.target.closest('[data-label]');
    if (!target || !root.contains(target)) {
      hideTooltip();
      return;
    }

    showTooltip(target.dataset.label, e.clientX, e.clientY);
  });

  listenHud(root, 'mouseleave', hideTooltip);

/* ================= INIT ================= */

  bindMjCanvasSelectionSync();
  bindTokenEditorSelectionSync();
  bindMjFastDomSelectionSync();
  installHudDebugApi();
  pushHudDebugEvent('hud:init', { mode: isCurrentPlayerGm() ? 'MJ' : 'PJ' }, { dedupeMs: 0 });

  if (isCurrentPlayerGm()) {
    scheduleMjTokenSyncBurst('Synchronisation token');
  }

  prefetchAvailableCharacterAttributes();
  prefetchCharacterAttributes(getSelectedChar(), () => {
    refreshHudForCurrentCharacter(false);
  });
  updateCharacterSwitchButton();
  renderHpState();
  syncGlobalMasterFlags();
  recomputeGlobalModifierDerivedAttrs();
  setRollMode(detectRollMode(), false);
  // Observe sheet-side changes even when the user never interacts with the HUD.
  // Read only: never write the observed mode back to Roll20.
  function pollHudRollMode() {
    try {
      if (!document.hidden && !isCurrentPlayerGm()) syncRollModeFromSheet();
    } finally {
      hudLater(pollHudRollMode, HUD_ROLL_MODE_POLL_MS);
    }
  }
  hudLater(pollHudRollMode, HUD_ROLL_MODE_POLL_MS);
  function runHudMaintenanceTick() {
    bindMjCanvasSelectionSync();
    bindTokenEditorSelectionSync();
    bindMjFastDomSelectionSync();

    const switchedByMjToken = isCurrentPlayerGm() ? syncHudCharacterFromSelectedToken() : false;
    if (switchedByMjToken) return;

    if (isCurrentPlayerGm()) {
      prefetchAvailableCharacterAttributes();
    } else {
      prefetchCharacterAttributes(getSelectedChar());
    }

    updateCharacterSwitchButton();
    renderHpState();

    if (currentSection === 'mods') {
      syncGlobalMasterFlags();
      recomputeGlobalModifierDerivedAttrs();
    }

    updateHudSyncIndicator();
  }

  HUD_MAINTENANCE_TIMER = window.setInterval(runHudMaintenanceTick, HUD_MAINTENANCE_INTERVAL_MS);

  function disposeHud() {
    if (HUD_DISPOSED) return;
    HUD_DISPOSED = true;
    HUD_ABORT.abort();
    window.clearInterval(HUD_MAINTENANCE_TIMER);
    clearEquipmentSync();
    clearMjTokenSyncBurst();
    for (const id of HUD_TIMERS) window.clearTimeout(id);
    HUD_TIMERS.clear();
    for (const id of HUD_FRAMES) window.cancelAnimationFrame(id);
    HUD_FRAMES.clear();
    PREFETCH_PENDING_CHAR_IDS.clear();
    PREFETCH_CALLBACKS_BY_CHAR_ID.clear();
    for (const cleanup of HUD_CLEANUPS.splice(0)) {
      try { cleanup(); } catch (_error) {}
    }
    closePopup();
    if (HUD_REACT_VIEW) HUD_REACT_VIEW.unmountToolbar(root);
    root.remove();
    tooltip.remove();
    style.remove();
    if (window.__ROLL20_HUD_DEBUG__?.dispose === disposeHud) delete window.__ROLL20_HUD_DEBUG__;
  }

  listenHud(window, 'pagehide', event => { if (!event.persisted) disposeHud(); });
})();
