import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ColoringStudio, type SubmittedDrawing } from '../../src/components/ColoringStudio';

function createFake2dContext(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      // Fill center region with regionId=3, alpha=255 so floodFill/drawStroke have valid mask pixels
      for (let i = 0; i < w * h; i++) {
        data[i * 4] = 3;
        data[i * 4 + 3] = 255;
      }
      return { data, width: w, height: h } as ImageData;
    },
    lineJoin: 'round',
    lineCap: 'round',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
  } as unknown as CanvasRenderingContext2D;
}

let getContextSpy: { mockRestore(): void };
let toBlobSpy: { mockRestore(): void };

beforeEach(() => {
  const fakeCtx = createFake2dContext();
  getContextSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation(((type: string) => (type === '2d' ? fakeCtx : null)) as never);
  toBlobSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation(((cb: BlobCallback) => {
      cb(new Blob(['png'], { type: 'image/png' }));
    }) as never);
});

afterEach(() => {
  cleanup();
  getContextSpy.mockRestore();
  toBlobSpy.mockRestore();
});

describe('ColoringStudio', () => {
  it('전체 도안 탭을 표시하고 도안 전환 시 생물 이름 기본값을 갱신한다', () => {
    render(<ColoringStudio onBack={vi.fn()} onSubmit={vi.fn()} />);

    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(16);

    fireEvent.click(screen.getByRole('button', { name: '이름 및 말풍선 입력' }));
    expect(screen.getByLabelText('생물 이름')).toHaveValue('내 블루탱');

    fireEvent.click(screen.getByRole('tab', { name: /바다거북/ }));
    expect(screen.getByRole('tab', { name: /바다거북/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('생물 이름')).toHaveValue('내 바다거북');
  });

  it('biomeId 지정 시 해당 환경에 맞는 생물 도안만 표시한다', () => {
    const { rerender } = render(<ColoringStudio biomeId="ocean" onBack={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getAllByRole('tab')).toHaveLength(10);
    expect(screen.queryByRole('tab', { name: /꽃사슴/ })).toBeNull();

    rerender(<ColoringStudio biomeId="grassland" onBack={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByRole('tab', { name: /꽃사슴/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /바다거북/ })).toBeNull();

    rerender(<ColoringStudio biomeId="desert" onBack={vi.fn()} onSubmit={vi.fn()} />);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: /사막 낙타/ })).toBeInTheDocument();
  });

  it('브러시/채우기/지우개 도구, 브러시 크기, 팔레트 색상 전환이 동작한다', () => {
    render(<ColoringStudio onBack={vi.fn()} onSubmit={vi.fn()} />);

    const brushBtn = screen.getByRole('button', { name: /브러시/ });
    const fillBtn = screen.getByRole('button', { name: /채우기/ });
    const eraserBtn = screen.getByRole('button', { name: /지우개/ });

    expect(brushBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(fillBtn);
    expect(fillBtn).toHaveAttribute('aria-pressed', 'true');
    expect(brushBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(eraserBtn);
    expect(eraserBtn).toHaveAttribute('aria-pressed', 'true');

    // 지우개 상태에서 색상 팝업을 열고 팔레트 색상을 고르면 브러시로 자동 전환
    fireEvent.click(screen.getByRole('button', { name: '색상 팔레트 열기' }));
    fireEvent.click(screen.getByRole('button', { name: '해바라기 노랑' }));
    expect(brushBtn).toHaveAttribute('aria-pressed', 'true');

    // 크기 3단계(소/중/대)
    const lgBtn = screen.getByRole('button', { name: '대' });
    fireEvent.click(lgBtn);
    expect(lgBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('캔버스 채색 후 되돌리기/다시하기/비우기가 활성화된다', () => {
    render(<ColoringStudio onBack={vi.fn()} onSubmit={vi.fn()} />);

    const undoBtn = screen.getByRole('button', { name: '되돌리기' });
    const redoBtn = screen.getByRole('button', { name: '다시하기' });
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /채우기/ }));
    const canvas = screen.getByTestId('studio-canvas');
    fireEvent.pointerDown(canvas, { clientX: 120, clientY: 120 });

    expect(undoBtn).not.toBeDisabled();
    fireEvent.click(undoBtn);
    expect(redoBtn).not.toBeDisabled();

    fireEvent.click(redoBtn);
    expect(undoBtn).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '비우기' }));
    expect(undoBtn).not.toBeDisabled();
  });

  it('내 이름(최대 12자) 및 생물 이름 입력 후 바다로 보내기 클릭 시 SubmittedDrawing을 전달한다', async () => {
    const onBack = vi.fn();
    const onSubmit = vi.fn();
    render(<ColoringStudio onBack={onBack} onSubmit={onSubmit} />);

    fireEvent.click(screen.getByRole('tab', { name: /아기 고래/ }));

    fireEvent.click(screen.getByRole('button', { name: '이름 및 말풍선 입력' }));
    const studentInput = screen.getByLabelText('내 이름');
    fireEvent.change(studentInput, { target: { value: '김하늘별바다산호초고래친구들' } });
    expect(studentInput).toHaveValue('김하늘별바다산호초고래친'); // 12자 제한

    const nicknameInput = screen.getByLabelText('생물 이름');
    fireEvent.change(nicknameInput, { target: { value: '푸른고래' } });
    expect(nicknameInput).toHaveValue('푸른고래');

    const speechInput = screen.getByLabelText('말풍선');
    fireEvent.change(speechInput, { target: { value: '안녕! 같이 놀자!' } });
    expect(speechInput).toHaveValue('안녕! 같이 놀자!');

    fireEvent.click(screen.getByRole('button', { name: '바다로 보내기' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    const submitted = onSubmit.mock.calls[0][0] as SubmittedDrawing;
    expect(submitted.speciesId).toBe('baby-whale');
    expect(submitted.templateId).toBe('tpl-baby-whale');
    expect(submitted.nickname).toBe('푸른고래');
    expect(submitted.studentName).toBe('김하늘별바다산호초고래친');
    expect(submitted.speechBubble).toBe('안녕! 같이 놀자!');
    expect(submitted.textureCanvas).toBeInstanceOf(HTMLCanvasElement);
    expect(submitted.textureBlob).toBeInstanceOf(Blob);
    expect(submitted.thumbBlob).toBeInstanceOf(Blob);

    fireEvent.click(screen.getByRole('button', { name: '바다로 돌아가기' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
