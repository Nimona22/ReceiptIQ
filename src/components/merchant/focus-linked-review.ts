// The queue may render after the router has already tried to follow the fragment.
export function focusLinkedReview(card: HTMLElement | null) {
  if (card && window.location.hash === "#" + card.id) {
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "start" });
  }
}
