/* Shared by the listings page and the applied page: formatting helpers, the
   applied-jobs store (localStorage, this browser only), the theme switch,
   and the back-to-top button. */

(function () {
  "use strict";

  const Site = (window.Site = {});

  // --- labels and formatting -------------------------------------------

  // The first four are the watcher's feeds; the rest are only for roles
  // added by hand on the applied page.
  Site.SOURCE_LABEL = {
    simplify: "Simplify", vansh: "Vansh", jobright: "Jobright", ats: "Company board",
    linkedin: "LinkedIn", handshake: "Handshake", company: "Company site", other: "Elsewhere",
  };
  Site.SOURCE_URL = {
    simplify: "https://github.com/SimplifyJobs/Summer2027-Internships",
    vansh: "https://vansh.nyc/intern",
    jobright: "https://github.com/jobright-ai/2026-Data-Analysis-Internship",
  };
  Site.ROLE_LABEL = {
    analyst: "Data analyst", science: "Data science", engineering: "Data engineering",
    bi: "Business & BI", other: "Other",
  };

  Site.roleOf = function (job) {
    const t = job.title.toLowerCase();
    if (/data scien|scientist/.test(t)) return "science";
    if (/data engineer|engineering|data platform|\betl\b|pipeline|warehouse/.test(t)) return "engineering";
    if (/business intelligence|\bbi\b|power bi|business analy|reporting|insights/.test(t)) return "bi";
    if (/analy/.test(t) || /\bdata\b/.test(t)) return "analyst";
    return "other";
  };

  // --- location buckets: the listings filter and the profile's location traits

  const STATE_RE = /\b(A[LKZR]|C[AOT]|DE|DC|FL|GA|HI|I[DLNA]|K[SY]|LA|M[EDAINSOT]|N[EVHJMYCD]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY])\b/g;
  const STATE_NAMES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
    CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "Washington, DC",
    FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
    ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
    MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
    NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
    OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
    RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
    TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
    WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  };
  const METRO_STATE = [
    [/\bnyc\b|new york city|manhattan|brooklyn/i, "NY"],
    [/san francisco|bay area|palo alto|mountain view|sunnyvale|santa clara|cupertino|san jose|los angeles|san diego/i, "CA"],
    [/\bseattle\b|redmond|bellevue/i, "WA"],
    [/\bboston\b|cambridge/i, "MA"],
    [/\bchicago\b/i, "IL"],
    [/\baustin\b|\bdallas\b|\bhouston\b/i, "TX"],
    [/\batlanta\b/i, "GA"],
    [/\bdenver\b/i, "CO"],
    [/\bmiami\b|\borlando\b|\btampa\b/i, "FL"],
    [/philadelphia|pittsburgh/i, "PA"],
    [/\bphoenix\b/i, "AZ"],
    [/mclean|reston|arlington/i, "VA"],
    [/bethesda/i, "MD"],
  ];

  Site.STATE_NAMES = STATE_NAMES;

  Site.regionsOf = function (job) {
    const out = new Set();
    for (const loc of job.locations || []) {
      if (/remote/i.test(loc)) out.add("Remote");
      const codes = loc.match(STATE_RE);
      if (codes) codes.forEach((c) => out.add(STATE_NAMES[c]));
      else {
        for (const [re, st] of METRO_STATE) if (re.test(loc)) { out.add(STATE_NAMES[st]); break; }
      }
    }
    if (!out.size) out.add("United States");
    return [...out];
  };

  Site.sourceText = function (job) {
    if (job.source === "ats") return job.board ? "Direct · " + job.board : "Direct";
    return Site.SOURCE_LABEL[job.source] || job.source;
  };

  Site.ago = function (ts) {
    if (!ts) return "";
    const s = Date.now() / 1000 - ts;
    if (s < 3600) return s < 300 ? "just now" : Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    const d = Math.floor(s / 86400);
    if (d < 14) return d + (d === 1 ? " day ago" : " days ago");
    return Math.floor(d / 7) + "w ago";
  };

  Site.fullDate = function (ts) {
    if (!ts) return "unknown";
    return new Date(ts * 1000).toLocaleDateString(undefined, {
      year: "numeric", month: "long", day: "numeric",
    });
  };

  Site.shortDate = function (ts) {
    if (!ts) return "";
    return new Date(ts * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  Site.esc = function (s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  };

  // --- applied store ---------------------------------------------------
  // { [job id]: snapshot } so a job you applied to still shows up here after
  // it has dropped off the listings. Lives in this browser's localStorage.

  const KEY = "applied";

  function load() {
    try {
      const m = JSON.parse(localStorage.getItem(KEY));
      return m && typeof m === "object" ? m : {};
    } catch (e) { return {}; }
  }

  function save(map) {
    try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) { /* private mode */ }
    dispatchEvent(new CustomEvent("applied-change"));
  }

  // Also used for roles passed on, so the profile can still learn from a
  // listing after it has dropped off the feed.
  function snapshot(j, at) {
    const s = {
      id: j.id,
      title: j.title,
      company: j.company,
      url: j.url,
      locations: j.locations || [],
      terms: j.terms || [],
      degrees: j.degrees || [],
      category: j.category || null,
      source: j.source,
      board: j.board || null,
      posted: j.posted || 0,
      role: j.role || Site.roleOf(j),
      at: at || Math.floor(Date.now() / 1000),
    };
    if (j.manual) s.manual = true;     // added by hand, never in the feed
    return s;
  }
  Site.snapshot = snapshot;

  Site.applied = {
    all: load,
    get: (id) => load()[id] || null,
    has: (id) => Object.prototype.hasOwnProperty.call(load(), id),
    count: () => Object.keys(load()).length,
    add(job, at) { const m = load(); m[job.id] = snapshot(job, at); save(m); },
    remove(id) { const m = load(); delete m[id]; save(m); },
    toggle(job) {
      if (Site.applied.has(job.id)) { Site.applied.remove(job.id); return false; }
      Site.applied.add(job);
      return true;
    },
    merge(entries) {
      const m = load();
      let added = 0;
      for (const e of entries) {
        if (e && e.id && e.title && !m[e.id]) { m[e.id] = e; added++; }
      }
      save(m);
      return added;
    },
    clear() { save({}); },
  };

  // Nav link shows the running count.
  function navCount() {
    const a = document.getElementById("nav-applied");
    if (!a) return;
    const n = Site.applied.count();
    a.textContent = n ? `Applied · ${n}` : "Applied";
  }
  addEventListener("applied-change", navCount);
  addEventListener("storage", (e) => { if (e.key === KEY) dispatchEvent(new CustomEvent("applied-change")); });
  navCount();

  // --- theme -----------------------------------------------------------

  const themeBtn = document.getElementById("theme");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");

  function currentTheme() {
    return document.documentElement.dataset.theme || (systemDark.matches ? "dark" : "light");
  }

  function labelTheme() {
    if (themeBtn) themeBtn.textContent = currentTheme() === "dark" ? "Light" : "Dark";
  }

  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("theme", next); } catch (e) { /* private mode */ }
      labelTheme();
    });
    systemDark.addEventListener("change", labelTheme);
    labelTheme();
  }

  // --- back to top -----------------------------------------------------

  const toTop = document.getElementById("to-top");
  if (toTop) {
    const checkScroll = () => { toTop.hidden = scrollY < 600; };
    addEventListener("scroll", checkScroll, { passive: true });
    toTop.addEventListener("click", () => scrollTo({ top: 0, behavior: "smooth" }));
    checkScroll();
  }
})();
