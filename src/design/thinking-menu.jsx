/* thinking-menu.jsx — the composer's thinking pill and its level menu (#10).
   The levels are omp's own list for the tab's current model
   (`get_available_thinking_levels`, `off` first), fetched each time the
   menu opens and again when the model changes while it is open; omp's
   `auto` selector, which that list leaves out, is a row of its own
   (constants.js thinkingMenuRows). A pick is `set_thinking_level`; the
   pill shows the level omp reports applied (live.js,
   `thinking_level_changed`), so a pick omp clamps shows what omp chose,
   and `auto` beside the level auto resolved to. Cycling stays on the
   keymap (`app.thinking.cycle`) and the `/thinking` palette entry. No level
   shows until omp has reported one (a new tab never inherits the last tab's).
   composer.jsx renders this by its global name, keyed by tab: a tab switch
   remounts it, closed, with nothing in flight. */

const { Icon: _TM_Icon, THINKING_LEVELS: _TM_LEVELS, thinkingMenuRows: _TM_rows } = window;

/** Filled bars (0–3) for a thinking level: the pill shows bars, the
 *  tooltip and the menu keep the word. Unknown levels read as medium. */
function _TM_bars(level) {
  const l = String(level ?? "").toLowerCase();
  if (l === "off" || l === "none" || l === "") return 0;
  if (l === "minimal" || l === "low") return 1;
  if (l === "medium" || l === "auto") return 2;
  if (l === "high" || l === "xhigh" || l === "max") return 3;
  return 2;
}

function ThinkingMenu({ model, level, auto = false, cycleHint, onLoad, onSet }) {
  const [open, setOpen] = React.useState(false);
  // { key, levels } or { key, error }, tagged with the model it was fetched
  // for: shown only while that still matches, so a model switch never shows
  // the previous model's levels, not even until the refetch lands.
  const [list, setList] = React.useState(null);
  const rootRef = React.useRef(null);
  const popRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  // A pick in flight, its refusal and the close that drops a late one
  // (ui/use-menu-pick.js).
  const { busy, error, pick: run, close } = window.useMenuPick(triggerRef, () => setOpen(false));
  const key = model ? window.modelKey(model) : "";
  const shown = list?.key === key ? list : null;

  React.useEffect(() => {
    if (!open) return undefined;
    let live = true;
    onLoad().then(
      levels => { if (live) setList({ key, levels }); },
      e => { if (live) setList({ key, error: e?.message ?? String(e) }); },
    );
    return () => { live = false; };
  }, [open, key]); // eslint-disable-line react-hooks/exhaustive-deps

  // An outside click leaves focus where it lands; Escape returns it.
  window.usePopoverDismiss(open, rootRef, () => close(false), close);

  // Focus the checked level (else the first) once the list is in, and
  // again after a refetch replaced the rows.
  React.useEffect(() => {
    if (!open || !shown?.levels) return;
    const pop = popRef.current;
    if (!pop || pop.contains(document.activeElement)) return;
    (pop.querySelector('[aria-checked="true"]') ?? pop.querySelector('[role="menuitemradio"]'))?.focus();
  }, [open, shown]);

  // Arrows, Home and End move between the levels; Tab closes the menu.
  const onPopKey = e => window.menuKeyNav(e, popRef.current, '[role="menuitemradio"]', close);

  // What is ticked and named: the `auto` selector while it is on (`level`
  // is then only what auto resolved to), else the level.
  const selected = auto ? "auto" : level;
  const label = auto ? `auto (${level ?? "…"})` : level;
  // No level until omp reports one (a new tab): the pill then names only itself.
  const hasLevel = Boolean(auto || level);

  // Sent even for the ticked row: omp answers with the level it applies.
  const pick = value => run(() => onSet(value), e => e?.timedOut
    ? "omp has not answered yet; the level may still change"
    : `not applied: ${e?.message ?? e}`);

  return (
    <div className="thinking-menu" ref={rootRef}>
      <button ref={triggerRef} className="composer-pill" aria-haspopup="menu" aria-expanded={open}
        title={hasLevel ? `thinking: ${label}${cycleHint ? ` (${cycleHint} cycles)` : ""}` : OMP_TR("thinking level")}
        aria-label={hasLevel ? `thinking level: ${label}` : OMP_TR("thinking level")}
        onClick={() => (open ? close() : setOpen(true))}>
        <_TM_Icon name="thinking" size={13} color="var(--fg-3)" />
        <span className="thinking-bars" aria-hidden="true">
          {[1, 2, 3].map(i => <i key={i} className={i <= _TM_bars(level) ? "f" : ""} />)}
        </span>
        {auto && <span className="thinking-auto mono" aria-hidden="true">auto</span>}
      </button>
      {open && (
        <div ref={popRef} className={`thinking-pop${busy ? " busy" : ""}`} role="menu" aria-label={OMP_TR("thinking level")} onKeyDown={onPopKey}>
          <div className="thinking-pop-head mono" role="none">{OMP_TR("thinking ·")} {model?.name}</div>
          {!shown ? (
            <div className="thinking-pop-note" role="none">{OMP_TR("loading…")}</div>
          ) : shown.error ? (
            <div className="thinking-pop-note error" role="none">{OMP_TR("could not load the levels:")} {shown.error}</div>
          ) : (<>
            {_TM_rows(shown.levels).map(l => (
              <button key={l} className={`thinking-item${l === selected ? " active" : ""}`}
                role="menuitemradio" aria-checked={l === selected} aria-disabled={busy || undefined}
                onClick={() => pick(l)}>
                <span className="thinking-item-mark">
                  {l === selected && <_TM_Icon name="check" size={10} color="var(--accent)" />}
                </span>
                <span className="thinking-item-name mono">{l}</span>
                {_TM_LEVELS[l] && <span className="thinking-item-hint">{OMP_TR(_TM_LEVELS[l].hint)}</span>}
              </button>
            ))}
            {shown.levels.length <= 1 && (
              <div className="thinking-pop-note" role="none">{OMP_TR("this model has no thinking levels")}</div>
            )}
          </>)}
          {error && <div className="thinking-pop-note error" role="none">{error}</div>}
          {cycleHint && <div className="thinking-pop-foot mono" role="none">{cycleHint} {OMP_TR("cycles the level")}</div>}
        </div>
      )}
    </div>
  );
}

Object.assign(window, { ThinkingMenu, _TM_bars });
