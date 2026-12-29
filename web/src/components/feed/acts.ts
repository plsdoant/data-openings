/* Where a row's own actions go. They sit at the outer end of the title line, or
   of whichever line has the room, and never on top of a word. If no line can
   take them all, the ones an opened job also has are left out. */

const GAP = 18;

function lines(el: Element | null): DOMRect[] {
  if (!el) return [];
  const range = document.createRange();
  range.selectNodeContents(el);
  const out: DOMRect[] = [];
  for (const box of range.getClientRects()) {
    if (!box.width) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last.top + last.height / 2 - box.top - box.height / 2) < 6) {
      const x = Math.min(last.left, box.left);
      out[out.length - 1] = new DOMRect(x, last.top, Math.max(last.right, box.right) - x, last.height);
    } else out.push(box);
  }
  return out;
}

let shown: HTMLElement | null = null;

/** One row at a time shows its actions: the one used last. */
export function showActs(row: HTMLElement | null | undefined) {
  if (!row) return;
  if (shown !== row) {
    shown?.removeAttribute("data-acts");
    row.setAttribute("data-acts", "");
    shown = row;
  }
  placeActs(row);
}

export const actsShown = () => (shown?.isConnected ? shown : null);

export function hideActs() {
  shown?.removeAttribute("data-acts");
  shown = null;
}

function placeActs(row: HTMLElement) {
  const acts = row.querySelector<HTMLElement>(":scope > .acts");
  const title = row.querySelector<HTMLElement>("h3");
  if (!acts || !title || !acts.offsetWidth) return;
  const links = [...acts.children] as HTMLElement[];
  links.forEach((a) => (a.style.display = ""));
  const room = title.getBoundingClientRect().width - GAP;
  const free = [...lines(title.querySelector("span")), ...lines(row.querySelector(".facts"))].map(
    (box) => ({ mid: box.top + box.height / 2, room: room - box.width })
  );
  if (!free.length) return;
  // Prefer goes first, then the posting.
  const order = [links[2], links[0]].filter(Boolean);
  let line = free.find((l) => l.room >= acts.offsetWidth);
  while (!line && order.length) {
    order.shift()!.style.display = "none";
    line = free.find((l) => l.room >= acts.offsetWidth);
  }
  if (!line) {
    links.forEach((a) => (a.style.display = "none"));
    return;
  }
  acts.style.top = `${Math.round(line.mid - row.getBoundingClientRect().top - acts.offsetHeight / 2)}px`;
}
