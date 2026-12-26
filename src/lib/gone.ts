// The marker left where something was deleted for good: its id and nothing of what it was. It syncs like any other
// change, so a device that was away for months can't bring the thing back.
export const isGone = (row: unknown): boolean => {
  const r = row as { gone?: unknown; deleted?: unknown } | undefined;
  return !!r?.gone && !!r.deleted;
};

