import { useSyncStatus } from "../lib/autoSync";
import { useOnline } from "../lib/online";
import { Icon } from "./icons";

export function WorkspaceStatus({ compact = false }: { compact?: boolean }) {
  const { enabled, busy, error, last, warning } = useSyncStatus();
  const text = !useOnline() ? "Offline · Saved in this browser" : !enabled ? "Saved in this browser · Set up sync" : error ? "Sync needs attention" :
    busy ? "Syncing…" : warning ? "Sync conflict · Review" : last ? "Library synced" : "Waiting to sync";
  return <a className={compact ? "feed-backup" : "workspace-status workspace-local"} href="#/settings?section=devices">
    {!compact && <Icon name="settings" />}<span>{text}</span>
  </a>;
}
