// Auto-center item aktif di strip horizontal (DESIGN.md §5).
// Hanya menggulir kontainer strip secara horizontal — tidak memakai scrollIntoView
// agar scroll vertikal halaman tidak ikut melompat.
export function centerChildInStrip(container, child) {
  if (!container || !child) return;
  const cRect = container.getBoundingClientRect();
  const iRect = child.getBoundingClientRect();
  const target = container.scrollLeft + (iRect.left - cRect.left) - (cRect.width - iRect.width) / 2;
  const max = container.scrollWidth - container.clientWidth;
  const clampedLeft = Math.max(0, Math.min(max, target));
  container.scrollTo({ left: clampedLeft, behavior: 'smooth' });
}

// Handler onClick untuk dipasang di kontainer strip: tombol yang diketuk otomatis ke tengah.
export function centerOnClick(e) {
  const container = e.currentTarget;
  const btn = e.target?.closest?.('button');
  if (btn && container.contains(btn)) centerChildInStrip(container, btn);
}
