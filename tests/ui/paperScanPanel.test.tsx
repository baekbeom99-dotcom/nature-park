import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { PaperScanPanel } from '../../src/components/PaperScanPanel';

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
    strokeRect: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        data[i * 4] = 200;
        data[i * 4 + 1] = 220;
        data[i * 4 + 2] = 240;
        data[i * 4 + 3] = 255;
      }
      return { data, width: w, height: h } as ImageData;
    },
    lineJoin: 'round',
    lineCap: 'round',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '16px sans-serif',
    textAlign: 'left',
  } as unknown as CanvasRenderingContext2D;
}

let getContextSpy: { mockRestore(): void };
let toBlobSpy: { mockRestore(): void };
let toDataUrlSpy: { mockRestore(): void };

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
  toDataUrlSpy = vi
    .spyOn(HTMLCanvasElement.prototype, 'toDataURL')
    .mockReturnValue('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
});

afterEach(() => {
  cleanup();
  getContextSpy.mockRestore();
  toBlobSpy.mockRestore();
  toDataUrlSpy.mockRestore();
});

describe('PaperScanPanel', () => {
  it('인쇄 뷰(mode=print): 6종 도안 전환, 안내문 표시, A4 인쇄하기 및 이미지 저장 버튼이 동작한다', () => {
    const onBack = vi.fn();
    render(<PaperScanPanel mode="print" onBack={onBack} onSubmit={vi.fn()} />);

    expect(screen.getByTestId('paper-print-panel')).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(16);
    expect(screen.getByText(/배율 100%, 여백 없음 권장/)).toBeInTheDocument();

    const turtleTab = screen.getByRole('tab', { name: /바다거북/ });
    fireEvent.click(turtleTab);
    expect(turtleTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('바다거북 A4 인쇄 미리보기')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'A4 인쇄하기' }));
    fireEvent.click(screen.getByRole('button', { name: '이미지 저장' }));

    fireEvent.click(screen.getByRole('button', { name: '돌아가기' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('스캔 뷰(mode=scan): 사진 업로드, 도안 선택, 4점 핸들 표시, 이름 입력 및 바다로 보내기가 동작한다', async () => {
    const onSubmit = vi.fn();
    render(<PaperScanPanel mode="scan" onBack={vi.fn()} onSubmit={onSubmit} />);

    expect(screen.getByTestId('paper-scan-panel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모서리 핸들 좌상(TL)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모서리 핸들 우상(TR)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모서리 핸들 우하(BR)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '모서리 핸들 좌하(BL)' })).toBeInTheDocument();

    // 도안 선택 전환
    fireEvent.click(screen.getByRole('tab', { name: /바다 꽃게/ }));
    expect(screen.getByLabelText('생물 이름')).toHaveValue('내 꽃게');

    // 사진 파일 업로드 이벤트
    const fileInput = screen.getByLabelText('사진 업로드');
    const file = new File(['dummy'], 'photo.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    // 변환하기 버튼 실행
    fireEvent.click(screen.getByRole('button', { name: '변환하기' }));

    // 내 이름(12자 제한) 및 생물 이름 입력
    const studentInput = screen.getByLabelText('내 이름');
    fireEvent.change(studentInput, { target: { value: '박서연바다탐험대장친구들모임' } });
    expect(studentInput).toHaveValue('박서연바다탐험대장친구들');

    const nicknameInput = screen.getByLabelText('생물 이름');
    fireEvent.change(nicknameInput, { target: { value: '꽃게대장' } });

    fireEvent.click(screen.getByRole('button', { name: '바다로 보내기' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledTimes(1);
    });

    const submitted = onSubmit.mock.calls[0][0];
    expect(submitted.source).toBe('scan');
    expect(submitted.speciesId).toBe('crab');
    expect(submitted.templateId).toBe('tpl-crab');
    expect(submitted.nickname).toBe('꽃게대장');
    expect(submitted.studentName).toBe('박서연바다탐험대장친구들');
    expect(submitted.textureCanvas).toBeInstanceOf(HTMLCanvasElement);
    expect(submitted.textureBlob).toBeInstanceOf(Blob);
    expect(submitted.thumbBlob).toBeInstanceOf(Blob);
  });

  it('스캔 뷰(mode=scan): 카메라 미지원 환경에서 카메라 촬영 클릭 시 파일 업로드 안내 경고를 표시한다', async () => {
    render(<PaperScanPanel mode="scan" onBack={vi.fn()} onSubmit={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '카메라 촬영' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/사진.*업로드/);
    });
  });
});
