// MyHeritage serves the same profile pages on every country domain
// (www.myheritage.co.il, .de, .com.br, ...). The parser is language-agnostic
// and prepareUrl no longer rewrites to myheritage.com, so the extension must
// be allowed on each of those domains: host_permissions for the background
// family fetch and the relative tabs, and SUPPORTED_SITE_HOSTS for the
// toolbar badge. The domain list is MyHeritage's own hreflang set, captured
// live. Extracts the real isSupportedSite() and host lists from background.js.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function assertTrue(cond, label) {
    if (cond) { pass++; console.log('PASS:', label); }
    else { fail++; console.log('FAIL:', label); }
}

const MH_DOMAINS = [
    'myheritage.al', 'myheritage.am', 'myheritage.at', 'myheritage.ba', 'myheritage.cat',
    'myheritage.ch', 'myheritage.cn', 'myheritage.co.il', 'myheritage.co.in', 'myheritage.co.kr',
    'myheritage.com', 'myheritage.com.br', 'myheritage.com.hr', 'myheritage.com.mt', 'myheritage.com.pt',
    'myheritage.com.tr', 'myheritage.com.ua', 'myheritage.cymru', 'myheritage.cz', 'myheritage.de',
    'myheritage.dk', 'myheritage.ee', 'myheritage.es', 'myheritage.eus', 'myheritage.fi',
    'myheritage.fr', 'myheritage.ge', 'myheritage.gr', 'myheritage.hu', 'myheritage.ie',
    'myheritage.is', 'myheritage.it', 'myheritage.jp', 'myheritage.lt', 'myheritage.lu',
    'myheritage.lv', 'myheritage.mk', 'myheritage.nl', 'myheritage.no', 'myheritage.pl',
    'myheritage.ro', 'myheritage.rs', 'myheritage.se', 'myheritage.si', 'myheritage.sk',
    'myheritage.tw'
];

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const hostPermissions = manifest.host_permissions || [];
MH_DOMAINS.forEach(function (domain) {
    assertTrue(hostPermissions.indexOf('*://*.' + domain + '/') !== -1, 'host_permissions covers *.' + domain);
});
assertTrue(hostPermissions.indexOf('*://*.mhcache.com/') !== -1, 'Regression: mhcache.com image host still permitted');

const bgSrc = fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8');
function extract(re, label) {
    const m = bgSrc.match(re);
    if (!m) throw new Error('not found in background.js: ' + label);
    return m[0];
}
const harness = [
    extract(/const MYHERITAGE_HOSTS = \[[\s\S]*?\];/, 'MYHERITAGE_HOSTS'),
    extract(/const SUPPORTED_SITE_HOSTS = \[[\s\S]*?\];/, 'SUPPORTED_SITE_HOSTS'),
    extract(/const EXPERIMENTAL_SITE_HOSTS = \[[\s\S]*?\];/, 'EXPERIMENTAL_SITE_HOSTS'),
    extract(/function isSubdomainOf\([\s\S]*?\n\}/, 'isSubdomainOf'),
    extract(/function matchesAnyHost\([\s\S]*?\n\}/, 'matchesAnyHost'),
    extract(/function isSupportedSite\([\s\S]*?\n\}/, 'isSupportedSite'),
    'return isSupportedSite;'
].join('\n');
const isSupportedSite = new Function(harness)();

MH_DOMAINS.forEach(function (domain) {
    assertTrue(isSupportedSite('https://www.' + domain + '/profile-ABC-1/slug'), 'Badge: www.' + domain + ' profile is a supported site');
});
assertTrue(isSupportedSite('https://sites-cf.mhcache.com/x.jpg'), 'Regression: sites-cf.mhcache.com still supported');

[
    'https://www.evilmyheritage.de/profile-ABC-1/slug',
    'https://www.myheritage.co.il.evil.com/profile-ABC-1/slug',
    'https://myheritage.co.evil/profile-ABC-1/slug',
    'https://www.myheritage.xyz/profile-ABC-1/slug'
].forEach(function (url) {
    assertTrue(!isSupportedSite(url), 'Safety: ' + url + ' is not treated as MyHeritage');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
