import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ListPanel, sheetMoves, snapAt, type Snap } from './ListPanel';

const VH = 844; // 접힘 92, 절반 438.9, 전체 776.5

// jsdom 에는 PointerEvent 가 없다. 마우스 신호에 손가락 값만 얹어 쓴다.
class FingerEvent extends MouseEvent {
  readonly pointerId: number;
  readonly isPrimary: boolean;
  readonly pointerType: string;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.isPrimary = init.isPrimary ?? false;
    this.pointerType = init.pointerType ?? '';
  }
}
Object.defineProperty(window, 'PointerEvent', { writable: true, configurable: true, value: FingerEvent });

describe('본문을 밀 때 시트가 움직일지', () => {
  it('다 올리기 전에는 본문을 어디까지 읽었든 시트가 움직인다', () => {
    for (const snap of ['peek', 'half'] as const) {
      for (const atTop of [true, false]) {
        expect(sheetMoves(snap, atTop, -10)).toBe(true);
        expect(sheetMoves(snap, atTop, 10)).toBe(true);
      }
    }
  });

  it('전체에서는 본문 맨 위에서 아래로 당길 때만 시트가 움직인다', () => {
    expect(sheetMoves('full', true, 10)).toBe(true);
    expect(sheetMoves('full', true, -10)).toBe(false);
  });

  it('전체에서 본문을 내려 읽는 중이면 본문이 스크롤된다', () => {
    expect(sheetMoves('full', false, 10)).toBe(false);
    expect(sheetMoves('full', false, -10)).toBe(false);
  });
});

describe('손을 뗄 때 멈출 단계', () => {
  it('천천히 놓으면 가장 가까운 단계', () => {
    expect(snapAt(500, 0, VH)).toBe('half');
    expect(snapAt(700, 0, VH)).toBe('full');
    expect(snapAt(150, 0, VH)).toBe('peek');
  });

  it('튕기면 짧게 밀어도 그 방향의 다음 단계', () => {
    expect(snapAt(500, 1, VH)).toBe('full');
    expect(snapAt(740, -1, VH)).toBe('half');
    expect(snapAt(400, -1, VH)).toBe('peek');
    expect(snapAt(150, 1, VH)).toBe('half');
  });

  it('끝을 넘어 튕겨도 끝 단계', () => {
    expect(snapAt(776.48, 1, VH)).toBe('full');
    expect(snapAt(80, -1, VH)).toBe('peek');
  });
});

/** 손가락 하나로 (x0, y0)에서 (x1, y1)까지 끈다. */
function drag(el: Element, [x0, y0]: number[], [x1, y1]: number[]) {
  const at = (clientX: number, clientY: number) => ({ pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX, clientY });
  fireEvent.pointerDown(el, at(x0, y0));
  for (let i = 1; i <= 4; i += 1) fireEvent.pointerMove(el, at(x0 + ((x1 - x0) * i) / 4, y0 + ((y1 - y0) * i) / 4));
  fireEvent.pointerUp(el, at(x1, y1));
}

function setup(snap: Snap, scrollTop = 0) {
  const onSnapChange = vi.fn();
  const onVisit = vi.fn();
  render(
    <ListPanel snap={snap} onSnapChange={onSnapChange} desktop={false}>
      <header data-grip>이름 줄</header>
      <div data-sheet-body>
        본문
        <button type="button" onClick={onVisit}>가 봤어요</button>
      </div>
    </ListPanel>,
  );
  const aside = screen.getByText('이름 줄').closest('aside')!;
  // jsdom 은 높이를 재지 않는다. 그 단계의 높이를 넣어 준다(화면 768: 접힘 92, 절반 399, 전체 707).
  aside.getBoundingClientRect = () => ({ height: { peek: 92, half: 399, full: 707 }[snap] }) as DOMRect;
  const body = screen.getByText('본문');
  body.scrollTop = scrollTop;
  return { onSnapChange, onVisit, button: screen.getByRole('button', { name: '가 봤어요' }), aside, body, name: screen.getByText('이름 줄'), handle: screen.getByRole('button', { name: /목록 크기 바꾸기/ }) };
}

describe('시트 끌기', () => {
  it('손잡이 막대 위에서 끌어도 시트가 커진다', () => {
    const { handle, onSnapChange } = setup('half');
    drag(handle, [195, 400], [195, 150]);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('full');
  });

  it('손잡이를 누르면 한 단계만 바뀐다', () => {
    const { handle, onSnapChange } = setup('half');
    drag(handle, [195, 400], [195, 400]);
    fireEvent.click(handle);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('full');
  });

  it('끌고 난 뒤 따라오는 누르기는 단계를 또 바꾸지 않는다', () => {
    const { handle, onSnapChange } = setup('half');
    drag(handle, [195, 400], [195, 150]);
    fireEvent.click(handle);
    expect(onSnapChange).toHaveBeenCalledTimes(1);
  });

  it('이름 줄을 끌면 어느 단계에서든 시트가 움직인다', () => {
    const { name, onSnapChange } = setup('full', 300);
    drag(name, [195, 100], [195, 420]);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('half');
  });

  it('이름 줄을 누르기만 하면 그대로 둔다', () => {
    const { name, onSnapChange } = setup('full');
    drag(name, [195, 100], [195, 101]);
    expect(onSnapChange).not.toHaveBeenCalled();
  });

  it('절반에서 본문을 위로 밀면 시트가 전체로 커진다', () => {
    const { body, onSnapChange } = setup('half');
    drag(body, [195, 700], [195, 450]);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('full');
  });

  it('전체에서 본문 맨 위를 아래로 당기면 절반으로 줄어든다', () => {
    const { body, onSnapChange } = setup('full');
    drag(body, [195, 200], [195, 500]);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('half');
  });

  it('전체에서 본문을 읽는 중이면 시트는 가만히 있는다', () => {
    const { body, onSnapChange } = setup('full', 240);
    drag(body, [195, 200], [195, 500]);
    expect(onSnapChange).not.toHaveBeenCalled();
  });

  it('버튼을 누르다 손끝이 조금 흔들려도 눌린다', () => {
    const { button, onVisit, onSnapChange } = setup('half');
    drag(button, [195, 700], [195, 691]);
    fireEvent.click(button);
    expect(onVisit).toHaveBeenCalledTimes(1);
    expect(onSnapChange).not.toHaveBeenCalled();
  });

  it('버튼 위에서 시작해도 밀면 시트가 움직이고 버튼은 안 눌린다', () => {
    const { button, onVisit, onSnapChange } = setup('half');
    drag(button, [195, 700], [195, 450]);
    fireEvent.click(button);
    expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('full');
    expect(onVisit).not.toHaveBeenCalled();
  });

  it('옆으로 밀면 시트는 가만히 있는다', () => {
    const { body, name, onSnapChange } = setup('half');
    drag(body, [300, 700], [80, 690]);
    drag(name, [300, 420], [80, 410]);
    expect(onSnapChange).not.toHaveBeenCalled();
  });

  it('시트가 움직일 때만 브라우저 스크롤을 막는다', () => {
    const touch = (clientX: number, clientY: number) => ({ touches: [{ clientX, clientY }] });
    const down = { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 195, clientY: 500 };
    const half = setup('half');
    fireEvent.pointerDown(half.body, down);
    expect(fireEvent.touchMove(half.body, touch(195, 480))).toBe(false); // 막음
    fireEvent.pointerUp(half.body, down);
  });

  it('본문이 스크롤될 차례면 브라우저에 맡긴다', () => {
    const { body } = setup('full');
    fireEvent.pointerDown(body, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 195, clientY: 500 });
    expect(fireEvent.touchMove(body, { touches: [{ clientX: 195, clientY: 480 }] })).toBe(true); // 안 막음
  });

  describe('브라우저가 먼저 가져간 손짓(아주 천천히 당기거나 버튼 위에서 당길 때)', () => {
    /** 첫 움직임 뒤 브라우저가 가져가고, 손가락은 끝까지 움직인 뒤 뗀다. */
    const lost = (el: Element, y0: number, y1: number, during: () => void = () => {}, fingers = 1) => {
      const at = (clientY: number) => ({ pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 195, clientY });
      const spots = (clientY: number) => Array.from({ length: fingers }, () => ({ clientX: 195, clientY }));
      fireEvent.pointerDown(el, at(y0));
      fireEvent.pointerMove(el, at(y0 + Math.sign(y1 - y0)));
      fireEvent.pointerCancel(el, at(0));
      during();
      fireEvent.touchMove(el, { touches: spots(y1), cancelable: false });
      fireEvent.touchEnd(el, { touches: [], changedTouches: spots(y1) });
    };

    it('맨 위에서 충분히 당겼으면 뗄 때 절반으로 줄어든다', () => {
      const { body, button, onSnapChange } = setup('full');
      lost(body, 200, 260);
      expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('half');
      lost(button, 200, 260);
      expect(onSnapChange).toHaveBeenCalledTimes(2);
    });

    it('시트가 따라가기 시작한 뒤에 가져가도 뗄 때 절반으로 줄어든다', () => {
      const { body, onSnapChange } = setup('full');
      const at = (clientY: number) => ({ pointerId: 1, isPrimary: true, button: 0, pointerType: 'touch', clientX: 195, clientY });
      const spot = (clientY: number) => [{ clientX: 195, clientY }];
      fireEvent.pointerDown(body, at(200));
      fireEvent.touchMove(body, { touches: spot(208), cancelable: false }); // 막을 수 없는 움직임 = 브라우저가 이미 가져갔다
      fireEvent.pointerCancel(body, at(0));
      fireEvent.touchMove(body, { touches: spot(300), cancelable: false });
      fireEvent.touchEnd(body, { touches: [], changedTouches: spot(300) });
      expect(onSnapChange).toHaveBeenLastCalledWith('half');
    });

    it('조금만 당겼거나 위로 밀었으면 그대로 둔다', () => {
      const { body, onSnapChange } = setup('full');
      lost(body, 200, 230);
      lost(body, 500, 200);
      expect(onSnapChange).not.toHaveBeenCalled();
    });

    it('읽는 중이거나, 넘겨 보다 되돌아온 손짓이면 그대로 둔다', () => {
      const read = setup('full', 240);
      lost(read.body, 200, 400);
      expect(read.onSnapChange).not.toHaveBeenCalled();
      read.body.scrollTop = 0;
      lost(read.body, 200, 400, () => {
        read.body.scrollTop = 90;
        fireEvent.touchMove(read.body, { touches: [{ clientX: 195, clientY: 110 }], cancelable: false });
        read.body.scrollTop = 0;
      });
      expect(read.onSnapChange).not.toHaveBeenCalled();
    });

    it('두 손가락으로 키우는 중이면 그대로 둔다', () => {
      const { body, onSnapChange } = setup('full');
      lost(body, 200, 400, undefined, 2);
      expect(onSnapChange).not.toHaveBeenCalled();
    });

    it('시트가 가져간 손짓이면 두 번 줄이지 않는다', () => {
      const { body, onSnapChange } = setup('full');
      drag(body, [195, 200], [195, 500]);
      fireEvent.touchEnd(body, { touches: [], changedTouches: [{ clientX: 195, clientY: 500 }] });
      expect(onSnapChange).toHaveBeenCalledExactlyOnceWith('half');
    });
  });
});
