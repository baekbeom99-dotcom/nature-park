import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import {
  BiomeSwitcher,
  EcosystemBar,
  ClassroomSyncModal,
} from '../../src/components/Phase4Controls';

afterEach(() => {
  cleanup();
});

describe('Phase4Controls', () => {
  it('BiomeSwitcher: 바다/초원/사막 필 바 표시 및 바이옴 선택 콜백을 호출한다', () => {
    const onSelectBiome = vi.fn();
    render(<BiomeSwitcher currentBiome="ocean" onSelectBiome={onSelectBiome} />);

    const oceanBtn = screen.getByRole('button', { name: /바다/ });
    const grassBtn = screen.getByRole('button', { name: /초원/ });
    const desertBtn = screen.getByRole('button', { name: /사막/ });

    expect(oceanBtn).toHaveAttribute('aria-pressed', 'true');
    expect(grassBtn).toHaveAttribute('aria-pressed', 'false');
    expect(desertBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(grassBtn);
    expect(onSelectBiome).toHaveBeenCalledWith('grassland');

    fireEvent.click(desertBtn);
    expect(onSelectBiome).toHaveBeenCalledWith('desert');
  });

  it('EcosystemBar: 먹이사슬 OFF/ON 토글 및 ON일 때 영양 단계 배지와 학생작품 보호 배지를 표시한다', () => {
    const onToggle = vi.fn();
    const { rerender } = render(<EcosystemBar enabled={false} onToggle={onToggle} />);

    const toggleBtn = screen.getByRole('button', { name: /먹이사슬 OFF/ });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('ecosystem-badges')).toBeNull();

    fireEvent.click(toggleBtn);
    expect(onToggle).toHaveBeenCalledWith(true);

    rerender(
      <EcosystemBar
        enabled={true}
        trophicCounts={{ producer: 4, herbivore: 9, carnivore: 2 }}
        onToggle={onToggle}
      />,
    );

    expect(screen.getByRole('button', { name: /먹이사슬 ON/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('ecosystem-badges')).toBeInTheDocument();
    expect(screen.getByLabelText('생산자 수')).toHaveTextContent('🌱 4');
    expect(screen.getByLabelText('초식·잡식 수')).toHaveTextContent('🐰 9');
    expect(screen.getByLabelText('육식 수')).toHaveTextContent('🦊 2');
    expect(screen.getByText(/🛡️ 학생작품 보호/)).toBeInTheDocument();
  });

  it('ClassroomSyncModal: 4자리 방 코드 입력/생성, 호스트·학생 역할 선택, 연결 및 연결 해제가 동작한다', () => {
    const onClose = vi.fn();
    const onConnect = vi.fn();
    const onDisconnect = vi.fn();

    const { rerender } = render(
      <ClassroomSyncModal
        open={false}
        roomId={null}
        role="host"
        connectedPeers={0}
        onClose={onClose}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />,
    );
    expect(screen.queryByTestId('classroom-sync-modal')).toBeNull();

    rerender(
      <ClassroomSyncModal
        open={true}
        roomId={null}
        role="host"
        connectedPeers={0}
        onClose={onClose}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />,
    );

    expect(screen.getByTestId('classroom-sync-modal')).toBeInTheDocument();

    // 역할 전환: 학생 기기(참여)
    const studentBtn = screen.getByRole('button', { name: /학생 기기\(참여\)/ });
    fireEvent.click(studentBtn);
    expect(studentBtn).toHaveAttribute('aria-pressed', 'true');

    // 4자리 방 코드 입력 (소문자 입력 시 대문자 4자리로 정규화)
    const codeInput = screen.getByLabelText('4자리 방 코드');
    fireEvent.change(codeInput, { target: { value: 'ab79xyz' } });
    expect(codeInput).toHaveValue('AB79');

    // 연결하기 클릭
    fireEvent.click(screen.getByRole('button', { name: '연결하기' }));
    expect(onConnect).toHaveBeenCalledWith('AB79', 'student');

    // 새 코드 생성 버튼 클릭 시 4자리 코드 생성
    fireEvent.click(screen.getByRole('button', { name: '새 코드 생성' }));
    expect((codeInput as HTMLInputElement).value).toHaveLength(4);

    // 연결된 상태로 rerender
    rerender(
      <ClassroomSyncModal
        open={true}
        roomId="AB79"
        role="student"
        connectedPeers={3}
        onClose={onClose}
        onConnect={onConnect}
        onDisconnect={onDisconnect}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent(/연결됨: AB79/);
    expect(screen.getByRole('status')).toHaveTextContent(/3대/);

    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    expect(onDisconnect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
