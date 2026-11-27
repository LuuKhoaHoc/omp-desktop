// Project navigation (issue #27): pure grouping/lookup helpers over the
// tab list, shared by the grouped tab bar, the project sidebar and live.js,
// plus the open-tab layout live.js persists and restores (issue #17).
//
// Exposes `window.OMP_PROJECT_NAV`; wrapped as an IIFE per the project rule
// for plain <script> tags (see AGENTS.md "IIFE rule").
//
// A "tab" is a snapshot `sessions` entry: `{id, name, path, profile, color,
// runState, displayRunState, sessionFile}`. `runState` is the guard state
// (a background tab's frozen state raised, never lowered, by its dot:
// `OMP_TURN_STATUS.guardRunState`); `displayRunState` is what its dot shows. A
// project is identified by (profile, folder): the same folder opened under
// two profiles is two projects, because each runs against its own omp tree.
// Pathless tabs (a resumed session with no
// recorded cwd) never group.
(function () {
  const { DEFAULT_PROFILE_ID } = window; // app/constants.js
  const RUN_STATE_RANK = { idle: 0, background: 1, running: 2, retrying: 3, "waiting-user": 4, failed: 5 };

  /** Comparable form of a folder path: forward slashes, no trailing slash
   *  (a bare `/` stays), and lowercased only for Windows drive/UNC paths —
   *  NTFS is case-insensitive, POSIX file systems are not. */
  function normPath(p) {
    let s = (p || "").replace(/\\/g, "/");
    const stripped = s.replace(/\/+$/, "");
    s = stripped || (s.startsWith("/") ? "/" : "");
    if (/^[a-z]:(\/|$)/i.test(s) || s.startsWith("//")) s = s.toLowerCase();
    return s;
  }

  /** Last path segment in its original case; `p` itself when there is none. */
  function basename(p) {
    const parts = (p || "").split(/[\\/]/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : p;
  }

  /** Name of the folder containing `p` ("devel" for ~/devel/x), or "" when
   *  `p` has no parent segment (a root-level folder, a bare drive). */
  function parentName(p) {
    const parts = (p || "").split(/[\\/]/).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 2] : "";
  }

  function groupKey(tab) {
    return tab.path ? `${tab.profile}|${normPath(tab.path)}` : `tab:${tab.id}`;
  }

  /** Tabs grouped by project, groups in order of their first member, members
   *  in input order: `[{ key, path, profile, name, tabs }]`. */
  function groupTabs(tabs) {
    const groups = new Map();
    for (const tab of tabs) {
      const key = groupKey(tab);
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          path: tab.path || null,
          profile: tab.profile,
          name: tab.path ? basename(tab.path) : tab.name,
          tabs: [],
        };
        groups.set(key, group);
      }
      group.tabs.push(tab);
    }
    return [...groups.values()];
  }

  /** The most urgent member state: failed > waiting-user > retrying >
   *  running > background > idle. Display only (the group's dot): guards
   *  read each tab's own `runState`. */
  function groupRunState(tabs) {
    let best = "idle";
    for (const tab of tabs) {
      const state = tab.displayRunState || "idle";
      if ((RUN_STATE_RANK[state] ?? 0) > RUN_STATE_RANK[best]) best = state;
    }
    return best;
  }

  /** Tab a click on the whole group activates: the active tab when it is a
   *  member, else the last member — the newest opened, unless a drag (#40)
   *  put another there; either way the first row of `membersNewestFirst`. */
  function groupTarget(group, activeId) {
    return group.tabs.some(t => t.id === activeId)
      ? activeId
      : group.tabs[group.tabs.length - 1].id;
  }

  /** A group's members as listed in the chip dropdown and the sidebar:
   *  registry order reversed, so a newly opened conversation comes first
   *  (#38) until a drag reorders them (#40). A copy: `group.tabs` keeps
   *  registry order, which `groupTarget` reads. */
  function membersNewestFirst(group) {
    return [...group.tabs].reverse();
  }

  /** Every tab in the order the sidebar and the chip dropdowns list them:
   *  projects in tab-bar order, each project's members newest first. The
   *  order "go to tab N" and next / previous tab count in. */
  function listedTabs(tabs) {
    return groupTabs(tabs).flatMap(membersNewestFirst);
  }

  /** The "go to tab N" digit of each tab that has one: `Map<id, 1..9>`
   *  over the first nine of `listedTabs`. */
  function tabDigits(tabs) {
    const digits = new Map();
    listedTabs(tabs).slice(0, 9).forEach((tab, i) => digits.set(tab.id, i + 1));
    return digits;
  }

  /** The digits of a project shown as one row or chip: "3", or "3–5" (its
   *  members are contiguous in `listedTabs`); "" when none has a digit. */
  function groupDigits(group, digits) {
    const own = group.tabs.map(t => digits.get(t.id)).filter(Boolean);
    if (!own.length) return "";
    const lo = Math.min(...own), hi = Math.max(...own);
    return lo === hi ? String(lo) : `${lo}–${hi}`;
  }

  /** Ids of `groups` flattened in order, each group's members contiguous.
   *  `null` when that equals `tabs`' own order: nothing to write back. */
  function changedOrder(tabs, groups) {
    const ids = groups.flatMap(g => g.tabs.map(t => t.id));
    return ids.every((id, i) => id === tabs[i].id) ? null : ids;
  }

  /** Tab ids in the order that puts project `key` before (or, with `after`,
   *  behind) project `targetKey` in the tab bar (#40). Every group comes
   *  out contiguous, which `groupTabs` renders the same as before. `null`
   *  for an unknown key or when the order would not change. */
  function moveGroup(tabs, key, targetKey, after) {
    if (key === targetKey) return null;
    const groups = groupTabs(tabs);
    const from = groups.findIndex(g => g.key === key);
    if (from < 0 || !groups.some(g => g.key === targetKey)) return null;
    const [moved] = groups.splice(from, 1);
    const to = groups.findIndex(g => g.key === targetKey) + (after ? 1 : 0);
    groups.splice(to, 0, moved);
    return changedOrder(tabs, groups);
  }

  /** Tab ids in the order that puts tab `id` before (or, with `after`,
   *  behind) tab `targetId` of the same project, in registry order — the
   *  newest-first lists (`membersNewestFirst`) show it reversed (#40).
   *  `null` for unknown ids, tabs of different projects, or no change. */
  function moveMember(tabs, id, targetId, after) {
    if (id === targetId) return null;
    const groups = groupTabs(tabs);
    const group = groups.find(g => g.tabs.some(t => t.id === id));
    if (!group || !group.tabs.some(t => t.id === targetId)) return null;
    const members = group.tabs.filter(t => t.id !== id);
    const to = members.findIndex(t => t.id === targetId) + (after ? 1 : 0);
    members.splice(to, 0, group.tabs.find(t => t.id === id));
    group.tabs = members;
    return changedOrder(tabs, groups);
  }

  /** Tab ids with project `key` swapped one place left (`delta` -1) or right
   *  (+1) in the tab bar, for the keyboard move (#40); `null` at either end. */
  function shiftGroup(tabs, key, delta) {
    const groups = groupTabs(tabs);
    const neighbour = groups[groups.findIndex(g => g.key === key) + delta];
    if (!neighbour || !groups.some(g => g.key === key)) return null;
    return moveGroup(tabs, key, neighbour.key, delta > 0);
  }

  /** Whether `ids` is exactly the open tabs `openIds` in some order — each
   *  once, none missing or extra — i.e. a reorder `reorderTabs` may apply.
   *  A snapshot taken before a tab opened or closed is not. */
  function isReorderOf(ids, openIds) {
    const open = new Set(openIds);
    return ids.length === open.size && new Set(ids).size === ids.length && ids.every(id => open.has(id));
  }

  /** Label of a tab shown on its own, not inside a group (#46): `title` is
   *  the tab's renameable name; `prefix` is its project folder, or `null`
   *  while the name is still that folder (a fresh tab) or there is none. */
  function tabLabel(tab) {
    const folder = tab.path ? basename(tab.path) : "";
    return { prefix: folder && folder !== tab.name ? folder : null, title: tab.name };
  }

  /** The tab's own title, or null while it has none yet: a fresh tab is
   *  named after its folder (live.js `_tabNameFor`) until omp titles it.
   *  Every surface that names a tab (window title, sidebar row, tab bar)
   *  shows an untitled one the same way, so switching tabs never reads as
   *  a rename. */
  function tabTitle(tab) {
    if (!tab) return null;
    const folder = tab.path ? basename(tab.path) : "";
    return folder && tab.name === folder ? null : (tab.name || null);
  }

  /** Id of an open tab on `path` under `profile` — the active one if it
   *  qualifies, else the last — or `null`. */
  function findProjectTab(tabs, path, profile, activeId) {
    if (!path) return null;
    const want = normPath(path);
    const matches = tabs.filter(t => t.path && t.profile === profile && normPath(t.path) === want);
    if (!matches.length) return null;
    return matches.some(t => t.id === activeId) ? activeId : matches[matches.length - 1].id;
  }

  /** Id of the first open tab already running conversation `sessionFile`
   *  under `profile`, or `null`. */
  function findConversationTab(tabs, sessionFile, profile) {
    if (!sessionFile) return null;
    const want = normPath(sessionFile);
    const hit = tabs.find(t => t.sessionFile && t.profile === profile && normPath(t.sessionFile) === want);
    return hit ? hit.id : null;
  }

  /** Closed-tab stack for "Reopen closed tab" (newest last, at most
   *  `limit`). Only a tab with a conversation file can come back; closing
   *  the same conversation again moves it to the top instead of doubling. */
  function rememberClosed(stack, tab, limit = 10) {
    if (!tab?.sessionFile) return stack;
    const entry = { sessionFile: tab.sessionFile, cwd: tab.path ?? "", name: tab.name ?? null, profile: tab.profile };
    const want = normPath(entry.sessionFile);
    const rest = stack.filter(e => !(e.profile === entry.profile && normPath(e.sessionFile) === want));
    return [...rest, entry].slice(-limit);
  }

  /** `recents` minus projects already open under `profile`. */
  function recentRows(recents, tabs, profile) {
    return recents.filter(r => findProjectTab(tabs, r.path, profile, null) === null);
  }

  /** History-panel filter chips (issue #35): one per distinct folder among
   *  `sessions` (saved-session rows, one profile's, newest first),
   *  `[{ key, path, name, parent, sessions }]`, `key` being the folder's
   *  `normPath` — "" for sessions with no recorded cwd, named after their
   *  `project_name` — and `sessions` its rows in input order, so the chip's
   *  count and its filter are one grouping. `activeCwd`'s project leads even
   *  without a saved session; the rest follow their newest session. `parent`
   *  is set only when another chip has the same name; it is one level up, so
   *  two folders whose parents share a name too still look alike — the chip's
   *  tooltip has the full path. */
  function sessionProjects(sessions, activeCwd) {
    const projects = new Map();
    const projectOf = (path, fallbackName = "") => {
      const key = normPath(path);
      let project = projects.get(key);
      if (!project) {
        project = { key, path, name: path ? basename(path) : fallbackName, parent: "", sessions: [] };
        projects.set(key, project);
      }
      return project;
    };
    if (activeCwd) projectOf(activeCwd);
    for (const s of sessions) projectOf(s.cwd || "", s.project_name || "").sessions.push(s);
    const list = [...projects.values()];
    const nameCounts = new Map();
    for (const p of list) nameCounts.set(p.name, (nameCounts.get(p.name) || 0) + 1);
    for (const p of list) if (nameCounts.get(p.name) > 1) p.parent = parentName(p.path);
    return list;
  }

  /** What a relaunch needs to reopen `tabs` (issue #17), in tab order: each
   *  tab's folder, profile, conversation file and label, plus the index of
   *  the active tab (`null` when none is). The shape `open_tabs_save`
   *  takes; equal tab sets yield equal JSON, so it doubles as the change key. */
  // Run states a quit cuts short: a turn in flight, a retry wait or an open
  // question. "background" (only jobs left) is not one: the reply is done.
  const INTERRUPTIBLE = new Set(["running", "retrying", "waiting-user"]);
  /** Whether the tab (a `_sessionsView` entry) is mid-turn: saved as
   *  `busy` so the next launch can pick the turn up again. */
  const interruptedByQuit = t => !!t.sessionFile && INTERRUPTIBLE.has(t.runState);
  /** The prompt sent to a tab that was mid-turn when the app closed. */
  const RESUME_PROMPT = "The app was closed while you were working on this. Continue from where you stopped.";

  function tabLayout(tabs, activeId) {
    const active = tabs.findIndex(t => t.id === activeId);
    return {
      tabs: tabs.map(t => ({
        path: t.path || "",
        profile: t.profile ?? null,
        sessionFile: t.sessionFile || null,
        name: t.name || null,
        sourceRepo: t.sourceRepo || null,
        worktreeBranch: t.worktreeBranch || null,
        busy: interruptedByQuit(t),
      })),
      active: active < 0 ? null : active,
    };
  }

  /** `_startProjectSession` arguments reopening saved tab `tab`: a
   *  conversation resumes under its saved label; a tab without one is a
   *  fresh tab on its folder, unnamed (a saved label would be the title of
   *  a conversation no longer there). Fallback names and styling are
   *  `_startProjectSession`'s, as for any other open. */
  function restoreSpec(tab) {
    const resume = tab.sessionFile || null;
    return {
      cwd: tab.path || "",
      resume,
      name: (resume && tab.name) || null,
      // No saved profile is the built-in one: the tab must record the
      // profile its process actually runs under.
      profile: tab.profile || DEFAULT_PROFILE_ID,
      // Only a conversation that is still on disk can be picked up again.
      resumeTurn: !!(resume && tab.busy),
      sourceRepo: tab.sourceRepo || null,
      worktreeBranch: tab.worktreeBranch || null,
    };
  }

  const FOLDED_TAB_GROUPS_KEY = "omp-desktop:folded-tab-groups";
  const FOLDED_PROJECT_GROUPS_KEY = "omp-desktop:folded-project-groups";
  const MAX_FOLDED_GROUPS = 200;

  /** Parses the stored folded project keys (`localStorage` JSON array of
   *  group keys) into `{ [key]: true }`. Ephemeral `tab:` keys and invalid
   *  entries are dropped; capped at MAX_FOLDED_GROUPS. */
  function parseFoldedGroups(raw) {
    if (!raw || typeof raw !== "string") return {};
    let parsed;
    try { parsed = JSON.parse(raw); } catch { return {}; }
    if (!Array.isArray(parsed)) return {};
    const out = {};
    let count = 0;
    for (const key of parsed) {
      if (typeof key !== "string" || !key || key.startsWith("tab:") || out[key]) continue;
      out[key] = true;
      count++;
      if (count >= MAX_FOLDED_GROUPS) break;
    }
    return out;
  }

  function serializeFoldedGroups(folded) {
    const keys = [];
    for (const key of Object.keys(folded || {})) {
      if (!folded[key] || typeof key !== "string" || key.startsWith("tab:")) continue;
      keys.push(key);
      if (keys.length >= MAX_FOLDED_GROUPS) break;
    }
    return JSON.stringify(keys);
  }

  /** Toggles `key` in a `{ [key]: true }` fold map without mutating it.
   *  Pathless `tab:` keys never group and are ignored. */
  function toggleFoldedGroup(folded, key) {
    const base = folded || {};
    if (typeof key !== "string" || !key || key.startsWith("tab:")) return base;
    if (base[key]) {
      const next = { ...base };
      delete next[key];
      return next;
    }
    return { ...base, [key]: true };
  }

  /** Clears folded state for any project that had ≥2 tabs in `prevTabs` and
   *  now has ≤1 in `nextTabs`. Using the transition instead of "currently ≤1"
   *  keeps startup restore (0 → 1 → 2) from clearing persisted folds while
   *  the first tab lands, and still resets a project if the user closes it
   *  down to one tab so a later second tab opens unfolded. */
  function pruneFoldedGroups(folded, prevTabs, nextTabs) {
    const base = folded || {};
    if (!Object.keys(base).length) return base;
    const prevMulti = new Set(groupTabs(prevTabs || []).filter(g => g.tabs.length > 1).map(g => g.key));
    if (!prevMulti.size) return base;
    const nextMulti = new Set(groupTabs(nextTabs || []).filter(g => g.tabs.length > 1).map(g => g.key));
    let next = null;
    for (const key of prevMulti) {
      if (base[key] && !nextMulti.has(key)) {
        if (!next) next = { ...base };
        delete next[key];
      }
    }
    return next || base;
  }

  window.OMP_PROJECT_NAV = {
    normPath,
    basename,
    parentName,
    groupKey,
    groupTabs,
    groupRunState,
    groupTarget,
    membersNewestFirst,
    listedTabs,
    tabDigits,
    groupDigits,
    moveGroup,
    moveMember,
    shiftGroup,
    isReorderOf,
    tabLabel,
    tabTitle,
    findProjectTab,
    findConversationTab,
    rememberClosed,
    recentRows,
    sessionProjects,
    tabLayout,
    restoreSpec,
    RESUME_PROMPT,
    FOLDED_TAB_GROUPS_KEY,
    FOLDED_PROJECT_GROUPS_KEY,
    parseFoldedGroups,
    serializeFoldedGroups,
    toggleFoldedGroup,
    pruneFoldedGroups,
  };
})();
