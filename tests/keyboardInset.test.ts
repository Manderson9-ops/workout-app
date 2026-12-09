import { describe, expect, it } from 'vitest';
import { keyboardInset, KB_OPEN_PX } from '../src/ui/keyboardInset';

describe('아이폰 키보드 높이 (keyboardInset)', () => {
  it('키보드가 없으면 0', () => {
    expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
  });
  it('보이는 높이만큼 뺀 값 (위쪽 밀림 포함)', () => {
    expect(keyboardInset(844, { height: 500, offsetTop: 0 })).toBe(344);
    expect(keyboardInset(844, { height: 500, offsetTop: 100 })).toBe(244);
  });
  it('보이는 영역이 더 크면 음수 대신 0, visualViewport 가 없어도 0', () => {
    expect(keyboardInset(844, { height: 900, offsetTop: 0 })).toBe(0);
    expect(keyboardInset(844, null)).toBe(0);
    expect(keyboardInset(844, undefined)).toBe(0);
  });
  it('손가락으로 확대한 동안(scale > 1)은 키보드가 아님 (검토 0.9.21)', () => {
    expect(keyboardInset(844, { height: 500, offsetTop: 0, scale: 1.6 })).toBe(0);
    expect(keyboardInset(844, { height: 500, offsetTop: 0, scale: 1 })).toBe(344);
  });
  it('열림 기준은 80px', () => {
    expect(KB_OPEN_PX).toBe(80);
  });
});
