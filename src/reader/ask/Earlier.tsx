// "New chat" and the chats kept with this item: open one again, or delete it (with Undo).
import { listChats, removeChat, restoreChat, settled, type Chat } from "../../lib/chats";
import { useLive } from "../../lib/useLive";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { openChat, type Talk } from "./talk";

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function Earlier({ talk }: { talk: Talk }) {
  const r = useReader();
  const kept = useLive(() => listChats(talk.docId).catch((): Chat[] => []), [talk.docId, talk.chat], [] as Chat[]);
  const here: Chat | undefined = talk.turns.length ? { id: talk.chat, at: talk.turns[talk.turns.length - 1].at, turns: talk.turns } : undefined;
  // The one on screen is listed even before anything of it is kept.
  const chats = [...(here ? [here] : []), ...kept.filter((c) => c.id !== talk.chat)];
  if (!chats.length) return null;
  const show = (chat?: Chat) => void openChat(talk, chat).catch(() => r.toast("This chat couldn’t be kept on this device."));
  const remove = (was: Chat) => {
    // An answer still being written stops here: what comes back with Undo is what there was.
    const chat = { ...was, turns: settled(was.turns) };
    removeChat(talk.docId, chat.id).then(() => {
      if (chat.id === talk.chat) void openChat(talk, undefined, true);
      r.toast("Chat deleted", false, { label: "Undo", run: () => void restoreChat(talk.docId, chat).then(() => show(chat), () => r.toast("Couldn’t bring it back. Try again.")) });
    }, () => r.toast("Couldn’t delete that chat. Try again."));
  };
  return (
    <div className="rp-chats">
      <button type="button" className="kit-btn" disabled={!here} onClick={() => show()}><Icon name="plus" />New chat</button>
      <details>
        <summary className="kit-btn">Chats ({chats.length})</summary>
        <ul>
          {chats.map((c) => (
            <li key={c.id}>
              <button type="button" className="rp-chat-open" aria-current={c.id === talk.chat || undefined} onClick={(e) => { e.currentTarget.closest("details")!.open = false; if (c.id !== talk.chat) show(c); }}>
                <span>{c.turns[0].question}</span><small>{day(c.at)}{c.id === talk.chat ? " · open now" : ""}</small>
              </button>
              <button type="button" className="kit-btn" aria-label={`Delete the chat “${c.turns[0].question.slice(0, 60)}”`} onClick={() => remove(c)}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
