// Verifies #393 (live-reported, GuyKh): a MyHeritage "profile-" page with a
// non-English lang= query param (e.g. ?lang=RU) showed only the focus
// person, with every family member and the death date missing entirely.
//
// Root cause: myheritagenew.js matches the Facts section's own labels
// against hardcoded English strings (factLabel === "marriage to:",
// "birth of son:", "birth of daughter:", factLabel.startsWith("death"),
// etc.) to find spouse/child links and birth/death/burial dates. A
// non-English UI renders those same facts under different label text, so
// none of these comparisons ever match - silently losing the data, not
// throwing or warning.
//
// Fixed the same way Geneanet's own lang= parameter already was
// (collections/geneanet.js): prepareUrl() rewrites a non-English lang=
// value to lang=en before the page ever loads, forcing the English label
// text these comparisons depend on. Extracts the real prepareUrl()
// verbatim from the registerCollection({...}) object literal - same
// brace-counting technique as test_335_ancestry_reload_only_when_url_changes.js,
// applied to this file's own method instead.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'collections/myheritagenew.js'), 'utf8');

function extractFunction(srcText, name) {
    const marker = 'function ' + name + '(';
    const start = srcText.indexOf(marker);
    if (start === -1) throw new Error('not found: ' + name);
    let depth = 0, i = srcText.indexOf('{', start);
    for (; i < srcText.length; i++) {
        if (srcText[i] === '{') depth++;
        else if (srcText[i] === '}') { depth--; if (depth === 0) break; }
    }
    return srcText.slice(start, i + 1);
}

function extractPrepareUrlBody() {
    const marker = '"prepareUrl": function(url) {';
    const start = src.indexOf(marker);
    if (start === -1) throw new Error('prepareUrl marker not found - has myheritagenew.js changed shape?');
    const braceStart = src.indexOf('{', start);
    let depth = 0, i = braceStart;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(braceStart + 1, i);
}

function exists(v) { return typeof v !== 'undefined' && v !== null; }
if (!String.prototype.contains) {
    String.prototype.contains = function () { return String.prototype.indexOf.apply(this, arguments) !== -1; };
}
const popupSrc = fs.readFileSync(path.join(ROOT, 'popup.js'), 'utf8');
const startsWithMH = new Function('return ' + extractFunction(popupSrc, 'startsWithMH'))();
const startsWithHTTP = new Function('return ' + extractFunction(fs.readFileSync(path.join(ROOT, 'shared.js'), 'utf8'), 'startsWithHTTP'))();

function runPrepareUrl(url) {
    var collectionLike = { reload: false };
    var fn = new Function('url', 'exists', 'startsWithMH', 'startsWithHTTP', `
        ${extractPrepareUrlBody()}
    `);
    var resultUrl = fn.call(collectionLike, url, exists, startsWithMH, startsWithHTTP);
    return { url: resultUrl, reload: collectionLike.reload };
}

let pass = 0, fail = 0;
function assertEqual(actual, expected, label) {
    if (actual === expected) { pass++; console.log('PASS:', label); }
    else { fail++; console.log('FAIL:', label, '- expected', JSON.stringify(expected), 'got', JSON.stringify(actual)); }
}

// --- The live-reported case: a Russian lang= param ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-OYYV64MP6P5HWUZ4DDKGZD5DG4XYQCY-3500612/some-slug?lang=RU');
    assertEqual(r.url, 'https://www.myheritage.com/profile-OYYV64MP6P5HWUZ4DDKGZD5DG4XYQCY-3500612/some-slug?lang=en',
        "A Russian lang=RU param is rewritten to lang=en");
    assertEqual(r.reload, true, "Rewriting the lang param correctly triggers a reload");
})();

// --- Any other non-English language code ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=DE');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=en', "A German lang=DE param is also rewritten to lang=en");
})();

// --- A lang= param combined with another query param ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=FR&foo=bar');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=en&foo=bar',
        "A lang= param followed by another query param is rewritten without disturbing the rest of the query string");
})();

// --- Regression: an already-English URL is left alone, no reload forced ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=en');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=en', "Regression: an already-English lang=en URL is unchanged");
    assertEqual(r.reload, false, "Regression: no reload is forced when nothing actually needed to change");
})();

// --- Regression: a URL with no lang= param at all is left alone ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug', "Regression: a URL with no lang= param at all is unchanged");
    assertEqual(r.reload, false, "Regression: no reload is forced when there's no lang= param to rewrite");
})();

// --- Regression: the existing domain-normalization branch still works ---
(function () {
    const r = runPrepareUrl('https://www.myheritage.de/profile-ABC-1/slug');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug', "Regression: a country-specific domain (myheritage.de) is still normalized to myheritage.com");
    assertEqual(r.reload, true, "Regression: the domain-normalization branch still forces a reload");
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
