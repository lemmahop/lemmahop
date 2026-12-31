"""What a simulated Any answers to a device that asks for news, like core/src/saves.rs."""
# A single save, in the page. It is news when it counts something that the device does not contain.
NEWS = """((row, { saves = {} }) => {
  const theirs = row?.progress.saves || {}, has = (x, y) => Object.entries(y).every(([d, n]) => x[d] >= n);
  return { version: row?.note ? row.version : null, note: row?.note || '', kept: !!row && has(theirs, saves),
    progress: row && !has(saves, theirs) ? row.progress : null } })"""


def news(rows, asked):
    """The same with a save of every device."""
    def has(x, y):
        return all(x.get(d, 0) >= n for d, n in y.items())
    mine = asked.get("saves") or {}
    found = [r for d, r in rows.items() if d != asked["device"] and not has(mine, r["saves"])]
    return {"progress": max(found, key=lambda r: sum(r["saves"].values()), default=None), "kept": any(has(r["saves"], mine) for r in rows.values())}
