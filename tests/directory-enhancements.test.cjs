const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function createContext(extra = {}) {
    const store = new Map();
    const docEl = { dataset: {}, style: {} };
    const ctx = vm.createContext({
        URL,
        Date,
        Math,
        Set,
        Map,
        JSON,
        Number,
        Array,
        Object,
        String,
        Boolean,
        Intl,
        console,
        portalData: { services: {}, transport: [], pharmacies_duty: { schedule: [] } },
        localStorage: {
            getItem: k => store.has(k) ? store.get(k) : null,
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: k => { store.delete(k); }
        },
        sessionStorage: {
            getItem: k => store.has(k) ? store.get(k) : null,
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: k => { store.delete(k); }
        },
        document: {
            documentElement: docEl,
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        },
        window: {
            matchMedia: () => ({ matches: false, addEventListener: () => {} })
        },
        escapeHtml: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
        sanitizeUrl: u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '',
        normalizeArabic: s => String(s || '').trim().toLowerCase(),
        store,
        docEl,
        ...extra
    });
    vm.runInContext(read('shared.js'), ctx);
    vm.runInContext(read('directory-enhancements.js'), ctx);
    return ctx;
}

test('extractItemCoords reads explicit lat/lng and Google Maps URLs safely', () => {
    const ctx = createContext();
    assert.deepEqual(
        { ...ctx.extractItemCoords({ lat: 35.102, lng: 36.162 }) },
        { lat: 35.102, lng: 36.162, source: 'explicit' }
    );
    const bang = ctx.extractItemCoords({
        map_url: 'https://www.google.com/maps/place/Test/@35.1026,36.1623,14z/data=!8m2!3d35.1026635!4d36.1623844'
    });
    assert.equal(bang.lat, 35.1026635);
    assert.equal(bang.lng, 36.1623844);

    const query = ctx.extractItemCoords({
        map_url: 'https://www.google.com/maps?q=35.1000,36.1600'
    });
    assert.equal(query.lat, 35.1);
    assert.equal(query.lng, 36.16);

    assert.equal(ctx.extractItemCoords({ map_url: 'https://maps.app.goo.gl/Uyzc2z7CR7dSCNWD9' }), null);
    assert.equal(ctx.extractItemCoords({ lat: 999, lng: 36 }), null);
});

test('data.json yields real mapped coordinates for interactive map and GPS sorting', () => {
    const data = JSON.parse(read('data.json'));
    const ctx = createContext({ portalData: data });
    const mapped = ctx.getMappedEntries();
    assert.ok(mapped.length >= 25, `expected >= 25 mapped entries, got ${mapped.length}`);

    const user = { lat: 35.1026, lng: 36.1624 };
    const sorted = ctx.sortByDistance(mapped.map(e => e.item).concat([{ name: 'No Coords' }]), user);
    assert.equal(sorted.at(-1).name, 'No Coords');
    const d0 = ctx.haversineKm(user.lat, user.lng, ctx.extractItemCoords(sorted[0]).lat, ctx.extractItemCoords(sorted[0]).lng);
    const d1 = ctx.haversineKm(user.lat, user.lng, ctx.extractItemCoords(sorted[1]).lat, ctx.extractItemCoords(sorted[1]).lng);
    assert.ok(d0 <= d1);
    assert.match(ctx.formatDistanceAr(0.35), /م$/);
    assert.match(ctx.formatDistanceAr(2.4), /كم$/);
});

test('extra filters handle 24h, Friday, closedNow, minRating, hasMap, and weekly duty', () => {
    const ctx = createContext();
    assert.equal(ctx.isAllDayHours({ allday: true }), true);
    assert.equal(ctx.isAllDayHours({ periods: [{ allday: true }] }), true);
    assert.equal(ctx.isAllDayHours({ open: '08:00', close: '20:00' }), false);

    assert.equal(ctx.isOpenOnFriday({ allday: true }), true);
    assert.equal(ctx.isOpenOnFriday({ open: '08:00', close: '20:00', days: [0, 1, 2, 3, 4] }), false);
    assert.equal(ctx.isOpenOnFriday({ open: '08:00', close: '20:00', days: [5] }), true);
    assert.equal(ctx.isOpenOnFriday({ closed: true }), false);

    const dutyNames = ctx.getDutyPharmacyNamesThisWeek({
        pharmacies_duty: {
            schedule: [
                { date: '2027-01-02', pharmacy: 'صيدلية الأمل' },
                { date: '2027-01-25', pharmacy: 'صيدلية بعيدة' }
            ]
        }
    }, new Date('2027-01-02T10:00:00Z'));
    assert.ok(dutyNames.has('صيدلية الأمل'));
    assert.ok(!dutyNames.has('صيدلية بعيدة'));

    ctx.toggleFilterChip('minRating', 4);
    ctx.toggleFilterChip('hasMap');
    assert.equal(ctx.cardPassesExtraFilters({ dataset: { hours: 'null', ratingAvg: '4.5', hasMap: '1' } }, dutyNames), true);
    assert.equal(ctx.cardPassesExtraFilters({ dataset: { hours: 'null', ratingAvg: '3.2', hasMap: '1' } }, dutyNames), false);
    assert.equal(ctx.cardPassesExtraFilters({ dataset: { hours: 'null', ratingAvg: '4.8', hasMap: '0' } }, dutyNames), false);
});

test('events filtering buckets today, this week, and later accurately', () => {
    const ctx = createContext();
    const data = {
        events: [
            { title: 'Today Event', date: '2027-01-02' },
            { title: 'Week Event', date: '2027-01-06' },
            { title: 'Later Event', date: '2027-02-15' },
            { title: 'Past Event', date: '2026-12-20' }
        ]
    };
    const now = new Date('2027-01-02T10:00:00Z');
    assert.deepEqual(ctx.getFilteredEvents('today', data, now).map(e => e.title), ['Today Event']);
    assert.deepEqual(ctx.getFilteredEvents('week', data, now).map(e => e.title), ['Today Event', 'Week Event']);
    assert.deepEqual(ctx.getFilteredEvents('later', data, now).map(e => e.title), ['Later Event']);
    assert.deepEqual(ctx.getFilteredEvents('upcoming', data, now).map(e => e.title), ['Today Event', 'Week Event', 'Later Event']);
});

test('3-way theme mode and font-size accessibility persist cleanly', () => {
    const ctx = createContext();
    ctx.setPortalThemeMode('dark');
    assert.equal(ctx.docEl.dataset.theme, 'dark');
    assert.equal(ctx.getPortalThemeMode(), 'dark');
    ctx.setPortalThemeMode('auto');
    assert.equal(ctx.getPortalThemeMode(), 'auto');
    assert.equal(ctx.store.has('susa_theme'), false);

    ctx.setFontScale('xl', false);
    assert.equal(ctx.docEl.dataset.fontScale, 'xl');
    assert.equal(ctx.getFontScale(), 'xl');
    ctx.cycleFontScale();
    assert.equal(ctx.getFontScale(), 'normal');
    assert.equal(ctx.docEl.dataset.fontScale, undefined);
});

test('new UI hooks, about/legal page, and enhancements module are wired and offline-cached', () => {
    const index = read('index.html');
    const about = read('about.html');
    const sw = read('sw.js');
    for (const id of ['placeDetailModal', 'mapModal', 'eventsModal', 'contributeModal', 'moreModal', 'lightboxModal', 'bottomNav', 'todayMetricsStrip', 'discoveryCarousels', 'announcementsTicker', 'extraFiltersBar', 'serviceHubFilter', 'btnFontScale', 'btnVoiceSearch', 'themeModeMenu']) {
        assert.ok(index.includes(`id="${id}"`), `missing #${id} in index.html`);
    }
    assert.ok(index.includes('directory-enhancements.js?v=85'));
    assert.ok(index.includes('href="about.html#privacy"'));
    assert.ok(about.includes('id="about"') && about.includes('id="contact"') && about.includes('id="terms"') && about.includes('id="privacy"'));
    assert.ok(sw.includes("'about.html'") && sw.includes("'directory-enhancements.js'"));
});

test('today metrics handles university clinic entries shape and food map filter combines sweets', () => {
    let html = '';
    const data = JSON.parse(read('data.json'));
    const ctx = createContext({
        portalData: data,
        getTodayDutyPharmacy: () => ({ pharmacy: 'صيدلية سمار أحمد' }),
        getTodayUniversityClinics: () => ({ closed: false, dayKey: 'saturday', entries: [{ clinic: 'قلبية' }, { clinic: 'أطفال' }] }),
        document: {
            documentElement: { dataset: {}, style: {} },
            getElementById: id => id === 'todayMetricsStrip' ? { set innerHTML(v) { html = v; } } : null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener: () => {}
        }
    });
    ctx.renderTodayMetrics();
    assert.ok(html.includes('صيدلية سمار أحمد'));
    assert.ok(html.includes('>72<'), 'expected 72 mapped places in metrics strip (map URLs + Plus Codes + explicit)');
    assert.ok(html.includes('>2<'), 'expected 2 university clinics in metrics strip');
    assert.deepEqual([...ctx.categoriesForListId('list-restaurants')], ['restaurants', 'sweets']);
    assert.deepEqual([...ctx.categoriesForListId('list-supermarkets')], ['supermarkets']);
});

test('Plus Code decoder accurately resolves Al-Qadmus short codes offline', () => {
    const data = JSON.parse(read('data.json'));
    const ctx = createContext({ portalData: data });
    // Stop and Shop / Al-Marai / Al-Wissam reference check: 4526+87V matches ~35.1008676, 36.1606573
    const decoded = ctx.decodePlusCode('4526+87V, Al Qadmus, Syria');
    assert.ok(decoded && decoded.source === 'plus_code');
    assert.ok(ctx.haversineKm(decoded.lat, decoded.lng, 35.1008676, 36.1606573) * 1000 < 30);
    // All 72 mapped entries resolve cleanly
    assert.equal(ctx.getMappedEntries().length, 72);
    // Verify 6 new custom categories exist
    for (const key of ['custom_medical_supplies', 'custom_study_zones', 'custom_gas_fuel', 'custom_paperwork', 'custom_electronics', 'custom_laundry']) {
        assert.ok(data.custom_categories[key], `missing custom category ${key}`);
        assert.ok(Array.isArray(data.services[key]) && data.services[key].length >= 1, `empty custom category ${key}`);
    }
    const pf = read('portal-features.js');
    for (const key of ['gaming', 'custom_medical_supplies', 'custom_study_zones', 'custom_gas_fuel', 'custom_paperwork', 'custom_electronics', 'custom_laundry']) {
        assert.ok(pf.includes(`${key}: '<svg`), `missing icon for ${key}`);
    }
    const index = read('index.html');
    assert.ok(!index.includes('value="رقم الهاتف" checked'), 'reportModal must not pre-check a default field');
    assert.ok(index.includes('input.checked = false'), 'openReportModal must leave checkboxes unchecked');
    const css = read('style.css');
    assert.match(css, /\.review-dialog\s*\{[^}]*margin\s*:\s*auto/);
});
