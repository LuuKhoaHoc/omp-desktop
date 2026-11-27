/* ═════════════════════════════════════════════════════════════════════
   project-sidebar.jsx — left project navigator (issue #27)

   `open`: every tab, grouped by project (folder + profile) exactly like the
   tab bar (`OMP_PROJECT_NAV.groupTabs`), multi-tab projects expandable.
   `recent`: recently opened folders of the active profile that have no
   open tab — computed by the caller (`recentRows`), since only it knows
   the active profile. Rows are containers; the click targets inside them
   are real buttons, so every action is keyboard-reachable.
   ═════════════════════════════════════════════════════════════════════ */

const { Icon, TabRunDot, TabLabel, TabNumber, RenameField } = window;
const {
  groupTabs, groupRunState, groupDigits, tabDigits, membersNewestFirst, basename, parentName, tabTitle: _psbTabTitle,
  FOLDED_PROJECT_GROUPS_KEY, parseFoldedGroups, serializeFoldedGroups, toggleFoldedGroup,
} = window.OMP_PROJECT_NAV;

function ProjectSidebar({
  tabs, activeId, recents, profileLabel, projectAppearances,
  onSelectTab, onCloseTab, onRenameTab, onNewInProject, onOpenRecent, onForgetRecent,
  onOpenFolder, onReorder, footer = null, style,
}) {
  // Project keys are stable across tab/app switches; keep them separate from
  // the tab bar's own folded-group preference.
  const [collapsed, setCollapsed] = React.useState(() => {
    try { return parseFoldedGroups(localStorage.getItem(FOLDED_PROJECT_GROUPS_KEY)); }
    catch { return {}; }
  });
  React.useEffect(() => {
    try {
      const raw = serializeFoldedGroups(collapsed);
      if (raw === "[]") localStorage.removeItem(FOLDED_PROJECT_GROUPS_KEY);
      else localStorage.setItem(FOLDED_PROJECT_GROUPS_KEY, raw);
    } catch (_) { /* private mode / quota */ }
  }, [collapsed]);
  const toggle = key => setCollapsed(c => toggleFoldedGroup(c, key));
  // Tab whose name is being edited inline (#32). Starting selects it, the
  // same as the first click of a double-click does.
  const [renaming, setRenaming] = React.useState(null);
  const startRename = id => { onSelectTab(id); setRenaming(id); };
  const renameField = t => (
    <RenameField value={t.name}
      onCommit={name => onRenameTab(t.id, name)}
      onClose={() => setRenaming(null)} />
  );
  // A row's icon action (new conversation, rename, close, forget recent).
  const actButton = (title, icon, size, onClick) => (
    <button className="psb-act" title={title} onClick={onClick}>
      <Icon name={icon} size={size} />
    </button>
  );
  const renameButton = t => actButton(OMP_TR("rename conversation"), "edit", 10, () => startRename(t.id));
  const closeButton = id => actButton(OMP_TR("close tab"), "close", 9, () => onCloseTab(id));
  const groups = groupTabs(tabs);
  // Each tab's "go to tab N" number, shown while that chord's modifier is
  // held; a folded project shows its members' range.
  const digits = tabDigits(tabs);
  // Drag to reorder (#40), the same lists as the tab bar's: projects (a
  // project's rows move as one block), and members within their project.
  const reorder = window.useDragReorder(onReorder);

  return (
    <aside className="project-sidebar" style={style} aria-label={OMP_TR("projects")}>
      <div className="psb-head">
        <span>{OMP_TR("projects")}</span>
        <button className="psb-act psb-head-act" title={OMP_TR("open folder…")} aria-label={OMP_TR("open folder…")} onClick={onOpenFolder}>
          <Icon name="plus" size={11} />
        </button>
      </div>

      <div className="psb-scroll" onPointerDown={reorder.onPointerDown}>
        <div className="psb-section">{OMP_TR("open tabs")}</div>
        {groups.length === 0 && <div className="psb-empty">{OMP_TR("no open tabs")}</div>}
        {groups.map(group => {
          const multi = group.tabs.length > 1;
          const expanded = multi && !collapsed[group.key];
          const containsActive = group.tabs.some(t => t.id === activeId);
          const profile = profileLabel(group.profile);
          const editing = !multi && renaming === group.tabs[0].id;
          const appearance = window.OMP_PROJECT_APPEARANCE.forProject(projectAppearances, group.path);
          const folderColor = appearance?.accent || (containsActive ? "var(--accent)" : "var(--fg-4)");
          const folderIcon = <Icon name="folder" size={11} color={folderColor} />;
          // Single-tab cards show `folder · title` (#46), which ellipsizes.
          // The tooltip keeps the full title plus folder path; multi-tab
          // project rows still tip the path (member rows tip each tab name).
          const cardTip = multi
            ? (group.path || group.name)
            : [group.tabs[0].name, group.path].filter(Boolean).join("\n");
          const members = `members:${group.key}`;
          return (
            <div key={group.key} {...reorder.itemProps("projects", group.key, "y")}
              className={`psb-group${reorder.dropClass("projects", group.key)}`}>
              {/* A multi-tab project row is only highlighted through its
                  active member row, as in the mockup; a single-tab one is
                  that tab. */}
              <div className={`psb-row psb-project ${containsActive && !expanded ? "active" : ""}`}>
                {multi ? (
                  <button className="psb-main" title={cardTip} aria-expanded={expanded}
                    onClick={() => toggle(group.key)}>
                    <span className={`psb-chev ${expanded ? "open" : ""}`} aria-hidden="true">
                      <Icon name="chevR" size={10} />
                    </span>
                    {folderIcon}
                    <span className="psb-name">{group.name}</span>
                    {profile && (
                      <span className="chip muted tab-profile" title={`${OMP_TR("profile:")} ${profile}`}>{profile}</span>
                    )}
                    <TabRunDot state={groupRunState(group.tabs)} />
                    {!expanded && <TabNumber label={groupDigits(group, digits)} />}
                    <span className="tab-count psb-count">{group.tabs.length}</span>
                  </button>
                ) : (
                  <>
                    <span className="psb-chev-spacer" />
                    {editing ? (
                      <div className="psb-main psb-editing">
                        {folderIcon}
                        {renameField(group.tabs[0])}
                      </div>
                    ) : (
                      <button className="psb-main" title={cardTip}
                        onClick={() => onSelectTab(group.tabs[0].id)}
                        onDoubleClick={() => startRename(group.tabs[0].id)}>
                        {folderIcon}
                        <TabLabel tab={group.tabs[0]} className="psb-name" />
                        {profile && (
                          <span className="chip muted tab-profile" title={`${OMP_TR("profile:")} ${profile}`}>{profile}</span>
                        )}
                        <TabRunDot state={group.tabs[0].displayRunState} />
                        <TabNumber label={digits.get(group.tabs[0].id)} />
                      </button>
                    )}
                  </>
                )}
                <span className="psb-actions">
                  {group.path && actButton(OMP_TR("new chat in the current checkout"), "plus", 10, () => onNewInProject(group.path, group.profile))}
                  {!multi && !editing && renameButton(group.tabs[0])}
                  {!multi && closeButton(group.tabs[0].id)}
                </span>
              </div>
              {expanded && membersNewestFirst(group).map(t => (
                <div key={t.id} {...reorder.itemProps(members, t.id, "y")}
                  className={`psb-row psb-tab ${t.id === activeId ? "active" : ""}${reorder.dropClass(members, t.id)}`}>
                  {renaming === t.id ? (
                    <div className="psb-main psb-editing">{renameField(t)}</div>
                  ) : (
                    <button className="psb-main" title={t.name} onClick={() => onSelectTab(t.id)}
                      onDoubleClick={() => startRename(t.id)}>
                      {/* The group row already names the folder: an untitled tab
                          reads "new conversation", as in the tab bar. */}
                      <span className="psb-name">{_psbTabTitle(t) ?? OMP_TR("new conversation")}</span>
                      <TabRunDot state={t.displayRunState} />
                      <TabNumber label={digits.get(t.id)} />
                    </button>
                  )}
                  <span className="psb-actions">
                    {renaming !== t.id && renameButton(t)}
                    {closeButton(t.id)}
                  </span>
                </div>
              ))}
            </div>
          );
        })}

        <div className="psb-section">{OMP_TR("recent")}</div>
        {recents.length === 0 && <div className="psb-empty">{OMP_TR("no recent projects")}</div>}
        {recents.map(r => (
          <div key={r.path} className="psb-row psb-recent">
            <span className="psb-chev-spacer" />
            <button className="psb-main" title={r.path} onClick={() => onOpenRecent(r.path)}>
              <Icon name="folder" size={11} color="var(--fg-5)" />
              <span className="psb-name">
                {basename(r.path)}
                <span className="psb-parent">{parentName(r.path)}</span>
              </span>
            </button>
            <span className="psb-actions">
              {actButton(OMP_TR("remove from recent"), "close", 9, () => onForgetRecent(r.path))}
            </span>
          </div>
        ))}
      </div>

      {/* App-wide actions (toolbar.jsx SidebarFooter): settings, history, usage. */}
      {footer}
    </aside>
  );
}

Object.assign(window, { ProjectSidebar });
