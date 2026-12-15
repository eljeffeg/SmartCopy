// MyHeritage "profile-" parser on a non-English (Hebrew, myheritage.co.il)
// page. Fact labels, relationship text and dates are localized, so the
// parser must read the language-agnostic React props (GEDCOM fact type,
// structured_date, card relationship type) that annotateMyHeritageLinks.js
// copies onto the DOM. Fixture = live #profile-page-root (trimmed, perm_id
// stripped; names, ids and photos replaced with placeholders) + the live
// React props; fake __reactFiber$ objects re-attach those props in the same
// shape so the real annotation script and the real parser run end to end.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
function loadFixture(name) { return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')); }
const FIXTURE = loadFixture('mh_profile_he_real.json');
const FIXTURE_DE = loadFixture('mh_profile_de_real.json');
FIXTURE_DE.lang = 'DE';
const { JSDOM } = require('jsdom');

let pass = 0, fail = 0;
function assertEqual(actual, expected, label) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) { pass++; console.log('PASS:', label); }
    else { fail++; console.log('FAIL:', label, '- expected', JSON.stringify(expected), 'got', JSON.stringify(actual)); }
}
function assertTrue(cond, label) {
    if (cond) { pass++; console.log('PASS:', label); }
    else { fail++; console.log('FAIL:', label); }
}
function check(label, fn) {
    try { fn(); } catch (e) { fail++; console.log('FAIL:', label, '- threw', e && e.message); }
}

const FOCUS_URL = 'https://www.myheritage.co.il/profile-TESTSITEAAAAAAAAAAAAAAAAAAAAAAA-1000005/person';
function individualNumber(id) { return id.substring(id.lastIndexOf('-') + 1); }

// Live MyHeritage page: the real HTML with React fibers attached the way
// the live page has them, then the real annotation script run in it.
function annotatedPageHtml(opts, fixture) {
    opts = opts || {};
    const fx = fixture || FIXTURE;
    const dom = new JSDOM('<!DOCTYPE html><html lang="' + (fx.lang || 'HE') + '"><body>' + fx.html + '</body></html>', { runScripts: 'outside-only' });
    const doc = dom.window.document;
    const factEls = doc.querySelectorAll('.profile_page_section.facts .fact');
    const cardEls = doc.querySelectorAll('.profile_page_section.immediate_family .family_relative');
    if (opts.attachFibers !== false) {
        factEls.forEach(function (el, i) {
            el['__reactFiber$fixture'] = { memoizedProps: { className: 'fact' }, return: { memoizedProps: { fact: fx.facts[i] } } };
        });
        cardEls.forEach(function (el, i) {
            const c = fx.cards[i];
            el['__reactFiber$fixture'] = { memoizedProps: { className: el.className }, return: { memoizedProps: { individual: c.individual, type: c.type, familyType: c.familyType } } };
        });
        dom.window.eval(fs.readFileSync(path.join(ROOT, 'annotateMyHeritageLinks.js'), 'utf8'));
    }
    if (opts.removeFocusDeathFact) {
        Array.from(doc.querySelectorAll('.profile_page_section.facts .fact')).forEach(function (el, i) {
            const f = fx.facts[i];
            if (f.type === 'DEAT' && !f.is_fact_of_relative) {
                el.remove();
            }
        });
        doc.querySelectorAll('.profile_page_header .events .death').forEach(function (el) { el.remove(); });
    }
    return { dom: dom, html: doc.documentElement.outerHTML };
}

function newPopupWindow() {
    const popupHtml = fs.readFileSync(path.join(ROOT, 'popup.html'), 'utf8');
    const dom = new JSDOM(popupHtml, { runScripts: 'outside-only', url: 'https://example.com/popup.html' });
    const window = dom.window;
    window.chrome = {
        runtime: {
            sendMessage: function () {},
            onMessage: { addListener: function () {} },
            onInstalled: { addListener: function () {} },
            onStartup: { addListener: function () {} },
            getURL: function (p) { return p; }
        },
        storage: { local: { get: function (k, cb) { if (cb) cb({}); }, set: function (o, cb) { if (cb) cb(); } } },
        tabs: {
            query: function (q, cb) { if (cb) cb([]); },
            get: function (id, cb) { if (cb) cb(undefined); },
            onActivated: { addListener: function () {} },
            onUpdated: { addListener: function () {} }
        },
        action: { setIcon: function () {}, setBadgeText: function () {} }
    };
    function loadScript(p) { window.eval(fs.readFileSync(path.join(ROOT, p), 'utf8')); }
    loadScript('jquery.js');
    loadScript('locale_fallback_en.js');
    loadScript('shared.js');
    loadScript('popup.js');
    loadScript('parse-location.js');
    loadScript('parse-names.js');
    loadScript('moment.js');
    loadScript('buildform.js');
    loadScript('collections/myheritagenew.js');

    window.loadGeniData = function () {};
    window.updateGeo = function () {};
    // No network: every relative resolves immediately from what the focus
    // page itself provided (the same path a failed fetch/tab attempt takes).
    window.getMyHeritageNewFamily = function (famid, url, subdata) {
        window.familystatus.push(famid);
        window.finishMHFamilyMember(famid, '', subdata);
    };
    window.alldata = { family: {} };
    window.familystatus = [];
    window.databyid = {};
    window.parentlist = [];
    window.myhspouse = [];
    window.unionurls = {};
    window.focusgender = 'unknown';
    window.smscorefactors = '';
    window.focusURLid = window.extractMHProfileId(FOCUS_URL);
    return window;
}

function parse(pageHtml) {
    const window = newPopupWindow();
    window.parseMyHeritageNew(pageHtml, true, '');
    return { window: window, profile: window.alldata.profile, family: window.alldata.family };
}

function firstDate(data) {
    if (!data) return undefined;
    for (let i = 0; i < data.length; i++) if (data[i].date) return data[i].date;
    return undefined;
}
function firstLocation(data) {
    if (!data) return undefined;
    for (let i = 0; i < data.length; i++) if (data[i].location) return data[i].location;
    return undefined;
}
function names(list) { return (list || []).map(function (p) { return p.name; }); }

// ---------- 1. Annotation script copies React props onto the DOM ----------
check('annotation', function () {
    const page = annotatedPageHtml();
    const doc = page.dom.window.document;
    const factEls = Array.from(doc.querySelectorAll('.profile_page_section.facts .fact'));
    const stamped = factEls.map(function (el) { return el.getAttribute('data-smartcopy-fact'); });
    assertTrue(stamped.every(function (s) { return typeof s === 'string' && s.length > 0; }), 'Every fact gets a data-smartcopy-fact attribute');

    const parsedFacts = stamped.map(function (s) { try { return JSON.parse(s); } catch (e) { return null; } });
    assertEqual(parsedFacts.map(function (f) { return f && f.type; }), ['BIRT', 'MARR', 'BIRT', 'BIRT', 'BIRT', 'BIRT', 'DEAT', 'DEAT'], 'Fact attribute carries the GEDCOM type of each fact, in page order');
    assertEqual(parsedFacts[6] && parsedFacts[6].date, FIXTURE.facts[6].date.structured_date, 'Fact attribute carries structured_date unchanged');
    assertEqual(parsedFacts[2] && parsedFacts[2].place, 'Austria', 'Fact attribute carries formatted_place');
    assertEqual(parsedFacts[2] && parsedFacts[2].is_fact_of_relative, true, 'Fact attribute carries is_fact_of_relative');
    assertEqual(parsedFacts[2] && parsedFacts[2].relative && parsedFacts[2].relative.id, FIXTURE.facts[2].relative.id, 'Fact attribute carries the relative id');
    assertEqual(parsedFacts[1] && parsedFacts[1].spouse && parsedFacts[1].spouse.id, FIXTURE.facts[1].spouse.id, 'Marriage fact attribute carries the spouse id');

    const cardEls = Array.from(doc.querySelectorAll('.profile_page_section.immediate_family .family_relative'));
    const persons = cardEls.map(function (el) { try { return JSON.parse(el.getAttribute('data-smartcopy-person')); } catch (e) { return null; } });
    assertEqual(persons.map(function (p) { return p && p.type; }), FIXTURE.cards.map(function (c) { return c.type; }), 'Every family card gets data-smartcopy-person with its relationship type');
    assertEqual(persons.map(function (p) { return p && p.gender; }), FIXTURE.cards.map(function (c) { return c.individual.gender; }), 'Card attribute carries gender');
    assertEqual(persons.map(function (p) { return p && p.id; }), FIXTURE.cards.map(function (c) { return c.individual.id; }), 'Card attribute carries the individual id');
    assertEqual(cardEls.map(function (el) { return el.getAttribute('data-smartcopy-profile-link'); }), FIXTURE.cards.map(function (c) { return c.individual.link_in_profile_page; }), 'Existing data-smartcopy-profile-link is still stamped on every card');
});

// ---------- 2. Parser reads the annotated Hebrew page ----------
check('parser on annotated Hebrew page', function () {
    const r = parse(annotatedPageHtml().html);
    const cleanDate = r.window.cleanDate;
    const p = r.profile;
    assertEqual(p.name, 'רחל כהן', 'Focus name kept in Hebrew');
    assertEqual(p.gender, 'female', 'Focus gender');
    assertEqual(firstDate(p.birth), cleanDate('1882'), 'Focus birth from BIRT fact');
    assertEqual(firstDate(p.death), cleanDate('Circa 1942'), 'Focus death from DEAT fact, circa qualifier from structured_date');

    const f = r.family;
    function byNumber(list) { return (list || []).map(function (m) { return m.itemId; }); }
    assertEqual(names(f.father), ['אברהם יצחק כהן'], 'Father from parent card + gender M');
    assertEqual(names(f.mother), ['לאה לוי'], 'Mother from parent card + gender F');
    assertEqual(names(f.brother), ['משה כהן'], 'Brother from sibling card + gender M');
    assertEqual(names(f.sister).sort(), ['חנה כהן', 'מרים כהן'].sort(), 'Both sisters from sibling cards + gender F');
    assertEqual(names(f.husband), ['דוד גולן'], 'Husband from spouse card + gender M');
    assertEqual(names(f.daughter), ['אסתר Golan'], 'Daughter from child card + gender F');
    assertEqual(names(f.son), ['יוסף גולן', 'יעקב בנימין גולן', 'שמואל גולן'], 'All three sons from child cards + gender M');
    assertEqual(byNumber(f.father), [individualNumber(FIXTURE.cards[0].individual.id)], 'Relative itemId comes from the card link');

    const daughter = (f.daughter || [])[0] || {};
    assertEqual(firstDate(daughter.birth), cleanDate('Sep 22 1900'), "Daughter's birth date from the BIRT fact whose relative id matches her card");
    assertEqual(firstLocation(daughter.birth), 'Austria', "Daughter's birth place from the same fact");
    const son1918 = (f.son || []).filter(function (s) { return s.name === 'שמואל גולן'; })[0] || {};
    assertEqual(firstDate(son1918.birth), cleanDate('Dec 25 1918'), "Son's full birth date (not just the card's 1918 year)");
    assertEqual(firstDate(son1918.death), cleanDate('1990'), "Son's death year from his card lifespan, read by position");

    const brother = (f.brother || [])[0] || {};
    assertEqual(firstDate(brother.birth), cleanDate('1879'), 'Sibling birth year from "1879 - נפטר" lifespan');
    assertTrue(brother.name === 'משה כהן' && !brother.death, 'Sibling with a word instead of a death year gets no death date');
});

// ---------- 3. Safety: a relative's death never becomes the focus death ----------
check('relative DEAT does not leak into focus', function () {
    const r = parse(annotatedPageHtml({ removeFocusDeathFact: true }).html);
    assertEqual(names(r.family.husband), ['דוד גולן'], 'Husband still parsed with the focus DEAT fact removed');
    assertTrue(!r.profile.death, "With the focus's own DEAT fact removed, the husband's DEAT fact does not become her death");
    assertEqual(firstDate(r.profile.birth), r.window.cleanDate('1882'), "Children's BIRT facts never become the focus birth");
});

// ---------- 4. Fallback: no React data available ----------
check('fallback without annotations', function () {
    const r = parse(annotatedPageHtml({ attachFibers: false }).html);
    assertEqual(r.profile.name, 'רחל כהן', 'Fallback: name still read');
    assertEqual(r.profile.gender, 'female', 'Fallback: gender still read from the photo class');
    assertEqual(firstDate(r.profile.birth), r.window.cleanDate('1882'), 'Fallback: birth from the header .birth.event');
    assertTrue(/1942/.test(firstDate(r.profile.death) || ''), 'Fallback: death year from the header .death.event');
});

// ---------- 5. Same profile in German: same structure, same dates ----------
check('German page matches Hebrew page', function () {
    const he = parse(annotatedPageHtml({}, FIXTURE).html);
    const de = parse(annotatedPageHtml({}, FIXTURE_DE).html);
    const rels = ['father', 'mother', 'brother', 'sister', 'husband', 'daughter', 'son'];
    function shape(r) {
        return rels.map(function (k) {
            return (r.family[k] || []).map(function (m) { return [k, m.itemId, firstDate(m.birth) || null, firstDate(m.death) || null]; });
        });
    }
    assertTrue(rels.every(function (k) { return (he.family[k] || []).length > 0; }), 'Hebrew page yields every relationship type');
    assertEqual(shape(de), shape(he), 'German page yields the same relatives, ids and dates as the Hebrew page');
    assertEqual(firstDate(de.profile.birth), firstDate(he.profile.birth), 'German focus birth equals Hebrew');
    assertEqual(firstDate(de.profile.death), firstDate(he.profile.death), 'German focus death equals Hebrew');
    assertEqual(names(de.family.father), ['Abraham Isaac Cohen'], 'German page keeps the name MyHeritage shows in German');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
