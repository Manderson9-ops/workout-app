/** 잘못된 입력칸을 화면 가운데로 스크롤하고 초점 (모션 줄이기 설정이면 즉시 이동) */
const shakeTimers = new WeakMap<HTMLElement, number>();
export function focusField(el: HTMLElement | null): void {
  if (!el) return;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView?.({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
  // 모션 목업 v1 C24: 0.3초 좌우로 흔듦 (css 는 모션 줄이기가 아닐 때만 움직임). 클래스를 뗐다 다시 붙이고, 앞 타이머는 취소해 연달아 눌러도 매번 다 흔들림
  clearTimeout(shakeTimers.get(el));
  el.setAttribute('data-motion', 'C24');
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  shakeTimers.set(el, window.setTimeout(() => { el.classList.remove('shake'); el.removeAttribute('data-motion'); }, 400));
}
