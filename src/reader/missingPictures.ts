// Pictures of an article that didn't come: without a connection those there is no copy of, or that their site has
// taken away. They are marked, so that reader.css shows their description in a quiet frame instead of a broken
// picture between the lines, and they are asked for again when there is a connection.
const MISSING = ".article-body img[data-missing]";

export function startMissingPictures(): void {
  document.addEventListener("error", ({ target: img }) => {
    if (!(img instanceof HTMLImageElement) || !img.closest(".article-body")) return;
    img.dataset.missing = "";
    if (!img.hasAttribute("alt")) img.alt = "Picture";
  }, true);
  // As you get to them, or are about to: one further up would push down what you are reading.
  const again = new IntersectionObserver((seen) => seen.forEach(({ target, isIntersecting }) => {
    if (!isIntersecting || !(target instanceof HTMLImageElement)) return;
    again.unobserve(target);
    delete target.dataset.missing;
    target.setAttribute("src", target.src);
  }), { rootMargin: "0px 0px 100% 0px" });
  window.addEventListener("online", () => document.querySelectorAll(MISSING).forEach((img) => again.observe(img)));
}
