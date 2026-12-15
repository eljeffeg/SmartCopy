// Parse MyHeritage (new "profile-<site>-<id>" page design)
//
// MyHeritage rolled out a redesigned profile page using a different URL
// shape (https://www.myheritage.com/profile-<site>-<id>/<slug>) and a
// React-rendered layout with different CSS classes throughout. This is
// registered as a *separate* collection from collections/myheritage.js
// (which continues to handle the older "person-"/"member-"/
// "site-family-tree-" URL shapes) rather than modified in place, so the
// still-working legacy path is untouched and this can be iterated on
// independently.
//
// The new page's profile content (#profile-page-root) is rendered entirely
// client-side - the server response is an empty shell - so this only works
// because SmartCopy reads the live tab DOM after React has rendered it
// (see getPageCode()'s parseProfileData branch), not a raw background fetch.
//
// Family and events: annotateMyHeritageLinks.js (MAIN world) copies the
// React props of each family card (relationship type, gender, profile link)
// and each fact (GEDCOM type, structured date, place, related person) onto
// the DOM as data-smartcopy-* attributes, so this parser never depends on
// the page's display language. Without those attributes it falls back to
// card classes, English fact labels and the header's birth/death years.
registerCollection({
    "reload": false,
    "recordtype": "MyHeritage Genealogy",
    "usesDeepResearch": true, // #213: fetchMHFamilyViaTab() below
    "prepareUrl": function(url) {
        return url;
    },
    "collectionMatch": function(url) {
        return startsWithMH(url, "profile-");
    },
    "parseData": function(url) {
        if (url.contains("/profile-")) {
            focusURLid = extractMHProfileId(url);
        } else if (url.contains("rootIndivudalID=")) {
            focusURLid = getParameterByName('rootIndivudalID', url);
        }
        getPageCode();
    },
    "loadPage": function(request) {
        if (request.source.indexOf('SearchPlansPageManager') !== -1) {
            document.getElementById("smartcopy-container").style.display = "none";
            document.getElementById("loading").style.display = "none";
            setMessage(warningmsg, 'SmartCopy needs you to be signed in to MyHeritage.<br/><a href="https://www.myheritage.com/" target="_blank">Please sign in to MyHeritage</a>');
            this.parseProfileData = "";
            return;
        }
        var parsed = $(request.source.replace(/<img[^>]*>/ig, ""));
        var fperson = parsed.find("div.profile_page_header").find("div.person_name");
        focusname = fperson.text();
        focusrange = "";
    },
    // The page is entirely client-rendered (see file header comment) - a
    // capture taken before React has finished mounting/rendering comes
    // back as effectively the empty page shell, which loadPage()/
    // parseMyHeritageNew() can't recover from (same class of bug fixed for
    // Filae - see collections/filae.js). Mirrors loadPage()'s own
    // person_name lookup exactly, so if this passes, that lookup succeeds
    // too.
    "isPageReady": function(htmlstring) {
        if (!exists(htmlstring)) {
            return false;
        }
        if (htmlstring.indexOf('SearchPlansPageManager') !== -1) {
            // Not a "still loading" state - this means the user isn't
            // signed in to MyHeritage (loadPage() checks
            // for this same marker and shows a sign-in message) - no
            // amount of retrying fixes that, so don't waste the retry
            // budget on it; let loadPage() handle it immediately.
            return true;
        }
        var parsed = $(htmlstring.replace(/<img[^>]*>/ig, ""));
        var name = parsed.find("div.profile_page_header").find("div.person_name").text().trim();
        return name !== "";
    },
    "parseProfileData": parseMyHeritageNew
});

// The Immediate Family cards show only a coarse "1881 - 1968" / "Born: 1937"
// / "1905 - Deceased" year summary (no month/day, no place) - much less than
// the Facts section gives for the focus person, but it's the only vital
// info available at all for parents/siblings/spouse (children get a real
// date+place from their own "Birth of son/daughter:" fact instead).
function parseRelativeYearsToData(yearsText) {
    var result = {};
    var parts = yearsText.split(/\s[-\u2013]\s/);
    var birthYear = parts[0].match(/(?:^|\D)(\d{4})(?!\d)/);
    if (birthYear) {
        result.birth = [{date: birthYear[1]}];
    }
    if (parts.length > 1) {
        var deathYear = parts[1].match(/(?:^|\D)(\d{4})(?!\d)/);
        if (deathYear) {
            result.death = [{date: deathYear[1]}];
        }
    }
    return result;
}

var MH_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var MH_RELATION_TITLES = {
    parent: ["father", "mother", "parent"],
    sibling: ["brother", "sister", "sibling"],
    spouse: ["husband", "wife", "partner"],
    child: ["son", "daughter", "child"]
};
var MH_OWN_EVENTS = {BIRT: "birth", DEAT: "death", BURI: "burial", BAPM: "baptism", CHR: "baptism"};
var MH_RELATIVE_EVENTS = {BIRT: "birth", DEAT: "death"};

function readMHJsonAttr(el, name) {
    var raw = el.attr(name);
    if (!exists(raw) || raw === "") {
        return null;
    }
    try {
        var value = JSON.parse(raw);
        return (value && typeof value === "object") ? value : null;
    } catch (e) {
        return null;
    }
}

function mhRelationTitle(type, gender) {
    var titles = MH_RELATION_TITLES[type];
    if (!titles) {
        return "";
    }
    if (gender === "M") {
        return titles[0];
    }
    if (gender === "F") {
        return titles[1];
    }
    return titles[2];
}

function mhCardTypeFromClass(className) {
    var types = Object.keys(MH_RELATION_TITLES);
    for (var i = 0; i < types.length; i++) {
        if (new RegExp("(^|\\s)" + types[i] + "(\\s|$)").test(className || "")) {
            return types[i];
        }
    }
    return "";
}

function mhGenderFromPhoto(photoWrapper) {
    if (!photoWrapper || photoWrapper.length === 0) {
        return "";
    }
    var className = photoWrapper[0].className || "";
    if (/\bgender_M\b/.test(className)) {
        return "M";
    }
    if (/\bgender_F\b/.test(className)) {
        return "F";
    }
    return "";
}

function mhDatePartToText(part) {
    if (!part || typeof part !== "object") {
        return "";
    }
    var year = parseInt(part.year, 10);
    if (isNaN(year)) {
        return "";
    }
    var month = parseInt(part.month, 10);
    if (isNaN(month) || month < 1 || month > 12) {
        return "" + year;
    }
    var day = parseInt(part.day, 10);
    return MH_MONTHS[month - 1] + " " + (isNaN(day) ? "" : day + " ") + year;
}

function mhStructuredDateToText(structured) {
    if (!structured || typeof structured !== "object") {
        return "";
    }
    var first = mhDatePartToText(structured.first_date);
    if (first === "") {
        return "";
    }
    switch (structured.type) {
        case "exact":
            return first;
        case "circa":
            return "Circa " + first;
        case "before":
            return "Before " + first;
        case "after":
            return "After " + first;
        case "between":
            var second = mhDatePartToText(structured.second_date);
            return second === "" ? "" : "Between " + first + " and " + second;
        default:
            return "";
    }
}

function mhFactToData(fact) {
    var data = [];
    var dateText = mhStructuredDateToText(fact.date);
    if (dateText !== "") {
        var dateval = cleanDate(dateText);
        if (dateval !== "") {
            data.push({date: dateval});
        }
    }
    if (typeof fact.place === "string" && fact.place.trim() !== "") {
        data.push({id: geoid, location: fact.place.trim()});
        geoid++;
    }
    return data;
}

function applyMHFact(fact, profiledata, relativeFacts, spouseMarriages) {
    var data = mhFactToData(fact);
    if (data.length === 0) {
        return;
    }
    if (fact.is_fact_of_relative) {
        var relId = fact.relative && fact.relative.id;
        var relEvent = MH_RELATIVE_EVENTS[fact.type];
        if (relId && relEvent) {
            relativeFacts[relId] = relativeFacts[relId] || {};
            if (!relativeFacts[relId][relEvent]) {
                relativeFacts[relId][relEvent] = data;
            }
        }
        return;
    }
    if (fact.type === "MARR") {
        if (!exists(profiledata["marriage"])) {
            profiledata["marriage"] = data;
        }
        if (fact.spouse && fact.spouse.id && !spouseMarriages[fact.spouse.id]) {
            spouseMarriages[fact.spouse.id] = data;
        }
        return;
    }
    var ownEvent = MH_OWN_EVENTS[fact.type];
    if (!fact.is_family_fact && ownEvent && !exists(profiledata[ownEvent])) {
        profiledata[ownEvent] = data;
    }
}

function mhHeaderEventData(header, eventClass) {
    var text = header.find(".events ." + eventClass + ".event .date").first().text().replace(/\(.*?\)/g, "").trim();
    var year = text.match(/(?:^|\D)(\d{4})(?!\d)/);
    if (!year) {
        return null;
    }
    var dateval = cleanDate(/^\d{4}$/.test(text) ? text : "Circa " + year[1]);
    return dateval === "" ? null : [{date: dateval}];
}

function extractMHProfileId(url) {
    if (!exists(url) || !url.contains("/profile-")) {
        return "";
    }
    var id = url.substring(url.indexOf('/profile-') + 9);
    id = id.substring(0, id.indexOf("/"));
    id = id.substring(id.indexOf('-') + 1); // <Site-Id>-<Profile-Id> -> Profile-Id
    return id;
}

function parseMyHeritageNew(htmlstring, familymembers, relation) {
    relation = relation || "";
    // A failed/undefined recursive fetch (getMyHeritageNewFamily() below)
    // used to reach the .replace() call unconditionally and throw above
    // familystatus.pop() - same hang-causing bug class already fixed for
    // Filae and Geneanet (see those files' parse functions for the same
    // guard).
    if (!exists(htmlstring)) {
        return "";
    }
    var parsed = $(htmlstring.replace(/<img/ig, "<gmi"));
    var header = parsed.find("div.profile_page_header");

    var aboutdata = "";
    var profiledata = {};
    var focusdaterange = "";

    var fperson = header.find("div.person_name");
    var focusperson = fperson.text();
    $("#readstatus").html(escapeHtml(focusperson));

    // The gender_F/gender_M class lives on the photo wrapper itself, whether
    // the person has a real photo or a silhouette placeholder - checking the
    // silhouette classes alone (as an earlier version of this file did) misses
    // every profile that has an actual photo.
    var genderval = "unknown";
    var photoWrapper = header.find(".profile_photo_wrapper");
    if (photoWrapper.length >= 1) {
        var wrapperClasses = photoWrapper[0].className;
        if (/\bgender_F\b/.test(wrapperClasses)) {
            genderval = "female";
        } else if (/\bgender_M\b/.test(wrapperClasses)) {
            genderval = "male";
        }
    }
    if (genderval === "unknown") {
        if (focusperson.contains("(born")) {
            genderval = "female";
        } else if (isPartner(relation.title)) {
            genderval = reverseGender(focusgender);
        }
    }

    var imagedata = photoWrapper.find(".profile_photo_element.actual_photo");
    if (exists(imagedata[0])) {
        var styleAttribute = $(photoWrapper[0]).attr('style');
        if (exists(styleAttribute) && styleAttribute.contains("url(")) {
            var urlMatch = styleAttribute.match(/url\((.*?)\)/);
            if (exists(urlMatch) && urlMatch.length > 1) {
                var thumb = urlMatch[1].replace(/['"]/g, '');
                var image = thumb;
                if (!thumb.endsWith("spacer.gif")) {
                    if (htmlstring.contains("profilePhotoFullUrl")) {
                        var imgtemp = htmlstring.match(/profilePhotoFullUrl = '(.*?)';/i);
                        if (exists(imgtemp) && imgtemp.length > 1) {
                            image = imgtemp[1];
                        }
                    }
                    profiledata["thumb"] = thumb;
                    profiledata["image"] = image;
                }
            }
        }
    }

    if (relation === "") {
        focusgender = genderval;
    }

    // ---------------------- Profile Data --------------------
    if (focusdaterange !== "") {
        profiledata["daterange"] = focusdaterange;
    }
    var relativeYearsByName = {};
    var yearsCards = parsed.find(".profile_page_section.immediate_family .family_relative");
    for (var y = 0; y < yearsCards.length; y++) {
        var yearsCard = $(yearsCards[y]);
        var yearsName = yearsCard.find(".relative_name").text().trim();
        var yearsText = yearsCard.find(".relative_years").text().trim();
        if (yearsName !== "" && yearsText !== "") {
            relativeYearsByName[yearsName] = parseRelativeYearsToData(yearsText);
        }
    }

    var relativeFacts = {};
    var spouseMarriages = {};
    var legacyLinks = [];
    var facts = parsed.find(".profile_page_section.facts .fact");
    for (var f = 0; f < facts.length; f++) {
        var factEl = $(facts[f]);
        var fact = readMHJsonAttr(factEl, "data-smartcopy-fact");
        if (fact) {
            applyMHFact(fact, profiledata, relativeFacts, spouseMarriages);
            continue;
        }
        var factLabel = factEl.find(".fact_name").first().text().trim().toLowerCase();

        var dateval = factEl.find(".fact_date").first().text().trim();
        var placeval = factEl.find(".fact_place").first().text().trim();
        var data = [];
        if (dateval !== "") {
            if (dateval.indexOf("(") !== -1) {
                dateval = dateval.substring(0, dateval.indexOf("("));
            }
            dateval = cleanDate(dateval);
            if (dateval !== "") {
                data.push({date: dateval});
            }
        }
        if (placeval !== "") {
            data.push({id: geoid, location: placeval});
            geoid++;
        }

        if (factLabel === "birth") {
            if (!$.isEmptyObject(data)) {
                profiledata["birth"] = data;
            }
        } else if (factLabel === "death") {
            if (!$.isEmptyObject(data)) {
                profiledata["death"] = data;
            }
        } else if (factLabel.startsWith("burial")) {
            if (!$.isEmptyObject(data)) {
                profiledata["burial"] = data;
            }
        } else if (factLabel.startsWith("baptism") || factLabel.startsWith("christening")) {
            if (!$.isEmptyObject(data)) {
                profiledata["baptism"] = data;
            }
        } else if (factLabel === "marriage to:") {
            if (!$.isEmptyObject(data)) {
                profiledata["marriage"] = data;
            }
        }

        // Only facts describing this person's own spouse/children carry a
        // direct relationship to the focus person - "Marriage of son:" etc.
        // link a child's spouse, not this person's, so those are skipped.
        var relTitle = null;
        if (factLabel === "marriage to:") {
            relTitle = "";
        } else if (factLabel === "birth of son:") {
            relTitle = "son";
        } else if (factLabel === "birth of daughter:") {
            relTitle = "daughter";
        }
        if (relTitle !== null) {
            var anchors = factEl.find(".fact_relatives a.fact_relative");
            for (var r = 0; r < anchors.length; r++) {
                var a = $(anchors[r]);
                var relurl = a.attr("href");
                if (!exists(relurl)) {
                    continue;
                }
                var relname = a.find(".relative_name").text().trim();
                if (relname === "") {
                    relname = a.text().trim();
                }
                var title = relTitle;
                if (title === "") {
                    var relWrapper = a.find(".profile_photo_wrapper");
                    if (relWrapper.length && /\bgender_M\b/.test(relWrapper[0].className)) {
                        title = "husband";
                    } else if (relWrapper.length && /\bgender_F\b/.test(relWrapper[0].className)) {
                        title = "wife";
                    }
                }
                if (!exists(title) || title === "") {
                    continue;
                }
                var relEntry = {title: title, name: relname, url: relurl, itemId: extractMHProfileId(relurl)};
                // "Birth of son/daughter:"/"Marriage to:" already carry this
                // same fact's own date+place - the child's own birth, or the
                // marriage this spouse shares with the focus person - so use
                // it directly instead of falling back to the coarser
                // year-only data below.
                if ((title === "son" || title === "daughter") && !$.isEmptyObject(data)) {
                    relEntry.birth = data;
                } else if ((title === "husband" || title === "wife") && !$.isEmptyObject(data)) {
                    relEntry.marriage = data;
                }
                var relYears = relativeYearsByName[relname];
                if (relYears) {
                    if (!exists(relEntry.birth) && relYears.birth) {
                        relEntry.birth = relYears.birth;
                    }
                    if (relYears.death) {
                        relEntry.death = relYears.death;
                    }
                }
                legacyLinks.push(relEntry);
            }
        }
    }

    if (!exists(profiledata["birth"])) {
        var headerBirth = mhHeaderEventData(header, "birth");
        if (headerBirth) {
            profiledata["birth"] = headerBirth;
        }
    }
    if (!exists(profiledata["death"])) {
        var headerDeath = mhHeaderEventData(header, "death");
        if (headerDeath) {
            profiledata["death"] = headerDeath;
        }
    }

    var familyLinks = [];
    var linkedIds = {};
    var immediateFamily = parsed.find(".profile_page_section.immediate_family .family_relative");
    for (var m = 0; m < immediateFamily.length; m++) {
        var card = $(immediateFamily[m]);
        var person = readMHJsonAttr(card, "data-smartcopy-person") || {};
        var cardUrl = card.attr("data-smartcopy-profile-link") || person.link;
        if (!exists(cardUrl) || cardUrl === "") {
            continue;
        }
        var cardTitle = mhRelationTitle(person.type || mhCardTypeFromClass(card[0].className), person.gender || mhGenderFromPhoto(card.find(".profile_photo_wrapper")));
        if (cardTitle === "") {
            continue;
        }
        var cardEntry = {title: cardTitle, name: card.find(".relative_name").text().trim(), url: cardUrl, itemId: extractMHProfileId(cardUrl)};
        var cardYears = parseRelativeYearsToData(card.find(".relative_years").text().trim());
        var cardFacts = (person.id && relativeFacts[person.id]) || {};
        if (cardFacts.birth || cardYears.birth) {
            cardEntry.birth = cardFacts.birth || cardYears.birth;
        }
        if (cardFacts.death || cardYears.death) {
            cardEntry.death = cardFacts.death || cardYears.death;
        }
        if (isPartner(cardTitle) && person.id && spouseMarriages[person.id]) {
            cardEntry.marriage = spouseMarriages[person.id];
        }
        linkedIds[cardEntry.itemId] = true;
        familyLinks.push(cardEntry);
    }
    for (var l = 0; l < legacyLinks.length; l++) {
        if (!linkedIds[legacyLinks[l].itemId]) {
            linkedIds[legacyLinks[l].itemId] = true;
            familyLinks.push(legacyLinks[l]);
        }
    }

    profiledata["name"] = focusperson;
    profiledata["status"] = relation.title;

    if (familymembers) {
        loadGeniData();
        var famid = 0;
        for (var k = 0; k < familyLinks.length; k++) {
            var rel = familyLinks[k];
            if (!exists(alldata["family"][rel.title])) {
                alldata["family"][rel.title] = [];
            }
            var subdata = {name: rel.name, title: rel.title, url: rel.url, itemId: rel.itemId, profile_id: famid, birth: rel.birth, death: rel.death, marriage: rel.marriage};
            if (isPartner(rel.title)) {
                myhspouse.push(famid);
            } else if (isParent(rel.title)) {
                parentlist.push(rel.itemId);
            }
            unionurls[famid] = rel.itemId;
            getMyHeritageNewFamily(famid, rel.url, subdata);
            famid++;
        }
    }

    profiledata["gender"] = genderval;

    if (aboutdata.trim() !== "") {
        profiledata["about"] = cleanHTML(aboutdata);
    }

    if (familymembers) {
        alldata["profile"] = profiledata;
        alldata["scorefactors"] = smscorefactors;
        updateGeo();
    }
    return profiledata;
}

function getMyHeritageNewFamily(famid, url, subdata) {
    familystatus.push(famid);
    chrome.runtime.sendMessage({
        method: "GET",
        action: "xhttp",
        url: url,
        variable: subdata
    }, function (response) {
        var arg = (exists(response) && exists(response.variable)) ? response.variable : subdata;
        var person = "";
        try {
            person = (exists(response) && exists(response.source)) ? parseMyHeritageNew(response.source, false, {"title": arg.title, "proid": arg.profile_id, "itemId": arg.itemId}) : "";
        } catch (e) {
            console.error(e);
            person = "";
        }
        if (isUsableMHPerson(person)) {
            finishMHFamilyMember(famid, person, arg);
        } else {
            // The plain background fetch above almost always comes back
            // empty (the new page design is entirely client-rendered, so a
            // raw background fetch never sees React's output - see file
            // header comment, same as Filae's confirmed-always-empty case
            // in collections/filae.js). Straight to a real (inactive) tab,
            // which actually executes the page's JS and can render it -
            // no "retry the plain fetch" optimization the way Geneanet has
            // (that only helps for a Cloudflare-session/cookie problem,
            // which isn't what's happening here).
            fetchMHFamilyViaTab(famid, url, arg);
        }
    });
}

// person.birth/death here only ever come from this person's own Facts
// section (a real date, possibly with a place) - unlike Filae,
// parseMyHeritageNew() has no internal "fall back to a bare year" step of
// its own, so exists() alone is a reliable enough "did we get something
// real" signal; the coarse Immediate-Family year-only fallback only ever
// gets applied externally, in finishMHFamilyMember() below, when the
// fetch/tab attempt produced nothing at all.
function isUsableMHPerson(person) {
    return exists(person) && person !== "" && (exists(person.birth) || exists(person.death));
}

function finishMHFamilyMember(famid, person, arg) {
    if (person === "") {
        // url/itemId/profile_id specifically (not just name/birth/death) -
        // needed for popup.js's "Add reference to Geni's About section"
        // logic (reads databyid[profile_id].url), and to keep this family
        // member in the list at all instead of silently dropping them -
        // the original version of this function did exactly that on any
        // failed fetch, which was effectively dead code before the
        // hang-guard in parseMyHeritageNew() made it reachable (see that
        // guard's own comment) - matches the same fallback pattern already
        // established in collections/filae.js.
        person = {name: arg.name, status: arg.title, url: arg.url, itemId: arg.itemId, profile_id: arg.profile_id};
    } else {
        person = updateInfoData(person, arg);
    }
    if (!exists(person.name) || person.name === "") {
        person.name = arg.name;
    }
    // birth/death/marriage already gathered from the focus person's own
    // page (Facts section dates for children, Immediate Family years for
    // everyone else) are carried over here whenever the fetch/tab attempt
    // didn't produce something better, rather than being lost.
    if (!exists(person.birth) && exists(arg.birth)) {
        person.birth = arg.birth;
    }
    if (!exists(person.death) && exists(arg.death)) {
        person.death = arg.death;
    }
    if (!exists(person.marriage) && exists(arg.marriage)) {
        person.marriage = arg.marriage;
    }
    databyid[arg.profile_id] = person;
    alldata["family"][arg.title].push(person);
    familystatus.pop();
}

// Mirrors collections/filae.js's tab fallback exactly: a small concurrency
// limit with staggered start times (so progress updates trickle in rather
// than arriving in synchronized bursts), polling chrome.tabs.get()/
// executeScript() directly rather than reacting to chrome.tabs.onUpdated's
// "complete" event (event-driven lost the race against fast-loading pages
// in testing - see collections/geneanet.js for where this was first found).
var mhTabQueue = [];
var mhTabActive = 0;
var MH_TAB_CONCURRENCY = 3;

function fetchMHFamilyViaTab(famid, url, arg) {
    mhTabQueue.push({famid: famid, url: url, arg: arg});
    runNextMHTabFetch();
}

function runNextMHTabFetch() {
    if (!deepResearchOn || deepResearchSkipRun) {
        while (mhTabQueue.length > 0) {
            var skipped = mhTabQueue.shift();
            finishMHFamilyMember(skipped.famid, "", skipped.arg);
        }
        return;
    }
    if (mhTabActive >= MH_TAB_CONCURRENCY || mhTabQueue.length === 0) {
        return;
    }
    var staggerIndex = mhTabActive;
    mhTabActive++;
    var next = mhTabQueue.shift();
    runMHTabFetch(next.famid, next.url, next.arg, staggerIndex, function () {
        mhTabActive--;
        runNextMHTabFetch();
    });
    runNextMHTabFetch();
}

function runMHTabFetch(famid, url, arg, staggerIndex, onDone) {
    $("#readstatus").html(escapeHtml(arg.name) + " (looking deeper, this may take a second)");
    chrome.tabs.create({url: url, active: false}, function (tab) {
        if (!exists(tab) || !exists(tab.id)) {
            finishMHFamilyMember(famid, "", arg);
            onDone();
            return;
        }
        var settled = false;
        var attempts = 0;
        var maxAttempts = 10;

        function cleanupAndFinish(person) {
            if (settled) {
                return;
            }
            settled = true;
            var abortIndex = deepResearchInFlightAborts.indexOf(abortThisFetch);
            if (abortIndex !== -1) {
                deepResearchInFlightAborts.splice(abortIndex, 1);
            }
            chrome.tabs.remove(tab.id, function () {
                void chrome.runtime.lastError;
            });
            finishMHFamilyMember(famid, person, arg);
            onDone();
        }

        function abortThisFetch() {
            cleanupAndFinish("");
        }
        deepResearchInFlightAborts.push(abortThisFetch);

        function attempt() {
            if (settled) {
                return;
            }
            attempts++;
            chrome.tabs.get(tab.id, function (tabInfo) {
                if (chrome.runtime.lastError || !exists(tabInfo)) {
                    cleanupAndFinish("");
                    return;
                }
                chrome.scripting.executeScript({
                    target: {tabId: tab.id},
                    world: "MAIN",
                    files: ["annotateMyHeritageLinks.js"]
                }, function () {
                    void chrome.runtime.lastError;
                    chrome.scripting.executeScript({
                        target: {tabId: tab.id},
                        func: function () {
                            var html = "", node = document.firstChild;
                            while (node) {
                                if (node.nodeType === Node.ELEMENT_NODE) {
                                    html += node.outerHTML;
                                } else if (node.nodeType === Node.TEXT_NODE) {
                                    html += node.nodeValue;
                                }
                                node = node.nextSibling;
                            }
                            return html;
                        }
                    }, function (results) {
                        void chrome.runtime.lastError;
                        if (settled) {
                            return;
                        }
                        var html = (exists(results) && exists(results[0])) ? results[0].result : undefined;
                        var person = "";
                        try {
                            person = exists(html) ? parseMyHeritageNew(html, false, {"title": arg.title, "proid": arg.profile_id, "itemId": arg.itemId}) : "";
                        } catch (e) {
                            console.error(e);
                            person = "";
                        }
                        if (isUsableMHPerson(person) || attempts >= maxAttempts) {
                            cleanupAndFinish(person);
                        } else {
                            setTimeout(attempt, 1500);
                        }
                    });
                });
            });
        }
        setTimeout(attempt, 750 + staggerIndex * 350);
    });
}
