// For people whose books are in a shop's app: the way to what can come over from there.
import { hrefFor } from "./router";

export function ShopHelp() {
  return <p className="muted small shops">Books or highlights in Kindle, Kobo, Google Play Books or another app? <a href={hrefFor.bring()}>Bring them in</a></p>;
}
