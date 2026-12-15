// #393 and the .co.il report: MyHeritage "profile-" pages used to be forced
// to English (a lang= param rewritten to lang=en, any country domain
// rewritten to myheritage.com, both with reload=true) because the parser
// matched English labels. That lost every name stored only in another
// language ("Unknown"/"Unbekannt") and made popup.js fetch an empty,
// client-rendered shell instead of reading the live tab. The parser is now
// language-agnostic (see test_mh_language_agnostic.js), so prepareUrl must
// leave the URL alone and never force a reload. Extracts the real
// prepareUrl() body from myheritagenew.js.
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

(function () {
    const r = runPrepareUrl('https://www.myheritage.co.il/profile-TESTSITEAAAAAAAAAAAAAAAAAAAAAAA-1000005/person?perm_id=x');
    assertEqual(r.url, 'https://www.myheritage.co.il/profile-TESTSITEAAAAAAAAAAAAAAAAAAAAAAA-1000005/person?perm_id=x', 'Hebrew .co.il profile URL is left unchanged');
    assertEqual(r.reload, false, 'Hebrew .co.il profile URL does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.de/profile-ABC-1/slug');
    assertEqual(r.url, 'https://www.myheritage.de/profile-ABC-1/slug', 'German .de profile URL is left unchanged');
    assertEqual(r.reload, false, 'German .de profile URL does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.com.br/profile-ABC-1/slug');
    assertEqual(r.url, 'https://www.myheritage.com.br/profile-ABC-1/slug', 'Brazilian .com.br profile URL is left unchanged');
    assertEqual(r.reload, false, 'Brazilian .com.br profile URL does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=RU');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=RU', 'lang=RU param is left unchanged');
    assertEqual(r.reload, false, 'lang=RU param does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=FR&foo=bar');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=FR&foo=bar', 'lang= followed by another param is left unchanged');
    assertEqual(r.reload, false, 'lang= followed by another param does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug?lang=en');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug?lang=en', 'lang=en param is left unchanged');
    assertEqual(r.reload, false, 'lang=en param does not force a background reload');
})();

(function () {
    const r = runPrepareUrl('https://www.myheritage.com/profile-ABC-1/slug');
    assertEqual(r.url, 'https://www.myheritage.com/profile-ABC-1/slug', 'plain .com URL is left unchanged');
    assertEqual(r.reload, false, 'plain .com URL does not force a background reload');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
