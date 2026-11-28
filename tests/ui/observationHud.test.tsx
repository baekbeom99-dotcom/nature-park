import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { ObservationHUD } from '../../src/components/ObservationHUD';
import { useUiStore } from '../../src/state/uiStore';
import type { SpeciesDefinition } from '../../src/types/world';

function sp(id: string, cat: SpeciesDefinition['paletteCategory'], n: number, def = 1): SpeciesDefinition {
  return {
    id,
    biomeId: 'ocean',
    nameKo: n === 0 ? id : id,
    nameEn: id,
    description: 'd',
    paletteCategory: cat,
    defaultSpawnCount: def,
    sizePx: 60,
    aspectRatio: 1.5,
    accentColor: '#39f',
  } as unknown as SpeciesDefinition;
}

const SPECIES = [sp('블루탱', 'fish', 0, 2), sp('청줄돔', 'school', 0, 14), sp('꽃게', 'bottom', 0, 2)];

function setup() {
  const world = { enqueue: vi.fn() };
  render(<ObservationHUD world={world} species={SPECIES} />);
  return world;
}

beforeEach(() => {
  vi.useFakeTimers();
  useUiStore.setState({
    mode: 'observation',
    hudVisible: true,
    feedMode: false,
    paletteOpen: false,
    selectedCreatureId: null,
    kioskMode: false,
    undoToast: null,
    populationTotal: 0,
    bySpecies: {},
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ObservationHUD', () => {
  it('모드 토글: 갤러리 선택 시 time scale 0, 복귀 시 1', () => {
    const world = setup();
    fireEvent.click(screen.getByText('갤러리'));
    expect(useUiStore.getState().mode).toBe('gallery');
    expect(world.enqueue).toHaveBeenCalledWith({ type: 'SET_TIME_SCALE', timeScale: 0 });
    expect(screen.getByTestId('gallery-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByText('관찰'));
    expect(world.enqueue).toHaveBeenLastCalledWith({ type: 'SET_TIME_SCALE', timeScale: 1 });
  });

  it('먹이 모드 토글', () => {
    setup();
    const btn = screen.getByText(/먹이 주기/);
    fireEvent.click(btn);
    expect(useUiStore.getState().feedMode).toBe(true);
    fireEvent.click(btn);
    expect(useUiStore.getState().feedMode).toBe(false);
  });

  it('팔레트에서 생물/무리 스폰', () => {
    const world = setup();
    fireEvent.click(screen.getByText(/생물 팔레트/));
    fireEvent.click(screen.getByLabelText('블루탱 넣기'));
    let cmd = world.enqueue.mock.calls[0][0];
    expect(cmd.type).toBe('SPAWN_CREATURES');
    expect(cmd.records).toHaveLength(1);
    expect(cmd.records[0].speciesId).toBe('블루탱');

    fireEvent.click(screen.getByRole('tab', { name: '무리' }));
    fireEvent.click(screen.getByLabelText('청줄돔 늘리기'));
    fireEvent.click(screen.getByLabelText('청줄돔 넣기'));
    cmd = world.enqueue.mock.calls[1][0];
    expect(cmd.records).toHaveLength(15);
  });

  it('무리 스텝퍼는 5~25로 제한', () => {
    setup();
    fireEvent.click(screen.getByText(/생물 팔레트/));
    fireEvent.click(screen.getByRole('tab', { name: '무리' }));
    for (let i = 0; i < 30; i++) fireEvent.click(screen.getByLabelText('청줄돔 늘리기'));
    expect(screen.getByLabelText('청줄돔 마리 수')).toHaveTextContent('25');
    for (let i = 0; i < 40; i++) fireEvent.click(screen.getByLabelText('청줄돔 줄이기'));
    expect(screen.getByLabelText('청줄돔 마리 수')).toHaveTextContent('5');
  });

  it('화면 정리 → 5초 Undo 토스트 → 되돌리기/만료', () => {
    const world = setup();
    fireEvent.click(screen.getByText(/화면 정리/));
    fireEvent.click(screen.getByText('기본 생물만 정리'));
    expect(world.enqueue).toHaveBeenCalledWith({ type: 'ARCHIVE_OR_CLEAR', scope: 'presets-only' });
    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(4000); });
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.click(screen.getByText('되돌리기'));
    expect(world.enqueue).toHaveBeenLastCalledWith({ type: 'RESTORE_LAST_CLEAR' });
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(screen.getByText(/화면 정리/));
    fireEvent.click(screen.getByText('전부 보관함으로'));
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(5100); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('5초 무조작 시 HUD 페이드, 활동 시 복귀', () => {
    setup();
    const root = screen.getByTestId('hud-root');
    expect(root).toHaveStyle({ opacity: '1' });
    act(() => { vi.advanceTimersByTime(5100); });
    expect(root).toHaveStyle({ opacity: '0.15' });
    act(() => { window.dispatchEvent(new Event('pointermove')); });
    expect(root).toHaveStyle({ opacity: '1' });
  });

  it('키오스크: HUD 숨김, 1초 롱프레스로 복귀', () => {
    useUiStore.setState({ kioskMode: true });
    setup();
    expect(screen.queryByText('관찰')).toBeNull();
    const zone = screen.getByTestId('kiosk-zone');
    fireEvent.pointerDown(zone);
    act(() => { vi.advanceTimersByTime(500); });
    fireEvent.pointerUp(zone);
    expect(useUiStore.getState().kioskMode).toBe(true);
    fireEvent.pointerDown(zone);
    act(() => { vi.advanceTimersByTime(1100); });
    expect(useUiStore.getState().kioskMode).toBe(false);
  });
});
