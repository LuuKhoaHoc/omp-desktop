#!/usr/bin/env node
// Regression script for src/app/project-nav.js — project grouping and
// focus-existing lookups behind the grouped tab bar and project sidebar
// (issue #27).
// Run: node tests/test-project-nav.mjs

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root  = join(dirname(fileURLToPath(import.meta.url)), "..");
const src   = readFileSync(join(root, "src/app/project-nav.js"), "utf8");
const win   = { DEFAULT_PROFILE_ID: "default" }; // app/constants.js
// eslint-disable-next-line no-new-func
new Function("window", src)(win);
const N = win.OMP_PROJECT_NAV;

let passed = 0;
function check(label, fn) {
  try {
    fn();
  } catch (err) {
    console.error(`FAILED: ${label}`);
    throw err;
  }
  passed++;
}

const tab = (id, path, extra = {}) => ({ id, name: id, path, profile: "default", runState: "idle", ...extra });

// ── normPath ──────────────────────────────────────────────────────────────

check("Windows drive paths compare case- and separator-insensitively", () => {
  assert.equal(N.normPath("C:\\Repo\\"), N.normPath("c:/repo"));
});

check("a drive root keeps comparing equal with and without its slash", () => {
  assert.equal(N.normPath("C:\\"), N.normPath("c:"));
});

check("UNC paths are case-insensitive", () => {
  assert.equal(N.normPath("\\\\Server\\Share"), N.normPath("//server/share/"));
});

check("POSIX paths stay case-sensitive", () => {
  assert.notEqual(N.normPath("/Home/x"), N.normPath("/home/x"));
});

check("the POSIX root survives trailing-slash stripping", () => {
  assert.equal(N.normPath("/"), "/");
});

// ── basename ──────────────────────────────────────────────────────────────

check("basename keeps the original case of either separator style", () => {
  assert.equal(N.basename("C:\\Users\\Me\\MyRepo\\"), "MyRepo");
  assert.equal(N.basename("/home/apoc/devel/omp-desktop"), "omp-desktop");
});

check("parentName is the containing folder, empty without one", () => {
  assert.equal(N.parentName("/home/apoc/devel/dotfiles/"), "devel");
  assert.equal(N.parentName("C:\\Users\\Me\\MyRepo"), "Me");
  assert.equal(N.parentName("/srv"), "");
  assert.equal(N.parentName(""), "");
});

// ── groupTabs ─────────────────────────────────────────────────────────────

check("the same folder under two profiles is two groups", () => {
  const groups = N.groupTabs([tab("a", "/p"), tab("b", "/p", { profile: "work" })]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(g => g.profile), ["default", "work"]);
});

check("trailing-slash and backslash spellings of one folder share a group", () => {
  const groups = N.groupTabs([tab("a", "C:\\repo"), tab("b", "c:/Repo/"), tab("c", "C:\\REPO\\")]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].tabs.map(t => t.id), ["a", "b", "c"]);
  assert.equal(groups[0].name, "repo");
});

check("pathless tabs never merge, and keep their own name", () => {
  const groups = N.groupTabs([tab("a", null, { name: "new session" }), tab("b", "")]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, "new session");
  assert.equal(groups[0].path, null);
});

check("group order follows each project's first appearance", () => {
  const groups = N.groupTabs([tab("a", "/x"), tab("b", "/y"), tab("c", "/x"), tab("d", "/z")]);
  assert.deepEqual(groups.map(g => g.name), ["x", "y", "z"]);
  assert.deepEqual(groups[0].tabs.map(t => t.id), ["a", "c"]);
});

// ── groupRunState / groupTarget ───────────────────────────────────────────

check("run state priority is failed > waiting-user > retrying > running > background > idle", () => {
  const states = ["idle", "background", "running", "retrying", "waiting-user", "failed"];
  for (let i = 0; i < states.length; i++) {
    const tabs = states.slice(0, i + 1).map((s, j) => tab(`t${j}`, "/p", { displayRunState: s }));
    // Winner last, then first: a "first non-idle wins" scan fails one of the two.
    assert.equal(N.groupRunState(tabs), states[i]);
    assert.equal(N.groupRunState([...tabs].reverse()), states[i]);
  }
  const mixed = ["running", "failed", "waiting-user", "background"].map((s, j) => tab(`m${j}`, "/p", { displayRunState: s }));
  assert.equal(N.groupRunState(mixed), "failed");
  assert.equal(N.groupRunState([tab("b", "/p", { displayRunState: "background" }), tab("r", "/p", { displayRunState: "running" })]), "running");
  assert.equal(N.groupRunState([tab("a", "/p", { displayRunState: undefined })]), "idle");
});

check("groupTarget prefers the active member, else the last one", () => {
  const [group] = N.groupTabs([tab("a", "/p"), tab("b", "/p"), tab("c", "/p")]);
  assert.equal(N.groupTarget(group, "b"), "b");
  assert.equal(N.groupTarget(group, "elsewhere"), "c");
});

check("membersNewestFirst lists the newest-opened member first, without reordering the group", () => {
  const [group] = N.groupTabs([tab("a", "/p"), tab("b", "/p"), tab("c", "/p")]);
  assert.deepEqual(N.membersNewestFirst(group).map(t => t.id), ["c", "b", "a"]);
  assert.deepEqual(group.tabs.map(t => t.id), ["a", "b", "c"]);
  // The top row is what a click on the chip selects when no member is active.
  assert.equal(N.membersNewestFirst(group)[0].id, N.groupTarget(group, "elsewhere"));
});

// ── moveGroup / moveMember / shiftGroup (reorder, #40) ────────────────────

const ids = list => list.map(t => t.id);
// Registry with project /p split by /q's tab: a1 q a2 r.
const split = () => [tab("a1", "/p"), tab("q", "/q"), tab("a2", "/p"), tab("r", "/r")];
const keyOf = id => N.groupKey(split().find(t => t.id === id));

check("moveGroup moves a whole project, members contiguous and in order", () => {
  // Tab bar shows [p q r]; p goes behind r.
  assert.deepEqual(N.moveGroup(split(), keyOf("a1"), keyOf("r"), true), ["q", "r", "a1", "a2"]);
  // r goes in front of q.
  assert.deepEqual(N.moveGroup(split(), keyOf("r"), keyOf("q"), false), ["a1", "a2", "r", "q"]);
});

check("moveGroup reports a drop next to itself, or an unknown project, as no change", () => {
  const tabs = [tab("a", "/p"), tab("b", "/q")];
  const [p, q] = tabs.map(N.groupKey);
  assert.equal(N.moveGroup(tabs, p, p, false), null);
  assert.equal(N.moveGroup(tabs, p, q, false), null);
  assert.equal(N.moveGroup(tabs, p, "missing", false), null);
  assert.equal(N.moveGroup(tabs, "missing", q, true), null);
});

check("moveGroup's result renders the moved project where it was dropped", () => {
  const order = N.moveGroup(split(), keyOf("r"), keyOf("a1"), false);
  const byId = new Map(split().map(t => [t.id, t]));
  assert.deepEqual(N.groupTabs(order.map(id => byId.get(id))).map(g => g.key), [keyOf("r"), keyOf("a1"), keyOf("q")]);
});

check("moveMember reorders within a project and keeps the others in place", () => {
  assert.deepEqual(N.moveMember(split(), "a2", "a1", false), ["a2", "a1", "q", "r"]);
  assert.deepEqual(N.moveMember(split(), "a1", "a2", true), ["a2", "a1", "q", "r"]);
});

check("moveMember never moves a tab into another project", () => {
  assert.equal(N.moveMember(split(), "a1", "q", false), null);
  assert.equal(N.moveMember(split(), "a1", "missing", false), null);
  assert.equal(N.moveMember(split(), "a1", "a1", true), null);
});

check("a newest-first drop above a row is a registry move behind it", () => {
  // Dropdown shows [c b a]; dropping a above c must list [a c b].
  const tabs = [tab("a", "/p"), tab("b", "/p"), tab("c", "/p")];
  const order = N.moveMember(tabs, "a", "c", true);
  const byId = new Map(tabs.map(t => [t.id, t]));
  const [group] = N.groupTabs(order.map(id => byId.get(id)));
  assert.deepEqual(ids(N.membersNewestFirst(group)), ["a", "c", "b"]);
});

check("shiftGroup swaps with the neighbouring project and stops at either end", () => {
  assert.deepEqual(N.shiftGroup(split(), keyOf("q"), -1), ["q", "a1", "a2", "r"]);
  assert.deepEqual(N.shiftGroup(split(), keyOf("q"), 1), ["a1", "a2", "r", "q"]);
  assert.equal(N.shiftGroup(split(), keyOf("a1"), -1), null);
  assert.equal(N.shiftGroup(split(), keyOf("r"), 1), null);
  assert.equal(N.shiftGroup(split(), "missing", 1), null);
});

check("isReorderOf accepts only the open tabs, each once", () => {
  const open = ["a", "b", "c"];
  assert.equal(N.isReorderOf(["c", "a", "b"], open), true);
  // A snapshot from before a tab closed, or before one opened.
  assert.equal(N.isReorderOf(["c", "a", "b", "d"], open), false);
  assert.equal(N.isReorderOf(["c", "a"], open), false);
  // Same length, but a duplicate would drop "b" from the registry.
  assert.equal(N.isReorderOf(["a", "a", "c"], open), false);
  assert.equal(N.isReorderOf(["a", "x", "c"], open), false);
});

// ── tabLabel ──────────────────────────────────────────────────────────────

check("tabLabel prefixes a renamed tab with its project folder", () => {
  assert.deepEqual(N.tabLabel(tab("a", "/home/me/omp-desktop", { name: "fix tab close" })),
    { prefix: "omp-desktop", title: "fix tab close" });
  assert.equal(N.tabLabel(tab("a", "C:\\Repo\\", { name: "x" })).prefix, "Repo");
});

check("tabLabel has no prefix while the title is the folder name, or without a folder", () => {
  assert.equal(N.tabLabel(tab("a", "/home/me/omp-desktop", { name: "omp-desktop" })).prefix, null);
  assert.equal(N.tabLabel(tab("a", "", { name: "resumed" })).prefix, null);
  assert.equal(N.tabLabel(tab("a", null, { name: "new session" })).prefix, null);
  // A fresh tab is named `basename(path)` (live.js `_tabNameFor`), also for
  // a drive root or a trailing separator, which a split-and-pop would not.
  for (const p of ["C:\\", "C:\\Repo\\", "/x/"]) {
    assert.equal(N.tabLabel(tab("a", p, { name: N.basename(p) })).prefix, null, p);
  }
});

// ── findProjectTab ────────────────────────────────────────────────────────

check("findProjectTab prefers the active tab, else the last match", () => {
  const tabs = [tab("a", "/p"), tab("b", "/p"), tab("c", "/q")];
  assert.equal(N.findProjectTab(tabs, "/p/", "default", "a"), "a");
  assert.equal(N.findProjectTab(tabs, "/p", "default", "c"), "b");
});

check("findProjectTab ignores tabs of another profile, and an empty path", () => {
  const tabs = [tab("a", "/p", { profile: "work" }), tab("b", null)];
  assert.equal(N.findProjectTab(tabs, "/p", "default", "a"), null);
  assert.equal(N.findProjectTab(tabs, "", "default", "b"), null);
});

// ── rememberClosed ────────────────────────────────────────────────────────

check("rememberClosed keeps resumable tabs, newest last, deduped, capped", () => {
  const tab = (f, profile = "default") => ({ id: f, sessionFile: f, path: "/p", name: `t${f}`, profile });
  let st = N.rememberClosed([], { id: "x", sessionFile: null, path: "/p", profile: "default" });
  assert.deepEqual(st, []);
  st = N.rememberClosed(st, tab("/s/1.jsonl"));
  st = N.rememberClosed(st, tab("/s/2.jsonl"));
  st = N.rememberClosed(st, tab("/s/1.jsonl"));
  assert.deepEqual(st.map(e => e.sessionFile), ["/s/2.jsonl", "/s/1.jsonl"]);
  assert.deepEqual(st[1], { sessionFile: "/s/1.jsonl", cwd: "/p", name: "t/s/1.jsonl", profile: "default" });
  st = N.rememberClosed(st, tab("/s/1.jsonl", "work"));
  assert.equal(st.length, 3);
  for (let i = 0; i < 20; i++) st = N.rememberClosed(st, tab(`/s/n${i}.jsonl`), 10);
  assert.equal(st.length, 10);
  assert.equal(st[9].sessionFile, "/s/n19.jsonl");
});

// ── findConversationTab ───────────────────────────────────────────────────

check("findConversationTab matches the session file within the profile", () => {
  const tabs = [
    tab("a", "/p", { sessionFile: "/s/1.jsonl", profile: "work" }),
    tab("b", "/p", { sessionFile: "/s/1.jsonl" }),
    tab("c", "/p", { sessionFile: null }),
  ];
  assert.equal(N.findConversationTab(tabs, "/s/1.jsonl", "default"), "b");
  assert.equal(N.findConversationTab(tabs, "/s/2.jsonl", "default"), null);
});

check("findConversationTab never matches a falsy session file", () => {
  const tabs = [tab("a", "/p", { sessionFile: null }), tab("b", "/p", { sessionFile: "" })];
  assert.equal(N.findConversationTab(tabs, null, "default"), null);
  assert.equal(N.findConversationTab(tabs, "", "default"), null);
});

// ── recentRows ────────────────────────────────────────────────────────────

check("recentRows drops projects open in the same profile only", () => {
  const recents = [{ path: "/open" }, { path: "/closed" }, { path: "/other-profile" }];
  const tabs = [tab("a", "/open/"), tab("b", "/other-profile", { profile: "work" })];
  assert.deepEqual(N.recentRows(recents, tabs, "default").map(r => r.path), ["/closed", "/other-profile"]);
});

// ── sessionProjects (history filter, #35) ─────────────────────────────────

const saved = cwd => ({ cwd, project_name: cwd ? N.basename(cwd) : "Default" });

check("every distinct folder gets a chip with its sessions, in order of its newest session", () => {
  // Input order differs from both name and count order, so neither sort passes.
  const rows = [saved("C:\\c"), saved("c:/a/"), saved("C:\\b"), saved("C:\\a"), saved("C:\\A")];
  const chips = N.sessionProjects(rows, null);
  assert.deepEqual(chips.map(c => [c.name, c.sessions.length]), [["c", 1], ["a", 3], ["b", 1]]);
  assert.equal(chips[1].key, N.normPath("C:\\a"));
  // The chip's rows are its filter: the same objects, in input order.
  assert.ok(chips[1].sessions.every((s, i) => s === [rows[1], rows[3], rows[4]][i]));
});

check("the active project leads, and keeps a chip without saved sessions", () => {
  assert.deepEqual(
    N.sessionProjects([saved("/x"), saved("/y")], "/y/").map(c => [c.name, c.sessions.length]),
    [["y", 1], ["x", 1]],
  );
  assert.deepEqual(N.sessionProjects([saved("/x")], "/new").map(c => [c.name, c.sessions.length]), [["new", 0], ["x", 1]]);
});

check("POSIX folders differing only in case stay separate chips", () => {
  assert.equal(N.sessionProjects([saved("/Home/x"), saved("/home/x")], null).length, 2);
});

check("sessions without a cwd share one chip named by the backend", () => {
  const chips = N.sessionProjects([saved(""), saved(undefined)], null);
  assert.deepEqual(chips.map(c => [c.key, c.name, c.sessions.length]), [["", "Default", 2]]);
});

check("only same-named chips carry their parent folder", () => {
  const chips = N.sessionProjects([saved("/w/app"), saved("/v/app"), saved("/w/lib")], null);
  assert.deepEqual(chips.map(c => c.parent), ["w", "v", ""]);
});

// ── tabLayout / restoreSpec (reopen tabs on relaunch, #17) ───────────────

check("tabLayout keeps tab order and points at the active tab", () => {
  const tabs = [
    tab("a", "/a", { sessionFile: "/s/a.jsonl", name: "Fix login" }),
    tab("b", "", { profile: "work", sessionFile: null }),
  ];
  assert.deepEqual(N.tabLayout(tabs, "b"), {
    tabs: [
      { path: "/a", profile: "default", sessionFile: "/s/a.jsonl", name: "Fix login", sourceRepo: null, worktreeBranch: null, busy: false },
      { path: "", profile: "work", sessionFile: null, name: "b", sourceRepo: null, worktreeBranch: null, busy: false },
    ],
    active: 1,
  });
});

check("tabLayout has no active index without an active tab", () => {
  assert.equal(N.tabLayout([tab("a", "/a")], null).active, null);
  assert.equal(N.tabLayout([tab("a", "/a")], "closed").active, null);
});

check("tabLayout is insensitive to per-tab state that a relaunch cannot restore", () => {
  const a = tab("a", "/a", { branch: "main", runState: "idle", sessionFile: "/s/a.jsonl" });
  const b = tab("a", "/a", { branch: "dev", runState: "background", sessionFile: "/s/a.jsonl" });
  assert.equal(JSON.stringify(N.tabLayout([a], "a")), JSON.stringify(N.tabLayout([b], "a")));
});

check("tabLayout marks a conversation cut off mid-turn, and restoreSpec asks to continue it", () => {
  for (const runState of ["running", "retrying", "waiting-user"]) {
    const [t] = N.tabLayout([tab("a", "/a", { runState, sessionFile: "/s/a.jsonl" })], "a").tabs;
    assert.equal(t.busy, true, runState);
    assert.equal(N.restoreSpec(t).resumeTurn, true, runState);
  }
  for (const runState of ["idle", "background", "failed"]) {
    assert.equal(N.tabLayout([tab("a", "/a", { runState, sessionFile: "/s/a.jsonl" })], "a").tabs[0].busy, false, runState);
  }
  // Nothing on disk to continue: a busy fresh tab is not resumed.
  assert.equal(N.tabLayout([tab("a", "/a", { runState: "running" })], "a").tabs[0].busy, false);
  assert.equal(N.restoreSpec({ path: "/a", busy: true, sessionFile: null }).resumeTurn, false);
  assert.equal(N.restoreSpec({ path: "/a", sessionFile: "/s/a.jsonl" }).resumeTurn, false);
});

check("restoreSpec resumes a conversation under its saved label", () => {
  const spec = N.restoreSpec({ path: "/a", profile: "work", sessionFile: "/s/a.jsonl", name: "Fix login" });
  assert.deepEqual(spec, {
    cwd: "/a", resume: "/s/a.jsonl", name: "Fix login", profile: "work", resumeTurn: false,
    sourceRepo: null, worktreeBranch: null,
  });
});

check("worktree metadata survives layout save and restore without changing project path", () => {
  const original = tab("w", "/app/worktrees/repo/issue-1", {
    sourceRepo: "/projects/app", worktreeBranch: "omp/app-issue-1",
  });
  const [saved] = N.tabLayout([original], "w").tabs;
  assert.equal(saved.path, "/app/worktrees/repo/issue-1");
  assert.equal(saved.sourceRepo, "/projects/app");
  assert.equal(saved.worktreeBranch, "omp/app-issue-1");
  assert.deepEqual(N.restoreSpec(saved), {
    cwd: saved.path, resume: null, name: null, profile: "default", resumeTurn: false,
    sourceRepo: "/projects/app", worktreeBranch: "omp/app-issue-1",
  });
});

check("restoreSpec leaves an unlabeled conversation's name to the spawn's fallback", () => {
  assert.equal(N.restoreSpec({ path: "/a", sessionFile: "/s/a.jsonl", name: null }).name, null);
});

check("restoreSpec opens a fresh, unnamed tab on the folder when there is no conversation", () => {
  const spec = N.restoreSpec({ path: "/a", profile: null, sessionFile: null, name: "Old title" });
  assert.deepEqual(spec, {
    cwd: "/a", resume: null, name: null, profile: "default", resumeTurn: false,
    sourceRepo: null, worktreeBranch: null,
  });
});

// ── Listed order and "go to tab N" digits ─────────────────────────────────

check("listedTabs follows the sidebar: projects in bar order, members newest first", () => {
  // Registry order interleaves two projects; a2 is /a's newest conversation.
  const tabs = [tab("a1", "/a"), tab("b1", "/b"), tab("a2", "/a"), tab("loose", null), tab("a3", "/a")];
  assert.deepEqual(N.listedTabs(tabs).map(t => t.id), ["a3", "a2", "a1", "b1", "loose"]);
});

check("tabDigits numbers the first nine listed tabs, and no more", () => {
  const tabs = [tab("a1", "/a"), tab("b1", "/b"), tab("a2", "/a")];
  assert.deepEqual([...N.tabDigits(tabs)], [["a2", 1], ["a1", 2], ["b1", 3]]);
  const many = Array.from({ length: 11 }, (_, i) => tab(`t${i}`, `/p${i}`));
  const digits = N.tabDigits(many);
  assert.equal(digits.size, 9);
  assert.equal(digits.get("t8"), 9);
  assert.equal(digits.has("t9"), false);
});

check("groupDigits: one digit, a range, a range cut at nine, or nothing", () => {
  const tabs = [tab("s", "/s"), ...Array.from({ length: 7 }, (_, i) => tab(`a${i}`, "/a")), ...Array.from({ length: 3 }, (_, i) => tab(`b${i}`, "/b")), tab("z", "/z")];
  const digits = N.tabDigits(tabs);
  const [s, a, b, z] = N.groupTabs(tabs);
  assert.equal(N.groupDigits(s, digits), "1");
  assert.equal(N.groupDigits(a, digits), "2–8");
  assert.equal(N.groupDigits(b, digits), "9", "only its newest member is within reach");
  assert.equal(N.groupDigits(z, digits), "");
});

// ── Folded tab-bar project clusters ─────────────────────────────────────────

check("parseFoldedGroups accepts non-empty folder keys, drops tab: keys and caps entries", () => {
  assert.deepEqual(N.parseFoldedGroups(null), {});
  assert.deepEqual(N.parseFoldedGroups("not json"), {});
  assert.deepEqual(N.parseFoldedGroups("{}"), {});
  assert.deepEqual(
    N.parseFoldedGroups(JSON.stringify(["default|/a", "", 42, "tab:s1", "default|/a", "work|/b"])),
    { "default|/a": true, "work|/b": true },
  );
  const many = Array.from({ length: 250 }, (_, i) => `default|/p${i}`);
  assert.equal(Object.keys(N.parseFoldedGroups(JSON.stringify(many))).length, 200);
});

check("serializeFoldedGroups writes only truthy non-ephemeral keys", () => {
  assert.equal(
    N.serializeFoldedGroups({ "default|/a": true, "default|/b": false, "tab:s1": true, "work|/c": true }),
    JSON.stringify(["default|/a", "work|/c"]),
  );
  assert.equal(N.serializeFoldedGroups({}), "[]");
});

check("project sidebar fold state round-trips under its own storage key", () => {
  assert.notEqual(N.FOLDED_PROJECT_GROUPS_KEY, N.FOLDED_TAB_GROUPS_KEY);
  const stored = N.serializeFoldedGroups({ "default|/a": true, "work|/b": true });
  assert.deepEqual(N.parseFoldedGroups(stored), { "default|/a": true, "work|/b": true });
});

check("project sidebar fold state ignores malformed JSON and invalid stored entries", () => {
  assert.deepEqual(N.parseFoldedGroups("{broken"), {});
  assert.deepEqual(N.parseFoldedGroups(JSON.stringify(["default|/a", null, 7, "", "tab:temporary"])),
    { "default|/a": true });
});

check("toggleFoldedGroup flips a project key cleanly and ignores ephemeral tab: keys", () => {
  const f1 = N.toggleFoldedGroup({}, "default|/a");
  assert.deepEqual(f1, { "default|/a": true });
  const f2 = N.toggleFoldedGroup(f1, "default|/a");
  assert.deepEqual(f2, {});
  assert.equal(N.toggleFoldedGroup(f1, "tab:s1"), f1);
});

check("pruneFoldedGroups clears a key only when a multi-tab project drops to <=1 tab", () => {
  const folded = { "default|/a": true, "default|/b": true };
  // Startup restore (0 -> 1 -> 2): never clears before tab 2 lands.
  assert.equal(N.pruneFoldedGroups(folded, [], [tab("a1", "/a")]), folded);
  assert.equal(N.pruneFoldedGroups(folded, [tab("a1", "/a")], [tab("a1", "/a"), tab("a2", "/a")]), folded);
  // Closing 1 of 3 keeps the group multi-tab, so fold stays.
  const threeA = [tab("a1", "/a"), tab("a2", "/a"), tab("a3", "/a"), tab("b1", "/b"), tab("b2", "/b")];
  const twoA = [tab("a1", "/a"), tab("a2", "/a"), tab("b1", "/b"), tab("b2", "/b")];
  assert.equal(N.pruneFoldedGroups(folded, threeA, twoA), folded);
  // Closing 1 of 2 drops /a below multi-tab, clearing only /a while /b stays folded.
  const oneA = [tab("a1", "/a"), tab("b1", "/b"), tab("b2", "/b")];
  assert.deepEqual(N.pruneFoldedGroups(folded, twoA, oneA), { "default|/b": true });
});

// ── tabTitle ──────────────────────────────────────────────────────────────

check("tabTitle is null while a tab still carries its folder's name", () => {
  assert.equal(N.tabTitle(tab("a", "/home/me/erp-admin", { name: "erp-admin" })), null);
  assert.equal(N.tabTitle(tab("a", "C:\\Repo\\", { name: "Repo" })), null);
  assert.equal(N.tabTitle(null), null);
});

check("tabTitle returns the conversation title once named, or a folderless tab's name", () => {
  assert.equal(N.tabTitle(tab("a", "/home/me/erp-admin", { name: "Implement Issue 74" })), "Implement Issue 74");
  assert.equal(N.tabTitle(tab("a", "", { name: "resumed" })), "resumed");
  assert.equal(N.tabTitle(tab("a", "/home/me/erp-admin", { name: "" })), null);
});

console.log(`project-nav: ${passed} checks passed`);
