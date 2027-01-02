// Static-stack enhancements inspired by modern civic directories.
// All features run offline/client-side on data.json + ratings.json with zero backend or fake data.

const PORTAL_FILTER_STATE = {
    closedNow: false,
    allday: false,
    friday: false,
    dutyWeek: false,
    minRating: 0,
    hasMap: false,
    subtype: ''
};

let activeServiceHub = 'all';
let userGpsLocation = null;
let leafletPromise = null;
let portalMap = null;
let portalMapTileLayer = null;
let portalMapMarkersLayer = null;
let portalMapUserMarker = null;
let portalMapMode = 'street';
let portalMapCategories = new Set();
let activeDetailItem = null;
let activeEventRange = 'all';
let voiceRecognition = null;

const SERVICE_HUBS = [
    { key: 'all', label: 'الكل' },
    { key: 'health', label: 'الصحة والطوارئ', lists: ['list-emergency', 'list-pharmacies', 'list-clinics', 'list-university', 'list-custom_medical_supplies'] },
    { key: 'food', label: 'الطعام والمؤن', lists: ['list-restaurants', 'list-sweets', 'list-supermarkets', 'list-bakeries', 'list-butchers'] },
    { key: 'mobility', label: 'النقل والتوصيل', lists: ['list-taxis', 'list-delivery'] },
    { key: 'living', label: 'الخدمات اليومية والسكن', lists: ['list-water', 'list-transfers', 'list-maintenance', 'list-rental', 'list-custom_gas_fuel', 'list-custom_paperwork', 'list-custom_electronics', 'list-custom_laundry'] },
    { key: 'campus', label: 'الدراسة والترفيه', lists: ['list-printing', 'list-gaming', 'list-custom_study_zones'] }
];

const CATEGORY_META = {
    emergency: { label: 'طوارئ وصيدليات', color: '#dc2626' },
    pharmacies: { label: 'الصيدليات', color: '#059669' },
    clinics: { label: 'الأطباء والعيادات', color: '#0d9488' },
    university: { label: 'عيادات جامعة الأندلس', color: '#0f766e' },
    custom_medical_supplies: { label: 'مستلزمات طبية', color: '#0e7490' },
    restaurants: { label: 'المطاعم', color: '#ea580c' },
    sweets: { label: 'حلويات وكافيه', color: '#d97706' },
    supermarkets: { label: 'سوبر ماركت', color: '#2563eb' },
    bakeries: { label: 'مخابز', color: '#b45309' },
    butchers: { label: 'ملاحم', color: '#b91c1c' },
    water: { label: 'صهاريج ومياه', color: '#0284c7' },
    transfers: { label: 'حوالات وشحن طرود', color: '#7c3aed' },
    printing: { label: 'مكتبات وطباعة', color: '#4f46e5' },
    custom_study_zones: { label: 'قاعات مطالعة وتدريب', color: '#6366f1' },
    maintenance: { label: 'خدمات وصيانة', color: '#475569' },
    custom_gas_fuel: { label: 'غاز ومحروقات', color: '#c2410c' },
    custom_paperwork: { label: 'معاملات وخدمات طلابية', color: '#0369a1' },
    custom_electronics: { label: 'جوالات وإلكترونيات', color: '#1d4ed8' },
    custom_laundry: { label: 'مغاسل وخدمات منزلية', color: '#0891b2' },
    taxis: { label: 'تكاسي وموتورات', color: '#ca8a04' },
    delivery: { label: 'ديليفري وتوصيل', color: '#16a34a' },
    rental: { label: 'مكاتب الإيجار', color: '#0891b2' },
    gaming: { label: 'صالات الألعاب', color: '#9333ea' },
    transport: { label: 'النقل خارج القدموس', color: '#e11d48' }
};

const FONT_SCALE_ORDER = ['normal', 'lg', 'xl'];
const FONT_SCALE_LABELS = { normal: 'عادي', lg: 'كبير', xl: 'أكبر' };

// --- FONT SIZE ACCESSIBILITY ---
function getFontScale() {
    const saved = portalStorage.get('susa_font_scale');
    return FONT_SCALE_ORDER.includes(saved) ? saved : 'normal';
}

function setFontScale(scale, notify = true) {
    const next = FONT_SCALE_ORDER.includes(scale) ? scale : 'normal';
    if (next === 'normal') portalStorage.remove('susa_font_scale');
    else portalStorage.set('susa_font_scale', next);
    if (typeof applyPortalFontScale === 'function') applyPortalFontScale(next);
    updateFontScaleUI(next);
    if (notify && typeof showToast === 'function') showToast(`حجم الخط: ${FONT_SCALE_LABELS[next]}`);
}

function cycleFontScale() {
    const current = getFontScale();
    const next = FONT_SCALE_ORDER[(FONT_SCALE_ORDER.indexOf(current) + 1) % FONT_SCALE_ORDER.length];
    setFontScale(next, true);
}

function updateFontScaleUI(scale = getFontScale()) {
    const btn = document.getElementById('btnFontScale');
    if (btn) {
        btn.dataset.scale = scale;
        btn.setAttribute('aria-label', `تغيير حجم الخط (الحالي: ${FONT_SCALE_LABELS[scale]})`);
        btn.title = `حجم الخط: ${FONT_SCALE_LABELS[scale]} — اضغط للتغيير`;
    }
    document.querySelectorAll('[data-font-scale-option]').forEach(option => {
        option.setAttribute('aria-pressed', String(option.dataset.fontScaleOption === scale));
    });
}

// --- 3-WAY THEME MENU (Auto / Light / Dark) ---
function syncThemeModeButtons() {
    const mode = typeof getPortalThemeMode === 'function' ? getPortalThemeMode() : 'auto';
    document.querySelectorAll('[data-theme-mode]').forEach(btn => {
        btn.setAttribute('aria-pressed', String(btn.dataset.themeMode === mode));
    });
    const themeBtn = document.getElementById('btnThemeToggle');
    if (themeBtn) {
        const label = mode === 'auto' ? 'تلقائي' : mode === 'dark' ? 'داكن' : 'فاتح';
        themeBtn.title = `المظهر: ${label} — اضغط للاختيار`;
        themeBtn.setAttribute('aria-label', `المظهر الحالي: ${label}`);
    }
}

function chooseThemeMode(mode) {
    if (typeof setPortalThemeMode === 'function') setPortalThemeMode(mode);
    syncThemeModeButtons();
    const menu = document.getElementById('themeModeMenu');
    if (menu) menu.hidden = true;
    const btn = document.getElementById('btnThemeToggle');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    const names = { auto: 'تلقائي (حسب الجهاز)', light: 'فاتح', dark: 'داكن' };
    if (typeof showToast === 'function') showToast(`وضع العرض: ${names[mode] || mode}`);
}

function toggleThemeMenu(event) {
    const menu = document.getElementById('themeModeMenu');
    const btn = document.getElementById('btnThemeToggle');
    if (!menu || !btn) {
        if (typeof toggleDarkMode === 'function') toggleDarkMode();
        return;
    }
    if (event) event.stopPropagation();
    syncThemeModeButtons();
    const opening = menu.hidden;
    menu.hidden = !opening;
    btn.setAttribute('aria-expanded', String(opening));
}

// --- GLOBAL SHARE APP ---
async function sharePortalApp() {
    const url = 'https://qadmus.smsa-syria.org/';
    const shareData = {
        title: 'نافذة خدمية — القدموس | جامعة الأندلس',
        text: 'دليل طلاب جامعة الأندلس في القدموس: صيدليات مناوبة، مواصلات، مطاعم، أطباء، وخدمات يومية (يعمل دون إنترنت).',
        url
    };
    if (navigator.share) {
        try {
            await navigator.share(shareData);
            return;
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }
    if (typeof copyNumber === 'function') {
        await copyNumber(url);
    } else if (typeof showToast === 'function') {
        showToast(url);
    }
}

// --- COORDINATES & DISTANCE (GPS NEAR ME) ---
function validLatLng(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

// Open Location Code (Plus Code) deterministic decoder — recovers short codes around Al-Qadmus offline.
const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const OLC_PAIR_RESOLUTIONS = [20, 1, 0.05, 0.0025, 0.000125];
const OLC_REF_LAT = 35.102;
const OLC_REF_LNG = 36.162;

function decodeFullPlusCode(code) {
    const clean = String(code || '').toUpperCase().replace(/\+/g, '').replace(/0/g, '');
    if (clean.length < 2) return null;
    let lat = 0, lng = 0;
    let latPlace = 20, lngPlace = 20;
    const pairLen = Math.min(clean.length, 10);
    for (let i = 0; i < pairLen; i += 2) {
        const dLat = OLC_ALPHABET.indexOf(clean[i]);
        const dLng = OLC_ALPHABET.indexOf(clean[i + 1]);
        if (dLat < 0 || dLng < 0) return null;
        latPlace = OLC_PAIR_RESOLUTIONS[i / 2];
        lngPlace = latPlace;
        lat += dLat * latPlace;
        lng += dLng * lngPlace;
    }
    let latRes = latPlace, lngRes = lngPlace;
    for (let i = 10; i < clean.length && i < 15; i++) {
        const d = OLC_ALPHABET.indexOf(clean[i]);
        if (d < 0) return null;
        latRes /= 5;
        lngRes /= 4;
        lat += Math.floor(d / 4) * latRes;
        lng += (d % 4) * lngRes;
    }
    return { lat: lat - 90 + latRes / 2, lng: lng - 180 + lngRes / 2 };
}

function encodeOlcPrefix(lat, lng, len = 4) {
    let aLat = Math.min(90 - 1e-9, Math.max(-90, lat)) + 90;
    let aLng = Math.min(180 - 1e-9, Math.max(-180, lng)) + 180;
    let out = '';
    for (let i = 0; i < len / 2; i++) {
        const r = OLC_PAIR_RESOLUTIONS[i];
        const dLat = Math.floor(aLat / r);
        const dLng = Math.floor(aLng / r);
        out += OLC_ALPHABET[dLat] + OLC_ALPHABET[dLng];
        aLat -= dLat * r;
        aLng -= dLng * r;
    }
    return out;
}

function decodePlusCode(rawText, refLat = OLC_REF_LAT, refLng = OLC_REF_LNG) {
    const match = String(rawText || '').toUpperCase().match(/\b([23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,3})\b/);
    if (!match) return null;
    const token = match[1];
    const sep = token.indexOf('+');
    let full = token;
    if (sep < 8) {
        const prefixLen = 8 - sep;
        const prefix = encodeOlcPrefix(refLat, refLng, prefixLen);
        full = prefix + token;
        const decoded = decodeFullPlusCode(full);
        if (!decoded) return null;
        const res = OLC_PAIR_RESOLUTIONS[Math.max(0, prefixLen / 2 - 1)];
        let lat = decoded.lat, lng = decoded.lng;
        if (refLat + res / 2 < lat) lat -= res;
        else if (refLat - res / 2 > lat) lat += res;
        if (refLng + res / 2 < lng) lng -= res;
        else if (refLng - res / 2 > lng) lng += res;
        return validLatLng(lat, lng) ? { lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)), source: 'plus_code' } : null;
    }
    const decoded = decodeFullPlusCode(full);
    return decoded && validLatLng(decoded.lat, decoded.lng) ? { lat: Number(decoded.lat.toFixed(7)), lng: Number(decoded.lng.toFixed(7)), source: 'plus_code' } : null;
}

function extractItemCoords(item) {
    if (!item || typeof item !== 'object') return null;
    if (item.lat !== undefined && item.lng !== undefined) {
        const lat = Number(item.lat), lng = Number(item.lng);
        if (validLatLng(lat, lng)) return { lat, lng, source: 'explicit' };
    }
    const candidates = [item.map_url, item.link].filter(value => typeof value === 'string' && value.trim());
    for (const raw of candidates) {
        const bang = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
        if (bang) {
            const lat = Number(bang[1]), lng = Number(bang[2]);
            if (validLatLng(lat, lng)) return { lat, lng, source: 'map_url' };
        }
        const at = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
        if (at) {
            const lat = Number(at[1]), lng = Number(at[2]);
            if (validLatLng(lat, lng)) return { lat, lng, source: 'map_url' };
        }
        const q = raw.match(/[?&](?:q|ll|query)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i);
        if (q) {
            const lat = Number(q[1]), lng = Number(q[2]);
            if (validLatLng(lat, lng)) return { lat, lng, source: 'map_url' };
        }
    }
    if (typeof item.address === 'string' && item.address.includes('+')) {
        return decodePlusCode(item.address);
    }
    return null;
}

function haversineKm(lat1, lng1, lat2, lng2) {
    const toRad = deg => deg * Math.PI / 180;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceAr(km) {
    if (!Number.isFinite(km) || km < 0) return '';
    if (km < 1) return `${Math.max(10, Math.round(km * 100) * 10)} م`;
    return `${km.toFixed(km < 10 ? 1 : 0)} كم`;
}

function distanceForItem(item, location = userGpsLocation) {
    if (!location) return null;
    const coords = extractItemCoords(item);
    if (!coords) return null;
    return haversineKm(location.lat, location.lng, coords.lat, coords.lng);
}

function sortByDistance(items, location = userGpsLocation) {
    if (!location) return [...items];
    return items.map((item, index) => {
        const d = distanceForItem(item, location);
        return { item, index, dist: d === null ? Infinity : d };
    }).sort((a, b) => a.dist - b.dist || a.index - b.index).map(entry => entry.item);
}

function requestUserLocation(onSuccess) {
    if (!navigator.geolocation) {
        if (typeof showToast === 'function') showToast('المتصفح لا يدعم تحديد الموقع الجغرافي.', 'error');
        return;
    }
    const buttons = document.querySelectorAll('[data-action="locate-user"]');
    buttons.forEach(btn => btn.disabled = true);
    if (typeof showToast === 'function') showToast('جاري تحديد موقعك…');
    navigator.geolocation.getCurrentPosition(pos => {
        buttons.forEach(btn => btn.disabled = false);
        userGpsLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (typeof showToast === 'function') showToast('تم تحديد موقعك — يُرتّب الدليل حسب الأقرب.');
        if (typeof onSuccess === 'function') onSuccess(userGpsLocation);
        if (typeof renderAll === 'function') renderAll();
    }, () => {
        buttons.forEach(btn => btn.disabled = false);
        if (typeof showToast === 'function') showToast('تعذّر تحديد موقعك. تأكد من تفعيل الموقع والسماح للمتصفح.', 'error');
        const sort = document.getElementById('sortSelect');
        if (sort && sort.value === 'nearest' && !userGpsLocation) sort.value = 'rating';
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
}

function activateNearestSort() {
    const sort = document.getElementById('sortSelect');
    if (sort) sort.value = 'nearest';
    if (userGpsLocation) {
        if (typeof renderAll === 'function') renderAll();
        return;
    }
    requestUserLocation(() => {
        if (sort) sort.value = 'nearest';
    });
}

// --- VOICE SEARCH ---
function initVoiceSearch() {
    const btn = document.getElementById('btnVoiceSearch');
    if (!btn) return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        btn.hidden = true;
        return;
    }
    btn.hidden = false;
    btn.addEventListener('click', () => {
        if (voiceRecognition) {
            try { voiceRecognition.stop(); } catch {}
            return;
        }
        try {
            const rec = new SpeechRec();
            rec.lang = 'ar-SY';
            rec.interimResults = false;
            rec.maxAlternatives = 1;
            voiceRecognition = rec;
            btn.classList.add('voice-listening');
            btn.setAttribute('aria-label', 'جاري الاستماع — اضغط للإيقاف');
            if (typeof showToast === 'function') showToast('تحدّث الآن بالبحث المطلوب…');
            rec.onresult = event => {
                const transcript = event.results?.[0]?.[0]?.transcript?.trim();
                const input = document.getElementById('searchInput');
                if (transcript && input) {
                    input.value = transcript;
                    if (typeof filterItems === 'function') filterItems();
                    input.focus();
                }
            };
            rec.onerror = () => {
                if (typeof showToast === 'function') showToast('تعذر التعرف على الصوت. حاول مجدداً أو اكتب بحثك.', 'error');
            };
            rec.onend = () => {
                voiceRecognition = null;
                btn.classList.remove('voice-listening');
                btn.setAttribute('aria-label', 'بحث صوتي');
            };
            rec.start();
        } catch {
            voiceRecognition = null;
            btn.classList.remove('voice-listening');
            if (typeof showToast === 'function') showToast('البحث الصوتي غير متاح في هذا المتصفح.', 'error');
        }
    });
}

// --- ALL DIRECTORY ENTRIES (UNIFIED INDEX) ---
function getCategoryLabel(categoryKey, data = portalData) {
    if (CATEGORY_META[categoryKey]) return CATEGORY_META[categoryKey].label;
    if (typeof extraServiceCategories === 'function') {
        const extras = extraServiceCategories(data);
        if (extras[categoryKey]) return extras[categoryKey];
    }
    return categoryKey || 'خدمة';
}

function getAllIndexedEntries(data = portalData) {
    const entries = [];
    if (!data || typeof data !== 'object') return entries;
    for (const [catKey, items] of Object.entries(data.services || {})) {
        if (!Array.isArray(items)) continue;
        const label = getCategoryLabel(catKey, data);
        items.forEach(item => {
            if (!item || typeof item !== 'object' || !item.name) return;
            entries.push({ item, category: catKey, categoryLabel: label, listId: `list-${catKey}`, section: 'services' });
        });
    }
    for (const group of data.transport || []) {
        if (!group || !Array.isArray(group.items)) continue;
        const listId = typeof cityListId === 'function' ? cityListId(group.city) : `list-city-${encodeURIComponent(group.city)}`;
        group.items.forEach(item => {
            if (!item || typeof item !== 'object' || !item.name) return;
            entries.push({ item, category: 'transport', categoryLabel: `نقل — ${group.city}`, city: group.city, listId, section: 'transport' });
        });
    }
    return entries;
}

function findEntryByNameAndContact(name, contact, data = portalData) {
    const clean = val => String(val || '').trim();
    const entries = getAllIndexedEntries(data);
    const exact = entries.find(e => e.item.name === name && clean(e.item.phone || e.item.link) === clean(contact));
    if (exact) return exact;
    return entries.find(e => e.item.name === name) || null;
}

// --- HOURS & EXTRA FILTER HELPERS ---
function isAllDayHours(hours) {
    if (!hours || typeof hours !== 'object' || hours.closed === true) return false;
    if (Array.isArray(hours.periods)) return hours.periods.some(isAllDayHours);
    return hours.allday === true;
}

function isOpenOnFriday(hours) {
    if (!hours || typeof hours !== 'object' || hours.closed === true) return false;
    if (Array.isArray(hours.periods)) return hours.periods.some(isOpenOnFriday);
    if (!Array.isArray(hours.days) || !hours.days.length) return Boolean(hours.allday || (hours.open && hours.close));
    return hours.days.includes(5);
}

function getDutyPharmacyNamesThisWeek(data = portalData, nowDate = new Date()) {
    const schedule = data?.pharmacies_duty?.schedule;
    if (!Array.isArray(schedule) || !schedule.length) return new Set();
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus' }).format(nowDate);
    const base = new Date(`${todayStr}T00:00:00Z`);
    const validDates = new Set();
    for (let i = 0; i < 7; i++) {
        const d = new Date(base.getTime() + i * 86400000);
        validDates.add(d.toISOString().slice(0, 10));
    }
    const names = new Set();
    for (const row of schedule) {
        if (row && validDates.has(row.date) && row.pharmacy) {
            names.add(normalizeArabicSafe(row.pharmacy));
        }
    }
    return names;
}

function normalizeArabicSafe(text) {
    if (typeof normalizeArabic === 'function') return normalizeArabic(text);
    return String(text || '').trim().toLowerCase();
}

function itemVisitorRating(item) {
    if (!item || typeof visitorRatingFor !== 'function' || typeof placeRatingKey !== 'function') return null;
    const contact = item.rating_contact || item.phone || item.link || item.name;
    return visitorRatingFor(placeRatingKey(contact, item.name));
}

function hasAnyExtraFilterActive() {
    const s = PORTAL_FILTER_STATE;
    return Boolean(s.closedNow || s.allday || s.friday || s.dutyWeek || s.minRating > 0 || s.hasMap || s.subtype);
}

function cardPassesExtraFilters(cardEl, dutyNames) {
    if (!hasAnyExtraFilterActive()) return true;
    const s = PORTAL_FILTER_STATE;
    let hours = null;
    try { hours = JSON.parse(cardEl.dataset.hours || 'null'); } catch {}

    if (s.closedNow) {
        if (!hours || typeof getOpenStatusBadge !== 'function') return false;
        const badge = getOpenStatusBadge({ hours });
        if (!badge.includes('status-badge-closed')) return false;
    }
    if (s.allday && !isAllDayHours(hours)) return false;
    if (s.friday && !isOpenOnFriday(hours)) return false;
    if (s.hasMap && cardEl.dataset.hasMap !== '1') return false;
    if (s.minRating > 0) {
        const avg = Number(cardEl.dataset.ratingAvg || '0');
        if (!Number.isFinite(avg) || avg < s.minRating) return false;
    }
    if (s.dutyWeek) {
        const name = normalizeArabicSafe(cardEl.dataset.entryName || '');
        if (!name || !dutyNames.has(name)) return false;
    }
    if (s.subtype) {
        const tags = (cardEl.dataset.subtypes || '').split('|').filter(Boolean);
        if (!tags.includes(s.subtype)) return false;
    }
    return true;
}

function toggleFilterChip(key, value = true) {
    if (key === 'minRating') {
        PORTAL_FILTER_STATE.minRating = PORTAL_FILTER_STATE.minRating === value ? 0 : value;
    } else if (key === 'subtype') {
        PORTAL_FILTER_STATE.subtype = PORTAL_FILTER_STATE.subtype === value ? '' : value;
    } else if (Object.hasOwn(PORTAL_FILTER_STATE, key)) {
        PORTAL_FILTER_STATE[key] = !PORTAL_FILTER_STATE[key];
    }
    if (key === 'closedNow' && PORTAL_FILTER_STATE.closedNow) {
        const openBox = document.getElementById('openNowOnly');
        if (openBox) openBox.checked = false;
    }
    syncFilterChipButtons();
    if (typeof filterItems === 'function') filterItems();
}

function resetAllExtraFilters() {
    PORTAL_FILTER_STATE.closedNow = false;
    PORTAL_FILTER_STATE.allday = false;
    PORTAL_FILTER_STATE.friday = false;
    PORTAL_FILTER_STATE.dutyWeek = false;
    PORTAL_FILTER_STATE.minRating = 0;
    PORTAL_FILTER_STATE.hasMap = false;
    PORTAL_FILTER_STATE.subtype = '';
    const openBox = document.getElementById('openNowOnly');
    if (openBox) openBox.checked = false;
    syncFilterChipButtons();
    if (typeof filterItems === 'function') filterItems();
}

function syncFilterChipButtons() {
    const s = PORTAL_FILTER_STATE;
    document.querySelectorAll('[data-filter-chip]').forEach(btn => {
        const key = btn.dataset.filterChip;
        const val = btn.dataset.filterValue;
        let active = false;
        if (key === 'minRating') active = s.minRating === Number(val);
        else if (key === 'subtype') active = s.subtype === val;
        else active = Boolean(s[key]);
        btn.setAttribute('aria-pressed', String(active));
        btn.classList.toggle('chip-active', active);
    });
    const resetBtn = document.getElementById('btnResetFilters');
    if (resetBtn) {
        const openBox = document.getElementById('openNowOnly');
        resetBtn.hidden = !hasAnyExtraFilterActive() && !openBox?.checked;
    }
}

function renderDynamicSubtypeChips() {
    const host = document.getElementById('dynamicSubtypeChips');
    if (!host) return;
    const values = new Set();
    getAllIndexedEntries().forEach(({ item }) => {
        if (typeof item.subtype === 'string' && item.subtype.trim()) values.add(item.subtype.trim());
        if (Array.isArray(item.tags)) item.tags.forEach(t => { if (typeof t === 'string' && t.trim()) values.add(t.trim()); });
    });
    host.replaceChildren();
    if (!values.size) return;
    [...values].sort((a, b) => a.localeCompare(b, 'ar')).forEach(tag => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'filter-chip';
        btn.dataset.filterChip = 'subtype';
        btn.dataset.filterValue = tag;
        btn.textContent = tag;
        btn.onclick = () => toggleFilterChip('subtype', tag);
        host.append(btn);
    });
    syncFilterChipButtons();
}

// --- SERVICE HUB FILTERING ---
function renderServiceHubChips() {
    const host = document.getElementById('serviceHubFilter');
    if (!host) return;
    host.replaceChildren();
    const existingLists = new Set([...document.querySelectorAll('#serviceCategoryTiles .category-tile')].map(t => t.dataset.list));
    for (const hub of SERVICE_HUBS) {
        if (hub.key !== 'all' && !hub.lists.some(id => existingLists.has(id))) continue;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `hub-chip${activeServiceHub === hub.key ? ' hub-chip-active' : ''}`;
        btn.dataset.hub = hub.key;
        btn.setAttribute('aria-pressed', String(activeServiceHub === hub.key));
        btn.textContent = hub.label;
        btn.onclick = () => {
            activeServiceHub = hub.key;
            applyServiceHubFilter();
        };
        host.append(btn);
    }
    applyServiceHubFilter();
}

function applyServiceHubFilter() {
    document.querySelectorAll('#serviceHubFilter .hub-chip').forEach(btn => {
        const active = btn.dataset.hub === activeServiceHub;
        btn.classList.toggle('hub-chip-active', active);
        btn.setAttribute('aria-pressed', String(active));
    });
    const hub = SERVICE_HUBS.find(h => h.key === activeServiceHub);
    document.querySelectorAll('#serviceCategoryTiles .category-tile').forEach(tile => {
        const tabHidden = typeof currentTab !== 'undefined' && currentTab !== 'all' && tile.dataset.section !== currentTab;
        const hubHidden = Boolean(hub && hub.key !== 'all' && !hub.lists.includes(tile.dataset.list));
        tile.hidden = tabHidden || hubHidden;
    });
    const group = document.querySelector('[data-category-group="services"]');
    if (group) {
        const tabShowsServices = typeof currentTab === 'undefined' || currentTab === 'all' || currentTab === 'services';
        group.hidden = !tabShowsServices || ![...group.querySelectorAll('.category-tile')].some(t => !t.hidden);
    }
}

// --- CARD DECORATION & METADATA HOOKS ---
function contactCardEnhancementsHtml(item) {
    if (!item || typeof item !== 'object') return '';
    const parts = [];
    if (item.name_en && typeof item.name_en === 'string') {
        const esc = typeof escapeHtml === 'function' ? escapeHtml(item.name_en) : item.name_en;
        parts.push(`<div class="contact-en-subtitle" lang="en" dir="ltr">${esc}</div>`);
    }
    const dist = distanceForItem(item);
    if (dist !== null) {
        parts.push(`<span class="distance-badge">📍 على بُعد ${formatDistanceAr(dist)}</span>`);
    }
    if (Array.isArray(item.tags) && item.tags.length) {
        const escFn = typeof escapeHtml === 'function' ? escapeHtml : (s => String(s));
        parts.push(`<div class="card-tags">${item.tags.slice(0, 4).map(t => `<span class="card-tag">${escFn(t)}</span>`).join('')}</div>`);
    }
    return parts.join('');
}

function decorateContactCards() {
    document.querySelectorAll('.contact-item').forEach(card => {
        const nameEl = card.querySelector('.contact-name');
        const name = nameEl ? nameEl.textContent.trim() : '';
        if (!name) return;
        card.dataset.entryName = name;
        const actionEl = card.querySelector('[data-phone]');
        const contact = actionEl ? actionEl.dataset.phone : '';
        const found = findEntryByNameAndContact(name, contact);
        if (!found) return;
        const { item, categoryLabel } = found;
        const rating = itemVisitorRating(item);
        card.dataset.ratingAvg = rating ? String(rating.avg) : '0';
        const coords = extractItemCoords(item);
        card.dataset.hasMap = (coords || (typeof placeMapUrl === 'function' && placeMapUrl(item))) ? '1' : '0';
        const subtypes = [];
        if (item.subtype) subtypes.push(item.subtype);
        if (Array.isArray(item.tags)) subtypes.push(...item.tags);
        card.dataset.subtypes = subtypes.join('|');
        if (item.name_en && !card.dataset.search.includes(item.name_en)) {
            card.dataset.search += ` ${item.name_en}`;
        }
        const tools = card.querySelector('.contact-tool-actions');
        if (tools && !tools.querySelector('[data-action="details"]')) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-icon btn-details';
            btn.dataset.action = 'details';
            btn.dataset.name = item.name;
            btn.dataset.contact = item.phone || item.link || '';
            btn.dataset.categoryLabel = categoryLabel;
            btn.title = 'عرض تفاصيل المكان';
            btn.setAttribute('aria-label', `تفاصيل ${item.name}`);
            btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
            tools.prepend(btn);
        }
        if (nameEl && !nameEl.dataset.detailBound) {
            nameEl.dataset.detailBound = '1';
            nameEl.classList.add('contact-name-clickable');
            nameEl.tabIndex = 0;
            nameEl.setAttribute('role', 'button');
            nameEl.addEventListener('click', () => openPlaceDetail(item, categoryLabel));
            nameEl.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPlaceDetail(item, categoryLabel);
                }
            });
        }
    });
}

// --- PLACE DETAIL MODAL ---
function formatFullHoursBreakdown(hours) {
    if (!hours || typeof hours !== 'object') return '';
    if (hours.closed === true) return '<p class="detail-hours-empty">مغلق طوال الأسبوع</p>';
    const list = Array.isArray(hours.periods) ? hours.periods : [hours];
    return `<ul class="detail-hours-list">${list.map(p => `<li>${escapeHtml(hoursLabel(p) || '')}</li>`).filter(li => li !== '<li></li>').join('')}</ul>`;
}

function findOtherBranches(targetItem, data = portalData) {
    if (!targetItem) return [];
    const results = [];
    if (Array.isArray(targetItem.branches)) {
        targetItem.branches.forEach(b => {
            if (b && b.name) results.push(b);
        });
    }
    if (targetItem.branch_group) {
        getAllIndexedEntries(data).forEach(({ item }) => {
            if (item !== targetItem && item.branch_group === targetItem.branch_group && !results.some(r => r.name === item.name)) {
                results.push(item);
            }
        });
    }
    return results;
}

function openImageLightbox(src, caption = '') {
    const safe = typeof sanitizeUrl === 'function' ? sanitizeUrl(src) : src;
    if (!safe) return;
    const modal = document.getElementById('lightboxModal');
    const img = document.getElementById('lightboxImg');
    const cap = document.getElementById('lightboxCaption');
    if (!modal || !img) return;
    img.src = safe;
    img.alt = caption || 'صورة المكان';
    if (cap) cap.textContent = caption;
    if (typeof openModal === 'function') openModal('lightboxModal');
}

function openPlaceDetail(item, categoryLabel = '') {
    if (!item || !item.name) return;
    activeDetailItem = item;
    const body = document.getElementById('placeDetailBody');
    const title = document.getElementById('placeDetailTitle');
    if (!body || !title) return;

    title.textContent = item.name;
    const contactObj = typeof normalizeContactInput === 'function' ? normalizeContactInput(item.link || item.phone) : { phones: [], link: '' };
    const phones = contactObj.phones || [];
    const rating = itemVisitorRating(item);
    const mapHref = typeof placeMapUrl === 'function' ? placeMapUrl(item) : '';
    const websiteHref = item.website ? sanitizeUrl(item.website) : (contactObj.link ? sanitizeUrl(contactObj.link) : '');
    const dist = distanceForItem(item);
    const openBadge = typeof getOpenStatusBadge === 'function' ? getOpenStatusBadge(item) : '';
    const hoursHtml = formatFullHoursBreakdown(item.hours);
    const branches = findOtherBranches(item);
    const menuItems = Array.isArray(item.menu) ? item.menu.filter(m => m && m.name) : [];
    const gallery = Array.isArray(item.gallery) ? item.gallery.filter(Boolean) : [];
    const coverSrc = item.image ? sanitizeUrl(item.image) : '';
    const comments = Array.isArray(item.approved_comments) ? item.approved_comments.filter(c => c && typeof c.text === 'string') : [];
    const esc = escapeHtml;

    body.innerHTML = `
        ${coverSrc ? `<button type="button" class="detail-cover-btn" data-lightbox="${esc(coverSrc)}" data-caption="${esc(item.name)}" aria-label="عرض الصورة بالحجم الكامل"><img src="${esc(coverSrc)}" alt="${esc(item.name)}" class="detail-cover-img" loading="lazy"></button>` : ''}
        <div class="detail-hero-meta">
            ${item.name_en ? `<div class="contact-en-subtitle detail-en" lang="en" dir="ltr">${esc(item.name_en)}</div>` : ''}
            <div class="detail-badges">
                ${categoryLabel ? `<span class="detail-chip">${esc(categoryLabel)}</span>` : ''}
                ${item.specialty ? `<span class="detail-chip">${esc(item.specialty)}</span>` : ''}
                ${item.verified === true ? `<span class="verified-badge">✓ موثّق</span>` : ''}
                ${openBadge}
                ${dist !== null ? `<span class="distance-badge">📍 على بُعد ${formatDistanceAr(dist)}</span>` : ''}
            </div>
            ${rating ? `<div class="detail-rating">★ <strong>${rating.avg.toFixed(1)}</strong> · ${rating.count === 1 ? 'تقييم واحد' : `${rating.count} تقييمات`}</div>` : ''}
        </div>

        <div class="detail-actions-grid">
            ${phones.map((phone, idx) => {
                const wa = typeof whatsappUrl === 'function' ? whatsappUrl(phone) : '';
                const sfx = phones.length > 1 ? ` ${idx + 1}` : '';
                return `<a href="tel:${phone}" class="btn-call"><span>اتصال${sfx}</span><bdi dir="ltr">${phone}</bdi></a>` +
                    (wa ? `<a href="${wa}" target="_blank" rel="noopener noreferrer" class="btn-whatsapp"><span>واتساب${sfx}</span></a>` : '');
            }).join('')}
            ${mapHref ? `<a href="${esc(mapHref)}" target="_blank" rel="noopener noreferrer" class="btn-primary"><span>الاتجاهات على الخريطة ↗</span></a>` : ''}
            ${websiteHref ? `<a href="${esc(websiteHref)}" target="_blank" rel="noopener noreferrer" class="btn-secondary"><span>زيارة الصفحة / الرابط ↗</span></a>` : ''}
        </div>

        ${(item.address || item.note || item.description || item.delivery || item.last_verified) ? `
        <section class="detail-section">
            <h3>معلومات المكان</h3>
            ${item.address ? `<p><strong>العنوان:</strong> ${esc(item.address)}</p>` : ''}
            ${item.description ? `<p>${esc(item.description)}</p>` : ''}
            ${item.note ? `<p>${esc(item.note)}</p>` : ''}
            ${item.delivery ? `<p><strong>التوصيل:</strong> ${[item.delivery.kind, item.delivery.areas, item.delivery.fee].filter(Boolean).map(esc).join(' · ')}</p>` : ''}
            ${item.last_verified ? `<p><strong>آخر تحقق:</strong> <time dir="ltr">${esc(item.last_verified)}</time></p>` : ''}
        </section>` : ''}

        ${hoursHtml ? `<section class="detail-section"><h3>أوقات الدوام</h3>${hoursHtml}</section>` : ''}

        ${Array.isArray(item.tags) && item.tags.length ? `
        <section class="detail-section">
            <h3>أبرز الأصناف والمميزات</h3>
            <div class="card-tags">${item.tags.map(t => `<span class="card-tag">${esc(t)}</span>`).join('')}</div>
        </section>` : ''}

        ${gallery.length ? `
        <section class="detail-section">
            <h3>الصور</h3>
            <div class="detail-gallery">
                ${gallery.map((url, idx) => `<button type="button" class="detail-thumb-btn" data-lightbox="${esc(sanitizeUrl(url))}" data-caption="${esc(item.name)} — صورة ${idx + 1}"><img src="${esc(sanitizeUrl(url))}" alt="${esc(item.name)}" loading="lazy"></button>`).join('')}
            </div>
        </section>` : ''}

        ${menuItems.length ? `
        <section class="detail-section">
            <h3>قائمة الأصناف والأسعار</h3>
            <ul class="detail-menu-list">
                ${menuItems.map(m => `<li><span>${esc(m.name)}${m.category ? ` <small>(${esc(m.category)})</small>` : ''}</span><strong>${esc(m.price || '')}</strong></li>`).join('')}
            </ul>
        </section>` : ''}

        ${branches.length ? `
        <section class="detail-section">
            <h3>فروع أخرى</h3>
            <div class="detail-branches">
                ${branches.map(b => `<button type="button" class="btn-secondary" data-branch-name="${esc(b.name)}">${esc(b.name)}${b.address ? ` — ${esc(b.address)}` : ''}</button>`).join('')}
            </div>
        </section>` : ''}

        <section class="detail-section">
            <h3>تعليقات الزوار (${comments.length})</h3>
            ${comments.length ? comments.map(c => `<p class="review-comment">${esc(c.text)}</p>`).join('') : '<p class="detail-muted">لا توجد تعليقات منشورة بعد.</p>'}
        </section>

        <div class="detail-footer-tools">
            <button type="button" class="btn-secondary" data-action="share" data-name="${esc(item.name)}" data-phone="${esc(item.phone || item.link || '')}" data-context="${esc(categoryLabel)}">مشاركة</button>
            ${item.phone ? `<button type="button" class="btn-secondary" data-action="copy" data-phone="${esc(item.phone)}">نسخ الرقم</button>` : ''}
            <button type="button" class="btn-secondary" data-review-name="${esc(item.name)}" data-review-contact="${esc(item.phone || item.link || '')}">اكتب تعليقاً</button>
            <button type="button" class="btn-secondary btn-report" data-action="report" data-name="${esc(item.name)}" data-phone="${esc(item.phone || item.link || '')}">بلّغ عن خطأ</button>
        </div>
    `;

    body.querySelectorAll('[data-lightbox]').forEach(btn => {
        btn.addEventListener('click', () => openImageLightbox(btn.dataset.lightbox, btn.dataset.caption));
    });
    body.querySelectorAll('[data-branch-name]').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = findEntryByNameAndContact(btn.dataset.branchName, '');
            if (target) openPlaceDetail(target.item, target.categoryLabel);
        });
    });

    if (typeof openModal === 'function') openModal('placeDetailModal');
}

// --- LIVE TODAY METRICS STRIP ---
function renderTodayMetrics() {
    const host = document.getElementById('todayMetricsStrip');
    if (!host) return;
    const entries = getAllIndexedEntries();
    const duty = typeof getTodayDutyPharmacy === 'function' ? getTodayDutyPharmacy() : null;
    const uni = typeof getTodayUniversityClinics === 'function' ? getTodayUniversityClinics() : null;
    const uniCount = uni ? (uni.closed ? 0 : (Array.isArray(uni.entries) ? uni.entries.length : 0)) : 0;
    const openCount = entries.filter(({ item }) => {
        if (!item.hours || typeof getOpenStatusBadge !== 'function') return false;
        return getOpenStatusBadge(item).includes('status-badge-open');
    }).length;
    const mappedCount = entries.filter(({ item }) => Boolean(extractItemCoords(item))).length;
    const upcomingEvents = getFilteredEvents('upcoming').length;

    host.innerHTML = `
        <button type="button" class="metric-pill" onclick="openDirectoryShortcut('services','section-duty-pharmacy')">
            <span class="metric-value">${duty ? '✓' : '—'}</span>
            <span class="metric-label">${duty ? escapeHtml(duty.pharmacy) : 'لا توجد مناوبة اليوم'}</span>
            <span class="metric-sub">الصيدلية المناوبة</span>
        </button>
        <button type="button" class="metric-pill" onclick="jumpToOpenNow()">
            <span class="metric-value">${openCount}</span>
            <span class="metric-label">مفتوح الآن</span>
            <span class="metric-sub">حسب الدوام المسجّل</span>
        </button>
        <button type="button" class="metric-pill" onclick="openMapModal()">
            <span class="metric-value">${mappedCount}</span>
            <span class="metric-label">على الخريطة</span>
            <span class="metric-sub">موقع بإحداثيات</span>
        </button>
        ${uni ? `
        <button type="button" class="metric-pill" onclick="openUniversityModal()">
            <span class="metric-value">${uni.closed ? 'عطلة' : uniCount}</span>
            <span class="metric-label">${uni.closed ? 'العيادات مغلقة اليوم' : 'عيادات اليوم'}</span>
            <span class="metric-sub">مشفى الأندلس</span>
        </button>` : ''}
        <button type="button" class="metric-pill" onclick="openEventsModal()">
            <span class="metric-value">${upcomingEvents}</span>
            <span class="metric-label">فعاليات ومبادرات</span>
            <span class="metric-sub">${upcomingEvents ? 'عرض الجدول' : 'أرسل مبادرة'}</span>
        </button>
    `;
}

function jumpToOpenNow() {
    resetAllExtraFilters();
    const box = document.getElementById('openNowOnly');
    if (box) box.checked = true;
    if (typeof filterItems === 'function') filterItems();
    document.getElementById('browseToolbar')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- DISCOVERY CAROUSELS (TOP RATED, OPEN NOW, FEATURED) ---
function buildDiscoveryCardHtml({ item, categoryLabel }) {
    const rating = itemVisitorRating(item);
    const openBadge = typeof getOpenStatusBadge === 'function' ? getOpenStatusBadge(item) : '';
    const dist = distanceForItem(item);
    const esc = escapeHtml;
    return `
        <article class="discovery-card" tabindex="0" role="button" data-entry-name="${esc(item.name)}" data-entry-contact="${esc(item.phone || item.link || '')}" data-entry-cat="${esc(categoryLabel)}">
            <div class="discovery-card-top">
                <span class="discovery-cat">${esc(categoryLabel)}</span>
                ${item.featured === true ? '<span class="featured-badge">مميز</span>' : ''}
            </div>
            <h4>${esc(item.name)}</h4>
            ${item.name_en ? `<div class="contact-en-subtitle" lang="en" dir="ltr">${esc(item.name_en)}</div>` : ''}
            ${item.address ? `<p class="discovery-addr">📍 ${esc(item.address)}</p>` : ''}
            <div class="discovery-meta">
                ${rating ? `<span class="discovery-rating">★ ${rating.avg.toFixed(1)} (${rating.count})</span>` : ''}
                ${dist !== null ? `<span class="distance-badge">${formatDistanceAr(dist)}</span>` : ''}
                ${openBadge}
            </div>
        </article>
    `;
}

function renderDiscoveryCarousels() {
    const host = document.getElementById('discoveryCarousels');
    if (!host) return;
    const entries = getAllIndexedEntries();
    const sections = [];

    const featured = entries.filter(({ item }) => item.featured === true);
    if (featured.length) sections.push({ title: 'مميز في القدموس', items: featured.slice(0, 10) });

    const topRated = entries
        .map(e => ({ entry: e, rating: itemVisitorRating(e.item) }))
        .filter(x => x.rating && x.rating.count >= 1)
        .sort((a, b) => b.rating.avg - a.rating.avg || b.rating.count - a.rating.count)
        .slice(0, 10)
        .map(x => x.entry);
    if (topRated.length) sections.push({ title: 'الأعلى تقييماً', items: topRated });

    const openNow = entries
        .filter(({ item }) => item.hours && typeof getOpenStatusBadge === 'function' && getOpenStatusBadge(item).includes('status-badge-open'))
        .slice(0, 12);
    if (openNow.length) sections.push({ title: 'مفتوح الآن', items: openNow });

    if (!sections.length) {
        host.hidden = true;
        host.replaceChildren();
        return;
    }

    host.hidden = false;
    host.innerHTML = sections.map(sec => `
        <section class="discovery-row" aria-label="${escapeHtml(sec.title)}">
            <div class="discovery-row-header">
                <h3>${escapeHtml(sec.title)}</h3>
                <span class="discovery-row-count">${sec.items.length}</span>
            </div>
            <div class="discovery-track">
                ${sec.items.map(buildDiscoveryCardHtml).join('')}
            </div>
        </section>
    `).join('');

    host.querySelectorAll('.discovery-card').forEach(card => {
        const open = () => {
            const entry = findEntryByNameAndContact(card.dataset.entryName, card.dataset.entryContact);
            if (entry) openPlaceDetail(entry.item, entry.categoryLabel);
        };
        card.addEventListener('click', open);
        card.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
    });
}

// --- ANNOUNCEMENTS / NEWS TICKER ---
function renderAnnouncementsTicker() {
    const host = document.getElementById('announcementsTicker');
    if (!host) return;
    const raw = Array.isArray(portalData?.announcements) ? portalData.announcements : [];
    const items = raw.map(a => typeof a === 'string' ? { text: a.trim() } : a).filter(a => a && typeof a.text === 'string' && a.text.trim());
    if (!items.length || portalStorage.get('susa_ticker_dismissed', true) === '1') {
        host.hidden = true;
        return;
    }
    host.hidden = false;
    const track = host.querySelector('.ticker-track');
    if (track) {
        track.innerHTML = items.map(a => {
            const safeUrl = a.url ? sanitizeUrl(a.url) : '';
            const content = escapeHtml(a.text);
            return safeUrl ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="ticker-item">${content}</a>` : `<span class="ticker-item">${content}</span>`;
        }).join('<span class="ticker-sep" aria-hidden="true">•</span>');
    }
}

function dismissAnnouncementsTicker() {
    portalStorage.set('susa_ticker_dismissed', '1', true);
    const host = document.getElementById('announcementsTicker');
    if (host) host.hidden = true;
}

// --- EVENTS & INITIATIVES ---
function getFilteredEvents(range = 'all', data = portalData, nowDate = new Date()) {
    const raw = Array.isArray(data?.events) ? data.events : [];
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Damascus' }).format(nowDate);
    const todayMs = Date.parse(`${todayStr}T00:00:00Z`);
    const weekEndMs = todayMs + 7 * 86400000;
    return raw.filter(ev => ev && typeof ev.title === 'string' && ev.title.trim()).filter(ev => {
        if (range === 'all') return true;
        if (!ev.date || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return range === 'later';
        const ms = Date.parse(`${ev.date}T00:00:00Z`);
        if (range === 'upcoming') return ms >= todayMs;
        if (range === 'today') return ms === todayMs;
        if (range === 'week') return ms >= todayMs && ms <= weekEndMs;
        if (range === 'later') return ms > weekEndMs;
        return true;
    }).sort((a, b) => String(a.date || '9999-99-99').localeCompare(String(b.date || '9999-99-99')));
}

function renderEventsList(range = activeEventRange) {
    activeEventRange = range;
    document.querySelectorAll('[data-event-range]').forEach(btn => {
        const active = btn.dataset.eventRange === range;
        btn.setAttribute('aria-pressed', String(active));
        btn.classList.toggle('chip-active', active);
    });
    const list = document.getElementById('eventsList');
    if (!list) return;
    const events = getFilteredEvents(range);
    if (!events.length) {
        list.innerHTML = `<div class="events-empty"><p>لا توجد فعاليات أو مبادرات مسجّلة في هذه الفترة حالياً.</p><p class="detail-muted">هل لديك فعالية طلابية أو مبادرة؟ أرسل تفاصيلها للفريق التطوعي ليُدرجها في الدليل.</p><button type="button" class="btn-accent" onclick="closeModal('eventsModal'); openEventSuggestion();">أرسل فعالية أو مبادرة</button></div>`;
        return;
    }
    list.innerHTML = events.map(ev => {
        const esc = escapeHtml;
        const mapUrl = ev.map_url ? sanitizeUrl(ev.map_url) : '';
        const link = ev.link ? sanitizeUrl(ev.link) : '';
        return `
            <article class="event-card">
                <div class="event-card-head">
                    <h3>${esc(ev.title)}</h3>
                    ${ev.date ? `<span class="detail-chip" dir="ltr">${esc(ev.date)}</span>` : ''}
                </div>
                ${ev.time ? `<p>🕒 ${esc(ev.time)}</p>` : ''}
                ${ev.venue ? `<p>📍 ${esc(ev.venue)}</p>` : ''}
                ${ev.organizer ? `<p>👥 ${esc(ev.organizer)}</p>` : ''}
                ${ev.note ? `<p class="detail-muted">${esc(ev.note)}</p>` : ''}
                <div class="event-card-actions">
                    ${mapUrl ? `<a href="${esc(mapUrl)}" target="_blank" rel="noopener noreferrer" class="btn-secondary">الاتجاهات ↗</a>` : ''}
                    ${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer" class="btn-primary">التفاصيل والتسجيل ↗</a>` : ''}
                </div>
            </article>
        `;
    }).join('');
}

function openEventsModal(range = 'all') {
    renderEventsList(range);
    if (typeof openModal === 'function') openModal('eventsModal');
}

function openEventSuggestion() {
    const cat = document.getElementById('sugCategory');
    if (cat) {
        cat.value = 'أخرى';
        if (typeof toggleSugCity === 'function') toggleSugCity();
    }
    const notes = document.getElementById('sugNotes');
    if (notes && !notes.value) notes.value = '[فعالية / مبادرة طلابية] ';
    if (typeof openModal === 'function') openModal('suggestModal');
}

// --- UNIFIED CONTRIBUTE & MORE MODALS ---
function openContributeModal() {
    if (typeof openModal === 'function') openModal('contributeModal');
}

function openMoreModal() {
    syncThemeModeButtons();
    updateFontScaleUI();
    if (typeof openModal === 'function') openModal('moreModal');
}

function startReportSearchFlow() {
    if (typeof closeModal === 'function') closeModal('contributeModal');
    const search = document.getElementById('searchInput');
    if (search) {
        search.scrollIntoView({ behavior: 'smooth', block: 'center' });
        search.focus();
    }
    if (typeof showToast === 'function') showToast('ابحث عن المكان ثم اضغط «بلّغ عن خطأ» داخل بطاقته.');
}

// --- INTERACTIVE MAP VIEW (Leaflet lazy-loaded + offline fallback) ---
function loadLeafletAssets() {
    if (window.L) return Promise.resolve(window.L);
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        css.crossOrigin = '';
        document.head.append(css);

        const script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.crossOrigin = '';
        script.onload = () => resolve(window.L);
        script.onerror = () => {
            leafletPromise = null;
            reject(new Error('Leaflet failed to load'));
        };
        document.head.append(script);
    });
    return leafletPromise;
}

function getMappedEntries() {
    return getAllIndexedEntries().map(entry => {
        const coords = extractItemCoords(entry.item);
        return coords ? { ...entry, coords } : null;
    }).filter(Boolean);
}

function renderMapCategoryChips(mapped) {
    const host = document.getElementById('mapCategoryChips');
    if (!host) return;
    const counts = new Map();
    mapped.forEach(e => counts.set(e.category, (counts.get(e.category) || 0) + 1));
    host.replaceChildren();
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `filter-chip${portalMapCategories.size === 0 ? ' chip-active' : ''}`;
    allBtn.textContent = `الكل (${mapped.length})`;
    allBtn.onclick = () => {
        portalMapCategories.clear();
        refreshMapView();
    };
    host.append(allBtn);

    [...counts.entries()].sort((a, b) => b[1] - a[1]).forEach(([cat, count]) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `filter-chip${portalMapCategories.has(cat) ? ' chip-active' : ''}`;
        btn.textContent = `${getCategoryLabel(cat)} (${count})`;
        btn.onclick = () => {
            if (portalMapCategories.has(cat)) portalMapCategories.delete(cat);
            else portalMapCategories.add(cat);
            refreshMapView();
        };
        host.append(btn);
    });
}

function renderMapFallbackList(filtered) {
    const list = document.getElementById('mapFallbackList');
    if (!list) return;
    if (!filtered.length) {
        list.innerHTML = '<p class="detail-muted">لا توجد أماكن بإحداثيات مطابقة للتصفية الحالية.</p>';
        return;
    }
    list.innerHTML = filtered.map(({ item, categoryLabel, coords }) => {
        const esc = escapeHtml;
        const gmap = `https://www.google.com/maps?q=${coords.lat},${coords.lng}`;
        const dist = userGpsLocation ? formatDistanceAr(haversineKm(userGpsLocation.lat, userGpsLocation.lng, coords.lat, coords.lng)) : '';
        return `
            <div class="map-fallback-row">
                <div>
                    <strong>${esc(item.name)}</strong>
                    <div class="detail-muted">${esc(categoryLabel)}${item.address ? ` · ${esc(item.address)}` : ''}${dist ? ` · ${dist}` : ''}</div>
                </div>
                <div class="map-fallback-actions">
                    <a href="${gmap}" target="_blank" rel="noopener noreferrer" class="btn-primary">الاتجاهات ↗</a>
                    <button type="button" class="btn-secondary" data-map-detail="${esc(item.name)}" data-map-contact="${esc(item.phone || item.link || '')}">التفاصيل</button>
                </div>
            </div>
        `;
    }).join('');
    list.querySelectorAll('[data-map-detail]').forEach(btn => {
        btn.addEventListener('click', () => {
            const entry = findEntryByNameAndContact(btn.dataset.mapDetail, btn.dataset.mapContact);
            if (entry) {
                closeModal('mapModal');
                openPlaceDetail(entry.item, entry.categoryLabel);
            }
        });
    });
}

function setMapTileMode(mode) {
    portalMapMode = mode === 'satellite' ? 'satellite' : 'street';
    document.querySelectorAll('[data-map-layer]').forEach(btn => {
        const active = btn.dataset.mapLayer === portalMapMode;
        btn.classList.toggle('chip-active', active);
        btn.setAttribute('aria-pressed', String(active));
    });
    if (!portalMap || !window.L) return;
    if (portalMapTileLayer) portalMap.removeLayer(portalMapTileLayer);
    const url = portalMapMode === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
    const attribution = portalMapMode === 'satellite' ? '© Esri' : '© OpenStreetMap';
    portalMapTileLayer = window.L.tileLayer(url, { maxZoom: 19, attribution }).addTo(portalMap);
}

function refreshMapView() {
    const mapped = getMappedEntries();
    renderMapCategoryChips(mapped);
    const filtered = portalMapCategories.size ? mapped.filter(e => portalMapCategories.has(e.category)) : mapped;
    renderMapFallbackList(filtered);
    const countLabel = document.getElementById('mapCountStatus');
    if (countLabel) countLabel.textContent = `${filtered.length} موقع بإحداثيات على الخريطة (من أصل ${getAllIndexedEntries().length} جهة)`;
    if (!portalMap || !window.L) return;

    if (portalMapMarkersLayer) portalMapMarkersLayer.clearLayers();
    else portalMapMarkersLayer = window.L.layerGroup().addTo(portalMap);

    const bounds = [];
    filtered.forEach(entry => {
        const { item, category, categoryLabel, coords } = entry;
        const color = CATEGORY_META[category]?.color || '#0f766e';
        const marker = window.L.circleMarker([coords.lat, coords.lng], {
            radius: 9, fillColor: color, color: '#ffffff', weight: 2, opacity: 1, fillOpacity: 0.92
        });
        const popup = document.createElement('div');
        popup.className = 'map-popup';
        const title = document.createElement('strong');
        title.textContent = item.name;
        const meta = document.createElement('div');
        meta.className = 'map-popup-meta';
        meta.textContent = `${categoryLabel}${item.address ? ` — ${item.address}` : ''}`;
        const actions = document.createElement('div');
        actions.className = 'map-popup-actions';
        const gmap = document.createElement('a');
        gmap.href = `https://www.google.com/maps?q=${coords.lat},${coords.lng}`;
        gmap.target = '_blank';
        gmap.rel = 'noopener noreferrer';
        gmap.textContent = 'الاتجاهات ↗';
        const detailsBtn = document.createElement('button');
        detailsBtn.type = 'button';
        detailsBtn.textContent = 'التفاصيل';
        detailsBtn.onclick = () => {
            closeModal('mapModal');
            openPlaceDetail(item, categoryLabel);
        };
        actions.append(gmap, detailsBtn);
        if (item.phone) {
            const firstPhone = normalizeContactInput(item.phone).phones[0];
            if (firstPhone) {
                const call = document.createElement('a');
                call.href = `tel:${firstPhone}`;
                call.textContent = 'اتصال';
                actions.append(call);
            }
        }
        popup.append(title, meta, actions);
        marker.bindPopup(popup);
        marker.addTo(portalMapMarkersLayer);
        bounds.push([coords.lat, coords.lng]);
    });

    if (userGpsLocation) {
        if (portalMapUserMarker) portalMap.removeLayer(portalMapUserMarker);
        portalMapUserMarker = window.L.circleMarker([userGpsLocation.lat, userGpsLocation.lng], {
            radius: 8, fillColor: '#2563eb', color: '#ffffff', weight: 3, fillOpacity: 1
        }).bindPopup('موقعك الحالي').addTo(portalMap);
        bounds.push([userGpsLocation.lat, userGpsLocation.lng]);
    }
    if (bounds.length) portalMap.fitBounds(bounds, { padding: [28, 28], maxZoom: 16 });
}

function categoriesForListId(listId) {
    if (!listId || !listId.startsWith('list-')) return [];
    const key = listId.replace(/^list-/, '');
    if (key.startsWith('city-')) return [];
    if (key === 'restaurants') return ['restaurants', 'sweets'];
    return [key];
}

async function openMapModal(initialCategoryKey = '') {
    portalMapCategories.clear();
    categoriesForListId(initialCategoryKey).forEach(k => portalMapCategories.add(k));
    if (typeof openModal === 'function') openModal('mapModal');
    const canvas = document.getElementById('portalMapCanvas');
    const status = document.getElementById('mapOfflineNotice');
    refreshMapView();

    try {
        const L = await loadLeafletAssets();
        if (status) status.hidden = true;
        if (canvas) canvas.hidden = false;
        if (!portalMap) {
            portalMap = L.map('portalMapCanvas').setView([35.102, 36.162], 14);
            setMapTileMode(portalMapMode);
        }
        setTimeout(() => {
            portalMap.invalidateSize();
            refreshMapView();
        }, 120);
    } catch {
        if (canvas) canvas.hidden = true;
        if (status) status.hidden = false;
    }
}

function locateOnMap() {
    requestUserLocation(loc => {
        refreshMapView();
        if (portalMap) portalMap.setView([loc.lat, loc.lng], 15);
    });
}

// --- POST-RENDER & INIT ---
function onDirectoryRendered() {
    decorateContactCards();
    renderServiceHubChips();
    renderDynamicSubtypeChips();
    renderTodayMetrics();
    renderDiscoveryCarousels();
    renderAnnouncementsTicker();
    syncFilterChipButtons();
}

function onDirectoryFiltered(ctx) {
    const { browsing } = ctx || {};
    const metrics = document.getElementById('todayMetricsStrip');
    const carousels = document.getElementById('discoveryCarousels');
    if (metrics) metrics.hidden = !browsing;
    if (carousels && !browsing) carousels.hidden = true;
    else if (carousels && browsing) renderDiscoveryCarousels();
    if (browsing) applyServiceHubFilter();
    syncFilterChipButtons();
}

document.addEventListener('DOMContentLoaded', () => {
    updateFontScaleUI();
    syncThemeModeButtons();
    initVoiceSearch();
    document.addEventListener('click', e => {
        const menu = document.getElementById('themeModeMenu');
        const btn = document.getElementById('btnThemeToggle');
        if (menu && !menu.hidden && !menu.contains(e.target) && !btn?.contains(e.target)) {
            menu.hidden = true;
            btn?.setAttribute('aria-expanded', 'false');
        }
        const detailBtn = e.target.closest('[data-action="details"]');
        if (detailBtn) {
            const entry = findEntryByNameAndContact(detailBtn.dataset.name, detailBtn.dataset.contact);
            if (entry) openPlaceDetail(entry.item, detailBtn.dataset.categoryLabel || entry.categoryLabel);
        }
    });
    const mapBtn = document.getElementById('btnViewMap');
    if (mapBtn) mapBtn.addEventListener('click', () => openMapModal(typeof selectedCategory === 'string' ? selectedCategory : ''));
});
