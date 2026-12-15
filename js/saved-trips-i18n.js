// Trip copy uses the same language choices as the map. Names remain user data.
// English is here. Each other language's copy is DiveAtlasTripCopy in that
// language's map text file, js/i18n/map-app/<lang>.js (zh.js also has zh-TW),
// which js/map-language.js and the map's language switch load.
(() => {
  'use strict';
  const LANGUAGES = ["en","zh","zh-TW","ja","fr","de","nl","it","ru","pt","sv","no","es","ko","id"];
  const copy = {en: {
    "myTrips": "My trips",
    "savedSites": "Saved dive sites",
    "savedTrips": "Saved trips",
    "saveTitle": "Save to a trip",
    "chooseTrip": "Choose trip",
    "trip": "Trip",
    "month": "Travel month",
    "undecided": "Not decided",
    "remind": "Email me a month before this trip",
    "remindOn": "We’ll email you this trip’s typical {month} conditions about a month before.",
    "remindWorking": "Getting the month’s conditions…",
    "remindFailed": "Could not get the conditions. Try again later.",
    "remindSignIn": "Sign in to get an email a month before this trip.",
    "signIn": "Sign in",
    "resume": "Continue planning",
    "save": "Save",
    "createSave": "Create & save",
    "createTrip": "Create a new trip",
    "tripName": "Trip name",
    "viewSites": "View saved sites",
    "explore": "Explore the map",
    "noTrips": "No saved trips yet",
    "closeSave": "Close save dialog",
    "closeSites": "Close saved sites",
    "showMap": "Show on map",
    "deleteTitle": "Delete trip?",
    "cancel": "Cancel",
    "delete": "Delete",
    "example": "e.g. {name}",
    "swipeUp": "Swipe up to close",
    "swipeDown": "Swipe down to close",
    "hideSheet": "Hide trips sheet; swipe down",
    "handleUp": "Close trip selector; swipe up",
    "handleDown": "Close trip selector; swipe down",
    "startTrip": "Save a dive site from its map card to start your first trip.",
    "noSites": "No saved sites yet. Close this list and save a dive site from its map card.",
    "local": "Saved in this browser on this device only. Clearing browser data may remove your trips. No account needed.",
    "unavailable": "Browser storage is unavailable. Changes last only for this open page.",
    "duplicate": "A trip with this name already exists. Choose it above or use a different name.",
    "deleteTrip": "Delete trip {name}",
    "remove": "Remove {name}",
    "deleted": "Deleted trip {name}.",
    "saved": "Saved to {name}.",
    "added": "Added to {name}.",
    "removed": "Removed from {name}.",
    "confirmDelete": "Delete “{name}” and its {sites} from this browser?",
    "exampleName": "{location} in {month}",
    "countOne": "{count} saved dive site",
    "countOther": "{count} saved dive sites",
    "shortOne": "{count} saved site",
    "shortOther": "{count} saved sites",
    "tripsOne": "{count} trip",
    "tripsOther": "{count} trips",
    "requiredName": "Enter a trip name.",
    "share": "Share trip",
    "shareEmpty": "Save a dive site to this trip before sharing it.",
    "shareContent": "Link shows",
    "shareSnapshot": "Snapshot",
    "shareSnapshotHint": "The trip as it is now. Later changes are not included.",
    "shareSnapshotShort": "Stays as it is now",
    "shareLive": "Live",
    "shareLiveHint": "Updates as you edit",
    "shareSignIn": "Sign in to share a live link",
    "createLink": "Create link",
    "copyLink": "Copy link",
    "shareLink": "Share link",
    "copied": "Link copied.",
    "copyManually": "Copy the selected link.",
    "existingLinks": "Links for this trip",
    "revoke": "Revoke",
    "revoked": "Link revoked. It no longer opens this trip.",
    "revokeFailed": "Could not revoke the link. Please try again.",
    "shareFailed": "Could not create the link. Please try again.",
    "shareLimited": "Too many links created today. Please try again tomorrow.",
    "shareTooLarge": "A snapshot link can include up to 100 dive sites.",
    "closeShare": "Close share dialog",
    "sharedTrip": "Shared trip",
    "sharedLoading": "Loading shared trip…",
    "sharedMissing": "This link does not exist or has been revoked.",
    "sharedRemoved": "The owner has deleted this trip.",
    "sharedFailed": "Could not load this shared trip. Please try again.",
    "sharedLiveNote": "Live link: shows the owner's latest version.",
    "sharedSnapshotNote": "Snapshot from {date}.",
    "saveCopy": "Save a copy to my trips",
    "copiedTrip": "Saved a copy as {name}.",
    "synced": "Synced to your account. Sign in on another device to see these trips.",
    "exportGpx": "Download for map apps (GPX)",
    "exportGpxHint": "Waypoints for Google My Maps, Organic Maps, Garmin and other GPS apps",
    "exportFailed": "Could not create the file. Please try again."
  }};
  const table = lang => copy[lang]
    || window.DiveAtlasMapLanguagePacks?.[lang === 'zh-TW' ? 'zh' : lang]?.DiveAtlasTripCopy?.[lang] || copy.en;
  const language = value => {
    const lang = String(value || 'en');
    if (/^zh-(TW|HK|Hant)/i.test(lang)) return 'zh-TW';
    const base = lang.split('-')[0];
    return base === 'nb' ? 'no' : LANGUAGES.includes(base) ? base : 'en';
  };
  const text = (lang, key, values = {}) => (table(language(lang))[key] ?? copy.en[key] ?? key)
    .replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
  const count = (lang, total, short = false) => {
    const category = new Intl.PluralRules(language(lang)).select(total);
    const suffix = category === 'one' ? 'One' : category === 'few' && language(lang) === 'ru' ? 'Few' : 'Other';
    return text(lang, (short ? 'short' : 'count') + suffix, {count:new Intl.NumberFormat(language(lang)).format(total)});
  };
  const trips = (lang, total) => {
    const category = new Intl.PluralRules(language(lang)).select(total);
    const suffix = category === 'one' ? 'One' : category === 'few' && language(lang) === 'ru' ? 'Few' : 'Other';
    return text(lang, 'trips' + suffix, {count:new Intl.NumberFormat(language(lang)).format(total)});
  };
  window.DiveAtlasTripCopy = {text, count, trips, languages:LANGUAGES};
})();
