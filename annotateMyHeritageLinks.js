// MyHeritage's redesigned profile page renders "Immediate Family" cards
// (parents/siblings) with no <a href> at all - the click handler reads a
// link_in_profile_page URL straight out of the React component's props,
// which never reaches the DOM. That prop only exists as a JS object
// property attached by the page's own React runtime, so reading it requires
// running in the page's own ("MAIN") JS world - a normal isolated-world
// content script (like getPagesSource.js) shares the DOM with the page but
// not its JS object identities/expando properties, and would never see it.
//
// This file is injected separately with {world: "MAIN"} (see popup.js's
// getPageCode()), specifically so it can walk React's internal fiber tree
// and pull that URL out, before getPagesSource.js serializes the page in
// the isolated world as usual. It stamps the URL onto the element as a
// data-smartcopy-profile-link attribute - a normal DOM attribute, which
// (unlike JS properties) lives on the shared DOM node and so is visible to
// the isolated-world script that runs afterward.
//
// MAIN-world content scripts have no access to chrome.* extension APIs, so
// this file must stay pure DOM manipulation with no chrome.runtime calls.
//
// This only touches elements matching MyHeritage's specific card markup, so
// it's a no-op on every other site, and it's entirely best-effort: relies on
// React internals (__reactFiber$* keys, memoizedProps) that aren't a public
// API and could change in a future React version, so failures here must
// never block page capture.
(function () {
    function searchPropsForLink(props, depth) {
        if (!props || typeof props !== 'object' || depth > 6) {
            return null;
        }
        if (typeof props.link_in_profile_page === 'string') {
            return props.link_in_profile_page;
        }
        for (var key in props) {
            if (key === 'children') {
                continue;
            }
            var val = props[key];
            if (val && typeof val === 'object') {
                var found = searchPropsForLink(val, depth + 1);
                if (found) {
                    return found;
                }
            }
        }
        return null;
    }

    function findLinkInProfilePage(fiber) {
        var hops = 0;
        while (fiber && hops < 8) {
            var found = searchPropsForLink(fiber.memoizedProps, 0);
            if (found) {
                return found;
            }
            fiber = fiber.return;
            hops++;
        }
        return null;
    }

    function fiberOf(el) {
        var fiberKey = Object.keys(el).find(function (k) {
            return k.indexOf('__reactFiber$') === 0;
        });
        return fiberKey ? el[fiberKey] : null;
    }

    function findNearestProps(fiber, test) {
        var hops = 0;
        while (fiber && hops < 8) {
            var props = fiber.memoizedProps;
            if (props && typeof props === 'object' && test(props)) {
                return props;
            }
            fiber = fiber.return;
            hops++;
        }
        return null;
    }

    function personRef(person) {
        if (!person || typeof person !== 'object') {
            return null;
        }
        return {
            id: person.id || null,
            gender: person.gender || null,
            link: typeof person.link_in_profile_page === 'string' ? person.link_in_profile_page : null
        };
    }

    function stamp(el, name, value) {
        try {
            el.setAttribute(name, JSON.stringify(value));
        } catch (e) {
            // Best-effort only.
        }
    }

    try {
        var cards = document.querySelectorAll('.profile_page_section.immediate_family .family_relative');
        for (var i = 0; i < cards.length; i++) {
            var card = cards[i];
            var cardFiber = fiberOf(card);
            if (!cardFiber) {
                continue;
            }
            var link = findLinkInProfilePage(cardFiber);
            if (link) {
                card.setAttribute('data-smartcopy-profile-link', link);
            }
            var cardProps = findNearestProps(cardFiber, function (p) {
                return p.individual && typeof p.individual === 'object' && typeof p.individual.id === 'string';
            });
            if (cardProps) {
                var ref = personRef(cardProps.individual);
                ref.type = cardProps.type || cardProps.familyType || null;
                stamp(card, 'data-smartcopy-person', ref);
            }
        }
    } catch (e) {
        // Best-effort only.
    }

    try {
        var facts = document.querySelectorAll('.profile_page_section.facts .fact');
        for (var j = 0; j < facts.length; j++) {
            var factFiber = fiberOf(facts[j]);
            if (!factFiber) {
                continue;
            }
            var factProps = findNearestProps(factFiber, function (p) {
                return p.fact && typeof p.fact === 'object' && typeof p.fact.type === 'string';
            });
            if (!factProps) {
                continue;
            }
            var fact = factProps.fact;
            stamp(facts[j], 'data-smartcopy-fact', {
                type: fact.type,
                date: fact.date && fact.date.structured_date ? fact.date.structured_date : null,
                place: typeof fact.formatted_place === 'string' ? fact.formatted_place : null,
                is_fact_of_relative: fact.is_fact_of_relative === true,
                is_family_fact: fact.is_family_fact === true,
                relative: personRef(fact.relative),
                spouse: personRef(fact.spouse)
            });
        }
    } catch (e) {
        // Best-effort only.
    }
})();
