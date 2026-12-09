import { useLayoutEffect } from 'preact/hooks';

/** 아이폰은 키보드가 열려도 화면 아래 끝(layout viewport)이 안 움직임: 가려진 높이 = 전체 높이 − 보이는 높이 − 위쪽 밀림.
 *  손가락으로 확대한 동안(scale > 1)은 보이는 높이가 줄어도 키보드가 아니므로 0 (검토 0.9.21) */
export function keyboardInset(layoutH: number, vv: { height: number; offsetTop: number; scale?: number } | null | undefined): number {
  if (!vv || (vv.scale ?? 1) > 1.01) return 0;
  return Math.max(0, Math.round(layoutH - vv.height - vv.offsetTop));
}

/** 이 높이(px) 이상 가려지면 키보드가 열린 것으로 봄 */
export const KB_OPEN_PX = 80;

/** 창이 떠 있는 동안 키보드 높이를 재서 그 요소에 --kb·--vvh 와 kb-open 클래스를 붙임 (visualViewport 가 없으면 아무것도 안 함) */
export function useKeyboardInset(ref: { current: HTMLElement | null }): void {
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const el = ref.current;
      if (!el) return;
      const kb = keyboardInset(document.documentElement.clientHeight || window.innerHeight, vv);
      el.style.setProperty('--kb', `${kb}px`);
      el.style.setProperty('--vvh', `${vv.height}px`);
      el.classList.toggle('kb-open', kb >= KB_OPEN_PX);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
}
